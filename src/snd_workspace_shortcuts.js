'use strict';

const workspaces = [
  ['soundViewer', 'SND Viewer', '', '<path d="M2 8h2l2-5 3 10 2-5h3"/>'],
  ['soundBrowser', 'Sound Browser', 'command.snd.browseLists', '<rect x="2" y="3" width="12" height="10" rx="1"/><path d="M6 3v10m2-7h4m-4 4h4"/>'],
  ['process', 'Process Audio…', '', '<path d="M2 5h12M2 11h12M6 3v4m5 2v4"/>'],
  ['voice', 'Voice Split…', 'snd.element.splitVoiceWav', '<circle cx="4" cy="4" r="2"/><circle cx="4" cy="12" r="2"/><path d="m5.5 5.5 8 7m0-9-8 7"/>']
];

const STYLE = `
.snd-source-bar > .snd-workspace-shortcuts {
  display:inline-flex;align-items:center;flex-wrap:wrap;gap:3px;min-width:0;max-width:100%;
}
.snd-workspace-shortcuts button {
  display:inline-flex;align-items:center;gap:4px;min-width:26px;max-width:100%;white-space:nowrap;
  color:var(--vscode-button-secondaryForeground,var(--vscode-foreground));
  background:var(--vscode-button-secondaryBackground,var(--vscode-input-background));
  border-color:var(--vscode-button-border,var(--vscode-panel-border));
}
.snd-workspace-shortcuts button[aria-current] { border-color:var(--vscode-focusBorder,currentColor) }
.snd-workspace-shortcuts svg { display:none;width:16px;height:16px;pointer-events:none }
html[data-ikm-action-labels="icons"] .snd-workspace-shortcuts button::before { content:none!important }
html[data-ikm-action-labels="icons"] .snd-workspace-shortcuts svg { display:block }
`;

function html() {
  return '<nav class="snd-workspace-shortcuts" aria-label="Sound workspaces">' + workspaces.map(([route,label,,icon]) =>
    '<button type="button" id="sndWorkspace-' + route + '" data-snd-workspace="' + route + '" data-ikm-action-icon="·" aria-label="' +
    label + '" title="' + label + '"' + (route === 'soundViewer' ? ' aria-current="page"' : '') +
    '><svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">' +
    icon + '</svg><span data-ikm-action-label>' + label + '</span></button>').join('') + '</nav>';
}

function menuItems() {
  return workspaces.map(([route,label,id]) => ({ label, element:'sndWorkspace-' + route, id:id || undefined, localDispatch:true }));
}

function mount(doc) {
  const buttons = doc.querySelectorAll('[data-snd-workspace]');
  function sync(button) {
    const route = globalThis.ikemakerSndDestination?.option(button.dataset.sndWorkspace);
    const reason = route?.reason || (!route ? 'The current Sound Viewer is unavailable.' : '');
    button.disabled = Boolean(reason);
    button.title = reason || button.getAttribute('aria-label');
    if (reason) button.setAttribute('aria-description',reason);
    else button.removeAttribute('aria-description');
    return reason ? null : route;
  }
  const refresh = () => { for (const button of buttons) sync(button); };
  for (const button of buttons) {
    button.addEventListener('click', () => sync(button)?.run());
  }
  doc.addEventListener('ikemaker-snd-destination-change',refresh);
  const state = new MutationObserver(refresh);
  for (const control of [doc.getElementById('processAudio'),doc.getElementById('splitVoiceWav')]) {
    if (control) state.observe(control,{attributes:true,attributeFilter:['disabled','aria-description']});
  }
  state.observe(doc.body,{attributes:true,attributeFilter:['class']});
  refresh();
}

const clientScript = () => '(' + mount.toString() + ')(document);';
module.exports = { STYLE, html, menuItems, clientScript };
