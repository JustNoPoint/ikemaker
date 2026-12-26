'use strict';

// Icons mode reads as a flat desktop toolbar (OPUS.md). Appearance only: no
// control is added, moved or rebound, and Named buttons keep their own look.
function style() {
  // The two never-matching ids outrank the viewers' own id-based rules.
  const on = 'html[data-ikm-action-labels="icons"]:not(#ikm-a):not(#ikm-b)';
  // Menus, dialogs and the header's menu names keep their own presentation.
  const out = ':not(:is(dialog,[role="dialog"],[role="menu"],.viewer-dropdown>div,.viewer-menu-more,[data-ikm-home],.ikemaker-toolbar-context-menu,.ikm-overflow-button) *):not(:is([role="menuitem"],[role^="menuitem"],.viewer-dropdown>summary,.ikm-overflow-button,.colour,.swatch,[data-index],[data-bank-index]))';
  const button = on + ' body button' + out;
  // AIR keeps words on its browser-placement and canvas-header commands; those are not squared.
  const icon = button + '[data-ikm-action-icon][aria-label]:not([aria-label=""]):not(:is(.air-source-browser-tools,.air-shell-canvas-commands) *)';
  // Arrow and stepper buttons whose glyph is their own text.
  const glyph = on + ' body :is(.compact-range-stepper,.sff-sprite-navigation,.axis-pad,.air-transform-input,.air-entity-scroll-controls,[data-sff-viewer-icons],.viewer-destination-strip,#sffQuickIconBar)>button' + out;
  const summary = on + ' body summary' + out;
  const hc = on + ' body:is(.vscode-high-contrast,.vscode-high-contrast-light)';
  const line = 'var(--vscode-panel-border,#80808059)';
  return [
    // Text commands: small, neutral, one quiet edge. No tinted tiles.
    button + '{box-sizing:border-box;min-height:24px!important;height:auto;padding:1px 7px!important;margin-block:0;font-size:12px!important;line-height:1.3;border:1px solid ' + line + '!important;border-radius:2px!important;background:transparent!important;color:var(--vscode-foreground)!important;box-shadow:none!important}',
    // Icon commands: equal flat squares, edged only when pointed at, pressed or focused.
    icon + ',' + glyph + '{width:26px!important;min-width:26px!important;max-width:26px!important;height:26px!important;min-height:26px!important;padding:0!important;flex:0 0 26px!important;display:inline-flex!important;align-items:center;justify-content:center;border-color:transparent!important}',
    icon + '[hidden],' + glyph + '[hidden],' + icon + '.ikm-overflowed,' + glyph + '.ikm-overflowed{display:none!important}',
    // Glyphs that are two or three characters ("A↔B") keep their own width.
    on + ' body :is(#compactReferenceTools>button,#sndWaveFitSelection):not(#ikm-a){width:auto!important;max-width:none!important;flex-basis:auto!important;padding:0 3px!important}',
    button + ':hover:not(:disabled):not([aria-disabled="true"]),' + summary + ':hover{background:var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground))!important}',
    button + ':is([aria-pressed="true"],[aria-selected="true"],[aria-current="page"],[aria-current="true"],.active){background:var(--vscode-toolbar-activeBackground,var(--vscode-list-activeSelectionBackground))!important;border-color:var(--vscode-focusBorder,Highlight)!important;box-shadow:inset 0 -2px 0 var(--vscode-focusBorder,Highlight)!important}',
    button + ':is(:disabled,[aria-disabled="true"]){opacity:.45!important;cursor:default}',
    button + ':focus-visible,' + summary + ':focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight)!important;outline-offset:-1px}',
    // Right-click options: a corner mark in place of the dashed box.
    button + '[data-header-context-options="true"]{position:relative}',
    button + '[data-header-context-options="true"]::after{content:""!important;position:absolute;right:1px;bottom:1px;width:0;height:0;border:3px solid transparent;border-right-color:var(--ikemaker-context-border,var(--vscode-focusBorder,Highlight));border-bottom-color:var(--ikemaker-context-border,var(--vscode-focusBorder,Highlight));background:none}',
    // Selects and number fields: native controls at toolbar height.
    on + ' body select:not(#ikm-a):not([multiple]):not([size]){box-sizing:border-box;height:24px!important;min-height:24px!important;padding:0 2px!important;font-size:12px!important;line-height:normal;border-radius:2px}',
    on + ' body input:is([type="number"],[type="text"],[type="search"]):not(#ikm-a){box-sizing:border-box;min-height:0!important;height:24px;padding-block:0!important;font-size:12px}',
    // Disclosures: slim rows divided by a line, not blocks.
    summary + '{box-sizing:border-box;min-height:24px!important;padding:3px 4px!important;margin:0!important;font-size:12px!important;line-height:16px;border:0!important;border-radius:2px;background:transparent!important}',
    on + ' body :is(.sff-inspector-occasionals,.sff-inspector-more,.sff-inspector-subsection,.air-shell-disclosure,.snd-left-fold,.snd-organizer-extra){border:0!important;border-top:1px solid ' + line + '!important;border-radius:0!important;background:transparent!important;margin-block:0!important;padding-block:1px!important}',
    on + ' body details[open]>summary' + out + '{box-shadow:inset 0 -1px 0 ' + line + '}',
    on + ' body :is([data-sff-viewer-disclosures],[data-air-viewer-disclosures]) summary{height:26px}',
    on + ' body :is([data-sff-viewer-disclosures],[data-air-viewer-disclosures]) details:not([open]),' + on + ' body :is([data-sff-viewer-disclosures],[data-air-viewer-disclosures]) details:not([open])>summary{border-color:transparent!important;background:transparent!important}',
    // Stacks of secondary commands read as list rows.
    on + ' body :is(.sff-inspector-extra-actions,#layersPanel,#referencesPanel,#reviewPanel,.sff-view-organization-body,.quick-paths,.pw-menu,.air-entity-file-panel)>button' + out + ':not([data-ikm-action-icon]){border-color:transparent!important;text-align:left;justify-content:flex-start}',
    // The sprite transfer strip.
    on + ' body #sffGestureZone,' + on + ' body [id$="GestureZone"]{min-height:24px!important;height:24px;padding:0 6px!important;font-size:12px;border-width:1px!important}',
    on + ' body [id$="GestureBar"]{align-items:center!important}',
    // Status that only looks like a button when it does nothing.
    on + ' body .sff-archive-link button:disabled{border-color:transparent!important;padding-inline:0!important;opacity:.7!important}',
    '@media(forced-colors:active){' + button + '{border-color:ButtonText!important}' + button + ':is([aria-pressed="true"],.active){border-color:Highlight!important}}',
    hc + ' button:not(#ikm-a):not(#ikm-b):not(#ikm-c)' + out + '{border-color:var(--vscode-contrastBorder,ButtonText)!important}',
    hc + ' button:not(#ikm-a):not(#ikm-b):not(#ikm-c):is([aria-pressed="true"],[aria-selected="true"],.active)' + out + '{border-color:var(--vscode-focusBorder,Highlight)!important}'
  ].join('\n');
}

module.exports = { style };
