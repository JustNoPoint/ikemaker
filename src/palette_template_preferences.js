'use strict';

function templatePreferences(bridge, initial) {
  var KEY = 'pwTemplateDeskV1';
  var PANELS = ['thumbnails', 'canvas', 'swatches'];
  var VIEWS = ['swatches', 'tools', 'thumbnails', 'list'];
  var usable = !!bridge && typeof bridge.getState === 'function' && typeof bridge.setState === 'function';
  var memory = initial;
  var listeners = [];

  function defaults() {
    return {
      version: 1,
      order: PANELS.slice(),
      closed: { thumbnails: false, canvas: false, swatches: false },
      contact: null,
      palette: null,
      canvasFloor: 280,
      referenceHeight: 128,
      referenceSide: 'below',
      references: false,
      // Image Canvas shows its left and right sides exchanged. `order` keeps the arrangement before the swap.
      composeSwapped: false,
      // Image Canvas: what its two sides show, and the side in the canvas section. null is the approved Swatch groups and Tools.
      compose: null
    };
  }

  function clone(p) {
    return {
      version: p.version,
      order: p.order.slice(),
      closed: { thumbnails: p.closed.thumbnails, canvas: p.closed.canvas, swatches: p.closed.swatches },
      contact: p.contact,
      palette: p.palette,
      canvasFloor: p.canvasFloor,
      referenceHeight: p.referenceHeight,
      referenceSide: p.referenceSide,
      references: p.references,
      composeSwapped: p.composeSwapped,
      compose: cloneCompose(p.compose)
    };
  }

  function cloneCompose(v) {
    return v && { left: v.left, right: v.right, crossed: v.crossed, twin: v.twin, galleryHidden: v.galleryHidden, closed: v.closed, width: v.width };
  }
  // All of it or none: half of an arrangement is not one that anybody made.
  function isCompose(v) {
    return v === null || !!v && typeof v === 'object' && !Array.isArray(v) &&
      VIEWS.indexOf(v.left) !== -1 && VIEWS.indexOf(v.right) !== -1 && (v.twin === 'left' || v.twin === 'right') &&
      typeof v.crossed === 'boolean' && typeof v.galleryHidden === 'boolean' && typeof v.closed === 'boolean' &&
      (v.width === null || isInt(v.width, 200, 640));
  }

  function isInt(v, lo, hi) {
    return typeof v === 'number' && isFinite(v) && Math.floor(v) === v && v >= lo && v <= hi;
  }
  function isWidth(v) { return v === null || isInt(v, 32, 16384); }
  function isOrder(v) {
    if (!Array.isArray(v) || v.length !== 3) return false;
    var seen = Object.create(null);
    for (var i = 0; i < v.length; i++) {
      if (PANELS.indexOf(v[i]) === -1 || seen[v[i]]) return false;
      seen[v[i]] = true;
    }
    return true;
  }
  function isClosed(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return false;
    for (var i = 0; i < PANELS.length; i++) if (typeof v[PANELS[i]] !== 'boolean') return false;
    return true;
  }

  function sanitize(raw) {
    var d = defaults();
    if (!raw || typeof raw !== 'object' || raw.version !== 1) return d;
    if (isOrder(raw.order)) d.order = raw.order.slice();
    if (isClosed(raw.closed)) d.closed = { thumbnails: raw.closed.thumbnails, canvas: raw.closed.canvas, swatches: raw.closed.swatches };
    if (isWidth(raw.contact)) d.contact = raw.contact;
    if (isWidth(raw.palette)) d.palette = raw.palette;
    if (isInt(raw.canvasFloor, 32, 280)) d.canvasFloor = raw.canvasFloor;
    if (isInt(raw.referenceHeight, 52, 4096)) d.referenceHeight = raw.referenceHeight;
    if (raw.referenceSide === 'above' || raw.referenceSide === 'below') d.referenceSide = raw.referenceSide;
    if (typeof raw.references === 'boolean') d.references = raw.references;
    if (typeof raw.composeSwapped === 'boolean') d.composeSwapped = raw.composeSwapped;
    if (isCompose(raw.compose)) d.compose = cloneCompose(raw.compose);
    return d;
  }

  function loadRaw() {
    if (usable) {
      try {
        var s = bridge.getState();
        return s && typeof s === 'object' && s[KEY] ? s[KEY] : memory;
      } catch (e) { /* fall through to memory */ }
    }
    return memory;
  }

  function save(next, reset) {
    var before = read();
    memory = clone(next);
    if (usable) {
      try {
        var s = bridge.getState();
        var out = Object.create(null);
        if (s && typeof s === 'object') {
          var keys = Object.keys(s);
          for (var i = 0; i < keys.length; i++) {
            if (keys[i] !== KEY && Object.prototype.hasOwnProperty.call(s, keys[i])) out[keys[i]] = s[keys[i]];
          }
        }
        out[KEY] = clone(next);
        bridge.setState(out);
        if (initial && bridge.postMessage && (reset || JSON.stringify(before) !== JSON.stringify(next))) {
          bridge.postMessage({type:'paletteTemplateLayout', before, after:clone(next), reset:!!reset});
        }
      } catch (e) { usable = false; }
    }
  }

  function read() {
    return sanitize(loadRaw());
  }

  function patch(partial) {
    var base = sanitize(loadRaw());
    if (!partial || typeof partial !== 'object') return clone(base);
    var next = clone(base);
    if (partial.version !== undefined && partial.version !== 1) return clone(base);
    if (isOrder(partial.order)) next.order = partial.order.slice();
    if (partial.closed !== undefined) {
      if (!partial.closed || typeof partial.closed !== "object") return clone(base);
      for (var i = 0; i < PANELS.length; i++) {
        var k = PANELS[i];
        if (typeof partial.closed[k] === 'boolean') next.closed[k] = partial.closed[k];
      }
    }
    if (isWidth(partial.contact)) next.contact = partial.contact;
    if (isWidth(partial.palette)) next.palette = partial.palette;
    if (isInt(partial.canvasFloor, 32, 280)) next.canvasFloor = partial.canvasFloor;
    if (isInt(partial.referenceHeight, 52, 4096)) next.referenceHeight = partial.referenceHeight;
    if (partial.referenceSide === 'above' || partial.referenceSide === 'below') next.referenceSide = partial.referenceSide;
    if (typeof partial.references === 'boolean') next.references = partial.references;
    if (typeof partial.composeSwapped === 'boolean') next.composeSwapped = partial.composeSwapped;
    if (isCompose(partial.compose)) next.compose = cloneCompose(partial.compose);
    save(next);
    return clone(next);
  }

  function reset() {
    var next = defaults();
    save(next, true);
    var fns = listeners.slice();
    for (var i = 0; i < fns.length; i++) {
      try { fns[i](clone(next)); } catch (e) { /* isolate subscriber failures */ }
    }
    return clone(next);
  }

  function onReset(fn) {
    if (typeof fn !== 'function') return function () {};
    listeners.push(fn);
    return function () {
      var i = listeners.indexOf(fn);
      if (i !== -1) listeners.splice(i, 1);
    };
  }

  return { read: read, patch: patch, reset: reset, onReset: onReset };
}

module.exports = {templatePreferences};
