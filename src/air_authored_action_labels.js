'use strict';

// Authored AIR action labels: the exact rule the AIR Browser uses (inline ';' comment on the [Begin Action N] line, otherwise the nearest
// preceding comment line). Returns Map(1-based heading line -> label). Shared by the Browser and the Viewer so the rule exists once.
function authoredActionLabels(text) {
  const labels = new Map(), lines = String(text || '').split(/\r?\n/); let pending = [];
  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index], semicolon = raw.indexOf(';'), visible = (semicolon >= 0 ? raw.slice(0, semicolon) : raw).trim(), heading = /^\[\s*begin\s+action\s+-?\d+\s*\]$/i.test(visible);
    if (heading) {
      const inline = semicolon >= 0 ? raw.slice(semicolon + 1).trim() : '', candidate = inline || pending[pending.length - 1] || '';
      if (candidate && /[\p{L}\p{N}]/u.test(candidate)) labels.set(index + 1, candidate.slice(0, 160));
      pending = []; continue;
    }
    if (/^\s*;/.test(raw)) { const candidate = raw.replace(/^\s*;+\s*/, '').trim(); if (candidate && /[\p{L}\p{N}]/u.test(candidate)) pending = [...pending.slice(-3), candidate.slice(0, 160)]; continue; }
    if (visible) pending = [];
  }
  return labels;
}

module.exports = { authoredActionLabels };