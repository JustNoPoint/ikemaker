'use strict';

// Shared intake transparency mask ("Preserve transparency").
// One definition of which source pixels become transparent, reused by every
// palette route: Quick Index, exact master mapping and nearest-colour remap.
// Rules:
// - Source pixels with alpha 0 stay transparent.
// - Pixels matched by the explicit or corner key become transparent (alpha 0;
//   RGB is kept for evidence only).
// - A sampled corner that is already transparent falls back to the source alpha
//   (no hidden-RGB key).
// - Partial alpha is never thresholded here. Partial alpha that is keyed away,
//   or that a palette route would change, is counted so the caller can require
//   an explicit review.
// Pure functions: inputs are never mutated.

const CORNERS = Object.freeze(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
const MODES = Object.freeze(['alpha', 'corner', 'explicit']);
const SCOPES = Object.freeze(['global', 'edge-connected']);
const MAX_TOLERANCE = 441; // ceil(sqrt(3) * 255)
const rgbInt = ([r, g, b]) => (r << 16) | (g << 8) | b;
const PLANS = new WeakSet();
const issued = plan => { PLANS.add(plan); return plan; };

function assertImages(images) {
  if (!Array.isArray(images) || !images.length || images.some(image => {
    const { width, height, rgba } = image || {};
    return !Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1 ||
      !Buffer.isBuffer(rgba) || rgba.length !== width * height * 4;
  })) throw Error('Transparency review requires decoded RGBA images in final admitted order.');
}

function cornerColor(image, corner) {
  const x = corner.endsWith('right') ? image.width - 1 : 0;
  const y = corner.startsWith('bottom') ? image.height - 1 : 0;
  const start = (y * image.width + x) * 4;
  return [...image.rgba.subarray(start, start + 4)];
}

function transparencyPlan(images, settings = {}) {
  assertImages(images);
  const { mode = 'corner', corner = 'top-left', sourceIndex = 0, color, tolerance = 0, scope = 'global' } = settings || {};
  if (!MODES.includes(mode)) throw Error('Choose a valid transparency mode: existing alpha, corner sample or explicit color.');
  if (mode === 'alpha') return issued(Object.freeze({ mode, key: null, cornerMismatches: Object.freeze([]) }));
  if (!SCOPES.includes(scope) || !Number.isInteger(tolerance) || tolerance < 0 || tolerance > MAX_TOLERANCE) {
    throw Error('Choose a valid transparency scope and RGB distance.');
  }
  if (mode === 'explicit') {
    if (!Array.isArray(color) || color.length !== 3 || color.some(value => !Number.isInteger(value) || value < 0 || value > 255)) {
      throw Error('Choose an exact RGB transparency key.');
    }
    return issued(Object.freeze({ mode, key: Object.freeze([...color]), tolerance, scope, cornerMismatches: Object.freeze([]) }));
  }
  if (!CORNERS.includes(corner) || !Number.isInteger(sourceIndex) || !images[sourceIndex]) {
    throw Error('Choose a valid corner and source image for the transparency sample.');
  }
  const swatch = cornerColor(images[sourceIndex], corner), key = swatch.slice(0, 3);
  // Transparent corners are equal to each other whatever hidden RGB they carry.
  const cornerMismatches = images.map((image, index) => ({ sourceIndex: index, swatch: cornerColor(image, corner) }))
    .filter(item => swatch[3] === 0 ? item.swatch[3] !== 0 : (item.swatch[3] === 0 || rgbInt(item.swatch) !== rgbInt(key)));
  if (swatch[3] === 0) {
    return issued(Object.freeze({ mode, corner, sourceIndex, swatch, key: null, tolerance, scope, cornerMismatches, alphaFallback: true }));
  }
  return issued(Object.freeze({ mode, corner, sourceIndex, swatch, key: Object.freeze(key), tolerance, scope, cornerMismatches }));
}

function keyMatches(rgba, at, plan) {
  const [r, g, b] = plan.key;
  return (rgba[at] - r) ** 2 + (rgba[at + 1] - g) ** 2 + (rgba[at + 2] - b) ** 2 <= plan.tolerance ** 2;
}

// Background-only keying: flood from the border through transparent or
// key-matching pixels. Interior islands of the key colour remain visible.
function edgeMask(image, plan) {
  const { width, height, rgba } = image, size = width * height;
  const reached = new Uint8Array(size), queue = new Uint32Array(size);
  let length = 0;
  const visit = pixel => {
    const at = pixel * 4;
    if (reached[pixel] || (rgba[at + 3] && !keyMatches(rgba, at, plan))) return;
    reached[pixel] = 1;
    queue[length++] = pixel;
  };
  for (let x = 0; x < width; x++) { visit(x); visit(size - width + x); }
  for (let y = 1; y < height - 1; y++) { visit(y * width); visit(y * width + width - 1); }
  for (let head = 0; head < length; head++) {
    const pixel = queue[head], x = pixel % width;
    if (x > 0) visit(pixel - 1);
    if (x + 1 < width) visit(pixel + 1);
    if (pixel >= width) visit(pixel - width);
    if (pixel + width < size) visit(pixel + width);
  }
  return reached;
}

// 1 = visible source pixel removed by the key. Pixels that are already
// transparent are not "keyed".
function keyedMask(image, plan) {
  const size = image.width * image.height, mask = new Uint8Array(size);
  if (!plan.key) return mask;
  const edges = plan.scope === 'edge-connected' ? edgeMask(image, plan) : null;
  for (let pixel = 0, at = 0; pixel < size; pixel++, at += 4) {
    if (!image.rgba[at + 3]) continue;
    if (edges ? edges[pixel] : keyMatches(image.rgba, at, plan)) mask[pixel] = 1;
  }
  return mask;
}

function warningsFor(plan, totals) {
  const warnings = [];
  if (plan.alphaFallback) warnings.push('The sampled corner is already transparent. Existing alpha is used; no hidden color key is applied.');
  if (plan.cornerMismatches.length) warnings.push('Selected images have different colors at the chosen corner. One sampled key applies to the entire batch.');
  if (plan.key && plan.scope === 'global') warnings.push('Global color keying removes matching visible pixels even inside the image.');
  if (totals.keyedPartialAlphaPixels) warnings.push(`${totals.keyedPartialAlphaPixels} partially transparent pixel(s) match the key and become fully transparent. Review before import.`);
  if (totals.retainedPartialAlphaPixels) warnings.push(`${totals.retainedPartialAlphaPixels} partially transparent pixel(s) remain. Confirm the palette route and output preserve them.`);
  return warnings;
}

// Returns masked copies (keyed pixels get alpha 0) plus per-image and batch
// statistics. Accepts settings or an existing plan from transparencyPlan().
function applyTransparencyMask(images, settingsOrPlan = {}) {
  assertImages(images);
  const plan = PLANS.has(settingsOrPlan) ? settingsOrPlan : transparencyPlan(images, settingsOrPlan);
  const totals = { transparentPixels: 0, keyedPixels: 0, partialAlphaPixels: 0, keyedPartialAlphaPixels: 0, retainedPartialAlphaPixels: 0 };
  const masked = [], stats = [];
  for (const image of images) {
    const mask = keyedMask(image, plan), rgba = Buffer.from(image.rgba);
    const row = { transparentPixels: 0, keyedPixels: 0, partialAlphaPixels: 0, keyedPartialAlphaPixels: 0 };
    for (let pixel = 0, at = 3; pixel < mask.length; pixel++, at += 4) {
      const alpha = rgba[at];
      if (!alpha) { row.transparentPixels++; continue; }
      if (alpha < 255) row.partialAlphaPixels++;
      if (mask[pixel]) { row.keyedPixels++; if (alpha < 255) row.keyedPartialAlphaPixels++; rgba[at] = 0; }
    }
    for (const key of Object.keys(row)) totals[key] += row[key];
    stats.push(Object.freeze(row));
    masked.push({ ...image, rgba, keyedMask: mask });
  }
  totals.retainedPartialAlphaPixels = totals.partialAlphaPixels - totals.keyedPartialAlphaPixels;
  return { plan, images: masked, stats: Object.freeze(stats), totals: Object.freeze(totals), warnings: Object.freeze(warningsFor(plan, totals)) };
}

// Counts source pixels whose partial opacity a palette route would change:
// a source alpha strictly between 0 and 255 whose assigned palette alpha differs.
function partialAlphaChanges(image, indices, colors) {
  const changes = new Map();
  let pixels = 0;
  for (let pixel = 0, at = 0; pixel < indices.length; pixel++, at += 4) {
    const alpha = image.rgba[at + 3];
    if (alpha === 0 || alpha === 255) continue;
    const target = colors[indices[pixel]];
    if (target[3] === alpha) continue;
    pixels++;
    const source = [...image.rgba.subarray(at, at + 4)], id = `${source.join(',')}>${indices[pixel]}`;
    const row = changes.get(id) || { source, targetIndex: indices[pixel], target: [...target], pixels: 0 };
    row.pixels++;
    changes.set(id, row);
  }
  return { pixels, changes: [...changes.values()].sort((a, b) => b.pixels - a.pixels) };
}

// Gate used before materializing any route output. Throws unless every partial
// alpha change (keyed or remapped) was explicitly reviewed.
function assertPartialAlphaReviewed(summary, { reviewedPartialAlpha = false } = {}) {
  const keyed = summary?.keyedPartialAlphaPixels || 0, changed = summary?.partialAlphaChangedPixels || 0;
  if ((keyed || changed) && reviewedPartialAlpha !== true) {
    const parts = [keyed ? `${keyed} keyed to transparent` : '', changed ? `${changed} changed by palette mapping` : ''].filter(Boolean).join(', ');
    throw Error(`Review partial transparency before import: ${parts}. Partial alpha was not thresholded or discarded silently.`);
  }
  return true;
}

module.exports = {
  CORNERS, MODES, SCOPES, MAX_TOLERANCE,
  cornerColor, transparencyPlan, isTransparencyPlan: plan => PLANS.has(plan), keyMatches, edgeMask, keyedMask, applyTransparencyMask,
  partialAlphaChanges, assertPartialAlphaReviewed
};
