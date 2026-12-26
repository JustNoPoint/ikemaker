'use strict';
function matchingBrace(masked, open) { let depth = 0; for (let at = open; at < masked.length; at += 1) { if (masked[at] === '{') depth += 1; else if (masked[at] === '}' && --depth === 0) return at; } return -1; }
function commentOffset(raw, syntax) { let quoted = false; for (let at = 0; at < raw.length; at += 1) { if (raw[at] === '"' && raw[at - 1] !== '\\') quoted = !quoted; if (!quoted && ((syntax === 'cns' && raw[at] === ';') || (syntax === 'zss' && raw[at] === '#'))) return at; } return raw.length; }
function fields(source, masked, start, end, separator, syntax) {
  const body = masked.slice(start, end), pattern = new RegExp(`(?:^|[;\\r\\n])[ \\t]*([A-Za-z_][A-Za-z0-9_.]*)[ \\t]*${separator}[ \\t]*([^\\r\\n;}]*)`, 'gim'), output = new Map(); let match;
  while ((match = pattern.exec(body))) {
    const keyAt = match[0].indexOf(match[1]), separatorAt = match[0].indexOf(separator, keyAt + match[1].length), rawStart = start + match.index + separatorAt + separator.length, rawEnd = start + match.index + match[0].length, full = source.slice(rawStart, rawEnd), visible = full.slice(0, commentOffset(full, syntax)), leading = visible.length - visible.trimStart().length, trailing = visible.length - visible.trimEnd().length;
    const item = { name: match[1], expression: source.slice(rawStart + leading, rawStart + visible.length - trailing), start: rawStart + leading, end: rawStart + visible.length - trailing };
    const key = match[1].toLowerCase(); if (!output.has(key)) output.set(key, []); output.get(key).push(item);
  }
  return output;
}
function literalString(expression) { const match = /^\s*"((?:\\.|[^"\\])*)"\s*$/.exec(String(expression || '')); return match ? match[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\') : null; }
module.exports = { matchingBrace, commentOffset, fields, literalString };
