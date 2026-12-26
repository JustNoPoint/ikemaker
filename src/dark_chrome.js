'use strict';

// Fighter Factory Studio's Dark scheme for the viewer chrome. Colours only: no sizes, no behaviour.
// Applies to the normal dark theme alone; light, high contrast and forced colours keep their own.
// It is the default only: an explicit viewerColorCoding setting keeps the VS Code theme (tinted or plain).
const SURFACE_NAMES = Object.freeze(['sff', 'air', 'snd', 'palette', 'viewer_code']);
const SURFACES = SURFACE_NAMES.map(name => `[data-viewer-surface=${name}]`).join(',');
const PANEL = '#333', INSET = '#222', EDGE = '#111', SELECTED = '#444', TRACK = '#555', LINE = '#888', TEXT = '#ddd', BRIGHT = '#eee';
const MENU = 'linear-gradient(#333,#555)', TOOLS = 'linear-gradient(#555,#333)', TITLE = 'linear-gradient(#222,#000)';
const TAB_ON = 'linear-gradient(#333,#111)', TAB_OFF = 'linear-gradient(#555,#333)';

// Only theme colours that no canvas reads are replaced.
const VARIABLES = {
  'editor-background': PANEL, 'sideBar-background': PANEL, 'editorWidget-background': PANEL, 'editorGroupHeader-tabsBackground': PANEL,
  'input-background': INSET, 'checkbox-background': INSET, 'dropdown-background': PANEL, 'button-secondaryBackground': PANEL,
  'input-border': EDGE, 'dropdown-border': EDGE, 'panel-border': EDGE, 'sideBar-border': EDGE, 'widget-border': EDGE, 'editorGroup-border': EDGE, 'menu-border': EDGE,
  'menu-background': PANEL, 'menu-foreground': TEXT, 'menu-selectionBackground': SELECTED, 'menu-selectionForeground': '#fff', 'menu-separatorBackground': LINE,
  'list-activeSelectionBackground': SELECTED, 'list-inactiveSelectionBackground': SELECTED, 'list-activeSelectionForeground': '#fff', 'list-hoverBackground': '#3d3d3d', 'toolbar-hoverBackground': SELECTED,
  'foreground': TEXT, 'input-foreground': TEXT, 'dropdown-foreground': TEXT, 'button-secondaryForeground': TEXT
};

const MENU_BARS = '.viewer-dropdown-toolbar';
const TOOL_ROWS = '.viewer-destination-strip,.viewer-icon-toolbar,[data-sff-viewer-toolbar],[data-snd-file-toolbar],.sff-archive-bar,.air-source-band,.snd-source-bar,.palette-workshop-top,.route-bar';
const POPUPS = '.viewer-dropdown>div,.viewer-menu-more>div,.ikemaker-toolbar-context-menu,[data-ikm-section-menu]';
const TITLES = '#left1>h3,.sff-inspector-top>h3,.sff-inspector-title,.air-shell-rail-heading,#sndSoundToolsHeader,#codeReferenceTitle,#organizePane>details>summary,#sections details[data-section]>summary';
const LISTS = '#sffOrganizerList,#sffSpriteStrip,#sffStripList,#sprites,#groups,#strip,#entries,#sndSoundListContent,.snd-clip-list,#embeddedPaletteList,#codeOutlineRows,.draft-code-surface,.draft-code-gutter';
const TABS = '[role=tab],.sff-inspector-organizer>button,.inspector-tablist>button';
const TAB_SELECTED = ':is([aria-selected=true],[aria-pressed=true],.active)';

function style() {
  const root = `body.vscode-dark:not(.vscode-high-contrast):is(${SURFACES}):not(:has(.viewer-toolbar-options[data-viewer-colors-chosen]))`;
  // Three ids outrank the pages' own rules and the category tints.
  const win = ':not(#ikm-a):not(#ikm-b):not(#ikm-c)';
  const at = (selector, inner = '') => `${root} :is(${selector})${win}${inner}`;
  const rule = (selector, declarations) => `${selector}{${declarations}}`;
  const flat = `background:transparent!important;border-color:transparent!important`;
  const over = (selector, inner = '') => `${root} :is(${selector})${win}:not(#ikm-d)${inner}`;
  const rules = [
    rule(root + win, Object.entries(VARIABLES).map(([name, value]) => `--vscode-${name}:${value}`).join(';') + `;background:${PANEL}!important;color:${TEXT};scrollbar-color:${LINE} ${TRACK}`),
    rule(at('header,.header,.workspace,.rail,.left,.right,.center,.preview,.workspace-header,.code-pane,.live-preview,.air-lower-region,.sff-entity-bar,.snd-entity-bar,.air-header-recovery,.launch-controls,details,#draftEditor'), `background-color:${PANEL}`),
    // Category tints become plain chrome; the danger tint stays as a warning.
    rule(at('button[data-button-tone]:not([data-button-tone=danger])'), `background:${PANEL}!important;border-color:${EDGE}!important;color:${TEXT}!important`),
    rule(at('button[data-button-tone]:not([data-button-tone=danger]):hover:not(:disabled)'), `background:${SELECTED}!important`),
    rule(at(MENU_BARS), `background:${MENU}!important;--vscode-descriptionForeground:#ccc`),
    rule(at(TOOL_ROWS), `background:${TOOLS}!important;--vscode-descriptionForeground:#ccc`),
    rule(over(`${MENU_BARS},${TOOL_ROWS}`, ' :is(button,summary,.air-entity-tab-item)'), flat),
    rule(over(`${MENU_BARS},${TOOL_ROWS}`, ' :is(button,summary):hover:not(:disabled)'), `background:${SELECTED}!important;border-color:${EDGE}!important`),
    rule(over(`${MENU_BARS},${TOOL_ROWS}`, ' button:is([aria-pressed=true],[aria-current],.active)'), `background:${SELECTED}!important;border-color:${EDGE}!important`),
    rule(at(TITLES), `background:${TITLE}!important;color:#fff;--vscode-descriptionForeground:#ccc`),
    rule(at(LISTS), `background-color:${INSET}!important`),
    // The project tree is inset, including nested expanded groups. Keep actual file rows quiet.
    rule(over('#sffProjectTree,#sffProjectTree details'), `background-color:${INSET}!important`),
    rule(over('#sffProjectTree button'), `background:transparent!important;border-color:transparent!important`),
    rule(over('#sffProjectTree button', ':hover:not([aria-disabled=true])'), `background:${SELECTED}!important`),
    rule(over('#sffProjectTree button', '[aria-current]'), `background:${SELECTED}!important`),
    rule(over('#sffProjectTree button', '[aria-disabled=true]'), 'color:#aaa!important;opacity:1!important'),
    rule(over('#codeOutline[data-project-style] #codeFiles,#codeOutline[data-project-style] #codeFiles details'), `background-color:${INSET}!important`),
    rule(over('#codeOutline[data-project-style] #codeFiles button'), `background:transparent!important;border-color:transparent!important`),
    rule(over('#codeOutline[data-project-style] #codeFiles button', ':hover:not([aria-disabled=true])'), `background:${SELECTED}!important`),
    rule(over('#codeOutline[data-project-style] #codeFiles button', '[aria-current]'), `background:${SELECTED}!important`),
    rule(over('#codeOutline[data-project-style] #codeFiles button', '[aria-disabled=true]'), 'color:#aaa!important;opacity:1!important'),
    rule(over('#sffStripList>button,#strip>button,#entries>button,.snd-clip-list>button,#embeddedPaletteList>button,#codeOutlineRows>button,#sndSoundListContent>button'), `background:transparent!important;border-color:${EDGE}!important`),
    rule(over('#sffStripList>button,#strip>button,#entries>button,.snd-clip-list>button,#embeddedPaletteList>button', ':is([aria-selected=true],[aria-current=true],.selected,.active)'), `background:${SELECTED}!important`),
    rule(over(TABS), `background:${TAB_OFF}!important;border-color:${EDGE}!important;color:${TEXT}!important`),
    rule(over(TABS, TAB_SELECTED), `background:${TAB_ON}!important;color:#fff!important`),
    rule(over('#sffProjectTabs>button'), `background:${TAB_OFF}!important;border-color:${EDGE}!important;color:${TEXT}!important`),
    rule(over('#sffProjectTabs>button', TAB_SELECTED), `background:${TAB_ON}!important;color:#fff!important`),
    rule(over('#codeOutline[data-project-style] #codeSideTabs>button'), `background:${TAB_OFF}!important;border-color:${EDGE}!important;color:${TEXT}!important`),
    rule(over('#codeOutline[data-project-style] #codeSideTabs>button', TAB_SELECTED), `background:${TAB_ON}!important;color:#fff!important`),
    rule(over(POPUPS), `background:${MENU}!important;border-color:${EDGE}!important;color:${TEXT}`),
    rule(over(POPUPS, ' :is(button,summary,label,details)'), flat),
    rule(over(POPUPS, ' :is(button,summary,label):is(:hover,:focus-visible):not(:disabled)'), `background:${SELECTED}!important`),
    rule(over('[data-ikm-section-menu]>button', '[aria-checked=true]'), `background:${SELECTED}!important`),
    rule(at('hr'), `border-color:${LINE}`),
    rule(at('[role=separator][aria-orientation=horizontal]'), `background:linear-gradient(transparent calc(50% - .5px),${LINE} 0 calc(50% + .5px),transparent 0) ${PANEL}!important`),
    rule(at('[role=separator][aria-orientation=vertical]'), `background:linear-gradient(90deg,transparent calc(50% - .5px),${LINE} 0 calc(50% + .5px),transparent 0) ${PANEL}!important`),
    rule(at('.snd-wave-ruler'), `background-color:${TRACK}!important;color:#fff`),
    // Note fields have no theme styling of their own. The code editor's see-through textarea is not one of them.
    rule(at('textarea:not(#draftEditor textarea,.draft-code-surface textarea)'), `color-scheme:dark;background-color:${INSET}!important;color:${BRIGHT}!important;border-color:${EDGE}!important`),
    rule(at('textarea:not(#draftEditor textarea,.draft-code-surface textarea):read-only'), 'border-style:dashed!important'),
    rule(at('textarea:disabled'), 'opacity:.5'),
    rule(over('textarea[aria-invalid=true]'), 'border-color:var(--vscode-inputValidation-errorBorder,#f48771)!important'),
    // Captions of usable fields, and the palette counts, at full label contrast.
    rule(at('.sff-inspector-field,.snd-quick-grid>label,#embeddedPaletteStatus,.pw-mark-status', ':not(:has(:disabled))'), `color:${BRIGHT}!important`)
  ];
  return `@media (forced-colors:none){${rules.join('')}}`;
}

module.exports = { style, SURFACE_NAMES };
