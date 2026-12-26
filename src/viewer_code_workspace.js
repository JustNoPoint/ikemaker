'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chooseCharacterDef, isCharacterDef } = require('./character_picker');
const { resolveAssigned } = require('./related_work');
const { flatten, parseCodeStructure } = require('./code_structure_model');
const { createViewerCodeHost, readSource, sameSource, MAX_DEF_BYTES } = require('./viewer_code_host');
const { MAX_PATCH_BYTES, MAX_SOURCE_BYTES } = require('./reviewed_workspace_patch_writer');
const editor = require('./move_lab_code_editor');
const header = require('./shared_workspace_header');
const chrome = require('./viewer_code_header');
const panes = require('./viewer_code_panes');
const projectFiles = require('./viewer_code_files');
const clientSession = require('./viewer_code_client_session');
const movement = require('./viewer_code_movement');
const entityHeader = require('./entity_header');
const { protect } = require('./webview_policy');
const { createViewerCodeLiveHost } = require('./viewer_code_live_host');
const liveClient = require('./viewer_code_live_client');
const fileTools = require('./viewer_code_file_tools');
const { createCustomEditorOpener } = require('./viewer_code_custom_editor');

const convert = require('./viewer_code_convert');

const COMMAND = 'ikemen.viewerCode.open';
// binding.kind is absent for .zss/.cns code; 'def' (self-owned DEF), 'assigned' (text a verified DEF lists) and 'text'
// (ownerless) are plain live text with no code features.
const convertible = binding => !binding.kind && /\.cns$/i.test(binding.filename);
const eligible = filename => /\.(zss|cns)$/i.test(filename || '');
const exactPath = filename => process.platform === 'win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename);
const normalize = text => text.replace(/\r\n|\r/g, '\n');
const escape = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const onlyType = (message, type) => message?.type === type && Object.keys(message).length === 1;

function linesOf(text) {
  const starts = [0];
  const breaks = /\r\n|\n|\r/g;
  for (let match; (match = breaks.exec(text));) starts.push(breaks.lastIndex);
  return {
    offset(position) {
      const { line, character } = position;
      if (!Number.isInteger(line) || line < 0 || line >= starts.length ||
          !Number.isInteger(character) || character < 0) return -1;
      const start = starts[line];
      let end = starts[line + 1] ?? text.length;
      if (line + 1 < starts.length) {
        end--;
        if (text[end] === '\n' && text[end - 1] === '\r') end--;
      }
      return character <= end - start ? start + character : -1;
    },
    count: starts.length
  };
}

function validRange(range, text) {
  return range.start >= 0 && range.end > range.start &&
    !(range.start === 0 && range.end === text.length) &&
    Buffer.byteLength(text.slice(range.start, range.end)) <= MAX_PATCH_BYTES;
}

function inspectDef(vscode, filename) {
  if (vscode.workspace.isTrusted !== true) throw Error('Trust the workspace before opening the Text Editor Viewer.');
  if (vscode.workspace.textDocuments.some(document => document.fileName &&
      exactPath(document.fileName) === exactPath(filename) && document.isDirty)) {
    throw Error('Save or revert the chosen Character DEF before opening its connected text.');
  }
  return readSource(filename, MAX_DEF_BYTES, 'The owner DEF');
}

function nativeDocument(vscode, filename) {
  return vscode.workspace.textDocuments.find(doc => doc.fileName && !doc.isClosed && exactPath(doc.fileName) === exactPath(filename));
}

async function openNative(vscode, filename, line, assertCurrent, resume = false, column = 0) {
  assertCurrent();
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filename));
  assertCurrent();
  if (!document.fileName || exactPath(document.fileName) !== exactPath(filename) || document.isClosed) {
    throw Error('The exact native text document is unavailable.');
  }
  if (resume) {
    const viewColumn = require('./viewer_code_native_return')(vscode, document);
    if (viewColumn) return vscode.window.showTextDocument(document, { viewColumn, preview: false });
  }
  if (!Number.isInteger(line) || line < 0 || line >= linesOf(document.getText()).count) {
    throw Error('The selected source line changed. Open the file from Explorer or choose a new range.');
  }
  return vscode.window.showTextDocument(document, {
    preview: false, selection: new vscode.Range(line, column, line, column)
  });
}

async function chooseBinding(vscode, live, connected, unlisted = () => []) {
  if (vscode.workspace.isTrusted !== true) throw Error('Trust the workspace before opening the Text Editor Viewer.');
  const active = connected ? null : vscode.window.activeTextEditor, document = active?.document;
  const selection = document && eligible(document.fileName) && document.uri.scheme === 'file' &&
    (live || !document.isDirty) && active.selection && !active.selection.isEmpty && active.selections?.length === 1
    ? { filename: document.fileName, version: document.version, start: active.selection.start, end: active.selection.end } : null;
  const defPath = connected?.defPath || await chooseCharacterDef(document?.uri, { acceptExplicitSeed: false, title: 'Text Editor Viewer — choose Character DEF' });
  if (!defPath) return null;
  const def = inspectDef(vscode, defPath);
  const assigned = [...new Map(resolveAssigned(defPath, def.text).code.filter(filename => eligible(filename) &&
    fs.existsSync(filename)).map(filename => [exactPath(filename), filename])).values()];
  // Files made with New stay outside the DEF until the author lists them; they are offered, and named as such.
  const outside = (connected?.unlisted ? [connected.filename] : unlisted(defPath)).filter(filename => eligible(filename) && !assigned.some(row => exactPath(row) === exactPath(filename)));
  assigned.push(...outside);
  if (!assigned.length) throw Error('The chosen Character DEF has no available .zss or .cns assignments.');
  const fromSelection = selection && assigned.find(filename => exactPath(filename) === exactPath(selection.filename));
  const chosen = connected?.filename || fromSelection || (await vscode.window.showQuickPick(assigned.map(filename => ({
    label: path.basename(filename), description: filename, filename, ...(outside.includes(filename) ? { detail: 'Not listed in ' + path.basename(defPath) + ' yet' } : {})
  })), { title: 'Choose connected code file', matchOnDescription: true }))?.filename;
  if (!assigned.includes(chosen)) return null;
  if (!sameSource(def, inspectDef(vscode, defPath))) throw Error('The chosen DEF changed. Pick the connected file again.');
  const source = readSource(chosen, MAX_SOURCE_BYTES, 'The assigned code file');
  const open = nativeDocument(vscode, chosen);
  // Live typing works on the open document, unsaved changes included; positions are those of its text.
  const text = live && open ? open.getText() : source.text;
  const lines = linesOf(text);
  let structure;
  const outline = () => structure ??= parseCodeStructure(normalize(text), path.extname(chosen).slice(1), chosen);
  let range = connected?.range, line = connected?.line;
  if (fromSelection) {
    if (open !== document || open.version !== selection.version ||
        !live && (open.isDirty || normalize(open.getText()) !== normalize(source.text))) throw Error('The selected native text changed. Select the range again.');
    range = { start: lines.offset(selection.start), end: lines.offset(selection.end) };
    line = selection.start.line;
  }
  function lineRange(first, last) {
    const end = lines.offset({ line: last + 1, character: 0 });
    return { start: lines.offset({ line: first, character: 0 }), end: end < 0 ? text.length : end };
  }
  if (!range || !validRange(range, text)) {
    const candidates = flatten(outline())
      .filter(node => ['state', 'function', 'controller'].includes(node.kind))
      .map(node => ({ label: node.title, description: 'Lines ' + (node.startLine + 1) + '–' + (node.endLine + 1),
        line: node.startLine, range: lineRange(node.startLine, node.endLine) }))
      .filter(candidate => validRange(candidate.range, text));
    const custom = { label: 'Choose line range…', detail: 'Enter the first and last line numbers.' };
    const native = { label: 'Open Full Text in VS Code', detail: 'Use the native editor for the whole file.', line: line ?? 0 };
    const picked = await vscode.window.showQuickPick([...candidates, custom, native], { title: 'Choose an outline block, line range, or full text' });
    if (picked === custom) {
      function enteredRange(value) {
        const match = /^(\d+)\s*-\s*(\d+)$/.exec(String(value).trim());
        if (!match) return null;
        const first = Number(match[1]), last = Number(match[2]);
        if (first < 1 || last < first || last > lines.count) return null;
        const proposed = lineRange(first - 1, last - 1);
        return validRange(proposed, text) ? { range: proposed, line: first - 1 } : null;
      }
      const value = await vscode.window.showInputBox({
        title: 'Choose connected code lines', prompt: 'First–last line numbers, for example 2-6',
        validateInput: value => enteredRange(value) ? undefined : 'Enter a nonempty in-file range below the size limit. Use Open Full Text for the entire file.'
      });
      const entered = enteredRange(value);
      if (!entered) return null;
      ({ range, line } = entered);
    } else {
      if (picked !== native && !candidates.includes(picked)) return null;
      ({ range, line } = picked);
    }
  }
  const assertOwnerCurrent = () => {
    if (!sameSource(def, inspectDef(vscode, defPath))) throw Error('The Character DEF or connected source changed. Reopen the exact source.');
  };
  const assertCurrent = () => {
    assertOwnerCurrent();
    // Live typing and saving change the file; the owner and the file's existence are what must still hold.
    if (live ? !fs.existsSync(chosen) : !sameSource(source, readSource(chosen, MAX_SOURCE_BYTES, 'The assigned code file'))) {
      throw Error('The Character DEF or connected source changed. Reopen the exact source.');
    }
  };
  assertCurrent();
  const assertOutlineCurrent = () => {
    assertCurrent();
    const current = nativeDocument(vscode, chosen);
    if (live ? normalize(current ? current.getText() : readSource(chosen, MAX_SOURCE_BYTES, 'The assigned code file').text) !== normalize(text) :
        current && (current.isDirty !== false || normalize(current.getText()) !== normalize(source.text))) {
      throw Error('The native code buffer changed. Save or revert it before using the exact source outline.');
    }
  };
  const project = live ? require('./viewer_project_explorer') : null;
  const projectMedia = project?.snapshot({available:true,defPath,defHash:def.hash},project.fileStamp,'text');
  return { defPath, filename: chosen, unlisted: outside.includes(chosen), range, line, assertCurrent, assertOwnerCurrent, assertOutlineCurrent,
    expected: range ? text.slice(range.start, range.end) : undefined,
    outline: range ? panes.sourceOutline(outline(), text, range, lines.offset, live ? chosen : undefined) : [],
    assignments: resolveAssigned(defPath, def.text),
    files: projectFiles.assignedFiles(defPath, def.text), ...(projectMedia ? {projectMedia,
      projectMediaBinding:require('node:crypto').randomUUID()} : {}) };
}

// The exact full document of one ordinary text file, typed live. A .def is its own verified owner ('def'); another file is
// 'assigned' only when the explicit ownerDef is saved, readable and lists it, and is otherwise ownerless 'text' that never
// infers a character. Links, folders, binary or non-UTF-8 files and files over the live byte limit are refused.
function inspectText(filename) {
  const stat = fs.lstatSync(filename);
  if (stat.isSymbolicLink() || !stat.isFile()) throw Error('Choose a regular text file, not a link or folder.');
  const source = readSource(filename, MAX_PATCH_BYTES, 'The text file');
  if (source.text.includes('\0')) throw Error('The Text Editor Viewer opens text files, not binary files.');
  return source;
}

function chooseTextBinding(vscode, live, target, ownerDef) {
  if (!live) throw Error('Text files open in the live Text Editor Viewer only.');
  if (vscode.workspace.isTrusted !== true) throw Error('Trust the workspace before opening the Text Editor Viewer.');
  if (typeof target !== 'string' || !path.isAbsolute(target)) throw Error('Choose an exact local file.');
  const filename = path.resolve(target);
  const source = inspectText(filename);
  const isDef = /\.def$/i.test(filename) && isCharacterDef(filename);
  let kind = isDef ? 'def' : 'text', defPath = isDef ? filename : '', owner, files = [], assignments = { def: '', code: [] };
  if (!isDef && ownerDef) {
    defPath = path.resolve(ownerDef);
    if (!/\.def$/i.test(defPath)) throw Error('The owner must be a Character DEF.');
    owner = inspectDef(vscode, defPath);
    files = projectFiles.assignedFiles(defPath, owner.text);
    if (!files.some(row => row.real && !row.problem && exactPath(row.filename) === exactPath(filename))) {
      throw Error('The Character DEF does not assign this file.');
    }
    kind = 'assigned';
    assignments = resolveAssigned(defPath, owner.text);
  }
  // Live typing works on the open document, unsaved changes included.
  const open = nativeDocument(vscode, filename);
  const text = open ? open.getText() : source.text;
  if (Buffer.byteLength(text) > MAX_PATCH_BYTES || text.includes('\0')) {
    throw Error('The Text Editor Viewer needs a text file of at most ' + MAX_PATCH_BYTES + ' bytes.');
  }
  if (kind === 'def') {
    files = projectFiles.assignedFiles(filename, text);
    assignments = resolveAssigned(filename, text);
  }
  const assertOwnerCurrent = () => {
    if (kind === 'def' && source.hash !== inspectDef(vscode, filename).hash) {
      throw Error('The Character DEF changed. Reopen it before using its assigned files.');
    }
    if (owner && !sameSource(owner, inspectDef(vscode, defPath))) throw Error('The Character DEF changed. Reopen the exact source.');
  };
  const assertCurrent = () => {
    if (kind === 'assigned') assertOwnerCurrent();
    const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
    if (!stat?.isFile() || stat.isSymbolicLink()) throw Error('The text file changed or is unavailable. Reopen the exact source.');
  };
  assertCurrent();
  return { kind, ownerless: kind === 'text', defPath, filename, unlisted: false, range: { start: 0, end: text.length }, line: 0,
    assertCurrent, assertOwnerCurrent, assertOutlineCurrent: assertCurrent, expected: text, outline: [], assignments, files };
}

// The LIVE Outline is rebuilt from the open document, unsaved text included, once changes pause: never per key.
// A row is only good for the build, document and version it came from.
const OUTLINE_QUIET_MS = 400;
function createLiveOutline(vscode, binding, post) {
  let built = null, revision = 0, timer = null, stopped = false;
  function publish() {
    clearTimeout(timer);
    timer = null;
    const document = nativeDocument(vscode, binding.filename);
    if (stopped || !document) return;
    const text = document.getText(), lines = linesOf(text);
    // Without the linked lines at their known place every row is a native jump.
    const linked = text.slice(binding.range.start, binding.range.end) === binding.expected;
    const tree = parseCodeStructure(normalize(text), path.extname(binding.filename).slice(1), binding.filename);
    built = { revision: ++revision, document, version: document.version,
      rows: panes.sourceOutline(tree, text, linked ? binding.range : { start: 0, end: 0 }, lines.offset, binding.filename) };
    // Posted from a timer: a page that is reloading or gone just misses this build and gets one when it is ready.
    Promise.resolve(post({ type: panes.updateType, revision, rows: built.rows,
      text: linked ? normalize(binding.expected).replace(/\n+$/, '') : null })).catch(() => {});
  }
  const subscription = vscode.workspace.onDidChangeTextDocument?.(event => {
    if (stopped || !event.document?.fileName || exactPath(event.document.fileName) !== exactPath(binding.filename) ||
        event.contentChanges && !event.contentChanges.length) return;
    clearTimeout(timer);
    timer = setTimeout(publish, OUTLINE_QUIET_MS);
  });
  return {
    publish,
    // The row asked for and a check that nothing has changed since, or a refusal after rebuilding.
    resolve(message) {
      const held = built;
      const current = () => !stopped && built === held && held.document.isClosed !== true &&
        nativeDocument(vscode, binding.filename) === held.document && held.document.version === held.version;
      const stale = 'The outline changed with the document. Choose the block again.';
      if (!held || message.revision !== held.revision || !current() || held.rows[message.id]?.id !== message.id) {
        publish();
        throw Error(stale);
      }
      return { row:held.rows[message.id], line: held.rows[message.id].line, check: () => { if (!current()) throw Error(stale); } };
    },
    dispose() {
      stopped = true;
      clearTimeout(timer);
      subscription?.dispose();
    }
  };
}

function shell(binding, resourceSource, live, swappedPanes, autoSuggest) {
  const utilityStrip = live ? require('./utility_strip') : null;
  const statusRow = live ? require('./viewer_code_status') : null;
  return protect(`<!doctype html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Text Editor Viewer</title><style>
${binding.kind ? '#liveBar #liveSwitch, #codeReferenceToggle, #draftCmdSuggest, #draftCmdHover, #draftCmdSignature, #draftCmdNextProblem, #draftAutoSuggest, #draftCmdComment { display:none!important; }' : ''}
${chrome.style}
${require('./viewer_code_surface').style}
${require('./viewer_code_context_menu').style}
${panes.style}
${projectFiles.style}
${live ? projectFiles.liveStyle() + require('./viewer_code_pane_swap').style : ''}
${require('./viewer_code_catalog').style}
${live ? require('./viewer_code_recipe_client').style + require('./viewer_code_usage_client').style : ''}
${require('./viewer_code_navigation').style}
${utilityStrip?.styles() || ''}
/* Above the live draft editor (60) when utilities overflow. */
#ikmUtilityStrip .ikm-us-pop { z-index: 61; }
${statusRow?.styles() || ''}
${live && convertible(binding) ? convert.style : ''}
${live ? fileTools.style + require('./viewer_code_tab_strip').style : ''}
body{height:100vh;display:flex;flex-direction:column;color:var(--vscode-foreground);background:var(--vscode-editor-background);font:13px var(--vscode-font-family,Segoe UI,sans-serif)}
main{padding:6px 8px;min-width:0;min-height:0;display:flex;flex-direction:column;flex:1;overflow:auto}.code-context{flex:none;color:var(--vscode-descriptionForeground,var(--vscode-foreground));overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin:1px 0}
.code-actions{flex:none;display:flex;flex-wrap:wrap;gap:6px;margin:2px 0 3px}
#moveLabStatus:empty{display:none}
button{color:var(--vscode-button-secondaryForeground);background:var(--vscode-button-secondaryBackground);border:1px solid var(--vscode-contrastBorder,transparent);padding:2px 7px}
button:hover:not(:disabled){background:var(--vscode-button-secondaryHoverBackground)}
#draftEditor{position:static!important;flex:1 0 220px;min-height:220px;margin-top:4px}
main:has(#draftEditor:not([hidden])) .code-actions{display:none}
#draftEditor input{color:var(--vscode-input-foreground,var(--vscode-foreground));background:var(--vscode-input-background,var(--vscode-editor-background));border:1px solid var(--vscode-input-border,var(--vscode-panel-border))}

</style></head><body>${chrome.html(binding)}
${live ? require('./viewer_code_tab_strip').html : ''}
<main><div class="code-context-row">
<button type="button" id="codeOutlineToggle" aria-expanded="false" aria-controls="codeOutline">Outline</button>
<span class="code-context"${live ? ' id="codeContextLine"' : ''} title="${escape(binding.filename)}"><strong>${escape(path.basename(binding.filename))}</strong> · Line ${binding.line + 1}</span>
<span class="code-context"${live ? ' id="codeTabOwner"' : ''} title="${escape(binding.defPath)}">${escape(path.basename(binding.defPath))}</span>
<details><summary>Paths</summary><dl class="code-paths"><dt>Character DEF</dt><dd>${escape(binding.defPath || 'None: this file has no verified Character DEF')}</dd><dt>Code file</dt><dd>${escape(binding.filename)}</dd></dl></details>
<button type="button" id="openFullTextNative">Open Full Text in VS Code</button>
${movement.MARKUP}
<button type="button" id="codeReferenceToggle" aria-expanded="false" aria-controls="codeReference">Reference</button></div>
<div id="moveLabStatus" role="status" aria-live="polite"></div>
<div class="code-panes">${live ? panes.liveOutlines : panes.outlines}<div class="code-pane-center"><div class="code-actions"><button id="editInViewer" disabled>Edit code range</button></div>
${live ? liveClient.MARKUP : ''}${editor.panelHtml({ sourceLabel: 'Code range', fileTools: live ? fileTools.markup + (convertible(binding) ? convert.button : '') : '' })}</div>${panes.referencePane(live)}</div></main>
${live && convertible(binding) ? convert.markup : ''}
${utilityStrip?.html() || ''}
${statusRow?.html() || ''}
<script>let generation=0,opened=false,openInitially=false;
const selectionEpoch=0,vscode=${clientSession.clientScript()}(acquireVsCodeApi(),state=>{
  if(!state.generation){
    document.getElementById('moveLabStatus').textContent=state.reason||'The editor could not attach.';
    return;
  }
  generation=state.generation;
  openInitially=state.initial;
  globalThis.ikemenRestoreCodeClient(state.requestBase,state.retained);
  vscode.postMessage({type:'viewerCodeReady'});
});
${chrome.mountScript()}
${header.clientScript()}
${chrome.afterHeaderScript()}
${live ? require('./viewer_code_tab_strip').script() : ''}
${live ? '(' + require('./viewer_code_recipe_client').mount.toString() + ')(vscode);(' + require('./viewer_code_usage_client').mount.toString() + ')(vscode);' : ''}
${live ? '(' + require('./viewer_code_authoring_client').mount.toString() + ')(vscode,' + require('./viewer_code_favorite_art').client() + ');' : ''}
${editor.clientScript({ sourceLabel: 'Code range', transport:true, live, standaloneStatus: live, autoSuggest: !binding.kind && autoSuggest })}
${live && convertible(binding) ? convert.clientScript() : ''}
${panes.clientScript(binding.outline, binding.line)};
${projectFiles.clientScript(projectFiles.rows(binding.files, binding.defPath, binding.filename),
  live && binding.projectMedia ? require('./viewer_project_explorer').projection(binding.projectMedia,binding.projectMediaBinding,false) : null, live)}${live ? require('./viewer_code_pane_swap').clientScript(swappedPanes) : ''}
${movement.clientScript()}
document.getElementById('openFullTextNative').onclick=()=>vscode.postMessage({type:'viewerCodeOpenNative'});
addEventListener('message',({data})=>{
  if(data?.type==='viewerCodeReadyResult'){
    document.getElementById('moveLabStatus').textContent=data.reason||'';
    if(data.ready&&openInitially&&!opened){opened=true;document.getElementById('editInViewer').click();}
  }
});
globalThis.ikemenHasUnappliedForms=()=>globalThis.ikemenDraftDirty();
${utilityStrip?.clientScript() || ''}
vscode.start();
</script></body></html>`, resourceSource);
}

// `live` is off only where the staged draft flow is exercised on its own.
function registerViewerCodeWorkspace(vscode, context, { live: liveTyping = true, provider, prepareViewerHeader } = {}) {
  const library = liveTyping && context.workspaceState && require('./viewer_code_catalog_stats').createLibrary(context.workspaceState);
  const newDocument = require('./viewer_code_new'), unlisted = newDocument.createList(context.workspaceState);
  const createNew = (owner, live) => newDocument.create({ vscode, owner, live, list: unlisted, inspect: filename => inspectDef(vscode, filename),
    chooseOwner: () => chooseCharacterDef(undefined, { acceptExplicitSeed: false, title: 'New document — choose the Character DEF it is for' }),
    async open(created) {
      const binding = created.full ? chooseTextBinding(vscode, true, created.filename) : await chooseBinding(vscode, true, created);
      if (binding?.range) await openLive(binding);
    } });
  if (liveTyping) context.subscriptions.push(vscode.commands.registerCommand(newDocument.COMMAND, async () => {
    try { await createNew(); } catch (error) { void vscode.window.showWarningMessage(error.message); }
  }));
  const suggestions = require('./viewer_code_suggestions')(vscode, context);
  const preferences = liveTyping && require('./viewer_code_insert_preferences').createPreferences(vscode,context.workspaceState);
  const tabs = liveTyping ? require('./viewer_code_tabs').createTabs(vscode,context) : null;
  // Runs the Viewer inside one panel, whichever way VS Code created it.
  const connect = (binding, panel, onConnected) => {
      // Ownerless text has no character to group a tab under, so it has no shared tab strip.
      const tab = binding.ownerless ? undefined : tabs?.attach(panel, binding, requester => transport.canCloseTab(requester));
      if (tab) onConnected?.(tab.explicitReveal);
      const handoff = tab && !binding.kind && prepareViewerHeader?.(binding);
      let disposed = false, picking = false;
      let outline = null;
      const sides = liveTyping ? require('./viewer_code_pane_swap').createSideMemory(context.workspaceState, binding) : null;
      panel.onDidDispose(() => { disposed = true; outline?.dispose(); });
      require('./viewer_close').track(panel);
      const post = data => panel.webview.postMessage(data);
      suggestions.track(panel, post);
      const converter = liveTyping && convertible(binding) ? convert.createConverter({ vscode, binding, post, live: () => { if (disposed) throw Error('The Viewer closed.'); binding.assertCurrent(); },
        async createFile({ filename, end }) {
          await unlisted.add(binding.defPath, filename);
          const next = await chooseBinding(vscode, true, { defPath: binding.defPath, filename, unlisted: true, range: { start: 0, end }, line: 0 });
          if (next?.range) await openLive(next);
        } }) : null;
      const placement = movement.createMovement({vscode,panel,binding,post});
      const tree = liveTyping && provider && !binding.kind && require('./viewer_code_authoring_tree').createTree(provider,binding,
        require('./character_context').gameRoot(binding.defPath) ||
        vscode.workspace.getWorkspaceFolder(vscode.Uri.file(binding.defPath))?.uri.fsPath || path.dirname(binding.defPath));
      const offers = tree && require('./viewer_code_recipe_offers').createOffers(tree.recipes);
      if (tree) {
        const reset = (engineChanged=false) => {
          tree.invalidate();
          if (!disposed) void Promise.resolve(post({type:'viewerAuthoringInvalidated',engineChanged:engineChanged===true})).catch(()=>{});
        };
        const engine = require('./engine_capability_events').onDidChangeEngineCapabilities(()=>{ offers.invalidate(); reset(true); });
        const log = require('./support_history').shared()?.onDidChange(()=>{ if (!disposed) void Promise.resolve(post({ type: 'viewerSupportChanged' })).catch(()=>{}); });
        panel.onDidDispose(()=>log?.dispose());
        const catalog = provider.onDidChangeTreeData(()=>reset());
        panel.onDidDispose(()=>{ engine.dispose(); catalog.dispose(); tree.invalidate(); });
      }
      const ready = (ok, reason = '') => post({ type: 'viewerCodeReadyResult', ready: ok, reason });
      const live = () => {
        if (disposed || !panel.active) throw Error('Return to the exact Text Editor Viewer before opening its source.');
        binding.assertCurrent();
      };
      const usage=tree && require('./viewer_code_usage').create(vscode,binding,tree,live,openNative,exactPath);
      if(usage){
        const invalidate=e=>{
          if(!disposed && usage.affects(e.document?.fileName || e.fileName)){
            usage.clear();void post({type:'viewerUsageChanged'});
          }
        };
        const subscriptions=[vscode.workspace.onDidChangeTextDocument(invalidate),vscode.workspace.onDidCloseTextDocument(invalidate)];
        panel.onDidDispose(()=>subscriptions.forEach(s=>s.dispose()));
      }
      const openEntity = async () => {
        if (picking) return;
        picking = true;
        try { return await vscode.commands.executeCommand(COMMAND, { pick: true }); }
        finally { picking = false; }
      };
      // A saved, idle live editor can be revisited only in this exact retained tab.
      const historyPoint=requester=>{
        if(!liveTyping||disposed||picking||binding.unlisted||binding.ownerless||!binding.range||
           !transport.canCloseTab(requester))return null;
        try {
          binding.assertCurrent();
          const document=nativeDocument(vscode,binding.filename);
          if(!document||document.isClosed||document.isDirty||!Number.isInteger(document.version))return null;
          return {kind:'viewer_code',panel,filename:binding.filename,ownerDef:binding.defPath,
            reference:{start:binding.range.start,end:binding.range.end,version:document.version}};
        } catch(_){return null;}
      };
      const handleHeader = chrome.createHandler({ vscode, panel, binding, live, openEntity, historyPoint,
        openText: (filename, line) => openNative(vscode, filename, line, live),
        projectCurrent: liveTyping ? () => {
          if (disposed || require('./authoring_context_registry').isClosingOwner(binding.defPath)) throw Error('The exact Text Editor Viewer or owner is closing.');
          binding.assertCurrent();
        } : null });
      let exampleKey;
      const dispatch = async (message,adapter,sourceError) => {
        if (disposed || !panel.active && message.type !== 'liveEdit') return false;
        try {
          if (sides && message?.type === require('./viewer_code_pane_swap').sideMessage && Object.keys(message).length === 2 &&
              typeof message.swapped === 'boolean') {
            // Placement only, under this tab's own binding; a changed owner or file remembers nothing.
            try { binding.assertCurrent(); await sides.remember(message.swapped); } catch { }
            return true;
          }
          if (converter && /^viewerCns(?:Preview|Apply|Cancel|Character)$/.test(message?.type)) return await converter.receive(message);
          if (message?.type === suggestions.TYPE) return await suggestions.receive(message);
          if (onlyType(message, 'viewerCodeReady')) {
            void suggestions.publish(post);
            await tab?.publish();
            await handleHeader.publish();
            await placement.publish();
            await post({ type: 'moveLabToolbarState', hasSource: Boolean(adapter) });
            outline?.publish();
            return ready(Boolean(adapter),sourceError);
          }
          if (tree && ['viewerExample','viewerCopyExample'].includes(message.type) &&
              Object.keys(message).length===2 && typeof message.key==='string' && message.key.length<=100) {
            const key = message.key;
            try {
              live();
              const example = require('./viewer_code_example').preview(tree.resolve(key));
              if (message.type==='viewerExample') {
                exampleKey = key;
                return post({type:'viewerExampleReady',key,example});
              }
              if (exampleKey!==key) throw Error('Preview the example again first.');
              await vscode.env.clipboard.writeText(example.text);
              return post({type:'viewerExampleNotice',key,text:'Example copied.'});
            } catch (error) {
              return post({type:'viewerExampleNotice',key,text:error.message});
            }
          }
          if (tree && message.type === 'viewerStageReference' && Object.keys(message).length === 2 &&
              typeof message.key === 'string' && message.key.length <= 100) {
            try {
              await require('./viewer_code_stage_reference').openReference({vscode,panel,tree,key:message.key,
                assertOwner() {
                  if (disposed || require('./authoring_context_registry').isClosingOwner(binding.defPath))
                    throw Error('The owning editor is closing.');
                  binding.assertCurrent();
                }});
            } catch (error) { void vscode.window.showWarningMessage(error.message); }
            return true;
          }
          if(usage && (message?.type==='viewerUsage'||message?.type==='viewerUsageJump') && Number.isSafeInteger(message.sequence)){
            const response={type:'viewerUsagePage',sequence:message.sequence};
            try{
              if(message.type==='viewerUsageJump'){await usage.jump(message.key);return true;}
              return post({...response,...usage.list(message)});
            }catch(error){return post({...response,reason:error.message});}
          }
          if (tree && (onlyType(message, 'viewerRecipesRequest') || onlyType(message,'viewerPersonalRequest'))) {
            const personal=message.type==='viewerPersonalRequest';
            try {
              live();
              return post({type:'viewerRecipesList',personal,...offers.list(personal)});
            } catch (error) { return post({type:'viewerRecipesList',personal,reason:error.message}); }
          }
          if(tree && message?.type==='viewerReviewMarker' && typeof message.key==='string' && Object.keys(message).length===2){
            try {
              const changed=await tree.review(message.key,live);
              return post({type:'viewerReviewResult',key:message.key,changed});
            } catch(error) { return post({type:'viewerReviewResult',key:message.key,reason:error.message}); }
          }
          if(tree && message?.type==='viewerLibraryFavorite' && typeof message.key==='string'){
            try{
              live();
              await tree.favorite(message.key,live);
              return post({type:'viewerLibraryUpdated'});
            }catch(error){return post({type:'viewerLibraryUpdated',reason:error.message});}
          }
          if (['viewerSupportRequest', 'viewerSupportAct'].includes(message?.type)) {
            // The Update Center's New & Pending Support log, read for this file's engine build. Nothing is inserted from it.
            const log = require('./support_history').shared();
            try {
              live();
              if (!log) throw Error('The support log is not available.');
              if (onlyType(message, 'viewerSupportRequest')) return post({ type: 'viewerSupportList', rows: log.rows(binding.filename) });
              if (Object.keys(message).length !== 3 || !['copy', 'source'].includes(message.action) || typeof message.id !== 'string' || message.id.length > 500) return false;
              return post({ type: 'viewerSupportNotice', id: message.id, text: await log.act(message.action, message.id, binding.filename) });
            } catch (error) { return post({ type: 'viewerSupportNotice', id: '', text: error.message }); }
          }
          if (onlyType(message, 'viewerAuthoringRequest')) {
            try {
              live();
              if (!tree) throw Error('The native authoring catalog is unavailable.');
              return post({type:'viewerAuthoringSnapshot', ...tree.snapshot()});
            } catch (error) {
              return post({type:'viewerAuthoringSnapshot', rows:[], reason:error.message});
            }
          }
          if (tab && onlyType(message, 'viewerCodeConnected')) {
            if (picking) return true;
            picking = true;
            try {
              const pick = await require('./viewer_code_connected')(vscode, binding, live,
                () => inspectDef(vscode, binding.defPath).text);
              if (!pick) return true;
              pick.prove();
              if (tab.revealConnected(pick.filename)) return true;
              const next = await chooseBinding(vscode, true, pick);
              if (!next) return true;
              const verify = () => { pick.prove(); next.assertOutlineCurrent(); };
              verify();
              if (!next.range) await openNative(vscode, next.filename, next.line, verify);
              else if (!tab.revealConnected(next.filename)) await openLive(next);
            } catch (error) {
              void vscode.window.showWarningMessage(error.message);
            } finally { picking = false; }
            return true;
          }
          if (tab && message.type === 'viewerCodeTab') {
            try { await tab.receive(message); }
            catch (error) {
              await tab.publish();
              void vscode.window.showWarningMessage(error.message);
            }
            return true;
          }
          if (liveTyping && !binding.ownerless && onlyType(message, 'viewerCodeNewNative')) {
            if (picking) return true;
            picking = true;
            try { live(); await createNew(binding.defPath, live); }
            catch (error) { void vscode.window.showWarningMessage(error.message); }
            finally { picking = false; }
            return true;
          }
          if (onlyType(message, 'viewerCodeOpenNative')) {
            live();
            try { return await openNative(vscode, binding.filename, binding.line, live, liveTyping); }
            catch (error) { void vscode.window.showWarningMessage(error.message); return true; }
          }
          if (outline && message?.type==='viewerOutlineCheck' && Number.isSafeInteger(message.id) &&
              Number.isSafeInteger(message.revision) && Number.isSafeInteger(message.request)) {
            const reply={type:'viewerOutlineChecked',request:message.request};
            try{
              live();
              const {row}=outline.resolve(message);
              if(!row.length || row.offset===null) throw Error('Select an entire controller within the linked source.');
              return post({...reply,offset:row.offset,length:row.length});
            }catch(error){return post({...reply,reason:error.message});}
          }
          if (outline && message?.type === panes.requestType && Object.keys(message).length === 3 &&
              Number.isSafeInteger(message.id) && Number.isSafeInteger(message.revision)) {
            const { line, check } = outline.resolve(message);
            return await openNative(vscode, binding.filename, line, () => {
              if (disposed || !panel.active) throw Error('Return to the exact Text Editor Viewer before opening its source.');
              binding.assertOwnerCurrent();
              check();
            });
          }
          if (message?.type === panes.requestType && Object.keys(message).length === 2 &&
              Object.hasOwn(message,'id') && Number.isSafeInteger(message.id) && binding.outline[message.id]?.id === message.id) {
            const target = binding.outline[message.id];
            return await openNative(vscode, binding.filename, target.line, () => {
              if (disposed || !panel.active) throw Error('Return to the exact Text Editor Viewer before opening its source.');
              binding.assertOutlineCurrent();
            });
          }
          if (message?.type === projectFiles.requestType && Object.keys(message).length === 2 &&
              Object.hasOwn(message,'id') && Number.isSafeInteger(message.id) && message.id >= 0) {
            await projectFiles.open(vscode, binding.files, message.id, () => inspectDef(vscode, binding.defPath).text, () => {
              if (disposed || !panel.active) throw Error('Return to the exact Text Editor Viewer before opening its files.');
              binding.assertOwnerCurrent();
            }, async (filename, prove) => {
              if (exactPath(filename) === exactPath(binding.filename)) return;
              if (tab?.revealConnected(filename)) return;
              if (eligible(filename)) {
                const next = await chooseBinding(vscode, true, { defPath: binding.defPath, filename });
                if (!next) return;
                prove();
                if (!next.range) return openNative(vscode, filename, next.line, prove);
                return openLive(next);
              }
              const next = chooseTextBinding(vscode, liveTyping, filename, binding.defPath);
              prove();
              return openLive(next);
            });
            return ready(Boolean(adapter), sourceError);
          }
          if (onlyType(message, entityHeader.OPEN_MESSAGE)) return await openEntity();
          if (await handleHeader.receive(message)) return true;
          return await adapter?.receive(message);
        } catch (error) { if (!disposed) return ready(false, error.message); }
      };
      const transport=clientSession.createClientSession({panel,dispatch,move:placement.move,initialize(){
        live();
        const options={vscode,panel,ownerDef:binding.defPath,filename:binding.filename,range:binding.range};
        // 'assigned' text is owned only while its saved DEF is unchanged; 'def' and 'text' need no owner lookup.
        const owned = binding.kind === 'assigned' ? { resolveOwner: async () => { binding.assertOwnerCurrent(); return { complete: true, owner: binding.defPath }; } } : {};
        return liveTyping ? createViewerCodeLiveHost({...options,...(binding.kind ? { kind: binding.kind, ...owned } : {}),...(binding.unlisted ? { resolveOwner: require('./viewer_code_new').chosenOwner(vscode, binding.defPath) } : {}),handoff,offers,relatedRecipes:tree?.relatedRecipes,library:binding.kind ? undefined : library,preferences,resolveAuthoring:key=>{ live(); return tree && typeof key === 'string' ? tree.resolve(key) : null; },expected:binding.expected,follow:at=>Object.assign(binding,at)}) : createViewerCodeHost(options);
      }});
      if (liveTyping && binding.range && !binding.kind) outline = createLiveOutline(vscode, binding, post);
      panel.webview.onDidReceiveMessage(transport.receive);
      panel.onDidChangeViewState?.(() => {
        if (panel.active && !disposed) {
          require('./viewer_navigation').refreshEditorHistory(panel);
          void transport.activate();
          if (tab) void Promise.resolve(tab.publish()).catch(() => {});
        }
      });
      panel.webview.html = shell(binding, panel.webview.cspSource, liveTyping, sides?.swapped() === true, suggestions.automatic());
      return panel;
  };
  // Live typing belongs to its file, so VS Code's Auto Save rules cover it.
  const openLive = liveTyping && createCustomEditorOpener(vscode, context, connect, document =>
    eligible(document.fileName) ? null : chooseTextBinding(vscode, true, document.fileName));
  // Home picks a document by content. The existing code-range chooser remains available for .zss and .cns.
  // A connected document must still be listed by the supplied, saved Character DEF.
  context.subscriptions.push(vscode.commands.registerCommand(COMMAND, async (target, options) => {
    try {
      let file = target?.scheme === 'file' && typeof target.fsPath === 'string' ? target.fsPath : undefined;
      if (!file && target?.pick === true && liveTyping) {
        file = (await vscode.window.showOpenDialog({ canSelectMany: false, canSelectFiles: true, canSelectFolders: false,
          title: 'Text Editor Viewer — choose a text file' }))?.[0]?.fsPath;
        if (!file) return;
      }
      const active = vscode.window.activeTextEditor?.document;
      if (!file && !target && active?.uri?.scheme === 'file' && !eligible(active.fileName)) file = active.fileName;
      const binding = file ? chooseTextBinding(vscode, liveTyping, file, options?.ownerDef || target?.ownerDef)
        : await chooseBinding(vscode, liveTyping, undefined, unlisted.files);
      if (!binding) return;
      if (!binding.range) return await openNative(vscode, binding.filename, binding.line, binding.assertCurrent);
      if (openLive) return await openLive(binding);
      return connect(binding, vscode.window.createWebviewPanel('ikemenViewerCode', path.basename(binding.filename) + ' — Text Editor Viewer',
        vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [] }));
    } catch (error) { void vscode.window.showWarningMessage(error.message); }
  }));
}

module.exports = { registerViewerCodeWorkspace };

