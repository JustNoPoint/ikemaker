'use strict';

// Normal user-reviewed authority for the private Windows x64 raw8 SFF 2.0 candidate route (existing-target append and Create New).
//
// UI availability is advice; AUTHORITY is an opaque in-process action created only by host code that handles the user's explicit,
// currently reviewed Write click. Nothing a webview, command, setting, environment variable or file supplies can create or carry one:
// actions live in a module-private WeakMap and the host passes the object itself, never data.
// An action is bound to this process and Windows x64, a fresh trusted-bundle validation, the live owner, the exact destination (an existing
// direct regular file with its identity and bytes, or one absent .sff with its real parent directory identity), and an independently
// recomputed reviewed plan hash (sources, settings, destination, palette choice, rows). It is consumed only after the writer has finished
// every assessment and immediately before the first filesystem mutation; any refusal revokes it. It expires within 15 minutes and is
// never persisted. It does not enable writeEnabled/adoptionAllowed, any other platform, SFF 2.1 or any generic certificate.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { hashCanonical } = require('./sff_capability_report');
const scoped = require('./sff_scoped_v20_write_authorization');

const MAX_TTL_MS = scoped.LIMITS.MAX_TTL_MS;
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const actions = new WeakMap(), transactions = new WeakMap();

function fail(message) { throw Error(`SFF 2.0 reviewed Write: ${message}`); }
function key(value) { const resolved = path.resolve(String(value || '')); return process.platform === 'win32' ? resolved.toLowerCase() : resolved; }
function same(a, b) { return key(a) === key(b); }
function assertHost() { if (process.platform !== 'win32' || process.arch !== 'x64') fail('SFF 2.0 writes are supported on Windows x64 only.'); }

// The bundled runtime evidence is revalidated by this module every time; the caller supplies no trust.
function trustedNow() {
  const result = require('./sff_windows_scoped_acceptance').validateTrustedWindowsScopedAcceptance();
  if (!result.valid || result.trusted !== true || result.writeEnabled !== false || result.identityTable !== 'pending') fail(`the bundled Windows x64 runtime evidence is not valid (${(result.issues || []).slice(0, 2).join(' ') || 'no detail'}).`);
  return Object.freeze({ kitManifestSha256: result.pins.kitManifestSha256, profileSha256: result.pins.profileSha256 });
}

// A real directory: not a link, and the real path equals the requested path (so no folder above it is a junction or link either).
function parentFacts(directory) {
  const resolved = path.resolve(String(directory || ''));
  if (!path.isAbsolute(String(directory || ''))) fail('the destination folder must be an absolute path.');
  let stat;
  try { stat = fs.lstatSync(resolved, { bigint: true }); } catch (error) { fail(`the destination folder does not exist (${error.code || error.message}).`); }
  if (!stat.isDirectory() || stat.isSymbolicLink() || !same(fs.realpathSync.native(resolved), resolved)) fail('the destination folder is a link or alias; choose a real folder.');
  return Object.freeze({ path: resolved, identity: `${stat.dev}:${stat.ino}` });
}
// An existing target: a direct regular file with one hard link, whose real path equals the requested path, read stably.
function directTarget(filename) {
  const name = path.resolve(String(filename || ''));
  if (!path.isAbsolute(String(filename || ''))) fail('the target must be an absolute path.');
  let before;
  try { before = fs.lstatSync(name, { bigint: true }); } catch (error) { fail(`the target does not exist (${error.code || error.message}).`); }
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || !same(fs.realpathSync.native(name), name)) fail('the target is not a direct regular file without links or hard-link aliases.');
  const bytes = fs.readFileSync(name), after = fs.lstatSync(name, { bigint: true });
  if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeNs !== after.mtimeNs || BigInt(bytes.length) !== after.size) fail('the target changed while it was read.');
  return { path: name, bytes, byteHash: sha(bytes), identity: `${after.dev}:${after.ino}`, size: bytes.length, parent: parentFacts(path.dirname(name)) };
}
// A new output: one absent .sff (not even a broken link) in a real folder.
function absentOutput(filename) {
  const name = path.resolve(String(filename || ''));
  if (!path.isAbsolute(String(filename || '')) || !/\.sff$/i.test(name)) fail('choose an absolute .sff destination.');
  let present = true;
  try { fs.lstatSync(name); } catch (error) { if (error && error.code === 'ENOENT') present = false; else throw error; }
  if (present) fail('the new output already exists; Create New never replaces a file.');
  return { path: name, parent: parentFacts(path.dirname(name)) };
}

// Side-effect-free advice for the UI. It mints nothing and no writer treats it as permission.
function userWriteAvailability({ kind, path: filename } = {}) {
  try {
    assertHost(); trustedNow();
    if (kind === 'append') {
      const file = directTarget(filename), assessment = require('./sff_v20_raw8_eligibility').assessTarget(file.bytes);
      if (!assessment.eligible) return { enabled: false, reason: `This SFF 2.0 archive is not a supported raw8 append target: ${assessment.reasons.join(' ')}` };
    } else if (kind === 'new') absentOutput(filename);
    else return { enabled: false, reason: 'Unknown SFF 2.0 write kind.' };
    return { enabled: true, reason: '' };
  } catch (error) { return { enabled: false, reason: String(error.message || error).replace(/^SFF 2\.0 reviewed Write: /, '') }; }
}

function ownerOk(owner) { return Boolean(owner) && typeof owner.isCurrent === 'function' && owner.isCurrent() === true; }

// One displayed review transaction: the host lists exactly the destinations it displayed and allowed to write; each may get one action.
function beginTransaction({ owner, approved } = {}) {
  if (!owner || typeof owner.isCurrent !== 'function') fail('the transaction needs its live owner.');
  const map = new Map();
  for (const item of Array.isArray(approved) ? approved : []) {
    if (!item || !['append', 'new'].includes(item.kind) || !item.path) fail('a reviewed destination has no exact kind and path.');
    if (map.has(key(item.path))) fail('a reviewed destination was listed twice.');
    map.set(key(item.path), { kind: item.kind, used: false });
  }
  if (!map.size) fail('no reviewed destination is approved for writing.');
  const transaction = Object.freeze({ kind: 'ikemaker-sff20-review-transaction' });
  transactions.set(transaction, { owner, approved: map });
  return transaction;
}

// The reviewed append plan: the dev plan hash (sources, settings, destination, rows) PLUS the reviewed Base and Store palette choices, which live outside it (draft.addedSpritePaletteId / storedSpritePaletteId).
function appendPlanHash(draft, ready) { return hashCanonical({ plan: scoped.reviewedPlanHash({ draft, ready }), palette: { added: String(draft?.addedSpritePaletteId || ''), stored: String(draft?.storedSpritePaletteId || '') } }); }

// The click: bind the exact destination and an independently recomputed plan (computed here from the draft and rows, never accepted as a hash).
function beginUserWrite({ kind, owner, draft, ready, output, transaction } = {}) {
  assertHost();
  if (!ownerOk(owner)) fail('the Quick Add owner is not current.');
  const trusted = trustedNow();
  let destination, planHash, targetSeal = null;
  if (kind === 'append') {
    if (!draft?.target?.path) fail('the reviewed draft has no target.');
    const file = directTarget(draft.target.path), assessment = require('./sff_v20_raw8_eligibility').assessTarget(file.bytes);
    if (!assessment.eligible) fail(`the target is not a supported raw8 append target: ${assessment.reasons.join(' ')}`);
    if (file.byteHash !== String(draft.target.expectedFingerprint || '').toLowerCase()) fail('the target changed after it was reviewed.');
    planHash = appendPlanHash(draft, ready);
    destination = { path: file.path, parent: file.parent }; targetSeal = { identity: file.identity, byteHash: file.byteHash, size: file.size };
  } else if (kind === 'new') {
    if (!output?.path) fail('the reviewed output has no destination.');
    const absent = absentOutput(output.path);
    planHash = scoped.reviewedNewPlanHash(output);
    destination = { path: absent.path, parent: absent.parent };
  } else fail('unknown write kind.');
  if (transaction !== undefined) {
    const record = transactions.get(transaction);
    if (!record || record.owner !== owner) fail('the review transaction does not belong to this owner.');
    const entry = record.approved.get(key(destination.path));
    if (!entry || entry.kind !== kind) fail('this destination was not part of the displayed review; no authority is created for it.');
    if (entry.used) fail('an action already exists for this destination in this review.');
    entry.used = true;
  }
  const action = Object.freeze({ kind: 'ikemaker-sff20-user-write-action', id: crypto.randomBytes(8).toString('hex') });
  actions.set(action, { id: action.id, kind, key: key(destination.path), path: destination.path, parent: destination.parent, owner, planHash, trusted, targetSeal, expiresAt: Date.now() + MAX_TTL_MS, state: 'pending', pid: process.pid });
  return action;
}

function liveRecord(action, kind, filename) {
  const record = actions.get(action);
  if (!record) fail('this is not a reviewed Write action.');
  if (record.state !== 'pending') fail(`this reviewed Write action was already ${record.state}; review and click Write again.`);
  if (record.kind !== kind || !same(record.path, filename)) fail('the reviewed Write action belongs to a different destination.');
  if (record.pid !== process.pid) fail('the reviewed Write action does not belong to this host process.');
  if (Date.now() >= record.expiresAt) { record.state = 'revoked'; fail('the reviewed Write action expired; review and click Write again.'); }
  if (!ownerOk(record.owner)) { record.state = 'revoked'; fail('the Quick Add owner closed or changed; review and click Write again.'); }
  return record;
}
// Non-consuming early check used by the writers before they do any work.
function verifyUserWrite(action, { kind, path: filename } = {}) { assertHost(); return Boolean(liveRecord(action, kind, filename)); }
function revokeUserWrite(action) { const record = actions.get(action); if (record && record.state === 'pending') record.state = 'revoked'; }

// Called by the writer AFTER every assessment and immediately BEFORE its first filesystem mutation. The action is spent first, so no
// failure here or later can leave it reusable. Everything is re-derived from the filesystem, not taken from the caller's facts.
function consumeUserWrite(action, facts = {}) {
  assertHost();
  const record = liveRecord(action, facts.kind, facts.path);
  record.state = 'consumed';
  const trusted = trustedNow();
  if (trusted.kitManifestSha256 !== record.trusted.kitManifestSha256 || trusted.profileSha256 !== record.trusted.profileSha256) fail('the bundled runtime evidence changed after the Write was reviewed.');
  const parent = parentFacts(path.dirname(record.path));
  if (!same(parent.path, record.parent.path) || parent.identity !== record.parent.identity) fail('the destination folder changed after the Write was reviewed.');
  if (!/^[a-f0-9]{64}$/.test(String(facts.specificationHash || '')) || !/^[a-f0-9]{64}$/.test(String(facts.candidateHash || ''))) fail('the sealed specification and prepared candidate hashes are required.');
  if (facts.candidateHash === scoped.KIT_EMPTY_ARCHIVE_SHA256) fail('the empty archive is outside the nonempty candidate scope and is never written.');
  let targetHash = null;
  if (record.kind === 'append') {
    const file = directTarget(record.path);
    if (file.identity !== record.targetSeal.identity || file.byteHash !== record.targetSeal.byteHash || file.size !== record.targetSeal.size) fail('the target changed after the Write was reviewed.');
    if (!require('./sff_v20_raw8_eligibility').assessTarget(file.bytes).eligible) fail('the target is no longer a supported raw8 append target.');
    if (file.byteHash !== String(facts.draft?.target?.expectedFingerprint || '').toLowerCase() || !same(facts.draft?.target?.path, record.path)) fail('the reviewed target differs from the one the Write was reviewed for.');
    if (appendPlanHash(facts.draft, facts.ready) !== record.planHash) fail('the reviewed plan, sources, settings or destination changed after the Write was reviewed.');
    targetHash = file.byteHash;
  } else {
    absentOutput(record.path);
    if (scoped.reviewedNewPlanHash(facts.output) !== record.planHash) fail('the reviewed destination, version, sources, settings or rows changed after the Write was reviewed.');
  }
  return Object.freeze({
    authorizationHash: hashCanonical({ id: record.id, kind: record.kind, path: record.path, planHash: record.planHash, targetHash, candidateHash: facts.candidateHash, specificationHash: facts.specificationHash, trusted: record.trusted }),
    trusted: record.trusted, targetHash, kind: record.kind, planHash: record.planHash, candidateHash: facts.candidateHash, specificationHash: facts.specificationHash
  });
}

// After an exclusive create: the file must sit in the same real folder (no junction or link swapped in after the check).
function assertCreateLocation(action, filename) {
  const record = actions.get(action);
  if (!record || record.kind !== 'new' || !same(record.path, filename)) fail('the created file does not belong to this reviewed Write action.');
  const parent = parentFacts(path.dirname(record.path));
  if (!same(parent.path, record.parent.path) || parent.identity !== record.parent.identity) fail('the destination folder was replaced while the file was being created.');
  if (!same(fs.realpathSync.native(filename), record.path)) fail('the created file is not at the reviewed path.');
  return true;
}

module.exports = { userWriteAvailability, beginTransaction, beginUserWrite, verifyUserWrite, consumeUserWrite, revokeUserWrite, assertCreateLocation, MAX_TTL_MS };
