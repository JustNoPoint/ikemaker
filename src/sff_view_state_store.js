'use strict';
const fs=require('fs'),path=require('path');


const { createHash } = require('crypto');
const KEY = 'ikemaker.sffPaneGeometry.v1';

function createGeometryCache(storage, capacity) {
  const cap = Math.min(64, Math.max(1, capacity >>> 0 || 1));
  const hid = p => createHash('sha256')
    .update(JSON.stringify([p.key, p.fingerprint, p.device, p.inode]))
    .digest('hex');
  let rows = null, dirty = false, writing = null;

  const load = () => {
    if (!rows) {
      let raw = [];
      try { raw = storage.get(KEY, []); } catch (_) {}
      rows = (Array.isArray(raw) ? raw : [])
        .filter(r => r && typeof r.h === 'string' && /^[a-f0-9]{64}$/.test(r.h) && r.g)
        .slice(-cap).map(r => ({h:r.h, g:safeGeometry(r.g)}))
        .filter((r,i,all) => r.g && !all.slice(i+1).some(other=>other.h===r.h));
    }
    return rows;
  };

  // One writer per workspace. Changes during an update are coalesced.
  const kick = () => {
    dirty = true;
    if (writing) return;
    writing = Promise.resolve().then(async () => {
      while (dirty) {
        dirty = false;
        try { await storage.update(KEY, rows.slice()); }
        catch {
          if (dirty) continue;
          dirty = true; // retry on next save, including an unchanged layout
          break;
        }
      }
      writing = null;
    });
  };

  const save = (proof, state) => {
    if (!proof || (state && state.dirty)) return; // skip dirty states
    const g = safeGeometry(state), h = hid(proof), list = load();
    const i = list.findIndex(r => r.h === h);
    if (g == null) { // default/reset: purge scoped entry
      if (i < 0) { if (dirty) kick(); return; }
      list.splice(i, 1);
    } else {
      if (i >= 0) {
        if (JSON.stringify(list[i].g) === JSON.stringify(g)) { // dedup identical geometry
          if (dirty) kick();
          return;
        }
        list.splice(i, 1);
      }
      list.push({ h, g });
      while (list.length > cap) list.shift();
    }
    kick();
  };

  const read = proof => {
    if (!proof) return null;
    const h = hid(proof), list = load();
    const i = list.findIndex(r => r.h === h);
    if (i < 0) return null;
    const g = safeGeometry(list[i].g); // revalidate persisted data
    if (g == null) { list.splice(i, 1); kick(); return null; }
    return g; // sanitized copy only; host in-memory cache untouched
  };

  return { save, read, flush: () => writing || Promise.resolve() };
}

// Never persist file names, asset data, selection, palette, or uncommitted edits.
function safeGeometry(value) {
  if (!value || value.dirty) return null;
  const paneLayout = require('./sff_pane_state').normalizeSffPaneLayout(
    value.paneLayout, require('./viewer_pane_model').createPaneModel);
  if (value.paneLayout != null && !paneLayout) return null;
  const drawer = require('./viewer_drawer_fit').fitDrawer(value.drawer, {}).preference;
  if (!paneLayout && drawer.zone === 'right' && !drawer.collapsed &&
      drawer.width === 300 && drawer.height === 240 && value.thumbnailStripVisible !== false) return null;
  const visibility = {}, widths = {};
  for (const id of ['left1','left2','right1','right2']) {
    if (typeof value.visibility?.[id] === 'boolean') visibility[id] = value.visibility[id];
    const w = value.widths?.[id];
    if (Number.isInteger(w) && w >= (id === 'right1' ? 40 : 170) && w <= 420) widths[id] = w;
  }
  return {paneLayout, visibility, widths, drawer, thumbnailStripVisible:value.thumbnailStripVisible !== false};
}

function createSffViewStateStore({limit=64,io=fs}={}){
 const entries=new Map(),key=file=>path.resolve(file),capacity=Number.isInteger(limit)&&limit>0?Math.min(limit,64):64;
 let geometry;
 function configure(storage){geometry=storage && createGeometryCache(storage,capacity);}
 function identity(binding){
  if(!binding?.filename||binding.transferPinned||binding.unresolvedOwner||!/^[a-f0-9]{64}$/.test(binding.sourceFingerprint||''))return null;
  const filename=path.resolve(binding.filename),owners=[...new Set((binding.ownerDefs||[]).map(key))].sort(),stat=io.statSync(filename);
  return{key:JSON.stringify([key(filename),owners,binding.activeOwner?.defPath?key(binding.activeOwner.defPath):'']),fingerprint:binding.sourceFingerprint,device:String(stat.dev),inode:String(stat.ino)};
 }
 function geometryProof(binding, proof) {
  if (!binding.geometryDefs?.length) return proof;
  const defs = [...new Set([...(binding.ownerDefs || []), ...binding.geometryDefs].map(key))].sort();
  return {...proof, key:JSON.stringify([key(binding.filename),defs,binding.activeOwner?.defPath?key(binding.activeOwner.defPath):''])};
 }
 function remember(binding,state){
  if(state?.dirty)return false;
  try{const proof=identity(binding);if(!proof)return false;const safe={...state,dirty:false,importedPaletteColors:null};entries.delete(proof.key);entries.set(proof.key,{proof,state:JSON.parse(JSON.stringify(safe))});while(entries.size>capacity)entries.delete(entries.keys().next().value);geometry?.save(geometryProof(binding,proof),state);return true;}catch(_){return false;}
 }
 function restore(binding){
  try{const proof=identity(binding);if(!proof)return null;const entry=entries.get(proof.key);if(!entry)return geometry?.read(geometryProof(binding,proof)) || null;if(['fingerprint','device','inode'].some(field=>entry.proof[field]!==proof[field])){entries.delete(proof.key);return null;}entries.delete(proof.key);entries.set(proof.key,entry);return JSON.parse(JSON.stringify(entry.state));}catch(_){return null;}
 }
 function restoreGeometry(binding) {
  try {
   const proof = identity(binding);
   if (!proof) return null;
   return geometry ? geometry.read(geometryProof(binding,proof)) : safeGeometry(restore(binding));
  } catch (_) { return null; }
 }
 return{remember,restore,restoreGeometry,configure,flush:()=>geometry?.flush(),size:()=>entries.size};
}
function sffViewStateForModel(persisted,model){
 const key=value=>String(value||''),owners=value=>[...new Set((Array.isArray(value)?value:[]).map(key))].sort().join('\n');
 const current=key(persisted?.sessionActiveOwnerDef)===key(model.sessionActiveOwnerDef)&&key(persisted?.filename)===key(model.fullPath)&&/^[a-f0-9]{64}$/.test(model.sourceFingerprint||'')&&persisted?.sourceFingerprint===model.sourceFingerprint&&owners(persisted.sessionOwnerDefs)===owners(model.sessionOwnerDefs);
 return current?{...persisted,importedPaletteColors:null}:Object.assign({filename:model.fullPath},model.retainedState||{});
}
module.exports={createSffViewStateStore,sffViewStateForModel};
