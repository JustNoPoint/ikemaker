'use strict';
const {matchingBrace,fields,literalString} = require('./controller_source_fields');
const {classifyRuntimeValue} = require('./runtime_value_kind');
const {maskSource} = require('./state_transfer_model');

function mapControllerSites(source, language) {
  const sites = [];
  if (typeof source !== 'string' || source.length === 0) return sites;

  const lang = String(language || '').toLowerCase();
  if (lang !== 'zss' && lang !== 'cns') return sites;

  if (!/map(?:add|set)\b/i.test(source)) return sites;
  const masked = maskSource(source, lang);

  // Precompute line starts once so position lookups stay O(log n), never quadratic.
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10 /* \n */) lineStarts.push(i + 1);
  }
  function lineOf(offset) {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  function emit(mapEntry, info) {
    const literal = literalString(mapEntry.expression);
    let start;
    let length;
    let name;
    let dynamic;
    if (!mapEntry.expression || literal === '') return;
    if (literal !== null) {
      // Exact quoted string: point inside the quotes, never invent an identity.
      dynamic = false;
      name = literal;
      start = mapEntry.start + 1;
      length = Math.max(0, mapEntry.end - mapEntry.start - 2);
    } else {
      // Dynamic key: report the full expression span as-is.
      dynamic = true;
      name = null;
      start = mapEntry.start;
      length = mapEntry.end - mapEntry.start;
    }
    const line = lineOf(start);
    sites.push({
      line,
      start: start - lineStarts[line], // 0-based UTF-16 column
      length,
      name,
      expression: mapEntry.expression,
      dynamic,
      access: info.access,
      runtimeOwner: info.owner,
      mapSlot: info.mapSlot,
      indexSource: info.indexSource,
      valueKind: info.valueKind,
      controller: info.controller
    });
  }

  function analyze(mapFields, controller, defaultOwner) {
    const mapEntries = mapFields.get('map');
    // Skip missing map parameter or duplicate map fields.
    if (!mapEntries || mapEntries.length !== 1) return;

    const access = controller === 'mapadd' ? 'add' : 'write';
    const owner = mapFields.has('redirectid') ? 'redirected' : defaultOwner;

    const valueEntries = mapFields.get('value');
    const valueKind = valueEntries && valueEntries.length > 0
      ? classifyRuntimeValue(valueEntries[0].expression).kind
      : 'unknown';

    let mapSlot = 0; // omitted index defaults to slot 0
    let indexSource = null;
    const indexEntries = mapFields.get('index');
    if (indexEntries?.length > 1 || valueEntries?.length > 1) return;
    if (indexEntries?.length) {
      indexSource = indexEntries[0].expression;
      const text = indexSource.trim();
      mapSlot = /^[+-]?\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null;
    }

    emit(mapEntries[0], { access, owner, mapSlot, indexSource, valueKind, controller });
  }

  if (lang === 'zss') {
    // (Parent|Root|Team)?Map(Add|Set){ ... } — matched on masked text only.
    const re = /\b((?:parent|root|team)?map(?:add|set))\s*\{/gi;
    let m;
    while ((m = re.exec(masked)) !== null) {
      const open = m.index + m[0].length - 1;
      const close = matchingBrace(masked, open);
      if (close === -1) break; // incomplete block

      re.lastIndex = close + 1;
      const full = m[1].toLowerCase();
      const prefix = full.replace(/map(?:add|set)$/, '');
      const owner = prefix === '' ? 'self' : prefix; // parent | root | team | self
      const controller = full.slice(prefix.length);  // mapadd | mapset

      const mapFields = fields(source, masked, open + 1, close, ':', 'zss');
      analyze(mapFields, controller, owner);
    }
  } else {
    // CNS: [State 0, x] header, body runs until the next bracket header.
    const headerRe = /^[ \t]*\[[^\]\r\n]*\]/gm;
    const headers = [];
    let m;
    while ((m = headerRe.exec(masked)) !== null) {
      headers.push({ start: m.index, end: m.index + m[0].length });
    }
    for (let i = 0; i < headers.length; i++) {
      if (!/^\s*\[\s*state\b/i.test(masked.slice(headers[i].start, headers[i].end))) continue;
      const bodyStart = headers[i].end;
      const bodyEnd = i + 1 < headers.length ? headers[i + 1].start : source.length;
      const section = fields(source, masked, bodyStart, bodyEnd, '=', 'cns');

      const typeEntries = section.get('type');
      if (typeEntries?.length !== 1) continue;
      const rawType = typeEntries[0].expression;
      const unquoted = literalString(rawType);
      const type = (unquoted !== null ? unquoted : rawType).trim().toLowerCase();
      const match = /^(parent|root|team)?(mapadd|mapset)$/.exec(type);
      if (match) analyze(section, match[2], match[1] || 'self');
    }
  }

  return sites;
}

module.exports = { mapControllerSites };
