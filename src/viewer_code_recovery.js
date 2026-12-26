'use strict';

// Unwritten LIVE text of closed Viewer tabs, held only in this extension session's memory and never written anywhere.
// A record belongs to one owner DEF, file and range. It is handed back once, to a Viewer bound to that range again,
// which offers it to be copied; nothing here edits, replays or saves.
const path = require('node:path');
const { identity } = require('./viewer_character_owner_choice');
const { moveRange } = require('./viewer_code_live_bridge');

const records = new Map();
const toLf = text => text.replace(/\r\n?/g, '\n');
const trimmed = text => toLf(text).replace(/\n+$/, '');
const union = (a, b) => [...new Set([...a, ...b])];
const keyOf = (def, file) => identity(def) + '\n' + identity(file);

function keep(vscode, { def, file, document, range, texts, known }) {
  const current = trimmed(document.getText().slice(range.start, range.end));
  const key = keyOf(def, file), list = records.get(key) || [];
  const record = { start: range.start, end: range.end, full: document.getText(), texts: [...new Set(texts)],
    known: union([current], known.map(trimmed)) };
  const same = list.find(other => other.start === record.start && other.end === record.end);
  if (same) {
    same.subscription?.dispose();
    list.splice(list.indexOf(same), 1);
    record.texts = union(same.texts, record.texts);
    record.known = union(same.known, record.known);
  }
  // The range follows later native edits, so selecting the same lines still finds it.
  record.subscription = vscode.workspace.onDidChangeTextDocument(event => {
    if (identity(event.document.fileName) !== identity(file)) return;
    const now = event.document.getText(), moved = moveRange(record.full, record, event.contentChanges || []);
    if (moved && moved.text === now) Object.assign(record, { start: moved.start, end: moved.end, full: now });
  });
  records.set(key, [...list, record]);
  const line = document.getText().slice(0, range.start).split('\n').length;
  vscode.window.showInformationMessage?.('Text Editor Viewer: unwritten text from ' + path.basename(file) + ', from line ' + line +
    ', is kept until VS Code closes. Open those lines in the Viewer again to copy it.');
}

// `range` is what the new Viewer is bound to, already verified as this DEF's file.
function take(vscode, { def, file, document, range }) {
  const key = keyOf(def, file), full = document.getText(), list = records.get(key) || [];
  const text = trimmed(full.slice(range.start, range.end));
  const once = () => full.length && toLf(full).split(text).length === 2;
  const match = record => record.full === full && record.start === range.start && record.end === range.end ||
    record.known.includes(text) && (record.start === range.start || once());
  const found = list.filter(match), others = list.filter(record => !match(record));
  for (const record of found) record.subscription?.dispose();
  if (others.length) records.set(key, others); else records.delete(key);
  if (others.length) {
    vscode.window.showInformationMessage?.('Text Editor Viewer: text kept from a closed Viewer is waiting for other lines of ' +
      path.basename(file) + ' (from line ' + others.map(record => record.full.slice(0, record.start).split('\n').length).join(', ') +
      '). Open those lines to copy it.');
  }
  // Text the range already holds needs no recovery.
  return [...new Set(found.flatMap(record => record.texts))].filter(kept => kept !== toLf(full.slice(range.start, range.end)));
}

module.exports = { keep, take };
