'use strict';

// Shared toolbar accessibility and small-window behaviour for every IKEMaker
// header that uses the universal toolbar or the shared viewer menus.
//
// The client is a progressive enhancement over the server-rendered header:
// it never adds, removes or reroutes an action. It
//   * keeps disabled universal slots focusable and announces their reasons,
//   * gives each toolbar one Tab stop with arrow-key (roving) focus,
//   * on Compact/Hidden viewer headers, gives every secondary action a section
//     in a categorized menu; other headers keep their rows plus a small bar,
//   * anchors narrow-window menus below their heading,
//   * hides universal slots this surface never supports (with a toggle).

const PREFERENCE_KEY = 'ikemaker.toolbarAccess.v1';
const COMPACT_VALUES = Object.freeze(['auto', 'on', 'off']);
const COMPACT_WIDTH = 640;
const COMPACT_HEIGHT = 480;
let storage = null;
let preference = Object.freeze({ compact: 'auto', showUnavailable: false });

function normalizePreference(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return Object.freeze({
    compact: COMPACT_VALUES.includes(source.compact) ? source.compact : 'auto',
    showUnavailable: source.showUnavailable === true
  });
}

function configure(context) {
  storage = context?.globalState || null;
  preference = normalizePreference(storage?.get?.(PREFERENCE_KEY));
}

function current() { return preference; }

async function save(message) {
  if (!message || message.type !== 'ikemakerToolbarPreference') return false;
  const keys = Object.keys(message).sort();
  if (keys.length !== 2 || keys[0] !== 'preference' || keys[1] !== 'type') return true;
  preference = normalizePreference(message.preference);
  try { await storage?.update?.(PREFERENCE_KEY, { ...preference }); } catch (_) {}
  return true;
}

const ICON_FONTS = 'var(--vscode-font-family,"Segoe UI",sans-serif),"Segoe UI Symbol","Segoe UI Emoji","Noto Sans Symbols 2","Noto Sans Symbols","Apple Symbols","DejaVu Sans",sans-serif';

function style() {
  return [
    // Visually hidden live region and reasons.
    '.ikm-sr-only{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}',
    // Persistent bar.
    '.ikm-toolbar-bar{display:flex;align-items:center;gap:3px;min-width:0;max-width:100%;padding:2px 3px;box-sizing:border-box}',
    '.ikemaker-entity-header>.ikm-toolbar-bar{margin-left:auto;padding:0}',
    '.ikm-toolbar-bar>button{box-sizing:border-box;min-height:26px;padding:2px 7px;font:inherit;font-size:12px;white-space:nowrap;cursor:pointer;color:var(--vscode-button-secondaryForeground,var(--vscode-foreground));background:var(--vscode-button-secondaryBackground,var(--vscode-input-background));border:1px solid var(--vscode-button-border,var(--vscode-panel-border))}',
    '.ikm-toolbar-bar>button[hidden]{display:none!important}',
    '.ikm-toolbar-bar select[hidden]{display:none!important}',
    '.ikm-toolbar-bar>:is([data-ikm-presentation-choice],[data-ikm-action-label-choice],[data-ikm-theme-choice]){max-width:100px;min-height:26px;font:inherit;font-size:12px;color:var(--vscode-dropdown-foreground);background:var(--vscode-dropdown-background);border:1px solid var(--vscode-dropdown-border,var(--vscode-panel-border))}',
    '.ikm-toolbar-bar>button[aria-pressed="true"],.ikm-toolbar-bar>button[aria-expanded="true"]{border-color:var(--vscode-focusBorder);background:var(--vscode-list-activeSelectionBackground,var(--vscode-input-background))}',
    '.ikm-toolbar-bar>.ikm-toolbar-favorites{display:flex;flex:1 1 auto;min-width:0;gap:3px;overflow-x:auto;overflow-y:hidden;scrollbar-width:thin}',
    '.ikm-toolbar-bar .viewer-action-favorites-bar{flex-wrap:nowrap!important;overflow-x:auto!important}',
    // Sections that give secondary actions a home inside the category menus.
    '[data-ikm-home]{display:flex;flex-direction:column;align-items:stretch;border-top:1px solid var(--vscode-panel-border)}',
    '[data-ikm-home]>.viewer-menu-section{padding:4px 8px;font-size:11px;color:var(--vscode-descriptionForeground)}',
    '[data-ikm-home] button{display:block;box-sizing:border-box;width:100%;flex:none;min-height:24px;padding:4px 8px;text-align:left;border:0;background:transparent;color:var(--vscode-menu-foreground,var(--vscode-foreground));font:inherit;white-space:nowrap;cursor:pointer}',
    '[data-ikm-home] button:hover,[data-ikm-home] button:focus-visible{background:var(--vscode-menu-selectionBackground,var(--vscode-list-hoverBackground))}',
    '[data-ikm-home] button[aria-disabled="true"]{opacity:.55;cursor:not-allowed}',
    '[data-ikm-home] button[aria-checked="true"]::before{content:"✓ "}',
    '[data-ikm-home] :is([hidden],button[hidden]){display:none!important}',
    '[data-ikm-home]>label{display:flex;align-items:center;gap:6px;padding:4px 8px;font-size:12px;white-space:nowrap}',
    '[data-ikm-home] :is([data-sff-transfer-actions],.viewer-action-favorites-bar){display:flex!important;flex-direction:column;align-items:stretch;overflow:visible!important}',
    '[data-ikm-home="favorites"]:not(:has(.viewer-action-favorites-bar>*)){display:none}',
    'html:not(.ikm-show-unavailable) [data-ikm-home] button.ikm-unsupported{display:none!important}',
    '.viewer-dropdown button[data-toolbar-action-id][hidden]{display:none!important}',
    // A homed row keeps only its context menu on screen.
    '.ikm-homed-row{min-height:0!important;margin:0!important;padding:0!important;border:0!important;gap:0!important}',
    '.ikm-homed-row>:not(.ikemaker-toolbar-context-menu){display:none!important}',
    // Unsupported universal slots stay reachable through More > Show unavailable.
    'html:not(.ikm-show-unavailable) .ikemaker-universal-toolbar__button.ikm-unsupported{display:none!important}',
    // Disabled universal slots stay focusable (aria-disabled), styled as unavailable.
    '.ikemaker-universal-toolbar__button[aria-disabled="true"]{cursor:not-allowed;opacity:.5}',
    '.ikemaker-universal-toolbar__button[aria-disabled="true"]:hover{background:var(--vscode-input-background)}',
    // Menus: grouped actions from other viewers, qualifiers and unverified badge.
    '.viewer-menu-more>summary{list-style:none;cursor:pointer;padding:5px 8px;color:var(--vscode-descriptionForeground);white-space:nowrap}',
    '.viewer-menu-more>summary::-webkit-details-marker{display:none}',
    '.viewer-menu-more>summary::before{content:"▸ ";}',
    '.viewer-menu-more[open]>summary::before{content:"▾ ";}',
    '.viewer-menu-more>div{padding-left:10px;border-left:1px solid var(--vscode-panel-border)}',
    '.viewer-menu-more>div>button{display:block;width:100%;text-align:left;border:0;background:transparent;color:var(--vscode-menu-foreground,var(--vscode-foreground));white-space:nowrap}',
    '.viewer-menu-more>div>button:hover,.viewer-menu-more>summary:hover{background:var(--vscode-menu-selectionBackground,var(--vscode-list-hoverBackground))}',
    '.viewer-menu-qualifier,.viewer-menu-count{color:var(--vscode-descriptionForeground);font-size:11px}',
    '.viewer-menu-badge{margin-left:8px;padding:0 4px;font-size:10px;border:1px solid var(--vscode-panel-border);color:var(--vscode-descriptionForeground)}',
    // Narrow windows: icon rows and universal groups wrap instead of clipping.
    '@media(max-width:700px){.viewer-icon-row{flex-wrap:wrap!important;flex:1 1 100%!important;max-width:100%!important}.ikemaker-universal-toolbar__group{flex-wrap:wrap!important;max-width:100%}.viewer-icon-toolbar{max-width:100%!important}}',
    // Icon glyph fallback fonts.
    `.ikemaker-universal-toolbar__icon,.viewer-icon-row button>span[aria-hidden="true"],.ikm-toolbar-bar>button>span[aria-hidden="true"]{font-family:${ICON_FONTS}}`,
    // Reduced motion for every page that loads the shared toolbar.
    '@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.001ms!important;animation-iteration-count:1!important;transition-duration:.001ms!important;scroll-behavior:auto!important}}',
    // Windows High Contrast / forced colors: state and focus without colour fills.
    '@media(forced-colors:active){'
      + ':where(button,summary,select,input,textarea,a,[tabindex]):focus-visible{outline:2px solid Highlight!important;outline-offset:1px!important}'
      + '.ikemaker-toolbar-context-menu button:focus,.ikemaker-toolbar-context-menu button:hover{outline:2px solid Highlight!important;outline-offset:-2px!important}'
      + '.viewer-dropdown[open]>summary,.viewer-menu-more[open]>summary{outline:1px solid Highlight;outline-offset:-1px}'
      + ':where(.launch-controls,.ikemaker-universal-toolbar,.ikm-toolbar-bar,.viewer-dropdown) :where([aria-pressed="true"],[aria-expanded="true"],[aria-current="true"],[aria-current="page"],[aria-selected="true"],.active){outline:2px solid Highlight!important;outline-offset:-2px!important}'
      + ':where(.launch-controls,.ikemaker-universal-toolbar) [aria-disabled="true"]{color:GrayText!important;border-color:GrayText!important;opacity:1!important}'
      + '.viewer-dropdown>div,.viewer-menu-more>div,.ikemaker-toolbar-context-menu,.viewer-toolbar-dialog{border:1px solid CanvasText!important}'
      + '.ikemaker-universal-toolbar__button,.viewer-icon-row button,.ikm-toolbar-bar>button{border:1px solid ButtonText!important}'
      + '.viewer-menu-badge{border-color:GrayText;color:GrayText}'
      + '}',
    // Pane header switch and its Arrange menu, for any viewer that marks a pane header host.
    "html:not([data-ikm-pane-headers=off]) [data-ikm-pane-arrange]{display:none}",
    "[data-ikm-pane-headers][hidden]{display:none!important}",
    "[data-ikm-pane-arrange]{font:inherit;font-size:12px;width:22px;min-width:22px;height:22px;padding:0;cursor:pointer;color:var(--vscode-button-secondaryForeground,var(--vscode-foreground));background:var(--vscode-button-secondaryBackground,var(--vscode-input-background));border:1px solid var(--vscode-button-border,var(--vscode-panel-border,GrayText))}",
    "[data-pane-arrange-dialog]{position:fixed;z-index:2147483647;display:flex;flex-direction:column;gap:6px;padding:8px;box-sizing:border-box;max-width:min(300px,calc(100vw - 16px));background:var(--vscode-editorWidget-background,Canvas);color:var(--vscode-editorWidget-foreground,CanvasText);border:1px solid var(--vscode-focusBorder,Highlight)}",
    "label[data-ikm-pane-headers] [data-ikm-short]{display:none}",
    "@media (max-width:640px){html[data-ikm-pane-headers=off] label[data-ikm-pane-headers] [data-ikm-long]{display:none}html[data-ikm-pane-headers=off] label[data-ikm-pane-headers] [data-ikm-short]{display:inline}}",
    require('./header_overflow').style(),
    require('./icons_flat').style(),
    require('./menu_presentation').style(), require('./toolbar_art').style(), require('./field_presentation').style(), require('./dark_chrome').style()
  ].join('');
}

function client(config, getBridge) {
  'use strict';
  if (globalThis.ikemakerToolbarAccessBound) return;
  if (typeof document === 'undefined' || typeof MutationObserver !== 'function' || typeof HTMLButtonElement !== 'function' || !document.documentElement || typeof document.documentElement.closest !== 'function') return;
  globalThis.ikemakerToolbarAccessBound = true;
  if (!document.body) { document.addEventListener('DOMContentLoaded', () => { globalThis.ikemakerToolbarAccessBound = false; client(config, getBridge); }, { once: true }); return; }
  const doc = document, root = doc.documentElement, STATE_KEY = 'ikemakerToolbarAccess';
  const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const bridge = () => { try { return getBridge() || null; } catch (_) { return null; } };
  // Chromium keeps boxes for content inside a closed <details>; treat it as hidden.
  const visible = element => {
    if (!element || !element.isConnected || !element.getClientRects().length || element.closest('[hidden]')) return false;
    const closed = element.closest('details:not([open])');
    return !closed || closed.querySelector(':scope>summary') === element;
  };
  const UNSUPPORTED = /is not available in this viewer yet\.?\s*$/i;

  let preference = { compact: config.compact || 'auto', showUnavailable: config.showUnavailable === true };
  try { const saved = bridge()?.getState?.()?.[STATE_KEY]; if (saved && ['auto', 'on', 'off'].includes(saved.compact)) preference = { compact: saved.compact, showUnavailable: saved.showUnavailable === true }; } catch (_) {}
  const persist = () => {
    const api = bridge();
    try { const state = api?.getState?.() || {}; api?.setState?.({ ...state, [STATE_KEY]: { ...preference } }); } catch (_) {}
    // Only the shared launch-controls host understands this message.
    if (doc.querySelector('.launch-controls')) try { api?.postMessage?.({ type: 'ikemakerToolbarPreference', preference: { ...preference } }); } catch (_) {}
  };

  let announcer = null;
  const announce = text => {
    if (!announcer) { announcer = doc.createElement('div'); announcer.className = 'ikm-sr-only'; announcer.setAttribute('role', 'status'); announcer.setAttribute('aria-live', 'polite'); doc.body.append(announcer); }
    announcer.textContent = '';
    setTimeout(() => { announcer.textContent = text; }, 40);
  };

  // --- A2: disabled universal slots stay focusable and explain themselves.
  const nativeDisabled = Object.getOwnPropertyDescriptor(HTMLButtonElement.prototype, 'disabled');
  const reasonOf = button => {
    const described = button.getAttribute('aria-description');
    if (described) return described;
    const match = String(button.title || '').match(/unavailable:\s*(.+)$/i);
    return match ? match[1] : 'This action is not available here.';
  };
  // A button that leads to another viewer is never a dead end: without a file for it, it opens that viewer's start page.
  const landing = button => (config.landing || {})[button?.dataset?.universalSlot];
  const land = button => bridge()?.postMessage?.({ type: config.landingType, place: landing(button), reason: reasonOf(button).slice(0, 400) });
  const adopt = button => {
    if (button.ikmAdopted || !nativeDisabled?.set) return;
    let state = button.hasAttribute('disabled'), ownedReason = state && button.hasAttribute('aria-description');
    const sync = () => {
      nativeDisabled.set.call(button, false);
      const lands = state && landing(button);
      if (state) {
        button.setAttribute('aria-disabled', lands ? 'false' : 'true');
        if (!button.getAttribute('aria-description')) { const match = String(button.title || '').match(/unavailable:\s*(.+)$/i); if (match) { button.setAttribute('aria-description', match[1]); ownedReason = true; } }
      } else {
        if (button.getAttribute('aria-disabled') === 'true') button.setAttribute('aria-disabled', 'false');
        if (ownedReason) { button.removeAttribute('aria-description'); ownedReason = false; }
      }
      if (lands) {
        const reason = reasonOf(button), name = String(button.title || '').split(' — unavailable:')[0] || button.getAttribute('aria-label') || '';
        const title = name + ' · ' + (UNSUPPORTED.test(reason) ? '' : reason + ' ') + config.landingHint;
        if (/unavailable:/i.test(button.title)) button.title = title;
      }
      button.classList.toggle('ikm-unavailable', state && !lands);
      button.classList.toggle('ikm-unsupported', state && !lands && UNSUPPORTED.test(reasonOf(button)));
    };
    try { Object.defineProperty(button, 'disabled', { configurable: true, get() { return state; }, set(value) { state = Boolean(value); sync(); } }); } catch (_) { return; }
    button.ikmAdopted = true;
    sync();
    new MutationObserver(() => { if (button.hasAttribute('disabled')) { state = true; sync(); } else if (state && landing(button) && (button.getAttribute('aria-disabled') === 'true' || /unavailable:/i.test(button.title))) sync(); }).observe(button, { attributes: true, attributeFilter: ['disabled', 'aria-disabled', 'title'] });
  };
  const guard = event => {
    const button = event.target?.closest?.('[data-universal-slot]');
    if (!button || !button.ikmAdopted || !button.disabled) return;
    event.preventDefault(); event.stopImmediatePropagation();
    if (event.type === 'click' && landing(button)) land(button);
    else if (event.type === 'click') announce(`${button.getAttribute('aria-label') || 'This action'} is unavailable. ${reasonOf(button)}`);
  };
  doc.addEventListener('click', guard, true);
  doc.addEventListener('auxclick', guard, true);

  // --- A1: one Tab stop per toolbar, arrow keys inside it.
  const ROVING = [
    { container: '.ikemaker-universal-toolbar', items: '[data-universal-slot]', axis: 'both' },
    { container: '.viewer-dropdown-toolbar', items: ':scope>[data-ikm-edit-history]>button,:scope>[data-ikm-history]>button,:scope>details.viewer-dropdown>summary,:scope>button', axis: 'horizontal' },
    { container: '.viewer-icon-toolbar:not([data-air-viewer-toolbar])', items: 'button', axis: 'both' },
    { container: '[data-air-viewer-toolbar]', items: '.viewer-icon-row > button, [data-air-viewer-disclosures] > details > summary, :scope > [data-air-toolbar-more]', axis: 'both' },
    { container: '[data-sff-viewer-toolbar]', items: '[data-sff-viewer-icons] > button, [data-sff-viewer-disclosures] > details > summary, :scope > [data-sff-toolbar-more]', axis: 'both' },
    { container: '[data-snd-file-toolbar]', items: '.viewer-icon-row > button, :scope > [data-ikm-overflow]', axis: 'both' },
    { container: '.viewer-action-favorites-bar', items: ':scope>button', axis: 'both' },
    { container: '.ikm-toolbar-bar', items: ':scope>button,:scope>.ikm-toolbar-favorites>button,:scope>.ikm-toolbar-favorites .viewer-action-favorites-bar>button', axis: 'horizontal' }
  ];
  const itemsFor = (container, spec) => { try { return [...container.querySelectorAll(spec.items)].filter(item => !item.disabled || item.ikmAdopted).filter(visible); } catch (_) { return []; } };
  const setupRoving = () => {
    for (const spec of ROVING) for (const container of doc.querySelectorAll(spec.container)) {
      // Favorites moved into the compact bar rove with the bar itself.
      if (spec.container === '.viewer-action-favorites-bar' && container.closest('.ikm-toolbar-bar')) { container.ikmRoving = null; continue; }
      const items = itemsFor(container, spec);
      if (!items.length) continue;
      container.ikmRoving = spec;
      const current = items.find(item => item === doc.activeElement) || items.find(item => item.ikmRoveCurrent) || items[0];
      for (const item of items) { item.tabIndex = item === current ? 0 : -1; item.ikmRoveCurrent = item === current; }
    }
  };
  // History availability can change without adding or removing any controls.
  doc.addEventListener('ikemaker-toolbar-state-changed', setupRoving);
  const containerOf = target => { for (const spec of ROVING) { const container = target?.closest?.(spec.container); if (container?.ikmRoving) return container; } return null; };
  doc.addEventListener('focusin', event => {
    const container = containerOf(event.target); if (!container) return;
    const items = itemsFor(container, container.ikmRoving); if (!items.includes(event.target)) return;
    for (const item of items) { item.tabIndex = item === event.target ? 0 : -1; item.ikmRoveCurrent = item === event.target; }
  });
  doc.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    // Nested "More from …" menu groups: Right opens, Left closes.
    const nested = event.target?.closest?.('details.viewer-menu-more');
    if (nested && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) {
      if (event.key === 'ArrowRight' && event.target.matches('details.viewer-menu-more>summary')) { event.preventDefault(); event.stopPropagation(); nested.open = true; nested.querySelector(':scope>div>button:not(:disabled)')?.focus(); return; }
      if (event.key === 'ArrowLeft' && !event.target.matches('details.viewer-menu-more>summary')) { event.preventDefault(); event.stopPropagation(); nested.open = false; nested.querySelector(':scope>summary')?.focus(); return; }
    }
    const container = containerOf(event.target); if (!container) return;
    const spec = container.ikmRoving, items = itemsFor(container, spec), at = items.indexOf(event.target);
    if (at < 0) return;
    if (event.target.matches(':is([data-air-viewer-disclosures],[data-sff-viewer-disclosures]) > details > summary') && ['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    const keys = spec.axis === 'both' ? ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'] : ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const back = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (at + (back ? -1 : 1) + items.length) % items.length;
    const details = event.target.closest('details.viewer-dropdown');
    if (details?.open && items[next] !== event.target) details.open = false;
    items[next].focus();
    items[next].scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
  }, true);

  // --- A3/B5: expanded state for nested groups; anchor narrow-window menus.
  doc.addEventListener('toggle', event => {
    const details = event.target;
    if (!(details instanceof HTMLDetailsElement)) return;
    if (details.matches('.viewer-menu-more')) { details.querySelector(':scope>summary')?.setAttribute('aria-expanded', details.open ? 'true' : 'false'); return; }
    if (!details.matches('.viewer-dropdown')) return;
    const panel = details.querySelector(':scope>div'), summary = details.querySelector(':scope>summary');
    if (!panel || !summary) return;
    if (details.open && (root.classList.contains('ikm-toolbar-compact') || innerWidth <= 700)) {
      const rect = summary.getBoundingClientRect(), top = Math.max(4, Math.min(rect.bottom + 2, innerHeight - 96));
      Object.assign(panel.style, { position: 'fixed', top: top + 'px', left: '8px', right: '8px', minWidth: '0', boxSizing: 'border-box', maxHeight: Math.max(88, innerHeight - top - 8) + 'px' });
      panel.dataset.ikmAnchored = 'true';
    } else if (panel.dataset.ikmAnchored) {
      for (const key of ['position', 'top', 'left', 'right', 'minWidth', 'boxSizing', 'maxHeight']) panel.style[key] = '';
      delete panel.dataset.ikmAnchored;
    }
  }, true);

  // --- Menu homes. Headers with a Compact/Hidden size keep one menu row: every
  // secondary action has a place in a categorized menu. Real controls are moved
  // where they own their handlers; controls bound to a toolbar root stay there
  // and get a menu entry that clicks the original. Other headers keep their rows.
  const launch = doc.querySelector('.launch-controls');
  const universal = doc.querySelector('.ikemaker-universal-toolbar');
  const anchor = launch || universal;
  if (!anchor) { setupRoving(); return; }
  const entity = launch?.querySelector('.ikemaker-entity-header') || null;
  const airEntityHost = doc.querySelector('[data-air-header-entities]');
  const labelHost = doc.querySelector('[data-air-header-button-labels],[data-sff-header-button-labels],[data-palette-header-button-labels],[data-snd-header-button-labels]');
  const airMenu = airEntityHost ? launch?.querySelector('[data-air-menu-bar]') : null;
  const menuBar = launch?.querySelector('.viewer-dropdown-toolbar') || null;
  const homed = Boolean(menuBar && labelHost);
  const bar = doc.createElement('div');
  bar.className = 'ikm-toolbar-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Toolbar shortcuts');
  const makeButton = (label, icon, title) => { const button = doc.createElement('button'); button.type = 'button'; button.setAttribute('aria-label', label); button.title = title || label; const glyph = doc.createElement('span'); glyph.setAttribute('aria-hidden', 'true'); glyph.textContent = icon; button.append(glyph, ' ' + label); return button; };
  const jump = makeButton('Jump to viewer', '↓', 'Jump to viewer content'); jump.dataset.ikmJump = 'true';
  const resetSource = () => doc.querySelector('[data-viewer-layout-reset]');
  const reset = makeButton('Reset viewer layout', '↺', 'Reset this viewer’s panel layout'); reset.hidden = !resetSource();
  const choice = (name, help, values, data, selected) => {
    const select = doc.createElement('select');
    select.hidden = true;
    select.dataset[data] = '';
    select.setAttribute('aria-label', name);
    select.title = help;
    for (const [value, label] of values) {
      const option = doc.createElement('option');
      option.value = value;
      option.textContent = label;
      select.append(option);
    }
    select.value = selected;
    return select;
  };
  const presentation = choice('Viewer explanations', 'Show explanations inline or on demand', [['guided', 'Guided'], ['compact', 'Compact']], 'ikmPresentationChoice', root.dataset.ikmPresentation || 'compact');
  const actionLabels = choice('Viewer action labels', 'Choose icons or named buttons', [['icons', 'Icons'], ['named', 'Named buttons']], 'ikmActionLabelChoice', root.dataset.ikmActionLabels || 'named');
  // Only pages with the shared viewer colors have something to switch.
  const theme = doc.querySelector('.viewer-toolbar-options[data-viewer-colors]')
    ? choice('Viewer theme', '', config.themes || [], 'ikmThemeChoice', 'default') : null;
  const unavailableLabel = doc.createElement('label'), unavailableBox = doc.createElement('input'); unavailableBox.type = 'checkbox'; unavailableLabel.append(unavailableBox, doc.createElement('span'));
  const resetToolbar = doc.createElement('button'); resetToolbar.type = 'button'; resetToolbar.textContent = 'Reset toolbar'; resetToolbar.title = 'Restore default toolbar visibility';
  if (labelHost) labelHost.append(actionLabels);
  if (labelHost && theme) {
    const themeLabel = doc.createElement('label');
    themeLabel.dataset.ikmHeaderTheme = '';
    themeLabel.append('Theme', theme);
    labelHost.after(themeLabel);
  }
  // A viewer whose panes can drop their headers marks itself; no other page gets these two controls.
  // viewer_presentation owns the checkbox state, the pane binding owns the button.
  let paneHeaderControls = false;
  const addPaneHeaderControls = () => {
    if (paneHeaderControls || !labelHost || !doc.querySelector('[data-pane-header-host]')) return;
    paneHeaderControls = true;
    const label = doc.createElement('label'), box = doc.createElement('input'), arrange = doc.createElement('button');
    label.dataset.ikmPaneHeaders = '';
    label.title = 'Show or hide the title and move bars of this viewer’s panes';
    label.hidden = !root.dataset.ikmPresentationReady;
    box.type = 'checkbox'; box.dataset.ikmPaneHeaderChoice = '';
    box.checked = root.dataset.ikmPaneHeaders !== 'off';
    // While headers are off the words shorten, which makes room for the Arrange button on the same row.
    const long = doc.createElement('span'), short = doc.createElement('span');
    long.dataset.ikmLong = ''; long.textContent = 'Pane headers';
    short.dataset.ikmShort = ''; short.textContent = 'Titles';
    box.setAttribute('aria-label', 'Pane headers');
    label.append(box, long, short);
    arrange.type = 'button'; arrange.dataset.ikmPaneArrange = '';
    // An icon keeps the main header on one row at compact widths; its own drawing keeps the shared button art off it.
    arrange.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path stroke="currentColor" fill="none" stroke-width="1.5" d="M2 5H13 M10 2L13 5L10 8 M14 11H3 M6 8L3 11L6 14"/></svg>';
    arrange.setAttribute('aria-label', 'Arrange panes');
    // The shared button tones read these words; none of them may mark this neutral button as destructive.
    arrange.title = 'Arrange panes: swap or move them, or reset their places, while headers are hidden';
    arrange.setAttribute('aria-haspopup', 'dialog');
    const last = doc.querySelector('[data-ikm-header-theme]') || labelHost;
    last.after(label, arrange);
  };
  // One Arrange menu for every viewer. The pane binding puts ikemakerPaneArrange() on its header host,
  // returning { groups: [[name, [[text, run]]]], reset } for the panes as they are now.
  let paneMenu = null, paneOpener = null;
  const closePaneMenu = restore => {
    if (!paneMenu) return;
    paneMenu.remove(); paneMenu = null;
    if (restore && paneOpener?.getClientRects().length) paneOpener.focus();
  };
  const openPaneMenu = button => {
    const offer = doc.querySelector('[data-pane-header-host]')?.ikemakerPaneArrange;
    if (!offer) return;
    const { groups, reset } = offer();
    paneOpener = button;
    paneMenu = doc.createElement('div');
    paneMenu.setAttribute('role', 'dialog');
    paneMenu.setAttribute('aria-label', 'Arrange panes');
    paneMenu.dataset.paneArrangeDialog = '';
    const select = doc.createElement('select'), runs = [];
    select.setAttribute('aria-label', 'Pane change');
    for (const [name, items] of groups) {
      const group = doc.createElement('optgroup');
      group.label = name;
      for (const [text, run] of items) {
        const option = doc.createElement('option');
        option.value = String(runs.push(run) - 1);
        option.textContent = name + ' ' + text;
        group.appendChild(option);
      }
      select.appendChild(group);
    }
    const act = (text, run) => {
      const item = doc.createElement('button');
      item.type = 'button'; item.textContent = text;
      item.addEventListener('click', () => { run?.(); closePaneMenu(true); });
      return item;
    };
    if (runs.length) paneMenu.append(select, act('Apply', () => runs[select.value]?.()));
    else { const none = doc.createElement('span'); none.textContent = 'No pane changes are available here.'; paneMenu.append(none); }
    if (reset) paneMenu.append(act('Reset pane positions', reset));
    paneMenu.append(act('Cancel'));
    paneMenu.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closePaneMenu(true); } });
    doc.body.appendChild(paneMenu);
    const box = button.getBoundingClientRect();
    paneMenu.style.left = Math.max(8, Math.min(box.left, innerWidth - paneMenu.offsetWidth - 8)) + 'px';
    paneMenu.style.top = Math.max(8, Math.min(box.bottom + 4, innerHeight - paneMenu.offsetHeight - 8)) + 'px';
    (paneMenu.querySelector('select') || paneMenu.querySelector('button')).focus();
  };
  doc.addEventListener('click', event => {
    const button = event.target.closest?.('[data-ikm-pane-arrange]');
    if (button) { if (paneMenu) closePaneMenu(true); else openPaneMenu(button); }
  });
  doc.addEventListener('pointerdown', event => {
    if (paneMenu && !paneMenu.contains(event.target) && !event.target.closest?.('[data-ikm-pane-arrange]')) closePaneMenu(false);
  }, true);
  doc.addEventListener('ikmPresentationChanged', () => { if (root.dataset.ikmPaneHeaders !== 'off') closePaneMenu(false); });
  doc.addEventListener('ikmPaneArrangeClose', () => closePaneMenu(false));
  addPaneHeaderControls();
  if (entity && airEntityHost) airEntityHost.append(entity);
  if (airMenu) {
    const rightBrowser = airMenu.querySelector('.viewer-right-browser-button');
    if (rightBrowser) airMenu.append(rightBrowser);
    const destinations = launch.querySelector('.viewer-destination-strip');
    // Keep the DOM focus order in step with the AIR header rows.
    launch.prepend(airMenu);
    if (destinations) airMenu.after(destinations);
  }

  const closeMenu = node => {
    const details = node.closest?.('details.viewer-dropdown');
    if (!details) return null;
    details.open = false;
    const summary = details.querySelector(':scope>summary'); summary?.focus();
    return summary;
  };
  const homes = new Map();
  // One labelled section inside a category menu, created on first use.
  const home = (key, menus, label, first) => {
    let node = homes.get(key);
    if (node) return node;
    let panel = null;
    for (const name of menus) { panel = menuBar.querySelector('details.viewer-dropdown[data-toolbar-menu="' + name + '"]>div'); if (panel) break; }
    panel = panel || menuBar.querySelector('details.viewer-dropdown>div');
    if (!panel) return null;
    node = doc.createElement('div'); node.dataset.ikmHome = key; node.setAttribute('role', 'group'); node.setAttribute('aria-label', label);
    const heading = doc.createElement('div'); heading.className = 'viewer-menu-section'; heading.setAttribute('role', 'presentation'); heading.textContent = label;
    node.append(heading);
    if (first) panel.prepend(node); else panel.append(node);
    homes.set(key, node);
    return node;
  };
  const HOMES = {
    transfer: () => home('transfer', ['Sprites'], 'Transfer', true),
    file: () => home('file', ['Project'], 'File and recovery'),
    run: () => home('run', ['Project'], 'Run'),
    edit: () => home('edit', ['Edit'], 'Edit commands'),
    sounds: () => home('sounds', ['Sounds'], 'Sound actions'),
    layout: () => home('layout', ['View'], 'Layout and navigation'),
    tools: () => home('tools', ['Tools', 'View'], 'Viewer tools'),
    help: () => home('help', ['Help', 'View'], 'Help and updates'),
    favorites: () => home('favorites', ['View'], 'Favorites'),
    settings: () => home('settings', ['View'], 'Settings and customization')
  };
  const SLOT_HOME = { close: 'file', save: 'file', 'auto-save': 'file', 'save-as': 'file', 'text-source': 'file', backup: 'file', recovery: 'file', run: 'run', versus: 'run', training: 'run', restart: 'run', updates: 'help', help: 'help', settings: 'settings' };
  // Universal slots whose action already has its own entry in the menus.
  const SLOT_MENU_ID = { backup: 'shared.backup', run: 'shared.game', versus: 'shared.versus', training: 'shared.training', restart: 'command.ikemen.restartRunning' };
  const hasMenuEntry = id => Boolean(id && [...menuBar.querySelectorAll('[data-toolbar-action-id]')].some(node => node.dataset.toolbarActionId === id));
  const onCategoryRow = slot => {
    const strip = launch.querySelector('.viewer-destination-strip');
    if (!strip) return false;
    if (['versus', 'training', 'restart'].includes(slot)) return Boolean(strip.querySelector('[data-destination-options="run"]'));
    return [...strip.querySelectorAll('[data-destination-slot="' + slot + '"]')].some(node => !node.closest('[data-sff-destination-group="extras"]'));
  };
  const mirrored = new WeakSet();
  const proxy = (original, key, label, id) => {
    const target = HOMES[key]?.();
    if (!target) return;
    const entry = doc.createElement('button');
    entry.type = 'button'; entry.setAttribute('role', 'menuitem'); entry.dataset.ikmHomeFor = id; entry.textContent = label;
    const off = () => !landing(original) && (original.disabled === true || original.getAttribute('aria-disabled') === 'true');
    const sync = () => {
      entry.setAttribute('aria-disabled', off() ? 'true' : 'false');
      entry.title = original.title || label;
      const pressed = original.getAttribute('aria-pressed');
      if (pressed === 'true' || pressed === 'false') { entry.setAttribute('role', 'menuitemcheckbox'); entry.setAttribute('aria-checked', pressed); }
      entry.classList.toggle('ikm-unsupported', original.classList.contains('ikm-unsupported'));
    };
    entry.addEventListener('click', event => {
      event.preventDefault(); event.stopPropagation();
      sync();
      if (off()) { announce(label + ' is unavailable. ' + reasonOf(original)); return; }
      closeMenu(entry);
      original.click();
    });
    // Secondary options (open beside, match setup, update channel) belong to the original.
    const options = event => {
      event.preventDefault(); event.stopPropagation();
      const rect = entry.getBoundingClientRect(), dropdown = entry.closest('details.viewer-dropdown'), summary = dropdown?.querySelector(':scope>summary');
      // Close the category first: an open one takes Escape away from the options.
      if (dropdown) dropdown.open = false;
      original.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: Math.max(1, rect.left + 8), clientY: Math.max(1, rect.bottom) }));
      const opened = universal?.querySelector('.ikemaker-toolbar-context-menu');
      // The original is hidden, so focus returns to the category instead.
      if (opened) opened.addEventListener('keydown', key => { if (key.key === 'Escape') setTimeout(() => summary?.focus()); });
      else summary?.focus();
    };
    entry.addEventListener('contextmenu', options);
    entry.addEventListener('keydown', event => { if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) options(event); });
    new MutationObserver(sync).observe(original, { attributes: true });
    sync();
    target.append(entry);
  };
  const fillHomes = () => {
    if (universal) {
      universal.classList.add('ikm-homed-row');
      for (const original of universal.querySelectorAll('[data-universal-slot]')) {
        if (mirrored.has(original)) continue;
        mirrored.add(original);
        adopt(original);
        const slot = original.dataset.universalSlot;
        if (onCategoryRow(slot) || hasMenuEntry(SLOT_MENU_ID[slot])) continue;
        // The menus' own Close is the editor command; this one is the viewer's guarded close, so it says so.
        proxy(original, SLOT_HOME[slot] || 'tools', slot === 'close' ? 'Close this viewer' : slot === 'auto-save' ? 'Asset Auto Save' : original.getAttribute('aria-label') || original.textContent.trim() || slot, slot);
      }
    }
    for (const row of launch.querySelectorAll('.viewer-icon-toolbar:not([data-air-viewer-toolbar])')) {
      row.classList.add('ikm-homed-row');
      for (const original of row.querySelectorAll('button')) {
        if (mirrored.has(original) || original.closest('.ikemaker-toolbar-context-menu') || original.hasAttribute('data-toolbar-icon-search') || original.hasAttribute('data-toolbar-context-action')) continue;
        mirrored.add(original);
        const id = original.dataset.toolbarIconAction;
        if (hasMenuEntry(id)) continue;
        const label = original.getAttribute('aria-label') || original.textContent.trim();
        if (!label) continue;
        const key = /^(undo|redo)\b/i.test(label) ? 'edit' : /sound|wav|loop|^(play|pause|stop)\b/i.test(label) ? 'sounds' : /layout|back|forward|pinned|compare/i.test(label) ? 'layout' : 'tools';
        proxy(original, key, label, id || label);
      }
    }
  };
  const favoriteBar = () => doc.querySelector('.viewer-action-favorites-bar');
  const homeFavorites = () => {
    const favs = favoriteBar();
    if (favs && !favs.closest('[data-ikm-home]')) HOMES.favorites()?.append(favs);
  };

  // The menu's Asset Auto Save and the toolbar's Auto Save run the same toggle; show the one that carries its state.
  const showAutoSaveOnce = () => {
    const generic = menuBar.querySelector('[data-toolbar-action-id="shared.autosave"]');
    if (generic && menuBar.querySelector('[data-ikm-home-for="auto-save"]') && !generic.hidden) generic.hidden = true;
  };
  const transferActions = homed && doc.querySelector('[data-sff-transfer-actions]');
  if (homed) {
    if (transferActions) {
      const target = HOMES.transfer();
      if (target) {
        target.append(transferActions); transferActions.hidden = false;
        // The menu's generic Quick Transfer entry reaches the same SFF handler; show it once.
        const generic = menuBar.querySelector('[data-toolbar-action-id="sff.transfer.quick"]');
        if (generic) generic.hidden = true;
        transferActions.addEventListener('click', event => { if (event.target.closest('[data-transfer-command]')) closeMenu(transferActions); });
      }
    }
    HOMES.layout()?.append(jump, reset);
    fillHomes();
    showAutoSaveOnce();
    homeFavorites();
    const settings = HOMES.settings();
    const explanations = doc.createElement('label'); explanations.textContent = 'Explanations '; explanations.append(presentation);
    settings?.append(explanations, unavailableLabel, resetToolbar);
  } else {
    bar.append(jump, reset, presentation);
    if (!labelHost) bar.append(actionLabels, ...(theme ? [theme] : []));
    bar.append(unavailableLabel, resetToolbar);
    if (launch) launch.prepend(bar); else universal.before(bar);
  }

  const unsupportedCount = () => doc.querySelectorAll('.ikemaker-universal-toolbar__button.ikm-unsupported').length;
  // Writes only real changes: the body observer also watches these nodes.
  const setHidden = (element, value) => { if (element.hidden !== value) element.hidden = value; };
  const setText = (element, value) => { if (element.textContent !== value) element.textContent = value; };
  const renderOptions = () => {
    const count = unsupportedCount();
    setHidden(unavailableLabel, count === 0);
    unavailableBox.checked = preference.showUnavailable;
    setText(unavailableLabel.lastChild, `Show actions this viewer does not support (${count})`);
    root.classList.toggle('ikm-show-unavailable', preference.showUnavailable);
    setHidden(reset, !resetSource() || Boolean(launch?.querySelector('[data-sff-viewer-toolbar]')));
  };

  jump.addEventListener('click', () => {
    closeMenu(jump);
    const header = launch || universal;
    const candidates = [...doc.querySelectorAll('main,[role="main"],.app,#app,button,summary,select,input,textarea,a[href],[tabindex]:not([tabindex="-1"]),canvas,[contenteditable="true"]')];
    const after = candidates.find(element => !header.contains(element) && !bar.contains(element) && !element.disabled && (header.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) && visible(element));
    if (!after) { announce('No viewer content to jump to.'); return; }
    const focusable = after.matches('button,summary,select,input,textarea,a[href],[tabindex],[contenteditable="true"]') ? after : (after.querySelector('button,summary,select,input,textarea,a[href],[tabindex]:not([tabindex="-1"]),[contenteditable="true"]') || after);
    if (focusable === after && !after.matches('button,summary,select,input,textarea,a[href],[tabindex],[contenteditable="true"]')) after.tabIndex = -1;
    focusable.focus();
    focusable.scrollIntoView?.({ block: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
  });
  reset.addEventListener('click', () => { const source = resetSource(); if (source) { closeMenu(reset); source.click(); announce('Viewer layout reset.'); } });
  resetToolbar.addEventListener('click', () => { preference = { compact: 'auto', showUnavailable: false }; persist(); renderOptions(); setupRoving(); closeMenu(resetToolbar); announce('Toolbar reset.'); });
  unavailableBox.addEventListener('change', () => { preference = { ...preference, showUnavailable: unavailableBox.checked }; persist(); renderOptions(); setupRoving(); });

  for (const button of doc.querySelectorAll('[data-universal-slot]')) adopt(button);
  root.classList.toggle('ikm-toolbar-compact', homed);
  renderOptions();
  setupRoving();
  let scheduled = false;
  const refresh = () => { if (scheduled) return; scheduled = true; requestAnimationFrame(() => { scheduled = false; for (const button of doc.querySelectorAll('[data-universal-slot]')) adopt(button); if (homed) { fillHomes(); homeFavorites(); } addPaneHeaderControls(); renderOptions(); setupRoving(); }); };
  new MutationObserver(records => { if (records.some(record => !bar.contains(record.target) || record.type === 'childList')) refresh(); }).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
}

function clientScript(options = {}) {
  const variable = typeof options.vscodeVariable === 'string' && /^[A-Za-z_$][\w$]*$/.test(options.vscodeVariable) ? options.vscodeVariable : '';
  const getter = variable ? `()=>{try{return ${variable}}catch(_){return globalThis.ikemakerToolbarBridge||null}}` : '()=>globalThis.ikemakerToolbarBridge||null';
  const config = { compact: preference.compact, showUnavailable: preference.showUnavailable, compactWidth: COMPACT_WIDTH, compactHeight: COMPACT_HEIGHT, landing: require('./header_landing').SLOTS, landingType: require('./header_landing').MESSAGE, landingHint: require('./header_landing').HINT, themes: require('./viewer_presentation').THEME_LABELS };
  return `(${client.toString()})(${JSON.stringify(config)},${getter});` + require('./header_overflow').clientScript() + require('./menu_presentation').clientScript() + require('./toolbar_art').clientScript();
}

module.exports = { PREFERENCE_KEY, COMPACT_WIDTH, COMPACT_HEIGHT, normalizePreference, configure, current, save, style, clientScript };
