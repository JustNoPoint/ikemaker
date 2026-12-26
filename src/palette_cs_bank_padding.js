'use strict';

// Pure bank-padding projection. Free slots are never inferred from RGB
// equality; only the host audit (plan.auditedUsedIndexes) and explicit
// paletteAuthority approvals may authorize a slot.

function fail(msg) {
  throw new Error('Check template padding. ' + msg.replace(/filler index/g,'Padding index'));
}

function isIndex(v) {
  return Number.isInteger(v) && v >= 0;
}

function checkIndexArray(arr, label) {
  if (!Array.isArray(arr)) fail(label + ' must be an array');
  for (const v of arr) {
    if (!isIndex(v)) fail(label + ' contains invalid index ' + JSON.stringify(v));
  }
}

function parseOpaqueRgba(id) {
  if (typeof id !== 'string') fail('Padding color must be an RGBA string like "64,80,96,255"');
  const parts = id.split(',');
  if (parts.length !== 4 || parts.some((p) => !/^\d+$/.test(p))) {
    fail('Padding color "' + id + '" is not a canonical "r,g,b,a" string');
  }
  const rgba = parts.map(Number);
  if (rgba.join(',') !== id || rgba.some((c) => c > 255) || rgba[3] !== 255) {
    fail('Padding color "' + id + '" must be opaque RGBA with components in 0..255');
  }
  return rgba;
}

function projectPadding(plan, organizer, inventoryHash, paletteIndex) {
  if (!organizer || !organizer.templateSwatches || !organizer.templateSwatches.fillerEnabled) {
    return { plan, padding: null };
  }
  if (!plan || typeof plan !== 'object') fail('Review the bank plan before enabling padding.');

  const fillerColorId = organizer.templateSwatches.fillerColorId;
  const rgba = parseOpaqueRgba(fillerColorId);

  if (!Array.isArray(plan.palettes) || plan.palettes.length === 0) fail('plan.palettes must be a non-empty array');
  if (!Number.isInteger(paletteIndex) || paletteIndex < 0 || paletteIndex >= plan.palettes.length) {
    fail('paletteIndex ' + JSON.stringify(paletteIndex) + ' is out of range');
  }

  // Legal slots must exist in EVERY palette and authority; never expand.
  let cap = Infinity;
  for (const p of plan.palettes) {
    if (!p || !Array.isArray(p.colors)) fail('every palette must have a colors array');
    cap = Math.min(cap, p.colors.length);
  }

  if (!Array.isArray(plan.auditedUsedIndexes)) {
    fail('missing plan.auditedUsedIndexes audit (union of used slots for ALL effective owners)');
  }
  checkIndexArray(plan.auditedUsedIndexes, 'plan.auditedUsedIndexes');
  const used = new Set(plan.auditedUsedIndexes);

  const authorities = plan.paletteAuthority;
  if (!Array.isArray(authorities) || authorities.length === 0) fail('plan.paletteAuthority must be a non-empty array');
  const reservedSets = [];
  const reservedUnion = new Set();
  let freeIntersection = null;
  if (authorities.length !== plan.palettes.length) fail('Incomplete palette review.');
  const owners = new Set();
  for (const [i,a] of authorities.entries()) {
    if (!a || typeof a !== 'object') fail('paletteAuthority entries must be objects');
    if (!isIndex(a.physicalIndex)) fail('authority.physicalIndex must be a non-negative integer');
    if (!isIndex(a.effectiveOwnerPhysicalIndex)) fail('authority.effectiveOwnerPhysicalIndex must be a non-negative integer');
    if (!isIndex(a.colorCount)) fail('authority.colorCount must be a non-negative integer');
    checkIndexArray(a.free, 'authority[' + a.physicalIndex + '].free');
    checkIndexArray(a.reserved, 'authority[' + a.physicalIndex + '].reserved');
    if (owners.has(a.effectiveOwnerPhysicalIndex) || a.colorCount < 1 || a.colorCount > 256 ||
        a.colorCount !== plan.palettes[i].colors.length ||
        [...a.free,...a.reserved].some(v=>v>=a.colorCount)) fail('Invalid or repeated palette authority.');
    owners.add(a.effectiveOwnerPhysicalIndex);
    cap = Math.min(cap, a.colorCount);
    const free = new Set(a.free);
    freeIntersection = freeIntersection === null ? free : new Set([...freeIntersection].filter((i) => free.has(i)));
    const reserved = new Set(a.reserved);
    reservedSets.push({ physicalIndex: a.physicalIndex, reserved });
    for (const i of reserved) reservedUnion.add(i);
  }

  const pairSlots = new Set();
  const pairs = plan.pairs;
  if (!Array.isArray(pairs)) fail('plan.pairs must be an array of [sourceIndex, destIndex]');
  for (const pair of pairs) {
    if (!Array.isArray(pair) || pair.length !== 2 || !isIndex(pair[0]) || !isIndex(pair[1])) {
      fail('plan.pairs entries must be [sourceIndex, destIndex] integer pairs');
    }
    pairSlots.add(pair[0]);
    pairSlots.add(pair[1]);
  }

  const assigned = new Set();
  const fillerIndexes = [];
  const draft = organizer.templateIndexDraft;
  if (draft != null) {
    if (typeof draft !== 'object') fail('templateIndexDraft must be an object');
    if (draft.inventoryHash !== inventoryHash) {
      fail('stale templateIndexDraft: inventoryHash ' + JSON.stringify(draft.inventoryHash) +
        ' does not match current ' + JSON.stringify(inventoryHash));
    }
    const assignedList = draft.assigned == null ? [] : draft.assigned;
    if (!Array.isArray(assignedList)) fail('templateIndexDraft.assigned must be an array');
    for (const entry of assignedList) {
      if (!entry || !isIndex(entry.index)) fail('templateIndexDraft.assigned[].index must be a non-negative integer');
      assigned.add(entry.index);
    }
    const indexByColorId = draft.indexByColorId || {};
    if (typeof indexByColorId !== 'object') fail('templateIndexDraft.indexByColorId must be an object');
    for (const v of Object.values(indexByColorId)) {
      if (!isIndex(v)) fail('templateIndexDraft.indexByColorId values must be non-negative integers');
      assigned.add(v);
    }
    const explicit = draft.fillerIndexes == null ? [] : draft.fillerIndexes;
    if (!Array.isArray(explicit)) fail('The reserved padding list is invalid.');
    const seen = new Set();
    for (const idx of explicit) {
      if (!Number.isInteger(idx) || idx <= 0) fail('filler index ' + JSON.stringify(idx) + ' must be a nonzero integer');
      if (seen.has(idx)) fail('duplicate filler index ' + idx);
      seen.add(idx);
      if (idx >= cap) fail('filler index ' + idx + ' is not a legal slot in every palette (cap ' + cap + ')');
      if (used.has(idx)) fail('filler index ' + idx + ' conflicts with an audited used slot');
      if (pairSlots.has(idx)) fail('filler index ' + idx + ' conflicts with a pair slot');
      if (assigned.has(idx)) fail('filler index ' + idx + ' conflicts with a draft assignment');
      for (const { physicalIndex, reserved } of reservedSets) {
        if (!reserved.has(idx)) fail('filler index ' + idx + ' is not reserved in authority ' + physicalIndex);
      }
      fillerIndexes.push(idx); // supplied order preserved
    }
  }

  // Remaining padding: intersection of explicitly approved free across ALL
  // authorities, minus protected (0, used, pairs, assignments) and ALL
  // reserved slots. Reserved slots never receive padding except the explicit
  // filler gaps validated above.
  const protectedSlots = new Set([0, ...used, ...pairSlots, ...assigned]);
  const fillerSet = new Set(fillerIndexes);
  const paddingIndexes = [...freeIntersection]
    .filter((i) => i > 0 && i < cap && !protectedSlots.has(i) && !reservedUnion.has(i) && !fillerSet.has(i))
    .sort((a, b) => a - b);

  // All validation passed; build the copy only now (no partial success).
  const colors = plan.palettes[paletteIndex].colors.slice();
  for (const idx of fillerIndexes) colors[idx] = rgba.slice();
  for (const idx of paddingIndexes) colors[idx] = rgba.slice();
  const palettes = plan.palettes.map((p, i) => (i === paletteIndex ? { ...p, colors } : p));

  return {
    plan: { ...plan, palettes },
    padding: { fillerColorId, fillerIndexes, paddingIndexes },
  };
}

function updatePadding(plan, organizer, inventoryHash, draft) {
  const {padding,plan:projected}=projectPadding(plan,organizer,inventoryHash,draft.paletteIndex);
  const next={...draft};
  if (padding) {
    next.padding=padding;
    next.outputColors=projected.palettes[draft.paletteIndex].colors;
  } else {
    delete next.padding;
    delete next.outputColors;
  }
  return next;
}

function describePadding(padding) {
  if (!padding) return [];
  return ['Padding RGBA '+padding.fillerColorId,
    'Reserved gaps · '+(padding.fillerIndexes.join(', ')||'none'),
    'Approved spare slots · '+(padding.paddingIndexes.join(', ')||'none')];
}
module.exports = { projectPadding, updatePadding, describePadding };