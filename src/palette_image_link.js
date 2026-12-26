'use strict';

const { LIMITS, readIndexedPng, encodeIndexedPng, sha } = require('./palette_indexed_png');

const SCHEMA = 'ikemaker.palette-image-link';
const SCHEMA_VERSION = 1;

function normalizeDestination(destination) {
  if (typeof destination?.identity !== 'string' || !destination.identity.trim() || destination.identity.length > 4096) {
    throw new Error('Choose one exact destination palette before reviewing this image.');
  }
  const { identity, version, colors } = destination;
  if (!['2.0', '2.1'].includes(version)) throw new Error('The destination needs a verified SFF 2.0 or 2.1 palette.');
  if (!Array.isArray(colors) || colors.length < 1 || colors.length > 256) {
    throw new Error('The destination must supply its exact table of 1 to 256 stored RGBA entries.');
  }
  const stored = Array.from(colors, (color, slot) => {
    if (!Array.isArray(color) || color.length !== 4 ||
        Array.from(color).some(channel => !Number.isInteger(channel) || channel < 0 || channel > 255)) {
      throw new Error(`Destination slot ${slot} has no exact RGBA value.`);
    }
    return [...color];
  });
  // Classic SFF 2.0 uses a transparent index 0 and treats other slots as
  // opaque. Its reserved palette byte is not authored PNG opacity.
  const effective = version === '2.0'
    ? stored.map(([r, g, b], slot) => [r, g, b, slot === 0 ? 0 : 255])
    : stored;
  return {
    identity, version, stored, effective, entries: stored.length,
    storedHash: sha(Buffer.from(stored.flat())), effectiveHash: sha(Buffer.from(effective.flat()))
  };
}

function exactSource(bytes) {
  try { return readIndexedPng(bytes); }
  catch (error) {
    throw new Error(`Image linking requires a valid indexed PNG. Explicitly index true-color artwork first. ${error.message}`);
  }
}

function permutationWitness(input, source, target) {
  if (input == null) return null;
  if (!Array.isArray(input) || source.entries !== target.entries || input.length !== source.entries) {
    throw new Error('A known reorder must cover the full, unchanged table length.');
  }
  const permutation = Array.from(input);
  if (new Set(permutation).size !== source.entries ||
      permutation.some(slot => !Number.isInteger(slot) || slot < 0 || slot >= target.entries)) {
    throw new Error('A known reorder must name every destination slot exactly once.');
  }
  const channels = target.version === '2.0' ? 3 : 4;
  for (const [slot, next] of permutation.entries()) {
    if (!source.colors[slot].slice(0, channels).every((channel, index) => channel === target.stored[next][index])) {
      throw new Error(`The reorder proof is stale at source slot ${slot} and destination slot ${next}.`);
    }
  }
  return permutation;
}

function explicitChoices(choices, mode) {
  if (choices === undefined) return new Map();
  if (!Array.isArray(choices) || choices.length > 256 || (mode !== 'color' && choices.length)) {
    throw new Error('Only Link by Color accepts choices for ambiguous exact matches.');
  }
  const selected = new Map();
  for (const choice of choices) {
    if (!Number.isInteger(choice?.sourceSlot) || !Number.isInteger(choice?.destinationSlot) || selected.has(choice.sourceSlot)) {
      throw new Error('Choose one exact destination slot per ambiguous source slot.');
    }
    selected.set(choice.sourceSlot, choice.destinationSlot);
  }
  return selected;
}

function markSharedDestinations(rows) {
  const assignments = new Map();
  for (const row of rows) {
    if (row.problem || row.destinationSlot === null) continue;
    const assigned = assignments.get(row.destinationSlot) || [];
    assigned.push(row);
    assignments.set(row.destinationSlot, assigned);
  }
  for (const assigned of assignments.values()) {
    if (assigned.length < 2) continue;
    const sourceSlots = assigned.map(row => row.sourceSlot);
    for (const row of assigned) {
      row.problem = 'shared-destination';
      row.sharedSourceSlots = sourceSlots;
    }
  }
}

function prepare({ sourceBytes, destination, mode, permutation, choices } = {}) {
  if (mode !== 'color' && mode !== 'index') throw new Error('Choose Link by Color or Link by Index.');
  const source = exactSource(sourceBytes);
  const target = normalizeDestination(destination);
  const reorder = permutationWitness(permutation, source, target);
  const selected = explicitChoices(choices, mode);
  const byColor = new Map();
  for (const [slot, color] of target.effective.entries()) {
    const key = color.join(',');
    const slots = byColor.get(key) || [];
    slots.push(slot);
    byColor.set(key, slots);
  }
  const rows = [];
  for (let slot = 0; slot < source.entries; slot++) {
    const pixels = source.histogram[slot];
    if (!pixels) continue;
    const sourceRgba = source.colors[slot];
    const candidates = mode === 'color' ? byColor.get(sourceRgba.join(',')) || [] : [];
    let destinationSlot = null, problem = '';
    if (mode === 'index') {
      if (slot >= target.entries) problem = 'missing-slot';
      else if (sourceRgba[3] !== target.effective[slot][3]) {
        destinationSlot = slot;
        problem = 'opacity-change';
      } else destinationSlot = slot;
    } else if (reorder) {
      destinationSlot = reorder[slot];
      if (!candidates.includes(destinationSlot)) problem = 'opacity-change';
    } else if (!candidates.length) problem = 'missing-color';
    else if (candidates.length === 1) destinationSlot = candidates[0];
    else if (!selected.has(slot)) problem = 'ambiguous-color';
    else {
      destinationSlot = selected.get(slot);
      if (!candidates.includes(destinationSlot)) throw new Error(`The exact color choices changed at source slot ${slot}. Review the matches again.`);
      selected.delete(slot);
    }
    rows.push({
      sourceSlot: slot, sourceRgba, pixels, destinationSlot,
      destinationRgba: destinationSlot === null ? null : target.effective[destinationSlot],
      candidates, problem
    });
  }
  if (selected.size) throw new Error('An exact-color choice no longer applies to a used ambiguous slot. Review the matches again.');
  if (mode === 'color' && !reorder) markSharedDestinations(rows);
  const details = {
    schema: SCHEMA, schemaVersion: SCHEMA_VERSION, mode,
    source: { byteHash: source.byteHash, indexPlaneHash: source.indexPlaneHash, paletteHash: source.paletteHash,
      width: source.width, height: source.height, entries: source.entries, bitDepth: source.bitDepth },
    destination: { identity: target.identity, version: target.version, entries: target.entries,
      storedHash: target.storedHash, effectiveHash: target.effectiveHash },
    permutation: reorder,
    rows,
    canMaterialize: rows.every(row => !row.problem)
  };
  return { plan: { ...details, planHash: sha(JSON.stringify(details)) }, source, target };
}

function planImageLink(input) {
  return prepare(input).plan;
}

// The caller must retain the reviewed hash under its own exact renderer/owner
// generation and reread both sides before calling. This helper never writes.
function materializeImageLink(reviewedHash, input) {
  const { plan, source, target } = prepare(input);
  if (typeof reviewedHash !== 'string' || reviewedHash !== plan.planHash) {
    throw new Error('The image-link plan changed after review. Review it again.');
  }
  if (plan.rows.some(row => row.problem === 'shared-destination')) {
    throw new Error('Choose a distinct destination slot for each used source slot before creating a working copy.');
  }
  if (!plan.canMaterialize) throw new Error('Resolve the missing slots, exact color matches, or opacity conflicts before creating a working copy.');
  const mapping = new Uint8Array(256);
  for (const row of plan.rows) mapping[row.sourceSlot] = row.destinationSlot;
  const indices = source.indices.map(slot => mapping[slot]);
  const bitDepth = [1, 2, 4, 8].find(depth => depth >= source.bitDepth && 2 ** depth >= target.entries);
  // The shared encoder takes a 256-entry working array. The PNG receives only
  // the exact actual table, so padded editor slots do not enter the artifact.
  const colors = Array.from({ length: 256 }, (_, slot) => target.effective[slot] || [0, 0, 0, 255]);
  const bytes = encodeIndexedPng(source, indices, colors, { bitDepth, paletteCount: target.entries });
  if (bytes.length > LIMITS.maximumBytes) throw new Error('The linked PNG exceeds the indexed-image size limit.');
  return { bytes, byteHash: sha(bytes), indexPlaneHash: sha(indices), planHash: plan.planHash };
}

module.exports = { planImageLink, materializeImageLink };
