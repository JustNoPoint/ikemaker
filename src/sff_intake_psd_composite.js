'use strict';

const { decodePng } = require('./palette_index_organizer_model');
const { sourceOver } = require('./palette_reduction_model');

const CANVAS_LIMIT = 16_000_000;
const LAYER_PIXEL_LIMIT = 64_000_000;
const MAX_PNG_BYTES = 32 * 1024 * 1024;
const SUPPORTED_COMPOSE = new Set(['', 'over', 'normal', 'src-over', 'source-over']);

function decodePreview(png, remainingPixels) {
  if (remainingPixels < 1) throw Error('PSD composite preview exceeds the decoded layer-pixel limit.');
  const limits = { maximumPixels: Math.min(CANVAS_LIMIT, remainingPixels), maximumFileBytes: MAX_PNG_BYTES };
  if (Buffer.isBuffer(png)) return decodePng(png, limits);
  const prefix = 'data:image/png;base64,';
  if (typeof png !== 'string' || !png.startsWith(prefix) || png.length > prefix.length + Math.ceil(MAX_PNG_BYTES / 3) * 4) {
    throw Error('PSD composite preview requires bounded staged PNG pixels.');
  }
  return decodePng(Buffer.from(png.slice(prefix.length), 'base64'), limits);
}

function drawLayer(canvas, width, height, image, x, y, opacity) {
  const left = Math.max(0, -x);
  const top = Math.max(0, -y);
  const right = Math.min(image.width, width - x);
  const bottom = Math.min(image.height, height - y);
  for (let row = top; row < bottom; row++) {
    for (let col = left; col < right; col++) {
      const from = (row * image.width + col) * 4;
      const alpha = image.rgba[from + 3];
      if (!alpha || opacity === 0) continue;
      const to = ((y + row) * width + x + col) * 4;
      const pixel = image.rgba.subarray(from, from + 4);
      if (alpha === 255 && opacity === 255) {
        canvas.set(pixel, to);
      } else {
        canvas.set(sourceOver([...canvas.subarray(to, to + 4)], [...pixel], opacity), to);
      }
    }
  }
}

// Compose one reviewed PSD frame. Current isolated PSD PNGs have already been
// placed on the document canvas. Layer-local sources may instead pass x/y.
// ImageMagick's isolated PSD extraction can bake layer opacity into alpha.
// Callers must state whether the two staged inputs already include it.
// readFrame must return the original and staged result for the same layer ID.
function composePsdPreviewFrame({ id, width, height, layers }, readFrame) {
  const pixels = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1 || pixels > CANVAS_LIMIT) {
    throw Error('PSD composite preview requires a bounded original canvas.');
  }
  if (!Array.isArray(layers) || layers.length > 128) throw Error('PSD composite preview exceeds the layer limit.');
  const stack = layers.filter(layer => layer.visible !== false && !['background', 'skip'].includes(layer.role))
    .sort((a, b) => a.renderOrder - b.renderOrder);
  const valid = stack.every(layer => typeof layer.id === 'string' && Number.isSafeInteger(layer.renderOrder)
    && ['canvas', 'local'].includes(layer.layout) && (layer.layout === 'canvas' || (Number.isSafeInteger(layer.x) && Number.isSafeInteger(layer.y)))
    && typeof layer.opacityApplied === 'boolean' && Number.isFinite(layer.opacity) && layer.opacity >= 0 && layer.opacity <= 1
    && SUPPORTED_COMPOSE.has(String(layer.compose ?? '').toLowerCase()));
  if (!valid || new Set(stack.map(layer => layer.id)).size !== stack.length || new Set(stack.map(layer => layer.renderOrder)).size !== stack.length) {
    throw Error('PSD composite preview requires exact layer order, geometry, opacity, and a supported blend mode.');
  }

  const original = Buffer.alloc(pixels * 4);
  const indexed = Buffer.alloc(pixels * 4);
  let decodedPixels = 0;
  for (const layer of stack) {
    const frame = readFrame(layer.id);
    if (frame?.id !== layer.id) throw Error('PSD composite preview layer changed. Review this frame again.');
    const x = layer.layout === 'local' ? layer.x : 0;
    const y = layer.layout === 'local' ? layer.y : 0;
    const opacity = layer.opacityApplied ? 255 : Math.round(layer.opacity * 255);
    const bounds = frame.indexedBounds;
    const before = decodePreview(frame.original, LAYER_PIXEL_LIMIT - decodedPixels);
    if (layer.layout === 'canvas' && (before.width !== width || before.height !== height)) {
      throw Error('PSD layer preview no longer matches the original canvas.');
    }
    decodedPixels += before.width * before.height;
    drawLayer(original, width, height, before, x, y, opacity);
    const after = decodePreview(frame.indexed, LAYER_PIXEL_LIMIT - decodedPixels);
    if (bounds ? (!Number.isSafeInteger(bounds.x) || !Number.isSafeInteger(bounds.y) || bounds.x < 0 || bounds.y < 0
      || bounds.width !== after.width || bounds.height !== after.height || bounds.x + bounds.width > before.width || bounds.y + bounds.height > before.height)
      : (after.width !== before.width || after.height !== before.height)) {
      throw Error('Staged PSD layer preview has inconsistent crop bounds.');
    }
    decodedPixels += after.width * after.height;
    drawLayer(indexed, width, height, after, x + (bounds?.x ?? 0), y + (bounds?.y ?? 0), opacity);
  }
  return { id, width, height, original, indexed };
}

module.exports = { composePsdPreviewFrame };
