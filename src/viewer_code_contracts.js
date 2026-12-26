'use strict';

const MAX_TEXT = 160;
const MAX_NAME = 80;
const MAX_SIGNATURES = 3;
const MAX_DOC_LINES = 2;
const MAX_PARAMS = 8;
const MAX_REL_NAMES = 6;

const { CATEGORY_LABELS } = require('./project_symbol_catalog');

const RELATIONSHIPS = [
  ['callers', 'Called by'],
  ['callees', 'Calls'],
  ['transitionsIn', 'Transitions in'],
  ['transitionsOut', 'Transitions out'],
  ['readers', 'Read by'],
  ['writers', 'Written by'],
  ['stateStarts', 'State starts']
];

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function cleanText(value, limit) {
  if (typeof value !== 'string') return '';
  let text = value.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (text.length <= limit) return text;
  return text.slice(0, limit - 3).replace(/\s+$/, '') + '...';
}

function visibleKinds(kinds, nightlyStringsEnabled) {
  if (!Array.isArray(kinds)) return [];
  let out = [];
  let seen = Object.create(null);
  for (let i = 0; i < kinds.length; i++) {
    if (typeof kinds[i] !== 'string') continue;
    let kind = kinds[i].trim();
    if (!kind) continue;
    if (!nightlyStringsEnabled && kind.toLowerCase() === 'string') continue;
    if (seen[kind]) continue;
    seen[kind] = true;
    out.push(kind);
  }
  return out;
}

function uniqueNames(entries) {
  if (!Array.isArray(entries)) return [];
  let out = [];
  let seen = Object.create(null);
  for (let i = 0; i < entries.length; i++) {
    let entry = entries[i];
    let name = '';
    if (typeof entry === 'string') name = cleanText(entry, MAX_NAME);
    else if (isRecord(entry)) name = cleanText(entry.name, MAX_NAME);
    if (!name || seen[name]) continue;
    seen[name] = true;
    out.push(name);
  }
  return out;
}

function siteRoleCounts(sites) {
  if (!Array.isArray(sites)) return [];
  let counts = Object.create(null);
  for (let i = 0; i < sites.length; i++) {
    let site = sites[i];
    if (!isRecord(site) || typeof site.role !== 'string') continue;
    let role = site.role.trim().toLowerCase();
    if (!role) continue;
    counts[role] = (counts[role] || 0) + 1;
  }
  let pairs = Object.keys(counts).map(function (role) {
    return [role, counts[role]];
  });
  pairs.sort(function (a, b) {
    if (b[1] !== a[1]) return b[1] - a[1];
    return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
  });
  return pairs;
}

function plural(count, word) {
  return count + ' ' + word + (count === 1 ? '' : 's');
}

exports.describe = function describe(item, options) {
  let lines = [];
  if (!isRecord(item)) return lines;

  let nightlyStringsEnabled = isRecord(options) && options.nightlyStringsEnabled === true;

  lines.push(CATEGORY_LABELS[item.category] || 'Symbol');

  if (Array.isArray(item.signatures)) {
    let signatures = [];
    let seenSig = Object.create(null);
    for (let s = 0; s < item.signatures.length; s++) {
      let sig = cleanText(item.signatures[s], MAX_TEXT);
      if (!sig || seenSig[sig]) continue;
      seenSig[sig] = true;
      signatures.push(sig);
    }
    for (let si = 0; si < signatures.length && si < MAX_SIGNATURES; si++) {
      lines.push('Signature: ' + signatures[si]);
    }
    if (signatures.length > MAX_SIGNATURES) {
      lines.push('Signatures: +' + (signatures.length - MAX_SIGNATURES) + ' more');
    }
  }

  if (Array.isArray(item.documentation)) {
    let docs = [];
    for (let d = 0; d < item.documentation.length; d++) {
      let doc = cleanText(item.documentation[d], MAX_TEXT);
      if (doc) docs.push(doc);
    }
    for (let di = 0; di < docs.length && di < MAX_DOC_LINES; di++) {
      lines.push('Doc: ' + docs[di]);
    }
    if (docs.length > MAX_DOC_LINES) {
      lines.push('Doc: +' + (docs.length - MAX_DOC_LINES) + ' more');
    }
  }

  let returnKinds = visibleKinds(item.returnKinds, nightlyStringsEnabled);
  if (returnKinds.length) {
    lines.push('Returns (inferred): ' + returnKinds.join(', '));
  }

  if (Array.isArray(item.parameterFlows)) {
    let shownParams = 0;
    let skippedParams = 0;
    for (let p = 0; p < item.parameterFlows.length; p++) {
      let flow = item.parameterFlows[p];
      if (!isRecord(flow)) continue;
      let paramName = cleanText(flow.name, MAX_NAME);
      if (!paramName) continue;
      let kinds = visibleKinds(flow.kinds, nightlyStringsEnabled);
      if (!kinds.length) continue;
      if (shownParams >= MAX_PARAMS) {
        skippedParams++;
        continue;
      }
      let paramLine = 'Param ' + paramName + ': ' + kinds.join(', ');
      if (typeof flow.callSites === 'number' && isFinite(flow.callSites) && flow.callSites > 0) {
        paramLine += ' (' + plural(Math.floor(flow.callSites), 'call site') + ')';
      }
      lines.push(paramLine);
      shownParams++;
    }
    if (skippedParams > 0) {
      lines.push('Params: +' + skippedParams + ' more');
    }
  }

  for (let r = 0; r < RELATIONSHIPS.length; r++) {
    let field = RELATIONSHIPS[r][0];
    let relLabel = RELATIONSHIPS[r][1];
    let names = uniqueNames(item[field]);
    if (!names.length) continue;
    let shown = names.slice(0, MAX_REL_NAMES).join(', ');
    let extra = names.length - Math.min(names.length, MAX_REL_NAMES);
    lines.push(relLabel + ' (' + names.length + '): ' + shown + (extra > 0 ? ', +' + extra + ' more' : ''));
  }

  let roles = siteRoleCounts(item.sites);
  if (roles.length) {
    let total = 0;
    let parts = [];
    for (let k = 0; k < roles.length; k++) {
      total += roles[k][1];
      parts.push(roles[k][0] + ' ' + roles[k][1]);
    }
    lines.push('Sites (' + total + '): ' + parts.join(', '));
  }

  let result = [];
  for (let li = 0; li < lines.length; li++) {
    let line = lines[li].trim();
    if (line) result.push(line);
  }
  return result;
};