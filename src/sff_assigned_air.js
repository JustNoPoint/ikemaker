'use strict';
const fs=require('fs'),path=require('path');
function samePath(a,b){const physical=value=>{try{return fs.realpathSync.native(value)}catch(_){return path.resolve(value)}};return physical(a).toLowerCase()===physical(b).toLowerCase()}
function airSources(sffPath,options={},dependencies={}){
  const associated=dependencies.associatedDefs||require('./viewer_navigation').associatedDefs,resolve=dependencies.resolveAssigned||require('./related_work').resolveAssigned;
  const api=options.api||require('vscode'),read=filename=>{const document=api.workspace?.textDocuments?.find(item=>!item.isClosed&&samePath(item.fileName,filename));return {text:document?document.getText():fs.readFileSync(filename,'utf8'),dirty:document?.isDirty===true}};
  const candidates=options.ownerDef?[options.ownerDef]:Array.isArray(options.ownerDefs)&&options.ownerDefs.length?options.ownerDefs:associated(sffPath),explicit=Boolean(options.ownerDef||options.ownerDefs?.length),owners=[],unreadable=[];
  for(const filename of candidates){try{const stat=fs.statSync(filename);if(!stat.isFile()||stat.size>2*1024*1024)throw Error('Unreadable DEF');const bytes=fs.readFileSync(filename);if(bytes.length>2*1024*1024)throw Error('Oversized DEF');const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes),assets=resolve(filename,text);if(assets.sff&&samePath(assets.sff,sffPath))owners.push({filename,assets})}catch(_){unreadable.push(path.resolve(filename))}}
  if(unreadable.length)return{files:[],assigned:false,ambiguous:true,owners:owners.map(item=>path.resolve(item.filename)),unreadableOwners:unreadable,reason:'One or more character DEFs could not be read. Choose a verified DEF before using assigned AIR coverage.'};
  if(owners.length>1)return{files:[],assigned:false,ambiguous:true,owners:owners.map(item=>path.resolve(item.filename)),reason:'Multiple character DEFs assign this SFF. Open the exact character context before AIR discovery.'};
  if(owners.length===1){const owner=owners[0],filename=owner.assets.air;if(!filename)return{files:[],assigned:true,reason:'The exact character DEF has no assigned AIR.'};try{return{files:[{filename,label:path.relative(path.dirname(sffPath),filename),...read(filename),assigned:true,ownerDef:path.resolve(owner.filename)}],assigned:true,reason:`AIR assigned by ${path.basename(owner.filename)}.`}}catch(_){return{files:[],assigned:true,reason:'The character DEF assigned AIR is unavailable.'}}}
  if(explicit||candidates.length)return{files:[],assigned:false,reason:'The retained character DEF no longer assigns this SFF. Refresh its owner context.'};
  const directory=path.dirname(sffPath),files=[],unreadableNearby=[];
  for(const name of fs.readdirSync(directory).filter(name=>/\.air$/i.test(name))){const filename=path.join(directory,name);try{files.push({filename,label:`Unassigned nearby / ${name}`,...read(filename),assigned:false})}catch(_){unreadableNearby.push(name)}}
  return{files,assigned:false,unreadableNearby,reason:'Unowned archive: nearby AIR matches are suggestions, not assigned character references.'};
}
function resolveAirReference(sffPath,reference,options={}){
  const match=/^(.+): Action (-?\d+)$/i.exec(String(reference||''));if(!match)return null;
  const source=airSources(sffPath,options).files.find(item=>item.label===match[1]);if(!source)return null;
  const action=Number(match[2]),present=source.text.split(/\r?\n/).some(line=>{const heading=/^\s*\[\s*begin\s+action\s+(-?\d+)\s*\]/i.exec(line.replace(/;.*/,''));return heading&&Number(heading[1])===action});
  return present?{filename:source.filename,action,ownerDef:source.ownerDef||'',...(options.includeSourceHash?{sourceHash:require('node:crypto').createHash('sha256').update(source.text).digest('hex')}: {})}:null;
}
module.exports={airSources,resolveAirReference};
