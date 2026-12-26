'use strict';

/*
 * Images & Templates: independent drawer controls for Thumbnails / Canvas / Swatches.
 *
 * templateDrawers(doc, install) -> project(desk, inventoryHash)
 *
 * Desk layout (owned elsewhere, never reparented here):
 *   .pw-template-desk (grid: "pager pager" / "contact canvas" / "refs refs")
 *     nav.contact-pager-above   [grid-area:pager]
 *     div.contact               [grid-area:contact]  -> "Thumbnails" drawer
 *     [data-template-canvas]    [grid-area:canvas]   (flex column, tools + workspace)
 *       .template-canvas-workspace (grid: minmax(0,1fr) 225px)
 *         div (board viewport)                       -> "Canvas" drawer (viewport ONLY)
 *         aside.template-canvas-palette-panel        -> "Swatches" drawer
 *     (optional reference thumbnails below: separate toggle, left alone)
 *
 * install(root, [{id,label,node,heading}], readClosedById, setClosedById) owns all
 * button markup, titles/icons, aria-expanded, keyboard handling, the hidden attr on
 * [data-pane-reopen] and the data-pane-closed attr on the node. We only place a
 * compact strip, hand it nodes, and supply CSS reflow.
 */

var styles = [
  /* Compact control strip lives at the end of the pager row; no pager children moved. */
  '.pw-template-drawer-strip{display:inline-flex;align-items:center;gap:4px;flex:0 1 auto;flex-wrap:wrap;min-width:0;margin-left:auto;padding:0;}',
  '.pw-template-drawer{display:inline-flex;align-items:center;gap:2px;min-width:0;}',
  '.pw-template-drawer [data-pane-collapse],.pw-template-drawer [data-pane-reopen]{display:inline-flex;align-items:center;gap:3px;min-height:18px;padding:0 4px;font-size:11px;line-height:1.3;white-space:nowrap;}',
  /* install toggles [hidden] on the reopen chip; keep it authoritative. */
  '.pw-template-drawer [data-pane-reopen][hidden]{display:none !important;}',
  /* Closed pane: hide its collapse button (reopen chip + label take over in the strip). */
  '.pw-template-drawer:has([data-pane-reopen]:not([hidden])) [data-pane-collapse]{display:none !important;}',
  /* Use the shared keyboard-focusable reopen button at the edge of its closed pane. */
  '.pw-template-desk [data-template-drawer-control]:is([data-template-drawer-control="thumbnails"],[data-template-drawer-control="swatches"]) [data-pane-reopen]:not([hidden]){position:absolute;z-index:7;top:45%;writing-mode:vertical-rl;padding:6px 2px;}',
  '.pw-template-desk [data-template-drawer-control="thumbnails"] [data-pane-reopen],.pw-template-desk[data-swatch-side="left"] [data-template-drawer-control="swatches"] [data-pane-reopen]{left:0;right:auto;}',
  '.pw-template-desk [data-template-drawer-control="swatches"] [data-pane-reopen],.pw-template-desk[data-contact-side="right"] [data-template-drawer-control="thumbnails"] [data-pane-reopen]{right:0;left:auto;}',
  /* Closed nodes vanish; scroll containers inside them are untouched, just hidden. */
  '.pw-template-desk [data-template-drawer][data-pane-closed]{display:none !important;}',
  /* Thumbnails closed: drop the contact column entirely, no blank track. */
  '.pw-template-desk:has(> div.contact[data-pane-closed]){grid-template-areas:"pager" "canvas" "refs" !important;grid-template-columns:minmax(0,1fr) !important;}',
  /* Canvas (viewport) closed: palette keeps its 225px track; tools outside workspace stay. */
  '.pw-template-desk .template-canvas-workspace:has(> [data-template-drawer="canvas"][data-pane-closed]){grid-template-columns:225px !important;}',
  /* Swatches closed: viewport takes the full workspace width. */
  '.pw-template-desk .template-canvas-workspace:has(> [data-template-drawer="swatches"][data-pane-closed]){grid-template-columns:minmax(0,1fr) !important;}',
  /* Both workspace panes closed: nothing left to show, collapse the workspace box. */
  '.pw-template-desk .template-canvas-workspace:has(> [data-template-drawer="canvas"][data-pane-closed]):has(> [data-template-drawer="swatches"][data-pane-closed]){display:none !important;}'
].join('\n');

function templateDrawers(doc, install, prefs) {
  var desks = new WeakMap(), previousHash, memory;

  let active = null;
  prefs?.onReset(() => {
    if (!active) return;
    for (const id of Object.keys(active.closed)) active.closed[id] = false;
    for (const slot of Object.values(active.slots)) slot.sync();
  });
  function makeControlSpan(id) {
    var span = doc.createElement('span');
    span.className = 'pw-template-drawer';
    span.setAttribute('data-template-drawer-control', id);
    return span;
  }

  function removeSpan(span) {
    if (span && span.parentNode) span.parentNode.removeChild(span);
  }

  function ensureStrip(state, desk) {
    if (state.strip && state.strip.isConnected) return state.strip;
    var strip = doc.createElement('span');
    strip.className = 'pw-template-drawer-strip';
    var pager = desk.querySelector(':scope > nav.contact-pager-above');
    if (pager) {
      pager.appendChild(strip);
    } else {
      strip.style.gridArea = 'pager';
      strip.style.justifySelf = 'end';
      desk.insertBefore(strip, desk.firstChild);
    }
    state.strip = strip;
    return strip;
  }

  function resolveNodes(desk) {
    var contact = desk.querySelector('div.contact');
    var canvas = desk.querySelector(':scope > [data-template-canvas]');
    var workspace = canvas ? canvas.querySelector('.template-canvas-workspace') : null;
    var viewport = workspace ? workspace.querySelector(':scope > div') : null;
    var palette = workspace ? workspace.querySelector(':scope > aside.template-canvas-palette-panel') : null;
    return { thumbnails: contact, canvas: viewport, swatches: palette };
  }

  return function project(desk, inventoryHash) {
    if (!desk || desk.nodeType !== 1 || typeof install !== 'function') return;

    var state = desks.get(desk);
    if (!state) {
      state = { hash: null, closed: {}, slots: {}, strip: null };
      desks.set(desk, state);
    }

    var hash = inventoryHash == null ? '' : String(inventoryHash);
    if (state.hash !== hash) {
      /* New inventory: forget closed states and rebuild every control. */
      Object.keys(state.slots).forEach(function (id) {
        removeSpan(state.slots[id] && state.slots[id].span);
      });
      state.slots = {};
      if (hash !== previousHash) { previousHash = hash; memory = prefs?.read().closed || {}; }
      state.closed = memory;
      state.hash = hash;
    }

    active = state;
    function readClosedById(id) {
      return !!state.closed[id];
    }

    function setClosedById(id, closed) {
      state.closed[id] = !!closed;
      prefs?.patch({closed:{[id]:!!closed}});
      const span = state.slots[id].span;
      if (closed && span.contains(doc.activeElement)) {
        queueMicrotask(() => {
          const reopen = span.querySelector('[data-pane-reopen]');
          if (reopen.isConnected && !reopen.hidden && (doc.activeElement === doc.body || span.contains(doc.activeElement)))
            reopen.focus({preventScroll:true});
        });
      }
    }

    var strip = ensureStrip(state, desk);
    var nodes = resolveNodes(desk);
    var defs = [
      { id: 'thumbnails', label: 'Thumbnails' },
      { id: 'canvas', label: 'Canvas' },
      { id: 'swatches', label: 'Swatches' }
    ];

    defs.forEach(function (def) {
      var id = def.id;
      var node = nodes[id];
      var prev = state.slots[id];

      if (!node) {
        if (prev) {
          removeSpan(prev.span);
          delete state.slots[id];
        }
        return;
      }

      node.setAttribute('data-template-drawer', id);

      /* Same node and surviving span (e.g. contact after a workspace-only
       * re-render): keep the installed handlers, do not reinstall. */
      if (prev && prev.node === node && prev.span && prev.span.isConnected && prev.span.parentNode === strip) {
        return;
      }

      if (prev) removeSpan(prev.span);

      var span = makeControlSpan(id);
      strip.appendChild(span);
      state.slots[id] = { node: node, span: span };

      /* root and heading are the same small span in the shared strip. */
      state.slots[id].sync = install(span, [{ id: id, label: def.label, node: node, heading: span }], readClosedById, setClosedById);
      span.querySelector('[data-pane-collapse]').append(doc.createTextNode(def.label));
    });
  };
}

module.exports = { templateDrawers: templateDrawers, styles: styles };
