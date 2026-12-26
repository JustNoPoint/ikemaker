'use strict';

// Pure draft binding layer for the palette CS template pilot.
// No IO, no writes, no RGBA merging. Indexed sprites only. Fail closed.

const { remapPlane } = require('./palette_cs_remap_set');
const crypto = require('crypto');
const path = require('path');
const { resolvedSprite, paletteRgba, spriteIndexPlane, spritePng } = require('./sff_reader');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const canonical = filename => path.resolve(filename);
const pathKey = filename => process.platform === 'win32' ? canonical(filename).toLowerCase() : canonical(filename);
const imageIdFor = (filename, byteHash) => sha(Buffer.from(`${pathKey(filename)}\0${byteHash}`));
const isInt = value => Number.isInteger(value);
const fail = message => { throw new Error(message); };
const HEX64 = /^[0-9a-f]{64}$/;

function absNormalized(filename, label) {
  if (typeof filename !== 'string' || filename.length === 0 || !path.isAbsolute(filename) || canonical(filename) !== filename) {
    fail(`${label} must be an exact normalized absolute path.`);
  }
  return filename;
}

const { validatedOwner } = require('./palette_sff_template_intake');

function bindTemplate({ archive, plan, sffSource, collective, layout } = {}) {
  if (!archive || !Buffer.isBuffer(archive.buffer) || !Array.isArray(archive.sprites) || !Array.isArray(archive.palettes)) fail('Invalid archive.');
  if (!plan || !sffSource || !collective || !layout) fail('Missing binding inputs.');
  if (typeof plan.name !== 'string' || plan.name.length === 0) fail('Plan must carry a name.');
  if (!Array.isArray(sffSource.records) || !Array.isArray(collective.images) || !Array.isArray(layout.items)) fail('Invalid inventory or layout shape.');

  const archiveFilename = absNormalized(archive.filename, 'archive.filename');
  absNormalized(sffSource.filename, 'sffSource.filename');
  if (canonical(sffSource.filename) !== archiveFilename) fail('sffSource.filename does not match archive.filename.');
  const sourceHash = sha(archive.buffer);
  if (typeof sffSource.byteHash !== 'string' || sffSource.byteHash !== sourceHash) fail('Stale sffSource byteHash.');
  if (typeof plan.sourceId !== 'string' || plan.sourceId !== sourceHash) fail('Stale plan sourceId.');

  // Full archive inventory: unique physical indices, independent of order.
  const spriteByIndex = new Map();
  for (const sprite of archive.sprites) {
    const idx = Number(sprite.index);
    if (!isInt(idx) || idx < 0 || spriteByIndex.has(idx)) fail(`Duplicate or invalid sprite physical index ${sprite.index}.`);
    spriteByIndex.set(idx, sprite);
  }

  // Revalidate every intake row against the live archive, including a fresh
  // spritePng regeneration for the source PNG hash.
  const recordByIndex = new Map();
  const recordByFile = new Map();
  for (const row of sffSource.records) {
    const idx = row.physicalIndex;
    if (!isInt(idx) || recordByIndex.has(idx)) fail(`Duplicate or invalid intake physical index ${row.physicalIndex}.`);
    const sprite = spriteByIndex.get(idx);
    if (!sprite) fail(`Intake row ${idx} is missing from the archive.`);
    if (Number(row.group) !== Number(sprite.group) || Number(row.number) !== Number(sprite.number) ||
        Number(row.palettePhysicalIndex) !== Number(sprite.paletteIndex) ||
        Number(row.width) !== Number(sprite.width) || Number(row.height) !== Number(sprite.height) ||
        Number(row.colorDepth) !== Number(sprite.colorDepth)) fail(`Intake row ${idx} disagrees with the archive.`);
    const indexed = [5, 8].includes(Number(sprite.colorDepth));
    if (!indexed || row.indexed !== true || row.error) fail(`Intake row ${idx} indexed flag disagrees with the archive.`);
    absNormalized(row.filename, `Intake row ${idx} filename`);
    if (recordByFile.has(pathKey(row.filename))) fail(`Duplicate intake filename ${row.filename}.`);
    if (typeof row.byteHash !== 'string' || !HEX64.test(row.byteHash)) fail(`Invalid byteHash for intake row ${idx}.`);
    if (sha(spritePng(archive, sprite, null, true)) !== row.byteHash) fail(`Stale source PNG hash for sprite ${idx}.`);
    if (indexed) {
      const owner = validatedOwner(archive, sprite.paletteIndex);
      if (Number(row.ownerPhysicalIndex) !== owner.ownerPhysicalIndex ||
          Number(row.authoredPalettePhysicalIndex) !== owner.authoredPalettePhysicalIndex ||
          row.familyId !== owner.familyId) fail(`Intake row ${idx} owner provenance disagrees with the archive.`);
      if (sha(spriteIndexPlane(archive, sprite).indices) !== row.indexPlaneHash) fail(`Stale indexPlaneHash for sprite ${idx}.`);
      if (sha(Buffer.from(paletteRgba(archive, sprite.paletteIndex).flat())) !== row.paletteHash) fail(`Stale paletteHash for sprite ${idx}.`);
    }
    const rec = { row, sprite, indexed, filename: row.filename, byteHash: row.byteHash };
    recordByIndex.set(idx, rec);
    recordByFile.set(pathKey(row.filename), rec);
  }
  // Collective must match intake exactly, with the canonical imageId scheme.
  const imageById = new Map();
  const imageByFile = new Map();
  for (const image of collective.images) {
    absNormalized(image.filename, 'Collective filename');
    if (typeof image.byteHash !== 'string' || !HEX64.test(image.byteHash)) fail('Invalid collective byteHash.');
    if (image.imageId !== imageIdFor(image.filename, image.byteHash)) fail('Collective imageId does not match the canonical scheme.');
    if (imageById.has(image.imageId) || imageByFile.has(pathKey(image.filename))) fail('Duplicate collective image.');
    const rec = recordByFile.get(pathKey(image.filename));
    if (!rec) fail(`Collective image ${image.filename} is missing from intake.`);
    if (!Buffer.isBuffer(image.buffer) || sha(image.buffer) !== image.byteHash || rec.byteHash !== image.byteHash) fail(`Hash mismatch between intake and collective for ${image.filename}.`);
    if (Number(image.width) !== Number(rec.sprite.width) || Number(image.height) !== Number(rec.sprite.height)) fail(`Dimension mismatch for ${image.filename}.`);
    imageById.set(image.imageId, { image, rec });
    imageByFile.set(pathKey(image.filename), rec);
  }
  for (const filename of recordByFile.keys()) {
    if (!imageByFile.has(filename)) fail(`Missing collective image for ${filename}.`);
  }

  // Plan: selected physical integers must all be present in intake.
  if (!Array.isArray(plan.selected)) fail('plan.selected must be an array.');
  const selected = new Set();
  for (const value of plan.selected) {
    if (!isInt(value) || value < 0 || selected.has(value)) fail('Invalid or duplicate selected physical index.');
    const rec = recordByIndex.get(value);
    if (!rec) fail(`Selected sprite ${value} is missing from intake.`);
    if (!rec.indexed) fail('Pilot binds indexed sprites only.');
    selected.add(value);
  }
  const auth = plan.paletteAuthority;
  if (!Array.isArray(auth) || !auth.length) fail('paletteAuthority must be a non-empty array.');
  for (const a of auth) if (!isInt(a.colorCount) || a.colorCount < 1 || a.colorCount > 256 || !isInt(a.effectiveOwnerPhysicalIndex)) fail('Invalid authority entry.');
  if (!selected.size || !Array.isArray(plan.pairs) || !plan.pairs.length) fail('Empty separation plan.');
  const froms = new Set(), tos = new Set();
  for (const p of plan.pairs || []) {
    if (!Array.isArray(p) || p.length !== 2 || !isInt(p[0]) || !isInt(p[1]) || p[0] <= 0 || p[1] <= 0 || p[0] === p[1]) fail('Invalid pair.');
    if (froms.has(p[0]) || tos.has(p[1]) || froms.has(p[1]) || tos.has(p[0])) fail('Pairs must be unique and disjoint.');
    for (const a of auth) if (p[0] >= a.colorCount || p[1] >= a.colorCount) fail('Pair outside authority colorCount.');
    froms.add(p[0]); tos.add(p[1]);
  }
  const pixelOwner = (rec) => Number(resolvedSprite(archive, rec.sprite).index);
  const planeOf = (rec) => spriteIndexPlane(archive, resolvedSprite(archive, rec.sprite));
  const changeByPhysical = new Map();
  for (const change of plan.changes || []) {
    if (!isInt(change.ownerIndex) || !Array.isArray(change.physicalIndexes) || !(change.indices instanceof Uint8Array)) fail('Invalid change.');
    for (const idx of change.physicalIndexes) {
      const rec = recordByIndex.get(idx);
      if (!rec || !selected.has(idx)) fail(`Change references unknown/unselected sprite ${idx}.`);
      if (changeByPhysical.has(idx)) fail(`Duplicate change for sprite ${idx}.`);
      if (pixelOwner(rec) !== change.ownerIndex) fail(`Change ownerIndex ${change.ownerIndex} is not the pixel owner of sprite ${idx}.`);
      changeByPhysical.set(idx, change);
    }
  }
  const expectedByPhysical = new Map();
  for (const idx of selected) {
    const rec = recordByIndex.get(idx);
    if (Number(rec.row.ownerPhysicalIndex) !== Number(auth[0].effectiveOwnerPhysicalIndex)) fail(`Sprite ${idx} row owner does not match primary palette authority.`);
    const plane = planeOf(rec), expected = remapPlane(plane.indices, plan.pairs).indices;
    const n = Number(rec.sprite.width) * Number(rec.sprite.height);
    const change = changeByPhysical.get(idx);
    if (change) {
      if (change.indices.length !== n || expected.length !== n) fail(`Change indices length mismatch for sprite ${idx}.`);
      for (let i = 0; i < n; i++) if (change.indices[i] !== expected[i]) fail(`Change indices mismatch for sprite ${idx}.`);
    } else {
      for (let i = 0; i < plane.indices.length; i++) if (expected[i] !== plane.indices[i]) fail(`Missing change for sprite ${idx} whose pixels remap.`);
    }
    expectedByPhysical.set(idx, expected);
  }
  if (!layout || !Array.isArray(layout.items)) fail('layout.items must be an array.');
  const seen = new Set(), out = [];
  for (const item of layout.items) {
    if (typeof item.imageId !== 'string' || seen.has(item.imageId)) fail('Invalid or duplicate layout imageId.');
    const entry = imageById.get(item.imageId);
    if (!entry) fail(`Layout imageId ${item.imageId} not present in collective.`);
    seen.add(item.imageId);
    const rec = entry.rec, idx = Number(rec.sprite.index), sel = selected.has(idx);
    const indices = sel ? expectedByPhysical.get(idx) : planeOf(rec).indices;
    out.push({ imageId: item.imageId, physicalIndex: idx, bank: sel ? plan.name : null, indices: Buffer.from(indices) });
  }
  return out;
}

module.exports = { bindTemplate };
