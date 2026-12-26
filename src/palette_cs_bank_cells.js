'use strict';

const int = n => Number.isSafeInteger(n);
const fail = m => { throw new Error(m); };
const SYNTHETIC = 'ikemaker:';

function readSettings(settings) {
  const s = settings == null ? {} : settings;
  if (typeof s !== 'object' || Array.isArray(s)) fail('invalid settings');
  const pick = (key, def, lo, hi) => {
    const v = s[key] === undefined ? def : s[key];
    if (!int(v) || v < lo || v > hi) fail('invalid ' + key);
    return v;
  };
  return {
    columns: pick('columns', 16, 1, 64),
    cellSize: pick('cellSize', 12, 2, 64),
    gap: pick('gap', 0, 0, 16)
  };
}

function bankCells(draft, items, settings = {}) {
  if (!draft || !draft.showCells) return [];
  if (!Array.isArray(items) || items.length === 0) return [];
  const { columns, cellSize, gap } = readSettings(settings);
  let minX = Infinity, maxY = 0;
  for (const it of items) {
    if (!it || typeof it.imageId !== 'string' || it.imageId.length === 0 ||
      it.imageId.startsWith(SYNTHETIC)) fail('invalid sprite item');
    if (!int(it.x) || !int(it.y) || it.x < 0 || it.y < 0) fail('invalid item origin');
    if (!int(it.width) || !int(it.height) || it.width <= 0 || it.height <= 0) fail('invalid item size');
    if (it.x < minX) minX = it.x;
    if (it.y + it.height > maxY) maxY = it.y + it.height;
  }
  const zones = draft.zones == null ? [] : draft.zones;
  if (!Array.isArray(zones)) fail('invalid zones');
  const names = new Set(), used = new Set(), groups = [];
  for (const z of zones) {
    if (!z || typeof z.name !== 'string' || z.name.length === 0 || names.has(z.name)) fail('invalid zone name');
    names.add(z.name);
    if (!Array.isArray(z.memberIndexes)) fail('invalid memberIndexes');
    for (const idx of z.memberIndexes) {
      if (!int(idx) || idx < 1 || idx > 255 || used.has(idx)) fail('invalid member index');
      used.add(idx);
    }
    groups.push(z);
  }
  const cells = [];
  const step = cellSize + gap;
  let y = maxY + 5;
  for (const g of groups) {
    if (g.memberIndexes.length === 0) continue;
    let rowY = y, col = 0;
    for (const idx of g.memberIndexes) {
      if (col === columns) { col = 0; rowY += step; }
      cells.push({ name: g.name, index: idx, x: minX + col * step, y: rowY, width: cellSize, height: cellSize });
      col++;
    }
    y = rowY + cellSize + 5;
  }
  return cells;
}

function paintCells(indices, width, height, cells, colors) {
  if (!int(width) || !int(height) || width <= 0 || height <= 0) fail('invalid canvas');
  const pixels = width * height;
  if (!int(pixels) || !Buffer.isBuffer(indices) || indices.length !== pixels) fail('invalid index plane');
  if (!Array.isArray(colors) || colors.length < 1 || colors.length > 256) fail('invalid palette');
  for (const c of colors) {
    if (!Array.isArray(c) || c.length !== 4) fail('invalid palette color');
    for (const v of c) if (!int(v) || v < 0 || v > 255) fail('invalid palette channel');
  }
  if (!Array.isArray(cells)) fail('invalid cells');
  const rects = [];
  for (const cell of cells) {
    if (!cell || !int(cell.index) || cell.index < 1 || cell.index >= colors.length) fail('invalid cell slot');
    if (!int(cell.x) || !int(cell.y) || cell.x < 0 || cell.y < 0) fail('invalid cell origin');
    if (!int(cell.width) || !int(cell.height) || cell.width <= 0 || cell.height <= 0) fail('invalid cell size');
    if (cell.x + cell.width > width || cell.y + cell.height > height) fail('cell out of bounds');
    for (const r of rects) {
      if (cell.x < r.x + r.width && r.x < cell.x + cell.width &&
        cell.y < r.y + r.height && r.y < cell.y + cell.height) fail('overlapping cells');
    }
    for (let dy = 0; dy < cell.height; dy++) {
      const start = (cell.y + dy) * width + cell.x;
      for (let dx = 0; dx < cell.width; dx++) {
        if (indices[start + dx] !== 0) fail('nonzero target pixel');
      }
    }
    rects.push(cell);
  }
  for (const cell of rects) {
    for (let dy = 0; dy < cell.height; dy++) {
      const start = (cell.y + dy) * width + cell.x;
      indices.fill(cell.index, start, start + cell.width);
    }
  }
  return indices;
}

function previewCells(draft, items, settings) {
  const automatic = bankCells(draft,items,settings);
  if (!automatic.length) return [];
  return require('./palette_cs_bank_positions').positionCells(automatic,items,draft.cellPositions).map(cell => {
    const color = draft.cellPalette?.[cell.index];
    if (!Array.isArray(color) || color.length !== 4) fail('Refresh the indexed bank palette.');
    const tint = draft.overrides?.find(o => o.paletteIndex === draft.paletteIndex && o.slot === cell.index);
    const rgba = tint ? [...tint.rgb,color[3]] : color.slice();
    if (rgba.length !== 4 || !rgba.every(n=>int(n) && n>=0 && n<=255)) fail('Invalid preview color.');
    return {...cell,rgba};
  });
}

module.exports = { bankCells, paintCells, previewCells };
