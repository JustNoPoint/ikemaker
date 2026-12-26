'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { connectedAssetInventory } = require('./connected_asset_inventory');
const { connectedCodeFiles } = require('./air_code_destination');
const { OPEN_RESOURCES_MESSAGE, ownerDefRoute } = require('./air_destination_strip');

const DIRTY_OWNER = 'Save or revert the character DEF before opening its connected resources. The DEF shortcut can still open its text.';
const KIND_LABELS = { def: 'Character DEF', code: 'Code', air: 'AIR', sff: 'Sprite archive', snd: 'Sound archive' };

function ownerResourcesState(defState) {
  if (!defState.available) return { available: false, reason: defState.reason };
  if (defState.dirty) return { available: false, reason: DIRTY_OWNER };
  return { available: true, label: defState.label };
}

function fileIdentity(filename) {
  try {
    const canonical = fs.realpathSync.native(filename);
    const lexical = path.resolve(filename);
    if (process.platform === 'win32' ? canonical.toLowerCase() !== lexical.toLowerCase() : canonical !== lexical) return '';
    const stat = fs.statSync(canonical, { bigint: true });
    return stat.isFile() ? [stat.dev, stat.ino, stat.birthtimeNs].join(':') : '';
  } catch (_) { return ''; }
}

// Build the list only when Resources is requested. The canonical source inventory and
// the existing typed-asset inventory use the selected character's assignments.
function resourceItems(session, defPath, deps) {
  const resolved = require('./related_work').resolveAssigned(defPath);
  const registry = require('./viewer_navigation').archiveRegistry(defPath);
  const services = { resolveAssigned: () => resolved, archiveRegistry: () => registry };
  const entries = [], seen = new Set();
  const add = (kind, filename, metadata = {}) => {
    if (!filename) return;
    const key = deps.identity(filename);
    if (seen.has(key)) return;
    const stamp = fileIdentity(filename);
    if (!stamp) return;
    seen.add(key);
    entries.push({ kind, filename, stamp, ...metadata });
  };
  add('def', defPath);
  for (const kind of ['air', 'sff', 'snd']) {
    // The current seed only describes this viewer. For the other kinds, use the
    // primary assignment or a nonmatching seed so nothing comes from another owner.
    const ownKind = deps.assetKind || 'air';
    const seed = kind === ownKind ? session[ownKind + 'Path'] : resolved[kind] || defPath;
    if (['sff','snd'].includes(ownKind) && resolved[kind] && path.extname(resolved[kind]).toLowerCase() !== '.' + kind) {
      add(kind, resolved[kind], { current: kind === ownKind && deps.identity(seed) === deps.identity(resolved[kind]) });
    }
    for (const asset of connectedAssetInventory(seed, [defPath], kind, services)) {
      if (!asset.available || asset.ambiguous || asset.bindingKind === 'current' && kind !== ownKind) continue;
      if (ownKind === 'sff' && (asset.bindingKind === 'current' || asset.bindingKind === 'shared' && kind !== 'air')) continue;
      const current = kind === ownKind && asset.current;
      add(kind, asset.filename, {
        current,
        assetId: asset.id,
        detail: current ? 'Current viewer' : asset.bindingKind === 'shared' ? asset.label.split(' · ')[0] : undefined,
        definitionPath: asset.definitionPath,
        declaredSffPath: kind === 'air' ? asset.declaredSffPath : ''
      });
    }
  }
  for (const filename of connectedCodeFiles(defPath, deps).files) {
    if (!/\.(?:def|air|sff|snd|act)$/i.test(filename)) add('code', filename);
  }
  return entries;
}

async function openOwnerResources(session, message, deps, openAlternateAir) {
  const api = deps.api;
  const refuse = async reason => {
    await api.window.showWarningMessage('Connected Resources: ' + reason);
    return { opened: false, reason };
  };
  const plain = message && (Object.getPrototypeOf(message) === Object.prototype || Object.getPrototypeOf(message) === null);
  if (!plain || Reflect.ownKeys(message).length !== 1 || message.type !== OPEN_RESOURCES_MESSAGE) return { opened: false, reason: 'malformed request' };

  const first = ownerDefRoute(session, deps);
  const state = ownerResourcesState(first);
  if (!state.available) return refuse(state.reason);
  const generation = Number(session.bindingGeneration) || 0;
  const folder = path.dirname(first.defPath);
  const offered = resourceItems(session, first.defPath, deps);
  if (!offered.length) return refuse('No connected resources are currently available.');
  const items = offered.map(({ kind, filename, detail }) => ({
    label: path.basename(filename),
    description: KIND_LABELS[kind] + ' · ' + path.relative(folder, filename),
    detail
  }));
  const picked = await api.window.showQuickPick(items, {
    title: path.basename(first.defPath) + ' — Connected Resources',
    placeHolder: 'Choose a connected file to open',
    matchOnDescription: true
  });
  if (picked == null) return { opened: false, cancelled: true };
  const target = offered[items.indexOf(picked)];
  if (!target) return refuse('That selection did not match an offered resource.');

  const verify = () => {
    const route = ownerDefRoute(session, deps);
    const current = ownerResourcesState(route);
    if (!current.available) return current.reason;
    if ((Number(session.bindingGeneration) || 0) !== generation || route.defHash !== first.defHash ||
      deps.identity(route.defPath) !== deps.identity(first.defPath)) return 'The character DEF changed while opening the selected resource.';
    const match = resourceItems(session, route.defPath, deps).some(entry =>
      entry.kind === target.kind && entry.filename === target.filename && entry.stamp === target.stamp &&
      entry.definitionPath === target.definitionPath && entry.declaredSffPath === target.declaredSffPath &&
      entry.current === target.current
    );
    return match ? '' : 'The chosen file is no longer the same connected resource. Choose it again.';
  };
  const afterPick = verify();
  if (afterPick) return refuse(afterPick);

  const uri = api.Uri.file(target.filename);
  if (target.kind === 'def' || target.kind === 'code') {
    const document = await api.workspace.openTextDocument(uri);
    const afterLoad = verify();
    if (afterLoad) return refuse(afterLoad);
    if (!document || document.isClosed || deps.identity(document.fileName) !== deps.identity(target.filename)) {
      return refuse('The loaded text document was not the chosen file.');
    }
    if (document.getText().includes('\0')) return refuse('The chosen file appears to contain binary data.');
    await api.window.showTextDocument(document, { viewColumn: deps.column?.(session, target.filename), preserveFocus: false, preview: false });
  } else if (target.current) {
    session.panel.reveal(session.panel.viewColumn, false);
  } else if (target.kind === 'air') {
    if (!await openAlternateAir(target.assetId, first.defPath, target.filename, verify, target.definitionPath)) return { opened: false };
  } else {
    const owner = { ownerDef: first.defPath,
      ...(deps.assetKind === 'snd' ? { assetOpenMode: 'new', reuseOpenAsset: true } : {}),
      ...(['sff','snd'].includes(deps.assetKind) && target.kind === 'snd' ? { airDestination: { current: () => !verify() } } : {}),
      ...(deps.assetKind === 'snd' && target.kind === 'sff' ? { sourceGuard: () => !verify() } : {}) };
    const column = session.panel.viewColumn;
    const opened = target.kind === 'sff'
      ? await api.commands.executeCommand('sff.openViewer', uri, column, undefined, owner)
      : await api.commands.executeCommand('snd.openViewer', uri, column, undefined, undefined, owner);
    if (!opened) return refuse('Could not open ' + path.basename(target.filename) + ' in its viewer.');
  }
  return { opened: true };
}

module.exports = { ownerResourcesState, openOwnerResources };
