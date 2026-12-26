'use strict';

// Compact inset fields with visible number arrows, as in Fighter Factory Studio. Presentation only,
// for the SFF, AIR, SND, Palette Workshop and Text viewers; toolbars, ranges, checkboxes, colour
// inputs, swatches and code text areas are left alone.
const SURFACES = ['sff', 'air', 'snd', 'palette', 'viewer_code'].map(name => `[data-viewer-surface=${name}]`).join(',');
const TOOLBARS = '.ikm-toolbar-bar *,.viewer-icon-toolbar *,.viewer-icon-row *,.viewer-dropdown *,.ikemaker-universal-toolbar *,.ikemaker-universal-header *,.launch-controls *,.route-bar *';

function style() {
  const scope = `body:is(${SURFACES})`;
  // The header's own label and size choosers are toolbar controls. Three ids outrank the Icons-mode rules.
  const outside = `:not(${TOOLBARS}):not([data-ikm-action-label-choice],[data-ikm-presentation-choice],[data-ikm-theme-choice]):not(#ikm-a):not(#ikm-b):not(#ikm-c)`;
  const field = `:is(input:is([type=number],[type=text],[type=search],:not([type])),select:not([multiple]):not([size]))${outside}`;
  const number = `input[type=number]${outside}`;
  const spin = state => ['inner', 'outer'].map(side => `${scope} ${number}${state}::-webkit-${side}-spin-button`).join(',');
  return [
    `${scope} ${field}{box-sizing:border-box!important;height:21px!important;min-height:21px!important;padding-block:0!important;padding-inline:4px 2px!important;line-height:17px!important;font-size:12px!important;border-width:1px!important;border-style:solid!important;border-radius:3px!important;border-color:var(--vscode-input-border,var(--vscode-panel-border,#767676))!important;box-shadow:inset 0 1px 2px rgba(0,0,0,.18)!important}`,
    // Dark themes use the reference's charcoal; light and high contrast keep their theme's colours.
    `${scope}.vscode-dark ${field}{color-scheme:dark}`,
    `${scope}.vscode-dark:not(:has(.viewer-toolbar-options[data-viewer-colors-chosen][data-viewer-colors=off])) ${field}{background-color:#222!important;color:#ddd!important;border-color:#111!important;box-shadow:none!important}`,
    `${scope}.vscode-light ${field}{color-scheme:light}`,
    `${scope}.vscode-high-contrast ${field}{border-color:var(--vscode-contrastBorder,CanvasText)!important;box-shadow:none!important}`,
    `${scope} ${field}[aria-invalid=true]{border-color:var(--vscode-inputValidation-errorBorder,#f48771)!important}`,
    `${scope} ${field}:focus-visible{outline:1px solid var(--vscode-focusBorder,Highlight)!important;outline-offset:0!important}`,
    `${scope} ${field}:read-only:not(select){border-style:dashed!important}`,
    `${scope} ${field}:disabled{opacity:.5;cursor:default}`,
    // Five-digit IDs and signed offsets must fit beside the arrows.
    `${scope} ${number}:is([max="65535"],[max="32767"],[min="-32768"]){min-width:64px!important}`,
    // Arrows stay visible on editable numbers only; a field that cannot step shows none.
    `${spin(':not(:disabled):not([readonly])')}{opacity:1!important;margin:0;cursor:pointer}`,
    `${spin(':is(:disabled,[readonly])')}{-webkit-appearance:none;margin:0}`,
    `@media(forced-colors:active){${scope} ${field}{box-shadow:none!important;border-color:ButtonText!important}${scope} ${field}:focus-visible{outline:2px solid Highlight!important}}`
  ].join('');
}

module.exports = { style };
