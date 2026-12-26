'use strict';

// Primary-preview bank recolor over the stored indexed cache plane.
// Pixels are matched by ORIGINAL index -> exact destination slot, never by RGB.

function invalid() { throw Error('Sprite bank preview no longer matches the indexed cache. Refresh the source images.'); }
const identity = image => image.decoded;

const isSlot = n => Number.isInteger(n) && n > 0 && n <= 255;
const isRgb = rgb =>
  Array.isArray(rgb) && rgb.length === 3 &&
  [...rgb].every(c => Number.isInteger(c) && c >= 0 && c <= 255);
const spriteKey = s => JSON.stringify([s.physicalIndex, s.group, s.number]);
const cacheKey = r => JSON.stringify([r.filename, r.byteHash]);

function bankPreview(session) {
  const draft = session && session.organizer && session.organizer.templateBankDraft;
  if (!draft || draft.overrides === undefined) return identity;
  if (!Array.isArray(draft.overrides)) invalid();
  if (!draft.overrides.length) return identity;
  if (draft.paletteIndex !== 0) return identity; // ordinal 0 drives the primary preview only

  const source = session.organizer.templateSource;
  const records = source && source.sff && source.sff.records;
  if (!Array.isArray(records) || !Array.isArray(draft.selected) || draft.selected.length === 0) invalid();
  if (!Array.isArray(draft.pairs)) invalid();

  const rgbBySlot = new Map();
  for (const o of draft.overrides) {
    if (!o) invalid();
    if (o.paletteIndex !== draft.paletteIndex) continue; // other ordinals are not this preview
    if (rgbBySlot.has(o.slot) || !isSlot(o.slot) || !isRgb(o.rgb)) invalid(); // invalid override: fail closed
    rgbBySlot.set(o.slot, o.rgb);
  }
  if (rgbBySlot.size === 0) return identity;

  // ORIGINAL index -> override RGB, through exact pair destinations only.
  const tint = new Map();
  for (const pair of draft.pairs) {
    if (!Array.isArray(pair) || pair.length !== 2 || !isSlot(pair[0]) || !isSlot(pair[1])) invalid();
    const rgb = rgbBySlot.get(pair[1]);
    if (rgb && !tint.has(pair[0])) tint.set(pair[0], rgb);
  }
  if (tint.size !== rgbBySlot.size) invalid();

  // Assigned sprites resolved through exact source records; no image scanning here.
  const assigned = new Set();
  for (const s of draft.selected) {
    if (!s) invalid();
    assigned.add(spriteKey(s));
  }
  const previews = new Set();
  for (const r of records) {
    if (r && assigned.has(spriteKey(r))) previews.add(cacheKey(r));
  }
  if (previews.size !== draft.selected.length) invalid();

  return image => {
    const decoded = image && image.decoded;
    if (!previews.has(cacheKey(image))) return decoded;
    if (!decoded || !Buffer.isBuffer(decoded.rgba) || !Buffer.isBuffer(decoded.indices)) invalid();
    const pixels = decoded.width * decoded.height;
    if (!Number.isInteger(pixels) || pixels <= 0 ||
        decoded.rgba.length !== pixels * 4 || decoded.indices.length !== pixels) invalid();

    let rgba = null; // clone only when a pixel is actually affected
    for (let i = 0; i < pixels; i++) {
      const rgb = tint.get(decoded.indices[i]);
      if (!rgb) continue;
      if (!rgba) rgba = Buffer.from(decoded.rgba);
      const p = i * 4;
      rgba[p] = rgb[0];
      rgba[p + 1] = rgb[1];
      rgba[p + 2] = rgb[2]; // original alpha preserved
    }
    return rgba ? { ...decoded, rgba } : decoded; // decoded.indices left untouched
  };
}

module.exports = { bankPreview };
