'use strict';

// Shared tokens for the ordinary Sound Viewer's pane chrome. Keep the launch
// header and the colors of the waveform itself in their existing components.
const STYLE = `
/* The strip above the waveform takes files and voice cuts. This place stays for the Voice Cuts drawer, which covers that strip. */
body:not(.voiceDrawerOpen) #sndDropZone{display:none!important}
/* A wrapping header can bring the rail behind the fixed status bar at any height. */
body[data-snd-docked-tools]:not(.voiceDrawerOpen) #organizePane[data-project-explorer] :is(button,input,select,textarea,summary,[tabindex]):not(#sffProjectTabs *,#sffProjectTree *) { scroll-margin-bottom:52px; }
body[data-snd-docked-tools]:not(.voiceDrawerOpen) #organizePane[data-project-explorer]>#sffProjectTabs{bottom:20px}
body[data-snd-docked-tools]:not(.voiceDrawerOpen) #organizePane[data-project-explorer]>#sffProjectTree{padding-bottom:22px}
/* A live Voice Cuts drawer retains its existing sound list/drop home; restore the selected sidebar mode when it closes. */
body.voiceDrawerOpen #organizePane[data-project-explorer]>:is(#sffProjectTree,#sffProjectTabs):not(#ikm-a):not(#ikm-b):not(#ikm-c){display:none!important}
body.voiceDrawerOpen #organizePane[data-project-explorer]>:is(#soundsPane,#sndDropZone):not([hidden]):not(#ikm-a):not(#ikm-b):not(#ikm-c):not(#ikm-d){display:block!important}

body[data-snd-docked-tools] {
  --snd-pane: var(--vscode-sideBar-background,var(--vscode-editor-background));
  --snd-band-top: color-mix(in srgb,var(--vscode-foreground) 12%,var(--snd-pane));
  --snd-band-bottom: color-mix(in srgb,var(--vscode-foreground) 4%,var(--snd-pane));
  --snd-band: linear-gradient(var(--snd-band-top),var(--snd-band-bottom));
  --snd-line: var(--vscode-panel-border,var(--vscode-contrastBorder,var(--vscode-foreground)));
  --snd-band-ink: var(--vscode-sideBarSectionHeader-foreground,var(--vscode-foreground));
}
body[data-snd-docked-tools] .workspace[data-snd-tool-board] {
  --snd-left-pane: min(var(--viewer-left-width,304px),clamp(236px,23vw,304px));
  --snd-right-pane: min(var(--viewer-right-width,280px),clamp(218px,20vw,280px));
  grid-template-columns:
    var(--snd-left-pane) minmax(0,1fr) var(--snd-right-pane)!important;
  gap:3px;padding:3px;
}
body[data-snd-docked-tools] .workspace[data-snd-tools-closed] {
  grid-template-columns:var(--snd-left-pane) minmax(0,1fr)!important;
}
/* A hidden left panel leaves its column: the preview (and the dock, when open) take the space. */
body[data-snd-docked-tools] .workspace[data-snd-tool-board]:has(>#organizePane[data-layout-hidden]) {
  grid-template-columns:minmax(0,1fr) var(--snd-right-pane)!important;
}
body[data-snd-docked-tools] .workspace[data-snd-tool-board][data-snd-tools-closed]:has(>#organizePane[data-layout-hidden]) {
  grid-template-columns:minmax(0,1fr)!important;
}
/* The shared custom-layout rule pins the preview to column 2 above 1100px; with the left column gone it moves up. */
@media(min-width:1100px) {
  body[data-snd-docked-tools] .workspace[data-snd-tool-board]:has(>#organizePane[data-layout-hidden])>#previewPane { grid-column:1!important }
  body[data-snd-docked-tools] .workspace[data-snd-tool-board]:has(>#organizePane[data-layout-hidden])>#toolsPane { grid-column:2!important }
}
body[data-snd-docked-tools] .workspace > :is(#organizePane,#previewPane,#toolsPane) {
  min-width:0;padding:0;background:var(--snd-pane);border:1px solid var(--snd-line);
}
body[data-snd-docked-tools] .workspace > #previewPane {
  background:var(--vscode-editor-background);padding:4px;
}
body[data-snd-docked-tools] #organizePane > :is(.snd-left-sound,.snd-left-fold) {
  min-width:0;margin:0 0 2px;padding:0 5px 2px;border-bottom:1px solid var(--snd-line);
}
body[data-snd-docked-tools] :is(.snd-left-sound,.snd-left-fold) > summary {
  margin-inline:-5px;padding:3px 6px;min-height:24px;
  border-bottom:1px solid var(--snd-line);list-style:none;font-size:12px;line-height:16px;
}
body[data-snd-docked-tools] :is(.snd-left-sound,.snd-left-fold) > summary::before {
  content:'▸';display:inline-block;inline-size:1em;margin-inline-end:.35em;color:var(--snd-band-ink);
}
body[data-snd-docked-tools] :is(.snd-left-sound,.snd-left-fold)[open] > summary::before { content:'▾' }
body[data-snd-docked-tools] :is(.snd-left-sound,.snd-left-fold)[open] > summary { margin-block-end:3px }
body[data-snd-docked-tools] :is(.snd-left-sound,.snd-left-fold) > summary:focus-visible {
  outline:2px solid var(--vscode-focusBorder,currentColor);outline-offset:-2px;
}
body[data-snd-docked-tools] :is(.snd-left-sound,.snd-left-fold) > summary:hover {
  box-shadow:inset 0 0 0 1px var(--vscode-focusBorder,currentColor);
}
body[data-snd-docked-tools] :is(.snd-clip-band,.snd-tools-header,.snd-sound-bottom,.snd-left-sound > summary,.snd-left-fold > summary) {
  color:var(--snd-band-ink);background-color:var(--snd-pane);background-image:var(--snd-band);
}
body[data-snd-docked-tools] .snd-clip-band {
  display:flex;align-items:baseline;flex-wrap:wrap;gap:1px 8px;min-height:25px;
  padding:3px 6px;border:1px solid var(--snd-line);
}
body[data-snd-docked-tools] .snd-clip-band #title { margin:0;font-size:13px;min-width:0 }
body[data-snd-docked-tools] #previewPane .snd-transport { margin:3px 0 4px;padding:4px }
body[data-snd-docked-tools] #previewPane .snd-sound-bottom { border-bottom:1px solid var(--snd-line);padding:3px 4px }
body[data-snd-docked-tools] .snd-tools-header { padding:3px 5px }
body[data-snd-docked-tools] [data-snd-tool-section] { padding:5px }
body[data-snd-docked-tools] #sndFloatingTools { background:var(--snd-pane) }
@media(min-width:1600px) {
  body[data-snd-docked-tools] .workspace[data-snd-tool-board] {
    --snd-left-pane:min(28vw,var(--viewer-left-width,304px));
    --snd-right-pane:min(27vw,var(--viewer-right-width,280px));
  }
}
@media(max-width:900px) {
  body[data-snd-docked-tools] .workspace[data-snd-tool-board] > :is(#organizePane,#previewPane,#toolsPane) { margin-block-end:3px }
}
@media(max-width:650px) {
  body[data-snd-docked-tools] .workspace[data-snd-tool-board] > :is(#organizePane,#previewPane,#toolsPane),
  body[data-snd-docked-tools] #soundsPane { scroll-margin-block-start:42px }
}
body.vscode-high-contrast[data-snd-docked-tools],
body.vscode-high-contrast-light[data-snd-docked-tools] {
  --snd-band:none;--snd-band-ink:var(--vscode-foreground);--snd-line:var(--vscode-contrastBorder,var(--vscode-foreground));
}
@media(forced-colors:active) {
  body[data-snd-docked-tools] { --snd-band:none;--snd-band-ink:CanvasText;--snd-line:CanvasText }
}
/* The SND page allows no images (CSP img-src), so the shared mask-drawn check cannot paint here; this tick is plain borders. */
body[data-viewer-surface="snd"] .viewer-dropdown:not(#ikm-a):not(#ikm-b)>div button[role="menuitemcheckbox"][aria-checked="true"]::before {
  -webkit-mask:none;mask:none;background:none;box-sizing:content-box;
  width:3px;height:6px;border:solid currentColor;border-width:0 2px 2px 0;margin:-1px 0 0 4px;transform:rotate(42deg);
}
`;

module.exports = { STYLE };
