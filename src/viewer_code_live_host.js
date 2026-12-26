'use strict';

// The standalone Viewer's editor adapter. LIVE is ordinary typing into the real VS Code document through the bridge.
// STAGED is the unchanged draft host with reviewed Apply, for tool-generated changes. Only one of them accepts edits.
// The live text is offered to the language features as a read-only draft; Review and Apply can never act on it.
const crypto = require('node:crypto');
const path = require('node:path');
const editor = require('./move_lab_code_editor');
const { createLiveBridge } = require('./viewer_code_live_bridge');
const { createViewerCodeHost, safeView, safeHistory, exact } = require('./viewer_code_host');
const { createLinkedStatus } = require('./viewer_code_linked_status');
const recovery = require('./viewer_code_recovery');
const { VIEW_TYPE } = require('./viewer_code_custom_editor');
const { identity } = require('./viewer_character_owner_choice');

const LANGUAGE = new Set(['moveLabDraftView', 'moveLabDraftComplete', 'moveLabDraftDiagnose', 'moveLabDraftHover',
  'moveLabDraftSignature', 'moveLabDraftCopy', 'moveLabDraftPaste', 'moveLabDraftReveal', 'moveLabDraftCatalog',
  'moveLabDraftNavigate', 'moveLabDraftNavigateOpen']);
const toLf = text => text.replace(/\r\n?/g, '\n');

function createViewerCodeLiveHost({ vscode, panel, ownerDef, filename, range, expected, engine = 'ikemen-go',
  offers, relatedRecipes, library, preferences, resolveAuthoring, isCurrent = () => true, createStaged = createViewerCodeHost, resolveOwner, follow, handoff, kind = 'code' }) {
  // Only 'code' (.zss/.cns) has language features and staged drafts; 'def', 'assigned' and 'text' are plain live typing.
  const defPath = path.resolve(ownerDef || filename), sourcePath = path.resolve(filename);
  const languageId = kind !== 'code' ? 'plaintext' : /\.zss$/i.test(sourcePath) ? 'zss' : 'ikemen-cns';
  const owner = { panel, defPath, source: Object.freeze({ kind: 'code', filename: sourcePath }), generation: 1,
    selectionEpoch: 0, disposed: false, isCurrent };
  let bridge = null, draft = null, staged = null, mode = 'live', transfer = null;
  // Final line breaks stay outside the live range, so typing at the end of its last line can never join the next one.
  const kept = kind === 'code' ? String(expected).replace(/[\r\n]+$/, '') : String(expected);
  const breaks = kept ? String(expected).slice(kept.length) : '';
  if (kept) { range = { start: range.start, end: range.end - (expected.length - kept.length) }; expected = kept; }
  // Where the text was last known to be, for binding again after VS Code drops the document.
  let last = { range: { ...range }, text: expected };
  let queue = Promise.resolve(), inProgress = 0, revision = 0, revisionText = null;
  // What each side still lacks: edits and waiting text the page reported, and document text the page has not shown.
  let typed = { seq: 0, unsent: false }, settled = 0, sentVersion = 0, seenVersion = 0;
  const behind = side => mode === 'live' && Boolean(bridge) && !snapshot().detached &&
    (side === 'native' ? typed.unsent || typed.seq > settled : sentVersion > seenVersion);
  const linkedStatus = createLinkedStatus({ vscode, filename: sourcePath, viewType: VIEW_TYPE, behind });
  // The page's unwritten text, mirrored here because closing the tab destroys the page. `restored` is text from a closed
  // tab that the page has not yet reported holding.
  let restored = [], mirror = { texts: [], known: [] };
  const current = () => { typed = { seq: 0, unsent: false }; settled = 0; sentVersion = seenVersion = 0; linkedStatus.refresh(); };

  const post = packet => !owner.disposed && panel.webview.postMessage({ ...packet, generation: owner.generation });
  const snapshot = () => bridge.snapshot();
  const rev = () => {
    const text = snapshot().text;
    if (text !== revisionText) { revisionText = text; revision += 1; }
    return revision;
  };
  const editorState = () => owner.codeEditor || (owner.codeEditor = { token: Symbol('viewer-live-editor'), drafts: new Map(),
    sources: new Map(), views: new Map(), pendingOpen: null, activeDraftId: null, reviewSequence: 0, review: null });

  function makeDraft(id) {
    return { live: true, id, ownerDef: defPath, filename: sourcePath, engine, owner: editorState().token,
      scope: { kind: 'code', label: path.basename(sourcePath), languageId,
        get line() { return snapshot().document.getText().slice(0, snapshot().range.start).split('\n').length - 1; } },
      get version() { return rev(); },
      get range() { return snapshot().range; },
      get text() { const { document, range } = snapshot(); return document.getText().slice(range.start, range.end); },
      get startingText() { return this.text; },
      get documentState() { const { document } = snapshot(); return { open: true, dirty: false, version: document.version }; },
      lostOwnership: false };
  }

  function sourceColumn() {
    const { document, range } = snapshot();
    return range.start > 0 ? range.start - document.getText().lastIndexOf('\n', range.start - 1) - 1 : 0;
  }

  function packet() {
    const { document, text, received, eol } = snapshot();
    return { type: 'moveLabDraftState', live: true, recovered: restored, owner: defPath, file: sourcePath, draftId: draft.id, epoch: snapshot().epoch, seq: received, version: rev(), eol,
      text, label: draft.scope.label, fileLabel: path.basename(sourcePath), line: draft.scope.line, languageId,
      sourceColumn: sourceColumn(), dirtyNative: false,
      view: editorState().views.get(draft.id) || null };
  }

  async function bind() {
    const ed = editorState();
    // A random draft id per binding: replies and edits of an earlier link can never match a later one.
    const id = 'draft-' + BigInt('0x' + crypto.randomBytes(7).toString('hex'));
    const created = await createLiveBridge({ vscode, ownerDef: defPath, filename: sourcePath, range: last.range,
      expected: last.text, kind, resolveOwner, post: message => {
        if (!draft || draft.id !== id) return;
        if (message.type !== 'liveDetached') {
          last = { range: { ...snapshot().range }, text: snapshot().text };
          // Header actions and a repeated choice of these lines use where they are now, also while staged.
          const { document, range } = snapshot();
          // Restored in the shape it was chosen, final line breaks included, so the same lines still compare equal.
          const full = document.getText(), end = full.startsWith(breaks, range.end) ? range.end + breaks.length : range.end;
          follow?.({ line: draft.scope.line, range: { start: range.start, end }, expected: full.slice(range.start, end) });
        }
        if (mode !== 'live') return;
        if (message.type === 'liveMoved') return post({ type: 'liveMoved', draftId: id, line: draft.scope.line, sourceColumn: sourceColumn() });
        if (message.type === 'liveDetached') {
          linkedStatus.fail(message.message);
          return post({ ...message, draftId: id });
        }
        if (message.type === 'liveAck') { settled = Math.max(settled, message.seq); linkedStatus.refresh(); }
        if (message.type === 'liveRejected') { settled = Math.max(settled, message.seq); linkedStatus.fail(message.message); }
        if (message.type === 'liveState') {
          // A change from elsewhere under unwritten text: that text will be kept in the Viewer, not synced.
          if (behind('native')) linkedStatus.fail('the file changed first. Your text is kept in the Viewer.');
          sentVersion = rev();
        }
        post({ ...message, draftId: id, version: rev(), line: draft.scope.line, sourceColumn: sourceColumn() });
      } });
    if (owner.disposed) { created.dispose(); return; }
    bridge?.dispose();
    if (draft) { ed.drafts.delete(draft.id); ed.sources.delete(draft.id); ed.views.delete(draft.id); }
    bridge = created;
    draft = makeDraft(id);
    const { document, range } = snapshot();
    restored = [...new Set([...restored, ...recovery.take(vscode, { def: defPath, file: sourcePath, document, range })])];
    mirror = { texts: [...new Set([...mirror.texts, ...restored])], known: mirror.known };
    current();
    ed.drafts.set(id, draft);
    ed.activeDraftId = id;
    transfer = null;
  }

  // Exact-file selection for the language features while live: offsets are those of the document as it is now.
  async function show(document, from, to, current) {
    const version = document.version;
    const view = await vscode.window.showTextDocument(document, { preview: false });
    if (view?.document !== document || document.version !== version || !current(true)) throw Error('Not opened: the text or target changed. Try again.');
    view.selection = new vscode.Selection(from.line, from.character, to.line, to.character);
    view.revealRange?.(new vscode.Range(from.line, from.character, to.line, to.character), 2);
    return { ok: true };
  }
  let offered;
  const sendStats = (target, stats) => post({type:'viewerCatalogStats',target,stats});
  function publishDraft(message) {
    if (owner.disposed || message.generation !== owner.generation) return false;
    if (library && message.type === 'moveLabDraftCatalogList' && message.catalog) {
      let links;
      try { links=relatedRecipes?.(); } catch { message.catalog.recipeError=true; }
      for (const kind of ['controller','trigger']) {
        for (const entry of message.catalog[kind+'s']) {
          const recipes=links?.get(kind+':'+entry.name.toLowerCase());
          if(recipes?.length)entry.recipes=recipes.map(item=>item.id);
          Object.assign(entry,library.stats({languageId,kind,name:entry.name}));
        }
      }
    }
    return panel.webview.postMessage(message);
  }
  const context = {
    vscode, engine,
    postDraft: publishDraft,
    get languageService() { return require('./viewer_language_service').sharedLanguageService(vscode); },
    async revealDraft(live, request, current) {
      try {
        const { document, range, eol } = snapshot();
        if (!current(false)) throw Error('Not opened: the text or editor changed. Try again.');
        const at = offset => document.positionAt(range.start + snapshot().text.slice(0, offset).replace(/\n/g, eol).length);
        const backward = request.direction === 'backward';
        return await show(document, at(backward ? request.end : request.start), at(backward ? request.start : request.end), current);
      } catch (error) { return { ok: false, reason: error.message }; }
    },
    async revealTarget(live, target, current, recheck) {
      try {
        const own = identity(target.filename) === identity(sourcePath);
        const document = own ? snapshot().document : await vscode.workspace.openTextDocument(vscode.Uri.file(path.resolve(target.filename)));
        const problem = await recheck();
        if (problem) throw Error(problem);
        const plain = text => toLf(text.replace(/^﻿/, ''));
        if (!current(false) || identity(document.fileName) !== identity(target.filename) ||
            (own ? document.getText().slice(target.nativeStart, target.nativeEnd) !== target.text :
              plain(document.getText()) !== plain(target.entryText))) {
          throw Error('Not opened: the text or target changed. Try again.');
        }
        const from = own ? document.positionAt(target.nativeStart) : { line: target.line, character: target.character };
        const to = own ? document.positionAt(target.nativeEnd) : { line: target.endLine, character: target.endCharacter };
        return await show(document, from, to, current);
      } catch (error) { return { ok: false, reason: error.message }; }
    }
  };

  const linked = message => bridge && draft && message.draftId === draft.id;

  // Reports from the page are taken at once: queued behind the edit they describe, they would arrive too late.
  function report(message) {
    if (owner.disposed || !isCurrent() || message.generation !== owner.generation || !linked(message)) return false;
    if (message.type === 'liveKeep') {
      const texts = list => Array.isArray(list) && list.every(text => typeof text === 'string');
      if (!exact(message, ['type', 'generation', 'draftId', 'texts', 'known']) || !texts(message.texts) || !texts(message.known)) return false;
      mirror = { texts: message.texts, known: message.known };
      restored = [];
      return true;
    }
    if (mode !== 'live') return false;
    if (message.type === 'liveHeaderReady') {
      if (!exact(message, ['type','generation','draftId','version']) || message.version !== rev()) return false;
      const finish = handoff;
      handoff = undefined;
      if (finish && panel.active && !snapshot().detached) {
        try { finish(); } catch (error) { console.warn('Native header retained:', error.message); }
      }
      return true;
    }
    if (message.type === 'liveStatus') {
      if (!exact(message, ['type', 'generation', 'draftId', 'seq', 'unsent']) || !Number.isSafeInteger(message.seq) ||
          message.seq < typed.seq || typeof message.unsent !== 'boolean') return false;
      typed = { seq: message.seq, unsent: message.unsent };
    } else {
      if (!exact(message, ['type', 'generation', 'draftId', 'version']) || !Number.isSafeInteger(message.version) ||
          message.version > sentVersion || message.version < seenVersion) return false;
      seenVersion = message.version;
    }
    linkedStatus.refresh();
    return true;
  }

  async function handle(message) {
    if (message.type === 'moveLabDraftOpen') {
      if (mode === 'staged') return staged.receive(message);
      try { if (!bridge || snapshot().detached) await bind(); }
      catch (error) {
        post({ type: 'moveLabDraftResult', draftId: null, requestType: message.type, requestId: message.requestId, applied: false, reason: error.message });
        return false;
      }
      post({ ...packet(), requestId: message.requestId });
      return true;
    }
    if (message.type === 'liveCatalogFavorite') {
      if (!library || !exact(message,['type','generation','draftId','kind','name','requestId']) ||
          !linked(message) || !resolveAuthoring || mode!=='live' || snapshot().detached) return false;
      try {
        const {kind,name} = message;
        resolveAuthoring({kind,name});
        const source = context.languageService.catalog({draft,sourceText:snapshot().document.getText()});
        const rows = require('./viewer_code_catalog').list(source);
        if (!['controller','trigger'].includes(kind) || !rows[kind+'s'].some(row=>row.name===name))
          throw Error('Refresh the catalog before updating favorites.');
        const target = {languageId,kind,name};
        void library.toggle(target).then(stats=>sendStats(target,stats),
          ()=>post({type:'viewerCatalogStats',reason:'Could not save favorites.'}));
      } catch (error) { post({type:'viewerCatalogStats',reason:error.message}); }
      return true;
    }
    if (message.type === 'liveAuthoringSnippet' || message.type === 'liveAuthoringPreference') {
      const configuring = message.type === 'liveAuthoringPreference';
      const structure = !configuring && Object.hasOwn(message,'end');
      if (!exact(message,['type','generation','requestId','draftId','version','key','offset',...(structure?['end']:[])]) ||
          !Number.isSafeInteger(message.requestId)) return false;
      const reply = result => post({type:configuring ? 'viewerPreferenceResult' : 'viewerAuthoringResult', draftId:message.draftId,
        requestId:message.requestId, version:message.version, ...result});
      try {
        if (!resolveAuthoring || mode !== 'live' || !linked(message) || snapshot().detached ||
            message.version !== rev() || behind('native') || behind('viewer'))
          throw Error('Return to the synchronized live file before inserting.');
        const named = message.key && typeof message.key === 'object' && exact(message.key,['kind','name']);
        if (!named && (typeof message.key !== 'string' || message.key.length > 100)) throw Error('Invalid catalog selection.');
        const node = resolveAuthoring(message.key);
        const normalized = toLf(draft.text);
        if (!Number.isSafeInteger(message.offset) || message.offset < 0 || message.offset > normalized.length)
          throw Error('Place the caret in this file first.');
        if (structure) {
          if (!Number.isSafeInteger(message.end) || message.end<message.offset || message.end>normalized.length)
            throw Error('Select a valid range in this editor.');
          const {document,range} = snapshot();
          const full = document.getText();
          const origin = toLf(full.slice(0,range.start)).length;
          const options = vscode.window.visibleTextEditors.find(e=>e.document===document)?.options;
          const config = vscode.workspace.getConfiguration('editor',document.uri);
          const spaces = options?.insertSpaces ?? config.get('insertSpaces',false);
          const width = Number(options?.tabSize ?? config.get('tabSize',4));
          const indentUnit = spaces===true ? ' '.repeat(Number.isInteger(width)&&width>0&&width<=32 ? width : 4) : '\t';
          const at = {languageId,text:toLf(full),indentUnit,start:origin+message.offset,end:origin+message.end};
          const plan = named && message.key.kind === 'logic' ? require('./code_structures').plan({...at,id:message.key.name})
            : require('./viewer_code_structure_insert').plan({...at,node});
          if (!plan.ok) return reply(plan);
          if (plan.start<origin || plan.end>origin+normalized.length)
            throw Error('Select lines entirely inside the linked range.');
          offered = null;
          return reply({ok:true,insert:plan.insert,range:{start:plan.start-origin,end:plan.end-origin}});
        }
        const head = normalized.slice(0,message.offset);
        const offset = draft.text.includes('\r\n') ? head.replace(/\n/g,'\r\n').length : head.length;
        const source = context.languageService.catalog({draft, sourceText:snapshot().document.getText(), offset});
        if (!source) throw Error('Refresh the language catalog for this file.');
        const kind = named ? message.key.kind : node?.nodeType;
        const name = named ? message.key.name : node?.controller?.name;
        const target = {kind,name,languageId:named ? source.languageId : node?.dialect};
        if (configuring) {
          if (!preferences || !['controller','trigger'].includes(kind)) throw Error('No insertion settings for this item.');
          const available = kind === 'trigger' ? source.triggers.some(t=>t.name===name) :
            source.controllers.some(c=>(named && source.languageId==='zss' ? require('./sctrl').zssControllerName(c.name) : c.name)===name);
          if (!available) throw Error('Refresh the catalog and choose the item again.');
          const guard = () => {
            if (owner.disposed || owner.generation!==message.generation || !linked(message) || mode!=='live' ||
                !panel.active || snapshot().detached || rev()!==message.version) throw Error('The editor changed. Choose the item again.');
            resolveAuthoring(message.key);
          };
          // Quick Pick must never hold the live typing queue.
          void preferences.choose(target,guard).then(value=>reply({ok:true,changed:!!value}),
            error=>reply({ok:false,reason:error.message}));
          return true;
        }
        const style = preferences?.get(target);
        const result = named ? require('./viewer_code_named_snippet').namedSnippet(source,kind,name,style)
          : require('./viewer_code_authoring_insert').controllerSnippet(source,node,style);
        offered = null;
        if (result.ok && library) {
          const indent = /^[ \t]*/.exec(head.slice(head.lastIndexOf('\n')+1))[0];
          const snippet = require('./viewer_snippet').expand(result.insert,{indent,eol:'\n'});
          offered = {target,epoch:snapshot().epoch,id:draft.id,text:head+snippet.text+normalized.slice(message.offset)};
        }
        return reply(result);
      } catch (error) { return reply({ok:false,reason:error.message}); }
    }
    if (message.type === 'liveEdit') {
      if (mode !== 'live' || !linked(message) || !exact(message, ['type', 'generation', 'draftId', 'epoch', 'seq', 'text'])) return false;
      const { epoch, seq, text } = message;
      const pending = offered;
      offered = null;
      const applied = await bridge.receive({ type: 'liveEdit', epoch, seq, text });
      if (applied && pending && pending.id===message.draftId && pending.epoch===epoch && pending.text===text) {
        void library.record(pending.target).then(stats=>sendStats(pending.target,stats),
          ()=>post({type:'viewerCatalogStats',reason:'Could not remember insertion frequency.'}));
      }
      return applied;
    }
    if (message.type === 'liveSave') {
      if (mode !== 'live' || !linked(message) || !exact(message, ['type', 'generation', 'draftId', 'epoch', 'seq'])) return false;
      const outcome = await bridge.save(message.epoch, message.seq);
      post({ type: 'liveSaved', draftId: draft.id, ...outcome });
      return outcome.ok;
    }
    if (message.type === 'liveReconnect') {
      if (mode !== 'live' || !linked(message) || !exact(message, ['type', 'generation', 'draftId'])) return false;
      try { await bind(); }
      catch (error) { post({ type: 'liveDetached', draftId: message.draftId, reason: 'lost', message: error.message }); return false; }
      post({ ...packet(), type: 'liveRebound', previous: message.draftId });
      return true;
    }
    if (message.type === 'liveMode') {
      const recipe = Object.hasOwn(message,'recipe');
      if (!linked(message) || !exact(message, ['type', 'generation', 'draftId', 'mode',...(recipe?['recipe']:[])])) return false;
      if (recipe && (!message.recipe || message.mode!=='staged')) return false;
      return message.mode === 'staged' ? enterStaged(message.recipe) : message.mode === 'live' ? leaveStaged() : false;
    }
    return false;
  }

  function enterStaged(request) {
    let section;
    const reply = (ok, reason = '') => { post({ type: 'liveMode', draftId: draft.id, mode: 'staged', ok, reason, section:ok?section:undefined }); return ok; };
    if (kind !== 'code') return reply(false, 'Staged changes are for .zss and .cns code only. This file is typed live.');
    const { document, range, detached } = snapshot();
    if (detached) return reply(false, 'The live text is no longer connected. Staged changes were not opened.');
    if (document.isDirty !== false) return reply(false, 'Save first (Ctrl+S). A staged draft starts from the saved file.');
    try {
      let assertGeneration;
      if (request) {
        if (!offers || !exact(request,['offer','offset','epoch']) || request.epoch!==snapshot().epoch ||
            mode!=='live' || behind('native') || behind('viewer') || !panel.active)
          throw Error('The live editor changed. Return to the saved file and choose the section again.');
        const {offer,offset}=request;
        if (!Number.isSafeInteger(offset) || offset<0 || offset>snapshot().text.length) throw Error('Invalid insertion point.');
        const full=document.getText(), origin=toLf(full.slice(0,range.start)).length;
        const lines=toLf(full), at=origin+offset;
        if (lines.slice(0,at).split('\n').pop().trim() || lines.slice(at).split('\n',1)[0].trim())
          throw Error('Place the caret on a blank line before staging a section.');
        const pin=offers.pin(offer);
        assertGeneration=pin.assertFresh;
        section={offset,text:toLf(pin.text)};
      }
      const host = createStaged({ vscode, panel, ownerDef: defPath, filename: sourcePath, range, generation: owner.generation, engine, isCurrent, assertGeneration });
      staged = host;
    } catch (error) { return reply(false, error.message); }
    mode = 'staged';
    linkedStatus.refresh();
    return reply(true);
  }

  async function leaveStaged() {
    const link = draft.id;
    const reply = (ok, reason = '') => { post({ type: 'liveMode', draftId: link, mode: 'live', ok, reason }); return ok; };
    // An unchanged draft (nothing typed, or typed and undone) is dropped; anything else stays until Apply or Close.
    let discarded = false;
    if (mode === 'staged' && staged.hasDraft()) {
      const check = await staged.releasable();
      if (check.reason) return reply(false, check.reason);
      if (owner.disposed || mode !== 'staged' || !check.still()) return reply(false, 'The staged draft changed. Try Back to LIVE again.');
      discarded = true;
    }
    staged?.dispose();
    staged = null;
    mode = 'live';
    try { if (snapshot().detached) await bind(); }
    catch (error) { return reply(false, error.message); }
    reply(true);
    post({ ...packet(), type: 'liveResume', previous: link, discarded });
    return true;
  }

  function retain(message) {
    if (mode === 'staged') return staged.receive(message);
    if (!linked(message)) return false;
    if (!transfer) transfer = {};
    const text = snapshot().text;
    if (message.type === 'viewerCodeView' && exact(message, ['type', 'generation', 'draftId', 'view']) && safeView(message.view, text.length)) {
      transfer.view = message.view;
      return true;
    }
    if (message.type === 'viewerCodeCheckpoint' && exact(message, ['type', 'generation', 'draftId', 'text', 'history']) &&
        message.text === text && (message.history === null || safeHistory(message.history))) {
      transfer.history = message.history;
      transfer.text = text;
      return true;
    }
    return false;
  }

  function run(message, callback, ordered) {
    inProgress += 1;
    const work = queue.catch(() => {}).then(() => {
      if (owner.disposed || !isCurrent() || message.generation !== owner.generation) return false;
      return callback();
    }).finally(() => { inProgress -= 1; });
    if (ordered) queue = work;
    return work;
  }

  const dispose = () => {
    if (owner.disposed) return;
    owner.disposed = true;
    // Nothing from the closed page can reach the document after this: the bridge and this adapter refuse it.
    if (bridge) {
      const { document, range, text } = snapshot(), texts = mirror.texts.filter(kept => kept !== text);
      if (texts.length) recovery.keep(vscode, { def: defPath, file: sourcePath, document, range, texts, known: mirror.known });
    }
    bridge?.dispose();
    staged?.dispose();
    linkedStatus.dispose();
    closeListener?.dispose();
  };
  const closeListener = panel.onDidDispose(dispose);

  return {
    get generation() { return owner.generation; },
    get mode() { return mode; },
    selectionEpoch: owner.selectionEpoch,
    receive(message) {
      if (message?.type === 'viewerCodeCheckpoint' || message?.type === 'viewerCodeView') return run(message, () => retain(message), true);
      if (message?.type === 'liveHeaderReady' || message?.type === 'liveStatus' || message?.type === 'liveSeen' || message?.type === 'liveKeep') return Promise.resolve(report(message));
      if (typeof message?.type === 'string' && message.type.startsWith('live')) return run(message, () => handle(message), true);
      if (!editor.validDraftMessage(message)) return Promise.resolve(false);
      if (message.type === 'moveLabDraftOpen') return run(message, () => handle(message), true);
      if (mode === 'staged') return staged.receive(message);
      if (kind !== 'code' && (LANGUAGE.has(message.type) || message.type === 'moveLabDraftCatalogInsert')) return Promise.resolve(false);
      if (!LANGUAGE.has(message.type)) {
        // A catalog insert is a tool change: it is never typed into the live text.
        if (message.type === 'moveLabDraftCatalogInsert' && linked(message)) {
          post({ type: 'moveLabDraftCatalogSnippet', draftId: message.draftId, requestId: message.requestId, version: rev(), ok: false,
            reason: 'Catalog inserts go through a staged draft. Use Staged changes.' });
        }
        return Promise.resolve(false);
      }
      if (!linked(message)) return Promise.resolve(false);
      return run(message, () => {
        const ed = editorState();
        ed.sources.set(draft.id, snapshot().document.getText());
        return editor.handleDraftMessage(owner, message, context);
      }, message.type === 'moveLabDraftView');
    },
    invalidateReview() { staged?.invalidateReview(); },
    // A file-backed dirty document belongs to VS Code's Save/Discard prompt.
    // A staged draft or text still in transit does not. Never silently close it.
    canCloseTab() {
      return mode === 'live' && bridge && !snapshot().detached &&
        !behind('native') && !behind('viewer') && !transfer?.view?.composing &&
        !restored.length && !mirror.texts.some(text => text !== snapshot().text);
    },
    pending() { return inProgress > 0 || Boolean(staged?.pending()); },
    movementStatus() {
      if (mode === 'staged') return staged.movementStatus();
      if (bridge && !snapshot().detached && (!transfer?.view || !transfer.history || transfer.text !== snapshot().text)) {
        return { allowed: false, reason: 'The current text view and Undo/Redo history are not available for a window move.' };
      }
      if (transfer?.view?.composing) return { allowed: false, reason: 'Finish the current text composition before moving this editor.' };
      return { allowed: true, reason: '' };
    },
    async reattach(generation, current) {
      await queue.catch(() => {});
      if (owner.disposed || !current()) return null;
      owner.generation = generation;
      if (mode === 'staged') {
        const retained = await staged.reattach(generation, current);
        return retained && { ...retained, mode: 'staged', liveId: draft.id };
      }
      if (!bridge || snapshot().detached) return null;
      // The new page starts from the document as it is.
      current();
      const history = transfer?.text === snapshot().text ? transfer.history : null;
      return { draft: packet(), view: transfer?.view ?? null, history: history ?? null, incomplete: !history };
    },
    dispose
  };
}

module.exports = { createViewerCodeLiveHost };
