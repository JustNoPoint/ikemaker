'use strict';
function installPaneDivider(root, id, label, read, change) {
  const el = document.createElement('div');
  el.setAttribute('data-pane-divider', id);
  el.setAttribute('role', 'separator');
  el.tabIndex = 0;
  el.setAttribute('aria-label', 'Resize ' + label);
  el.style.gridArea = id;
  el.style.touchAction = 'none';
  root.appendChild(el);

  let drag = null;
  let syncing = false;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function onMove(e) {
    const d = drag;
    if (!d || e.pointerId !== d.pointerId) return;
    const s = read();
    if (!s || s.axis !== d.axis || s.edge !== d.edge) { endDrag(false); return; }
    e.preventDefault();
    e.stopPropagation();
    const delta = (d.axis === 'x' ? e.clientX - d.x : e.clientY - d.y) * (d.edge === 'end' ? 1 : -1);
    const next = clamp(Math.round(d.startSize + delta), s.min, s.max);
    if (next !== d.size) {
      d.changed = true;
      d.size = next;
      change(next, 'preview');
    }
  }

  function onUp(e) {
    const d = drag;
    if (!d || e.pointerId !== d.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    endDrag(true);
  }

  function onAbort(e) {
    const d = drag;
    if (!d || e.pointerId !== d.pointerId) return;
    e.stopPropagation();
    endDrag(false);
  }

  function onDragKey(e) {
    if (!drag || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    endDrag(false);
  }

  function endDrag(commit) {
    const d = drag;
    if (!d) return;
    drag = null;
    el.removeEventListener('pointermove', onMove);
    el.removeEventListener('pointerup', onUp);
    el.removeEventListener('pointercancel', onAbort);
    el.removeEventListener('lostpointercapture', onAbort);
    window.removeEventListener('keydown', onDragKey);
    try { if (el.hasPointerCapture(d.pointerId)) el.releasePointerCapture(d.pointerId); } catch (err) {}
    if (commit) {
      const s = read();
      if (!s || s.axis !== d.axis || s.edge !== d.edge) commit = false;
    }
    if (!d.changed) return;
    if (d.size === d.startSize) commit = false;
    change(commit ? d.size : d.startSize, commit ? 'commit' : 'cancel');
  }

  function sync() {
    if (syncing) return;
    syncing = true;
    try {
      const s = read();
      if (drag && (!s || s.axis !== drag.axis || s.edge !== drag.edge)) endDrag(false);
      if (!s) { el.hidden = true; return; }
      el.hidden = false;
      el.setAttribute('data-axis', s.axis);
      el.setAttribute('data-edge', s.edge);
      el.setAttribute('aria-orientation', s.axis === 'x' ? 'vertical' : 'horizontal');
      el.setAttribute('aria-valuemin', String(s.min));
      el.setAttribute('aria-valuemax', String(s.max));
      el.setAttribute('aria-valuenow', String(s.size));
      el.setAttribute('aria-valuetext', s.size + 'px');
    } finally {
      syncing = false;
    }
  }

  el.addEventListener('pointerdown', (e) => {
    if (drag || e.button !== 0 || e.isPrimary === false) return;
    const s = read();
    if (!s) return;
    e.preventDefault();
    e.stopPropagation();
    el.focus({ preventScroll: true });
    try { el.setPointerCapture(e.pointerId); } catch (err) { return; }
    drag = { pointerId: e.pointerId, axis: s.axis, edge: s.edge, startSize: s.size, size: s.size, x: e.clientX, y: e.clientY };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onAbort);
    el.addEventListener('lostpointercapture', onAbort);
    window.addEventListener('keydown', onDragKey);
  });

  el.addEventListener('keydown', (e) => {
    if (drag) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endDrag(false); }
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const s = read();
    if (!s) return;
    const step = e.shiftKey ? 32 : 8;
    const sign = s.edge === 'end' ? 1 : -1;
    let next;
    switch (e.key) {
      case 'ArrowLeft': if (s.axis !== 'x') return; next = s.size - sign * step; break;
      case 'ArrowRight': if (s.axis !== 'x') return; next = s.size + sign * step; break;
      case 'ArrowUp': if (s.axis !== 'y') return; next = s.size - sign * step; break;
      case 'ArrowDown': if (s.axis !== 'y') return; next = s.size + sign * step; break;
      case 'Home': next = s.min; break;
      case 'End': next = s.max; break;
      case 'Enter': next = s.initial; break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
    next = clamp(next, s.min, s.max);
    if (next !== s.size) change(next, 'commit');
  });

  el.addEventListener('dblclick', (e) => {
    if (drag) return;
    const s = read();
    if (!s) return;
    e.preventDefault();
    e.stopPropagation();
    const next = clamp(s.initial, s.min, s.max);
    if (next !== s.size) change(next, 'commit');
  });

  sync();
  return sync;
}
module.exports={installPaneDivider};
