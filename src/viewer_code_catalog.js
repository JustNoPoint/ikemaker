'use strict';

// Controller and trigger catalogs of the Text Editor Viewer's right pane. Entries and inserted text come from the
// same capability-filtered metadata and formatters completion uses; there is no second catalog.
const { completionModels } = require('./language_intelligence');
const { zssControllerName } = require('./sctrl');

const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
const clip = (value, limit) => String(value || '').slice(0, limit);

function controllerName(source, controller) {
  return source.languageId === 'zss' ? zssControllerName(controller.name) : controller.name;
}

function models(source, kind) {
  const controllers = kind === 'controller';
  // Ask completion for everything it offers where each kind begins: a new ZSS line, a CNS "type =", or a condition.
  return completionModels({ text: '', line: 0, languageId: source.languageId, experience: source.experience,
    linePrefix: controllers ? (source.languageId === 'zss' ? '' : 'type = ') : 'if ',
    controllers: controllers ? source.controllers : [], triggers: controllers ? [] : source.triggers });
}

function list(source) {
  const unique = rows => [...new Map(rows.map(row => [row.name.toLowerCase(), row])).values()].sort(byName);
  return {
    controllers: unique(source.controllers.map(entry => ({
      name: controllerName(source, entry), description: clip(entry.description, 1500),
      params: (entry.params || []).slice(0, 256).map(param => ({ name: param.name, value: clip(param.placeholder, 80), required: Boolean(param.required) }))
    }))),
    triggers: unique(source.triggers.map(entry => ({
      name: entry.name, description: clip(entry.description, 1500), signature: clip(entry.signature, 200),
      returns: clip(entry.returnType, 80), kind: entry.kind || 'trigger'
    }))),
    languageId: source.languageId,
    logics: require('./code_structures').list()
  };
}

// The completion rules for where each kind may go. Nothing is ever replaced.
function placement(source, kind) {
  const before = source.lineText.slice(0, source.character), after = source.lineText.slice(source.character);
  if (kind === 'trigger') {
    return /(?:\b(?:if|else\s+if)\s+|\btrigger\w*\s*=|[=:(,]|&&|\|\|)\s*$/i.test(before) ? '' :
      'Put the caret where an expression goes (after if, =, ( or a comma), then insert.';
  }
  if (source.languageId === 'zss') {
    return !before.trim() && !after.trim() ? '' : 'Put the caret on an empty line, then insert the controller.';
  }
  return /^\s*type\s*=\s*$/i.test(before) && !after.trim() ? '' :
    'Put the caret right after "type =" on its own line, then insert the controller.';
}

function insertion(source, kind, name, mode) {
  if (kind === 'logic') {
    const structures = require('./code_structures'), reason = structures.refusal(name, source.languageId, source.lineText, source.character);
    return reason ? { ok: false, reason: reason + ' The draft was not changed.' } : { ok: true, insert: structures.find(name).structure.snippet };
  }
  const label = mode === 'all' ? name + ' (all parameters)' : name;
  const model = models(source, kind).find(item => item.label === label);
  if (!model) return { ok: false, reason: 'That entry is not available for this draft.' };
  const reason = placement(source, kind);
  return reason ? { ok: false, reason: reason + ' The draft was not changed.' } : { ok: true, insert: model.insertText };
}

// The options form writes a whole controller, so in either language it starts on an empty line.
function optionsTarget(source, name) {
  const controller = source.controllers.find(entry => controllerName(source, entry) === name);
  if (!controller) return { ok: false, reason: 'That entry is not available for this draft.' };
  return source.lineText.trim() ? { ok: false, reason: 'Put the caret on an empty line, then insert the controller. The draft was not changed.' } :
    { ok: true, controller };
}

const style = `
#codeAuthoringView {display:flex;flex-direction:column;min-height:0;gap:4px}
#authoringRows {flex:1;min-height:60px;overflow:auto}
#authoringRows button {color:inherit;background:transparent;white-space:normal;overflow-wrap:anywhere}
#authoringRows button:hover {background:var(--vscode-list-hoverBackground)}
#authoringRows button:focus-visible {outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
#authoringExample {max-height:45%;overflow:auto;border-top:1px solid var(--vscode-panel-border);padding:4px;overflow-wrap:anywhere}
#authoringExample pre,#authoringExample p {white-space:pre-wrap;margin:4px 0}
#authoringExample pre {font-family:var(--vscode-editor-font-family);user-select:text}
#authoringStatus {max-height:5em;overflow:auto;overflow-wrap:anywhere}
#codeRefTabs { display:flex; flex-wrap:wrap; border-bottom:1px solid var(--vscode-panel-border);
  background:var(--vscode-sideBarSectionHeader-background,var(--vscode-editorGroupHeader-tabsBackground)); }
#codeRefTabs button { flex:1 1 auto; min-width:0; padding:1px 2px; font:inherit; font-size:12px; background:none; border:0;
  border-bottom:2px solid transparent; color:var(--vscode-sideBarTitle-foreground,var(--vscode-foreground)); }
#codeRefTabs button[aria-selected="true"] { font-weight:600; border-bottom-color:var(--vscode-focusBorder); }
#codeReference [role="tabpanel"][hidden] { display:none!important; }
#codeCatalogView { display:flex; flex-direction:column; gap:3px; flex:1; overflow:hidden; }
#authoringQuery,#codeCatalogQuery { flex:none; width:100%; box-sizing:border-box; font:inherit; color:var(--vscode-input-foreground,var(--vscode-foreground));
  background:var(--vscode-input-background,var(--vscode-editor-background)); border:1px solid var(--vscode-input-border,var(--vscode-panel-border)); }
#codeCatalogList { flex:1 1 90px; min-height:60px; overflow:auto; display:flex; flex-direction:column; }
#codeCatalogList button { flex:none; text-align:start; font:inherit; font-size:12px; line-height:1.3; padding:1px 4px; background:none;
  border-color:transparent; color:var(--vscode-sideBar-foreground,var(--vscode-foreground)); overflow-wrap:anywhere; }
#codeCatalogList .catalog-row {display:flex;flex:none}
#codeCatalogList .catalog-row button[data-name] {flex:1;min-width:0}
#codeCatalogList .catalog-row button[data-star] {width:24px!important;min-width:24px!important;padding:1px!important;text-align:center}
#codeCatalogList button[data-star] svg, #authoringRows button[aria-pressed] svg {vertical-align:middle}
#codeCatalogList button:hover { background:var(--vscode-list-hoverBackground); }
#codeCatalogList button[aria-pressed="true"] { background:var(--vscode-list-activeSelectionBackground,var(--vscode-toolbar-hoverBackground));
  color:var(--vscode-list-activeSelectionForeground,var(--vscode-foreground)); border-color:var(--vscode-focusBorder); }
#codeCatalogList .catalog-group { flex:none; margin:4px 0 1px; padding:0 4px; font-size:11px; font-weight:600; color:var(--vscode-descriptionForeground,var(--vscode-foreground)); }
#codeCatalogDetail { flex:1 1 90px; min-height:0; overflow:auto; font-size:12px; line-height:1.4; border-top:1px solid var(--vscode-panel-border); }
#codeCatalogDetail[hidden] { display:none; }
#codeCatalogDetail h3 { margin:3px 0; font-size:13px; }
#codeCatalogDetail p,#codeCatalogDetail ul { margin:3px 0; }
#codeCatalogDetail ul { padding-inline-start:16px; }
#codeSupportTools { display:flex; gap:3px; flex:none; }
#codeSupportTools[hidden] { display:none; }
#codeSupportTools select { flex:1 1 0; min-width:0; }
#codeCatalogList button[data-record] small { display:block; color:var(--vscode-descriptionForeground,var(--vscode-foreground)); }
#codeCatalogList button[data-record][aria-pressed="true"] small { color:inherit; }
#codeCatalogDetail pre { white-space:pre-wrap; overflow-wrap:anywhere; margin:3px 0; font-family:var(--vscode-editor-font-family); user-select:text; }
#codeCatalogDetail .actions { display:flex; flex-wrap:wrap; gap:3px; }
#codeCatalogStatus { flex:none; margin:0; font-size:12px; color:var(--vscode-descriptionForeground,var(--vscode-foreground)); }
@media(forced-colors:active) { #codeRefTabs button[aria-selected="true"],#codeCatalogList button[aria-pressed="true"] { border-color:Highlight; } }
`;

const markup = '<div id="codeRefTabs" role="tablist" aria-label="Reference view">' +
  ['help:Help', 'controller:Controllers', 'trigger:Triggers', 'logic:Structure &amp; Logic'].map((entry, index) => {
    const [kind, label] = entry.split(':');
    return '<button type="button" role="tab" data-ref="' + kind + '" id="codeRefTab-' + kind + '" aria-controls="' +
      (kind === 'help' ? 'codeHelpView' : 'codeCatalogView') + '" aria-selected="' + !index + '" tabindex="' + (index ? -1 : 0) + '">' + label + '</button>';
  }).join('') + '</div>';

const view = '<div class="code-pane-body" id="codeCatalogView" role="tabpanel" aria-labelledby="codeRefTab-controller" hidden>' +
  '<select id="codeCatalogOrder" aria-label="Catalog view" hidden><option value="all">All entries</option><option value="favorites">Favorites</option><option value="used">Most used</option><option value="support">New &amp; pending support</option></select>' +
  '<select id="codeLogicLanguage" aria-label="Language of the structures" hidden><option value="zss">ZSS structures</option><option value="ikemen-cns">CNS structures</option></select>' +
  '<div id="codeSupportTools" hidden><select id="codeSupportState" aria-label="Support status"></select><select id="codeSupportSort" aria-label="Sort the support log"></select></div>' +
  '<input type="search" id="codeCatalogQuery" aria-label="Search the catalog" placeholder="Search by name">' +
  '<div id="codeCatalogList" role="group" aria-label="Catalog entries"></div>' +
  '<section id="codeCatalogDetail" aria-label="Selected reference" hidden></section>' +
  '<p id="codeCatalogStatus" role="status" aria-live="polite"></p></div>';

function mount(area, api) {
  const get = id => document.getElementById(id);
  const pane = get('codeReference');
  if (!pane || !get('codeCatalogView')) return;
  const tabs = [...pane.querySelectorAll('#codeRefTabs [role="tab"]')];
  const query = get('codeCatalogQuery'), list = get('codeCatalogList'), detail = get('codeCatalogDetail');
  const editor = get('draftEditor');
  const order = get('codeCatalogOrder');
  const modes = {controller:'all',trigger:'all'};
  order.onchange = () => { modes[tab] = order.value; selected[tab] = ''; draw(); if (order.value === 'support') api.ask({ type: 'viewerSupportRequest' }); };
  // New & Pending Support: the Update Center's log for this file's engine build. Its rows are for reading and never insert.
  const log = api.support, tools = get('codeSupportTools'), state = get('codeSupportState'), sort = get('codeSupportSort');
  let records = null, record = '';
  log.fill(state, log.STATES); log.fill(sort, log.SORTS); state.onchange = sort.onchange = () => draw();
  const logging = () => (tab === 'controller' || tab === 'trigger') && api.live() && modes[tab] === 'support';
  function showRecord() {
    const row = records?.find(item => item.id === record);
    detail.replaceChildren(); detail.hidden = !row;
    if (!row) return;
    const title = document.createElement('h3'); title.textContent = row.name;
    detail.append(title, log.detail(row, (action, id) => api.ask({ type: 'viewerSupportAct', action, id })));
  }
  function drawLog() {
    const matching = log.select(records || [], { query: query.value, state: state.value, sort: sort.value });
    if (!matching.some(row => row.id === record)) record = '';
    for (const row of matching) {
      const button = document.createElement('button'), small = document.createElement('small');
      button.type = 'button'; button.dataset.record = row.id; button.tabIndex = -1; button.textContent = row.name;
      button.setAttribute('aria-pressed', String(row.id === record));
      small.textContent = row.kind + ' · ' + row.stateText; button.append(small);
      const choose = () => { record = row.id; for (const item of items()) { const on = item === button; item.setAttribute('aria-pressed', String(on)); item.tabIndex = on ? 0 : -1; } showRecord(); };
      button.addEventListener('focus', choose); button.onclick = choose;
      list.append(button);
    }
    const home = items().find(item => item.dataset.record === record) || items()[0];
    if (home) home.tabIndex = 0;
    summary = !records ? 'Loading…' : matching.length ? matching.length + ' of ' + records.length + ' · For reading only' : records.length ? 'No matching items.' : 'Nothing found yet. Use Check in the Update Center.';
    say(summary); showRecord();
  }
  window.addEventListener('message', ({ data }) => {
    if (data?.type === 'viewerSupportChanged' && logging()) return api.ask({ type: 'viewerSupportRequest' });
    if (data?.type === 'viewerSupportNotice' && logging()) return say(data.text, true);
    if (data?.type !== 'viewerSupportList' || !Array.isArray(data.rows)) return;
    if (JSON.stringify(records) === JSON.stringify(data.rows)) return;
    records = data.rows;
    if (!logging()) return;
    const held = list.contains(document.activeElement) || detail.contains(document.activeElement);
    draw();
    if (held) (items().find(item => item.tabIndex === 0) || query).focus();
  });
  window.addEventListener('message',({data})=>{
    if (data?.type !== 'viewerCatalogStats' || data.generation!==api.generation()) return;
    if (data.reason) return say(data.reason,true);
    const {target,stats} = data;
    const row = catalog?.[target.kind+'s']?.find(r=>r.name.toLowerCase()===target.name.toLowerCase());
    if (!row) return;
    const changed = row.favorite !== stats.favorite;
    Object.assign(row,stats);
    if (tab===target.kind && (changed || order.value==='used')) {
      const focused = document.activeElement?.dataset.star;
      draw();
      if (focused) (items().find(b=>b.dataset.name===focused)?.nextElementSibling || query).focus();
    }
  });
  let tab = 'help', catalog = null, listRequest = null, pending = null, selected = { controller: '', trigger: '', logic: '' };
  // Structure & Logic starts in the language of the open file and can show the other one for reading.
  const language = get('codeLogicLanguage');
  let chosenLanguage = '';
  language.onchange = () => { chosenLanguage = language.value; selected.logic = ''; draw(); };
  const fits = entry => entry.languageId === catalog?.languageId;
  // What an insert attempt reported is only true until the draft changes; the list summary then returns.
  let outcome = false, summary = '';
  const say = (text, result = false) => { outcome = result; get('codeCatalogStatus').textContent = text; };
  const items = () => [...list.querySelectorAll('button[data-name],button[data-record]')];

  function showDetail() {
    detail.textContent = '';
    const entry = catalog?.[tab + 's']?.find(row => row.name === selected[tab]);
    detail.hidden = !entry;
    if (!entry) return;
    const add = (tag, text) => { const node = document.createElement(tag); node.textContent = text; detail.append(node); return node; };
    add('h3', entry.label || entry.name);
    if (tab === 'trigger') add('p', [entry.signature, entry.returns && 'returns ' + entry.returns, entry.kind].filter(Boolean).join(' · '));
    const actions = add('div', '');
    const insert = (label, mode) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.mode = mode;
      button.textContent = label;
      button.disabled = editor.hidden;
      button.onclick = () => request(entry.name, mode);
      actions.append(button);
    };
    if (tab === 'logic') {
      insert('Insert', 'required');
      const button = actions.lastChild;
      if (api.live()) button.onclick = () => insertDirect({ kind: 'logic', name: entry.name }, true);
      button.disabled = editor.hidden || !fits(entry);
      button.title = entry.wrap ? 'Insert at the caret, or around the selected lines' : 'Insert at the caret';
      if (!fits(entry)) add('p', 'For reading only here. Open a ' + (entry.languageId === 'zss' ? 'ZSS' : 'CNS') + ' file to insert it.');
      add('p', entry.description);
      add('pre', entry.example);
      return;
    }
    insert(api.live() ? 'Stage insert…' : 'Insert into draft', 'required');
    if (entry.params?.some(param => !param.required)) insert('Insert with all parameters', 'all');
    if (tab === 'controller') insert('Insert with options…', 'options');
    if (entry.description) add('p', entry.description);
    if (entry.params?.length) {
      const names = add('ul', '');
      for (const param of entry.params) {
        const item = document.createElement('li');
        item.textContent = param.name + (param.required ? ' (required)' : '') + (param.value ? ': ' + param.value : '');
        names.append(item);
      }
    }
  }

  function select(name) {
    selected[tab] = name;
    for (const item of items()) {
      const on = item.dataset.name === name;
      item.setAttribute('aria-pressed', String(on));
      item.tabIndex = on ? 0 : -1;
      for(const action of item.parentElement.querySelectorAll('[data-star],[data-related]')) action.tabIndex=item.tabIndex;
    }
    say('');
    showDetail();
  }

  function draw() {
    list.textContent = '';
    language.hidden = tab !== 'logic';
    if (tab === 'help') return;
    tools.hidden = !logging();
    if (logging()) { order.hidden = false; order.value = 'support'; return drawLog(); }
    const logic = tab === 'logic';
    if (logic) language.value = chosenLanguage || catalog?.languageId || 'zss';
    const rows = (catalog?.[tab + 's'] || []).filter(row => !logic || row.languageId === language.value), wanted = query.value.trim().toLowerCase();
    order.hidden = logic || !api.live();
    order.value = modes[tab] || 'all';
    const mode = api.live() && !logic ? order.value : 'all';
    const matching = rows.filter(row => (!wanted || (logic ? [row.label, row.group, row.description].join(' ') : row.name).toLowerCase().includes(wanted)) &&
      (mode==='favorites' ? row.favorite : mode==='used' ? row.uses>0 : true));
    if (mode==='used') matching.sort((a,b)=>b.uses-a.uses);
    if (!matching.some(row=>row.name===selected[tab])) selected[tab]='';
    let group = '';
    for (const row of matching) {
      if (logic && row.group !== group) { group = row.group; const head = document.createElement('div'); head.className = 'catalog-group'; head.textContent = group; list.append(head); }
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.name = row.name;
      button.textContent = (row.label || row.name) + (mode==='used' ? ' · '+row.uses : '');
      button.tabIndex = -1;
      button.setAttribute('aria-pressed', String(row.name === selected[tab]));
      button.addEventListener('focus', () => select(row.name));
      // Keyboard navigation previews details. Only activation inserts on the live surface.
      if (logic) button.title = fits(row) ? 'Insert ' + row.label + (row.wrap ? ' at the caret or around the selected lines' : ' at the caret') : row.label + ' · for reading only in this file';
      else if (api.live()) {
        button.title = 'Insert ' + row.name + ' at the caret. Right-click or Shift+F10 for insertion style.';
        button.setAttribute('aria-keyshortcuts','Shift+F10');
      }
      // Focus shows the details, which moves the rows. Waiting for the release keeps the pointer on the row it pressed.
      button.onmousedown = event => event.preventDefault();
      button.onclick = event => {
        button.focus();
        select(row.name);
        if (logic && !fits(row)) return;
        if (api.live()) return insertDirect({kind:tab,name:row.name},logic);
        if (!event.detail) detail.querySelector('button')?.focus();
      };
      if (api.live() && !logic) {
        const line = document.createElement('div'), star = document.createElement('button');
        line.className = 'catalog-row';
        star.type = 'button'; star.dataset.star = row.name; star.tabIndex = -1;
        api.paintFavorite(star,!!row.favorite);
        star.title = (row.favorite ? 'Remove from favorites · ' : 'Add to favorites · ') + row.name;
        star.setAttribute('aria-label',star.title);
        star.onclick = () => api.send('liveCatalogFavorite',{draftId:api.draftId(),requestId:api.nextRequest(),kind:tab,name:row.name});
        line.append(button,star);
        if(row.recipes?.length){
          const related=document.createElement('button');
          related.type='button';related.dataset.related=row.name;related.tabIndex=-1;
          related.textContent='Recipes';
          related.title='Show recipes using '+row.name;
          related.setAttribute('aria-label',related.title);
          related.onclick=()=>{
            get('codeRefTab-recipes').click();
            document.dispatchEvent(new CustomEvent('viewerRelatedRecipes',{detail:{name:row.name,ids:row.recipes}}));
          };
          line.append(related);
        }
        list.append(line);
      } else list.append(button);
    }
    const home = items().find(item => item.dataset.name === selected[tab]) || items()[0];
    if (home) { home.tabIndex = 0; if (!logic) for(const action of home.parentElement.querySelectorAll('[data-star],[data-related]')) action.tabIndex=0; }
    summary = catalog ? (matching.length ? matching.length + ' of ' + rows.length : mode==='favorites' ? 'Choose All entries and star an item to add it here.' : mode==='used' ? 'No matching inserts yet.' : 'No matching names.') : '';
    if (logic && catalog && language.value === 'ikemen-cns' && !wanted) summary += ' · CNS has no loops or functions. Choose ZSS for those.';
    if(!logic && catalog?.recipeError)summary+=' · Recipe links unavailable. Open Recipes directly.';
    if (catalog) say(summary);
    showDetail();
  }

  // Asked again each time a catalog is shown, so it always matches the current draft and engine capabilities.
  function load() {
    if (logging()) api.ask({ type: 'viewerSupportRequest' });
    if (tab === 'help' || tab === 'authoring' || tab === 'recipes' || tab === 'personal' || tab === 'usage') return;
    if (!api.ready()) { catalog = null; draw(); say('Open a draft to browse its catalog.'); return; }
    listRequest = { requestId: api.nextRequest(), draftId: api.draftId() };
    if (!logging()) say('Loading…');
    api.send('moveLabDraftCatalog', { ...listRequest });
  }

  function request(name, mode) {
    if (!api.ready()) return say('Open a draft before inserting.', true);
    const selected = () => area.selectionStart !== area.selectionEnd;
    const keep = 'Clear the selection first. Insert never replaces text; the draft was not changed.';
    // Asked before any hand-over to a staged draft, which would collapse the selection.
    if (selected()) return say(keep, true);
    if (pending?.mode === 'options' && !pending.stale) return say('Finish the controller questions first.', true);
    // A catalog insert is a tool change, so live typing hands over to a staged draft first.
    if (api.toStaged(() => request(name, mode))) return;
    if (selected()) return say(keep, true);
    say(summary);
    pending = { requestId: api.nextRequest(), draftId: api.draftId(), value: area.value, offset: area.selectionStart, mode, stale: false };
    api.send('moveLabDraftCatalogInsert', { draftId: pending.draftId, requestId: pending.requestId, kind: tab, name, mode, offset: pending.offset });
  }

  // A pointer click on a catalog tab means "search here". The webview host can hand focus back to the draft right
  // after the click, so hold it for a moment unless the user points or types somewhere first.
  let holdUntil = 0;
  const holding = () => Date.now() < holdUntil && !get('codeCatalogView').hidden;
  area.addEventListener('focus', () => { if (holding()) queueMicrotask(() => { if (holding()) query.focus(); }); });
  for (const type of ['pointerdown', 'keydown']) document.addEventListener(type, () => { holdUntil = 0; }, true);

  function choose(next, focus) {
    tab = next.dataset.ref;
    for (const item of tabs) {
      item.setAttribute('aria-selected', String(item === next));
      item.tabIndex = item === next ? 0 : -1;
    }
    get('codeHelpView').hidden = tab !== 'help';
    const tools = get('codeAuthoringView');
    if (tools) tools.hidden = tab !== 'authoring';
    const recipes = get('codeRecipesView');
    const cookbook = tab === 'recipes' || tab === 'personal';
    if (recipes) {
      recipes.hidden = !cookbook;
      if (cookbook) recipes.setAttribute('aria-labelledby',next.id);
    }
    const usage=get('codeUsageView');
    if(usage) usage.hidden=tab!=='usage';
    get('codeCatalogView').hidden = tab === 'help' || tab === 'authoring' || cookbook || tab==='usage';
    if(tab==='usage'){
      holdUntil=0;
      document.dispatchEvent(new CustomEvent('viewerUsageShow'));
      if(focus) next.focus();
      return;
    }
    if (tab === 'authoring' || cookbook) {
      holdUntil = 0;
      document.dispatchEvent(new CustomEvent(cookbook ? 'viewerRecipesShow' : 'viewerAuthoringShow'));
      if (focus) next.focus();
      return;
    }
    get('codeCatalogView').setAttribute('aria-labelledby', tab === 'help' ? 'codeRefTab-controller' : next.id);
    query.value = '';
    draw();
    load();
    if (focus) next.focus();
  }

  tabs.forEach((button, index) => {
    button.onclick = event => {
      choose(button, false);
      // Keyboard activation (no click count) leaves focus on the tabs.
      if (event.detail && (tab === 'recipes' || tab === 'personal')) get('recipeQuery').focus();
      else if (event.detail && tab === 'usage') get('usageSearch').focus();
      else if (event.detail && tab === 'authoring') get('authoringQuery').focus();
      else if (event.detail && tab !== 'help') { holdUntil = Date.now() + 600; query.focus(); }
    };
    button.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const at = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 :
        (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      choose(tabs[at], true);
    });
  });
  query.addEventListener('input', draw);
  get('codeCatalogView').addEventListener('keydown', event => {
    const at = items().indexOf(event.target), key = event.key;
    if (key === 'Escape') {
      // One step back at a time; from an empty search the pane's own Escape closes it.
      if (event.target === query && !query.value) return;
      event.preventDefault();
      if (event.target === query) { query.value = ''; draw(); }
      else if (detail.contains(event.target)) (items().find(item => item.tabIndex === 0) || query).focus();
      else query.focus();
      return;
    }
    if (event.target === query) {
      if (key === 'ArrowDown' && items().length) { event.preventDefault(); (items().find(item => item.tabIndex === 0) || items()[0]).focus(); }
      return;
    }
    if (at < 0 || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    if (key === 'ArrowUp' && at === 0) return query.focus();
    const all = items();
    all[key === 'Home' ? 0 : key === 'End' ? all.length - 1 : Math.min(all.length - 1, Math.max(0, at + (key === 'ArrowDown' ? 1 : -1)))].focus();
  });

  // A single explicit template uses the same live completion and Undo path as typing.
  let direct = null;
  const report = text => {
    if (tab === 'authoring') get('authoringStatus').textContent = text;
    else say(text,true);
  };
  document.addEventListener('viewerInsertAuthoring', ({detail:key}) => {
    if (tab === 'authoring') insertDirect(key);
  });
  let preferenceRequest;
  function preferences(event) {
    if (!api.live() || !api.ready() || tab === 'logic') return;
    const button = event.target.closest('#authoringRows button[data-kind="controller"], #codeCatalogList button[data-name]');
    if (!button) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat) return;
    const key = button.dataset.key || {kind:tab,name:button.dataset.name};
    preferenceRequest = api.nextRequest();
    api.send('liveAuthoringPreference',{key,requestId:preferenceRequest,draftId:api.draftId(),
      version:api.version(),offset:area.selectionStart});
  }
  pane.addEventListener('contextmenu',event=>{ if (!event.shiftKey) preferences(event); });
  pane.addEventListener('keydown',event=>{
    if (event.key==='ContextMenu' || event.key==='F10' && event.shiftKey) preferences(event);
  });
  window.addEventListener('message',({data})=>{
    if (data?.type !== 'viewerPreferenceResult' || data.generation !== api.generation() ||
        data.requestId !== preferenceRequest || data.draftId !== api.draftId()) return;
    preferenceRequest = null;
    if (!data.ok) report(data.reason);
    else if (data.changed) report('Insertion style saved for this workspace.');
  });
  document.addEventListener('viewerInsertStructure',({detail:key})=>{
    if (tab==='authoring') insertDirect(key,true);
  });
  function insertDirect(key,structure=false) {
    if (!api.ready() || !api.live()) return report('Return to the live editor before inserting.');
    if (!structure && area.selectionStart !== area.selectionEnd) return report('Clear the selection first. No text was replaced.');
    if (direct) return report('Waiting for the previous insertion.');
    const request = {key,requestId:api.nextRequest(),draftId:api.draftId(),version:api.version(),offset:area.selectionStart};
    if (structure) request.end = area.selectionEnd;
    direct = {...request, tab, value:area.value};
    api.send('liveAuthoringSnippet',request);
  }
  window.addEventListener('blur', () => { direct = null; });
  document.addEventListener('viewerCodeNavigate', () => { if (direct) { direct = null; report('File selection changed. Nothing was inserted.'); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) direct = null; });
  window.addEventListener('message', ({data}) => {
    // A staged draft keeps its text; only the list is asked again. Open controller questions are left alone.
    if(data?.type==='viewerAuthoringInvalidated' && data.engineChanged && api.ready() &&
       !(pending?.mode==='options' && !pending.stale) && (tab==='controller'||tab==='trigger'||tab==='logic')){
      listRequest=null;catalog=null;direct=null;
      draw();load();return;
    }
    if (!direct) return;
    if (data?.type === 'viewerAuthoringInvalidated' || data?.type === 'moveLabDraftState') { direct = null; return; }
    if (data?.type !== 'viewerAuthoringResult' || data.generation !== api.generation() ||
        data.requestId !== direct.requestId || data.draftId !== direct.draftId) return;
    const held = direct;
    direct = null;
    if (!data.ok) return report(data.reason);
    if (held.stale || tab !== held.tab || !api.ready() || !api.live() || !document.hasFocus() ||
        held.draftId !== api.draftId() || held.version !== api.version() || area.value !== held.value ||
        area.selectionStart !== held.offset || area.selectionEnd !== (held.end ?? held.offset))
      return report('The editor or caret changed. Nothing was inserted.');
    const range = held.end === undefined ? {start:held.offset,end:held.offset} : data.range;
    if (!range || !Number.isInteger(range.start) || !Number.isInteger(range.end) ||
        range.start<0 || range.end<range.start || range.end>held.value.length)
      return report('The template exceeds the linked range. Nothing was inserted.');
    api.accept({insert:data.insert,snippet:true,range});
    report('Template inserted. Undo removes it.');
    document.dispatchEvent(new CustomEvent('viewerCodeReferenceDone'));
  });
  const changed = () => { if (direct) direct.stale = true; if (pending) pending.stale = true; if (outcome) say(summary); };
  area.addEventListener('input', changed);
  window.addEventListener('message', ({ data }) => {
    if (!data || data.generation !== api.generation()) return;
    if (data.type === 'moveLabDraftState') { catalog = null; pending = null; selected = { controller: '', trigger: '', logic: '' }; chosenLanguage = ''; draw(); load(); return; }
    if (data.type === 'moveLabDraftCatalogList') {
      if (!listRequest || data.requestId !== listRequest.requestId || data.draftId !== api.draftId()) return;
      listRequest = null;
      if (data.status !== 'ok') { catalog = null; draw(); say(data.reason || 'The catalog is not available.'); return; }
      catalog = data.catalog;
      draw();
      return;
    }
    if (data.type !== 'moveLabDraftCatalogSnippet' || !pending || data.requestId !== pending.requestId || data.draftId !== pending.draftId) return;
    const held = pending;
    pending = null;
    // Refusals stay in this pane: the draft's notice line may be carrying a safety warning.
    if (!data.ok) {
      say(data.reason, true);
      // Cancelled dialogs return to the draft, only if it and the caret are exactly as they were.
      if (data.restore && !held.stale && api.ready() && api.draftId() === held.draftId && area.value === held.value &&
          area.selectionStart === held.offset && area.selectionEnd === held.offset) {
        document.dispatchEvent(new CustomEvent('viewerCodeReferenceDone'));
        area.focus();
      }
      return;
    }
    if (held.stale || !api.ready() || api.draftId() !== held.draftId || data.version !== api.version() || area.value !== held.value ||
        area.selectionStart !== held.offset || area.selectionEnd !== held.offset) {
      say('Nothing was inserted because the draft or caret changed.', true);
      return;
    }
    // The editor's own snippet accept: one Undo step, tab stops and the line's indentation.
    // Typed option values are inserted as written, never read as snippet syntax.
    api.accept({ insert: data.insert, snippet: !data.literal, range: { start: held.offset, end: held.offset } });
    say('Inserted. Undo removes it.', true);
    document.dispatchEvent(new CustomEvent('viewerCodeReferenceDone'));
    area.focus();
  });
  new MutationObserver(() => {
    if (editor.hidden) { catalog = null; pending = null; draw(); if (tab !== 'help') say('Open a draft to browse its catalog.'); }
  }).observe(editor, { attributes: true, attributeFilter: ['hidden'] });
  // From the context menu: show the Controllers catalog, where the controller and its options are chosen.
  document.addEventListener('viewerCodeControllerOptions', () => {
    document.dispatchEvent(new CustomEvent('viewerCodeReferenceRequested'));
    choose(tabs[1], false);
    holdUntil = Date.now() + 600;
    query.focus();
    say('Choose a controller, then Insert with options.');
  });
  // Editor help lives under the Help tab, so asking for it or for the next problem returns there.
  document.addEventListener('viewerCodeStructures', () => { document.dispatchEvent(new CustomEvent('viewerCodeReferenceRequested')); choose(tabs.find(item => item.dataset.ref === 'logic'), false); holdUntil = Date.now() + 600; query.focus(); });
  document.addEventListener('viewerCodeReferenceRequested', () => { if (tab !== 'help') choose(tabs[0], false); });
  document.addEventListener('viewerCodeRestoreFocus', ({ detail: id }) => {
    if (['draftCmdHover', 'draftCmdSignature', 'draftCmdNextProblem'].includes(id)) choose(tabs[0], false);
  });
  const problems = get('draftProblems');
  const count = () => { tabs[0].textContent = problems.hidden || !problems.children.length ? 'Help' : 'Help (' + problems.children.length + ')'; };
  new MutationObserver(count).observe(problems, { childList: true, attributes: true, attributeFilter: ['hidden'] });
}

function clientScript() {
  return '(' + mount.toString() + ')(area,{paintFavorite:' + require('./viewer_code_favorite_art').client() + ',ready:()=>Boolean(draft)&&!closing&&!composing,draftId:()=>draft?.draftId,live:()=>draft?.live===true,' +
    'generation:()=>generation,toStaged:fn=>liveLink?.toStaged(fn)??false,version:()=>ack,nextRequest:()=>++requestSequence,send,accept,ask:message=>vscode.postMessage(message),support:' + require('./support_history_client').client() + '});';
}

module.exports = { list, insertion, optionsTarget, style, markup, view, clientScript };
