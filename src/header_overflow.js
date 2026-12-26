'use strict';

// Header rows stay one line. A row that is short of space shows a chevron; it
// opens the same row in full over the content. Nothing is moved or copied, so
// every control keeps its own handlers, context options and place in the row.

function style() {
  // Some headers size their menu row by id (SND); the two never-matching ids outrank that.
  const fit = '.ikm-fit:not(#ikm-a):not(#ikm-b)';
  return [
    fit + '{display:flex!important;flex-wrap:nowrap!important;align-items:center;align-self:stretch;box-sizing:border-box;width:100%!important;max-width:100%!important;min-width:0!important;overflow:visible!important}',
    '.ikm-fit-group.ikm-fit-group.ikm-fit-group{display:inline-flex!important;flex:0 0 auto!important;flex-wrap:nowrap!important;width:auto!important;max-width:none!important;min-width:0!important;overflow:visible!important}',
    '.ikm-fit.ikm-fit>:not(.ikemaker-toolbar-context-menu){flex-shrink:0}',
    '.ikm-overflowed.ikm-overflowed.ikm-overflowed{display:none!important}',
    '.ikm-overflow-button.ikm-overflow-button{display:none;flex:0 0 auto;box-sizing:border-box;min-width:26px;min-height:24px;margin:0 0 0 auto!important;padding:0 6px;font:inherit;cursor:pointer;color:var(--vscode-button-secondaryForeground,var(--vscode-foreground));background:var(--vscode-button-secondaryBackground,var(--vscode-input-background));border:1px solid var(--vscode-button-border,var(--vscode-panel-border))}',
    '.ikm-overflow-button.ikm-overflow-button.ikm-needed{display:inline-block!important}',
    '.ikm-overflow-button:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:1px}',
    fit + '.ikm-expanded{flex-wrap:wrap!important;position:relative;z-index:10020;max-height:calc(100vh - 90px);overflow-y:auto!important;background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background,Canvas));box-shadow:0 8px 16px #0008;outline:1px solid var(--vscode-focusBorder,Highlight)}',
    '.ikm-expanded .ikm-fit-group.ikm-fit-group.ikm-fit-group{flex-wrap:wrap!important;max-width:100%!important;flex-shrink:1!important}',
    '@media(forced-colors:active){.ikm-overflow-button.ikm-overflow-button{border-color:ButtonText!important}}'
  ].join('');
}

function client() {
  'use strict';
  if (globalThis.ikemakerHeaderOverflowBound) return;
  if (typeof document === 'undefined' || typeof ResizeObserver !== 'function' || !document.documentElement) return;
  globalThis.ikemakerHeaderOverflowBound = true;
  if (!document.body) { document.addEventListener('DOMContentLoaded', () => { globalThis.ikemakerHeaderOverflowBound = false; client(); }, { once: true }); return; }
  const doc = document;
  const ROWS = [
    { row: '.viewer-dropdown-toolbar', name: 'menus', keep: item => item.closest('[data-ikm-edit-history],[data-ikm-history],[data-engine-selector]') ? 0 : ['Project', 'View', 'Help', 'Edit'].indexOf(item.dataset.toolbarMenu), search: '[data-toolbar-search]' },
    { row: '.viewer-destination-strip', name: 'shortcuts', keep: item => item.matches('[aria-current="page"]') ? 0 : ['project', 'run'].indexOf(item.dataset.destination || item.dataset.destinationOptions) },
    { row: '[data-sff-viewer-toolbar]', name: 'viewer tools' },
    { row: '[data-air-viewer-toolbar]', name: 'viewer tools' },
    { row: '[data-snd-file-toolbar]', name: 'viewer tools' },
    // Palette Workshop's file commands stand beside its display choices. Loaded entity tabs in the same row keep their own scrolling.
    { row: '#paletteWorkshopTop .ikemaker-entity-header', name: 'file commands', only: '[data-palette-file-control],details' },
    { row: '.ikemaker-universal-toolbar:not(.ikm-homed-row)', name: 'toolbar actions' },
    // Shared pages keep their icon row; on menu viewers it is homed in the menus.
    { row: '.viewer-icon-toolbar:not(.ikm-homed-row):not([data-air-viewer-toolbar])', name: 'viewer actions' }
  ];
  const rows = new Map();
  const ITEMS = 'button,details,select,input,label';
  const itemsOf = (row, button, only) => [...row.querySelectorAll(ITEMS)].filter(item => item !== button && !item.closest('.ikemaker-toolbar-context-menu') && (!only || item.matches(only)) &&
    !item.parentElement.closest('button,details,label') && !item.hidden && !item.closest('[hidden]'));
  const drawn = element => element.getClientRects().length > 0;
  // Lower number stays on the line longer; everything unnamed leaves from the end of the row first.
  const rank = (spec, item, index) => {
    if (spec.search && item.matches(spec.search)) return 4;
    const named = spec.keep ? spec.keep(item) : -1;
    return named >= 0 ? named : 100 + index;
  };

  const collapse = (entry, focus) => {
    if (!entry.open) return;
    entry.open = false;
    entry.row.classList.remove('ikm-expanded');
    entry.row.style.marginBottom = '';
    entry.button.setAttribute('aria-expanded', 'false');
    entry.button.textContent = '»';
    fit(entry);
    if (focus) entry.button.focus();
  };
  const fit = entry => {
    const { row, spec, button } = entry;
    if (entry.open || !row.clientWidth) return;
    const focused = doc.activeElement;
    for (const node of row.querySelectorAll('.ikm-overflowed')) node.classList.remove('ikm-overflowed');
    button.classList.remove('ikm-needed');
    // The companion can be very short once the native editor splits into groups.
    // Keep the three screen-history controls together, ahead of lower-priority menus.
    const history = row.matches('.viewer-dropdown-toolbar') &&
      row.parentElement?.hasAttribute('data-ikm-code-companion') ? row.querySelector('[data-ikm-history]') : null;
    const controls = itemsOf(row, button, spec.only).filter(drawn);
    const items = history ? [...new Set(controls.map(item => history.contains(item) ? history : item))] : controls;
    for (const item of items) for (let node = item.parentElement; node && node !== row; node = node.parentElement) node.classList.add('ikm-fit-group');
    const short = () => row.scrollWidth > row.clientWidth ||
      (button.classList.contains('ikm-needed') && button.getBoundingClientRect().right > row.getBoundingClientRect().right);
    if (!short()) return;
    button.classList.add('ikm-needed');
    const order = items.map((item, index) => ({ item, rank: item === history ? -1 : rank(spec, item, index) })).sort((a, b) => b.rank - a.rank);
    for (const { item } of order) {
      if (!short()) break;
      if (item.matches('details')) item.open = false;
      item.classList.add('ikm-overflowed');
    }
    if (focused && focused.closest?.('.ikm-overflowed') && row.contains(focused)) button.focus();
  };

  const adopt = (row, spec) => {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'ikm-overflow-button';
    button.dataset.ikmOverflow = spec.name;
    button.setAttribute('aria-label', 'Show remaining ' + spec.name);
    button.setAttribute('aria-expanded', 'false');
    button.title = 'Show remaining ' + spec.name;
    button.textContent = '»';
    row.classList.add('ikm-fit');
    row.append(button);
    const entry = { row, spec, button, open: false };
    rows.set(row, entry);
    button.addEventListener('click', event => {
      event.preventDefault(); event.stopPropagation();
      if (entry.open) { collapse(entry, true); return; }
      for (const other of rows.values()) collapse(other);
      const hidden = [...row.querySelectorAll('.ikm-overflowed')];
      const height = row.offsetHeight;
      entry.open = true;
      for (const node of hidden) node.classList.remove('ikm-overflowed');
      row.classList.add('ikm-expanded');
      // The content below stays where it is while the full row is open.
      row.style.marginBottom = -(row.offsetHeight - height) + 'px';
      button.setAttribute('aria-expanded', 'true');
      button.textContent = '«';
      const focusTarget = item => item?.matches('details') ? item.querySelector(':scope>summary') :
        item?.matches('label') ? item.querySelector('select,input') :
        item?.matches('[data-ikm-history]') ? item.querySelector('button:enabled') : item;
      // Disabled Undo can be the first overflowed item. In a short companion the chevron
      // may now be below the visible row, so focus the first available control instead.
      const target = row.parentElement?.hasAttribute('data-ikm-code-companion')
        ? hidden.map(focusTarget).find(item => item && !item.disabled)
        : focusTarget(hidden[0]);
      target?.focus();
    });
    row.addEventListener('keydown', event => {
      // An open menu or context options take Escape first.
      if (event.key !== 'Escape' || !entry.open || event.defaultPrevented) return;
      event.preventDefault(); event.stopPropagation();
      collapse(entry, true);
    });
    row.addEventListener('click', event => {
      const chosen = event.target.closest('button');
      if (!entry.open || !chosen || chosen === button || chosen.hasAttribute('aria-haspopup')) return;
      setTimeout(() => collapse(entry, row.contains(doc.activeElement) || doc.activeElement === doc.body));
    });
  };

  const layout = () => {
    for (const spec of ROWS) for (const row of doc.querySelectorAll(spec.row)) if (!rows.has(row)) adopt(row, spec);
    for (const entry of rows.values()) {
      if (!entry.row.isConnected || entry.row.classList.contains('ikm-homed-row')) continue;
      if (entry.button.parentElement !== entry.row || entry.button.nextElementSibling?.matches('details,button')) entry.row.append(entry.button);
      if (!entry.open) { entry.button.setAttribute('aria-expanded', 'false'); if (entry.button.textContent !== '»') entry.button.textContent = '»'; }
      fit(entry);
    }
  };
  let scheduled = false;
  const later = () => { if (scheduled) return; scheduled = true; requestAnimationFrame(() => { scheduled = false; layout(); }); };
  let width = 0;
  const resized = () => {
    if (doc.documentElement.clientWidth !== width) { width = doc.documentElement.clientWidth; for (const entry of rows.values()) collapse(entry); }
    later();
  };
  doc.addEventListener('pointerdown', event => { for (const entry of rows.values()) if (entry.open && !entry.row.contains(event.target)) collapse(entry); });
  addEventListener('resize', resized);
  const sizes = new ResizeObserver(later);
  for (const header of doc.querySelectorAll('.launch-controls,.ikemaker-universal-toolbar')) sizes.observe(header);
  // Names/Icons and the header size are page attributes; items appear and disappear with `hidden` or new nodes.
  new MutationObserver(later).observe(doc.documentElement, { attributes: true, attributeFilter: ['data-ikm-action-labels'] });
  new MutationObserver(later).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-sff-header-size', 'data-air-header-size', 'data-palette-header-size', 'data-snd-header-size'] });
  doc.fonts?.ready?.then(later);
  width = doc.documentElement.clientWidth;
  later();
}

module.exports = { style, clientScript: () => '(' + client.toString() + ')();' };
