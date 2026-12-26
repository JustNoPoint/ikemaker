'use strict';

// Pure find / replace / line-position helpers for the shared viewer code editor. They never touch a document: they take the
// draft text (as the page textarea holds it, LF line endings) and return matches or a replacement result.
const LIMIT = 5000;
const escapeRegex = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(query, { caseSensitive = false, wholeWord = false, regex = false } = {}) {
  if (!query) return { re: null, error: '' };
  let source = regex ? String(query) : escapeRegex(query);
  if (wholeWord) source = `(?<![\\w$])(?:${source})(?![\\w$])`;
  try { return { re: new RegExp(source, `gm${caseSensitive ? '' : 'i'}`), error: '' }; } catch (error) { return { re: null, error: String(error.message).replace(/^Invalid regular expression: /, '') }; }
}

// Empty matches are skipped (a pattern like `x*` must not select nothing everywhere).
function find(text, query, options = {}) {
  const { re, error } = compile(query, options);
  if (error || !re) return { matches: [], error, truncated: false };
  const matches = []; let match, truncated = false;
  while ((match = re.exec(text))) {
    if (match[0] === '') { re.lastIndex += 1; continue; }
    if (matches.length >= LIMIT) { truncated = true; break; }
    matches.push({ start: match.index, end: match.index + match[0].length, captures: match.slice(1).map(value => (value === undefined ? '' : value)), text: match[0] });
  }
  return { matches, error: '', truncated };
}

// Next/previous match from a caret, wrapping around the draft.
function step(matches, from, direction) {
  if (!matches.length) return { index: -1, wrapped: false };
  if (direction >= 0) { const index = matches.findIndex(item => item.start >= from); return index >= 0 ? { index, wrapped: false } : { index: 0, wrapped: true }; }
  for (let i = matches.length - 1; i >= 0; i -= 1) if (matches[i].end <= from) return { index: i, wrapped: false };
  return { index: matches.length - 1, wrapped: true };
}

// Replacement text for one match: literal, or in regex mode $& $1..$99 and $$ expand like String.replace.
function expand(replacement, match, regex) {
  if (!regex) return String(replacement);
  return String(replacement).replace(/\$(\$|&|\d{1,2})/g, (whole, token) => (token === '$' ? '$' : token === '&' ? match.text : (Number(token) >= 1 && Number(token) <= match.captures.length ? match.captures[Number(token) - 1] : whole)));
}
function replaceOne(text, match, replacement, regex) {
  const insert = expand(replacement, match, regex);
  return { text: text.slice(0, match.start) + insert + text.slice(match.end), caret: match.start + insert.length };
}
function replaceAll(text, matches, replacement, regex) {
  let out = '', at = 0;
  for (const match of matches) { out += text.slice(at, match.start) + expand(replacement, match, regex); at = match.end; }
  return { text: out + text.slice(at), count: matches.length };
}

const lineCount = text => text.split('\n').length;
function position(text, offset) { const before = text.slice(0, Math.max(0, Math.min(offset, text.length))), line = before.split('\n').length - 1; return { line, column: before.length - (before.lastIndexOf('\n') + 1) }; }
// Offset of the start of a 0-based draft line, or -1 when the line does not exist.
function lineStart(text, line) { if (!Number.isInteger(line) || line < 0 || line >= lineCount(text)) return -1; let at = 0; for (let i = 0; i < line; i += 1) at = text.indexOf('\n', at) + 1; return at; }

module.exports = { find, step, expand, replaceOne, replaceAll, position, lineStart, lineCount, LIMIT };
