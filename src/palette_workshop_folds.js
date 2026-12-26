'use strict';
function workshopFolds(doc, bridge) {
  var ROUTES = { editing: 1, layout: 1, cs: 1 };

  function state() {
    return (bridge && typeof bridge.getState === 'function' && bridge.getState()) || {};
  }
  function foldsMap() {
    var f = state().pwFolds;
    return f && typeof f === 'object' ? f : {};
  }
  function save(map) {
    if (bridge && typeof bridge.setState === 'function') bridge.setState({ ...state(), pwFolds: map });
  }
  function copy(src) {
    var out = {}, k;
    for (k in src) if (Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k];
    return out;
  }

  // Route at event/call time; management is an unsupported context.
  function route() {
    var b = doc.body;
    if (!b || b.dataset.templateCompanion==='true' || b.dataset.paletteGroup === 'management') return null;
    var r = b.dataset.paletteRoute;
    return ROUTES[r] ? r : null;
  }

  function visible(el) {
    if (!el || el.hidden || el.closest('template')) return false;
    var w = doc.defaultView;
    return !(w && w.getComputedStyle && w.getComputedStyle(el).display === 'none');
  }

  // Live desk only: never a replacement/template copy.
  function desk() {
    var d = doc.querySelector('#sections > .palette-desk');
    if (!d || !d.isConnected || !visible(d)) return null;
    return visible(doc.getElementById('sections')) ? d : null;
  }

  // Exact connected direct details children (no nested details, no template companions).
  function sectionsOf(d) {
    return d ? d.querySelectorAll(':scope > details:is([data-section=embedded],[data-section=live-edit])') : [];
  }
  function onToggle(e) {
    var el = e.target;
    if (!el || el.tagName !== 'DETAILS' || !el.hasAttribute('data-section')) return;
    var r = route();
    if (!r) return;
    var d = desk();
    if (!d || el.parentElement !== d || !el.isConnected || el.closest('template')) return;

    var id = el.getAttribute('data-section');
    if (!['embedded','live-edit'].includes(id) || !visible(el)) return;
    var map = copy(foldsMap());
    var rm = copy(map[r] || {});
    var had = Object.prototype.hasOwnProperty.call(rm, id);
    if (el.open && !had) return; // default open; keep reset/reveal write-free
    if (!el.open) rm[id] = true; else delete rm[id]; // true = closed
    if (Object.keys(rm).length) map[r] = rm; else delete map[r];
    save(map);
  }
  doc.addEventListener('toggle', onToggle, true);

  return {
    // Boolean .open for placing sections; default true, unsupported contexts ignored.
    open: function (r, id) {
      if (!ROUTES[r]) return true;
      var b = doc.body;
      if (b && b.dataset.paletteGroup === 'management') return true;
      var rm = foldsMap()[r];
      return !(rm && rm[id] === true);
    },
    // Clear this route's folds; open both live details if it is the current route.
    reset: function (r) {
      if (!ROUTES[r]) return;
      var map = copy(foldsMap());
      if (Object.prototype.hasOwnProperty.call(map, r)) { delete map[r]; save(map); }
      if (route() === r) sectionsOf(desk()).forEach(function (el) { el.open = true; });
    }
  };
}
module.exports={workshopFolds};
