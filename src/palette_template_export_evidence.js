'use strict';

const path = require('node:path');
const { hash } = require('./palette_template_finalization');
const { MAX_PIXELS } = require('./palette_image_template_layout');
const { visualSwatchCoverage } = require('./palette_family_template_sync');

const DIGEST = /^[a-f0-9]{64}$/;
const FORMATS = new Set(['indexed-png', 'rgba-png', 'pcx', 'bmp']);
const OUTPUT_ROLES = new Set(['image', 'sidecar', 'image-session', 'template-checkpoint']);

function reviewedOutput(output) {
  if (!path.isAbsolute(output?.filename || '') || !OUTPUT_ROLES.has(output.role) ||
      (output.exists !== false && !DIGEST.test(output.replaces || '')) || !DIGEST.test(output.byteHash || '') ||
      !Number.isSafeInteger(output.byteLength) || output.byteLength < 1) {
    throw Error('Review a new absolute destination and verify each prepared output before export.');
  }
  return { filename: path.normalize(output.filename), role: output.role, byteHash: output.byteHash, byteLength: output.byteLength, ...(output.exists ? {replaces: output.replaces} : {}) };
}

function separationReview(input) {
  const s = input && input.separation;
  if (!s || typeof s !== 'object' || (input.format && input.format !== 'indexed-png')) return null;
  const { archiveFilename: f, sourceId, name, selected, pairs, paletteAuthority: pa, paletteIndex: pi, revision, zones } = s;
  if (typeof f !== 'string' || !f || !path.isAbsolute(f) || path.normalize(f) !== f || path.extname(f).toLowerCase() !== '.sff') return null;
  if (typeof sourceId !== 'string' || !DIGEST.test(sourceId) || typeof name !== 'string' || !name.trim()) return null;
  const ok = (n) => Number.isSafeInteger(n) && n >= 0;
  const slot = (n) => Number.isSafeInteger(n) && n >= 1 && n <= 255;
  const uniq = (a) => new Set(a).size === a.length;
  if (!Array.isArray(selected) || !selected.length || ![...selected].every(ok) || !uniq(selected)) return null;
  if (!ok(pi) || !ok(revision) || !Array.isArray(pa) || pi >= pa.length) return null;
  const phys = new Set(), eff = new Set();
  for (const e of pa) {
    if (!e || typeof e !== 'object' || !ok(e.physicalIndex) || !ok(e.effectiveOwnerPhysicalIndex)) return null;
    if (!ok(e.colorCount) || e.colorCount < 1 || e.colorCount > 256) return null;
    if (phys.has(e.physicalIndex) || eff.has(e.effectiveOwnerPhysicalIndex)) return null;
    phys.add(e.physicalIndex); eff.add(e.effectiveOwnerPhysicalIndex);
    // These are reviewed physical slot lists. Never infer availability from palette length or color.
    if (!Array.isArray(e.free) || !Array.isArray(e.reserved) || !uniq(e.free) || !uniq(e.reserved)) return null;
    if (![...e.free].every(n => slot(n) && n < e.colorCount && !e.reserved.includes(n)) ||
        ![...e.reserved].every(n => ok(n) && n < e.colorCount)) return null;
  }
  if (!Array.isArray(pairs) || !pairs.length) return null;
  const used = new Set();
  for (const p of pairs) {
    if (!Array.isArray(p) || p.length !== 2 || !slot(p[0]) || !slot(p[1]) || p[0] === p[1]) return null;
    if (used.has(p[0]) || used.has(p[1])) return null;
    if (pa.some(e => p[0] >= e.colorCount || !e.free.includes(p[1]))) return null;
    used.add(p[0]); used.add(p[1]);
  }
  if (!Array.isArray(zones)) return null;
  const limit = pa[pi].colorCount, zn = new Set(), zs = new Set(), oz = [];
  for (const z of zones) {
    if (!z || typeof z !== 'object' || Object.keys(z).length !== 2 || typeof z.name !== 'string' || !z.name.trim()) return null;
    if (!Array.isArray(z.memberIndexes) || ![...z.memberIndexes].every((m) => slot(m) && m < limit) || !uniq(z.memberIndexes)) return null;
    if (zn.has(z.name) || z.memberIndexes.some((m) => zs.has(m))) return null;
    zn.add(z.name); z.memberIndexes.forEach((m) => zs.add(m));
    oz.push({ name: z.name, memberIndexes: z.memberIndexes.slice() });
  }
  const out = { archiveFilename: f, sourceId, name, selected: selected.slice(), pairs: pairs.map((p) => p.slice()), paletteIndex: pi, revision, zones: oz, paletteAuthorityHash: hash(pa) };
  const freeze = (o) => { if (o && typeof o === 'object') { Object.values(o).forEach(freeze); Object.freeze(o); } return o; };
  return freeze(out);
}

function buildTemplateExportReview(input) {
  const separation = input.separation === undefined ? null : separationReview(input);
  if (input.separation !== undefined && !separation) throw Error('Refresh the exact sprite bank and review its palette slots before exporting.');
  const { finalization, inventoryHash, format, background, outputs, indexedAuthority, swatches } = input;
  const { width, height } = finalization?.canvas || {}, padding = finalization?.padding;
  if (!DIGEST.test(finalization?.finalizationHash || '') || !DIGEST.test(inventoryHash || '') ||
      !Number.isSafeInteger(width) || width < 1 || !Number.isSafeInteger(height) || height < 1 ||
      width * height > MAX_PIXELS || padding !== 10 || !FORMATS.has(format)) {
    throw Error('Finalize the exact template dimensions and choose a supported export format first.');
  }
  const color = background?.rgba;
  if (!Array.isArray(color) || color.length !== 4 || color.some(value => !Number.isInteger(value) || value < 0 || value > 255) ||
      !(format === 'indexed-png' ? background.index === 0 : background.index === null)) {
    throw Error('Review the actual RGBA background and output index before exporting.');
  }
  if (!Array.isArray(outputs) || !outputs.length || outputs.length > OUTPUT_ROLES.size) throw Error('Review the exact template output files.');
  const files = outputs.map(reviewedOutput);
  const destinationKeys = files.map(file => process.platform === 'win32' ? file.filename.toLowerCase() : file.filename);
  if (new Set(destinationKeys).size !== files.length || !files.some(file => file.role === 'image') ||
      new Set(files.map(file => file.role)).size !== files.length) {
    throw Error('Use distinct destinations for the template image and its optional setup files.');
  }
  const image = files.find(file => file.role === 'image');
  const extension = format.endsWith('png') ? '.png' : '.' + format;
  if (path.extname(image.filename).toLowerCase() !== extension) throw Error('The output filename must match the reviewed export format.');

  let coverage = null;
  if (format === 'indexed-png') {
    if (indexedAuthority?.width !== width || indexedAuthority?.height !== height) throw Error('The indexed coverage evidence does not match the final template dimensions.');
    coverage = visualSwatchCoverage(separation ? { ...indexedAuthority, zones: separation.zones } : indexedAuthority, { intentionallyUnlistedIndexes: input.intentionallyUnlistedIndexes });
  }
  const unassignedColorIds = swatches?.unassignedColorIds || [];
  if (!Array.isArray(unassignedColorIds) || format === 'indexed-png' && unassignedColorIds.length > 256) throw Error('The reviewed unassigned swatches exceed the indexed palette limit.');
  const totalBytes = files.reduce((sum, file) => sum + file.byteLength, 0);
  if (!Number.isSafeInteger(totalBytes)) throw Error('The prepared outputs exceed the export size limit.');
  const review = { format, inventoryHash, finalizationHash: finalization.finalizationHash, width, height, padding,
    background: { rgba: color.slice(), index: background.index }, coverage, unassignedColorIds: unassignedColorIds.slice(0, 256),
    unassignedColorCount: unassignedColorIds.length, unassignedColorHash: hash(unassignedColorIds),
    files, totalBytes, ...(separation ? {separation} : {}), ...(input.presentation ? {presentation:input.presentation}: {}) };
  return { ...review, reviewHash: hash(review) };
}

function requireTemplateExportReview(expectedReviewHash, input) {
  const current = buildTemplateExportReview(input);
  if (current.reviewHash !== expectedReviewHash) throw Error('The template export changed during review. Review the output again.');
  return current;
}

module.exports = { buildTemplateExportReview, requireTemplateExportReview };
