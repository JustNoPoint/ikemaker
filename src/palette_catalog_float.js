'use strict';

// Host-only ephemeral handoff between the bound catalog view (the dock) and the
// floating Palette Browser companion. begin() floats the companion and restores
// the view into it; finish() is called by the existing host ahead of the legacy
// Return path and reports whether the return was a paired handoff. A paired
// return only brings the original dock into focus - nothing here closes or moves
// a window, or touches source or palette selection.

const normalize = require('./palette_catalog_state');

const pending = new Set();
const busy = new WeakSet();

function clearPairing(record) {
  if (record) record.catalogFloat = undefined;
}

function claim(filename) {
  // Windows reserve case-insensitive, so treat the reservation key that way.
  const key = process.platform === 'win32' ? filename.toLowerCase() : filename;
  if (pending.has(key)) throw new Error('catalog float in flight: ' + filename);
  pending.add(key);
  return key;
}

async function begin({ filename, view, assertBound, open, lookup, modelFor, deliver }) {
  if (!filename) throw new Error('catalog float requires a filename');
  const key = claim(filename);

  try {
    assertBound();

    const model = modelFor(filename);
    const clean = normalize(view, model);

    const existing = lookup(filename);
    const prior = existing && existing.catalogFloat;
    if (prior) {
      try { prior.assertBound(); }
      catch (err) { clearPairing(existing); }
      if (existing.catalogFloat) throw new Error('catalog float already paired: ' + filename);
    }

    const panel = await open();
    assertBound();

    const record = lookup(filename);
    const webview = record && record.panel && record.panel.webview;
    if (!record || record.panel !== panel || !record.floating ||
        typeof webview?.postMessage !== 'function') {
      throw new Error('catalog float companion unavailable: ' + filename);
    }
    if (!(await record.readiness.wait())) {
      assertBound();
      throw new Error('catalog float companion not ready: ' + filename);
    }

    function validate() {
      assertBound();
      if (lookup(filename) !== record || !record.floating ||
          modelFor(filename).sourceHash !== clean.sourceHash)
        throw new Error('The Palette Browser target changed. Reopen it from the sidebar.');
    }
    validate();
    const nonce = require('crypto').randomBytes(16).toString('hex');
    const pairing = { filename, sourceHash: clean.sourceHash, nonce, assertBound: validate, modelFor, deliver };
    record.catalogFloat = pairing;
    try {
      const posted = await webview.postMessage({type:'catalogViewRestore',nonce,view:clean});
      validate();
      if (posted !== true || record.catalogFloat !== pairing)
        throw new Error('The Palette Browser could not receive this view.');
    } catch (error) {
      if (record.catalogFloat === pairing) clearPairing(record);
      throw error;
    }
    return { ok: true };
  } finally {
    pending.delete(key);
  }
}

async function finish(record, message) {
  const pairing = record && record.catalogFloat;
  const nonce = message && message.nonce;

  if (!pairing && !nonce) return false;
  if (!pairing) throw new Error('catalog float finish without pairing');
  if (nonce !== pairing.nonce) throw new Error('catalog float stale nonce');


  if (busy.has(pairing)) throw new Error('catalog float finish already in flight');
  busy.add(pairing);

  try {
    try { pairing.assertBound(); }
    catch (error) {
      if (record.catalogFloat === pairing) clearPairing(record);
      throw error;
    }
    const model = pairing.modelFor(pairing.filename);
    if (model.sourceHash !== pairing.sourceHash) throw new Error('catalog float source changed');

    const clean = normalize(message.view, model);
    if (clean.sourceHash !== pairing.sourceHash) throw new Error('catalog float return hash mismatch');

    const done = await pairing.deliver(clean);
    if (done !== true) throw new Error('catalog float return not acknowledged');

    if (record.catalogFloat === pairing) clearPairing(record);
    return true;
  } finally {
    busy.delete(pairing);
  }
}

module.exports = { begin, finish };
