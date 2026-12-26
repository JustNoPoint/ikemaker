const styles = `
.pw-template-desk>section.pw-ref{grid-area:refs;grid-row:3;display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-rows:auto minmax(0,1fr);gap:4px;padding:3px;box-sizing:border-box;min-height:0;overflow:hidden}
.pw-template-desk>section.pw-ref>.pw-ref-bar{grid-column:1;grid-row:1;display:flex;align-items:center;gap:6px;min-width:0}
.pw-template-desk>section.pw-ref>.pw-ref-status{grid-column:2;grid-row:1;align-self:center}
.pw-template-desk>section.pw-ref>.pw-ref-grid{grid-column:1/-1;grid-row:2;display:grid;grid-template-columns:none;max-height:none;min-width:0;grid-auto-flow:column;grid-auto-columns:88px;gap:4px;overflow-x:auto;overflow-y:auto;min-height:0;align-content:start;align-self:stretch}
.pw-template-desk>section.pw-ref>.pw-ref-grid>*{box-sizing:border-box;width:88px;min-height:0}
.pw-template-desk>section.pw-ref .pw-ref-item img{min-height:0}
.pw-template-desk>div[data-pane-divider="pw-ref-height"]{grid-area:auto!important;position:absolute!important;left:0!important;width:100%!important;height:5px!important;cursor:row-resize!important;touch-action:none;z-index:6}
.pw-ref-dock-toggle{display:inline-flex;align-items:center;justify-content:center;width:22px;height:20px;padding:0;border:1px solid currentColor;border-radius:4px;background:transparent;color:inherit;cursor:grab;touch-action:none;user-select:none;flex:none}
.pw-ref-dock-toggle svg{width:12px;height:12px;fill:currentColor;pointer-events:none}
.pw-ref-dock-toggle.dragging{opacity:.55;cursor:grabbing}
`;

function referenceDock(doc, install, updateWidths, prefs) {
  var active = null, ROW_MIN = 48;
  var st = { pos: 'below', h: 128 };
  if (prefs) {
    const initial = prefs.read();
    st.pos = initial.referenceSide; st.h = initial.referenceHeight;
    prefs.onReset(()=>{st.pos='below';st.h=128;active?.refresh();});
  }
  var desks = new WeakMap();

  return function project(desk) {
    var prev = desks.get(desk);
    if (prev) { prev.refresh(); return prev; }
    var win = doc.defaultView;
    if(active)active.destroy();
    var preview=null;
    var refs = null, bar = null, toggle = null, roPager = null;
    var raf = 0, busy = false, drag = null, suppress = false;

    // Smallest dock that still shows one whole thumbnail with its caption above the scrollbar.
    function minH() {
      var grid = refs && refs.querySelector('.pw-ref-grid');
      return 16 + ROW_MIN + (bar ? bar.offsetHeight : 26) + (grid ? grid.offsetHeight - grid.clientHeight : 0);
    }
    function maxH() {
      var p = desk.querySelector(':scope > nav.contact-pager-above'), s = p && win.getComputedStyle(p);
      var pager = p ? p.offsetHeight + parseFloat(s.marginTop) + parseFloat(s.marginBottom) : 0;
      return Math.max(minH(), Math.floor(desk.clientHeight - pager - 10 - 100));
    }
    function clamp(h) { return Math.min(Math.max(minH(), Math.round(h)), maxH()); }
    function read() {
      if (!refs || !refs.isConnected) return null;
      return { axis: 'y', edge: st.pos === 'below' ? 'start' : 'end', size: clamp(preview ?? st.h), min: minH(), max: maxH(), initial: 128 };
    }
    function change(px, phase) {
      preview = phase === 'preview' ? px : null;
      if (phase === 'commit') {st.h = clamp(px); prefs?.patch({referenceHeight:st.h});}
      paint(clamp(preview ?? st.h));
      dividerSync();
    }
    var dividerSync = install(desk, 'pw-ref-height', 'reference thumbnails', read, change);

    function paint(h) {
      if (!refs) return;
      var grid = refs.querySelector('.pw-ref-grid');
      refs.style.setProperty('height', h + 'px', 'important');
      // Fewer rows can bring in the horizontal scrollbar, which raises the minimum, so settle once more.
      for (var pass = 0; grid && pass < 2; pass++) {
        if (pass) refs.style.setProperty('height', clamp(h) + 'px', 'important');
        var avail = grid.clientHeight - 4;
        var n = Math.max(1, Math.floor((avail + 4) / 87));
        // A single row gives up image height, never its caption, when the dock is short.
        grid.style.gridTemplateRows = 'repeat(' + n + ',' + (n > 1 ? 83 : Math.max(ROW_MIN, Math.min(83, avail))) + 'px)';
      }
      var d = desk.querySelector(':scope > div[data-pane-divider="pw-ref-height"]');
      if (d) d.style.top = (st.pos === 'below' ? refs.offsetTop - 5 : refs.offsetTop + refs.offsetHeight) + 'px';
    }

    function setPos(p) { if (st.pos !== p) { st.pos = p; prefs?.patch({referenceSide:p}); schedule(); } }
    function onEsc(e) { if (e.key === 'Escape' && drag) { e.preventDefault(); endDrag(true); } }
    function endDrag(cancel) {
      if (drag && toggle) { try { toggle.releasePointerCapture(drag.id); } catch (_) {} }
      drag = null;
      if (toggle) toggle.classList.remove('dragging');
      win.removeEventListener('keydown', onEsc, true);
      if (cancel) suppress = true;
    }
    function bind(t) {
      t.addEventListener('click', function (e) {
        if (suppress && e.detail) { suppress = false; return; }
        setPos(st.pos === 'below' ? 'above' : 'below');
      });
      t.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowUp') { e.preventDefault(); setPos('above'); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); setPos('below'); }
      });
      t.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        suppress = false;
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, active: false };
        try { t.setPointerCapture(e.pointerId); } catch (_) {}
        win.addEventListener('keydown', onEsc, true);
      });
      t.addEventListener('pointermove', function (e) {
        if (!drag || e.pointerId !== drag.id || drag.active) return;
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) >= 6) {
          drag.active = true;
          t.classList.add('dragging');
        }
      });
      t.addEventListener('pointerup', function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        var was = drag.active, y = e.clientY;
        endDrag(false);
        if (was) {
          suppress = true;
          var r = desk.getBoundingClientRect();
          setPos(y < r.top + r.height / 2 ? 'above' : 'below');
        }
      });
      t.addEventListener('lostpointercapture', function () { if (drag) endDrag(true); });
      t.addEventListener('pointercancel', function () { endDrag(true); });
    }
    function ensureToggle() {
      var b = refs.querySelector('.pw-ref-bar');
      if (!b) return;
      bar = b;
      var t = b.querySelector('.pw-ref-dock-toggle');
      if (!t) {
        t = doc.createElement('button');
        t.type = 'button';
        t.className = 'pw-ref-dock-toggle';
        t.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 .8 9.2 4.4H2.8Z"/><path d="M6 11.2 2.8 7.6h6.4Z"/></svg>';
        b.appendChild(t);
      }
      if (toggle !== t) { toggle = t; bind(t); }
      var above = st.pos === 'above';
      t.setAttribute('aria-label', above ? 'Move references below board' : 'Move references above board');
      t.setAttribute('aria-pressed', above ? 'true' : 'false');
      t.title = above ? 'References above (drag or click to move below)' : 'References below (drag or click to move above)';
    }

    function sync() {
      if (!desk.isConnected) { api.destroy(); return; }
      busy = true;
      refs = desk.querySelector(':scope > section.pw-ref');
      var above = st.pos === 'above';
      var board = desk.querySelectorAll(':scope > div.contact, :scope > [data-template-canvas]');
      if (!refs || !desk.clientHeight) {
        desk.style.removeProperty('grid-template-rows');
        board.forEach(function (el) { el.style.removeProperty('grid-row'); });
        if (roPager) { ro.unobserve(roPager); roPager = null; }
        dividerSync();
        busy = false;
        return;
      }
      desk.style.setProperty('grid-template-rows', above ? 'auto auto minmax(100px,1fr)' : 'auto minmax(100px,1fr) auto', 'important');
      refs.style.setProperty('grid-row', above ? '2' : '3', 'important');
      board.forEach(function (el) { el.style.setProperty('grid-row', above ? '3' : '2', 'important'); });
      ensureToggle();
      paint(clamp(preview ?? st.h));
      var p = desk.querySelector(':scope > nav.contact-pager-above');
      if (p !== roPager) {
        if (roPager) ro.unobserve(roPager);
        if (p) ro.observe(p);
        roPager = p;
      }
      dividerSync();
      updateWidths(desk);
      busy = false;
    }
    function schedule() {
      if (raf) return;
      raf = win.requestAnimationFrame(function () { raf = 0; sync(); });
    }

    var mo = new win.MutationObserver(function (muts) {
      if (busy) return;
      for (var i = 0; i < muts.length; i++) {
        var t = muts[i].target;
        if (t === desk || t === refs || (t.closest && t.closest('.pw-ref-bar'))) { schedule(); return; }
      }
    });
    mo.observe(desk, { childList: true, subtree: true });
    var ro = new win.ResizeObserver(function () { if (!busy) schedule(); });
    ro.observe(desk);

    var api = {
      refresh: sync,
      destroy: function () {
        if(active === api) active = null;
        mo.disconnect(); ro.disconnect();
        if (raf) win.cancelAnimationFrame(raf);
        endDrag(true);
        if (toggle) toggle.remove();
        desks.delete(desk);
      }
    };
    active = api;
    desks.set(desk, api);
    sync();
    return api;
  };
}

module.exports = { referenceDock, styles };