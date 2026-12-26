'use strict';

// Shared draft model for viewer code editors. A draft is bound to ONE exact source range (owner DEF, file, scope,
// starting text and revision). It lives in memory only; nothing reaches disk until a reviewed Apply, which goes through
// the existing reviewed workspace patch writer (one narrow range, one VS Code edit, one native Undo step, no save).
const fs = require('node:fs');
const path = require('path');
const { SCHEMA, hash, applyReviewedWorkspacePatch } = require('./reviewed_workspace_patch_writer');

const MAX_HISTORY = 200;
const key = value => process.platform === 'win32' ? path.resolve(String(value)).toLowerCase() : path.resolve(String(value));
function physicalFileKey(filename) {
  try {
    const stat = fs.statSync(filename, { bigint: true });
    return stat.isFile() && stat.ino ? String(stat.dev) + ':' + String(stat.ino) : '';
  } catch (_) { return ''; }
}
function refuse(code, message) { const error = new Error(message); error.code = `viewer-code-draft:${code}`; throw error; }
function frozen(value) { if (value && typeof value === 'object') { for (const child of Object.values(value)) frozen(child); Object.freeze(value); } return value; }

class DraftRegistry {
  constructor() { this.drafts = new Map(); this.byRange = new Map(); this.counter = 0; }
  rangeKey(ownerDef, filename, range) { return `${key(ownerDef)}|${key(filename)}|${range.start}-${range.end}`; }
  // sourceText is the exact text the range was captured from (the open document's text, or the file when closed).
  open({ ownerDef, filename, scope, range, sourceText, documentState, engine, owner }) {
    if (!ownerDef || !filename || !owner) refuse('identity', 'A draft needs an owner DEF, a source file and an editing owner.');
    if (!Number.isSafeInteger(range?.start) || !Number.isSafeInteger(range?.end) || range.start < 0 || range.end <= range.start || range.end > sourceText.length) refuse('range', 'The draft range is not inside the source.');
    const rk = this.rangeKey(ownerDef, filename, range), existing = this.byRange.get(rk);
    if (existing) {
      if (existing.owner !== owner) refuse('owned', 'Another editor already owns a draft of this source range.');
      return existing;
    }
    const physicalFile = physicalFileKey(filename), resolvedFile = key(filename);
    for (const draft of this.drafts.values()) {
      if (draft.lostOwnership || draft.owner === owner || range.end <= draft.range.start || range.start >= draft.range.end) continue;
      if (key(draft.filename) === resolvedFile || physicalFile && draft.physicalFile === physicalFile) {
        refuse('owned', 'Another editor already owns an overlapping draft of this source file.');
      }
    }
    const startingText = sourceText.slice(range.start, range.end);
    const draft = { physicalFile, id: `draft-${++this.counter}`, owner, ownerDef: path.resolve(ownerDef), filename: path.resolve(filename), scope: { ...scope }, range: { ...range }, engine: engine || '', startingText, sourceHash: hash(sourceText),
      documentState: { open: Boolean(documentState?.open), dirty: Boolean(documentState?.dirty), version: documentState?.open ? documentState.version : null }, text: startingText, version: 0, undo: [], redo: [], rangeKey: rk, lostOwnership: false };
    this.drafts.set(draft.id, draft); this.byRange.set(rk, draft);
    return draft;
  }
  get(id, owner) {
    const draft = this.drafts.get(id);
    if (!draft) refuse('unknown', 'That draft no longer exists.');
    if (draft.owner !== owner || draft.lostOwnership) refuse('owned', 'This editor no longer owns the draft.');
    return draft;
  }
  edit(id, owner, text) {
    const draft = this.get(id, owner);
    if (typeof text !== 'string') refuse('text', 'Draft text must be a string.');
    if (text === draft.text) return draft;
    draft.undo.push(draft.text); if (draft.undo.length > MAX_HISTORY) draft.undo.shift();
    draft.redo = []; draft.text = text; draft.version += 1;
    return draft;
  }
  undo(id, owner) { const draft = this.get(id, owner); if (!draft.undo.length) return draft; draft.redo.push(draft.text); draft.text = draft.undo.pop(); draft.version += 1; return draft; }
  redo(id, owner) { const draft = this.get(id, owner); if (!draft.redo.length) return draft; draft.undo.push(draft.text); draft.text = draft.redo.pop(); draft.version += 1; return draft; }
  // Transfers or loses ownership (panel closed, selection changed). The text stays recoverable by the registry.
  release(id, owner) { const draft = this.drafts.get(id); if (draft && draft.owner === owner) { draft.lostOwnership = true; if (this.byRange.get(draft.rangeKey) === draft) this.byRange.delete(draft.rangeKey); } return draft; }
  recover(id) { const draft = this.drafts.get(id); return draft ? { text: draft.text, startingText: draft.startingText, filename: draft.filename } : null; }
  close(id, owner) { const draft = this.get(id, owner); this.drafts.delete(id); this.byRange.delete(draft.rangeKey); }

  // Builds the exact reviewed operation against the CURRENT document text. Refuses when the source moved.
  review(id, owner, document) {
    const draft = this.get(id, owner);
    if (draft.text === draft.startingText) refuse('no-change', 'The draft matches the source; there is nothing to apply.');
    if (!document || key(document.fileName) !== key(draft.filename)) refuse('stale', 'The open document is not the draft source.');
    const current = document.getText();
    if (hash(current) !== draft.sourceHash || current.slice(draft.range.start, draft.range.end) !== draft.startingText) refuse('stale', 'The source changed after the draft was opened. Reopen it from the current source.');
    if (draft.documentState.open && (document.version !== draft.documentState.version || document.isDirty !== draft.documentState.dirty)) refuse('stale', 'The document was edited in VS Code after the draft was opened.');
    const policy = draft.text === '' ? 'remove' : 'replace', after = current.slice(0, draft.range.start) + draft.text + current.slice(draft.range.end);
    if (current.length > 0 && draft.range.start === 0 && draft.range.end === current.length) refuse('whole-file', 'A draft may not replace a whole file.');
    const operation = frozen({ schema: SCHEMA, version: 1, sourcePath: path.resolve(draft.filename), sourceWasOpen: draft.documentState.open, documentVersion: draft.documentState.open ? draft.documentState.version : null, sourceWasDirty: draft.documentState.open ? draft.documentState.dirty : false,
      beforeHash: hash(current), afterHash: hash(after), start: draft.range.start, end: draft.range.end, before: draft.startingText, replacement: draft.text, policy });
    return Object.freeze({ draftId: draft.id, draftVersion: draft.version, operation, scope: draft.scope, before: draft.startingText, after: draft.text });
  }
  // confirm(review) is the user's explicit Apply. Anything else (Cancel, throw, false) writes nothing and keeps the draft.
  async apply(id, owner, document, services, confirm) {
    const reviewed = this.review(id, owner, document);
    if (typeof confirm !== 'function' || (await confirm(reviewed)) !== true) return Object.freeze({ applied: false, reason: 'cancelled', draftKept: true });
    const draft = this.get(id, owner);
    if (draft.version !== reviewed.draftVersion) refuse('changed', 'The draft changed while it was under review.');
    const result = await applyReviewedWorkspacePatch(document, reviewed.operation, services);
    this.close(id, owner);
    return Object.freeze({ applied: true, result, draftKept: false });
  }
}

module.exports = { DraftRegistry };
