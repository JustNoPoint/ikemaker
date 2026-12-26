'use strict';

/* Grip + drop-marker styles only. Layout CSS and width math live elsewhere. */
var styles = [
  '.tpl-order-grip{display:inline-flex;align-items:center;justify-content:center;',
  'width:16px;height:20px;margin:0 2px 0 0;padding:0;border:0;border-radius:3px;',
  'background:transparent;color:inherit;opacity:.65;cursor:grab;touch-action:none;',
  'vertical-align:middle;flex:0 0 auto;}',
  '.tpl-order-grip:hover{opacity:1;}',
  '.tpl-order-grip:active{cursor:grabbing;}',
  '.tpl-order-grip:focus-visible{outline:2px solid #4a90d9;outline-offset:1px;opacity:1;}',
  '.tpl-order-grip svg{display:block;pointer-events:none;}',
  '.pw-template-desk [data-pane-zone="center"][data-pane-target="before"]{box-shadow:inset 3px 0 0 0 #4a90d9;}',
  '.pw-template-desk [data-pane-zone="center"][data-pane-target="after"]{box-shadow:inset -3px 0 0 0 #4a90d9;}'
].join('\n');

function templateOrder(doc, install, refresh, prefs) {
  var KEYS = ['thumbnails', 'canvas', 'swatches'];
  var LABELS = { thumbnails: 'Thumbnails', canvas: 'Canvas', swatches: 'Swatches' };
  var uid = 'tplord-' + Math.random().toString(36).slice(2, 8);
  var order = prefs?.read().order || KEYS.slice();
  var activeDesk = null;
  var cleanup = null;

  function parseOrder(value) {
    if (typeof value !== 'string') return null;
    var parts = value.trim().split(/\s+/).filter(Boolean);
    if (parts.length !== KEYS.length) return null;
    var seen = {};
    for (var i = 0; i < parts.length; i++) {
      if (KEYS.indexOf(parts[i]) === -1 || seen[parts[i]]) return null;
      seen[parts[i]] = true;
    }
    return parts;
  }

  function paneNode(desk, key) {
    return desk.querySelector('[data-template-drawer="' + key + '"]');
  }

  function read() {
    if (!activeDesk) return { panes: [] };
    var panes = [];
    for (var i = 0; i < order.length; i++) {
      if (paneNode(activeDesk, order[i])) panes.push({ id: order[i], zone: 'center' });
    }
    if (!panes.length) {
      panes = KEYS.map(function (id) { return { id: id, zone: 'center' }; });
    }
    return { panes: panes };
  }

  function apply(desk) {
    const strip = desk.querySelector('.pw-template-drawer-strip');
    if (strip) order.forEach((key, i) => {
      const item = strip.querySelector('[data-template-drawer-control="' + key + '"]');
      const before = strip.children[i] || null;
      if (item && item !== before) {
        if (strip.moveBefore) strip.moveBefore(item, before);
        else strip.insertBefore(item, before);
      }
    });
    desk.dataset.templateOrder = order.join(' ');
    var ti = order.indexOf('thumbnails');
    desk.dataset.contactSide = ti <= 0 ? 'left' : (ti >= order.length - 1 ? 'right' : 'middle');
    desk.dataset.swatchSide = order.indexOf('swatches') < order.indexOf('canvas') ? 'left' : 'right';
    for (var i = 0; i < order.length; i++) {
      var key = order[i];
      var node = paneNode(desk, key);
      if (!node) continue;
      node.dataset.paneId = key;
      node.dataset.paneZone = 'center';
      node.dataset.paneLabel = LABELS[key];
    }
  }

  function publish() {
    if (!activeDesk) return;
    apply(activeDesk);
    if (typeof refresh === 'function') refresh(activeDesk);
  }

  function commit(move) {
    if (!move || KEYS.indexOf(move.id) === -1) return;
    var next = order.filter(function (k) { return k !== move.id; });
    var at = move.peer ? next.indexOf(move.peer) : -1;
    if (at !== -1) {
      if (move.side === 'after') at += 1;
      next.splice(at, 0, move.id);
    } else {
      next.push(move.id); /* absent peer = end */
    }
    order = next;
    prefs?.patch({order});
    publish();
  }

  function reset() {
    prefs?.reset();
    order = KEYS.slice();
    publish();
  }

  function makeGrip(key) {
    var btn = doc.createElement('button');
    btn.type = 'button';
    btn.id = uid + '-grip-' + key;
    btn.className = 'tpl-order-grip';
    btn.setAttribute('data-pane-move', key);
    btn.setAttribute('aria-label', 'Reorder ' + LABELS[key] + ' drawer');
    btn.title = 'Drag, or press Enter to move ' + LABELS[key];
    var svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 12 16');
    svg.setAttribute('width', '10');
    svg.setAttribute('height', '14');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    var dots = [[3, 3], [9, 3], [3, 8], [9, 8], [3, 13], [9, 13]];
    for (var i = 0; i < dots.length; i++) {
      var c = doc.createElementNS('http://www.w3.org/2000/svg', 'circle');
      c.setAttribute('cx', String(dots[i][0]));
      c.setAttribute('cy', String(dots[i][1]));
      c.setAttribute('r', '1.4');
      c.setAttribute('fill', 'currentColor');
      svg.appendChild(c);
    }
    btn.appendChild(svg);
    return btn;
  }

  function ensureGrips(desk) {
    for (var i = 0; i < KEYS.length; i++) {
      var key = KEYS[i];
      var control = desk.querySelector('span[data-template-drawer-control="' + key + '"]');
      if (!control) continue;
      var grip = control.querySelector('[data-pane-move="' + key + '"]');
      if (!grip) {
        grip = makeGrip(key);
        var collapse = control.querySelector('[data-template-drawer-collapse]') ||
          control.querySelector('button');
        control.insertBefore(grip, collapse || control.firstChild);
      } else {
        grip.setAttribute('data-pane-move', key);
        if (!grip.classList.contains('tpl-order-grip')) grip.classList.add('tpl-order-grip');
        if (!grip.getAttribute('aria-label')) {
          grip.setAttribute('aria-label', 'Reorder ' + LABELS[key] + ' drawer');
        }
      }
    }
  }

  function project(desk) {
    if (!desk) return;

    /* Remember a focused grip so redraws / replaced controls keep focus. */
    var focusKey = null;
    var active = doc.activeElement;
    if (active && desk.contains(active) && active.getAttribute) {
      focusKey = active.getAttribute('data-pane-move');
    }

    /* Desk recreated: tear down the old install, never double-install. */
    if (activeDesk && activeDesk !== desk) {
      if (typeof cleanup === 'function') { try { cleanup(); } catch (e) {} }
      cleanup = null;
      activeDesk = null;
    }

    /* Survive desk recreation when the host carries the dataset over. */
    var saved = parseOrder(desk.dataset.templateOrder);
    if (saved) order = saved;

    activeDesk = desk;
    if (typeof cleanup !== 'function') {
      cleanup = install(desk, read, commit, null, reset, null, ['center']) || null;
    }

    apply(desk);
    ensureGrips(desk);

    if (focusKey) {
      var now = doc.activeElement;
      if (!now || now === doc.body || !desk.contains(now)) {
        var g = desk.querySelector('[data-pane-move="' + focusKey + '"]');
        if (g && g.focus) g.focus({ preventScroll: true });
      }
    }
  }

  return project;
}

module.exports = { templateOrder, styles: styles + `
.pw-template-desk > nav.contact-pager-above{column-gap:4px;font-size:12px;}
.pw-template-desk > nav.contact-pager-above > button{padding-inline:4px;font-size:12px;}
.pw-template-desk .pw-template-drawer-strip{gap:3px;}
.pw-template-desk[data-right-gallery]:not(:has(> .contact[data-pane-closed])){
 grid-template-areas:"pager pager" "canvas contact" "refs refs" !important;
 grid-template-columns:minmax(0,1fr) var(--pw-tw-contact,196px) !important;
}
.pw-template-desk[data-swatch-side=left] .template-canvas-workspace:not(:has([data-pane-closed])){
 grid-template-columns:var(--pw-tw-palette,225px) minmax(0,1fr) !important
}
.pw-template-desk[data-swatch-side=left] .template-canvas-palette-panel{order:-2}
.pw-template-desk[data-middle-gallery]{
 grid-template-areas:"pager" "canvas" "refs" !important;grid-template-columns:minmax(0,1fr)!important
}
.pw-template-desk[data-middle-gallery][data-swatch-side=left] .template-canvas-workspace:not(:has([data-pane-closed])){
 grid-template-columns:var(--pw-tw-palette,225px) var(--pw-tw-contact,196px) minmax(0,1fr) !important
}
.pw-template-desk[data-middle-gallery][data-swatch-side=right] .template-canvas-workspace:not(:has([data-pane-closed])){
 grid-template-columns:minmax(0,1fr) var(--pw-tw-contact,196px) var(--pw-tw-palette,225px) !important
}
.pw-template-desk[data-middle-gallery] .template-canvas-workspace > .contact{
 min-width:0;overflow:auto;overscroll-behavior:contain;align-content:start;grid-area:auto;order:-1
}
.pw-template-desk[data-middle-gallery][data-swatch-side=right] .template-canvas-workspace > [data-template-drawer=canvas]{order:-2}
@media(max-width:560px){
.pw-template-desk[data-swatch-side=left] .template-canvas-workspace:not(:has([data-pane-closed])){grid-template-columns:minmax(0,1fr)!important}
}` };