'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { rgbaPng } = require('../src/sff_reader');
const { readIndexedPng8 } = require('../src/sff_png8_source');
const { prepareCompactLayerConversion, compactLayerDestination } = require('../src/sff_compact_layer_conversion_review');

test('compact layers exclude background and skipped pages, bind stepped IDs and preserve True Color', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-compact-layer-review-'));
  try {
    const ids = ['base', 'hat', 'background', 'skipped'];
    const pixels = [[255, 0, 0, 255], [20, 40, 60, 128], [1, 2, 3, 255], [0, 255, 0, 255]];
    const admission = { paths: ids.map(id => path.join(directory, id + '.png')),
      admittedBuffers: pixels.map(color => rgbaPng(1, 1, Buffer.from(color))),
      sourceProvenance: ids.map((id, index) => ({ role: 'separate-layer', sourceFile: 'fixture.psd', sourceLabel: id, sourceOrdinal: index, sequenceOrdinal: 2 })) };
    const message = { sourceIds: ids, conversionDestination: 'write', group: 100, startIndex: 3, numberingMode: 'stepped', cropMode: 'after-axis',
      layerPlan: ids.map((id, index) => ({ key: id, sourceIds: [id], slot: [0, 4, 'background', 'skip'][index], palette: index === 1 ? 'true-color' : 'own' })) };
    const archive = { palettes: [], sprites: [] };
    const result = prepareCompactLayerConversion(message, admission, archive, directory);
    assert.deepEqual(result.sources.map(source => source.id), ['base', 'hat']);
    assert.deepEqual(result.finalRows, [
      { ordinal: 0, identity: '100,23', cropMode: 'after-axis' },
      { ordinal: 1, identity: '40100,23', cropMode: 'none' }
    ]);
    assert.equal(result.sources[1].prepared, null);
    assert.deepEqual(result.sources[1].original, admission.admittedBuffers[1]);
    const indexed = readIndexedPng8(result.sources[0].prepared);
    assert.deepEqual(indexed.colors[0], [1, 2, 3, 0]);
    assert.deepEqual(indexed.colors[indexed.indices[0]], pixels[0]);
    assert.throws(() => prepareCompactLayerConversion(message, admission, { ...archive, sprites: [{ group: 100, number: 23 }] }, directory), /100,23/);
    assert.throws(() => prepareCompactLayerConversion({ ...message, conversionDestination: 'stage' }, admission, archive, directory), /Write SFF/);
    assert.throws(() => compactLayerDestination({ sequenceOrdinal: 2 }, 4, { ...message, group: 30000 }), /range/);
    assert.throws(() => compactLayerDestination({ sequenceOrdinal: 65535 }, 0, message), /range/);
  } finally {
    assert.equal(path.dirname(path.resolve(directory)), path.resolve(os.tmpdir()));
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
