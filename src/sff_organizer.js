'use strict';

// SFF Inspector "Organizer": every sprite as one compact "group, index" column, in archive order or the Viewer's view order.
// It highlights and opens sprites through the Viewer's own selection. Its arrows change only the Viewer's existing
// view-order draft; nothing here marks, filters, saves or writes the archive.
const ROW = 19;

function style() {
  return `
#right1 .sff-organizer{padding:4px;min-width:0}
#right1 .sff-organizer [role=listbox]{height:clamp(160px,62vh,900px);overflow:auto;overscroll-behavior:contain;border:1px solid var(--vscode-panel-border);background:var(--vscode-editor-background);color:var(--vscode-editor-foreground,var(--vscode-foreground));font-variant-numeric:tabular-nums;position:relative;user-select:none}
#right1 .sff-organizer [role=listbox]:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:-2px}
#right1 .sff-organizer [role=option]{position:absolute;left:0;right:0;height:${ROW}px;line-height:${ROW}px;padding:0 6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:default;border-left:3px solid transparent;box-sizing:border-box}
#right1 .sff-organizer [role=option] small{margin-left:8px;color:var(--vscode-descriptionForeground,inherit)}
#right1 .sff-organizer [role=option][data-marked]{border-left-color:var(--vscode-charts-yellow,#d7ba7d);font-weight:600}
#right1 .sff-organizer [role=option][aria-current]{background:var(--vscode-list-inactiveSelectionBackground,var(--vscode-toolbar-hoverBackground))}
#right1 .sff-organizer [role=option][aria-selected=true]{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
#right1 .sff-organizer [role=option][aria-selected=true] small{color:inherit}
#right1 .sff-organizer [role=option][aria-selected=true]{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
#right1 .sff-organizer [role=option][aria-current]::after{content:"\\25C0";position:absolute;right:6px;font-size:9px;color:var(--vscode-focusBorder)}
#right1 .sff-organizer p{margin:3px 0;font-size:11px;color:var(--vscode-descriptionForeground,var(--vscode-foreground));overflow-wrap:anywhere}
#right1 .sff-organizer .sff-organizer-order{margin:0 0 3px;font-weight:600;color:var(--vscode-foreground)}
#right1 .sff-organizer .sff-organizer-order[data-draft]{color:var(--vscode-editorWarning-foreground,var(--vscode-foreground))}
#right1 .sff-organizer [role=toolbar]{display:flex;flex-wrap:wrap;gap:2px;margin:0 0 3px}
#right1 .sff-organizer [role=toolbar] button{display:inline-flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-width:28px;min-height:26px;padding:2px 3px;font-size:10px;line-height:1.1}
#right1 .sff-organizer [role=toolbar] button[hidden]{display:none}
@media(max-height:520px){#right1 .sff-organizer [role=toolbar]{gap:1px;margin:0 0 2px}#right1 .sff-organizer [role=toolbar] button{flex-direction:row;min-width:22px;min-height:22px;padding:1px 3px;font-size:10px}#right1 .sff-organizer [role=toolbar] button svg{width:16px;height:16px}#right1 .sff-organizer [role=toolbar] button[data-move] span,#right1 .sff-organizer [role=toolbar] button[data-palettes] span{display:none}#right1 .sff-organizer .sff-organizer-order{margin:0 0 1px}}
#right1 .sff-organizer [role=toolbar] button svg{width:18px;height:18px;pointer-events:none}
#right1 .sff-organizer [role=toolbar] button:disabled{opacity:.4}
html[data-ikm-action-labels=icons] #right1 .sff-organizer [role=toolbar] button[data-move] span{display:none}
body[data-viewer-colors=off] #right1 .sff-organizer [role=toolbar] svg{filter:grayscale(1)}
#right1 .sff-organizer [role=toolbar] button[data-palettes]{margin-inline-start:auto}
#right1 .sff-organizer [role=toolbar] button[data-palettes][aria-pressed=true]{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}
html[data-ikm-action-labels=icons] #right1 .sff-organizer [role=toolbar] button[data-palettes] span{display:none}
@media(forced-colors:active){#right1 .sff-organizer [role=toolbar] svg *{fill:ButtonText;stroke:ButtonText}#right1 .sff-organizer [role=option][aria-selected=true]{background:Highlight;color:HighlightText}#right1 .sff-organizer [role=option][aria-current]{outline:1px solid Highlight;outline-offset:-1px}}
`;
}

function mount(doc, host, rowHeight) {
  const panel = doc.getElementById('organizerPanel');
  if (!panel) return;
  const sprites = host.sprites, seen = new Set(), repeated = new Set();
  for (const sprite of sprites) {
    const id = sprite.group + ',' + sprite.number;
    if (seen.has(id)) repeated.add(id); else seen.add(id);
  }
  const node = (tag, text) => { const element = doc.createElement(tag); if (text) element.textContent = text; return element; };
  const list = node('div'), space = node('div'), status = node('p'), notice = node('p');
  list.id = 'sffOrganizerList';
  list.tabIndex = 0;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Sprites in archive order: group, index');
  space.setAttribute('role', 'presentation');
  space.style.height = sprites.length * rowHeight + 'px';
  let view = sprites, mode = 'sprites';
  notice.setAttribute('role', 'status');
  list.append(space);
  const heading = node('p'), tools = node('div'), buttons = new Map();
  heading.className = 'sff-organizer-order';
  tools.setAttribute('role', 'toolbar');
  tools.setAttribute('aria-label', 'View order (the archive is not changed)');
  const arrow = (color, turn, extra) => '<svg viewBox="0 0 18 18" aria-hidden="true" focusable="false"><path transform="' + (turn ? 'rotate(180 9 9)' : '') + '" d="M9 1 16 8H12V16H6V8H2Z" fill="' + color + '" stroke="#fff" stroke-width=".8"/>' + (extra || '') + '</svg>';
  const bar = y => '<path d="M2 ' + y + 'H16" stroke="#3794ff" stroke-width="2.4"/>';
  const words = text => '<text x="9" y="17.5" text-anchor="middle" font-size="' + (text.length > 2 ? 5.2 : 7.5) + '" font-weight="700" fill="#fff" stroke="#000" stroke-width="1.8" paint-order="stroke">' + text + '</text>';
  const action = (kind, label, caption, icon, run) => {
    const button = node('button');
    button.type = 'button';
    if (icon) { button.dataset.move = kind; button.innerHTML = icon; }
    button.append(node('span', caption));
    button.setAttribute('aria-label', label);
    button.title = label;
    button.onclick = run;
    buttons.set(kind, { button, label });
    tools.append(button);
  };
  const move = kind => () => change(order => order.move(kind, view[at]));
  action('up', 'Move up one', 'Up', arrow('#3794ff'), move('up'));
  action('down', 'Move down one', 'Down', arrow('#3794ff', true), move('down'));
  action('up10', 'Move up ten', 'Up 10', arrow('#e5484d', false, words('10')), move('up10'));
  action('down10', 'Move down ten', 'Down 10', arrow('#e5484d', true, words('10')), move('down10'));
  action('top', 'Move to top', 'Top', arrow('#3794ff', false, bar(1.4)), move('top'));
  action('bottom', 'Move to bottom', 'Bottom', arrow('#3794ff', true, bar(16.6)), move('bottom'));
  action('auto', 'Auto: sort the view by group, index', 'Auto', arrow('#d7a22a', false, words('AUTO')), move('auto'));
  action('undo', 'Undo last view-order move', 'Undo', '', () => change(order => order.undo()));
  action('review', 'Review and apply the view draft', 'Review…', '', () => change(order => order.review(), true));
  action('discard', 'Discard the unapplied view draft', 'Discard draft', '', () => change(order => order.discard()));
  action('archive', 'Review a change to the physical archive order', 'Archive order…', '', () => change(order => order.archive(), true));
  const paletteIcon = '<svg viewBox="0 0 18 18" aria-hidden="true" focusable="false"><path d="M9 1.5C4.8 1.5 1.5 4.6 1.5 8.6c0 3.9 3.1 6.9 7 6.9 1.2 0 1.8-.7 1.8-1.5 0-1-1-1.3-1-2.3 0-.9.7-1.5 1.6-1.5H13c2.2 0 3.5-1.2 3.5-3.2C16.5 3.6 13.2 1.5 9 1.5Z" fill="#c9a66b" stroke="#fff" stroke-width=".8"/><circle cx="5" cy="7.5" r="1.4" fill="#e5484d"/><circle cx="8" cy="4.8" r="1.4" fill="#3794ff"/><circle cx="12" cy="5" r="1.4" fill="#46b36b"/><circle cx="4.8" cy="11" r="1.4" fill="#d7a22a"/></svg>';
  const paletteButton = node('button'), returnButton = node('button', 'Use sprite palette');
  paletteButton.type = returnButton.type = 'button';
  paletteButton.dataset.palettes = 'switch';
  paletteButton.innerHTML = paletteIcon;
  paletteButton.append(node('span', 'Palettes'));
  returnButton.dataset.paletteReturn = '';
  returnButton.hidden = true;
  returnButton.title = 'Stop the palette preview and show the sprite\u2019s own palette';
  tools.append(returnButton, paletteButton);
  panel.append(heading, tools, list, status, notice);
  // Browser focus scrolling ignores the pinned Inspector header, so a focused button is moved clear of it.
  tools.addEventListener('focusin', event => {
    const clear = () => {
      const pinned = header();
      if (!pinned || pinned.dataset.pinned !== 'true' || !event.target.isConnected || !event.target.matches(':focus-visible')) return;
      const over = pinned.getBoundingClientRect().bottom - event.target.getBoundingClientRect().top;
      if (over > 0) rail.scrollTop -= Math.ceil(over) + 2;
    };
    clear();
    for (const delay of [0, 120]) setTimeout(() => doc.defaultView.requestAnimationFrame(clear), delay);
  });
  function refreshTools() {
    const order = host.viewOrder?.();
    tools.hidden = !order;
    const state = order?.state() || { label: 'Archive order (physical)' };
    const palettesShown = mode === 'palettes';
    heading.textContent = palettesShown ? 'Embedded palettes \u00b7 highlight only' : state.label;
    heading.toggleAttribute('data-draft', Boolean(state.dirty) && !palettesShown);
    list.setAttribute('aria-label', palettesShown ? 'Embedded palettes: group, index. Enter previews on the current sprite' : 'Sprites, ' + state.label + ': group, index');
    refreshPalettes();
    if (!order) return;
    for (const [kind, { button, label }] of buttons) {
      const reason = palettesShown ? 'Sprite order tools do not apply to palettes.' : kind === 'undo' ? (state.undo ? '' : 'No view-order move to undo.') : kind === 'review' || kind === 'discard' ? (state.dirty ? '' : 'No unapplied view draft.') :
        kind === 'archive' ? '' : order.refusal(kind, view[at]);
      button.disabled = Boolean(reason);
      button.hidden = palettesShown;
      button.title = reason ? label + ': ' + reason : label + (kind === 'auto' ? ' (all rows)' : /^(up|down|top|bottom)/.test(kind) ? ' (' + order.moves(view[at]) + ')' : '');
    }
  }
  // The palette switch is available only when the palette inspector has exact embedded slots.
  function refreshPalettes() {
    const count = paletteSlots().length, palettesShown = mode === 'palettes';
    const label = palettesShown ? 'Show the sprite list' : count ? 'Show the embedded palette list (preview only)' : 'No embedded palettes in this SFF';
    paletteButton.disabled = !count && !palettesShown;
    paletteButton.setAttribute('aria-pressed', String(palettesShown));
    paletteButton.setAttribute('aria-label', label);
    paletteButton.title = label;
    const wasReturn = !returnButton.hidden;
    returnButton.hidden = !host.previewing?.();
    if (wasReturn !== !returnButton.hidden && shown()) exposeSoon();
  }
  // Palettes are previewed through the palette inspector's own exact-slot logic; nothing is written.
  const paletteSlots = () => host.palette?.()?.slots() || [];
  const giveBack = () => {
    const inspector = host.palette?.();
    if (!inspector) return '';
    const refusal = inspector.useSprite();
    sync();
    return refusal || (host.attached?.() ? 'Back to the sprite\u2019s own palette.' : 'Palette preview cleared.');
  };
  returnButton.onclick = () => { notice.textContent = giveBack(); };
  const saved = { sprites: null, palettes: null };
  const identity = () => mode === 'palettes' ? host.palette?.()?.current() : host.selected();
  // Changes the list without touching the other list's highlight, scroll or the view-order draft.
  function switchTo(next) {
    saved[mode] = { item: view[at], top: list.scrollTop };
    mode = next;
    view = [];
    at = -1;
    adopt();
    const back = saved[mode];
    at = back?.item ? view.indexOf(back.item) : -1;
    shownSprite = identity();
    current = position();
    if (at < 0) at = current;
    list.scrollTop = back ? back.top : 0;
  }
  function setMode(next) {
    if (next === mode) return;
    if (next === 'palettes' && !paletteSlots().length) { notice.textContent = 'This SFF has no embedded palettes.'; return; }
    switchTo(next);
    notice.textContent = '';
    sync();
    expose();
  }
  paletteButton.onclick = () => { setMode(mode === 'palettes' ? 'sprites' : 'palettes'); paletteButton.focus({ preventScroll: true }); };

  // Every action keeps the highlighted sprite highlighted and in sight.
  function change(run, leaves) {
    const order = host.viewOrder?.();
    if (!order) return;
    const held = doc.activeElement, message = run(order) || '';
    sync();
    notice.textContent = message;
    if (leaves && !message) return;
    expose();
    if (tools.contains(held) && held.disabled) list.focus({ preventScroll: true });
  }
  function adopt() {
    const order = host.viewOrder?.(), next = mode === 'palettes' ? paletteSlots().map(slot => host.palettes[slot]) : order ? order.items() : sprites;
    if (next.length === view.length && next.every((sprite, index) => sprite === view[index])) return;
    const sprite = view[at];
    view = next;
    at = sprite ? view.indexOf(sprite) : -1;
    space.textContent = '';
    space.style.height = view.length * rowHeight + 'px';
    kept.clear();
  }

  let at = -1, current = -1;
  // Elements are kept while their row stays near the view: a double-click needs the same element twice.
  const kept = new Map();
  const position = () => mode === 'palettes' ? view.findIndex(palette => palette.index === host.palette?.()?.current()) : view.indexOf(host.selected());
  const repeatedPalettes = new Set();
  { const found = new Set(); for (const palette of host.palettes || []) { const id = palette.group + ',' + palette.number; if (found.has(id)) repeatedPalettes.add(id); else found.add(id); } }
  let shownSprite;
  const shown = () => list.clientHeight > 0;
  function draw() {
    if (!shown()) return;
    const first = Math.max(0, Math.floor(list.scrollTop / rowHeight) - 8);
    const last = Math.min(view.length, Math.ceil((list.scrollTop + list.clientHeight) / rowHeight) + 8);
    const rows = [];
    for (let index = first; index < last; index += 1) rows.push(index);
    // The highlighted row stays in the page so assistive technology can follow it.
    if (at >= 0 && (at < first || at >= last)) rows.push(at);
    for (const [index, row] of kept) if (!rows.includes(index)) { row.remove(); kept.delete(index); }
    for (const index of rows) {
      const sprite = view[index], id = sprite.group + ',' + sprite.number, row = kept.get(index) || node('div', sprite.group + ', ' + sprite.number);
      const palette = mode === 'palettes', marked = !palette && host.marked.has(sprite.index), twin = (palette ? repeatedPalettes : repeated).has(id);
      if (twin && !row.firstElementChild) row.append(node('small', '#' + sprite.index));
      row.id = 'sffOrganizerRow' + index;
      row.dataset.position = String(index);
      row.style.top = index * rowHeight + 'px';
      row.setAttribute('role', 'option');
      row.setAttribute('aria-setsize', String(view.length));
      row.setAttribute('aria-posinset', String(index + 1));
      row.setAttribute('aria-selected', String(index === at));
      row.setAttribute('aria-label', (palette ? 'Palette ' : 'Sprite ') + sprite.group + ', ' + sprite.number + (twin ? ', duplicate, archive ' + (palette ? 'slot ' : 'position ') + sprite.index : '') +
        (marked ? ', marked' : '') + (index === current ? (palette ? ', shown on the current sprite' : ', shown') : ''));
      if (index === current) row.setAttribute('aria-current', 'true'); else row.removeAttribute('aria-current');
      row.toggleAttribute('data-marked', marked);
      if (!kept.has(index)) { kept.set(index, row); space.append(row); }
    }
    if (at >= 0) list.setAttribute('aria-activedescendant', 'sffOrganizerRow' + at);
    else list.removeAttribute('aria-activedescendant');
  }
  function reveal(index) {
    if (index < 0 || !shown()) return;
    const top = index * rowHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (top + rowHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + rowHeight - list.clientHeight;
  }
  // The Inspector header stays on top while the sidebar scrolls, so the list is kept short enough to fit under it.
  const rail = panel.parentElement, header = () => rail.querySelector('.sff-inspector-header');
  const covered = () => {
    const top = header();
    return (parseFloat(doc.defaultView.getComputedStyle(rail).paddingTop) || 0) + (top?.dataset.pinned === 'true' ? top.offsetHeight : 0);
  };
  function fit() {
    if (!shown()) return;
    const above = list.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    const limit = Math.floor(Math.max(rowHeight * 2 + 2, rail.clientHeight - covered() - above - 4)) + 'px';
    if (list.style.maxHeight !== limit) list.style.maxHeight = limit;
  }
  // Scrolls the sidebar and page only when the highlighted row cannot really be seen.
  function expose() {
    if (!shown()) return;
    fit();
    reveal(at);
    draw();
    const row = kept.get(at);
    if (!row) return;
    // Heading, an arrow, the list top and the whole highlighted row must each really be hit-testable.
    const seenAt = (element, edge) => {
      const box = element.getBoundingClientRect();
      return box.height > 0 && element.contains(doc.elementFromPoint(box.left + Math.min(6, box.width / 2), edge === 'top' ? box.top + 2 : box.bottom - 2));
    };
    const buttons = [...tools.querySelectorAll('button')].filter(button => button.offsetParent);
    const whole = [heading, ...buttons, list].every(element => seenAt(element, 'top')) && seenAt(heading, 'bottom');
    const x = row.getBoundingClientRect().left + Math.min(20, row.getBoundingClientRect().width / 2), box = row.getBoundingClientRect();
    if (whole && [box.top + 2, box.bottom - 2].every(y => row.contains(doc.elementFromPoint(x, y)))) return;
    rail.scrollTop += Math.floor(panel.getBoundingClientRect().top - rail.getBoundingClientRect().top - rail.clientTop - covered());
    for (let outer = rail.parentElement; outer; outer = outer.parentElement) {
      if (outer.scrollHeight > outer.clientHeight && /auto|scroll/.test(doc.defaultView.getComputedStyle(outer).overflowY))
        outer.scrollTop += Math.floor(rail.getBoundingClientRect().top - outer.getBoundingClientRect().top - outer.clientTop);
    }
    // In a very short window the arrows and the list cannot both fit: the highlighted row wins.
    const moved = row.getBoundingClientRect();
    if (![moved.top + 2, moved.bottom - 2].every(y => row.contains(doc.elementFromPoint(x, y))))
      rail.scrollTop += Math.floor(list.getBoundingClientRect().top - rail.getBoundingClientRect().top - rail.clientTop - covered());
  }
  // After the header's and the section switcher's own focus handling has finished scrolling.
  let later = [];
  const exposeSoon = () => {
    for (const timer of later) clearTimeout(timer);
    later = [0, 250, 800].map(delay => setTimeout(() => doc.defaultView.requestAnimationFrame(() => doc.defaultView.requestAnimationFrame(expose)), delay));
  };
  const describe = () => {
    status.textContent = mode === 'palettes' ? (view.length ? (current < 0 ? '' : (current + 1) + ' / ') + view.length + ' palettes \u00b7 Enter or double-click previews on the current sprite' : 'This SFF has no embedded palettes.') :
      view.length ? (current < 0 ? '' : (current + 1) + ' / ') + view.length + ' \u00b7 Enter or double-click opens' : 'This SFF has no sprites.';
  };
  // A new Viewer selection moves the highlight with it; a redraw alone keeps what the person highlighted.
  function sync() {
    if (!shown()) return;
    if (mode === 'palettes' && !paletteSlots().length) { switchTo('sprites'); notice.textContent = 'Embedded palettes are not available now; showing sprites.'; }
    adopt();
    const key = identity(), moved = key !== shownSprite;
    shownSprite = key;
    current = position();
    if (moved) { at = current; notice.textContent = ''; }
    refreshTools();
    describe();
    draw();
    if (moved) { reveal(current); draw(); }
  }
  function highlight(index) {
    if (!view.length) return;
    at = Math.max(0, Math.min(view.length - 1, index));
    refreshTools();
    expose();
  }
  function open() {
    if (at < 0) return;
    if (mode === 'palettes') {
      const inspector = host.palette?.(), palette = view[at];
      notice.textContent = !inspector ? 'Palette tools are not available here.' : inspector.preview(palette.index) ||
        'Previewing palette ' + palette.group + ', ' + palette.number + (repeatedPalettes.has(palette.group + ',' + palette.number) ? ' (archive slot ' + palette.index + ')' : '') +
        (host.attached?.() ? ' on the current sprite. Nothing is saved.' : '. This sprite does not use an embedded palette, so its image may not change and it is not recolored. Use sprite palette clears the preview.');
      sync();
      return;
    }
    const refusal = host.open(view[at]);
    notice.textContent = refusal || '';
    sync();
  }
  list.addEventListener('scroll', draw);
  // Only a primary press on a row acts: not the empty space below the last row, a scrollbar or another button.
  const rowOf = event => event.button === 0 ? event.target.closest('[role=option]') : null;
  list.addEventListener('mousedown', event => {
    const row = rowOf(event);
    if (!row) return;
    event.preventDefault();
    list.focus({ preventScroll: true });
    at = Number(row.dataset.position);
    refreshTools();
    draw();
  });
  list.addEventListener('dblclick', event => { const row = rowOf(event); if (row) { at = Number(row.dataset.position); open(); } });
  list.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const page = Math.max(1, Math.floor(list.clientHeight / rowHeight) - 1), from = at < 0 ? Math.max(0, current) : at;
    const to = { ArrowDown: from + 1, ArrowUp: from - 1, PageDown: from + page, PageUp: from - page, Home: 0, End: view.length - 1 }[event.key];
    if (to !== undefined) highlight(to);
    else if (event.key === 'Escape' && mode === 'palettes' && host.previewing?.()) notice.textContent = giveBack();
    else if (event.key === 'Enter' || (event.key === ' ' && mode === 'sprites')) open();
    else if (event.key === ' ') notice.textContent = 'Press Enter or double-click to preview this palette.';
    // Delete here must not reach the Viewer's delete command: the highlighted row may not be the shown sprite.
    else if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    event.preventDefault();
    event.stopPropagation();
  });
  let wasShown = false, observed = false;
  new ResizeObserver(() => {
    const visible = shown();
    if (visible && !wasShown) { sync(); if (at < 0) at = current; draw(); reveal(at); if (observed) exposeSoon(); }
    wasShown = visible; observed = true;
    draw();
  }).observe(list);
  const room = new ResizeObserver(() => { fit(); draw(); });
  room.observe(rail);
  if (header()) room.observe(header());

  // View > Organizer and Ctrl+Alt+O: go to the Organizer, or back to where the person was.
  let back = null;
  function toggle() {
    const open = host.sidebarOpen();
    if (open && host.section() === 'organizerPanel') {
      const to = back || { section: 'spritePanel', open: true };
      back = null;
      host.activate(to.section);
      if (!to.open) host.toggleSidebar();
      return;
    }
    back = { section: host.section() === 'organizerPanel' ? 'spritePanel' : host.section(), open };
    host.activate('organizerPanel');
    if (!open) host.toggleSidebar();
    setTimeout(() => list.focus({ preventScroll: true }), 0);
    exposeSoon();
  }
  const button = node('button', 'Organizer');
  button.type = 'button';
  button.id = 'sffOrganizerToggle';
  button.hidden = true;
  button.onclick = toggle;
  // The View menu reads this when it opens, so the mark follows every other route to the Organizer.
  button.ikemakerToolbarSync = () => button.setAttribute('aria-pressed', String(Boolean(host.sidebarOpen() && host.section() === 'organizerPanel')));
  doc.body.append(button);
  // Ctrl+Alt+O is a VS Code binding (VS Code takes the chord before this page); it arrives as a message.
  doc.defaultView.addEventListener('message', event => {
    // The host's idea of the active panel can lag a click into another one: act only if this page really has the focus.
    if (event.data?.type === 'sffToggleOrganizer' && doc.hasFocus() && doc.visibilityState === 'visible' && !doc.querySelector('dialog[open]')) toggle();
  });
  // The normal Viewer and the SFF Workspace editor have the binding; elsewhere the menu must not promise it.
  const item = doc.querySelector('[data-toolbar-action-id="sff.view.organizer"]');
  if (item && !host.shortcut) {
    for (const child of item.querySelectorAll('*').length ? item.querySelectorAll('*') : [item]) {
      if (!child.children.length) child.textContent = child.textContent.replace(' (Ctrl+Alt+O)', '');
    }
    for (const name of ['title', 'aria-label']) if (item.hasAttribute(name)) item.setAttribute(name, item.getAttribute(name).replace(/ (\(|· )Ctrl\+Alt\+O\)?/, ''));
  }
  sync();
  return sync;
}

function viewOrderAdapter() {
  const bySprite = () => new Map(model.sprites.map(sprite => [sprite.rowId, sprite]));
  const inUse = () => organizeMode.value === 'custom' || viewOrderDirty;
  const rows = () => inUse() ? customOrder.slice() : model.sprites.map(sprite => sprite.rowId);
  const filtered = () => Boolean(document.getElementById('groupSearch').value || document.getElementById('spriteSearch').value || document.getElementById('reviewFilter').value !== 'all');
  const undoable = () => Boolean(lastMove && activeViewOrganization === lastMove.organizationId && customOrder.length === lastMove.after.length && customOrder.every((id, index) => id === lastMove.after[index]));
  const block = (order, rowId) => {
    const marks = new Set(model.sprites.filter(sprite => selectedIndices.has(sprite.index)).map(sprite => sprite.rowId));
    return marks.has(rowId) ? order.filter(id => marks.has(id)) : [rowId];
  };
  function plan(kind, sprite) {
    if (document.body.inert) return { refusal: 'The Viewer is busy.' };
    if (filtered()) return { refusal: 'Clear the Sprite explorer search and filters first; they were left as they are.' };
    const order = rows();
    if (kind === 'auto') {
      const found = bySprite();
      // Array sort is stable: rows with the same group and index keep their present order.
      const next = order.slice().sort((a, b) => found.get(a).group - found.get(b).group || found.get(a).number - found.get(b).number);
      return next.every((id, index) => id === order[index]) ? { refusal: 'Already in group, index order.' } : { next };
    }
    if (!sprite) return { refusal: 'Highlight a row first.' };
    const moving = block(order, sprite.rowId), set = new Set(moving);
    const now = order.findIndex(id => set.has(id)) + 1, last = order.length - moving.length + 1;
    const wanted = { up: now - 1, down: now + 1, up10: now - 10, down10: now + 10, top: 1, bottom: last }[kind];
    const position = Math.max(1, Math.min(last, wanted));
    return moveRows(order, moving, position).changed ? { moving, position } : { refusal: 'Already there.' };
  }
  // Enter the view-order mode without reloading over an unapplied draft.
  function enter() {
    if (organizeMode.value === 'custom') return;
    if (!viewOrderDirty) {
      document.getElementById('viewOrganizationSelect').value = '';
      organizeMode.value = 'custom';
      organizeMode.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    organizeMode.value = 'custom';
    organizerBucket = null;
    organizationTools.hidden = false;
    saveViewState();
    renderGroups();
    renderSprites();
  }
  const changed = 'View draft changed. It is not applied, and the archive is unchanged.';
  globalThis.ikemenViewOrder = {
    items() { const found = bySprite(); return rows().map(id => found.get(id)).filter(Boolean); },
    state() {
      const saved = organizationById(activeViewOrganization);
      const label = !inUse() ? 'Archive order (physical)' : viewOrderDirty ? 'View order draft · not applied' : saved ? 'Saved view order: ' + saved.name : 'View order · no changes';
      return { label, dirty: viewOrderDirty, undo: undoable() };
    },
    refusal(kind, sprite) { return plan(kind, sprite).refusal || ''; },
    moves(sprite) { const count = sprite ? block(rows(), sprite.rowId).length : 0; return count > 1 ? 'the ' + count + ' marked rows' : 'the highlighted row'; },
    move(kind, sprite) {
      const planned = plan(kind, sprite);
      if (planned.refusal) return planned.refusal;
      enter();
      if (planned.next) {
        const before = customOrder.slice(), wasDirty = viewOrderDirty;
        clearPreparedViewOrder();
        customOrder = planned.next;
        viewOrderDirty = true;
        lastMove = { order: before, after: planned.next.slice(), dirty: wasDirty, organizationId: activeViewOrganization };
        renderSprites();
      } else moveTo(planned.position, planned.moving);
      return changed;
    },
    undo() {
      if (!undoable()) return 'No view-order move to undo.';
      undoButton.disabled = false;
      undoButton.onclick();
      return 'Undid the last view-order move.';
    },
    review() {
      if (!viewOrderDirty) return 'No unapplied view draft.';
      enter();
      const section = document.getElementById('sffInspectorSection');
      section.value = 'spriteExplorerPanel';
      section.dispatchEvent(new Event('change', { bubbles: true }));
      const name = document.getElementById('viewOrganizationName');
      for (let outer = name.parentElement; outer; outer = outer.parentElement) if (outer.tagName === 'DETAILS') outer.open = true;
      name.scrollIntoView({ block: 'center' });
      name.focus();
      return '';
    },
    discard() {
      if (!viewOrderDirty) return 'No unapplied view draft.';
      enter();
      document.getElementById('resetViewOrder').click();
      return 'View draft discarded.';
    },
    archive() {
      if (viewOrderDirty) return 'Apply or discard the view draft first: an archive change reloads the Viewer and would drop it.';
      const review = document.getElementById('sffArchiveStorage');
      if (!review) return 'The archive order review is not available in this view.';
      review.click();
      return '';
    }
  };
  globalThis.ikemenSffOrganizerSync?.();
}
const client = () => '(' + viewOrderAdapter.toString() + ')();';

module.exports = { style, mount, client, ROW };
