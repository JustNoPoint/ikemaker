'use strict';

// Palette Workshop <-> its companion Browser: the numbered switcher beside the Workshop's Browser buttons. The
// companion owns the current tab and reports it; the Workshop shows only what was reported.
const switcher = require('./right_section_switcher');

const DEFAULTS = [{ id: 'sprites', name: 'Sprites' }, { id: 'palettes', name: 'Palettes' }, { id: 'tools', name: 'Workshop Tools' }];
const last = new Map();
const browser = () => require('./palette_workshop_browser');
const keyOf = filename => process.platform === 'win32' ? String(filename).toLowerCase() : String(filename);
let sequence = 0;

function state(filename) {
  const record = browser().browserSnapshot(filename), key = keyOf(filename);
  const shown = record?.shown || null;
  if (shown) last.set(key, shown.current);
  return {
    type: 'paletteBrowserSections', sequence: ++sequence,
    open: Boolean(record), loading: Boolean(record) && !shown, visible: Boolean(record) && record.panel.visible !== false,
    current: shown?.current || last.get(key) || 'sprites', sections: shown?.sections || DEFAULTS, inert: Boolean(shown?.inert)
  };
}

// Only the Workshop panel that currently owns this SFF may drive its Browser. An open Browser is told which tab to
// show; it is never floated, docked or recreated. A closed one is opened by the Workshop's existing command.
async function handle(message, { filename, owned, post, api }) {
  if (!owned()) return;
  if (message.command === 'state') return post(state(filename));
  if (message.command !== 'show') return;
  const now = state(filename), section = String(message.section || '');
  if (now.loading || now.inert || !now.sections.some(item => item.id === section)) return post(state(filename));
  const record = browser().browserSnapshot(filename);
  try {
    if (!record) await api.commands.executeCommand('ikemen.palette.openCompanion', api.Uri.file(filename), { tab: section });
    else {
      if (record.panel.visible === false) record.panel.reveal(record.panel.viewColumn, true);
      await record.panel.webview.postMessage({ type: 'showTab', tab: section });
    }
  } catch (error) {
    api.window.showWarningMessage('Palette Workshop Browser: ' + error.message);
  }
  if (owned()) post(state(filename));
}

function watch(filename, post) {
  return browser().watchSections(filename, () => post(state(filename)));
}

// Runs in the Workshop webview. The Browser buttons are rebuilt with the bank editor, so the switcher follows them.
function mount(doc, bridge, mountSwitcher) {
  let view = null, newest = 0, pending = '', refresh = () => {};
  const anchor = () => doc.getElementById('openPaletteBrowser');
  const send = (command, section) => bridge.postMessage({ type: 'paletteBrowserSection', command, section });
  const refused = () => !view || view.inert || view.loading || Boolean(anchor()?.closest('[inert]')) || anchor()?.disabled;
  const adapter = {
    sections: () => view?.sections || [],
    current: () => view?.current,
    isOpen: () => Boolean(view?.open && view.visible && !view.loading),
    activate: id => {
      if (refused()) return;
      if (adapter.isOpen()) send('show', id); else pending = id;
    },
    open: () => {
      const section = pending || view?.current;
      pending = '';
      if (!refused()) send('show', section);
    },
    watch(next) { refresh = next; }
  };
  const attach = () => {
    const button = anchor();
    if (!view || !button || button.parentElement.querySelector('[data-ikm-section-switch]')) return;
    mountSwitcher(doc, adapter, button);
  };
  addEventListener('message', ({ data }) => {
    if (data?.type !== 'paletteBrowserSections' || !(data.sequence > newest) || !Array.isArray(data.sections)) return;
    newest = data.sequence;
    view = data;
    attach();
    refresh();
  });
  new MutationObserver(attach).observe(doc.body, { childList: true, subtree: true });
  send('state');
}

function install(html) {
  const end = html.lastIndexOf('</body>');
  if (end < 0) return html;
  return (html.slice(0, end) + '<script>(' + mount.toString() + ')(document,vscode,(' + switcher.client.toString() + '));</script>' + html.slice(end))
    .replace('</style>', () => switcher.style() + '</style>');
}

// Runs in the companion Browser: reports the tab it really shows after every render.
function report(doc, bridge) {
  let sent = '';
  const tell = () => {
    const tabs = [...doc.querySelectorAll('[data-tab]')];
    const current = tabs.find(button => button.dataset.tab === tab)?.dataset.tab;
    if (!current) return;
    const sections = tabs.filter(button => !button.disabled && !button.hidden).map(button => ({ id: button.dataset.tab, name: button.textContent.trim() }));
    const next = { current, sections, inert: Boolean(tabs[0]?.closest('[inert]')) };
    const text = JSON.stringify(next);
    if (text === sent) return;
    sent = text;
    bridge.postMessage({ type: 'paletteBrowserShown', ...next });
  };
  const inner = render;
  render = () => { inner(); tell(); };
  new MutationObserver(tell).observe(doc.documentElement, { subtree: true, attributes: true, attributeFilter: ['inert', 'disabled', 'hidden'] });
  tell();
}

module.exports = { install, handle, watch, state, report: () => '(' + report.toString() + ')(document,vscode);' };
