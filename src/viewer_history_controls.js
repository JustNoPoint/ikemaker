'use strict';

const path = require('node:path');

// Back, Forward and Recent screens for the viewer header. The session history in viewer_navigation.js
// decides everything: this file only draws it, sends one request and names the visits for the menu.
//
// Page to host, always under the existing 'viewerHistory' type:
//   direction 'back' | 'forward' | 'recent' | 'ready' | 'open:visit-N'
// Host to page: 'viewerHistoryState' {back, forward, busy} and 'viewerHistoryRecent' {entries}.
// An entry holds display text and its session id. It never holds a path, selection data or DEF content,
// and nothing the page sends besides the id is used to choose what opens.

const OPEN = /^open:(visit-\d{1,12})$/;
const DIRECTIONS = new Set(['back', 'forward', 'recent', 'ready', 'edit']);
const LIMIT = 10;
const SCREENS = Object.freeze({
  sff: 'SFF Viewer', sff_browser: 'Sprite Browser', sff_creator: 'Advanced Creator', air: 'AIR Viewer', snd: 'SND Viewer', palette: 'Palette Workshop',
  source: 'Text editor', viewer_code: 'Text Editor Viewer', code: 'Code Structure', stage: 'Stage Workspace', storyboard: 'Storyboard', screenpack: 'Screenpack Workspace',
  constants: 'Move Constants', commands: 'Commands / Movelist'
});

const key = value => value ? path.resolve(value).toLowerCase() : '';
const screenName = kind => Object.hasOwn(SCREENS, kind) ? SCREENS[kind]
  : String(kind || 'viewer').replace(/[_-]+/g, ' ').replace(/^./, letter => letter.toUpperCase());

// The file name, with just enough parent folders to tell it from the other files in the list.
function namer(files) {
  const all = new Map(files.filter(Boolean).map(file => [key(file), path.resolve(file).split(/[\\/]/).filter(Boolean)]));
  return file => {
    if (!file) return '';
    const own = path.resolve(file).split(/[\\/]/).filter(Boolean);
    const end = (parts, size) => parts.slice(-size).join('/').toLowerCase();
    let size = 1;
    while (size < own.length - 1 && [...all].some(([other, parts]) => other !== key(file) && end(parts, size) === end(own, size))) size++;
    return own.slice(-size).join('/');
  };
}

function selection({ kind, reference, line }) {
  if (kind === 'source') return Number.isInteger(line) ? 'Line ' + (line + 1) : '';
  if (!Number.isInteger(reference?.group)) return '';
  if (kind === 'air') return 'Action ' + reference.group + (Number.isInteger(reference.frameIndex) ? ', frame ' + (reference.frameIndex + 1) : '');
  if (!Number.isInteger(reference.number)) return '';
  if (kind === 'snd') return 'Sound ' + reference.group + ',' + reference.number;
  return kind === 'sff' || kind === 'sff_browser' ? 'Sprite ' + reference.group + ',' + reference.number : '';
}

function ownerText(entry, name) {
  if (entry.route === 'owner-ambiguous') return 'Character not determined';
  const def = entry.ownerDef || entry.archiveContext?.ownerDef;
  const shared = entry.archiveContext?.prefix ? 'shared ' + String(entry.archiveContext.prefix).toUpperCase() : '';
  return [def ? name(def) : '', shared].filter(Boolean).join(', ');
}

// here: the point being viewed, used only to tell equal file names apart.
function menuEntries(visits, here = {}) {
  const list = visits.slice(0, LIMIT);
  const files = namer([...list, here].map(item => item?.filename));
  const owners = namer([...list, here].map(item => item?.ownerDef || item?.archiveContext?.ownerDef));
  return list.map(item => ({
    id: item.id,
    screen: screenName(item.kind),
    file: files(item.filename),
    detail: [ownerText(item, owners), selection(item)].filter(Boolean).join(' · '),
    steps: Math.abs(item.offset) + (item.offset < 0 ? ' back' : ' forward')
  }));
}

const plain = value => value !== null && typeof value === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(value));

// point() describes the panel that sent the message. Returns false only for another message type.
async function handle(message, panel, point) {
  if (message?.type !== 'viewerHistory') return false;
  if (!plain(message) || Object.keys(message).some(name => !['type', 'direction', 'navigationSelection'].includes(name))) return true;
  const direction = message.direction, id = typeof direction === 'string' ? OPEN.exec(direction)?.[1] : undefined;
  if (!id && !DIRECTIONS.has(direction)) return true;
  const navigation = require('./viewer_navigation');
  if (direction === 'edit') { require('./edit_history_controls').send(panel); return true; }
  if (direction === 'ready') { navigation.registerHistoryPanel(panel); return true; }
  // Without a verified screen of its own, a page has no history to act on.
  const from = point();
  if (!from) return true;
  if (direction === 'back' || direction === 'forward') { await navigation.travelHistory(direction === 'back' ? -1 : 1, from); return true; }
  if (!panel?.webview) return true;
  const visits = navigation.recentHistory(from, LIMIT);
  if (direction === 'recent') { await panel.webview.postMessage({ type: 'viewerHistoryRecent', entries: menuEntries(visits, from) }); return true; }
  // Only a visit this panel's own history lists now can be opened; the history checks file and owner again.
  if (visits.some(visit => visit.id === id)) await navigation.jumpHistory(id, from);
  else require('vscode').window.showInformationMessage('That screen is no longer in this editor group\u2019s history. Nothing was opened.');
  return true;
}

// The blue arrow of the sprite position controls.
const arrow = (name, turn) => '<svg class="ikm-history-arrow" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><defs><linearGradient id="ikmHistory' + name + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9dcff"/><stop offset=".5" stop-color="#3b97f7"/><stop offset="1" stop-color="#0b3fae"/></linearGradient></defs><g transform="rotate(' + turn + ' 12 12)" stroke-linejoin="round"><path class="edge" d="M3.5 8.5H11.5V3.5L21 12L11.5 20.5V15.5H3.5Z" fill="none" stroke="#0d1f6e" stroke-width="3.6"/><path class="face" d="M3.5 8.5H11.5V3.5L21 12L11.5 20.5V15.5H3.5Z" fill="url(#ikmHistory' + name + ')" stroke="#fff" stroke-width="1.4"/></g></svg>';

// tabStop: true where the page has no shared arrow-key toolbar.
function html({ tabStop = false } = {}) {
  const stop = tabStop ? '' : ' tabindex="-1"';
  const travel = (direction, label, turn) => '<button type="button" data-ikemen-history="' + direction + '" data-ikm-action-icon="" aria-label="' + label + '" title="No ' + (direction === 'back' ? 'earlier' : 'later') + ' screen"' + stop + ' disabled>' + arrow(label, turn) + '<span data-ikm-action-label>' + label + '</span></button>';
  return '<span class="ikm-history" data-ikm-history role="group" aria-label="Screen history">' + travel('back', 'Back', 180) + travel('forward', 'Forward', 0) +
    '<button type="button" data-ikm-history-recent aria-label="Recent screens" aria-haspopup="menu" aria-expanded="false" title="No recent screens"' + stop + ' disabled><svg class="ikm-history-more" viewBox="0 0 10 10" aria-hidden="true" focusable="false"><path d="M1.5 3.5h7L5 7.5z" fill="currentColor"/></svg></button></span>';
}

function style() {
  const button = '.ikm-history.ikm-history.ikm-history>button', menu = '.ikm-history.ikm-history .ikm-history-menu.ikm-history-menu';
  return [
    '.ikm-history{display:inline-flex;flex:0 0 auto;align-items:center;gap:1px;margin-right:4px}',
    button + '{display:inline-flex;align-items:center;gap:4px;box-sizing:border-box;width:auto;min-width:24px;min-height:24px;margin:0;padding:1px 5px;font:inherit;white-space:nowrap;cursor:pointer;color:inherit;background:transparent;border:1px solid transparent}',
    button + ':hover:not(:disabled),' + button + '[aria-expanded="true"]{background:var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground));border-color:var(--vscode-panel-border,transparent)}',
    button + ':disabled{cursor:default;opacity:.5}',
    button + ':disabled>.ikm-history-arrow{filter:grayscale(1)}',
    'body[data-viewer-colors="off"] .ikm-history-arrow{filter:grayscale(1)}',
    button + '[data-ikm-history-recent]{min-width:18px;padding-inline:3px}',
    '.ikm-history-arrow{display:block;flex:none;width:16px;height:16px}.ikm-history-more{display:block;width:10px;height:10px}',
    '@media(max-width:900px){' + button + '>[data-ikm-action-label]{display:none}}',
    menu + '{position:fixed;z-index:2147483647;display:flex;flex-direction:column;box-sizing:border-box;width:max-content;min-width:min(240px,calc(100vw - 16px));max-width:min(440px,calc(100vw - 16px));padding:3px;overflow:hidden auto;text-align:left;color:var(--vscode-menu-foreground,var(--vscode-foreground));background:var(--vscode-menu-background,var(--vscode-editor-background));border:1px solid var(--vscode-menu-border,var(--vscode-panel-border));box-shadow:0 8px 24px #0008}',
    menu + '>button{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:0 14px;box-sizing:border-box;flex:0 0 auto;width:100%;min-height:26px;margin:0;padding:4px 8px;font:inherit;text-align:left;white-space:normal;overflow-wrap:anywhere;cursor:pointer;color:inherit;background:transparent;border:0}',
    menu + '>button:is(:hover,:focus){color:var(--vscode-menu-selectionForeground,inherit);background:var(--vscode-menu-selectionBackground,var(--vscode-list-hoverBackground))}',
    menu + '>button:focus-visible{outline:1px solid var(--vscode-focusBorder,Highlight);outline-offset:-1px}',
    menu + ' small{font-size:11px;opacity:.85}',
    menu + ' .ikm-history-detail{grid-column:1/-1}',
    menu + '>p{margin:0;padding:5px 8px}',
    '@media(forced-colors:active){.ikm-history-arrow .edge{stroke:Canvas}.ikm-history-arrow .face{fill:ButtonText;stroke:ButtonText}' + button + ':not(:disabled){border-color:ButtonText}' + menu + '{border-color:CanvasText}' + menu + '>button:is(:hover,:focus){outline:2px solid Highlight;outline-offset:-2px}}'
  ].join('');
}

// standalone: the page has no launch-control script to send Back and Forward.
function client(bridge, standalone) {
  'use strict';
  const group = document.querySelector('[data-ikm-history]');
  if (!group || group.ikmBound) return;
  group.ikmBound = true;
  const recent = group.querySelector('[data-ikm-history-recent]'), travel = [...group.querySelectorAll('[data-ikemen-history]')];
  let state = { back: false, forward: false, busy: false }, menu = null, resume = null;
  const send = direction => bridge.postMessage({ type: 'viewerHistory', direction, navigationSelection: globalThis.ikemenNavigationSelection?.() });
  const items = () => menu ? [...menu.querySelectorAll('[role="menuitem"]')] : [];

  const close = focus => {
    if (!menu) return;
    menu.remove(); menu = null;
    recent.setAttribute('aria-expanded', 'false');
    if (focus) recent.focus();
  };
  const place = () => {
    if (!menu) return;
    const anchor = recent.getBoundingClientRect();
    if (!anchor.width) return close();
    const top = Math.max(8, Math.min(anchor.bottom + 2, innerHeight - 96));
    menu.style.top = top + 'px'; menu.style.maxHeight = Math.max(80, innerHeight - top - 8) + 'px';
    menu.style.left = Math.max(8, Math.min(group.getBoundingClientRect().left, innerWidth - menu.offsetWidth - 8)) + 'px';
  };
  const note = text => { const line = document.createElement('p'); line.setAttribute('role', 'status'); line.textContent = text; menu.replaceChildren(line); };
  const open = () => {
    if (menu || recent.disabled) return;
    menu = document.createElement('div');
    menu.className = 'ikemaker-toolbar-context-menu ikm-history-menu';
    menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Recent screens');
    note('Loading\u2026');
    group.append(menu);
    recent.setAttribute('aria-expanded', 'true');
    place(); send('recent');
  };
  const render = entries => {
    if (!menu) return;
    const active = menu.contains(document.activeElement) ? document.activeElement.dataset.visit : '';
    const take = active || document.activeElement === recent;
    if (!entries.length) { note('No recent screens.'); if (active) recent.focus(); return place(); }
    menu.replaceChildren(...entries.map(entry => {
      const item = document.createElement('button'), title = document.createElement('span'), steps = document.createElement('small'), detail = document.createElement('small');
      item.type = 'button'; item.tabIndex = -1; item.dataset.visit = entry.id; item.setAttribute('role', 'menuitem');
      title.textContent = entry.screen + ' \u2014 ' + entry.file; steps.textContent = entry.steps;
      detail.className = 'ikm-history-detail'; detail.textContent = entry.detail;
      item.append(title, steps, ...(entry.detail ? [detail] : []));
      item.setAttribute('aria-label', [entry.screen, entry.file, entry.detail, entry.steps].filter(Boolean).join(', '));
      item.onclick = event => { event.stopPropagation(); if (state.busy) return; close(true); send('open:' + entry.id); };
      return item;
    }));
    place();
    if (take) (items().find(item => item.dataset.visit === active) || items()[0]).focus();
  };

  recent.addEventListener('click', event => { event.stopPropagation(); if (menu) close(true); else open(); });
  recent.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' || event.ctrlKey || event.metaKey) return;
    event.preventDefault(); event.stopPropagation();
    if (menu) items()[0]?.focus(); else open();
  });
  // Escape belongs to the open list wherever focus is, even the page body, so it is taken before any page handler.
  // A held key stays spent, so its repeats cannot go on to close the page.
  let spent = false;
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing) return;
    if (!menu && !(spent && event.repeat)) { spent = false; return; }
    spent = true; event.preventDefault(); event.stopPropagation(); close(true);
  }, true);
  group.addEventListener('keydown', event => {
    if (!menu) return;
    if (event.key === 'Tab') return close(true);
    const list = items(), at = list.indexOf(document.activeElement);
    if (at < 0) return;
    // The viewer below also listens for arrow keys.
    event.stopPropagation();
    const next = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: -1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    list[(next + list.length) % list.length].focus();
  });
  group.addEventListener('focusout', event => { if (menu && event.relatedTarget && !group.contains(event.relatedTarget)) close(); });
  document.addEventListener('pointerdown', event => { if (menu && !menu.contains(event.target) && !recent.contains(event.target)) close(); }, true);
  addEventListener('resize', place);
  addEventListener('blur', () => close());
  if (standalone) for (const button of travel) button.addEventListener('click', () => send(button.dataset.ikemenHistory));

  const apply = () => {
    const focused = group.contains(document.activeElement) ? document.activeElement : null;
    let changed = false;
    const set = (button, disabled, title) => { if (button.disabled !== disabled) { button.disabled = disabled; changed = true; } if (button.title !== title) button.title = title; };
    const wait = 'Opening a screen\u2026';
    for (const button of travel) {
      const back = button.dataset.ikemenHistory === 'back', on = state[back ? 'back' : 'forward'];
      set(button, state.busy || !on, state.busy ? wait : on ? (back ? 'Back to the previous screen' : 'Forward to the next screen') : back ? 'No earlier screen' : 'No later screen');
    }
    const any = state.back || state.forward;
    set(recent, state.busy || !any, state.busy ? wait : any ? 'Recent screens' : 'No recent screens');
    // Keyboard focus survives a refused or same-page move, but is never taken from another part of VS Code.
    if (focused?.disabled) resume = focused;
    if (!state.busy && resume) {
      const target = [resume, recent, ...travel].find(button => !button.disabled), free = !document.activeElement || document.activeElement === document.body || group.contains(document.activeElement);
      if (target && free && document.hasFocus()) target.focus();
      resume = null;
    }
    if (menu) { if (state.busy || !any) close(); else send('recent'); }
    // Menu, Actions and favorite entries for Back and Forward follow these buttons.
    if (changed) document.dispatchEvent(new Event('ikemaker-toolbar-state-changed'));
  };
  addEventListener('message', event => {
    const message = event.data;
    if (message?.type === 'viewerHistoryState') { state = { back: message.back === true, forward: message.forward === true, busy: message.busy === true }; apply(); }
    if (message?.type === 'viewerHistoryRecent' && Array.isArray(message.entries)) render(message.entries);
  });
  if (standalone) send('ready');
}

function clientScript({ vscodeVariable = 'vscode', standalone = false } = {}) { return '(' + client.toString() + ')(' + vscodeVariable + ',' + standalone + ');'; }

module.exports = { handle, menuEntries, html, style, clientScript };
