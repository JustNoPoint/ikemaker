'use strict';

// One presentation for every shared dropdown: familiar order, grouped arrow submenus, at most 35 choices per level.
// Existing rows are moved, never copied, so ids, handlers, enabled state, favorites and search stay with them.

const LIMIT = 35;
const CHECK = 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.2L13 4.8" fill="none" stroke="black" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>') + '")';
// These containers handle their own rows' events, so their rows stay inside them.
const FIXED = '[data-sff-transfer-actions],.viewer-action-favorites-bar';
const SEP = '-';
// Per menu: `top` fixes the order of everyday rows ('-' draws a divider); `subs` groups the rest under an arrow.
// Entries are regular expression sources matched against the row's label (without " — Other Viewer").
const LAYOUT = {
  Project: {
    top: ['^New (SFF|AIR|SND|Palette|text file)', '^Open (SFF|AIR|SND|Palette or SFF|file)', '^Save (SFF|AIR|SND|Palette)?( As.*| Copy.*)?$', '^Save$', '^Save As', SEP,
      '^Close this viewer$', '^Close$', '^Close others$', '^Close all$', SEP, '^Run Normal Game$', '^Run Training Mirror$', '^Run Infinite Quick VS Mirror$', '^Restart IKEMEN', SEP, '^Create backup', '^Recovery / History', '^Asset Auto Save'],
    subs: [['New', ['^New ', '^Create ', '^CMD: Create']],
      ['Open', ['^Open ', '— Start$', 'First Playable']],
      ['Save and restore', ['Workspace', 'Preset', '^Save ', 'Restore ']],
      ['Character and project', ['Character', 'Project', 'Game', 'Authoring', 'Workbench', 'Metadata', 'Explods', 'Recommend', 'LuaLS', 'Current Symbol']],
      ['Run options', ['Launch', 'Match', 'Train', 'IKEMEN']]]
  },
  Edit: {
    top: ['Undo .*Viewer Change', 'Redo .*Viewer Change', '^Text / Input Undo', '^Text / Input Redo', SEP, '^Cut$', '^Copy$', '^Paste$', SEP, '^Find$', '^Find / Replace', '^Go to Line', 'Comment / Uncomment', SEP, '^Open / Focus Text Editor', '^Repeat Last'],
    subs: [['Code assistance', ['Comment Assistance', 'Trigger', 'Authored', 'Text Editor Actions', 'Link Selected']], ['Wrap selection', ['^ZSS: Wrap', '^CNS: ']]]
  },
  View: {
    top: ['^Left panel', '^Right panel', '^Action list$', '^Sound list$', '^Palette list$', '^Organizer', '^Centralize origin$', '^Main cross$', '^Secondary cross$', '^Extra cross$', '^Rulers$', '^Guide lines$', '^Guide positions', '^Attack Box$', '^Collision Box$', SEP, '^Back in', '^Forward in', '^Back to Source', '^Used By', '^Related Work', SEP, '^Problems$', '^Advanced Search', '^Output$', '^Debugger$', '^Watch$', SEP, '^Layout…', '^Reset Layout', '^Jump to viewer', '^Settings$', '^Reset toolbar'],
    subs: [['Zoom and pan', ['^Fit ', '^100% zoom', '^Zoom (out|in)$', '^Zoom waveform (out|in)$', '^Zoom sprite preview (out|in)$', '^Center view', '^Pan preview', '^Pan waveform']],
      ['Guides and proof', ['axis', 'grid', 'proof', 'thumbnails', 'onion', 'Transparency']],
      ['Navigate items', ['^Previous ', '^Next ', 'Sort Sound']],
      ['Windows and layout', ['Editor Tabs', 'Window', 'Sidebar', 'Expanded / Compact', 'ayout', 'Grouped files', 'Entity']],
      ['Open related', ['^IKEMaker: Open', '^IKEMEN: Open', '^Open', 'Connected code', 'Visual']]]
  },
  Palettes: {
    top: ['^Add / Insert Selected', '^Remove Selected Palette Sources', '^Replace Palette from ACT', '^Save Color Draft', '^Organize Palette Indexes', '^Apply Palette Preview', '^Assign Palette to Matching', SEP,
      '^Add palette from selected', '^Delete selected palette', '^Reset Color Draft', '^Use Selected Sprite Palette', '^Switch Palette Grid', '^Exchange position of selected colors', '^Set selected colors', SEP, '^Palette Workspace', '^PalFX Editor'],
    subs: [['New and import', ['Template', 'Import', 'Create, Edit', 'Finish Reviewed', 'Character Palette Folder']],
      ['Export', ['^Export', 'Reversed']],
      ['Compare and protect', ['Compare', 'Master', 'Audit', 'Protect', 'Review Unused']],
      ['Library', ['Library', 'Choose Palette Files', 'Child Variant', 'Linked Alias', 'Staged', 'Shift Later', 'Transform Slots']],
      ['More palette tools', ['Preview Palette', 'Preview Palette for', 'Retained Palette', 'Player Palette', 'Index Organiz']]]
  },
  Sprites: {
    top: ['^New SFF…', '^Open SFF…', '^Save SFF$', '^Save SFF As', SEP, '^Add Sprites…', '^Delete Selected', '^Duplicate Sprite', '^Replace Sprite Image', '^Export sprites', '^Export aligned', '^Export cropped', '^Crop archive',
      '^Delete Group…', '^Rename group', '^Alignment tool', '^Image editor', '^Sort / link', '^Suggest axes', SEP, '^Switch to frame', '^Sprite Lists', SEP, '^Quick Transfer…', '^Transfer…', '^Open connected SFF', '^Sprites / SFF'],
    subs: [['Image', ['^Transform', 'Resize', 'Rotate', 'Split', 'Compression', 'Layer', 'image editor', 'Suggest Sprite Axes', 'Save Aligned', 'Crop images', 'Export images', 'Export proof', 'Shader']],
      ['Select', ['^Select Sprites', 'Move Marked', 'Naming']],
      ['SprMaker2 manifests', ['SprMaker2 Manifest', 'SprMaker2 Build', 'Build Profile']],
      ['Advanced', ['Advanced', 'Two-SFF', 'Quick Add', 'SFF Browser', 'Artist Intake', 'Refresh Group Log']],
      ['Project files', ['IKEMaker:', 'Focused SFF', '^SFF:']]]
  },
  Animations: {
    top: ['^New AIR', '^Open AIR', '^Save AIR$', '^Save AIR As', SEP, '^New action', '^Delete selected actions', '^Duplicate action', '^Play$', '^Stop$', '^Add frame', '^Delete frame', SEP, '^Open connected AIR', '^View uses'],
    subs: [['Frames', ['frame draft', 'reviewed frame', 'Duplicate frame', 'Move frame', 'Move Marked', 'Mark ', 'Action Marks', 'Batch edit', 'Alignment', 'onion']],
      ['Apply to all next frames', ['following frames']],
      ['Contact boxes', ['box', 'Clsn', 'collision', 'Dummy']],
      ['Source and code', ['code', 'AIR Text', 'source', 'Source', 'Optimize', 'references', 'Actions Browser', 'Animation Reference']],
      ['Import and export', ['Import', 'Export', 'GIF', 'Create / append']],
      ['Browse and transfer', ['Transfer', 'Lists', 'Browser', 'Shader', 'Action Log', 'Animation']]]
  },
  Sounds: {
    top: ['^Open connected SND', '^Play Once', '^Play with Loop', '^Pause$', '^Stop$', SEP, '^Process Audio', '^Open Audio Editor', '^Renumber index', '^Name sound index', SEP, '^Transfer Sounds', '^Quick Transfer'],
    subs: [['Transfer', ['Transfer']],
      ['Mark and export', ['Mark', 'Export']],
      ['Build plan', ['Build', 'Manifest', 'SndMaker', 'Replace Selected', 'WAV Batch', 'Voice']],
      ['Profiles and FX', ['Profile', 'CommonFX', 'DEF', 'Split-Archive', 'PlaySnd', 'Bridge', 'Event', 'References']],
      ['Browse', ['Sound', 'SND', 'Audio', 'Archive']]]
  },
  Review: { top: [], subs: [['Sprite and palette checks', ['Sprite', 'Axis', 'axis', 'Layer', 'Interaction', 'Group Log', 'Requirements']], ['Scale review', ['Scale']], ['Project and tests', ['Project', 'Production', 'Test', 'Team', 'DEF', 'Retry', 'Workspace']]] },
  Build: { top: [], subs: [['New', ['^New ']], ['Open', ['^Open ']], ['Release', ['Release', 'Defaults', 'Toolchain', 'Install', 'Restore']]] },
  Tools: {
    top: ['^Font Lab', '^Shader Maker', '^Command & Movelist', '^Code Structure…', '^Visual DEF', '^Controller Browser', '^Throw Creator', '^Universal HitDef', '^Palette Workshop', SEP, '^Save SFF', '^Make Backup', '^Toggle Auto Save', '^IKEMaker Settings'],
    subs: [['Editors', ['Move Lab', 'Helper Lab', 'Explod', 'Position & Camera', 'Trajectory', 'CNS-to-ZSS', 'Video', 'Convert']],
      ['Browse code and data', ['Browse', 'Map', 'Project Data', 'Project Code', 'Symbols', 'linked code', 'ZSS Controllers', 'Triggers', 'Trigger Numbers', 'Variables']],
      ['IKeMeter and IkeMiner', ['IKeMeter', 'IkeMiner', 'Scenario', 'Conditions', 'Explain']],
      ['Run and launch', ['Launch', 'Training', 'Quick VS', 'Controls', 'Launcher']],
      ['Reference and compare', ['Pinned', 'Compare', 'Recipe', 'Favorites', 'Example', 'Capabilities', 'Compatibility', 'Engine', 'Feature', 'Lua']],
      ['Sound and box tools', ['Clsn', 'Collision', 'geometry', 'associations', 'marked', 'contract', 'manifest', 'SND', 'axis', 'Crop', 'unresolved']],
      ['Workspace', ['Workbench', 'Focus', 'Home', 'Suite', 'Viewer', 'Text Editor', 'Related', 'Action', 'Asset', 'Character', 'Coding', 'Numbering', 'Handoff', 'Authoring', 'States', 'Structure', 'Connected', 'Switch', 'Search', '^New$', '^Open$']]]
  },
  Help: { top: [], subs: [['Guides', ['Guide', 'Documentation', 'Credits', 'Learning', 'Browse Helpers']], ['Updates', ['Update', 'Check', 'version']]] }
};

function style() {
  const menu = '.viewer-dropdown:not(#ikm-a):not(#ikm-b)>div';
  const box = menu + ',' + menu + ' .viewer-menu-more>div';
  const row = menu + ' :is(button,.viewer-menu-more>summary,label)';
  return [
    ':root{--ikm-menu-base:#444;--ikm-menu-bg:linear-gradient(#333,#555);--ikm-menu-fg:#eee;--ikm-menu-line:#868686;--ikm-menu-hover:#ffffff24;--ikm-menu-muted:#a0a0a0}',
    'body.vscode-light{--ikm-menu-base:#eee;--ikm-menu-bg:linear-gradient(#fbfbfb,#e4e4e4);--ikm-menu-fg:#1f1f1f;--ikm-menu-line:#868686;--ikm-menu-hover:#0000001a;--ikm-menu-muted:#6e6e6e}',
    'body.vscode-high-contrast{--ikm-menu-base:Canvas;--ikm-menu-bg:none;--ikm-menu-fg:var(--vscode-menu-foreground,CanvasText);--ikm-menu-line:var(--vscode-contrastBorder,CanvasText);--ikm-menu-hover:transparent;--ikm-menu-muted:var(--vscode-disabledForeground,GrayText)}',
    box + '{box-sizing:border-box!important;display:flex!important;flex-direction:column!important;flex-wrap:nowrap!important;align-items:stretch!important;gap:0!important;padding:2px 0!important;background-color:var(--ikm-menu-base)!important;background-image:var(--ikm-menu-bg)!important;opacity:1!important;color:var(--ikm-menu-fg)!important;border:1px solid var(--ikm-menu-line)!important;border-radius:0!important;font:12px/20px "Segoe UI",var(--vscode-font-family,sans-serif)!important;width:max-content!important;min-width:min(220px,calc(100vw - 16px))!important;max-width:min(440px,calc(100vw - 16px))!important}',
    '.viewer-dropdown:not(#ikm-a):not(#ikm-b):not([open])>div{display:none!important}',
    menu + '{overflow-y:auto!important;overflow-x:hidden!important}',
    row + '{box-sizing:border-box!important;display:flex!important;flex:0 0 auto!important;align-items:center!important;gap:8px;position:relative;width:100%!important;max-width:none!important;min-width:0!important;height:auto!important;min-height:20px!important;max-height:none!important;margin:0!important;padding:0 12px 0 46px!important;border:0!important;border-radius:0!important;background:transparent!important;color:inherit!important;font:inherit!important;line-height:20px!important;text-align:left!important;white-space:normal!important;cursor:pointer}',
    menu + ' :is(button,.viewer-menu-more>summary):is(:hover,:focus-visible){background:var(--ikm-menu-hover)!important}',
    menu + ' :is(button,.viewer-menu-more>summary):focus-visible{outline:1px solid var(--vscode-focusBorder,Highlight)!important;outline-offset:-1px!important}',
    menu + ' button:is([aria-disabled="true"],:disabled){color:var(--ikm-menu-muted)!important;opacity:1!important;cursor:default}',
    menu + ' button[hidden],' + menu + ' [hidden],html:not(.ikm-show-unavailable) ' + menu + ' button.ikm-unsupported{display:none!important}',
    // The gutter holds the icon the toolbar already uses for the same action.
    menu + ' .ikm-menu-icon{position:absolute;left:14px;width:16px;height:16px;display:inline-flex;align-items:center;justify-content:center;overflow:hidden;font-size:13px;line-height:16px;pointer-events:none}',
    menu + ' .ikm-menu-icon svg{display:block!important;width:16px;height:16px}',
    'body[data-viewer-colors="off"] ' + menu + ' .ikm-menu-icon svg{filter:grayscale(1)}',
    '@media(forced-colors:active){' + menu + ' .ikm-menu-icon svg [stroke]:not([stroke="none"]){stroke:CanvasText}' + menu + ' .ikm-menu-icon svg [fill]:not([fill="none"]){fill:Canvas}}',
    menu + ' button[aria-checked="true"]::before{position:absolute;left:30px}',
    menu + ' button[role="menuitemcheckbox"][aria-checked="true"]::before{content:"";width:12px;height:12px;background:currentColor;-webkit-mask:' + CHECK + ' center/contain no-repeat;mask:' + CHECK + ' center/contain no-repeat}',
    menu + ' button[data-ikm-shortcut]::after{content:attr(data-ikm-shortcut);margin-left:auto;padding-left:24px;white-space:nowrap}',
    menu + ' button[data-ikm-action-icon]::before{content:none!important}',
    menu + ' button [data-ikm-action-label]{display:inline!important;position:static!important;width:auto!important;height:auto!important;clip:auto!important;clip-path:none!important;font:inherit!important}',
    menu + ' .viewer-menu-more{margin:0!important;padding:0!important;border:0!important}',
    menu + ' .viewer-menu-more>summary{list-style:none}',
    menu + ' .viewer-menu-more>summary::before{content:none!important}',
    menu + ' .viewer-menu-more>summary::after{content:"▸";margin-left:auto}',
    menu + ' .viewer-menu-more:not([open])>div{display:none!important}',
    menu + ' .viewer-menu-more[open]>div{position:fixed;z-index:10060;overflow-y:auto!important}',
    menu + ' .viewer-menu-more.ikm-inline[open]>div{position:static;width:auto!important;min-width:0!important;max-width:none!important;overflow:visible!important;border-width:1px 0!important}',
    menu + ' .viewer-menu-more.ikm-inline>div :is(button,summary,label){padding-left:56px!important}',
    menu + ' .viewer-menu-count,' + menu + ' .viewer-menu-section,' + menu + ' hr:not(.ikm-menu-line),' + menu + ' .viewer-menu-badge{display:none!important}',
    menu + ' hr.ikm-menu-line{width:auto!important;height:0;flex:0 0 auto;margin:2px 4px 2px 40px!important;border:0!important;border-top:1px solid var(--ikm-menu-line)!important}',
    menu + ' [data-ikm-kept],' + menu + ' [data-ikm-home],' + menu + ' [data-sff-transfer-actions]{display:contents!important}',
    menu + ' label>select{margin-left:auto;font:inherit;max-width:50%}',
    '@media(max-width:700px){' + menu + '{position:fixed!important;left:8px!important;right:auto!important;width:calc(100vw - 16px)!important;max-width:calc(100vw - 16px)!important}}',
    '@media(forced-colors:active){' + box + '{background:Canvas!important;color:CanvasText!important;border-color:CanvasText!important}' + menu + ' button:is([aria-disabled="true"],:disabled){color:GrayText!important}}'
  ].join('');
}

function client(config) {
  'use strict';
  if (globalThis.ikemakerMenuPresentationBound) return;
  if (typeof document === 'undefined' || typeof MutationObserver !== 'function' || !document.documentElement || typeof document.documentElement.closest !== 'function') return;
  globalThis.ikemakerMenuPresentationBound = true;
  if (!document.body) { document.addEventListener('DOMContentLoaded', () => { globalThis.ikemakerMenuPresentationBound = false; client(config); }, { once: true }); return; }
  const doc = document, { LIMIT, SEP, LAYOUT, FIXED, ART } = config;
  const match = sources => { const list = sources.map(source => new RegExp(source)); return text => list.findIndex(re => re.test(text)); };
  const labelOf = node => [...node.childNodes].filter(child => !child.classList?.contains('ikm-menu-icon')).map(child => child.textContent).join('')
    .replace(/\s+/g, ' ').replace(/ — (SFF|AIR|SND|Palette|Text)[^—]*Viewer.*$/i, '').trim();
  const make = (tag, className) => { const node = doc.createElement(tag); if (className) node.className = className; return node; };

  // The choices one level holds, looking through wrappers but not into submenus.
  const choices = box => {
    const found = [];
    const walk = node => { for (const child of node.children) {
      if (child.matches('button,label,details.viewer-menu-more')) { if (!child.hidden) found.push(child); }
      else if (!child.matches('summary,hr,.viewer-menu-section')) walk(child);
    } };
    walk(box);
    return found;
  };
  // A row taken out of a home section keeps that marker, which the toolbar code reads to leave it alone.
  const unit = node => {
    if (node.parentElement?.matches('[data-ikm-kept]')) return node.parentElement;
    if (!node.closest('[data-ikm-home]')) return node;
    const wrap = make('span'); wrap.dataset.ikmKept = 'true'; wrap.dataset.ikmHome = 'kept'; wrap.append(node); return wrap;
  };
  const submenu = (label, rows) => {
    const details = make('details', 'viewer-menu-more'), summary = make('summary'), body = make('div');
    details.dataset.ikmGroup = label;
    summary.setAttribute('role', 'menuitem'); summary.setAttribute('aria-haspopup', 'true'); summary.setAttribute('aria-expanded', 'false'); summary.textContent = label;
    body.setAttribute('role', 'menu'); body.setAttribute('aria-label', label);
    body.append(...rows.map(unit)); details.append(summary, body);
    return details;
  };
  const line = () => make('hr', 'ikm-menu-line');

  const arrange = (box, name) => {
    const rows = choices(box).filter(row => !row.closest(FIXED)), layout = LAYOUT[name] || { top: [], subs: [] };
    const plain = rows.filter(row => !row.matches('details'));
    const nested = rows.filter(row => row.matches('details'));
    const topMatch = match(layout.top.filter(entry => entry !== SEP));
    const sections = [[]];
    for (const entry of layout.top) { if (entry === SEP) sections.push([]); else sections[sections.length - 1].push(entry); }
    const top = [], rest = [];
    for (const row of plain) (topMatch(labelOf(row)) >= 0 ? top : rest).push(row);
    const groups = [];
    let left = rest;
    if (rows.length > LIMIT) {
      for (const [label, sources] of layout.subs) {
        const test = match(sources), take = left.filter(row => test(labelOf(row)) >= 0);
        if (take.length < 2) continue;
        left = left.filter(row => !take.includes(row));
        groups.push([label, take]);
      }
    }
    const out = [], used = new Set();
    for (const section of sections) {
      if (!section.length) continue;
      const test = match(section);
      const found = top.filter(row => !used.has(row) && test(labelOf(row)) >= 0).sort((a, b) => test(labelOf(a)) - test(labelOf(b)));
      if (found.length) { if (out.length) out.push(line()); for (const row of found) { used.add(row); out.push(row); } }
    }
    if (left.length) { if (out.length) out.push(line()); out.push(...left); }
    // Sections that keep their own rows (Transfer, Favorites) sit after the everyday rows.
    const fixed = [...box.children].filter(node => node.matches(FIXED) || node.querySelector(FIXED));
    if (fixed.length) { if (out.length) out.push(line()); out.push(...fixed); }
    const arrows = [...groups.map(([label, take]) => submenu(label, take)), ...nested];
    if (arrows.length) { if (out.length) out.push(line()); out.push(...arrows); }
    box.append(...out.map(node => node.matches('button,label') ? unit(node) : node));
  };
  // Whatever still exceeds the cap moves into numbered groups, so nothing is lost.
  const cap = (box, name) => {
    const fixed = choices(box).filter(row => row.closest(FIXED)).length, all = choices(box).filter(row => !row.closest(FIXED));
    const room = LIMIT - fixed;
    if (all.length <= room) return;
    const parts = Math.ceil((all.length - room) / (LIMIT - 1));
    const extra = all.slice(room - parts);
    for (let at = 0, part = 0; at < extra.length; at += LIMIT, part += 1) box.append(submenu('More ' + name + (parts > 1 ? ' ' + (part + 1) : ''), extra.slice(at, at + LIMIT)));
  };

  // Art comes from the viewers' own drawings; a row with no matching picture stays empty.
  const rules = ART.rules.map(([picture, label, id]) => [picture, label && new RegExp(label), id && new RegExp(id)]);
  const decorate = row => {
    const keys = row.dataset.toolbarShortcut; if (keys && row.dataset.ikmShortcut !== keys) row.dataset.ikmShortcut = keys;
    if (row.querySelector(':scope>.ikm-menu-icon')) return;
    const id = row.dataset.toolbarActionId || row.dataset.toolbarActionAlias || '', label = labelOf(row);
    const rule = rules.find(([, byLabel, byId]) => (byId && byId.test(id)) || (byLabel && byLabel.test(label)));
    if (!rule) return;
    const icon = make('span', 'ikm-menu-icon'); icon.setAttribute('aria-hidden', 'true'); icon.innerHTML = ART.pictures[rule[0]]; row.prepend(icon);
  };

  const grouped = new WeakMap();
  const update = () => {
    for (const dropdown of doc.querySelectorAll('.viewer-dropdown')) {
      const box = dropdown.querySelector(':scope>div'); if (!box) continue;
      const signature = box.querySelectorAll('button:not([hidden]),label:not([hidden])').length;
      if (grouped.get(box) !== signature) {
        grouped.set(box, signature);
        const name = dropdown.dataset.toolbarMenu || (dropdown.querySelector(':scope>summary')?.textContent || '').trim();
        // Start again from the flat list so rows that arrived later take their own place.
        for (const group of [...box.querySelectorAll('details[data-ikm-group]')].reverse()) { group.before(...group.querySelector(':scope>div').children); group.remove(); }
        for (const old of [...box.querySelectorAll('hr.ikm-menu-line')]) old.remove();
        for (const more of box.querySelectorAll('.viewer-menu-more>div')) { arrange(more, name); cap(more, name); }
        arrange(box, name); cap(box, name);
      }
      for (const button of box.querySelectorAll('button')) decorate(button);
    }
  };

  // Submenus fly out beside their row; where neither side has room they open in place.
  const BODY = '.viewer-menu-more>div,.viewer-dropdown>div';
  const close = details => { details.open = false; for (const inner of details.querySelectorAll('details[open]')) inner.open = false; };
  const place = details => {
    const summary = details.querySelector(':scope>summary'), body = details.querySelector(':scope>div');
    details.classList.remove('ikm-inline');
    body.style.left = body.style.top = body.style.maxHeight = '';
    const host = details.closest('.viewer-dropdown').querySelector(':scope>div'), edge = host.getBoundingClientRect();
    if (edge.right > innerWidth - 4 && getComputedStyle(host).position === 'fixed') host.style.left = Math.max(4, innerWidth - 4 - edge.width) + 'px';
    const parent = details.parentElement.closest(BODY).getBoundingClientRect(), row = summary.getBoundingClientRect();
    const width = body.getBoundingClientRect().width;
    const left = parent.right + width <= innerWidth - 4 ? parent.right - 1 : parent.left - width >= 4 ? parent.left - width + 1 : null;
    if (left === null) { details.classList.add('ikm-inline'); return; }
    body.style.left = left + 'px';
    body.style.maxHeight = (innerHeight - 8) + 'px';
    body.style.top = Math.max(4, Math.min(row.top - 3, innerHeight - 4 - body.getBoundingClientRect().height)) + 'px';
  };
  // A long menu takes the room there is below its heading, so it scrolls only when the window is too short.
  const fit = dropdown => { const box = dropdown.querySelector(':scope>div'); if (box && dropdown.open) box.style.setProperty('max-height', Math.max(88, innerHeight - box.getBoundingClientRect().top - 8) + 'px', 'important'); };
  addEventListener('resize', () => { for (const dropdown of doc.querySelectorAll('.viewer-dropdown[open]')) requestAnimationFrame(() => fit(dropdown)); });
  const openSub = details => {
    for (const other of details.parentElement.closest(BODY).querySelectorAll('details.viewer-menu-more[open]')) if (other !== details && !other.contains(details)) close(other);
    details.open = true; place(details);
  };
  let openedByHover = null;
  doc.addEventListener('click', event => {
    const summary = event.target.closest?.('.viewer-dropdown .viewer-menu-more>summary'); if (!summary) return;
    event.preventDefault();
    const details = summary.parentElement;
    if (details.open && event.detail && openedByHover !== details) close(details); else openSub(details);
    openedByHover = null;
  });
  let hover = 0;
  doc.addEventListener('pointerover', event => {
    const target = event.target.closest?.('.viewer-dropdown .viewer-menu-more>summary');
    clearTimeout(hover);
    if (!target || event.pointerType === 'touch') return;
    hover = setTimeout(() => { const details = target.parentElement; if (!details.open && !details.parentElement.closest('.ikm-inline')) { openSub(details); openedByHover = details; } }, 220);
  });
  const rowsOf = body => choices(body).map(node => node.matches('details') ? node.querySelector(':scope>summary') : node.matches('label') ? node.querySelector('input,select') : node)
    .filter(node => node && !node.disabled && node.getClientRects().length > 0);
  // Ahead of the toolbar's own key handling: arrows stay on their level and Escape leaves one level.
  addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const body = event.target.closest?.(BODY); if (!body || !body.closest('.viewer-dropdown')) return;
    const summary = event.target.matches('.viewer-menu-more>summary') ? event.target : null;
    const level = summary ? summary.parentElement.parentElement.closest(BODY) : body;
    const inside = level.matches('.viewer-menu-more>div') ? level.parentElement : null;
    const done = () => { event.preventDefault(); event.stopImmediatePropagation(); };
    if (summary && ['ArrowRight', 'Enter', ' '].includes(event.key)) { done(); openSub(summary.parentElement); rowsOf(summary.parentElement.querySelector(':scope>div'))[0]?.focus(); return; }
    if (inside && (event.key === 'ArrowLeft' || event.key === 'Escape')) { done(); close(inside); inside.querySelector(':scope>summary').focus(); return; }
    if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key) && !event.target.matches('select')) {
      const rows = rowsOf(level), at = rows.indexOf(event.target); if (!rows.length) return;
      done();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : (at + (event.key === 'ArrowUp' ? -1 : 1) + rows.length) % rows.length;
      rows[next].focus(); rows[next].scrollIntoView({ block: 'nearest' });
    }
  }, true);
  doc.addEventListener('toggle', event => {
    const details = event.target;
    if (details.matches?.('.viewer-dropdown')) { for (const inner of details.querySelectorAll('.viewer-menu-more[open]')) close(inner); if (details.open) { update(); requestAnimationFrame(() => fit(details)); } }
    else if (details.matches?.('.viewer-menu-more') && details.open) place(details);
  }, true);

  update();
  let queued = false;
  new MutationObserver(records => {
    if (queued || !records.some(record => record.target.closest?.('.launch-controls'))) return;
    queued = true; requestAnimationFrame(() => { queued = false; update(); });
  }).observe(doc.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] });
}

function clientScript() { return `(${client.toString()})(${JSON.stringify({ LIMIT, SEP, LAYOUT, FIXED, ART: require('./menu_icons').art() }).replace(/<\//g, '<\\/')});`; }

module.exports = { LIMIT, LAYOUT, style, clientScript };
