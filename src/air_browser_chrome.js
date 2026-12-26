'use strict';

const style = `
html:has(>body[data-air-browser-chrome]) { overflow-x: clip; }
body[data-air-browser-chrome] { overflow: visible!important; }
[data-air-browser-chrome]>.air-browser-chrome {
  position: sticky; top: 0; z-index: 8; display: grid; grid-template-columns: minmax(0,1fr);
  gap: 3px; min-height: 0; padding: 4px 6px; overflow: visible;
  color: var(--vscode-foreground);
  background: var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background));
}
[data-air-browser-chrome]>.air-browser-chrome[data-scroll-header] { position: static; }
[data-air-browser-chrome]>.air-browser-recovery:not([hidden]) {
  position: sticky; top: 0; z-index: 9;
  padding: 5px 6px; border-bottom: 1px solid var(--vscode-panel-border);
  background: var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background));
}
[data-air-browser-chrome]>.air-browser-recovery button { margin-inline-start: 5px; }
.air-browser-heading {
  display: flex; align-items: center; justify-content: space-between; gap: 5px; min-width: 0;
}
.air-browser-heading h1 { margin: 0; min-width: 0; font-size: 13px; font-weight: 600; }
.air-browser-chrome button, .air-browser-section select { min-height: 23px; padding: 1px 5px; font-size: 11px; }
.air-browser-window-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 3px; }
.air-browser-heading #original { flex: 0 0 auto; }
.air-browser-heading #original::before { content: none!important; }
.air-browser-heading #original [data-ikm-action-label] { display: inline!important; }
.air-browser-navigation {
  display: flex; flex-wrap: wrap; align-items: flex-start; gap: 3px 6px; min-width: 0;
}
.air-browser-navigation>[role="tablist"] { flex: 1 1 0; padding: 0; gap: 3px; border: 0; }
.air-browser-section { display: none; }
.air-browser-options { min-width: 0; }
.air-browser-options>summary {
  cursor: pointer; border: 1px solid var(--vscode-input-border,var(--vscode-panel-border));
  padding: 3px 5px; font-size: 11px; white-space: nowrap;
}
.air-browser-options[open] { flex: 1 1 100%; }
.air-browser-option-controls {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding-top: 4px;
  max-height: min(36vh,220px); overflow: auto;
}
.air-browser-option-controls>* { min-width: 0; max-width: 100%; }
.air-browser-header-pin { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; }
.air-browser-header-pin input { margin: 0; }
.air-browser-chrome>.air-file-picker { display: flex; align-items: center; gap: 4px; font-size: 11px; }
.air-browser-chrome>.air-file-picker select { flex: 1 1 auto; min-width: 0; }
.air-browser-chrome :is(#browserAirFileStatus,#browserOwnerStatus):empty,
.air-browser-chrome #browserHistoryStatus[data-idle] { display: none; }
.air-browser-chrome :is(#browserAirFileStatus,#browserOwnerStatus,#browserHistoryStatus) { font-size: 11px; }
[data-air-browser-chrome] .air-sprite-tools {
  display: grid; gap: 4px; min-width: 0; padding: 5px 6px 4px;
  border-bottom: 1px solid var(--vscode-panel-border); font-size: 11px;
}
.air-sprite-fields, .air-sprite-more-fields {
  display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 4px 6px;
}
.air-sprite-fields label, .air-sprite-more-fields label { display: grid; gap: 2px; min-width: 0; }
.air-sprite-fields :is(input,select), .air-sprite-more-fields :is(input:not([type=checkbox]),select) {
  width: 100%; min-width: 0; min-height: 23px; box-sizing: border-box; font-size: 11px;
}
.air-sprite-tools label:has(input[type=checkbox]) {
  display: flex; align-items: center; gap: 4px;
}
.air-sprite-tools label input[type=checkbox] { margin: 0; }
.air-sprite-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 3px; }
.air-sprite-actions button { min-height: 23px; padding: 1px 5px; font-size: 11px; }
html[data-ikm-action-labels="icons"] .air-sprite-actions button {
  min-width: 25px; font-size: 0; vertical-align: middle;
}
html[data-ikm-action-labels="icons"] .air-sprite-actions button::before {
  content: attr(data-air-sprite-icon) / ""; font-size: 13px;
}
.air-sprite-tools details { min-width: 0; }
.air-sprite-tools summary {
  cursor: pointer; width: fit-content; max-width: 100%; padding: 2px 0;
  color: var(--vscode-foreground); overflow-wrap: anywhere;
}
.air-sprite-tools summary span { color: var(--vscode-descriptionForeground); }
.air-sprite-more-fields { padding-top: 3px; }
.air-sprite-guide { margin: 5px 0 0; color: var(--vscode-descriptionForeground); }
.air-sprite-tools #spriteStatus { color: var(--vscode-descriptionForeground); }
.air-action-tools {
  display: grid; gap: 4px; padding: 5px 6px;
  border-bottom: 1px solid var(--vscode-panel-border); font-size: 11px;
}
.air-action-tools .air-action-rows, .air-action-tools .air-action-view {
  display: flex; flex-wrap: wrap; align-items: center; gap: 3px 6px;
}
.air-action-tools .air-action-view, .air-action-tools .manage {
  padding: 0; border: 0; gap: 3px;
}
.air-action-tools :is(button,select,input:not([type=checkbox])) {
  box-sizing: border-box; min-height: 23px; padding: 1px 5px; font-size: 11px;
}
.air-action-tools select { width: 100%; min-width: 0; }
.air-action-tools details { max-width: 100%; }
.air-action-tools details[open] { flex-basis: 100%; }
.air-action-tools summary {
  cursor: pointer; padding: 2px 0; width: fit-content; max-width: 100%;
  overflow-wrap: anywhere;
}
.air-action-tools summary span { color: var(--vscode-descriptionForeground); }
.air-action-criteria {
  display: grid; gap: 4px; grid-template-columns: repeat(auto-fit,minmax(min(100%,175px),1fr));
  align-items: center; padding-top: 3px;
}
.air-action-tools details>.manage { padding-top: 3px; }
.air-action-tools .air-organizer-quick {
  display: flex; flex-wrap: wrap; gap: 4px 6px; align-items: center;
}
.air-organizer-quick .filter-field { flex: 1 1 135px; width: auto; }
.air-organizer-quick #openOrganizerAction { max-width: 100%; }
.air-organizer-actions #list.mode-list .action { padding-block: 3px; }
.air-action-tools #selectionStatus { flex: none; min-width: 0; }
@media (max-width: 650px) {
  .air-browser-navigation>[role="tablist"] { display: none; }
  .air-browser-section {
    display: flex; flex: 1 1 120px; align-items: center; gap: 4px; min-width: 0; font-size: 11px;
  }
  .air-browser-section select { flex: 1 1 auto; width: 0; min-width: 0; }
}
`;

function mountActionTools(doc) {
  const tools = doc.getElementById('actionControls');
  const quick = doc.getElementById('filter')?.closest('label');
  const category = doc.getElementById('actionCategory');
  const named = doc.getElementById('actionNamed');
  const sort = doc.getElementById('sort');
  const marked = doc.getElementById('showMarked');
  const status = doc.getElementById('selectionStatus');
  const manage = tools?.querySelector(':scope>.manage');
  const animate = tools?.querySelector('#animateThumbnails')?.closest('label');
  const view = animate?.closest('.tabs');
  const oldFilters = quick?.parentElement;
  const openAction = doc.getElementById('openOrganizerAction');
  if (!quick || !category || !named || !sort || !marked || !status || !manage || !animate) return null;

  const filters = doc.createElement('details');
  const filterSummary = doc.createElement('summary');
  filterSummary.id = 'airActionFiltersSummary';
  const active = doc.createElement('span');
  filterSummary.append('Filters & order', active);
  const criteria = doc.createElement('div');
  criteria.className = 'air-action-criteria';
  const sortLabel = doc.createElement('label');
  sortLabel.className = 'filter-field';
  sortLabel.append('Order', sort);
  criteria.append(category.closest('label'), named.closest('label'), sortLabel, marked, animate);
  filters.append(filterSummary, criteria);

  const actions = doc.createElement('details');
  const actionSummary = doc.createElement('summary');
  actionSummary.id = 'airActionToolsSummary';
  actionSummary.textContent = 'Action tools';
  actions.append(actionSummary, manage);
  const rows = doc.createElement('div');
  rows.className = 'air-action-rows';
  view.classList.add('air-action-view');
  let actionView;
  if (openAction) {
    actionView = doc.createElement('details');
    const summary = doc.createElement('summary');
    summary.id = 'airActionViewSummary';
    summary.textContent = 'Action view';
    actionView.append(summary, view);
    const primary = doc.createElement('div');
    primary.className = 'air-organizer-quick';
    primary.append(quick, openAction);
    tools.append(primary);
    tools.parentElement.classList.add('air-organizer-actions');
  } else {
    tools.append(quick);
  }
  rows.append(actionView || view, filters, actions);
  tools.classList.add('air-action-tools');
  tools.append(rows, status);
  oldFilters.remove();

  function syncCriteria() {
    const labels = [];
    if (category.value !== 'all') labels.push('Category: ' + category.value);
    if (named.value !== 'all') labels.push('Comment: ' + named.value);
    if (marked.getAttribute('aria-pressed') === 'true') labels.push('Marked only');
    if (sort.value !== 'number') labels.push(sort.selectedOptions[0].textContent);
    active.textContent = labels.length ? ' · ' + labels.join(' · ') : '';
  }
  for (const select of [category, named, sort]) select.addEventListener('change', syncCriteria);
  new doc.defaultView.MutationObserver(syncCriteria).observe(marked, { attributes: true, attributeFilter: ['aria-pressed'] });
  syncCriteria();
  return { exposeFocus(node) {
    if (actionView && view.contains(node)) actionView.open = true;
    if (criteria.contains(node)) filters.open = true;
    if (manage.contains(node)) actions.open = true;
  } };
}

function mountSpriteTools(doc) {
  const explorer = doc.getElementById('spriteExplorer');
  const list = doc.getElementById('spriteList');
  const status = doc.getElementById('spriteStatus');
  const purpose = explorer?.querySelector(':scope>.purpose');
  const guide = purpose?.querySelector('span');
  const filterPanel = explorer?.querySelector(':scope>.sprite-filters');
  const group = doc.getElementById('spriteGroup');
  const query = doc.getElementById('spriteFilter');
  const groupFilter = doc.getElementById('spriteGroupFilter');
  const review = doc.getElementById('spriteReviewFilter');
  const fields = [group, query, groupFilter, review, ...['spriteView', 'spriteShowThumbs', 'spriteThumbSize']
    .map(id => doc.getElementById(id))].map(control => control?.closest('label'));
  const commands = [['spriteCreate', '✦'], ['spriteAppend', '+'], ['spriteSelectGroup', '▦'], ['spriteClear', '×']]
    .map(([id, icon]) => [doc.getElementById(id), icon]);
  if (!list || !status || !guide || !filterPanel || fields.some(label => !label) || commands.some(([button]) => !button)) return null;

  const oldActions = [...explorer.querySelectorAll(':scope>.manage')];
  const tools = doc.createElement('div');
  tools.className = 'air-sprite-tools';
  const primary = doc.createElement('div');
  primary.className = 'air-sprite-fields';
  query.title = query.placeholder;
  query.placeholder = 'Group,index or name';
  primary.append(...fields.slice(0, 2));
  const actions = doc.createElement('div');
  actions.className = 'air-sprite-actions';
  actions.setAttribute('role', 'group');
  actions.setAttribute('aria-label', 'Sprite actions');
  for (const [button, icon] of commands) {
    button.dataset.airSpriteIcon = icon;
    actions.append(button);
  }

  const more = doc.createElement('details');
  more.id = 'airSpriteOptions';
  const summary = doc.createElement('summary');
  summary.id = 'airSpriteOptionsSummary';
  const active = doc.createElement('span');
  summary.append('Filters & view', active);
  const additional = doc.createElement('div');
  additional.className = 'air-sprite-more-fields';
  additional.append(...fields.slice(2));
  guide.classList.add('air-sprite-guide');
  more.append(summary, additional, guide);
  tools.append(primary, actions, more, status);
  list.before(tools);
  for (const old of [purpose, filterPanel, ...oldActions]) old.remove();

  function syncActiveFilters() {
    const labels = [];
    if (groupFilter.value.trim()) labels.push('Group filter: ' + groupFilter.value.trim());
    if (review.value !== 'all') labels.push('Review: ' + review.selectedOptions[0].textContent);
    active.textContent = labels.length ? ' · ' + labels.join(' · ') : '';
  }
  groupFilter.addEventListener('input', syncActiveFilters);
  review.addEventListener('change', syncActiveFilters);
  syncActiveFilters();
  return { exposeFocus(node) { if (additional.contains(node)) more.open = true; } };
}

function client(doc, readPrimary, headerPinned, saveHeaderPin, mountSpriteTools, mountActionTools) {
  const header = doc.querySelector('header.bar');
  const tablist = doc.querySelector('[role="tablist"][aria-label="AIR browser view"]');
  const returnOwner = doc.getElementById('original'), windowMode = doc.getElementById('windowMode');
  if (!header || !tablist || !returnOwner || !windowMode) return null;

  const heading = doc.createElement('div');
  heading.className = 'air-browser-heading';
  const title = doc.createElement('h1');
  title.textContent = 'AIR Browser';
  header.querySelector(':scope>strong')?.remove();
  const returnLabel = returnOwner.querySelector('[data-ikm-action-label]');
  if (returnLabel) returnLabel.textContent = 'Return to owner';
  returnOwner.setAttribute('aria-label', 'Return to owner');
  const windowActions = doc.createElement('div');
  windowActions.className = 'air-browser-window-actions';
  windowActions.append(windowMode, returnOwner);
  heading.append(title, windowActions);

  const section = doc.createElement('label');
  section.className = 'air-browser-section';
  section.append('Section');
  const picker = doc.createElement('select');
  picker.id = 'airBrowserSectionSelect';
  const choices = new Map();
  for (const tab of tablist.querySelectorAll('button[data-primary]')) {
    const option = doc.createElement('option');
    option.value = tab.dataset.primary;
    option.textContent = tab.textContent.trim();
    picker.append(option);
    choices.set(option.value, tab);
  }
  section.append(picker);

  const options = doc.createElement('details');
  options.className = 'air-browser-options';
  const summary = doc.createElement('summary');
  summary.textContent = 'Browser options';
  const controls = doc.createElement('div');
  controls.className = 'air-browser-option-controls';
  const pinnedIds = new Set(['browserAirFileLabel', 'browserAirFileStatus', 'browserOwnerStatus', 'browserHistoryStatus']);
  const pinned = [...header.children].filter(node => pinnedIds.has(node.id));
  const pinLabel = doc.createElement('label');
  pinLabel.className = 'air-browser-header-pin';
  const pin = doc.createElement('input');
  pin.id = 'airBrowserPinHeader';
  pin.type = 'checkbox';
  pin.checked = headerPinned;
  pinLabel.append(pin, 'Keep header visible while scrolling');
  controls.append(pinLabel, ...[...header.children].filter(node => !pinnedIds.has(node.id)));
  options.append(summary, controls);
  const navigation = doc.createElement('div');
  navigation.className = 'air-browser-navigation';
  navigation.append(tablist, section, options);
  header.replaceChildren(heading, navigation, ...pinned);

  const historyStatus = doc.getElementById('browserHistoryStatus');
  if (historyStatus) {
    historyStatus.dataset.idle = '';
    new doc.defaultView.MutationObserver(() => { delete historyStatus.dataset.idle; })
      .observe(historyStatus, { childList: true, characterData: true, subtree: true });
  }
  doc.body.dataset.airBrowserChrome = '';
  header.classList.add('air-browser-chrome');
  const spriteTools = mountSpriteTools(doc);
  const actionTools = mountActionTools(doc);
  header.toggleAttribute('data-scroll-header', !headerPinned);
  pin.addEventListener('change', () => {
    if (header.inert) {
      pin.checked = !header.hasAttribute('data-scroll-header');
      return;
    }
    header.toggleAttribute('data-scroll-header', !pin.checked);
    if (!pin.checked && doc.activeElement === pin && pin.getBoundingClientRect().top < 0) {
      header.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    saveHeaderPin(pin.checked);
  });

  function sync() {
    const primary = readPrimary();
    picker.value = primary;
    title.textContent = primary === 'sprites' ? 'Sprite explorer' : 'AIR Browser';
  }
  const view = doc.defaultView, narrow = view.matchMedia('(max-width: 650px)');
  picker.addEventListener('change', () => {
    if (!header.inert) choices.get(picker.value)?.click();
    sync();
  });
  const focusAt = node => node === picker && !narrow.matches ? choices.get(readPrimary()) :
    tablist.contains(node) && narrow.matches ? picker : node;
  let focusedSectionControl = null;
  const isSectionControl = node => node === picker || tablist.contains(node);
  doc.addEventListener('focusin', ({ target }) => {
    if (target === doc.body || target === doc.documentElement) return;
    focusedSectionControl = isSectionControl(target) ? target : null;
  });
  doc.addEventListener('pointerdown', ({ target }) => {
    if (!section.contains(target) && !tablist.contains(target)) focusedSectionControl = null;
  }, true);
  narrow.addEventListener('change', () => {
    if (!doc.hasFocus()) return;
    const active = doc.activeElement;
    // A hidden tab or select may already have lost focus when the query changes.
    const previous = isSectionControl(active) ? active : active === doc.body ? focusedSectionControl : null;
    const target = previous && focusAt(previous);
    if (target && target !== active) target.focus({ preventScroll: true });
  });
  sync();
  return {
    sync,
    exposeFocus(node) {
      if (controls.contains(node)) options.open = true;
      spriteTools?.exposeFocus(node);
      actionTools?.exposeFocus(node);
      return focusAt(node);
    }
  };
}

function install(page) {
  return page.replace('</style>', style + '</style>').replace('</body>', `<script>
  const airBrowserChrome = (${client.toString()})(document, () => primaryView, browserHeaderPinned, pinned => {
    browserHeaderPinned = pinned;
    persist();
  }, (${mountSpriteTools.toString()}), (${mountActionTools.toString()}));
  if (airBrowserChrome) {
    const reportSection = (${require('./air_section_relay').browserScript.toString()})(document, vscode);
    const renderBeforeChrome = renderPrimary;
    renderPrimary = (...args) => {
      const result = renderBeforeChrome(...args);
      airBrowserChrome.sync();
      reportSection();
      return result;
    };
    exposeBrowserChromeFocus = airBrowserChrome.exposeFocus;
  }
  </script></body>`);
}

module.exports = { install };

