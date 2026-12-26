'use strict';

// Palette Layout: drag a source color to a destination index with the pointer. The browser's own drag and drop sends no wheel
// events while a button is held, so the page could not scroll. The host still does the placing (migrationPlace).

// Serialized into the page; it uses nothing from this module.
function paletteIndexDrag({ layout, sourceGrid, grid, colors, slots, revision, place, say }) {
  const EDGE = 36, cells = [...grid.children], sources = [...sourceGrid.children];
  const holds = index => { const slot = slots[index]; return slot?.kind === 'source' ? 'holds source ' + slot.sourceIndex : slot?.kind === 'empty' || !slot ? 'is empty' : 'is ' + slot.kind; };
  const placeOf = source => slots.findIndex(slot => slot?.kind === 'source' && slot.sourceIndex === source);
  const info = document.createElement('div'), rev = document.createElement('strong'), text = document.createElement('span');
  // The cells already say this to a screen reader, and a drag reports its end in the line below the source colors.
  info.className = 'palette-index-info'; info.setAttribute('aria-hidden', 'true');
  rev.textContent = 'Revision ' + revision; info.append(rev, text); layout.before(info);
  const rest = 'Point at a color to see its index.';
  const describe = cell => {
    const source = sources.indexOf(cell), destination = cells.indexOf(cell);
    if (source >= 0) { const at = placeOf(source); return 'Source ' + source + (source === 0 ? ' · locked' : at < 0 ? ' · not placed' : ' · now at destination ' + at); }
    return destination < 0 ? rest : 'Destination ' + destination + ' ' + holds(destination) + (destination === 0 ? ' · locked' : '');
  };
  let drag = null, frame = 0, swallow = false;
  text.textContent = rest;
  const point = event => { if (!drag) text.textContent = describe(event.target.closest?.('button')); };
  for (const area of [sourceGrid, grid]) {
    area.addEventListener('pointerover', point); area.addEventListener('focusin', point);
    area.addEventListener('pointerleave', () => { if (!drag) text.textContent = rest; });
  }
  const badge = document.createElement('div'); badge.className = 'palette-index-badge'; badge.setAttribute('aria-hidden', 'true');
  const swatch = document.createElement('i'), label = document.createElement('b'); badge.append(swatch, label);

  const aim = () => {
    const under = document.elementFromPoint(drag.x, drag.y)?.closest('button'), at = cells.indexOf(under), target = at > 0 ? at : -1;
    if (target !== drag.target) {
      cells[drag.target]?.classList.remove('palette-index-target'); cells[target]?.classList.add('palette-index-target'); drag.target = target;
    }
    const words = target > 0 ? 'Source ' + drag.source + ' → destination ' + target + ' · it ' + holds(target)
      : at === 0 ? 'Source ' + drag.source + ' · index 0 is locked' : 'Source ' + drag.source + ' · choose a destination';
    text.textContent = words; label.textContent = words;
    const size = badge.getBoundingClientRect();
    badge.style.left = Math.max(4, Math.min(innerWidth - size.width - 4, drag.x + 16)) + 'px';
    badge.style.top = (drag.y + 20 + size.height > innerHeight ? drag.y - size.height - 12 : drag.y + 20) + 'px';
  };
  // Hold the color near the top or bottom edge to scroll. The wheel scrolls as usual.
  const edge = now => {
    frame = 0;
    if (!drag?.moved) return;
    const passed = Math.min(120, now - (drag.time ?? now)); drag.time = now;
    for (let box = grid.parentElement; box; box = box.parentElement) {
      const root = box === document.documentElement;
      if (box === document.body || box.scrollHeight <= box.clientHeight + 1 || !root && !/auto|scroll/.test(getComputedStyle(box).overflowY)) continue;
      const area = root ? { top: 0, bottom: innerHeight } : box.getBoundingClientRect(), top = Math.max(0, area.top), bottom = Math.min(innerHeight, area.bottom);
      const depth = drag.y < top + EDGE ? drag.y - top - EDGE : drag.y > bottom - EDGE ? drag.y - bottom + EDGE : 0;
      // Up to 600 pixels a second, however fast this page can draw.
      const before = box.scrollTop, step = Math.max(-1, Math.min(1, depth / EDGE)) * 0.6 * passed;
      if (step) box.scrollTop += step < 0 ? Math.min(-1, step) : Math.max(1, step);
      if (box.scrollTop !== before) { aim(); break; }
    }
    frame = requestAnimationFrame(edge);
  };
  const finish = (drop, why) => {
    if (!drag) return;
    const { source, target, moved, button, id } = drag;
    cells[target]?.classList.remove('palette-index-target'); button.classList.remove('palette-index-held'); badge.remove();
    document.documentElement.classList.remove('palette-index-dragging');
    cancelAnimationFrame(frame); frame = 0; drag = null; globalThis.paletteIndexDragActive = false; text.textContent = rest;
    for (const [type, run, options] of listeners) removeEventListener(type, run, options);
    try { button.releasePointerCapture(id); } catch { /* Already released. */ }
    if (moved) {
      // The release also makes a click. It must not select a color or place it again.
      swallow = true; setTimeout(() => { swallow = false; }, 0);
      if (drop && target > 0 && grid.isConnected) place(source, target);
      else say(why || 'Source ' + source + ' was not moved.');
    }
    dispatchEvent(new Event('palette-index-drag-end'));
  };
  const mine = event => drag && event.pointerId === drag.id;
  const listeners = [
    ['pointermove', event => {
      if (!mine(event)) return;
      if (!(event.buttons & 1)) return finish(false);
      drag.x = event.clientX; drag.y = event.clientY;
      if (!drag.moved) {
        if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 5) return;
        drag.moved = true; drag.button.classList.add('palette-index-held'); document.documentElement.classList.add('palette-index-dragging');
        swatch.style.background = 'rgb(' + colors[drag.source].slice(0, 3).join(',') + ')'; document.body.append(badge); frame = requestAnimationFrame(edge);
      }
      aim();
    }, true],
    ['pointerup', event => { if (mine(event)) { drag.x = event.clientX; drag.y = event.clientY; if (drag.moved) aim(); finish(true); } }, true],
    ['pointercancel', event => { if (mine(event)) finish(false, 'The drag was canceled. Nothing was moved.'); }, true],
    ['blur', () => finish(false, 'The drag was canceled. Nothing was moved.'), false],
    ['keydown', event => { if (event.key === 'Escape' && drag?.moved) { event.preventDefault(); event.stopImmediatePropagation(); finish(false, 'The drag was canceled. Nothing was moved.'); } }, true],
    ['scroll', () => { if (drag?.moved) aim(); }, true]
  ];
  sourceGrid.addEventListener('pointerdown', event => {
    const button = event.target.closest('button'), source = sources.indexOf(button);
    if (drag || source <= 0 || event.button !== 0 || !event.isPrimary || event.pointerType === 'touch') return;
    drag = { id: event.pointerId, source, button, target: -1, moved: false, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY };
    globalThis.paletteIndexDragActive = true;
    try { button.setPointerCapture(event.pointerId); } catch { /* The window listeners still follow the pointer. */ }
    for (const [type, run, options] of listeners) addEventListener(type, run, options);
  });
  layout.addEventListener('click', event => { if (swallow) { swallow = false; event.preventDefault(); event.stopImmediatePropagation(); } }, true);
}

function styles() {
  const blue = 'color-mix(in srgb,#1f8bff 72%,var(--vscode-foreground,#888))';
  return `.palette-index-info{line-height:1.4;margin:2px 0;position:sticky;top:0;z-index:6;background:var(--vscode-sideBar-background,#252526);font-variant-numeric:tabular-nums}
.palette-index-info>*{display:block}
/* Always two lines high: a longer text must not move the grid under the pointer. */
.palette-index-info span{height:2.8em;overflow:hidden}
.palette-index-badge{position:fixed;z-index:10000;pointer-events:none;display:flex;gap:6px;align-items:center;max-width:320px;padding:4px 8px;border:2px solid ${blue};border-radius:4px;background:var(--vscode-editor-background,#1e1e1e);color:var(--vscode-foreground,#ccc)}
.palette-index-badge i{flex:none;width:16px;height:16px;border:1px solid var(--vscode-foreground,#ccc)}
html .dual-palette-grid button.palette-index-target.palette-index-target{outline:3px solid ${blue}!important;outline-offset:0;box-shadow:inset 0 0 0 1px #fff,inset 0 0 0 2px #000!important;z-index:5}
html .dual-palette-grid button.palette-index-held.palette-index-held{outline:3px dashed ${blue}!important;z-index:5}
html.palette-index-dragging,html.palette-index-dragging *{cursor:grabbing!important;user-select:none!important}`;
}

module.exports = { paletteIndexDrag, styles };
