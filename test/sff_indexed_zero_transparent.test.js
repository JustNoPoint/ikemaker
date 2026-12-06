'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { encodeIndexedPng, readIndexedPng } = require('../src/palette_indexed_png');
const { exactImagePalette } = require('../src/sff_exact_image_palette');
const { analyzeExactMaster, materializeExactMaster } = require('../src/sff_master_intake');

const teal = [0, 245, 186, 255], red = [200, 0, 0, 255];
const palette = rows => Array.from({ length: 256 }, (_, i) => rows[i] || [0, 0, 0, 255]);
// An indexed sprite whose key colour at index 0 has no tRNS transparency.
const sprite = encodeIndexedPng({ width: 3, height: 1 }, Buffer.from([0, 1, 0]), palette({ 0: teal, 1: red }));

test('image palette keeps indexes and writes index 0 transparent', () => {
  const exact = exactImagePalette(sprite);
  assert.deepEqual([...exact.indices], [0, 1, 0]);
  assert.equal(exact.colors[0][3], 0);
  assert.equal(readIndexedPng(exact.buffer).colors[0][3], 0);
});

test('master mapping does not match index 0 against opaque copies of the key colour', () => {
  const master = palette({ 0: [0, 245, 186, 0], 5: red, 6: teal, 7: teal });
  const plan = analyzeExactMaster([sprite], master);
  assert.deepEqual([plan.rows.length, plan.ambiguities.length, plan.unmatched.length], [1, 0, 0]);
  assert.deepEqual([...readIndexedPng(materializeExactMaster(plan)[0]).indices], [0, 5, 0]);
});

test('the same colour at a non-zero index stays visible and still needs a choice', () => {
  const visible = encodeIndexedPng({ width: 2, height: 1 }, Buffer.from([0, 2]), palette({ 0: teal, 2: teal }));
  const plan = analyzeExactMaster([visible], palette({ 0: [0, 245, 186, 0], 6: teal, 7: teal }));
  assert.deepEqual(plan.ambiguities.map(row => [row.pixels, row.candidates]), [[1, [6, 7]]]);
});

test("the SFF's own index 0 colour is written even when the image's is unique", () => {
  const master = palette({ 0: [9, 9, 9, 0], 5: red });
  const written = readIndexedPng(materializeExactMaster(analyzeExactMaster([sprite], master))[0]);
  assert.deepEqual([...written.indices], [0, 5, 0]);
  assert.deepEqual(written.colors[0], [9, 9, 9, 0]);
});

test('nearest colour is applied only on request, and duplicates still need a choice', () => {
  const master = palette({ 0: [0, 0, 0, 0], 1: [10, 10, 10, 255], 3: [190, 0, 0, 255] });
  assert.equal(analyzeExactMaster([sprite], master).unmatched.length, 1);
  const plan = analyzeExactMaster([sprite], master, { nearest: true });
  assert.equal(plan.unmatched.length, 0);
  assert.deepEqual([...readIndexedPng(materializeExactMaster(plan)[0]).indices], [0, 3, 0]);
  const twice = analyzeExactMaster([sprite], palette({ 0: [0, 0, 0, 0], 3: [190, 0, 0, 255], 4: [190, 0, 0, 255] }), { nearest: true });
  assert.deepEqual(twice.ambiguities.map(row => row.candidates), [[3, 4]]);
});
