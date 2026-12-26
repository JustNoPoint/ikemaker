'use strict';

const supported = new Set(['state', 'function', 'controller', 'condition', 'loop']);
const requestType = 'viewerCodeRevealOutline';
const updateType = 'viewerCodeOutline';

function makeStateCaption(sourceText, filename) {
  const ext = String(filename || '').toLowerCase().split('.').pop();
  if (ext !== 'zss' && ext !== 'cns' && ext !== 'st') return () => '';
  const { withoutComment, withoutLegacyComment, adjacentDocumentation } = require('./analyzer');
  const cns = ext !== 'zss';
  const marker = cns ? ';' : '#';
  const strip = cns ? withoutLegacyComment : withoutComment;
  const lines = String(sourceText || '').split(/\r\n|\r|\n/);
  const tidy = (s) => String(s || '').replace(/[=\-~*_]{2,}/g, ' ').replace(/\s+/g, ' ').trim();
  const meaningful = (s) => s && s.replace(/[\s=\-~*_#.;:|]+/g, '');
  const cap = (s) => Array.from(s).slice(0, 80).join('').trim();
  return (line) => {
    const i = line;
    const raw = lines[i];
    if (raw == null) return '';
    const code = strip(raw);
    if (!/^\s*\[\s*statedef\b/i.test(code)) return '';
    let title = code.length === raw.length ? '' : tidy(raw.slice(code.length + 1));
    if (!meaningful(title)) {
      title = tidy(adjacentDocumentation(lines, i, { commentMarker: marker }).documentation);
    }
    return meaningful(title) ? cap(title) : '';
  };
}

function sourceOutline(tree, sourceText, range, lineOffset, liveFilename) {
  const caption = makeStateCaption(sourceText, liveFilename);
  const lines = liveFilename ? sourceText.split(/\r\n?|\n/) : [];
  const dialect = /\.zss$/i.test(liveFilename) ? 'zss' : 'cns';
  const {controllerLines} = require('./viewer_code_controller_lines');
  const queue = [...tree.children].reverse().map(node => ({ node, depth: 0 }));
  const rows = [];
  while (queue.length) {
    const { node, depth } = queue.pop();
    const admitted = supported.has(node.kind);
    if (admitted) {
      const start = lineOffset({ line: node.startLine, character: 0 });
      if (start >= 0) {
        const local = start >= range.start && start < range.end;
        let length;
        if (liveFilename && local && node.kind === 'controller' && !lines[node.startLine]?.startsWith('\uFEFF')) {
          const span = controllerLines(lines,node,dialect);
          if (span) {
            const end = lineOffset({line:span.last,character:lines[span.last].length});
            if (end > start && end <= range.end) length=lines.slice(span.first,span.last+1).join('\n').length;
          }
        }
        rows.push({ length, id: rows.length, kind: node.kind, label: node.title, line: node.startLine,
          ...(liveFilename && node.kind === 'state' ? { caption: caption(node.startLine) } : {}),
          depth: Math.min(5, depth), offset: local ? start : null });
      }
    }
    for (let i = node.children.length - 1; i >= 0; i--) {
      queue.push({ node: node.children[i], depth: depth + Number(admitted) });
    }
  }
  const offsets = [...new Set(rows.map(row => row.offset).filter(offset => offset !== null))].sort((a,b)=>a-b);
  const normalized = new Map();
  let previous = range.start, offset = 0;
  for (const raw of offsets) {
    offset += sourceText.slice(previous, raw).replace(/\r\n|\r/g, '\n').length;
    normalized.set(raw, offset);
    previous = raw;
  }
  return rows.map(row => row.offset === null ? row : { ...row, offset: normalized.get(row.offset) });
}

const style = require('./viewer_code_entry_actions').style + `
.code-panes { position:relative; flex:1 0 226px; min-height:226px; min-width:0;
  display:grid; grid-template-columns:clamp(158px,17vw,230px) minmax(0,1fr) clamp(175px,19vw,260px); gap:4px; }
.code-panes[data-outline-closed] { grid-template-columns:minmax(0,1fr) clamp(175px,19vw,260px); }
.code-panes[data-reference-closed] { grid-template-columns:clamp(158px,17vw,230px) minmax(0,1fr); }
.code-panes[data-outline-closed][data-reference-closed] { grid-template-columns:minmax(0,1fr); }
.code-panes>[hidden] { display:none!important; }
.code-pane-center { display:flex; flex-direction:column; min-width:0; min-height:0; }
.code-pane {
  display:flex; flex-direction:column; min-width:0; min-height:0; margin-top:4px;
  border:1px solid var(--vscode-panel-border); background:var(--vscode-sideBar-background,var(--vscode-editor-background,Canvas));
  color:var(--vscode-sideBar-foreground,var(--vscode-foreground));
}
.code-pane>h2 {
  margin:0; padding:4px 6px; text-align:center; font-size:12px;
  background:var(--vscode-sideBarSectionHeader-background,var(--vscode-editorGroupHeader-tabsBackground));
  border-bottom:1px solid var(--vscode-panel-border);
}
.code-pane-body { min-height:0; min-width:0; overflow:auto; padding:4px; overflow-wrap:anywhere; }
#codeOutlineQuery { width:100%; box-sizing:border-box; margin-bottom:3px; font:inherit;
  color:var(--vscode-input-foreground,var(--vscode-foreground));background:var(--vscode-input-background,var(--vscode-editor-background));
  border:1px solid var(--vscode-input-border,var(--vscode-panel-border)); }
#codeOutlineRows { display:grid; gap:2px; }
#codeOutlineRows button {
  text-align:start; font:inherit; white-space:normal; line-height:1.25; min-height:23px;
  display:grid; grid-template-columns:minmax(0,1fr) auto; column-gap:4px;
  padding:3px 4px 3px calc(4px + var(--outline-depth)*8px);
  color:var(--vscode-sideBar-foreground,var(--vscode-foreground));background:none;border-color:transparent;
}
#codeOutlineRows .state-disclosure { display:inline-block; text-align:center; width:18px; cursor:pointer; color:var(--vscode-icon-foreground, currentColor); }
#codeOutlineRows button:hover { background:var(--vscode-list-hoverBackground); }
#codeOutlineRows button[aria-current] {
  background:var(--vscode-list-activeSelectionBackground,var(--vscode-toolbar-hoverBackground));
  color:var(--vscode-list-activeSelectionForeground,var(--vscode-foreground));
  border-color:var(--vscode-focusBorder);
}
.code-outline-line,.code-pane-note { color:var(--vscode-descriptionForeground,var(--vscode-foreground)); }
.code-pane-note { margin:4px 0; font-size:12px; }
#codeOutlineMore { margin-top:4px; }
.code-reference-tools { display:flex; flex-wrap:wrap; gap:3px; }
#codeReference [id="draftHelp"],#codeReference [id="draftProblems"] { max-height:none!important; margin-top:4px!important; }
#codeReference #draftHelp { font-size:12px; line-height:1.45; }
#codeReference #draftHelp:not([hidden])~p.code-pane-note { display:none; }
#codeReference #draftProblems li { cursor:pointer; }
.code-context-row { display:flex; align-items:center; flex-wrap:wrap; gap:3px 6px; min-width:0; margin-bottom:3px; }
.code-context-row>.code-context { flex:0 1 auto; }
.code-context-row output { min-width:0; }
.code-context-row details { position:relative; }
.code-context-row summary { cursor:pointer; }
.code-paths { position:absolute; z-index:2; min-width:min(360px,calc(100vw - 28px)); max-width:min(620px,calc(100vw - 28px));
  overflow-wrap:anywhere; padding:7px; margin:0; background:var(--vscode-menu-background,var(--vscode-editor-background));
  color:var(--vscode-menu-foreground,var(--vscode-foreground)); border:1px solid var(--vscode-panel-border); }
.code-paths dd { margin:0 0 4px; }
@media(max-width:900px) {
  .code-panes,.code-panes[data-outline-closed],.code-panes[data-reference-closed] { grid-template-columns:minmax(0,1fr); }
  .code-pane { position:absolute; inset-block-start:0; max-height:min(45vh,100%); width:min(84%,300px); z-index:70; }
  #codeOutline { inset-inline-start:0; }
  #codeReference { inset-inline-end:0; }
  .code-paths { position:fixed; left:10px; right:10px; }
}
@media(forced-colors:active) { .code-pane,#codeOutlineRows button[aria-current] { border-color:Highlight; } }
`;

const leftTabs = '<div id="codeSideTabs" role="tablist" aria-label="Left pane view">' +
  '<button type="button" role="tab" id="codeOutlineTitle" aria-controls="codeOutlineView" aria-selected="true">Outline</button>' +
  '<button type="button" role="tab" id="codeFilesTitle" aria-controls="codeFilesView" aria-selected="false" tabindex="-1">Files</button></div>';
const leftViews = '<div class="code-pane-body" id="codeOutlineView" role="tabpanel" aria-labelledby="codeOutlineTitle"><input type="search" id="codeOutlineQuery" aria-label="Find a source block" placeholder="Find a state or controller">' +
  '<div id="codeOutlineRows"></div><p id="codeOutlineEmpty" class="code-pane-note" hidden>No matching code blocks.</p>' +
  '<button type="button" id="codeOutlineMore" hidden>Show more blocks</button></div>' +
  '<div class="code-pane-body" id="codeFilesView" role="tabpanel" aria-labelledby="codeFilesTitle" hidden><nav id="codeFiles" aria-label="Files assigned by the Character DEF"></nav></div>';
const outlines = '<aside id="codeOutline" class="code-pane" aria-label="Outline and project files" hidden>' + leftTabs + leftViews + '</aside>';
const liveOutlines = '<aside id="codeOutline" class="code-pane" data-project-style aria-label="Outline and project explorer" hidden>' +
  leftViews.replace('<div id="codeOutlineRows">', require('./viewer_code_entry_actions').markup + '<div id="codeOutlineRows">') +
  leftTabs.replace('>Outline</button>', '>States / Outline</button>').replace('>Files</button>','>Project explorer</button>') + '</aside>';
const catalog = require('./viewer_code_catalog');
const authoringTab = '<button type="button" role="tab" data-ref="authoring" id="codeRefTab-authoring" aria-controls="codeAuthoringView" aria-selected="false" tabindex="-1">Authoring</button>';
const authoringView = '<div class="code-pane-body" id="codeAuthoringView" role="tabpanel" aria-labelledby="codeRefTab-authoring" hidden>' +
  '<input type="search" id="authoringQuery" aria-label="Search authoring tools" placeholder="Search all categories">' +
  '<div id="authoringRows" role="group" aria-label="Authoring categories"></div>' +
  '<section hidden id="authoringExample" aria-label="Code example"><strong></strong><pre></pre><button type="button">Copy example</button><p></p></section>' +
  '<div id="authoringStatus" role="status"></div></div>';
const referencePane = live => '<aside id="codeReference" class="code-pane" aria-labelledby="codeReferenceTitle" hidden><h2 id="codeReferenceTitle">Reference</h2>' + (live ? catalog.markup.replace('</div>', authoringTab + require('./viewer_code_recipe_client').tab + require('./viewer_code_usage_client').tab + '</div>') : catalog.markup) +
  '<div class="code-pane-body" id="codeHelpView" role="tabpanel" aria-labelledby="codeRefTab-help"><div class="code-reference-tools" role="group" aria-label="Reference actions"></div>' +
  '<p class="code-pane-note">Choose Info at caret or Parameter help.</p></div>' + catalog.view + (live ? authoringView + require('./viewer_code_recipe_client').view + require('./viewer_code_usage_client').view : '') + '</aside>';
const reference = referencePane(false);


function createBranches(list, draw) {
  const saved = new Set(), filtered = new Set();
  let folds = saved, info = new Map(), previousQuery;
  function byId(id) { return list.querySelector('button[data-row="' + id + '"]'); }
  function redraw(id) { draw(); var b = byId(id); if (b) b.focus(); }
  function toggle(key, id) { if (folds.has(key)) folds.delete(key); else folds.add(key); redraw(id); }

  function project(rows, search) {
    info = new Map();
    const ancestors = [], counts = [], keys = new Set(), hit = new Set();
    const q = search.trim().toLowerCase();
    if (q !== previousQuery) filtered.clear();
    previousQuery = q;
    folds = q ? filtered : saved;
    for (const row of rows) {
      const depth = Math.min(row.depth, ancestors.length);
      ancestors.length = depth;
      counts.length = depth + 1;
      const siblings = counts[depth] ||= new Map();
      const label = JSON.stringify([row.kind, row.label]);
      const occurrence = siblings.get(label) || 0;
      siblings.set(label, occurrence + 1);
      const pid = depth ? ancestors[depth - 1] : null;
      const parent = info.get(pid);
      const key = (parent?.key || '') + '/' + label + '#' + occurrence;
      keys.add(key);
      info.set(row.id, { key, pid, kids: [], hidden: !!parent && (parent.hidden || folds.has(parent.key)) });
      if (!q || [row.label, row.caption || '', row.kind, row.line + 1].some(value => String(value).toLowerCase().includes(q))) {
        hit.add(row.id);
        if (q) for (const id of ancestors) hit.add(id);
      }
      ancestors.push(row.id);
    }
    for (const set of [saved, filtered]) for (const key of set) if (!keys.has(key)) set.delete(key);
    const out = [];
    for (const row of rows) {
      if (!hit.has(row.id)) continue;
      const node = info.get(row.id);
      info.get(node.pid)?.kids.push(row.id);
      if (!node.hidden) out.push(row);
    }
    return out;
  }

  function decorate(button, row) {
    var n = info.get(row.id); if (!n) return;
    var branch = n.kids.length > 0, open = !folds.has(n.key);
    if (branch) {
      button.setAttribute('aria-expanded', String(open));
      var t = document.createElement('span');
      t.className = 'state-disclosure';
      t.title = open ? 'Collapse branch (Left)' : 'Expand branch (Right)';
      t.textContent = open ? '\u25BE' : '\u25B8';
      t.setAttribute('aria-hidden', 'true');
      t.addEventListener('click', function (e) {
        e.stopPropagation(); e.preventDefault();
        toggle(n.key, row.id);
      });
      button.firstChild.prepend(t);
    } else {
      button.removeAttribute('aria-expanded');
    }
    button.addEventListener('keydown', function (e) {
      if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault(); e.stopPropagation();
        if (branch && open) toggle(n.key, row.id);
        else if (n.pid != null) { var p = byId(n.pid); if (p) p.focus(); }
      } else if (e.key === 'ArrowRight' && branch) {
        e.preventDefault(); e.stopPropagation();
        if (!open) toggle(n.key, row.id);
        else { var c = byId(n.kids[0]); if (c) c.focus(); }
      }
    });
  }

  return { project: project, decorate: decorate };
}

function mount(rows, boundLine, type, updateType, createBranches) {
  // Set by a LIVE rebuild: which build these rows are, and the linked text their local offsets were measured in.
  let revision = null, measured;
  const layout = document.querySelector('.code-panes');
  const editor = document.getElementById('draftEditor');
  const reference = document.querySelector('#codeReference .code-pane-body');
  const query = document.getElementById('codeOutlineQuery');
  const list = document.getElementById('codeOutlineRows');
  const more = document.getElementById('codeOutlineMore');
  for (const id of ['draftHelp', 'draftProblems']) reference.insertBefore(document.getElementById(id), reference.lastElementChild);

  const buttons = {
    outline: document.getElementById('codeOutlineToggle'),
    reference: document.getElementById('codeReferenceToggle')
  };
  const panels = { outline: document.getElementById('codeOutline'), reference: document.getElementById('codeReference') };
  const narrow = matchMedia('(max-width:900px)');
  let active = rows.filter(row => row.line === boundLine && row.offset !== null).at(-1)?.id;
  let shown = 120;
  const prefs = mode => vscode.getState()?.codePanes?.[mode] || {};
  const mode = () => narrow.matches ? 'narrow' : 'wide';
  function setOpen(side, visible, focus = false) {
    if (!visible && panels[side].contains(document.activeElement)) buttons[side].focus();
    panels[side].hidden = !visible;
    buttons[side].setAttribute('aria-expanded', String(visible));
    layout.toggleAttribute('data-' + side + '-closed', !visible);
    if (visible && side === 'reference' && document.getElementById('codeRecipesView')?.hidden === false) {
      document.dispatchEvent(new CustomEvent('viewerRecipesShow'));
      if (focus) document.getElementById('recipeQuery').focus();
      return;
    }
    if (visible && side === 'reference' && document.getElementById('codeAuthoringView')?.hidden === false) {
      document.dispatchEvent(new CustomEvent('viewerAuthoringShow'));
      if (focus) document.getElementById('authoringQuery').focus();
      return;
    }
    if (visible && focus) panels[side].querySelector(side !== 'outline' ? (document.getElementById('codeCatalogView')?.hidden === false ?
      '#codeCatalogQuery' : '.code-reference-tools button:not(:disabled)') :
      document.getElementById('codeFilesView')?.hidden === false ? '#codeFiles button[tabindex="0"]' : 'input')?.focus();
  }
  document.addEventListener('viewerOutlineNew',()=>{
    show('reference');
    document.getElementById('codeRefTab-controller').click();
    document.getElementById('codeCatalogQuery').focus();
  });
  function show(side, focus = false) {
    if (narrow.matches) setOpen(side === 'outline' ? 'reference' : 'outline', false);
    setOpen(side, true, focus);
  }
  function applySize() {
    const values = prefs(mode()), roomy = !narrow.matches;
    setOpen('outline', values.outline ?? roomy);
    setOpen('reference', values.reference ?? roomy);
    if (!roomy && !panels.outline.hidden && !panels.reference.hidden) setOpen('reference', false);
  }
  function toggle(side) {
    const visible = panels[side].hidden, width = mode();
    if (visible) show(side, true);
    else setOpen(side, false);
    vscode.setState({ ...vscode.getState(), codePanes: { ...vscode.getState()?.codePanes, [width]: {
      outline: !panels.outline.hidden, reference: !panels.reference.hidden
    } } });
  }
  for (const side of Object.keys(panels)) {
    buttons[side].onclick = () => toggle(side);
    panels[side].addEventListener('keydown', event => {
      if (event.defaultPrevented || event.key !== 'Escape') return;
      event.preventDefault();
      toggle(side);
      buttons[side].focus();
    });
  }
  narrow.addEventListener('change', applySize);
  applySize();

  const tools = reference.querySelector('.code-reference-tools');
  const refButtons = [['Hover','Info at caret'],['Signature','Parameter help'],['NextProblem','Next problem']].map(([name,label]) => {
    const button = document.getElementById('draftCmd' + name);
    button.querySelector('[data-ikm-action-label]').textContent = label;
    tools.append(button);
    return button;
  });
  const syncReference = () => { for (const button of refButtons) button.disabled = editor.hidden; };
  new MutationObserver(syncReference).observe(editor, { attributes:true,attributeFilter:['hidden'] });
  syncReference();
  document.addEventListener('viewerCodeReferenceRequested', () => show('reference'));
  document.addEventListener('viewerCodeReferenceDone', () => { if (narrow.matches) setOpen('reference', false); });
  document.addEventListener('viewerCodeRestoreFocus', ({detail}) => {
    if (detail === 'codeOutlineQuery') show('outline');
    if (['draftCmdHover','draftCmdSignature','draftCmdNextProblem'].includes(detail)) show('reference');
  });


  function visibleRows() { return [...list.querySelectorAll('button')]; }
  // Rows are matched across rebuilds by what they are, not by where they were: kind, label and which of the equal
  // ones it is. One pass over the list, since a file can hold thousands of blocks.
  function identities(list) {
    const seen = new Map();
    return list.map(row => {
      const what = row.kind + ' ' + row.label, nth = seen.get(what) || 0;
      seen.set(what, nth + 1);
      return what + ' ' + nth;
    });
  }
  const entry = document.getElementById('outlineEntryTools');
  const syncEntry = () => {
    if (!entry) return;
    const row=rows[active];
    document.dispatchEvent(new CustomEvent('viewerOutlineTarget',{detail:{
      row,revision,measured,visible:!!list.querySelector('button[aria-current]')
    }}));
  };
  function selectRow(row, button) {
    if (row.offset !== null && globalThis.ikemenRevealDraftOutline?.(row.offset, measured)) {
      active = row.id;
      for (const item of visibleRows()) item.removeAttribute('aria-current');
      button.setAttribute('aria-current', 'location');
      syncEntry();
      if (narrow.matches) setOpen('outline', false);
      return;
    }
    vscode.postMessage(revision === null ? { type, id:row.id } : { type, id:row.id, revision });
  }
  const branches = panels.outline.hasAttribute('data-project-style') ? createBranches(list, draw) : null;
  function draw() {
    const search = query.value.trim().toLowerCase();
    const matching = branches ? branches.project(rows, search) : search ? rows.filter(row => (row.label + ' ' + row.kind + ' ' + (row.line + 1)).toLowerCase().includes(search)) : rows;
    const children = document.createDocumentFragment();
    for (const row of matching.slice(0,shown)) {
      const button = document.createElement('button'), title = document.createElement('span'), line = document.createElement('span');
      button.type = 'button';
      button.dataset.row = row.id;
      button.style.setProperty('--outline-depth', row.depth);
      title.textContent = row.caption ? row.label + ' · ' + row.caption : row.label;
      line.className = 'code-outline-line';
      line.textContent = (row.offset === null ? '↗ ' : '') + (row.line + 1);
      button.setAttribute('aria-label',title.textContent + ', source line '+(row.line + 1));
      button.title = row.offset === null ? 'Open this line in VS Code' : 'Go to this line, or open it in VS Code if the draft range has moved';
      if (active === row.id) button.setAttribute('aria-current', 'location');
      button.onclick = () => selectRow(row, button);
      button.append(title,line);
      branches?.decorate(button, row);
      children.append(button);
    }
    list.replaceChildren(children);
    syncEntry();
    document.getElementById('codeOutlineEmpty').hidden = matching.length !== 0;
    more.hidden = matching.length <= shown;
  }
  query.oninput = () => { shown=120; draw(); };
  more.onclick = () => {
    const firstNew = shown;
    shown += 120;
    draw();
    visibleRows()[firstNew]?.focus();
  };
  panels.outline.addEventListener('keydown', event => {
    if (event.target !== query && !list.contains(event.target)) return;
    if (!['ArrowDown','ArrowUp','Home','End'].includes(event.key) ||
        event.target===query && ['Home','End'].includes(event.key)) return;
    const options = visibleRows(), index = options.indexOf(event.target);
    if (!options.length) return;
    event.preventDefault();
    if (event.key==='ArrowUp' && index === 0) { query.focus(); return; }
    const next = event.key==='Home' ? 0 : event.key==='End' ? options.length-1 :
      event.key==='ArrowDown' ? Math.min(index+1,options.length-1) : Math.max(0,index-1);
    options[next].focus();
  });
  window.addEventListener('message', ({ data }) => {
    if (!data || data.type !== updateType || !Array.isArray(data.rows) || !(data.revision > (revision ?? 0))) return;
    const focused = list.contains(document.activeElement) ? Number(document.activeElement.dataset.row) : undefined;
    // Nothing current or focused means nothing to match.
    const before = rows[active] || focused !== undefined ? identities(rows) : [];
    const current = before[active], held = before[focused];
    const after = current === undefined && held === undefined ? [] : identities(data.rows);
    const top = list.parentElement.scrollTop;
    rows = data.rows;
    revision = data.revision;
    measured = typeof data.text === 'string' ? data.text : null;
    active = current === undefined ? undefined : rows[after.indexOf(current)]?.id;
    draw();
    list.parentElement.scrollTop = top;
    if (held === undefined) return;
    const at = after.indexOf(held);
    (visibleRows().find(button => Number(button.dataset.row) === at) || query).focus({ preventScroll: true });
  });
  draw();
}

// The numbered switcher drives the Reference pane's own toggle and tabs; it keeps no state of its own.
function bindSectionSwitcher(doc, mountSwitcher) {
  const pane = doc.getElementById('codeReference'), toggle = doc.getElementById('codeReferenceToggle');
  const tabs = () => [...doc.querySelectorAll('#codeRefTabs [role="tab"]')];
  if (!pane || !toggle || !tabs().length) return;
  const refused = node => !node || node.disabled || Boolean(node.closest('[inert]'));
  mountSwitcher(doc, {
    sections: () => tabs().filter(tab => !tab.disabled && !tab.hidden).map(tab => ({ id: tab.dataset.ref, name: tab.textContent.trim() })),
    current: () => tabs().find(tab => tab.getAttribute('aria-selected') === 'true')?.dataset.ref,
    // A scripted click carries no pointer count, so the tab changes without taking focus.
    activate: id => { const tab = tabs().find(item => item.dataset.ref === id); if (!refused(tab)) tab.click(); },
    isOpen: () => !pane.hidden,
    open: () => { if (pane.hidden && !refused(toggle)) toggle.click(); },
    watch: refresh => new MutationObserver(refresh).observe(pane, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-selected', 'hidden', 'disabled'] })
  }, toggle);
}

function clientScript(rows, line) {
  return '(' + mount.toString() + ')(' + JSON.stringify(rows).replace(/</g,'\\u003c') + ',' + line + ',' + JSON.stringify(requestType) + ',' + JSON.stringify(updateType) + ',' + createBranches.toString() + ');(' +
    bindSectionSwitcher.toString() + ')(document,(' + require('./right_section_switcher').client.toString() + '));' +
    require('./viewer_code_panel_states').clientScript();
}

module.exports = { style: style + require('./right_section_switcher').style(), outlines, liveOutlines, reference, referencePane, clientScript, sourceOutline, requestType, updateType };

