'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { readIndexedPng8 } = require('./sff_png8_source');
const { transactionalWrite } = require('./mutation_safety');
const { allocatePlacement, normalizeLabel } = require('./sff_quick_index_workshop');

// Only reviewed Quick Index batches share a table. Ordinary image-palette
// imports retain their existing independent palette allocation policy.
function bindQuickIndexPalettes(draft, additions, buffers, directory) {
  const groups = new Map();
  additions.forEach((source, index) => {
    const token = source.provenance?.quickIndex?.token;
    if (!token) return;
    if (!/^[a-f0-9]{64}$/.test(token)) throw Error('Quick Index palette review is invalid. Review the batch again.');
    const colors = readIndexedPng8(buffers[index]).colors;
    const signature = JSON.stringify(colors);
    const placement = source.provenance.quickIndex.placement;
    const name = normalizeLabel(source.provenance.quickIndex.label);
    if (!groups.has(token)) groups.set(token, { colors, signature, placement, name, sources: [] });
    const group = groups.get(token);
    if (signature !== group.signature || name !== group.name || JSON.stringify(placement) !== JSON.stringify(group.placement)) throw Error('Quick Index images no longer share the reviewed palette. Review the batch again.');
    group.sources.push(source);
  });
  if (!groups.size) return;
  if (draft.configuration.imagePaletteTableOrder === 'reversed') throw Error('Quick Index uses the reviewed index order. Turn off reversed palette order.');
  const paletteGroup = Number(draft.configuration.imagePaletteGroup);
  if (!Number.isInteger(paletteGroup) || paletteGroup < 0 || paletteGroup > 65535) throw Error('Choose a valid Quick Index palette group.');
  const imported = [...(draft.configuration.importedPalettes || [])];
  const occupied = new Set([...(draft.target?.palettes || []), ...imported].map(p => p.id || `${p.group},${p.number}`));
  for (const [token, { colors, sources, placement, name }] of groups) {
    const group = placement?.group ?? paletteGroup;
    const number = allocatePlacement(placement || { group, number: null }, occupied);
    const id = `${group},${number}`;
    occupied.add(id);
    const bytes = Buffer.from(colors.flatMap(color => color.slice(0, 3)));
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    fs.mkdirSync(directory, { recursive: true });
    const filename = path.join(directory, `quick-index-${hash}.act`);
    if (!fs.existsSync(filename)) transactionalWrite(fs, filename, bytes, { allowExisting: false, backup: false, journal: false, label: 'private-quick-index-palette' });
    if (!fs.readFileSync(filename).equals(bytes)) throw Error('The retained Quick Index palette changed. Review the batch again.');
    imported.push({ id, group, number, path: filename, byteHash: hash.toUpperCase(), alphaTable: colors.map(color => color[3]), tableOrder: 'index', ...(name ? { reviewedQuickIndexName:{ name, token } } : {}) });
    for (const source of sources) draft.configuration.overrides[source.id] = { ...(draft.configuration.overrides[source.id] || {}), paletteId: id };
  }
  draft.configuration.importedPalettes = imported;
}

module.exports = { bindQuickIndexPalettes };
