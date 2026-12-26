'use strict';

const { decodePng } = require('./palette_index_organizer_model');
const { encodeIndexedPng } = require('./palette_indexed_png');
const { hue } = require('./palette_sort');
const { isTransparencyPlan, transparencyPlan, keyedMask } = require('./sff_intake_transparency');

const CAPACITY = 255;
const ORDERS = ['first-occurrence', 'hue', 'hexadecimal', 'brightness', 'frequency'];
const luma = ([r, g, b]) => 299 * r + 587 * g + 114 * b;
const isGray = ([r, g, b]) => r === g && g === b;

function orderColors(rows, order) {
  switch (order) {
    case 'first-occurrence': return rows;
    case 'hexadecimal': return rows.sort((a, b) => a.key - b.key);
    case 'frequency': return rows.sort((a, b) => b.count - a.count || a.key - b.key);
    case 'brightness': return rows.sort((a, b) => luma(a.color) - luma(b.color) || a.key - b.key);
    case 'hue': return rows.sort((a, b) => Number(isGray(a.color)) - Number(isGray(b.color)) ||
      hue(a.color) - hue(b.color) || luma(a.color) - luma(b.color) || a.key - b.key);
  }
}

function analyzeQuickIndex(images, { order = 'first-occurrence', transparency: settings = {} } = {}) {
  if (!Array.isArray(images) || !images.length || images.some(image => {
    const { width, height, rgba } = image || {};
    return !Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1 ||
      !Buffer.isBuffer(rgba) || rgba.length !== width * height * 4;
  })) throw Error('Quick Index requires decoded RGBA images in final admitted order.');
  if (!ORDERS.includes(order)) throw Error('Choose a valid Quick Index palette order.');
  const transparency = isTransparencyPlan(settings) ? settings : transparencyPlan(images, settings);
  const resolved = images.map(image => ({ image, mask: transparency.key ? keyedMask(image, transparency) : null }));
  const counts = new Map();
  let seen;
  let partialAlphaPixels = 0, retainedPartialAlphaPixels = 0;
  const imageStats = resolved.map(({ image, mask }) => {
    let transparentPixels = 0, keyedPixels = 0, partialAlpha = 0, keyedPartialAlpha = 0;
    for (let at = 0, pixel = 0; at < image.rgba.length; at += 4, pixel++) {
      const alpha = image.rgba[at + 3];
      if (!alpha) { transparentPixels++; continue; }
      if (alpha < 255) partialAlpha++;
      if (mask?.[pixel]) {
        keyedPixels++;
        if (alpha < 255) keyedPartialAlpha++;
        continue;
      }
      const color = image.rgba.readUInt32BE(at);
      if (seen) seen.add(color);
      else {
        counts.set(color, (counts.get(color) || 0) + 1);
        if (counts.size > CAPACITY) seen = new Set(counts.keys());
      }
    }
    partialAlphaPixels += partialAlpha;
    retainedPartialAlphaPixels += partialAlpha - keyedPartialAlpha;
    return { transparentPixels, keyedPixels, partialAlphaPixels: partialAlpha, keyedPartialAlphaPixels: keyedPartialAlpha };
  });
  const uniqueColorCount = (seen || counts).size, overflow = uniqueColorCount > CAPACITY;
  const warnings = [];
  if (transparency.cornerMismatches.length) warnings.push(transparency.alphaFallback ? 'Selected images differ at the chosen corner.' : 'Selected images have different colors at the chosen corner. One sampled key applies to the entire batch.');
  if (transparency.alphaFallback) warnings.push('The sampled corner is already transparent. Quick Index preserves source alpha across the batch and ignores the hidden corner RGB.');
  if (transparency.key && transparency.scope === 'global') warnings.push('Global color keying removes matching visible pixels even inside the image.');
  if (partialAlphaPixels) warnings.push('The batch contains partially transparent pixels. Review keyed edges and confirm the output can preserve retained alpha.');
  if (overflow) warnings.push(`${uniqueColorCount} visible RGBA colors require more than ${CAPACITY} slots. Review reduction, an existing master palette, or True Color.`);
  const review = { order, transparency, uniqueColorCount, slotUse: uniqueColorCount + 1, visibleCapacity: CAPACITY,
    imageStats, partialAlphaPixels, retainedPartialAlphaPixels, overflow, warnings };
  if (overflow) return { review, colors: null, images: [] };

  const ordered = orderColors([...counts].map(([key, count]) => ({ key, count,
    color: [key >>> 24, (key >>> 16) & 255, (key >>> 8) & 255, key & 255] })), order);
  const colors = [[...(transparency.key || [0, 0, 0]), 0], ...ordered.map(row => row.color)];
  while (colors.length < 256) colors.push([0, 0, 0, 0]);
  const slots = new Map(ordered.map(({ key }, index) => [key, index + 1]));
  const outputs = resolved.map(({ image, mask }) => {
    const { width, height, rgba } = image, indices = Buffer.alloc(width * height);
    for (let at = 0, pixel = 0; at < rgba.length; at += 4, pixel++) {
      if (rgba[at + 3] && !mask?.[pixel]) indices[pixel] = slots.get(rgba.readUInt32BE(at));
    }
    return { width, height, indices };
  });
  return { review, colors, images: outputs };
}

function planQuickIndex(buffers, settings) {
  const images = buffers.map(buffer => decodePng(buffer));
  if (images.some(image => image.colorType === 3)) throw Error('Quick Index expects conversion sources. Keep the existing index or remap choice for indexed images.');
  return analyzeQuickIndex(images, settings);
}

function materializeQuickIndex(plan, { supportsPartialAlpha = false, reviewedPartialAlpha = false } = {}) {
  if (plan.review.overflow) throw Error(plan.review.warnings.at(-1));
  if (plan.review.retainedPartialAlphaPixels && !supportsPartialAlpha) throw Error('The selected output cannot preserve partial palette alpha. Review the palette or choose a compatible output.');
  if (plan.review.partialAlphaPixels && !reviewedPartialAlpha) throw Error('Review partial transparency before applying Quick Index.');
  return plan.images.map(image => encodeIndexedPng(image, image.indices, plan.colors));
}

module.exports = { analyzeQuickIndex, planQuickIndex, materializeQuickIndex };
