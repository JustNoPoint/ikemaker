'use strict';

const { createHash } = require('node:crypto');
const { resolvedPalette, paletteRgba, spriteIndexPlane, resolvedSprite } = require('./sff_reader');
const { paletteColorCount } = require('./palette_editor');
const { auditUsedColorsAsync } = require('./palette_used_color_scope');
const { planSpriteSeparation } = require('./palette_cs_sprite_separation');

const SHA256_HEX = /^[0-9a-f]{64}$/;
const PALETTE_KEYS = ['physicalIndex', 'group', 'number', 'free', 'reserved'];
const SPRITE_KEYS = ['physicalIndex', 'group', 'number'];

function fail(message) { throw new Error(message); }

function hashBuffer(archive) {
  const buffer = archive && archive.buffer;
  if (!Buffer.isBuffer(buffer)) fail('The archive buffer is missing or malformed.');
  return createHash('sha256').update(buffer).digest('hex');
}

function denseArray(value, label, allowEmpty = false) {
  if (!Array.isArray(value) || (!allowEmpty && value.length === 0)) fail(`${label} must be a dense ${allowEmpty ? '' : 'nonempty '}array.`);
  for (let i = 0; i < value.length; i += 1) if (!(i in value)) fail(`${label} must be dense (no holes).`);
  return value;
}

function exactIdentity(entry, keys, label) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) fail(`${label} must be an object.`);
  const own = Object.keys(entry);
  if (own.length !== keys.length || !keys.every((key) => Object.prototype.hasOwnProperty.call(entry, key))) {
    fail(`${label} must contain exactly ${keys.join(', ')}.`);
  }
  if (!Number.isInteger(entry.physicalIndex) || entry.physicalIndex < 0) fail(`${label}.physicalIndex must be a nonnegative integer.`);
  if (!Number.isInteger(entry.group) || !Number.isInteger(entry.number)) fail(`${label} group and number must be integers.`);
  return { physicalIndex: entry.physicalIndex, group: entry.group, number: entry.number };
}

function matchRecord(records, identity, label) {
  const record = records[identity.physicalIndex];
  if (!record || record.index !== identity.physicalIndex || record.group !== identity.group || record.number !== identity.number) {
    fail(`The ${label} physical identity changed. Refresh the scope.`);
  }
  return record;
}

function indexList(value, label, bound, allowEmpty = false) {
  denseArray(value, label, allowEmpty);
  const seen = new Set();
  for (const index of value) {
    if (!Number.isInteger(index) || index < 0 || index >= bound) fail(`${label} slot ${index} is outside the owner bound ${bound}.`);
    if (seen.has(index)) fail(`${label} contains duplicate slot ${index}.`);
    seen.add(index);
  }
  return [...seen];
}

function validRgba(colors, label) {
  if (!Array.isArray(colors) || colors.length !== 256) fail(`${label} storage is malformed (expected 256 padded slots).`);
  for (const color of colors) {
    if (!Array.isArray(color) || color.length !== 4 || color.some((v) => !Number.isInteger(v) || v < 0 || v > 255)) {
      fail(`${label} storage is malformed (bad RGBA slot).`);
    }
  }
}

// Derived-sheet adapter around the synchronous default planner. Mixed owner
// groups use one temporary pixel owner per subset. Fully selected and
// untouched groups keep their original grouping. Input is never mutated.
function planTemplateCopies(input) {
  const fail = (m) => { throw new Error('planTemplateCopies: ' + m); };
  const isId = (v) => Number.isSafeInteger(v) && v >= 0;
  const buf = (u8) => Buffer.from(u8.buffer, u8.byteOffset, u8.byteLength);
  const sameBytes = (a, b) => Buffer.compare(buf(a), buf(b)) === 0;
  if (typeof planSpriteSeparation !== 'function') fail('default planner not in scope');
  if (!input || typeof input !== 'object') fail('input must be an object');
  if (!Array.isArray(input.sprites) || !Array.isArray(input.selected)) fail('sprites and selected must be arrays');

  const rows = new Map(); // physicalIndex -> original row
  for (const r of input.sprites) {
    if (!r || typeof r !== 'object' || !isId(r.physicalIndex) || !isId(r.ownerIndex) || !(r.indices instanceof Uint8Array))
      fail('invalid sprite row');
    if (rows.has(r.physicalIndex)) fail('duplicate physicalIndex ' + r.physicalIndex);
    rows.set(r.physicalIndex, r);
  }
  const selected = new Set();
  for (const id of input.selected) {
    if (!isId(id) || !rows.has(id)) fail('selected id ' + id + ' is not a known physical row');
    if (selected.has(id)) fail('duplicate selected id ' + id);
    selected.add(id);
  }

  // Audit original owners before any copying: self row present, planes identical.
  const groups = new Map(); // ownerIndex -> member rows
  for (const r of rows.values()) {
    if (!groups.has(r.ownerIndex)) groups.set(r.ownerIndex, []);
    groups.get(r.ownerIndex).push(r);
  }
  for (const [owner, members] of groups) {
    const self = rows.get(owner);
    if (!self || self.ownerIndex !== owner) fail('owner ' + owner + ' has no self row');
    for (const m of members)
      if (!sameBytes(m.indices, self.indices)) fail('owner ' + owner + ' plane differs at physical ' + m.physicalIndex);
  }

  // Copied rows for the default planner; only mixed groups are regrouped.
  const copied = input.sprites.map((r) => ({ physicalIndex: r.physicalIndex, ownerIndex: r.ownerIndex, indices: r.indices }));
  const byPhys = new Map(copied.map((r) => [r.physicalIndex, r]));
  const templateCopyOwners = [];
  for (const [owner, members] of groups) {
    const selCount = members.reduce((n, m) => n + (selected.has(m.physicalIndex) ? 1 : 0), 0);
    if (selCount === 0 || selCount === members.length) continue; // grouping intact
    templateCopyOwners.push(owner);
    // One private plane per selected subset. If the owner row itself
    // is selected, re-anchor the unselected remainder on its first unselected
    // member (planes are identical, so the remainder stays a valid group).
    const firstSelected = members.find(m => selected.has(m.physicalIndex)).physicalIndex;
    const rest = members.filter((m) => !selected.has(m.physicalIndex));
    const restOwner = selected.has(owner) ? rest[0].physicalIndex : owner;
    for (const m of members)
      byPhys.get(m.physicalIndex).ownerIndex = selected.has(m.physicalIndex) ? firstSelected : restOwner;
  }

  const plan = planSpriteSeparation({ ...input, sprites: copied, selected: input.selected.slice() });
  if (!plan || typeof plan !== 'object' || !Array.isArray(plan.changes)) fail('default planner returned an invalid plan');

  // One selected subset per original owner. Never expose the temporary row IDs as pixel owners.
  const changes = plan.changes.map(change => {
    const original = rows.get(change.ownerIndex).ownerIndex;
    if (change.physicalIndexes.some(p => !selected.has(p) || rows.get(p).ownerIndex !== original))
      fail('Unexpected sprite outside the selected linked rows.');
    return {...change, ownerIndex:original};
  });
  return {...plan, changes, templateCopyOwners};
}

function planTemplateSeparation(input) {
  return buildPlan(input, {}, planTemplateCopies);
}

function planSffSeparation(input, options) {
  return buildPlan(input, options, planSpriteSeparation);
}

async function buildPlan({ archive, archiveHash, palettes, selected, name, mode, range, destinationSlots } = {}, options = {}, planner) {
  if (!archive || !Array.isArray(archive.sprites) || !Array.isArray(archive.palettes) || !archive.header) {
    fail('A freshly parsed in-memory SFF archive is required.');
  }
  if (typeof archiveHash !== 'string' || !SHA256_HEX.test(archiveHash)) fail('archiveHash must be an exact SHA256 hex digest.');
  if (hashBuffer(archive) !== archiveHash) fail('archiveHash does not match the archive buffer.');

  const version = archive.header.version;
  if (!Array.isArray(version) || !['2.0.0.0', '2.0.1.0'].includes(version.join('.'))) fail('Expected indexed SFF 2.0 or 2.1.');
  const metadata = () => JSON.stringify([archive.header, archive.palettes, archive.sprites]);
  const initialMetadata = metadata();
  if (Array.isArray(destinationSlots)) destinationSlots = destinationSlots.slice();
  if (Array.isArray(range)) range = range.slice();
  const signal = options && options.signal;
  const assertLive = () => { if (signal && signal.aborted) fail('SFF separation was cancelled.'); };
  assertLive();

  const paletteEntries = denseArray(palettes, 'palettes');
  const selectedEntries = denseArray(selected, 'selected');

  const prepared = [];
  const ownerSeen = new Set();
  for (let i = 0; i < paletteEntries.length; i += 1) {
    const entry = paletteEntries[i];
    const identity = exactIdentity(entry, PALETTE_KEYS, `palettes[${i}]`);
    matchRecord(archive.palettes, identity, `palettes[${i}]`);
    const owner = resolvedPalette(archive, identity.physicalIndex);
    if (!owner) fail(`palettes[${i}] has no resolved physical owner.`);
    if (ownerSeen.has(owner.index)) fail('Supplied palettes must resolve to distinct effective owners.');
    ownerSeen.add(owner.index);

    const bound = paletteColorCount(archive, identity.physicalIndex);
    if (!Number.isInteger(bound) || bound < 1 || bound > 256) fail(`palettes[${i}] owner storage is malformed.`);
    if (!Number.isInteger(owner.dataSize) || owner.dataSize % 4 !== 0 || owner.dataSize > 1024 || owner.colors !== bound || owner.dataSize < bound * 4) {
      fail(`palettes[${i}] owner storage is malformed.`);
    }
    const colors = paletteRgba(archive, identity.physicalIndex);
    validRgba(colors, `palettes[${i}]`);

    const free = indexList(entry.free, `palettes[${i}].free`, bound);
    if (free.includes(0)) fail('Slot zero cannot be free.');
    const reserved = indexList(entry.reserved, `palettes[${i}].reserved`, bound, true);
    const reservedSet = new Set(reserved);
    const effectiveFree = free.filter((index) => !reservedSet.has(index));
    prepared.push({ identity, owner, bound, colors: colors.slice(0, bound), free: effectiveFree, reserved });
  }

  const selectedIdentities = selectedEntries.map((entry, i) => {
    const identity = exactIdentity(entry, SPRITE_KEYS, `selected[${i}]`);
    matchRecord(archive.sprites, identity, `selected[${i}]`);
    return identity;
  });
  const selectedSet = new Set(selectedIdentities.map((identity) => identity.physicalIndex));
  if (selectedSet.size !== selectedIdentities.length) fail('selected contains duplicate physical sprites.');

  const audits = [];
  for (const prep of prepared) {
    assertLive();
    const audit = await auditUsedColorsAsync({ archive, palette: prep.identity, scope: { kind: 'family' } }, options);
    assertLive();
    if (!audit || audit.complete !== true) fail('The used-color audit did not complete.');
    if (audit.archiveHash !== archiveHash) fail('The used-color audit hash does not match archiveHash.');
    if (!audit.palette || audit.palette.effectiveOwnerPhysicalIndex !== prep.owner.index) fail('The used-color audit resolved a different owner.');
    if (!Array.isArray(audit.auditMembership) || !Array.isArray(audit.usedIndexes)) fail('The used-color audit evidence is malformed.');
    for (const row of audit.auditMembership) {
      if (!Array.isArray(row) || row.length !== 3) fail('The used-color audit membership is malformed.');
      const [physicalIndex, paletteIndex, ownerIndex] = row;
      const sprite = archive.sprites[physicalIndex];
      // The third field identifies pixel storage, independently of palette links.
      if (!sprite || sprite.index !== physicalIndex || sprite.paletteIndex !== paletteIndex ||
          resolvedPalette(archive, paletteIndex)?.index !== prep.owner.index ||
          resolvedSprite(archive, sprite)?.index !== ownerIndex) {
        fail('The used-color audit membership is malformed.');
      }
    }
    for (const index of audit.usedIndexes) {
      if (!Number.isInteger(index) || index < 0 || index >= prep.bound) fail('The used-color audit reports an out-of-bound used slot.');
    }
    audits.push(audit);
  }
  if (audits[0].auditMembership.length === 0) fail('The authored palette has no audited sprites.');

  if (metadata() !== initialMetadata) fail('Archive metadata changed during planning. Refresh the scope.');
  if (hashBuffer(archive) !== archiveHash) fail('The archive buffer changed during planning. Refresh the scope.');
  for (let i = 0; i < prepared.length; i += 1) matchRecord(archive.palettes, prepared[i].identity, `palettes[${i}]`);
  for (let i = 0; i < selectedIdentities.length; i += 1) matchRecord(archive.sprites, selectedIdentities[i], `selected[${i}]`);
  assertLive();

  const globalUsed = new Set();
  for (const audit of audits) for (const index of audit.usedIndexes) globalUsed.add(index);

  const planeCache = new Map();
  const planeFor = (sprite) => {
    const source = resolvedSprite(archive, sprite);
    if (!planeCache.has(source.index)) {
      const plane = spriteIndexPlane(archive, sprite);
      if (Number(source.colorDepth) === 5) {
        for (const index of plane.indices) if (index > 31) fail('A 5-bit sprite contains an out-of-range palette index.');
      }
      planeCache.set(source.index, { plane, source });
    }
    return planeCache.get(source.index);
  };

  const rows = [];
  const rowSeen = new Set();
  // Alternate palettes restrict allocation but cannot add sprites to the authored family.
  for (const [physicalIndex, , ownerIndex] of audits[0].auditMembership) {
    if (rowSeen.has(physicalIndex)) fail('Repeated physical row in audit.');
    rowSeen.add(physicalIndex);
    const { plane, source } = planeFor(archive.sprites[physicalIndex]);
    rows.push({ physicalIndex, ownerIndex, indices: plane.indices, sourcePhysicalIndex: source.index });
  }
  for (const identity of selectedIdentities) {
    if (!rowSeen.has(identity.physicalIndex)) fail(`selected sprite ${identity.physicalIndex} is not in the authored audit membership.`);
  }

  const lowDepth = [...selectedSet].some(i => Number(resolvedSprite(archive, archive.sprites[i]).colorDepth) === 5);
  const siblingPalettes = prepared.map((prep) => ({
    id: `sff-palette-${prep.identity.physicalIndex}`,
    colors: prep.colors,
    free: prep.free.filter((index) => !globalUsed.has(index) && (!lowDepth || index <= 31))
  }));

  if (lowDepth && siblingPalettes.some(p => !p.free.length)) fail('No usable free slot. A 5-bit target cannot use slots above 31.');
  const plan = planner({
    name,
    sourceId: archiveHash,
    complete: true,
    sprites: rows.map(({ physicalIndex, ownerIndex, indices }) => ({ physicalIndex, ownerIndex, indices })),
    selected: [...selectedSet],
    palettes: siblingPalettes,
    destinationSlots,
    mode,
    range
  });

  const copiedOwners = new Set(plan.templateCopyOwners);
  const familyRows = new Set(rows.map(r=>r.physicalIndex));
  const affectedSources = new Set(plan.changes.map(change => change.ownerIndex));
  for (const sprite of archive.sprites) {
    if (!selectedSet.has(sprite.index) && affectedSources.has(resolvedSprite(archive, sprite).index)) {
      if (familyRows.has(sprite.index) && copiedOwners.has(resolvedSprite(archive, sprite).index)) continue;
      fail(`Sprite ${sprite.group},${sprite.number} outside the selection shares an affected pixel owner.`);
    }
  }
  return {
    ...plan,
    auditedUsedIndexes: [...globalUsed].sort((a,b)=>a-b),
    paletteAuthority: prepared.map((prep, i) => ({
      ...prep.identity,
      effectiveOwnerPhysicalIndex: prep.owner.index,
      colorCount: prep.bound,
      free: siblingPalettes[i].free,
      reserved: prep.reserved
    })),
    physicalRows: rows.map(({ physicalIndex, ownerIndex, sourcePhysicalIndex }) => ({ physicalIndex, ownerIndex, sourcePhysicalIndex }))
  };
}

module.exports = { planSffSeparation, planTemplateSeparation };
