'use strict';
// Palette Browser catalog view transfer: docked tab <-> existing companion only.
function normalizeCatalogView(input, model) {
  if (!model || typeof model !== 'object') throw new TypeError('model required');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('input required');
  if (!model.filename || !model.sourceHash || input.filename !== model.filename || input.sourceHash !== model.sourceHash)
    throw new Error('catalog transfer rejected: filename/sourceHash mismatch');
  const valid = new Set();
  const rowIds = [];
  for (const p of Array.isArray(model.palettes) ? model.palettes : []) {
    const id = p ? p.stableId : null;
    if (typeof id === 'string' && !valid.has(id)) { valid.add(id); rowIds.push(id); }
  }
  const idList = (list, complete) => {
    const out = [];
    const seen = new Set();
    for (const v of Array.isArray(list) ? list : [])
      if (typeof v === 'string' && valid.has(v) && !seen.has(v)) { seen.add(v); out.push(v); }
    if (complete) for (const id of rowIds) if (!seen.has(id)) { seen.add(id); out.push(id); }
    return out;
  };
  const idOne = (v) => (typeof v === 'string' && valid.has(v) ? v : null);
  const range = (v) => (typeof v === 'string' && /^\d{1,5}$/.test(v) && +v <= 65535 ? v : '');
  const text = (v) => (typeof v === 'string' ? v.slice(0, 512) : '');
  const src = input.filters && typeof input.filters === 'object' && !Array.isArray(input.filters) ? input.filters : {};
  const scroll = input.scrollTop;
  return {
    filename: model.filename,
    sourceHash: model.sourceHash,
    selection: idOne(input.selection),
    filters: {
      query: text(src.query),
      group: range(src.group),
      from: range(src.from),
      through: range(src.through),
      linked: src.linked === true,
      unused: src.unused === true,
      duplicates: src.duplicates === true,
      sort: ['coordinate', 'name', 'usage', 'physical', 'custom'].includes(src.sort) ? src.sort : 'coordinate',
      direction: src.direction === 'desc' ? 'desc' : 'asc',
    },
    order: idList(input.order, true),
    marks: idList(input.marks, false),
    scrollTop: Number.isFinite(scroll) && scroll >= 0 ? Math.min(scroll, 1e7) : 0,
    focusRow: idOne(input.focusRow),
  };
}

module.exports = normalizeCatalogView;
