'use strict';

// Base Palette recommendation for Quick Add.
// Pure analysis: it never writes, never recolors a visible pixel and never substitutes a palette on its own.
// A "source" is { kind: 'indexed', indices, palette } (palette = 256 RGBA rows) or { kind: 'rgba', rgba } (RGBA bytes).
// A "candidate" is { id: 'group,index', colors: 256 RGBA rows, master?: boolean }.

const RANK = Object.freeze({ exact: 0, 'slot0-color-differs': 1, 'unindexed-exact': 1, reindex: 2, reversed: 2, review: 8, 'no-fit': 9 });
const GOOD = new Set(['exact', 'slot0-color-differs', 'unindexed-exact', 'reindex', 'reversed']);
const rgb = color => `${color[0]},${color[1]},${color[2]}`;
const opaque = color => Boolean(color) && color[3] === 255;

function usage(indices) {
  const used = new Uint32Array(256);
  for (const value of indices) used[value] += 1;
  return used;
}
function slotsByColor(colors) {
  const map = new Map();
  for (let slot = 1; slot < 256; slot += 1) if (opaque(colors[slot])) { const key = rgb(colors[slot]); if (!map.has(key)) map.set(key, []); map.get(key).push(slot); }
  return map;
}
function result(fit, extra = {}) {
  return { fit, rank: RANK[fit], corrections: [], mapping: null, reason: '', ...extra };
}

const knownAlpha = alpha => Number.isInteger(alpha) && alpha >= 0 && alpha <= 255;
function slot0OpacityProblem(from, to, pixels, source) {
  if (!pixels) return '';
  if (!knownAlpha(from) || !knownAlpha(to)) return `Opacity is unproved for ${pixels} pixel(s) from ${source} mapped to SFF slot 0 (alpha ${knownAlpha(from) ? from : 'unknown'} → ${knownAlpha(to) ? to : 'unknown'}).`;
  if (from !== to) return `Mapping ${pixels} pixel(s) from ${source} to SFF slot 0 would change alpha ${from} → ${to}.`;
  return '';
}

function attemptIndexed(source, target, { zeroIndex, pick }) {
  const used = usage(source.indices), mapping = new Int16Array(256).fill(-1), slotsOf = slotsByColor(target);
  let slot0Differs = false, identity = true, ambiguous = '', missing = [], opacity = '';
  for (let index = 0; index < 256; index += 1) {
    if (!used[index]) continue;
    const color = source.palette[index];
    if (index === zeroIndex || color?.[3] === 0) {
      mapping[index] = 0;
      const problem = slot0OpacityProblem(color?.[3], target[0]?.[3], used[index], `source index ${index}`);
      if (problem) opacity ||= problem;
      else if (rgb(color) !== rgb(target[0])) {
        if (color[3] === 0) slot0Differs = slot0Differs || index === zeroIndex;
        else ambiguous ||= `source index ${index} would change visible RGB in SFF slot 0`;
      }
      if (index !== 0) identity = false;
      continue;
    }
    if (!color) { missing.push({ index, reason: 'missing source palette entry' }); continue; }
    if (color[3] !== 255) { missing.push({ index, reason: 'partial alpha' }); continue; }
    const destination = pick(index, color, slotsOf, target);
    if (destination.kind === 'missing') missing.push({ index, reason: 'color not in palette', color: rgb(color) });
    else if (destination.kind === 'ambiguous') ambiguous = ambiguous || `source index ${index} (${rgb(color)}) could be slots ${destination.slots.join(', ')}`;
    else { mapping[index] = destination.slot; if (destination.slot !== index) identity = false; }
  }
  if (opacity || missing.length || ambiguous) return { ok: false, ambiguous, missing, opacity };
  const seen = new Map();
  for (let index = 0; index < 256; index += 1) {
    if (mapping[index] < 0 || mapping[index] === 0) continue;
    if (seen.has(mapping[index])) return { ok: false, ambiguous: `source indices ${seen.get(mapping[index])} and ${index} would merge into slot ${mapping[index]}`, missing: [] };
    seen.set(mapping[index], index);
  }
  return { ok: true, mapping, identity, slot0Differs, used };
}

const pickGeneric = (index, color, slotsOf, target) => {
  if (index > 0 && opaque(target[index]) && rgb(target[index]) === rgb(color)) return { kind: 'ok', slot: index }; // index evidence: the slot already holds this color
  const slots = slotsOf.get(rgb(color)) || [];
  if (!slots.length) return { kind: 'missing' };
  return slots.length === 1 ? { kind: 'ok', slot: slots[0] } : { kind: 'ambiguous', slots };
};
const pickReversed = (index, color, slotsOf, target) => {
  const slot = 255 - index;
  return slot > 0 && opaque(target[slot]) && rgb(target[slot]) === rgb(color) ? { kind: 'ok', slot } : { kind: 'missing' };
};

function analyzeIndexed(source, target, { order = 'auto', opaqueIndex0 = false } = {}) {
  const normalT = opaqueIndex0 ? -1 : 0, attempts = {};
  if (order !== 'reversed') attempts.forward = attemptIndexed(source, target, { zeroIndex: normalT, pick: pickGeneric });
  if (order !== 'as-is') attempts.reversed = attemptIndexed(source, target, { zeroIndex: 255, pick: pickReversed });
  const forward = attempts.forward, reversed = attempts.reversed;
  const forwardOk = forward?.ok, reversedOk = reversed?.ok && countColors(source, reversed.used) >= 2 || (order === 'reversed' && reversed?.ok);
  if (forwardOk && reversedOk && order === 'auto' && forward.mapping.some((slot, index) => slot !== reversed.mapping[index])) {
    return result('review', { reason: 'The colors fit both as-is/reordered and as a reversed palette with different slots. Choose the order explicitly.', mapping: null });
  }
  if (forwardOk) {
    const note = forward.slot0Differs ? { corrections: [{ type: 'use-sff-slot0-color', detail: 'Source index 0 is transparent; its color differs from the SFF palette slot 0. The SFF slot 0 color is used. No visible pixel changes.' }] } : {};
    if (forward.identity) return result(forward.slot0Differs ? 'slot0-color-differs' : 'exact', { mapping: forward.mapping, ...note, reason: forward.slot0Differs ? 'Same indexes; only the transparent slot 0 color differs.' : 'Exact indexed match; pixel indices are kept.' });
    return result('reindex', { mapping: forward.mapping, corrections: [{ type: 'reindex', detail: 'Same opaque colors in a different index order. Each pixel is remapped to the slot holding its original color; the visible image does not change.' }, ...(note.corrections || [])], reason: 'Same opaque colors in a different index order.' });
  }
  if (reversedOk) {
    return result('reversed', { mapping: reversed.mapping, corrections: [{ type: 'reverse', detail: 'The palette order is reversed (Photoshop style). Pixels using entry 255 map to SFF slot 0 with unchanged opacity.' + (reversed.slot0Differs ? ' Its hidden RGB differs; the SFF slot 0 color is used.' : '') }], reason: order === 'reversed' ? 'Reversed order chosen explicitly; colors confirm it.' : 'The colors match the SFF palette exactly when read in reverse order.', slot0Differs: reversed.slot0Differs });
  }
  const failing = [forward, reversed].filter(Boolean);
  const opacity = failing.map(item => item.opacity).find(Boolean);
  if (opacity) return result('review', { reason: opacity, slot0Opacity: opacity });
  const ambiguous = failing.map(item => item.ambiguous).find(Boolean);
  if (ambiguous) return result('review', { reason: `Review needed: ${ambiguous}.` });
  const missing = failing[0]?.missing || [];
  return result('no-fit', { reason: missing.length ? `${missing.length} used color${missing.length === 1 ? '' : 's'} not in this palette.` : 'No exact mapping.', misfits: missing });
}
function countColors(source, used) {
  const colors = new Set();
  for (let index = 0; index < 256; index += 1) if (used[index] && source.palette[index]) colors.add(rgb(source.palette[index]));
  return colors.size;
}

function analyzeRgba(source, target) {
  const slotsOf = slotsByColor(target), distinct = new Map(), mapping = new Map();
  let partial = 0, transparent = 0;
  for (let at = 0; at + 3 < source.rgba.length; at += 4) {
    const alpha = source.rgba[at + 3];
    if (alpha === 0) { transparent += 1; continue; }
    if (alpha !== 255) { partial += 1; continue; }
    const key = `${source.rgba[at]},${source.rgba[at + 1]},${source.rgba[at + 2]}`;
    distinct.set(key, (distinct.get(key) || 0) + 1);
  }
  const opacity = slot0OpacityProblem(0, target[0]?.[3], transparent, 'decoded transparent pixels');
  if (opacity) return result('review', { reason: opacity, slot0Opacity: opacity });
  if (partial) return result('no-fit', { reason: `${partial} partially transparent pixels cannot map exactly. Nearest-color matching is opt-in.`, misfits: [{ reason: 'partial alpha', pixels: partial }] });
  const missing = [], ambiguous = [];
  for (const key of distinct.keys()) {
    const slots = slotsOf.get(key) || [];
    if (!slots.length) missing.push({ reason: 'color not in palette', color: key });
    else if (slots.length > 1) ambiguous.push(`${key} could be slots ${slots.join(', ')}`);
    else mapping.set(key, slots[0]);
  }
  if (missing.length) return result('no-fit', { reason: `${missing.length} used color${missing.length === 1 ? '' : 's'} not in this palette.`, misfits: missing });
  if (ambiguous.length) return result('review', { reason: `Review needed: the palette repeats a used color (${ambiguous[0]}). An unindexed image has no index evidence to choose between them.` });
  return result('unindexed-exact', { mapping, reason: 'Every used opaque color maps to exactly one slot.' });
}

function analyzeSource(source, candidate, options = {}) {
  if (!Array.isArray(candidate.colors) || candidate.colors.length !== 256) return result('no-fit', { reason: 'Palette is not 256 colors.' });
  return source.kind === 'indexed' ? analyzeIndexed(source, candidate.colors, options) : analyzeRgba(source, candidate.colors);
}

// Converts source indices through an analysis mapping. Transparent pixels become index 0.
function applyMapping(source, analysis) {
  if (source.kind === 'indexed') {
    if (!analysis.mapping) throw new Error('This match has no pixel mapping.');
    const out = Buffer.alloc(source.indices.length);
    source.indices.forEach((value, at) => { out[at] = analysis.mapping[value]; });
    return out;
  }
  const out = Buffer.alloc(source.rgba.length / 4);
  for (let at = 0, pixel = 0; at < source.rgba.length; at += 4, pixel += 1) out[pixel] = source.rgba[at + 3] === 0 ? 0 : analysis.mapping.get(`${source.rgba[at]},${source.rgba[at + 1]},${source.rgba[at + 2]}`);
  return out;
}

// Applied Palette layouts proved from the reviewed batch itself: a variant is compatible only when every
// slot the batch actually writes resolves to the same RGBA under the variant. Slots the batch never uses
// may differ, so a variant that recolors only unused entries is a safe preview/store choice. An unproved
// mapping (review, no-fit, partial alpha) proves nothing and yields no suggestions.
function compatibleAppliedVariants({ baseId, sources, candidates, order = 'auto', opaqueIndex0 = false } = {}) {
  if (!Array.isArray(sources) || !sources.length || !Array.isArray(candidates)) return [];
  const base = candidates.find(item => item.id === baseId);
  if (!base || !Array.isArray(base.colors) || base.colors.length !== 256) return [];
  const used = new Set();
  for (const source of sources) {
    const row = analyzeSource(source, base, { order, opaqueIndex0 });
    if (!row.mapping) return [];
    const slots = applyMapping(source, row);
    for (const slot of slots) used.add(slot);
  }
  if (!used.size) return [];
  const sameColor = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === 4 && b.length === 4 && a.every((value, index) => value === b[index]);
  return candidates
    .filter(variant => variant.id !== baseId && Array.isArray(variant.colors) && variant.colors.length === 256)
    .filter(variant => [...used].every(slot => sameColor(base.colors[slot], variant.colors[slot])))
    .map(variant => variant.id);
}

// Ranks every candidate over a whole batch. Masters win ties; two equal masters (or two equal non-masters) are a tie.
function recommendBasePalette({ sources, candidates, order = 'auto', opaqueIndex0 = false } = {}) {
  if (!Array.isArray(sources) || !sources.length) return { status: 'no-sources', recommendation: null, ranked: [] };
  const ranked = candidates.map(candidate => {
    const rows = sources.map(source => analyzeSource(source, candidate, { order, opaqueIndex0 }));
    const fits = rows.filter(row => GOOD.has(row.fit)).length;
    const review = rows.some(row => row.fit === 'review'), all = fits === rows.length;
    return { id: candidate.id, master: Boolean(candidate.master), rows, fits, all, review, rank: Math.max(...rows.map(row => row.rank)) };
  });
  const complete = ranked.filter(item => item.all);
  if (complete.length) {
    const best = Math.min(...complete.map(item => item.rank)), top = complete.filter(item => item.rank === best);
    const masters = top.filter(item => item.master), pool = masters.length ? masters : top;
    if (pool.length > 1) return { status: 'review-needed', reason: `Review needed: ${pool.map(item => item.id).join(' and ')} fit equally well.`, tied: pool.map(item => item.id), recommendation: null, ranked };
    return { status: 'recommended', recommendation: pool[0], reason: pool[0].rows[0].reason, ranked };
  }
  const reviewable = ranked.filter(item => item.review && item.fits + item.rows.filter(row => row.fit === 'review').length === item.rows.length);
  if (reviewable.length) {
    const rows = reviewable[0].rows;
    return { status: 'review-needed', reason: rows.find(row => row.slot0Opacity)?.reason || rows.find(row => row.fit === 'review').reason,
      recommendation: null, candidates: reviewable.map(item => item.id), ranked };
  }
  const partial = [...ranked].sort((a, b) => b.fits - a.fits || Number(b.master) - Number(a.master))[0];
  const opacity = partial?.rows.find(row => row.slot0Opacity)?.reason;
  return { status: 'no-fit', recommendation: null, reason: opacity || (partial && partial.fits ? `${partial.id} fits ${partial.fits} of ${sources.length} sprites.` : 'No palette fits these sprites exactly.'), closest: partial?.id || null, misfits: partial ? partial.rows.map((row, index) => ({ sourceIndex: index, fit: row.fit, reason: row.reason })).filter(row => !GOOD.has(row.fit)) : [], ranked };
}

// Typed "group,index" for Base Palette or Applied Palette. An invalid ID keeps the current selection.
function parsePaletteId(text, candidates) {
  const match = /^\s*(\d{1,5})\s*,\s*(\d{1,5})\s*$/.exec(String(text ?? ''));
  if (!match || Number(match[1]) > 65535 || Number(match[2]) > 65535) return { ok: false, reason: 'Enter a palette as group,index, for example 1,4.' };
  const id = `${Number(match[1])},${Number(match[2])}`, found = candidates.find(item => item.id === id);
  return found ? { ok: true, id, candidate: found } : { ok: false, reason: `Palette ${id} is not in this SFF.` };
}

// Applied Palette: pixels are indexed against the base only. The applied palette shows the same slots.
// An indexed sprite stores one palette pointer: the base unless the user chooses to store the variant.
function planAppliedPalette({ baseId, applied = 'same', storeAsDefault = false, candidates, knownLayouts = new Map() }) {
  const base = candidates.find(item => item.id === baseId);
  if (!base) return { ok: false, reason: 'Choose a Base Palette first.' };
  if (applied === 'same' || applied === baseId) return { ok: true, appliedId: baseId, same: true, previewColors: base.colors, storedPalette: baseId, previewOnly: false, layoutKnown: true, warnings: [] };
  const variant = candidates.find(item => item.id === applied);
  if (!variant) return { ok: false, reason: `Palette ${applied} is not in this SFF.` };
  const known = knownLayouts.get(baseId)?.has(applied) === true;
  const warnings = known ? [] : [`Slot layout of ${applied} is not known to match ${baseId}. Check the preview before storing it.`];
  return { ok: true, appliedId: applied, same: false, previewColors: variant.colors, storedPalette: storeAsDefault ? applied : baseId, previewOnly: !storeAsDefault, layoutKnown: known, warnings, review: storeAsDefault ? `The sprite will store ${applied} as its default palette pointer.` : `The sprite stores ${baseId}. ${applied} is preview only.` };
}
function suggestVariants(baseId, candidates, knownLayouts = new Map()) {
  const known = knownLayouts.get(baseId) || new Set();
  return candidates.filter(item => item.id !== baseId && known.has(item.id)).map(item => item.id);
}

module.exports = { analyzeSource, applyMapping, compatibleAppliedVariants, recommendBasePalette, parsePaletteId, planAppliedPalette, suggestVariants, slot0OpacityProblem };
