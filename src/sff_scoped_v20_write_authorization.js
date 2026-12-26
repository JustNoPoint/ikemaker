'use strict';

// Scoped, in-memory authorization for the controlled Windows SFF 2.0 DISPOSABLE write phase.
//
// This is not a general write gate. Nothing here is reachable from a UI message, command, environment variable, setting or
// file: an authorization exists only after code calls armScopedV20Write() inside this process. Each one is
//   - finite (expires within 15 minutes) and single use (consumed at commit, success or failure),
//   - bound to this process, to the fresh result of the trusted Windows x64 acceptance entry (kit manifest and profile hashes),
//     to one approved disposable root that must lie inside the real OS temp folder, to the exact existing nonempty SFF 2.0 target
//     bytes, and to a hash of the reviewed plan (target fingerprint, settings, sources and their hashes, reviewed rows),
//   - limited to existing targets here; the separate Create New kind below grants one absent, pinned output file in the same disposable root.
// Native identityTable enumeration stays pending and exact framebuffer RGB stays unverified; this module grants only the right to
// run the existing reviewed Quick Add write once on an approved disposable copy.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { hashCanonical } = require('./sff_capability_report');

const MIN_TTL_MS = 1000, MAX_TTL_MS = 15 * 60 * 1000, DEFAULT_TTL_MS = 10 * 60 * 1000, MAX_TARGETS = 2;
// The sealed kit-r2 empty archive: its original stock MUGEN load/reopen failure is preserved and it is never written.
const KIT_EMPTY_ARCHIVE_SHA256 = '18c863605a6f2ecee9c77179d92424caf0f09b08e5e937b0e37c64d682ff7456';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const registry = new Map();

function key(value) { const resolved = path.resolve(String(value || '')); return process.platform === 'win32' ? resolved.toLowerCase() : resolved; }
function same(a, b) { return key(a) === key(b); }
function inside(parent, child) { const relative = path.relative(key(parent), key(child)); return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative); }
function fail(message) { throw Error(`Scoped SFF 2.0 write authorization: ${message}`); }
function assertHost() { if (process.platform !== 'win32' || process.arch !== 'x64') fail('the controlled SFF 2.0 phase runs on Windows x64 only.'); }
function purge() { const now = Date.now(); for (const [name, record] of registry) if (record.state !== 'armed' || now >= record.expiresAt) registry.delete(name); }

// Fresh result of the trusted entry; the caller supplies nothing.
function trustedNow() {
  const result = require('./sff_windows_scoped_acceptance').validateTrustedWindowsScopedAcceptance();
  if (!result.valid || result.trusted !== true || result.writeEnabled !== false || result.identityTable !== 'pending') fail(`the trusted Windows scoped acceptance is not valid (${(result.issues || []).slice(0, 2).join(' ') || 'no detail'}).`);
  return Object.freeze({ kitManifestSha256: result.pins.kitManifestSha256, profileSha256: result.pins.profileSha256 });
}

function realDirectory(directory) {
  const resolved = path.resolve(String(directory || ''));
  if (!path.isAbsolute(String(directory || ''))) fail('the approved disposable root must be an absolute path.');
  const linked = fs.lstatSync(resolved);
  if (!linked.isDirectory() || linked.isSymbolicLink() || !same(fs.realpathSync.native(resolved), resolved)) fail('the approved disposable root must be a real directory without links.');
  const tmp = fs.realpathSync.native(os.tmpdir());
  if (!inside(tmp, resolved)) fail('the approved disposable root must lie inside the OS temporary folder; real asset locations are never accepted.');
  return resolved;
}

// A direct regular file: not a link, one hard link only, real path equal to the requested path, inside the approved root.
function directFile(root, filename) {
  const name = path.resolve(String(filename || ''));
  if (!path.isAbsolute(String(filename || '')) || !inside(root, name)) fail('the target is outside the approved disposable root.');
  const before = fs.lstatSync(name, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || !same(fs.realpathSync.native(name), name)) fail('the target is not a direct regular file without links or hard-link aliases.');
  let at = path.dirname(name);
  while (inside(root, at)) { const linked = fs.lstatSync(at); if (linked.isSymbolicLink() || !same(fs.realpathSync.native(at), at)) fail('a folder between the root and the target is a link.'); at = path.dirname(at); }
  const bytes = fs.readFileSync(name), after = fs.lstatSync(name, { bigint: true });
  if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || BigInt(bytes.length) !== after.size) fail('the target changed while it was read.');
  return { path: name, bytes, byteHash: sha(bytes) };
}

// Only a nonempty SFF 2.0 archive may be written; the sealed empty kit archive and any archive without sprites are refused.
function assertNonemptyV20(file) {
  if (file.byteHash === KIT_EMPTY_ARCHIVE_SHA256) fail('the empty kit fixture is outside the nonempty disposable phase and is never written.');
  const { parseSffBuffer } = require('./sff_reader'), { classifySffVersion } = require('./sff_version_profile');
  let archive;
  try { archive = parseSffBuffer(file.bytes, file.path); } catch (error) { fail(`the target is not a readable SFF (${error.message}).`); }
  if (classifySffVersion(archive).version !== '2.0') fail('the target is not an SFF 2.0 archive.');
  if (!archive.sprites.length) fail('an SFF 2.0 archive without sprites is outside the nonempty disposable phase.');
}

// Hash of the reviewed plan the displayed review stands for: target fingerprint, settings, destination, sources (path and bytes) and reviewed rows.
function reviewedPlanHash({ draft, ready }) {
  if (!draft?.target?.path || !Array.isArray(draft.sources) || !draft.sources.length || !Array.isArray(ready) || !ready.length) fail('a reviewed plan with a target, sources and reviewed rows is required.');
  return hashCanonical({
    schema: 'ikemaker.scoped-v20-reviewed-plan', version: 1,
    target: { path: key(draft.target.path), expectedFingerprint: String(draft.target.expectedFingerprint || '').toLowerCase() },
    configuration: draft.configuration,
    sources: draft.sources.map(source => ({ id: source.id ?? null, path: key(source.path), byteHash: String(source.byteHash || '').toLowerCase(), provenance: source.provenance ?? null })),
    ready: ready.map(row => ({ identity: row.identity, sourceId: row.sourceId ?? null, axisX: row.axisX ?? null, axisY: row.axisY ?? null, paletteId: row.paletteId ?? null, paletteChoice: row.paletteChoice ?? null }))
  });
}

// The only way to create an authorization. spec: { approvedRoot, targets: [{ path, planHash }], ttlMs? }.
function armScopedV20Write(spec = {}) {
  assertHost();
  purge();
  const trusted = trustedNow(), root = realDirectory(spec.approvedRoot);
  const ttl = spec.ttlMs === undefined ? DEFAULT_TTL_MS : spec.ttlMs;
  if (!Number.isInteger(ttl) || ttl < MIN_TTL_MS || ttl > MAX_TTL_MS) fail(`the authorization must expire within ${MAX_TTL_MS / 60000} minutes.`);
  const targets = Array.isArray(spec.targets) ? spec.targets : [];
  if (!targets.length || targets.length > MAX_TARGETS) fail(`one to ${MAX_TARGETS} exact existing targets are required.`);
  const seen = new Set(), records = [];
  for (const item of targets) {
    if (!item || !/^[a-f0-9]{64}$/.test(String(item.planHash || ''))) fail('every target needs the hash of its reviewed plan.');
    const file = directFile(root, item.path);
    assertNonemptyV20(file);
    if (seen.has(key(file.path))) fail('a target was listed twice.');
    seen.add(key(file.path));
    if (registry.has(key(file.path))) fail('an authorization for this target is already armed.');
    records.push(Object.freeze({ id: crypto.randomBytes(8).toString('hex'), key: key(file.path), path: file.path, root, targetHash: file.byteHash, planHash: item.planHash, trusted, pid: process.pid, expiresAt: Date.now() + ttl, state: 'armed' }));
  }
  for (const record of records) registry.set(record.key, record);
  return Object.freeze({
    armed: records.map(record => record.path), expiresAt: Math.min(...records.map(record => record.expiresAt)), trusted,
    authorizationHash: hashCanonical(records.map(({ id, path: file, targetHash, planHash, expiresAt }) => ({ id, file, targetHash, planHash, expiresAt }))),
    revoke() {
      for (const record of records) {
        if (registry.get(record.key) === record) registry.delete(record.key);
      }
    }
  });
}

// Side-effect-free availability for the exact target only; it carries no authority.
function isArmedFor(targetPath) {
  if (!targetPath) return false;
  purge();
  const record = registry.get(key(targetPath));
  return Boolean(record && record.state === 'armed' && record.pid === process.pid && Date.now() < record.expiresAt && process.platform === 'win32' && process.arch === 'x64');
}

// Called by the existing commit entry inside the target lease. Re-verifies everything fresh, then consumes the authorization.
function consumeScopedV20Write({ targetPath, draft, ready } = {}) {
  assertHost();
  const record = registry.get(key(targetPath));
  if (!record) fail('no scoped authorization exists for this target; the ordinary SFF 2.0 write stays closed.');
  registry.delete(record.key); // single use from this point, whatever happens next
  if (record.state !== 'armed' || record.pid !== process.pid) fail('the authorization does not belong to this host process.');
  if (Date.now() >= record.expiresAt) fail('the authorization expired; review and authorize again.');
  const trusted = trustedNow();
  if (trusted.kitManifestSha256 !== record.trusted.kitManifestSha256 || trusted.profileSha256 !== record.trusted.profileSha256) fail('the trusted profile or kit evidence changed after authorization.');
  const root = realDirectory(record.root);
  if (!same(root, record.root)) fail('the approved disposable root changed.');
  const file = directFile(root, record.path);
  assertNonemptyV20(file);
  if (file.byteHash !== record.targetHash || file.byteHash !== String(draft?.target?.expectedFingerprint || '').toLowerCase()) fail('the target changed after authorization or review.');
  if (!same(draft?.target?.path, record.path)) fail('the reviewed target path differs from the authorized path.');
  if (reviewedPlanHash({ draft, ready }) !== record.planHash) fail('the reviewed plan, sources, settings or destination changed after authorization.');
  return Object.freeze({ authorizationHash: hashCanonical({ id: record.id, path: record.path, targetHash: record.targetHash, planHash: record.planHash, trusted: record.trusted }), trusted: record.trusted, targetHash: record.targetHash });
}

// ---- Create New kind: ONE absent output file, never an existing target ---------------------------------------------------
// A second, separate registry. It is bound to the exact absent output path (a .sff file directly inside the approved real
// disposable root), the identity of that root, the hash of the reviewed new-destination plan (path, version, settings,
// sources, rows) and the pinned deterministic output hash. It is consumed immediately before the exclusive create.
const newRegistry = new Map();
const NEW_PLAN_SCHEMA = 'ikemaker.scoped-v20-new-reviewed-plan';
function purgeNew() { const now = Date.now(); for (const [name, record] of newRegistry) if (record.state !== 'armed' || now >= record.expiresAt) newRegistry.delete(name); }
function directoryIdentity(directory) { const stat = fs.lstatSync(directory, { bigint: true }); return `${stat.dev}:${stat.ino}`; }

// The output must be a new .sff directly in the approved root and must not exist in any form (file, directory or link).
function assertAbsentDirectOutput(root, filename) {
  const name = path.resolve(String(filename || ''));
  if (!path.isAbsolute(String(filename || '')) || !/\.sff$/i.test(name) || !same(path.dirname(name), root)) fail('the new output must be a .sff file directly inside the approved disposable root.');
  let present = true;
  try { fs.lstatSync(name); } catch (error) { if (error && error.code === 'ENOENT') present = false; else throw error; }
  if (present) fail('the new output already exists; Create New never replaces a file.');
  return name;
}

// Hash of the displayed new-destination review: the destination path and version, settings, original source bytes and rows.
function reviewedNewPlanHash(output) {
  if (!output || output.kind !== 'new' || output.version !== '2.0' || !output.path || !output.draft || output.draft.target || !Array.isArray(output.draft.sources) || !output.draft.sources.length || !Array.isArray(output.sprites) || !output.sprites.length) fail('a reviewed new SFF 2.0 destination with sources and nonempty reviewed rows is required.');
  return hashCanonical({
    schema: NEW_PLAN_SCHEMA, version: 1,
    destination: { path: key(output.path), version: '2.0' }, proposalHash: String(output.proposalHash || ''),
    configuration: output.draft.configuration,
    sources: output.draft.sources.map(source => ({ path: key(source.path), byteHash: String(source.byteHash || '').toLowerCase(), provenance: source.provenance ?? null })),
    rows: output.sprites.map(row => ({ id: row.id, axisX: row.axisX ?? null, axisY: row.axisY ?? null, paletteId: row.paletteId ?? null }))
  });
}

// The only way to create a Create New authorization. spec: { approvedRoot, outputPath, planHash, expectedOutputHash, ttlMs? }.
function armScopedV20NewWrite(spec = {}) {
  assertHost();
  purgeNew();
  const trusted = trustedNow(), root = realDirectory(spec.approvedRoot);
  const ttl = spec.ttlMs === undefined ? DEFAULT_TTL_MS : spec.ttlMs;
  if (!Number.isInteger(ttl) || ttl < MIN_TTL_MS || ttl > MAX_TTL_MS) fail(`the authorization must expire within ${MAX_TTL_MS / 60000} minutes.`);
  if (!/^[a-f0-9]{64}$/.test(String(spec.planHash || '')) || !/^[a-f0-9]{64}$/.test(String(spec.expectedOutputHash || ''))) fail('the reviewed plan hash and the pinned expected output hash are required.');
  if (String(spec.expectedOutputHash) === KIT_EMPTY_ARCHIVE_SHA256) fail('the empty kit fixture is outside the nonempty disposable phase and is never written.');
  const output = assertAbsentDirectOutput(root, spec.outputPath);
  if (newRegistry.has(key(output))) fail('an authorization for this new output is already armed.');
  const record = Object.freeze({ id: crypto.randomBytes(8).toString('hex'), key: key(output), path: output, root, rootIdentity: directoryIdentity(root), planHash: spec.planHash, outputHash: spec.expectedOutputHash, trusted, pid: process.pid, expiresAt: Date.now() + ttl, state: 'armed' });
  newRegistry.set(record.key, record);
  return Object.freeze({
    armed: [record.path], expiresAt: record.expiresAt, trusted,
    authorizationHash: hashCanonical({ id: record.id, file: record.path, planHash: record.planHash, outputHash: record.outputHash, expiresAt: record.expiresAt }),
    revoke() { if (newRegistry.get(record.key) === record) newRegistry.delete(record.key); }
  });
}

// Side-effect-free availability for the exact output only; it carries no authority.
function isArmedForNew(outputPath) {
  if (!outputPath) return false;
  purgeNew();
  const record = newRegistry.get(key(outputPath));
  return Boolean(record && record.state === 'armed' && record.pid === process.pid && Date.now() < record.expiresAt && process.platform === 'win32' && process.arch === 'x64');
}

// Called by the existing Create New writer immediately before the exclusive create. The grant is removed first, so a failed
// check or a failed create can never leave a reusable authorization.
function consumeScopedV20NewCreate({ outputPath, output, candidateHash } = {}) {
  assertHost();
  const record = newRegistry.get(key(outputPath));
  if (!record) fail('no scoped authorization exists for this new output; Create New SFF 2.0 stays closed.');
  newRegistry.delete(record.key);
  if (record.state !== 'armed' || record.pid !== process.pid) fail('the authorization does not belong to this host process.');
  if (Date.now() >= record.expiresAt) fail('the authorization expired; review and authorize again.');
  const trusted = trustedNow();
  if (trusted.kitManifestSha256 !== record.trusted.kitManifestSha256 || trusted.profileSha256 !== record.trusted.profileSha256) fail('the trusted profile or kit evidence changed after authorization.');
  const root = realDirectory(record.root);
  if (!same(root, record.root) || directoryIdentity(root) !== record.rootIdentity) fail('the approved disposable root changed.');
  if (!same(outputPath, record.path)) fail('the reviewed output path differs from the authorized path.');
  assertAbsentDirectOutput(root, record.path);
  if (reviewedNewPlanHash(output) !== record.planHash) fail('the reviewed destination, version, sources, settings or rows changed after authorization.');
  if (String(candidateHash || '') === KIT_EMPTY_ARCHIVE_SHA256) fail('the empty kit fixture is outside the nonempty disposable phase and is never written.');
  if (String(candidateHash || '') !== record.outputHash) fail('the deterministic candidate differs from the pinned expected output.');
  return Object.freeze({ authorizationHash: hashCanonical({ id: record.id, file: record.path, planHash: record.planHash, outputHash: record.outputHash, trusted: record.trusted }), trusted: record.trusted, outputHash: record.outputHash });
}

function revokeAll() { registry.clear(); newRegistry.clear(); }

module.exports = { armScopedV20Write, isArmedFor, consumeScopedV20Write, reviewedPlanHash, armScopedV20NewWrite, isArmedForNew, consumeScopedV20NewCreate, reviewedNewPlanHash, revokeAll, LIMITS: Object.freeze({ MIN_TTL_MS, MAX_TTL_MS, DEFAULT_TTL_MS, MAX_TARGETS }), KIT_EMPTY_ARCHIVE_SHA256 };
