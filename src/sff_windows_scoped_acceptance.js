'use strict';

// Windows-scoped acceptance profile for the pinned SFF 2.0 runtime-certification kit.
//
// It does NOT replace or relabel the original per-fixture receipts and it grants nothing: the report always has
// writeEnabled:false and adoptionAllowed:false. It checks that a release-owner profile
//   - references original, hash-pinned receipts and their evidence artifacts byte for byte,
//   - mirrors every recorded state exactly (a failure stays a failure, a pending stays pending),
//   - keeps native identityTable enumeration pending (never passed, never not-applicable),
//   - keeps physical file readback and stock-engine effective-lookup observations as separate sections,
//   - allows explicit per-fixture, per-engine, per-check not-applicable only with a reason and hashed evidence,
//   - scopes the controlled acceptance to the supported nonempty fixtures and carries the empty fixture exactly,
//   - leaves exact framebuffer RGB unverified and claims no platform other than windows-x64.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WINDOWS_SCOPE, REQUIRED_CHECKS, RESULT_STATES, authoringValidationScope, createCertificationLedger } = require('./sff_runtime_certification');

const KIND = 'ikemaker-sff-windows-scoped-acceptance', VERSION = 1;
const TARGET = 'sff-v2.0', BACKEND = 'ikemaker-builtin-sff-v2.0';
const MAX_JSON_BYTES = 16 * 1024 * 1024, MAX_ARTIFACT_BYTES = 64 * 1024 * 1024;
const PENDING_PLATFORMS = Object.freeze(['linux-x64', 'macos-arm64', 'macos-x64', 'ios', 'android']);
const ACCEPTED_EVIDENCE = Object.freeze(['filePreservation', 'indices', 'palette', 'alpha', 'position', 'pattern', 'lookup']);
const NOT_APPLICABLE_CHECKS = Object.freeze(['renderComparison', 'transparency', 'linkedData']);
const ENGINES = Object.freeze(['ikemen', 'mugen']);
const DUPLICATE_SCOPE = 'row-0-lookup-and-engine-log-only';
const BASE_CAVEATS = Object.freeze(['mugen-exact-rgb-differs-16bit', 'identity-table-native-enumeration-pending', 'exact-framebuffer-rgb-unverified']);
const FIXTURE_CAVEATS = Object.freeze({
  empty: 'empty-fixture-excluded-mugen-load-failed',
  'reserved-group-negative': 'reserved-group-restricted-ikemen-absent-mugen-draws',
  'repeated-identities': 'duplicate-first-row-row0-lookup-and-log-only'
});

const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const plain = value => value && typeof value === 'object' && !Array.isArray(value) && Object.getPrototypeOf(value) === Object.prototype;
const text = (value, max = 1000) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const hex = value => /^[a-f0-9]{64}$/.test(String(value || ''));
function inside(root, candidate) { const relative = path.relative(root, candidate); return relative === '' || relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative); }

// Direct regular file under the evidence root whose bytes hash to the pinned value. Returns the bytes or an issue string.
function readPinned(root, relative, expectedHash, limit = MAX_ARTIFACT_BYTES) {
  if (!text(relative, 500) || relative.includes('\0') || path.isAbsolute(relative)) return { issue: 'unsafe artifact path' };
  if (!hex(expectedHash)) return { issue: 'artifact has no pinned sha256' };
  try {
    const requested = path.resolve(root, relative);
    if (!inside(root, requested)) return { issue: 'artifact escapes the evidence root' };
    const linked = fs.lstatSync(requested);
    if (!linked.isFile() || linked.isSymbolicLink() || linked.size < 1 || linked.size > limit) return { issue: 'artifact is not a direct regular file within the size limit' };
    const real = fs.realpathSync.native(requested);
    if (!inside(fs.realpathSync.native(root), real)) return { issue: 'artifact resolves outside the evidence root' };
    const bytes = fs.readFileSync(real);
    if (sha256(bytes) !== expectedHash) return { issue: 'artifact bytes do not match the pinned sha256' };
    return { bytes };
  } catch (error) { return { issue: `artifact is unreadable (${error.code || 'error'})` }; }
}

function closed(value, keys, label, issues) {
  if (!plain(value)) { issues.push(`${label} must be an object.`); return false; }
  const extra = Object.keys(value).filter(key => !keys.includes(key));
  if (extra.length) { issues.push(`${label} has unsupported keys: ${extra.join(', ')}.`); return false; }
  return true;
}

function evidenceRefs(list, label, root, issues) {
  if (!Array.isArray(list) || !list.length) { issues.push(`${label} needs at least one hashed evidence artifact.`); return false; }
  let ok = true;
  for (const item of list) {
    if (!closed(item, ['file', 'sha256', 'description'], `${label} evidence`, issues)) { ok = false; continue; }
    const found = readPinned(root, item.file, item.sha256);
    if (found.issue) { issues.push(`${label} evidence ${item.file}: ${found.issue}.`); ok = false; }
    else if (!text(item.description)) { issues.push(`${label} evidence ${item.file} needs a description.`); ok = false; }
  }
  return ok;
}

// The original receipt row for one engine and fixture: { state(name), evidence(name), build, bound }.
function loadReceipt(receipt, engine, fixture, manifestHash, root, issues, label) {
  const found = readPinned(root, receipt?.file, receipt?.sha256, MAX_JSON_BYTES);
  if (found.issue) { issues.push(`${label} receipt ${receipt?.file}: ${found.issue}.`); return null; }
  let json;
  try { json = JSON.parse(found.bytes.toString('utf8')); } catch { issues.push(`${label} receipt is not valid JSON.`); return null; }
  if (!plain(json) || json.fixtureManifestSha256 !== manifestHash || json.adoptionAllowed !== false) { issues.push(`${label} receipt is not bound to the kit manifest bytes or grants adoption.`); return null; }
  let row, build, platformId;
  if (engine === 'ikemen') {
    const platform = Array.isArray(json.platforms) ? json.platforms.find(item => item?.platformId === WINDOWS_SCOPE) : null;
    row = platform?.fixtures?.find(item => item?.fixtureId === fixture.id); build = platform?.ikemenBuild; platformId = platform?.platformId;
  } else { row = json.fixtureId === fixture.id ? json : null; build = json.mugenBuild; platformId = json.platformId; }
  if (!row || platformId !== WINDOWS_SCOPE) { issues.push(`${label} receipt has no windows-x64 row for fixture ${fixture.id}.`); return null; }
  if (row.fixtureByteHash !== fixture.byteHash) { issues.push(`${label} receipt is bound to the wrong fixture bytes.`); return null; }
  return { build: String(build || ''), state: name => row.checks?.[name], evidence: name => (Array.isArray(row.checkEvidence?.[name]) ? row.checkEvidence[name] : []), dir: path.dirname(receipt.file) };
}

function validateCheck(engine, fixtureId, name, entry, original, ctx) {
  const label = `${engine}/${fixtureId}/${name}`, { issues, root, excluded } = ctx;
  if (!closed(entry, ['disposition', 'recordedState', 'reason', 'evidence'], label, issues)) return;
  const state = original.state(name);
  if (!RESULT_STATES.has(state)) { issues.push(`${label}: the original receipt has no valid recorded state.`); return; }
  if (entry.recordedState !== state) { issues.push(`${label}: the profile records ${entry.recordedState} but the original receipt says ${state}.`); return; }
  // Original evidence for any recorded pass or fail must still be present byte for byte.
  if (state !== 'pending') {
    const receipt = original.evidence(name);
    if (!receipt.length) issues.push(`${label}: the original ${state} has no evidence list.`);
    for (const item of receipt) { const found = readPinned(root, path.join(original.dir, String(item?.id || '')), item?.sha256); if (found.issue) issues.push(`${label}: original evidence ${item?.id}: ${found.issue}.`); }
  }
  const d = entry.disposition;
  if (excluded) { if (d !== 'recorded') issues.push(`${label}: an excluded fixture carries every recorded state exactly (disposition recorded).`); return; }
  if (name === 'identityTable') { if (d !== 'native-enumeration-pending' || state !== 'pending') issues.push(`${label}: native identityTable enumeration stays pending (disposition native-enumeration-pending over a pending receipt).`); return; }
  if (name === 'load' || name === 'reopen') { if (d !== 'pass' || state !== 'pass') issues.push(`${label}: ${name} must be a recorded pass for a supported fixture.`); return; }
  if (d === 'pass') { if (state !== 'pass') issues.push(`${label}: pass requires a recorded pass (receipt says ${state}).`); return; }
  if (d === 'not-applicable') {
    if (!NOT_APPLICABLE_CHECKS.includes(name)) issues.push(`${label}: only ${NOT_APPLICABLE_CHECKS.join(', ')} may be not-applicable.`);
    else if (state !== 'pending') issues.push(`${label}: not-applicable cannot relabel a recorded ${state}.`);
    else if (!text(entry.reason)) issues.push(`${label}: not-applicable needs an explicit reason.`);
    else evidenceRefs(entry.evidence, `${label} not-applicable`, root, issues);
    return;
  }
  if (d === 'disclosed-failure') {
    if (engine !== 'mugen') issues.push(`${label}: only stock MUGEN failures are disclosed as known engine differences.`);
    else if (state !== 'fail') issues.push(`${label}: a disclosed failure must equal a recorded fail (receipt says ${state}).`);
    else if (!text(entry.reason)) issues.push(`${label}: a disclosed failure needs its reason.`);
    else if (ctx.matrix) evidenceRefs(entry.evidence, `${label} disclosed failure`, root, issues);
    return;
  }
  if (d === 'pending-preserved') {
    if (ctx.matrix) issues.push(`${label}: no pending state may stay open as pending-preserved under the reviewed matrix.`);
    else if (engine !== 'mugen' || state !== 'pending') issues.push(`${label}: only a pending stock MUGEN check may stay pending-preserved.`);
    return;
  }
  issues.push(`${label}: disposition ${JSON.stringify(d)} is not allowed.`);
}

// Internal checker. options.reviewedMatrix (trusted entry only) makes the exception set exact: every not-applicable or
// disclosed failure must be a listed fixture/engine/check with the listed reason, and every listed one must be present.
function checkProfile(profile, options = {}) {
  const issues = [], root = options.evidenceRoot ? path.resolve(options.evidenceRoot) : '', matrix = Array.isArray(options.reviewedMatrix) ? options.reviewedMatrix : null;
  const hostScope = options.hostScope || authoringValidationScope();
  const fail = () => ({ valid: false, issues, scope: WINDOWS_SCOPE, targetId: TARGET, identityTable: 'pending', nativeEnumeration: 'pending', exactFramebufferRgb: 'unverified', broadMugenCompatibilityClaimed: false, unverifiedPlatforms: [...PENDING_PLATFORMS], writeEnabled: false, adoptionAllowed: false });
  if (hostScope !== WINDOWS_SCOPE) issues.push('Windows-scoped acceptance cannot authorize this host. It covers Windows x64 only.');
  if (!root || !fs.existsSync(root)) issues.push('An evidence root directory is required.');
  if (!Buffer.isBuffer(options.manifestBytes)) issues.push('Validate against the exact kit manifest bytes.');
  if (issues.length) return fail();
  let manifest;
  try { manifest = JSON.parse(options.manifestBytes.toString('utf8')); createCertificationLedger(manifest, options.manifestBytes); } catch (error) { issues.push(`The kit manifest is not a supported certification manifest: ${error.message}`); return fail(); }
  const manifestHash = sha256(options.manifestBytes), fixtures = new Map(manifest.fixtures.map(item => [item.id, item]));
  const top = ['kind', 'version', 'targetId', 'backendId', 'platform', 'kitManifestSha256', 'writerProfile', 'engines', 'pendingPlatforms', 'scope', 'distinctions', 'fixtures', 'caveats', 'claims'];
  if (!closed(profile, top, 'The acceptance profile', issues)) return fail();
  if (profile.kind !== KIND || profile.version !== VERSION) issues.push('Unsupported acceptance profile schema.');
  if (profile.targetId !== TARGET || profile.backendId !== BACKEND || manifest.targetId !== TARGET || manifest.backendId !== BACKEND) issues.push(`The profile and kit must target ${TARGET} through ${BACKEND}.`);
  if (profile.platform !== WINDOWS_SCOPE) issues.push('The profile covers windows-x64 only; no other platform may be claimed.');
  if (profile.kitManifestSha256 !== manifestHash) issues.push('The profile is not bound to these exact kit-manifest bytes.');
  if (profile.writerProfile !== manifest.writerProfile) issues.push('The profile is bound to the wrong writer profile.');
  if (!Array.isArray(profile.pendingPlatforms) || [...PENDING_PLATFORMS].some(id => !profile.pendingPlatforms.includes(id)) || profile.pendingPlatforms.some(id => !PENDING_PLATFORMS.includes(id))) issues.push(`pendingPlatforms must list exactly ${PENDING_PLATFORMS.join(', ')} as pending/unverified.`);
  if (closed(profile.claims, ['broadMugenCompatibility', 'writeEnabled', 'adoptionAllowed'], 'claims', issues) && (profile.claims.broadMugenCompatibility !== false || profile.claims.writeEnabled !== false || profile.claims.adoptionAllowed !== false)) issues.push('claims must state broadMugenCompatibility, writeEnabled and adoptionAllowed as false.');
  // Engines: pins that must also appear in the original receipts' recorded builds.
  const engines = profile.engines;
  if (closed(engines, ENGINES, 'engines', issues)) for (const engine of ENGINES) if (closed(engines[engine], ['name', 'executableSha256'], `engines.${engine}`, issues) && (!text(engines[engine].name, 200) || !hex(engines[engine].executableSha256))) issues.push(`engines.${engine} needs a name and executable sha256.`);
  // Scope and distinctions.
  const scope = profile.scope;
  const supported = [], excludedIds = [];
  if (closed(scope, ['supportedFixtures', 'excludedFixtures'], 'scope', issues)) {
    for (const id of Array.isArray(scope.supportedFixtures) ? scope.supportedFixtures : []) { if (!fixtures.has(id) || supported.includes(id)) issues.push(`scope names an unknown or duplicate supported fixture ${id}.`); else supported.push(id); }
    for (const item of Array.isArray(scope.excludedFixtures) ? scope.excludedFixtures : []) if (closed(item, ['fixtureId', 'reason'], 'scope exclusion', issues)) { if (!fixtures.has(item.fixtureId) || supported.includes(item.fixtureId) || excludedIds.includes(item.fixtureId) || !text(item.reason)) issues.push(`scope exclusion ${item.fixtureId} is unknown, duplicated or lacks a reason.`); else excludedIds.push(item.fixtureId); }
    if (!supported.length) issues.push('scope needs at least one supported nonempty fixture.');
    if (supported.includes('empty')) issues.push('The empty fixture is outside the nonempty acceptance scope and must be excluded.');
    if ([...fixtures.keys()].some(id => !supported.includes(id) && !excludedIds.includes(id))) issues.push('Every certification fixture must be either supported or explicitly excluded.');
  }
  const dist = profile.distinctions;
  if (closed(dist, ['nativeEnumeration', 'exactFramebufferRgb', 'acceptedEvidence', 'physicalReadback', 'effectiveLookup'], 'distinctions', issues)) {
    if (dist.nativeEnumeration !== 'pending') issues.push('Native identityTable enumeration must be recorded as pending.');
    if (dist.exactFramebufferRgb !== 'unverified') issues.push('Exact framebuffer RGB must be recorded as unverified.');
    if (!Array.isArray(dist.acceptedEvidence) || !dist.acceptedEvidence.length || dist.acceptedEvidence.some(item => !ACCEPTED_EVIDENCE.includes(item))) issues.push(`acceptedEvidence may only contain: ${ACCEPTED_EVIDENCE.join(', ')}.`);
    for (const row of Array.isArray(dist.physicalReadback) ? dist.physicalReadback : []) if (closed(row, ['fixtureId', 'file', 'sha256', 'description'], 'physicalReadback', issues)) { if (!fixtures.has(row.fixtureId)) issues.push(`physicalReadback names unknown fixture ${row.fixtureId}.`); evidenceRefs([{ file: row.file, sha256: row.sha256, description: row.description }], `physicalReadback ${row.fixtureId}`, root, issues); }
    if (!Array.isArray(dist.physicalReadback)) issues.push('physicalReadback must be a list.');
    const lookups = Array.isArray(dist.effectiveLookup) ? dist.effectiveLookup : [];
    if (!Array.isArray(dist.effectiveLookup)) issues.push('effectiveLookup must be a list.');
    for (const row of lookups) if (closed(row, ['fixtureId', 'engine', 'scope', 'file', 'sha256', 'description'], 'effectiveLookup', issues)) {
      if (!fixtures.has(row.fixtureId) || !ENGINES.includes(row.engine)) issues.push(`effectiveLookup names an unknown fixture or engine (${row.fixtureId}/${row.engine}).`);
      if (row.fixtureId === 'repeated-identities' && row.scope !== DUPLICATE_SCOPE) issues.push(`The duplicate-first-row observation is accepted only with scope ${DUPLICATE_SCOPE}.`);
      if (!text(row.scope, 100) || /identity\s*table|enumerat/i.test(row.scope)) issues.push('An effective-lookup observation may not claim identityTable or enumeration.');
      evidenceRefs([{ file: row.file, sha256: row.sha256, description: row.description }], `effectiveLookup ${row.fixtureId}/${row.engine}`, root, issues);
    }
    if (supported.includes('repeated-identities') && !lookups.some(row => row.fixtureId === 'repeated-identities' && row.scope === DUPLICATE_SCOPE)) issues.push('The repeated-identities fixture needs its row-0 lookup and engine-log observation.');
    for (const id of supported) if (!(Array.isArray(dist.physicalReadback) ? dist.physicalReadback : []).some(row => row?.fixtureId === id)) issues.push(`Supported fixture ${id} needs hashed physical row/order readback evidence${id === 'repeated-identities' ? ' (separate from its lookup observation)' : ''}.`);
  }
  // Caveats.
  const caveats = Array.isArray(profile.caveats) ? profile.caveats : [];
  for (const item of caveats) closed(item, ['id', 'text'], 'caveat', issues);
  const have = new Set(caveats.map(item => item?.id)), need = [...BASE_CAVEATS];
  for (const id of [...supported, ...excludedIds]) if (FIXTURE_CAVEATS[id]) need.push(FIXTURE_CAVEATS[id]);
  for (const id of need) if (!have.has(id) || !text(caveats.find(item => item?.id === id)?.text)) issues.push(`The caveat ${id} must stay explicit.`);
  // Per-fixture checks against the original receipts.
  const rows = Array.isArray(profile.fixtures) ? profile.fixtures : [], seen = new Set();
  for (const row of rows) {
    if (!closed(row, ['fixtureId', 'byteHash', 'receipts', 'checks'], 'fixture row', issues)) continue;
    const fixture = fixtures.get(row.fixtureId);
    if (!fixture || seen.has(row.fixtureId) || (!supported.includes(row.fixtureId) && !excludedIds.includes(row.fixtureId))) { issues.push(`fixture row ${row.fixtureId} is unknown, duplicated or outside the scope.`); continue; }
    seen.add(row.fixtureId);
    if (row.byteHash !== fixture.byteHash) { issues.push(`fixture ${row.fixtureId} is bound to the wrong archive bytes.`); continue; }
    const excluded = excludedIds.includes(row.fixtureId);
    if (!closed(row.receipts, ENGINES, `${row.fixtureId} receipts`, issues) || !closed(row.checks, ENGINES, `${row.fixtureId} checks`, issues)) continue;
    for (const engine of ENGINES) {
      const label = `${engine}/${row.fixtureId}`;
      if (!closed(row.receipts[engine], ['file', 'sha256'], `${label} receipt`, issues)) continue;
      const original = loadReceipt(row.receipts[engine], engine, fixture, manifestHash, root, issues, label);
      if (!original) continue;
      if (!engines?.[engine]?.executableSha256 || !original.build.includes(engines[engine].executableSha256)) issues.push(`${label}: the receipt's recorded engine build does not contain the pinned executable sha256.`);
      if (!closed(row.checks[engine], REQUIRED_CHECKS, `${label} checks`, issues)) continue;
      for (const name of REQUIRED_CHECKS) validateCheck(engine, row.fixtureId, name, row.checks[engine][name], original, { issues, root, excluded, matrix });
      if (matrix && !excluded) for (const name of REQUIRED_CHECKS) {
        const entry = row.checks[engine][name], d = entry?.disposition;
        if (!['not-applicable', 'disclosed-failure', 'pending-preserved'].includes(d)) continue;
        const approved = matrix.find(item => item.engine === engine && item.fixtureId === row.fixtureId && item.check === name && item.disposition === d);
        if (!approved) issues.push(`${engine}/${row.fixtureId}/${name}: ${d} is not in the reviewed exception matrix.`);
        else if (entry.reason !== approved.reason) issues.push(`${engine}/${row.fixtureId}/${name}: the reason differs from the reviewed matrix.`);
      }
    }
  }
  for (const id of [...supported, ...excludedIds]) if (!seen.has(id)) issues.push(`fixture ${id} has no profile row.`);
  if (matrix) for (const item of matrix) {
    const row = rows.find(candidate => candidate?.fixtureId === item.fixtureId), entry = row?.checks?.[item.engine]?.[item.check];
    if (!entry || entry.disposition !== item.disposition) issues.push(`${item.engine}/${item.fixtureId}/${item.check}: the reviewed ${item.disposition} exception is missing from the profile.`);
  }
  if (issues.length) return fail();
  return { valid: true, issues, scope: WINDOWS_SCOPE, targetId: TARGET, supportedFixtures: supported, excludedFixtures: excludedIds, identityTable: 'pending', nativeEnumeration: 'pending', exactFramebufferRgb: 'unverified', broadMugenCompatibilityClaimed: false, unverifiedPlatforms: [...PENDING_PLATFORMS], writeEnabled: false, adoptionAllowed: false, status: 'windows-scoped-acceptance-evidence-complete-review-required' };
}

// Generic entry: a write-disabled SCHEMA checker over caller-supplied manifest bytes and host scope. It is NOT anchored
// to any trusted constant, so its result is never trusted; use validateTrustedWindowsScopedAcceptance for that.
function validateWindowsScopedAcceptance(profile, options = {}) {
  return { ...checkProfile(profile, { ...options, reviewedMatrix: undefined }), trusted: false };
}

// ---------------------------------------------------------------------------------------------------------------
// Trusted entry. Everything it trusts is fixed here or in the pinned derived profile: no caller input (manifest bytes,
// host scope, paths, profile) is accepted. The host comes from process.platform/process.arch only.
// ---------------------------------------------------------------------------------------------------------------
const KIT_ROOT = 'sff-v20-certification-kit-20261206/kit-r2/', EVIDENCE_ROOT = 'quickadd-short-palette-20261207-evidence/';
const FIXTURE_ORDER = Object.freeze(['empty', 'minimal', 'direct-links', 'signed-boundaries', 'reserved-group-negative', 'repeated-identities']);
const RECEIPT_DIRS = Object.freeze({ empty: 'empty', minimal: 'minimal', 'direct-links': 'direct-links', 'signed-boundaries': 'signed-boundaries', 'reserved-group-negative': 'reserved-group', 'repeated-identities': 'repeated-identities' });
const MUGEN_RESULT_NAMES = Object.freeze({ empty: 'mugen-empty-results', minimal: 'mugen-minimal-results', 'direct-links': 'mugen-direct-links-results', 'signed-boundaries': 'mugen-signed-boundaries-results', 'reserved-group-negative': 'mugen-reserved-group-results', 'repeated-identities': 'mugen-repeated-identities-results' });
const RECEIPT_HASHES = Object.freeze({
  empty: { ikemen: '5095b0d9bf5776a8228bbdc9ea049b14f4e100c35761382394ecf2e37526c870', mugen: 'ed2d57d730bfc713fca9fcfb934076b7af96dbfdd88044cfa01b9fda29bc1042' },
  minimal: { ikemen: '5728c7a640940f0bd38fb1b30686cfc7069357eafae800240b3199dea3490628', mugen: '6a06e65f1c5d7dc2fdc4a9654377bae31ba8bbd344637868081a33711f3c7486' },
  'direct-links': { ikemen: '6d053af87310e2cbbb0371fa042b14922b67388bb358c527763f7a365e0cf8cb', mugen: '318bcb8cd2295217de40b4e39fcb5fac14e23435f0131a37b0788e84a5904e2a' },
  'signed-boundaries': { ikemen: '82bc3c9a8d1ca230731dba0f9cbf26911f69333f0d6e9695ad17d1dca29d717d', mugen: '8ba90fe47d16ef2246ff6f9edd6eb8c91c36878a9254bd73548ba92fb351dc51' },
  'reserved-group-negative': { ikemen: '20e7c40ea923a9e58949c76d9a034cae099b9ae60ca8ec60fff511a505368286', mugen: 'aa48dfeccceb4db751799e3c37c792b28794317712521ca9cc33c9bdb406bb6c' },
  'repeated-identities': { ikemen: 'aa559f605cd68c400e869aa592a9746866fc8ec430a528a4fe3d75b3af42e330', mugen: '0dc33e6a802955dda8ce82934a420c7b7d2b71e3b953bd9fe848902f34382686' }
});
const receiptDir = id => `${EVIDENCE_ROOT}sff20-r2-${RECEIPT_DIRS[id]}-native-20261210/`;
const MUGEN_SAMPLE_HASHES = Object.freeze({
  'direct-links': '4b2f1606ea94cf4d618ae246a8487a8b2dcd3832d1a46efb8e6d10bcf8378eb2',
  'signed-boundaries': '6b9be533a512323947e786d7f8bc2732ea16f6f5d6bfe081cd33be1b83b3b7b7',
  'reserved-group-negative': 'dd121cdcb84453011ca073d0d6b25cfae410bf625a971d611c1efa1011f491ce',
  'repeated-identities': 'cded7997b16e593f39f1c8f507b0b515a9bef823189bfd83a847c06569d8b711'
});
const PINS = Object.freeze({
  kitManifestSha256: '450c56d86f965b600c9fbdaf8c96572bd82102d2b82c54884667b33075502041',
  engines: Object.freeze({
    ikemen: Object.freeze({ name: 'Stock IKEMEN GO v1.0.0 (2026.09.12) Windows x64, revision 81c6da71d689625e20db79586815b695da00dd6d', executableSha256: 'c869a7fb0112257a6a581fa2d66ca76a9860b5b6ec500be38f8e480f6bf79cf7' }),
    mugen: Object.freeze({ name: 'Stock Elecbyte M.U.G.E.N 1.0 ver 1.00 (2011.01.18) Windows', executableSha256: '887d00a04e94cd8df394304822b2a36f956516aa60c113576fd8ba9d3f9a06c4' })
  }),
  physicalRowReadbackSha256: '5855badc9cca67146dc0592aad32975dd23430ece47477facdded62df0dc72d5',
  ikemenDuplicateLogSha256: 'edbf603f55cc60b555243b11012c4bd316f8528e21a8cc3f6298c004cc631144',
  profileSha256: 'b132a8bbbcd9f99f679aa1ce09f4af5491acf16ef49f7d48056efedc898c53e9'
});
// The evidence this trusted entry validates ships INSIDE the package as an exact, hash-listed bundle (original receipt, kit and
// profile bytes under the same relative paths the pinned profile references). The bundle's manifest.json hash is hardcoded
// here and is never read from the bundle or from a caller; nothing outside the package is consulted.
const BUNDLE_ROOT = path.resolve(__dirname, '..', 'data', 'sff-runtime-certification', 'windows-x64-v20');
const BUNDLE_MANIFEST_SHA256 = 'df1e6e82d91b524a818f036d0374e4e531b2c0a3eb931358d84f3dc63248f037';
const PROFILE_FILE = path.join(BUNDLE_ROOT, 'windows-x64-v20-profile.json');
const TESTS_ROOT = path.join(BUNDLE_ROOT, 'evidence');

// Fails closed (appends issues, returns false) unless manifest.json has the hardcoded hash, every listed file exists with the
// listed size and sha256, the profile entry matches, and the folder holds no unlisted file.
function verifyBundle(bundleRoot, manifestSha256, issues) {
  const start = issues.length, root = path.resolve(bundleRoot);
  const manifestFile = readPinned(root, 'manifest.json', manifestSha256, MAX_JSON_BYTES);
  if (manifestFile.issue) { issues.push(`The packaged SFF 2.0 evidence bundle manifest: ${manifestFile.issue}.`); return false; }
  let manifest;
  try { manifest = JSON.parse(manifestFile.bytes.toString('utf8')); } catch { issues.push('The packaged SFF 2.0 evidence bundle manifest is not valid JSON.'); return false; }
  if (!plain(manifest) || manifest.kind !== 'ikemaker-sff-windows-x64-v20-evidence-bundle' || manifest.version !== 1 || !Array.isArray(manifest.files) || !manifest.files.length || !plain(manifest.profile)) { issues.push('The packaged SFF 2.0 evidence bundle manifest has an unsupported shape.'); return false; }
  const listed = new Set(['manifest.json']);
  for (const entry of [manifest.profile, ...manifest.files]) {
    if (!plain(entry) || typeof entry.path !== 'string' || !hex(entry.sha256) || !Number.isSafeInteger(entry.bytes) || entry.bytes < 1) { issues.push('A packaged SFF 2.0 evidence bundle entry is malformed.'); continue; }
    if (listed.has(entry.path)) { issues.push(`The packaged SFF 2.0 evidence bundle lists ${entry.path} twice.`); continue; }
    listed.add(entry.path);
    const found = readPinned(root, entry.path, entry.sha256);
    if (found.issue) issues.push(`Packaged SFF 2.0 evidence ${entry.path}: ${found.issue}.`);
    else if (found.bytes.length !== entry.bytes) issues.push(`Packaged SFF 2.0 evidence ${entry.path}: the size differs from the manifest.`);
  }
  try {
    const walk = (directory, prefix) => { for (const item of fs.readdirSync(directory, { withFileTypes: true })) { const relative = prefix ? `${prefix}/${item.name}` : item.name; if (item.isDirectory()) walk(path.join(directory, item.name), relative); else if (!listed.has(relative)) issues.push(`The packaged SFF 2.0 evidence bundle holds an unlisted file: ${relative}.`); } };
    walk(root, '');
  } catch (error) { issues.push(`The packaged SFF 2.0 evidence bundle cannot be enumerated (${error.code || 'error'}).`); }
  return issues.length === start;
}

const NO_LINK_REASON = 'The pinned kit-r2 strict-validation report shows every sprite and palette row of this fixture stores its own data (no link rows), so there is no linked data to compare.';
const NON_RENDER_REASON = 'The pinned kit-r2 manifest marks this fixture runtimeExpectation reserved-group-unaddressable: stock IKEMEN deliberately draws nothing for group 65535, so there is no drawn pixel whose transparency could be compared.';
const MUGEN_RGB_REASON = 'Recorded in the original stock MUGEN receipt notes: the exact opaque RGB comparison failed in the logged 16-bit framebuffer (maximum per-channel difference 6, no tolerance applied); position, mask and structure comparisons are separate recorded results.';
const NO_LINK_FIXTURES = Object.freeze(['minimal', 'signed-boundaries', 'reserved-group-negative', 'repeated-identities']);
const MUGEN_RGB_FIXTURES = Object.freeze(['direct-links', 'signed-boundaries', 'reserved-group-negative']);
// The exact reviewed exception matrix, derived from the actual receipts: nothing else may be not-applicable or a disclosed failure.
const REVIEWED_MATRIX = Object.freeze([
  ...NO_LINK_FIXTURES.map(fixtureId => ({ engine: 'ikemen', fixtureId, check: 'linkedData', disposition: 'not-applicable', kind: 'no-link', reason: NO_LINK_REASON })),
  { engine: 'ikemen', fixtureId: 'reserved-group-negative', check: 'transparency', disposition: 'not-applicable', kind: 'non-render', reason: NON_RENDER_REASON },
  ...NO_LINK_FIXTURES.map(fixtureId => ({ engine: 'mugen', fixtureId, check: 'linkedData', disposition: 'not-applicable', kind: 'no-link', reason: NO_LINK_REASON })),
  ...MUGEN_RGB_FIXTURES.map(fixtureId => ({ engine: 'mugen', fixtureId, check: 'renderComparison', disposition: 'disclosed-failure', kind: 'known-mugen-rgb', reason: MUGEN_RGB_REASON }))
].map(item => Object.freeze(item)));

const CAVEATS = Object.freeze([
  ['mugen-exact-rgb-differs-16bit', 'Stock MUGEN 1.0 exact opaque RGB differs from the sealed PNGs by up to 6 channel levels in its logged 16-bit framebuffer (three recorded renderComparison failures); no tolerance is applied and no cause is claimed.'],
  ['identity-table-native-enumeration-pending', 'Native identityTable enumeration is pending for every fixture and both engines. File-level physical rows are separate readback evidence; engine lookups are separate observations.'],
  ['exact-framebuffer-rgb-unverified', 'Exact framebuffer RGB is unverified for both engines (MUGEN 16-bit; IKEMEN JPEG window captures). Position, pattern and lookup evidence is scoped only.'],
  ['empty-fixture-excluded-mugen-load-failed', 'The empty fixture is excluded from the nonempty acceptance scope; its original stock MUGEN load and reopen failures remain recorded as fail.'],
  ['reserved-group-restricted-ikemen-absent-mugen-draws', 'Group 65535: stock IKEMEN deliberately does not draw it while stock MUGEN draws it. No broad MUGEN compatibility is claimed.'],
  ['duplicate-first-row-row0-lookup-and-log-only', 'repeated-identities: only the row-0 lookup result and the IKEMEN duplicate-key log line are observed; native table enumeration is not.']
].map(([id, text]) => Object.freeze({ id, text })));

const canonical = value => `${JSON.stringify(value, null, 2)}\n`;

function exceptionEvidence(approved, fixture, pins, id) {
  if (approved.kind === 'no-link') return [{ file: `${KIT_ROOT}${fixture.strictValidation.filename}`, sha256: fixture.strictValidation.byteHash, description: 'Pinned kit-r2 strict-validation report: every sprite and palette row owns its data (dataSize > 0, no link rows).' }];
  if (approved.kind === 'non-render') return [{ file: `${KIT_ROOT}certification-manifest.json`, sha256: pins.kitManifestSha256, description: 'Pinned kit-r2 manifest: reserved-group-negative carries runtimeExpectation reserved-group-unaddressable.' }];
  return [{ file: `${receiptDir(id)}mugen-engine-pixel-samples.json`, sha256: MUGEN_SAMPLE_HASHES[id], description: 'Original stock MUGEN native framebuffer pixel samples (16-bit mode) recorded with the failed exact-RGB comparison.' }];
}

// Builds the scoped profile ONLY from the original pinned receipts and the reviewed matrix. A recorded state with no reviewed
// disposition makes it throw; it never rewrites a receipt or maps an unreviewed pending/fail to complete.
function deriveProfile(context) {
  const { testsRoot, pins, matrix, manifestBytes } = context, issues = [];
  const manifest = JSON.parse(manifestBytes.toString('utf8')), fixtures = new Map(manifest.fixtures.map(item => [item.id, item]));
  const manifestHash = sha256(manifestBytes);
  const rows = FIXTURE_ORDER.map(id => {
    const fixture = fixtures.get(id);
    if (!fixture) throw new Error(`The pinned kit manifest has no fixture ${id}.`);
    const refs = { ikemen: { file: `${receiptDir(id)}ikemen-certification-results.json`, sha256: RECEIPT_HASHES[id].ikemen }, mugen: { file: `${receiptDir(id)}${MUGEN_RESULT_NAMES[id]}.json`, sha256: RECEIPT_HASHES[id].mugen } };
    const checks = { ikemen: {}, mugen: {} };
    for (const engine of ENGINES) {
      const original = loadReceipt(refs[engine], engine, fixture, manifestHash, testsRoot, issues, `${engine}/${id}`);
      if (!original) throw new Error(`Original ${engine} receipt for ${id} cannot be read: ${issues.join(' ')}`);
      for (const name of REQUIRED_CHECKS) {
        const state = original.state(name), approved = matrix.find(item => item.engine === engine && item.fixtureId === id && item.check === name);
        let entry;
        if (id === 'empty') entry = { disposition: 'recorded', recordedState: state };
        else if (name === 'identityTable') { if (state !== 'pending') throw new Error(`${engine}/${id}/identityTable is not pending in the original receipt.`); entry = { disposition: 'native-enumeration-pending', recordedState: state }; }
        else if (approved) { if (state !== (approved.disposition === 'disclosed-failure' ? 'fail' : 'pending')) throw new Error(`${engine}/${id}/${name} is ${state}; the reviewed ${approved.disposition} does not apply.`); entry = { disposition: approved.disposition, recordedState: state, reason: approved.reason, evidence: exceptionEvidence(approved, fixture, pins, id) }; }
        else if (state === 'pass') entry = { disposition: 'pass', recordedState: state };
        else throw new Error(`${engine}/${id}/${name} is ${state} in the original receipt and has no reviewed disposition.`);
        checks[engine][name] = entry;
      }
    }
    return { fixtureId: id, byteHash: fixture.byteHash, receipts: refs, checks };
  });
  const supported = FIXTURE_ORDER.filter(id => id !== 'empty');
  const physicalReadback = [];
  for (const id of supported) {
    physicalReadback.push({ fixtureId: id, file: `${KIT_ROOT}${fixtures.get(id).strictValidation.filename}`, sha256: fixtures.get(id).strictValidation.byteHash, description: 'Pinned kit-r2 strict-validation report: file-level physical sprite/palette rows in order (identity, size, axes, link, palette, decoded index and palette RGBA hashes), re-verified against the pinned fixture bytes with the product strict parser.' });
    if (id === 'repeated-identities') physicalReadback.push({ fixtureId: id, file: `${receiptDir(id)}physical-row-readback.json`, sha256: pins.physicalRowReadbackSha256, description: 'Independent sequential RAW8 file readback recorded in the native run: two physical 3,7 rows in order; engine order enumeration was not attempted.' });
  }
  return {
    kind: KIND, version: VERSION, targetId: TARGET, backendId: BACKEND, platform: WINDOWS_SCOPE, kitManifestSha256: manifestHash, writerProfile: manifest.writerProfile,
    engines: { ikemen: { ...pins.engines.ikemen }, mugen: { ...pins.engines.mugen } },
    pendingPlatforms: [...PENDING_PLATFORMS],
    scope: { supportedFixtures: supported, excludedFixtures: [{ fixtureId: 'empty', reason: 'Controlled Windows acceptance covers supported nonempty fixtures; stock MUGEN rejected the empty archive in its stage context (load and reopen recorded as fail) and that failure stays visible.' }] },
    distinctions: {
      nativeEnumeration: 'pending', exactFramebufferRgb: 'unverified', acceptedEvidence: [...ACCEPTED_EVIDENCE], physicalReadback,
      effectiveLookup: [
        { fixtureId: 'repeated-identities', engine: 'ikemen', scope: DUPLICATE_SCOPE, file: `${receiptDir('repeated-identities')}ikemen-load.stderr.txt`, sha256: pins.ikemenDuplicateLogSha256, description: 'Native IKEMEN log: Duplicate sprite key 3,7 (index 1 ignored); the first row is the effective lookup. Not a table enumeration.' },
        { fixtureId: 'repeated-identities', engine: 'mugen', scope: DUPLICATE_SCOPE, file: `${receiptDir('repeated-identities')}mugen-engine-pixel-samples.json`, sha256: MUGEN_SAMPLE_HASHES['repeated-identities'], description: 'Native stock MUGEN framebuffer regions: a 3,7 request draws the first (row 0) image. Not a table enumeration.' }
      ]
    },
    fixtures: rows,
    caveats: CAVEATS.map(item => ({ ...item })),
    claims: { broadMugenCompatibility: false, writeEnabled: false, adoptionAllowed: false }
  };
}

function createTrustedValidator(deps = {}) {
  // The default (production) entry verifies the packaged bundle against its hardcoded manifest hash. An internal test that
  // injects its own evidence root, profile or pins brings its own data, so the packaged-bundle check does not apply to it.
  const injected = ['testsRoot', 'profileFile', 'profileBytes', 'pins'].some(key => Object.prototype.hasOwnProperty.call(deps, key));
  const d = { platform: process.platform, arch: process.arch, testsRoot: TESTS_ROOT, pins: PINS, matrix: REVIEWED_MATRIX, profileBytes: null, profileFile: PROFILE_FILE, enforceProfilePin: true, bundle: injected ? null : { root: BUNDLE_ROOT, manifestSha256: BUNDLE_MANIFEST_SHA256 }, ...deps };
  return function validateTrusted() {
    const issues = [];
    const base = extra => ({ trusted: true, valid: false, issues, pins: { kitManifestSha256: d.pins.kitManifestSha256, profileSha256: d.pins.profileSha256 }, scope: WINDOWS_SCOPE, targetId: TARGET, identityTable: 'pending', nativeEnumeration: 'pending', exactFramebufferRgb: 'unverified', broadMugenCompatibilityClaimed: false, unverifiedPlatforms: [...PENDING_PLATFORMS], writeEnabled: false, adoptionAllowed: false, ...extra });
    const hostScope = d.platform === 'win32' && d.arch === 'x64' ? WINDOWS_SCOPE : 'unsupported-host';
    if (hostScope !== WINDOWS_SCOPE) { issues.push('Windows-scoped acceptance runs on a Windows x64 host only; this host is not.'); return base(); }
    if (d.bundle && !verifyBundle(d.bundle.root, d.bundle.manifestSha256, issues)) return base();
    const root = path.resolve(d.testsRoot);
    const manifestFile = readPinned(root, `${KIT_ROOT}certification-manifest.json`, d.pins.kitManifestSha256, MAX_JSON_BYTES);
    if (manifestFile.issue) { issues.push(`The pinned kit-r2 manifest: ${manifestFile.issue}.`); return base(); }
    let profileBytes = d.profileBytes;
    if (!profileBytes) { try { profileBytes = fs.readFileSync(d.profileFile); } catch (error) { issues.push(`The derived profile is unreadable (${error.code || 'error'}).`); return base(); } }
    if (d.enforceProfilePin) {
      if (sha256(profileBytes) !== d.pins.profileSha256) { issues.push('The derived profile bytes do not match the pinned profile sha256.'); return base(); }
      try { if (profileBytes.toString('utf8') !== canonical(deriveProfile({ testsRoot: root, pins: d.pins, matrix: d.matrix, manifestBytes: manifestFile.bytes }))) issues.push('The pinned profile is not the deterministic derivation of the original receipts and the reviewed matrix.'); } catch (error) { issues.push(`The profile cannot be derived from the original receipts: ${error.message}`); }
      if (issues.length) return base();
    }
    let profile;
    try { profile = JSON.parse(profileBytes.toString('utf8')); } catch { issues.push('The derived profile is not valid JSON.'); return base(); }
    // Pins that the profile itself may not choose.
    for (const engine of ENGINES) if (profile?.engines?.[engine]?.executableSha256 !== d.pins.engines[engine].executableSha256 || profile?.engines?.[engine]?.name !== d.pins.engines[engine].name) issues.push(`The profile's ${engine} engine pin differs from the trusted pin.`);
    for (const id of FIXTURE_ORDER) {
      const row = Array.isArray(profile?.fixtures) ? profile.fixtures.find(item => item?.fixtureId === id) : null;
      for (const engine of ENGINES) {
        const ref = row?.receipts?.[engine], file = engine === 'ikemen' ? `${receiptDir(id)}ikemen-certification-results.json` : `${receiptDir(id)}${MUGEN_RESULT_NAMES[id]}.json`;
        if (!ref || ref.file !== file || ref.sha256 !== RECEIPT_HASHES[id][engine]) issues.push(`${engine}/${id}: the profile receipt reference differs from the trusted original-receipt pin.`);
      }
    }
    // Independent physical readback: re-parse each pinned kit archive with the product strict parser and compare every row with the pinned report.
    const manifest = JSON.parse(manifestFile.bytes.toString('utf8')), fixtures = new Map(manifest.fixtures.map(item => [item.id, item]));
    const { assertSffV20Raw8 } = require('./sff_v20_strict_validator');
    const reports = new Map();
    for (const id of FIXTURE_ORDER) {
      const fixture = fixtures.get(id);
      const archive = readPinned(root, `${KIT_ROOT}${fixture?.filename}`, fixture?.byteHash), report = readPinned(root, `${KIT_ROOT}${fixture?.strictValidation?.filename}`, fixture?.strictValidation?.byteHash, MAX_JSON_BYTES);
      if (archive.issue || report.issue) { issues.push(`${id}: the pinned kit archive or strict-validation report: ${archive.issue || report.issue}.`); continue; }
      try {
        const pinned = JSON.parse(report.bytes.toString('utf8')), live = assertSffV20Raw8(archive.bytes, null, { compatibilityProfile: 'canonical' });
        reports.set(id, pinned);
        const keys = ['index', 'group', 'number', 'width', 'height', 'axisX', 'axisY', 'link', 'dataSize', 'paletteIndex'], pkeys = ['index', 'group', 'number', 'colors', 'link', 'dataSize', 'rgbaHash'];
        const sameSprites = pinned.sprites.length === live.sprites.length && pinned.sprites.every((row, at) => keys.every(key => row[key] === live.sprites[at][key]) && row.decodedIndexHash === (live.sprites[at].decodedIndexHash ?? live.sprites[at].resolvedDecodedIndexHash));
        const samePalettes = pinned.palettes.length === live.palettes.length && pinned.palettes.every((row, at) => pkeys.every(key => row[key] === live.palettes[at][key]));
        if (!sameSprites || !samePalettes) issues.push(`${id}: the pinned strict-validation rows differ from a fresh parse of the pinned archive bytes.`);
      } catch (error) { issues.push(`${id}: the pinned archive cannot be parsed by the strict validator (${error.message}).`); }
    }
    const readback = readPinned(root, `${receiptDir('repeated-identities')}physical-row-readback.json`, d.pins.physicalRowReadbackSha256, MAX_JSON_BYTES);
    if (readback.issue) issues.push(`repeated-identities physical readback: ${readback.issue}.`);
    else {
      try {
        const native = JSON.parse(readback.bytes.toString('utf8')), pinned = reports.get('repeated-identities');
        const same = pinned && native.archiveSha256 === fixtures.get('repeated-identities').byteHash && native.rows.length === pinned.sprites.length && native.rows.every((row, at) => row.physicalIndex === pinned.sprites[at].index && row.identity[0] === pinned.sprites[at].group && row.identity[1] === pinned.sprites[at].number && row.dimensions[0] === pinned.sprites[at].width && row.dimensions[1] === pinned.sprites[at].height && row.axes[0] === pinned.sprites[at].axisX && row.axes[1] === pinned.sprites[at].axisY && row.decodedIndexSha256 === pinned.sprites[at].decodedIndexHash);
        if (!same) issues.push('repeated-identities: the native physical row readback differs from the pinned strict-validation rows.');
      } catch { issues.push('repeated-identities: the native physical row readback is malformed.'); }
    }
    // The reviewed exceptions must be true of the pinned data, not merely listed.
    for (const item of d.matrix) {
      if (item.kind === 'no-link') { const report = reports.get(item.fixtureId); if (!report || report.sprites.some(row => !(row.dataSize > 0)) || report.palettes.some(row => !(row.dataSize > 0))) issues.push(`${item.engine}/${item.fixtureId}/${item.check}: the no-link exception is false for the pinned strict-validation report.`); }
      else if (item.kind === 'non-render') { if (fixtures.get(item.fixtureId)?.runtimeExpectation !== 'reserved-group-unaddressable') issues.push(`${item.engine}/${item.fixtureId}/${item.check}: the pinned manifest does not mark this fixture reserved-group-unaddressable.`); }
      else if (item.kind === 'known-mugen-rgb') {
        const receipt = readPinned(root, `${receiptDir(item.fixtureId)}${MUGEN_RESULT_NAMES[item.fixtureId]}.json`, RECEIPT_HASHES[item.fixtureId].mugen, MAX_JSON_BYTES);
        let notes = '';
        try { notes = String(JSON.parse(receipt.bytes ? receipt.bytes.toString('utf8') : '{}').notes || ''); } catch { notes = ''; }
        if (!/16-bit/i.test(notes) || !/RGB/.test(notes)) issues.push(`${item.engine}/${item.fixtureId}/${item.check}: the original MUGEN receipt notes do not document the 16-bit exact-RGB behavior.`);
      }
    }
    const result = checkProfile(profile, { evidenceRoot: root, manifestBytes: manifestFile.bytes, hostScope, reviewedMatrix: d.matrix });
    issues.push(...result.issues);
    return { ...result, ...base(), valid: issues.length === 0, issues, supportedFixtures: result.supportedFixtures, excludedFixtures: result.excludedFixtures, status: issues.length === 0 ? 'trusted-windows-scoped-acceptance-evidence-complete-review-required' : 'trusted-windows-scoped-acceptance-failed' };
  };
}
// Public trusted entry: takes no inputs; anything passed is ignored.
function validateTrustedWindowsScopedAcceptance() { return createTrustedValidator()(); }

module.exports = { KIND, VERSION, PENDING_PLATFORMS, ACCEPTED_EVIDENCE, NOT_APPLICABLE_CHECKS, DUPLICATE_SCOPE, REVIEWED_MATRIX, validateWindowsScopedAcceptance, validateTrustedWindowsScopedAcceptance, internalForTests: Object.freeze({ createTrustedValidator, deriveProfile, checkProfile, verifyBundle, BUNDLE_ROOT, BUNDLE_MANIFEST_SHA256, PINS, TESTS_ROOT, PROFILE_FILE, canonical, receiptDir, KIT_ROOT, FIXTURE_ORDER }) };
