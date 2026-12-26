'use strict';

const { createHash } = require('node:crypto');
const path = require('node:path');
const air = require('./air_batch_scope');
const sff = require('./sff_batch_scope');

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const resourceKey = value => {
  if (!value) throw Error('An exact work-set resource is required.');
  const absolute = path.resolve(value);
  return process.platform === 'win32' ? absolute.toLowerCase() : absolute;
};
const kinds = Object.freeze({ 'air-action': air, 'sff-sprite': sff });

function reviewWorkSetRebind(kind, resource, item, snapshot) {
  if (!Object.hasOwn(kinds, kind) || !item?.entryIds?.length || !snapshot?.fingerprint ||
      resourceKey(resource) !== resourceKey(snapshot.resource)) throw Error('Read the exact saved work set and current resource before reviewing it.');
  if (item.fingerprint === snapshot.fingerprint) throw Error('This work set already matches the current resource.');
  const byId = new Map();
  for (const entry of snapshot.entries) {
    const matches = byId.get(entry.id);
    if (matches) matches.push(entry);
    else byId.set(entry.id, [entry]);
  }
  const savedPhysical = kind === 'sff-sprite' && item.version === 2 ? item.physicalEntries : null;
  const rows = item.entryIds.map((savedId, position) => {
    const saved = savedPhysical?.[position];
    const identity = saved?.identity || savedId;
    const matches = byId.get(identity) || [];
    const [entry] = matches;
    if (matches.length !== 1) return Object.freeze({ savedId, identity, status: matches.length ? 'ambiguous' : 'missing', matches: matches.length });
    const before = item.entryEvidence?.[position], after = snapshot.evidenceFor?.(entry);
    const status = !before || !after ? 'unverified' : before === after ? 'unchanged' : 'changed';
    const fromIndex = saved?.archiveIndex ?? null, toIndex = kind === 'sff-sprite' ? entry.archiveIndex : null;
    return Object.freeze({ savedId, identity, status, fromIndex, toIndex, number: entry.number,
      moved: fromIndex !== null && fromIndex !== toIndex });
  });
  const duplicates = new Set(), seen = new Set();
  for (const row of rows) {
    if (row.status === 'ambiguous' || row.status === 'missing') continue;
    if (seen.has(row.identity)) duplicates.add(row.identity);
    seen.add(row.identity);
  }
  const entries = rows.map(row => duplicates.has(row.identity) ?
    Object.freeze({ savedId: row.savedId, identity: row.identity, status: 'ambiguous', matches: 1, duplicateSaved: true }) : row);
  const body = { kind, resource: resourceKey(resource), workSetId: item.id, workSetName: item.name, savedHash: digest(item),
    sourceFingerprint: snapshot.fingerprint, entries: Object.freeze(entries) };
  return Object.freeze({ ...body, token: digest(body) });
}

function rebindReviewedWorkSet(review, item, snapshot, excluded = []) {
  const fresh = reviewWorkSetRebind(review.kind, review.resource, item, snapshot);
  if (fresh.token !== review.token) throw Error('The work set or source changed during review. Open a fresh review.');
  const blocked = fresh.entries.filter(row => row.status === 'missing' || row.status === 'ambiguous');
  const excludedIds = new Set(excluded);
  if (excludedIds.size !== blocked.length || blocked.some(row => !excludedIds.has(row.savedId))) {
    throw Error('Explicitly exclude each reviewed missing or ambiguous entry before rebinding.');
  }
  const retained = fresh.entries.filter(row => !excludedIds.has(row.savedId));
  if (!retained.length) throw Error('The review found no unambiguous entries to bind.');
  const values = retained.map(row => review.kind === 'air-action' ? row.number : row.toIndex);
  return kinds[review.kind].createWorkSet(snapshot, item.name, values, { allowDuplicateIdentities: item.version === 2 });
}

async function saveReviewedRebind(store, review, readSnapshot, excluded) {
  return store.replace(review.kind, review.resource, review.workSetId, async item =>
    rebindReviewedWorkSet(review, item, await readSnapshot(), excluded));
}

module.exports = { reviewWorkSetRebind, rebindReviewedWorkSet, saveReviewedRebind };
