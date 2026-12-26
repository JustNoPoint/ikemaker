'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { readSff, resolvedPalette, paletteRgba } = require('./sff_reader');
const { readIndexedPng8 } = require('./sff_png8_source');
const { classifySffVersion } = require('./sff_version_profile');
const { cropIndexedPng8 } = require('./sff_crop_source');

const hash = value => createHash('sha256').update(value).digest('hex');
const sameReview = (left, right) => left?.seal === right?.seal;

function alphaChanges(archive, baseId, appliedId, used) {
  const tables = [baseId, appliedId].map(id => {
    const found = archive.palettes.filter(palette => `${palette.group},${palette.number}` === id);
    if (found.length !== 1) throw Error(`Choose one exact embedded palette ${id} before storing Applied.`);
    const palette = resolvedPalette(archive, found[0].index);
    const count = palette?.colorsRgba?.length ?? Math.floor((palette?.dataSize || 0) / 4);
    return { id, count, colors: paletteRgba(archive, found[0].index) };
  });
  const alphaAt = (table, slot) => {
    const alpha = table.colors?.[slot]?.[3];
    if (slot >= table.count || !Number.isInteger(alpha)) {
      throw Error(`Opacity of used slot ${slot} is unknown in palette ${table.id}. Turn Store off or choose a complete palette.`);
    }
    return alpha;
  };
  return [...used].sort((a, b) => a - b).flatMap(slot => {
    const [before, after] = tables.map(table => alphaAt(table, slot));
    return before === after ? [] : [{ slot, before, after }];
  });
}

// The prepared writer rows already contain the exact crop/remap. Before packaging,
// apply the same crop to the sealed indexed PNG so the confirmation covers only
// pixels that actually survive this write.
function inspect(draft, ready, { prepared = false } = {}) {
  const baseId = draft.addedSpritePaletteId, appliedId = draft.storedSpritePaletteId;
  if (draft.configuration.paletteMode !== 'target' || !baseId || !appliedId || baseId === appliedId || draft.target?.sffVersion !== '2.1') return null;
  const filename = path.resolve(draft.target.path), archive = readSff(filename), fingerprint = hash(archive.buffer);
  if (classifySffVersion(archive).version !== '2.1' || fingerprint !== draft.target.expectedFingerprint) {
    throw Error('The exact SFF 2.1 target changed. Review Applied opacity again before writing.');
  }
  const used = new Set();
  const rows = ready.map(row => {
    const source = row.source, stat = fs.statSync(source.path);
    if (!stat.isFile() || stat.size > 32 * 1024 * 1024) throw Error('The indexed source is unavailable for the Applied opacity review.');
    let bytes = fs.readFileSync(source.path);
    if (hash(bytes) !== String(source.byteHash).toLowerCase()) throw Error('The indexed source changed. Review Applied opacity again before writing.');
    if (!prepared && ['before-axis', 'after-axis'].includes(row.cropMode)) bytes = cropIndexedPng8(bytes).buffer;
    const png = readIndexedPng8(bytes);
    png.indices.forEach(slot => used.add(slot));
    return [row.identity, png.width, png.height, hash(png.indices)];
  });
  const changes = alphaChanges(archive, baseId, appliedId, used);
  return { filename, baseId, appliedId, changes, seal: hash(JSON.stringify([filename, fingerprint, baseId, appliedId, rows, changes])) };
}

function details(changes) {
  return changes.map(({ slot, before, after }) => `Slot ${slot}: alpha ${before} → ${after}`).join('\n');
}

async function confirm(api, reports) {
  const changed = reports.filter(report => report?.changes.length);
  if (!changed.length) return 'approve';
  const approve = 'Approve opacity changes and write', keepBase = 'Keep Base (turn Store off)';
  const action = await api.window.showWarningMessage('Stored Applied changes pixel opacity.', {
    modal: true,
    detail: changed.map(report => `${report.filename}\nBase ${report.baseId} → Applied ${report.appliedId}\n${details(report.changes)}`).join('\n\n')
  }, approve, keepBase);
  return action === approve ? 'approve' : action === keepBase ? 'base' : 'cancel';
}

module.exports = { alphaChanges, inspect, details, confirm, sameReview };
