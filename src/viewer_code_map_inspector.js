'use strict';

exports.project = function (sources, partial = false) {
  const list = Array.isArray(sources) ? sources : [];
  const freeze = Object.freeze;
  const site = (filename, r) => freeze({ filename: filename, line: r.line, start: r.start });

  // Single case-sensitive index of function definitions; no per-call rescans.
  const defs = new Map();
  for (const s of list) {
    for (const f of (s.records && s.records.functions) || []) {
      let d = defs.get(f.name);
      if (!d) defs.set(f.name, (d = []));
      d.push({ fn: f, filename: s.filename });
    }
  }

  const mapRows = [];
  const callRows = [];

  for (const s of list) {
    const rec = s.records || {};
    const lines = String(s.text == null ? '' : s.text).split(/\r?\n/);
    const lineText = (n) => lines[n] || '';

    for (const m of rec.maps || []) {
      const lt = lineText(m.line);
      const role = m.declaration ? 'DEF' : m.access === 'read' ? 'Reads' : 'Writes';
      // Absent slot means 0; null is unresolved (sorts after numeric slots).
      const index = m.declaration || m.mapSlot === undefined ? 0 : m.mapSlot === null ? Infinity : m.mapSlot;
      const dynamic = m.literal === false;
      const key = dynamic ? m.expression || lt.slice(m.start, m.start + m.length) : m.name;
      const owner = m.runtimeOwner || 'self';
      const slot = index === Infinity ? '? ' + (m.indexSource || lt.trim()) : index;
      const name = (dynamic ? 'Unresolved key · ' : '') + key + ' [' + slot + ']';
      const detail = m.declaration ? 'DEF default = ' + m.observedValue :
        owner + (m.access === 'add' ? ' · add' : '');
      const row = freeze({ name, role, detail, site: site(s.filename, m) });
      const rank = role === 'DEF' ? 0 : role === 'Writes' ? 1 : 2; // Default / Writes / Reads
      mapRows.push([[String(key).toLowerCase(), m.runtimeOwner || '', index, rank, m.line, m.start, s.filename], row]);
    }

    for (const c of rec.calls || []) {
      const targets = c.targets;
      if (!targets || !targets.length) continue; // one row per multi/direct call with targets
      const ordered = targets.slice().sort((a, b) => a.ordinal - b.ordinal); // zero-based ordinals
      const links = [];
      for (const t of ordered) {
        const d = defs.get(c.name); // case-sensitive exact match
        const hit = d && d.length === 1 ? d[0] : null; // unique exact definition only
        const returns = hit ? hit.fn.returns || [] : [];
        const ok = !partial && !c.invalidInline && !c.invalidTargets && hit && hit.fn.arity === c.arity && returns.length === targets.length &&
          t.ordinal >= 0 && t.ordinal < returns.length;
        const rs = ok && hit.fn.returnSites?.[t.ordinal];
        const prefix = '#' + (t.ordinal + 1) + ' ';
        if (rs) links.push(freeze({ label: prefix + returns[t.ordinal], site: site(hit.filename, rs) }));
        links.push(freeze({ label: (rs ? '→ ' : prefix + 'unresolved → ') + t.text, site: site(s.filename, t) }));
      }
      const row = { name: c.name, role: 'Call', detail: ordered.length + ' destination(s)', site: site(s.filename, c) };
      if (links.length) row.links = freeze(links);
      callRows.push(freeze(row));
    }
  }

  // Group maps: case-insensitive name, runtimeOwner, index, Default/Writes/Reads.
  mapRows.sort((a, b) => {
    const ka = a[0], kb = b[0];
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] < kb[i]) return -1;
      if (ka[i] > kb[i]) return 1;
    }
    return 0;
  });

  const out = [];
  for (const e of mapRows) out.push(e[1]);
  for (const r of callRows) out.push(r);
  return freeze(out);
};

const path = require('node:path');
exports.page = function (projection, m, siteKey, defPath) {
  if (typeof m.query !== 'string' || m.query.length > 256 ||
      !Number.isSafeInteger(m.offset) || m.offset < 0) throw Error('Invalid Map Inspector request.');
  const q = m.query.toLowerCase().trim(), rows = [];
  const file = site => path.relative(path.dirname(defPath), site.filename);
  let total = 0;
  for (const r of projection) {
    if (q && ![r.name,r.detail,r.role,file(r.site),...(r.links||[]).map(l=>l.label)]
        .some(x=>x.toLowerCase().includes(q))) continue;
    if (total++ < m.offset || rows.length >= 60) continue;
    rows.push({name:r.name,role:r.role,detail:r.detail,file:file(r.site),line:r.site.line,
      key:siteKey(r.site), links:r.links?.map(l=>({label:l.label,key:siteKey(l.site),
        file:file(l.site),line:l.site.line}))});
  }
  return {total,offset:m.offset,rows,groups:[],roles:[],strings:false};
};
