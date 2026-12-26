'use strict';

// READ-ONLY eligibility and preservation assessment for the narrow Windows SFF 2.0 raw8 phase.
// It decides nothing and enables nothing: it never writes, never arms, never touches availability, commit or adoption.
// Independent of the product reader: every row comes from the strict RAW8 parser (sff_v20_strict_validator, canonical profile).
//   assessTarget(bytes)                      supported nonempty canonical indexed raw8 structure, or the exact refusal reasons
//   assessNewOutputPlan(output)              Create New eligibility of a reviewed new 2.0 output (same supported scope)
//   compareAppendPreservation(in, cand, o)   candidate keeps every existing row; only a reviewed tail (and declared mutations) differs
//   assertAssessmentBinds(assessment, ...)   an assessment is only valid for the exact input/candidate bytes it names
const crypto = require('crypto');
const { validateSffV20Raw8, resolveStored } = require('./sff_v20_strict_validator');

const SCHEMA = 'ikemaker.sff-v20-raw8-assessment', VERSION = 1, PROFILE = 'canonical';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const canonical = value => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
const identity = row => `${row.group},${row.number}`;

function strict(bytes) {
  if (!Buffer.isBuffer(bytes)) throw new Error('Assessment input must be a Buffer.');
  return validateSffV20Raw8(bytes, null, { compatibilityProfile: PROFILE });
}

// Supported structure = the strict canonical RAW8 profile (stored raw 8-bit indexed sprites in LData, 256-color palettes, backward links
// only), nonempty. Anything else is refused with a reason; nothing is converted or re-encoded.
// assessStructure: STRUCTURALLY valid canonical raw8 only (duplicate identities allowed). Used by the comparator, which is a structural comparison.
// assessTarget: SUPPORTED current Quick Add append target = structurally valid AND free of duplicate sprite identities (the current build refuses them).
function assessTarget(bytes) {
  const structure = assessStructure(bytes), codes = [...structure.reasonCodes], reasons = [...structure.reasons];
  if (structure.duplicateIdentities.length) { codes.push('duplicate-identities'); reasons.push(`The archive repeats sprite identities (${structure.duplicateIdentities.join(' ')}); the current Quick Add append refuses them and nothing is rewritten.`); }
  // The current target projection (MULTIHOP_LINK_UNSUPPORTED) refuses a link whose target is itself a link, for sprites and palettes, on 2.0.
  if (structure.eligible) {
    const report = strict(bytes), chained = rows => rows.filter(row => !row.dataSize && !rows[row.link].dataSize).map(row => row.index);
    const sprites = chained(report.sprites), palettes = chained(report.palettes);
    if (sprites.length || palettes.length) { codes.push('multihop-link'); reasons.push(`The archive has link chains (${[sprites.length ? `sprite rows ${sprites.join(',')}` : '', palettes.length ? `palette rows ${palettes.join(',')}` : ''].filter(Boolean).join('; ')}); the current Quick Add append refuses multihop links and nothing is flattened or rewritten.`); }
  }
  if (codes.length === structure.reasonCodes.length) return structure;
  const { assessmentId, ...rest } = structure;
  const result = { ...rest, eligible: false, reasonCodes: codes, reasons };
  return { ...result, assessmentId: sha(canonical(result)) };
}

function assessStructure(bytes) {
  const report = strict(bytes), reasons = [], codes = [];
  const add = (code, text) => { if (!codes.includes(code)) codes.push(code); reasons.push(text); };
  if (!report.ok) {
    if (!report.sprites.length && !report.palettes.length) add('malformed', `The archive is not a readable SFF 2.0 (${report.errors[0]}).`);
    else {
      if (report.sprites.some(row => row.format !== 0)) add('compressed-or-non-raw8', 'The archive stores compressed or non-raw sprite data; SFF 2.0 writes cover raw8 only and nothing is re-encoded.');
      if (report.sprites.some(row => row.colorDepth !== 8)) add('not-8bit-indexed', 'The archive holds sprites that are not 8-bit indexed (true-color or another depth); they are not supported.');
      if (!codes.length) add('unsupported-structure', `The archive is outside the strict canonical raw8 profile (${report.errors[0]}).`);
    }
  } else if (!report.sprites.length) add('empty', 'An SFF 2.0 archive without sprites is outside the supported nonempty phase.');
  const duplicates = [...new Set(report.sprites.map(identity).filter((id, at, all) => all.indexOf(id) !== at))];
  const result = { schema: SCHEMA, version: VERSION, kind: 'target', profile: PROFILE, inputSha256: sha(bytes), eligible: report.ok && !reasons.length, reasonCodes: codes, reasons,
    spriteCount: report.sprites.length, paletteCount: report.palettes.length, duplicateIdentities: duplicates, writeEnabled: false, adoptionAllowed: false };
  return { ...result, assessmentId: sha(canonical(result)) };
}

// Create New eligibility of a reviewed new 2.0 output (planOutputs result): same scope, nothing existing is involved.
function assessNewOutputPlan(output) {
  const reasons = [], codes = [], add = (code, text) => { codes.push(code); reasons.push(text); };
  if (!output || output.kind !== 'new' || output.version !== '2.0') add('not-new-2.0', 'This is not a reviewed new SFF 2.0 output.');
  else {
    if (!Array.isArray(output.sprites) || !output.sprites.length) add('empty', 'A new SFF 2.0 archive without sprites is outside the supported nonempty phase.');
    const trueColor = (output.draft?.sources || []).some(source => Number(source.colorType) === 2 || Number(source.colorType) === 6) || /true-color/i.test(String(output.palette || ''));
    if (trueColor) add('true-color', 'SFF 2.0 cannot store true-color sprites.');
    if ((output.conflicts || []).length) add('conflicts', 'The reviewed output has sprite ID conflicts.');
  }
  const result = { schema: SCHEMA, version: VERSION, kind: 'new-output-plan', profile: PROFILE, proposalHash: String(output?.proposalHash || ''), eligible: !reasons.length, reasonCodes: codes, reasons, writeEnabled: false, adoptionAllowed: false };
  return { ...result, assessmentId: sha(canonical(result)) };
}

// The candidate for Create New: the whole candidate must be supported raw8 and hold exactly the reviewed rows.
function assessNewArchive(candidateBytes, expectedRows) {
  const target = assessTarget(candidateBytes), reasons = [...target.reasons], codes = [...target.reasonCodes];
  const reviewed = Array.isArray(expectedRows) && expectedRows.length > 0;
  const reviewedRows = reviewed ? expectedRows.map(row => ({ group: row?.group, number: row?.number, axisX: row?.axisX, axisY: row?.axisY })) : [];
  if (!reviewed) { codes.push('review-missing'); reasons.push('A reviewed Create New result needs the explicit nonempty reviewed rows; none were supplied.'); }
  else if (target.eligible) {
    const report = strict(candidateBytes), got = report.sprites.map(row => `${identity(row)}@${row.axisX},${row.axisY}`), want = reviewedRows.map(row => `${row.group},${row.number}@${row.axisX},${row.axisY}`);
    if (JSON.stringify(got) !== JSON.stringify(want)) { codes.push('rows-differ'); reasons.push(`The new archive rows ${got.join(' ')} differ from the reviewed rows ${want.join(' ')}.`); }
  }
  const result = { schema: SCHEMA, version: VERSION, kind: 'new-archive', profile: PROFILE, candidateSha256: target.inputSha256, reviewedRowCount: reviewedRows.length, reviewedRows, eligible: !reasons.length, reasonCodes: codes, reasons, writeEnabled: false, adoptionAllowed: false };
  return { ...result, assessmentId: sha(canonical(result)) };
}

function spriteView(row, sprites) {
  const owner = resolveStored(sprites, row.index, 'sprite');
  return { group: row.group, number: row.number, width: row.width, height: row.height, axisX: row.axisX, axisY: row.axisY, storage: row.dataSize ? 'stored' : 'link', linkTarget: row.dataSize ? null : row.link, paletteIndex: row.paletteIndex, pixels: owner.decodedIndexHash };
}
function paletteView(row, palettes) {
  const owner = resolveStored(palettes, row.index, 'palette');
  return { group: row.group, number: row.number, colors: row.colors, storage: row.dataSize ? 'stored' : 'link', linkTarget: row.dataSize ? null : row.link, rgba: owner.rgbaHash };
}

// Every existing row must survive unchanged and in order (duplicates included); the candidate may only add a tail of sprites and palettes.
// options.allowedMutations: exact declared changes [{ table: 'sprite'|'palette', index, field, to }]; anything else is a difference.
// options.expectedAppended: optional exact tail [{ group, number, axisX, axisY, width, height, indexSha256 }] the review promised.
function compareAppendPreservation(inputBytes, candidateBytes, options = {}) {
  const before = assessStructure(inputBytes), after = assessStructure(candidateBytes), differences = [];
  const diff = (table, index, field, was, now) => differences.push({ table, index, field, before: was, after: now });
  if (!before.eligible) diff('archive', -1, 'input-eligibility', before.reasonCodes.join(','), null);
  if (!after.eligible) diff('archive', -1, 'candidate-eligibility', null, after.reasonCodes.join(','));
  const allowed = new Map((options.allowedMutations || []).map(item => [`${item.table}:${item.index}:${item.field}`, item]));
  let appended = { sprites: [], palettes: [] };
  if (before.eligible && after.eligible) {
    const a = strict(inputBytes), b = strict(candidateBytes);
    const check = (table, index, field, was, now) => { if (JSON.stringify(was) === JSON.stringify(now)) return; const declared = allowed.get(`${table}:${index}:${field}`); if (declared && JSON.stringify(declared.to) === JSON.stringify(now)) return; diff(table, index, field, was, now); };
    if (b.sprites.length < a.sprites.length) diff('sprite', -1, 'count', a.sprites.length, b.sprites.length);
    if (b.palettes.length < a.palettes.length) diff('palette', -1, 'count', a.palettes.length, b.palettes.length);
    for (let index = 0; index < Math.min(a.sprites.length, b.sprites.length); index += 1) { const was = spriteView(a.sprites[index], a.sprites), now = spriteView(b.sprites[index], b.sprites); for (const field of Object.keys(was)) check('sprite', index, field, was[field], now[field]); }
    for (let index = 0; index < Math.min(a.palettes.length, b.palettes.length); index += 1) { const was = paletteView(a.palettes[index], a.palettes), now = paletteView(b.palettes[index], b.palettes); for (const field of Object.keys(was)) check('palette', index, field, was[field], now[field]); }
    appended = { sprites: b.sprites.slice(a.sprites.length).map(row => ({ ...spriteView(row, b.sprites) })), palettes: b.palettes.slice(a.palettes.length).map(row => paletteView(row, b.palettes)) };
    if (!appended.sprites.length) diff('sprite', -1, 'appended', 'at least one reviewed sprite', 0);
    if (Array.isArray(options.expectedAppended)) {
      const got = appended.sprites.map(row => ({ group: row.group, number: row.number, axisX: row.axisX, axisY: row.axisY, width: row.width, height: row.height, indexSha256: row.pixels })), want = options.expectedAppended.map(row => ({ group: row.group, number: row.number, axisX: row.axisX, axisY: row.axisY, width: row.width, height: row.height, indexSha256: row.indexSha256 }));
      if (JSON.stringify(got) !== JSON.stringify(want)) diff('sprite', -1, 'appended-rows', want, got);
    }
    // Appended sprites may only reference a palette that exists in the candidate.
    for (const row of appended.sprites) if (!(row.paletteIndex >= 0 && row.paletteIndex < b.palettes.length)) diff('sprite', -1, 'appended-palette-reference', 'an existing palette', row.paletteIndex);
  }
  const result = { schema: SCHEMA, version: VERSION, kind: 'append-preservation', profile: PROFILE, inputSha256: sha(inputBytes), candidateSha256: sha(candidateBytes), ok: !differences.length, differences,
    appendedSpriteCount: appended.sprites.length, appendedPaletteCount: appended.palettes.length, allowedMutations: [...allowed.values()].map(item => ({ ...item })), expectedAppended: Array.isArray(options.expectedAppended) ? options.expectedAppended.map(row => ({ group: row?.group, number: row?.number, axisX: row?.axisX, axisY: row?.axisY, width: row?.width, height: row?.height, indexSha256: row?.indexSha256 })) : null, writeEnabled: false, adoptionAllowed: false };
  return { ...result, appended, assessmentId: sha(canonical({ ...result })) };
}

// INFORMATIONAL binding check, never authority: a future commit must re-evaluate its own sealed actual bytes. Every byte-bound kind requires its
// mandatory hashes AND the actual bytes; the assessment is re-derived from those bytes and must agree. A plan-only assessment is never byte proof.
const HEX64 = /^[0-9a-f]{64}$/;
const BYTE_KINDS = { target: ['inputSha256'], 'new-archive': ['candidateSha256'], 'append-preservation': ['inputSha256', 'candidateSha256'] };
function assessmentIdOf(assessment) { const { assessmentId, appended, ...rest } = assessment; return sha(canonical(rest)); }
function assertAssessmentBinds(assessment, { inputBytes, candidateBytes } = {}) {
  const fail = text => { throw new Error(text); };
  if (!assessment || typeof assessment !== 'object' || assessment.schema !== SCHEMA) fail('Not an SFF 2.0 raw8 assessment.');
  if (assessment.version !== VERSION || assessment.profile !== PROFILE) fail('Unknown assessment version or profile.');
  if (assessment.writeEnabled !== false || assessment.adoptionAllowed !== false) fail('An assessment never carries write or adoption authority.');
  if (assessment.kind === 'new-output-plan') fail('A plan-only assessment is not byte proof.');
  const fields = BYTE_KINDS[assessment.kind]; if (!fields) fail('Missing or unknown assessment kind.');
  if (!HEX64.test(String(assessment.assessmentId || '')) || assessment.assessmentId !== assessmentIdOf(assessment)) fail('The assessment id does not match its content.');
  const bytesFor = { inputSha256: inputBytes, candidateSha256: candidateBytes };
  for (const field of fields) {
    if (!HEX64.test(String(assessment[field] || ''))) fail(`The assessment is missing a valid ${field}.`);
    const bytes = bytesFor[field]; if (!Buffer.isBuffer(bytes)) fail(`The actual bytes for ${field} are required.`);
    if (sha(bytes) !== assessment[field]) fail(`The assessment does not describe these ${field === 'inputSha256' ? 'input' : 'candidate'} bytes.`);
  }
  const flag = assessment.kind === 'append-preservation' ? assessment.ok : assessment.eligible;
  if (typeof flag !== 'boolean') fail('The assessment has no valid result status.');
  if (assessment.kind === 'append-preservation') {
    if (!Array.isArray(assessment.differences) || flag !== !assessment.differences.length) fail('The assessment result status contradicts its differences.');
    if (!flag) fail('The assessment recorded preservation differences.');
    if (assessment.expectedAppended !== null && !Array.isArray(assessment.expectedAppended)) fail('The assessment lacks its retained review expectations.');
    const again = compareAppendPreservation(inputBytes, candidateBytes, { allowedMutations: assessment.allowedMutations || [], expectedAppended: assessment.expectedAppended });
    if (!again.ok) fail('Re-evaluating the actual bytes against the retained review found preservation differences.');
    if (again.assessmentId !== assessment.assessmentId) fail('The assessment content differs from its re-evaluation of the actual bytes.');
  } else {
    if (!Array.isArray(assessment.reasons) || flag !== !assessment.reasons.length) fail('The assessment result status contradicts its reasons.');
    if (!flag) fail('The assessment recorded the target as not eligible.');
    if (assessment.kind === 'new-archive') {
      const rows = assessment.reviewedRows;
      if (!Array.isArray(rows) || !rows.length || assessment.reviewedRowCount !== rows.length) fail('The assessment needs a consistent nonempty reviewed row set.');
      const again = assessNewArchive(candidateBytes, rows);
      if (!again.eligible) fail('Re-evaluating the actual bytes against the retained reviewed rows found them not eligible.');
      if (again.assessmentId !== assessment.assessmentId) fail('The assessment content differs from its re-evaluation of the actual bytes.');
    } else {
      const again = assessTarget(inputBytes);
      if (!again.eligible) fail('Re-evaluating the actual bytes found them not eligible.');
      if (again.assessmentId !== assessment.assessmentId) fail('The assessment content differs from its re-evaluation of the actual bytes.');
    }
  }
  return true;
}

// ROUTE GATE (existing-target append only; informational, never authorization): derives the reviewed append expectations from the hash-verified SEALED
// legacy build specification and the exact existing archive (not from the candidate), then requires the supported target, the structural/preservation
// comparison with NO allowedMutations, the reviewed appended rows and palette assignment, and the byte binding. Replacement, deletion and unsupported
// shapes are refused with a reason; nothing is rewritten.
const count = value => (Array.isArray(value) ? value.length : value && typeof value === 'object' ? Object.keys(value).length : 0);
function deriveReviewedAppend(specification, inputBytes) {
  const input = strict(inputBytes), sprites = specification?.sprites, palettes = specification?.palettes;
  if (!Array.isArray(sprites) || !Array.isArray(palettes)) throw new Error('The sealed specification has no sprite or palette rows to review.');
  const kind = row => row?.source?.provenance?.kind;
  if (sprites.some(row => kind(row) === 'protected-archive-sprite')) throw new Error('Protected archive sprites are not part of the supported append.');
  const keptSprites = sprites.filter(row => kind(row) === 'preserved-archive-sprite'), added = sprites.filter(row => kind(row) !== 'preserved-archive-sprite');
  if (keptSprites.length !== input.sprites.length || sprites.slice(0, keptSprites.length).some(row => kind(row) !== 'preserved-archive-sprite')) throw new Error('The reviewed plan does not keep every existing sprite first and in order; deletion or reordering is not an append.');
  keptSprites.forEach((row, index) => { const old = input.sprites[index]; if (row.source.provenance.sourcePhysicalIndex !== index || row.group !== old.group || row.number !== old.number) throw new Error(`The reviewed plan changes existing sprite ${index}; replacement is not an append.`); });
  if (!added.length) throw new Error('The reviewed plan adds no sprite.');
  const existing = new Set(input.sprites.map(identity));
  for (const row of added) if (existing.has(`${row.group},${row.number}`)) throw new Error(`The reviewed plan adds ${row.group},${row.number}, which already exists; replacement is not an append.`);
  const keptPalettes = palettes.filter(row => kind(row) === 'preserved-archive-palette'), addedPalettes = palettes.filter(row => kind(row) !== 'preserved-archive-palette');
  if (keptPalettes.length !== input.palettes.length || palettes.slice(0, keptPalettes.length).some(row => kind(row) !== 'preserved-archive-palette') || keptPalettes.some((row, index) => row.group !== input.palettes[index].group || row.number !== input.palettes[index].number)) throw new Error('The reviewed plan changes or renumbers existing palettes; that is not an append.');
  const known = new Set(palettes.map(row => `${row.group},${row.number}`));
  for (const row of added) if (!known.has(String(row.paletteId))) throw new Error(`The reviewed plan assigns sprite ${row.group},${row.number} to palette ${row.paletteId}, which is not in the plan.`);
  return {
    expectedAppended: added.map(row => ({ group: row.group, number: row.number, axisX: row.axisX, axisY: row.axisY, width: row.source.width, height: row.source.height, indexSha256: row.source.decodedHash })),
    expectedSpritePalettes: added.map(row => String(row.paletteId)), expectedNewPalettes: addedPalettes.map(row => `${row.group},${row.number}`)
  };
}
function assessReviewedAppend({ inputBytes, candidateBytes, specification, draft } = {}) {
  if (count(draft?.deletedSpriteIdentities) || count(draft?.replaceSpriteIdentities)) throw new Error('Deleting or replacing sprites is not an append.');
  const target = assessTarget(inputBytes);
  if (!target.eligible) throw new Error(`The target is not a supported SFF 2.0 raw8 append target: ${target.reasons.join(' ')}`);
  const reviewed = deriveReviewedAppend(specification, inputBytes);
  const comparison = compareAppendPreservation(inputBytes, candidateBytes, { expectedAppended: reviewed.expectedAppended });
  if (!comparison.ok) throw new Error(`The candidate does not preserve the existing archive as reviewed: ${comparison.differences.slice(0, 3).map(item => `${item.table} ${item.index} ${item.field}`).join('; ')}.`);
  const candidate = strict(candidateBytes);
  const palettes = candidate.palettes.map(row => `${row.group},${row.number}`);
  const got = comparison.appended.sprites.map(row => palettes[row.paletteIndex]);
  if (JSON.stringify(got) !== JSON.stringify(reviewed.expectedSpritePalettes)) throw new Error(`The appended sprites use palettes ${got.join(' ')}, not the reviewed ${reviewed.expectedSpritePalettes.join(' ')}.`);
  if (JSON.stringify(comparison.appended.palettes.map(row => `${row.group},${row.number}`)) !== JSON.stringify(reviewed.expectedNewPalettes)) throw new Error('The candidate adds palettes other than the reviewed ones.');
  assertAssessmentBinds(target, { inputBytes });
  assertAssessmentBinds(comparison, { inputBytes, candidateBytes });
  return { target, comparison };
}

module.exports = { SCHEMA, VERSION, PROFILE, assessStructure, assessTarget, assessNewOutputPlan, assessNewArchive, compareAppendPreservation, assertAssessmentBinds, deriveReviewedAppend, assessReviewedAppend };
