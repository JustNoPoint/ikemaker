'use strict';

const crypto = require('crypto');
const path = require('path');
const { readSff, spritePng } = require('./sff_reader');
const { inspectArchive, chooseReviewedSprites } = require('./palette_sff_template_intake');
const { buildCollective } = require('./palette_collective_model');
const { promptBank } = require('./palette_cs_bank_draft');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

// Read-only intake: PNG buffers are returned as write tuples, never persisted
// here. Preserve mode keeps semantic slots distinct; duplicates are never merged.
async function chooseBankIntake({ filename, window, root, assertCurrent }) {
  const archive = await readSff(filename);
  const inventory = inspectArchive(archive, filename);
  const assertFresh = () => assertCurrent(inventory.source.byteHash);
  assertFresh();

  const families = new Map();
  for (const row of inventory.rows) {
    if (!row.indexed || row.error) continue;
    const owner = row.ownerPhysicalIndex;
    if (!Number.isInteger(owner) || owner < 0) continue;
    if (!families.has(owner)) families.set(owner, []);
    families.get(owner).push(row.physicalIndex);
  }
  if (!families.size) throw new Error('No valid indexed sprite families in this SFF.');

  let owner;
  if (families.size === 1) owner = [...families.keys()][0];
  else {
    const pick = await window.showQuickPick([...families.entries()].map(([id, ids]) => ({
      label: `Palette ${archive.palettes[id].group},${archive.palettes[id].number} (physical ${id})`, description: `${ids.length} indexed sprite(s)`, owner: id
    })), { title: 'Separate sprites — choose a palette family' });
    if (!pick) return undefined;
    owner = pick.owner;
  }
  assertFresh();

  const review = await chooseReviewedSprites(window, inventory, { mode: 'preserve', separators: 0, physicalIndexes: families.get(owner) });
  if (!review || !review.ready || !review.rows.length) return undefined;
  assertFresh();

  const picks = await window.showQuickPick(review.rows.map(row => ({
    label: `${row.group},${row.number} — physical ${row.physicalIndex}`,
    description: `${row.slots.length} source slots`, physicalIndex: row.physicalIndex
  })), { canPickMany: true, title: 'Select sprites for the new bank. Unchecked sprites keep their original colors.' });
  if (!picks || !picks.length) return undefined;
  const allowed = new Set(review.rows.map(row => row.physicalIndex));
  const selected = [...new Set(picks.map(item => item.physicalIndex))];
  if (selected.some(id => !Number.isInteger(id) || !allowed.has(id))) throw new Error('FX selection does not belong to the reviewed sprites.');
  assertFresh();

  const records = [], writes = [], inputs = [];
  for (const row of review.rows) {
    const buffer = spritePng(archive, archive.sprites[row.physicalIndex], null, true);
    const file = path.resolve(root, `p${row.physicalIndex}.png`);
    records.push({ ...row, filename: file, byteHash: sha(buffer) });
    writes.push([file, buffer]);
    inputs.push({ filename: file, buffer });
  }
  const collective = buildCollective(inputs);
  const byPath = new Map(collective.images.map(image => [image.filename, image]));
  const assigned = new Set(selected);
  const selectedImageIds = records.filter(record => assigned.has(record.physicalIndex)).map(record => {
    const image = byPath.get(record.filename);
    if (!image) throw new Error(`Collective image missing for ${record.filename}.`);
    return image.imageId;
  });

  const chosen = {
    collective, root, sourceKind: 'sff-indexed', indexed: true,
    sffSource: { ...inventory.source, records, review: { ...review, rows: undefined }, sourceMayBeModified: false, destination: null, adoption: null }
  };
  const session = {
    revision: 0,
    context: { kind: 'collective-source', origin: { targetSff: filename } },
    organizer: { templateSource: { sff: chosen.sffSource } },
    collective: { inventoryHash: collective.inventoryHash, selectedImageIds }
  };
  const draft = await promptBank({ window, session, archive, collective, assertFresh });
  assertFresh();
  if (!draft) return undefined;
  return { chosen, draft, selectedImageIds, writes };
}

module.exports = { chooseBankIntake };