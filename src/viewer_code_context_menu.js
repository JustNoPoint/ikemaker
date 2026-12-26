'use strict';

// Draft context menu for the standalone Text Editor Viewer. It only calls the draft editor's own
// Undo/Redo/commit functions, so it shares that history and never writes the native document.
// Cut, Copy and Paste ask the extension host for the clipboard, only when one of them is chosen.
const style = `
#draftEditor #draftContextMenu { position:fixed;z-index:80;min-width:150px;padding:3px;display:flex;flex-direction:column;
  box-sizing:border-box;max-height:100vh;overflow:auto;
  color:var(--vscode-menu-foreground,var(--vscode-foreground));background:var(--vscode-menu-background,var(--vscode-editor-background));
  border:1px solid var(--vscode-menu-border,var(--vscode-panel-border,#808080));box-shadow:0 2px 8px var(--vscode-widget-shadow,rgba(0,0,0,.36)); }
#draftEditor #draftContextMenu[hidden] { display:none; }
#draftEditor #draftContextMenu button { flex:none;text-align:start;width:100%;border:1px solid transparent;background:transparent;color:inherit;padding:2px 14px; }
#draftEditor #draftContextMenu button:focus,#draftEditor #draftContextMenu button:hover:not(:disabled) { outline:none;
  color:var(--vscode-menu-selectionForeground,var(--vscode-list-activeSelectionForeground,inherit));
  background:var(--vscode-menu-selectionBackground,var(--vscode-list-activeSelectionBackground,rgba(128,128,128,.25))); }
#draftEditor #draftContextMenu button:disabled { color:var(--vscode-disabledForeground,GrayText);cursor:default; }
#draftEditor #draftNativeHelp { position:fixed;z-index:81;inset:0;margin:auto;width:min(380px,calc(100vw - 16px));height:fit-content;
  max-height:calc(100vh - 16px);display:flex;flex-direction:column;gap:6px;box-sizing:border-box;padding:8px 10px;font-size:12px;
  line-height:1.4;color:var(--vscode-foreground);background:var(--vscode-editorWidget-background,var(--vscode-editor-background));
  border:1px solid var(--vscode-widget-border,var(--vscode-panel-border,#808080));box-shadow:0 2px 8px var(--vscode-widget-shadow,rgba(0,0,0,.36)); }
#draftEditor #draftNativeHelp[hidden] { display:none; }
#draftEditor #draftNativeHelp h2 { flex:none;margin:0;font-size:13px; }
#draftEditor #draftNativeHelp p { margin:0 0 4px; }
#draftEditor #draftNativeList { flex:1 1 auto;min-height:0;overflow:auto; }
#draftEditor #draftNativeHelp ul { margin:0 0 4px;padding-inline-start:18px; }
#draftEditor #draftNativeHelp .row { flex:none;display:flex;gap:6px;flex-wrap:wrap; }
@media(forced-colors:active) {
  #draftEditor #draftNativeHelp { border-color:CanvasText; }
  #draftEditor #draftContextMenu { border-color:CanvasText; }
  #draftEditor #draftContextMenu button:focus { outline:2px solid Highlight;outline-offset:-2px; }
}
`;

// Actions only the VS Code text editor has. They are listed and explained, never imitated or run from here; the one
// button is the usual handoff of this exact selection.
function nativeHelp(area, api) {
  const host = document.getElementById('draftEditor');
  const dialog = document.createElement('div');
  dialog.id = 'draftNativeHelp';
  dialog.hidden = true;
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'draftNativeTitle');
  dialog.setAttribute('aria-describedby', 'draftNativeHow');
  const add = (parent, tag, text, id) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (id) node.id = id;
    parent.appendChild(node);
    return node;
  };
  add(dialog, 'h2', 'Native VS Code actions', 'draftNativeTitle');
  add(dialog, 'p', 'These run in the VS Code text editor, not here. Open this selection there, then press Shift+F10 (or right-click).', 'draftNativeHow');
  const body = add(dialog, 'div', '', 'draftNativeList');
  body.tabIndex = 0;
  body.setAttribute('role', 'group');
  body.setAttribute('aria-label', 'Actions available in the text editor');
  // The editor's own fix for an underlined problem. It is a different command from the chat Fix listed below.
  add(body, 'p', 'Fix an underlined warning: Quick Fix (Ctrl+.). Select the underlined text, then press Ctrl+. in the ' +
    'text editor. IKeMaker entries there include Explain IKEMEN diagnostic.', 'draftNativeQuickFix');
  const list = add(body, 'ul');
  const rename = add(list, 'li', 'Rename Symbol: F2');
  for (const line of ['Change All Occurrences: Ctrl+F2', 'Refactor: Ctrl+Shift+R', 'Dictation: Ctrl+Alt+V',
      'Inline Chat: Ctrl+I', 'Explain, Fix and Code Review (chat actions; this Fix is not Quick Fix)', 'Command Palette: Ctrl+Shift+P']) add(list, 'li', line);
  add(body, 'p', 'IKeMaker groups in that menu: Navigate; Edit & Insert; Preview & Visual Editors; Validate & Safety; ' +
    'Character / Stage / Screenpack; Project & Run.');
  add(body, 'p', 'What appears depends on your VS Code setup, extensions and the file.');
  const row = add(dialog, 'div');
  row.className = 'row';
  const open = add(row, 'button', 'Open selection in VS Code');
  const cancel = add(row, 'button', 'Cancel');
  open.type = cancel.type = 'button';
  host.appendChild(dialog);

  let held = null;
  function close(refocus) {
    if (dialog.hidden) return;
    dialog.hidden = true;
    held = null;
    if (refocus) area.focus({ preventScroll: true });
  }
  open.onclick = () => {
    const was = held;
    const same = was && api.ready() && api.draftId() === was.draftId && area.value === was.value &&
      area.selectionStart === was.start && area.selectionEnd === was.end;
    close(true);
    if (same) api.openNative();
    else api.note('Not opened: the draft or selection changed. Try again.');
  };
  cancel.onclick = () => close(true);
  dialog.addEventListener('keydown', event => {
    const key = event.key;
    event.stopPropagation();
    // A held-down Enter from the menu must not press the button that now has focus.
    if (event.repeat && (key === 'Enter' || key === ' ') || (event.ctrlKey || event.metaKey) && /^[zys]$/i.test(key)) {
      event.preventDefault();
    } else if (key === 'Escape') {
      event.preventDefault();
      close(true);
    } else if (key === 'Tab') {
      event.preventDefault();
      const stops = [body, open, cancel], at = stops.indexOf(document.activeElement);
      stops[(at + (event.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
    }
  });
  document.addEventListener('pointerdown', event => { if (!dialog.contains(event.target)) close(false); }, true);
  new MutationObserver(() => { if (host.hidden) close(false); }).observe(host, { attributes: true, attributeFilter: ['hidden'] });
  return () => {
    if (!api.ready()) return;
    held = { draftId: api.draftId(), value: area.value, start: area.selectionStart, end: area.selectionEnd };
    rename.hidden = api.language() !== 'zss';
    dialog.hidden = false;
    open.focus({ preventScroll: true });
  };
}

function mount(area, api) {
  const host = document.getElementById('draftEditor');
  const menu = document.createElement('div');
  menu.id = 'draftContextMenu';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Draft text actions');
  const actions = [
    ['undo', 'Undo', () => api.canUndo(), () => api.undo()],
    ['redo', 'Redo', () => api.canRedo(), () => api.redo()],
    ['cut', 'Cut', () => area.selectionStart !== area.selectionEnd, () => api.clipboard('cut')],
    ['copy', 'Copy', () => area.selectionStart !== area.selectionEnd, () => api.clipboard('copy')],
    ['paste', 'Paste', () => true, () => api.clipboard('paste')],
    ['delete', 'Delete', () => area.selectionStart !== area.selectionEnd, () => api.remove()],
    ['selectAll', 'Select All', () => area.value.length > 0, () => area.select()],
    ['definition', 'Go to Definition', () => true, () => api.navigate('definition'), 'F12'],
    ['references', 'Go to References', () => true, () => api.navigate('references'), 'Shift+F12'],
    ['findReferences', 'Find All References', () => true, () => api.navigate('references', 'find'), 'Alt+Shift+F12'],
    ['peekDefinition', 'Peek Definition', () => true, () => api.navigate('definition', 'peek'), 'Alt+F12'],
    ['peekReferences', 'Peek References', () => true, () => api.navigate('references', 'peek')],
    ['controllerOptions', 'Insert State Controller with Options…', () => true, () => document.dispatchEvent(new CustomEvent('viewerCodeControllerOptions'))],
    ['structures', 'Insert Structure & Logic…', () => true, () => document.dispatchEvent(new CustomEvent('viewerCodeStructures'))],
    ...(document.getElementById('cnsConvert') ? [['convert', 'Convert to ZSS…', () => true, () => document.dispatchEvent(new CustomEvent('viewerCnsConvert'))]] : []),
    ['openNative', 'Open selection in VS Code', () => true, () => api.openNative()],
    ['nativeActions', 'Native VS Code actions…', () => true, () => showNative()]
  ];
  const showNative = api.nativeHelp(area, api);
  const items = actions.map(([action, label, enabled, run, keys]) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.dataset.action = action;
    item.setAttribute('role', 'menuitem');
    item.tabIndex = -1;
    item.textContent = label;
    if (keys) { item.title = label + ' (' + keys + ')'; item.setAttribute('aria-keyshortcuts', keys); }
    item.addEventListener('click', () => {
      if (menu.hidden || !api.ready() || !enabled()) return;
      close(true);
      run();
    });
    menu.appendChild(item);
    return { item, enabled };
  });
  host.appendChild(menu);

  function close(refocus) {
    if (menu.hidden) return;
    menu.hidden = true;
    if (refocus) area.focus({ preventScroll: true });
  }
  function open(x, y) {
    if (!api.ready()) return;
    // Focusing first keeps the textarea's selection for Escape and for every action.
    area.focus({ preventScroll: true });
    for (const { item, enabled } of items) item.disabled = !enabled();
    menu.hidden = false;
    const box = menu.getBoundingClientRect();
    menu.style.left = Math.max(0, Math.min(x, innerWidth - box.width)) + 'px';
    menu.style.top = Math.max(0, Math.min(y, innerHeight - box.height)) + 'px';
    const first = items.find(({ item }) => !item.disabled);
    if (first) first.item.focus();
    else { menu.tabIndex = -1; menu.focus(); }
  }
  function openAtEditor() {
    const box = area.getBoundingClientRect();
    open(box.left + 12, box.top + 12);
  }

  // Shift+right-click is left alone so the host's own menu stays reachable.
  area.addEventListener('mousedown', event => {
    if (event.button === 2 && !event.shiftKey && api.ready()) event.preventDefault();
  });
  area.addEventListener('contextmenu', event => {
    if (!api.ready() || event.button === 2 && event.shiftKey) return;
    event.preventDefault();
    if (event.button === 2) open(event.clientX, event.clientY);
    else openAtEditor();
  });
  area.addEventListener('keydown', event => {
    if (!(event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey) ||
        event.ctrlKey || event.altKey || event.metaKey || !api.ready()) return;
    event.preventDefault();
    openAtEditor();
  });
  menu.addEventListener('contextmenu', event => event.preventDefault());
  menu.addEventListener('keydown', event => {
    const key = event.key;
    if (event.ctrlKey || event.metaKey) {
      // Clipboard chords go to the draft. Undo/Redo chords must not reach the browser's private history.
      if (/^[cxv]$/i.test(key)) close(true);
      else if (/^[zy]$/i.test(key)) event.preventDefault();
      return;
    }
    if (key === 'Escape' || key === 'Tab') { event.preventDefault(); close(true); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    const usable = items.map(row => row.item).filter(item => !item.disabled);
    if (!usable.length) return;
    const at = usable.indexOf(document.activeElement);
    const next = key === 'Home' ? 0 : key === 'End' ? usable.length - 1 :
      at < 0 ? 0 : (at + (key === 'ArrowDown' ? 1 : -1) + usable.length) % usable.length;
    usable[next].focus();
  });
  document.addEventListener('pointerdown', event => { if (!menu.contains(event.target)) close(false); }, true);
  menu.addEventListener('focusout', event => { if (!menu.contains(event.relatedTarget)) close(false); });
  window.addEventListener('blur', () => close(false));
  window.addEventListener('resize', () => close(true));
  area.addEventListener('scroll', () => close(true));
  new MutationObserver(() => { if (host.hidden) close(false); }).observe(host, { attributes: true, attributeFilter: ['hidden'] });
}

// One clipboard request at a time. Anything that could change what it refers to marks it stale.
function clipboardActions(area, api) {
  let pending = null;
  const changed = () => { if (pending) pending.stale = true; };
  for (const type of ['input', 'pointerdown', 'blur', 'compositionstart']) area.addEventListener(type, changed);
  area.addEventListener('keydown', event => { if (!['Control', 'Meta', 'Shift', 'Alt'].includes(event.key)) changed(); });
  const unchanged = held => !held.stale && api.ready() && api.draftId() === held.draftId && document.activeElement === area &&
    area.value === held.value && area.selectionStart === held.start && area.selectionEnd === held.end &&
    area.selectionDirection === held.direction;
  window.addEventListener('message', ({ data }) => {
    const held = pending;
    if (!held || !data || data.type !== 'moveLabDraftClipboard' || data.generation !== api.generation() ||
        data.requestId !== held.requestId || data.draftId !== held.draftId || api.draftId() !== held.draftId) return;
    pending = null;
    if (!data.ok) return api.note(data.reason);
    if (held.kind === 'copy') return;
    if (!unchanged(held)) return api.note(held.kind === 'cut' ?
      'Copied, but not removed, because the draft, selection or focus changed.' :
      'Nothing was pasted because the draft, selection or focus changed.');
    const insert = held.kind === 'paste' ? data.text : '';
    if (held.kind === 'paste' && !insert) return api.note('The clipboard has no text.');
    const next = held.value.slice(0, held.start) + insert + held.value.slice(held.end);
    if (next.length > api.limit) return api.note('The result is too large for this draft. Nothing was pasted.');
    api.commit(next, held.start + insert.length, held.start + insert.length);
  });
  return kind => {
    const start = area.selectionStart, end = area.selectionEnd;
    if (!api.ready() || kind !== 'paste' && start === end) return;
    const requestId = api.nextRequest(), draftId = api.draftId();
    pending = { kind, requestId, draftId, value: area.value, start, end, direction: area.selectionDirection, stale: false };
    if (kind === 'paste') api.send('moveLabDraftPaste', { draftId, requestId });
    else api.send('moveLabDraftCopy', { draftId, requestId, start, end, text: area.value.slice(start, end) });
  };
}

// The host answers only the newest request; a reply for an older one or another draft is ignored.
function nativeHandoff(area, api) {
  let pending = null;
  window.addEventListener('message', ({ data }) => {
    if (!pending || !data || data.type !== 'moveLabDraftRevealed' || data.generation !== api.generation() ||
        data.requestId !== pending.requestId || data.draftId !== pending.draftId || api.draftId() !== pending.draftId) return;
    pending = null;
    api.note(data.ok ? 'Opened the selection in VS Code. The draft is kept here.' : data.reason);
  });
  return () => {
    if (!api.ready()) return;
    const start = area.selectionStart, end = area.selectionEnd;
    pending = { requestId: api.nextRequest(), draftId: api.draftId() };
    api.send('moveLabDraftReveal', { ...pending, start, end, direction: area.selectionDirection || 'none', text: area.value.slice(start, end) });
  };
}

function clientScript(limit) {
  const handoff = '(' + nativeHandoff.toString() + ')(area,{ready:()=>Boolean(draft)&&!closing&&!composing,' +
    'draftId:()=>draft?.draftId,generation:()=>generation,nextRequest:()=>++requestSequence,send,note})';
  const clipboard = '(' + clipboardActions.toString() + ')(area,{ready:()=>Boolean(draft)&&!closing&&!composing,' +
    'draftId:()=>draft?.draftId,generation:()=>generation,nextRequest:()=>++requestSequence,send,note,commit,limit:' + Number(limit) + '})';
  const navigate = require('./viewer_code_navigation').clientScript();
  return '(' + mount.toString() + ')(area,{navigate:' + navigate + ',nativeHelp:' + nativeHelp.toString() +
    ',draftId:()=>draft?.draftId,language:()=>draft?.languageId,note,openNative:' + handoff + ',clipboard:' + clipboard + ',ready:()=>Boolean(draft)&&!closing&&!composing,' +
    'canUndo:()=>hist.length>0,canRedo:()=>redoStack.length>0,undo,redo,' +
    'remove:()=>{const s=area.selectionStart,e=area.selectionEnd;if(s!==e)commit(area.value.slice(0,s)+area.value.slice(e),s,s)}});';
}

module.exports = { style, clientScript };
