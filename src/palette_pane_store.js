'use strict';
const KEY = 'ikemaker.workshop.paneLayout.v1';
const {valid} = require('./palette_pane_preferences').workshopLayout();
const queues = new WeakMap();
function clean(raw) {
  return Object.fromEntries(Object.entries(raw || {}).filter(([key,v]) => valid(key,v)));
}
function load(storage) {
  try { return clean(storage?.get(KEY)); } catch { return {}; }
}
async function save(storage,current,message) {
  if (!storage?.update || !current() || message?.type !== 'palettePaneLayout') return false;
  const list=message.changes;
  if (!Array.isArray(list) || !list.length || list.length>64) return false;
  const changes = new Map();
  for (const item of list) {
    const {key,before,after} = item || {};
    if (typeof key !== 'string' || changes.has(key) || before === after ||
        (before !== null && !valid(key,before)) || (after !== null && !valid(key,after))) return false;
    changes.set(key,{before,after});
  }
  const next = (queues.get(storage) || Promise.resolve()).then(async () => {
    if (!current()) return false;
    const record = clean(storage.get(KEY));
    let changed = false;
    for (const [key,{before,after}] of changes) {
      const existing = record[key] ?? null;
      if (existing === after) continue;
      if (existing !== before) return false;
      if (after === null) delete record[key]; else record[key] = after;
      changed = true;
    }
    if (changed) await storage.update(KEY,record);
    return true;
  }).catch(()=>false);
  queues.set(storage,next);
  return next;
}
module.exports = {load,save};