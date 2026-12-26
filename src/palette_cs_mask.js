'use strict';

const { createHash } = require('node:crypto');
const { visibleLayerSwatchIndexes } = require('./palette_visible_layer_colors');

const SCHEMA = 'ikemaker.palette-cs-mask';
const VERSION = 1;
const MAX_PIXELS = 4 * 1024 * 1024;
const MAX_BYTES = Math.ceil(MAX_PIXELS / 6) + 4096;

const sha = value => createHash('sha256').update(value).digest('hex');
const whole = (number, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(number) && number >= 0 && number <= max;
const fingerprint = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const label = value => typeof value === 'string' && value.length > 0 && Buffer.byteLength(value) <= 100 && !/[\x00-\x1f\x7f]/.test(value);

function size(width, height) {
  if (!whole(width, MAX_PIXELS) || !whole(height, MAX_PIXELS) || width < 1 || height < 1 || width * height > MAX_PIXELS) {
    throw Error('Mask dimensions exceed the supported pixel budget.');
  }
  return width * height;
}

function normalizeBinding(value) {
  const { archiveHash, sprite, dataOwnerPhysicalIndex, width, height, indexPlaneHash, layerId, layerPlaneHash } = value || {};
  if (!fingerprint(archiveHash) || !fingerprint(indexPlaneHash) || !fingerprint(layerPlaneHash) || !label(layerId) ||
      !whole(sprite?.physicalIndex) || !whole(sprite?.group, 65535) || !whole(sprite?.number, 65535) ||
      !whole(dataOwnerPhysicalIndex)) throw Error('A named mask requires exact archive, physical sprite and layer evidence.');
  size(width, height);
  return { archiveHash, sprite: { physicalIndex: sprite.physicalIndex, group: sprite.group, number: sprite.number },
    dataOwnerPhysicalIndex, width, height, indexPlaneHash, layerId, layerPlaneHash };
}

function maskBytes(mask, count) {
  if (!(mask instanceof Uint8Array) || mask.length !== count) throw Error('The mask does not match the exact sprite dimensions.');
  const packed = Buffer.alloc(Math.ceil(count / 8));
  for (let pixel = 0; pixel < count; pixel++) {
    const value = mask[pixel];
    if (value > 1) throw Error('A mask must contain only binary selections.');
    if (value) packed[pixel >> 3] |= 1 << (pixel & 7);
  }
  return packed;
}

function namedMask({ name, binding, mask }) {
  const target = normalizeBinding(binding);
  const title = typeof name === 'string' ? name.trim() : '';
  if (!label(title)) throw Error('Name the mask using 1 through 100 UTF-8 bytes without control characters.');
  const count = target.width * target.height;
  const body = { schema: SCHEMA, version: VERSION, name: title, binding: target,
    bits: maskBytes(mask, count).toString('base64') };
  return { ...body, sidecarHash: sha(JSON.stringify(body)) };
}

function parseMask(bytes, currentBinding) {
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_BYTES) throw Error('Mask sidecar exceeds its size limit.');
  const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!input || input.schema !== SCHEMA || input.version !== VERSION ||
      Object.keys(input).length !== 6 || typeof input.bits !== 'string') throw Error('Unsupported named mask sidecar.');
  const binding = normalizeBinding(input.binding), count = binding.width * binding.height;
  const bits = Buffer.from(input.bits, 'base64');
  if (bits.length !== Math.ceil(count / 8) || bits.toString('base64') !== input.bits ||
      count % 8 && (bits.at(-1) >> (count % 8)) !== 0) throw Error('Invalid or noncanonical mask bits.');
  const mask = Uint8Array.from({ length: count }, (_, pixel) => (bits[pixel >> 3] >> (pixel & 7)) & 1);
  const exact = namedMask({ name: input.name, binding, mask });
  if (exact.sidecarHash !== input.sidecarHash) throw Error('Named mask failed its integrity check.');
  if (JSON.stringify(binding) !== JSON.stringify(normalizeBinding(currentBinding))) {
    throw Error('The saved mask belongs to different source pixels or a different layer. Review an explicit mapping first.');
  }
  return { name: exact.name, sidecarHash: exact.sidecarHash, binding, mask };
}

function swatchesInsideMask(layers, width, height, colors, indexMap, mask) {
  const count = size(width, height);
  if (!(mask instanceof Uint8Array) || mask.length !== count) throw Error('The mask does not match the exact sprite dimensions.');
  const offsets = [];
  for (let pixel = 0; pixel < count; pixel++) {
    if (mask[pixel] > 1) throw Error('A mask must contain only binary selections.');
    if (mask[pixel]) offsets.push(pixel);
  }
  if (!offsets.length) return [];
  const visible = layers.filter(layer => layer.visible && layer.opacity > 0);
  if (visible.length * offsets.length > MAX_PIXELS) throw Error('Masked visible layers exceed the palette collection budget.');
  const compact = visible.map(layer => {
    if (layer.pixels?.length !== count) throw Error('A visible layer does not match the exact sprite dimensions.');
    const pixels = Int16Array.from(offsets, pixel => {
      const index = layer.pixels[pixel];
      if (index !== -1 && !whole(index, 255)) throw Error('A visible layer has an unresolved palette index.');
      return index;
    });
    return { ...layer, pixels };
  });
  return visibleLayerSwatchIndexes(compact, offsets.length, 1, colors, indexMap);
}

function maskFromSwatches(indices, width, height, indexes, indexMap) {
  const count = size(width, height);
  if (!ArrayBuffer.isView(indices) || indices.length !== count || !Array.isArray(indexes) || indexes.length > 256 ||
      Array.from(indexes).some(index => !whole(index, 255))) throw Error('Masking requires an exact layer index plane and palette selection.');
  const selected = new Set(indexes.filter(index => index !== 0));
  return Uint8Array.from(indices, index => {
    if (index === -1 || index === 0) return 0;
    if (!whole(index, 255)) throw Error('An unresolved layer index cannot define a mask.');
    const mapped = indexMap ? indexMap[index] : index;
    if (!whole(mapped, 255)) throw Error('An unresolved palette mapping cannot define a mask.');
    return Number(selected.has(mapped));
  });
}

function browserFunctions() {
  return [`const MAX_PIXELS=${MAX_PIXELS};const whole=${whole};`, size, swatchesInsideMask, maskFromSwatches]
    .map(value => String(value)).join('\n');
}

module.exports = { MAX_PIXELS, namedMask, parseMask, swatchesInsideMask, maskFromSwatches, browserFunctions };
