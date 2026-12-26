'use strict';

// Connects the character AIR Viewer's numbered switcher to its Browser. The Browser owns the sections and the current
// one; this module only forwards them, forwards a chosen section back, and reuses the Viewer's Right sidebar route.

// Shown until a Browser has reported its own list.
const SECTIONS = [['actions', 'Actions'], ['sprites', 'SFF Sprites'], ['layers', 'Alignment Layers'], ['collisions', 'Collision boxes'],
  ['references', 'Code connections'], ['pushboxes', 'Push Boxes'], ['inspector', 'Inspector']].map(([id, name]) => ({ id, name }));

function viewerScript(doc, bridge, mountSwitcher, defaults) {
  const view = doc.defaultView;
  const anchor = doc.querySelector('[data-air-source-browser="right"]');
  if (!anchor) return;
  const notice = doc.querySelector('.air-source-browser-notice');
  const say = text => { if (notice) notice.textContent = text || ''; };
  let state = { open: false, visible: false, loading: false, sections: null, current: 'actions', blocked: '' };
  let wanted = '', pending = 0, refresh = () => {};
  const post = (command, section) => bridge.postMessage({ type: 'airBrowserSection', command, section });
  const forget = () => { wanted = ''; view.clearTimeout(pending); pending = 0; };
  // The plain Right sidebar button never takes a section from an earlier attempt here.
  anchor.addEventListener('click', () => { forget(); post('cancel'); }, true);
  mountSwitcher(doc, {
    sections: () => state.sections || defaults,
    current: () => (!state.open && !state.blocked && wanted) || state.current,
    // Only the Browser's own report moves the badge of an open Browser.
    activate: id => {
      if (state.blocked) return;
      if (state.open) post('activate', id);
      else wanted = id;
    },
    isOpen: () => state.open && state.visible,
    open: () => {
      if (state.blocked) { say(state.blocked); return; }
      if (state.open) { post('reveal'); return; }
      if (pending || state.loading) return;
      // Same checks and owner as the Right sidebar button.
      const route = view.ikemakerAirDestinationOption?.('right');
      if (!route || route.reason) { forget(); say(route ? route.reason : 'Wait for the current AIR Viewer to finish loading.'); return; }
      post('prepare', wanted || state.current);
      const refused = route.run();
      say(refused);
      if (refused) { forget(); post('cancel'); }
      else pending = view.setTimeout(() => { forget(); refresh(); }, 10000);
    },
    watch(next) { refresh = next; }
  }, anchor);
  view.addEventListener('message', ({ data }) => {
    if (data?.type === 'airBrowserSections') {
      state = data;
      if (state.open || state.blocked || state.settled) forget();
      refresh();
    } else if (data?.type === 'model') post('request');
  });
  post('request');
}

function install(page, nonce) {
  const switcher = require('./right_section_switcher'), end = page.lastIndexOf('</body>');
  if (end < 0) return page;
  return (page.slice(0, end) + `<script nonce="${nonce}">(${viewerScript.toString()})(document,vscode,(${switcher.client.toString()}),${JSON.stringify(SECTIONS)});</script>` + page.slice(end))
    .replace('</head>', () => `<style nonce="${nonce}">${switcher.style()}</style></head>`);
}

// Appended to the character Browser page. Choosing a section runs the Browser's own picker, which stays authoritative.
function browserScript(doc, bridge) {
  const picker = doc.getElementById('airBrowserSectionSelect'), header = doc.querySelector('header.bar');
  if (!picker || !header) return () => {};
  const inert = () => Boolean(header.inert || picker.disabled);
  const usable = option => {
    const tab = doc.querySelector('[data-primary="' + option.value + '"]');
    return Boolean(tab && !tab.disabled && !tab.hidden && !option.disabled && !option.hidden);
  };
  let sent = '';
  const report = force => {
    const sections = [...picker.options].filter(usable).map(option => ({ id: option.value, name: option.textContent.trim() }));
    const state = { sections, current: picker.value, inert: inert() }, key = JSON.stringify(state);
    if (force === true || key !== sent) { sent = key; bridge.postMessage({ type: 'browserSections', ...state }); }
  };
  doc.defaultView.addEventListener('message', ({ data }) => {
    if (data?.type !== 'showBrowserSection') return;
    const option = [...picker.options].find(item => item.value === data.section);
    if (option && !inert() && usable(option)) {
      picker.value = data.section;
      picker.dispatchEvent(new doc.defaultView.Event('change', { bubbles: true }));
    }
    // Accepted or refused, report what the picker really shows.
    report(true);
  });
  new doc.defaultView.MutationObserver(() => report()).observe(header, { subtree: true, attributes: true, attributeFilter: ['inert', 'disabled', 'hidden'] });
  report();
  return report;
}

const wanted = new WeakMap(), PREPARED_MS = 15000;
const known = id => SECTIONS.some(section => section.id === id);

// Called by the Browser host for a report from its own page.
function accept(record, message) {
  if (!Array.isArray(message.sections) || !known(message.current)) return false;
  record.sections = message.sections.slice(0, SECTIONS.length).filter(item => item && known(item.id))
    .map(item => ({ id: item.id, name: String(item.name).slice(0, 40) }));
  record.section = message.current;
  record.inert = message.inert === true;
  return true;
}

// What one Viewer should show. `target` is a Browser proved to be this Viewer's; `present` says some Browser exists.
function viewerState(session, target, present) {
  const open = Boolean(target && target.sections && !target.inert), loading = Boolean(target && !target.sections);
  if (open) session.airBrowserSection = target.section;
  return { type: 'airBrowserSections', open, visible: open && target.panel.visible !== false, loading,
    sections: open ? target.sections : null, current: session.airBrowserSection || 'actions', settled: !present,
    blocked: present && !open && !loading ? 'The open AIR Browser is busy or belongs to another AIR, DEF or SFF. Return to it first.' : '' };
}

// A one-time section hint for the Browser this Viewer is opening. It lapses with time or a changed owner context.
function prepare(session, section) {
  if (known(section)) wanted.set(session.panel, { section, context: String(session.sourceReturnContext || ''), at: Date.now() });
}
function takePrepared(panel, context) {
  const hint = panel && wanted.get(panel);
  if (hint) wanted.delete(panel);
  return hint && hint.context === context && Date.now() - hint.at < PREPARED_MS ? hint.section : undefined;
}

module.exports = { SECTIONS, install, browserScript, accept, viewerState, prepare, takePrepared };
