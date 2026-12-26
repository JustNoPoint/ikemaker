'use strict';

exports.controllerLines = function (lines, node, lang) {
  if (!Array.isArray(lines) || !node || node.kind !== 'controller' ||
    typeof node.title !== 'string' || node.title.length === 0 ||
    !Number.isInteger(node.startLine) || !Number.isInteger(node.endLine) ||
    node.startLine < 0 || node.endLine < node.startLine || node.endLine >= lines.length ||
    (lang !== 'zss' && lang !== 'cns')) return null;

  let s = node.startLine, e = node.endLine, title = node.title.toLowerCase();
  let i, j, line, c, m;
  for (i = s; i <= e; i++) if (typeof lines[i] !== 'string') return null;

  if (lang === 'zss') {
    let depth = 0, openLine = -1, openCol = -1, closed = false, inStr = false, esc = false;
    for (i = s; i <= e; i++) {
      line = lines[i];
      // The built-in controller template supplies this instruction inside the block.
      if (depth > 0 && !inStr && line.trim() === '# Add optional options here with editor completion.') continue;
      for (j = 0; j < line.length; j++) {
        c = line[j];
        if (inStr) {
          if (esc) esc = false;
          else if (c === '\\') esc = true;
          else if (c === '"') inStr = false;
        } else if (c === '"') inStr = true;
        else if (c === '#') return null;
        else if (c === '{') {
          if (closed) return null;
          depth++;
          if (depth === 1 && openLine < 0) { openLine = i; openCol = j; }
        } else if (c === '}') {
          depth--;
          if (depth < 0) return null;
          if (depth === 0) {
            if (closed || i !== e || !/^\s*;?\s*$/.test(line.slice(j + 1))) return null;
            closed = true;
          }
        }
      }
    }
    if (!closed || inStr || depth !== 0 || openLine !== s) return null;
    if (lines[s].slice(0, openCol).trim().toLowerCase() !== title) return null;
    return { first: s, last: e };
  }

  if (!/^\s*\[\s*state\s+(?:-?\d+|ikemen\s+tools)\s*(?:,[^\]]*)?\]\s*$/i.test(lines[s])) return null;
  let limit = lines.length;
  for (i = s + 1; i < lines.length; i++) {
    if (typeof lines[i] !== 'string') return null;
    if (/^\s*\[/.test(lines[i])) { limit = i; break; }
  }
  if (e >= limit) return null;
  let types = 0, last = s;
  for (i = s; i < limit; i++) {
    line = lines[i];
    if (!/^\s*(?:;.*)?$/.test(line)) last = i;
    m = /^\s*type\s*=\s*([^;\s]+)/i.exec(line);
    if (m) {
      types++;
      if (m[1].toLowerCase() !== title) return null;
    }
  }
  if (types !== 1 || last > e) return null;
  for (i = s; i <= last; i++) {
    if (lines[i].includes(';')) return null;
    if (i > s && lines[i].trim() && !lines[i].includes('=')) return null;
  }
  return { first: s, last: last };
};