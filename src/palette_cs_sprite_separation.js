'use strict';

const { MAX_PAIRS, remapPlane } = require('./palette_cs_remap_set.js');

function fail(message) { throw Error(message); }

function dense(value, label) {
  if (!Array.isArray(value)) fail(label + ' must be an array.');
  for (let i = 0; i < value.length; i++) if (!(i in value)) fail(label + ' must not be sparse.');
  return value;
}

function text(value, label) {
  if (typeof value !== 'string' || !value.trim()) fail(label + ' must be a nonblank string.');
  return value;
}

function slot(value, label) {
  if (!Number.isInteger(value) || value < 1 || value > 255) fail(label + ' must be an integer slot in 1..255.');
  return value;
}

function identical(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function planSpriteSeparation(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('Separation needs a plan object.');
  const name = text(input.name, 'name').trim();
  if (Buffer.byteLength(name) > 100 || /[\x00-\x1f\x7f]/.test(name)) fail('name must fit 100 UTF-8 bytes without control characters.');
  const sourceId = text(input.sourceId, 'sourceId');
  if (input.complete !== true) fail('complete must be true; list every sprite sharing the palette family.');
  const mode = input.mode === undefined ? 'shared' : input.mode;
  if (mode !== 'shared' && mode !== 'range') fail("mode must be 'shared' or 'range'.");
  let range = null;
  if (mode === 'range') {
    dense(input.range, 'range');
    if (input.range.length !== 2) fail('range must be an inclusive [first,last] pair.');
    const first = slot(input.range[0], 'range first');
    const last = slot(input.range[1], 'range last');
    if (first > last) fail('range first must not exceed range last.');
    range = [first, last];
  } else if (input.range !== undefined) fail('range is only allowed in range mode.');

  const rows = dense(input.sprites, 'sprites');
  if (!rows.length) fail('sprites must cover the whole palette family.');
  const byPhysical = new Map();
  const owners = new Map();
  for (const row of rows) {
    if (!row || typeof row !== 'object') fail('Each sprite needs physicalIndex, ownerIndex and indices.');
    const { physicalIndex, ownerIndex } = row;
    if (!Number.isSafeInteger(physicalIndex) || physicalIndex < 0) fail('physicalIndex must be a nonnegative safe integer.');
    if (!Number.isSafeInteger(ownerIndex) || ownerIndex < 0) fail('ownerIndex must be a nonnegative safe integer.');
    if (byPhysical.has(physicalIndex)) fail('physicalIndex ' + physicalIndex + ' is listed twice.');
    if (!(row.indices instanceof Uint8Array) || row.indices.length === 0) fail('Sprite ' + physicalIndex + ' needs a nonempty Uint8Array pixel plane.');
    byPhysical.set(physicalIndex, { owner: ownerIndex, pixels: row.indices });
    const group = owners.get(ownerIndex);
    if (group) {
      if (!identical(group.pixels, row.indices)) fail('Owner ' + ownerIndex + ' links sprites with different pixel planes.');
      group.members.push(physicalIndex);
    } else owners.set(ownerIndex, { pixels: row.indices, members: [physicalIndex] });
  }
  for (const [owner, group] of owners) {
    const self = byPhysical.get(owner);
    if (!self || self.owner !== owner) fail('Owner ' + owner + ' must be present as a self-owned sprite.');
    group.members.sort((a, b) => a - b);
  }

  const selectedSet = new Set();
  for (const physical of dense(input.selected, 'selected')) {
    if (!byPhysical.has(physical)) fail('Selected physicalIndex ' + physical + ' is unknown.');
    if (selectedSet.has(physical)) fail('Selected physicalIndex ' + physical + ' is listed twice.');
    selectedSet.add(physical);
  }
  if (!selectedSet.size) fail('selected must name at least one sprite.');
  const selected = [...selectedSet].sort((a, b) => a - b);

  const paletteRows = dense(input.palettes, 'palettes');
  if (!paletteRows.length) fail('palettes must list every affected alternate.');
  const palettes = [];
  const ids = new Set();
  for (const entry of paletteRows) {
    if (!entry || typeof entry !== 'object') fail('Each palette needs id, colors and free.');
    const id = text(entry.id, 'palette id');
    if (ids.has(id)) fail('Palette id ' + id + ' is listed twice.');
    ids.add(id);
    const colors = dense(entry.colors, 'palette ' + id + ' colors');
    if (colors.length < 1 || colors.length > 256) fail('Palette ' + id + ' must hold 1..256 colors.');
    const copy = colors.map((color, index) => {
      dense(color, 'palette ' + id + ' color ' + index);
      if (color.length !== 4 || color.some(byte => !Number.isInteger(byte) || byte < 0 || byte > 255)) {
        fail('Palette ' + id + ' color ' + index + ' must be four RGBA bytes.');
      }
      return color.slice();
    });
    const free = new Set();
    for (const value of dense(entry.free, 'palette ' + id + ' free')) {
      const freeSlot = slot(value, 'palette ' + id + ' free slot');
      if (freeSlot >= copy.length) fail('Palette ' + id + ' free slot ' + freeSlot + ' exceeds its colors; slots never expand.');
      if (free.has(freeSlot)) fail('Palette ' + id + ' free slot ' + freeSlot + ' is listed twice.');
      free.add(freeSlot);
    }
    palettes.push({ id, colors: copy, free });
  }

  const used = new Set();
  for (const { pixels } of byPhysical.values()) for (const index of pixels) used.add(index);
  for (const pal of palettes) for (const index of used) {
    if (index >= pal.colors.length) fail('Palette ' + pal.id + ' lacks used index ' + index + '; slots never expand.');
  }

  let sources;
  if (mode === 'shared') {
    const inSelection = new Set(), outside = new Set();
    for (const [physical, { pixels }] of byPhysical) {
      const bucket = selectedSet.has(physical) ? inSelection : outside;
      for (const index of pixels) if (index !== 0) bucket.add(index);
    }
    sources = [...inSelection].filter(index => outside.has(index)).sort((a, b) => a - b);
    if (!sources.length) fail('No nonzero slot is shared by selected and unselected sprites.');
  } else {
    const [first, last] = range;
    sources = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    let touches = false;
    for (const physical of selected) {
      for (const index of byPhysical.get(physical).pixels) if (index >= first && index <= last) { touches = true; break; }
      if (touches) break;
    }
    if (!touches) fail('The range affects no selected pixel.');
    for (const pal of palettes) for (const index of sources) {
      if (index >= pal.colors.length) fail('Palette ' + pal.id + ' lacks range slot ' + index + '; slots never expand.');
    }
  }

  let common = null;
  for (const pal of palettes) {
    common = common === null ? new Set(pal.free) : new Set([...common].filter(index => pal.free.has(index)));
  }
  const sourceSet = new Set(sources);
  const destinations = [...common].filter(index => !used.has(index) && !sourceSet.has(index)).sort((a, b) => a - b);
  const need = sources.length, available = destinations.length;
  if (need > MAX_PAIRS) fail('Separation needs ' + need + ' pairs; at most ' + MAX_PAIRS + ' are allowed.');
  if (available < need) fail('Separation needs ' + need + ' free slots but only ' + available + ' are available.');
  let pairs;
  if (input.destinationSlots === undefined) {
    pairs = sources.map((source, i) => [source, destinations[i]]);
  } else {
    const slots = dense(input.destinationSlots, 'Destination slots');
    if (!Array.isArray(slots) || slots.length !== sources.length) fail('Destination slots must supply one entry per source');
    const seen = new Set();
    for (const slot of slots) {
      if (!Number.isInteger(slot) || seen.has(slot) || destinations.indexOf(slot) === -1) fail('Destination slots must be distinct audited destinations');
      seen.add(slot);
    }
    pairs = sources.map((source, i) => [source, slots[i]]);
  }

  const changes = [];
  for (const [owner, group] of [...owners].sort((a, b) => a[0] - b[0])) {
    if (!group.members.some(physical => selectedSet.has(physical))) continue;
    if (!group.pixels.some(index => sourceSet.has(index))) continue;
    if (group.members.some(physical => !selectedSet.has(physical))) {
      fail('Owner ' + owner + ' is shared outside the selection; detach its sprites before separating.');
    }
    const remapped = remapPlane(group.pixels, pairs);
    changes.push({ ownerIndex: owner, physicalIndexes: group.members.slice(),
      indices: new Uint8Array(remapped.indices), changedPixels: remapped.changedPixels });
  }

  const outputPalettes = palettes.map(pal => {
    for (const [source, destination] of pairs) pal.colors[destination] = pal.colors[source].slice();
    return { id: pal.id, colors: pal.colors };
  });

  return { name, sourceId, pairs, available, selected, changes, palettes: outputPalettes };
}

module.exports = { planSpriteSeparation };
