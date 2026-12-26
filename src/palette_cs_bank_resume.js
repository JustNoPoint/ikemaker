'use strict';

const path = require('path');
const fs = require('fs');
const util = require('util');

const realpath = fs.realpathSync.native || fs.realpathSync;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WIN = process.platform === 'win32';

function samePath(a, b) {
  return WIN ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function assertReal(p) {
  let real;
  try {
    real = realpath(p);
  } catch {
    throw new Error(`The saved bank cache is missing. Restore the original artwork at ${p}`);
  }
  if (!samePath(real, p)) {
    throw new Error(`Cannot resume through a redirected cache path: ${p}`);
  }
}

// String-only eligibility scan; never touches the cache on disk.
function inspect(key, session, state, expectedHash, evidence, cacheRoot) {
  if (!key.startsWith('source:') || !session || typeof session !== 'object') return null;
  const context = session.context;
  const organizer = session.organizer;
  const source = organizer && organizer.templateSource;
  const draft = organizer && organizer.templateBankDraft;
  const sff = source?.sff;
  if (!context || context.kind !== 'collective-source') return null;
  if (!context.origin || context.origin.targetSff !== state.filename) return null;
  if (!source || source.exactBankOnly !== true || source.ownerEvidence !== evidence) return null;
  if (!Array.isArray(draft?.selected) || !draft.selected.length || !sff || sff.filename !== state.filename || sff.byteHash !== expectedHash) return null;
  const sources = session.sources;
  const records = sff.records;
  if (!Array.isArray(sources) || !Array.isArray(records)) return null;
  if (sources.length === 0 || sources.length !== records.length) return null;
  const root = path.resolve(cacheRoot);
  let uuid = null;
  for (let i = 0; i < records.length; i += 1) {
    const a = sources[i];
    const b = records[i];
    if (!a || !b || typeof a.filename !== 'string' || a.filename !== b.filename) return null;
    if (typeof a.byteHash !== 'string' || a.byteHash !== b.byteHash) return null;
    const cache = b.filename;
    if (!Number.isSafeInteger(b.physicalIndex) || b.physicalIndex < 0 || path.resolve(cache) !== cache) return null;
    if (typeof cache !== 'string' || !path.isAbsolute(cache)) return null;
    const resolved = path.resolve(cache);
    const dir = path.dirname(resolved);
    const id = path.basename(dir);
    if (path.dirname(dir) !== root || !UUID_RE.test(id)) return null;
    if (uuid === null) uuid = id;
    else if (uuid !== id) return null;
    if (!samePath(resolved, path.join(dir, `p${b.physicalIndex}.png`))) return null;
  }
  const seed = records[0].filename;
  if (!path.isAbsolute(seed)) return null;
  const expectedKey = 'source:' + (WIN ? seed.toLowerCase() : seed);
  if (key !== expectedKey) return null;
  return { key, seed, session, draft, uuid };
}

async function resumeBank({ service, state, ownerKey, expectedHash, cacheRoot, assertCurrent, window, bridge }) {
  if (!service || !state || typeof state.filename !== 'string' || typeof expectedHash !== 'string') {
    throw new Error('resumeBank: state.filename and expectedHash are required');
  }
  if (typeof cacheRoot !== 'string' || !path.isAbsolute(cacheRoot)) {
    throw new Error('resumeBank: cacheRoot must be an absolute path');
  }
  const evidence = ownerKey();
  const savedMap = service.saved || {};
  const matches = [];
  for (const key of Object.keys(savedMap)) {
    const hit = inspect(key, savedMap[key], state, expectedHash, evidence, cacheRoot);
    if (hit) matches.push(hit);
  }
  if (matches.length === 0) {
    throw new Error('No saved sprite bank matches this DEF and archive version. Reopen the original character or separate sprites to start a new bank.');
  }
  const items = matches.map((m) => ({
    label: `${m.draft.name} (${m.draft.selected.length} selected)`,
    description: m.uuid,
    detail: m.draft.selected.slice(0,5).map(row => "#"+row?.physicalIndex).join(", "),
  }));
  const picked = await window.showQuickPick(items, {
    placeHolder: 'Select a bank draft to resume',
    ignoreFocusOut: true,
  });
  if (!picked) return undefined;
  const selected = matches[items.indexOf(picked)];
  if (!selected) throw Error('Select a listed sprite bank.');
  const { key, seed, session, draft, uuid } = selected;

  // Re-check the saved object, ownership, and freshness before any disk access.
  const current = service.saved && service.saved[key];
  if (current !== session) {
    throw new Error('The saved session changed. Select the bank again.');
  }
  if (ownerKey() !== evidence) {
    throw new Error('The character changed. Return to the original DEF and select the bank again.');
  }
  assertCurrent(expectedHash);

  const root = path.resolve(cacheRoot);
  assertReal(root);
  assertReal(path.join(root, uuid));
  for (const record of session.organizer.templateSource.sff.records) {
    const cache = path.resolve(record.filename);
    assertReal(cache);
    const st = fs.lstatSync(cache);
    if (st.isSymbolicLink() || !st.isFile()) {
      throw new Error(`Expected an image file at ${cache}`);
    }
  }

  // Restore synchronously, without context, then revalidate the live session.
  if (service.listeners?.get(key)?.size) {
    throw new Error('This bank is already open. Return to its existing Workshop view.');
  }
  const live = service.openSource(seed);
  if (!live) throw new Error('The saved source images could not be reopened.');
  if (!inspect(key, live, state, expectedHash, ownerKey(), cacheRoot) || live.stale || !live.applyAllowed) {
    throw Error('Saved artwork changed. Restore the original cached images before resuming this bank.');
  }
  if (live.revision !== session.revision && live.revision !== session.revision + 1) {
    throw new Error('The draft changed during recovery. Reopen the original bank.');
  }
  if (!util.isDeepStrictEqual(live.organizer.templateBankDraft, draft)) {
    throw new Error('The bank changed while reopening. Select the draft again.');
  }
  return bridge.capture({ state, service, ownerKey, revision: live.revision, seed });
}

module.exports = { resumeBank };