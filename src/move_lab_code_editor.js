'use strict';

// Move Lab "Edit in Viewer": one detected controller, edited as a retained in-memory draft. Nothing is written until an
// explicit Apply of the exact review the user saw, and the write is the existing reviewed workspace patch (one VS Code
// edit, one native Undo step, never a save). Open in VS Code is a separate, unchanged route.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DraftRegistry } = require('./viewer_code_draft');
const { hash } = require('./mutation_safety');

const registry = new DraftRegistry();
const MAX_TEXT = 1024 * 1024;
const HISTORY_TRANSFER_LIMIT = 4 * MAX_TEXT;
const fileKey = value => process.platform === 'win32' ? path.resolve(String(value)).toLowerCase() : path.resolve(String(value));
const TYPES = ['moveLabDraftOpen', 'moveLabDraftEdit', 'moveLabDraftReview', 'moveLabDraftCancelReview', 'moveLabDraftApply', 'moveLabDraftComplete', 'moveLabDraftHover', 'moveLabDraftSignature', 'moveLabDraftDiagnose', 'moveLabDraftView', 'moveLabDraftClose', 'moveLabDraftCopy', 'moveLabDraftPaste', 'moveLabDraftReveal', 'moveLabDraftCatalog', 'moveLabDraftCatalogInsert', 'moveLabDraftNavigate', 'moveLabDraftNavigateOpen'];

function validDraftMessage(message) {
  if (!message || !TYPES.includes(message.type)) return false;
  const keys = Object.keys(message).sort().join('|'), exact = list => keys === list.slice().sort().join('|');
  const generation = Number.isInteger(message.generation) && message.generation >= 0, id = typeof message.draftId === 'string' && /^draft-\d+$/.test(message.draftId);
  const requestId = Number.isSafeInteger(message.requestId) && message.requestId > 0;
  switch (message.type) {
    case 'moveLabDraftOpen': return generation && Number.isInteger(message.selectionEpoch) && message.selectionEpoch >= 0 &&
      (exact(['type', 'generation', 'selectionEpoch']) || requestId && exact(['type', 'generation', 'selectionEpoch', 'requestId']));
    case 'moveLabDraftEdit': return exact(['type', 'generation', 'draftId', 'text']) && generation && id && typeof message.text === 'string' && message.text.length <= MAX_TEXT;
    case 'moveLabDraftReview': case 'moveLabDraftCancelReview': return exact(['type', 'generation', 'draftId', 'requestId']) && generation && id && requestId;
    case 'moveLabDraftClose': return exact(['type', 'generation', 'draftId']) && generation && id;
    case 'moveLabDraftApply': return exact(['type', 'generation', 'draftId', 'reviewId']) && generation && id && typeof message.reviewId === 'string' && message.reviewId.length <= 64;
    // Editor view state only (caret, selection, scroll) so a retained draft reopens where it was left. Never touches text or source.
    case 'moveLabDraftView': return exact(['type', 'generation', 'draftId', 'start', 'end', 'direction', 'scrollTop']) && generation && id && [message.start, message.end, message.scrollTop].every(n => Number.isSafeInteger(n) && n >= 0 && n <= MAX_TEXT * 10) && ['none', 'forward', 'backward'].includes(message.direction);
    case 'moveLabDraftDiagnose': return exact(['type', 'generation', 'draftId', 'requestId']) && generation && id && Number.isInteger(message.requestId) && message.requestId >= 0;
    case 'moveLabDraftComplete': return (exact(['type', 'generation', 'draftId', 'requestId', 'offset']) || exact(['type', 'generation', 'draftId', 'requestId', 'offset', 'trigger']) && typeof message.trigger === 'string' && message.trigger.length === 1) && generation && id && Number.isInteger(message.requestId) && message.requestId >= 0 && Number.isInteger(message.offset) && message.offset >= 0;
    case 'moveLabDraftHover': case 'moveLabDraftSignature': return exact(['type', 'generation', 'draftId', 'requestId', 'offset']) && generation && id && Number.isInteger(message.requestId) && message.requestId >= 0 && Number.isInteger(message.offset) && message.offset >= 0;
    case 'moveLabDraftCopy': return exact(['type', 'generation', 'draftId', 'requestId', 'start', 'end', 'text']) && generation && id && requestId && Number.isSafeInteger(message.start) && message.start >= 0 && Number.isSafeInteger(message.end) && message.end > message.start && typeof message.text === 'string' && message.text.length === message.end - message.start && message.text.length <= MAX_TEXT;
    case 'moveLabDraftReveal': return exact(['type', 'generation', 'draftId', 'requestId', 'start', 'end', 'direction', 'text']) && generation && id && requestId && Number.isSafeInteger(message.start) && message.start >= 0 && Number.isSafeInteger(message.end) && message.end >= message.start && ['none', 'forward', 'backward'].includes(message.direction) && typeof message.text === 'string' && message.text.length === message.end - message.start && message.text.length <= MAX_TEXT;
    case 'moveLabDraftCatalog': return exact(['type', 'generation', 'draftId', 'requestId']) && generation && id && requestId;
    case 'moveLabDraftCatalogInsert': return exact(['type', 'generation', 'draftId', 'requestId', 'kind', 'name', 'mode', 'offset']) && generation && id && requestId && ['controller', 'trigger', 'logic'].includes(message.kind) && (['required', 'all'].includes(message.mode) || message.mode === 'options' && message.kind === 'controller') && typeof message.name === 'string' && message.name.length > 0 && message.name.length <= 200 && Number.isSafeInteger(message.offset) && message.offset >= 0 && message.offset <= MAX_TEXT;
    case 'moveLabDraftNavigate': return exact(['type', 'generation', 'draftId', 'requestId', 'mode', 'offset']) && generation && id && requestId && ['definition', 'references', 'peekDefinition', 'peekReferences'].includes(message.mode) && Number.isSafeInteger(message.offset) && message.offset >= 0 && message.offset <= MAX_TEXT;
    case 'moveLabDraftNavigateOpen': return exact(['type', 'generation', 'draftId', 'requestId', 'listId', 'index']) && generation && id && requestId && Number.isSafeInteger(message.listId) && message.listId > 0 && Number.isSafeInteger(message.index) && message.index >= 0 && message.index < 500;
    case 'moveLabDraftPaste': return exact(['type', 'generation', 'draftId', 'requestId']) && generation && id && requestId;
    default: return false;
  }
}

// Exact line diff of the draft range: unchanged edges become context, the middle is shown as removed/added lines.
function lineDiff(before, after, context = 2) {
  const a = before.split(/\r?\n/), b = after.split(/\r?\n/);
  let head = 0; while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0; while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const rows = [];
  for (let i = Math.max(0, head - context); i < head; i += 1) rows.push({ type: 'ctx', text: a[i] });
  for (let i = head; i < a.length - tail; i += 1) rows.push({ type: 'del', text: a[i] });
  for (let i = head; i < b.length - tail; i += 1) rows.push({ type: 'add', text: b[i] });
  for (let i = a.length - tail; i < Math.min(a.length, a.length - tail + context); i += 1) rows.push({ type: 'ctx', text: a[i] });
  return rows;
}
// A browser textarea always exposes LF. The host keeps the source's own line endings and converts at the boundary:
// text in (LF -> source EOL), cursor offsets in (LF -> source offsets), provider ranges/diagnostics out (source -> LF).
const toLf = value => String(value).replace(/\r\n?/g, '\n');
const fromLf = (value, eol) => eol === '\r\n' ? toLf(value).replace(/\n/g, '\r\n') : toLf(value);
const sourceOffset = (text, lfOffset) => { if (!text.includes('\r\n')) return lfOffset; let at = 0, lf = 0; while (lf < lfOffset && at < text.length) { at += text[at] === '\r' && text[at + 1] === '\n' ? 2 : 1; lf += 1; } return at; };
const pageOffset = (text, offset) => { if (!text.includes('\r\n')) return offset; const head = text.slice(0, offset), pairs = head.split('\r\n').length - 1; return offset - pairs; };
// Mixed line endings (CRLF plus bare LF or CR) cannot be preserved by the viewer draft, so Review/Apply refuse them and offer the native editor.
const mixedEol = text => { const s = String(text), kinds = [/\r\n/.test(s), /(^|[^\r])\n/.test(s), /\r(?!\n)/.test(s)]; return kinds.filter(Boolean).length > 1; };
const MIXED_EOL_REASON = 'This file mixes LF and CRLF line endings, which the viewer editor cannot preserve, so nothing was written. Use Open Full Text Native to edit it.';
function draftEolRefusal(filename, documentText, draftSource) {
  if (mixedEol(documentText) || mixedEol(draftSource)) return MIXED_EOL_REASON;
  try {
    // VS Code may normalize getText() even for a clean open document. Inspect the actual owner file too.
    const bytes = fs.readFileSync(filename);
    const bom = bytes.length >= 2 ? bytes.readUInt16BE(0) : 0;
    const encoding = bom === 0xfffe ? 'utf-16le' : bom === 0xfeff ? 'utf-16be' : 'utf-8';
    return mixedEol(new TextDecoder(encoding).decode(bytes)) ? MIXED_EOL_REASON : '';
  } catch (_) {
    return 'Could not verify the source file line endings on disk, so nothing was written. Check access to the file or use Open Full Text Native.';
  }
}
const plainSnippet =value => String(value).replace(/\$\{\d+:([^}]*)\}/g, '$1').replace(/\$\{\d+\}|\$\d+|\$0/g, '');
function completionRows(result, rangeOffsets = []) {
  const list = Array.isArray(result) ? result : result?.items || [];
  return list.slice(0, 50).map((item, index) => {
    const label = typeof item.label === 'string' ? item.label : item.label?.label || '';
    const isSnippet = item.insertText && typeof item.insertText === 'object' && typeof item.insertText.value === 'string';
    const raw = item.insertText === undefined ? label : typeof item.insertText === 'string' ? item.insertText : item.insertText?.value ?? label;
    return { label, insert: raw, ...(isSnippet ? { snippet: true } : {}), detail: typeof item.detail === 'string' ? item.detail : '', ...(rangeOffsets[index] ? { range: rangeOffsets[index] } : {}) };
  }).filter(row => row.label);
}

// Read-only help rendering: hover markdown becomes plain text; signature help becomes label + parameter spans.
function plainMarkdown(value) { return String(value || '').replace(/```[a-z]*\n?/gi, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,6}\s*/gm, '').replace(/`([^`]*)`/g, '$1').trim(); }
function hoverText(result) {
  if (!result) return '';
  const parts = Array.isArray(result.contents) ? result.contents : [result.contents];
  return parts.map(part => (typeof part === 'string' ? part : part?.value || '')).map(plainMarkdown).filter(Boolean).join('\n\n').slice(0, 4000);
}
function signatureInfo(result) {
  const signatures = result?.signatures || []; if (!signatures.length) return null;
  const index = Number.isInteger(result.activeSignature) && signatures[result.activeSignature] ? result.activeSignature : 0, signature = signatures[index];
  const params = (signature.parameters || []).map(parameter => { const label = parameter.label; if (Array.isArray(label)) return { text: String(signature.label).slice(label[0], label[1]) }; return { text: String(label) }; });
  const activeParameter = Number.isInteger(signature.activeParameter) ? signature.activeParameter : Number.isInteger(result.activeParameter) ? result.activeParameter : 0;
  const documentation = typeof signature.documentation === 'string' ? signature.documentation : signature.documentation?.value || '';
  const parameterDoc = (() => { const doc = signature.parameters?.[activeParameter]?.documentation; return typeof doc === 'string' ? doc : doc?.value || ''; })();
  return { label: String(signature.label), activeParameter, params, documentation: plainMarkdown(documentation).slice(0, 1500), parameterDocumentation: plainMarkdown(parameterDoc).slice(0, 800), signatureCount: signatures.length, activeSignature: index };
}

function state(owner) { return owner.codeEditor || (owner.codeEditor = { token: Symbol('move-lab-code-editor'), drafts: new Map(), sources: new Map(), views: new Map(), pendingOpen: null, activeDraftId: null, reviewSequence: 0, review: null }); }
function releaseAll(owner) { const ed = owner.codeEditor; if (!ed) return; ed.pendingOpen = null; for (const id of ed.drafts.keys()) registry.release(id, ed.token); ed.review = null; ed.activeDraftId = null; }
function recoverable(id) { return registry.recover(id); }

function draftPacket(ed, draft) {
  const text = ed.sources.get(draft.id);
  return { type:'moveLabDraftState', eol:text.includes('\r\n') ? '\r\n' : '\n',
    draftId:draft.id, version:draft.version, text:toLf(draft.text), label:draft.scope.label,
    fileLabel:path.basename(draft.filename), line:draft.scope.line, languageId:draft.scope.languageId,
    ...(draft.scope.kind==='code' ? { originalText:toLf(draft.startingText), sourceColumn:draft.range.start > 0
      ? draft.range.start - text.lastIndexOf('\n',draft.range.start-1) - 1 : 0 } : {}),
    dirtyNative:draft.documentState.dirty, view:ed.views.get(draft.id)||null };
}

function retainedDraft(owner) {
  const ed=owner.codeEditor;
  return ed?.activeDraftId ? draftPacket(ed,registry.get(ed.activeDraftId,ed.token)) : null;
}

// Why the open draft may not be dropped to return to live typing. Empty only when nothing at all would be lost.
function discardReason(owner, ctx) {
  const ed = owner.codeEditor;
  if (!ed?.activeDraftId) return '';
  const keep = 'Apply or close the staged draft first.';
  try {
    const draft = registry.get(ed.activeDraftId, ed.token);
    if (draft.text !== draft.startingText || ed.review || ed.askingOptions || ed.pendingOpen) return keep;
    // Saved, unchanged on disk and still assigned to this DEF, as Review requires.
    if (ctx.captureDraftSource().sourceText !== ed.sources.get(draft.id)) throw Error('The source file changed.');
    return '';
  } catch (error) { return error.message + ' ' + keep; }
}

function invalidateClientReview(owner) {
  const ed=owner.codeEditor;
  if (ed) { ed.review=null;ed.reviewSequence++;ed.pendingOpen=null; }
}


function controllerDraftSource(owner, ctx, route) {
  const current = ctx.buildModel(owner.defPath, owner.p1Action, owner.p2Action, owner.timelineScope);
  const controller = (current.attacks?.controllers || []).find(item => fileKey(item.filename) === fileKey(route.filename) && item.line === route.line);
  if (!controller) throw new Error('That controller is no longer detected in the connected files.');
  const snapshot = ctx.sourceText(route.filename);
  if (hash(snapshot.text.slice(controller.start, controller.end)) !== controller.rangeHash) throw new Error('The controller changed on disk. Refresh Move Lab and select it again.');
  const open = (ctx.vscode.workspace.textDocuments || []).find(document => fileKey(document.fileName) === fileKey(route.filename));
  return {
    filename: route.filename, sourceText: snapshot.text,
    scope: { kind: 'controller', label: controller.label, line: controller.line, stateNumber: controller.stateNumber, languageId: /\.zss$/i.test(route.filename) ? 'zss' : 'ikemen-cns' },
    range: { start: controller.start, end: controller.end },
    documentState: open ? { open: true, dirty: open.isDirty === true, version: open.version } : { open: false }
  };
}

async function handleDraftMessage(owner, message, ctx) {
  const vscode = ctx.vscode, ed = state(owner), post = payload => {
    const packet={...payload,generation:message.generation};
    return ctx.postDraft ? ctx.postDraft(packet) : owner.panel.webview.postMessage(packet);
  };
  const result = payload => post({ type: 'moveLabDraftResult', draftId: message.draftId || null,
    requestType: message.type, requestId: message.requestId, reviewId: message.reviewId, ...payload });
  const fail = (reason, extra = {}) => { result({ applied: false, reason, ...extra }); return false; };
  // A live draft is a view of the real document; it is never in the registry, so it cannot be reviewed or applied.
  const draftOf = () => { const draft = ed.drafts.get(message.draftId); if (!draft) throw new Error('That draft is not open in this Move Lab.'); return draft.live ? draft : registry.get(draft.id, ed.token); };
  let opening;
  const openOwnerCurrent = () => !owner.disposed && !owner.tombstone && owner.generation === message.generation &&
    owner.panel.active && (typeof owner.isCurrent !== 'function' || owner.isCurrent());
  const openPending = () => ed.pendingOpen === opening && openOwnerCurrent();
  const openSelectionCurrent = () => owner.selectionEpoch === message.selectionEpoch && owner.source === opening.source;
  try {
    if (message.type === 'moveLabDraftOpen') {
      if (!openOwnerCurrent()) return false;
      if (message.selectionEpoch !== owner.selectionEpoch || !owner.source) return fail('The selection changed. Select the controller again.');
      if (!ctx.captureDraftSource && owner.source.kind !== 'hitdef') return fail('Edit in Viewer works on a detected HitDef controller. Select one first.');
      opening = { source: owner.source };
      ed.pendingOpen = opening;
      const route = await ctx.resolveSelected(owner);
      if (!openPending()) return false;
      if (!openSelectionCurrent()) return fail('The selection changed. Select the controller again.');
      if (!route?.available) return fail(route?.reason || 'Move Lab no longer owns this source.');
      const source = (ctx.captureDraftSource || controllerDraftSource)(owner, ctx, route);
      const draft = registry.open({ ...source, ownerDef: owner.defPath, engine: ctx.engine || 'ikemen-go', owner: ed.token });
      ed.drafts.set(draft.id, draft); ed.sources.set(draft.id, source.sourceText);
      ed.activeDraftId = draft.id;
      ed.reviewSequence = message.requestId || 0;
      ed.review = null;
      post({ ...draftPacket(ed,draft),requestId:message.requestId });
      return true;
    }
    const draft = draftOf();
    if (message.type === 'moveLabDraftView') { const length = toLf(draft.text).length, start = Math.min(message.start, length), end = Math.min(Math.max(message.end, start), length); ed.views.set(draft.id, { start, end, direction: message.direction, scrollTop: message.scrollTop }); return true; }
    if (draft.id !== ed.activeDraftId) return fail('That draft is no longer active in this editor.');
    if (message.type === 'moveLabDraftNavigate' || message.type === 'moveLabDraftNavigateOpen') {
      const version = draft.version;
      // As for the selection handoff: once the native editor is up this tab is no longer active.
      const current = shown => !owner.disposed && owner.generation === message.generation && ed.activeDraftId === draft.id && ed.drafts.has(draft.id) && draft.version === version && (shown || openOwnerCurrent());
      return require('./viewer_code_navigation').handle({ ctx, ed, draft, message, post, current, sourceOffset });
    }
    // Opens the exact native file at this selection. It never writes; the editor's host owns the source checks.
    if (message.type === 'moveLabDraftReveal') {
      const version = draft.version;
      ed.revealRequest = message.requestId;
      // Showing the native editor deactivates this tab, so only the checks before that require it to be active.
      const current = shown => !owner.disposed && owner.generation === message.generation && ed.revealRequest === message.requestId &&
        ed.activeDraftId === draft.id && ed.drafts.has(draft.id) && draft.version === version && (shown || openOwnerCurrent());
      const reply = payload => { post({ type: 'moveLabDraftRevealed', draftId: message.draftId, requestId: message.requestId, ...payload }); return payload.ok; };
      if (!ctx.revealDraft) return reply({ ok: false, reason: 'This editor cannot open a selection in VS Code.' });
      if (!current(false) || toLf(draft.text).slice(message.start, message.end) !== message.text) return reply({ ok: false, reason: 'Not opened: the draft or editor changed. Try again.' });
      return reply(await ctx.revealDraft(draft, message, current));
    }
    // Clipboard access happens only for these user commands. Neither the text nor a host error is logged or echoed.
    if (message.type === 'moveLabDraftCopy' || message.type === 'moveLabDraftPaste') {
      const version = draft.version, paste = message.type === 'moveLabDraftPaste';
      const current = () => openOwnerCurrent() && ed.activeDraftId === draft.id && ed.drafts.has(draft.id) && draft.version === version;
      const reply = payload => { post({ type: 'moveLabDraftClipboard', draftId: message.draftId, requestId: message.requestId, ...payload }); return payload.ok; };
      const stale = () => reply({ ok: false, reason: paste ? 'Nothing was pasted because the draft or editor changed.' : 'Nothing was removed because the draft or editor changed.' });
      if (!current() || !paste && toLf(draft.text).slice(message.start, message.end) !== message.text) return stale();
      let text = '';
      try {
        if (paste) text = String(await vscode.env.clipboard.readText()).replace(/\r\n?/g, '\n');
        else await vscode.env.clipboard.writeText(fromLf(message.text, ed.sources.get(draft.id).includes('\r\n') ? '\r\n' : '\n'));
      } catch (_) {
        return reply({ ok: false, reason: paste ? 'The clipboard could not be read. Nothing was pasted.' : 'The clipboard could not be written. Nothing was removed.' });
      }
      if (!current()) return stale();
      if (text.length > MAX_TEXT) return reply({ ok: false, reason: 'The clipboard text is too large for this draft. Nothing was pasted.' });
      return reply(paste ? { ok: true, text } : { ok: true });
    }
    if (message.type === 'moveLabDraftReview' || message.type === 'moveLabDraftCancelReview') {
      if (!Number.isSafeInteger(message.requestId) || message.requestId <= ed.reviewSequence) return false;
      ed.reviewSequence = message.requestId;
      ed.review = null;
    }
    if (message.type === 'moveLabDraftEdit') { registry.edit(draft.id, ed.token, fromLf(message.text, ed.sources.get(draft.id).includes('\r\n') ? '\r\n' : '\n')); ed.review = null; post({ type: 'moveLabDraftEdited', draftId: draft.id, version: draft.version }); return true; }
    if (message.type === 'moveLabDraftClose') { registry.close(draft.id, ed.token); ed.drafts.delete(draft.id); ed.sources.delete(draft.id); ed.views.delete(draft.id); ed.review = null; ed.activeDraftId = null; result({ applied: false, closed: true }); return true; }
    if (message.type === 'moveLabDraftCancelReview') { result({ applied: false, reason: 'cancelled', draftKept: true, version: draft.version }); return true; }
    if (message.type === 'moveLabDraftReview') {
      const document = await ctx.documentFor(draft.filename);
      if (owner.generation !== message.generation || ed.activeDraftId !== draft.id || ed.reviewSequence !== message.requestId) return false;
      ctx.assertDraftSource?.(draft, document);
      const eolRefusal = draftEolRefusal(draft.filename, document.getText(), ed.sources.get(draft.id));
      if (eolRefusal) { ed.review = null; return fail(eolRefusal, { draftId: draft.id, draftKept: true, offerNative: true }); }
      const reviewed = registry.review(draft.id, ed.token, document);
      ed.review = { id: crypto.randomBytes(8).toString('hex'), draftId: draft.id, generation: owner.generation, draftVersion: draft.version, beforeHash: reviewed.operation.beforeHash, afterHash: reviewed.operation.afterHash };
      post({ type: 'moveLabDraftReview', draftId: draft.id, requestId: message.requestId, reviewId: ed.review.id, version: draft.version, file: path.basename(draft.filename), label: draft.scope.label, diff: lineDiff(reviewed.before, reviewed.after), policy: reviewed.operation.policy });
      return true;
    }
    if (message.type === 'moveLabDraftApply') {
      const review = ed.review;
      if (!review || review.id !== message.reviewId || review.draftId !== draft.id || review.generation !== message.generation || review.draftVersion !== draft.version) return fail('The draft changed since it was reviewed. Review it again.', { needsReview: true });
      const document = await ctx.documentFor(draft.filename);
      const reviewCurrent = () => owner.generation === message.generation && ed.activeDraftId === draft.id && ed.review === review;
      if (!reviewCurrent()) return fail('The draft changed since it was reviewed. Review it again.', { needsReview: true });
      ctx.assertDraftSource?.(draft, document);
      const eolRefusal = draftEolRefusal(draft.filename, document.getText(), ed.sources.get(draft.id));
      if (eolRefusal) { ed.review = null; return fail(eolRefusal, { draftId: draft.id, draftKept: true, offerNative: true }); }
      const outcome = await registry.apply(draft.id, ed.token, document, { workspace: vscode.workspace, WorkspaceEdit: vscode.WorkspaceEdit, Range: vscode.Range }, fresh => {
        if (!reviewCurrent() || fresh.draftVersion !== review.draftVersion || fresh.operation.beforeHash !== review.beforeHash || fresh.operation.afterHash !== review.afterHash) return false;
        ctx.assertDraftSource?.(draft, document);
        return true;
      });
      if (ed.review === review) ed.review = null;
      if (!outcome.applied) return fail('The source changed while the review was open. Review it again.', { needsReview: true });
      if (ed.activeDraftId === draft.id) ed.activeDraftId = null;
      ed.drafts.delete(draft.id); ed.sources.delete(draft.id); ed.views.delete(draft.id);
      const source = owner.source;
      if (source && fileKey(source.filename) === fileKey(draft.filename) && source.line === draft.scope.line && ctx.reselect) ctx.reselect(owner, source);
      result({ applied: true });
      return true;
    }
    if (message.type === 'moveLabDraftDiagnose') {
      const reply = extra => post({ type: 'moveLabDraftDiagnostics', draftId: draft.id, requestId: message.requestId, diagnostics: [], total: 0, ...extra });
      if (!ctx.languageService?.diagnose) { reply({ version: draft.version, status: 'unavailable' }); return true; }
      const result = ctx.languageService.diagnose({ draft, sourceText: ed.sources.get(draft.id) });
      const text = draft.text, send = (found, extra) => reply({ version: found.draftVersion, status: found.status, diagnostics: (found.diagnostics || []).map(d => ({ ...d, start: pageOffset(text, d.start), end: pageOffset(text, d.end) })), total: found.total || 0, ...extra });
      send(result, result.more ? { pending: true } : {});
      // Not awaited: the project checks must not hold up this message or the next edit.
      if (result.more) void result.more.then(found => { if (ed.drafts.has(draft.id)) send(found, { notes: found.notes || [] }); }).catch(() => {});
      return true;
    }
    if (message.type === 'moveLabDraftHover' || message.type === 'moveLabDraftSignature') {
      const kind = message.type === 'moveLabDraftHover' ? 'hover' : 'signature', reply = extra => post({ type: 'moveLabDraftHelp', kind, draftId: draft.id, requestId: message.requestId, ...extra });
      if (message.offset > toLf(draft.text).length) return fail('The cursor is outside the draft.');
      if (!ctx.languageService) { reply({ version: draft.version, status: 'unavailable' }); return true; }
      const result = await ctx.languageService.request({ draft, sourceText: ed.sources.get(draft.id), kind, offset: sourceOffset(draft.text, message.offset) });
      reply({ version: result.draftVersion, status: result.status === 'ok' ? (result.result ? 'ok' : 'empty') : result.status, ...(result.status === 'ok' && result.result ? (kind === 'hover' ? { text: hoverText(result.result) } : { signature: signatureInfo(result.result) }) : {}) });
      return true;
    }
    if (message.type === 'moveLabDraftCatalog' || message.type === 'moveLabDraftCatalogInsert') {
      const insert = message.type === 'moveLabDraftCatalogInsert';
      const reply = extra => post({ type: insert ? 'moveLabDraftCatalogSnippet' : 'moveLabDraftCatalogList', draftId: draft.id, requestId: message.requestId, version: draft.version, ...extra });
      const refuse = reason => { reply(insert ? { ok: false, reason } : { status: 'unavailable', reason }); return false; };
      if (!openOwnerCurrent()) return refuse('The editor changed. Nothing was inserted.');
      if (insert && message.offset > toLf(draft.text).length) return refuse('The cursor is outside the draft.');
      const source = ctx.languageService?.catalog?.({ draft, sourceText: ed.sources.get(draft.id), offset: insert ? sourceOffset(draft.text, message.offset) : 0 });
      if (!source) return refuse('The language catalog is not available.');
      const catalogs = require('./viewer_code_catalog');
      if (insert && message.mode === 'options') {
        // One set of questions at a time. Whatever changes while they are open declines the answers.
        if (ed.askingOptions) return refuse('Finish the controller questions that are already open.');
        const asked = catalogs.optionsTarget(source, message.name);
        if (!asked.ok) { reply(asked); return false; }
        const version = draft.version, text = draft.text;
        const still = () => openOwnerCurrent() && ed.activeDraftId === draft.id && ed.drafts.has(draft.id) && draft.version === version && draft.text === text;
        ed.askingOptions = true;
        let inserted;
        try {
          inserted = await require('./controller_options').controllerTextWithOptions(ctx.vscode, asked.controller, source.languageId, source.experience);
        } catch (error) { return refuse(error.message + ' Nothing was inserted.'); }
        finally { ed.askingOptions = false; }
        if (inserted === undefined) {
          // The dialog took the keyboard. Give it back only while this editor is still the one in front.
          let restore = still();
          if (restore) {
            try { await owner.panel.reveal?.(owner.panel.viewColumn, false); } catch { restore = false; }
            restore = restore && still();
          }
          reply({ ok: false, reason: 'Cancelled. Nothing was inserted.', restore });
          return false;
        }
        if (!still()) return refuse('The draft or editor changed while the questions were open. Nothing was inserted.');
        // The source is checked again as for Review: saved, unchanged and still assigned to this DEF.
        try {
          const captured = ctx.captureDraftSource?.(owner.source);
          if (captured && captured.sourceText !== ed.sources.get(draft.id)) throw Error('The source file changed.');
        } catch (error) { return refuse(error.message + ' Nothing was inserted.'); }
        reply({ ok: true, insert: inserted, literal: true });
        return true;
      }
      reply(insert ? catalogs.insertion(source, message.kind, message.name, message.mode) : { status: 'ok', catalog: catalogs.list(source) });
      return true;
    }
    if (message.type === 'moveLabDraftComplete') {
      if (message.offset > toLf(draft.text).length) return fail('The cursor is outside the draft.');
      if (!ctx.languageService) { post({ type: 'moveLabDraftCompletion', draftId: draft.id, requestId: message.requestId, version: draft.version, status: 'unavailable', items: [] }); return true; }
      const result = await ctx.languageService.request({ draft, sourceText: ed.sources.get(draft.id), kind: 'completion', offset: sourceOffset(draft.text, message.offset), ...(message.trigger ? { triggerCharacter: message.trigger } : {}) });
      const pageRanges = (result.rangeOffsets || []).map(r => r && { start: pageOffset(draft.text, r.start), end: pageOffset(draft.text, r.end) });
      post({ type: 'moveLabDraftCompletion', draftId: draft.id, requestId: message.requestId, version: result.draftVersion, status: result.status, items: result.status === 'ok' ? completionRows(result.result, pageRanges) : [] });
      return true;
    }
    return false;
  } catch (error) {
    if (opening && !openPending()) return false;
    if (opening && !openSelectionCurrent()) return fail('The selection changed. Select the controller again.');
    const needsReview = /stale|changed|document/.test(String(error.code || error.message));
    if (needsReview && ed.review && ed.review.draftId === message.draftId && ed.review.id === message.reviewId) ed.review = null;
    return fail(error.message, { draftId: message.draftId || null, needsReview });
  } finally {
    if (opening && ed.pendingOpen === opening) ed.pendingOpen = null;
  }
}

// Compact command menu: every function also works from here, so an intercepted shortcut never blocks it.
const codeSurface = require('./viewer_code_surface');
const MENU = [['Undo', 'Undo', 'Undo (Ctrl+Z)'], ['Redo', 'Redo', 'Redo (Ctrl+Y)'], ['Indent', 'Indent', 'Indent selected lines (Tab)'], ['Outdent', 'Outdent', 'Outdent selected lines (Shift+Tab)'], ['Comment', 'Comment', 'Toggle line comment (Ctrl+/)'], ['Bracket', 'Bracket', 'Go to matching bracket (Ctrl+Shift+\\)'], ['Find', 'Find', 'Find in draft (Ctrl+F)'], ['Replace', 'Replace', 'Find and replace in draft (Ctrl+H)'], ['Goto', 'Go to line', 'Go to draft line (Ctrl+G)'], ['Suggest', 'Suggest', 'Show suggestions (Ctrl+Space)'], ['Hover', 'Info', 'Show information at the caret (Ctrl+K Ctrl+I)'], ['Signature', 'Signature', 'Show parameter help (Ctrl+Shift+Space)'], ['NextProblem', 'Next problem', 'Select the next problem (F8)']];
// Suggestions while typing, on or off. The setting is shared by every Text Editor Viewer.
const AUTO_BUTTON = '<button type="button" id="draftAutoSuggest" aria-pressed="true" data-ikm-action-icon="✧"><span data-ikm-action-label>Auto suggest</span></button>';
// Panel HTML and client script, appended to the generated Move Lab page.
function panelHtml({ sourceLabel, fileTools = '' } = {}) {
  const code = sourceLabel === 'Code range';
  const textarea = '<textarea id="draftText" spellcheck="false" aria-label="' + (code ? 'Code range draft' : 'Controller source draft') + '"' + (code ? ' wrap="off"' : ' style="width:100%;height:100%;font:12px var(--vscode-editor-font-family,monospace);tab-size:4;white-space:pre"') + '></textarea>';
  const completions = '<ul id="draftCompletions" role="listbox" aria-label="Suggestions" hidden style="position:absolute;box-sizing:border-box;left:0;top:0;max-width:100%;overflow:auto;margin:0;padding:2px;list-style:none;background:var(--vscode-editorSuggestWidget-background,var(--vscode-editor-background));border:1px solid var(--vscode-focusBorder)"></ul>';
  return '<section id="draftEditor"' + (code ? ' data-code-range' : '') + ' role="dialog" aria-label="' + (code ? 'Edit code range in viewer' : 'Edit controller in viewer') + '" hidden style="position:fixed;inset:56px 16px 16px;z-index:60;display:none;flex-direction:column;gap:6px;padding:10px;background:var(--vscode-editor-background);border:1px solid var(--vscode-focusBorder)">'
    + '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><b id="draftTitle">' + (code ? 'Code range' : 'Controller') + '</b><span id="draftFile" class="muted"></span><span class="grow" style="flex:1"></span><button id="draftReview">Review changes…</button><button id="draftApply" disabled>Apply</button><button id="draftCancelReview" disabled>Cancel review</button><button id="draftClose">Close draft</button></div>'
    + '<style>#draftEditor{box-sizing:border-box;min-width:0}#draftEditor button,#draftEditor input{font:inherit;min-width:0}#draftEditor textarea{box-sizing:border-box}@media (max-width:520px){#draftEditor{inset:44px 4px 4px!important;padding:6px!important}#draftFind,#draftReplace{flex:1 1 100%}#draftFindBar,#draftGotoBar,#draftMenu{gap:3px!important}}@media (forced-colors:active){#draftEditor{border-color:CanvasText}#draftEditor [data-active="1"]{outline:2px solid Highlight}}</style>'
    + '<div id="draftMenu" role="toolbar" aria-label="Editing commands (these change the draft only)" style="display:flex;gap:4px;flex-wrap:wrap">' + fileTools + MENU.map(([name, label, title]) => `<button type="button" id="draftCmd${name}" title="${title}" aria-label="${title}"${code ? ' data-ikm-action-icon="' + codeSurface.icons[name] + '"' : ''}>${code ? '<span data-ikm-action-label>' + label + '</span>' : label}</button>`).join('') + (code ? AUTO_BUTTON : '') + '</div>'
    + '<div id="draftFindBar" role="search" aria-label="Find and replace in this draft" hidden style="display:none;gap:4px;flex-wrap:wrap;align-items:center"><input id="draftFind" aria-label="Find in draft" placeholder="Find" spellcheck="false"><label title="Match case"><input type="checkbox" id="draftFindCase"> Aa</label><label title="Whole word"><input type="checkbox" id="draftFindWord"> Word</label><label title="Regular expression"><input type="checkbox" id="draftFindRegex"> .*</label><button type="button" id="draftFindPrev" aria-label="Previous match (Shift+F3)">&#8593;</button><button type="button" id="draftFindNext" aria-label="Next match (F3)">&#8595;</button><span id="draftFindCount" role="status" aria-live="polite"></span><input id="draftReplace" aria-label="Replace with" placeholder="Replace" spellcheck="false"><button type="button" id="draftReplaceOne">Replace</button><button type="button" id="draftReplaceAll">Replace all</button><button type="button" id="draftFindClose" aria-label="Close find (Escape)">&#10005;</button></div>'
    + '<div id="draftGotoBar" role="search" aria-label="Go to a line in this draft" hidden style="display:none;gap:4px;flex-wrap:wrap;align-items:center"><label>Go to draft line <input id="draftGotoLine" inputmode="numeric" aria-describedby="draftGotoHint" size="6"></label><button type="button" id="draftGotoGo">Go</button><span id="draftGotoHint" class="muted"></span></div>'
    + '<div id="draftNotice" role="status" aria-live="polite" class="muted"></div><div id="draftPos" class="muted" aria-label="Cursor position in the draft">'
    + (code ? '<span id="draftPositionText"></span><span id="draftEditorFocus"></span>' : '') + '</div>'
    + (code ? '<div class="draft-code-surface"><div class="draft-code-gutter" aria-hidden="true"></div><div class="draft-code-view"><div class="draft-code-ink" aria-hidden="true"><div class="draft-code-block"></div><div class="draft-code-line"></div><div class="draft-code-lines"></div></div>' + textarea + completions + '</div></div>' : '<div style="position:relative;flex:1;min-height:120px">' + textarea + completions + '</div>')
    + '<div id="draftHelp" role="status" aria-live="polite" hidden style="max-height:26%;overflow:auto;padding:4px 6px;border:1px solid var(--vscode-panel-border);white-space:pre-wrap"></div>'
    + '<ul id="draftProblems" aria-label="Problems in this draft (read-only)" hidden style="max-height:22%;overflow:auto;margin:0;padding:2px 6px;list-style:none;border:1px solid var(--vscode-panel-border)"></ul>'
    + '<pre id="draftDiff" aria-label="Exact diff" style="max-height:34%;overflow:auto;margin:0" hidden></pre></section>';
}
function clientScript({ sourceLabel, transport = false, live = false, standaloneStatus = false, autoSuggest = false } = {}) {
  const code = sourceLabel === 'Code range';
  const ops = fs.readFileSync(path.join(__dirname, 'viewer_code_editor_ops.js'), 'utf8'), snippets = fs.readFileSync(path.join(__dirname, 'viewer_snippet.js'), 'utf8'), searchSource = fs.readFileSync(path.join(__dirname, 'viewer_text_search.js'), 'utf8');
  return `(function(){const search=(function(){const module={exports:{}};${searchSource}\nreturn module.exports})();const ops=(function(){const module={exports:{}};${ops}\nreturn module.exports})();const snip=(function(){const module={exports:{}};${snippets}\nreturn module.exports})();const $=id=>document.getElementById(id);let draft=null,reviewId=null,ack=-1,requestSequence=0,completionReq=0,openReq=0,reviewReq=0,cancelReq=0,closing=false,hasSource=false;
const send=(type,extra)=>vscode.postMessage({type,generation,...extra});const note=t=>{$('draftNotice').textContent=t};
const sync=()=>{const b=$('editInViewer');if(b){b.disabled=!hasSource;b.title=hasSource?${JSON.stringify(code ? 'Edit the selected code range. Apply updates the unsaved native document.' : 'Edit the selected HitDef controller here (nothing is written until you review and Apply)')}:${JSON.stringify(code ? 'The selected code range is unavailable.' : 'Select a detected HitDef controller first')}}$('draftApply').disabled=!reviewId;$('draftCancelReview').disabled=!reviewId};
const show=on=>{const p=$('draftEditor');p.hidden=!on;p.style.display=on?'flex':'none'};const hideDiff=()=>{reviewId=null;reviewReq=0;cancelReq=0;$('draftDiff').hidden=true;$('draftDiff').textContent='';sync()};
$('editInViewer').onclick=()=>{openReq=++requestSequence;send('moveLabDraftOpen',{selectionEpoch,requestId:openReq})};globalThis.ikemenDraftDirty=()=>Boolean(draft)&&(draft.originalText??draft.text)!==document.getElementById('draftText').value;
const area=$('draftText'),language=()=>draft?.languageId||'zss';
${standaloneStatus ? 'const statusRow='+require('./viewer_code_status').clientScript()+';' : ''}
const codeView=${code ? codeSurface.clientScript() : 'null'};
if(codeView)globalThis.ikemenRevealDraftOutline=(offset,measured)=>{
  if(!draft||closing||!Number.isSafeInteger(offset)||offset<0)return false;
  const baseline=draft.originalText??draft.text;
  // Rows rebuilt from the live document only apply to a draft of exactly the text they were measured in.
  if(measured!==undefined&&measured!==baseline)return false;
  if(offset>=baseline.length)return false;
  const next=baseline.indexOf('\\n',offset),through=next<0?baseline.length:next+1;
  if(area.value.slice(0,through)!==baseline.slice(0,through))return false;
  jumpTo({start:offset,end:offset});return true;
};
let lastValue='',lastSel=[0,0,'none'],hist=[],redoStack=[],structural=false,restoring=false,session=null,lastKind='',lastTypedAt=0;
const snapshot=()=>({v:lastValue,s:lastSel[0],e:lastSel[1],d:lastSel[2]||'none'});
const currentSelection=()=>[area.selectionStart,area.selectionEnd,area.selectionDirection||'none'];
const histButtons=()=>{$('draftCmdUndo').disabled=!hist.length;$('draftCmdRedo').disabled=!redoStack.length};
function resetHistory(text){lastValue=text;lastSel=[0,0,'none'];hist=[];redoStack=[];session=null;lastKind='';structural=false;restoring=false;histButtons()}
area.addEventListener('click',clearHelp);area.addEventListener('input',()=>{if(!draft)return;clearHelp();clearProblems();hideDiff();
const change=snip.diff(lastValue,area.value);suggestAfter(change);
if(!restoring){const typed=!structural,now=Date.now();if(!(typed&&lastKind==='type'&&now-lastTypedAt<600&&hist.length)){hist.push(snapshot());if(hist.length>200)hist.shift()}redoStack=[];lastTypedAt=now;lastKind=typed?'type':'op'}
if(session&&(restoring||!snip.applyChange(session,change)))session=null;
lastValue=area.value;lastSel=currentSelection();structural=false;
if(draft.live)liveLink.input();else send('moveLabDraftEdit',{draftId:draft.draftId,text:area.value});keepHistory();if(findOn)runFind();updatePos();histButtons();scheduleDiagnostics()});
function restore(s){const dir=transferEnabled?s.d||'none':undefined;restoring=true;area.value=s.v;area.setSelectionRange(s.s,s.e,dir);area.dispatchEvent(new Event('input'));restoring=false;area.setSelectionRange(s.s,s.e,dir);lastSel=[s.s,s.e,dir||'none'];if(codeView)updatePos(true)}
function undo(){if(!hist.length)return;const s=hist.pop();redoStack.push({v:area.value,s:area.selectionStart,e:area.selectionEnd,d:area.selectionDirection||'none'});restore(s)}
function redo(){if(!redoStack.length)return;const s=redoStack.pop();hist.push({v:area.value,s:area.selectionStart,e:area.selectionEnd,d:area.selectionDirection||'none'});restore(s)}
function apply(r,clearSession){if(!r)return;const dir=area.selectionDirection||'none',before=area.value;area.value=r.text;area.setSelectionRange(r.start,r.end,dir);if(r.text!==before){if(clearSession)session=null;structural=true;area.dispatchEvent(new Event('input'))}}
area.addEventListener('keydown',e=>{if(!draft)return;if(e.key==='Control'||e.key==='Meta'||e.key==='Shift'||e.key==='Alt')return;const chord=chordK;chordK=false;lastSel=currentSelection();const sel={text:area.value,start:area.selectionStart,end:area.selectionEnd};
const listOpen=()=>!$('draftCompletions').hidden&&!listStale;
if(!$('draftCompletions').hidden&&['ArrowLeft','ArrowRight','Home','End','PageUp','PageDown'].includes(e.key))closeList();
if(listOpen()&&(e.key==='ArrowDown'||e.key==='ArrowUp')){e.preventDefault();moveActive(e.key==='ArrowDown'?1:-1)}
else if(listOpen()&&(e.key==='Enter'||e.key==='Tab')&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();acceptActive()}
else if(e.key==='Escape'){escapeKey(e)}
else if(session&&e.key==='Tab'&&!e.ctrlKey&&!e.altKey){e.preventDefault();const stop=e.shiftKey?snip.previous(session):snip.next(session);if(stop){area.setSelectionRange(stop.start,stop.end);if(snip.done(session))session=null}}
else if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='f'){e.preventDefault();openFind(false)}
else if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='h'){e.preventDefault();openFind(true)}
else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='g'){e.preventDefault();openGoto()}
else if(e.key==='F3'){e.preventDefault();stepFind(e.shiftKey?-1:1)}
else if(e.key==='F8'){e.preventDefault();nextProblem(e.shiftKey?-1:1)}
else if((e.ctrlKey||e.metaKey)&&e.shiftKey&&(e.key==='\\\\'||e.key==='|')){e.preventDefault();CMDS.Bracket()}
else if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'){e.preventDefault();undo()}
else if((e.ctrlKey||e.metaKey)&&(e.key.toLowerCase()==='y'||(e.shiftKey&&e.key.toLowerCase()==='z'))){e.preventDefault();redo()}
else if(e.key==='Tab'&&!e.ctrlKey&&!e.altKey){e.preventDefault();apply(e.shiftKey?ops.outdent(sel):ops.indent(sel))}
else if(e.key==='Enter'&&!e.ctrlKey&&!e.shiftKey){e.preventDefault();apply(ops.newline(sel,'\\t','\\n'))}
else if((e.ctrlKey||e.metaKey)&&e.key==='/'){e.preventDefault();apply(ops.toggleComment(sel,language()))}
else if((e.ctrlKey||e.metaKey)&&e.shiftKey&&e.key===' '){e.preventDefault();askHelp('moveLabDraftSignature')}
else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();chordK=true;return}
else if(chord&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='i'){e.preventDefault();askHelp('moveLabDraftHover')}
else if((e.ctrlKey||e.metaKey)&&e.key===' '){e.preventDefault();askComplete()}});
let autoSuggest=${autoSuggest===true},askedAt=0,askedAuto=false,listStale=false,autoTimer=null;
function askComplete(trigger,auto){if(!draft)return;const text=area.value,at=area.selectionStart,ask=()=>{if(!draft||auto&&(area.value!==text||area.selectionStart!==at))return;askedAt=area.selectionStart;askedAuto=auto===true;completionReq=++requestSequence;send('moveLabDraftComplete',{draftId:draft.draftId,requestId:completionReq,offset:askedAt,...(trigger?{trigger}:{})})};if(liveLink?.lagging())liveLink.after(ask);else ask()}
// Typing a word, or one of the characters that starts a suggestion in VS Code, asks for the list. It never inserts.
function suggestAfter(change){
  const open=!$('draftCompletions').hidden,typed=!restoring&&!structural&&!composing&&draft,at=area.selectionStart,caret=at===area.selectionEnd;
  clearTimeout(autoTimer);
  const word=/[A-Za-z_$][\\w.$]*$/.test(area.value.slice(Math.max(0,at-200),at)),last=area.value[at-1]||'';
  const added=change.inserted===1&&change.removed===0,erased=open&&change.inserted===0&&change.removed===1&&word;
  const trigger=added&&':=(,"< .$'.includes(last)?last:'';
  if(!autoSuggest||!typed||!caret||!(erased||added&&(trigger||word))){closeList();return}
  const text=area.value;completionReq=0;if(open){listStale=true;$('draftCompletions').dataset.stale='1'}
  autoTimer=setTimeout(()=>{
    if(!draft||area.value!==text||area.selectionStart!==at||area.selectionEnd!==at||document.activeElement!==area)return closeList();
    askComplete(trigger,true);autoTimer=setTimeout(()=>{if(listStale)closeList()},1500);
  },60);
}
function showAutoSuggest(){const b=$('draftAutoSuggest');if(!b)return;b.setAttribute('aria-pressed',String(autoSuggest));b.querySelector('[data-ikm-action-label]').textContent='Auto suggest: '+(autoSuggest?'on':'off');b.title=autoSuggest?'Suggestions appear as you type. Select to show them only with Ctrl+Space':'Suggestions appear only with Ctrl+Space. Select to show them as you type';b.setAttribute('aria-label','Suggestions while typing')}

let helpReq=0,chordK=false;function clearHelp(){helpReq=0;const h=$('draftHelp');h.hidden=true;h.textContent=''}
let diagReq=0,diagTimer=null;
let problems=[];function clearProblems(){diagReq=0;problems=[];if(diagTimer){clearTimeout(diagTimer);diagTimer=null}const l=$('draftProblems');l.hidden=true;l.textContent=''}
function askDiagnostics(){if(!draft)return;diagReq=++requestSequence;send('moveLabDraftDiagnose',{draftId:draft.draftId,requestId:diagReq})}
function scheduleDiagnostics(){if(typeof setTimeout!=='function')return;if(diagTimer)clearTimeout(diagTimer);const d=globalThis.ikemenDraftDiagDelay;diagTimer=setTimeout(()=>{diagTimer=null;askDiagnostics()},d===undefined?300:d)}
function renderProblems(items,notes){const l=$('draftProblems'),unchecked=notes||[];l.textContent='';problems=items;if(!items.length&&!unchecked.length){l.hidden=true;return}items.forEach(p=>{const li=document.createElement('li');li.setAttribute('role','listitem');li.tabIndex=0;li.dataset.severity=p.severity;li.textContent=p.severity+': '+p.message+' (draft line '+(p.line+1)+', column '+(p.character+1)+'; source line '+(draft.line+p.line+1)+')';const go=()=>jumpTo(p);li.onclick=go;li.onkeydown=e=>{if(e.key==='Enter')go()};l.appendChild(li)});unchecked.forEach(text=>{const li=document.createElement('li');li.setAttribute('role','listitem');li.dataset.severity='note';li.textContent='note: '+text;l.appendChild(li)});l.hidden=false}
function renderHelp(m){const h=$('draftHelp');h.textContent='';if(m.kind==='hover'){h.textContent=m.text||'';h.hidden=!m.text;return}const s=m.signature;if(!s){h.hidden=true;return}const head=document.createElement('div');const label=s.label;let at=0;s.params.forEach((p,i)=>{const idx=label.indexOf(p.text,at);if(idx<0)return;head.appendChild(Object.assign(document.createElement('span'),{textContent:label.slice(at,idx)}));const b=document.createElement(i===s.activeParameter?'b':'span');b.textContent=p.text;if(i===s.activeParameter)b.setAttribute('data-active-parameter','1');head.appendChild(b);at=idx+p.text.length});head.appendChild(Object.assign(document.createElement('span'),{textContent:label.slice(at)}));h.appendChild(head);if(s.parameterDocumentation)h.appendChild(Object.assign(document.createElement('div'),{textContent:s.parameterDocumentation}));if(s.documentation)h.appendChild(Object.assign(document.createElement('div'),{textContent:s.documentation}));h.hidden=false}
function askHelp(type){if(!draft)return;if(liveLink?.lagging()){liveLink.after(()=>askHelp(type));return}if(codeView)document.dispatchEvent(new CustomEvent('viewerCodeReferenceRequested'));helpReq=++requestSequence;const offset=codeView&&area.selectionDirection!=='backward'?area.selectionEnd:area.selectionStart;send(type,{draftId:draft.draftId,requestId:helpReq,offset})}
let shown=[],active=0;function closeList(){completionReq=0;listStale=false;const l=$('draftCompletions');delete l.dataset.stale;l.hidden=true;area.removeAttribute('aria-activedescendant');l.textContent='';shown=[];active=0}
function paint(){const l=$('draftCompletions');[...l.children].forEach((li,i)=>{li.setAttribute('aria-selected',i===active?'true':'false');li.dataset.active=i===active?'1':'0';li.style.background=i===active?'var(--vscode-list-activeSelectionBackground)':'';li.style.color=i===active?'var(--vscode-list-activeSelectionForeground,inherit)':''});const row=l.children[active];if(row){area.setAttribute('aria-activedescendant',row.id);if(row.offsetTop<l.scrollTop)l.scrollTop=row.offsetTop;else if(row.offsetTop+row.offsetHeight>l.scrollTop+l.clientHeight)l.scrollTop=row.offsetTop+row.offsetHeight-l.clientHeight}}
function moveActive(d){if(!shown.length)return;active=(active+d+shown.length)%shown.length;paint()}
function accept(it){if(listStale)return;const pos=area.selectionStart,r=it.range&&it.range.start<=it.range.end&&it.range.end<=area.value.length?it.range:null;let start,end;if(r){start=r.start;end=r.end}else{const word=/[\\w.$]*$/.exec(area.value.slice(0,pos))[0];start=pos-word.length;end=pos}let insert=it.insert,expanded=null;if(it.snippet){const head=area.value.slice(0,start),lineStart=head.lastIndexOf('\\n')+1,lead=/^[ \\t]*/.exec(head.slice(lineStart))[0],eol='\\n';expanded=snip.expand(it.insert,{eol,indent:lead});insert=expanded.text}
const next=area.value.slice(0,start)+insert+area.value.slice(end);lastSel=currentSelection();area.value=next;area.setSelectionRange(start+insert.length,start+insert.length);closeList();structural=true;area.dispatchEvent(new Event('input'));
if(expanded){session=snip.begin(expanded,start);const stop=snip.current(session);area.setSelectionRange(stop.start,stop.end);if(snip.done(session))session=null}area.focus()}
function acceptActive(){const it=shown[active];if(it)accept(it)}
// Just below the caret's line, or above it when there is more room there. The page never scrolls to show the list.
function placeList(){
  const l=$('draftCompletions');if(l.hidden||typeof getComputedStyle!=='function')return;
  const box=l.parentElement,css=getComputedStyle(area),start=(shown[active]?.range&&!listStale?shown[active].range.start:askedAt),before=area.value.slice(0,askedAt),row=before.split('\\n').length-1,lineStart=before.lastIndexOf('\\n')+1;
  const ruler=document.createElement('span');ruler.style.cssText='position:absolute;visibility:hidden;white-space:pre;left:0;top:0;pointer-events:none';
  for(const name of ['fontFamily','fontSize','fontWeight','fontStyle','letterSpacing','tabSize','fontVariantLigatures','fontKerning'])ruler.style[name]=css[name];
  ruler.textContent=area.value.slice(lineStart,Math.max(lineStart,Math.min(start,askedAt)));box.append(ruler);const wide=ruler.getBoundingClientRect().width;
  ruler.textContent='X';const height=parseFloat(css.lineHeight)||ruler.getBoundingClientRect().height;ruler.remove();
  const left=area.offsetLeft+area.clientLeft+parseFloat(css.paddingLeft)+wide-area.scrollLeft,top=area.offsetTop+area.clientTop+parseFloat(css.paddingTop)+row*height-area.scrollTop;
  if(top+height<=0||top>=box.clientHeight){closeList();return}
  l.style.maxHeight='none';l.style.left='0px';l.style.width='max-content';
  const need=Math.min(l.scrollHeight+2,260),below=box.clientHeight-top-height,above=top,down=below>=need||below>=above,room=Math.max(24,Math.min(need,down?below:above));
  l.style.maxHeight=room+'px';l.dataset.side=down?'below':'above';
  const width=Math.min(l.offsetWidth+(l.scrollHeight>room?18:0),box.clientWidth);l.style.width=width+'px';
  l.style.left=Math.max(0,Math.min(left,box.clientWidth-width))+'px';l.style.top=(down?top+height:Math.max(0,top-Math.min(l.offsetHeight,room)))+'px';
}
function showList(items){const l=$('draftCompletions');l.textContent='';l.hidden=true;listStale=false;delete l.dataset.stale;shown=items;active=0;if(!items.length){if(!askedAuto)note('No suggestions here.');closeList();return}
if(area.selectionStart!==askedAt||askedAuto&&items.length===1&&items[0].range&&area.value.slice(items[0].range.start,askedAt)===items[0].insert){closeList();return}items.forEach((it,i)=>{const li=document.createElement('li');li.setAttribute('role','option');li.tabIndex=0;li.id='draftCompletion'+i;li.style.cssText='display:flex;flex-wrap:wrap;column-gap:1ch;padding:1px 6px;cursor:default';const name=document.createElement('span');name.textContent=it.label;name.style.cssText='flex:none;max-width:100%;white-space:pre-wrap;overflow-wrap:anywhere';li.appendChild(name);if(it.detail){const more=document.createElement('span');more.textContent='  — '+it.detail;more.style.cssText='flex:0 1 auto;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:.8';li.appendChild(more)}li.onmousedown=e=>e.preventDefault();li.onclick=()=>accept(it);li.onkeydown=e=>{if(e.key==='Enter')accept(it);else if(e.key==='Escape'){closeList();area.focus()}};l.appendChild(li)});l.hidden=false;placeList();paint()}
area.addEventListener('scroll',placeList);area.addEventListener('mousedown',()=>closeList());
area.addEventListener('blur',()=>{clearTimeout(autoTimer);const l=$('draftCompletions');if(!l.hidden)setTimeout(()=>{if(document.activeElement!==area&&!l.contains(document.activeElement))closeList()},0)});
if(typeof ResizeObserver==='function')new ResizeObserver(placeList).observe(area);
${code ? `$('draftAutoSuggest').onclick=()=>{vscode.postMessage({type:'viewerCodeSuggestMode',automatic:!autoSuggest});area.focus()};
addEventListener('message',({data})=>{if(data?.type!=='viewerCodeSuggestMode'||typeof data.automatic!=='boolean')return;autoSuggest=data.automatic;if(!autoSuggest&&askedAuto)closeList();showAutoSuggest()});showAutoSuggest();` : ''}
$('draftReview').onclick=()=>{if(draft&&!closing){hideDiff();reviewReq=++requestSequence;send('moveLabDraftReview',{draftId:draft.draftId,requestId:reviewReq})}};
$('draftApply').onclick=()=>{if(draft&&!closing&&reviewId)send('moveLabDraftApply',{draftId:draft.draftId,reviewId})};
$('draftCancelReview').onclick=()=>{if(draft&&!closing){hideDiff();cancelReq=++requestSequence;send('moveLabDraftCancelReview',{draftId:draft.draftId,requestId:cancelReq})}};
function clearLanguageState(){closeList();clearHelp();clearProblems();chordK=false}
function currentLanguageReply(m,requestId){
  return draft && requestId>0 && m.draftId===draft.draftId && m.generation===generation &&
    m.requestId===requestId && m.version===ack;
}
$('draftClose').onclick=()=>{clearLanguageState();hideDiff();if(draft&&!closing){closing=true;send('moveLabDraftClose',{draftId:draft.draftId})}show(false)};
const transferEnabled=${transport === true};
const focusPattern=/^(?:draft[A-Z][A-Za-z]+|codeOutline(?:Toggle|Query)|codeReferenceToggle|openFullTextNative)$/;
let lastFocus='draftText',composing=false;
function keepView(){
  if(!transferEnabled||!draft||closing)return;
  send('viewerCodeView',{draftId:draft.draftId,view:{start:area.selectionStart,end:area.selectionEnd,
    direction:area.selectionDirection||'none',scrollTop:Math.max(0,Math.floor(area.scrollTop)),scrollLeft:Math.max(0,Math.floor(area.scrollLeft)),focus:lastFocus,composing}});
}
function keepHistory(){
  if(!transferEnabled||!draft||closing)return;
  const bytes=hist.reduce((n,row)=>n+row.v.length,0)+redoStack.reduce((n,row)=>n+row.v.length,0);
  send('viewerCodeCheckpoint',{draftId:draft.draftId,text:area.value,history:bytes<=${HISTORY_TRANSFER_LIMIT}?{undo:hist,redo:redoStack}:null});
  keepView();
}
function adoptDraft(m, retained) {
  openReq=0;closing=false;clearLanguageState();closeFind(false);closeGoto(false);$('draftFind').value='';$('draftReplace').value='';
  draft=m;ack=m.version;area.value=m.text;area.scrollTop=0;resetHistory(m.text);
  const view=retained?.view||m.view;
  if(retained?.history){hist=retained.history.undo;redoStack=retained.history.redo;histButtons()}
  if(view){const n=area.value.length,s=Math.min(view.start,n),e=Math.min(view.end,n);area.setSelectionRange(s,e,view.direction||'none');lastSel=[s,e,view.direction||'none']}
  else area.setSelectionRange(0,0);
  $('draftTitle').textContent=m.label;$('draftFile').textContent=m.fileLabel+':'+(m.line+1);
  if(!transferEnabled&&view)area.scrollTop=view.scrollTop||0;
  hideDiff();show(true);
  if(retained&&view?.focus)document.dispatchEvent(new CustomEvent('viewerCodeRestoreFocus',{detail:view.focus}));
  const target=retained&&view?.focus&&$(view.focus);
  function focusable(node){return node&&!node.hidden&&!node.disabled&&node.getClientRects().length}
  function restoreScroll(){if(view){area.scrollTop=view.scrollTop||0;if(transferEnabled)area.scrollLeft=view.scrollLeft||0}}
  if(focusable(target))target.focus();else area.focus();
  if(transferEnabled)restoreScroll();
  if(target&&target!==area&&document.activeElement!==target&&typeof requestAnimationFrame==='function'){
    requestAnimationFrame(()=>{
      if(draft===m&&document.activeElement===area&&focusable(target)){
        target.focus({preventScroll:true});restoreScroll();
      }
    });
  }
  updatePos();scheduleDiagnostics();
  note(retained?.incomplete?'Draft kept. Undo and Redo history exceeded the window transfer limit.':
    retained?'Draft kept. Review again before Apply.':m.dirtyNative?
    'This file has unsaved edits in VS Code; Apply will refuse until they are saved or reverted.':'Draft is in memory only. Review, then Apply.');
  if(!retained)keepHistory();
}
if(transferEnabled){
  const showEditorFocus=()=>{
    const focused=document.hasFocus()&&document.activeElement===area;
    ${standaloneStatus ? 'statusRow.update();' : ''}
    $('draftEditorFocus').textContent=focused?' · Draft editor focused':' · Draft editor unfocused';
  };
  for(const event of ['focus','blur']) window.addEventListener(event,showEditorFocus);
  document.addEventListener('focusin',showEditorFocus);
  document.addEventListener('focusout',()=>queueMicrotask(showEditorFocus));
  document.addEventListener('visibilitychange',showEditorFocus);
  showEditorFocus();
  globalThis.ikemenCaptureCodeView=()=>{lastFocus='draftText';keepHistory();return ++requestSequence};
  document.addEventListener('viewerCodeMovementFocus',()=>{
    if(!draft||closing||!area.getClientRects().length||document.activeElement===area)return;
    const {selectionStart,selectionEnd,selectionDirection,scrollTop,scrollLeft}=area;
    area.focus({preventScroll:true});
    area.setSelectionRange(selectionStart,selectionEnd,selectionDirection);
    area.scrollTop=scrollTop;area.scrollLeft=scrollLeft;
    keepView();
  });
  globalThis.ikemenRestoreCodeClient=(requestBase,retained)=>{
    requestSequence=requestBase;
    liveLink?.restore(retained);
    if(retained?.draft){adoptDraft(retained.draft,retained);liveLink?.adopted(retained.draft)}
  };
  for(const type of ['scroll','select','keyup','click'])area.addEventListener(type,keepView);
  area.addEventListener('compositionstart',()=>{composing=true;keepView()});
  area.addEventListener('compositionend',()=>{composing=false;keepView()});
  document.addEventListener('focusin',event=>{
    if(focusPattern.test(event.target?.id||'')){lastFocus=event.target.id;keepView()}
  });
}
window.addEventListener('message',event=>{const m=event.data||{};
if(m.type==='moveLabToolbarState'){hasSource=Boolean(m.hasSource);sync();return}
if(!String(m.type||'').startsWith('moveLabDraft')||m.generation!==generation)return;
if(m.type==='moveLabDraftState'){if(!openReq||m.requestId!==openReq)return;adoptDraft(m);liveLink?.adopted(m)}
else if(m.type==='moveLabDraftEdited'){if(draft&&m.draftId===draft.draftId&&m.generation===generation)ack=Math.max(ack,m.version)}
else if(m.type==='moveLabDraftReview'){if(!draft||closing||m.draftId!==draft.draftId||!reviewReq||m.requestId!==reviewReq||m.version!==ack)return;reviewReq=0;reviewId=m.reviewId;const d=$('draftDiff');d.textContent=m.diff.map(r=>(r.type==='add'?'+ ':r.type==='del'?'- ':'  ')+r.text).join('\\n');d.hidden=false;note('Reviewing '+m.file+'. Apply writes exactly this change as one undoable edit; nothing is saved.');sync()}
else if(m.type==='moveLabDraftCompletion'){
  if(!currentLanguageReply(m,completionReq))return;
  completionReq=0;
  if(m.status==='ok')showList(m.items);else if(m.status==='stale')closeList()
}
else if(m.type==='moveLabDraftDiagnostics'){
  if(!currentLanguageReply(m,diagReq))return;
  if(!m.pending)diagReq=0;
  if(m.status==='ok')renderProblems(m.diagnostics,m.notes)
}
else if(m.type==='moveLabDraftHelp'){
  if(!currentLanguageReply(m,helpReq))return;
  helpReq=0;
  if(m.status==='ok')renderHelp(m);else if(m.status==='empty')clearHelp()
}
else if(m.type==='moveLabDraftResult'){
  if(m.requestType==='moveLabDraftOpen'){
    if(!openReq||m.requestId!==openReq)return;
    openReq=0;note(m.reason||'');if($('draftEditor').hidden)$('moveLabStatus').textContent=m.reason||'';return;
  }
  if(!draft||m.draftId!==draft.draftId)return;
  if(m.closed||m.applied){
    draft=null;closing=false;clearLanguageState();closeFind(false);closeGoto(false);hideDiff();show(false);
    if(m.applied)note('');
    liveLink?.stagedEnded();
  }else{
    if(closing)return;
    if(m.requestType==='moveLabDraftReview'){if(!reviewReq||m.requestId!==reviewReq)return;reviewReq=0}
    if(m.requestType==='moveLabDraftCancelReview'){if(!cancelReq||m.requestId!==cancelReq)return;cancelReq=0}
    if(m.requestType==='moveLabDraftApply'&&m.reviewId!==reviewId)return;
    if(m.needsReview||m.offerNative)hideDiff();
    if(m.offerNative)$('openFullTextNative')?.focus();
    note(m.reason==='cancelled'?'Review cancelled. Your draft is kept.':m.reason||'');
  }
  sync()
}});
let found=[],findOn=false;
const setShown=(id,on)=>{const el=$(id);el.hidden=!on;el.style.display=on?'flex':'none'};
function updatePos(reveal){${standaloneStatus ? 'statusRow.update();' : ''}const el=$('draftPositionText')||$('draftPos');if(!draft){el.textContent='';return}const offset=codeView&&area.selectionDirection!=='backward'?area.selectionEnd:area.selectionStart,p=search.position(area.value,offset),n=area.selectionEnd-area.selectionStart;if(codeView){el.textContent=codeView(draft,p,reveal===true)+(n?' · '+n+' selected':'');return}el.textContent='Draft line '+(p.line+1)+', column '+(p.column+1)+' \\u00b7 source line '+(draft.line+p.line+1)+(n?' \\u00b7 '+n+' selected':'')}
['click','keyup','select'].forEach(t=>area.addEventListener(t,updatePos));
function jumpTo(p){area.focus();area.setSelectionRange(p.start,p.end);updatePos(true)}
function nextProblem(dir){if(!problems.length){note('No problems in this draft.');return}let i;if(dir>=0){i=problems.findIndex(p=>p.start>=area.selectionEnd);if(i<0)i=0}else{i=-1;for(let k=problems.length-1;k>=0;k--)if(problems[k].end<=area.selectionStart){i=k;break}if(i<0)i=problems.length-1}jumpTo(problems[i])}
const fopts=()=>({caseSensitive:Boolean($('draftFindCase').checked),wholeWord:Boolean($('draftFindWord').checked),regex:Boolean($('draftFindRegex').checked)});
function runFind(){const q=$('draftFind').value,r=search.find(area.value,q,fopts());found=r.matches;$('draftFindCount').textContent=!q?'':r.error?'Invalid pattern: '+r.error:found.length?found.length+(r.truncated?'+':'')+' matches':'No results';$('draftReplaceAll').textContent=found.length&&!r.error?'Replace all ('+found.length+')':'Replace all';return r}
function selectMatch(i,wrapped){const m=found[i];area.setSelectionRange(m.start,m.end);$('draftFindCount').textContent='Match '+(i+1)+' of '+found.length+(wrapped?' (wrapped)':'');updatePos(true)}
function stepFind(dir){if(!draft)return;const r=runFind();if(r.error||!found.length)return;const s=search.step(found,dir>=0?area.selectionEnd:area.selectionStart,dir);if(s.index>=0)selectMatch(s.index,s.wrapped)}
function openFind(withReplace){if(!draft)return;findOn=true;setShown('draftFindBar',true);const sel=area.value.slice(area.selectionStart,area.selectionEnd);if(sel&&sel.indexOf('\\n')<0&&sel.length<=200)$('draftFind').value=sel;runFind();const f=$(withReplace?'draftReplace':'draftFind');f.focus();if(f.select)f.select()}
function closeFind(refocus){findOn=false;found=[];setShown('draftFindBar',false);if(refocus)area.focus()}
function openGoto(){if(!draft)return;setShown('draftGotoBar',true);$('draftGotoHint').textContent='Draft lines 1\\u2013'+search.lineCount(area.value)+'; draft line 1 is source line '+(draft.line+1);const g=$('draftGotoLine');g.value='';g.focus()}
function closeGoto(refocus){setShown('draftGotoBar',false);if(refocus)area.focus()}
function gotoLine(){const raw=$('draftGotoLine').value,n=/^[0-9]+$/.test(String(raw).trim())?Number(raw):NaN,at=Number.isInteger(n)?search.lineStart(area.value,n-1):-1;if(at<0){note('Draft line '+raw+' does not exist. This draft has '+search.lineCount(area.value)+' lines.');return}area.setSelectionRange(at,at);closeGoto(true);updatePos(true)}
function commit(text,s,e){lastSel=currentSelection();const dir=area.selectionDirection||'none';session=null;area.value=text;area.setSelectionRange(s,e,dir);structural=true;area.dispatchEvent(new Event('input'));updatePos()}
function replaceOne(){if(!draft)return;const r=runFind();if(r.error){note('Fix the pattern before replacing. The draft was not changed.');return}if(!found.length)return;const cur=found.find(m=>m.start===area.selectionStart&&m.end===area.selectionEnd);if(!cur){stepFind(1);return}const res=search.replaceOne(area.value,cur,$('draftReplace').value,fopts().regex);commit(res.text,res.caret,res.caret);runFind();if(found.length){const s=search.step(found,res.caret,1);selectMatch(s.index,s.wrapped)}}
function replaceAll(){if(!draft)return;const r=runFind();if(r.error){note('Invalid pattern: '+r.error+'. The draft was not changed.');return}if(!found.length){note('No matches to replace.');return}const n=found.length,res=search.replaceAll(area.value,found,$('draftReplace').value,fopts().regex);if(res.text===area.value){note('Replacing would not change the draft.');return}const caret=Math.min(area.selectionStart,res.text.length);commit(res.text,caret,caret);runFind();note('Replaced '+n+' match'+(n===1?'':'es')+'. Undo reverts all of them in one step'+(draft.live?'.':'; nothing is applied to the source.'))}
function command(fn){if(!draft)return;lastSel=currentSelection();session=null;apply(fn({text:area.value,start:area.selectionStart,end:area.selectionEnd}));area.focus();updatePos()}
const CMDS={Undo:()=>{undo();area.focus()},Redo:()=>{redo();area.focus()},Indent:()=>command(s=>ops.indent(s)),Outdent:()=>command(s=>ops.outdent(s)),Comment:()=>command(s=>ops.toggleComment(s,language())),
Bracket:()=>{if(!draft)return;const m=ops.matchBracket(area.value,area.selectionStart,language());if(!m){note('No matching bracket here.');return}const at=m.to>m.from?m.to+1:m.to;area.setSelectionRange(at,at);note('Matching bracket is on draft line '+(search.position(area.value,m.to).line+1)+'.');area.focus();updatePos(true)},
Find:()=>openFind(false),Replace:()=>openFind(true),Goto:()=>openGoto(),Suggest:()=>{askComplete();area.focus()},Hover:()=>askHelp('moveLabDraftHover'),Signature:()=>askHelp('moveLabDraftSignature'),NextProblem:()=>nextProblem(1)};
Object.keys(CMDS).forEach(k=>{$('draftCmd'+k).onclick=()=>CMDS[k]()});
function escapeOrder(){if(!$('draftCompletions').hidden){closeList();area.focus();return 'suggestions'}if(findOn){closeFind(true);return 'find'}if(!$('draftGotoBar').hidden){closeGoto(true);return 'goto'}if(!$('draftHelp').hidden){clearHelp();return 'help'}if(session){session=null;return 'snippet'}return ''}
function escapeKey(e){e.preventDefault();e.stopPropagation();escapeOrder()}
$('draftFind').addEventListener('input',()=>{if(!draft)return;runFind();if(found.length){const s=search.step(found,area.selectionStart,1);selectMatch(s.index,s.wrapped)}});
$('draftFind').addEventListener('keydown',e=>{if(e.key==='Enter'||e.key==='F3'){e.preventDefault();stepFind(e.shiftKey?-1:1)}else if(e.key==='Escape')escapeKey(e)});
$('draftReplace').addEventListener('keydown',e=>{if(e.key==='Enter'&&e.ctrlKey&&e.altKey){e.preventDefault();replaceAll()}else if(e.key==='Enter'){e.preventDefault();replaceOne()}else if(e.key==='Escape')escapeKey(e)});
$('draftGotoLine').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();gotoLine()}else if(e.key==='Escape')escapeKey(e)});
['draftFindCase','draftFindWord','draftFindRegex'].forEach(id=>$(id).addEventListener('change',()=>{runFind()}));
$('draftFindPrev').onclick=()=>stepFind(-1);$('draftFindNext').onclick=()=>stepFind(1);$('draftReplaceOne').onclick=replaceOne;$('draftReplaceAll').onclick=replaceAll;$('draftFindClose').onclick=()=>closeFind(true);$('draftGotoGo').onclick=gotoLine;
['keydown','keyup','keypress'].forEach(t=>$('draftEditor').addEventListener(t,e=>{e.stopPropagation()}));
area.addEventListener('blur',()=>{if(draft)send('moveLabDraftView',{draftId:draft.draftId,start:area.selectionStart,end:area.selectionEnd,direction:area.selectionDirection||'none',scrollTop:Math.max(0,Math.floor(area.scrollTop||0))})});
var liveLink=${live ? require('./viewer_code_live_client').clientScript() : 'null'};
${code ? require('./viewer_code_context_menu').clientScript(MAX_TEXT) + require('./viewer_code_catalog').clientScript() : ''}
sync()})();`;
}

module.exports = { hoverText, signatureInfo, validDraftMessage, handleDraftMessage, releaseAll, recoverable, retainedDraft, discardReason, invalidateClientReview, HISTORY_TRANSFER_LIMIT, panelHtml, clientScript, lineDiff, completionRows, registry };
