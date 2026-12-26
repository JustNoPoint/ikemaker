'use strict';

function styles() {
  return `
#right1 .sff-inspector-palette{padding:4px;min-width:0}
#right1 .sff-inspector-palette .sff-inspector-palette-tools{margin:0 0 5px;gap:3px}
#right1 .sff-inspector-palette .sff-inspector-palette-tools button{white-space:normal;font-size:11px;min-height:24px;overflow-wrap:anywhere}
#right1 .sff-inspector-palette .sff-inspector-palette-list{display:flex;flex-wrap:wrap;align-items:center;gap:4px;min-width:0;font-size:11px;margin:2px 0 4px}
#right1 .sff-inspector-palette .sff-inspector-palette-list label{display:flex;flex:1 1 140px;align-items:center;gap:4px;min-width:0}
#right1 .sff-inspector-palette .sff-inspector-palette-list #paletteSelect{flex:1;min-width:0;width:0!important;margin:0!important;padding:2px 4px;border:1px solid var(--vscode-dropdown-border,var(--vscode-input-border));color:var(--vscode-dropdown-foreground,var(--vscode-foreground));background:var(--vscode-dropdown-background,var(--vscode-input-background))}
#right1 .sff-inspector-palette .sff-color-history{display:inline-flex;align-items:center;gap:3px}
@media(max-height:560px){#right1 .sff-inspector-palette .palette-workshop-header{position:static}}
#right1 .sff-inspector-palette .palette-workshop-header[data-unpinned]{position:static}
#right1 .sff-inspector-palette #paletteGridNote{margin:2px 0 6px;min-height:0}
#right1 .sff-inspector-palette #paletteGridNote:empty{display:none}
#right1 .sff-inspector-palette .sff-color-history[aria-pressed=true]{outline:1px solid var(--vscode-focusBorder,Highlight);outline-offset:-1px}
#right1 .sff-inspector-palette .sff-color-history svg{width:16px;height:16px;pointer-events:none}
html[data-ikm-action-labels=icons] #right1 .sff-inspector-palette .sff-color-history span{display:none}
body[data-viewer-colors=off] #right1 .sff-inspector-palette .sff-color-history svg{filter:grayscale(1)}
@media(forced-colors:active){#right1 .sff-inspector-palette .sff-color-history svg *{stroke:ButtonText}}
#right1 .sff-inspector-palette-organizer{margin:2px 0 5px}
#right1 .sff-inspector-palette-rows{display:grid;gap:2px;max-height:min(28vh,180px);overflow:auto;margin:4px 0}
#right1 .sff-inspector-palette-rows button,#right1 #sffInspectorPreviewPaletteRow{min-width:0;max-width:100%;text-align:start;white-space:normal;overflow-wrap:anywhere}
#right1 .sff-inspector-palette-rows button[aria-pressed=true]{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
#right1 .sff-inspector-palette .sff-inspector-palette-order{display:flex;align-items:center;gap:4px}
#right1 .sff-inspector-palette .sff-inspector-palette-order input[type=range]{flex:1;min-width:0;width:auto;margin:0}
#right1 .sff-inspector-palette .sff-inspector-palette-meta{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:2px 6px;margin:2px 0;font-size:11px}
#right1 .sff-inspector-palette .sff-inspector-palette-meta label{display:inline-flex;align-items:center;gap:4px}
#right1 .sff-inspector-palette .sff-inspector-palette-meta input{margin:0}
#right1 .sff-inspector-palette .sff-inspector-palette-number{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
#right1 .sff-inspector-palette .sff-inspector-palette-number label{display:flex;flex-direction:column;align-items:stretch;gap:1px;min-width:0;margin:0;font-size:11px}
#right1 .sff-inspector-palette .sff-inspector-palette-number input{width:100%;box-sizing:border-box;min-width:0;margin:0;padding:1px 3px;font-size:12px;color:var(--vscode-input-foreground,var(--vscode-foreground));background:var(--vscode-input-background,var(--vscode-editor-background));border:1px solid var(--vscode-input-border,var(--vscode-panel-border,GrayText))}
body.vscode-dark #right1 .sff-inspector-palette-number input{color-scheme:dark}
body.vscode-light #right1 .sff-inspector-palette-number input{color-scheme:light}
#right1 .sff-inspector-palette .palette-grid{grid-template-columns:repeat(16,minmax(0,1fr));grid-template-rows:repeat(16,minmax(0,1fr));gap:0;box-sizing:border-box;width:min(192px,100%);aspect-ratio:1;align-self:center;margin:6px auto;outline:1px solid #c8c8c8}
#right1 .sff-inspector-palette .palette-grid:empty{display:none}
#right1 .sff-inspector-palette .palette-swatch{aspect-ratio:auto;box-sizing:border-box;width:auto;height:auto;min-width:0;min-height:0;margin:0;padding:0;border:0 solid #c8c8c8!important;border-width:0 1px 1px 0!important;border-radius:0!important}
#right1 .sff-inspector-palette .palette-swatch.selected{position:relative;z-index:1;outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:0}
@media(forced-colors:active){#right1 .sff-inspector-palette .palette-swatch{forced-color-adjust:none;border-color:CanvasText!important}#right1 .sff-inspector-palette .palette-grid{outline-color:CanvasText}#right1 .sff-inspector-palette .palette-swatch.selected{outline-color:Highlight}}
#right1 .sff-inspector-palette .sff-inspector-palette-readout{display:flex;align-items:center;flex-wrap:wrap;gap:4px;font-size:11px}
#right1 .sff-inspector-palette .sff-inspector-palette-readout i{width:16px;height:16px;border:1px solid var(--vscode-input-border)}
#right1 .sff-inspector-palette .sff-inspector-palette-status:not(:empty){margin:4px 0;color:var(--vscode-descriptionForeground)}
#right1 .sff-inspector-palette details>summary{cursor:pointer}
#right1 .sff-inspector-palette :is(.palette-workshop-flow,.palette-color-editor){grid-template-columns:minmax(0,1fr)}
#right1 .sff-inspector-palette :is(select,input){max-width:100%;box-sizing:border-box}
`;
}

function mountPaletteInspector(palettes, state, changeFollow, useAttached, canLeave, artwork, history, gridControl, syncDraftSave) {
  const get = id => document.getElementById(id);
  const panel = get('palettePanel'), select = get('paletteSelect'), grid = get('paletteGrid');
  const make = (tag, className, text) => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  };
  const button = (label, art, id) => {
    const control = id ? get(id) : make('button', 'tool');
    control.type = 'button';
    control.replaceChildren(make('span', '', label));
    control.firstElementChild.dataset.ikmActionLabel = '';
    control.dataset.ikmActionIcon = '';
    control.classList.add('sff-action-art');
    control.insertAdjacentHTML('afterbegin',art);
    control.setAttribute('aria-label', label);
    control.title = label;
    return control;
  };
  const notice = make('div', 'sff-inspector-palette-status');
  notice.setAttribute('role', 'status');
  const report = text => { notice.textContent = text; };
  const maySwitch = () => {
    if (!state().editing) return true;
    report('Save or reset the current color edits before changing the palette preview.');
    return false;
  };
  const tools = make('div', 'palette-workshop-actions compact-icon-bar sff-inspector-palette-tools');
  tools.setAttribute('role', 'toolbar');
  tools.setAttribute('aria-label', 'Embedded palette tools');
  const actionSpecs = [
    ['importAct', 'Import ACT\u2026', 'preview'], ['exportAct', 'Export ACT\u2026', 'export'],
    ['compareAct', 'Compare ACT\u2026', 'preview'], ['replacePalette', 'Replace from ACT\u2026', 'stored'],
    ['previewReversedPalette', 'Preview table flip', 'preview'], ['auditPalettes', 'Audit palette setup', 'audit'],
    ['protectMaster', 'Protect as master\u2026', 'stored']
  ];
  const stageControls = [['Add palette…', 'createPaletteFromSelected', artwork.addPalette], ['Delete palette…', 'stagePaletteDeletion', artwork.deletePalette]].map(([label,action,art])=>{
    const control=button(label,art);control.id=action==='createPaletteFromSelected'?'paletteAddTool':'paletteDeleteTool';
    control.onclick=()=>window.ikemenStageEmbeddedPalette(action,true);
    control.ikemakerToolbarSync=()=>syncStageControl(control,action,label);
    tools.append(control);return {control,action,label};
  });
  function syncStageControl(control,action,label){
    const reason=window.ikemenEmbeddedPaletteStageReason(action,true),value=select.value,palette=value!==''?palettes[Number(value)]:null;
    control.disabled=Boolean(reason);control.title=reason||`${label} ${palette.group},${palette.number} (archive slot ${palette.index}) — ${action==='createPaletteFromSelected'?'derive a generated RGB ACT and stage it':'stage a reviewed deletion'}; active SFF unchanged.`;
    control.setAttribute('aria-description',control.title);
  }
  const editControls = [];
  const toolsAllowed = kind => {
    if ((kind === 'stored'||kind === 'save') && !canLeave()) {
      report('Save or revert pending sprite edits before opening this palette review.');
      return false;
    }
    if (kind === 'preview' || kind === 'stored') return maySwitch();
    if ((kind === 'export'||kind === 'save') && !state().ready) {
      report('Wait for the selected palette table to finish loading first.');
      return false;
    }
    return true;
  };
  const guardTool = (control,kind) => control.addEventListener('click', event => {
      if (!toolsAllowed(kind)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      report('');
  }, true);
  guardTool(get('savePaletteEdits'),'save');
  guardTool(get('saveReversedPalette'),'stored');
  for (const [id, label, kind] of actionSpecs) {
    const control = button(label, artwork[id], id);
    guardTool(control,kind);
    if (id !== 'importAct' && id !== 'auditPalettes') editControls.push(control);
    tools.append(control);
  }
  const workshop = button('Palette Workshop\u2026', artwork.workshop);
  workshop.onclick = () => {
    if (!canLeave()) { report('Save or revert pending sprite edits before opening Palette Workshop.'); return; }
    get('openPaletteWorkshop').click();
  };
  // Direct actions matching FFS's palette toolbar. Both reuse the existing handlers; neither runs on focus, only on activation.
  // Color editor: the same route as double-clicking a swatch (open the RGB / picker / hex editor on the current index and focus the hex field).
  // Bring a focused field fully into view inside the inspector's own scroller, below any sticky header that is stuck over it
  // (the browser's focus scroll only knows the scroller's edge). Re-checked after layout settles; last resort un-pins the header.
  const scrollerOf = node => {
    for (let e = node.parentElement; e; e = e.parentElement) {
      const overflow = getComputedStyle(e).overflowY;
      if ((overflow === 'auto' || overflow === 'scroll') && e.scrollHeight > e.clientHeight + 1) return e;
    }
    return null;
  };
  const stuckInsets = (box, node) => {
    const rail = box.getBoundingClientRect(), field = node.getBoundingClientRect(), middle = (rail.top + rail.bottom) / 2;
    let top = Math.max(rail.top, 0), bottom = Math.min(rail.bottom, innerHeight);
    for (const el of box.querySelectorAll('*')) {
      if (el.contains(node)) continue;
      const style = getComputedStyle(el);
      if (style.position !== 'sticky' && style.position !== 'fixed') continue;
      const q = el.getBoundingClientRect();
      if (q.width < 1 || q.height < 1 || q.right <= field.left || q.left >= field.right || q.bottom <= rail.top || q.top >= rail.bottom) continue;
      if (q.top + q.height / 2 < middle) top = Math.max(top, q.bottom); else bottom = Math.min(bottom, q.top);
    }
    return { top, bottom };
  };
  const exposeField = node => {
    const box = scrollerOf(node);
    if (!box) return;
    const margin = 8;
    const place = () => {
      const { top, bottom } = stuckInsets(box, node), field = node.getBoundingClientRect();
      let delta = 0;
      if (field.height + 2 * margin >= bottom - top) delta = (field.top + field.bottom) / 2 - (top + bottom) / 2;
      else if (field.top < top + margin) delta = field.top - (top + margin);
      else if (field.bottom > bottom - margin) delta = field.bottom - (bottom - margin);
      if (Math.abs(delta) > 0.5) box.scrollTop += delta;
      return Math.abs(delta) > 0.5;
    };
    const covered = () => { const r = node.getBoundingClientRect(); return [[r.left + r.width / 2, r.top + r.height / 2], [r.left + r.width / 2, r.top + 2], [r.left + r.width / 2, r.bottom - 2]].some(([x, y]) => document.elementFromPoint(x, y) !== node); };
    const settle = () => {
      for (let pass = 0; pass < 4 && place(); pass += 1);
      if (covered()) {
        // Not enough room beside the pinned card: let it scroll with the content so the field is reachable.
        for (const el of box.querySelectorAll('.palette-workshop-header')) el.dataset.unpinned = 'true';
        for (let pass = 0; pass < 4 && place(); pass += 1);
      }
    };
    settle();
    requestAnimationFrame(() => { settle(); setTimeout(settle, 120); });
  };
  const editColor = button('Color editor\u2026', artwork.editColor);
  editColor.id = 'paletteEditColor';
  editColor.onclick = () => {
    if (!state().ready) { report('Wait for the selected palette table to finish loading first.'); return; }
    report('');
    expandFor(get('paletteHtmlColor'));
    const hex = get('paletteHtmlColor');
    hex.focus({ preventScroll: true });
    hex.select();
    exposeField(hex);
  };
  // Assign: clicks the original Assign to Matching Sprites button, so the host's reviewed scope picker and revalidation still decide everything.
  const assignTool = button('Assign to matching sprites\u2026', artwork.assignPalette);
  assignTool.id = 'paletteAssignTool';
  assignTool.onclick = () => {
    const now = state();
    if (!now.ready) { report('Wait for the selected palette table to finish loading first.'); return; }
    if (!now.attached) { report('Select an indexed sprite first; its current palette is the safe filter for matching sprites.'); return; }
    if (!canLeave()) { report('Finish the current action and save or revert pending sprite edits before assigning a palette.'); return; }
    if (now.editing) { report('Save or reset the current color edits before assigning a palette.'); return; }
    if (now.imported) { report('Cancel the imported or compared color preview before assigning an embedded palette.'); return; }
    report('');
    get('assignPalette').click();
  };
  const describeEditor = slot => {
    const shown = palettes[currentSlot];
    const words = editColor.disabled || !shown ? 'Color editor unavailable: wait for the palette table to load' : 'Open the RGB, picker and hex editor for color index ' + slot + ' of palette ' + shown.group + ',' + shown.number + ' (archive slot ' + shown.index + ')';
    if (editColor.title !== words) editColor.title = editColor.ariaLabel = words;
  };
  const exchange = button('Exchange RGB', artwork.exchangeRgb, 'paletteSwap');
  const setSelected = button('Set selected colors…', artwork.setSelectedRgb, 'paletteSetSelectedRgb');
  const remap=button('Remap…',artwork.remap);remap.id='paletteRemap';
  tools.append(editColor, exchange, setSelected, remap, assignTool, workshop);
  // Undo and Redo for the working colour edits (standard curved arrows; the words show in Names mode).
  const arrowArt = turn => '<svg viewBox="0 0 18 18" aria-hidden="true" focusable="false"><path d="' + (turn ? 'M6 4h5a4 4 0 0 1 0 8H6' : 'M12 4H7a4 4 0 0 0 0 8h5') + '" fill="none" stroke="#3794ff" stroke-width="2" stroke-linecap="round"/><path d="' + (turn ? 'M8 1l3.5 3L8 7' : 'M10 1 6.5 4 10 7') + '" fill="none" stroke="#3794ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const historyButton = (kind, caption, turn) => {
    const control = make('button', 'tool sff-color-history');
    control.type = 'button';
    control.dataset.colorHistory = kind;
    control.innerHTML = arrowArt(turn);
    control.append(make('span', '', caption));
    return control;
  };
  const undoColor = historyButton('undo', 'Undo', false), redoColor = historyButton('redo', 'Redo', true);
  const runHistory = (control, other, direction) => () => {
    report(history ? history[direction]() : '');
    sync();
    // A button that just became unavailable must not drop the keyboard focus.
    if (control.disabled) (other.disabled ? get('paletteGrid').querySelector('.palette-swatch.selected') : other)?.focus();
  };
  undoColor.onclick = runHistory(undoColor, redoColor, 'undo');
  redoColor.onclick = runHistory(redoColor, undoColor, 'redo');
  // Display-only grid size: FFS "Switch color count (32-256)". Same button serves the Palettes menu row (element id paletteGridSize).
  const gridArt = '<svg viewBox="0 0 18 18" aria-hidden="true" focusable="false"><g fill="#3794ff"><rect x="2" y="3" width="3" height="3"/><rect x="6" y="3" width="3" height="3"/><rect x="10" y="3" width="3" height="3"/><rect x="14" y="3" width="2" height="3"/><rect x="2" y="7" width="3" height="3"/><rect x="6" y="7" width="3" height="3"/><rect x="10" y="7" width="3" height="3"/><rect x="14" y="7" width="2" height="3"/></g><g fill="none" stroke="#3794ff" stroke-width="1.2" stroke-dasharray="1.6 1.6"><path d="M2 12.2h14M2 15h14"/></g></svg>';
  const gridButton = make('button', 'tool sff-color-history');
  gridButton.type = 'button';
  gridButton.id = 'paletteGridSize';
  gridButton.dataset.colorHistory = 'grid';
  gridButton.innerHTML = gridArt;
  gridButton.append(make('span', '', 'Grid 32'));
  gridButton.onclick = () => {
    const result = gridControl ? gridControl.toggle() : '';
    // The 32-colour explanation is the grid note itself; only the switch back to all colours needs a spoken confirmation.
    report(/^Showing all/.test(result) ? result : '');
    sync();
  };
  tools.prepend(undoColor, redoColor, gridButton);

  const order = make('div', 'sff-inspector-palette-order');
  const previous = make('button', 'size-tool', '‹'), next = make('button', 'size-tool', '›');
  previous.type = next.type = 'button';
  previous.title = 'Previous embedded palette';
  next.title = 'Next embedded palette';
  previous.setAttribute('aria-label', previous.title);
  next.setAttribute('aria-label', next.title);
  const slider = make('input');
  slider.type = 'range';
  slider.min = '1';
  slider.setAttribute('aria-label', 'Preview embedded palette');
  order.append(previous, slider, next);
  const count = make('div', 'muted');
  count.setAttribute('aria-live', 'polite');
  const followLabel = make('label'), follow = make('input');
  follow.type = 'checkbox';
  follow.title = 'Follow the assigned palette on new sprite selections. The slider can preview a palette on the current sprite.';
  followLabel.append(follow, ' Follow sprite palette');
  const meta = make('div', 'sff-inspector-palette-meta');
  meta.append(followLabel, count);
  const numbers = make('div', 'sff-inspector-palette-number');
  const groupLabel = make('label', '', 'Group'), indexLabel = make('label', '', 'Index');
  const group = make('input'), index = make('input');
  group.type = index.type = 'number';
  group.readOnly = true;
  group.setAttribute('aria-label', 'Palette group');
  index.setAttribute('aria-label', 'Palette index');
  index.min = '0';
  index.max = '65535';
  groupLabel.append(group);
  indexLabel.append(index);
  numbers.append(groupLabel, indexLabel);
  const readout = make('div', 'sff-inspector-palette-readout'), sample = make('i'), color = make('span');
  sample.setAttribute('aria-hidden', 'true');
  const apply = button('Apply to preview', artwork.applyPalettePreview, 'applyPalettePreview'), applied = apply.onclick;
  const reset = button('Use sprite palette', artwork.reset);
  readout.append(sample, color, reset);

  const listLabel = panel.querySelector('label[for="paletteSelect"]');
  const list = make('div', 'sff-inspector-palette-list');
  listLabel.textContent = 'Palette list';
  select.setAttribute('aria-label', 'Palette list');
  listLabel.append(select);
  list.append(listLabel, apply);
  const sources = make('details', 'sff-inspector-palette-sources');
  sources.append(make('summary', '', 'Palette sources & proof'));
  sources.append(...panel.childNodes);
  panel.classList.add('sff-inspector-palette');
  const organizer = make('details', 'sff-inspector-palette-organizer');
  const rows = make('div', 'sff-inspector-palette-rows');
  rows.setAttribute('role', 'group');
  rows.setAttribute('aria-label', 'Embedded palette rows');
  const previewRow = make('button', 'tool');
  previewRow.id = 'sffInspectorPreviewPaletteRow';
  previewRow.type = 'button';
  organizer.append(make('summary', '', 'Palette Organizer'), rows, previewRow);
  const gridNote = make('p', 'muted');
  gridNote.id = 'paletteGridNote';
  gridNote.setAttribute('role', 'status');
  panel.append(list, organizer, tools, order, meta, numbers, notice, grid, gridNote, readout, sources);
  // Keep the original palette menu, but route compact navigation through the same exact slots.
  const slots = () => [...select.options].filter(option => !option.disabled && option.value !== '' && palettes[Number(option.value)])
    .map(option => Number(option.value));
  let currentSlot = null, highlightedSlot = null, orderedSlots = [];
  function paletteRowLabel(slot) {
    const palette = palettes[slot];
    return palette.group+','+palette.number+' · archive slot '+slot;
  }
  function highlightRow(slot) {
    if (slot !== null && !orderedSlots.includes(slot)) return;
    if (highlightedSlot !== null) rows.querySelector('[data-palette-slot="'+highlightedSlot+'"]')?.setAttribute('aria-pressed','false');
    highlightedSlot = slot;
    if (slot !== null) rows.querySelector('[data-palette-slot="'+slot+'"]')?.setAttribute('aria-pressed','true');
    previewRow.disabled = slot === null;
    previewRow.textContent = slot === null ? 'Preview selected palette' : 'Preview '+paletteRowLabel(slot);
  }
  function previewOrganizerRow() {
    if (highlightedSlot === null || !slots().includes(highlightedSlot)) return;
    if (document.body.inert) { report('Wait for the current SFF action to finish.'); return; }
    previewSlot(highlightedSlot);
  }
  previewRow.onclick = previewOrganizerRow;
  function syncOrganizer(available) {
    organizer.hidden = !available.length;
    if (!organizer.open) return;
    if (orderedSlots.length === available.length && orderedSlots.every((slot, index) => slot === available[index])) return;
    orderedSlots = available;
    rows.replaceChildren();
    for (const slot of orderedSlots) {
      const row = make('button', 'tool', paletteRowLabel(slot));
      row.type = 'button';
      row.dataset.paletteSlot = slot;
      row.setAttribute('aria-pressed', 'false');
      row.title = 'Click to highlight · Enter or double-click to preview';
      row.onclick = event => { highlightRow(slot); if (event.detail === 0) previewOrganizerRow(); };
      row.ondblclick = () => { highlightRow(slot); previewOrganizerRow(); };
      rows.append(row);
    }
    highlightRow(orderedSlots.includes(highlightedSlot) ? highlightedSlot : null);
  }
  organizer.ontoggle = () => syncOrganizer(slots());
  rows.onkeydown = event => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const button = event.target.closest('button[data-palette-slot]');
    const index = button && orderedSlots.indexOf(Number(button.dataset.paletteSlot));
    if (!button || index < 0) return;
    const direction = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (!direction && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? orderedSlots.length-1 :
      Math.max(0, Math.min(orderedSlots.length-1, index+direction));
    const slot = orderedSlots[next];
    highlightRow(slot);
    rows.querySelector('[data-palette-slot="'+slot+'"]')?.focus();
  };

  function sync() {
    const available = slots(), position = available.indexOf(Number(select.value));
    syncOrganizer(available);
    currentSlot = position < 0 ? null : available[position];
    const palette = palettes[currentSlot], now = state();
    slider.max = String(Math.max(1, available.length));
    slider.value = String(Math.max(1, position + 1));
    slider.setAttribute('aria-valuetext', palette ? `Palette ${palette.group},${palette.number}; ${position+1} of ${available.length}` : 'No embedded palettes');
    slider.disabled = available.length < 2;
    previous.disabled = slider.disabled || position <= 0;
    next.disabled = available.length < 2 || position === available.length - 1;
    count.textContent = palette ? `${position+1} / ${available.length} · Archive palette ${palette.index}` : 'No embedded palettes';
    group.value = palette ? palette.group : '';
    index.value = palette ? palette.number : '';
    index.disabled = !palette;
    follow.checked = now.follow;
    if (get('followSpritePalette')) get('followSpritePalette').checked = now.follow;
    reset.disabled = !now.attached;
    const target = get('paletteColorIndex').value;
    editColor.disabled = !now.ready || !palette;
    describeEditor(target);
    assignTool.disabled = !now.ready || !now.attached || !palette;
    assignTool.title = assignTool.ariaLabel = assignTool.disabled ? 'Assign unavailable: select an indexed sprite and wait for its palette to load' : 'Assign palette ' + palette.group + ',' + palette.number + ' (archive slot ' + palette.index + ') to matching sprites; you review the scope before anything is written';
    const past = history?.state() || {};
    const view = gridControl?.state() || { available: false, limited: false, total: 0, reason: 'No palette grid.' };
    gridButton.disabled = !view.available;
    gridNote.textContent = gridControl?.note() || '';
    gridButton.setAttribute('aria-pressed', String(view.limited));
    gridButton.title = gridButton.ariaLabel = view.available
      ? (view.limited ? 'Palette grid is showing the first 32 of ' + view.total + ' colors; press to show all (display only)' : 'Palette grid is showing all ' + view.total + ' colors; press to show only the first 32 (display only)')
      : 'Palette grid size unavailable: ' + view.reason;
    undoColor.disabled = !past.canUndo;
    redoColor.disabled = !past.canRedo;
    undoColor.title = undoColor.ariaLabel = 'Undo color edit' + (past.canUndo ? ': ' + past.undoText : ': nothing to undo');
    redoColor.title = redoColor.ariaLabel = 'Redo color edit' + (past.canRedo ? ': ' + past.redoText : ': nothing to redo');
    if (!now.ready) { color.textContent = 'Select a palette color'; sample.style.backgroundColor = ''; }
    if (!available.length) { apply.disabled = true; for (const control of editControls) control.disabled = true; }
    for(const {control,action,label} of stageControls)syncStageControl(control,action,label);
    window.paletteSelectionApi?.syncExchange();syncDraftSave?.();
  }
  function previewSlot(slot) {
    if (!maySwitch()) { sync(); return; }
    select.value = String(slot);
    report('');
    applied.call(apply);
    sync();
  }
  function choose(slot) {
    if (slot === undefined || slot === currentSlot) { sync(); return; }
    previewSlot(slot);
  }
  previous.onclick = () => { const available = slots(); choose(available[available.indexOf(currentSlot) - 1]); };
  next.onclick = () => { const available = slots(); choose(available[available.indexOf(currentSlot) + 1]); };
  slider.onchange = () => choose(slots()[Number(slider.value)-1]);
  index.onchange = () => {
    const palette = palettes[currentSlot], requested = Number(index.value);
    const matches = palette && index.value !== '' && Number.isInteger(requested) ?
      palettes.filter(item => item.group === palette.group && item.number === requested) : [];
    if (matches.length === 1) choose(matches[0].index);
    else { report(matches.length ? 'This palette ID is repeated. Choose its exact archive slot with the slider.' : 'No palette has that group and index.'); sync(); }
  };
  const inspect = select.onchange;
  select.onchange = event => {
    if (!maySwitch()) { select.value = String(currentSlot); sync(); return; }
    report('');
    inspect?.call(select, event);
    sync();
  };
  apply.onclick = event => { if (maySwitch()) { report(''); applied.call(apply, event); } };
  follow.onchange = () => { changeFollow(follow.checked); sync(); };
  reset.onclick = () => { report(''); useAttached(); sync(); };
  const expandFor = node => {
    for (let current=node; current&&current!==panel; current=current.parentElement)
      if (current.tagName==='DETAILS') current.open=true;
  };
  sync();
  return {
    sync,
    maySwitch,
    clearNotice() { report(''); },
    // The Organizer's palette list uses these: the same exact slots, preview and return as this inspector.
    slots: () => slots(),
    current() { const slot = Number(select.value); return select.value !== '' && slots().includes(slot) ? slot : null; },
    preview(slot) {
      if (!slots().includes(slot)) return 'That palette is not available.';
      if (document.body.inert) return 'Wait for the current SFF action to finish.';
      if (state().editing) return 'Save or reset the current color edits before changing the palette preview.';
      previewSlot(slot);
      return '';
    },
    // Returns '' when done, otherwise the reason it refused. Pending colour edits and a busy Viewer are never discarded by it.
    useSprite() {
      if (document.body.inert) return 'Wait for the current SFF action to finish.';
      if (state().editing) return 'Save or reset the current color edits before returning to the sprite palette.';
      report('');
      useAttached();
      sync();
      return '';
    },
    readColor(rgba, slot) {
      sample.style.backgroundColor=`rgba(${rgba[0]},${rgba[1]},${rgba[2]},${rgba[3]/255})`;
      color.textContent=`Index ${slot} · RGBA ${rgba.join(', ')}`;
      describeEditor(slot);
    },
    openEditor() {
      expandFor(get('paletteHtmlColor'));
    },
    reportExchange: report,
    openOperations() {
      const first=get('paletteSelectAll');
      expandFor(first);
      first.focus();
    }
  };
}

module.exports = { styles, mountPaletteInspector };
