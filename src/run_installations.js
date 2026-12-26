'use strict';

// The IKEMEN installations a person saved by name, and the one that Run starts. This is separate from the engine build that a
// project targets for code. The list is kept on this computer; no game file is read beyond the executable and none is written.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const KEY = 'ikemenZss.runInstallations.v1';
const LIMIT = 60;
let context = null;
function initialize(value) { context = value; }

const text = value => typeof value === 'string' ? value : '';
const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
function normalize(raw) {
  const items = [];
  for (const item of Array.isArray(raw?.items) ? raw.items.slice(0, LIMIT) : []) {
    const row = { id: text(item?.id), name: text(item?.name).trim(), executable: text(item?.executable), sha256: text(item?.sha256), size: Number(item?.size) || 0, modified: Number(item?.modified) || 0 };
    if (!row.id || !row.name || !path.isAbsolute(row.executable) || !/^[a-f0-9]{64}$/.test(row.sha256)) continue;
    if (!items.some(other => other.id === row.id || sameName(other.name, row.name))) items.push(row);
  }
  return { schemaVersion: 1, items, defaultId: items.some(item => item.id === raw?.defaultId) ? raw.defaultId : '' };
}
function read() { return normalize(context?.globalState.get(KEY, {})); }
async function write(state) {
  if (!context) throw Error('The installation list is not ready yet.');
  const value = normalize(state);
  await context.globalState.update(KEY, value);
  return value;
}

// An installation is a folder with the engine's own scripts, or the standard executable name.
function isGameFolder(folder, executable) {
  return fs.existsSync(path.join(folder, 'external', 'script', 'main.lua')) || /^ikemen_go\.exe$/i.test(path.basename(executable));
}
function digest(filename) { return crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex'); }
function inspect(filename) {
  if (!path.isAbsolute(filename) || !/\.exe$/i.test(filename)) throw Error('Choose an IKEMEN executable (.exe).');
  let stat;
  try { stat = fs.statSync(filename); } catch (_) { throw Error('This executable was moved or deleted: ' + filename); }
  if (!stat.isFile()) throw Error('This is not a file: ' + filename);
  const head = Buffer.alloc(2), handle = fs.openSync(filename, 'r');
  try { fs.readSync(handle, head, 0, 2, 0); } finally { fs.closeSync(handle); }
  if (head.toString('latin1') !== 'MZ') throw Error('This file is not a Windows program: ' + filename);
  if (!isGameFolder(path.dirname(filename), filename)) throw Error('The folder of this program is not an IKEMEN installation (external/script/main.lua was not found): ' + path.dirname(filename));
  return { executable: path.resolve(filename), size: stat.size, modified: Math.round(stat.mtimeMs) };
}
// `exact` hashes the file; a list only needs that when its size or date changed.
function check(item, exact = false) {
  try {
    const now = inspect(item.executable);
    if ((exact || now.size !== item.size || now.modified !== item.modified) && digest(item.executable) !== item.sha256)
      return { ok: false, changed: true, reason: 'The executable changed after it was saved. Press Accept change if you updated it.' };
    return { ok: true, reason: '' };
  } catch (error) { return { ok: false, reason: error.message }; }
}
function chosen(exact = false) {
  const state = read(), item = state.items.find(row => row.id === state.defaultId);
  if (!item) return { ok: false, reason: state.items.length ? 'Choose the installation that Run starts.' : 'Add your IKEMEN installation, then choose it for Run.' };
  const result = check(item, exact);
  return result.ok ? { ok: true, item, reason: '' } : { ok: false, item, reason: 'Run did not start ' + item.name + '. ' + result.reason };
}

function nameProblem(state, name, id = '') {
  const value = text(name).trim();
  if (!value) return 'Enter a name.';
  if (value.length > 60) return 'Use at most 60 characters.';
  return state.items.some(item => item.id !== id && sameName(item.name, value)) ? 'Another installation has this name.' : '';
}
function freeName(state, wanted) {
  const base = (text(wanted).trim() || 'IKEMEN').slice(0, 54);
  for (let at = 1; ; at++) { const name = at === 1 ? base : base + ' ' + at; if (!nameProblem(state, name)) return name; }
}
function find(state, id) {
  const item = state.items.find(row => row.id === id);
  if (!item) throw Error('That installation is no longer in the list.');
  return item;
}
function saved(state, executable) { return state.items.find(item => samePath(item.executable, executable)); }
function fresh(executable) {
  const found = inspect(executable), twin = saved(read(), executable);
  if (twin) throw Error('This program is already saved as ' + twin.name + '.');
  return found;
}
async function add(name, executable) {
  const found = fresh(executable), state = read(), problem = nameProblem(state, name);
  if (problem) throw Error(problem);
  if (state.items.length >= LIMIT) throw Error('The list is full. Remove an installation first.');
  const item = { id: crypto.randomUUID(), name: name.trim(), ...found, sha256: digest(executable) };
  state.items.push(item);
  await write(state);
  return item;
}
async function rename(id, name) {
  const state = read(), item = find(state, id), problem = nameProblem(state, name, id);
  if (problem) throw Error(problem);
  item.name = name.trim();
  await write(state);
  return item;
}
async function accept(id) {
  const state = read(), item = find(state, id);
  Object.assign(item, inspect(item.executable), { sha256: digest(item.executable) });
  await write(state);
  return item;
}
async function choose(id) {
  const state = read(), item = find(state, id), result = check(item, true);
  if (!result.ok) throw Error(result.reason);
  state.defaultId = id;
  await write(state);
  return item;
}
async function remove(id) {
  const state = read(), item = find(state, id);
  state.items = state.items.filter(row => row !== item);
  await write(state);
  return item;
}
// Programs in a chosen folder that could be the engine.
function programs(folder) {
  return require('./engine_locator').rootExecutables(folder).filter(file => { try { inspect(file); return true; } catch (_) { return false; } })
    .sort((a, b) => Number(/^ikemen_go\.exe$/i.test(path.basename(b))) - Number(/^ikemen_go\.exe$/i.test(path.basename(a))) || a.localeCompare(b));
}
// Already known on this computer but not saved here: the open game's engine and the builds registered for code.
function known(root = '', configured = '') {
  const state = read(), rows = [], put = (executable, name) => {
    if (!executable || saved(state, executable) || rows.some(row => samePath(row.executable, executable))) return;
    try { rows.push({ executable: inspect(executable).executable, name: freeName(state, name) }); } catch (_) { /* Not a usable installation. */ }
  };
  if (root) try { put(require('./engine_locator').enginePath(root, configured), path.basename(root)); } catch (_) { /* No engine in this game. */ }
  if (path.isAbsolute(configured)) put(configured, path.basename(path.dirname(configured)));
  const registered = require('./engine_registry_model').normalizeInstalledRegistry(context?.globalState.get(require('./engine_runtime').INSTALLED_ENGINE_KEY, {}));
  for (const build of registered.builds) if (path.isAbsolute(build.executable)) put(build.executable, path.basename(path.dirname(build.executable)));
  return rows.slice(0, 20);
}

module.exports = { KEY, initialize, normalize, read, inspect, check, chosen, nameProblem, freeName, fresh, add, rename, accept, choose, remove, programs, known };
