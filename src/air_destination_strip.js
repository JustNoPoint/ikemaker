'use strict';

// AIR workspace destination strip (approved air-shortcuts design, A2).
//
// This is presentation over EXISTING routes only. Every button here mirrors a
// universal toolbar slot that the AIR header already renders, validates and
// dispatches (project, commands, sprites, animations, sounds, palettes, stage,
// viewer-browser, run/versus/training/restart). Clicking forwards to that exact
// button, so enablement, guards, announcements and host routing are the
// shared ones. Right-click / Shift+F10 sends the same placement and match-setup
// envelopes the universal toolbar sends. The mirrored universal buttons are
// hidden by CSS only while this strip is present, so nothing is duplicated and
// shortcuts such as Alt+Shift+B keep their original owner.
//
// DEF, Code, Navigator and Resources have their own host-verified actions.

const headerContext = require('./header_context_options');
const runOptions = require('./viewer_run_options');
const roster = require('./viewer_roster');

const ICONS = Object.freeze({
  "run": "<svg viewBox=\"0 0 32 32\"><path d=\"M2 16a12 12 0 1 0 24 0a12 12 0 1 0 -24 0\" fill=\"#95afc6\" stroke=\"#162737\" stroke-width=\"1\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M7 16a7 7 0 1 0 14 0a7 7 0 1 0 -14 0\" fill=\"#162737\" stroke=\"#162737\" stroke-width=\"1\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M12 6l18 10-18 10Z\" fill=\"#55d5b4\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M15 11v9\" fill=\"none\" stroke=\"#f3f7ff\" stroke-width=\"1.7\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/></svg>",
  "project": "<svg viewBox=\"0 0 32 32\"><path d=\"M5 10a6 6 0 1 0 12 0a6 6 0 1 0 -12 0\" fill=\"#ffb947\" stroke=\"#162737\" stroke-width=\"1\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M1 26q0-11 10-11t10 11Z\" fill=\"#55d5b4\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M15 12a6 6 0 1 0 12 0a6 6 0 1 0 -12 0\" fill=\"#f3f7ff\" stroke=\"#162737\" stroke-width=\"1\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M11 29q0-12 10-12t10 12Z\" fill=\"#479aff\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/></svg>",
  "sff": "<svg viewBox=\"0 0 32 32\"><path d=\"M2 4h28v24h-28Z\" fill=\"#f3f7ff\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M5 7h22v18h-22Z\" fill=\"#479aff\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M18 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0\" fill=\"#ffb947\" stroke=\"#162737\" stroke-width=\"1\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M5 25v-4l7-8 6 7 4-3 5 5v3Z\" fill=\"#55d5b4\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/></svg>",
  "air": "<svg viewBox=\"0 0 32 32\"><path d=\"M3 10h26v18h-26Z\" fill=\"#479aff\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M2 7L28 2l1 6-26 5Z\" fill=\"#f3f7ff\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M6 7l4 3m4-5 4 3m4-5 4 3\" fill=\"none\" stroke=\"#162737\" stroke-width=\"3\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M13 14l9 5-9 6Z\" fill=\"#f3f7ff\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/></svg>",
  "cmd": "<svg viewBox=\"0 0 32 32\"><path d=\"M3 22l12-5 14 4v6l-13 3-13-3Z\" fill=\"#95afc6\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M14 10v12\" fill=\"none\" stroke=\"#162737\" stroke-width=\"5\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M8 8a6 6 0 1 0 12 0a6 6 0 1 0 -12 0\" fill=\"#ff6863\" stroke=\"#162737\" stroke-width=\"1\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M11 7l2-2\" fill=\"none\" stroke=\"#f3f7ff\" stroke-width=\"1.7\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M21 22a2 2 0 1 0 4 0a2 2 0 1 0 -4 0\" fill=\"#ffb947\" stroke=\"#162737\" stroke-width=\"1\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/></svg>",
  "snd": "<svg viewBox=\"0 0 32 32\"><path d=\"M2 11h6l10-8v26L8 21H2Z\" fill=\"#ffb947\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M2 11h6v10h-6Z\" fill=\"#f3f7ff\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M22 10q6 6 0 12m4-16q9 10 0 20\" fill=\"none\" stroke=\"#addefc\" stroke-width=\"2.6\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/></svg>",
  // Approved Code icon, verbatim art of workspace-bar index 16 (inline styles converted to presentation attributes).
  "code": '<svg viewBox="0 0 32 32"><path d="M5 2h14l6 6v20H5Z" fill="#f3f7ff" stroke="#162737" stroke-width="1.25" stroke-linejoin="round" stroke-linecap="round"/><path d="M19 2v7h6" fill="#addefc" stroke="#162737" stroke-width="1.25" stroke-linejoin="round" stroke-linecap="round"/><path d="M9 13h11M9 17h8M9 21h5" fill="none" stroke="#479aff" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><path d="M15 15h14v14H15Z" fill="#b397ff" stroke="#162737" stroke-width="1.25" stroke-linejoin="round" stroke-linecap="round"/><path d="M20 19l-3 3 3 3m4-6 3 3-3 3" fill="none" stroke="#f3f7ff" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"/></svg>',
  // Approved Navigator icon, verbatim art of workspace-bar pics.nav.
  "nav": "<svg viewBox=\"0 0 32 32\" stroke=\"#142134\" stroke-width=\"1.5\" stroke-linejoin=\"round\"><path fill=\"none\" stroke=\"#9db5d2\" stroke-width=\"3\" d=\"M6 6v19h17M6 15h15\"/><rect x=\"2\" y=\"2\" width=\"12\" height=\"8\" rx=\"2\" fill=\"#fabe57\"/><rect x=\"14\" y=\"11\" width=\"15\" height=\"8\" rx=\"2\" fill=\"#7dbaef\"/><rect x=\"14\" y=\"21\" width=\"15\" height=\"8\" rx=\"2\" fill=\"#91d7ae\"/></svg>",
  "link": '<svg viewBox="0 0 32 32"><g stroke="#8edbc6" fill="none" stroke-width="4" stroke-linecap="round"><path d="M12 10l5-5q10-7 11 5l-7 8M20 22l-5 5Q5 34 4 22l7-8M10 22l12-12"/></g></svg>',
  "palettes": "<svg viewBox=\"0 0 32 32\"><path d=\"M16 2C-4 2-2 30 14 30c7 0-2-10 7-10C37 21 31 2 16 2Z\" fill=\"#f3f7ff\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M6 11a3 3 0 1 0 6 0a3 3 0 1 0 -6 0\" fill=\"#ff6863\" stroke=\"#162737\" stroke-width=\"1\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M14 7a3 3 0 1 0 6 0a3 3 0 1 0 -6 0\" fill=\"#ffb947\" stroke=\"#162737\" stroke-width=\"1\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M21 12a3 3 0 1 0 6 0a3 3 0 1 0 -6 0\" fill=\"#479aff\" stroke=\"#162737\" stroke-width=\"1\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M4 19a3 3 0 1 0 6 0a3 3 0 1 0 -6 0\" fill=\"#55d5b4\" stroke=\"#162737\" stroke-width=\"1\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/></svg>",
  "stage": "<svg viewBox=\"0 0 32 32\"><path d=\"M2 4h28v23h-28Z\" fill=\"#b397ff\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M3 24l8-12 5 6 5-9 8 15Z\" fill=\"#addefc\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M2 4h28l-6 7H8Z\" fill=\"#ff6863\" stroke=\"#162737\" stroke-width=\"1.25\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/></svg>",
  // Approved DEF icon, verbatim from Tests/ikemaker-design-20261120/studio/workspace-bar.src (pics.def).
  "def": "<svg viewBox=\"0 0 32 32\" stroke=\"#142134\" stroke-width=\"1.5\" stroke-linejoin=\"round\"><path fill=\"#fff2cf\" d=\"M5 2h15l7 7v21H5z\"/><path fill=\"#ffbb49\" d=\"M20 2v8h7\"/><circle cx=\"13\" cy=\"12\" r=\"4\" fill=\"#6ca4eb\"/><path fill=\"#388bdc\" d=\"M6 23q7-12 14 0z\"/><path stroke=\"#483822\" stroke-width=\"2\" d=\"M21 15h4m-4 4h4M9 26h15\"/></svg>",
  "browser": "<svg viewBox=\"0 0 32 32\" stroke=\"#142134\" stroke-width=\"1.5\" stroke-linejoin=\"round\"><rect x=\"2\" y=\"4\" width=\"28\" height=\"24\" rx=\"2\" fill=\"#dceaf4\"/><path fill=\"#4f93dd\" d=\"M5 8h12v16H5z\"/><path stroke-width=\"3\" stroke=\"#526486\" d=\"M20 10h7m-7 6h7m-7 6h7\"/></svg>"
});

const DESTINATIONS = Object.freeze([
  Object.freeze({ group: 'files', id: 'project', slot: 'project', label: 'Project', title: 'Project / Manager', icon: 'project' }),
  Object.freeze({ group: 'files', id: 'roster', label: 'Roster', title: roster.LABEL }),
  // Not a universal slot: opens the exact validated owner DEF as a native text document (host-verified, see openOwnerDef).
  Object.freeze({ group: 'files', id: 'def', slot: null, action: 'open-def', label: 'DEF', title: 'DEF · Open in text editor', icon: 'def', menu: true }),
  Object.freeze({ group: 'files', id: 'cmd', slot: 'commands', label: 'CMD', title: 'Commands / Movelist', icon: 'cmd' }),
  Object.freeze({ group: 'files', id: 'sff', slot: 'sprites', label: 'SFF', title: 'Sprite Viewer', icon: 'sff' }),
  Object.freeze({ group: 'files', id: 'air', slot: 'animations', label: 'AIR', title: 'Animation Viewer', icon: 'air', current: true }),
  Object.freeze({ group: 'files', id: 'snd', slot: 'sounds', label: 'SND', title: 'Sounds', icon: 'snd' }),
  // Not a universal slot: lets the user pick connected character code files of the verified DEF and opens them as native text (host-verified, see air_code_destination.js).
  Object.freeze({ group: 'files', id: 'code', slot: null, action: 'open-code', label: 'Code', title: 'Code · Connected files in text editor', icon: 'code', menu: true }),
  Object.freeze({ group: 'files', id: 'palettes', slot: 'palettes', label: 'Palettes', title: 'Palette Workshop', icon: 'palettes' }),
  // Not a universal slot: opens the existing Code Structure workspace on one explicit supported connected code file (host-verified, see air_code_destination.js).
  Object.freeze({ group: 'workspaces', id: 'navigator', slot: null, action: 'open-navigator', label: 'Navigator', title: 'Code Structure / Navigator', icon: 'nav', menu: true }),
  Object.freeze({ group: 'workspaces', id: 'resources', slot: null, action: 'open-resources', label: 'Resources', title: 'Connected Resources', icon: 'link', menu: true }),
  Object.freeze({ group: 'workspaces', id: 'stage', slot: 'stage', label: 'Stage', title: 'Stage Viewer', icon: 'stage' }),
  Object.freeze({ group: 'workspaces', id: 'browser', slot: 'viewer-browser', label: 'Browser', title: 'Viewer Browser', icon: 'browser' }),
  Object.freeze({ group: 'run', id: 'run', slot: 'run', label: 'Run', title: 'Run IKEMEN', icon: 'run', options: true })
]);

const GROUP_LABELS = Object.freeze({ files: 'Character files and viewers', workspaces: 'Workspaces', run: 'Run' });
// Universal slots this strip replaces while present, including the legacy
// entries for the owner-verified Resources and Navigator actions.
const MIRRORED_SLOTS = Object.freeze([...new Set(DESTINATIONS.map(item => item.slot).filter(Boolean).concat([
  'versus', 'training', 'restart', 'connected-resources', 'code-structure'
]))]);
// The only message the DEF destination sends. It carries NO file name or path:
// the host derives and re-verifies the target from its own session state.
const OPEN_DEF_MESSAGE = 'ikemaker.air.openCharacterDef';
// Same rule for Code: bare request, no names or paths; the host derives and re-verifies the candidates.
const OPEN_CODE_MESSAGE = 'ikemaker.air.openConnectedCode';
// Same rule for Navigator: bare request; the host derives, offers and re-verifies the single supported file.
const OPEN_NAVIGATOR_MESSAGE = 'ikemaker.air.openCodeNavigator';
// Every Navigator request and where it opens. A placement is only its own bare request; it carries no payload either.
const NAVIGATOR_PLACEMENT = Object.freeze({ [OPEN_NAVIGATOR_MESSAGE]: 'here', [OPEN_NAVIGATOR_MESSAGE + 'Beside']: 'beside',
  [OPEN_NAVIGATOR_MESSAGE + 'Tab']: 'tab', [OPEN_NAVIGATOR_MESSAGE + 'Window']: 'window' });
const NAVIGATOR_OPTIONS = Object.freeze([[OPEN_NAVIGATOR_MESSAGE + 'Beside', 'Open Beside'],
  [OPEN_NAVIGATOR_MESSAGE + 'Tab', 'Open in New Tab'], [OPEN_NAVIGATOR_MESSAGE + 'Window', 'Open in New Window']]);
const OPEN_RESOURCES_MESSAGE = 'ikemaker.air.openConnectedResources';
const CONTEXT_MESSAGE = 'ikemaker.air.destinationContext';
const CMD_OPTIONS = Object.freeze([['command','Commands / Movelist'], ['commandBeside','Open Beside'],
  ['commandTab','Open in New Tab'], ['commandWindow','Open in New Window'], ['commandText','Open CMD as Text']]);
const CONTEXT_OPTIONS = {
  project: [['projectManager', 'Project Manager'], ['openEntity', 'Open Entity…'], ['restoreEntity', 'Restore Closed Entity…']],
  cmd: CMD_OPTIONS,
  sff: [['sprite', 'Sprite Viewer'], ['quickAddSprites', 'Quick Add Sprites…'], ['advancedSffCreator', 'Advanced Creator…'],
    ['spriteBrowser', 'Sprite Browser'], ['spritePalette', 'Palette Workshop']],
  air: [['focus', 'Animation Viewer'], ['text', 'Open AIR as Text'], ['actions', 'Actions Browser'], ['sprite', 'Sprite Viewer']],
  snd: [['soundViewer', 'Sound Viewer'], ['soundBrowser', 'Sound Browser']],
  palettes: [['paletteWorkshop', 'Palette Workshop'], ['paletteLayout', 'Palette Layout'],
    ['paletteSeparation', 'Color Separation'], ['paletteArtwork', 'Create Indexed Artwork']],
  stage: [['stageViewer', 'Stage Viewer'], ['stageOpen', 'Open Stage…'], ['stageCreate', 'Create Stage…']],
  browser: [['right', 'Toggle Right Sidebar'], ['floating', 'Open Floating Browser']]
};
const RUN_OPTIONS = runOptions.menuItems();
const PLACEMENT = Object.freeze([['beside', 'Open side by side'], ['window', 'Open in new window']]);

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function ownButtonHtml(item) {
  const icon = ICONS[item.icon].replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
  // Starts unavailable; the client enables it only from the host-published, host-verified route state.
  return `<button type="button" class="viewer-destination" data-destination="${item.id}" data-destination-action="${item.action}" data-destination-title="${escapeHtml(item.title)}" data-destination-placeable="false" data-viewer-color-swatch="true" data-ikm-action-icon="" aria-haspopup="menu" aria-expanded="false" aria-disabled="true" aria-keyshortcuts="Shift+F10 ContextMenu Alt+ArrowDown" aria-label="${escapeHtml(item.title)}" title="${escapeHtml(item.title + ' · Right-click or Shift+F10 for more')}">${icon}<span class="viewer-destination-name" data-ikm-action-label>${escapeHtml(item.label)}</span></button>`;
}

function buttonHtml(item) {
  if (item.id === 'roster') return roster.buttonHtml();
  if (item.action) return ownButtonHtml(item);
  const placeable = !item.omitContext && headerContext.placementSlots.includes(item.slot);
  const hint = placeable ? ` · ${headerContext.hint}` : item.options ? ' · Right-click or Shift+F10 for options' : '';
  let popup = item.omitContext ? '' : headerContext.attributes(item.slot);
  if (!item.omitContext && (item.options || Object.hasOwn(CONTEXT_OPTIONS, item.id))) {
    popup = popup.replace(' aria-keyshortcuts="Shift+F10"', '') +
      ' aria-haspopup="menu" aria-expanded="false" aria-keyshortcuts="Shift+F10 ContextMenu Alt+ArrowDown"';
  }
  const icon = ICONS[item.icon].replace('<svg ', '<svg aria-hidden="true" focusable="false" ');
  return `<button type="button" class="viewer-destination" data-destination="${item.id}" data-destination-slot="${item.slot}" data-destination-title="${escapeHtml(item.title)}" data-destination-placeable="${placeable ? 'true' : 'false'}" data-viewer-color-swatch="true" data-ikm-action-icon=""${item.current ? ' aria-current="page"' : ''}${popup} aria-label="${escapeHtml(item.title)}" title="${escapeHtml(item.title + hint)}">${icon}<span class="viewer-destination-name" data-ikm-action-label>${escapeHtml(item.label)}</span></button>`
    + (item.options ? '<button type="button" class="viewer-destination viewer-destination-arrow" data-destination-options="run" data-viewer-color-swatch="true" aria-haspopup="menu" aria-expanded="false" aria-keyshortcuts="Shift+F10 ContextMenu Alt+ArrowDown" aria-label="Run options" title="Run options · Shift+F10"><span aria-hidden="true">▾</span></button>' : '');
}

function html(current = 'air', extraGroups = '', options = {}) {
  const groups = Object.keys(GROUP_LABELS).map(group => {
    const shown = DESTINATIONS.filter(item => item.group === group && (item.id !== 'roster' || options.roster !== false) &&
      (!options.destinations || options.destinations.includes(item.id)));
    if (!shown.length) return '';
    return `<div class="viewer-destination-group" role="group" aria-label="${escapeHtml(GROUP_LABELS[group])}">${shown.map(item => buttonHtml({
      ...item, title: current === 'snd' && item.id === 'browser' ? 'Sound Browser' : item.title, current: item.id === current,
      omitContext: options.primaryOnly === true
    })).join('')}</div>`;
  }).join('');
  return `<nav class="viewer-destination-strip" data-destination-strip${options.primaryOnly ? ' data-destination-scoped' : ''} aria-label="Workspace shortcuts">${groups}${extraGroups}<span class="viewer-destination-status ikm-sr-only" role="status" aria-live="polite" data-destination-status></span></nav>`;
}

// Marks the universal buttons this strip mirrors so CSS can hide exactly those
// (and only while the strip exists). Unmatched markup is left untouched: the
// worst case is a visible duplicate, never a broken header.
function markMirrored(universalHtml) {
  const slots = new Set(MIRRORED_SLOTS);
  return String(universalHtml).replace(/(<button type="button" class="ikemaker-universal-toolbar__button" data-universal-slot=")([a-z-]+)(")/g, (match, head, slot, tail) => slots.has(slot) ? `${head}${slot}${tail} data-destination-mirrored="true"` : match);
}

function style() {
  return [
    // Present only for the AIR header; the order slots it directly under the menus.
    '.launch-controls .viewer-run-menu{box-sizing:border-box;min-width:min(290px,calc(100vw - 8px));max-width:calc(100vw - 8px);max-height:calc(100vh - 8px);overflow-y:auto}',
    '.launch-controls .viewer-run-menu button{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-shrink:0;text-align:start;white-space:normal}',
    '.launch-controls .viewer-run-menu button[aria-disabled="true"]{opacity:.55;cursor:not-allowed}',
    '.viewer-run-menu kbd{font:inherit;white-space:nowrap;color:var(--vscode-descriptionForeground)}',
    '.launch-controls>.viewer-destination-strip{order:0;box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;gap:3px 6px;max-width:100%;min-width:0;padding:2px 3px}',
    '.viewer-destination-strip>.viewer-destination-group{display:inline-flex;flex-wrap:wrap;align-items:center;gap:2px;min-width:0}',
    '.viewer-destination-strip>.viewer-destination-group+.viewer-destination-group{padding-inline-start:6px;border-inline-start:1px solid var(--vscode-panel-border)}',
    '.viewer-destination-strip button.viewer-destination{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:0;height:27px;min-height:27px;min-width:27px;margin:0;padding:1px 3px!important;border-radius:0;font:12px var(--vscode-font-family,"Segoe UI",sans-serif);line-height:1;cursor:pointer;color:var(--vscode-input-foreground,var(--vscode-foreground))!important;background:var(--vscode-input-background)!important;border:1px solid var(--vscode-input-border,var(--vscode-panel-border))!important}',
    '.viewer-destination-strip button.viewer-destination:hover:not([aria-disabled="true"]){background:var(--vscode-toolbar-hoverBackground,var(--vscode-list-hoverBackground))!important}',
    '.viewer-destination-strip button.viewer-destination[aria-current="page"]{background:var(--vscode-list-activeSelectionBackground,var(--vscode-input-background))!important;outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}',
    '.viewer-destination-strip button.viewer-destination:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:1px}',
    '.viewer-destination-strip button.viewer-destination[aria-disabled="true"]{opacity:.5;cursor:not-allowed}',
    // Compact AIR uses the regular toolbar frame and a small corner hint for secondary options.
    'body[data-air-header-size="compact"] .launch-controls>.viewer-destination-strip{background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background))}',
    'body[data-air-header-size="compact"] .viewer-destination-strip button.viewer-destination[data-header-context-options="true"]:enabled:not([aria-disabled="true"]){position:relative;border:1px solid var(--air-destination-border,var(--vscode-contrastBorder,var(--vscode-input-border,var(--vscode-panel-border))))!important}',
    'body[data-air-header-size="compact"] .viewer-destination-strip button.viewer-destination[data-header-context-options="true"]:enabled:not([aria-disabled="true"])::after{content:"";position:absolute;inset-inline-end:2px;inset-block-end:2px;width:4px;height:4px;border-inline-end:1px solid currentColor;border-block-end:1px solid currentColor;pointer-events:none}',
    '.viewer-destination-strip .viewer-destination svg{display:block;width:23px;height:23px;flex:0 0 23px;pointer-events:none}',
    '.viewer-destination-strip .viewer-destination-name{display:none;padding:0 4px;pointer-events:none;white-space:nowrap}',
    '.viewer-destination-strip button.viewer-destination-arrow{min-width:18px;padding:1px 2px!important}',
    // Named buttons (the shared default) show names; Icons mode shows the colour icon.
    'html:not([data-ikm-action-labels="icons"]) .viewer-destination-strip .viewer-destination svg{display:none}',
    'html:not([data-ikm-action-labels="icons"]) .viewer-destination-strip .viewer-destination-name{display:block}',
    'html[data-ikm-action-labels="icons"] .viewer-destination-strip .viewer-destination::before{content:none!important}',
    // Hide the universal buttons this strip mirrors, only while it is present.
    '.launch-controls:has(>.viewer-destination-strip) .ikemaker-universal-toolbar [data-destination-mirrored],.launch-controls:has(>.viewer-destination-strip) .ikemaker-universal-toolbar__browser-group{display:none!important}',
    '@media(forced-colors:active){.viewer-destination-strip{--air-destination-border:ButtonText}.viewer-destination-strip button.viewer-destination{border-color:ButtonText!important}.viewer-destination-strip button.viewer-destination[aria-current="page"]{outline:2px solid Highlight}.viewer-destination-strip button.viewer-destination[aria-disabled="true"]{color:GrayText!important;border-color:GrayText!important;opacity:1}}'
  ].join('');
}

// Runs inside the webview. Everything is read from the DOM the host already
// rendered; nothing here can name a command, only a universal slot id.
function client(config) {
  const strip = document.querySelector('[data-destination-strip]');
  if (!strip || strip.dataset.destinationBound === 'true') return;
  strip.dataset.destinationBound = 'true';
  const bridge = typeof vscode !== 'undefined' && vscode && typeof vscode.postMessage === 'function' ? vscode : globalThis.ikemakerToolbarBridge;
  const post = message => bridge?.postMessage?.({ type: config.type, ...message });
  const host = strip.closest('.launch-controls') || strip.parentElement;
  const sff = host.hasAttribute('data-sff-launch');
  const workshop = host.hasAttribute('data-palette-launch');
  const routes = () => workshop ? globalThis.ikemakerPaletteDestination : sff ? globalThis.ikemakerSffDestination :
    snd ? globalThis.ikemakerSndDestination : null;
  const snd = host.hasAttribute('data-snd-launch');
  const exact = sff || workshop || snd;
  const status = strip.querySelector('[data-destination-status]');
  const request = type => {
    if (exact) routes()?.request(type);
    else bridge?.postMessage?.({ type });
  };
  // Built from parts so page-level slot counters keep seeing only real buttons.
  const original = slot => document.querySelector('.ikemaker-universal-toolbar [data-' + 'universal-slot="' + slot + '"]');
  // Availability is the shared original's own state. The original may sit in the
  // compact toolbar's closed More panel; that is placement, not unavailability.
  const unavailable = node => !node || node.disabled === true || node.getAttribute('aria-disabled') === 'true';
  const reasonOf = node => {
    if (!node) return 'This shortcut is not available in this viewer.';
    const described = node.getAttribute('aria-description');
    if (described) return described;
    const match = String(node.title || '').match(/unavailable:\s*(.+)$/i);
    return match ? match[1] : 'This action is not available here.';
  };
  const announce = text => { if (!status) return; status.textContent = ''; setTimeout(() => { status.textContent = text; }, 40); };
  const buttons = () => [...strip.querySelectorAll('button')];
  // A shortcut to another viewer is never a dead end: without a file for it, it opens that viewer's New / Open start.
  const place = button => config.landings.includes(button.dataset.destination) ? button.dataset.destination : '';
  const refuse = (button, reason, name = '') => place(button)
    ? bridge?.postMessage?.({ type: config.landingType, place: place(button), reason: String(reason).slice(0, 400) })
    : announce((name ? name + ' is unavailable. ' : '') + reason);
  const mark = (button, reason, title) => {
    const next = reason && !place(button) ? 'true' : 'false';
    if (button.getAttribute('aria-disabled') !== next) button.setAttribute('aria-disabled', next);
    button.toggleAttribute('data-destination-landing', Boolean(reason && place(button)));
    if (reason) button.setAttribute('aria-description', reason); else button.removeAttribute('aria-description');
    button.title = !reason ? title : button.dataset.destinationTitle + (place(button) ? ' · ' + reason + ' ' + config.landingHint : ' — unavailable: ' + reason);
  };

  const sync = () => {
    for (const button of strip.querySelectorAll('[data-destination-slot]')) {
      const node = original(button.dataset.destinationSlot), own = routes()?.primary(button.dataset.destination);
      const off = own ? Boolean(own.reason) : unavailable(node), title = button.dataset.destinationTitle;
      const pressed = node?.getAttribute('aria-pressed');
      if (pressed === 'true' || pressed === 'false') button.setAttribute('aria-pressed', pressed);
      else button.removeAttribute('aria-pressed');
      {
        mark(button, off ? own ? own.reason : reasonOf(node) : '', title + (button.dataset.destinationPlaceable === 'true' ? ' · ' + config.hint : button.dataset.destination === 'run' ? ' · Right-click or Shift+F10 for options' : ''));
      }
    }
    syncDef(); syncCode(); syncNavigator(); syncResources();
  };
  // DEF: advisory display of the HOST-published, host-verified route state. It carries no path;
  // the click only posts the bare request and the host re-derives and re-verifies the target.
  const defButton = strip.querySelector('[data-destination-action="open-def"]');
  const defState = () => { const value = globalThis.ikemakerAirDefRoute; return value && typeof value === 'object' ? value : null; };
  const defReason = () => { const value = defState(); return value && value.available === true ? '' : String((value && value.reason) || 'The character DEF status is not available yet.'); };
  function syncDef() {
    if (!defButton) return;
    const title = defButton.dataset.destinationTitle, reason = defReason(), value = defState();
    mark(defButton, reason, title + (value?.label ? ' · ' + value.label : '') + (value?.dirty ? ' · unsaved DEF edits stay in the editor' : '') + ' · Right-click or Shift+F10 for more');
  }
  // Code: same pattern. The host-published state is advisory (count/reason only, no paths); the click posts a bare request.
  const codeButton = strip.querySelector('[data-destination-action="open-code"]');
  const codeState = () => { const value = globalThis.ikemakerAirCodeRoute; return value && typeof value === 'object' ? value : null; };
  const codeReason = () => { const value = codeState(); return value && value.available === true ? '' : String((value && value.reason) || 'The connected code files are not available yet.'); };
  function syncCode() {
    if (!codeButton) return;
    const title = codeButton.dataset.destinationTitle, reason = codeReason(), value = codeState();
    mark(codeButton, reason, title + (value?.label ? ' · ' + value.label : '') + ' · Right-click or Shift+F10 for more');
  }
  const openCode = () => { if (codeReason()) { refuse(codeButton, codeReason()); return; } request(config.openCodeType); };
  // Navigator: same pattern, its own host-verified count/reason (supported ZSS/CNS/Lua only, no DEF).
  const navButton = strip.querySelector('[data-destination-action="open-navigator"]');
  const navState = () => { const value = globalThis.ikemakerAirNavigatorRoute; return value && typeof value === 'object' ? value : null; };
  const navReason = () => { const value = navState(); return value && value.available === true ? '' : String((value && value.reason) || 'The connected code files are not available yet.'); };
  function syncNavigator() {
    if (!navButton) return;
    const title = navButton.dataset.destinationTitle, reason = navReason(), value = navState();
    mark(navButton, reason, title + (value?.label ? ' · ' + value.label : '') + ' · Right-click or Shift+F10 for more');
  }
  const openNavigator = () => { if (navReason()) { refuse(navButton, navReason()); return; } request(config.openNavigatorType); };
  // Explicit placements belong to the exact viewer headers. The scoped text header keeps its own route.
  const navigatorPlacements = reason => strip.hasAttribute('data-destination-scoped') ? [] : config.navigatorOptions.map(([type, label]) =>
    ({ label, disabled: Boolean(reason), reason, run: () => { if (navReason()) return navReason(); request(type); } }));
  const resourcesButton = strip.querySelector('[data-destination-action="open-resources"]');
  const resourcesReason = () => {
    const value = globalThis.ikemakerAirResourcesRoute;
    return value?.available === true ? '' : (value?.reason || 'The connected resources are not available yet.');
  };
  function syncResources() {
    if (!resourcesButton) return;
    const reason = resourcesReason(), title = resourcesButton.dataset.destinationTitle;
    mark(resourcesButton, reason, title + ' · ' + globalThis.ikemakerAirResourcesRoute?.label + ' · Right-click or Shift+F10 for more');
  }
  const openResources = () => {
    const reason = resourcesReason();
    if (reason) { refuse(resourcesButton, reason); return; }
    request(config.openResourcesType);
  };
  document.addEventListener('ikemaker-air-def-route', sync);
  // Existing safe owner-choice route: the viewer's own Character DEF button (it is hidden+disabled when choosing is not allowed).
  const chooseNode = () => document.getElementById(sff ? 'chooseCharacterOwner' : 'chooseAirCharacterOwner');
  const chooseReason = () => { const node = chooseNode(); return node && !node.disabled && !node.hidden ? '' : 'Choosing a character DEF is not available for this viewer.'; };
  const openDef = () => { if (defReason()) { refuse(defButton, defReason()); return; } request(config.openDefType); };
  const nav = document.querySelector('.ikemaker-universal-toolbar');
  if (nav && typeof MutationObserver === 'function') new MutationObserver(sync).observe(nav, { attributes: true, subtree: true, attributeFilter: ['disabled', 'aria-disabled', 'aria-description', 'aria-pressed', 'title', 'hidden', 'class'] });
  document.addEventListener('ikemaker-toolbar-state-changed', sync);
  sync();

  // --- one Tab stop with arrow-key roving
  const setCurrent = target => { for (const button of buttons()) button.tabIndex = button === target ? 0 : -1; };
  setCurrent(buttons()[0]);
  strip.addEventListener('focusin', event => { if (event.target.matches?.('button')) setCurrent(event.target); });

  // --- context / options menus (same envelopes as the universal toolbar)
  let menu = null, trigger = null;
  const closeMenu = (restore = false) => {
    menu?.remove(); menu = null;
    const previous = trigger; trigger = null;
    if (previous) previous.setAttribute?.('aria-expanded', 'false');
    if (restore && previous?.isConnected) previous.focus();
  };
  const showMenu = (event, button, entries, expandable) => {
    event.preventDefault(); event.stopPropagation(); closeMenu();
    trigger = button; if (expandable) button.setAttribute('aria-expanded', 'true');
    menu = document.createElement('div');
    const destination = button.dataset.destination;
    const run = button.dataset.destinationOptions || destination === 'run';
    const context = Boolean(config.destinationContext[destination] && (exact ? routes() : globalThis.ikemakerAirDestinationOption));
    const keepFocus = run || context || button.hasAttribute('data-destination-training-setup');
    menu.className = 'ikemaker-toolbar-context-menu viewer-destination-menu' + (run ? ' viewer-run-menu' : '');
    menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', run ? 'Run options' : (button.getAttribute('aria-label') || 'Destination') + ' options');
    for (const entry of entries) {
      if (entry.heading) { const heading = document.createElement('div'); heading.className = 'viewer-menu-section'; heading.setAttribute('role', 'presentation'); heading.textContent = entry.heading; menu.append(heading); continue; }
      const item = document.createElement('button');
      item.type = 'button'; item.setAttribute('role', 'menuitem'); item.textContent = entry.label;
      if (context) item.tabIndex = -1;
      if (entry.shortcut) {
        const hint = document.createElement('kbd');
        hint.textContent = entry.shortcut; hint.title = 'Default keybinding';
        hint.setAttribute('aria-hidden', 'true');
        item.setAttribute('aria-keyshortcuts', entry.shortcut);
        item.append(hint);
      }
      const off = Boolean(entry.disabled);
      item.setAttribute('aria-disabled', off ? 'true' : 'false'); if (off) {
        item.title = entry.reason || '';
        item.setAttribute('aria-description', entry.reason || '');
      }
      item.onclick = () => {
        if (off) { announce(entry.label + ' is unavailable. ' + entry.reason); return; }
        closeMenu(keepFocus);
        const reason = entry.run();
        if (typeof reason === 'string' && reason) announce(reason);
      };
      menu.append(item);
    }
    menu.addEventListener('keydown', key => {
      const items = [...menu.querySelectorAll('[role="menuitem"]')], at = items.indexOf(document.activeElement);
      if (key.key === 'Escape') { key.preventDefault(); key.stopPropagation(); closeMenu(true); return; }
      if (key.key === 'Tab') { closeMenu(context); return; }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key.key) || !items.length) return;
      key.preventDefault();
      items[key.key === 'Home' ? 0 : key.key === 'End' ? items.length - 1 : key.key === 'ArrowUp' ? (at <= 0 ? items.length - 1 : at - 1) : (at < 0 || at === items.length - 1 ? 0 : at + 1)].focus();
    });
    host.append(menu);
    const rect = button.getBoundingClientRect(), width = Math.max(menu.offsetWidth, 200), height = menu.offsetHeight || 124;
    const x = Number.isFinite(event.clientX) && event.clientX > 0 ? event.clientX : rect.left, y = Number.isFinite(event.clientY) && event.clientY > 0 ? event.clientY : rect.bottom;
    menu.style.left = Math.max(4, Math.min(x || 4, innerWidth - width - 4)) + 'px';
    menu.style.top = Math.max(4, Math.min(y || 4, innerHeight - height - 4)) + 'px';
    menu.querySelector('[role="menuitem"]')?.focus();
  };
  const runEntries = () => config.runOptions.map(option => {
    if (option.heading) return { heading: option.heading };
    if (option.action) {
      const state = globalThis.ikemakerViewerRunOptions;
      const reason = state?.binding && typeof state.reasons?.[option.action] === 'string'
        ? state.reasons[option.action] : 'This option is not available in the current viewer.';
      return { label: option.label, disabled: Boolean(reason), reason,
        run: () => bridge?.postMessage?.({ type: config.runType, action: option.action, binding: state.binding }) };
    }
    if (routes()) {
      const route = routes().option(option.slot, 'run');
      return { label: option.label, shortcut: option.shortcut, disabled: Boolean(route.reason), ...route };
    }
    const node = original(option.slot), off = unavailable(node);
    return { label: option.label, shortcut: option.shortcut, disabled: off, reason: off ? reasonOf(node) : '',
      run: () => { if (!unavailable(node)) node.click(); else announce(reasonOf(node)); } };
  });
  const projectRoute = action => {
    const node = action === 'projectManager' ? original('project') :
      host.ownerDocument.querySelector(`[data-${workshop ? 'palette' : sff ? 'sff' : snd ? 'snd' : 'air'}-header-entities] ${action === 'openEntity' ? '[data-entity-open]' : '[data-entity-restore]'}`);
    const reason = () => {
      if (unavailable(node)) return node?.getAttribute('aria-description') || node?.title || reasonOf(node);
      if (action === 'restoreEntity' && !node.closest('details')) return 'The Restore Closed Entity control is unavailable.';
      return '';
    };
    return { reason: reason(), run: () => {
      const blocked = reason();
      if (blocked) return blocked;
      if (action === 'restoreEntity') {
        node.closest('details').open = true;
        node.focus();
        try { node.showPicker?.(); } catch (_) { /* Keep the native select focused when its picker cannot open directly. */ }
      } else node.click();
    } };
  };
  const optionsFor = button => {
    const resources = () => ({ label: 'Connected Resources', disabled: Boolean(resourcesReason()), reason: resourcesReason(), run: openResources });
    if (button === defButton) {
      const choose = chooseReason(), open = defReason();
      return { expandable: true, entries: [
        { label: 'Open Character DEF', disabled: Boolean(open), reason: open, run: openDef },
        ...(snd ? [] : [{ label: 'Choose Character DEF…', disabled: Boolean(choose), reason: choose, run: () => chooseNode().click() }]),
        resources()
      ] };
    }
    if (button === codeButton) {
      const off = codeReason(), nav = navReason();
      return { expandable: true, entries: [
        { label: 'Connected Code Files…', disabled: Boolean(off), reason: off, run: openCode },
        ...(!strip.hasAttribute('data-destination-scoped') || navButton ? [{ label: 'Code Navigator', disabled: Boolean(nav), reason: nav, run: openNavigator }] : []),
        resources()
      ] };
    }
    if (button === navButton) {
      const off = navReason(), code = codeReason();
      return { expandable: true, entries: [
        { label: 'Code Navigator', disabled: Boolean(off), reason: off, run: openNavigator },
        ...navigatorPlacements(off),
        { label: 'Connected Code Files…', disabled: Boolean(code), reason: code, run: openCode }
      ] };
    }
    if (button === resourcesButton) {
      const def = defReason(), code = codeReason();
      return { expandable: true, entries: [
        resources(),
        { label: 'Open Character DEF', disabled: Boolean(def), reason: def, run: openDef },
        { label: 'Connected Code Files…', disabled: Boolean(code), reason: code, run: openCode }
      ] };
    }
    if (button.dataset.destinationOptions || button.dataset.destination === 'run') return { entries: runEntries(), expandable: true };
    if (button.dataset.destinationSlot === 'training' && button.hasAttribute('data-destination-training-setup')) {
      const route = original('training'), off = unavailable(route);
      return { expandable: true, entries: [{ label: 'Configure Training Mirror…', disabled: off,
        reason: off ? reasonOf(route) : '', run: () => { if (!unavailable(route)) post({ slotId: 'training', setup: true }); } }] };
    }
    const context = snd ? routes()?.contextOptions[button.dataset.destination] : workshop && button.dataset.destination === 'browser'
      ? [['open', 'Open Workshop Browser'], ['floating', 'Open Floating Browser']]
      : config.destinationContext[button.dataset.destination];
    const resolve = exact ? routes()?.option : globalThis.ikemakerAirDestinationOption;
    if (context && typeof resolve === 'function') {
      const entries = context.map(([action, label]) => {
        const route = button.dataset.destination === 'project' ? projectRoute(action) : resolve(action, button.dataset.destination);
        return { label, disabled: Boolean(route.reason), reason: route.reason, run: route.run };
      });
      const boundSound = !exact && button.dataset.destination === 'snd' && resolve('soundViewer','snd').boundSound;
      if ((sff || workshop || boundSound) && button.dataset.destination === 'snd') {
        const beside = resolve('soundBeside','snd');
        entries.splice(1,0,{label:'Open Beside',disabled:Boolean(beside.reason),reason:beside.reason,run:beside.run});
      }
      const boundWorkshop = !exact && button.dataset.destination === 'palettes' && resolve('paletteWorkshop','palettes').boundWorkshop;
      if ((sff || boundWorkshop) && button.dataset.destination === 'palettes') {
        const beside = resolve('paletteBeside','palettes');
        entries.splice(1,0,{label:'Open Beside',disabled:Boolean(beside.reason),reason:beside.reason,run:beside.run});
      }
      if ((sff || workshop) && button.dataset.destination === 'air') {
        const beside = resolve('animationBeside','air');
        entries.splice(1,0,{label:'Open Beside',disabled:Boolean(beside.reason),reason:beside.reason,run:beside.run});
      }
      const boundSprite = !exact && button.dataset.destination === 'sff' && resolve('sprite','sff').boundSprite;
      if(boundSprite || workshop && button.dataset.destination==='sff'){
        const beside=resolve('spriteBeside','sff');
        entries.splice(1,0,{label:'Open Beside',disabled:Boolean(beside.reason),reason:beside.reason,run:beside.run});
      }
      // Explicit placements of the primary viewer routes. An ordinary click replaces this tab; these keep it.
      const explicit = { air: sff || workshop ? ['animationTab', 'animationWindow'] : null, snd: sff || workshop || boundSound ? ['soundTab', 'soundWindow'] : null,
        sff: boundSprite || workshop ? ['spriteTab', 'spriteWindow'] : null,
        palettes: sff || boundWorkshop ? ['paletteTab', 'paletteWindow'] : null }[button.dataset.destination];
      if (explicit) {
        const at = entries.findIndex(entry => entry.label === 'Open Beside');
        const extra = explicit.map((action, index) => {
          const route = resolve(action, button.dataset.destination);
          return { label: index ? 'Open in New Window' : 'Open in New Tab', disabled: Boolean(route.reason), reason: route.reason, run: route.run };
        });
        entries.splice(at < 0 ? 1 : at + 1, 0, ...extra);
      }
      const originalNode = original(button.dataset.destinationSlot);
      const disabled = unavailable(originalNode), reason = disabled ? reasonOf(originalNode) : '';
      // The generic window move acts on whatever editor is active, which may be an existing tab. A route
      // with its own explicit placements never offers it.
      const placement = (button.dataset.destination !== 'cmd' && button.dataset.destinationPlaceable === 'true' && (!exact || ['project', 'stage'].includes(button.dataset.destination)) ? config.placement : []).filter(([id]) => !(explicit && (boundSprite || boundSound || boundWorkshop)) && (!(boundSprite || boundSound || boundWorkshop) || id !== 'beside')).map(([disposition, label]) => ({
        label, disabled, reason, run: () => post({ slotId: button.dataset.destinationSlot, disposition })
      }));
      return { expandable: true, entries: placement.length ? [...entries, { heading: 'Placement' }, ...placement] : entries };
    }
    if (button.dataset.destination === 'cmd' || button.dataset.destinationPlaceable !== 'true' || button.getAttribute('aria-disabled') === 'true' || button.hasAttribute('data-destination-landing')) return null;
    const slot = button.dataset.destinationSlot;
    return { entries: config.placement.map(([disposition, label]) => ({ label, run: () => post({ slotId: slot, disposition }) })), expandable: false };
  };
  const openOptions = (event, button) => { const choice = optionsFor(button); if (choice) showMenu(event, button, choice.entries, choice.expandable); };
  strip.addEventListener('contextmenu', event => { const button = event.target.closest('button'); if (button && strip.contains(button)) openOptions(event, button); });
  document.addEventListener('pointerdown', event => { if (menu && !menu.contains(event.target)) closeMenu(); });
  addEventListener('resize', () => closeMenu());
  if (sff) document.addEventListener('ikemakerSffHeaderSize', () => closeMenu());
  if (snd) {
    document.addEventListener('ikemakerSndHeaderSize', () => closeMenu());
    document.addEventListener('ikemaker-snd-destination-change', () => closeMenu(Boolean(menu)));
  }
  if (workshop) document.addEventListener('ikemakerPaletteHeaderSize', () => closeMenu());

  strip.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || !strip.contains(button) || button.hasAttribute('data-viewer-roster')) return;
    if (button.dataset.destinationOptions) { if (menu && trigger === button) closeMenu(true); else openOptions(event, button); return; }
    if (button === defButton) { openDef(); return; }
    if (button === codeButton) { openCode(); return; }
    if (button === navButton) { openNavigator(); return; }
    if (button === resourcesButton) { openResources(); return; }
    if (!exact && button.dataset.destination === 'cmd') {
      const route = globalThis.ikemakerAirDestinationOption?.('command');
      const reason = route ? route.reason || route.run() : 'Open the exact character AIR to use this shortcut.';
      if (reason) refuse(button, reason);
      return;
    }
    const palette = !exact && button.dataset.destination === 'palettes' && globalThis.ikemakerAirDestinationOption?.('paletteWorkshop');
    if (palette?.boundWorkshop) {
      const reason = palette.reason || palette.run();
      if (reason) refuse(button, reason);
      return;
    }
    const sound = !exact && button.dataset.destination === 'snd' && globalThis.ikemakerAirDestinationOption?.('soundViewer');
    if (sound?.boundSound) {
      const reason = sound.reason || sound.run();
      if (reason) refuse(button, reason);
      return;
    }
    const sprite = !exact && button.dataset.destination === 'sff' && globalThis.ikemakerAirDestinationOption?.('sprite');
    if (sprite?.boundSprite) {
      const reason = sprite.reason || sprite.run();
      if (reason) refuse(button, reason);
      return;
    }
    const own = routes()?.primary(button.dataset.destination);
    if (own) { const said = own.reason ? '' : own.run(); if (own.reason) refuse(button, own.reason); else if (typeof said === 'string' && said) announce(said); return; }
    const node = original(button.dataset.destinationSlot);
    if (unavailable(node)) { refuse(button, reasonOf(node), button.dataset.destinationTitle || 'This shortcut'); return; }
    node.click();
  });
  strip.addEventListener('keydown', event => {
    const button = event.target.closest?.('button');
    if (!button || !strip.contains(button)) return;
    const wantsMenu = event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10') || (event.altKey && event.key === 'ArrowDown' && button.hasAttribute('aria-haspopup'));
    if (wantsMenu) { openOptions(event, button); return; }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const items = buttons().filter(item => item.getClientRects().length), at = items.indexOf(button);
    event.preventDefault(); event.stopPropagation();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (at + (event.key === 'ArrowLeft' ? -1 : 1) + items.length) % items.length;
    items[next].focus();
  });
}

function clientScript() {
  const landing = require('./header_landing');
  const config = { landingType: landing.MESSAGE, landings: Object.keys(landing.PLACES), landingHint: landing.HINT, type: require('./universal_toolbar_webview').MESSAGE_TYPE, openDefType: OPEN_DEF_MESSAGE, openCodeType: OPEN_CODE_MESSAGE, openNavigatorType: OPEN_NAVIGATOR_MESSAGE, navigatorOptions: NAVIGATOR_OPTIONS, openResourcesType: OPEN_RESOURCES_MESSAGE, hint: headerContext.hint, placement: PLACEMENT, runOptions: RUN_OPTIONS, runType: runOptions.MESSAGE, destinationContext: CONTEXT_OPTIONS };
  return `(${client.toString()})(${JSON.stringify(config)});`;
}

// ---------------------------------------------------------------------------
// Host side: DEF destination. Everything below runs in the extension host and is
// the ONLY authority. The webview can only ask; it can never name a file.
// ---------------------------------------------------------------------------

// Re-derives, from host session state alone, whether THIS AIR currently has a
// validated character-DEF assignment. No guessing: ownerDefs[] / the AIR's folder /
// remembered choices / client text are never used as a fallback target.
function ownerDefRoute(session, deps) {
  const path = require('node:path');
  const no = reason => ({ available: false, reason });
  try {
    if (deps.ownerRoute) return deps.ownerRoute(session);
    if (!session || session.disposed) return no('This AIR viewer is closed.');
    if (session.unavailable) return no('This AIR viewer is waiting for its character assignment to be restored.');
    if (session.transferPinned) return no('A pinned AIR Transfer endpoint has no single character DEF to open.');
    if (session.uiOwner) return no('This AIR belongs to a screenpack or UI owner, not a character DEF.');
    const owner = session.activeOwner, known = Array.isArray(session.ownerDefs) ? session.ownerDefs.length : 0;
    if (!owner || !owner.defHash || typeof owner.defPath !== 'string' || !path.isAbsolute(owner.defPath)) {
      if (known > 1) return no('Several character DEFs use this AIR. Use Choose Character DEF… to pick one first.');
      return no(known === 1 || session.defPath ? 'Choose the character DEF again; its assignment to this AIR could not be confirmed.' : 'Open this AIR through its character DEF to use this shortcut.');
    }
    if (!session.defPath || deps.identity(session.defPath) !== deps.identity(owner.defPath)) return no('The selected character DEF no longer matches this viewer. Choose the character DEF again.');
    const fresh = deps.readOwner(session.airPath, 'air', owner.defPath, { openDocuments: deps.workspace?.textDocuments || [] });
    if (!fresh) return no('The character DEF no longer assigns this AIR as its animation file.');
    if (fresh.defHash !== owner.defHash || deps.identity(fresh.defPath) !== deps.identity(owner.defPath)) return no('The selected character DEF changed on disk. Choose the character DEF again.');
    if (deps.isClosingOwner?.(fresh.defPath)) return no('This character is closing.');
    if (deps.isCurrent && !deps.isCurrent()) return no('This AIR viewer is no longer the current binding for its AIR.');
    return { available: true, reason: '', defPath: fresh.defPath, defHash: fresh.defHash, sndPath: fresh.sndPath,
      label: path.basename(fresh.defPath), dirty: fresh.dirty === true };
  } catch (_) { return no('The character DEF could not be verified.'); }
}

// Projection sent to the webview for display only: no paths, no hashes.
function ownerDefState(session, deps) {
  const route = ownerDefRoute(session, deps);
  return route.available ? { available: true, label: route.label, dirty: route.dirty } : { available: false, reason: route.reason };
}

// Open Character DEF: native VS Code text document of the exact verified DEF.
// Opening never writes, never reverts, and never saves, so unsaved DEF edits survive.
async function openOwnerDef(session, message, deps) {
  const api = deps.api, refuse = async reason => { try { await api.window.showWarningMessage('Open Character DEF: ' + reason); } catch (_) { /* nothing else to do */ } return { opened: false, reason }; };
  const plain = message && typeof message === 'object' && (Object.getPrototypeOf(message) === Object.prototype || Object.getPrototypeOf(message) === null);
  const keys = plain ? Object.keys(message) : [];
  // Spoof guard: the request is exactly { type }. Any payload (file name, path, owner, hash) is refused unread.
  if (!plain || keys.length !== 1 || keys[0] !== 'type' || message.type !== OPEN_DEF_MESSAGE) return { opened: false, reason: 'malformed request' };
  const generation = Number(session?.bindingGeneration) || 0;
  const first = ownerDefRoute(session, deps);
  if (!first.available) return refuse(first.reason);
  let document;
  try { document = await api.workspace.openTextDocument(api.Uri.file(first.defPath)); }
  catch (error) { return refuse('the DEF could not be opened (' + (error?.message || 'unknown error') + ').'); }
  // The owner may have been switched/closed while the document loaded: re-verify, then show nothing if it moved.
  const second = ownerDefRoute(session, deps);
  if (!second.available || (Number(session.bindingGeneration) || 0) !== generation || deps.identity(second.defPath) !== deps.identity(first.defPath) || second.defHash !== first.defHash) return refuse('the character DEF changed while it was opening, so nothing was shown.');
  if (document.isClosed || deps.identity(document.fileName) !== deps.identity(first.defPath)) return refuse('the opened document is not the verified character DEF.');
  await api.window.showTextDocument(document, { viewColumn: deps.column ? deps.column(session, first.defPath) : undefined, preserveFocus: false, preview: false });
  return { opened: true, defPath: first.defPath, dirty: document.isDirty === true };
}

// Runs in the AIR page: publishes the host-computed display state to the strip.
function pageScript() {
  return "(()=>{const publish=state=>{globalThis.ikemakerAirDefRoute=state.ownerDefRoute;globalThis.ikemakerAirCodeRoute=state.ownerCodeRoute;globalThis.ikemakerAirNavigatorRoute=state.ownerNavigatorRoute;globalThis.ikemakerAirResourcesRoute=state.ownerResourcesRoute;globalThis.ikemakerViewerRunOptions=state.runOptions;document.dispatchEvent(new CustomEvent('ikemaker-air-def-route'))};publish(model);addEventListener('message',event=>{const m=event.data;if(m&&m.type==='model'&&m.model)publish(m.model)})})();";
}

module.exports = { CMD_OPTIONS, DESTINATIONS, MIRRORED_SLOTS, RUN_OPTIONS, PLACEMENT, ICONS, OPEN_DEF_MESSAGE, OPEN_CODE_MESSAGE, OPEN_NAVIGATOR_MESSAGE, NAVIGATOR_PLACEMENT, OPEN_RESOURCES_MESSAGE, CONTEXT_MESSAGE, html, markMirrored, style, clientScript, ownerDefRoute, ownerDefState, openOwnerDef, pageScript };
