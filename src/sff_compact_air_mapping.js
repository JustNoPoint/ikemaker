'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { hash } = require('./mutation_safety');
const { intakeAirTimingChoices, planIntakeAir } = require('./sff_intake_air_model');
const { readAirTarget } = require('./sff_intake_air_artifacts');
const { connectedAirTargets, authoredAirActions } = require('./sff_intake_air_review');

const key = filename => process.platform==='win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename);
const intPattern = /^[+-]?\d+$/;
function readInteger(value, label, positive=false) {
  if (typeof value!=='string' || value.length>12 || !intPattern.test(value.trim())) {
    throw Error('Enter a whole number for '+label+'.');
  }
  const number=Number(value);
  if (!Number.isInteger(number) || number<(positive?1:-2147483648) || number>2147483647) {
    throw Error('Enter an in-range whole number for '+label+'.');
  }
  return number;
}

function identity(filename,api) {
  const document=api.workspace?.textDocuments?.find(doc=>!doc.isClosed&&doc.fileName&&key(doc.fileName)===key(filename));
  if (document?.isDirty) throw Error('Save or revert '+path.basename(filename)+' before reviewing the AIR mapping.');
  const info=fs.lstatSync(filename,{bigint:true});
  if (!info.isFile() || info.isSymbolicLink() || info.nlink!==1n || key(fs.realpathSync(filename))!==key(filename)) {
    throw Error('The AIR mapping needs a direct, regular file: '+filename);
  }
  return { document, version:document?.version,
    stamp:[info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].join(':') };
}
const sameIdentity = (previous,current) => previous.stamp===current.stamp
  && (!previous.document || previous.document===current.document && previous.version===current.version);

function readOwner(filename,api) {
  if (!filename) return null;
  const before=identity(filename,api);
  if (fs.statSync(filename).size>2*1024*1024) throw Error('Choose a readable character DEF under 2 MiB.');
  const bytes=fs.readFileSync(filename);
  if (!sameIdentity(before,identity(filename,api)) || bytes.length>2*1024*1024) {
    throw Error('The character DEF changed while reading the AIR mapping.');
  }
  return { ...before, hash:hash(bytes) };
}

function readTarget(file,api) {
  const before=identity(file.filename,api);
  const {text,encoding,snapshot}=readAirTarget(file.filename,api);
  if (!sameIdentity(before,identity(file.filename,api))) throw Error('The AIR file changed while reading the mapping.');
  return { ...file, ...before, text, encoding, hash:snapshot.hash, owner:readOwner(file.ownerDef,api) };
}

function createMapping(api,{sffPath,ownerDefs,ready}) {
  const found=connectedAirTargets(sffPath,api,ownerDefs), targets=new Map(), choices=[];
  const unavailable=[];
  for (const file of found.files) {
    try {
      const target=readTarget(file,api), id=randomUUID();
      const { counts, authored }=authoredAirActions(target.text);
      let next=0;
      while (counts.has(next)) next++;
      target.authored=new Map(authored.map(action=>[action.number,action]));
      targets.set(id,target);
      const local=filename=>path.relative(path.dirname(sffPath),filename)||path.basename(filename);
      const label=(target.ownerDef?local(target.ownerDef)+' → ':'Unassigned nearby · ')+local(target.filename);
      choices.push({id,label,filename:target.filename,ownerDef:target.ownerDef||null,next,
        append:authored.map(action=>({number:action.number,frames:action.frames.length,loop:Boolean(action.loopMarkers.length)}))});
    } catch (error) { unavailable.push(error.message); }
  }
  if (!targets.size) throw Error(unavailable[0]||found.reason||'No connected AIR file is available for this SFF.');
  const timingChoices=intakeAirTimingChoices(ready);
  const token=randomUUID();

  function assertCurrent(target) {
    const stale=()=>Object.assign(Error('The AIR file or character DEF changed. Review the current SFF and AIR mapping again.'),{airMappingStale:true});
    try {
      const current=readTarget(target,api);
      if (!sameIdentity(target,current) || target.hash!==current.hash ||
          target.owner && (!sameIdentity(target.owner,current.owner)||target.owner.hash!==current.owner.hash)) throw stale();
      const permitted=connectedAirTargets(sffPath,api,ownerDefs).files.some(file=>key(file.filename)===key(target.filename)
        && (file.ownerDef?key(file.ownerDef):null)===(target.ownerDef?key(target.ownerDef):null));
      if (!permitted) throw stale();
    } catch (_) { throw stale(); }
  }

  function review(proposal) {
    const target=targets.get(proposal?.target);
    if (!target) throw Error('Choose the exact AIR file for this mapping.');
    assertCurrent(target);
    if (!['new','append'].includes(proposal.mode) || !['default','loop','hold'].includes(proposal.playback)) {
      throw Error('Choose an AIR action and playback option.');
    }
    const action=readInteger(proposal.action,'AIR action number');
    if (proposal.mode==='append' && !target.authored.has(action)) throw Error('Choose an eligible authored action to append to.');
    const name=proposal.mode==='new'?proposal.name:'';
    if (typeof name!=='string' || target.encoding==='latin1' && /[^\x00-\x7f]/.test(name)) {
      throw Error('Use an ASCII action name, or save the AIR file as UTF-8.');
    }
    const timing=proposal.timing||'uniform';
    if (typeof timing!=='string'||!Object.hasOwn(timingChoices.timings,timing)) throw Error('Choose an available AIR timing mode.');
    if (!Array.isArray(proposal.frames)||proposal.frames.length!==ready.length) throw Error('Review all resolved AIR frames.');
    const sample=timingChoices.timings[timing], lastIncluded=sample.findLastIndex(ticks=>ticks!==null);
    const overrides=[];
    for (const [index,row] of ready.entries()){
      const frame=proposal.frames[index], label='frame '+(index+1);
      if (!frame || typeof frame!=='object' || Array.isArray(frame) || Object.keys(frame).some(key=>!['ticks','x','y'].includes(key))) {
        throw Error('Review '+label+'.');
      }
      const edited=Object.values(frame).some(value=>value!=null);
      if (sample[index]===null && edited) throw Error('Resampling omits an edited AIR frame. Keep that frame or explicitly clear its edits.');
      if (!edited) continue;
      const held=proposal.playback==='hold'&&index===lastIncluded;
      const actual={};
      if (!held&&frame.ticks!=null) actual.duration=readInteger(frame.ticks,label+' ticks',true);
      if (frame.x!=null) actual.x=readInteger(frame.x,label+' X offset');
      if (frame.y!=null) actual.y=readInteger(frame.y,label+' Y offset');
      overrides.push([row.sourceId??row.source.id,actual]);
    }
    const frameOverrides=Object.fromEntries(overrides);
    const loopAt=proposal.playback==='loop'?readInteger(proposal.loopAt,'first frame in loop',true)-1:null;
    const plan=planIntakeAir({ sffPath,ready,ownerDef:target.ownerDef,airPath:target.filename,airText:target.text,
      airByteHash:target.hash,mode:proposal.mode, action,name,timing,frameOverrides,loopAt,holdLast:proposal.playback==='hold' });
    const frames=plan.frames.map(frame=>({
      identity:frame.group+','+frame.index,ticks:frame.duration,x:frame.x,y:frame.y,
      ...(timingChoices.hasGif?{delayMs:timingChoices.rows[frame.ordinal].delayMs??null}:{})
    }));
    const omitted=timingChoices.rows.filter((row,index)=>sample[index]===null);
    return { plan, assertCurrent:()=>assertCurrent(target), summary:{filename:plan.airPath,ownerDef:plan.ownerDef,action:plan.action,
      mode:plan.mode,name:name.trim(),loopAt,existingLoopStart:plan.existingLoopStart,frames,
      ...(timingChoices.hasGif?{timing,omitted}:{})} };
  }
  return { token, choices, timingChoices, unavailable, review };
}

module.exports = { createMapping };
