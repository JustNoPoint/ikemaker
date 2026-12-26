'use strict';
// Guards Explorer PNG intake: the panel's binding must still point at this exact
// .sff archive, byte-for-byte, and the whole draft must be untouched, at merge time.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Single fail-closed channel: short, actionable reason; never a silent pass.
function fail(msg) { throw new Error('SFF drop blocked: ' + msg + '. Refresh the target and try again.'); }
const norm = (v) => String(v == null ? '' : v).trim().toLowerCase();
// Always uncached: read the bytes now, hash them now.
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
function diskSha(p) { try { return sha(p); } catch (e) { fail('archive unreadable on disk: ' + p); } }
// Windows path equality is case-insensitive only; no other normalization.
const pathKey = name => process.platform === 'win32' ? path.resolve(name).toLowerCase() : path.resolve(name);
const samePath = (a, b) => pathKey(a) === pathKey(b);

// Bind one intake to one archive: absolute .sff path + frozen SHA256 of its bytes.
function capture(filename) {
  const raw = String(filename || '');
  if (!/\.sff$/i.test(raw)) fail('not an .sff archive: ' + raw);
  const abs = path.resolve(raw);
  let st;
  try { st = fs.statSync(abs); } catch (e) { fail('archive missing on disk: ' + abs); }
  if (!st.isFile()) fail('archive is not a file: ' + abs);
  return Object.freeze({ path: abs, fingerprint: sha(abs) });
}

// Validates immediately; returns a synchronous re-check for the instant before merging.
function guard(binding, getDraft, isCurrent) {
  if (!binding || !binding.path || !binding.fingerprint) fail('missing binding (call capture first)');
  if (typeof getDraft !== 'function' || typeof isCurrent !== 'function') fail('missing host callbacks');
  const wantPath = binding.path, wantFp = norm(binding.fingerprint);
  // Host passes a stable, normalized draft, so its JSON is a faithful change digest.
  const digest = JSON.stringify(getDraft());

  function assert(stage='review intake') {
    if (isCurrent() !== true) fail('panel no longer current: ' + stage);
    const draft = getDraft();
    if (!draft) fail('draft closed: ' + stage);
    if (JSON.stringify(draft) !== digest) fail('draft changed since guard: ' + stage);
    const t = draft.target;
    if (!t || !t.path) fail('draft has no target archive: ' + stage);
    if (!samePath(t.path, wantPath)) fail('panel retargeted to another archive: ' + stage);
    if (t.stale) fail('target marked stale: ' + stage);
    if (t.expectedFingerprint && norm(t.expectedFingerprint) !== wantFp) fail('expectedFingerprint mismatch: ' + stage);
    if (norm(t.fingerprint) !== wantFp) fail('target fingerprint mismatch: ' + stage);
    if (diskSha(wantPath) !== wantFp) fail('archive bytes changed on disk: ' + stage);
    return true;
  }

  assert('start intake');
  return assert;
}

module.exports = { capture, guard };
