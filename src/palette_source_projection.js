'use strict';
// Read-only projection of imported GIF/PSD picks onto the existing palette inventory.
// Never mutates collective/receipts; labels are fresh strings, no image buffers are touched.
const path = require('path');
const WIN = process.platform === 'win32';
const MAX = 64;
const MODES = new Set(['layers', 'frames', 'merged']);
const str = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const ord = (v) => (Number.isInteger(v) && v >= 0 ? v : null);
const key = (p, h) => {
  const f = str(p), hash = str(h);
  if (!f || !hash || !path.isAbsolute(f)) return null;
  const r = path.resolve(f);
  return (WIN ? r.toLowerCase() : r) + '\u0000' + hash;
};
const clean = (v) => {
  const s = str(v);
  if (!s) return null;
  return s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, '')
    .trim().slice(0, MAX) || null;
};

function projectSources(collective, receipts) {
  const images = collective && Array.isArray(collective.images) ? collective.images : [];
  const entries = collective && Array.isArray(collective.entries) ? collective.entries : [];
  const byKey = new Map();
  for (const im of images) {
    const k = im && im.imageId != null ? key(im.filename, im.byteHash) : null;
    if (!k) continue;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k).push(im.imageId);
  }
  const labels = new Map(), rejected = new Set();
  const claim = (id, label, k) => {
    if (rejected.has(id)) return;
    const prev = labels.get(id);
    if (prev) { labels.delete(id); rejected.add(id); return; }
    labels.set(id, { label, k });
  };
  for (const rc of Array.isArray(receipts) ? receipts : []) {
    const src = rc && str(rc.source);
    const sel = rc && Array.isArray(rc.selected) ? rc.selected : [];
    if (!src || !path.isAbsolute(src) || !MODES.has(rc.mode) || !sel.length) continue;
    const base = clean(path.basename(src)) || 'Source'; // basename only: never show directories
    const dup = new Map();
    if (rc.mode === 'layers') for (const s of sel) {
      const n = s && clean(s.name);
      if (n) dup.set(n, (dup.get(n) || 0) + 1);
    }
    for (const s of sel) {
      const k = s ? key(s.filename, s.byteHash) : null;
      const hits = k ? byKey.get(k) : null;
      if (!hits || hits.length !== 1) continue; // exact path+hash only; no basename fallback; ambiguous → decline
      const o = ord(s.ordinal);
      let label = null;
      if (rc.mode === 'merged') label = base + ' · Merged image';
      else if (rc.mode === 'frames' && o !== null) { // display frame numbers start at one
        const ms = Number.isFinite(s.delayMs) && s.delayMs >= 0 ? ' · ' + s.delayMs + ' ms' : '';
        label = base + ' · Frame ' + (o + 1) + ms;
      } else if (rc.mode === 'layers') {
        const n = clean(s.name);
        const name = n || (o !== null ? 'Layer ' + o : null);
        if (name && (!n || dup.get(n) <= 1)) label = base + ' · ' + name;
        else if (name && o !== null) label = base + ' · ' + name + ' [' + o + ']'; // actual PSD ordinal
      }
      if (label) claim(hits[0], label.slice(0, 160), k);
    }
  }
  const derived = new Set(labels.keys());
  const transparentIds = [], seen = new Set();
  for (const e of entries) { // no guessing about palette slot 0: only evidenced alpha-zero rows
    const cid = e && str(e.colorId);
    if (!cid || seen.has(cid)) continue;
    const p = cid.split(',');
    if (p.length !== 4 || p[3].trim() === '' || Number(p[3]) !== 0) continue;
    const cs = Array.isArray(e.images) ? e.images : [];
    if (!cs.length || !cs.every((c) => c && c.imageId != null && derived.has(c.imageId) &&
      Number.isFinite(c.count) && c.count > 0)) continue; // mixed sets with ordinary PNG pixels never qualify
    seen.add(cid);
    transparentIds.push(cid);
  }
  const nameFor = (image) => {
    const m = image && image.imageId != null ? labels.get(image.imageId) : null;
    if (m && key(image.filename, image.byteHash) === m.k) return m.label;
    return image && typeof image.name === 'string' ? image.name : ''; // ordinary input keeps original name
  };
  return { nameFor, transparentIds };
}

module.exports = { projectSources };

