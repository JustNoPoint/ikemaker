'use strict';

function createSourceSelection() {
  const MAX_SAFE = Number.MAX_SAFE_INTEGER;
  const MAX_RGB = 0xffffff;

  function invalid(message) {
    throw new TypeError('Invalid source rows: ' + message);
  }

  function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  function addCount(left, right) {
    if (left > MAX_SAFE - right) {
      throw new RangeError('Source color count overflow');
    }
    return left + right;
  }

  function validate(rows) {
    if (!Array.isArray(rows)) invalid('rows must be an array');

    const byId = new Map();
    let frameTotal = 0;
    let compositeTotal = 0;
    let composite = null;

    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (!isRecord(row)) invalid('row at index ' + i + ' must be an object');

      const id = row.id;
      const kind = row.kind;
      if (typeof id !== 'string' || id.length === 0) invalid('id must be a nonempty string');
      if (byId.has(id)) invalid('duplicate id: ' + id);
      if (kind !== 'layer' && kind !== 'composite' && kind !== 'frame') {
        invalid('invalid kind for id: ' + id);
      }
      if (typeof row.visible !== 'boolean') invalid('visible must be boolean for id: ' + id);
      if (typeof row.name !== 'string') invalid('name must be a string for id: ' + id);
      if (!Array.isArray(row.colors)) invalid('colors must be an array for id: ' + id);

      let rowPixels = 0;
      for (let j = 0; j < row.colors.length; j += 1) {
        const entry = row.colors[j];
        if (!isRecord(entry)) invalid('color entry is malformed for id: ' + id);

        const rgb = entry.rgb;
        const count = entry.count;
        if (!Number.isInteger(rgb) || rgb < 0 || rgb > MAX_RGB) {
          invalid('invalid rgb for id: ' + id);
        }
        if (!Number.isSafeInteger(count) || count <= 0) {
          invalid('invalid count for id: ' + id);
        }
        rowPixels = addCount(rowPixels, count);
      }

      byId.set(id, row);
      if (kind === 'frame') {
        frameTotal += 1;
      } else if (kind === 'composite') {
        compositeTotal += 1;
        composite = row;
      }
    }

    if (frameTotal > 0) {
      if (frameTotal !== rows.length) invalid('frames cannot be mixed with PSD rows');
      return { kind: 'gif', byId, composite: null };
    }
    if (compositeTotal !== 1) invalid('PSD document must have exactly one composite');
    return { kind: 'psd', byId, composite };
  }

  function summarize(items) {
    const totals = new Map();
    let pixels = 0;

    for (let i = 0; i < items.length; i += 1) {
      const colors = items[i].colors;
      for (let j = 0; j < colors.length; j += 1) {
        const rgb = colors[j].rgb;
        const count = colors[j].count;
        pixels = addCount(pixels, count);
        const previous = totals.get(rgb);
        totals.set(rgb, previous === undefined ? count : addCount(previous, count));
      }
    }

    const colors = [];
    for (const [rgb, count] of totals) colors.push({ rgb, count });
    return { items: items.slice(), colors, pixels };
  }

  function initial(rows) {
    const doc = validate(rows);
    if (doc.kind === 'gif') return rows.map((row) => row.id);

    const ids = [];
    for (let i = 0; i < rows.length; i += 1) {
      const row = rows[i];
      if (row.kind === 'layer' && row.visible !== false) ids.push(row.id);
    }
    return ids;
  }

  function select(rows, mode, ids) {
    const doc = validate(rows);
    if (mode !== 'merged' && mode !== 'layers' && mode !== 'frames') {
      throw new TypeError('Invalid selection mode');
    }

    if (mode === 'merged') {
      if (doc.kind !== 'psd') throw new TypeError('Merged mode requires a PSD composite');
      return summarize([doc.composite]);
    }

    const usesLayers = mode === 'layers';
    if (doc.kind !== (usesLayers ? 'psd' : 'gif')) {
      throw new TypeError('Selection mode does not match document kind');
    }
    if (!Array.isArray(ids)) throw new TypeError('Selection ids must be an array');

    const wantedKind = usesLayers ? 'layer' : 'frame';
    const picked = new Set();
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      if (typeof id !== 'string') throw new TypeError('Unknown selection id');
      if (picked.has(id)) throw new TypeError('Duplicate selection id: ' + id);

      const row = doc.byId.get(id);
      if (!row) throw new TypeError('Unknown selection id: ' + id);
      if (row.kind !== wantedKind) throw new TypeError('Wrong-kind selection id: ' + id);
      picked.add(id);
    }

    const items = [];
    for (let i = 0; i < rows.length; i += 1) {
      if (picked.has(rows[i].id)) items.push(rows[i]);
    }
    return summarize(items);
  }

  return { initial, select };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { createSourceSelection };
}
