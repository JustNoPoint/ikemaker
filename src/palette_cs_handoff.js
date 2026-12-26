'use strict';
// IKeMaker palette CS handoff — host-only guard/adapter over the existing template bank (no UI, no file writes).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const HEX = /^[0-9a-f]{64}$/i, MUTABLE = ['overrides', 'undoColors', 'revision'];
const fail = (m) => { throw new Error('palette-cs: ' + m); };
const same = require("node:util").isDeepStrictEqual;

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const copy = (v) => { try { return structuredClone(v); } catch { fail('value must be plain cloneable data'); } };
const owner = (ownerKey, panel) => {
  if (typeof ownerKey !== 'function' || !panel) fail('ownerKey callback and registered ownerPanel required');
  const k = ownerKey();
  if (typeof k !== 'string' || !k.trim()) fail('ownerKey must return nonempty JSON owner DEF evidence');
  try { JSON.parse(k); } catch { fail('ownerKey evidence must be JSON'); }
  return k;
};
const verify = (s, state, seed, disk = true) => {
  if (!s || typeof s !== 'object') fail('no session snapshot for seed ' + seed);
  if (s.stale) fail('session is stale');
  const c = s.context || {}, o = s.organizer || {}, rec = o.templateSource?.sff?.records;
  if (c.kind !== 'collective-source') fail("context.kind must be 'collective-source'");
  if (!c.origin || c.origin.targetSff !== state.filename) fail('context.origin.targetSff != state.filename');
  if (!o.templateSource || !o.templateSource.sff || o.templateSource.sff.filename !== state.filename) fail('templateSource.sff.filename != state.filename');
  if (!o.templateBankDraft) fail('organizer.templateBankDraft missing; this module never creates a draft');
  if (!Array.isArray(rec) || !rec.length || !rec[0] || rec[0].filename !== seed) fail('source.records[0].filename must equal the seed');
  if (disk) for (const r of [o.templateSource.sff, ...rec]) {
    if (!r || typeof r.filename !== 'string' || !HEX.test(r.byteHash || '')) fail('each record needs filename + SHA256 byteHash');
    if (sha(r.filename) !== String(r.byteHash).toLowerCase()) fail('on-disk SHA256 mismatch: ' + r.filename);
  }
  if (!HEX.test((s.collective || {}).inventoryHash || '')) fail('collective.inventoryHash must be a SHA256 hex digest');
  return s;
};
function capture({ state, service, ownerKey, revision, seed = state?.inlineSource?.filename }) {
  if (!state || !path.isAbsolute(state.filename || '') || !state.filename.toLowerCase().endsWith('.sff')) fail('state.filename must be an absolute .sff target');
  if (state.inlineSource && state.inlineSource.filename !== seed) fail("Different template already open.");
  if (typeof seed !== 'string' || !seed) fail('capture requires state.inlineSource.filename (seed)');
  if (!service || typeof service.sourceSnapshot !== 'function') fail('service.sourceSnapshot required');
  const evidence = owner(ownerKey, state.ownerPanel);
  const session = verify(service.sourceSnapshot(seed), state, seed);
  if (session.revision !== revision) fail(`session.revision ${session.revision} != requested ${revision}`);
  return Object.freeze({ state, panel: state.ownerPanel, evidence, seed, token: crypto.randomUUID(), cell: { session } });
}
function check(ticket, state, service, ownerKey, disk = true) {
  if (!ticket || !ticket.cell || typeof ticket.token !== 'string') fail('invalid handoff ticket');
  if (state !== ticket.state) fail('state identity changed since capture');
  if (state.ownerPanel !== ticket.panel) fail('owner panel changed since capture');
  if (owner(ownerKey, ticket.panel) !== ticket.evidence) fail('owner DEF evidence mismatch');
  const session = ticket.cell.session;
  if (!service || service.sourceSnapshot(ticket.seed) !== session) fail('session superseded; recapture required');
  return verify(session, state, ticket.seed, disk);
}
const guardPatch = (patch, draft) => {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) fail('patch must be an object');
  if (Object.keys(patch).some((k) => k !== 'organizer')) fail('patch may only touch organizer');
  const org = patch.organizer || {};
  if (Object.keys(org).some((k) => k !== 'templateBankDraft' && k !== 'templateBankFilter')) fail('patch may only touch templateBankDraft/templateBankFilter');
  const d = org.templateBankDraft; if (d !== undefined) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) fail('templateBankDraft patch must be an object');
    if (d.revision !== draft.revision + 1) fail('Bank revision changed.');
    for (const k of new Set([...Object.keys(draft), ...Object.keys(d)])) {
      if (!(k in draft) && !MUTABLE.includes(k)) fail('unknown draft field; no new draft may be created: ' + k);
      if (!MUTABLE.includes(k) && !same(d[k], draft[k])) fail('draft identity field is immutable: ' + k);
    }
  }
  return patch;
};
function guardedService(ticket, state, service, ownerKey) {
  return {
    sourceSnapshot(filename) {
      if (filename !== ticket.seed) fail('sourceSnapshot is restricted to the captured seed');
      return check(ticket, state, service, ownerKey, false);
    },
    updateSource(filename, expectedRevision, patch) {
      if (filename !== ticket.seed) fail('updateSource is restricted to the captured seed');
      const session = check(ticket, state, service, ownerKey); // commit-time guard, after any prompts
      if (expectedRevision !== session.revision) fail(`stale write: expected ${expectedRevision}, live ${session.revision}`);
      const safe = guardPatch(copy(patch), session.organizer.templateBankDraft);
      const next = service.updateSource(ticket.seed, expectedRevision, safe);
      if (!next || next === session) fail('updateSource returned no new session');
      ticket.cell.session = next;
      return next;
    }
  };
}
function currentView(ticket, state, service, ownerKey) {
  const s = check(ticket, state, service, ownerKey, false), d = s.organizer.templateBankDraft;
  return { type: 'paletteBankParked', token: ticket.token, revision: s.revision, name: d.name,
    pairs: copy(d.pairs), selectedCount: d.selected.length, members:copy(d.selected), paletteIndex:d.paletteIndex,
    overrides: copy(d.overrides || []), canUndoColor: Array.isArray(d.undoColors) };
}
module.exports = { capture, check, currentView, guardedService };
