'use strict';
function createPaneModel(viewer, mode, defaults) {
  var ZONES = ['left', 'right', 'top', 'bottom', 'center'];
  var LIM = { width: [40, 4096], height: [56, 4096] };
  function str(s) { return typeof s === 'string' && /^[A-Za-z0-9_.-]+$/.test(s); }
  function isZone(z) { return ZONES.indexOf(z) >= 0; }
  function size(axis, n, fallback) {
    if (typeof n !== 'number' || !isFinite(n)) return fallback;
    var l = LIM[axis];
    return Math.min(l[1], Math.max(l[0], Math.round(n)));
  }
  if (!str(viewer) || !str(mode)) throw new Error('invalid scope');
  if (!Array.isArray(defaults) || !defaults.length) throw new Error('invalid defaults');
  var defs = [], byId = Object.create(null);
  Array.from(defaults).forEach(function (d) {
    if (!d || !str(d.id) || byId[d.id] || !isZone(d.zone)) throw new Error('invalid default pane');
    var p = {
      id: d.id, zone: d.zone,
      width: size('width', d.width, 300),
      height: size('height', d.height, 240),
      collapsed: d.collapsed === true
    };
    if (d.allowed != null) {
      if (!Array.isArray(d.allowed) || !Array.from(d.allowed).every(isZone) || !d.allowed.includes(d.zone)) throw new Error('invalid allowed');
      p.allowed = d.allowed.slice();
    }
    byId[d.id] = p;
    defs.push(p);
  });
  function copy(d) { return { id: d.id, zone: d.zone, width: d.width, height: d.height, collapsed: d.collapsed }; }
  function fresh() { return { version: 1, viewer: viewer, mode: mode, panes: defs.map(copy) }; }
  function okZone(d, z) { return isZone(z) && (!d.allowed || d.allowed.indexOf(z) >= 0); }
  function restore(saved) {
    if (!saved || saved.version !== 1 || saved.viewer !== viewer || saved.mode !== mode || !Array.isArray(saved.panes)) return fresh();
    var seen = Object.create(null), panes = [];
    saved.panes.forEach(function (p) {
      var d = p && str(p.id) && byId[p.id];
      if (!d || seen[p.id]) return;
      seen[p.id] = 1;
      panes.push({
        id: d.id,
        zone: okZone(d, p.zone) ? p.zone : d.zone,
        width: size('width', p.width, d.width),
        height: size('height', p.height, d.height),
        collapsed: typeof p.collapsed === 'boolean' ? p.collapsed : d.collapsed
      });
    });
    defs.forEach(function (d) { if (!seen[d.id]) panes.push(copy(d)); });
    return { version: 1, viewer: viewer, mode: mode, panes: panes };
  }
  function apply(state, action) {
    if (!state || state.version !== 1 || state.viewer !== viewer || state.mode !== mode || !Array.isArray(state.panes)) throw new Error('invalid state');
    if (!action || typeof action.type !== 'string') throw new Error('invalid action');
    if (action.type === 'reset') return fresh();
    var ids = new Set();
    if (state.panes.length !== defs.length) throw new Error('invalid state');
    for (var item of state.panes) {
      var def = item && str(item.id) && byId[item.id];
      if (!def || ids.has(item.id) || !okZone(def, item.zone) ||
          typeof item.collapsed !== 'boolean' ||
          item.width !== size('width', item.width, null) || !Number.isInteger(item.width) ||
          item.height !== size('height', item.height, null) || !Number.isInteger(item.height))
        throw new Error('invalid state');
      ids.add(item.id);
    }
    var panes = state.panes.map(copy), i = -1;
    panes.forEach(function (p, j) { if (p.id === action.id) i = j; });
    if (i < 0 || !byId[action.id]) throw new Error('unknown id');
    var p = panes[i], d = byId[p.id];
    if (action.type === 'collapse') {
      if (typeof action.collapsed !== 'boolean') throw new Error('invalid collapse');
      p.collapsed = action.collapsed;
    } else if (action.type === 'resize') {
      if (action.axis !== 'width' && action.axis !== 'height') throw new Error('invalid axis');
      if (typeof action.size !== 'number' || !isFinite(action.size)) throw new Error('invalid size');
      p[action.axis] = size(action.axis, action.size, p[action.axis]);
    } else if (action.type === 'swap') {
      // Two expanded panes trade places and zones in one step; each keeps its own size. `from` is the layout the
      // gesture started on: anything that has changed since then refuses the swap. Errors leave `state` untouched.
      var from = action.from;
      if (!from || from.version !== 1 || from.viewer !== viewer || from.mode !== mode || !Array.isArray(from.panes) ||
          from.panes.length !== panes.length ||
          !panes.every(function (now, n) {
            var was = from.panes[n];
            return !!was && was.id === now.id && was.zone === now.zone && was.width === now.width &&
              was.height === now.height && was.collapsed === now.collapsed;
          })) throw new Error('stale layout');
      var j = -1;
      panes.forEach(function (q, n) { if (q.id === action.peer) j = n; });
      if (j < 0 || j === i) throw new Error('invalid peer');
      var q = panes[j];
      if (p.collapsed || q.collapsed) throw new Error('hidden pane');
      if (!okZone(d, q.zone) || !okZone(byId[q.id], p.zone)) throw new Error('invalid zone');
      var home = p.zone;
      p.zone = q.zone;
      q.zone = home;
      panes[i] = q;
      panes[j] = p;
    } else if (action.type === 'move') {
      if (!okZone(d, action.zone)) throw new Error('invalid zone');
      var side = action.side == null ? 'after' : action.side;
      if (side !== 'before' && side !== 'after') throw new Error('invalid side');
      panes.splice(i, 1);
      p.zone = action.zone;
      var at = panes.length;
      if (action.peer != null) {
        if (action.peer === p.id) throw new Error('invalid peer');
        var k = -1;
        panes.forEach(function (q, j) { if (q.id === action.peer && q.zone === action.zone) k = j; });
        if (k < 0) throw new Error('invalid peer');
        at = side === 'before' ? k : k + 1;
      }
      panes.splice(at, 0, p);
    } else throw new Error('invalid action');
    return { version: 1, viewer: viewer, mode: mode, panes: panes };
  }
  return { restore: restore, apply: apply };
}
module.exports = { createPaneModel: createPaneModel };
