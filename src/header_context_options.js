'use strict';

// The same list drives the visual hint and the universal toolbar event handler.
const placementSlots = require('./toolbar_open_disposition').SLOTS;
const setupSlots = Object.freeze(['versus', 'training']);
const contextSlots = new Set([...placementSlots, ...setupSlots, 'updates']);
const hint = 'Right-click or Shift+F10 for options';
function attributes(slot) {
  return contextSlots.has(slot) ? ' data-header-context-options="true" aria-keyshortcuts="Shift+F10" data-context-hint="'+hint+'"' : '';
}
function style() {
  return `
button[data-header-context-options="true"]:enabled:not([aria-disabled="true"]) {
  border: 2px dashed var(--ikemaker-context-border, light-dark(#6843a5, #c7a8ff)) !important;
  box-sizing: border-box;
}
@media (forced-colors: active) {
  button[data-header-context-options="true"]:enabled:not([aria-disabled="true"]) { border-color: ButtonText !important; }
}
body.vscode-light { --ikemaker-context-border: #6843a5; }
body.vscode-dark { --ikemaker-context-border: #c7a8ff; }
/* High contrast has its own theme classes. The light one carries both, so it comes second. */
body.vscode-high-contrast { --ikemaker-context-border: #c7a8ff; }
body.vscode-high-contrast-light { --ikemaker-context-border: #6843a5; }
/* The current-page outline is drawn over the outer pixel of the border. In high contrast it sits just outside, so the
   dashes show at full width. Keyboard focus and forced colours keep their own outlines. */
@media (forced-colors: none) {
  body.vscode-high-contrast button[data-header-context-options="true"][aria-current="page"]:not(:focus-visible) { outline-offset: 0 !important; }
}
`;
}
module.exports = { placementSlots, setupSlots, contextSlots, attributes, style, hint };
