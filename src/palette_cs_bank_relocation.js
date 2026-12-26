'use strict';

const { updatePadding } = require('./palette_cs_bank_padding');

function fail(message) { throw new Error(message); }

function isByteSlot(value) { return Number.isInteger(value) && value > 0 && value < 256; }

function auditPairs(pairs, label) {
  if (!Array.isArray(pairs) || pairs.length === 0) fail(label + ' pairs must be a non-empty array');
  const sources = [];
  const destinations = [];
  const sourceSet = new Set();
  const destinationSet = new Set();
  for (const pair of pairs) {
    if (!Array.isArray(pair) || pair.length !== 2) fail(label + ' pair must be [source, destination]');
    const source = pair[0];
    const destination = pair[1];
    if (!isByteSlot(source) || !isByteSlot(destination)) fail(label + ' slots must be nonzero byte values');
    if (sourceSet.has(source)) fail(label + ' sources must be distinct');
    if (destinationSet.has(destination)) fail(label + ' destinations must be distinct');
    sourceSet.add(source);
    destinationSet.add(destination);
    sources.push(source);
    destinations.push(destination);
  }
  return { sources, destinations, sourceSet };
}

function relocateBank(draft, plan, organizer, inventoryHash, undo = false) {
  if (!draft || !plan) fail('Draft and plan are required');
  const before = auditPairs(draft.pairs, 'Draft');
  const after = auditPairs(plan.pairs, 'Plan');
  if (before.sources.length !== after.sources.length) fail('Plan and draft pair counts differ');
  for (let i = 0; i < before.sources.length; i += 1) {
    if (before.sources[i] !== after.sources[i]) fail('Plan and draft sources must match in order');
  }
  for (const destination of before.destinations.concat(after.destinations)) {
    if (before.sourceSet.has(destination)) fail('Destinations must not overlap sources');
  }
  let noOp = true;
  for (let i = 0; i < before.destinations.length; i += 1) {
    if (before.destinations[i] !== after.destinations[i]) { noOp = false; break; }
  }
  if (noOp) fail('Relocation must change at least one destination');
  const remap = new Map();
  for (let i = 0; i < before.destinations.length; i += 1) remap.set(before.destinations[i], after.destinations[i]);
  const remapGroups = (groups, label) => {
    if (!Array.isArray(groups)) fail(label + ' must be an array of groups');
    const seen = new Set();
    const result = groups.map((group) => {
      if (!group || typeof group.name !== 'string' || !Array.isArray(group.memberIndexes)) fail(label + ' group must have name and memberIndexes');

      const memberIndexes = group.memberIndexes.map((member) => {
        if (!isByteSlot(member)) fail(label + ' memberIndexes must be integers');
        if (!remap.has(member) && after.destinations.includes(member)) fail('New destination overlaps an existing group');
        if (seen.has(member)) fail(label + ' has duplicate membership');
        seen.add(member);
        return remap.has(member) ? remap.get(member) : member;
      });
      return Object.assign({}, group, { memberIndexes });
    });
    if (before.destinations.some(i => !seen.has(i))) fail('Missing bank slot in ' + label);
    return result;
  };
  const remapColors = (entries, label) => {
    if (!Array.isArray(entries)) fail(label + ' must be an array');
    return entries.map((entry) => {
      if (!entry || !Number.isInteger(entry.paletteIndex) || !Number.isInteger(entry.slot)) fail(label + ' entry must have paletteIndex and slot');
      if (!remap.has(entry.slot)) fail(label + ' slot must be an old destination');
      return Object.assign({}, entry, { slot: remap.get(entry.slot) });
    });
  };
  const revisionBase = draft.revision;
  if (!Number.isSafeInteger(revisionBase) || revisionBase < 0 || revisionBase >= Number.MAX_SAFE_INTEGER) fail('Draft revision cannot be incremented safely');
  let undoDestinationSlots;
  if (undo) {
    const stored = draft.undoDestinationSlots;
    if (!Array.isArray(stored) || stored.length !== after.destinations.length) fail('Undo does not match stored destinations');
    for (let i = 0; i < after.destinations.length; i += 1) {
      if (stored[i] !== after.destinations[i]) fail('Undo does not match stored destinations');
    }
    undoDestinationSlots = null;
  } else {
    undoDestinationSlots = before.destinations.slice();
  }
  const nextDraft = Object.assign({}, draft, {
    revision: revisionBase + 1,
    pairs: after.sources.map((source, i) => [source, after.destinations[i]]),
    destinationSlots: after.destinations.slice(),
    undoDestinationSlots,
    zones: remapGroups(draft.zones, 'zones')
  });
  if (draft.undoOrder != null) nextDraft.undoOrder = remapGroups(draft.undoOrder, 'undoOrder');
  if (draft.overrides !== undefined) nextDraft.overrides = remapColors(draft.overrides, 'overrides');
  if (draft.undoColors !== undefined) nextDraft.undoColors = remapColors(draft.undoColors, 'undoColors');
  if (draft.showCells) {
    const palette = plan.palettes && plan.palettes[draft.paletteIndex];
    if (!palette || !Array.isArray(palette.colors)) fail('Plan palette colors are required for showCells');
    nextDraft.cellPalette = palette.colors.map((color) => (Array.isArray(color) ? color.slice() : color));
  }
  return updatePadding(plan, organizer, inventoryHash, nextDraft);
}

module.exports = { relocateBank };