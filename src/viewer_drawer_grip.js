// mountDrawerGrip(root, api) -> sync()
// Self-contained: all state lives on root.__drawerGrip and is re-read from api.
function mountDrawerGrip(root, api) {
  var ZONES = ['left', 'right', 'top', 'bottom', 'center'];
  var STEP = 10;
  var STEP_SHIFT = 30;
  var SLOP = 4;
  var MIN_FALLBACK = 80;
  var MAX_FALLBACK = 8192;

  if (!root || typeof root.appendChild !== 'function') return function () { return null; };
  if (root.__drawerGrip) return root.__drawerGrip.sync;

  api = api || {};

  function mk(tag, attrs, text) {
    var n = document.createElement(tag), k;
    for (k in attrs) if (attrs[k] != null) n.setAttribute(k, String(attrs[k]));
    if (text != null) n.textContent = text;
    return n;
  }
  function num(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function zn(v) { return ZONES.indexOf(v) >= 0 ? v : 'center'; }
  function read() {
    var s = null;
    s = api.read();
    return s && typeof s === 'object' ? s : {};
  }
  function call(name, arg) {
    var fn = api && api[name];
    if (typeof fn !== 'function') return null;
    return fn.call(api, arg);
  }
  // Positive growth toward the workspace centre side (left/top/center), negative toward right/bottom.
  // Axis 'y' with zone left/right/center is a temporary stack below, so it is negative.
  function dir(zone, axis) {
    if (axis === 'y') return zone === 'top' ? 1 : -1;
    return zone === 'right' ? -1 : 1;
  }
  function clamp(px) { return Math.min(st.hi, Math.max(st.lo, Math.round(px))); }

  var box = mk('div', { role: 'toolbar', 'aria-label': 'Drawer Pane Controls' });
  var toggle = mk('button', { type: 'button', 'data-drawer': 'toggle', 'aria-label': 'Collapse Pane', 'aria-pressed': 'false' }, '\u25E7');
  var zoneSel = mk('select', { 'data-drawer': 'zone', 'aria-label': 'Move Pane' });
  var reset = mk('button', { type: 'button', 'data-drawer': 'reset', 'aria-label': 'Reset Layout' }, '\u27F2');
  var move = mk('button', { type: 'button', 'data-drawer': 'move', 'aria-label': 'Move Pane', 'aria-roledescription': 'Drag handle', draggable: 'false' }, '\u2725');
  var grip = mk('span', { 'data-drawer': 'resize', role: 'separator', tabindex: '0', 'aria-label': 'Resize Pane', 'aria-orientation': 'vertical' }, '\u2194');
  for (var i = 0; i < ZONES.length; i++) {
    zoneSel.appendChild(mk('option', { value: ZONES[i] }, ZONES[i].charAt(0).toUpperCase() + ZONES[i].slice(1)));
  }
  function icon(button, path) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const shape = document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 16 16');
    svg.setAttribute('aria-hidden','true');
    shape.setAttribute('d',path);
    shape.setAttribute('stroke','currentColor');
    shape.setAttribute('stroke-width','1.6');
    shape.setAttribute('fill','none');
    svg.append(shape);
    button.replaceChildren(svg);
  }
  icon(toggle,'M2 2H14V14H2Z M5 2V14 M8 5L11 8L8 11');
  icon(reset,'M2 2V7H7 M2 7A6 6 0 1 1 3 12');
  icon(move,'M8 1V15 M5 4L8 1L11 4 M5 12L8 15L11 12 M1 8H15 M4 5L1 8L4 11 M12 5L15 8L12 11');
  box.appendChild(toggle);
  box.appendChild(zoneSel);
  box.appendChild(move);
  box.appendChild(reset);
  box.appendChild(grip);
  root.appendChild(box);

  var st = {
    api: api, drag: null, noClick: false, axis: 'x', zone: 'center',
    size: MIN_FALLBACK, lo: MIN_FALLBACK, hi: MAX_FALLBACK, collapsed: false,
    sync: sync, els: { box: box, toggle: toggle, zone: zoneSel, reset: reset, move: move, grip: grip }
  };
  root.__drawerGrip = st;

  function sync() {
    var s = read();
    st.axis = s.axis === 'y' ? 'y' : 'x';
    st.zone = zn(s.zone);
    st.collapsed = !!s.collapsed;
    st.lo = Math.max(0, Math.round(num(s.min, MIN_FALLBACK)));
    st.hi = Math.max(st.lo + STEP, Math.round(num(s.max, MAX_FALLBACK)));
    st.size = clamp(num(s.size, st.lo));

    toggle.setAttribute('aria-pressed', st.collapsed ? 'true' : 'false');
    toggle.setAttribute('aria-label', st.collapsed ? 'Reopen Pane' : 'Collapse Pane');
    toggle.title = st.collapsed ? 'Reopen drawer pane' : 'Collapse drawer pane';
    toggle.setAttribute('aria-expanded', String(!st.collapsed));

    zoneSel.hidden = st.collapsed;
    move.hidden = st.collapsed;
    reset.hidden = st.collapsed;
    grip.hidden = st.collapsed;

    zoneSel.value = zn(s.savedZone == null ? s.zone : s.savedZone);
    zoneSel.title = 'Move pane to left, right, top, bottom or center';
    move.title = 'Move pane \u2014 drag to another zone and release to drop, or click to use the Move Pane list';
    reset.title = 'Reset layout to default position and size';

    grip.textContent = st.axis === 'y' ? '\u2195' : '\u2194';
    grip.setAttribute('aria-orientation', st.axis === 'y' ? 'horizontal' : 'vertical');
    grip.setAttribute('aria-valuemin', String(st.lo));
    grip.setAttribute('aria-valuemax', String(st.hi));
    grip.setAttribute('aria-valuenow', String(st.size));
    grip.setAttribute('aria-valuetext', st.size + ' px');
    grip.setAttribute('aria-label', 'Resize Pane (' + (st.axis === 'y' ? 'height' : 'width') + ')');
    grip.title = 'Resize pane \u2014 drag the grip, or press arrow keys: ' + STEP + ' px steps, ' + STEP_SHIFT + ' px with Shift';
    return s;
  }

  function begin(e, el, kind) {
    if (st.drag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    var s = read(), start = clamp(num(s.size, st.lo));
    st.drag = {
      kind: kind, el: el, id: e.pointerId, zone: zn(kind==='resize' ? s.resizeZone||s.zone : s.zone),
      axis: s.axis === 'y' ? 'y' : 'x', x: e.clientX, y: e.clientY,
      start: start, last: kind === 'resize' ? start : null, moved: false, done: false
    };
    st.noClick = false;
    try { el.setPointerCapture(e.pointerId); } catch (err) { st.drag = null; return; }
    el.focus({ preventScroll: true });
  }

  // commit false = Escape, lost capture or cancel: clear preview/hint, persist nothing.
  function end(d, commit) {
    if (!d || d.done) return;
    d.done = true;
    if (st.drag === d) st.drag = null;
    try { if (d.el.hasPointerCapture && d.el.hasPointerCapture(d.id)) d.el.releasePointerCapture(d.id); } catch (e) {}
    if (d.kind === 'move') {
      st.noClick = d.moved;
      call('hint', null);
      if (commit && d.moved && d.last && d.last !== d.zone) call('setZone', d.last);
    } else {
      call('preview', null);
      if (commit && d.moved && typeof d.last === 'number' && d.last !== d.start) call('resize', d.last);
    }
    sync();
  }

  function onMove(e) {
    var d = st.drag;
    if (!d || d.id !== e.pointerId) return;
    if (e.cancelable) e.preventDefault();
    var dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && dx > -SLOP && dx < SLOP && dy > -SLOP && dy < SLOP) return;
    d.moved = true;
    if (d.kind === 'move') {
      var z = null;
      if (typeof api.zoneAt === 'function') {
        var target = api.zoneAt(e.clientX, e.clientY);
        if (ZONES.includes(target)) z = target;
      }
      if (z !== d.last) { d.last = z; call('hint', z); }
    } else {
      var px = clamp(d.start + (d.axis === 'y' ? dy : dx) * dir(d.zone, d.axis));
      if (px !== d.last) { d.last = px; call('preview', px); }
    }
  }

  function onUp(e) {
    var d = st.drag;
    if (d && d.id === e.pointerId) end(d, true);
  }
  function onCancel(e) {
    var d = st.drag;
    if (d && d.id === e.pointerId) { if (d.kind === 'move') st.noClick = true; end(d, false); }
  }
  function onLost(e) {
    var d = st.drag;
    if (d && d.id === e.pointerId) end(d, false);
  }
  function onGripDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.cancelable) e.preventDefault();
    begin(e, grip, 'resize');
    try { grip.focus({ preventScroll: true }); } catch (err) { grip.focus(); }
  }

  // Keys never reach editor shortcut handlers; defaults stay native except where consumed.
  function onKeyDown(e) {
    var k = e.key, d = st.drag;
    if (d && (k === 'Escape' || k === 'Esc')) {
      e.preventDefault();
      if (d.kind === 'move') st.noClick = true;
      end(d, false);
    } else if (e.target === grip && !st.collapsed) {
      var step = e.shiftKey ? STEP_SHIFT : STEP, axis = read().axis === 'y' ? 'y' : 'x', zone = zn(read().resizeZone||read().zone), v = 0;
      if (axis === 'x') v = k === 'ArrowRight' ? 1 : k === 'ArrowLeft' ? -1 : 0;
      else v = k === 'ArrowDown' ? 1 : k === 'ArrowUp' ? -1 : 0;
      if (v) {
        e.preventDefault();
        call('resize', clamp(num(read().size, st.lo) + v * dir(zone, axis) * step));
        sync();
      }
    }
    e.stopPropagation();
  }

  toggle.addEventListener('click', function (e) { e.stopPropagation(); call('toggle'); sync(); });
  reset.addEventListener('click', function (e) { e.stopPropagation(); call('reset'); sync(); });
  zoneSel.addEventListener('change', function (e) { e.stopPropagation(); call('setZone', zoneSel.value); sync(); });


  // Click without movement is the keyboard equivalent of the drag: jump to the zone list.
  move.addEventListener('click', function (e) {
    e.stopPropagation();
    if (st.noClick && e.detail) { st.noClick = false; return; }
    if (st.drag) return;
    if (!st.collapsed) { try { zoneSel.focus({ preventScroll: true }); } catch (err) { zoneSel.focus(); } }
  });

  move.addEventListener('pointerdown', function (e) { begin(e, move, 'move'); });
  move.addEventListener('pointermove', onMove);
  move.addEventListener('pointerup', onUp);
  move.addEventListener('pointercancel', onCancel);
  move.addEventListener('lostpointercapture', onLost);

  grip.addEventListener('pointerdown', onGripDown);
  grip.addEventListener('pointermove', onMove);
  grip.addEventListener('pointerup', onUp);
  grip.addEventListener('pointercancel', onCancel);
  grip.addEventListener('lostpointercapture', onLost);

  box.addEventListener('keydown', onKeyDown);
  box.addEventListener('keyup', function (e) { e.stopPropagation(); });

  sync();
  return sync;
}
module.exports = { mountDrawerGrip };
