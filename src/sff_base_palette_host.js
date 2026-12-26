'use strict';

// Host-side adapter for the Quick Add Base Palette row. It turns admitted PNG bytes and the target archive into
// a serializable recommendation and the existing palette-control selection. It reads only; it never writes.
const { readIndexedPng8 } = require('./sff_png8_source');
const { decodePng } = require('./palette_index_organizer_model');
const { paletteRgba, resolvedPalette } = require('./sff_reader');
const { classifySffVersion } = require('./sff_version_profile');
const match = require('./sff_base_palette_match');
const { encodeIndexed } = require('./sff_palette_remap');

class Slot0OpacityError extends Error {}

function sourceFromPng(buffer) {
  if (buffer.length > 25 && [1, 2, 4, 8].includes(buffer[24]) && buffer[25] === 3) {
    const image = readIndexedPng8(buffer);
    return { kind: 'indexed', indices: image.indices, palette: image.colors, width: image.width, height: image.height };
  }
  const image = decodePng(buffer);
  return { kind: 'rgba', rgba: image.rgba, width: image.width, height: image.height };
}
function candidatesFromArchive(archive, masterIds = []) {
  const masters = new Set(masterIds), seen = new Map(), { version } = classifySffVersion(archive);
  for (const palette of archive.palettes) seen.set(`${palette.group},${palette.number}`, (seen.get(`${palette.group},${palette.number}`) || 0) + 1);
  return archive.palettes.filter(palette => seen.get(`${palette.group},${palette.number}`) === 1).map(palette => {
    const id = `${palette.group},${palette.number}`;
    return { id, colors: archivePaletteColors(archive, palette.index, version), master: masters.has(id) };
  });
}
function hasPaletteZero(resolved) {
  return resolved?.colorsRgba ? Boolean(resolved.colorsRgba[0]) : resolved?.dataSize >= 4;
}
function archivePaletteColors(archive, index, version) {
  return effectiveColors(paletteRgba(archive, index), version, hasPaletteZero(resolvedPalette(archive, index)));
}
function effectiveColors(colors, version, hasStoredZero = true) {
  if (!colors) return colors;
  if (version === '2.0') return colors.map((color, index) => [...color.slice(0, 3), index === 0 ? 0 : 255]);
  if (version === '2.1' && hasStoredZero) return colors;
  return colors.map((color, index) => index === 0 ? color.slice(0, 3) : color);
}

function appliedSlot0Problem(sources, base, applied, order) {
  let zeroPixels = 0;
  for (const source of sources) {
    const row = match.analyzeSource(source, base, { order });
    if (!row.mapping) return row.slot0Opacity || 'Opacity at SFF slot 0 is unproved because the Base Palette mapping is unresolved.';
    if (source.kind === 'indexed') {
      for (const index of source.indices) if (row.mapping[index] === 0) zeroPixels += 1;
    } else {
      for (let at = 3; at < source.rgba.length; at += 4) if (source.rgba[at] === 0) zeroPixels += 1;
    }
  }
  return match.slot0OpacityProblem(base.colors?.[0]?.[3], applied.colors?.[0]?.[3], zeroPixels, 'the reviewed Base Palette');
}

// The direct embedded control writes source indices as-is. Do not rely on the
// table hash (or the page's claimed preview) to verify used slot-0 opacity.
function assertEmbeddedSlot0Opacity({ buffers, archive, baseId, storedId }) {
  const { version } = classifySffVersion(archive);
  const ids = storedId && storedId !== baseId ? [baseId, storedId] : [baseId];
  const assignments = ids.map(id => {
    const matches = archive.palettes.filter(row => `${row.group},${row.number}` === id);
    if (matches.length !== 1) throw Error(id === baseId ? 'Choose one exact embedded target palette.' : 'Choose one exact embedded Applied Palette before storing it.');
    return { id, alpha: archivePaletteColors(archive, matches[0].index, version)?.[0]?.[3] };
  });
  for (const buffer of buffers) {
    const source = sourceFromPng(buffer);
    if (source.kind !== 'indexed') continue; // Embedded exact-index intake rejects unindexed data.
    let zeroPixels = 0;
    for (const index of source.indices) if (index === 0) zeroPixels += 1;
    for (const palette of assignments) {
      const problem = match.slot0OpacityProblem(source.palette[0]?.[3], palette.alpha, zeroPixels, 'source index 0');
      if (problem) throw new Slot0OpacityError(`Palette ${palette.id}: ${problem} Choose a compatible palette or cancel.`);
    }
  }
}
// The existing palette select already implements each correction; the recommendation only chooses among them.
function selectionFor(rows) {
  if (rows.every(row => row.fit === 'exact')) return { mode: 'target', reversed: false };
  return { mode: 'master', reversed: rows.every(row => row.fit === 'reversed') };
}
function view(candidateId, rows) {
  return { id: candidateId, sprites: rows.map((row, index) => ({ index, fit: row.fit, reason: row.reason, corrections: row.corrections.map(item => item.type), detail: row.corrections.map(item => item.detail) })) };
}

function quickAddBaseRecommendation({ buffers, archive, order = 'auto', masterIds = [], typedBase = '' }) {
  return recommend(buffers.map(sourceFromPng), candidatesFromArchive(archive, masterIds), order, typedBase);
}
function recommend(sources, candidates, order, typedBase) {
  if (String(typedBase).trim()) {
    const parsed = match.parsePaletteId(typedBase, candidates);
    if (!parsed.ok) return { status: 'invalid-id', reason: parsed.reason, keepSelection: true };
    const outcome = match.recommendBasePalette({ sources, candidates: [parsed.candidate], order });
    const rows = outcome.ranked[0].rows, usable = outcome.ranked[0].all;
    return { status: usable ? 'typed-fits' : outcome.status, typed: view(parsed.id, rows), usable, selection: usable ? { palette: `${selectionFor(rows).mode}:${parsed.id}`, reversed: selectionFor(rows).reversed } : null, reason: usable ? rows[0].reason : outcome.reason };
  }
  const outcome = match.recommendBasePalette({ sources, candidates, order });
  const top = outcome.recommendation;
  return {
    status: outcome.status, reason: outcome.reason,
    ...(top ? { recommendedId: top.id, why: top.rows.map(row => row.reason), view: view(top.id, top.rows), selection: { palette: `${selectionFor(top.rows).mode}:${top.id}`, reversed: selectionFor(top.rows).reversed } } : {}),
    ...(outcome.tied ? { tied: outcome.tied } : {}), ...(outcome.misfits ? { misfits: outcome.misfits, closest: outcome.closest } : {}),
    browseAll: candidates.map(item => item.id)
  };
}

// Recommendation plus Applied Palette plan and a preview of the first sprite.
// Indexing comes from the Base Palette only; the Applied Palette changes colors, never the index mapping.
function quickAddPalettePlan({ buffers, archive, order = 'auto', masterIds = [], typedBase = '', currentPalette = '', appliedText = '', storeApplied = false, knownLayouts = new Map(), previewMode = 'full' }) {
  const sources = buffers.map(sourceFromPng), candidates = candidatesFromArchive(archive, masterIds);
  const recommendation = recommend(sources, candidates, order, typedBase), current = /^(target|master):(\d+,\d+)$/.exec(String(currentPalette));
  const baseId = recommendation.status === 'typed-fits' ? recommendation.typed.id : current && candidates.some(item => item.id === current[2]) ? current[2] : recommendation.recommendedId || '';
  const out = { recommendation, baseId };
  if (!baseId) return { ...out, applied: { ok: false, reason: 'Choose a Base Palette first.' }, preview: null };
  const text = String(appliedText || '').trim(), same = !text || /^same as base$/i.test(text);
  let target = 'same', invalid = '';
  if (!same) { const parsed = match.parsePaletteId(text, candidates); if (parsed.ok) target = parsed.id; else invalid = parsed.reason; }
  // Caller-supplied layouts stay authoritative; otherwise prove them from the slots this batch writes.
  const explicitLayouts = knownLayouts instanceof Map && knownLayouts.size > 0;
  const layouts = explicitLayouts ? knownLayouts : new Map([[baseId, new Set(match.compatibleAppliedVariants({ baseId, sources, candidates, order }))]]);
  let applied = match.planAppliedPalette({ baseId, applied: target, storeAsDefault: storeApplied === true && target !== 'same', candidates, knownLayouts: layouts });
  if (invalid) applied.invalid = invalid;
  const base = candidates.find(item => item.id === baseId), row = sources.length && match.analyzeSource(sources[0], base, { order });
  if (applied.ok && !applied.same) {
    if (storeApplied && classifySffVersion(archive).version === '2.1') {
      try {
        const used = new Set();
        for (const source of sources) {
          const mapping = match.analyzeSource(source, base, { order });
          if (mapping.fit !== 'exact') throw Error('Store needs an exact embedded Base Palette. Turn Store off to preview a mapped Base.');
          match.applyMapping(source, mapping).forEach(slot => used.add(slot));
        }
        applied.opacityChanges = require('./sff_stored_applied_opacity').alphaChanges(archive, baseId, applied.appliedId, used);
      } catch (error) { applied = { ok: false, reason: error.message }; }
    } else {
      const issue = appliedSlot0Problem(sources, base, candidates.find(item => item.id === applied.appliedId), order);
      if (issue) {
        const reason = `${issue} Turn Store off for a preview or choose a compatible Applied Palette.`;
        if (storeApplied) applied = { ok: false, reason };
        else applied.warnings.push(issue);
      }
    }
  }
  let preview = null;
  if (previewMode !== 'none' && row?.mapping) {
    const source = sources[0], indices = match.applyMapping(source, row), colors = applied.ok ? applied.previewColors : base.colors;
    const scale = previewMode === 'thumbnail' ? Math.min(1, 140 / Math.max(source.width, source.height)) : 1;
    const width = Math.max(1, Math.floor(source.width * scale)), height = Math.max(1, Math.floor(source.height * scale));
    let view = indices;
    if (scale < 1) {
      view = Buffer.alloc(width * height);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        view[y * width + x] = indices[Math.floor(y / scale) * source.width + Math.floor(x / scale)];
      }
    }
    preview = { appliedId: applied.ok ? applied.appliedId : baseId, indicesHash: require('crypto').createHash('sha256').update(indices).digest('hex'), dataUri: 'data:image/png;base64,' + encodeIndexed(width, height, view, colors).toString('base64') };
  }
  return { ...out, applied, preview, suggested: match.suggestVariants(baseId, candidates, layouts) };
}

// Writer-side counterpart of the recommendation: when every indexed source maps to the chosen palette by index
// evidence (identity, slot-0 color, reindex or reversed), derive indexed PNGs whose indexes ARE the palette slots.
// Colors alone cannot separate slots that share one RGB, so this never falls back to color matching: if any source
// is unindexed, partial-alpha or ambiguous it returns null and the existing reviewed master route decides.
function indexedMasterMapping({ buffers, colors, sffVersion, hasStoredZero = true, order = 'auto' }) {
  const target = { id: 'master', colors: effectiveColors(colors, sffVersion, hasStoredZero) };
  const fits = [], mapped = [], used = new Set();
  const sources = buffers.map(sourceFromPng), rows = sources.map(source => match.analyzeSource(source, target, { order }));
  const blocked = rows.find(row => row.slot0Opacity);
  if (blocked) throw new Slot0OpacityError(`${blocked.reason} Choose a compatible palette or cancel.`);
  if (sources.some((source, index) => source.kind !== 'indexed' || !rows[index].mapping)) {
    // The legacy exact-color route treats indexed source slot 0 as transparent.
    // Do not fall through to it when the decoded pixels prove otherwise.
    for (const source of sources) {
      if (source.kind !== 'indexed') continue;
      let count = 0;
      for (const index of source.indices) if (index === 0) count += 1;
      const problem = match.slot0OpacityProblem(source.palette[0]?.[3], 0, count, 'source index 0');
      if (problem) throw new Slot0OpacityError(`${problem} Choose a compatible palette or cancel.`);
    }
    return null;
  }
  for (const [at, source] of sources.entries()) {
    const row = rows[at];
    const indices = match.applyMapping(source, row);
    indices.forEach(slot => used.add(slot));
    mapped.push(encodeIndexed(source.width, source.height, indices, target.colors));
    if (!fits.includes(row.fit)) fits.push(row.fit);
  }
  return { buffers: mapped, fits, usedSlots: used.size };
}

function indexedArchiveMapping({ buffers, archive, paletteIndex, order }) {
  const { version } = classifySffVersion(archive);
  return indexedMasterMapping({ buffers, colors: paletteRgba(archive, paletteIndex), sffVersion: version,
    hasStoredZero: hasPaletteZero(resolvedPalette(archive, paletteIndex)), order });
}

module.exports = { Slot0OpacityError, indexedMasterMapping, indexedArchiveMapping, assertEmbeddedSlot0Opacity, sourceFromPng, candidatesFromArchive, selectionFor, quickAddBaseRecommendation, quickAddPalettePlan };
