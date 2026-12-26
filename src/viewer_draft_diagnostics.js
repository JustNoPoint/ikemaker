'use strict';

// The native ZSS asset, ZSS function and state-transfer diagnostics, asked about one Text Editor Viewer draft. Each
// native registrar runs unchanged against a private vscode view: its collection is only captured here, it subscribes
// to nothing and it sees no open documents, so the real Problems collections are never touched.
// A check that cannot be proven for the draft's exact owner DEF is reported as "not checked", never as clean.
const path = require('path');
const { collectRecords } = require('./analyzer');
const { registerZssAssetDiagnostics } = require('./zss_asset_diagnostics');
const { registerZssFunctionDiagnostics } = require('./zss_function_diagnostics');
const { registerStateTransferDiagnostics } = require('./state_transfer_diagnostics');
const { literalAssetReferences, literalSharedAssetReferences, sharedAssetSource } = require('./zss_asset_catalog');
const { parseStateSource, usesCharacterCatalog } = require('./state_transfer_model');

const same = (a, b) => Boolean(a && b) && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

function capturingVscode(vscode) {
  const sets = new Map(), idle = () => ({ dispose() {} });
  const collection = { set: (uri, list) => sets.set(uri.toString(), list), delete: uri => sets.delete(uri.toString()), get: uri => sets.get(uri.toString()), dispose() {} };
  const workspace = Object.create(vscode.workspace, Object.fromEntries(Object.entries({
    textDocuments: [], onDidOpenTextDocument: idle, onDidChangeTextDocument: idle, onDidSaveTextDocument: idle, onDidCloseTextDocument: idle,
    onDidChangeConfiguration: idle, createFileSystemWatcher: () => ({ onDidChange: idle, onDidCreate: idle, onDidDelete: idle, dispose() {} })
  }).map(([name, value]) => [name, { value }])));
  const api = Object.create(vscode, { workspace: { value: workspace }, languages: { value: { createDiagnosticCollection: () => collection } } });
  return { api, sets };
}

// deps: the same catalog builders and option readers the native registrars are given, each able to read a draft.
function createDraftDiagnostics({ vscode, getFunctionCatalog, getStateCatalog, getAssetCatalog, getFunctionOptions = () => ({}), getCapabilities = () => undefined, validateFunctionCatalog, validateStateCatalog }) {
  const why = (catalog, fallback) => String(catalog?.limitations?.[0] || catalog?.limitation || fallback);

  // Returns { diagnostics, notes }, or null once isCurrent() says nobody wants the answer.
  return async function diagnoseDraft(document, { firstLine, lastLine, isCurrent }) {
    const ownerDef = document.viewerDraft?.ownerDef, text = document.getText(), diagnostics = [], notes = [];
    const here = line => line >= firstLine && line <= lastLine;
    const zss = document.languageId === 'zss';
    const calls = zss ? collectRecords(text, document.fileName).calls.filter(call => here(call.line)) : [];
    const parsed = parseStateSource(text, document.fileName, document.languageId, { capabilities: getCapabilities(document.uri) });
    const transfers = parsed.transfers.filter(record => here(record.line) && !record.dynamic && Number.isInteger(record.literal) && record.literal >= 0 && usesCharacterCatalog(record));
    const assets = zss ? [...literalAssetReferences(text, document.fileName), ...literalSharedAssetReferences(text, document.fileName)].filter(item => here(item.line)) : [];
    const needsOwner = calls.length || transfers.length || assets.length;
    if (needsOwner && !ownerDef) notes.push('Project checks not run: this draft has no bound owner DEF.');

    const guarded = async (label, run) => {
      await new Promise(resolve => setImmediate(resolve)); // Let queued editing messages go first.
      if (!isCurrent()) return;
      try { await run(); } catch (error) { notes.push(`${label} not checked: ${error.message}`); }
    };

    if (ownerDef && calls.length) await guarded('Function calls', async () => {
      const catalog = await getFunctionCatalog(document);
      if (!catalog?.complete) return notes.push(`Function calls not checked: ${why(catalog, 'the function catalog is incomplete.')}`);
      if (!same(catalog.owner, ownerDef)) return notes.push('Function calls not checked: the function catalog resolves a different owner DEF.');
      if (!await validateFunctionCatalog(catalog, document)) return notes.push('Function calls not checked: the function files changed while being read.');
      const { api } = capturingVscode(vscode);
      const native = registerZssFunctionDiagnostics(api, { subscriptions: [] }, async () => catalog, getFunctionOptions, { validateCatalog: async () => true });
      try { diagnostics.push(...await native.update(document)); } finally { native.dispose(); }
    });

    // Negative destinations and duplicate StateDefs need no catalog, so this runs even without an owner.
    await guarded('State transfers', async () => {
      let catalog = null;
      if (ownerDef && transfers.length) {
        const found = await getStateCatalog(document);
        if (!found?.complete) notes.push(`Missing StateDef check not run: ${why(found, 'the state catalog is incomplete.')}`);
        else if (!same(found.owner, ownerDef)) notes.push('Missing StateDef check not run: the state catalog resolves a different owner DEF.');
        else if (!await validateStateCatalog(found, document)) notes.push('Missing StateDef check not run: the state files changed while being read.');
        else catalog = found;
      }
      const { api } = capturingVscode(vscode);
      const native = registerStateTransferDiagnostics(api, { subscriptions: [] }, async () => catalog, { getCapabilities, validateCatalog: async () => true });
      try { diagnostics.push(...await native.update(document)); } finally { native.dispose(); }
    });

    if (ownerDef && assets.length) await guarded('Assets', async () => {
      const catalog = await getAssetCatalog(document);
      if (!same(catalog?.owner, ownerDef)) return notes.push(`Assets not checked: ${catalog?.owner ? 'the asset catalog resolves a different owner DEF.' : why(catalog, 'no owner DEF was resolved.')}`);
      for (const item of assets) {
        const source = item.selector ? sharedAssetSource(catalog, item.selector, item.kind) : catalog.kinds?.[item.kind];
        if (source?.complete) continue;
        const label = item.selector ? `CommonFX ${item.selector.toUpperCase()} ${item.kind.toUpperCase()}` : item.kind.toUpperCase();
        const note = `${label} references not checked: ${why(item.selector ? catalog.shared : source, 'the archive is not uniquely resolved.')}`;
        if (!notes.includes(note)) notes.push(note);
      }
      const { api, sets } = capturingVscode(vscode);
      const native = registerZssAssetDiagnostics(api, { subscriptions: [] }, async () => catalog);
      await native.update(document);
      diagnostics.push(...(sets.get(document.uri.toString()) || []));
    });

    return isCurrent() ? { diagnostics, notes } : null;
  };
}

module.exports = { createDraftDiagnostics };
