'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { rgbaPng, indexedSourcePng } = require('../src/sff_reader');
const { readIndexedPng8 } = require('../src/sff_png8_source');
const { stageConversionReview } = require('../src/sff_conversion_review');

const clear = [0, 0, 0, 0];
const red = [255, 0, 0, 255];
const blue = [0, 0, 255, 255];
const table = (...visible) => Array.from({ length: 256 }, (_, i) => i === 0 ? clear : visible[i - 1] || clear);
const original = color => rgbaPng(2, 1, Buffer.from([...clear, ...color]));
const numbered = (colors, index) => indexedSourcePng(2, 1, Buffer.from([0, index]), colors);
const previewBytes = uri => Buffer.from(uri.split(',')[1], 'base64');
const binding = () => ({ writer: 'ikemaker', targetRevision: 'archive-hash', settings: { mode: 'nearest', tolerance: 8 } });

test('compares only converted sources in the final review order with their actual output palette and crop', () => {
  const first = { id: 'first', label: 'red artwork', original: original(red), prepared: numbered(table(red), 1) };
  const second = { id: 'second', label: 'blue artwork', original: original(blue), prepared: numbered(table(blue), 1) };
  const existing = { id: 'existing', original: numbered(table(red), 1) };
  const untouched = { id: 'true-color', original: original(blue), prepared: null };
  const sources = [first, second, existing, untouched];
  const finalRows = [
    { ordinal: 2, identity: '10,8' }, { ordinal: 1, identity: '10,9', cropMode: 'before-axis' },
    { ordinal: 3, identity: '10,10' }, { ordinal: 0, identity: '10,11' },
  ];
  const prepared = stageConversionReview({ sources, finalRows, binding: binding() });
  assert.deepEqual(prepared.state.items.map(row => [row.id, row.index, row.identity]), [['second', 1, '10,9'], ['first', 0, '10,11']]);
  const beforeAfter = prepared.frame(0);
  assert.deepEqual(previewBytes(beforeAfter.original), second.original);
  assert.equal(beforeAfter.admittedIndex, 1);
  assert.equal(beforeAfter.indexedBounds.x, 1);
  const result = readIndexedPng8(previewBytes(beforeAfter.indexed));
  assert.deepEqual([...result.indices], [1]);
  assert.deepEqual(result.colors[1], blue);
  assert.deepEqual(beforeAfter.palette[1], blue);
  assert.deepEqual(prepared.frame(1).palette[1], red);
  assert.equal(stageConversionReview({ sources: [existing, untouched], finalRows: [{ ordinal: 0 }, { ordinal: 1 }], binding: binding() }), null);

  const shared = table(red, blue);
  const sharedStage = stageConversionReview({
    sources: [{ ...first, prepared: numbered(shared, 1) }, { ...second, prepared: numbered(shared, 2) }],
    finalRows: [{ ordinal: 0 }, { ordinal: 1 }], binding: binding(),
  });
  assert.deepEqual(sharedStage.frame(0).palette, sharedStage.frame(1).palette);
  assert.deepEqual([...readIndexedPng8(previewBytes(sharedStage.frame(1).indexed)).indices], [0, 2]);
});

test('requires a viewed staged frame and rejects source, output, writer, target, setting and numbering drift', () => {
  const input = { sources: [{ id: 'first', original: original(red), prepared: numbered(table(red), 1) }],
    finalRows: [{ ordinal: 0, identity: '10,8' }], binding: binding() };
  const stage = stageConversionReview(input);
  const approval = { token: stage.state.token };
  stage.page(0);
  assert.throws(() => stage.assertCurrent(approval, input), /current staged indexed output/);
  stage.frame(0);
  stage.assertCurrent(approval, { ...input, binding: { settings: binding().settings, targetRevision: 'archive-hash', writer: 'ikemaker' } });
  for (const changed of [
    { sources: [{ ...input.sources[0], original: original(blue) }] },
    { sources: [{ ...input.sources[0], prepared: numbered(table(blue), 1) }] },
    { binding: { ...input.binding, writer: 'sprmake2' } },
    { binding: { ...input.binding, targetRevision: 'changed-archive' } },
    { binding: { ...input.binding, settings: { mode: 'nearest', tolerance: 2 } } },
    { finalRows: [{ ordinal: 0, identity: '10,9' }] },
    { finalRows: [{ ordinal: 0, identity: '10,8', cropMode: 'after-axis' }] },
  ]) {
    assert.throws(() => stage.assertCurrent(approval, { ...input, ...changed }), /current staged indexed output/);
  }
  assert.throws(() => stage.assertCurrent({ token: 'old-token' }, input), /current staged indexed output/);
  input.sources[0].prepared[input.sources[0].prepared.length - 1] ^= 1;
  assert.throws(() => stage.frame(0), /Staged source or output changed/);
});

test('pages the full batch without a preview-count cap or admitting extra rows', () => {
  const png = original(red);
  const indexed = numbered(table(red), 1);
  const sources = Array.from({ length: 30 }, (_, index) => ({ id: 'id-' + index, original: png, prepared: indexed }));
  const finalRows = sources.map((_, ordinal) => ({ ordinal })).slice(0, 27);
  const stage = stageConversionReview({ sources, finalRows, binding: binding() });
  assert.equal(stage.state.pageCount, 3);
  assert.deepEqual([0, 1, 2].map(page => stage.page(page).length), [12, 12, 3]);
  assert.equal(stage.page(2).at(-1).id, 'id-26');
  assert.throws(() => stage.page(3), /one page/);
  assert.throws(() => stage.frame(27), /current staged conversion frame/);
});

test('reversed output previews the stored RGB table while sealing the unchanged prepared PNG', () => {
  const colors = table([31, 63, 95, 128]);
  colors[254] = [201, 91, 17, 0];
  const prepared = numbered(colors, 1);
  const input = { sources: [{ id: 'first', original: original(red), prepared }],
    finalRows: [{ ordinal: 0, identity: '10,8', cropMode: 'after-axis', paletteTableOrder: 'reversed' }], binding: binding() };
  const stage = stageConversionReview(input);
  const frame = stage.frame(0);
  const output = readIndexedPng8(previewBytes(frame.indexed));
  assert.equal(frame.indexedBounds.x, 1);
  assert.deepEqual([...output.indices], [1]);
  assert.deepEqual(output.colors[1], [201, 91, 17, 128]);
  assert.deepEqual(frame.palette[1], output.colors[1]);
  assert.deepEqual(frame.transparency, { transparentPixels: 0, partialAlphaPixels: 1, totalPixels: 1, index0Alpha: 0 });
  assert.deepEqual(readIndexedPng8(prepared).colors[1], [31, 63, 95, 128]);
  const approval = { token: stage.state.token };
  stage.assertCurrent(approval, input);
  assert.throws(() => stage.assertCurrent(approval, {
    ...input, finalRows: [{ ...input.finalRows[0], paletteTableOrder: 'index' }],
  }), /current staged indexed output/);
});
