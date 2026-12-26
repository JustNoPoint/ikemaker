'use strict';

// AIR Browser file picker: which connected AIR files may be offered, and whether
// the Browser may switch to one. Not wired to a Browser surface yet. It holds no
// Viewer reference; the only mutation is the caller's `apply`.
//
// services:
//   inventory(airPath, ownerDefs)      connected AIR inventory items
//   binding(source, item)              connected binding for one item
//   resolve(airPath, ownerDefs, {}, binding)  exact DEF/SFF proof, or null

const path = require('path');

const HOST_WORK = ['mutationBusy', 'destinationApplyBusy', 'assistanceApplyBusy', 'pushCatalogBusy',
  'destinationApplyAuthority', 'assistanceApplyAuthority'];

const key = filename => path.resolve(filename).toLowerCase();

function prove(source, item, services) {
  if (!item || item.available === false || item.ambiguous || typeof item.filename !== 'string' ||
      path.extname(item.filename).toLowerCase() !== '.air') return null;
  try {
    const binding = services.binding(source, item);
    const owner = binding && services.resolve(item.filename, source.ownerDefs, {}, binding);
    if (!owner || owner.dirty || !owner.defPath || !owner.sffPath) return null;
    return { id: item.id, airPath: path.resolve(item.filename), ownerDef: path.resolve(owner.defPath),
      sffPath: path.resolve(owner.sffPath), binding };
  } catch (_) { return null; }
}

function items(source, services) {
  try { return services.inventory(source.airPath, source.ownerDefs) || []; }
  catch (_) { return []; }
}

// source: { airPath, ownerDefs, ...whatever `binding` needs }
function listPickerFiles(source, services) {
  return items(source, services).flatMap(item => {
    const proved = prove(source, item, services);
    return proved ? [{ id: item.id, label: item.label, filename: proved.airPath,
      current: key(proved.airPath) === key(source.airPath) }] : [];
  });
}

function hostBlock(record) {
  if (!record || record.disposed || record.unavailable || record.airSourceAvailable === false) return 'unavailable';
  return HOST_WORK.some(name => record[name]) ? 'pending-work' : '';
}

// A reply counts as clean only if it answers this renderer and says so exactly.
async function liveDraftBlock(record, readDraftStatus, timeoutMs) {
  const token = record.browserRenderToken;
  if (!token || typeof readDraftStatus !== 'function') return 'unverified-draft';
  let timer;
  try {
    const reply = await Promise.race([
      Promise.resolve(readDraftStatus(token)),
      new Promise(resolve => { timer = setTimeout(resolve, timeoutMs); })
    ]);
    if (!reply || reply.token !== token || record.browserRenderToken !== token) return 'unverified-draft';
    if (reply.clean === false) return 'draft';
    return reply.clean === true ? '' : 'unverified-draft';
  } catch (_) { return 'unverified-draft'; }
  finally { clearTimeout(timer); }
}

const switching = new WeakSet();
const refused = reason => ({ switched: false, reason });

// readDraftStatus(token) -> { token, clean }. The caller must stop new Browser
// edits from starting between its clean reply and the end of `apply`.
async function requestPickerSwitch({ record, source, targetId, services, readDraftStatus, apply, timeoutMs = 2000 }) {
  let reason = hostBlock(record);
  if (reason) return refused(reason);
  if (switching.has(record)) return refused('switch-in-progress');
  switching.add(record);
  try {
    const { bindingGeneration, browserRenderToken } = record;
    const shown = record.data?.airPath;
    const unchanged = () => record.bindingGeneration === bindingGeneration &&
      record.browserRenderToken === browserRenderToken && record.data?.airPath === shown;
    if (!shown || key(shown) !== key(source.airPath)) return refused('stale');
    const target = () => prove(source, items(source, services).find(item => item.id === targetId), services);
    const first = target();
    if (!first) return refused('invalid-target');
    if (key(first.airPath) === key(shown)) return refused('current');
    reason = await liveDraftBlock(record, readDraftStatus, timeoutMs);
    if (reason) return refused(reason);
    // The reply was awaited: check the host, the record and the files again.
    reason = hostBlock(record);
    if (reason) return refused(reason);
    if (!unchanged()) return refused('stale');
    const proved = target();
    if (!proved || key(proved.airPath) !== key(first.airPath) || key(proved.ownerDef) !== key(first.ownerDef) ||
        key(proved.sffPath) !== key(first.sffPath)) return refused('invalid-target');
    await apply(proved);
    return { switched: true, target: proved };
  } finally { switching.delete(record); }
}

module.exports = { listPickerFiles, requestPickerSwitch, hostBlock };
