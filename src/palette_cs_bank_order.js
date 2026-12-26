'use strict';

const { orderColors } = require('./palette_template_swatch_groups');

const TYPES = new Set(['group', 'member', 'sort', 'undo']);
const DELTAS = new Set([-1, 1]);
const SORT_ORDERS = new Set(['palette-index', 'light-to-dark', 'dark-to-light', 'hue']);

const fail = (message) => { throw new Error(message); };
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const cloneZones = (zones) => zones.map((zone) => ({ ...zone, memberIndexes: [...zone.memberIndexes] }));
const sameOrder = (left, right) => left.length === right.length && left.every((value, i) => value === right[i]);

function rgbaId(channels) {
  if (!Array.isArray(channels) || channels.length !== 4 ||
      channels.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) return null;
  return channels.join(',');
}

function paletteIds(colors) {
  if (!Array.isArray(colors) || colors.length < 1 || colors.length > 256) fail('Expected 1 to 256 authored palette slots.');
  return colors.map((channels) => {
    const id = rgbaId(channels);
    if (id === null) fail('Palette slot without exact RGBA.');
    return id;
  });
}

function normalizeZones(list, ids) {
  if (!Array.isArray(list)) fail('zones must be an array.');
  const names = new Set();
  const seen = new Set();
  return list.map((zone) => {
    if (!isObject(zone)) fail('Each zone must be an object.');
    const { name, memberIndexes } = zone;
    if (typeof name !== 'string' || !name.trim()) fail('Zone name required.');
    if (names.has(name)) fail('Duplicate zone name.');
    names.add(name);
    if (!Array.isArray(memberIndexes)) fail('memberIndexes must be an array.');
    const members = memberIndexes.map((slot) => {
      if (!Number.isInteger(slot) || slot < 1 || slot > 255) fail('Member slot must be in [1,255].');
      if (ids[slot] === undefined) fail('Member slot missing RGBA.');
      if (seen.has(slot)) fail('Duplicate palette slot across zones.');
      seen.add(slot);
      return slot;
    });
    return { ...zone, memberIndexes: members };
  });
}

function membershipKey(zones) {
  const map = new Map();
  for (const zone of zones) map.set(zone.name, [...zone.memberIndexes].sort((a, b) => a - b).join(','));
  return map;
}

function sortMembers(members, order, ids) {
  if (order === 'palette-index') return [...members].sort((a, b) => a - b);
  const colorIds = members.map((slot) => ids[slot]);
  const sorted = orderColors(colorIds, order, ids);
  const queues = new Map();
  members.forEach((slot, i) => {
    const id = colorIds[i];
    if (!queues.has(id)) queues.set(id, []);
    queues.get(id).push(slot);
  });
  const result = sorted.map((id) => {
    const queue = queues.get(id);
    if (!queue || queue.length === 0) fail('Sort lost a palette slot identity.');
    return queue.shift();
  });
  if (result.length !== members.length) fail('Sort changed the group size.');
  return result;
}

function orderBank(draft, colors, change) {
  if (!isObject(draft)) fail('draft must be an object.');
  if (!Number.isSafeInteger(draft.revision)) fail('revision must be a safe integer.');
  const revision = draft.revision + 1;
  if (!Number.isSafeInteger(revision)) fail('revision overflow.');

  const ids = paletteIds(colors);
  const zones = normalizeZones(draft.zones, ids);

  if (!isObject(change) || !TYPES.has(change.type)) fail('Unsupported or missing change type.');
  const { type, name, slot, delta, order } = change;

  if (type === 'undo') {
    if (!Array.isArray(draft.undoOrder)) fail('Nothing to undo.');
    const previous = normalizeZones(draft.undoOrder, ids);
    const current = membershipKey(zones);
    const before = membershipKey(previous);
    if (current.size !== before.size) fail('Undo membership mismatch.');
    for (const [zoneName, members] of current) {
      if (!before.has(zoneName) || before.get(zoneName) !== members) fail('Undo membership mismatch.');
    }
    const sameArrangement = sameOrder(zones.map((z) => z.name), previous.map((z) => z.name)) &&
      zones.every((zone, i) => sameOrder(zone.memberIndexes, previous[i].memberIndexes));
    if (sameArrangement) fail('Undo is a no-op.');
    return { ...draft, revision, zones: previous, undoOrder: null };
  }

  if (typeof name !== 'string' || !name.trim()) fail('Change name required.');
  const index = zones.findIndex((zone) => zone.name === name);
  if (index < 0) fail('Unknown zone.');

  const undoOrder = cloneZones(zones);
  let nextZones;

  if (type === 'group') {
    if (!DELTAS.has(delta)) fail('delta must be -1 or +1.');
    const target = index + delta;
    if (target < 0 || target >= zones.length) fail('Group move out of bounds.');
    nextZones = [...zones];
    [nextZones[index], nextZones[target]] = [nextZones[target], nextZones[index]];
  } else if (type === 'member') {
    if (!DELTAS.has(delta)) fail('delta must be -1 or +1.');
    if (!Number.isInteger(slot)) fail('slot must be an integer.');
    const zone = zones[index];
    const position = zone.memberIndexes.indexOf(slot);
    if (position < 0) fail('Slot is not a member of the named zone.');
    const target = position + delta;
    if (target < 0 || target >= zone.memberIndexes.length) fail('Member move out of bounds.');
    const members = [...zone.memberIndexes];
    [members[position], members[target]] = [members[target], members[position]];
    nextZones = zones.map((z, i) => (i === index ? { ...z, memberIndexes: members } : z));
  } else {
    if (!SORT_ORDERS.has(order)) fail('Unsupported sort order.');
    const zone = zones[index];
    if (zone.memberIndexes.length < 2) fail('Nothing to sort.');
    const members = sortMembers(zone.memberIndexes, order, ids);
    if (sameOrder(members, zone.memberIndexes)) fail('These swatches are already in that order.');
    nextZones = zones.map((z, i) => (i === index ? { ...z, memberIndexes: members } : z));
  }

  return { ...draft, revision, zones: nextZones, undoOrder };
}

module.exports = { orderBank };