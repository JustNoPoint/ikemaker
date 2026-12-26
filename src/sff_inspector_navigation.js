'use strict';

function styles() {
  return `
#right1 .sff-inspector-organizer{display:flex;flex-wrap:wrap;align-items:center;gap:3px 5px;padding:4px;min-width:0;border-bottom:1px solid var(--vscode-panel-border)}
#right1 .sff-inspector-organizer button{flex:0 1 auto;min-width:0;max-width:100%;white-space:normal;overflow-wrap:anywhere}
#right1 .sff-inspector-organizer button[aria-pressed=true]{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
#right1 .sff-inspector-navigation{padding:4px;min-width:0}
#right1 .sff-inspector-navigation input:not([type="checkbox"]):not([type="range"]),#right1 .sff-inspector-navigation select{max-width:100%;min-width:0}
#right1 .sff-inspector-navigation #spriteSearch,#right1 .sff-inspector-navigation #groupSearch{width:100%;margin:0 0 4px;box-sizing:border-box}
#right1 #sffInspectorSpriteOrder{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
#right1 #sffInspectorSpriteOrder #organizeMode{flex:1 1 120px;width:auto!important;margin:0!important}
#right1 .sff-inspector-navigation select{padding:2px 4px;border:1px solid var(--vscode-dropdown-border,var(--vscode-input-border));color:var(--vscode-dropdown-foreground,var(--vscode-foreground));background:var(--vscode-dropdown-background,var(--vscode-input-background))}
#right1 .sff-inspector-navigation details{margin:4px 0}
#right1 .sff-inspector-navigation summary{cursor:pointer}
#right1 .sff-inspector-navigation #sprites{height:min(55vh,520px);min-height:100px;overflow:auto}
#right1 .sff-inspector-navigation #sprites .sprite{width:100%;min-width:0;text-align:start}
#right1 .sff-inspector-navigation #sprites .sprite-label{overflow-wrap:anywhere}
#right1 .sff-inspector-navigation #sprites .sprite[data-organizer-highlight]{outline:2px solid var(--vscode-focusBorder);outline-offset:-2px}
#right1 #sffInspectorOpenSprite{max-width:100%;min-width:0;white-space:normal;overflow-wrap:anywhere;margin:0 0 4px}
#right1 .sff-inspector-navigation #groups{min-width:0}
#right1 .sff-inspector-navigation #sffInspectorSelectionNotice:empty{display:none}
`;
}

function mountInspectorNavigation(renderGroups, sprites, canNavigate, renameGroup, activate, openSprite) {
  const get = id => document.getElementById(id);
  const explorer = get('spriteExplorerPanel'), groups = get('inspectorGroupsPanel');
  const organizer = document.createElement('nav');
  organizer.className = 'sff-inspector-organizer';
  organizer.setAttribute('aria-label', 'Archive organizer');
  const routes = [[explorer.id, 'Sprite explorer'], [groups.id, 'Groups'], ['palettePanel', 'Palettes'], ['paletteCatalogPanel', 'Palette Browser']];
  const shortcuts = routes.map(([panel, label]) => {
    const control = document.createElement('button');
    control.type = 'button';
    control.className = 'tool';
    control.textContent = label;
    control.setAttribute('aria-controls', panel);
    control.setAttribute('aria-pressed', 'false');
    control.onclick = () => activate(panel);
    organizer.append(control);
    return [panel, control];
  });
  get('right1').querySelector(':scope > .pane-title').after(organizer);
  const search = get('spriteSearch'), groupSearch = get('groupSearch'), mode = get('organizeMode');
  const rename = document.createElement('button');
  rename.type = 'button';
  rename.className = 'tool';
  rename.textContent = 'Rename group…';
  rename.title = 'Choose the exact archive group to renumber';
  rename.disabled = !sprites.length;
  rename.onclick = renameGroup;
  const shared = [get('clearMarks'), get('showMarkedSprites').parentElement, get('selectionStatus')];
  const groupControls = [groupSearch, get('markVisibleGroups').parentElement, get('groups')];
  const viewTools = [mode, get('viewOrganizationTools')];
  const origins = new Map();
  for (const control of [...shared, ...groupControls, ...viewTools]) {
    const place = document.createComment('Inspector navigation control');
    control.before(place);
    origins.set(control, place);
  }
  const restore = controls => {
    for (const control of controls) origins.get(control).after(control);
  };

  search.placeholder = 'Group, index or name';
  search.setAttribute('aria-label', 'Filter sprites by group, index or name');
  explorer.prepend(search, get('sffInspectorSpriteOrder'));
  const thumbToggle = get('showThumbnails'), thumbTools = thumbToggle.closest('.toolbar');
  get('sffInspectorSpriteOrder').append(thumbToggle.closest('label'));
  const nextFlag = get('nextUnresolved'), explorerNext = document.createElement('button');
  explorerNext.type = 'button';
  explorerNext.className = 'tool';
  explorerNext.dataset.sffInspectorNextFlag = '';
  explorerNext.textContent = 'Next flag';
  explorerNext.setAttribute('aria-label', 'Next flag');
  explorerNext.onclick = () => { if (canNavigate()) nextFlag.click(); };
  const syncNext = () => {
    explorerNext.disabled = nextFlag.disabled;
    explorerNext.title = nextFlag.title;
  };
  new MutationObserver(syncNext).observe(nextFlag, { attributes: true, attributeFilter: ['title', 'disabled'] });
  syncNext();
  thumbTools.append(explorerNext);
  explorer.querySelector('[data-sff-inspector-filters]').append(get('reviewFilter'), thumbTools);
  explorer.append(get('sprites'));
  mode.setAttribute('aria-label', 'Sprite order');
  const optionNames = new Map([...mode.options].map(option => [option, option.textContent]));
  const compactNames = { source: 'Archive order', index: 'By index', name: 'By name',
    custom: 'View order', number: 'Current group by index', category: 'By category' };
  const seen = new Set(), duplicates = new Set();
  for (const sprite of sprites) {
    const id = sprite.group + ',' + sprite.number;
    if (seen.has(id)) duplicates.add(id);
    else seen.add(id);
  }
  let section = '', highlighted = null, visibleRows = new Map();
  const list = get('sprites'), open = document.createElement('button');
  open.type = 'button';
  open.id = 'sffInspectorOpenSprite';
  open.className = 'tool';
  get('sffInspectorSpriteOrder').after(open);

  const textList = () => section === explorer.id && !thumbToggle.checked;
  function markHighlight(index, enabled) {
    if (index === null) return;
    const row = list.querySelector('[data-sprite-physical="'+index+'"]');
    if (!row) return;
    row.toggleAttribute('data-organizer-highlight', enabled);
    if (enabled) row.setAttribute('aria-description', 'Highlighted for opening');
    else row.removeAttribute('aria-description');
  }
  function syncOpen() {
    const sprite = visibleRows.get(highlighted);
    open.hidden = !textList();
    open.disabled = !sprite;
    open.textContent = sprite ? 'Open '+sprite.group+','+sprite.number+' · archive '+sprite.index : 'Open sprite';
  }
  open.onclick = () => {
    const sprite = visibleRows.get(highlighted);
    if (textList() && sprite) openSprite(sprite);
  };
  return {
    textList,
    updateSpriteRows(rows) {
      visibleRows = textList() ? new Map(rows.map(sprite => [sprite.index, sprite])) : new Map();
      if (!visibleRows.has(highlighted)) highlighted = null;
      markHighlight(highlighted, true);
      syncOpen();
    },
    highlightSprite(sprite) {
      if (!textList() || visibleRows.get(sprite.index) !== sprite) return;
      markHighlight(highlighted, false);
      highlighted = sprite.index;
      markHighlight(highlighted, true);
      syncOpen();
    },
    duplicate(id) { return duplicates.has(id); },
    showing(panel) { return section === panel; },
    show(panel) {
      for (const [target, control] of shortcuts) {
        control.classList.toggle('active', panel === target);
        control.setAttribute('aria-pressed', String(panel === target));
      }
      const next = panel === explorer.id || panel === groups.id ? panel : '';
      if (section === next) return;
      section = next;
      get('sffInspectorSelectionNotice').textContent = '';
      restore([...shared, ...groupControls, ...viewTools]);
      for (const [option, label] of optionNames) option.textContent =
        section === explorer.id ? compactNames[option.value] || label : label;
      if (section === explorer.id) {
        get('sffInspectorSpriteOrder').append(mode);
        explorer.querySelector('[data-sff-inspector-filters]').append(viewTools[1], ...shared);
      } else if (section === groups.id) {
        groups.prepend(groupControls[0], rename, groupControls[2]);
        groups.querySelector('[data-sff-inspector-filters]').append(groupControls[1], ...shared);
      }
      renderGroups();
    }
  };
}

module.exports = { styles, mountInspectorNavigation };
