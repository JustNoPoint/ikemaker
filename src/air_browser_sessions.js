'use strict';

const path = require('path');
const sessions = new Map();
const changeListeners = new Set();
const byId = new Map();
const byAir = new Map();
const byRecord = new WeakMap();
const key = filename => {
  const resolved = path.resolve(filename || '.');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};
const airKey = filename => typeof filename === 'string' && filename.trim() && !filename.includes('\0') ? key(filename) : null;
const validRole = role => role === 'companion' || role === 'right';
const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 128 && id.trim() === id;

function legacyCompanion(filename) {
  const record = sessions.get(filename);
  const binding = byRecord.get(record);
  if (binding?.filename && (binding.filename !== filename || binding.role !== 'companion')) return null;
  return record ?? null;
}
function recordForRole(filename, role) {
  return byAir.get(filename)?.get(role)?.record ?? (role === 'companion' ? legacyCompanion(filename) : null);
}
function registered(filename) {
  return Boolean(byAir.get(filename)?.size || legacyCompanion(filename));
}
const has = filename => { const normalized = airKey(filename); return normalized !== null && registered(normalized); };
const browserById = id => byId.get(id)?.record ?? null;
function browserForRole(filename, role) {
  const normalized = airKey(filename);
  return normalized !== null && validRole(role) ? recordForRole(normalized, role) : null;
}
function browsersForAir(filename) {
  const normalized = airKey(filename);
  if (normalized === null) return [];
  const companion = recordForRole(normalized, 'companion'), right = recordForRole(normalized, 'right');
  return [...new Set([companion, right].filter(Boolean))];
}
function allBrowserRecords() {
  const records = new Set([...byId.values()].map(binding => binding.record));
  for (const filename of sessions.keys()) {
    const record = legacyCompanion(filename);
    if (record) records.add(record);
  }
  return [...records];
}
const onDidChangeSourceHandoff = listener => {
  if (typeof listener !== 'function') return { dispose() {} };
  changeListeners.add(listener);
  return { dispose() { changeListeners.delete(listener); } };
};
const notifySourceHandoffChanged = (filename, available) => {
  if (!filename) return 0;
  const change = Object.freeze({ filename: key(filename), available: available === true });
  let notified = 0;
  for (const listener of [...changeListeners]) {
    try { listener(change); notified += 1; } catch (_) {}
  }
  return notified;
};

function canBindAt(record, filename) {
  if (filename === null || !record || typeof record !== 'object' || record.disposed === true) return false;
  const { browserId, browserRole } = record;
  if (!validId(browserId) || !validRole(browserRole)) return false;
  const known = byRecord.get(record), idOwner = byId.get(browserId), roleOwner = recordForRole(filename, browserRole);
  return (!known || (known.id === browserId && known.role === browserRole)) &&
    (!idOwner || idOwner.record === record) && (!roleOwner || roleOwner === record);
}
function canBindBrowser(record, filename) { return canBindAt(record, airKey(filename)); }

function legacyAliases(record) {
  return [...sessions].filter(([, candidate]) => candidate === record).map(([filename]) => filename);
}
function availabilityBefore(filenames) {
  return new Map(filenames.filter(Boolean).map(filename => [filename, registered(filename)]));
}
function notifyAvailabilityChanges(before) {
  for (const [filename, previous] of before) {
    const available = registered(filename);
    if (available !== previous) notifySourceHandoffChanged(filename, available);
  }
}
function detach(binding) {
  const records = byAir.get(binding.filename);
  if (records?.get(binding.role) === binding) {
    records.delete(binding.role);
    if (!records.size) byAir.delete(binding.filename);
  }
  if (byId.get(binding.id) === binding) byId.delete(binding.id);
  binding.filename = null;
}
function bindBrowserSession(record, filename) {
  const normalized = airKey(filename);
  if (!canBindAt(record, normalized)) return false;
  const binding = byRecord.get(record) || { id: record.browserId, role: record.browserRole, record, filename: null };
  const aliases = legacyAliases(record);
  if (binding.filename === normalized && !aliases.length) return true;
  const before = availabilityBefore([binding.filename, normalized, ...aliases]);
  if (binding.filename !== null) detach(binding);
  // Move only this record from the legacy map after the destination is accepted.
  for (const alias of aliases) sessions.delete(alias);
  binding.filename = normalized;
  if (!byAir.has(normalized)) byAir.set(normalized, new Map());
  byAir.get(normalized).set(binding.role, binding);
  byId.set(binding.id, binding);
  byRecord.set(record, binding);
  notifyAvailabilityChanges(before);
  return true;
}
function unbindBrowserSession(record) {
  const binding = byRecord.get(record);
  if (!binding?.filename) return false;
  const aliases = legacyAliases(record);
  const before = availabilityBefore([binding.filename, ...aliases]);
  detach(binding);
  for (const alias of aliases) sessions.delete(alias);
  notifyAvailabilityChanges(before);
  return true;
}

module.exports = {
  sessions, key, has, onDidChangeSourceHandoff, notifySourceHandoffChanged,
  browserById, browserForRole, browsersForAir, allBrowserRecords, canBindBrowser, bindBrowserSession, unbindBrowserSession
};
