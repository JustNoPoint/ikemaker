'use strict';

// Pure text operations for the shared viewer code editor surface. Each takes {text, start, end} (selection offsets) and
// returns {text, start, end} or null. They never change line endings (CRLF stays CRLF, LF stays LF), tabs stay tabs, and
// they touch only the lines the selection covers.
const eolOf = text => (text.includes('\r\n') ? '\r\n' : '\n');
function lineBounds(text, start, end) {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const stop = end > start && text[end - 1] === '\n' ? end - 1 : end;
  let to = text.indexOf('\n', stop); if (to < 0) to = text.length;
  return { from, to };
}
const commentToken = language => (language === 'lua' ? '--' : language === 'zss' ? '#' : ';');

function indent(sel, unit = '\t') {
  const { text, start, end } = sel;
  if (start === end) return { text: text.slice(0, start) + unit + text.slice(end), start: start + unit.length, end: start + unit.length };
  const { from, to } = lineBounds(text, start, end), lines = text.slice(from, to).split(/(?<=\n)/);
  const out = lines.map(line => (/^\r?\n?$/.test(line) ? line : unit + line)).join('');
  const added = out.length - (to - from);
  return { text: text.slice(0, from) + out + text.slice(to), start: start + unit.length, end: end + added };
}
function outdent(sel, unit = '\t') {
  const { text, start, end } = sel, { from, to } = lineBounds(text, start, end), lines = text.slice(from, to).split(/(?<=\n)/);
  let first = 0, total = 0;
  const out = lines.map((line, i) => { const cut = line.startsWith(unit) ? unit.length : line.startsWith('\t') ? 1 : (line.match(/^ {1,4}/) || [''])[0].length; if (i === 0) first = cut; total += cut; return line.slice(cut); }).join('');
  if (!total) return null;
  return { text: text.slice(0, from) + out + text.slice(to), start: Math.max(from, start - first), end: Math.max(from, end - total) };
}
function toggleComment(sel, language) {
  if (language === 'plaintext') return null;
  const { text, start, end } = sel, token = commentToken(language), { from, to } = lineBounds(text, start, end), lines = text.slice(from, to).split(/(?<=\n)/);
  const body = lines.filter(line => line.replace(/\r?\n$/, '').trim() !== '');
  if (!body.length) return null;
  const re = new RegExp(`^(\\s*)${token.replace(/[-#]/g, m => `\\${m}`)} ?`);
  const allCommented = body.every(line => re.test(line));
  let delta = 0;
  const out = lines.map(line => {
    if (line.replace(/\r?\n$/, '').trim() === '') return line;
    if (allCommented) { const m = re.exec(line); const next = m[1] + line.slice(m[0].length); delta -= line.length - next.length; return next; }
    const lead = /^\s*/.exec(line)[0], next = lead + token + ' ' + line.slice(lead.length); delta += next.length - line.length; return next;
  }).join('');
  return { text: text.slice(0, from) + out + text.slice(to), start: Math.max(from, start + (allCommented ? -(lines[0].length - out.split(/(?<=\n)/)[0].length) : token.length + 1)), end: end + delta };
}
function newline(sel, unit = '\t', eolOverride) {
  const { text, start, end } = sel, eol = text.includes('\n') ? eolOf(text) : (eolOverride || eolOf(text)), lineStart = text.lastIndexOf('\n', start - 1) + 1, lead = /^[ \t]*/.exec(text.slice(lineStart, start))[0];
  const before = text.slice(lineStart, start).trimEnd(), extra = /[{(\[]$/.test(before) ? unit : '';
  const insert = eol + lead + extra, caret = start + insert.length;
  return { text: text.slice(0, start) + insert + text.slice(end), start: caret, end: caret };
}
// The one bracket resolution, used by both the highlight and the Bracket command.
// Strings and comments as the language writes them. CNS is line based, so its strings end with the line; a ZSS or Lua
// string may run on, and an unclosed one hides everything after it.
const SKIPPED = {
  zss: /"(?:\\[\s\S]|[^"\\])*"?|#[^\n]*/g,
  lua: /"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?|--[^\n]*/g,
  cns: /"(?:\\.|[^"\\\n])*"?|;[^\n]*/g
};
const dialect = language => (language === 'zss' || language === 'lua' ? language : 'cns');
// The same text with comments and strings blanked. Offsets and line breaks are unchanged.
function maskCode(text, language = 'zss') {
  if (language === 'plaintext') return text;
  return text.replace(SKIPPED[dialect(language)], found => found.replace(/[^\r\n]/g, ' '));
}
let cache = { pairs: new Map() };
// Whether "=" or "!=" (not "<=", ">=", ":=" or "==") precedes the position. Only the spaces and tabs before it are read,
// so pairing stays linear on long lines.
function afterComparison(line, at) {
  let i = at - 1;
  while (line[i] === ' ' || line[i] === '\t') i -= 1;
  return line[i] === '=' && (i === 0 || !'<>:='.includes(line[i - 1]));
}
// Offset of each delimiter that has an unambiguous partner, mapped to that partner.
function bracketPairs(text, language = 'zss') {
  if (cache.text === text && cache.language === language) return cache.pairs;
  const code = maskCode(text, language), lineBased = dialect(language) === 'cns', pairs = new Map();
  const join = (a, b) => { pairs.set(a, b); pairs.set(b, a); };
  let open = [], offset = 0;
  for (const line of code.split('\n')) {
    // Each CNS line stands alone, and the text inside a [section] header is a name, not an expression.
    if (lineBased) open = [];
    const header = lineBased && /^[ \t]*\[/.test(line) ? line.lastIndexOf(']') : -1;
    if (header >= 0) join(offset + line.indexOf('['), offset + header);
    for (let i = header < 0 ? 0 : header + 1; i < line.length; i++) {
      const char = line[i], top = open[open.length - 1];
      if (PAIRS[char]) {
        open.push({ char, at: offset + i, comparison: afterComparison(line, i), commas: 0 });
      } else if (char === ',') {
        if (top) top.commas += 1;
      } else if (CLOSERS[char]) {
        // "= [1,3)" and "!= (0,5]" are ranges: their two ends differ on purpose.
        const range = top && char !== '}' && top.char !== '{' && top.comparison && top.commas === 1;
        if (top && (PAIRS[top.char] === char || range)) { join(top.at, offset + i); open.pop(); continue; }
        // A closer that does not fit spoils the open round and square brackets; blocks still pair.
        while (open.length && open[open.length - 1].char !== '{') open.pop();
        if (char === '}' && open.length) join(open.pop().at, offset + i);
      }
    }
    offset += line.length + 1;
  }
  cache = { text, language, pairs };
  return pairs;
}
// The delimiter at, else just before, the caret and its partner. Brackets in strings and comments are not delimiters;
// an unmatched one has no partner, and its neighbour is not substituted for it.
function matchBracket(text, caret, language) {
  const code = maskCode(text, language);
  const at = [caret, caret - 1].find(i => i >= 0 && i < code.length && (PAIRS[code[i]] || CLOSERS[code[i]]));
  if (at === undefined) return null;
  const to = bracketPairs(text, language).get(at);
  return to === undefined ? null : { from: at, to };
}
const PAIRS = { '(': ')', '[': ']', '{': '}' }, CLOSERS = { ')': '(', ']': '[', '}': '{' };
module.exports = { indent, outdent, toggleComment, newline, matchBracket, maskCode, bracketPairs, eolOf, commentToken };
