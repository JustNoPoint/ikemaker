
'use strict';
const { key } = require('./entity_file_order');
const crypto = require('crypto');
const K = 'ikemen.viewerCode.tabs.v1', CAP = 512;
const mkId = (d, f) => crypto.createHash('sha256').update(JSON.stringify([key(d), key(f)])).digest('hex');
const valid = r => r && typeof r.id === 'string' && /^[0-9a-f]{64}$/.test(r.id) && typeof r.pinned === 'boolean' && typeof r.hidden === 'boolean';

function createStore(workspaceState, onError) {
  const can = workspaceState && typeof workspaceState.get === 'function' && typeof workspaceState.update === 'function';
  let saved = [];
  try {
    const v = can ? workspaceState.get(K) : null;
    if (Array.isArray(v)) {
      const seen = new Set();
      for (const row of v.slice(0, CAP)) {
        if (!valid(row) || seen.has(row.id)) continue;
        seen.add(row.id);
        saved.push({id:row.id, pinned:row.pinned, hidden:row.hidden});
      }
    }
  } catch (e) { if (onError) onError(e); }

  const live = items => (Array.isArray(items) ? items : []).map(it => ({
    id: mkId(it.defPath, it.filename), pinned: !!it.pinned, hidden: !!it.hidden, name: key(it.filename)
  }));

  function restore(items) {
    const L = live(items), byId = new Map(L.map(x => [x.id, x])), seen = new Set();
    const order = [], pinned = [], hidden = [];
    for (const r of saved) {
      const l = byId.get(r.id);
      if (l && !seen.has(r.id)) {
        seen.add(r.id); order.push(l.name);
        if (r.pinned) pinned.push(l.name);
        if (r.hidden) hidden.push(l.name);
      }
    }
    for (const l of L) if (!seen.has(l.id)) { seen.add(l.id); order.push(l.name); }
    return { order, pinned, hidden };
  }

  let chain = Promise.resolve();
  function save(items) {
    const L = live(items).slice(0, CAP);
    // Restore immediately on rapid close/reopen, independent of write latency.
    {
      const ids = new Set(L.map(x => x.id));
      let i = 0; const out = [];
      for (const r of saved) {
        if (ids.has(r.id)) { if (i < L.length) out.push(L[i++]); }
        else out.push(r);
      }
      while (i < L.length) out.push(L[i++]);
      let res = out;
      if (res.length > CAP) {
        res = res.filter(r => ids.has(r.id)).concat(res.filter(r => !ids.has(r.id))).slice(0, CAP);
      }
      saved = res.map(({ id, pinned, hidden }) => ({ id, pinned, hidden }));
    }
    const snapshot = saved;
    if (can) chain = chain.then(() => workspaceState.update(K, snapshot))
      .catch(e => { if (onError) onError(e); });
    return chain;
  }

  return { restore, save };
}
module.exports = { createStore };
