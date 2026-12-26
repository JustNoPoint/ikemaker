'use strict';

function normalizeOrder(order, slotCount) {
  if (!Array.isArray(order) || order.length !== slotCount || order[0] !== 0 ||
      new Set(order).size !== slotCount ||
      Array.from(order).some(slot => !Number.isInteger(slot) || slot < 0 || slot >= slotCount)) {
    throw Error('Palette order must contain every used index once and keep transparent index 0.');
  }
  return [...order];
}

function normalizeReview(value) {
  const { token, palette, order, settings, destination } = value || {};
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) || !Array.isArray(palette) || palette.length < 1 ||
      palette.length > 256 || Array.from(palette).some((color, index) => !Array.isArray(color) || color.length !== 4 ||
        Array.from(color).some(channel => !Number.isInteger(channel) || channel < 0 || channel > 255) ||
        (index === 0 ? color[3] !== 0 : color[3] === 0)) ||
      !['stage', 'write'].includes(destination) || !settings?.transparency || JSON.stringify(settings).length > 4096) {
    throw Error('The shared Quick Index palette review is invalid.');
  }
  const label = normalizeLabel(value.label);
  const edits = normalizeRgbEdits(value.edits, palette);
  const pendingPaletteIds = normalizePendingPaletteIds(value.pendingPaletteIds);
  return { token, palette: palette.map(color => [...color]), order: normalizeOrder(order, palette.length),
    settings: JSON.parse(JSON.stringify(settings)), destination,
    ...(value.placement ? { placement: normalizePlacement(value.placement) } : {}),
    ...(label ? { label } : {}),
    ...(edits.length ? { edits } : {}),
    ...(pendingPaletteIds.length ? { pendingPaletteIds } : {}) };
}

function normalizePendingPaletteIds(ids = []) {
  if (!Array.isArray(ids) || ids.length > 65536 || Array.from(ids).some(id => {
    if (typeof id !== 'string' || !/^\d{1,5},\d{1,5}$/.test(id)) return true;
    const parts = id.split(',').map(Number);
    return parts.some(value => value > 65535) || parts.join(',') !== id;
  })) throw Error('The staged palette inventory is invalid. Review the current draft.');
  return [...new Set(ids)];
}

function normalizeRgbEdits(edits = [], palette) {
  if (!Array.isArray(edits) || edits.length >= palette.length) throw Error('Choose RGB edits for used visible palette slots.');
  const seen = new Set();
  const applied = [];
  for (const { slot, rgb } of Array.from(edits, item => item || {})) {
    if (!Number.isInteger(slot) || slot <= 0 || slot >= palette.length || seen.has(slot) ||
        !Array.isArray(rgb) || rgb.length !== 3 || Array.from(rgb).some(channel => !Number.isInteger(channel) || channel < 0 || channel > 255)) {
      throw Error('RGB edits must refer to distinct used indexes above 0 and include three color channels.');
    }
    seen.add(slot);
    if (rgb.some((channel, index) => channel !== palette[slot][index])) applied.push({ slot, rgb: [...rgb] });
  }
  return applied.sort((left, right) => left.slot - right.slot);
}

function recolorPlan(plan, order, edits) {
  const slotFor = new Map(order.map((slot, index) => [slot, index]));
  const colors = [...plan.colors], editedSlots = new Uint8Array(256);
  const changes = edits.map(({ slot, rgb }) => {
    const index = slotFor.get(slot);
    const before = colors[index], after = [...rgb, before[3]];
    colors[index] = after;
    editedSlots[index] = 1;
    return { index, before, after };
  });
  const counts = plan.images.map(({ indices }) => indices.reduce((count, slot) => count + editedSlots[slot], 0));
  return { plan: { ...plan, colors }, changes, counts };
}

function normalizeLabel(label = '') {
  if (typeof label !== 'string' || label.length > 80 || /[\p{Cc}\p{Cf}]/u.test(label)) {
    throw Error('Enter a palette review name of up to 80 printable characters.');
  }
  return label.trim();
}

function normalizePlacement(placement) {
  const { group, number } = placement || {};
  if (!Number.isInteger(group) || group < 0 || group > 65535 ||
      (number !== null && (!Number.isInteger(number) || number < 0 || number > 65535))) {
    throw Error('Choose a palette group and an optional palette index from 0 to 65535.');
  }
  return { group, number };
}

function allocatePlacement(placement, occupied) {
  const { group, number } = normalizePlacement(placement);
  if (!(occupied instanceof Set)) throw Error('Reopen the current archive and review its available palette slots.');
  if (number !== null) {
    if (occupied.has(`${group},${number}`)) throw Error(`Palette ${group},${number} already exists. Choose a free index or automatic allocation, then review the palette again.`);
    return number;
  }
  let next = 0;
  while (occupied.has(`${group},${next}`)) next++;
  if (next > 65535) throw Error(`No free palette index remains in group ${group}.`);
  return next;
}

function reorderPlan(plan, order) {
  const usedOrder = normalizeOrder(order, plan.review.slotUse);
  const oldToNew = new Uint8Array(256);
  usedOrder.forEach((oldSlot, newSlot) => { oldToNew[oldSlot] = newSlot; });
  return { ...plan, colors: [...usedOrder.map(slot => plan.colors[slot]), ...plan.colors.slice(usedOrder.length)],
    images: plan.images.map(image => ({ ...image, indices: image.indices.map(slot => oldToNew[slot]) })) };
}

module.exports = { normalizeOrder, normalizeReview, normalizeRgbEdits, normalizeLabel, normalizePlacement, allocatePlacement, reorderPlan, recolorPlan };
