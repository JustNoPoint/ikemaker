'use strict';
const S = require('./zss_structures');
const fail = reason => ({ ok: false, reason });
const WS = /^[ \t]*$/;

exports.plan = function plan({ node, languageId, text, start, end, indentUnit } = {}) {
  if (languageId !== 'zss') return fail('Choose a ZSS file to insert a structure.');
  if (typeof text !== 'string') return fail('Missing LF-normalized document text.');
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || end > text.length)
    return fail('Invalid UTF-16 offsets for this document.');
  if (!node || node.nodeType !== 'structure' || !node.structure) return fail('Expected a structure node.');
  const structure = S.structureById(node.structure.id);
  if (!structure || structure !== node.structure) return fail('Stale structure id; re-resolve the node before planning.');
  if (start === end) {
    if (typeof structure.snippet !== 'string') return fail('Structure has no native insertion snippet.');
    return { ok: true, insert: structure.snippet, start, end };
  }
  if (structure.wrap !== true) return fail('This structure does not support wrap.');
  if (!text.slice(start, end).trim()) return fail('Blank selection: select the full code lines to wrap.');
  const lineStart = !start ? 0 : text.lastIndexOf('\n', start - 1) + 1;
  let lineEnd;
  if (text[end - 1] === '\n') lineEnd = end - 1; // end at column 0 means previous line; keep final newline outside range
  else { const nl = text.indexOf('\n', end); lineEnd = nl < 0 ? text.length : nl; }
  if (!WS.test(text.slice(lineStart, start)) || !WS.test(text.slice(end, lineEnd)))
    return fail('Partial code line selected: select full lines (leading indent/trailing spaces may be omitted).');
  const body = text.slice(lineStart, lineEnd);
  if (!body.trim()) return fail('Blank selection: select the full code lines to wrap.');
  const lines = body.split('\n');
  const base = (lines.find(l => l.trim()) || '').match(/^[ \t]*/)[0];
  if (lines.some(l=>l.trim() && !l.startsWith(base)))
    return fail('Choose a block with a consistent outer indent before wrapping.');
  const stripped = lines.map(l => (l.startsWith(base) ? l.slice(base.length) : l)).join('\n');
  const insert0 = S.wrapSnippet(structure, stripped, { eol: '\n', indentUnit });
  const escaped = S.escapeSnippetText(S.indentSelection(stripped, indentUnit, '\n'));
  if (typeof insert0 !== 'string' || !insert0.includes(escaped))
    return fail('Wrap did not embed the escaped selection; refusing to replace to avoid data loss.');
  let insert = insert0.split('\n').map(l => base + l).join('\n'); // applyBaseIndent over full-line replace
  insert = insert.replace(/\n+$/, ''); // redundant trailing newline: original newline preserved outside range
  const tail = '\n' + base + '${0}';
  if (insert.endsWith(tail)) insert = insert.slice(0, -tail.length) + '${0}'; // no blank line before following code
  return { ok: true, start: lineStart, end: lineEnd, insert };
};
