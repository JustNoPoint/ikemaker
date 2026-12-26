'use strict';

// Turns reviewed indexed Quick Transfer decisions into the sealed specification the SFF 2.0 append writer reads, and
// checks the RAW8 candidate that specification produces. Everything is in memory: nothing is written, adopted or
// authorized here, and no route calls it yet. The whole batch is accepted or the whole batch is refused.
const crypto = require('crypto');
const path = require('path');
const { parseSffBuffer, spriteIndexPlane, paletteRgba, resolvedSprite } = require('./sff_reader');
const { classifySffVersion } = require('./sff_version_profile');
const { createSffBuildSpecification } = require('./sff_build_specification');
const { createSffBuildSpecificationV2 } = require('./sff_build_specification_v2');
const { createCreatorTargetProjection } = require('./sff_creator_target_projection');
const { createSffV20Raw8Bytes } = require('./sff_v20_raw8_writer');
const { assertSffV20Raw8 } = require('./sff_v20_strict_validator');
const { assessTarget, assessReviewedAppend } = require('./sff_v20_raw8_eligibility');
const { encodeIndexedPng } = require('./palette_indexed_png');
const { readIndexedPng8 } = require('./sff_png8_source');
const { V20_INDEXED_ONLY } = require('./sff_transfer_version_gate');

const BACKEND = 'ikemaker-builtin-sff-v2.0';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const identityOf = row => row.group + ',' + row.number;
const canonicalAlpha = index => index === 0 ? 0 : 255;
function refuse(reason) { throw Object.assign(new Error(reason), { transferRefusal: true }); }

// The colours and alpha this product shows for a source palette. Classic 2.0.0.0 files keep a reserved byte where
// alpha would be, so transparency there is by index.
function effectiveColors(archive, paletteIndex) {
  const colors = paletteRgba(archive, paletteIndex);
  if (!colors) refuse('A source palette is missing.');
  return archive.header.version.join('.') === '2.0.0.0' ? colors.map(([r, g, b], index) => [r, g, b, canonicalAlpha(index)]) : colors;
}
// The source row's own pixels, through any link. True color is refused, never converted.
function sourcePixels(archive, sprite) {
  const payload = resolvedSprite(archive, sprite);
  if (payload.format === 11 || payload.format === 12 || (payload.format !== 10 && payload.colorDepth !== 5 && payload.colorDepth !== 8)) refuse(V20_INDEXED_ONLY);
  const plane = spriteIndexPlane(archive, sprite);
  if (plane.width !== sprite.width || plane.height !== sprite.height) refuse('Source sprite ' + identityOf(sprite) + ' states a different size from the pixels it links to.');
  return plane.indices;
}
const differs = (left, right, used) => used.find(index => left[index].some((value, channel) => value !== right[index][channel]));

function checkAuthority({ seed, analysis, resolution, sourceArchive, destinationArchive }) {
  if (seed?.schema !== 'ikemaker.sff-transfer-assembly-seed' || analysis?.schema !== 'ikemaker.sff-transfer-conflict-analysis' || resolution?.schema !== 'ikemaker.sff-transfer-resolution-plan') refuse('The reviewed Transfer seed, analysis and resolution are required.');
  if (seed.authority.requestIdentity !== analysis.requestIdentity || analysis.requestIdentity !== resolution.requestIdentity || seed.reference.identity !== resolution.referenceIdentity) refuse('The review, analysis and resolution do not belong to one another.');
  if (path.resolve(destinationArchive.filename) !== path.resolve(seed.reference.baseFile) || path.resolve(sourceArchive.filename) !== path.resolve(seed.reference.sourceFile)) refuse('These are not the reviewed files.');
  if (sha(destinationArchive.buffer) !== String(seed.reference.baseHash).toLowerCase() || sha(sourceArchive.buffer) !== String(seed.reference.sourceHash).toLowerCase()) refuse('A reviewed file has changed. Review the transfer again.');
  if (!resolution.readyForApply || resolution.unresolved.length) refuse('Resolve every Transfer decision first.');
}

function checkDestination(archive) {
  const profile = classifySffVersion(archive);
  if (profile.ambiguous || profile.version !== '2.0') refuse('The SFF 2.0 append needs a destination that states SFF 2.0.');
  const target = assessTarget(archive.buffer);
  if (!target.eligible) refuse('This SFF 2.0 destination cannot be appended to: ' + target.reasons.join(' '));
  const names = archive.palettes.map(identityOf);
  if (new Set(names).size !== names.length) refuse('This SFF 2.0 destination repeats a palette ID, so a palette choice would be ambiguous.');
}

function plan(reviewed) {
  checkAuthority(reviewed);
  const { resolution, sourceArchive, destinationArchive } = reviewed;
  checkDestination(destinationArchive);
  const items = resolution.items;
  if (!items.length) refuse('Nothing was selected.');
  if (items.some(item => item.action !== 'copy')) refuse('SFF 2.0 append takes the whole reviewed batch. Remove skipped sprites from the queue and review again.');
  if (items.some(item => item.identityAction === 'replace-existing')) refuse('SFF 2.0 append cannot replace a sprite. Choose a new ID.');
  if (items.some(item => item.axisAction !== 'source-axis')) refuse('SFF 2.0 append keeps the source axis.');
  if (resolution.placement?.insertionPhysicalIndex !== destinationArchive.sprites.length) refuse('SFF 2.0 append adds sprites only at the end of the table.');

  const palettes = destinationArchive.palettes.map(entry => {
    const colors = effectiveColors(destinationArchive, entry.index);
    return { index: entry.index, group: entry.group, number: entry.number, colors, link: entry.dataSize ? null : entry.link, added: false };
  });
  const taken = new Set(destinationArchive.sprites.map(identityOf)), imported = new Map(), appendedBySource = new Map(), appended = [];
  let normalizedUnusedAlpha = 0;
  for (const item of items) {
    const sprite = sourceArchive.sprites[item.sourcePhysicalIndex];
    if (!sprite || item.id !== identityOf(sprite) + '@' + sprite.index) refuse('A reviewed source row no longer matches.');
    if (taken.has(item.destinationIdentity)) refuse('Destination ID ' + item.destinationIdentity + ' is already used.');
    taken.add(item.destinationIdentity);
    const [group, number] = item.destinationIdentity.split(',').map(Number);
    if (![group, number].every(value => Number.isSafeInteger(value) && value >= 0 && value <= 0xffff)) refuse('Destination ID ' + item.destinationIdentity + ' is outside 0 through 65535.');
    if (item.paletteAction === 'convert-truecolor' || item.paletteAction === 'not-applicable') refuse(V20_INDEXED_ONLY);

    const pixels = sourcePixels(sourceArchive, sprite), used = [...new Set(pixels)].sort((a, b) => a - b);
    const colors = effectiveColors(sourceArchive, sprite.paletteIndex);
    const opacity = used.find(index => colors[index][3] !== canonicalAlpha(index));
    if (opacity !== undefined) refuse('Sprite ' + identityOf(sprite) + ' uses palette index ' + opacity + ' with alpha ' + colors[opacity][3] + '. SFF 2.0 would show it at ' + canonicalAlpha(opacity) + ', so its opacity would change.');

    let palette;
    if (item.paletteAction === 'reuse-compatible' || item.paletteAction === 'map-existing-palette') {
      palette = palettes[item.destinationPaletteIndex];
      if (!palette || palette.added) refuse('The chosen destination palette no longer exists.');
      const change = differs(colors, palette.colors, used);
      if (change !== undefined) refuse('Destination palette ' + identityOf(palette) + ' would change the colour of index ' + change + ' in sprite ' + identityOf(sprite) + '. Import the source palette instead.');
    } else if (item.paletteAction === 'import-source-palette') {
      const slot = identityOf(item.destinationPaletteIndex);
      palette = imported.get(slot);
      if (!palette) {
        if (palettes.some(entry => identityOf(entry) === slot)) refuse('Destination palette ' + slot + ' is already used.');
        // RAW8 stores only binary alpha. Every used index already has it (checked above); unused entries take it here.
        normalizedUnusedAlpha += colors.filter((color, index) => color[3] !== canonicalAlpha(index)).length;
        palette = { index: palettes.length, group: item.destinationPaletteIndex.group, number: item.destinationPaletteIndex.number,
          colors: colors.map(([r, g, b], index) => [r, g, b, canonicalAlpha(index)]), link: null, added: true, sourcePaletteIndex: sprite.paletteIndex };
        palettes.push(palette); imported.set(slot, palette);
      }
      if (palette.sourcePaletteIndex !== sprite.paletteIndex) refuse('Two source palettes cannot share destination palette ' + slot + '.');
    } else refuse('This palette decision is not supported for SFF 2.0: ' + item.paletteAction + '.');

    let link = null;
    if (item.linkAction === 'preserve-link') {
      link = appendedBySource.get(item.linkTargetPhysicalIndex);
      if (!link) refuse('A linked sprite must come after the sprite it links to. Queue ' + identityOf(sprite) + ' after its target.');
      if (link.link) refuse('SFF 2.0 append cannot keep a link to another link.');
      if (link.width !== sprite.width || link.height !== sprite.height || !link.pixels.equals(pixels)) refuse('A linked sprite no longer matches its target.');
    } else if (item.linkAction !== 'direct-copy' && item.linkAction !== 'flatten-copy') refuse('This link decision is not supported: ' + item.linkAction + '.');

    const row = { group, number, width: sprite.width, height: sprite.height, axisX: sprite.axisX, axisY: sprite.axisY, pixels, used, palette, link, sourcePhysicalIndex: sprite.index, sourceIdentity: item.id };
    appendedBySource.set(sprite.index, row); appended.push(row);
  }
  return { palettes, appended, normalizedUnusedAlpha };
}

// The sealed specification in the form the 2.0 route reads: existing rows first and marked as kept, then the new
// rows. The bridge to the 2.0 writer only accepts this form labelled 2.1; the target chosen from it is 2.0.
function sealedSpecification(reviewed, { palettes, appended }) {
  const { sourceArchive, destinationArchive, resolution } = reviewed;
  const destinationHash = sha(destinationArchive.buffer), sourceHash = sha(sourceArchive.buffer), sources = new Map();
  const file = (name, bytes) => { sources.set('input/' + name, bytes); return 'input/' + name; };
  const paletteRows = palettes.map((entry, index) => {
    const bytes = Buffer.from(entry.colors.flat()), relativePath = file('palette-' + index + '.rgba', bytes);
    return { entryId: 'palette-' + index, group: entry.group, number: entry.number, tableOrder: 'sff', colors: entry.colors,
      linkTargetEntryId: entry.link === null ? null : 'palette-' + entry.link, duplicatePolicy: entry.link === null ? 'preserve-separate' : 'share-identical',
      source: { relativePath, byteHash: sha(bytes), decodedHash: sha(bytes), width: 256, height: 1,
        provenance: entry.added ? { kind: 'transfer-imported-palette', sourceArchiveByteHash: sourceHash, sourcePhysicalIndex: entry.sourcePaletteIndex }
          : { kind: 'preserved-archive-palette', sourceArchiveByteHash: destinationHash, sourcePhysicalIndex: index } } };
  });
  const spriteRow = (entryId, row, paletteIndex, pixels, linkTarget, provenance) => {
    const png = encodeIndexedPng({ width: row.width, height: row.height }, pixels, palettes[paletteIndex].colors), relativePath = file(entryId + '.png', png);
    return { entryId, group: row.group, number: row.number, axisX: row.axisX, axisY: row.axisY, colorDepth: 8, format: 'png8', compression: 'png8',
      paletteId: identityOf(palettes[paletteIndex]), linkTargetEntryId: linkTarget, duplicatePolicy: linkTarget ? 'share-identical' : 'preserve-separate',
      crop: { mode: 'none', axisDeltaX: 0, axisDeltaY: 0 },
      source: { relativePath, byteHash: sha(png), decodedHash: readIndexedPng8(png).decodedHash, width: row.width, height: row.height, provenance } };
  };
  const kept = destinationArchive.sprites.map(sprite => spriteRow('kept-' + sprite.index, sprite, sprite.paletteIndex, spriteIndexPlane(destinationArchive, sprite).indices,
    sprite.dataSize ? null : 'kept-' + sprite.link, { kind: 'preserved-archive-sprite', sourceArchiveByteHash: destinationHash, sourcePhysicalIndex: sprite.index }));
  const added = appended.map((row, at) => spriteRow('added-' + at, row, row.palette.index, row.pixels, row.link ? 'added-' + appended.indexOf(row.link) : null,
    { kind: 'transfer-appended-sprite', sourceArchiveByteHash: sourceHash, sourcePhysicalIndex: row.sourcePhysicalIndex, sourceIdentity: row.sourceIdentity }));
  const specification = createSffBuildSpecification({ planId: 'transfer-v20-' + String(resolution.requestIdentity).slice(0, 32), sourceRoot: 'input',
    target: { archiveIdentity: path.basename(destinationArchive.filename), archiveFingerprint: destinationHash, sffVersion: '2.1' },
    sprites: [...kept, ...added], palettes: paletteRows, requirements: ['preserve-authored-physical-order', 'immutable-source-snapshots', 'candidate-before-adoption'],
    decisions: [], options: { shared: {}, backends: {} } });
  return { specification, sources };
}

// The same conversion the 2.0 writer route performs on the sealed specification, without a package folder.
function buildCandidate(specification) {
  const bytes = Buffer.from(JSON.stringify(specification) + '\n');
  const projection = createCreatorTargetProjection({ artifactBytes: bytes, expectedArtifactByteHash: sha(bytes), expectedLegacySpecificationHash: specification.specificationHash, targetId: 'sff-v2.0', backendId: BACKEND });
  if (!projection.eligibleForReview || projection.blockers.length) refuse('The 2.0 writer refuses this plan: ' + projection.blockers.map(row => row.detail).join(' '));
  const v2 = createSffBuildSpecificationV2({ planId: 'transfer-' + specification.planId, selection: { targetId: 'sff-v2.0', backendId: BACKEND }, archive: projection.archive,
    logical: projection.proposedLogical, encodingIntent: projection.proposedEncodingIntent, capabilityRequest: { requiredFeatures: [], evidence: {} },
    review: { projectionPlanHash: projection.planHash, adoptionAllowed: false } });
  return { v2, projection };
}

function adaptSffTransferToV20(reviewed) {
  const planned = plan(reviewed), { destinationArchive } = reviewed;
  const { specification, sources } = sealedSpecification(reviewed, planned);
  const { v2 } = buildCandidate(specification);
  const decoded = Object.fromEntries(v2.logical.sprites.map(entry => [entry.entryId, readIndexedPng8(sources.get(entry.source.relativePath)).indices]));
  const candidate = createSffV20Raw8Bytes(v2, { decodedPixelsByEntryId: decoded });
  assertSffV20Raw8(candidate, v2, { compatibilityProfile: 'canonical' });
  const input = destinationArchive.buffer;
  if (!candidate.subarray(12, 16).equals(input.subarray(12, 16)) || !candidate.subarray(24, 28).equals(input.subarray(24, 28))) refuse('Appending would change this destination’s version bytes.');
  const assessment = assessReviewedAppend({ inputBytes: input, candidateBytes: candidate, specification, draft: {} });

  // Read the candidate back and compare each new row with what was reviewed.
  const written = parseSffBuffer(candidate, 'candidate.sff');
  planned.appended.forEach((row, at) => {
    const sprite = written.sprites[destinationArchive.sprites.length + at], palette = sprite && written.palettes[sprite.paletteIndex];
    const colors = palette && paletteRgba(written, sprite.paletteIndex);
    const linked = row.link ? destinationArchive.sprites.length + planned.appended.indexOf(row.link) : null;
    if (!sprite || identityOf(sprite) !== identityOf(row) || sprite.axisX !== row.axisX || sprite.axisY !== row.axisY || sprite.width !== row.width || sprite.height !== row.height ||
      identityOf(palette) !== identityOf(row.palette) || (sprite.dataSize ? null : sprite.link) !== linked || !spriteIndexPlane(written, sprite).indices.equals(row.pixels) ||
      differs(colors, effectiveColors(reviewed.sourceArchive, reviewed.sourceArchive.sprites[row.sourcePhysicalIndex].paletteIndex), row.used) !== undefined) {
      refuse('The candidate does not read back as reviewed.');
    }
  });
  return Object.freeze({
    specification, sources, candidate, candidateHash: sha(candidate), v2Specification: v2, assessment,
    appended: Object.freeze(planned.appended.map((row, at) => Object.freeze({ identity: identityOf(row), physicalIndex: destinationArchive.sprites.length + at,
      sourcePhysicalIndex: row.sourcePhysicalIndex, palette: identityOf(row.palette), linkedTo: row.link ? destinationArchive.sprites.length + planned.appended.indexOf(row.link) : null }))),
    importedPalettes: Object.freeze(planned.palettes.filter(entry => entry.added).map(identityOf)),
    normalizedUnusedAlpha: planned.normalizedUnusedAlpha
  });
}

module.exports = { adaptSffTransferToV20 };
