'use strict';

// What can follow a finished ZSS condition: the block it runs, or && and || to continue it.
// One set of rows for VS Code, the Text Editor Viewer and the browser version. Pure functions.
const CHOICES = Object.freeze([
  Object.freeze({ kind: 'block', label: '{ … }', insertText: '{\n\t$0\n}', detail: 'Run these when the condition is true',
    documentation: 'Adds the opening and closing brace, with the cursor between them.' }),
  Object.freeze({ kind: 'operator', label: '&&', insertText: '&& ', detail: 'And: both must be true',
    documentation: 'Adds another condition. The block runs only when both sides are true.' }),
  Object.freeze({ kind: 'operator', label: '||', insertText: '|| ', detail: 'Or: either can be true',
    documentation: 'Adds another condition. The block runs when at least one side is true.' })
]);
const HEADER = /^[ \t]*\[\s*(?:statedef|function)/gim;
const START = /^(?:(?:persistent\s*\(\s*\d*\s*\)|ignorehitpause)\s*)*(?:else\s+)?(?:if|while)\b/i;
const TOKEN = /\s+|\$?[A-Za-z_][\w.]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|:=|&&|\|\||\^\^|\*\*|!=|<=|>=|[-+*/%&|^=<>!~()[\],]|"/y;
// These read one part of a value, so the name alone is not finished: vel x, p2dist y.
const PARTED = new Set(['vel', 'pos', 'p2dist', 'p2bodydist', 'parentdist', 'rootdist', 'hitvel', 'screenpos', 'camerapos', 'offset', 'scale', 'localcoord', 'axis', 'alpha']);
// These need two values: timemod = 4, 1.
const PAIRED = new Set(['timemod', 'hitdefattr', 'reversaldefattr']);
// These choose another player and are always followed by a comma and a trigger.
const REDIRECT = new Set(['parent', 'root', 'helper', 'target', 'partner', 'enemy', 'enemynear', 'playerid', 'player', 'p2', 'stateowner', 'helperindex', 'playerindex']);
const COMPARE = new Set(['=', '!=', '<', '>', '<=', '>=', ':=']);
const BINARY = new Set([...COMPARE, '&&', '||', '^^', '&', '|', '^', '+', '-', '*', '/', '%', '**']);

// Comments become spaces. Quoted text keeps its quotes and length, and its content becomes spaces.
function mask(text) {
  let out = '', quoted = false, comment = false;
  for (const ch of text) {
    if (ch === '\n') { quoted = comment = false; out += ch; continue; }
    if (comment) { out += ' '.repeat(ch.length); continue; }
    if (ch === '"') { quoted = !quoted; out += ch; continue; }
    if (quoted) { out += ' '.repeat(ch.length); continue; }
    if (ch === '#') { comment = true; out += ' '; continue; }
    out += ch.length === 1 ? ch : '?'.repeat(ch.length);
  }
  return { text: out, open: quoted || comment };
}
function needs(triggers) {
  const call = new Set(), compared = new Set();
  for (const row of triggers || []) {
    const name = String(row.name || '').toLowerCase(), signature = String(row.signature || '');
    if (/^[\w.]+\s*\(\s*[^)[\s]/.test(signature)) call.add(name);
    if (/^[\w.]+\s+\[oper\]/i.test(signature)) compared.add(name);
  }
  return { call, compared };
}
// Whether the text is one whole condition. Anything not understood counts as unfinished.
function complete(source, triggers) {
  const { call, compared } = needs(triggers), stack = [];
  const top = () => ({ paired: false, commas: 0, compare: false, name: '' });
  let level = top(), operand = false, last = '', at = 0, parted = false;
  while (at < source.length) {
    TOKEN.lastIndex = at;
    const token = TOKEN.exec(source)?.[0];
    if (!token) return false;
    at += token.length;
    if (!token.trim()) continue;
    if (token === '"') {
      const end = source.indexOf('"', at);
      if (operand || end < 0) return false;
      at = end + 1; operand = true; last = '"'; continue;
    }
    if (/^[\w$.]/.test(token)) {
      const word = token.toLowerCase();
      if (operand) {
        if (!parted || !/^[a-z]/.test(word)) return false;
        parted = false; last = '#part'; continue;
      }
      operand = true; last = word; parted = PARTED.has(word) && !COMPARE.has(level.after);
      if (/^[a-z]/.test(word) && !COMPARE.has(level.after)) { level.name = word; level.commas = 0; level.paired = PAIRED.has(word); level.compare = compared.has(word); }
      level.after = '';
      continue;
    }
    if (token === '(' || token === '[') {
      if (operand && (token === '[' || !/^[a-z$]/.test(last))) return false;
      stack.push({ level, call: operand, name: operand ? last : '' });
      level = top(); operand = false; last = token; parted = false; continue;
    }
    if (token === ')' || token === ']') {
      const opened = stack.pop();
      if (!opened || (!operand && !(opened.call && last === '(')) || parted) return false;
      level = opened.level; operand = true; last = opened.call ? opened.name + '()' : ')'; continue;
    }
    if (parted) return false;
    if (token === ',') {
      if (!operand) return false;
      const base = last.replace('()', '');
      if (REDIRECT.has(base) && level.name === base) { level.name = ''; level.commas = 0; }
      else level.commas += 1;
      operand = false; last = ','; level.after = level.commas ? '=' : ''; continue;
    }
    if (operand) {
      if (!BINARY.has(token)) return false;
      if (REDIRECT.has(last.replace('()', ''))) return false;
      if (call.has(last)) return false;
      if (COMPARE.has(token)) level.compare = false;
      else if (['&&', '||', '^^'].includes(token)) {
        if (level.compare || (level.paired && !level.commas)) return false;
        level.name = ''; level.paired = false; level.commas = 0;
      }
      level.after = token; operand = false; last = token; continue;
    }
    // Before a value: a sign, or the comparison in "animelem = 3, >= 0".
    if (['-', '+', '!', '~'].includes(token) || (last === ',' && COMPARE.has(token))) { last = token; continue; }
    return false;
  }
  if (!operand || stack.length || parted || level.compare || (level.paired && !level.commas)) return false;
  if (REDIRECT.has(last.replace('()', '')) && !COMPARE.has(level.after)) return false;
  return !call.has(last);
}
// The choices at a place in the text: all three after a finished condition and a space, none elsewhere.
function conditionChoices({ text, line, character, languageId, triggers = [] }) {
  if (languageId !== 'zss') return [];
  const lines = String(text).split(/\r\n?|\n/), current = lines[line];
  if (current === undefined || !/\S[ \t]+$/.test(current.slice(0, character))) return [];
  const rest = current.slice(character).trim();
  if (rest && !rest.startsWith('{') && !rest.startsWith('#')) return [];
  let source = [...lines.slice(Math.max(0, line - 2000), line), current.slice(0, character)].join('\n');
  const masked = mask(source);
  if (masked.open) return [];
  source = masked.text;
  let header = -1;
  for (const match of source.matchAll(HEADER)) header = match.index;
  if (header >= 0) {
    const close = source.indexOf(']', header);
    if (close < 0) return [];
    source = source.slice(close + 1);
  }
  source = source.slice(Math.max(source.lastIndexOf('{'), source.lastIndexOf('}'), source.lastIndexOf(';')) + 1).trimStart();
  // A statement above that is still missing its semicolon does not hide the one being typed.
  const rows = source.split('\n'), own = rows.map(row => START.test(row.trimStart())).lastIndexOf(true);
  if (own > 0) source = rows.slice(own).join('\n').trimStart();
  const start = START.exec(source);
  if (!start || !complete(source.slice(start[0].length), triggers)) return [];
  const next = rest || lines.slice(line + 1).find(value => value.trim() && !value.trim().startsWith('#'))?.trim() || '';
  return next.startsWith('{') ? CHOICES.slice(1) : [...CHOICES];
}
function completionItems(vscode, rows) {
  return rows.map((row, index) => {
    const item = new vscode.CompletionItem(row.label, row.kind === 'block' ? vscode.CompletionItemKind.Snippet : vscode.CompletionItemKind.Operator);
    item.detail = row.detail; item.documentation = row.documentation;
    item.insertText = row.kind === 'block' ? new vscode.SnippetString(row.insertText) : row.insertText;
    item.sortText = `0-${index}`; item.preselect = index === 0;
    return item;
  });
}

module.exports = { conditionChoices, completionItems, complete };
