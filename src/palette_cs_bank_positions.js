'use strict';

const { LIMITS } = require('./palette_indexed_png');

const int = n => Number.isSafeInteger(n);
const fail = m => { throw new Error(m); };
const MARGIN = 10;
const ANCHOR_MAX = LIMITS.maximumDimension - 1;

const validAnchor = (x, y) => int(x) && int(y) && x >= 0 && x <= ANCHOR_MAX && y >= 0 && y <= ANCHOR_MAX;
const intersects = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function spriteRects(items) {
  if (!Array.isArray(items)) fail('items must be an array of sprite layout entries');
  return items.map(it => {
    if (!it || typeof it.imageId !== 'string' || it.imageId.length === 0) fail('invalid sprite item: missing imageId');
    if (!int(it.x) || !int(it.y) || it.x < 0 || it.y < 0) fail(`invalid sprite origin for "${it.imageId}"`);
    if (!int(it.width) || !int(it.height) || it.width <= 0 || it.height <= 0) fail(`invalid sprite size for "${it.imageId}"`);
    return { x: it.x, y: it.y, width: it.width, height: it.height };
  });
}

function positionCells(cells, items, positions) {
  if (positions == null) return cells;
  if (!Array.isArray(cells)) fail('cells must be an array of automatic bank cells');
  if (!Array.isArray(positions)) fail('cellPositions must be an array of {name,x,y} anchors or null');

  const first = new Map();
  for (const c of cells) {
    if (!c || typeof c.name !== 'string' || c.name.length === 0) fail('invalid cell: missing group name');
    if (!int(c.x) || !int(c.y) || !int(c.width) || !int(c.height) || c.width <= 0 || c.height <= 0) fail(`invalid cell geometry in group "${c.name}"`);
    if (!first.has(c.name)) first.set(c.name, c);
  }

  if (positions.length !== first.size) fail(`cellPositions must contain exactly one anchor per nonempty group (${first.size} expected, ${positions.length} given)`);
  const anchors = new Map();
  for (const p of positions) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) fail('cellPositions entries must be objects');
    if (Object.keys(p).length !== 3 || typeof p.name !== 'string' || p.name.length === 0 || !('x' in p) || !('y' in p)) fail('cellPositions entries must be exactly {name,x,y}');
    if (!first.has(p.name)) fail(`cellPositions references unknown or empty group "${p.name}"`);
    if (anchors.has(p.name)) fail(`duplicate cellPositions anchor for group "${p.name}"`);
    if (!validAnchor(p.x, p.y)) fail(`anchor for group "${p.name}" must be safe integers within 0..${ANCHOR_MAX}`);
    anchors.set(p.name, p);
  }

  const delta = new Map();
  for (const [name, f] of first) {
    const a = anchors.get(name);
    delta.set(name, { dx: a.x - f.x, dy: a.y - f.y });
  }
  const out = cells.map(c => {
    const d = delta.get(c.name);
    return { name: c.name, index: c.index, x: c.x + d.dx, y: c.y + d.dy, width: c.width, height: c.height };
  });

  const boxMap = new Map();
  for (const c of out) {
    let b = boxMap.get(c.name);
    if (!b) { b = { name: c.name, x: c.x, y: c.y, right: c.x + c.width, bottom: c.y + c.height }; boxMap.set(c.name, b); }
    else {
      if (c.x < b.x) b.x = c.x;
      if (c.y < b.y) b.y = c.y;
      if (c.x + c.width > b.right) b.right = c.x + c.width;
      if (c.y + c.height > b.bottom) b.bottom = c.y + c.height;
    }
  }
  const boxes = [...boxMap.values()].map(b => ({ name: b.name, x: b.x, y: b.y, width: b.right - b.x, height: b.bottom - b.y }));
  const sprites = spriteRects(items);

  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (intersects(boxes[i], boxes[j])) fail(`group "${boxes[i].name}" overlaps group "${boxes[j].name}"; separate them (touching edges is allowed)`);
    }
    for (const s of sprites) {
      if (intersects(boxes[i], s)) fail(`group "${boxes[i].name}" overlaps sprite artwork at (${s.x},${s.y}); move the group clear of sprites`);
    }
  }

  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const consider = r => {
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.width > maxX) maxX = r.x + r.width;
    if (r.y + r.height > maxY) maxY = r.y + r.height;
  };
  for (const b of boxes) consider(b);
  for (const s of sprites) consider(s);
  if (minX === Infinity) return out;

  const width = maxX - minX + MARGIN * 2;
  const height = maxY - minY + MARGIN * 2;
  const pixels = width * height;
  const inflated = height * (width + 1);
  if (width > LIMITS.maximumDimension || height > LIMITS.maximumDimension) fail(`positioned layout ${width}x${height} (with ${MARGIN}px margins) exceeds maximumDimension ${LIMITS.maximumDimension}; move groups closer to the origin`);
  if (pixels > LIMITS.maximumPixels) fail(`positioned layout ${width}x${height} = ${pixels}px exceeds maximumPixels ${LIMITS.maximumPixels}; compact the groups`);
  if (inflated > LIMITS.maximumInflated) fail(`positioned layout inflated size ${inflated} bytes exceeds maximumInflated ${LIMITS.maximumInflated}; compact the groups`);
  return out;
}

function moveGroup(draft, cells, items, change) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) fail('invalid draft');
  if (!draft.showCells) fail('Include bank swatches before moving groups.');
  const rev = draft.revision;
  if (!int(rev) || rev < 0 || rev >= Number.MAX_SAFE_INTEGER) fail('draft.revision must be a safe non-negative integer below Number.MAX_SAFE_INTEGER');
  if (!change || typeof change !== 'object' || Array.isArray(change)) fail('invalid change payload');

  if (change.reset === true) {
    return { ...draft, revision: rev + 1, cellPositions: null };
  }

  if (typeof change.name !== 'string' || change.name.length === 0) fail('change.name must be a non-empty group name');
  if (!validAnchor(change.x, change.y)) fail(`new anchor for group "${change.name}" must be safe integers within 0..${ANCHOR_MAX}`);
  if (!Array.isArray(cells)) fail('cells must be the automatic bank cells array');

  const origins = new Map();
  for (const c of cells) {
    if (!c || typeof c.name !== 'string' || c.name.length === 0) fail('invalid cell: missing group name');
    if (!int(c.x) || !int(c.y)) fail(`invalid automatic cell origin in group "${c.name}"`);
    if (!origins.has(c.name)) origins.set(c.name, { x: c.x, y: c.y });
  }
  if (!origins.has(change.name)) fail(`cannot move unknown or empty group "${change.name}"`);

  const old = draft.cellPositions;
  let next;
  if (old == null) {
    next = [...origins].map(([name, o]) => ({ name, x: o.x, y: o.y }));
  } else {
    if (!Array.isArray(old)) fail('draft.cellPositions must be an array of {name,x,y} or null');
    next = old.map(p => {
      if (!p || typeof p !== 'object' || Array.isArray(p)) fail('invalid existing cellPositions entry');
      return { name: p.name, x: p.x, y: p.y };
    });
  }
  let found = false;
  for (const p of next) {
    if (p.name === change.name) { p.x = change.x; p.y = change.y; found = true; }
  }
  if (!found) fail('The bank group is no longer present. Reset group positions.');

  positionCells(cells, items, next);
  return { ...draft, revision: rev + 1, cellPositions: next };
}

module.exports = { positionCells, moveGroup };