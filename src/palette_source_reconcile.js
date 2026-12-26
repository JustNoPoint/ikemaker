'use strict';
// palette_source_reconcile.js — pure planning for Workshop source reselection.
// No writes, no mutation of session or caller data. The caller rechecks actual
// bytes (including changed direct PNGs at the same path) before adopting.

const path = require('path');

const IS_WIN = process.platform === 'win32';
const sourceKey = (p) => {
  const resolved = path.resolve(String(p));
  return IS_WIN ? resolved.toLowerCase() : resolved;
};
const clone = (v) => JSON.parse(JSON.stringify(v));
const rowSig = (r) => [r.id, r.kind, r.ordinal, r.byteHash].join('\u0000');
const receiptSig = (rc) => JSON.stringify({
  sourceHash: rc.sourceHash,
  mode: rc.mode,
  ids: [...(rc.ids || [])].sort(), // ids ordering is not significant
  selected: (rc.selected || []).map(rowSig),
});
const isSyntheticSwatch = (it) =>
  Boolean(it && (String(it.imageId).startsWith('ikemaker:') || it.synthetic || it.swatch || it.isSwatch || it.kind === 'swatch'));

function planSourceChange(session, incoming, adding = false) {
  const priorSources = (session && session.sources) || [];
  const priorReceipts = (session && session.collective && session.collective.sourceReceipts) || [];
  const newPaths = (incoming && incoming.paths) || [];
  const newReceipts = (incoming && incoming.receipts) || [];

  if (!Array.isArray(newPaths) || newPaths.some((p) => typeof p !== 'string' || !p))
    throw new Error('planSourceChange: paths must be an array of file path strings');
  if (!Array.isArray(newReceipts))
    throw new Error('planSourceChange: receipts must be an array');

  // Reject duplicate incoming paths and duplicate source documents.
  const seenPaths = new Set();
  for (const p of newPaths) {
    const k = sourceKey(p);
    if (seenPaths.has(k)) throw new Error(`Duplicate source path: ${p}`);
    seenPaths.add(k);
  }
  const newBySource = new Map();
  for (const rc of newReceipts) {
    if (!rc || typeof rc.source !== 'string' || !rc.sourceHash || !Array.isArray(rc.selected) || !rc.selected.length)
      throw new Error('Incomplete receipt: source, sourceHash and selected[] are required');
    const k = sourceKey(rc.source);
    if (newBySource.has(k)) throw new Error(`Duplicate source document: ${rc.source}`);
    newBySource.set(k, rc);
  }
  const priorBySource = new Map();
  for (const rc of priorReceipts) {
    const k = sourceKey(rc.source);
    if (priorBySource.has(k)) throw new Error(`Ambiguous prior receipts for: ${rc.source}`);
    priorBySource.set(k, rc);
  }

  // Inventory lookup; never trust a receipt alone — the durable PNG must exist.
  const findSource = (filename, byteHash) => {
    const hits = priorSources.filter((s) => sourceKey(s.filename) === sourceKey(filename) && s.byteHash === byteHash);
    if (hits.length > 1) throw new Error(`Ambiguous inventory entries for: ${filename}`);
    return hits[0] || null;
  };

  // One-to-one mapping: each selected row claims exactly one incoming path by canonical path.
  const byFullPath = new Map();
  newPaths.forEach((p, i) => {
    const b = sourceKey(p);
    if (!byFullPath.has(b)) byFullPath.set(b, []);
    byFullPath.get(b).push(i);
  });
  const claim = new Map(); // path index -> row
  const rowIndex = new Map(); // row -> path index
  for (const rc of newReceipts) {
    const seenRows = new Set();
    for (const row of rc.selected) {
      if (!row || typeof row.filename !== 'string' || row.id == null ||
          row.kind == null || row.ordinal == null || row.byteHash == null)
        throw new Error(`Incomplete selected row in receipt: ${rc.source}`);
      const sig = row.id;
      if (seenRows.has(sig)) throw new Error(`Ambiguous duplicate selected row in: ${rc.source}`);
      seenRows.add(sig);
      const free = (byFullPath.get(sourceKey(row.filename)) || []).filter((i) => !claim.has(i));
      if (free.length !== 1)
        throw new Error(`${free.length > 1 ? 'Ambiguous' : 'Incomplete'} path mapping for "${row.filename}" (${rc.source})`);
      claim.set(free[0], row);
      rowIndex.set(row, free[0]);
    }
  }

  // Match prior rows only on source path + sourceHash + id/kind/ordinal/byteHash,
  // and only when the old derived filename + byteHash is still in the inventory.
  // Matched rows keep the OLD exact path so image identity (path + hash) is stable.
  const outPaths = newPaths.slice();
  
  const outReceipts = newReceipts.map((rc) => {
    const k = sourceKey(rc.source);
    const prior = priorBySource.get(k);
    const sameDoc = prior && prior.sourceHash === rc.sourceHash ? prior : null;
    const kept = new Set();

    const selected = rc.selected.map((row) => {
      const next = { ...row };
      if (sameDoc) {
        const hits = sameDoc.selected.filter((r) =>
          !kept.has(r) && rowSig(r) === rowSig(row) && findSource(r.filename, r.byteHash));
        if (hits.length > 1) throw new Error(`Ambiguous prior row match in: ${rc.source}`);
        if (hits.length === 1) {
          kept.add(hits[0]);
          next.filename = hits[0].filename;
          outPaths[rowIndex.get(row)] = hits[0].filename;
        }
      }
      return next;
    });
    return { ...clone(rc), selected };
  });
  const mappedByKey = new Map(outReceipts.map((rc) => [sourceKey(rc.source), rc]));

  // Assemble final ordered paths and receipts.
  const priorPaths = priorSources.map((s) => s.filename);
  let finalPaths;
  let finalReceipts;
  if (!adding) {
    // User-open replaces the previous set wholesale.
    finalPaths = outPaths;
    finalReceipts = outReceipts;
  } else {
    // Keep prior file order and ordinary PNGs; replace same-document rows at the
    // first old row position with the new selection in its new order; append the rest.
    const replacedKeys = new Set([...newBySource.keys()].filter((k) => priorBySource.has(k)));
    const oldRowOwner = new Map(); // prior derived filename -> sourceKey being replaced
    for (const k of replacedKeys)
      for (const r of priorBySource.get(k).selected) oldRowOwner.set(r.filename, k);
    const emitted = new Set();
    const placed = new Set();
    finalPaths = [];
    for (const p of priorPaths) {
      const k = oldRowOwner.get(p);
      if (!k) { finalPaths.push(p); continue; }
      if (placed.has(k)) continue;
      placed.add(k);
      for (const row of newBySource.get(k).selected) {
        const i = rowIndex.get(row);
        finalPaths.push(outPaths[i]);
        emitted.add(i);
      }
    }
    newPaths.forEach((p, i) => { if (!emitted.has(i)) finalPaths.push(outPaths[i]); });
    finalReceipts = priorReceipts.map((rc) => mappedByKey.get(sourceKey(rc.source)) || clone(rc));
    for (const rc of outReceipts)
      if (!priorBySource.has(sourceKey(rc.source))) finalReceipts.push(rc);
  }


  const destinations = new Set(finalPaths.map(sourceKey));
  if (destinations.size !== finalPaths.length) throw new Error('An image is present more than once.');
  const removed = new Set(priorSources.filter(s=>!destinations.has(sourceKey(s.filename))).map(s=>s.imageId));
  const removedImageIds = [...removed];
  const retainedCount = priorSources.length - removed.size;
  const addedCount = finalPaths.length - retainedCount;
  // Review is required when a prior collective source is dropped or its
  // selection changes; a byte-identical reselection needs no review.
  const finalByKey = new Map(finalReceipts.map((rc) => [sourceKey(rc.source), rc]));
  let requiresReview = false;
  let sameReceipts = priorBySource.size === finalByKey.size;
  for (const [k, prior] of priorBySource) {
    const next = finalByKey.get(k);
    const same = Boolean(next) && receiptSig(prior) === receiptSig(next);
    if (!same) { requiresReview = true; sameReceipts = false; }
  }
  const samePaths = finalPaths.length === priorPaths.length &&
    finalPaths.every((p, i) => sourceKey(p) === sourceKey(priorPaths[i]));
  const unchanged = samePaths && sameReceipts;

  requiresReview = !unchanged && session?.context?.kind === 'collective-source';
  let detail = '';
  if (requiresReview) {
    const items = (session && session.organizer && session.organizer.templateImageLayout &&
      session.organizer.templateImageLayout.items) || [];
    const affected = items.filter((it) =>
      it && !isSyntheticSwatch(it) && removed.has(it.imageId)).length;
    detail = [
      'Source selection changed — review before applying.',
      `Images retained: ${retainedCount}; removed: ${removedImageIds.length}; added: ${addedCount}.`,
      `Sprite placements affected: ${affected}. Untouched placements are left as-is.`,
      'Recheck colors and bank assignments for affected sprites; file bytes are rechecked separately.',
    ].join('\n');
  }

  return { paths: finalPaths, receipts: finalReceipts, unchanged, requiresReview, removedImageIds, detail };
}

module.exports = { planSourceChange };

