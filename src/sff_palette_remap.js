'use strict';

const zlib = require('zlib');
const { decodePng } = require('./palette_index_organizer_model');
const { crc32 } = require('./sff_png8_source');
const { applyTransparencyMask, partialAlphaChanges, assertPartialAlphaReviewed } = require('./sff_intake_transparency');

function chunk(type, data) {
  const name = Buffer.from(type), result = Buffer.alloc(data.length + 12);
  result.writeUInt32BE(data.length, 0); name.copy(result, 4); data.copy(result, 8);
  result.writeUInt32BE(crc32(Buffer.concat([name, data])), data.length + 8); return result;
}

function encodeIndexed(width, height, indices, colors) {
  const padded = colors.map(color => color.map(channel => Math.max(0, Math.min(255, Math.round(Number(channel) || 0)))));
  if (padded.length !== 256 || padded.some(color => color.length !== 4)) throw new Error('Target SFF palette must contain exactly 256 RGBA colors.');
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y += 1) { const at = y * (width + 1); raw[at] = 0; indices.copy(raw, at + 1, y * width, (y + 1) * width); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 3;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('PLTE', Buffer.from(padded.flatMap(color => color.slice(0, 3)))), chunk('tRNS', Buffer.from(padded.map(color => color[3]))), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function key(color) { return color.join(','); }
function distanceSquared(left, right) {
  const dr = left[0] - right[0], dg = left[1] - right[1], db = left[2] - right[2], da = left[3] - right[3];
  return dr * dr + dg * dg + db * db + da * da * 2;
}

// Legacy buffer entry point. Without options the mapping is unchanged except
// that a fully transparent source pixel now stays transparent when the palette
// has a transparent entry (index 0 preferred). The partial-alpha report fields
// are always present.
function remapPngToPalette(buffer, targetColors, options = {}) {
  return remapImageToPalette(decodePng(buffer), targetColors, options);
}

// options.transparency: shared intake mask (sff_intake_transparency). Keyed
//   pixels become alpha 0 before matching and are reported separately.
// options.requirePartialAlphaReview: throw unless options.reviewedPartialAlpha
//   is true when partial opacity would be keyed away or changed by mapping.
//   Defaults to true when options.transparency is supplied (new intake route)
//   and false otherwise (legacy callers keep report-only behaviour).
function remapImageToPalette(image, targetColors, options = {}) {
  if (!Array.isArray(targetColors) || targetColors.length !== 256 || targetColors.some(color => !Array.isArray(color) || color.length !== 4)) throw new Error('Target SFF palette must contain exactly 256 RGBA colors.');
  const masked = options.transparency ? applyTransparencyMask([image], options.transparency) : null;
  const decoded = masked ? masked.images[0] : image, exact = new Map();
  targetColors.forEach((color, index) => { const id = key(color); if ((index !== 0 || color[3] === 0) && !exact.has(id)) exact.set(id, index); });
  const transparentSlot = targetColors[0][3] === 0 ? 0 : targetColors.findIndex(color => color[3] === 0);
  const cache = new Map(), indices = Buffer.alloc(decoded.width * decoded.height), changedColors = new Map();
  let changedPixels = 0, visibleChangedPixels = 0, totalDistance = 0, maximumDistance = 0, transparentChanged = 0;
  for (let at = 0, pixel = 0; at < decoded.rgba.length; at += 4, pixel += 1) {
    const rgba = [...decoded.rgba.subarray(at, at + 4)], id = key(rgba);
    let target = exact.get(id), distance = 0;
    if (target === undefined) {
      const cached = cache.get(id);
      if (cached) ({ target, distance } = cached);
      else {
        target = 0; distance = Infinity;
        if (rgba[3] === 0 && transparentSlot >= 0) { target = transparentSlot; distance = distanceSquared(rgba, targetColors[target]); }
        else for (let index = 0; index < targetColors.length; index += 1) {
          const candidate = targetColors[index], candidateDistance = distanceSquared(rgba, candidate);
          if (rgba[3] > 0 && index === 0 || rgba[3] === 255 && candidate[3] !== 255) continue;
          if (candidateDistance < distance) { distance = candidateDistance; target = index; if (!distance) break; }
        }
        if (!Number.isFinite(distance)) throw new Error('The selected palette has no eligible opaque index for this visible pixel. Choose a palette that preserves its opacity.');
        cache.set(id, { target, distance }); changedColors.set(id, { source: rgba, targetIndex: target, target: targetColors[target], distance: Math.sqrt(distance) });
      }
      changedPixels += 1; totalDistance += Math.sqrt(distance); maximumDistance = Math.max(maximumDistance, Math.sqrt(distance));
      if ((rgba[3] === 0) !== (targetColors[target][3] === 0)) transparentChanged += 1;
      if (rgba[3] !== 0 || targetColors[target][3] !== 0) visibleChangedPixels += 1;
    }
    indices[pixel] = target;
  }
  const partial = partialAlphaChanges(decoded, indices, targetColors);
  const partialAlpha = Object.freeze({
    keyedPartialAlphaPixels: masked ? masked.totals.keyedPartialAlphaPixels : 0,
    partialAlphaChangedPixels: partial.pixels,
    changes: Object.freeze(partial.changes)
  });
  if (options.requirePartialAlphaReview ?? Boolean(options.transparency)) assertPartialAlphaReviewed(partialAlpha, options);
  return {
    buffer: encodeIndexed(decoded.width, decoded.height, indices, targetColors), width: decoded.width, height: decoded.height,
    lossless: changedPixels === 0, visuallyLossless: visibleChangedPixels === 0 && transparentChanged === 0,
    changedPixels, visibleChangedPixels, totalPixels: indices.length, changedColorCount: changedColors.size,
    averageDistance: changedPixels ? totalDistance / changedPixels : 0, maximumDistance, transparentChanged,
    changes: [...changedColors.values()].sort((left, right) => right.distance - left.distance),
    partialAlphaChangedPixels: partial.pixels, partialAlpha,
    transparency: masked ? { plan: masked.plan, stats: masked.stats[0], totals: masked.totals, warnings: masked.warnings } : null
  };
}

module.exports = { encodeIndexed, distanceSquared, remapPngToPalette, remapImageToPalette };
