'use strict';

const { createHash, randomBytes } = require('node:crypto');
const { stable } = require('./palette_collective_model');
const { cropIndexedPng8 } = require('./sff_crop_source');
const { readIndexedPng8 } = require('./sff_png8_source');
const { colorsForOrder } = require('./act_palette_order');
const { indexedSourcePng } = require('./sff_reader');
const { sourcePreview } = require('./sff_intake_preview');

const PAGE_SIZE = 12;
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const MAX_PNG_BYTES = 32 * 1024 * 1024;
const MAX_PIXELS = 16_000_000;
const hash = value => createHash('sha256').update(value).digest('hex');
const dataUri = buffer => 'data:image/png;base64,' + buffer.toString('base64');

function pngHeader(bytes, limitPreview = true) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 33 || (limitPreview && bytes.length > MAX_PNG_BYTES)
    || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) || bytes.readUInt32BE(8) !== 13 || bytes.toString('ascii', 12, 16) !== 'IHDR') {
    throw Error('Conversion review requires a verified PNG within 32 MB. Turn off the optional preview to use the normal import limits.');
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (!width || !height || (limitPreview && (width > 8192 || height > 8192 || width * height > MAX_PIXELS))) {
    throw Error('Conversion preview is limited to 8192 pixels per side and 16 million pixels. Turn off the optional preview to use the normal import limits.');
  }
  return { width, height, indexed: bytes[25] === 3 };
}

// "prepared" is the full-size indexed PNG produced by the host's already
// selected conversion route. null explicitly leaves the original unconverted.
// The host supplies authoritative final rows and never resolves browser paths.
function sealReview({ sources, finalRows, binding }) {
  if (!Array.isArray(sources) || !Array.isArray(finalRows) || !binding?.targetRevision || !binding?.writer) {
    throw Error('Conversion review needs admitted sources, final sprite rows, and current target and writer evidence.');
  }
  const ids = new Set();
  for (const source of sources) {
    if (typeof source?.id !== 'string' || !source.id || ids.has(source.id)) throw Error('Conversion review source IDs must be unique.');
    ids.add(source.id);
  }
  const rows = [];
  const ordinals = new Set();
  const exactRows = finalRows.map(row => {
    const { ordinal, identity, cropMode = 'none', paletteTableOrder = 'index' } = row;
    const source = sources[ordinal];
    if (!Number.isInteger(ordinal) || !source || ordinals.has(ordinal) || !['none', 'before-axis', 'after-axis'].includes(cropMode)
        || !['index', 'reversed'].includes(paletteTableOrder)) {
      throw Error('The final sprite order, crop or admission changed. Review the output again.');
    }
    ordinals.add(ordinal);
    const { width, height, indexed } = pngHeader(source.original, false);
    const originalHash = hash(source.original);
    const preparedHash = Buffer.isBuffer(source.prepared) ? hash(source.prepared) : null;
    if ((!indexed || source.reviewIndexed === true) && source.prepared !== null) {
      pngHeader(source.original);
      const output = pngHeader(source.prepared);
      if (!output.indexed || source.prepared[24] !== 8 || output.width !== width || output.height !== height) {
        throw Error('Conversion review requires the exact full-size prepared indexed PNG8 before crop.');
      }
      rows.push({ id: source.id, label: String(source.label ?? source.id), identity, index: ordinal, cropMode, width, height, reindexed: indexed,
        original: source.original, prepared: source.prepared, originalHash, preparedHash, paletteTableOrder });
    }
    return { row, id: source.id, originalHash, preparedHash, reviewIndexed: source.reviewIndexed === true };
  });
  return { rows, digest: hash(stable({ binding, exactRows })) };
}

function currentPixels(row, includePalette = false) {
  if (hash(row.original) !== row.originalHash || hash(row.prepared) !== row.preparedHash) {
    throw Error('Staged source or output changed. Review indexed conversion again.');
  }
  const cropped = row.cropMode === 'none' ? null : cropIndexedPng8(row.prepared);
  const prepared = cropped?.buffer ?? row.prepared;
  const reversed = row.paletteTableOrder === 'reversed';
  const decoded = includePalette || reversed ? readIndexedPng8(prepared, { maxPixels: MAX_PIXELS }) : null;
  // The archive writer assigns reversed RGB independently of the sealed source PNG.
  const colors = reversed ? colorsForOrder(decoded.colors, row.paletteTableOrder) : decoded?.colors;
  const buffer = reversed ? indexedSourcePng(decoded.width, decoded.height, decoded.indices, colors) : prepared;
  let transparentPixels = 0, partialAlphaPixels = 0;
  if (includePalette) for (const index of decoded.indices) {
    const alpha = colors[index][3];
    if (alpha === 0) transparentPixels++;
    else if (alpha < 255) partialAlphaPixels++;
  }
  return { buffer, bounds: cropped?.bounds ?? null, palette: includePalette ? colors : null,
    transparency: includePalette ? { transparentPixels, partialAlphaPixels, totalPixels: decoded.indices.length, index0Alpha: colors[0][3] } : null };
}

function stageConversionReview(input) {
  const { rows, digest } = sealReview(input);
  if (!rows.length) return null;
  const token = randomBytes(24).toString('hex');
  const items = rows.map(({ id, label, index, identity, reindexed }) => Object.freeze({ id, label, index, identity, reindexed }));
  const pageCount = Math.ceil(rows.length / PAGE_SIZE);
  const state = Object.freeze({ token, items: Object.freeze(items), pageSize: PAGE_SIZE, pageCount });
  let viewed = false;
  return {
    state,
    frame(position) {
      if (!Number.isInteger(position) || !rows[position]) throw Error('Choose a current staged conversion frame.');
      const row = rows[position];
      const { buffer, bounds, palette, transparency } = currentPixels(row, true);
      const frame = { ...items[position], admittedIndex: row.index, index: position, width: row.width, height: row.height,
        indexedBounds: bounds, palette, transparency, original: dataUri(row.original), indexed: dataUri(buffer) };
      viewed = true;
      return frame;
    },
    page(page) {
      if (!Number.isInteger(page) || page < 0 || page >= pageCount) throw Error('Choose one page of staged conversion thumbnails.');
      const start = page * PAGE_SIZE;
      return rows.slice(start, start + PAGE_SIZE).map((row, offset) => ({ index: start + offset, id: row.id,
        image: sourcePreview(currentPixels(row).buffer) }));
    },
    assertCurrent(approval, current) {
      if (approval?.token !== token || !viewed || sealReview(current).digest !== digest) {
        throw Error('Open the current staged indexed output before applying the reviewed conversion.');
      }
    },
  };
}

module.exports = { stageConversionReview };
