'use strict';

// "Review retained layout": carry Scratch B's retained index map into the
// Layout candidate. Only the candidate draft changes; saving, output and
// adoption stay with the reviewed migration controls.
const migrationModel = require('./palette_index_migration_model');

function checkedMap(map) {
  if (!Array.isArray(map) || map.length !== 256 || map[0] !== 0 || new Set(map).size !== 256 ||
      map.some(value => !Number.isInteger(value) || value < 0 || value > 255)) {
    throw new Error('Scratch has no complete retained index layout.');
  }
  return map;
}

// Scratch must be a pure rearrangement of the palette the draft was made from.
function assertSamePalette(authorityColors, map, scratchColors) {
  checkedMap(map);
  for (let index = 1; index < 256; index++) {
    const before = authorityColors?.[index], after = scratchColors?.[map[index]];
    if (!before || !after || [0, 1, 2].some(channel => Number(before[channel]) !== Number(after[channel]))) {
      throw new Error('Scratch colors differ from the layout source palette. Select the palette used to load Scratch, and undo color edits, before reviewing its layout.');
    }
  }
}

function candidateEdited(plan) {
  return plan.slots.some((slot, at) => slot ? slot.kind !== 'source' || slot.sourceIndex !== at : true);
}

// map[source index] = destination slot.
function applyIndexMap(plan, map) {
  checkedMap(map);
  const bySource = new Map(plan.slots.filter(slot => slot?.kind === 'source').map(slot => [slot.sourceIndex, slot]));
  if (bySource.size !== 256) throw new Error('This layout has reclaimed or added slots. Start a fresh layout before loading the Scratch arrangement.');
  const slots = Array(256);
  for (let index = 0; index < 256; index++) slots[map[index]] = bySource.get(index);
  const next = structuredClone(plan);
  next.slots = structuredClone(slots);
  next.revision = plan.revision + 1;
  next.parentRevisionHash = migrationModel.semanticHash(plan);
  return migrationModel.normalizePlan(next);
}

async function run({ message, current, start, append, confirm }) {
  const map = checkedMap(message.map);
  let saved = current();
  const fresh = !saved;
  if (fresh) { await start(); saved = current(); }
  if (!saved) throw new Error('The layout draft could not be started.');
  assertSamePalette(saved.authority.colors, map, message.colors);
  if (!fresh && candidateEdited(saved.plan) && !(await confirm())) return false;
  append(plan => applyIndexMap(plan, map));
  return true;
}

module.exports = { checkedMap, assertSamePalette, candidateEdited, applyIndexMap, run };
