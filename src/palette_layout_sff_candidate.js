'use strict';

const fs = require('fs');
const path = require('path');
const { hash, transactionalWrite, transactionalWriteSet } = require('./mutation_safety');
const { parseSffBuffer, spriteIndexPlane, paletteRgba, resolvedPalette } = require('./sff_reader');
const { rewriteArchiveRows } = require('./sff_direct_delete');
const { encodeIndexedPng } = require('./palette_indexed_png');
const migration = require('./palette_index_migration_model');
const sources = require('./palette_index_migration_sources');
const { parseDef, sections, value, unquote } = require('./def_model');

function externalPaletteReferences(filename, definitions) {
  const wanted = path.resolve(filename).toLowerCase();
  const records = [];
  for (const filename of [...new Set(definitions)].sort()) {
    const file = sources.exactFile(filename);
    const def = parseDef(file.bytes.toString('utf8'),file.filename);
    const files = sections(def,'files');
    if (!files.some(section=> {
      const assigned=unquote(value(section,'sprite',value(section,'sff','')));
      return assigned && path.resolve(path.dirname(filename),assigned).toLowerCase()===wanted;
    })) continue;
    const palettes=files.flatMap(section=>section.entries.filter(entry=>/^pal\d+$/i.test(entry.key)&&unquote(entry.value)).map(entry=>({
      definition:file.filename, slot:entry.key, path:path.resolve(path.dirname(file.filename),unquote(entry.value))
    })));
    records.push({filename:file.filename,byteHash:file.byteHash,palettes});
  }
  return records;
}

function exactReview(saved, references = []) {
  const authority = sources.revalidate(saved.authority);
  if (authority.kind !== 'embedded-sff-palette-cluster') throw Error('Choose a reviewed embedded SFF layout.');
  const plan = migration.assertAuthority(saved.plan, authority), mapped = migration.mapping(plan);
  const source = sources.exactFile(authority.sff.filename);
  if (source.byteHash !== authority.sff.byteHash) throw Error('The SFF changed during layout review.');
  const archive = parseSffBuffer(source.bytes, source.filename);
  const selectedOwner = authority.sff.effectiveOwnerPhysicalIndex;
  const group = authority.sff.group;
  const paletteOwners = sources.effectiveGroupOwners(authority.sff.paletteLinkTopology,group,selectedOwner);
  const affectedPalettes = authority.sff.paletteLinkTopology.filter(row => paletteOwners.has(row.effectiveOwnerPhysicalIndex));
  const tables = new Map([...paletteOwners].map(index => {
    const owner = archive.palettes[index];
    if (!owner || owner.colors !== 256 || owner.dataSize !== 1024) throw Error('Every alternate in the reviewed palette group needs a stored 256-entry RGBA table.');
    const original = paletteRgba(archive,index);
    return [index,index===selectedOwner?mapped.colors:plan.slots.map(slot=>slot?.kind==='source'?original[slot.sourceIndex]:[0,0,0,0])];
  }));
  const paletteChanges = [...tables].map(([index,palette]) => {
    const original = paletteRgba(archive,index);
    return {physicalIndex:index, slotChanges:palette.reduce((count, rgba, slot)=>count+Number(rgba.some((value,c)=>value!==original[slot][c])),0)};
  });
  const clusters = new Map();
  for (const sprite of archive.sprites) {
    const owner = sources.spriteOwner(archive,sprite.index);
    if ([24,32].includes(owner.colorDepth)) continue;
    if (!clusters.has(owner.index)) clusters.set(owner.index,[]);
    clusters.get(owner.index).push({sprite, palette:resolvedPalette(archive,sprite.paletteIndex)?.index});
  }
  const replacementByOwner = new Map(), affectedSprites = [], formats = [];
  for (const [ownerIndex,members] of clusters) {
    const selected = members.filter(member=>tables.has(member.palette));
    if (!selected.length) continue;
    if (selected.length!==members.length) throw Error('Stored image owner #'+ownerIndex+' is shared outside the reviewed alternate palette group. A partial remap is unsafe.');
    const owner=archive.sprites[ownerIndex], plane=spriteIndexPlane(archive,owner);
    const indices=Buffer.alloc(plane.indices.length);
    let changedPixels=0;
    for (let offset=0;offset<indices.length;offset++) {
      const sourceIndex=plane.indices[offset], destination=mapped.oldToNew[sourceIndex];
      if (destination===null) throw Error('Reclaimed index '+sourceIndex+' is still used by reviewed sprite '+owner.group+','+owner.number+
        ' (physical '+owner.index+'). Restore this index before building a layout candidate.');
      indices[offset]=destination;
      if (destination!==sourceIndex) changedPixels++;
    }
    for (const {sprite} of selected) affectedSprites.push({physicalIndex:sprite.index,group:sprite.group,number:sprite.number,dataOwnerPhysicalIndex:ownerIndex,changedPixels});
    if (!changedPixels) continue;
    const format=owner.format===10?10:0;
    const prefix=Buffer.alloc(4);
    prefix.writeUInt32LE(indices.length);
    const data=format===10?Buffer.concat([prefix,encodeIndexedPng(plane,indices,tables.get(selected[0].palette))]):indices;
    replacementByOwner.set(ownerIndex,{format,data});
    formats.push({physicalIndex:ownerIndex,sourceFormat:owner.format,resultFormat:format,sourceBytes:owner.dataSize,resultBytes:data.length});
  }
  if (!paletteChanges.some(row=>row.slotChanges) && !formats.length) throw Error('This layout makes no stored palette or sprite changes.');
  affectedSprites.sort((a,b)=>a.physicalIndex-b.physicalIndex);
  const summary = {
    sourceHash: source.byteHash, operationId: plan.operationId, planRevision: plan.revision, headHash: saved.headByteHash,
    authorityHash: authority.authorityHash, mappingHash: mapped.mappingHash, referenceHash:migration.semanticHash(references),
    externalPalettes:references.flatMap(record=>record.palettes), references:references.map(({filename,byteHash})=>({filename,byteHash})),
    alternateFillPolicy:'new-and-reserved-slots-transparent-rgba',
    paletteOwner:selectedOwner, affectedPalettes: affectedPalettes.map(({physicalIndex, group, number, effectiveOwnerPhysicalIndex}) => ({physicalIndex, group, number, effectiveOwnerPhysicalIndex})),
    paletteChanges, affectedSprites, changedPixels: affectedSprites.reduce((sum, row) => sum + row.changedPixels, 0),
    dataOwnerCount: clusters.size ? new Set(affectedSprites.map(row=>row.dataOwnerPhysicalIndex)).size : 0,
    formats, sourceBytes:source.byteLength
  };
  const exact={review:summary,authority,archive,plan,mapped,tables,replacementByOwner};
  const buffer=candidateBytes(exact);
  summary.resultBytes=buffer.length;
  return {...exact,buffer,review:{...summary,reviewHash:migration.semanticHash(summary)}};
}

function payload(archive, offset, size) {
  if (!size) return null;
  if (offset < 0 || offset + size > archive.buffer.length) throw Error('An SFF entry references data outside the archive.');
  return archive.buffer.subarray(offset, offset + size);
}

function candidateBytes(exact) {
  const {archive, tables, replacementByOwner} = exact;
  const spriteRows = archive.sprites.map(sprite => {
    const ownerIndex = sources.spriteOwner(archive, sprite.index).index;
    const replacement = replacementByOwner.get(ownerIndex);
    const data = sprite.dataSize ? replacement?.data || payload(archive, sprite.dataOffset, sprite.dataSize) : null;
    return {...sprite, data, dataSize:data?.length || 0, ...(replacement ? {format: replacement.format, colorDepth: 8} : {})};
  });
  const paletteRows = archive.palettes.map(palette => ({
    ...palette, data: tables.has(palette.index) ? Buffer.from(tables.get(palette.index).flat()) :
      payload(archive, archive.header.literalDataOffset + palette.dataOffset, palette.dataSize)
  }));
  const built = rewriteArchiveRows(archive, spriteRows, paletteRows);
  verifySemantics(exact, built.archive);
  return built.buffer;
}

function verifySemantics(exact, candidate) {
  const {archive, review, mapped, tables} = exact;
  if (candidate.header.version.join('.') !== archive.header.version.join('.') ||
      archive.sprites.length !== candidate.sprites.length || archive.palettes.length !== candidate.palettes.length) throw Error('Candidate archive identity changed.');
  const affected = new Map(review.affectedSprites.map(row => [row.physicalIndex, row]));
  const formats = new Map(review.formats.map(row=>[row.physicalIndex,row]));
  const verifiedDataOwners = new Set();
  for (const before of archive.sprites) {
    const after = candidate.sprites[before.index], expected = affected.get(before.index);
    for (const field of ['group','number','axisX','axisY','width','height','paletteIndex','link','flags']) {
      if (before[field] !== after[field]) throw Error('Candidate changed a stored sprite assignment or header.');
    }
    if (Boolean(before.dataSize) !== Boolean(after.dataSize)) throw Error('Candidate changed a stored image link.');
    if (expected) {
      if (verifiedDataOwners.has(expected.dataOwnerPhysicalIndex)) continue;
      const source = spriteIndexPlane(archive, before);
      const result = spriteIndexPlane(candidate, after);
      let changed = 0;
      for (let i = 0; i < source.indices.length; i++) {
        if (result.indices[i] !== mapped.oldToNew[source.indices[i]]) throw Error('Candidate pixels do not follow the reviewed layout.');
        if (result.indices[i] !== source.indices[i]) changed++;
      }
      if (changed !== expected.changedPixels) throw Error('Candidate changed-pixel count differs from review.');
      verifiedDataOwners.add(expected.dataOwnerPhysicalIndex);
    } else if (before.format !== after.format || before.colorDepth !== after.colorDepth ||
      before.dataSize !== after.dataSize || before.dataSize && !payload(archive,before.dataOffset,before.dataSize).equals(payload(candidate,after.dataOffset,after.dataSize))) {
      throw Error('Candidate changed an unrelated sprite payload.');
    }
  }
  for (const before of archive.palettes) {
    const after = candidate.palettes[before.index];
    for (const field of ['group','number','colors','link','dataSize']) if (before[field] !== after[field]) throw Error('Candidate changed a stored palette assignment or link.');
    const expected = tables.has(before.index) ? Buffer.from(tables.get(before.index).flat()) :
      payload(archive, archive.header.literalDataOffset + before.dataOffset, before.dataSize);
    if (expected && !expected.equals(payload(candidate,candidate.header.literalDataOffset+after.dataOffset,after.dataSize))) throw Error('Candidate changed an unreviewed palette table.');
  }
  for (const row of review.affectedPalettes) {
    if (!Buffer.from(paletteRgba(candidate, row.physicalIndex).flat()).equals(Buffer.from(tables.get(row.effectiveOwnerPhysicalIndex).flat()))) throw Error('Candidate changed a palette alias relationship.');
  }
}

function createReview(saved, references) { return exactReview(saved,references).review; }

function assertReview(saved, reviewHash, references) {
  const exact = exactReview(saved,references);
  if (exact.review.reviewHash !== reviewHash) throw Error('The reviewed layout or SFF changed. Review the current layout again.');
  return exact;
}

function buildCandidate(saved, reviewHash, filename, options = {}) {
  const exact = assertReview(saved, reviewHash, options.references);
  if (path.resolve(filename).toLowerCase() === path.resolve(exact.archive.filename).toLowerCase()) throw Error('Choose a separate test candidate.');
  if (exact.review.externalPalettes.length) throw Error('Resolve the external DEF palettes before building an SFF layout candidate.');
  const content = exact.buffer, candidateHash = hash(content), backupPath = filename + '.original';
  transactionalWriteSet(fs, [[filename,content],[backupPath,exact.archive.buffer]], {...options,allowExisting:false});
  const reopened = sources.exactFile(filename);
  if (reopened.byteHash !== candidateHash) throw Error('The reopened SFF candidate failed byte verification.');
  verifySemantics(exact,parseSffBuffer(reopened.bytes,reopened.filename));
  return { filename: reopened.filename, backupPath, sourceHash:exact.review.sourceHash, candidateHash, reviewHash };
}

function adoptCandidate(saved, expected, options = {}) {
  const exact = assertReview(saved, expected.reviewHash, options.references);
  if (exact.review.externalPalettes.length) throw Error('Resolve the external DEF palettes before adopting an SFF layout candidate.');
  const candidate = sources.exactFile(expected.filename);
  if (candidate.byteHash !== expected.candidateHash) throw Error('The test candidate changed after build. Build it again.');
  verifySemantics(exact,parseSffBuffer(candidate.bytes,candidate.filename));
  transactionalWrite(fs, exact.archive.filename, candidate.bytes, {...options,expectedHash:exact.review.sourceHash,allowExisting:true});
  try { verifyAdoption(exact.archive.filename,expected); } catch (error) { error.committed=true; throw error; }
  return { filename: exact.archive.filename, candidateHash: candidate.byteHash };
}

function verifyAdoption(filename, expected) {
  if (sources.exactFile(filename).byteHash !== expected.candidateHash) throw Error('The active SFF does not match the adopted candidate. Review external edits before recovery.');
  if (sources.exactFile(expected.backupPath).byteHash !== expected.sourceHash) throw Error('The exact original SFF backup is missing or changed.');
  return true;
}

function undoAdoption(filename, expected, options={}) {
  verifyAdoption(filename,expected);
  const backup=sources.exactFile(expected.backupPath);
  if(backup.byteHash!==expected.sourceHash) throw Error('The exact original SFF backup changed.');
  transactionalWrite(fs,filename,backup.bytes,{...options,expectedHash:expected.candidateHash,allowExisting:true});
  if(sources.exactFile(filename).byteHash!==backup.byteHash) throw Error('Restored SFF bytes did not verify.');
  return true;
}

function layoutCandidateInventory(saved, kept, { exact=false } = {}) {
  const root=saved.paths.root;
  const files=fs.readdirSync(root,{withFileTypes:true}).filter(entry=>entry.isFile() &&
    /^layout-[0-9a-f]{12}-[0-9a-f]{8}\.candidate\.sff$/.test(entry.name)).map(entry=>entry.name).sort();
  const unadopted=[];
  for(const name of files){
    const filename=path.join(root,name), backupPath=filename+'.original';
    if(kept?.filename===filename||!fs.existsSync(backupPath))continue;
    const image=fs.lstatSync(filename),backup=fs.lstatSync(backupPath);
    if(!image.isFile()||!backup.isFile())continue;
    const row={filename,backupPath,totalBytes:image.size+backup.size};
    if(exact){
      const original=sources.exactFile(backupPath);
      if(original.byteHash!==saved.authority.sff.byteHash)continue;
      row.candidateHash=sources.exactFile(filename).byteHash;
      row.originalHash=original.byteHash;
    }
    unadopted.push(row);
  }
  return {unadopted,reviewHash:migration.semanticHash(unadopted)};
}

function removeLayoutCandidateCopies(saved,kept,reviewHash) {
  const fresh=layoutCandidateInventory(saved,kept,{exact:true});
  if(fresh.reviewHash!==reviewHash)throw Error('The unadopted test files changed during cleanup review.');
  let removed=0;
  for(const row of fresh.unadopted){
    fs.unlinkSync(row.filename);
    fs.unlinkSync(row.backupPath);
    removed++;
  }
  return removed;
}

module.exports = { layoutCandidateInventory, removeLayoutCandidateCopies, externalPaletteReferences, createReview, buildCandidate, adoptCandidate, verifyAdoption, undoAdoption };
