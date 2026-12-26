'use strict';

const KEY = 'ikemaker.workshop.templateLayout.v1';
const { templatePreferences } = require('./palette_template_preferences');

const {isDeepStrictEqual:deepEqual} = require('node:util');
const FIELDS = [['order'], ['contact'], ['palette'], ['canvasFloor'], ['referenceHeight'], ['referenceSide'], ['references'], ['composeSwapped'], ['compose'], ['closed', 'canvas'], ['closed', 'thumbnails'], ['closed', 'swatches']];
const queues = new WeakMap();
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const get = (o, p) => (p.length === 1 ? o[p[0]] : o[p[0]][p[1]]);
const set = (o, p, v) => { if (p.length === 1) o[p[0]] = v; else o[p[0]][p[1]] = v; };


function sanitize(raw) {
  return templatePreferences({ getState: () => ({ pwTemplateDeskV1: raw }), setState: () => {} }).read();
}

let _defaults;
function defaults() { if (!_defaults) _defaults = sanitize(undefined); return _defaults; }

function clone(p) { return { ...p, order: p.order.slice(), closed: { ...p.closed } }; }

function validPrefs(v) {
  if (!v || typeof v !== 'object') return false;
  // A layout from before composeSwapped or compose existed is still valid; sanitize fills them in.
  try { return deepEqual({ composeSwapped: false, compose: null, ...v }, sanitize(v)); } catch { return false; }
}

function validMessage(m) {
  if (!m || typeof m !== 'object' || Array.isArray(m) || m.type !== 'paletteTemplateLayout') return false;
  if (!Object.keys(m).every((k) => k === 'type' || k === 'before' || k === 'after' || k === 'reset')) return false;
  if (!has(m, 'before') || !has(m, 'after')) return false;
  if (has(m, 'reset') && typeof m.reset !== 'boolean') return false;
  return validPrefs(m.before) && validPrefs(m.after);
}

function isLive(fn) { try { return typeof fn === 'function' && !!fn(); } catch { return false; } }

function load(storage) {
  try {
    const raw = storage && typeof storage.get === 'function' ? storage.get(KEY) : undefined;
    const clean = sanitize(raw);
    return clean;
  } catch { return clone(defaults()); }
}

function readLatest(storage) {
  const clean = sanitize(storage.get(KEY));
  return clean;
}

function merge(latest, before, after) {
  const next = clone(latest);
  for (const p of FIELDS) {
    const b = get(before, p), a = get(after, p);
    if (deepEqual(b, a)) continue;
    const l = get(latest, p);
    if (!deepEqual(l, b) && !deepEqual(l, a)) return null;
    set(next, p, Array.isArray(a) ? a.slice() : a);
  }
  return next;
}

async function run(storage, isCurrent, message) {
  try {
    if (!isLive(isCurrent)) return false;
    const latest = readLatest(storage);
    const { before, after, reset } = message;
    if (reset === true) {
      const def = defaults();
      if (!deepEqual(before, latest) || !deepEqual(after, def)) return false;
      if (deepEqual(latest, def)) return true;
      await storage.update(KEY, clone(def));
      return true;
    }
    const merged = merge(latest, before, after);
    if (merged === null) return false;
    const clean = sanitize(merged);
    if (deepEqual(clean, latest)) return true;
    await storage.update(KEY, clean);
    return true;
  } catch { return false; }
}

function save(storage, isCurrent, message) {
  if (!storage || typeof storage.get !== 'function' || typeof storage.update !== 'function') return Promise.resolve(false);
  if (!isLive(isCurrent)) return Promise.resolve(false);
  if (!validMessage(message)) return Promise.resolve(false);
  const prev = queues.get(storage) || Promise.resolve();
  const snapshot = {before:sanitize(message.before), after:sanitize(message.after), reset:message.reset};
  const task = prev.then(() => run(storage, isCurrent, snapshot)).catch(() => false);
  queues.set(storage, task);
  return task;
}

module.exports = { load, save };
