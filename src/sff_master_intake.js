'use strict';
const { decodePng } = require('./palette_index_organizer_model');
const { readIndexedPng } = require('./palette_indexed_png');
const { encodeIndexed } = require('./sff_palette_remap');
const { applyTransparencyMask, assertPartialAlphaReviewed } = require('./sff_intake_transparency');
const key = rgba => rgba.join(',');
// options.transparency (optional): shared intake mask settings or plan. When
// supplied, keyed pixels are treated as transparent before matching, so a
// keyed background never becomes an unmatched or visible master color.
function analyzeExactMaster(buffers, colors, options = {}) {
  return analyzeExactMasterImages(buffers.map(decodeWithTransparentZero), colors, options);
}
// Index 0 of an indexed PNG is transparent even without tRNS (SFF convention),
// so it is never colour-matched to an opaque master slot.
function decodeWithTransparentZero(buffer) {
  const image = decodePng(buffer);
  if (buffer[25] === 3) readIndexedPng(buffer).indices.forEach((index, pixel) => { if (!index) image.rgba[pixel * 4 + 3] = 0; });
  return image;
}
function analyzeExactMasterImages(decoded, colors, options = {}) {
  if (!Array.isArray(colors) || colors.length !== 256 || colors.some(row => !Array.isArray(row) || row.length !== 4) || colors[0][3] !== 0) throw Error('The indexing master must contain 256 RGBA entries with transparent index 0.');
  const candidates = new Map(), used = new Map();
  colors.forEach((rgba, index) => { if (index && rgba[3] > 0) { const id = key(rgba); if (!candidates.has(id)) candidates.set(id, []); candidates.get(id).push(index); } });
  const masked = options.transparency ? applyTransparencyMask(decoded, options.transparency) : null;
  const images = masked ? masked.images : decoded;
  images.forEach((image, imageIndex) => { for (let at = 0; at < image.rgba.length; at += 4) {
    const rgba = [...image.rgba.subarray(at, at + 4)]; if (!rgba[3]) continue;
    const id = key(rgba); if (!used.has(id)) used.set(id, { rgba, pixels: 0, images: new Set(), candidates: candidates.get(id) || [] });
    const row = used.get(id); row.pixels++; row.images.add(imageIndex);
  } });
  const rows = [...used].map(([id, row]) => ({ id, ...row, images: [...row.images] }));
  // Only on the user's explicit request: collect every eligible slot at the
  // minimum distance. Equal distances and duplicate colors both require a choice.
  // options.equalAlpha (SFF 2.1 stores only RGB per pixel, so the master slot's alpha IS the pixel opacity): only master colors with the SAME alpha are
  // candidates and only RGB distance is measured, so nearest never changes opacity. No such color leaves the row unmatched (alphaBlocked).
  if (options.nearest) for (const row of rows) if (!row.candidates.length) {
    let best = Infinity;
    for (const [id, indexes] of candidates) {
      const values = id.split(',').map(Number);
      if (options.equalAlpha && values[3] !== row.rgba[3]) continue;
      const distance = values.slice(0, options.equalAlpha ? 3 : 4).reduce((sum, value, channel) => sum + (value - row.rgba[channel]) ** 2, 0);
      if (distance < best) {
        best = distance;
        row.candidates = [];
      }
      if (distance === best) row.candidates.push(...indexes);
    }
    if (row.candidates.length) {
      row.candidates.sort((a, b) => a - b);
      row.nearest = true;
    } else if (options.equalAlpha) row.alphaBlocked = true;
  }
  const transparency = masked ? { plan: masked.plan, stats: masked.stats, totals: masked.totals, warnings: masked.warnings } : null;
  return { images, colors, rows, ambiguities: rows.filter(row => row.candidates.length > 1), unmatched: rows.filter(row => !row.candidates.length), transparency, partialAlpha: partialAlphaSummary(rows, transparency) };
}
// Exact RGBA matching never changes opacity; the only partial-alpha change on
// this route is a partially transparent pixel removed by the key.
function partialAlphaSummary(rows, transparency) {
  const retained = rows.filter(row => row.rgba[3] > 0 && row.rgba[3] < 255).reduce((sum, row) => sum + row.pixels, 0);
  return Object.freeze({ keyedPartialAlphaPixels: transparency?.totals.keyedPartialAlphaPixels || 0, partialAlphaChangedPixels: 0, retainedPartialAlphaPixels: retained });
}
// Truthful refusal wording for nearest-color rows that have no master color of the same opacity.
function alphaBlockedReason(rows) {
  const blocked = rows.filter(row => row.alphaBlocked), alphas = [...new Set(blocked.map(row => row.rgba[3]))].sort((a, b) => a - b);
  return blocked.length ? `${blocked.length} used source color(s) have no master color with the same opacity (alpha ${alphas.join(', ')}). Nearest-color matching never changes opacity on SFF 2.1; nothing was changed. Choose a master that has that opacity, True Color, or Needs Palette.` : '';
}
// Nearest-color matching on SFF 2.1 is restricted to equal alpha (see analyzeExactMasterImages); SFF 2.0 keeps the existing behavior.
function nearestPolicy(archive, options = {}) {
  const version = archive?.header?.version;
  return options.nearest && Array.isArray(version) && version[0] === 2 && version[2] === 1 ? { ...options, equalAlpha: true } : options;
}
function resolveMasterIndex(row, decisions) {
  const index = row.candidates.length === 1 ? row.candidates[0] : decisions[row.id];
  if (!Number.isInteger(index) || !row.candidates.includes(index)) throw Error(`Choose the intended master index for used color ${row.id}; eligible indexes: ${row.candidates.join(', ')}.`);
  return index;
}
function materializeExactMaster(plan, decisions = {}, options = {}) {
  const blocked = alphaBlockedReason(plan.unmatched);
  if (blocked) throw Error(blocked);
  if (plan.unmatched.length) throw Error(`${plan.unmatched.length} used source color(s) do not exactly match the master. No nearest-color remap was performed. Choose Needs Palette for deliberate color review or True Color to preserve the source.`);
  if (plan.partialAlpha) assertPartialAlphaReviewed(plan.partialAlpha, options);
  const assigned = new Map(plan.rows.map(row => [row.id, resolveMasterIndex(row, decisions)]));
  return plan.images.map(image => {
    const indices = Buffer.alloc(image.width * image.height);
    for (let at = 0, pixel = 0; at < image.rgba.length; at += 4, pixel++) indices[pixel] = image.rgba[at + 3] ? assigned.get(key([...image.rgba.subarray(at, at + 4)])) : 0;
    return encodeIndexed(image.width, image.height, indices, plan.colors);
  });
}
async function reviewExactMaster(api, buffers, colors, paletteId, options = {}) {
  const plan = analyzeExactMaster(buffers, colors, { transparency: options.transparency, nearest: options.nearest, equalAlpha: options.equalAlpha }), decisions = {};
  if (plan.unmatched.length) { materializeExactMaster(plan, {}, options); }
  if (options.interactive === false && plan.ambiguities.length) throw Error('Used colors have multiple eligible master indexes. Review the master index choices before Write SFF; no index was guessed and nothing was written.');
  for (const row of plan.ambiguities) {
    const choices = row.candidates.map(index => ({
      label: `Master index ${index}`,
      description: `RGBA ${row.id}${row.nearest ? ` → nearest ${key(colors[index])}` : ''}; ${row.pixels} pixel(s) in ${row.images.length} image(s)`,
      index
    }));
    const selected = await api.window.showQuickPick(choices, {
      title: `Palette ${paletteId}: choose the intended index for this used color`,
      placeHolder: row.nearest
        ? 'Choose an equally close slot for this batch. Cancel leaves the batch unchanged.'
        : 'Equal RGB does not prove the intended color-separation role. Cancel leaves the batch unchanged.'
    });
    if (!selected) return null;
    decisions[row.id] = selected.index;
  }
  const mapped = materializeExactMaster(plan, decisions, options);
  const replacements = plan.rows.filter(row => row.nearest).map(row => {
    const slot = resolveMasterIndex(row, decisions);
    return { source: row.rgba, slot, destination: colors[slot] };
  });
  const nearestColors = replacements.map(row => [key(row.source), key(row.destination)]);
  return { buffers: mapped, nearestColors, replacements, decisions, usedColors: plan.rows.length, ambiguousColors: plan.ambiguities.length, transparency: plan.transparency, partialAlpha: plan.partialAlpha };
}
async function prepareMasterAdmission(api, targetFilename, admission, assertCurrent, options = {}) {
  const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), reader = require('./sff_reader');
  const archive = reader.readSff(targetFilename), paletteId = admission.palette.slice(7), matches = archive.palettes.filter(row => `${row.group},${row.number}` === paletteId);
  if (matches.length !== 1) throw Error('The selected master must resolve to exactly one embedded palette.');
  options = nearestPolicy(archive, options);
  const colors = reader.paletteRgba(archive, matches[0].index);
  const direct = !options.transparency && !options.nearest ? require('./sff_base_palette_host').indexedArchiveMapping({ buffers: admission.admittedBuffers, archive, paletteIndex: matches[0].index, order: options.order }) : null;
  const mapped = direct ? { buffers: direct.buffers, decisions: {}, nearestColors: [], usedColors: direct.usedSlots, ambiguousColors: 0, transparency: null, partialAlpha: null } : await reviewExactMaster(api, admission.admittedBuffers, colors, paletteId, options);
  if (!mapped) return null;
  assertCurrent();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-master-intake-'));
  try {
    const paths = mapped.buffers.map((buffer, index) => { const filename = path.join(directory, `mapped_${String(index).padStart(5, '0')}.png`); fs.writeFileSync(filename, buffer, {flag:'wx'}); return filename; });
    return { ...admission, paths, admittedBuffers: mapped.buffers, paletteMode: 'target', paletteId, masterMask: mapped.transparency, masterReplacements: mapped.replacements, sourceProvenance: admission.sourceProvenance.map(row => ({ ...row, exactMaster: { id: paletteId, colorHash: crypto.createHash('sha256').update(JSON.stringify(colors)).digest('hex'), decisions: mapped.decisions, ...(mapped.nearestColors.length ? { nearestColors: mapped.nearestColors } : {}), ...(mapped.transparency ? { transparency: { mode: mapped.transparency.plan.mode, key: mapped.transparency.plan.key, scope: mapped.transparency.plan.scope ?? null, alphaFallback: mapped.transparency.plan.alphaFallback === true, keyedPixels: mapped.transparency.totals.keyedPixels, keyedPartialAlphaPixels: mapped.transparency.totals.keyedPartialAlphaPixels } } : {}) } })), dispose() { fs.rmSync(directory, {recursive:true,force:true}); } };
  } catch (error) { fs.rmSync(directory, {recursive:true,force:true}); throw error; }
}
module.exports = { alphaBlockedReason, nearestPolicy, analyzeExactMaster, analyzeExactMasterImages, materializeExactMaster, reviewExactMaster, prepareMasterAdmission };
