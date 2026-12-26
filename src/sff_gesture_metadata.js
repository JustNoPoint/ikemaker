'use strict';

// The optional step after a one-sprite transfer has been written: the destination sprite's stored name and note.
// They live in sff-review.json beside the project, not in the SFF, so this is a separate save with its own
// confirmation. It is never atomic with the sprite write and the Viewer's Undo does not cover it.
const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const { hash, transactionalWrite } = require('./mutation_safety');

const viewer = () => require('./sff_viewer');
const SAVE = 'Save name and note';
const RESUME = 'Resume name and note…';
const show = value => value ? '"' + (value.length > 120 ? value.slice(0, 120) + '…' : value).replace(/\r?\n/g, ' ⏎ ') + '"' : '(none)';
const unsaved = filename => vscode.workspace.textDocuments.some(document => document.isDirty && document.uri?.scheme === 'file' &&
  path.resolve(document.uri.fsPath).toLowerCase() === path.resolve(filename).toLowerCase());
const fileHash = filename => hash(fs.readFileSync(filename));

const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
// Every level a save passes through must be absent (older stores leave parts out) or the expected kind. An array would
// drop named keys when written back, and a field of the wrong kind would be replaced.
function misshapen(store, key, sprite) {
  if (!plain(store)) return 'the top level';
  if (store.archives === undefined) return '';
  if (!plain(store.archives)) return 'archives';
  const archive = store.archives[key];
  if (archive === undefined) return '';
  if (!plain(archive)) return 'the entry for ' + key;
  if (archive.sprites === undefined) return '';
  if (!plain(archive.sprites)) return 'the sprite list for ' + key;
  const record = archive.sprites[sprite];
  if (record === undefined) return '';
  if (!plain(record)) return 'sprite ' + sprite;
  const wrong = ['customName', 'note'].find(field => record[field] !== undefined && typeof record[field] !== 'string') ||
    (record.flags !== undefined && !(Array.isArray(record.flags) && record.flags.every(flag => typeof flag === 'string')) ? 'flags' : '');
  return wrong ? wrong + ' of sprite ' + sprite : '';
}

// The Viewer's own reader treats an unreadable store as empty, which a save would then write over. This one refuses.
function readStore(sff, sprite) {
  const { location, archiveKey } = viewer().sffReviewLocation(sff);
  if (!fs.existsSync(location.file)) return { file: location.file, key: archiveKey, bytes: null, store: { version: 1, archives: {} } };
  const stat = fs.lstatSync(location.file);
  if (stat.isSymbolicLink() || stat.nlink > 1) throw new Error('The metadata file is linked under another name: ' + location.file);
  const bytes = fs.readFileSync(location.file);
  let store;
  try { store = JSON.parse(bytes.toString('utf8')); } catch (_) { store = null; }
  if (store === null) throw new Error('The metadata file cannot be read, so it was left alone: ' + location.file);
  const wrong = misshapen(store, archiveKey, sprite);
  if (wrong) throw new Error('The metadata file has an unexpected shape at ' + wrong + ', so it was left alone: ' + location.file);
  store.archives ||= {};
  return { file: location.file, key: archiveKey, bytes, store };
}
const recordIn = (read, sprite) => read.store.archives[read.key]?.sprites?.[sprite] || null;
const fields = record => ({ customName: String(record?.customName || ''), note: String(record?.note || '') });
const same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);

// `written` describes the finished sprite write; everything is checked against it again at the save.
async function offer(written, draft) {
  const { source, destination, id, sourceId } = written;
  const unchanged = () => {
    if (fileHash(destination.sff) !== destination.sffHash) return 'The destination SFF changed after the transfer';
    if (fileHash(destination.def) !== destination.defHash || unsaved(destination.def)) return 'The destination DEF changed or has unsaved edits';
    const owner = viewer().sffGestureOwner(destination.panel);
    if (!owner || path.resolve(owner.filename).toLowerCase() !== path.resolve(destination.sff).toLowerCase() || owner.ownerDef !== destination.def) return 'The destination Viewer was closed or now shows something else';
    if (viewer().sffArchivePendingEdits(destination.sff)) return 'A destination Viewer is busy or has unsaved edits';
    return '';
  };
  // Text taken from the source is only saved while everything it came from is as it was.
  const sourceChanged = () => {
    if (fileHash(source.sff) !== source.sffHash) return 'The source SFF changed';
    if (fileHash(source.def) !== source.defHash || unsaved(source.def)) return 'The source DEF changed or has unsaved edits';
    if (viewer().sffArchivePendingEdits(source.sff)) return 'A source Viewer is busy or has unsaved edits';
    const read = readStore(source.sff, sourceId);
    if (read.file !== origin.file || read.key !== origin.key) return 'The source’s metadata is now kept somewhere else';
    if (unsaved(read.file)) return 'The source’s metadata file has unsaved edits in an editor';
    return same(recordIn(read, sourceId), seed) ? '' : 'The source’s stored text changed';
  };
  let target, origin;
  const retry = draft ? () => offer(written, draft) : null;
  try {
    const problem = unchanged();
    if (problem) return tell(problem + '. No name or note was saved.', retry);
    target = readStore(destination.sff, id);
    // The source is only a starting point for the text, so it is offered while it is still the file that was copied.
    origin = fileHash(source.sff) === source.sffHash && fileHash(source.def) === source.defHash && !unsaved(source.def) ? readStore(source.sff, sourceId) : null;
  } catch (error) { return tell(error.message + ' No name or note was saved.', retry); }
  const before = recordIn(target, id), seed = origin && recordIn(origin, sourceId);
  const current = fields(before), offered = fields(seed);
  const rows = require('./sff_reader').readSff(destination.sff).sprites.filter(sprite => sprite.group + ',' + sprite.number === id).map(sprite => '#' + sprite.index);
  const shared = rows.length > 1 ? rows.length + ' sprites in this SFF have ID ' + id + ' (physical ' + rows.join(', ') + '). They share one name and note, so this changes all of them.' : '';
  const chosen = { ...draft };
  const next = { ...current, ...chosen };
  let usedSource = false;

  const choose = async (field, label) => {
    const items = [{ label: 'Keep destination ' + label, description: show(current[field]), value: 'keep' }];
    if (draft?.[field] !== undefined && draft[field] !== current[field]) items.unshift({ label: 'Use your unsaved ' + label, description: show(draft[field]), value: 'draft' });
    if (offered[field] && offered[field] !== current[field]) items.push({ label: 'Use source ' + label, description: show(offered[field]), value: 'source' });
    items.push({ label: 'Type a ' + label + '…', description: /\n/.test(next[field] || current[field]) ? 'replaces text that has line breaks' : 'empty removes it', value: 'type' });
    const picked = await vscode.window.showQuickPick(items, { title: 'Destination ' + label + ' for sprite ' + id, placeHolder: shared || 'Separate from the SFF. Escape saves nothing.', ignoreFocusOut: true });
    if (!picked) return false;
    if (picked.value === 'keep') { next[field] = current[field]; delete chosen[field]; return true; }
    if (picked.value === 'draft') next[field] = draft[field];
    else if (picked.value === 'source') { next[field] = offered[field]; usedSource = true; }
    else {
      const start = next[field] || offered[field];
      const typed = await vscode.window.showInputBox({ title: 'Destination ' + label + ' for sprite ' + id, value: /\n/.test(start) ? '' : start, prompt: shared || 'Leave empty to remove it.', ignoreFocusOut: true });
      if (typed === undefined) return false;
      next[field] = typed.trim();
    }
    chosen[field] = next[field];
    return true;
  };

  const changed = () => next.customName !== current.customName || next.note !== current.note;
  const stopped = text => tell(text, changed() ? () => offer(written, { ...chosen }) : null);
  try {
    if (!await choose('customName', 'name') || !await choose('note', 'note')) return stopped('No name or note was saved.');
    if (!changed()) return tell('Destination name and note kept. Nothing was saved.');
    const flags = before?.flags?.length ? 'Flags stay as they are: ' + before.flags.join(', ') + '.' : 'No flags are set; none are added.';
    const detail = ['Sprite ' + id + ' in ' + written.shortName, '',
      'Name: ' + show(current.customName) + ' → ' + show(next.customName), 'Note: ' + show(current.note) + ' → ' + show(next.note), flags, ...(shared ? [shared] : []), '',
      'The sprite is already written. This saves only the name and note, to the project metadata file, not into the SFF.',
      'The Viewer’s Undo and Redo do not change them; edit them again in the Review panel.', '', 'Metadata file:', written.wrapped(target.file)].join('\n');
    if (await vscode.window.showWarningMessage(SAVE + ' for sprite ' + id + '?', { modal: true, detail }, SAVE) !== SAVE) return stopped('No name or note was saved.');

    // Checked last, with nothing awaited before the write.
    const problem = unchanged();
    if (problem) return stopped(problem + '. No name or note was saved.');
    const latest = readStore(destination.sff, id);
    if (latest.file !== target.file || latest.key !== target.key || !same(recordIn(latest, id), before)) return stopped('The stored name, note or flags for ' + id + ' changed. No name or note was saved.');
    if (usedSource) {
      const moved = sourceChanged();
      if (moved) return stopped(moved + '. No name or note was saved.');
    }
    if (unsaved(latest.file)) return stopped('The metadata file has unsaved edits in an editor. No name or note was saved.');
    // Only this entry changes. Flags and any other fields in it, and every other entry, are carried over as read.
    const archive = latest.store.archives[latest.key] ||= { sprites: {} };
    const sprites = archive.sprites ||= {};
    const record = { flags: [], ...sprites[id], customName: next.customName, note: next.note, updated: new Date().toISOString() };
    if (!record.flags?.length && !record.note && !record.customName && Object.keys(record).every(key => ['flags', 'note', 'customName', 'updated'].includes(key))) delete sprites[id];
    else sprites[id] = record;
    transactionalWrite(fs, latest.file, JSON.stringify(latest.store, null, 2) + '\n', viewer().sffReviewWriteOptions(destination.sff,
      latest.bytes ? { expectedHash: hash(latest.bytes), recheckOnInstall: true } : { exclusiveNew: true }));
  } catch (error) { return stopped('The name and note could not be saved: ' + error.message); }
  try { await viewer().refreshSffReviewViewers(destination.sff); }
  catch (error) { return tell('Saved the name and note for ' + id + '. Reopen the destination Viewer (' + error.message + ').'); }
  return tell('Saved the name and note for ' + id + ' in ' + written.shortName + '.');
}

// Never awaited: a message left unanswered must not hold up anything. `resume` reopens the steps with the draft.
function tell(text, resume) {
  try { Promise.resolve(vscode.window.showInformationMessage(text, ...(resume ? [RESUME] : []))).then(choice => choice === RESUME ? resume() : undefined).catch(() => {}); } catch (_) {}
}

module.exports = { offer };
