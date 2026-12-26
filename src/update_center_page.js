'use strict';

// The Update Center's page. It only shows what the host sends and asks for named actions; the host decides what may run.
function client(vscode, log) {
  const $ = id => document.getElementById(id);
  const make = (tag, text, name) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (name) node.className = name; return node; };
  const when = value => value ? new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : 'Never';
  const send = (action, extra = {}) => vscode.postMessage({ type: 'updateCenter', action, ...extra });
  const opened = new Set();
  // A button that is switched off while its work runs gets the keyboard back afterwards, unless the person moved on.
  let held = null;
  document.addEventListener('focusin', event => { const { action, item } = event.target.dataset || {}; held = action ? { action, item: item || '' } : null; });
  document.addEventListener('pointerdown', () => { held = null; }, true);
  function button(label, action, item, disabled, reason, main) {
    const node = make('button', label, main ? '' : 'secondary');
    node.dataset.action = action; node.dataset.item = item || '';
    node.disabled = Boolean(disabled); if (disabled && reason) node.title = reason;
    node.onclick = () => send(action, item ? { item } : {});
    return node;
  }
  function details(id, title, rows) {
    const box = make('details'), list = make('ul');
    box.open = opened.has(id); box.dataset.part = id;
    box.ontoggle = () => { if (box.open) opened.add(id); else opened.delete(id); };
    box.append(make('summary', title));
    for (const row of rows) {
      const line = make('li', undefined, row.bad ? 'bad' : '');
      line.append(make('span', row.text));
      if (row.note) line.append(make('small', row.note));
      list.append(line);
    }
    box.append(list);
    return box;
  }
  function card(item) {
    const box = make('section', undefined, 'card'); box.dataset.item = item.id; box.setAttribute('aria-labelledby', item.id + 'Title');
    const head = make('div', undefined, 'head'), title = make('h2', item.title), chip = make('span', item.chip, 'chip ' + item.tone);
    title.id = item.id + 'Title'; head.append(title, chip);
    const facts = make('dl');
    for (const [name, value, date] of item.facts) facts.append(make('dt', name), make('dd', date ? when(value) : value));
    const actions = make('div', undefined, 'actions');
    for (const entry of item.actions) actions.append(button(entry.label, entry.action, item.id, entry.disabled, entry.reason, entry.main));
    box.append(head, make('p', item.about, 'muted'), make('p', item.summary, 'summary'), facts);
    for (const note of item.notes) box.append(make('p', note, 'note'));
    for (const part of item.details) box.append(details(item.id + '.' + part.id, part.title, part.rows.map(row => ({ ...row, note: row.date !== undefined ? 'Last good copy: ' + when(row.date) + (row.note ? '. ' + row.note : '') : row.note }))));
    box.append(actions);
    return box;
  }
  // New & Pending Support. Redrawn only when the log or a filter changes, so an open entry and its focus stay.
  let records = [], drawn = '';
  function showLog() {
    const matching = log.select(records, { query: $('supportQuery').value, state: $('supportState').value, sort: $('supportSort').value });
    $('supportCount').textContent = records.length ? `${matching.length} of ${records.length}` : 'Nothing found yet. Check coding knowledge to look.';
    $('supportList').replaceChildren(...matching.map(row => {
      const id = 'support.' + row.id, box = make('details'), head = make('summary');
      box.open = opened.has(id); box.dataset.record = row.id;
      const body = () => { if (box.open && box.children.length === 1) box.append(log.detail(row, (action, item) => send(action === 'copy' ? 'supportCopy' : 'supportSource', { item }))); };
      box.ontoggle = () => { if (box.open) opened.add(id); else opened.delete(id); body(); };
      head.append(make('strong', row.name), make('span', ` ${row.kind} · ${log.day(row.foundAt)} `, 'muted'), make('span', row.stateText, 'chip ' + ({ supported: 'good', limited: 'ready' }[row.state] || 'warn')));
      box.append(head); body();
      return box;
    }));
  }
  function show(state) {
    const text = JSON.stringify(state.support);
    if (text !== drawn) {
      const focus = document.activeElement?.closest?.('#supportList details')?.dataset.record;
      drawn = text; records = state.support; showLog();
      if (focus) [...document.querySelectorAll('#supportList details')].find(box => box.dataset.record === focus)?.querySelector('summary').focus();
    }
    $('target').textContent = state.target;
    const all = $('all'); all.replaceChildren(
      button('Check all', 'checkAll', '', state.busy, 'A check or update is running.'),
      button(state.applicable ? `Update all available (${state.applicable})` : 'Update all available', 'updateAll', '', state.busy || !state.applicable, state.busy ? 'A check or update is running.' : 'Nothing is ready to update. Check first.', true));
    $('cards').replaceChildren(...state.items.map(card));
    $('frequency').value = state.settings.frequency;
    $('frequency').querySelector('[value=custom]').hidden = state.settings.frequency !== 'custom';
    for (const name of ['autoCoding', 'autoDocs', 'autoApp']) $(name).checked = state.settings[name];
    for (const name of ['autoCoding', 'autoDocs']) $(name).disabled = state.settings.frequency === 'off' || name === 'autoDocs' && !state.settings.docsAllowed;
    $('status').textContent = state.message;
    if (held && document.activeElement === document.body) document.querySelector(`button[data-action="${held.action}"][data-item="${held.item}"]:not(:disabled)`)?.focus();
  }
  log.fill($('supportState'), log.STATES); log.fill($('supportSort'), log.SORTS);
  $('supportQuery').oninput = $('supportState').onchange = $('supportSort').onchange = showLog;
  $('frequency').onchange = event => send('frequency', { value: event.target.value });
  for (const name of ['autoCoding', 'autoDocs']) $(name).onchange = event => send(name, { value: event.target.checked });
  $('settings').onclick = () => send('settings');
  $('autoApp').onclick = event => { event.preventDefault(); send('autoApp'); };
  window.addEventListener('message', event => { if (event.data?.type === 'updateCenterState') show(event.data.state); });
  send('ready');
}

const STYLE = `body{font-family:var(--vscode-font-family);font-size:13px;line-height:1.45;color:var(--vscode-foreground);background:var(--vscode-editor-background);margin:0}
main{max-width:1180px;margin:0 auto;padding:12px 16px}.top{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;margin-bottom:10px}.top h1{font-size:18px;margin:0}.top p{margin:0;flex:1 1 260px}
#cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));gap:10px;align-items:start}.card{border:1px solid var(--vscode-panel-border);background:var(--vscode-sideBar-background);padding:10px 12px;min-width:0;overflow-wrap:anywhere}
.head{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;justify-content:space-between}h2{font-size:14px;margin:0}.card p{margin:6px 0}.muted,small{color:var(--vscode-descriptionForeground)}small{display:block}.summary{font-weight:600}
.chip{border:1px solid currentColor;border-radius:9px;padding:0 8px;font-size:12px}.good{color:var(--vscode-testing-iconPassed,var(--vscode-foreground))}.ready{color:var(--vscode-textLink-foreground,var(--vscode-foreground))}.warn,.bad>span{color:var(--vscode-editorWarning-foreground,var(--vscode-foreground))}
dl{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin:6px 0}dt{color:var(--vscode-descriptionForeground)}dd{margin:0}.note{border-left:3px solid var(--vscode-editorWarning-foreground,var(--vscode-panel-border));padding-left:8px}
details{margin:4px 0}summary{cursor:pointer}ul{margin:4px 0;padding-left:18px;max-height:220px;overflow:auto}.actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
main button{font:inherit;padding:4px 10px;border:1px solid var(--vscode-button-border,transparent);color:var(--vscode-button-foreground);background:var(--vscode-button-background);cursor:pointer}main button.secondary{color:var(--vscode-button-secondaryForeground,var(--vscode-foreground));background:var(--vscode-button-secondaryBackground,var(--vscode-input-background));border-color:var(--vscode-panel-border)}
main button:disabled{opacity:.55;cursor:not-allowed}main :focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:1px}.auto{display:flex;flex-wrap:wrap;gap:8px 18px;align-items:center;margin-top:12px;border-top:1px solid var(--vscode-panel-border);padding-top:10px}
#support{margin-top:12px;border-top:1px solid var(--vscode-panel-border);padding-top:10px}#support p{margin:4px 0}.tools{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0}.tools input{flex:1 1 180px;min-width:0;font:inherit;padding:2px 6px;color:var(--vscode-input-foreground,var(--vscode-foreground));background:var(--vscode-input-background,var(--vscode-editor-background));border:1px solid var(--vscode-input-border,var(--vscode-panel-border))}
#supportList{max-height:420px;overflow:auto;overflow-wrap:anywhere}#supportList .chip{display:inline-block}#supportList details{margin:0;padding:3px 0;border-bottom:1px solid var(--vscode-panel-border)}.support-detail{padding:2px 0 6px 16px}#supportList pre{white-space:pre-wrap;margin:4px 0;padding:6px 8px;border:1px solid var(--vscode-panel-border);background:var(--vscode-textCodeBlock-background,var(--vscode-input-background));font-family:var(--vscode-editor-font-family);user-select:text}
select{font:inherit;color:var(--vscode-dropdown-foreground,var(--vscode-foreground));background:var(--vscode-dropdown-background,var(--vscode-input-background));border:1px solid var(--vscode-dropdown-border,var(--vscode-panel-border))}`;

function html(header, frequencies) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>${STYLE}</style></head><body>${header}<main>
<div class="top"><h1>Update Center</h1><p id="target" class="muted"></p><div id="all" class="actions"></div></div>
<p id="status" role="status" aria-live="polite" class="muted"></p><div id="cards"></div>
<section id="support" aria-labelledby="supportTitle"><h2 id="supportTitle">New &amp; Pending Support</h2><p class="muted">Engine changes found online that IKEMaker cannot fully use yet. This list is for reading and copying only. Items stay in it after IKEMaker supports them.</p>
<div class="tools"><input type="search" id="supportQuery" aria-label="Search the support log" placeholder="Search by name"><select id="supportState" aria-label="Support status"></select><select id="supportSort" aria-label="Sort the support log"></select><span id="supportCount" class="muted" role="status"></span></div><div id="supportList"></div></section>
<div class="auto"><label>Check automatically <select id="frequency">${frequencies.map(item => `<option value="${item.id}">${item.label}</option>`).join('')}<option value="custom">Custom</option></select></label>
<label><input type="checkbox" id="autoCoding"> Update coding knowledge after an automatic check</label><label><input type="checkbox" id="autoDocs"> Update offline documentation after an automatic check</label>
<label><input type="checkbox" id="autoApp"> Update IKEMaker automatically…</label><button id="settings" class="secondary">More update settings…</button></div>
</main><script>const vscode=acquireVsCodeApi();${require('./shared_workspace_header').clientScript()};(${client.toString()})(vscode,${require('./support_history_client').client()});</script></body></html>`;
}

module.exports = { html };
