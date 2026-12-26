'use strict';
exports.legacyVariableSites = (lines, stripComment) => {
  const sites = new Map();
  let block = null;
  const flush = () => {
    if (block && !block.bad && (block.type === 'varset' || block.type === 'varadd')) {
      const access = block.type === 'varadd' ? 'add' : 'write';
      if (block.site) sites.set(block.line, { ...block.site, access });
    }
    block = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = stripComment(lines[i]);
    const h = /^\s*\[([^\]]*)\]/.exec(line);
    if (h) { flush(); block = /^state\b/i.test(h[1].trim()) ? { type: null, bad: false, site: null } : null; continue; }
    if (!block) continue;
    if (/^\s*type\s*=/i.test(line)) {
      const type = /^\s*type\s*=\s*(varset|varadd)\s*$/i.exec(line);
      if (!type || block.type) block.bad = true;
      else block.type = type[1].toLowerCase();
      continue;
    }
    if (!/^\s*f?v\s*=/i.test(line)) continue;
    const m = /^(\s*)(v|fv)\s*=\s*(\d+)\s*$/i.exec(line);
    if (!m || block.site) { block.bad = true; continue; }
    block.line = i;
    block.site = { kind: m[2].toLowerCase() === 'v' ? 'var' : 'fvar', index: m[3], start: m[1].length };
  }
  flush();
  return sites;
};

exports.access = (line, match, legacy) => {
  const after = line.slice(match.index + match[0].length);
  if (/^\s*:=/.test(after)) return 'write';
  if (/^\s*==/.test(after)) return 'read';
  if (legacy && /^f?var$/i.test(match[1]) && /^\s*$/.test(line.slice(0, match.index)) && /^\s*=(?!=)/.test(after)) return 'write';
  return 'read';
};