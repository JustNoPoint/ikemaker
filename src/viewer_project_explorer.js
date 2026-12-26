'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const files = require('./viewer_code_files');
const { ICONS } = require('./air_destination_strip');
const { parseDef, sections, unquote } = require('./def_model');
const { assignedPath } = require('./character_dependency_model');
const { resolveAssigned } = require('./related_work');
const MESSAGE = 'sffProjectExplorerOpen';
const lexical = filename => process.platform === 'win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename);

function exact(filename, stamp) {
  try {
    const real = fs.realpathSync(filename);
    return lexical(real) === lexical(filename) && !fs.lstatSync(filename).isSymbolicLink() ? stamp(filename) : '';
  } catch (_) { return ''; }
}

function fileStamp(filename) {
  try {
    const stat = fs.statSync(filename, { bigint: true });
    return stat.isFile() ? [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':') : '';
  } catch (_) { return ''; }
}

function snapshot(route, stamp, currentKind = 'sff') {
  const denied = reason => ({ reason, rows: [] });
  if (!route.available || route.dirty) return denied(route.reason || 'Save or revert the selected Character DEF first.');
  const defStamp = exact(route.defPath, stamp);
  if (!defStamp) return denied('The selected DEF is missing or resolves through a different path.');
  let defText;
  try {
    if (fs.statSync(route.defPath).size > 2 * 1024 * 1024) return denied('The selected DEF is oversized.');
    const bytes = fs.readFileSync(route.defPath);
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== route.defHash ||
        defStamp !== exact(route.defPath, stamp)) return denied('The Character DEF changed. Choose the Character DEF again.');
    defText = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (_) { return denied('The exact Character DEF cannot be read.'); }
  const all = sections(parseDef(defText, route.defPath), 'files'), entries = all[0]?.entries || [];
  const assets = resolveAssigned(route.defPath, defText), assigned = files.assignedFiles(route.defPath, defText);
  const ownerKeys = {air:['anim','air'],snd:['sound','snd'],sff:['sprite','sff'],text:[]}[currentKind];
  const ownerAssignments = entries.filter(entry => ownerKeys.includes(entry.normalized));
  if (all.length !== 1 || new Set(ownerAssignments.map(entry => unquote(entry.value))).size > 1) return denied('The selected DEF has ambiguous ' + currentKind.toUpperCase() + ' assignments.');
  const rows = [];
  function add(filename, group, label, kind, textId, problem = '') {
    if (!filename) return;
    const identity = exact(filename, stamp);
    rows.push({ id: rows.length, filename, group, label, kind, textId, identity,
      problem: problem || (!identity ? 'The assigned file is missing or resolves through a different path.' : '') });
  }
  const configKeys = new Set(['config','configuration']);
  const config = entries.filter(entry => configKeys.has(entry.normalized));
  const ambiguous = keys => all.length > 1 ||
    new Set(entries.filter(entry => keys.includes(entry.normalized)).map(entry => unquote(entry.value))).size > 1;
  for (const row of assigned) {
    if (row.group === 'Animation') continue; // AIR opens its existing owner-bound viewer.
    const group = row.group === 'Definition' ? 'definition' : row.group === 'States' || row.group === 'Constants' ? 'states' : 'files';
    add(row.filename, group, row.labels.join(', '), 'text', row.id, row.problem || (all.length > 1 && group !== 'definition' ? 'Multiple [Files] sections are ambiguous.' : ''));
  }
  for (const entry of config) {
    const filename = assignedPath(route.defPath, entry.value, entry.key);
    if (filename && /\.(?:cfg|conf|ini|txt|def)$/i.test(filename) && !rows.some(row => lexical(row.filename) === lexical(filename))) {
      add(filename, 'definition', entry.key, 'config', null, ambiguous([...configKeys]) ? 'The configuration assignment is ambiguous.' : '');
    }
  }
  for (const [kind, names, filename] of [
    ['air', ['anim','air'], assets.air], ['sff', ['sprite','sff'], assets.sff], ['snd', ['sound','snd'], assets.snd]
  ]) {
    add(filename, 'files', names.filter(name => entries.some(entry => entry.normalized === name)).join(', '), kind, null,
      ambiguous(names) ? 'The media assignment is ambiguous.' : '');
  }
  return { reason: '', defPath: route.defPath, defHash: route.defHash, defStamp, currentKind, assigned, rows };
}

function projection(model, binding, highlightCurrent = true) {
  return { binding, reason: model.reason, rows: model.rows.map(row => ({
    id: row.id, name: path.basename(row.filename), group: row.group, label: row.label,
    kind: row.kind, current: highlightCurrent && row.kind === model.currentKind, problem: row.problem,
    relative: path.relative(path.dirname(model.defPath), row.filename).replace(/\\/g, '/')
  })) };
}

function choose(message, model, readOwner, stamp) {
  if (Object.keys(message).sort().join('|') !== 'binding|id|type' ||
      !Number.isSafeInteger(message.id) || message.id < 0) throw Error('Invalid project explorer row.');
  const row = model.rows[message.id];
  function verify() {
    const now = snapshot(readOwner(), stamp, model.currentKind), current = now.rows[message.id];
    if (!row || row.problem || now.reason || model.defPath !== now.defPath || model.defHash !== now.defHash ||
        model.defStamp !== now.defStamp || !current || current.problem ||
        row.filename !== current.filename || row.identity !== current.identity ||
        row.kind !== current.kind || row.label !== current.label || row.textId !== current.textId) {
      throw Error(now.reason || 'That assignment changed or cannot be opened. Reopen the current Character DEF.');
    }
  }
  verify();
  return { row, verify };
}

async function openText(api, model, choice) {
  const { row, verify } = choice;
  if (row.kind === 'text') {
    return files.open(api, model.assigned, row.textId, () => fs.readFileSync(model.defPath, 'utf8'), verify);
  }
  verify();
  const document = await api.workspace.openTextDocument(api.Uri.file(row.filename));
  verify();
  if (!document.fileName || document.isClosed || lexical(document.fileName) !== lexical(row.filename)) {
    throw Error('The exact configuration document is unavailable.');
  }
  return api.window.showTextDocument(document, { preview: false });
}

function style(treeId = 'sffProjectTree', tabsId = 'sffProjectTabs') {
  return `
[data-project-explorer]:not(.hidden):not([data-layout-hidden]){display:flex!important;flex-direction:column;min-height:0}
[data-project-explorer]>:not(#sffProjectTree){flex:none}
[data-project-explorer][data-project-mode=project]>:not(#sffProjectTree):not(#sffProjectTabs):not(h2):not(h3){display:none!important}
[data-project-explorer] #sffProjectTree{flex:1 1 auto;min-height:100px;overflow:auto;border:1px solid var(--vscode-panel-border);padding:3px;color:var(--vscode-sideBar-foreground,var(--vscode-foreground));background:var(--vscode-sideBar-background);font-size:11px}
[data-project-explorer] #sffProjectTree[hidden]{display:none!important}
body [data-project-explorer]>#sffProjectTree:not([hidden]):not(#ikm-a):not(#ikm-b){display:block!important}
body [data-project-explorer]>#sffProjectTabs:not(#ikm-a):not(#ikm-b){display:flex!important}
#sffProjectTabs{display:flex;position:sticky;bottom:0;margin-top:auto;z-index:2;background:var(--vscode-sideBar-background,Canvas);border:1px solid var(--vscode-panel-border)}
#sffProjectTabs[hidden]{display:none!important}
#sffProjectTabs button{flex:1 1 50%;min-width:0;font-size:11px;line-height:18px;white-space:normal;padding:1px 3px;border-radius:0}
#sffProjectTabs button[aria-selected=true]{border-top:2px solid var(--vscode-focusBorder);font-weight:600}
#sffProjectTree details{padding:0;margin:1px 0;border:none;background:none}
#sffProjectTree summary{display:flex!important;align-items:center;gap:4px;font-size:11px;cursor:pointer;margin:0;padding:2px 2px;list-style:none!important}
#sffProjectTree summary::-webkit-details-marker{display:none}
#sffProjectTree summary::marker{content:''}
#sffProjectTree .ikm-project-chevron{display:block;flex:none;width:0;height:0;border-top:4px solid transparent;border-bottom:4px solid transparent;border-left:6px solid currentColor}
#sffProjectTree details[open]>summary .ikm-project-chevron{transform:rotate(90deg)}
#sffProjectTree .ikm-project-folder{position:relative;display:block;flex:none;width:14px;height:10px;box-sizing:border-box;border-radius:1px;border:1px solid #977230;background:linear-gradient(#ffe39b,#e7a93a);margin-top:3px}
#sffProjectTree .ikm-project-folder::before{content:'';position:absolute;top:-4px;left:-1px;width:7px;height:4px;box-sizing:border-box;border:1px solid #977230;border-bottom:0;border-radius:1px 1px 0 0;background:#ffdc86}
#sffProjectTree ul{list-style:none;padding:0;margin:0}
#sffProjectTree details ul{margin-left:9px;border-left:1px solid var(--vscode-panel-border);padding-left:3px}
#sffProjectTree button{display:flex;align-items:center;gap:4px;color:inherit;width:100%;padding:2px 3px;margin:0;text-align:start;font-size:11px;line-height:15px;min-height:20px;border:1px solid transparent;background:none;box-shadow:none}
#sffProjectTree button>.ikm-project-label{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#sffProjectTree button>.ikm-project-label:has(small){white-space:normal;overflow-wrap:anywhere}
#sffProjectTree .ikm-project-label small{display:block;line-height:1.25;color:var(--vscode-descriptionForeground,var(--vscode-foreground))}
#sffProjectTree button:hover{background:var(--vscode-list-hoverBackground)}
#sffProjectTree button[aria-current]{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}
#sffProjectTree button[aria-disabled=true]{color:var(--vscode-disabledForeground);cursor:default}
#sffProjectTree button[aria-disabled=true] .ikm-project-glyph{opacity:.55}
body.vscode-high-contrast #sffProjectTree button[aria-disabled=true]:not(#ikm-a):not(#ikm-b):not(#ikm-c):not(#ikm-d){color:var(--vscode-disabledForeground,GrayText)!important;opacity:1!important;border:1px dashed var(--vscode-disabledForeground,GrayText)!important}
#sffProjectTree summary:focus-visible,#sffProjectTree button:focus-visible,#sffProjectTabs button:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
#sffProjectTree .ikm-project-glyph{flex:none;width:14px;height:14px;line-height:14px}#sffProjectTree .ikm-project-glyph svg{display:block;width:14px;height:14px;pointer-events:none}
@media(forced-colors:active){#sffProjectTabs button[aria-selected=true]{border-top-color:Highlight}#sffProjectTree button[aria-current]{outline:1px solid Highlight}#sffProjectTree .ikm-project-folder,#sffProjectTree .ikm-project-folder::before{background:Canvas;border-color:CanvasText}#sffProjectTree .ikm-project-chevron{forced-color-adjust:none;color:CanvasText}body #sffProjectTree button[aria-disabled=true]:not(#ikm-a):not(#ikm-b):not(#ikm-c):not(#ikm-d):not(#ikm-e){color:GrayText!important;border:1px dashed GrayText!important;opacity:1!important;forced-color-adjust:none}}
`.replaceAll('#sffProjectTree','#'+treeId).replaceAll('#sffProjectTabs','#'+tabsId);
}

function renderTree(tree, model, art, activate) {
  const expanded = new Map([...tree.querySelectorAll('details[data-project-group]')].map(group => [group.dataset.projectGroup,group.open]));
  const items = [];
  tree.replaceChildren();
  if (!model) return items;
  if (model.reason) { tree.textContent = model.reason; return items; }
  const iconFor = row => row.kind === 'text' ? (row.name.toLowerCase().endsWith('.def') ? 'def' : 'code') : row.kind === 'config' ? 'code' : row.kind;
  const elements = group => model.rows.filter(row => row.group === group);
  function addRows(parent, rows) {
    if (!rows.length) return;
    const list = document.createElement('ul');
    for (const row of rows) {
      const li = document.createElement('li'), button = document.createElement('button');
      button.type = 'button'; button.dataset[row.domKey || 'projectRow'] = row.id;
      button.setAttribute('aria-label', row.accessibleName || row.name);
      button.title = row.problem || row.tooltip || row.label + ' · ' + row.relative;
      if (row.problem) {
        button.setAttribute('aria-disabled','true');
        button.setAttribute('aria-description',row.problem);
      }
      if (row.current) button.setAttribute('aria-current','page');
      const icon = document.createElement('span'); icon.className='ikm-project-glyph'; icon.setAttribute('aria-hidden','true'); icon.innerHTML=art[iconFor(row)] || '';
      const label = document.createElement('span'); label.className='ikm-project-label';
      label.textContent=(row.caption || row.name)+(row.problem?' (unavailable)':'');
      if (row.detail) {
        const detail = document.createElement('small'); detail.textContent=row.detail+(row.problem?' · '+row.problem:'');
        label.append(detail);
      }
      button.append(icon,label);
      button.onclick = () => { if (!row.problem) activate(row); };
      li.append(button); list.append(li); items.push(button);
    }
    parent.append(list);
  }
  addRows(tree, elements('definition'));
  for (const group of ['files','states']) {
    const rows = elements(group);
    if (!rows.length) continue;
    const details = document.createElement('details'), summary = document.createElement('summary');
    details.dataset.projectGroup=group; details.open=expanded.get(group)!==false;
    const chevron=document.createElement('span'),folder=document.createElement('span'),caption=document.createElement('span');
    chevron.className='ikm-project-chevron'; folder.className='ikm-project-folder';
    chevron.setAttribute('aria-hidden','true'); folder.setAttribute('aria-hidden','true'); caption.textContent=group;
    summary.append(chevron,folder,caption); details.append(summary); addRows(details,rows); tree.append(details);
  }
  return items;
}

const TREE_ART = Object.fromEntries(['def','code','air','sff','snd'].map(key=>[key,ICONS[key]]));

function mount(model, type, post, art, options, renderTree) {
  const rail = document.querySelector(options.rail);
  if (!rail || (options.required && !rail.hasAttribute(options.required))) return;
  rail.dataset.projectExplorer = '';
  const tree = document.createElement('div'), tabs = document.createElement('div');
  tree.id = 'sffProjectTree'; tree.setAttribute('role','region'); tree.setAttribute('aria-label','Character project explorer');
  tabs.id = 'sffProjectTabs'; tabs.setAttribute('role','tablist'); tabs.setAttribute('aria-label',options.label);
  let items = [];
  function render(next) {
    const focused = tree.contains(document.activeElement), scroll = tree.scrollTop;
    model = next;
    items = renderTree(tree,next,art,row=>post({type,binding:next.binding,id:row.id}));
    tree.scrollTop=scroll;
    if (focused) tabs.querySelector('[aria-selected=true]')?.focus({preventScroll:true});
  }
  render(model);
  const modes = ['editor','project'];
  const scrolls = { editor: 0, project: 0 };
  const unfinished = () => options.guard === 'sff' ? Boolean(globalThis.ikemenSffUnfinishedFields?.().length) :
    options.guard === 'air' ? (globalThis.ikemenCanLeaveAsset?.() === false || globalThis.ikemenIsBusy?.() === true) :
    options.guard === 'snd' && Boolean(document.getElementById('sndVoiceDrawer'));
  const warn = () => {
    if (options.guard === 'sff') globalThis.ikemenSffWarnUnfinishedFields?.();
    if (options.guard === 'air') {
      const notice = document.getElementById('timelineStatus');
      if (notice) notice.textContent = 'Finish or revert the current AIR draft before switching the sidebar.';
    }
  };
  function select(mode, focus) {
    const previous = rail.dataset.projectMode;
    if (previous === 'editor' && mode === 'project' && unfinished()) {
      warn();
      return;
    }
    if (previous) scrolls[previous] = rail.scrollTop;
    const project = mode === 'project';
    rail.dataset.projectMode = mode;
    tree.hidden = !project;
    for (const button of tabs.children) {
      const active = button.dataset.projectMode === mode;
      button.setAttribute('aria-selected',String(active)); button.tabIndex=active?0:-1;
      if (active && focus) button.focus({preventScroll:true});
    }
    rail.scrollTop = scrolls[mode];
  }
  for (const mode of modes) {
    const button=document.createElement('button');
    button.type='button'; button.dataset.projectMode=mode; button.setAttribute('role','tab');
    button.textContent=mode==='editor'?'Editor':'Project explorer';
    if (mode==='project') button.setAttribute('aria-controls',tree.id);
    button.onpointerdown=event=>{
      if (mode === 'project' && unfinished()) event.preventDefault();
    };
    button.onclick=()=>select(mode,false);
    button.onkeydown=event=>{
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      select(event.key==='Home'?'editor':event.key==='End'?'project':mode==='editor'?'project':'editor',true);
    };
    tabs.append(button);
  }
  tree.addEventListener('keydown',event=>{
    if (!['ArrowUp','ArrowDown','Home','End'].includes(event.key)) return;
    const visible=items.filter(button=>!button.closest('details:not([open])') && button.getClientRects().length);
    const at=visible.indexOf(event.target);
    if (at<0) return;
    event.preventDefault();
    visible[event.key==='Home'?0:event.key==='End'?visible.length-1:Math.min(visible.length-1,Math.max(0,at+(event.key==='ArrowDown'?1:-1)))].focus();
  });
  rail.append(tree,tabs); select('editor',false);
  const stickyScope = rail.id === 'left1' || Boolean(rail.closest('#left1'));
  let stickyFrame = 0;
  const revealFocused = source => {
    stickyFrame = 0;
    if (!stickyScope || rail.dataset.projectMode !== 'editor' || tabs.hidden || !tabs.getClientRects().length) return;
    let active = null;
    for (const node of [source, document.activeElement]) {
      if (node instanceof Element && rail.contains(node) && node !== tabs && !tabs.contains(node)) { active = node; break; }
    }
    if (!active) return;
    const bar = tabs.getBoundingClientRect();
    const box = active.getBoundingClientRect();
    const cover = box.bottom - bar.top + 2;
    if (cover <= 0) return;
    const delta = Math.min(cover, Math.max(0, box.top - rail.getBoundingClientRect().top));
    if (delta > 0) rail.scrollTop += delta;
  };
  rail.addEventListener('focusin', event => {
    if (!stickyScope || rail.dataset.projectMode !== 'editor') return;
    if (stickyFrame) cancelAnimationFrame(stickyFrame);
    revealFocused(event.target);
    stickyFrame = requestAnimationFrame(() => revealFocused(document.activeElement));
  });
  const syncAvailability = () => {
    if (!options.availableSelector) return;
    const available = Boolean(model) && rail.matches(options.availableSelector);
    if (!available && (tree.contains(document.activeElement) || tabs.contains(document.activeElement))) {
      rail.querySelector(':scope > summary')?.focus({preventScroll:true});
    }
    rail.toggleAttribute('data-project-explorer',available);
    tabs.hidden = !available;
    tree.hidden = !available || rail.dataset.projectMode !== 'project';
  };
  if (options.availableSelector) {
    const observer = new MutationObserver(syncAvailability);
    observer.observe(document.body,{attributes:true,attributeFilter:['data-palette-route','data-palette-group']});
    observer.observe(rail,{attributes:true,attributeFilter:['open','hidden']});
    syncAvailability();
  }
  if (options.projectionEvent) document.addEventListener(options.projectionEvent,({detail})=>{
    render(detail);
    syncAvailability();
  });
  window.addEventListener('message',({data})=>{
    if (data?.type===options.focusMessage && data.binding===model?.binding) document.getElementById(options.canvas)?.focus();
  });
}

function clientScript(model, options = {}) {
  const settings = { rail: '#left1', required: 'data-sff-sprite-inspector', guard: 'sff',
    focusMessage: 'sffProjectExplorerFocus', canvas: 'canvas', label: 'Sprite sidebar view', ...options };
  const args = JSON.stringify(options.message || MESSAGE) + ',message=>vscode.postMessage(message),' +
    JSON.stringify(TREE_ART) + ',' + JSON.stringify(settings) + ',' + renderTree.toString();
  if (options.startOnProjection) {
    return ';(()=>{const mount=' + mount.toString() + ',event=' + JSON.stringify(options.projectionEvent) +
      ';const boot=({detail})=>{if(!detail)return;document.removeEventListener(event,boot);mount(detail,' + args +
      ')};document.addEventListener(event,boot)})();';
  }
  return ';(' + mount.toString() + ')(' + JSON.stringify(model).replace(/</g,'\\u003c') + ',' + args + ');';
}

module.exports = { MESSAGE, fileStamp, snapshot, projection, choose, openText, style, clientScript, renderTree, TREE_ART };
