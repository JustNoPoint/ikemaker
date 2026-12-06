'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const zlib = require('node:zlib');
const { rgbaPng } = require('../src/sff_reader');
const { crc32, encodeIndexedPng, readIndexedPng } = require('../src/palette_indexed_png');
const { exactImagePalette } = require('../src/sff_exact_image_palette');
const { planQuickIndex, materializeQuickIndex } = require('../src/sff_quick_index');
const { createQuickIndexReview, stageQuickIndex } = require('../src/sff_quick_index_intake');
const { compactSourceMetadata, resolveQuickIndexRows } = require('../src/sff_quick_index_admission');
const { decodePng } = require('../src/palette_index_organizer_model');

const red = [255, 0, 0, 255], blue = [0, 0, 255, 255], green = [0, 255, 0, 255];
const gray = [8, 8, 8, 255], hidden = [11, 24, 55, 0];
const alpha = { transparency: { mode: 'alpha' } };
const png = (pixels, width = pixels.length) => rgbaPng(width, pixels.length / width, Buffer.from(pixels.flat()));

test('a Workshop permutation preserves converted RGBA, transparent index 0, and independently indexed source bytes', () => {
  const partial = [90, 80, 50, 128];
  const embedded = Array.from({ length: 256 }, (_, index) => index === 1 ? blue : [0, 0, 0, 0]);
  const indexedPng = encodeIndexedPng({ width: 2, height: 1 }, Buffer.from([1, 0]), embedded);
  const admission = {
    paths: ['first.png', 'existing.png', 'last.png'],
    admittedBuffers: [png([red, hidden, partial]), indexedPng, png([partial, blue, red])],
    sourceProvenance: [null, null, null]
  };
  const options = { sourceIds: ['first', 'existing', 'last'], settings: alpha, supportsPartialAlpha: true,
    destination: { intent: 'write', paletteGroup: 4 }, occupiedPalettes: new Set(['4,0','4,1']) };
  const before = stageQuickIndex(admission, options);
  assert.throws(() => stageQuickIndex(admission, { ...options, occupiedPalettes: undefined, workshopReview: before.workshopReview }),
    /review its available palette slots/);
  const after = stageQuickIndex(admission, { ...options, workshopReview: { ...before.workshopReview, order: [0,3,2,1] } });
  assert.deepEqual(after.state.placement, { group: 4, number: 2 });
  const original = before.materialize({ token: before.state.token, reviewedPartialAlpha: true });
  const reordered = after.materialize({ token: after.state.token, reviewedPartialAlpha: true });
  try {
    assert.deepEqual(reordered.admittedBuffers[1], indexedPng);
    for (const ordinal of [0, 2]) {
      assert.deepEqual(decodePng(reordered.admittedBuffers[ordinal]).rgba, decodePng(original.admittedBuffers[ordinal]).rgba);
      assert.notDeepEqual(readIndexedPng(reordered.admittedBuffers[ordinal]).indices, readIndexedPng(original.admittedBuffers[ordinal]).indices);
    }
    assert.equal(readIndexedPng(reordered.admittedBuffers[0]).indices[1], 0);
  } finally {
    original.dispose();
    reordered.dispose();
  }
});

test('Workshop RGB edits require viewing an affected image and distinct approval for its exact output', () => {
  const partial = [20, 30, 40, 128], recolored = [200, 99, 30, 128];
  const admission = {
    paths: ['unaffected.png', 'affected.png'],
    admittedBuffers: [png([blue, hidden]), png([partial, blue, partial])],
    sourceProvenance: [null, null]
  };
  const options = { sourceIds: ['a', 'b'], settings: alpha, supportsPartialAlpha: true, destination: { intent: 'write' }, occupiedPalettes: new Set() };
  const original = stageQuickIndex(admission, options);
  const workshopReview = { ...original.workshopReview, order: [0,2,1], edits: [{ slot: 2, rgb: recolored.slice(0,3) }] };
  const review = createQuickIndexReview(() => ({ admission, options: { ...options, workshopReview } }));
  const state = review.handle({ action:'quickIndexReview', revision:1 }).state;
  assert.equal(state.recolor.affectedPixels, 2);
  assert.deepEqual(state.items.map(item => item.recoloredPixels), [0,2]);
  assert.deepEqual(state.recolor.changes, [{ index:1, before:partial, after:recolored }]);
  const base = { token:state.token, reviewedPartialAlpha:true };
  const approval = { ...base, recolorToken:state.recolor.token };
  const loadFrame = index => review.handle({ action:'quickIndexFrame', revision:1, token:state.token, index }).frame;
  loadFrame(0);
  assert.throws(() => review.materialize({ quickIndexApproval:approval }), /image affected/);
  const frame = loadFrame(1), readUri = uri => readIndexedPng(Buffer.from(uri.split(',')[1], 'base64'));
  assert.deepEqual(readUri(frame.beforeRecolor).indices, readUri(frame.indexed).indices);
  assert.deepEqual(readUri(frame.beforeRecolor).colors[1], partial);
  assert.deepEqual(readUri(frame.indexed).colors[1], recolored);
  assert.throws(() => review.materialize({ quickIndexApproval:base }), /Explicitly approve/);
  assert.throws(() => review.materialize({ quickIndexApproval:{ ...base, recolorToken:original.state.token } }), /Explicitly approve/);
  const output = review.materialize({ quickIndexApproval:approval });
  try {
    assert.deepEqual(output.admittedBuffers[1], Buffer.from(frame.indexed.split(',')[1], 'base64'));
    assert.equal(readIndexedPng(output.admittedBuffers[0]).colors[0][3], 0);
  } finally { output.dispose(); }
});

test('one exact palette spans both images with stable slot ties and the requested order', () => {
  const buffers = [png([green, hidden, blue, red]), png([blue, gray, green, blue])];
  const orders = {
    'first-occurrence': [green, blue, red, gray],
    hexadecimal: [blue, green, gray, red],
    brightness: [gray, blue, red, green],
    frequency: [blue, green, gray, red],
    hue: [red, green, blue, gray]
  };
  for (const [order, expected] of Object.entries(orders)) {
    const plan = planQuickIndex(buffers, { ...alpha, order });
    assert.equal(plan.review.uniqueColorCount, 4);
    assert.equal(plan.review.slotUse, 5);
    assert.deepEqual(plan.colors.slice(0, 5), [[0, 0, 0, 0], ...expected]);
    const outputs = materializeQuickIndex(plan).map(buffer => readIndexedPng(buffer));
    assert.deepEqual(outputs[0].colors, outputs[1].colors);
    assert.equal(outputs[0].indices[1], 0);
    assert.equal(outputs[0].indices[2], outputs[1].indices[0]);
  }
});

test('each corner uses a single designated source key and exposes any mismatches', () => {
  const images = [png([red, gray, green, blue], 2), png([green, blue, gray, red], 2)];
  for (const [corner, color] of Object.entries({ 'top-left': green, 'top-right': blue, 'bottom-left': gray, 'bottom-right': red })) {
    const plan = planQuickIndex(images, { transparency: { corner, sourceIndex: 1 } });
    assert.deepEqual(plan.review.transparency.swatch, color);
    assert.equal(plan.review.transparency.cornerMismatches[0].sourceIndex, 0);
    assert.deepEqual(plan.colors[0], [...color.slice(0, 3), 0]);
    assert.deepEqual(plan.review.imageStats.map(row => row.keyedPixels), [1, 1]);
  }
  const defaults = planQuickIndex(images);
  assert.equal(defaults.review.transparency.corner, 'top-left');
  assert.equal(defaults.review.transparency.sourceIndex, 0);
  assert.deepEqual(defaults.review.transparency.swatch, red);
});

test('hidden RGB in a fully transparent sampled corner never erases visible artwork', () => {
  const visible = [...hidden.slice(0, 3), 255];
  const plan = planQuickIndex([png([hidden, visible]), png([visible, red])]);
  assert.equal(plan.review.transparency.alphaFallback, true);
  assert.match(plan.review.warnings.join(' '), /ignores the hidden corner RGB/);
  assert.deepEqual([...plan.images[0].indices], [0, 1]);
});

test('edge-connected keying retains a separated interior color and preserves source alpha', () => {
  const near = [254, 0, 0, 255];
  const pixels = Array(25).fill(blue);
  pixels[0] = near;
  pixels[6] = hidden;
  pixels[12] = red;
  const images = [png(pixels, 5)];
  const transparency = { mode: 'explicit', color: red.slice(0, 3), tolerance: 1 };
  const global = planQuickIndex(images, { transparency });
  const edge = planQuickIndex(images, { transparency: { ...transparency, scope: 'edge-connected' } });
  assert.equal(global.review.imageStats[0].keyedPixels, 2);
  assert.equal(edge.review.imageStats[0].keyedPixels, 1);
  assert.equal(edge.images[0].indices[0], 0);
  assert.equal(edge.images[0].indices[6], 0);
  assert.notEqual(edge.images[0].indices[12], 0);
});

test('partial alpha is retained only after review and output support', () => {
  const edge = [255, 0, 0, 128];
  const plan = planQuickIndex([png([red, edge, hidden])], alpha);
  assert.equal(plan.review.uniqueColorCount, 2);
  assert.equal(plan.review.retainedPartialAlphaPixels, 1);
  assert.throws(() => materializeQuickIndex(plan, { reviewedPartialAlpha: true }), /cannot preserve/);
  assert.throws(() => materializeQuickIndex(plan, { supportsPartialAlpha: true }), /Review partial/);
  const [output] = materializeQuickIndex(plan, { supportsPartialAlpha: true, reviewedPartialAlpha: true });
  assert.deepEqual(readIndexedPng(output).colors[2], edge);

  const keyed = planQuickIndex([png([red, edge, hidden])]);
  assert.equal(keyed.review.imageStats[0].keyedPartialAlphaPixels, 1);
  assert.equal(keyed.review.retainedPartialAlphaPixels, 0);
  assert.throws(() => materializeQuickIndex(keyed), /Review partial/);
  assert.deepEqual([...readIndexedPng(materializeQuickIndex(keyed, { reviewedPartialAlpha: true })[0]).indices], [0, 0, 0]);
});

test('capacity is measured on the union and overflow produces no staged outputs', () => {
  const many = Array.from({ length: 255 }, (_, i) => [i, 25, 45, 255]);
  const full = planQuickIndex([png(many.slice(0, 130)), png(many.slice(130))], alpha);
  assert.equal(full.review.slotUse, 256);
  assert.equal(full.images[1].indices.at(-1), 255);
  const overflow = planQuickIndex([png(many), png([blue, green, many[0]])], alpha);
  assert.equal(overflow.review.slotUse, 258);
  assert.equal(overflow.colors, null);
  assert.deepEqual(overflow.images, []);
  assert.throws(() => materializeQuickIndex(overflow), /257 visible RGBA colors/);
});

function pngWithTransparencyKey(colorType, scanline, key) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = colorType;
  const chunk = (type, bytes = Buffer.alloc(0)) => {
    const payload = Buffer.concat([Buffer.from(type), bytes]), result = Buffer.alloc(bytes.length + 12);
    result.writeUInt32BE(bytes.length);
    payload.copy(result, 4);
    result.writeUInt32BE(crc32(payload), result.length - 4);
    return result;
  };
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header), chunk('tRNS', Buffer.from(key)),
    chunk('IDAT', zlib.deflateSync(Buffer.from([0, ...scanline]))), chunk('IEND')]);
}

test('RGB and grayscale tRNS pixels reach transparent index 0 in Quick and existing intake', () => {
  const images = [pngWithTransparencyKey(2, [1, 2, 3, 3, 2, 1], [0, 1, 0, 2, 0, 3]),
    pngWithTransparencyKey(0, [33, 34], [0, 33])];
  const plan = planQuickIndex(images, alpha);
  assert.equal(plan.review.uniqueColorCount, 2);
  for (const image of images) assert.deepEqual([...exactImagePalette(image).indices], [0, 1]);
  materializeQuickIndex(plan).forEach((buffer, index) => assert.deepEqual([...readIndexedPng(buffer).indices], [0, index + 1]));
});

test('already-indexed PNG continues to use its existing slot identities', () => {
  const colors = Array.from({ length: 256 }, () => [0, 0, 0, 0]);
  colors[7] = red;
  colors[9] = red;
  const buffer = encodeIndexedPng({ width: 3, height: 1 }, Buffer.from([0, 9, 7]), colors);
  const exact = exactImagePalette(buffer);
  assert.equal(exact.converted, false);
  assert.deepEqual([...exact.indices], [0, 9, 7]);
  assert.throws(() => planQuickIndex([buffer], alpha), /existing index or remap/);
});

test('ordered Creator admission preserves skipped gaps, renumbering, and overrides before indexing', () => {
  const make = id => ({ id, name: `${id}.png`, width: 5, height: 5 });
  const draft = { sources: ['second', 'skip', 'first'].map(make), existingIdentities: ['70,12'], configuration: {
    group: 70, startIndex: 11, collisionPolicy: 'skip', cropMode: 'before-axis', overrides: { first: { cropMode: 'after-axis' } }
  } };
  const selected = ['first', 'skip', 'second'];
  const resolved = resolveQuickIndexRows(draft, selected);
  assert.deepEqual(resolved.finalRows.map(({ ordinal, identity, cropMode }) => [ordinal, identity, cropMode]), [[2, '70,11', 'before-axis'], [0, '70,13', 'after-axis']]);
  assert.deepEqual(resolved.skipped, [{ ordinal: 1, identity: '70,12' }]);
  draft.configuration.collisionPolicy = 'next-free';
  assert.deepEqual(resolveQuickIndexRows(draft, selected).finalRows.map(row => row.identity), ['70,11', '70,13', '70,14']);
  draft.configuration.collisionPolicy = 'stop';
  assert.throws(() => resolveQuickIndexRows(draft, selected), /70,12: Destination identity already exists/);
});

test('preview is the actual post-key crop, and skipped sources and original PNG slot IDs stay outside its shared palette', () => {
  const path = require('node:path');
  const colors = Array.from({ length: 256 }, () => [0, 0, 0, 0]);
  colors[7] = green;
  const indexed = encodeIndexedPng({ width: 1, height: 1 }, Buffer.from([7]), colors);
  const paths = ['070-015.png', '070-016.png', '070-017.png'].map(name => path.resolve(name));
  const admission = { paths, admittedBuffers: [png([blue, blue, blue, red], 2), png([green]), indexed], sourceProvenance: [null, null, null] };
  const stage = stageQuickIndex(admission, { sourceIds: ['convert', 'skipped', 'indexed'], finalRows: [{ ordinal: 2, cropMode: 'none' }, { ordinal: 0, cropMode: 'after-axis', identity: '70,15' }] });
  assert.equal(stage.state.review.existingIndexedCount, 1);
  assert.equal(stage.state.review.uniqueColorCount, 1);
  const frame = stage.frame(0), readUri = data => readIndexedPng(Buffer.from(data.split(',')[1], 'base64'));
  assert.equal(frame.identity, '70,15');
  assert.deepEqual([frame.indexedBounds.x, frame.indexedBounds.y], [1, 1]);
  assert.deepEqual([...readUri(frame.indexed).indices], [1]);
  assert.deepEqual(readUri(stage.thumbnails([0])[0].image).colors[1], red);
  const materialized = stage.materialize({ token: stage.state.token });
  try {
    assert.deepEqual([...readIndexedPng(materialized.admittedBuffers[0]).indices], [0, 0, 0, 1]);
    assert.strictEqual(materialized.admittedBuffers[1], admission.admittedBuffers[1]);
    assert.strictEqual(materialized.admittedBuffers[2], indexed);
    assert.equal(compactSourceMetadata(materialized.paths[0], materialized.sourceProvenance[0]).label, '070-015.png');
  } finally { materialized.dispose(); }
});

test('approval binds the current source and numbering, and preview requires fetching real staged pixels', () => {
  let destination = '7,0';
  const admission = { paths: ['source.png'], admittedBuffers: [png([red, blue])], sourceProvenance: [null] };
  const review = createQuickIndexReview(() => ({ admission, options: { sourceIds: ['source'], destination } }));
  const response = review.handle({ action: 'quickIndexReview', revision: 9 });
  const token = response.state.token, message = { previewIndexed: true, quickIndexApproval: { token } };
  assert.throws(() => review.materialize(message), /Open a staged indexed image/);
  assert.match(review.handle({ action: 'quickIndexFrame', revision: 8, token, index: 0 }).error, /changed/);
  assert.ok(review.handle({ action: 'quickIndexFrame', revision: 9, token, index: 0 }).frame.indexed.startsWith('data:image/png;'));
  review.materialize(message).dispose();
  destination = '7,1';
  assert.throws(() => review.materialize({ ...message, previewIndexed: false }), /changed/);
});

test('review uses original source names and GIF ordinal when temporary basenames are identical', () => {
  const path = require('node:path');
  const paths = [path.resolve('first-temp', 'source.png'), path.resolve('second-temp', 'source.png')];
  const sourceProvenance = [{ sourceFile: path.resolve('first-pose.png'), role: 'image' },
    { sourceFile: path.resolve('spin.gif'), role: 'gif-frame', sourceOrdinal: 6 }];
  const stage = stageQuickIndex({ paths, admittedBuffers: [png([red]), png([blue])], sourceProvenance }, { sourceIds: ['one', 'two'] });
  assert.deepEqual(stage.state.items.map(item => item.label), ['first-pose.png', 'spin.gif · Frame 7']);
  assert.equal(stage.state.review.transparency.sourceLabel, 'first-pose.png');
  assert.equal(stage.state.review.transparency.cornerMismatches[0].label, 'spin.gif · Frame 7');
  assert.equal(stage.frame(1).label, 'spin.gif · Frame 7');
});

test('Quick Index playback seals a selected GIF sequence against its reviewed output and source delays', () => {
  const paths=['frame0.png','frame1.png','frame2.png'];
  const sourceProvenance=[40,80,125].map((delayMs,sourceOrdinal)=>({ role:'gif-frame',sourceFile:'pose.gif',sourceByteHash:'source-hash',timingAvailable:true,delayMs,sourceOrdinal }));
  const admission={paths,admittedBuffers:[png([red]),png([blue]),png([green])],sourceProvenance};
  const controller=createQuickIndexReview(()=>({admission,options:{sourceIds:['red','blue','green'],settings:alpha}}));
  const review=controller.handle({action:'quickIndexReview',revision:5}), token=review.state.token;
  const request={action:'quickIndexSequence',revision:5,playbackRequest:1,token,selectedIds:['green','red'],timing:'gif',loop:false};
  const stream=controller.handle(request);
  assert.deepEqual(stream.sequence.frames.map(row=>[row.id,row.position,row.durationMs]),[['red',0,40],['green',2,125]]);
  assert.equal(stream.sequence.totalMs,165);
  assert.equal(stream.sequence.loop,false);
  assert.match(controller.handle({...request,revision:6}).error,/preview changed/);
  assert.match(controller.handle({...request,selectedIds:['blue','missing']}).error,/current staged frames/);
});
