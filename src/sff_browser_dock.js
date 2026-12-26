'use strict';

// The Sprite Browser as one more section of the SFF Viewer's right sidebar. It is the same Browser with the same record,
// so an archive still has one Browser. A stand-in panel carries its page and messages through the Viewer's own page.
// It opens when the person picks the section or a Sprite Browser control of this Viewer, floats only on Float and comes back only on Return.
const path = require('path');
const MESSAGE = 'sffBrowserDock', SECTION = 'spriteBrowserPanel';
const docks = new WeakMap(), files = new WeakMap(), watched = new WeakSet();
const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
let sequence = 0;

class Dock {
  constructor(home, filename) {
    this.home = home;
    this.filename = filename;
    this.token = 'dock-' + (++sequence);
    this.shown = true;
    this.disposed = false;
    const dock = this, listeners = { message: new Set(), state: new Set(), dispose: new Set() };
    this.listeners = listeners;
    const on = kind => listener => { listeners[kind].add(listener); return { dispose: () => listeners[kind].delete(listener) }; };
    let html = '';
    this.panel = {
      ikemakerDock: this,
      viewType: 'ikemenSffBrowser',
      title: '',
      get active() { return !dock.disposed && dock.shown && home.active === true; },
      get visible() { return !dock.disposed && dock.shown && home.visible !== false; },
      get viewColumn() { return home.viewColumn; },
      webview: {
        options: {},
        get cspSource() { return home.webview.cspSource; },
        asWebviewUri: uri => home.webview.asWebviewUri(uri),
        get html() { return html; },
        set html(value) { html = String(value); dock.send({ step: 'page', html }); },
        postMessage: message => dock.disposed ? Promise.resolve(false) : dock.send({ step: 'post', message }),
        onDidReceiveMessage: on('message')
      },
      reveal: (column, preserveFocus) => { home.reveal(column ?? home.viewColumn, preserveFocus); void dock.send({ step: 'reveal' }); },
      onDidDispose: on('dispose'),
      onDidChangeViewState: on('state'),
      dispose: () => dock.dispose()
    };
    this.view = home.onDidChangeViewState?.(() => this.changed());
  }
  send(message) { return Promise.resolve(this.home.webview.postMessage({ type: MESSAGE, token: this.token, ...message })).catch(() => false); }
  changed() { for (const listener of [...this.listeners.state]) listener({ webviewPanel: this.panel }); }
  receive(message) { for (const listener of [...this.listeners.message]) void listener(message); }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.view?.dispose?.();
    if (docks.get(this.home) === this) docks.delete(this.home);
    for (const listener of [...this.listeners.dispose]) listener();
    void this.send({ step: 'closed' });
  }
}

// The Viewer shows this file now. A section that belongs to its former file ends.
function bind(home, filename, context) {
  files.set(home, { filename, context });
  const dock = docks.get(home);
  if (dock && !same(dock.filename, filename)) dock.dispose();
  else if (dock) dock.shown = false; // This page is new. It asks again if its section is open.
  if (watched.has(home)) return;
  watched.add(home);
  home.onDidDispose?.(() => { files.delete(home); docks.get(home)?.dispose(); });
}
const homeFor = (home, filename) => Boolean(home && files.has(home) && same(files.get(home).filename, filename));

// A Sprite Browser control of this Viewer: the section opens in place. false means that this archive's Browser is already
// a tab or window of its own, or that this Viewer has no section; the caller then shows that one. again() runs when the section is ready.
async function show(home, again) {
  const entry = files.get(home);
  if (!entry) return false;
  const record = require('./sff_browser').browserSnapshot(entry.filename), docked = record && record.panel === docks.get(home)?.panel;
  if (record && !docked) return false;
  entry.again = docked ? null : again || null;
  await home.webview.postMessage({ type: MESSAGE, step: 'reveal' });
  if (docked && again) await again();
  return true;
}
// The active Viewer of this file, or nothing. An explicit Beside or New window choice always gets a separate Browser.
function homeOf(filename) {
  const home = require('./sff_viewer').resolveSffHistoryOwner(filename)?.panel;
  return home?.active === true && homeFor(home, filename) && !require('./toolbar_open_disposition').placing() ? home : null;
}

async function open(home, options = {}) {
  const browser = require('./sff_browser'), vscode = require('vscode'), { filename, context } = files.get(home) || {};
  if (!filename) return;
  // The section works for the DEF that the Viewer shows, or for none if no DEF uses this SFF.
  const owner = context();
  if (owner.reason) return home.webview.postMessage({ type: MESSAGE, step: 'closed', issue: owner.reason });
  let dock = docks.get(home), kept = options.retainedState;
  const other = browser.browserSnapshot(filename);
  if (other && other.panel !== dock?.panel) {
    if (!options.take) {
      if (other.panel.onDidDispose && !other.dockWatched) {
        other.dockWatched = true;
        other.panel.onDidDispose(() => { if (homeFor(home, filename) && !docks.get(home)) void home.webview.postMessage({ type: MESSAGE, step: 'closed' }); });
      }
      return home.webview.postMessage({ type: MESSAGE, step: 'separate', floating: other.floating === true });
    }
    if (other.busy > 0) return home.webview.postMessage({ type: MESSAGE, step: 'separate', floating: other.floating === true, issue: 'The Sprite Browser is still working. Try again when it is done.' });
    kept = other.retainedState;
    other.panel.dispose();
  }
  const owners = { ownerDefs: owner.ownerDefs, exactOwnerDef: owner.ownerDefs[0] || '' };
  if (dock) {
    dock.shown = true;
    await browser.attach(dock.panel, filename, require('./sff_reader').readSff(filename), { ...owners, record: other, retainedState: other?.retainedState });
    return dock;
  }
  kept ||= owner.selected ? { selected: owner.selected, group: owner.selected.group } : undefined;
  dock = new Dock(home, filename);
  docks.set(home, dock);
  try { await browser.open(vscode.Uri.file(filename), { dock: dock.panel, ...owners, ...(kept ? { retainedState: { ...kept, floating: false } } : {}) }); }
  catch (error) { dock.dispose(); await home.webview.postMessage({ type: MESSAGE, step: 'closed', issue: error.message }); }
  const entry = files.get(home), again = entry?.again;
  if (entry) entry.again = null;
  if (again && !dock.disposed) await again();
  return dock;
}

// Messages from the Viewer page. The section never marks the Viewer busy: the Browser counts its own work.
async function receive(home, message) {
  const dock = docks.get(home);
  if (message.step === 'open') return open(home, { take: message.take === true });
  if (message.step === 'separate') { const { filename } = files.get(home) || {}; return filename && require('./sff_browser').browserSnapshot(filename)?.panel.reveal(undefined, false); }
  if (!dock || message.token !== dock.token) return;
  if (message.step === 'shown' && dock.shown !== (message.shown === true)) { dock.shown = message.shown === true; return dock.changed(); }
  if (message.step === 'message' && message.message && typeof message.message === 'object') dock.receive(message.message);
}

// Float: the same selection, filters and marks move to a window of their own. The section says where it went.
async function float(record, floatRecord) {
  const { home, filename } = record.panel.ikemakerDock, browser = require('./sff_browser'), vscode = require('vscode');
  if (record.busy > 1) throw Error('The Sprite Browser is still working. Float it when it is done.');
  const kept = { ...record.retainedState, floating: false }, { ownerDefs, exactOwnerDef } = record;
  record.panel.dispose();
  const next = await browser.open(vscode.Uri.file(filename), { ownerDefs, exactOwnerDef, retainedState: kept });
  if (!next) return;
  next.dockHome = home;
  await floatRecord(next);
  if (homeFor(home, filename)) await open(home);
  return next;
}
// Return: only a Browser that was floated from a section goes back to it, and only while that Viewer still shows the file.
async function comeBack(record) {
  const home = record.dockHome, filename = record.filename;
  if (!homeFor(home, filename) || record.busy > 1) return false;
  await record.minimumWidth?.beforeReturn?.();
  if (!homeFor(home, filename) || record.disposed || record.busy > 1) {
    record.minimumWidth?.resumeFloating?.();
    return false;
  }
  const kept = record.retainedState;
  record.panel.dispose();
  home.reveal(home.viewColumn, false);
  await open(home, { retainedState: kept });
  await home.webview.postMessage({ type: MESSAGE, step: 'reveal' });
  return true;
}

function styles() {
  return `
#right1 #${SECTION}{padding:0;min-width:0}
#right1 .sff-browser-dock-note{padding:6px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
#right1 .sff-browser-dock-note p{flex:1 0 100%;margin:0;overflow-wrap:anywhere}
#right1 #${SECTION} iframe{display:block;width:100%;height:var(--sff-dock-height,480px);border:0;background:var(--vscode-editor-background)}
#right1 [hidden]{display:none!important}
`;
}

function client(doc, win, vscode, type, section, reveal) {
  const panel = doc.getElementById(section), rail = doc.getElementById('right1');
  if (!panel || !rail) return { show() {} };
  const note = doc.createElement('div'), text = doc.createElement('p'), here = doc.createElement('button'), there = doc.createElement('button');
  note.className = 'sff-browser-dock-note'; text.setAttribute('role', 'status');
  here.type = there.type = 'button'; here.className = there.className = 'tool'; there.textContent = 'Go to that window';
  note.append(text, here, there); panel.append(note);
  let frame = null, token = '', loaded = false, queue = [], shown = false, state, opened = false;
  const nonce = [...doc.scripts].map(item => item.nonce).find(Boolean) || '';
  const post = message => vscode.postMessage({ type, token, ...message });
  const say = (message, take, separate) => { text.textContent = message; note.hidden = !message; here.textContent = take ? 'Return it here' : 'Open here'; here.hidden = !message; there.hidden = !separate; here.dataset.take = take ? '1' : ''; };
  const ask = take => { opened = true; say('Opening Sprite Browser…'); here.hidden = true; post({ step: 'open', take }); };
  here.onclick = () => ask(here.dataset.take === '1');
  there.onclick = () => post({ step: 'separate' });
  say('');
  // VS Code gives its colors only to the Viewer page, so the section passes them on.
  function theme() {
    const inner = frame?.contentDocument;
    if (!inner?.documentElement) return;
    const root = doc.documentElement, from = root.computedStyleMap?.();
    if (from) for (const [name, value] of from) { if (name.startsWith('--vscode-')) inner.documentElement.style.setProperty(name, String(value)); }
    if (inner.body) {
      for (const name of [...inner.body.classList]) if (/^vscode-/.test(name) && !doc.body.classList.contains(name)) inner.body.classList.remove(name);
      for (const name of doc.body.classList) if (/^vscode-/.test(name)) inner.body.classList.add(name);
      for (const name of Object.keys(doc.body.dataset)) if (/^vscode/.test(name)) inner.body.dataset[name] = doc.body.dataset[name];
    }
  }
  new MutationObserver(theme).observe(doc.body, { attributes: true, attributeFilter: ['class', 'data-vscode-theme-kind', 'data-vscode-theme-id'] });
  new MutationObserver(theme).observe(doc.documentElement, { attributes: true, attributeFilter: ['style'] });
  function size() {
    if (!frame || !shown) return;
    const top = frame.getBoundingClientRect().top - rail.getBoundingClientRect().top + rail.scrollTop;
    panel.style.setProperty('--sff-dock-height', Math.max(560, Math.floor(rail.clientHeight - top - 2)) + 'px');
  }
  new ResizeObserver(size).observe(rail);
  function give(message) { const view = frame?.contentWindow; if (view) view.dispatchEvent(new view.MessageEvent('message', { data: view.JSON.parse(JSON.stringify(message)) })); }
  function load(html) {
    const old = /'nonce-([^']+)'/.exec(html)?.[1], focused = doc.activeElement === frame;
    if (old) html = html.split(old).join(nonce);
    // The first script of the page finds the same API as in a tab of its own. Close belongs to the sidebar here.
    html = html.replace(/<head(?:\s[^>]*)?>/i, head => head + '<style nonce="' + nonce + '">#closeBrowser{display:none!important}</style><script nonce="' + nonce + '">window.acquireVsCodeApi=()=>window.frameElement.ikmApi;<\/script>');
    const next = doc.createElement('iframe'); next.title = 'Sprite Browser';
    next.ikmApi = { postMessage: message => { if (frame === next) post({ step: 'message', message: JSON.parse(JSON.stringify(message)) }); }, getState: () => state, setState: value => { state = value === undefined ? undefined : JSON.parse(JSON.stringify(value)); return value; } };
    loaded = false; queue = [];
    next.addEventListener('load', () => {
      if (frame !== next) return;
      theme(); loaded = true; for (const message of queue.splice(0)) give(message); if (focused) next.focus({ preventScroll: true });
      // Window commands such as Ctrl+P reach VS Code only through the Viewer page. Editing keys stay in the section.
      next.contentWindow.addEventListener('keydown', event => {
        if (event.defaultPrevented || !(event.ctrlKey || event.metaKey) && !/^F([1-9]|1[0-2])$/.test(event.key) || /^[acvxzys]$/i.test(event.key) && !event.shiftKey) return;
        const copy = new KeyboardEvent('keydown', event);
        for (const name of ['keyCode', 'which']) Object.defineProperty(copy, name, { value: event[name] });
        win.dispatchEvent(copy);
      });
    });
    next.srcdoc = html; frame?.remove(); frame = next; panel.append(next); say(''); size();
  }
  win.addEventListener('message', event => {
    const data = event.data;
    if (data?.type !== type) return;
    if (data.step === 'page') { token = data.token; if (shown) opened = true; load(data.html); return; }
    if (data.step === 'post') { if (data.token !== token) return; if (loaded) give(data.message); else queue.push(data.message); return; }
    if (data.step === 'reveal') { reveal(); if (frame) frame.focus({ preventScroll: true }); else if (!opened) ask(false); return; }
    if (data.token && data.token !== token) return;
    frame?.remove(); frame = null; token = ''; queue = []; loaded = false; state = undefined; // the host keeps the retained state: a page kept here would be older after Return
    if (data.step === 'separate') say((data.issue ? data.issue + ' ' : '') + 'The Sprite Browser of this SFF is open in ' + (data.floating ? 'its own window.' : 'another tab.'), true, true);
    else { opened = false; say(data.issue || 'The Sprite Browser is closed.'); }
  });
  return { show(value) {
    if (value === shown) return;
    shown = value;
    if (token) post({ step: 'shown', shown });
    if (!shown) return;
    if (!opened) ask(false);
    requestAnimationFrame(size);
  } };
}
const clientScript = () => `(${client.toString()})(document,window,vscode,${JSON.stringify(MESSAGE)},${JSON.stringify(SECTION)},()=>{if(!visibility.right1)toggleInspector();activateInspectorTab(inspectorTabs.find(tab=>tab.dataset.panel===${JSON.stringify(SECTION)}))})`;

module.exports = { MESSAGE, SECTION, bind, open, show, homeOf, receive, float, comeBack, styles, clientScript };
