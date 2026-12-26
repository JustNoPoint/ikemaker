'use strict';
const { createHash } = require('crypto');
const { bindTemplate } = require('./palette_cs_template_binding');
const { encodeIndexedPng, LIMITS } = require('./palette_indexed_png');

const sha = b => createHash('sha256').update(b).digest('hex');
const int = n => Number.isSafeInteger(n);
const fail = m => { throw new Error(m); };

function composeBoundSheet({ archive, plan, sffSource, collective, finalized, paletteIndex = 0 }) {
  const layout = finalized && finalized.outputLayout;
  if (!layout || layout.finalized !== true) fail('outputLayout not finalized');
  const dec = finalized.outputDecorations;
  if (dec != null) {
    const keys = dec && typeof dec === 'object' && !Array.isArray(dec) ? Object.keys(dec) : null;
    const ok = keys && (keys.length === 0 ||
      (keys.length === 1 && keys[0] === 'lines' && Array.isArray(dec.lines) && dec.lines.length === 0));
    if (!ok) fail('unsupported outputDecorations');
  }
  const { width, height } = layout.canvas || {};
  if (!int(width) || !int(height) || width <= 0 || height <= 0) fail('invalid canvas');
  if (width > LIMITS.maximumDimension || height > LIMITS.maximumDimension) fail('canvas exceeds maximumDimension');
  const pixels = width * height;
  if (pixels > LIMITS.maximumPixels) fail('canvas exceeds maximumPixels');
  if ((width + 1) * height > LIMITS.maximumInflated) fail('canvas exceeds maximumInflated');
  const items = layout.items;
  if (!Array.isArray(items) || items.length === 0) fail('empty layout items');
  for (const it of items) {
    if (!it || !int(it.width) || !int(it.height) || it.width <= 0 || it.height <= 0) fail('invalid item size');
    if (!int(it.x) || !int(it.y) || it.x < 0 || it.y < 0) fail('negative item origin');
    if (it.x + it.width > width || it.y + it.height > height) fail('item out of bounds');
  }
  if (!int(paletteIndex) || paletteIndex < 0) fail('invalid paletteIndex');
  const pal = plan.palettes[paletteIndex];
  const auth = plan.paletteAuthority[paletteIndex];
  if (!pal || !auth || !Array.isArray(pal.colors)) fail('unknown palette');
  const colors = pal.colors.map(c => c.slice());
  const count = colors.length;
  if (count < 1 || count > 256 || count !== auth.colorCount) fail('palette count mismatch');
  if (!Array.isArray(colors[0]) || colors[0][3] !== 0) fail('slot zero must be transparent');
  const owner = plan.paletteAuthority[0].effectiveOwnerPhysicalIndex;
  const records = new Map((sffSource.records || []).map(r => [r.physicalIndex, r]));
  const bindings = bindTemplate({ archive, plan, sffSource, collective, layout });
  const byId = new Map(bindings.map(b => [b.imageId, b]));
  const indices = Buffer.alloc(pixels, 0);
  for (const it of items) {
    const b = byId.get(it.imageId);
    if (!b) fail('missing binding for ' + it.imageId);
    const rec = records.get(b.physicalIndex);
    if (!rec || rec.ownerPhysicalIndex !== owner) fail('foreign palette owner');
    const spr = archive.sprites[b.physicalIndex];
    if (!spr || spr.width !== it.width || spr.height !== it.height) fail('sprite/item dimension mismatch');
    if (!Buffer.isBuffer(b.indices) || b.indices.length !== it.width * it.height) fail('bad index plane');
    for (let dy = 0; dy < it.height; dy++) {
      const src = dy * it.width, dst = (it.y + dy) * width + it.x;
      for (let dx = 0; dx < it.width; dx++) {
        const v = b.indices[src + dx];
        if (v === 0) continue;
        if (v >= count) fail('index out of range');
        const t = dst + dx;
        if (indices[t] !== 0) fail('overlapping nonzero pixels');
        indices[t] = v;
      }
    }
  }
  if (finalized.bankCells?.length) {
    for (const cell of finalized.bankCells) {
      if (!colors[cell.index] || !colors[cell.index].every((v,i)=>v===cell.rgba?.[i]))
        fail('Bank swatch colors changed. Refresh the sprite bank.');
    }
    require('./palette_cs_bank_cells').paintCells(indices,width,height,finalized.bankCells,colors);
  }
  const padded = colors.slice();
  while (padded.length < 256) padded.push([0, 0, 0, 0]);
  const bytes = encodeIndexedPng({ width, height }, indices, padded, { paletteCount: count });
  if (bytes.length > LIMITS.maximumBytes) fail('encoded sheet exceeds maximumBytes');
  return {
    bytes, indices, colors, width, height,
    indexPlaneHash: sha(indices),
    paletteHash: sha(Buffer.from(colors.flat())),
    backgroundEntry: colors[0].slice()
  };
}

module.exports = { composeBoundSheet };
