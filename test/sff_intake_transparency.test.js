'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { rgbaPng } = require('../src/sff_reader');
const { decodePng } = require('../src/palette_index_organizer_model');
const { readIndexedPng } = require('../src/palette_indexed_png');
const { analyzeQuickIndex } = require('../src/sff_quick_index');
const T = require('../src/sff_intake_transparency');
const { analyzeExactMaster, materializeExactMaster, reviewExactMaster } = require('../src/sff_master_intake');
const { remapPngToPalette, remapImageToPalette } = require('../src/sff_palette_remap');

const red = [255, 0, 0, 255], blue = [0, 0, 255, 255], green = [0, 255, 0, 255], black = [0, 0, 0, 255];
const hiddenWhite = [255, 255, 255, 0], hiddenTeal = [11, 24, 55, 0], halfRed = [255, 0, 0, 128], halfGreen = [0, 255, 0, 128];
const image = (pixels, width = pixels.length) => ({ width, height: pixels.length / width, rgba: Buffer.from(pixels.flat()) });
const png = (pixels, width = pixels.length) => rgbaPng(width, pixels.length / width, Buffer.from(pixels.flat()));
const palette = entries => { const colors = Array.from({ length: 256 }, () => [0, 0, 0, 255]); colors[0] = [0, 0, 0, 0]; entries.forEach((c, i) => { colors[i + 1] = c; }); return colors; };
const indicesOf = buffer => [...readIndexedPng(buffer).indices];

// 5x5 sprite: green background, blue body, a green interior island and a half-transparent green edge.
function sprite() {
  const p = Array(25).fill(green);
  for (const i of [6, 7, 8, 11, 13, 16, 17, 18]) p[i] = blue;
  p[12] = green;      // interior island of the key color
  p[1] = halfGreen;   // partially transparent background edge
  p[24] = hiddenTeal; // already transparent
  return p;
}

test('mask parity: same keyed pixels and index-0 pixels as Quick Index for every mode', () => {
  const imgs = [image(sprite(), 5), image([green, red, blue, green, black, green, red, green, blue], 3)];
  const settings = [
    { mode: 'alpha' },
    ...T.CORNERS.map(corner => ({ mode: 'corner', corner, sourceIndex: 0 })),
    { mode: 'explicit', color: [0, 255, 0], tolerance: 0, scope: 'global' },
    { mode: 'explicit', color: [0, 250, 0], tolerance: 6, scope: 'edge-connected' },
    { mode: 'corner', corner: 'bottom-right', sourceIndex: 0, scope: 'edge-connected' } // hidden corner → alpha fallback
  ];
  for (const s of settings) {
    const quick = analyzeQuickIndex(imgs, { transparency: s }), shared = T.applyTransparencyMask(imgs, s);
    assert.deepEqual(shared.stats.map(r => r.keyedPixels), quick.review.imageStats.map(r => r.keyedPixels), JSON.stringify(s));
    assert.deepEqual(shared.stats.map(r => r.keyedPartialAlphaPixels), quick.review.imageStats.map(r => r.keyedPartialAlphaPixels));
    assert.equal(shared.plan.alphaFallback === true, quick.review.transparency.alphaFallback === true);
    shared.images.forEach((masked, i) => {
      const zero = [...quick.images[i].indices].map(v => v === 0), transparent = [];
      for (let at = 3; at < masked.rgba.length; at += 4) transparent.push(masked.rgba[at] === 0);
      assert.deepEqual(transparent, zero, 'index 0 ⇔ transparent after mask: ' + JSON.stringify(s));
    });
  }
});

test('mask is pure, keeps RGB evidence and keeps interior islands with edge-connected scope', () => {
  const src = image(sprite(), 5), before = Buffer.from(src.rgba);
  const global = T.applyTransparencyMask([src], { mode: 'explicit', color: [0, 255, 0] });
  const edge = T.applyTransparencyMask([src], { mode: 'explicit', color: [0, 255, 0], scope: 'edge-connected' });
  assert.ok(src.rgba.equals(before), 'input not mutated');
  assert.equal(global.images[0].rgba[12 * 4 + 3], 0, 'global key removes the interior island');
  assert.equal(edge.images[0].rgba[12 * 4 + 3], 255, 'edge-connected keeps the interior island');
  assert.deepEqual([...edge.images[0].rgba.subarray(0, 3)], [0, 255, 0], 'RGB kept for evidence');
  assert.equal(edge.totals.keyedPartialAlphaPixels, 1);
  assert.ok(global.warnings.some(w => /inside the image/.test(w)));
  assert.ok(T.isTransparencyPlan(edge.plan));
  assert.strictEqual(T.applyTransparencyMask([src], edge.plan).plan, edge.plan, 'an issued plan is reused as-is');
});

test('transparent corners compare equal whatever hidden RGB they carry; transparent sample falls back to alpha', () => {
  const a = image([hiddenWhite, red, blue, red], 2), b = image([hiddenTeal, red, blue, red], 2), c = image([green, red, blue, red], 2);
  const plan = T.transparencyPlan([a, b, c], { corner: 'top-left' });
  assert.equal(plan.alphaFallback, true);
  assert.equal(plan.key, null);
  assert.deepEqual(plan.cornerMismatches.map(m => m.sourceIndex), [2]);
  const opaque = T.transparencyPlan([c, a], { corner: 'top-left' });
  assert.deepEqual(opaque.cornerMismatches.map(m => m.sourceIndex), [1]);
  assert.throws(() => T.transparencyPlan([a], { mode: 'nearest' }), /valid transparency mode/);
  assert.throws(() => T.transparencyPlan([a], { mode: 'explicit', color: [1, 2] }), /exact RGB/);
});

test('exact master: a keyed background is transparent, not an unmatched or visible master color (H2)', () => {
  const master = palette([blue, green]); // green exists in the master as a visible color
  const buffers = [png(sprite().map(p => p === halfGreen ? green : p), 5)];
  const plain = analyzeExactMaster(buffers, master);
  assert.equal(plain.unmatched.length, 0);
  assert.notEqual(indicesOf(materializeExactMaster(plain)[0])[0], 0, 'legacy: background maps to visible green');
  const edge = analyzeExactMaster(buffers, master, { transparency: { mode: 'corner', corner: 'top-left', scope: 'edge-connected' } });
  const out = indicesOf(materializeExactMaster(edge)[0]);
  assert.equal(out[0], 0, 'background keyed to index 0');
  assert.equal(out[12], 2, 'interior island stays visible green');
  assert.ok(out.every((v, i) => v !== 0 || [0, 1, 2, 3, 4, 5, 9, 10, 14, 15, 19, 20, 21, 22, 23, 24].includes(i)), 'no body pixel became index 0');
  assert.equal(edge.transparency.totals.keyedPixels, 15);
  // No master color for the background at all: legacy refuses, masked route succeeds.
  const noGreen = palette([blue]);
  assert.equal(analyzeExactMaster(buffers, noGreen).unmatched.length, 1);
  const masked = analyzeExactMaster(buffers, noGreen, { transparency: { mode: 'explicit', color: [0, 255, 0] } });
  assert.equal(masked.unmatched.length, 0);
  assert.ok(indicesOf(materializeExactMaster(masked)[0]).every((v, i) => (v === 0) === (sprite()[i] !== blue)));
});

test('exact master: keyed partial alpha requires explicit review; retained partial alpha is reported (M1)', async () => {
  const master = palette([blue, halfRed]);
  const buffers = [png(sprite().map(p => p === green ? hiddenTeal : p).map((p, i) => i === 12 ? halfRed : p), 5)];
  const keyed = analyzeExactMaster(buffers, master, { transparency: { mode: 'explicit', color: [0, 255, 0] } });
  assert.equal(keyed.partialAlpha.keyedPartialAlphaPixels, 1);
  assert.equal(keyed.partialAlpha.retainedPartialAlphaPixels, 1);
  assert.throws(() => materializeExactMaster(keyed), /Review partial transparency.*1 keyed to transparent/);
  const out = indicesOf(materializeExactMaster(keyed, {}, { reviewedPartialAlpha: true })[0]);
  assert.equal(out[1], 0);
  assert.equal(out[12], 2, 'retained partial alpha keeps its exact master entry');
  const api = { window: { showQuickPick: async () => { throw Error('no ambiguity expected'); } } };
  await assert.rejects(reviewExactMaster(api, buffers, master, '1,1', { transparency: { mode: 'explicit', color: [0, 255, 0] } }), /Review partial/);
  const reviewed = await reviewExactMaster(api, buffers, master, '1,1', { transparency: { mode: 'explicit', color: [0, 255, 0] }, reviewedPartialAlpha: true });
  assert.equal(reviewed.transparency.totals.keyedPixels, 1);
  // Legacy calls (no transparency) are unchanged: the half-transparent key edge is simply unmatched.
  assert.throws(() => materializeExactMaster(analyzeExactMaster(buffers, master)), /do not exactly match/);
});

test('nearest remap: transparent pixels stay transparent even when hidden RGB is near a visible entry', () => {
  const colors = palette([[250, 250, 250, 255], red]);
  const result = remapPngToPalette(png([hiddenWhite, red]), colors);
  assert.deepEqual(indicesOf(result.buffer), [0, 2]);
  assert.equal(result.transparentChanged, 0);
  // A palette without any transparent entry still reports the change instead of hiding it.
  const opaque = colors.map(c => [...c]); opaque[0][3] = 255;
  assert.equal(remapPngToPalette(png([hiddenWhite, red]), opaque).transparentChanged, 1);
});

test('nearest remap: partial-alpha changes are counted and gated; legacy calls report only (M1)', () => {
  const colors = palette([red, blue]);
  const src = png([halfRed, red, blue]);
  const legacy = remapPngToPalette(src, colors);
  assert.equal(legacy.partialAlphaChangedPixels, 1);
  assert.deepEqual(legacy.partialAlpha.changes[0], { source: halfRed, targetIndex: 1, target: red, pixels: 1 });
  assert.throws(() => remapPngToPalette(src, colors, { requirePartialAlphaReview: true }), /1 changed by palette mapping/);
  assert.equal(remapPngToPalette(src, colors, { requirePartialAlphaReview: true, reviewedPartialAlpha: true }).partialAlphaChangedPixels, 1);
  // A palette that holds the exact partial entry changes nothing.
  assert.equal(remapPngToPalette(src, palette([red, blue, halfRed])).partialAlphaChangedPixels, 0);
});

test('nearest remap with shared mask: keyed background → index 0, visible black never → index 0, strict by default', () => {
  const colors = palette([[2, 2, 2, 255], blue]);
  const pixels = [green, green, green, green, black, blue, green, halfGreen, green];
  const decoded = decodePng(png(pixels, 3)), before = Buffer.from(decoded.rgba);
  assert.throws(() => remapImageToPalette(decoded, colors, { transparency: { mode: 'corner' } }), /Review partial transparency/);
  const result = remapImageToPalette(decoded, colors, { transparency: { mode: 'corner' }, reviewedPartialAlpha: true });
  assert.ok(decoded.rgba.equals(before), 'input not mutated');
  const out = indicesOf(result.buffer);
  assert.deepEqual(out.map(v => v === 0), pixels.map(p => p === green || p === halfGreen));
  assert.notEqual(out[4], 0, 'visible black never maps to index 0');
  assert.equal(colors[out[4]][3], 255);
  assert.equal(result.transparency.totals.keyedPixels, 7);
  assert.equal(result.transparentChanged, 0);
  assert.equal(result.partialAlpha.keyedPartialAlphaPixels, 1);
});
