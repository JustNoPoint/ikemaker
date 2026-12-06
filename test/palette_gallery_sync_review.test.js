'use strict';
const assert=require('assert'),fs=require('fs'),os=require('os'),path=require('path'),{encodeIndexedPng}=require('../src/palette_indexed_png'),{hash}=require('../src/mutation_safety'),{review}=require('../src/palette_gallery_sync_review');
const colors=seed=>Array.from({length:256},(_,index)=>[(index+seed)&255,index,255-index,index===0?0:255]),root=fs.mkdtempSync(path.join(os.tmpdir(),'ikemaker-sync-review-'));try{const original=path.join(root,'1-1.png'),renamed=path.join(root,'2-2.png'),added=path.join(root,'3-1.png'),bytes=encodeIndexedPng({width:1,height:1},Buffer.from([1]),colors(0),{bitDepth:8});fs.writeFileSync(renamed,bytes);fs.writeFileSync(added,bytes);const result=review({direction:'both',templatePlanHash:'a'.repeat(64),projectPalettes:[{physicalIndex:0,coordinate:{group:1,number:1},colors:colors(0)}],registrations:[{recordId:'synced:one',enabled:true,palettePhysicalIndex:0,coordinate:{group:1,number:1},outputPath:original,priorOutputHash:hash(bytes)}],discoveredPaths:[renamed,added]});assert(result.diff.some(item=>item.kind==='renamed-file'&&item.newPath===renamed));assert(result.diff.some(item=>item.kind==='added-image'));assert.strictEqual(result.projectMutationPrepared,false);assert.strictEqual(result.deletionInferred,false);fs.writeFileSync(original,encodeIndexedPng({width:1,height:1},Buffer.from([1]),colors(1),{bitDepth:8}));const changed=review({direction:'images-to-project',projectPalettes:[{physicalIndex:0,coordinate:{group:1,number:1},colors:colors(0)}],registrations:[{recordId:'synced:one',enabled:true,palettePhysicalIndex:0,coordinate:{group:1,number:1},outputPath:original,priorOutputHash:hash(bytes)}]});assert(changed.diff.some(item=>item.kind==='changed-swatch-colors'));
  const { proposalFromIndexedImage } = require('../src/palette_reverse_sync_candidate');
  const addedRow = result.diff.find(item => item.kind === 'added-image' && item.path === added);
  assert.strictEqual(addedRow.observedHash, hash(bytes));
  const addedInput = { kind: 'add', coordinate: addedRow.coordinate, filename: added, expectedHash: addedRow.observedHash };
  const readFileSync = fs.readFileSync;
  let reads = 0;
  fs.readFileSync = function (filename, ...args) {
    if (filename === added) reads++;
    return readFileSync.call(this, filename, ...args);
  };
  try {
    const proposal = proposalFromIndexedImage(addedInput);
    assert.strictEqual(reads, 1, 'the proposal decodes the same bytes that it verified');
    assert.deepStrictEqual(proposal.colors, colors(0));
    assert.strictEqual(proposal.sourceHash, addedRow.observedHash);
  } finally {
    fs.readFileSync = readFileSync;
  }
  fs.writeFileSync(added, Buffer.from('changed after review'));
  assert.throws(() => proposalFromIndexedImage(addedInput), /Run gallery sync review again/);
  fs.rmSync(added);
  assert.throws(() => proposalFromIndexedImage(addedInput), /Run gallery sync review again/);

  const changedRow = changed.diff.find(item => item.kind === 'changed-swatch-colors');
  const changedInput = { kind: 'colors', physicalIndex: 0, filename: original, expectedHash: changedRow.observedHash };
  assert.deepStrictEqual(proposalFromIndexedImage(changedInput).colors, colors(1));
  fs.writeFileSync(original, bytes);
  assert.throws(() => proposalFromIndexedImage(changedInput), /Run gallery sync review again/);
  const outbound = { direction: 'both', projectPalettes: [{ physicalIndex: 0, colors: colors(2) }],
    registrations: [{ recordId: 'synced:one', palettePhysicalIndex: 0, coordinate: { group: 1, number: 1 }, outputPath: original, priorOutputHash: hash(bytes) }] };
  const outgoing = review(outbound);
  assert.strictEqual(outgoing.summary.projectChanged, 1);
  assert.strictEqual(outgoing.diff[0].kind, 'project-palette-changed');
  assert.strictEqual(outgoing.diff[0].requiresExportReview, true);
  assert.strictEqual(outgoing.diff[0].observedHash, hash(bytes));
  assert.strictEqual(outgoing.projectMutationPrepared, false);
  assert.strictEqual(review({ ...outbound, direction: 'images-to-project' }).summary.projectChanged, 0);
  assert.deepStrictEqual(fs.readFileSync(original), bytes);

}finally{fs.rmSync(root,{recursive:true,force:true})}console.log('Palette gallery sync reviewed diff covers add/change/rename/missing without inferred deletion or project mutation');
