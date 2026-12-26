'use strict';

// Host side of LIVE manual typing: one range of the real, file-backed VS Code TextDocument. Text typed in the client
// goes into that document with VS Code edits, and VS Code's own Save and Auto Save apply to it. Nothing here writes a
// file or reviews; it saves only when the user asks for this document to be saved. Tool-generated drafts must never be sent here: they stay staged in the draft editor until
// their reviewed Apply, which this bridge then sees as an ordinary native change.
//
// Client -> host: { type: 'liveEdit', epoch, seq, text }  (text is the whole range, with LF line breaks)
// Host -> client: liveState (what to show), liveAck, liveRejected (the text is kept), liveDetached (no more edits).
const crypto = require('node:crypto');
const path = require('node:path');
const { identity } = require('./viewer_character_owner_choice');
const { MAX_PATCH_BYTES } = require('./reviewed_workspace_patch_writer');

const MAX_STATES = 500;
const MAX_CONFLICTS = 20;
const UNDO = 1, REDO = 2;
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const toLf = text => text.replace(/\r\n?/g, '\n');
const lineStart = (text, offset) => offset === 0 || text[offset - 1] === '\n';
const lineEnd = (text, offset) => offset === text.length || text[offset - 1] === '\n';
const splits = (text, offset) => offset > 0 && offset < text.length &&
  (text[offset - 1] === '\r' && text[offset] === '\n' || /[\uD800-\uDBFF]/.test(text[offset - 1]) && /[\uDC00-\uDFFF]/.test(text[offset]));

// The owner rule the catalogs use: exactly one character DEF assigns the file, with no unsaved DEF able to change that.
async function exactOwner(vscode, filename) {
  const { exactFunctionOwner, DEFAULT_LIMITS } = require('./zss_function_catalog');
  const service = require('./map_registry_service').current();
  if (!service) return { complete: false, reason: 'Project ownership service is unavailable.' };
  return exactFunctionOwner(vscode, filename, service.scope(vscode.Uri.file(filename)), DEFAULT_LIMITS);
}

// Where the bound range lands after one native change event. Returns null when that cannot be known.
function moveRange(before, range, changes) {
  let { start, end } = range, text = before;
  const startsLine = lineStart(before, start), endsLine = lineEnd(before, end);
  // Offsets in one event all refer to the text before it, so they are applied from the back.
  for (const change of [...changes].sort((a, b) => b.rangeOffset - a.rangeOffset || b.rangeLength - a.rangeLength)) {
    const from = change.rangeOffset, to = from + change.rangeLength, grown = change.text.length - change.rangeLength;
    text = text.slice(0, from) + change.text + text.slice(to);
    if (!change.rangeLength && (from === start || from === end)) {
      if (start === end) return null;
      // Text inserted at the start of the first line belongs to the range; at the start of the next line it does not.
      if (from === start) { if (!startsLine) return null; end += grown; }
      // Typed at the end of the range's last line, before its line break: part of the range.
      else if (!endsLine) { if (from < before.length && !/[\r\n]/.test(before[from])) return null; end += grown; }
    } else if (to <= start) { start += grown; end += grown; }
    else if (from >= end) continue;
    else if (from >= start && to <= end) end += grown;
    else return null;
  }
  return { start, end, text };
}

// kind: 'code' (.zss/.cns owned by a DEF), 'def' (a DEF that owns itself), 'assigned' (any text file a verified DEF assigns,
// proven by resolveOwner) or 'text' (an ownerless text file). Only 'code' keeps the default owner lookup.
async function createLiveBridge({ vscode, ownerDef, filename, range, expected, post, kind = 'code', resolveOwner = name => exactOwner(vscode, name) }) {
  if (vscode.workspace.isTrusted !== true) throw Error('Trust the workspace before editing in the Viewer.');
  if (!['code', 'def', 'assigned', 'text'].includes(kind)) throw Error('Unknown Viewer text kind.');
  const ownerless = kind === 'text', selfOwned = kind === 'def';
  if (!path.isAbsolute(filename || '') || (kind === 'code' && !/\.(zss|cns)$/i.test(filename)) || (selfOwned && !/\.def$/i.test(filename)) ||
      !ownerless && (!path.isAbsolute(ownerDef || '') || !/\.def$/i.test(ownerDef)) || selfOwned && identity(ownerDef) !== identity(filename)) {
    throw Error(kind === 'code' ? 'Choose an exact DEF-owned .zss or .cns file.' : 'Choose an exact text file and, where it has one, its verified DEF.');
  }
  const ownerProblem = async () => {
    if (ownerless || selfOwned) return '';
    const ownership = await resolveOwner(filename);
    if (!ownership?.complete || !ownership.owner) return ownership?.reason || 'No single character DEF owns this file.';
    return identity(ownership.owner) === identity(ownerDef) ? '' : 'This file is now owned by a different character DEF.';
  };
  const problem = await ownerProblem();
  if (problem) throw Error(problem);

  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filename));
  const uri = document.uri, uriText = String(uri), eol = document.eol === 2 ? '\r\n' : '\n';
  if ((uri.scheme || 'file') !== 'file' || identity(document.fileName) !== identity(filename)) {
    throw Error('VS Code returned a different document from the one chosen.');
  }
  const bound = document.getText();
  if (!Number.isSafeInteger(range?.start) || !Number.isSafeInteger(range?.end) || range.start < 0 ||
      (kind === 'code' ? range.end <= range.start : range.start !== 0 || range.end !== bound.length) ||
      range.end > bound.length || splits(bound, range.start) || splits(bound, range.end) ||
      Buffer.byteLength(bound.slice(range.start, range.end)) > MAX_PATCH_BYTES) {
    throw Error('Select a nonempty bounded range within the file.');
  }
  if (typeof expected !== 'string' || toLf(bound.slice(range.start, range.end)) !== toLf(expected)) {
    throw Error('The selected text changed before it could be bound. Select it again.');
  }

  // `full` is the document text this bridge last accounted for; `start`/`end` are the range within it.
  let full = bound, start = range.start, end = range.end, version = document.version;
  let epoch = 1, lastSeq = 0, detached = '', conflicts = [], pending = null, queue = Promise.resolve(), disposed = false;
  const known = new Map(), subscriptions = [];
  const region = () => toLf(full.slice(start, end));
  const remember = () => {
    const key = hash(full);
    known.delete(key);
    known.set(key, { start, end });
    if (known.size > MAX_STATES) known.delete(known.keys().next().value);
  };
  const send = message => { if (!disposed) post(message); };
  const show = reason => send({ type: 'liveState', epoch, seq: lastSeq, text: region(), version, dirty: document.isDirty === true, reason });
  function detach(reason, message) {
    if (detached) return;
    detached = reason;
    send({ type: 'liveDetached', reason, message });
  }
  function reject(edit, reason, message) {
    conflicts.push({ text: edit.text, epoch: edit.epoch, seq: edit.seq, reason });
    if (conflicts.length > MAX_CONFLICTS) conflicts.shift();
    send({ type: 'liveRejected', epoch, seq: edit.seq, reason, message });
    return false;
  }
  const same = other => other === document || other?.uri && String(other.uri) === uriText;

  // Any change that is not the echo of this bridge's own edit: typing, undo, redo, a reviewed Apply, another extension.
  function observe(event) {
    if (disposed || detached || !same(event.document)) return;
    if (event.document !== document) return detach('replaced', 'VS Code reopened the file. Open the range again.');
    if ((document.eol === 2 ? '\r\n' : '\n') !== eol) return detach('eol', 'The line endings changed. Open the range again.');
    // Saving and late echoes raise events that leave nothing new to account for.
    if (document.version <= version) return;
    const now = document.getText();
    if (pending && !event.reason && now === pending.full) return commit();
    if (now === full) { version = document.version; return; }
    const history = event.reason === UNDO || event.reason === REDO ? known.get(hash(now)) : null;
    const moved = history ? null : kind !== 'code' ? { start: 0, end: now.length, text: now } :
      moveRange(full, { start, end }, event.contentChanges || []);
    if (!history && (!moved || moved.text !== now)) {
      return detach('range', 'A change crossed the edge of the edited range, so its position is no longer certain.');
    }
    const shown = region(), was = start;
    ({ start, end } = history || moved);
    full = now;
    version = document.version;
    remember();
    // Edits to neighbouring text move the range but leave what the client shows, and builds on, untouched.
    // Lines that only moved are reported as a position: the text, the epoch and the client's Undo stay as they are.
    if (region() === shown) return void (start !== was && send({ type: 'liveMoved', epoch, version }));
    epoch += 1;
    show(event.reason === UNDO ? 'undo' : event.reason === REDO ? 'redo' : 'external');
  }

  function commit() {
    ({ full, start, end } = pending);
    version = document.version;
    pending.seen = true;
    pending = null;
    remember();
  }

  async function apply(edit) {
    if (detached) return reject(edit, 'detached', 'This range is no longer bound. Your text is kept.');
    if (edit.epoch !== epoch) return reject(edit, 'stale', 'The document changed first. Your text is kept; nothing was replaced.');
    let ownership;
    try { ownership = await ownerProblem(); }
    catch (error) { ownership = 'Ownership could not be checked: ' + error.message; }
    if (ownership) return reject(edit, 'owner', ownership);
    // Nothing is awaited from here to applyEdit, so the positions are those of the text just checked.
    if (disposed || detached) return reject(edit, 'detached', 'This range is no longer bound. Your text is kept.');
    if (vscode.workspace.isTrusted !== true) return reject(edit, 'trust', 'The workspace is no longer trusted.');
    if (document.isClosed === true) {
      detach('closed', 'The document was closed.');
      return reject(edit, 'detached', 'The document was closed. Your text is kept.');
    }
    if (edit.epoch !== epoch || document.version !== version || document.getText() !== full) {
      return reject(edit, 'stale', 'The document changed first. Your text is kept; nothing was replaced.');
    }
    const current = region(), next = edit.text;
    if (end > start && full[end - 1] === '\n' && end < full.length && !/[\r\n]/.test(full[end]) && !next.endsWith('\n')) {
      return reject(edit, 'boundary', 'Keep the final line break, so the following line is not joined to this range.');
    }
    const acknowledge = () => {
      lastSeq = edit.seq;
      // A newer text supersedes one held back only by a passing condition. Text that lost to another change is kept.
      conflicts = conflicts.filter(held => held.reason === 'stale' || held.reason === 'refused');
      send({ type: 'liveAck', epoch, seq: edit.seq, version, dirty: document.isDirty === true });
      return true;
    };
    if (next === current) return acknowledge();
    // Replace only what differs, so neighbours, markers and the native cursor are left alone.
    let head = 0, tail = 0;
    const limit = Math.min(current.length, next.length);
    while (head < limit && current[head] === next[head]) head += 1;
    while (tail < limit - head && current[current.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
    if (splits(current, head)) head -= 1;
    if (splits(current, current.length - tail)) tail -= 1;
    const native = text => text.replace(/\n/g, eol);
    const from = start + native(current.slice(0, head)).length;
    const to = end - native(current.slice(current.length - tail)).length;
    const insert = native(next.slice(head, next.length - tail));
    const mine = { full: full.slice(0, from) + insert + full.slice(to), start, end: end + insert.length - (to - from), seen: false };
    const change = new vscode.WorkspaceEdit();
    change.replace(uri, new vscode.Range(document.positionAt(from), document.positionAt(to)), insert);
    pending = mine;
    let applied = false;
    try { applied = await vscode.workspace.applyEdit(change); }
    catch (_) {}
    // The change event normally arrives first. If it has not, account for the edit now; the late event is then ignored.
    if (applied && !mine.seen && pending === mine && document.getText() === mine.full) commit();
    if (pending === mine) pending = null;
    if (!mine.seen) return reject(edit, 'refused', 'VS Code did not apply the edit as typed. Your text is kept.');
    return acknowledge();
  }

  const valid = message => message && typeof message === 'object' && !Array.isArray(message) &&
    Object.keys(message).sort().join() === 'epoch,seq,text,type' && message.type === 'liveEdit' &&
    Number.isSafeInteger(message.epoch) && Number.isSafeInteger(message.seq) && message.seq > 0 &&
    typeof message.text === 'string' && !/[\r\0]/.test(message.text) && Buffer.byteLength(message.text) <= MAX_PATCH_BYTES;

  let received = 0;
  subscriptions.push(
    vscode.workspace.onDidChangeTextDocument(observe),
    vscode.workspace.onDidCloseTextDocument(other => { if (same(other)) detach('closed', 'The document was closed.'); }),
    vscode.workspace.onDidDeleteFiles(event => {
      if (event.files.some(file => String(file) === uriText)) detach('deleted', 'The file was deleted.');
    }),
    vscode.workspace.onDidRenameFiles(event => {
      if (event.files.some(file => String(file.oldUri) === uriText)) detach('renamed', 'The file was renamed or moved.');
    })
  );
  remember();
  show('bound');

  async function save(wanted, through) {
    const refuse = reason => ({ ok: false, reason: 'Not saved: ' + reason });
    if (disposed || detached || wanted !== epoch || through > lastSeq) return refuse('your latest text is not confirmed in the document.');
    let problem;
    try { problem = await ownerProblem(); }
    catch (error) { problem = error.message; }
    if (problem) return refuse(problem);
    if (disposed || detached || wanted !== epoch || document.isClosed === true) return refuse('the document changed first.');
    if (vscode.workspace.isTrusted !== true) return refuse('the workspace is no longer trusted.');
    let saved = document.isDirty === false;
    try { saved = saved || await document.save() === true; }
    catch (_) {}
    return saved ? { ok: true, reason: '' } : refuse('VS Code could not save the file.');
  }

  return {
    // The user's own Ctrl+S: saves this exact document once the text it followed is in it.
    save(wanted, through) {
      const run = queue.then(() => save(wanted, through));
      queue = run.catch(() => false);
      return run;
    },
    // Edits run one at a time, in the order received. A repeated or older message does nothing.
    receive(message) {
      if (disposed || !valid(message) || message.seq <= received) return Promise.resolve(false);
      received = message.seq;
      const run = queue.then(() => apply({ ...message }));
      queue = run.catch(() => false);
      return run;
    },
    snapshot: () => ({ ownerDef: path.resolve(ownerDef), uri, document, eol, epoch, seq: lastSeq, received, version,
      range: { start, end }, text: region(), detached }),
    // Typed text that did not reach the document, oldest first, for the client to offer back until it is dismissed.
    conflicts: () => conflicts.map(held => ({ ...held })),
    dismissConflict(seq) { conflicts = conflicts.filter(held => held.seq !== seq); },
    dispose() {
      disposed = true;
      for (const subscription of subscriptions) subscription.dispose();
    }
  };
}

module.exports = { createLiveBridge, exactOwner, moveRange };
