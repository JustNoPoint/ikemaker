'use strict';
const STORE_KEY = 'ikemen.viewerCode.catalogStats.v1';
const LANGUAGES = new Set(['zss', 'ikemen-cns']);
const KINDS = new Set(['controller', 'trigger']);
function keyOf(target) {
  if (!target || typeof target !== 'object') return null;
  const { languageId, kind, name } = target;
  if (!LANGUAGES.has(languageId) || !KINDS.has(kind) || typeof name !== 'string') return null;
  if (!name.length || name.length > 200 || /[\r\n\u2028\u2029]/.test(name)) return null;
  return JSON.stringify([languageId, kind, name.toLowerCase()]);
}
function createLibrary(workspaceState) {
  const entries = new Map();
  const loaded = workspaceState.get(STORE_KEY, []);
  if (Array.isArray(loaded)) for (const row of loaded) {
    if (!Array.isArray(row) || row.length !== 3) continue;
    const [key, favorite, uses] = row;
    if (typeof key !== 'string' || typeof favorite !== 'boolean') continue;
    if (!Number.isSafeInteger(uses) || uses < 0) continue;
    let parts; try { parts = JSON.parse(key); } catch (_) { continue; }
    if (!Array.isArray(parts) || parts.length !== 3) continue;
    const canonical = keyOf({ languageId: parts[0], kind: parts[1], name: parts[2] });
    if (!canonical || (!favorite && uses === 0)) continue;
    entries.set(canonical, { favorite, uses });
  }
  let queue = Promise.resolve();
  const snapshot = (e) => ({ favorite: !!e.favorite, uses: e.uses });
  function stats(target) {
    const key = keyOf(target), e = key ? entries.get(key) : null;
    return e ? snapshot(e) : { favorite: false, uses: 0 };
  }
  function write(target, change) {
    const key = keyOf(target);
    if (!key) return Promise.reject(new Error('Invalid catalog target.'));
    const job = async () => {
      const next = change(entries.get(key) || { favorite: false, uses: 0 });
      const rows = [];
      for (const [k, v] of entries) if (k !== key) rows.push([k, v.favorite, v.uses]);
      const keep = next.favorite || next.uses > 0;
      if (keep) rows.push([key, next.favorite, next.uses]);
      await workspaceState.update(STORE_KEY, rows);
      if (keep) entries.set(key, next); else entries.delete(key);
      return snapshot(next);
    };
    const run = queue.then(job);
    queue = run.then(() => undefined, () => undefined);
    return run;
  }
  return { stats,
    toggle: (t) => write(t, (e) => ({ favorite: !e.favorite, uses: e.uses })),
    record: (t) => write(t, (e) => ({ favorite: e.favorite, uses: Math.min(e.uses + 1, Number.MAX_SAFE_INTEGER) })) };
}
module.exports = { createLibrary };
