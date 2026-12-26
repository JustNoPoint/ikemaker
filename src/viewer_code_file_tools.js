'use strict';

const art = require('./viewer_file_icons');
const buttons = [
  ['New', 'New ZSS or CNS file in the Text Editor Viewer, or plain text in VS Code…', art.new],
  ['Open', 'Open connected Text Editor Viewer…', art.open],
  ['Save', 'Save the linked VS Code document after queued edits (Ctrl+S)', art.save]
];
const markup = '<span id="codeFileTools" role="group" aria-label="Live file tools" hidden>' + buttons.map(([caption, title, graphic]) =>
  '<button type="button" id="codeFile' + caption + '" data-direct-file-action title="' + title + '" aria-label="' + title + '" disabled><svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none" focusable="false">' + graphic + '</svg><span data-code-file-caption>' + caption + '</span></button>'
).join('') + '</span>';

const style = `
#codeFileTools:not([hidden]) { display:inline-flex;flex:none;gap:3px;align-items:center;padding-inline-end:4px;border-inline-end:1px solid var(--vscode-panel-border); }
#codeFileTools button { display:inline-flex;align-items:center;justify-content:center;gap:3px;white-space:nowrap; }
#codeFileTools svg { width:19px;height:19px;flex:0 0 19px; }
html[data-ikm-action-labels="icons"] #codeFileTools button { width:26px;min-width:26px;max-width:26px;height:26px;padding:0!important; }
html[data-ikm-action-labels="icons"] #codeFileTools [data-code-file-caption] { display:none; }
#codeFileTools button:focus-visible { outline:1px solid var(--vscode-focusBorder);outline-offset:-1px; }
@media(forced-colors:active) {
  html[data-ikm-action-labels="icons"] #codeFileTools button { width:auto;max-width:none;padding:2px 5px!important; }
  #codeFileTools svg { display:none; }
  html[data-ikm-action-labels="icons"] #codeFileTools [data-code-file-caption] { display:inline; }
}
`;

module.exports = { markup, style };
