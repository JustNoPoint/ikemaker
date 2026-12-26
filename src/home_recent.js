'use strict';

// Files that were open in a viewer, newest first, for Continue on Home. Only paths and the last selection, on this computer.
const path = require('path');
const { KINDS } = require('./home_catalog');
const KEY = 'ikemaker.home.recent.v1', LIMIT = 30;
const PALETTE_FILE = /\.(?:sff|act)$|\.ikpalette\.json$/i;
let context = null, rows = [], timer = null;
const listeners = new Set();
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const whole = value => Number.isInteger(value) ? value : undefined;

function reference(value) {
  const output = {};
  for (const name of ['group', 'number', 'action', 'frameIndex', 'sample', 'physicalIndex']) if (whole(value?.[name]) !== undefined) output[name] = value[name];
  return Object.keys(output).length ? output : null;
}
function valid(row) {
  return row && typeof row.file === 'string' && row.file.length < 2048 && path.isAbsolute(row.file) && Object.hasOwn(KINDS, row.kind);
}
function configure(extensionContext) {
  context = extensionContext;
  const saved = context.globalState?.get(KEY, []);
  rows = (Array.isArray(saved) ? saved : []).filter(valid).slice(0, LIMIT).map(row => ({ file: row.file, kind: row.kind, at: Number(row.at) || 0, reference: reference(row.reference) }));
}
function save() {
  clearTimeout(timer);
  timer = null;
  return Promise.resolve(context?.globalState?.update(KEY, rows)).catch(() => {});
}
function changed() {
  if (!timer) timer = setTimeout(save, 800);
  for (const listener of [...listeners]) listener();
}
// Private working copies are not files a person opened.
const isPrivate = file => {
  const root = context?.globalStorageUri?.fsPath;
  return Boolean(root) && (path.resolve(file).toLowerCase() + path.sep).startsWith(path.resolve(root).toLowerCase() + path.sep);
};
function note(file, kind, selection) {
  if (!context || !file || !valid({ file, kind }) || isPrivate(file)) return;
  if (kind === 'palette' && !PALETTE_FILE.test(file)) return;
  const index = rows.findIndex(row => row.kind === kind && same(row.file, file)), old = index < 0 ? null : rows[index];
  const next = { file: path.resolve(file), kind, at: Date.now(), reference: selection === undefined ? old?.reference || null : reference(selection) };
  if (index === 0 && JSON.stringify(next.reference) === JSON.stringify(old.reference)) return;
  if (index >= 0) rows.splice(index, 1);
  rows.unshift(next);
  rows.length = Math.min(rows.length, LIMIT);
  changed();
}
function forget(file, kind) {
  const before = rows.length;
  rows = rows.filter(row => !(row.kind === kind && same(row.file, file)));
  if (rows.length !== before) changed();
}
const list = () => rows.map(row => ({ ...row }));
const onDidChange = listener => { listeners.add(listener); return { dispose: () => listeners.delete(listener) }; };
module.exports = { KEY, configure, note, forget, list, save, onDidChange };
