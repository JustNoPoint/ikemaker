'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const STORE_KEY = 'ikemaker.viewer.activeDef.v1';
const MAX_DEF_BYTES = 2 * 1024 * 1024;

function identity(filename, io = fs) {
  if (typeof filename !== 'string' || !filename) return '';
  let exact;
  try { exact = io.realpathSync(filename); } catch { exact = path.resolve(filename); }
  return process.platform === 'win32' ? exact.toLowerCase() : exact;
}

function localDefs(filename, io) {
  const found = [];
  let folder = path.dirname(path.resolve(filename));
  for (let depth = 0; depth < 5; depth++) {
    let names;
    try { names = io.readdirSync(folder); } catch { break; }
    found.push(...names.filter(name => /\.def$/i.test(name)).map(name => path.join(folder,name)));
    if (path.basename(folder).toLowerCase() === 'chars' || path.dirname(folder) === folder) break;
    folder = path.dirname(folder);
  }
  return found;
}

function readOwner(filename, kind, definition, options = {}) {
  const io = options.fs || fs, resolve = options.resolveAssigned || require('./related_work').resolveAssigned;
  if (typeof definition !== 'string' || !path.isAbsolute(definition)) return null;
  try {
    const stat = io.statSync(definition);
    if (!stat.isFile() || stat.size > MAX_DEF_BYTES) throw Error('Unreadable or oversized DEF.');
    const bytes = (options.readFileSync || io.readFileSync.bind(io))(definition);
    if (Buffer.byteLength(bytes) > MAX_DEF_BYTES) throw Error('Oversized DEF.');
    const text = typeof bytes === 'string' ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const assets = resolve(definition, text), assigned = assets[kind];
    if (!assigned || identity(assigned,io) !== identity(filename,io)) return null;
    const dirty = (options.openDocuments || []).some(document => !document.isClosed && document.isDirty &&
      typeof document.fileName === 'string' && identity(document.fileName,io) === identity(definition,io));
    const exact = value => value ? path.resolve(value) : '';
    const present = value => exact(value) && io.existsSync(value) ? exact(value) : '';
    return {defPath:exact(definition),defHash:crypto.createHash('sha256').update(bytes).digest('hex'),dirty,
      sffPath:present(assets.sff),airPath:present(assets.air),sndPath:exact(assets.snd),constantsPath:present(assets.constants),
      sourcePaths:(assets.code||[]).filter(item=>io.existsSync(item)).map(exact)};
  } catch { options.onUnreadable?.(definition); return null; }
}

function candidateOwners(filename,kind,defs=[],options={}) {
  const io=options.fs||fs, candidates=defs.length?defs:localDefs(filename,io), found=new Map();
  for(const definition of candidates) {
    const owner=readOwner(filename,kind,definition,options);
    if(owner) found.set(identity(owner.defPath,io),owner);
  }
  return [...found.values()];
}

function rememberedFor(storage,filename,kind,io=fs) {
  return storage?.get?.(STORE_KEY,{})?.[kind+':'+identity(filename,io)]||'';
}

async function rememberOwner(storage, filename, kind, defPath, io = fs) {
  if (storage?.update) await storage.update(STORE_KEY, {
    ...storage.get(STORE_KEY, {}), [kind + ':' + identity(filename, io)]:defPath
  });
}

async function chooseOwner(api,filename,kind,defs=[],options={}) {
  const input={...options,openDocuments:api.workspace?.textDocuments||[]},io=input.fs||fs;
  const inspect=()=>candidateOwners(filename,kind,options.forceChoose?[...defs,...localDefs(filename,io)]:defs,input);
  const unavailable=new Map();
  input.onUnreadable=definition=>unavailable.set(identity(definition,io),definition);
  const inspectOnce=()=>{unavailable.clear();const candidates=inspect();return {candidates,unreadable:[...unavailable.values()]}};
  const {candidates,unreadable}=inspectOnce(),ownerFor=def=>def?candidates.find(item=>identity(item.defPath,io)===identity(def,io)):null;
  if(options.explicit) return {owner:readOwner(filename,kind,options.explicit,input),candidates,unreadable,explicit:true};
  let owner=options.forceChoose?null:ownerFor(options.current)||ownerFor(rememberedFor(options.storage,filename,kind,io));
  if(!owner&&!unreadable.length&&candidates.length===1)owner=candidates[0];
  if(owner||!candidates.length||(candidates.length===1&&!unreadable.length)||options.prompt===false||!api.window?.showQuickPick)return {owner:owner||null,candidates,unreadable};
  const picked=await api.window.showQuickPick(candidates.map(item=>({label:path.basename(item.defPath),description:item.defPath,
    detail:[item.sffPath&&'SFF '+path.basename(item.sffPath),item.constantsPath&&'Constants '+path.basename(item.constantsPath),
      item.dirty&&'Using saved DEF; editor has unsaved changes'].filter(Boolean).join(' · '),item})),
    {title:'Choose the character DEF for '+path.basename(filename),placeHolder:unreadable.length?'Some examined DEFs could not be read. Choose a verified owner explicitly.':'Shared assets can belong to different characters'});
  if(!picked)return {owner:null,candidates,unreadable,cancelled:true};
  owner=readOwner(filename,kind,picked.item.defPath,{...input,openDocuments:api.workspace?.textDocuments||[]});
  if(!owner||owner.defHash!==picked.item.defHash)return {owner:null,...inspectOnce(),stale:true};
  await rememberOwner(options.storage,filename,kind,owner.defPath,io);
  const fresh=readOwner(filename,kind,owner.defPath,{...input,openDocuments:api.workspace?.textDocuments||[]});
  return fresh?.defHash===owner.defHash?{owner:fresh,candidates}:{owner:null,...inspectOnce(),stale:true};
}

module.exports={identity,readOwner,candidateOwners,chooseOwner,rememberOwner};
