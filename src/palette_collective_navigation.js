'use strict';

const path = require('node:path');

const contactModes = Object.freeze(['all', 'uncovered', 'excluded', 'changed']);

function sourceKey(filename) {
  const absolute = path.resolve(filename);
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute;
}

function changedContactImageIds(reviewed, observed) {
  const hash = /^[a-f0-9]{64}$/;
  const baseline = new Map();
  for (const item of reviewed || []) {
    if (item?.filename && hash.test(item.byteHash || '')) baseline.set(sourceKey(item.filename), item.byteHash);
  }
  const changed = [];
  for (const item of observed || []) {
    if (!item?.filename || !item.imageId || !hash.test(item.byteHash || '')) continue;
    const before = baseline.get(sourceKey(item.filename));
    if (before && before !== item.byteHash) changed.push(item.imageId);
  }
  return changed;
}

function planContactNavigation({ rows, mode = 'all', page = 0, selectedIds = [], currentId = '', nextUnresolved = false, pageSize = 48 }) {
  if (!contactModes.includes(mode) || !Array.isArray(rows) || !Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw Error('Choose a supported contact-sheet review filter.');
  }
  const filtered = rows.filter(row => mode === 'all' || row[mode] === true);
  const visibleIds = filtered.map(row => row.imageId);
  const visible = new Set(visibleIds), selected = new Set(selectedIds);
  const hiddenSelectedCount = [...selected].filter(id => !visible.has(id)).length;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  let next = null;
  const start = filtered.findIndex(row => row.imageId === currentId);
  const remaining = start < 0 ? filtered.length : filtered.length - 1;
  for (let step = 1; step <= remaining; step++) {
    const index = (start + step) % filtered.length, row = filtered[index];
    if (row.unresolved ?? (row.uncovered || row.changed)) {
      next = { id: row.imageId, page: Math.floor(index / pageSize) };
      break;
    }
  }
  return { mode, visibleIds, pageCount, page: nextUnresolved && next ? next.page :
    Math.max(0, Math.min(pageCount - 1, Math.trunc(Number(page)) || 0)), visibleCount: visibleIds.length,
    selectedCount: selected.size, hiddenSelectedCount, nextUnresolvedId: next?.id || '', nextUnresolvedPage: next?.page ?? null };
}

module.exports = { contactModes, changedContactImageIds, planContactNavigation };
