'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { fetchText } = require('./updater');
const { transactionalWrite } = require('./mutation_safety');

const STATUS_KEY = 'ikemenZss.offlineDocsStatus.v1';
const OFFLINE_SOURCES = [
  { id: 'official-wiki-home', label: 'Official IKEMEN Wiki — Home', url: 'https://raw.githubusercontent.com/wiki/ikemen-engine/Ikemen-GO/Home.md', filename: 'official-wiki-home.md' },
  { id: 'official-wiki-lua', label: 'Official IKEMEN Wiki — Lua', url: 'https://raw.githubusercontent.com/wiki/ikemen-engine/Ikemen-GO/Lua.md', filename: 'official-wiki-lua.md' },
  { id: 'official-wiki-screenpack', label: 'Official IKEMEN Wiki — Screenpack features', url: 'https://raw.githubusercontent.com/wiki/ikemen-engine/Ikemen-GO/Screenpack-features.md', filename: 'official-wiki-screenpack.md' },
  { id: 'merged-sctrl', label: 'IKEMEN 1.0 documentation — State controllers', url: 'https://potsmugen.github.io/ikemen-merged-docs/sctrl', filename: 'merged-sctrl.html' },
  { id: 'merged-triggers', label: 'IKEMEN 1.0 documentation — Triggers', url: 'https://potsmugen.github.io/ikemen-merged-docs/triggers', filename: 'merged-triggers.html' },
  { id: 'merged-redirections', label: 'IKEMEN 1.0 documentation — Redirections', url: 'https://potsmugen.github.io/ikemen-merged-docs/redirections', filename: 'merged-redirections.html' }
];

function manifestPath(context) { return path.join(context.globalStorageUri.fsPath, 'offline-docs', 'manifest.json'); }
function readManifest(context) { try { const saved = JSON.parse(fs.readFileSync(manifestPath(context), 'utf8')); return { ...saved, sources: saved?.sources || {} }; } catch (_) { return { updatedAt: null, sources: {} }; } }
function bundledRoot(context) { return path.join(context.extensionUri.fsPath, 'data', 'offline-docs'); }

// The read-only pages. Nothing in the library is opened as an editable document.
const readers = new WeakMap();
function openOfflineLibrary(vscode, context, id, anchor) {
  if (!readers.has(context)) readers.set(context, require('./offline_reader').createReader(vscode, context, { root: bundledRoot(context), savedRoot: path.dirname(manifestPath(context)), sources: OFFLINE_SOURCES, manifest: () => readManifest(context) }));
  return readers.get(context).open(id, anchor);
}

const digest = text => crypto.createHash('sha256').update(text).digest('hex');
function savedCopy(context, source) {
  try { return fs.readFileSync(path.join(path.dirname(manifestPath(context)), source.filename), 'utf8'); } catch (_) { return null; }
}

// Downloads every page before anything is written, so stopping or a failure here leaves the saved library as it was.
async function download(report = () => {}, signal) {
  const pages = new Map();
  for (const source of OFFLINE_SOURCES) {
    if (signal?.cancelled) break;
    report(source.label);
    try {
      const text = await fetchText(source.url);
      if (!text.trim()) throw new Error('The page was empty.');
      pages.set(source.id, { text });
    } catch (error) { pages.set(source.id, { error: error.message }); }
  }
  return pages;
}

function compare(context, pages) {
  const changed = [], failed = {};
  for (const source of OFFLINE_SOURCES) {
    const page = pages.get(source.id), saved = savedCopy(context, source);
    if (!page || page.error) failed[source.id] = page?.error || 'No response.';
    else if (saved === null || digest(saved) !== digest(page.text)) changed.push(source.id);
  }
  return { changed, failed };
}

// Looks only: no library file is written.
async function checkOfflineLibrary(context, { signal } = {}) {
  const pages = await download(undefined, signal);
  if (signal?.cancelled) return { status: 'cancelled' };
  const { changed, failed } = compare(context, pages), lastCheck = new Date().toISOString(), failures = Object.keys(failed).length;
  await context.globalState.update(STATUS_KEY, { lastCheck, changed, failed });
  return { status: failures === OFFLINE_SOURCES.length ? 'failed' : changed.length ? 'available' : failures ? 'partial' : 'current', changed, failed, pages };
}

async function updateOfflineLibrary(vscode, context, refreshCodingCatalogs, options = {}) {
  const { confirm = true, open = true, notify = true, signal } = options;
  if (confirm) {
    const choice = await vscode.window.showInformationMessage('Download current official wiki and IKEMEN 1.0 documentation into VS Code offline storage? Existing downloaded copies will be replaced; project files are untouched.', { modal: true }, 'Update Library');
    if (choice !== 'Update Library') return { status: 'cancelled' };
  }
  const pages = await vscode.window.withProgress({ location: notify ? vscode.ProgressLocation.Notification : vscode.ProgressLocation.Window, title: 'Updating IKEMEN offline documentation', cancellable: false },
    progress => download(message => progress.report({ message, increment: 100 / OFFLINE_SOURCES.length }), signal));
  if (signal?.cancelled) return { status: 'cancelled' };
  options.saving?.();
  const directory = path.dirname(manifestPath(context)), previous = readManifest(context), now = new Date().toISOString();
  const { changed, failed } = compare(context, pages);
  const codingIds = { 'merged-sctrl': 'sctrl', 'merged-redirections': 'redirections', 'merged-triggers': 'triggers' };
  const manifest = { updatedAt: previous.updatedAt || null, sources: {} }, codingSources = {};
  await fs.promises.mkdir(directory, { recursive: true });
  for (const source of OFFLINE_SOURCES) {
    const page = pages.get(source.id);
    let error = page?.error;
    if (!error) try {
      if (changed.includes(source.id)) transactionalWrite(fs, path.join(directory, source.filename), page.text, { label: 'update-offline-document', backup: false, journal: false });
      if (codingIds[source.id]) codingSources[codingIds[source.id]] = { text: page.text };
      manifest.sources[source.id] = { ok: true, url: source.url, bytes: Buffer.byteLength(page.text), sha256: digest(page.text), updatedAt: now };
      manifest.updatedAt = now;
    } catch (failure) { error = failure.message; }
    if (!error) continue;
    failed[source.id] = error;
    const last = previous.sources[source.id];
    manifest.sources[source.id] = last?.ok && savedCopy(context, source) !== null ? { ...last, stale: true, error, lastAttempt: now } : { ok: false, url: source.url, error, lastAttempt: now };
  }
  transactionalWrite(fs, manifestPath(context), `${JSON.stringify(manifest, null, 2)}\n`, { label: 'update-offline-manifest', backup: false, journal: false });
  const failures = Object.keys(failed).length, successful = OFFLINE_SOURCES.length - failures;
  const saved = changed.filter(id => !failed[id]);
  await context.globalState.update(STATUS_KEY, { lastCheck: now, changed: [], failed, lastChanges: saved.length ? { at: now, pages: saved } : context.globalState.get(STATUS_KEY)?.lastChanges });
  let codingError;
  if (refreshCodingCatalogs && Object.keys(codingSources).length) try { await refreshCodingCatalogs(codingSources); } catch (error) { codingError = error.message; }
  if (notify) vscode.window.showInformationMessage(`Offline documentation updated: ${successful}/${OFFLINE_SOURCES.length} sources downloaded.${codingError ? ` The coding suggestions were not updated: ${codingError}` : ''}`);
  if (open) await openOfflineLibrary(vscode, context);
  return { status: !successful ? 'failed' : failures ? 'partial' : 'updated', changed: saved, failed, codingError };
}

function offlineState(vscode, context) {
  const manifest = readManifest(context), status = context.globalState.get(STATUS_KEY) || {};
  return {
    enabled: vscode.workspace.getConfiguration('ikemenZss.docs').get('offlineUpdatesEnabled', true),
    lastCheck: status.lastCheck || null, lastUpdate: manifest.updatedAt, changed: status.changed || [], lastChanges: status.lastChanges || null,
    sources: OFFLINE_SOURCES.map(source => {
      const item = manifest.sources[source.id];
      return { id: source.id, label: source.label, url: source.url, saved: item?.ok === true, lastGood: item?.ok ? item.updatedAt || manifest.updatedAt : null, error: status.failed?.[source.id] || (item?.ok && !item.stale ? '' : item?.error) || '' };
    })
  };
}

function registerOfflineDocs(vscode, context, refreshCodingCatalogs) {
  const update = options => updateOfflineLibrary(vscode, context, refreshCodingCatalogs, options);
  context.subscriptions.push(
    vscode.commands.registerCommand('ikemen.docs.openOffline', (id, anchor) => { openOfflineLibrary(vscode, context, typeof id === 'string' ? id : undefined, typeof anchor === 'string' ? anchor : undefined); }),
    vscode.commands.registerCommand('ikemen.docs.updateOffline', () => update())
  );
  return { check: options => checkOfflineLibrary(context, options), update, state: () => offlineState(vscode, context) };
}

module.exports = { STATUS_KEY, OFFLINE_SOURCES, readManifest, openOfflineLibrary, checkOfflineLibrary, updateOfflineLibrary, offlineState, registerOfflineDocs };
