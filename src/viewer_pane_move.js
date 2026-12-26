'use strict';
function installPaneMove(root, read, commit, showZones, resetLayout, onActivate, zones, swap) {
  const ZONES = zones || ['left', 'right', 'center', 'top', 'bottom'];
  const THRESH = 5, MARGIN = 8;
  let hideZones;
  let pop = null, anchor = null, sel = null, drag = null, targetEl = null;
  let suppressClick = false, keyOn = false, downOn = false, swallow = null;

  const gripOf = id => root.querySelector('[data-pane-move="' + id + '"]');
  const labelOf = id => root.querySelector('[data-pane-id="' + id + '"]')?.dataset.paneLabel || (gripOf(id) && gripOf(id).getAttribute('aria-label')) || id;
  const zoneOf = el => {
    const z = el && el.closest('[data-pane-zone]');
    return z && root.contains(z) ? z.getAttribute('data-pane-zone') : null;
  };
  const paneAt = (x, y) => {
    const el = document.elementFromPoint(x, y);
    if (!el || !root.contains(el)) return null;
    const p = el.closest('[data-pane-id]');
    return p && root.contains(p) ? p : null;
  };
  const sideFor = (zone, r, x, y) => (zone === 'left' || zone === 'right')
    ? (y < r.top + r.height / 2 ? 'before' : 'after')
    : (x < r.left + r.width / 2 ? 'before' : 'after');

  function clearTarget() {
    if (targetEl) { targetEl.removeAttribute('data-pane-target'); targetEl = null; }
  }
  function setTarget(pane, side) {
    if (targetEl === pane && pane.getAttribute('data-pane-target') === side) return;
    clearTarget(); targetEl = pane; pane.setAttribute('data-pane-target', side);
  }
  function syncKey() {
    const need = !!pop || !!(drag && drag.active);
    if (need && !keyOn) { document.addEventListener('keydown', onKey, true); keyOn = true; }
    else if (!need && keyOn) { document.removeEventListener('keydown', onKey, true); keyOn = false; }
  }
  function onKey(e) {
    if (e.key !== 'Escape') return;
    if (pop) { e.preventDefault(); closePop(true); }
    else if (drag && drag.active) { e.preventDefault(); cancelDrag(); }
  }
  function onDocDown(e) {
    if (pop && !pop.contains(e.target) && anchor && !anchor.contains(e.target)) closePop(false);
  }
  function closePop(restore) {
    if (!pop) return;
    const g = anchor;
    pop.remove(); pop = null; anchor = null; sel = null;
    if (downOn) { document.removeEventListener('pointerdown', onDocDown, true); downOn = false; }
    syncKey();
    if (restore && g && g.isConnected) g.focus();
  }
  function openPop(grip) {
    closePop(false);
    const id = grip.getAttribute('data-pane-move'), state = read();
    anchor = grip;
    pop = document.createElement('div');
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Move ' + labelOf(id));
    pop.style.cssText = 'position:fixed;z-index:2147483647;display:flex;flex-direction:column;gap:6px;padding:8px;box-sizing:border-box;max-width:min(260px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;background:var(--vscode-editorWidget-background,Canvas);color:var(--vscode-foreground,CanvasText);border:1px solid var(--vscode-focusBorder,Highlight);border-radius:2px;box-shadow:0 4px 16px rgba(0,0,0,.3);font:13px/1.4 system-ui,sans-serif';
    const lab = document.createElement('label');
    lab.textContent = 'Move ' + labelOf(id) + ' to';
    sel = document.createElement('select');
    ZONES.forEach(z => {
      const grp = document.createElement('optgroup');
      grp.label = z.charAt(0).toUpperCase() + z.slice(1) + ' zone';
      const end = document.createElement('option');
      end.value = 'end:' + z; end.textContent = state.relative ? ({left:'Left of',right:'Right of',top:'Above',bottom:'Below'})[z] + ' ' + state.relative[id] : 'End of ' + z;
      grp.appendChild(end);
      state.panes.forEach(p => {
        if (state.relative || p.zone !== z || p.id === id) return;
        ['before', 'after'].forEach(side => {
          const o = document.createElement('option');
          o.value = side + ':' + p.id;
          o.textContent = side.charAt(0).toUpperCase() + side.slice(1) + ' ' + labelOf(p.id);
          grp.appendChild(o);
        });
      });
      sel.appendChild(grp);
    });
    const cur = state.panes.find(p => p.id === id);
    if (cur) sel.value = 'end:' + cur.zone;
    lab.appendChild(sel); pop.appendChild(lab);
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:6px;justify-content:flex-end';
    const move = document.createElement('button'), cancel = document.createElement('button');
    move.type = cancel.type = 'button';
    move.textContent = 'Move'; cancel.textContent = 'Cancel';
    move.addEventListener('click', () => {
      const v = sel.value, i = v.indexOf(':'), kind = v.slice(0, i), val = v.slice(i + 1);
      let action = { type: 'move', id, zone: val };
      if (kind !== 'end') {
        const p = read().panes.find(q => q.id === val);
        if (!p) return;
        action = { type: 'move', id, zone: p.zone, peer: val, side: kind };
      }
      if (commit(action) !== false) closePop(true);
    });
    cancel.addEventListener('click', () => closePop(true));
    row.appendChild(move); row.appendChild(cancel); pop.appendChild(row);
    if (resetLayout) {
      const reset = document.createElement('button');
      reset.type = 'button';
      reset.textContent = 'Reset pane positions';
      reset.addEventListener('click', () => { resetLayout(); closePop(true); });
      pop.appendChild(reset);
    }
    root.appendChild(pop);
    const r = grip.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    const left = Math.min(Math.max(r.left, MARGIN), Math.max(MARGIN, vw - w - MARGIN));
    let top = r.bottom + 6;
    if (top + h > vh - MARGIN) top = r.top - h - 6;
    top = Math.min(Math.max(top, MARGIN), Math.max(MARGIN, vh - h - MARGIN));
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
    document.addEventListener('pointerdown', onDocDown, true); downOn = true;
    syncKey();
    sel.focus();
  }
  function activate(grip) {
    if (pop && anchor === grip) closePop(true); else openPop(grip);
  }
  function onClick(e) {
    // A header that was just dragged must not also open its menu or toggle its disclosure.
    if (swallow && e.detail !== 0) {
      const dragged = swallow.contains(e.target);
      swallow = null;
      if (dragged) { e.preventDefault(); e.stopImmediatePropagation(); suppressClick = false; return; }
    }
    if (suppressClick && e.detail !== 0) { suppressClick = false; return; }
    const grip = e.target.closest && e.target.closest('[data-pane-move]');
    if (!grip || !root.contains(grip) || !read().panes.some(p=>p.id===grip.dataset.paneMove)) return;
    e.preventDefault();
    if(onActivate) onActivate(grip); else activate(grip);
  }
  function endDrag() { hideZones?.(); hideZones = null; clearTarget(); drag = null; syncKey(); }
  function cancelDrag() {
    if (!drag) return;
    const d = drag;
    if (d.active) { suppressClick = true; if (d.swap) swallow = d.grip; }
    endDrag();
    try { d.grip.releasePointerCapture(d.pid); } catch (_) {}
  }
  function onDown(e) {
    swallow = null;
    if (drag || e.button !== 0) return;
    const header = swap?.handle(e.target);
    if (header) {
      e.stopImmediatePropagation();
      suppressClick = false;
      drag = { id: header.id, grip: header.el, pid: e.pointerId, x: e.clientX, y: e.clientY, active: false, swap: true };
      try { header.el.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    const grip = e.target.closest && e.target.closest('[data-pane-move]');
    if (!grip || !root.contains(grip) || !read().panes.some(p=>p.id===grip.dataset.paneMove)) return;
    suppressClick = false;
    drag = { id: grip.getAttribute('data-pane-move'), grip, pid: e.pointerId, x: e.clientX, y: e.clientY, active: false };
    try { grip.setPointerCapture(e.pointerId); } catch (_) {}
  }
  function onMove(e) {
    if (!drag || e.pointerId !== drag.pid) return;
    if (!drag.active) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (dx * dx + dy * dy < THRESH * THRESH) return;
      drag.active = true;
      if (!drag.swap) hideZones = showZones?.();
      closePop(false);
      syncKey();
    }
    e.preventDefault();
    if (drag.swap) {
      const over = swap.over(e.clientX, e.clientY, drag.id);
      if (over) setTarget(over, 'swap'); else clearTarget();
      return;
    }
    const pane = paneAt(e.clientX, e.clientY);
    const zone = pane && zoneOf(pane);
    if (!pane) {
      const point = document.elementFromPoint(e.clientX, e.clientY);
      const drop = point?.closest('[data-pane-drop]');
      if (drop && root.contains(drop)) { setTarget(drop, 'end'); return; }
    }
    if (!pane || !zone || pane.getAttribute('data-pane-id') === drag.id) { clearTarget(); return; }
    setTarget(pane, sideFor(zone, pane.getBoundingClientRect(), e.clientX, e.clientY));
  }
  function onUp(e) {
    if (!drag || e.pointerId !== drag.pid) return;
    const d = drag;
    if (d.active && d.swap) {
      suppressClick = true;
      swallow = d.grip;
      // A header replaced mid-drag is stale: move nothing.
      if (d.grip.isConnected && swap.over(e.clientX, e.clientY, d.id)) swap.commit(d.id);
    } else if (d.active) {
      suppressClick = true;
      const pane = paneAt(e.clientX, e.clientY);
      const zone = pane && zoneOf(pane);
      if (pane && zone && pane.getAttribute('data-pane-id') !== d.id) {
        commit({
          type: 'move', id: d.id, zone,
          peer: pane.getAttribute('data-pane-id'),
          side: sideFor(zone, pane.getBoundingClientRect(), e.clientX, e.clientY)
        });
      } else if (!pane) {
        const el = document.elementFromPoint(e.clientX, e.clientY);
        const z = el && root.contains(el) ? zoneOf(el) : null;
        if (z && ZONES.indexOf(z) >= 0) commit({ type: 'move', id: d.id, zone: z });
      }
    }
    endDrag();
  }
  function onCancel(e) { if (drag && e.pointerId === drag.pid) cancelDrag(); }
  function onLost(e) { if (drag && e.pointerId === drag.pid) cancelDrag(); }

  function onBlur() { if (drag?.swap) cancelDrag(); }
  if (swap) window.addEventListener('blur', onBlur);
  root.addEventListener('click', onClick);
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointermove', onMove);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointercancel', onCancel);
  root.addEventListener('lostpointercapture', onLost);
  function cleanup() {
    closePop(false);
    cancelDrag();
    clearTarget();
    suppressClick = false;
    swallow = null;
    if (swap) window.removeEventListener('blur', onBlur);
    root.removeEventListener('click', onClick);
    root.removeEventListener('pointerdown', onDown);
    root.removeEventListener('pointermove', onMove);
    root.removeEventListener('pointerup', onUp);
    root.removeEventListener('pointercancel', onCancel);
    root.removeEventListener('lostpointercapture', onLost);
    syncKey();
  }
  cleanup.closeMenu = () => closePop(false);
  return cleanup;
}
module.exports={installPaneMove};
