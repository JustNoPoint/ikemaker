'use strict';

const fs = require('node:fs');
const path = require('node:path');
const editor = require('./move_lab_code_editor');
const { identity } = require('./viewer_character_owner_choice');
const { resolveAssigned } = require('./related_work');
const { readBoundedStableFile } = require('./air_action_sequence_export');
const { hash } = require('./mutation_safety');
const { MAX_SOURCE_BYTES, MAX_PATCH_BYTES } = require('./reviewed_workspace_patch_writer');
const { sharedLanguageService } = require('./viewer_language_service');

const MAX_DEF_BYTES = 2 * 1024 * 1024;
const directions = new Set(['none','forward','backward']);
const language = new Set(['moveLabDraftComplete','moveLabDraftDiagnose','moveLabDraftHover','moveLabDraftSignature','moveLabDraftCopy','moveLabDraftPaste','moveLabDraftReveal','moveLabDraftCatalog','moveLabDraftCatalogInsert','moveLabDraftNavigate','moveLabDraftNavigateOpen']);
const exact = (obj, fields) => obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===fields.length&&fields.every(key=>Object.hasOwn(obj,key));
const integer = (value,max) => Number.isSafeInteger(value)&&value>=0&&value<=max;

function safeView(view,length) {
  return exact(view,['start','end','direction','scrollTop','scrollLeft','focus','composing']) &&
    integer(view.start,length)&&integer(view.end,length)&&view.start<=view.end&&directions.has(view.direction)&&
    integer(view.scrollTop,MAX_PATCH_BYTES*30)&&integer(view.scrollLeft,MAX_PATCH_BYTES*30)&&
    typeof view.composing==='boolean'&&typeof view.focus==='string'&&/^(?:draft[A-Z][A-Za-z]+|codeOutline(?:Toggle|Query)|codeReferenceToggle|openFullTextNative)$/.test(view.focus);
}

function safeHistory(history) {
  if (!exact(history,['undo','redo'])||!Array.isArray(history.undo)||!Array.isArray(history.redo)||
      history.undo.length+history.redo.length>200) return false;
  let length=0;
  for (const stack of [history.undo,history.redo]) for (const item of stack) {
    if (!exact(item,['v','s','e','d'])||typeof item.v!=='string'||item.v.length>MAX_PATCH_BYTES||
        !integer(item.s,item.v.length)||!integer(item.e,item.v.length)||item.s>item.e||!directions.has(item.d)) return false;
    length+=item.v.length;
    if (length>editor.HISTORY_TRANSFER_LIMIT) return false;
  }
  return true;
}

const key = filename => process.platform === 'win32' ? filename.toLowerCase() : filename;

function readSource(filename, limit, label) {
  function stamp() {
    const stat = fs.statSync(filename, { bigint: true });
    if (!stat.isFile()) throw Error(label + ' must be a regular file.');
    return [fs.realpathSync(filename), stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('\0');
  }
  try {
    const before = stamp();
    const bytes = readBoundedStableFile(fs, filename, limit, label);
    if (stamp() !== before) throw Error('Source identity changed.');
    return { stamp: before, hash: hash(bytes), text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch (_) {
    throw Error(label + ' changed or is unavailable as bounded UTF-8 text. Reopen the exact source or use Open Full Text Native.');
  }
}

function sameSource(left, right) {
  return left.stamp === right.stamp && left.hash === right.hash;
}

// The shell supplies this fixed descriptor from its host-side character selection.
// Webview messages carry only the shared draft protocol's IDs, never a source path or range.
function createViewerCodeHost({ vscode, panel, ownerDef, filename, range, generation = 1, engine = 'ikemen-go', assertGeneration, isCurrent = () => true }) {
  if (!path.isAbsolute(ownerDef || '') || !/\.def$/i.test(ownerDef) ||
      !path.isAbsolute(filename || '') || !/\.(zss|cns)$/i.test(filename)) {
    throw Error('Choose an exact DEF-owned .zss or .cns file.');
  }
  const defPath = path.resolve(ownerDef), sourcePath = path.resolve(filename);
  const sourceRange = Object.freeze({ start: range?.start, end: range?.end });
  const owner = { panel, defPath, source: Object.freeze({ kind: 'code', filename: sourcePath }), generation,
    selectionEpoch: 0, disposed: false, isCurrent };
  let binding = null, closeListener, queue = Promise.resolve(), inProgress=0, changes=0, transfer=null;

  const findDocument = filename => (vscode.workspace.textDocuments || []).find(document =>
    document.isClosed !== true && typeof document.fileName === 'string' && identity(document.fileName) === identity(filename));

  function inspect(document, shown) {
    if (vscode.workspace.isTrusted !== true || !shown && !panel.active || !isCurrent() || owner.disposed) {
      throw Error('The trusted editor context changed. Return to the exact source before reviewing.');
    }
    if (findDocument(defPath)?.isDirty) throw Error('The owner DEF has unsaved changes. Save or revert it before using this editor.');
    const def = readSource(defPath, MAX_DEF_BYTES, 'The owner DEF');
    const assigned = resolveAssigned(defPath, def.text).code || [];
    if (!assigned.some(candidate => identity(candidate) === identity(sourcePath))) {
      throw Error('The owner DEF no longer assigns this exact code file.');
    }
    const source = readSource(sourcePath, MAX_SOURCE_BYTES, 'The assigned code file');
    if (binding && (!sameSource(binding.def, def) || !sameSource(binding.source, source))) {
      throw Error('The owner DEF or assigned code file changed on disk. Reopen the exact source.');
    }
    const open = document || findDocument(sourcePath);
    if (open && (open.isClosed === true || open.isDirty !== false ||
        key(path.resolve(open.fileName)) !== key(sourcePath) ||
        open.getText().replace(/\r\n?/g, '\n') !== source.text.replace(/\r\n?/g, '\n'))) {
      throw Error('The native document changed, is dirty, or is open under a different path. Save, revert, or use Open Full Text Native.');
    }
    return { def, source, open };
  }

  // Bind the selected range to the evidence present when the shell creates this host, not when a later Open arrives.
  const selected = inspect();
  binding = { def: selected.def, source: selected.source };

  const context = {
    vscode, engine,
    postDraft:packet=>!owner.disposed&&packet.generation===owner.generation&&panel.webview.postMessage(packet),
    get languageService() { return sharedLanguageService(vscode); },
    resolveSelected: () => ({ available: true }),
    captureDraftSource() {
      assertGeneration?.();
      const { source, open } = inspect();
      const { start, end } = sourceRange;
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start ||
          end > source.text.length || start === 0 && end === source.text.length ||
          Buffer.byteLength(source.text.slice(start, end)) > MAX_PATCH_BYTES) {
        throw Error('Select a nonempty bounded code range within the owned file.');
      }
      return {
        filename: sourcePath, range: sourceRange, sourceText: source.text,
        scope: { kind: 'code', label: path.basename(sourcePath), line: source.text.slice(0, start).split('\n').length - 1,
          languageId: /\.zss$/i.test(sourcePath) ? 'zss' : 'ikemen-cns' },
        documentState: open ? { open: true, dirty: false, version: open.version } : { open: false }
      };
    },
    documentFor: target => findDocument(target) || vscode.workspace.openTextDocument(vscode.Uri.file(target)),
    // Draft offsets are LF, so lines and UTF-16 columns come from the bound source and match either line ending.
    async revealDraft(draft, request, current) {
      const refuse = reason => ({ ok: false, reason });
      const changed = 'Not opened: the draft or editor changed. Try again.';
      let editor, document, version;
      try {
        if (!binding || draft.ownerDef !== defPath || draft.filename !== sourcePath) {
          throw Error('This draft no longer belongs to this editor. Reopen the exact source.');
        }
        if (draft.text !== draft.startingText) {
          return refuse('Not opened: this draft has changes that are not in the file. Apply and save them, or undo them, then try again. The draft is kept.');
        }
        inspect();
        document = await vscode.workspace.openTextDocument(vscode.Uri.file(sourcePath));
        if (!current(false)) return refuse(changed);
        inspect(document);
        if (draft.documentState.open && document.version !== draft.documentState.version) {
          return refuse('Not opened: the file was edited in VS Code after this draft was opened. Reopen the Text Editor Viewer from the current file.');
        }
        version = document.version;
        editor = await vscode.window.showTextDocument(document, { preview: false });
        if (!current(true) || editor?.document !== document || document.version !== version) throw Error(changed);
        inspect(document, true);
      } catch (error) {
        const reason = String(error.message).startsWith('Not opened') ? error.message : 'Not opened at the selection: ' + error.message;
        // Once the native editor is up this tab is hidden, so say it there too.
        if (document && version !== undefined) vscode.window.showWarningMessage?.(reason);
        return refuse(reason);
      }
      const text = binding.source.text.replace(/\r\n?/g, '\n');
      const before = binding.source.text.slice(0, draft.range.start).replace(/\r\n?/g, '\n').length;
      const at = offset => {
        const head = text.slice(0, before + offset);
        return { line: head.split('\n').length - 1, character: head.length - head.lastIndexOf('\n') - 1 };
      };
      const start = at(request.start), end = at(request.end), backward = request.direction === 'backward';
      const anchor = backward ? end : start, active = backward ? start : end;
      editor.selection = new vscode.Selection(anchor.line, anchor.character, active.line, active.character);
      editor.revealRange?.(new vscode.Range(start.line, start.character, end.line, end.character), 2);
      return { ok: true };
    },
    // Opens a definition or reference outside the draft, only where its text still reads as the catalog read it.
    async revealTarget(draft, target, current, recheck) {
      const refuse = reason => ({ ok: false, reason });
      const changed = 'Not opened: the draft, editor or target changed. Try again.';
      const own = identity(target.filename) === identity(sourcePath);
      const expected = own ? sourcePath : path.resolve(target.filename);
      const plain = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
      let editor, document, version;
      try {
        if (!binding || draft.ownerDef !== defPath || draft.filename !== sourcePath) {
          throw Error('This draft no longer belongs to this editor. Reopen the exact source.');
        }
        inspect();
        document = await vscode.workspace.openTextDocument(vscode.Uri.file(expected));
        const opened = document.version;
        // The same text in another file is still the wrong file.
        const verify = shown => {
          if (!current(shown)) throw Error(changed);
          if (document.isClosed === true || (document.uri?.scheme || 'file') !== 'file' ||
              typeof document.fileName !== 'string' || key(path.resolve(document.fileName)) !== key(expected)) {
            throw Error('Not opened: VS Code returned a different file from the one found.');
          }
          inspect(own ? document : undefined, shown);
          if (own && draft.documentState.open && document.version !== draft.documentState.version) {
            throw Error('Not opened: the file was edited in VS Code after this draft was opened.');
          }
          if (document.version !== opened || (own ?
              binding.source.text.slice(target.nativeStart, target.nativeEnd) !== target.text :
              plain(document.getText()) !== plain(target.entryText))) throw Error(changed);
        };
        const settle = async shown => {
          verify(shown);
          const problem = await recheck();
          if (problem) throw Error(problem);
          verify(shown);
        };
        await settle(false);
        version = opened;
        editor = await vscode.window.showTextDocument(document, { preview: false });
        if (editor?.document !== document) throw Error(changed);
        // Nothing is awaited between the last check and the selection below.
        await settle(true);
      } catch (error) {
        const reason = String(error.message).startsWith('Not opened') ? error.message : 'Not opened: ' + error.message;
        if (document && version !== undefined) vscode.window.showWarningMessage?.(reason);
        return refuse(reason);
      }
      const at = offset => {
        const head = binding.source.text.slice(0, offset).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
        return { line: head.split('\n').length - 1, character: head.length - head.lastIndexOf('\n') - 1 };
      };
      // The catalog counts a byte order mark as a character of the first line; VS Code does not.
      const column = (line, character) => line === 0 && !own && target.entryText.startsWith('\uFEFF') ? character - 1 : character;
      const start = own ? at(target.nativeStart) : { line: target.line, character: column(target.line, target.character) };
      const end = own ? at(target.nativeEnd) : { line: target.endLine, character: column(target.endLine, target.endCharacter) };
      editor.selection = new vscode.Selection(start.line, start.character, end.line, end.character);
      editor.revealRange?.(new vscode.Range(start.line, start.character, end.line, end.character), 2);
      return { ok: true };
    },
    assertDraftSource(draft, document) {
      assertGeneration?.();
      if (!binding || draft.ownerDef !== defPath || draft.filename !== sourcePath) {
        throw Error('The selected draft source no longer belongs to this editor.');
      }
      inspect(document);
    }
  };

  function dispose() {
    if (owner.disposed) return;
    owner.disposed = true;
    owner.generation++;
    editor.releaseAll(owner);
    closeListener?.dispose();
  }
  closeListener = panel.onDidDispose(dispose);

  function retain(message) {
    const draft=editor.retainedDraft(owner);
    if (!draft || message.draftId!==draft.draftId) return false;
    if (!transfer || transfer.draftId!==draft.draftId) transfer={draftId:draft.draftId};
    if (message.type==='viewerCodeView' && exact(message,['type','generation','draftId','view']) &&
        safeView(message.view,draft.text.length)) {
      transfer.view=message.view;
      return true;
    }
    if (message.type==='viewerCodeCheckpoint' &&
        exact(message,['type','generation','draftId','text','history']) && message.text===draft.text &&
        (message.history===null||safeHistory(message.history))) {
      transfer.history=message.history;
      transfer.version=draft.version;
      return true;
    }
    return false;
  }

  function run(message, callback, ordered) {
    inProgress++;
    const work=queue.catch(()=>{}).then(()=>{
      if(owner.disposed||!isCurrent()||message.generation!==owner.generation)return false;
      return callback();
    }).finally(()=>{inProgress--;});
    if (ordered) queue=work;
    return work;
  }

  return {
    get generation() { return owner.generation; },
    selectionEpoch: owner.selectionEpoch,
    receive(message) {
      if (message?.type==='viewerCodeCheckpoint'||message?.type==='viewerCodeView') return run(message,()=>retain(message),true);
      if (!editor.validDraftMessage(message)) return Promise.resolve(false);
      if (!language.has(message.type) && message.type!=='moveLabDraftView') changes++;
      return run(message,()=>editor.handleDraftMessage(owner,message,context),!language.has(message.type));
    },
    // Checked behind every earlier edit. `still` turns false if another edit or action arrives afterwards.
    releasable() {
      const at=changes;
      const work=queue.catch(()=>{}).then(()=>({ reason: editor.discardReason(owner,context), still: ()=>changes===at }));
      queue=work;
      return work;
    },
    invalidateReview() { editor.invalidateClientReview(owner); },
    hasDraft() { return Boolean(editor.retainedDraft(owner)); },
    pending() { return inProgress>0; },
    movementStatus() {
      const draft=editor.retainedDraft(owner);
      if (draft && (!transfer?.view||transfer.draftId!==draft.draftId||transfer.version!==draft.version||!transfer.history)) {
        return {allowed:false,reason:'The current draft view and Undo/Redo history are not available for a window move.'};
      }
      if (draft&&transfer?.view?.composing) return {allowed:false,reason:'Finish the current text composition before moving this editor.'};
      return {allowed:true,reason:''};
    },
    async reattach(generation,current) {
      await queue.catch(()=>{});
      if(owner.disposed||!current())return null;
      owner.generation=generation;
      editor.invalidateClientReview(owner);
      const draft=editor.retainedDraft(owner);
      if(!draft)return null;
      const saved=transfer?.draftId===draft.draftId ? transfer : null;
      const history=saved?.version===draft.version ? saved.history : null;
      return { draft,view:saved?.view??null,history:history??null,incomplete:!history };
    },
    dispose
  };
}

const navigationReceipts = new WeakMap();

function issueCodeNavigation(binding, assertCurrent) {
  const receipt = Object.freeze({});
  const ownerDef = binding.defPath;
  const files = Object.freeze([...new Set(binding.assignments.code)].filter(filename => /\.(zss|cns)$/i.test(filename)));
  const descriptor = Object.freeze({ type: 'character', key: ownerDef, ownerDef, root: path.dirname(ownerDef),
    label: path.basename(ownerDef), files });
  navigationReceipts.set(receipt, (filename, opening) => {
    (opening ? assertCurrent : binding.assertOwnerCurrent)();
    if (!filename || !files.some(file => key(path.resolve(file)) === key(path.resolve(filename)))) {
      throw Error('The file is not connected to the exact Text Editor Viewer owner.');
    }
    return descriptor;
  });
  return receipt;
}

function resolveCodeNavigation(receipt, filename, opening = true) {
  const resolve = navigationReceipts.get(receipt);
  if (!resolve) throw Error('Reopen the exact connected code from the Text Editor Viewer.');
  return resolve(filename, opening);
}

module.exports = { createViewerCodeHost, safeView, safeHistory, exact, readSource, sameSource, MAX_DEF_BYTES, issueCodeNavigation, resolveCodeNavigation };
