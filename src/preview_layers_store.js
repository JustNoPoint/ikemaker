'use strict';
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {transactionalWrite,hash}=require('./mutation_safety');
const {sealedRoot,assertSafeAncestors,contained}=require('./palette_domain_registry');
const MAX_PREVIEW_LAYER_BYTES = 16 * 1024 * 1024;
function location(filename,surface,root) {
  if(!['sff','air','linked'].includes(surface))throw Error('Unknown preview layer surface.');
  root=sealedRoot(root||path.dirname(filename));
  if(!contained(root,path.resolve(filename)))throw Error('Preview layer asset is outside its owning project root.');
  const key=surface+':'+path.relative(root,path.resolve(filename)).replace(/\\/g,'/');
  const digest=crypto.createHash('sha256').update(key).digest('hex');
  return {file:path.join(root,'.ikemen-tools','preview-layers',digest+'.json'),legacy:path.join(root,'.ikemen-tools','preview-layers.json'),key};
}
function loadPreviewLayers(filename,surface,root) {
  try{const target=location(filename,surface,root);assertSafeAncestors(root||path.dirname(filename),target.file);assertSafeAncestors(root||path.dirname(filename),target.legacy);if(fs.existsSync(target.file))return JSON.parse(fs.readFileSync(target.file,'utf8')).value;return JSON.parse(fs.readFileSync(target.legacy,'utf8')).entries?.[target.key]||null}catch(_){return null}
}

function readPreviewLayerFile(filename, root) {
  assertSafeAncestors(root, filename);
  let fd;
  try { fd = fs.openSync(filename, 'r'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_PREVIEW_LAYER_BYTES) throw new Error('Preview layer metadata is not a regular file within its read limit.');
    const buffer = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const count = fs.readSync(fd, buffer, offset, buffer.length - offset, null);
      if (!count) break;
      offset += count;
    }
    const after = fs.fstatSync(fd);
    if (offset !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) {
      throw new Error('Preview layer metadata changed while it was being read.');
    }
    const bytes = buffer.subarray(0, offset);
    return { document: JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), byteHash: hash(bytes) };
  } finally { fs.closeSync(fd); }
}

function readPreviewLayersWitness(filename, surface, root) {
  const ownerRoot = root || path.dirname(filename);
  const target = location(filename, surface, ownerRoot);
  const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  try {
    const exact = readPreviewLayerFile(target.file, ownerRoot);
    if (exact) {
      const { document, byteHash } = exact;
      if (!record(document) || document.version !== 1 || document.key !== target.key || !record(document.value)) {
        throw new Error('The exact preview layer file has an unsupported schema or does not belong to this AIR.');
      }
      return Object.freeze({ value: document.value, authority: Object.freeze({ key: target.key, exactPath: target.file, kind: 'exact', byteHash }) });
    }
    const legacy = readPreviewLayerFile(target.legacy, ownerRoot);
    if (!legacy) return Object.freeze({ value: null,
      authority: Object.freeze({ key: target.key, exactPath: target.file, legacyPath: target.legacy, kind: 'absent' }) });
    const { document, byteHash } = legacy;
    if (!record(document) || (document.version !== undefined && document.version !== 1) || !record(document.entries) ||
        (Object.hasOwn(document.entries, target.key) && !record(document.entries[target.key]))) {
      throw new Error('The legacy preview layer file has an unsupported schema.');
    }
    return Object.freeze({ value: document.entries[target.key] || null,
      authority: Object.freeze({ key: target.key, exactPath: target.file, legacyPath: target.legacy, kind: 'legacy', byteHash }) });
  } catch (error) {
    throw new Error('Saved linked layer metadata cannot be verified. Review the preview layer file before editing ticks. ' + error.message);
  }
}
function savePreviewLayers(filename,surface,value,root) {
  const target=location(filename,surface,root),store={version:1,key:target.key,value:JSON.parse(JSON.stringify(value))};
  assertSafeAncestors(root||path.dirname(filename),target.file);
  const expectedHash=hash(fs.existsSync(target.file)?fs.readFileSync(target.file):Buffer.alloc(0));
  transactionalWrite(fs,target.file,JSON.stringify(store,null,2)+'\n',{expectedHash,allowExisting:true,label:'preview-layers'});
  return value;
}
module.exports={loadPreviewLayers,readPreviewLayersWitness,savePreviewLayers};
