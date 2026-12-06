'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const vm = require('node:vm');
const test = require('node:test');
const { createCreatorRemapReview } = require('../src/sff_creator_remap_review');
const { indexedSourcePng, rgbaPng } = require('../src/sff_reader');
const { readIndexedPng8 } = require('../src/sff_png8_source');
const { remapPngToPalette } = require('../src/sff_palette_remap');

const originalLoad = Module._load;
Module._load = function (request, parent, main) {
  if (request === 'vscode') return { workspace: { getConfiguration: () => ({ get: (_key, fallback) => fallback }) }, window: {} };
  return originalLoad.call(this, request, parent, main);
};
let creator;
try { creator = require('../src/sff_creator_workspace'); } finally { Module._load = originalLoad; }

const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const red = [255, 0, 0, 255];
const clear = [0, 0, 0, 0];
const palette = () => Array.from({ length: 256 }, (_, i) => i === 0 ? clear : i === 1 ? red : [0, 255, 0, 255]);
const png = colors => rgbaPng(colors.length, 1, Buffer.from(colors.flat()));

test('Creator review shows actual remap output and requires fresh viewed output before applying', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-creator-remap-review-'));
  try {
    const filename = path.join(folder, 'image.png'), paletteFile = path.join(folder, 'master.png');
    const original = png([[255, 0, 0, 0], red, [250, 0, 0, 128]]);
    const master = indexedSourcePng(1, 1, Buffer.from([1]), palette());
    fs.writeFileSync(filename, original);
    fs.writeFileSync(paletteFile, master);
    const source = { id: 'source-id', name: 'Sprite', path: filename, byteHash: hash(original) };
    const draft = { sources: [source], configuration: {
      paletteMode: 'temporary', temporaryPalettePath: paletteFile, temporaryPaletteByteHash: hash(master),
      temporaryPaletteId: '4,1', temporaryPaletteTableOrder: 'index',
    } };
    const prepare = (mode = 'ikemaker', reviewed = false) => creator.prepareMarkedPaletteRemap(draft, [source.id], mode, reviewed);
    const review = createCreatorRemapReview(() => prepare());
    const state = review.handle({ type: 'conversionReview', revision: 1 }).state;
    const approval = { previewConversion: true, conversionApproval: { token: state.token } };
    assert.throws(() => review.assertCurrent(approval, prepare().previewInput), /Open the current staged indexed output/);
    assert.match(review.handle({ type: 'conversionFrame', revision: 2, token: state.token, index: 0 }).error, /preview changed/);
    const { frame } = review.handle({ type: 'conversionFrame', revision: 1, token: state.token, index: 0 });
    const bytes = Buffer.from(frame.indexed.split(',')[1], 'base64');
    const remapped = prepare('ikemaker', true);
    assert.deepEqual(bytes, remapped.results[0].remap.buffer);
    assert.deepEqual([...readIndexedPng8(bytes).indices], [0, 1, 1], 'hidden RGB remains transparent; visible pixels stay above slot zero');
    assert.equal(remapped.results[0].remap.partialAlphaChangedPixels, 1);
    const summary = creator.describeMarkedPaletteRemap(remapped.results, '4,1');
    assert.match(summary.detail, /Visible color or opacity changes: 1/);
    assert.match(summary.detail, /Partial transparency changes: 1 pixels/);
    review.assertCurrent(approval, remapped.previewInput);
    assert.throws(() => review.assertCurrent(approval, prepare('sprmake2').previewInput), /current staged indexed output/);
    assert.deepEqual(fs.readFileSync(filename), original);
    assert.deepEqual(fs.readdirSync(folder).sort(), ['image.png', 'master.png'], 'review creates no files');
    fs.writeFileSync(filename, png([red, red, red]));
    assert.throws(() => prepare(), /changed before palette review/);
    fs.writeFileSync(filename, original);
    fs.writeFileSync(paletteFile, indexedSourcePng(1, 1, Buffer.from([2]), palette()));
    assert.throws(() => prepare(), /temporary palette changed/);
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
});

test('remap warning distinguishes hidden RGB replacement from visible changes', () => {
  const hidden = Array.from({ length: 203 }, () => [255, 0, 255, 0]);
  const review = colors => {
    const remap = remapPngToPalette(png(colors), palette(), { transparency: { mode: 'alpha' } });
    return { remap, ...creator.describeMarkedPaletteRemap([{ source: { name: 'Sprite' }, remap }], '1,1') };
  };
  const hiddenOnly = review(hidden);
  assert.equal(hiddenOnly.remap.lossless, false);
  assert.equal(hiddenOnly.remap.visuallyLossless, true);
  assert.equal(hiddenOnly.label, 'Apply Indexed Remap');
  assert.match(hiddenOnly.prompt, /unchanged appearance/);
  assert.match(hiddenOnly.detail, /Visible color or opacity changes: 0/);
  assert.match(hiddenOnly.detail, /Stored RGB changes under fully transparent pixels: 203/);
  assert.doesNotMatch(hiddenOnly.detail, /distance/);

  const mixed = review([...hidden, ...Array.from({ length: 121 }, () => [250, 180, 45, 255])]);
  assert.equal(mixed.label, 'Accept Lossy Remap');
  assert.equal(mixed.remap.visuallyLossless, false);
  assert.match(mixed.detail, /324 of 324 pixels change/);
  assert.match(mixed.detail, /Visible color or opacity changes: 121/);
  assert.match(mixed.detail, /Stored RGB changes under fully transparent pixels: 203/);
  assert.match(mixed.detail, /Maximum visible RGBA distance: 185\.61/);
});

test('generated Creator controls include the remap comparison and parse together', () => {
  const html = creator.html({ draft: creator.defaultDraft(), plan: { rows: [] }, applyState: { enabled: false } });
  assert.match(html, /id="creatorRemapConversionEnabled"/);
  assert.match(html, /Preserve transparency · Existing alpha/);
  const script = html.match(/<script[^>]*>(.*?)<\/script>/s)?.[1];
  assert.ok(script);
  new vm.Script(script);
});
