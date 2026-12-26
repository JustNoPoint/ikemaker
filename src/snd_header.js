'use strict';

const { mountCompactFileActions } = require('./air_character_shell');
const destinations = require('./air_destination_strip');
const workspaces = require('./snd_workspace_shortcuts');

const STYLE = `
.snd-entity-bar,.snd-source-bar { display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0;padding:4px 6px;border-bottom:1px solid var(--vscode-panel-border);background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background)) }
.snd-entity-bar>strong { font-size:13px }
[data-snd-header-entities] { flex:1 1 165px;min-width:0 }
[data-snd-header-entities] .ikemaker-entity-header { flex-wrap:nowrap;align-items:center;gap:4px }
[data-snd-header-entities] .ikemaker-entity-strip { flex:0 1 auto;min-width:0;border:0;padding:0;background:transparent }
[data-snd-header-entities] .ikemaker-entity-tabs { max-width:100%;min-width:0 }
.snd-entity-bar .air-entity-tab-item { display:flex;align-items:center;max-width:min(180px,100%);flex:0 0 auto }
.snd-entity-bar .air-entity-tab-item .ikemaker-entity-tab { min-width:0;max-width:none;white-space:nowrap }
.snd-entity-bar .ikemaker-entity-tabs .ikemaker-entity-tab { white-space:nowrap;overflow:hidden;text-overflow:ellipsis }
.snd-entity-bar [data-air-entity-close] { flex:none;min-width:21px }
.snd-entity-bar :is(button,select,summary),.snd-source-bar button { font:inherit;font-size:11px;min-height:24px;padding:1px 5px;border-radius:3px }
.snd-entity-bar :is(button,select,summary) { border:1px solid var(--vscode-panel-border);color:var(--vscode-input-foreground,var(--vscode-foreground));background:var(--vscode-input-background,var(--vscode-editor-background)) }
.snd-header-options { display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px }
.snd-header-options>label { display:inline-flex;align-items:center;gap:4px;font-size:11px;white-space:nowrap }
.snd-entity-bar .air-entity-file-actions { flex:none }
.snd-entity-bar .air-entity-file-actions summary { cursor:pointer;white-space:nowrap;line-height:21px }
.snd-entity-bar .air-entity-file-panel { position:fixed;z-index:10060;width:min(286px,calc(100vw - 16px));box-sizing:border-box;display:grid;gap:5px;padding:7px;overflow:auto;border:1px solid var(--vscode-panel-border);background:var(--vscode-menu-background,var(--vscode-editor-background));box-shadow:0 4px 12px #0005 }
.snd-entity-bar details:not([open])>.air-entity-file-panel { display:none }
.snd-entity-bar .air-entity-file-panel :is(input,select,button) { min-width:0;max-width:100%;margin:0 }
.snd-entity-bar .air-entity-scroll-controls { display:flex;align-items:center;gap:4px }
.snd-entity-bar .air-entity-scroll-controls>input { flex:1 }
#sndLaunchHeader.header { display:block;min-height:0;overflow:visible;padding:0 }
#sndLaunchHeader[hidden],.snd-entity-bar [hidden] { display:none!important }
#sndLaunchHeader .viewer-dropdown-toolbar[data-snd-menu-bar] { min-width:0;max-width:100%;flex-wrap:wrap!important;overflow:visible!important }
[data-snd-menu-bar],#sndLaunchHeader .viewer-destination-strip { background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background)) }
[data-snd-menu-bar]>details>summary { box-sizing:border-box;display:flex;align-items:center;min-height:26px;padding:3px 6px;font-size:13px }
[data-snd-menu-bar]>details>summary[data-ikm-action-icon]::before { content:none!important }
[data-snd-menu-bar]>details>summary [data-ikm-action-label] { display:inline!important }
#sndLaunchHeader [data-snd-menu-bar]>button { box-sizing:border-box;min-height:26px;padding:2px 6px;font-size:12px }
[data-snd-file-toolbar] {
  display:flex;align-items:center;gap:3px 4px;min-width:0;max-width:100%;padding:3px 4px;
  border-block:1px solid var(--vscode-panel-border);background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background));
  font:12px var(--vscode-font-family,"Segoe UI",sans-serif);
}
[data-snd-file-label] { padding-inline:3px;color:var(--vscode-descriptionForeground,var(--vscode-foreground)) }
[data-snd-file-toolbar] .viewer-icon-row>button { border:1px solid var(--vscode-contrastBorder,var(--vscode-input-border,var(--vscode-panel-border)))!important }
html:not([data-ikm-action-labels="icons"]) [data-snd-file-toolbar] .viewer-icon-row>button { width:auto!important;max-width:none!important;padding-inline:4px!important;font:inherit;white-space:nowrap }
html:not([data-ikm-action-labels="icons"]) [data-snd-file-toolbar] .viewer-icon-row>button>span[aria-hidden] { display:none }
html[data-ikm-action-labels="icons"] [data-snd-file-caption] { display:none!important }
#sndLaunchHeader [data-snd-file-toolbar] .ikm-icon-text { display:none!important }
@media(forced-colors:active) {
  [data-snd-file-toolbar] .viewer-icon-row>button { border-color:ButtonText!important }
  #sndLaunchHeader [data-snd-file-toolbar] [data-snd-file-caption] { display:inline!important }
}
[data-snd-launch] .ikm-toolbar-bar { position:static;background:none }
/* Keep wrapped command rows at their natural height; the overflow panel scrolls. */
[data-snd-launch] .ikm-toolbar-more > * { flex-shrink:0 }
[data-snd-launch] .viewer-destination[data-header-context-options]:not([aria-disabled=true]) { position:relative }
[data-snd-launch] .viewer-destination[data-header-context-options]:not([aria-disabled=true])::after { content:'';position:absolute;inset-inline-end:2px;inset-block-end:2px;width:4px;height:4px;border-inline-end:1px solid currentColor;border-block-end:1px solid currentColor;pointer-events:none }
.snd-source-bar>div { min-width:0;overflow-wrap:anywhere }
.snd-source-bar>.spacer { display:none }
.snd-source-bar>.badge { margin-inline-end:auto }
.snd-source-bar>.snd-archive-switcher { display:flex;flex-wrap:wrap;align-items:center;gap:3px 6px;border:0;padding:0;margin:0;max-width:100%;min-width:0 }
.snd-source-bar .snd-archive-row { grid-template-columns:auto minmax(0,1fr) auto;margin:0;min-width:0 }
.snd-source-bar .snd-archive-row select { width:100%;max-width:230px;font:inherit;font-size:11px;min-height:24px;color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border,var(--vscode-panel-border)) }
.snd-source-bar .snd-archive-actions { margin:0 }
.snd-source-bar #sndArchiveStatus { font-size:11px;min-width:0;overflow-wrap:anywhere }
@media(max-width:600px) {
  .snd-source-bar>.snd-archive-switcher { flex:1 1 100% }
  .snd-source-bar>.snd-archive-switcher>b { display:none }
  .snd-source-bar .snd-archive-row { flex:1 1 240px }
}
.snd-source-bar [hidden] { display:none!important }
body[data-snd-header-size="expanded"] .snd-entity-bar { padding-block:6px }
@media(max-width:600px) {
  [data-snd-header-entities] { flex-basis:100% }
  [data-snd-header-entities] .ikemaker-entity-header { flex-wrap:wrap }
  [data-snd-header-entities] .ikemaker-entity-strip { flex:1 1 100% }
}
`;

function mount(doc, bridge, row, mirrored, fileActions, retainedSize, workspaceRow) {
  const launch = doc.querySelector('.header > .launch-controls');
  const entity = launch?.querySelector('.ikemaker-entity-header');
  const menu = launch?.querySelector('.viewer-dropdown-toolbar');
  if (!entity || !menu) return;
  const header = launch.parentElement;
  const top = doc.createElement('div');
  top.className = 'snd-entity-bar';
  top.innerHTML = '<strong>IKeMaker</strong><div data-snd-header-entities></div><div class="snd-header-options">' +
    '<label data-snd-header-button-labels>Buttons</label><label>Header <select aria-label="SND header size">' +
    '<option value="compact">Compact</option><option value="hidden">Hidden</option>' +
    '</select></label><button type="button" data-snd-header-reveal aria-controls="sndLaunchHeader" aria-expanded="false" hidden>Menus and tools</button></div>';
  top.querySelector('[data-snd-header-entities]').append(entity);
  header.before(top);
  header.id = 'sndLaunchHeader';
  launch.dataset.sndLaunch = '';
  menu.dataset.sndMenuBar = '';
  launch.prepend(menu);
  menu.insertAdjacentHTML('afterend', row);
  for (const original of launch.querySelectorAll('[data-universal-slot]')) {
    if (mirrored.includes(original.dataset.universalSlot)) original.dataset.destinationMirrored = 'true';
  }
  const source = doc.createElement('div');
  source.className = 'snd-source-bar';
  source.setAttribute('role', 'region');
  source.setAttribute('aria-label', 'Current sound archive');
  const saveCopy = doc.getElementById('saveSndAs');
  for (const child of [...header.children]) if (child !== launch && child.tagName !== 'STYLE') source.append(child);
  const switcher = doc.querySelector('#organizePane > .snd-archive-switcher');
  if (switcher) source.prepend(switcher);
  const placement = switcher || source.firstElementChild;
  if (placement) placement.insertAdjacentHTML('afterend',workspaceRow);
  else source.insertAdjacentHTML('afterbegin',workspaceRow);
  header.after(source);
  // The original controls acquire their entity handlers before they move into this disclosure.
  queueMicrotask(() => {
    const file = fileActions(doc, { scope:'SND', entityHost:'[data-snd-header-entities]', menuSelector:'[data-snd-menu-bar]',
      createId:'command.snd.createNew' });
    if (!file || !saveCopy) return;
    saveCopy.textContent = 'Save SND Copy…';
    saveCopy.setAttribute('aria-label','Save SND Copy…');
    saveCopy.setAttribute('aria-keyshortcuts','Control+Shift+S Meta+Shift+S');
    saveCopy.title = 'Ctrl/Cmd+Shift+S · Copy the saved SND to a new file. Waveform drafts stay open.';
    saveCopy.addEventListener('click', () => { if (file.summary.parentElement.open) file.dismiss(); });
    file.panel.prepend(saveCopy);
    doc.addEventListener('keydown', event => {
      if (event.defaultPrevented || event.isComposing || event.altKey || !event.shiftKey ||
          event.ctrlKey===event.metaKey || event.key.toLowerCase()!=='s' || doc.querySelector('dialog[open]')) return;
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) saveCopy.click();
    }, true);
  });
  const size = top.querySelector('select[aria-label="SND header size"]');
  const reveal = top.querySelector('[data-snd-header-reveal]');
  const show = visible => {
    if (!visible) {
      if (header.contains(doc.activeElement)) size.focus();
      for (const dropdown of header.querySelectorAll('.viewer-dropdown[open]')) dropdown.open = false;
    }
    header.hidden = !visible;
    reveal.setAttribute('aria-expanded', String(visible && size.value === 'hidden'));
    doc.dispatchEvent(new Event('ikemakerSndHeaderSize'));
  };
  const setSize = value => {
    size.value = [...size.options].some(option => option.value === value) ? value : 'compact';
    doc.body.dataset.sndHeaderSize = size.value;
    reveal.hidden = size.value !== 'hidden';
    show(size.value !== 'hidden');
  };
  setSize(retainedSize);
  size.addEventListener('change', () => {
    setSize(size.value);
    bridge.setState({ ...bridge.getState(), sndHeaderSize:size.value });
  });
  reveal.addEventListener('click', () => show(header.hidden));
}

function clientScript(model) {
  return '(' + mount.toString() + ')(document,vscode,' + JSON.stringify(destinations.html('snd')) + ',' +
    JSON.stringify(destinations.MIRRORED_SLOTS) + ',' + mountCompactFileActions.toString() + ',saved.sndHeaderSize,' + JSON.stringify(workspaces.html()) + ');' +
    require('./snd_header_destinations').clientScript(model) + require('./viewer_shortcuts').sndActionSearchClientScript();
}

module.exports = { STYLE: STYLE + workspaces.STYLE, clientScript };
