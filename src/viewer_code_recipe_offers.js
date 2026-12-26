'use strict';
const {randomUUID} = require('node:crypto');
const fail = m => { throw new Error(m + ' Reopen Recipes and stage the section again.'); };
const plain = t => !!t && typeof t === 'object' && !Array.isArray(t);
function snap(read,personal) {
  const d = read(personal);
  if (!d || typeof d.engine !== 'string' || !d.engine.trim() || !plain(d.target) || !Array.isArray(d.rows)) fail('Invalid template source.');
  const rows = [], rids = new Set();
  for (const r of d.rows) {
    if (!r || typeof r.id !== 'string' || !r.id || rids.has(r.id) || !Array.isArray(r.sections)) fail('Missing/duplicate recipe id.');
    rids.add(r.id);
    const sections = [], sids = new Set();
    for (const s of r.sections) {
      if (!s || typeof s.id !== 'string' || !s.id || sids.has(s.id)) fail('Missing/duplicate section id.');
      sids.add(s.id);
      const c = {...s};
      if (s.available === true) {
        if (typeof s.text !== 'string' || !s.text.trim()) fail('Missing/empty template text.');
        c.offer = randomUUID();
      } else delete c.offer;
      sections.push(c);
    }
    rows.push({...r, sections});
  }
  return {engine: d.engine, target: JSON.stringify(d.target), rows};
}
exports.createOffers = read => {
  if (typeof read !== 'function') fail('read must be a synchronous function.');
  let epoch = 0, cur = null;
  const live = e => { if (e !== epoch) fail('The engine selection changed.'); };
  return {
    list(personal=false) {
      cur = null;
      const s = snap(read,personal), offers = new Map();
      for (const r of s.rows) for (const x of r.sections) if (x.offer) offers.set(x.offer, {rid: r.id, sid: x.id, text: x.text});
      cur = {personal,epoch, engine: s.engine, target: s.target, offers};
      return {engine: s.engine, rows: s.rows};
    },
    pin(offer) {
      if (!cur) fail('The recipe list expired.');
      live(cur.epoch);
      const o = typeof offer === 'string' ? cur.offers.get(offer) : null;
      if (!o) fail('The recipe selection changed.');
      const p = {personal:cur.personal,epoch, engine: cur.engine, target: cur.target, ...o};
      const pin = {text: o.text, assertFresh() {
        live(p.epoch);
        const s = snap(read,p.personal);
        if (s.engine !== p.engine || s.target !== p.target) fail('Engine/target changed.');
        const sec = s.rows.filter(x => x.id === p.rid).flatMap(r => r.sections.filter(x => x.id === p.sid));
        if (sec.length !== 1 || sec[0].available !== true || sec[0].text !== p.text) fail('Section missing, non-unique, unavailable or edited.');
        return true;
      }};
      pin.assertFresh();
      return pin;
    },
    invalidate() { epoch += 1; cur = null; }
  };
};
