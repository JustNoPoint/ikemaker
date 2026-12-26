'use strict';

// Tab-stop handling for the snippets the NATIVE provider already returns (VS Code SnippetString syntax). There is no
// second snippet catalog: this only expands and walks the string a provider handed us. Supported: $1, ${1}, ${1:text},
// ${1|a,b|} (first choice), $0, escapes \$ \} \\. Mirrors (the same number twice) are separate stops, not linked.
// Pure functions, also embedded verbatim in the Move Lab page client.
function expand(snippet, { eol = '\n', indent = '' } = {}) {
  const src = String(snippet), newline = eol + indent;
  let text = '', i = 0; const found = [];
  const emit = value => { text += String(value).replace(/\r?\n/g, newline); };
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length && '$}\\'.includes(src[i + 1])) { emit(src[i + 1]); i += 2; continue; }
    if (ch === '$') {
      let m = /^\$(\d+)/.exec(src.slice(i));
      if (m) { found.push({ n: Number(m[1]), start: text.length, end: text.length }); i += m[0].length; continue; }
      m = /^\$\{(\d+)\}/.exec(src.slice(i));
      if (m) { found.push({ n: Number(m[1]), start: text.length, end: text.length }); i += m[0].length; continue; }
      m = /^\$\{(\d+)\|/.exec(src.slice(i));
      if (m) { const close = src.indexOf('|}', i + m[0].length); if (close > 0) { const first = src.slice(i + m[0].length, close).split(',')[0]; const start = text.length; emit(first); found.push({ n: Number(m[1]), start, end: text.length }); i = close + 2; continue; } }
      m = /^\$\{(\d+):/.exec(src.slice(i));
      if (m) {
        let j = i + m[0].length, def = '';
        while (j < src.length && src[j] !== '}') { if (src[j] === '\\' && j + 1 < src.length) { def += src[j + 1]; j += 2; } else { def += src[j]; j += 1; } }
        const start = text.length; emit(def); found.push({ n: Number(m[1]), start, end: text.length }); i = j + 1; continue;
      }
    }
    emit(ch); i += 1;
  }
  const numbered = found.filter(stop => stop.n > 0).sort((a, b) => a.n - b.n || a.start - b.start), zero = found.find(stop => stop.n === 0);
  const final = zero ? { start: zero.start, end: zero.end } : { start: text.length, end: text.length };
  return { text, stops: numbered.map(({ start, end }) => ({ start, end })), final };
}
// A live snippet session over the textarea: absolute offsets, adjusted as the user types.
function begin(expanded, at) {
  const shift = stop => ({ start: stop.start + at, end: stop.end + at });
  return { stops: expanded.stops.map(shift), final: shift(expanded.final), index: 0 };
}
function current(session) { return session.index < session.stops.length ? session.stops[session.index] : session.final; }
function next(session) { if (session.index >= session.stops.length) return null; session.index += 1; return current(session); }
function previous(session) { if (session.index === 0) return null; session.index -= 1; return current(session); }
function done(session) { return session.index >= session.stops.length; }
// change: { from, removed, inserted } in the OLD text. Returns false when the edit leaves the snippet (session ends).
function applyChange(session, change) {
  const delta = change.inserted - change.removed, to = change.from + change.removed, all = [...session.stops, session.final], active = current(session);
  if (!(active.start <= change.from && to <= active.end)) return false;
  for (const stop of all) {
    if (stop === active) { stop.end += delta; continue; }
    if (stop.end <= change.from && !(stop.start === stop.end && stop.start === change.from)) continue;
    if (stop.start >= to) { stop.start += delta; stop.end += delta; continue; }
    if (stop.start === stop.end && stop.start === change.from) { stop.start += delta; stop.end += delta; continue; }
    return false;
  }
  return true;
}
function diff(oldText, newText) {
  let p = 0; const max = Math.min(oldText.length, newText.length);
  while (p < max && oldText[p] === newText[p]) p += 1;
  let s = 0; while (s < max - p && oldText[oldText.length - 1 - s] === newText[newText.length - 1 - s]) s += 1;
  return { from: p, removed: oldText.length - p - s, inserted: newText.length - p - s };
}
module.exports = { expand, begin, current, next, previous, done, applyChange, diff };
