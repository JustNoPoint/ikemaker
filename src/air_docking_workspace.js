'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { types: utilTypes } = require('util');
const vscode = require('vscode');
const { parseAir, inferCharacterFiles, collisionRuntimeOptions, collisionRuntimeDraftEntries, showAirAlignmentLayers, applyAirAlignmentMove } = require('./air_viewer');
const { createAirAlignmentLayers } = require('./air_alignment_layers_model');
const { readSff, spriteDataUri } = require('./sff_reader');
const { chooseFileOrFolder } = require('./open_target_picker');
const { preferredViewerColumn, trackViewerPanel } = require('./viewer_group');
const { characterFolder, sourceColumnFor } = require('./character_view_policy');
const { protect } = require('./webview_policy');
const presentation = require('./viewer_presentation'), contextHelp = require('./viewer_context_help');
const { style: companionBrowserStyle, clientScript: companionBrowserClientScript, createMinimumWidthController } = require('./companion_browser_layout');
const { waitForWorkbenchRestoreSettled } = require('./companion_browser_lifecycle');
const { resizeActiveAuxiliaryWindowBy } = require('./windows_auxiliary_window');
const entityHeader = require('./entity_header');
const { support: supportViewerClose, prepare: prepareViewerClose, clientScript: viewerCloseClientScript } = require('./viewer_close');
const { currentContext, isClosingFile } = require('./authoring_context_registry');
const { animationCategory } = require('./organizer');
const { systemName } = require('./sff_names');
const { sourceFingerprint } = require('./air_batch_scope');
const { buildSpriteExplorerModel, resolveSelectedSprites } = require('./air_sprite_explorer');
const { hash } = require('./mutation_safety');
const { exactStateSources } = require('./exact_state_sources');
const { buildAirActionUsageSnapshot, validateAirActionUsageAuthority, validateCollisionSourceAuthority } = require('./air_action_usage_authority');
const { createAirCollisionInspection } = require('./air_collision_inspection_model');
const { createAirCollisionEditImpact } = require('./air_collision_edit_impact_model');
const { buildAirCollisionSourceRoutes, validateAirCollisionSourceRoute } = require('./air_collision_source_route_authority');
const { buildSelectedBoxHitRegionEvidence } = require('./air_hit_region_semantic_model');
const { readRuntimePlan, parseRuntimeDefaults } = require('./runtime_geometry');
const { createAirCollisionTransformPreview, canvasPointToCollisionSpace } = require('./air_collision_transform_preview_adapter');
let extensionContext = null;
const { createAirCollisionPropertyDraft } = require('./air_collision_property_draft_model');
const { inventoryAirCollisionQueryConditionAnchors, createAirCollisionQueryConditionPlan } = require('./air_collision_query_condition_plan');
const { MAX_SOURCES, MAX_SOURCE_BYTES, MAX_TOTAL_SOURCE_BYTES, MAX_STATES, MAX_CONTROLLERS, MAX_FIELDS, createAirCollisionDestinationPlan, createAirCollisionExistingPropertyEditPlan, deepFreeze, fieldAuthorityHash, semanticHash } = require('./air_collision_destination_plan');
const MAX_PUBLIC_EXISTING_FIELDS = 32;
const EXISTING_FIELD_ALLOWLISTS = Object.freeze({ eligibility: new Set(['attr', 'time', 'clsn.group', 'clsn.index', 'playerno', 'playerid', 'slot', 'stack']), contact: new Set(['attr', 'reversal.attr', 'p2clsncheck', 'p2clsnrequire']) });
const { maskSource, parseStateSource } = require('./state_transfer_model');
const { parseCollisionContactReferences } = require('./collision_contact_reference_authority');
const { parseCollisionEligibilityReferences } = require('./collision_eligibility_reference_authority');
const { issueAirCollisionApplyAuthority, consumeAirCollisionApplyAuthority, sameAirCollisionApplyReview } = require('./air_collision_apply_authority');
const { createAirCollisionAssistanceProposals, MAX_SELECTED_FRAMES, MAX_BOX_CAP, MAX_LOCKS } = require('./air_collision_assistance_model');
const { createAirCollisionAssistanceAcceptancePlan } = require('./air_collision_assistance_acceptance_plan');
const {
  MAX_SOURCE_BYTES: MAX_ASSISTANCE_SOURCE_BYTES,
  semanticHash: assistanceSemanticHash,
  issueAirCollisionAssistanceApplyAuthority,
  consumeAirCollisionAssistanceApplyAuthority,
  revokeAirCollisionAssistanceApplyAuthority,
  sameAirCollisionAssistanceApplyReview
} = require('./air_collision_assistance_apply_authority');
const { parseCollisionReferences } = require('./collision_reference_authority');
const { PINNED_SOURCE_COMMIT, createAirRuntimeCollisionControllerReplacementPlan } = require('./air_runtime_collision_controller_edit_plan');
const { MAX_SOURCE_BYTES: MAX_CHARACTER_CONTEXT_SOURCE_BYTES, createAirCollisionCharacterContext } = require('./air_collision_character_context_model');
const { SCHEMA: REVIEWED_WORKSPACE_PATCH_SCHEMA, applyReviewedWorkspacePatch } = require('./reviewed_workspace_patch_writer');

const MAX_PUBLIC_CHARACTER_CONTEXT_CARDS = 32;
const MAX_ASSISTANCE_ACCEPTANCE_ENVELOPE_BYTES = 2 * 1024 * 1024;
const MAX_PUBLIC_ASSISTANCE_REVIEW_BYTES = 128 * 1024;
const MAX_PUBLIC_QUERY_STATES = 512;
const MAX_QUERY_INTERNAL_STATES = 4096;
const MAX_QUERY_SOURCE_BYTES = 2 * 1024 * 1024;
const MAX_QUERY_TOTAL_BYTES = 32 * 1024 * 1024;
const MAX_QUERY_LABEL_BYTES = 512;

const VIEW_TYPE = 'ikemenAirDockingExperimental';
const COLLISION_SECTION_MESSAGES = new Set([
  'generateCollisionAssistance', 'reviewCollisionAssistanceAcceptance', 'applyCollisionAssistanceAcceptance',
  'previewCollisionTransform', 'draftCollisionProperty', 'reviewCollisionQueryCondition', 'applyCollisionQueryCondition',
  'reviewRuntimeController', 'reviewCollisionDestination', 'applyCollisionDestination', 'convertCollisionPivot', 'openCollisionSource'
]);
const RIGHT_ACTION_VIEW_KEY = 'ikemaker.air.rightBrowser.actionView';
const ACTION_VIEWS = new Set(['list', 'grid', 'combined']);
function hasRightActionOrganizer(role, data) {
  return role === 'right' && Boolean(data.ownerDef) && !data.uiOwner;
}

const RENDER_SCOPED_MESSAGES = new Set([
  ...COLLISION_SECTION_MESSAGES, 'ikemenBrowserShortcut', 'airBrowserRetargetState', 'airBrowserPersistedState',
  'airInspectorBrowserReady', 'airInspectorShown', 'airInspectorReturn', 'airInspectorIntent',
  'resumeConnectedAir', 'airPickerReady', 'pickConnectedAir', 'airPickerDraftStatus',
  'documentUndo', 'documentRedo', 'companionBrowserViewport', 'floatWindow', 'closeBrowser', 'returnToMain', 'original', 'chooseBrowserOwner',
  'alignmentMove', 'alignmentLayers', 'selection', 'browserState', 'rememberRightActionView', 'openReference', 'openCharacterContextReference',
  'characterContextHandoff', 'inspectCollisions', 'openHitRegionSource', 'revokeCollisionAssistanceReview',
  'invalidateCollisionQueryConditionReview', 'invalidateRuntimeControllerReview', 'revokeCollisionDestinationApply',
  'mutation', 'spriteMutation', 'source', 'thumbs', 'animatedThumbs', 'spriteExplorerThumbs',
  'pushCatalogSnapshot', 'pushCatalogChooseOwner', 'pushCatalogOpenConstants', 'pushCatalogEdit'
]);
const {
  has: hasAirBrowserSession, onDidChangeSourceHandoff, notifySourceHandoffChanged,
  browserById, browserForRole, browsersForAir, allBrowserRecords, canBindBrowser, bindBrowserSession, unbindBrowserSession
} = require('./air_browser_sessions');
const sourceHandoffs = new Map();
const MAX_SOURCE_HANDOFFS = 64;
let sourceReturnListenersInstalled = false;
let sourceReturnStatus;
let sourceCloseStatus;
let reportedRestoreConflict = false;
const sourceCloseInProgress = new Set();
const fileKey = (filename) => { const key = path.resolve(filename); return process.platform === 'win32' ? key.toLowerCase() : key; };
const json = (value) => JSON.stringify(value).replace(/[<>&]/g, (character) => ({ '<': '\\u003c', '>': '\\u003e', '&': '\\u0026' })[character]);
function selectionStartLine(selection) {
  const line = selection?.start?.line ?? selection?.startLine?.line ?? selection?.anchor?.line ?? selection?.active?.line;
  return Number.isSafeInteger(line) && line >= 0 ? line : 0;
}
function connectedAirState(data) {
  return data?.connectedAirBinding != null ? { connectedAirBinding: data.connectedAirBinding, ownerDefs: data.ownerDefs } : {};
}
function proveBrowserConnectedAir(airPath, options) {
  if (options.connectedAirBinding == null) return null;
  if (options.uiOwner) throw new Error('A UI AIR Browser cannot carry a character connected-AIR binding.');
  return require('./air_viewer').proveConnectedAirBrowserBinding(airPath, options);
}
function sameBrowserConnectedAir(left, right) {
  return JSON.stringify(connectedAirState(left)) === JSON.stringify(connectedAirState(right));
}
function rememberSourceHandoff(filename, record, selection) {
  if (!filename || !record?.data?.airPath) return null;
  const replacement = Object.freeze({ origin: fileKey(record.data.airPath), line: selectionStartLine(selection),
    browserId: record.browserId || '', browserRole: record.browserRole || 'companion', bindingGeneration: record.bindingGeneration,
    ownerDef: record.data.ownerDef || '', sffPath: record.data.sffPath || '', ...connectedAirState(record.data),
    ...(fileKey(filename) === fileKey(record.data.airPath) ? { sourceFingerprint: record.data.sourceFingerprint } : {}),
    ...(record.data.uiOwner ? { uiOwner: record.data.uiOwner, uiOwnerHash: record.data.uiOwnerHash } : {}) });
  return installSourceHandoff(filename, replacement);
}
function installSourceHandoff(filename, replacement) {
  const key = fileKey(filename), previous = sourceHandoffs.get(key) || null;
  sourceHandoffs.delete(key);
  sourceHandoffs.set(key, replacement);
  let evicted = null;
  while (sourceHandoffs.size > MAX_SOURCE_HANDOFFS) {
    const evictedKey = sourceHandoffs.keys().next().value;
    evicted = { key: evictedKey, value: sourceHandoffs.get(evictedKey) };
    sourceHandoffs.delete(evictedKey);
    notifySourceHandoffChanged(evictedKey, false);
  }
  notifySourceHandoffChanged(filename, true);
  return Object.freeze({ key, previous, replacement, evicted });
}
function rollbackSourceHandoff(provisional) {
  if (!provisional?.key) return;
  if (sourceHandoffs.get(provisional.key) !== provisional.replacement) return;
  sourceHandoffs.delete(provisional.key);
  if (provisional.previous) sourceHandoffs.set(provisional.key, provisional.previous);
  const restoreEvicted = provisional.evicted?.key && provisional.evicted.value && !sourceHandoffs.has(provisional.evicted.key) && sourceHandoffs.size < MAX_SOURCE_HANDOFFS;
  if (restoreEvicted) sourceHandoffs.set(provisional.evicted.key, provisional.evicted.value);
  notifySourceHandoffChanged(provisional.key, Boolean(provisional.previous));
  if (restoreEvicted) notifySourceHandoffChanged(provisional.evicted.key, true);
}
function forgetSourceHandoff(filename) {
  if (!filename) return false;
  const removed = sourceHandoffs.delete(fileKey(filename));
  if (removed) notifySourceHandoffChanged(filename, false);
  return removed;
}
function forgetSourceHandoffs(record) {
  const origin = record?.data?.airPath ? fileKey(record.data.airPath) : '';
  if (!origin) return;
  // Disposal callbacks run in registration order. Mark this record unavailable
  // before notifying source headers so no listener can briefly re-resolve the
  // still-registered panel as a live Return/Close destination.
  record.sourceHandoffsUnavailable = true;
  notifyInvalidatedSourceHandoffs(origin, record.browserId || '');
}
function notifyInvalidatedSourceHandoffs(origin, browserId) {
  for (const [source, candidate] of [...sourceHandoffs]) if (candidate?.origin === origin && candidate.browserId === browserId && !liveSourceHandoff(candidate)) {
    // Retain this bounded exact source -> AIR identity as a tombstone until
    // the routed source closes. This keeps a safe reopen route visible after
    // the browser itself is closed or invalidated.
    notifySourceHandoffChanged(source, Boolean(browserId && source === origin && browsersForAir(origin).some(record =>
      record.browserId !== browserId && !record.disposed && !record.unavailable && record.airSourceAvailable !== false)));
  }
  void updateSourceReturnContext();
}
function liveSourceHandoff(route) {
  if (!route || route.sourceOrigin === 'viewer') return null;
  const record = route.browserId ? browserById(route.browserId) : browserForRole(route.origin, 'companion');
  if (!record || record.disposed || record.unavailable || record.airSourceAvailable === false || record.sourceHandoffsUnavailable === true) return null;
  if (route.browserId && (record.bindingGeneration !== route.bindingGeneration || fileKey(record.data.airPath) !== route.origin)) return null;
  return record;
}
function defaultBrowserForAir(filename) {
  return browsersForAir(filename).find(record => !record.disposed && !record.unavailable && record.airSourceAvailable !== false) || null;
}
function sourceHandoffRecord(uri) {
  const filename = typeof uri === 'string' ? uri : uri?.fsPath || uri?.path || vscode.window?.activeTextEditor?.document?.fileName || '';
  return filename ? liveSourceHandoff(sourceHandoffs.get(fileKey(filename))) : null;
}
function sourceHandoffDetails(uri) {
  const filename = typeof uri === 'string' ? uri : uri?.fsPath || uri?.path || vscode.window?.activeTextEditor?.document?.fileName || '';
  const route = filename ? sourceHandoffs.get(fileKey(filename)) : null;
  if (!route) return null;
  if (route.sourceOrigin === 'viewer') return Object.freeze({ sourceOrigin: 'viewer', line: route.line, available: Boolean(route.token) });
  const record = liveSourceHandoff(route);
  return Object.freeze({ record, line: route.line, origin: route.origin, available: Boolean(record),
    ...(route.browserId ? { browserId: route.browserId, browserRole: route.browserRole, bindingGeneration: route.bindingGeneration,
      ownerDef: route.ownerDef, sffPath: route.sffPath, ...connectedAirState(route),
      ...(route.uiOwner ? { uiOwner: route.uiOwner, uiOwnerHash: route.uiOwnerHash } : {}) } : {}) });
}
function updateSourceReturnContext(editor = vscode.window?.activeTextEditor) {
  const details = sourceHandoffDetails(editor?.document?.uri || editor?.document?.fileName || '');
  const viewer = details?.sourceOrigin === 'viewer', available = details?.available === true;
  if (sourceReturnStatus) {
    sourceReturnStatus.text = viewer ? '$(arrow-left) AIR Viewer' : '$(arrow-left) AIR Browser';
    sourceReturnStatus.tooltip = viewer ? 'Return to the exact AIR Viewer that opened this source' : 'Return to the exact AIR Actions Browser that opened this source';
    sourceReturnStatus.command = viewer ? 'air.focusSourceViewer' : 'air.focusActionsBrowser';
    sourceReturnStatus.accessibilityInformation = { label: viewer ? 'Return to AIR Viewer' : 'Return to AIR Actions Browser' };
    if (available) sourceReturnStatus.show();
    else sourceReturnStatus.hide();
  }
  if (sourceCloseStatus) {
    if (available && !viewer) sourceCloseStatus.show();
    else sourceCloseStatus.hide();
  }
  if (!vscode.commands?.executeCommand) return Promise.resolve();
  return Promise.all([
    vscode.commands.executeCommand('setContext', 'ikemen.airViewerSourceReturnAvailable', available && viewer),
    vscode.commands.executeCommand('setContext', 'ikemen.airSourceReturnAvailable', available && !viewer)
  ]);
}
function installSourceReturnStatus(context) {
  if (sourceReturnStatus || typeof vscode.window?.createStatusBarItem !== 'function') return;
  sourceReturnStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment?.Left, 96);
  sourceReturnStatus.name = 'AIR source return';
  sourceReturnStatus.text = '$(arrow-left) AIR Browser';
  sourceReturnStatus.tooltip = 'Return to the exact AIR Actions Browser that opened this source';
  sourceReturnStatus.command = 'air.focusActionsBrowser';
  sourceReturnStatus.accessibilityInformation = { label: 'Return to AIR Actions Browser' };
  sourceReturnStatus.hide();
  sourceCloseStatus = vscode.window.createStatusBarItem(vscode.StatusBarAlignment?.Left, 95);
  sourceCloseStatus.name = 'AIR routed source close';
  sourceCloseStatus.text = '$(close) Source';
  sourceCloseStatus.tooltip = 'Close this routed source and return to its AIR Actions Browser';
  sourceCloseStatus.command = 'air.closeSourceAndReturn';
  sourceCloseStatus.accessibilityInformation = { label: 'Close routed source and return to AIR Actions Browser' };
  sourceCloseStatus.hide();
  context?.subscriptions?.push(sourceReturnStatus, sourceCloseStatus);
}
function ensureSourceReturnListeners() {
  if (sourceReturnListenersInstalled) return;
  sourceReturnListenersInstalled = true;
  vscode.window?.onDidChangeActiveTextEditor?.(editor => { void updateSourceReturnContext(editor); });
  vscode.workspace?.onDidCloseTextDocument?.(document => {
    const filename = document?.fileName || '';
    forgetSourceHandoff(filename);
    // Native tab close, Close All, and auxiliary-window X are user-owned
    // lifecycle actions. They clear the exact route but never refocus or reopen
    // the browser. Only the explicit Close Source & Return command may do that.
    void updateSourceReturnContext();
  });
}
async function withViewerSourceHandoff(document, selection, token, openSource) {
  const filename = document?.fileName;
  if (!filename) return openSource();
  const exactToken = token?.sourcePath && fileKey(token.sourcePath) === fileKey(filename) ? token : undefined;
  const marker = Object.freeze({ sourceOrigin: 'viewer', line: selectionStartLine(selection), token: exactToken });
  const handoff = installSourceHandoff(filename, marker);
  ensureSourceReturnListeners();
  let confirmed = false;
  try {
    const editor = await openSource();
    const opened = editor?.document;
    confirmed = Boolean(opened?.fileName && fileKey(opened.fileName) === handoff.key &&
      (!document.uri || ['scheme', 'authority', 'query', 'fragment'].every(key => opened.uri?.[key] === document.uri[key])) &&
      (!document.uri?.fsPath || opened.uri?.fsPath && fileKey(opened.uri.fsPath) === fileKey(document.uri.fsPath)));
    if (confirmed) await updateSourceReturnContext(vscode.window?.activeTextEditor || editor);
    return confirmed ? editor : false;
  } finally {
    if (!confirmed) {
      rollbackSourceHandoff(handoff);
      await updateSourceReturnContext();
    }
  }
}
async function focusSourceViewer(uri, services = {}) {
  const filename = typeof uri === 'string' ? uri : uri?.fsPath || uri?.path || vscode.window?.activeTextEditor?.document?.fileName || '';
  if (!filename) return false;
  const key = fileKey(filename), route = sourceHandoffs.get(key);
  if (route?.sourceOrigin !== 'viewer' || !route.token) return false;
  const result = await require('./air_source_return').openPreparedAirSourceReturn(route.token, filename, {
    getDocuments: () => vscode.workspace.textDocuments,
    inform: message => vscode.window.showInformationMessage?.(message),
    open: (airPath, options) => require('./air_viewer').openAirPreview(vscode.Uri.file(airPath), options),
    ...services
  }, () => sourceHandoffs.get(key) === route);
  return result.opened;
}
async function restoreBrowserToMain(record, services = {}) {
  const commands = services.commands || vscode.commands;
  if (!record?.panel) throw new Error('The AIR browser is no longer available, so no source editor was opened.');
  if (typeof commands?.executeCommand !== 'function') throw new Error('The main workbench cannot be focused, so no source editor was opened.');
  record.panel.reveal?.(record.panel.viewColumn, false);
  if (!record.floating) {
    // A browser detached with VS Code's native controls may not carry our
    // floating flag. Its reveal is the only trustworthy local-window focus
    // operation available to extensions. Keep that window focused and open
    // the source beside it; never switch to another window and then mistake
    // globally reported tab groups for same-window proof.
    return false;
  }
  const { panel, data, archive } = record;
  const ownerStamp = services.explicitReturn && services.cardFocus ? returnCardBindingStamp(data) : null;
  const moveState = services.captureCurrentState ? await captureBrowserMoveState(record, services) : null;
  if (record.disposed) return false;
  try { await commands.executeCommand('workbench.action.disableWindowAlwaysOnTop'); } catch (_) {}
  try {
    const {focusBrowser,focusedBrowser}=require('./companion_browser_lifecycle');
    const valid=()=>!record.disposed && record.panel===panel && record.floating && record.data===data;
    if (!await focusBrowser(vscode,panel,VIEW_TYPE,valid) || !valid() || !focusedBrowser(vscode,panel,VIEW_TYPE))
      throw new Error('The AIR Browser could not be focused. No editor was moved.');
    await record.minimumWidth?.beforeReturn?.();
    if (!valid() || !focusedBrowser(vscode,panel,VIEW_TYPE)) throw new Error('The AIR Browser lost focus before returning.');
    if (await commands.executeCommand('workbench.action.restoreEditorsToMainWindow')===false) {
      record.minimumWidth?.resumeFloating?.();
      return false;
    }
  } catch (error) {
    record.minimumWidth?.resumeFloating?.();
    throw new Error(`The AIR browser could not return to the main window, so no source editor was opened. ${error.message || error}`);
  }
  record.floating = false;require('./viewer_browser_state').refreshBrowser('air',record);
  record.minimumWidth?.endFloating?.();
  const rehydration = moveState ? rehydrateMovedBrowser(record, moveState) : null;
  const replacementToken = record.browserRenderToken;
  const captured = moveState?.state;
  const clickedCard = captured && services.cardFocus && retainedBrowserCardFocus(data, { ...captured, browserCardFocus: services.cardFocus });
  const sameCard = moveState?.liveCapture && clickedCard && (!captured.browserFocusId || captured.browserFocusId === 'windowMode') &&
    JSON.stringify(clickedCard) === JSON.stringify(captured.browserCardFocus);
  const archiveCheck = ownerStamp !== null && sameCard && returnCardArchiveCurrent(data, archive, clickedCard);
  const ready = rehydration ? await rehydration : false;
  const recoverReturnedCard = ready === true && await archiveCheck && !record.disposed && !record.floating &&
    record.panel === panel && record.data === data && record.archive === archive && browserById(record.browserId) === record && record.airSourceAvailable !== false &&
    record.bindingGeneration === moveState.bindingGeneration && replacementToken !== moveState.browserRenderToken &&
    record.browserRenderToken === replacementToken && record.browserState?.primaryView === captured.primaryView &&
    returnCardBindingStamp(data) === ownerStamp;
  await postBrowserRender(record, { type: 'windowMoved', floating: false, ...(recoverReturnedCard ? { recoverReturnedCard: true } : {}) });
  record.panel.reveal?.(record.panel.viewColumn, false);
  return true;
}
async function waitForBrowserReveal(record, window, services = {}) {
  if (!Array.isArray(window?.tabGroups?.all)) return true;
  const timeout = Math.max(0, Math.min(1500, Number(services.browserRevealTimeoutMs ?? 900)));
  const deadline = Date.now() + timeout;
  do {
    const placement = exactPanelPlacement(record?.panel, window, VIEW_TYPE);
    if (placement && record?.panel?.visible === true && placement.group.activeTab === placement.tab) return true;
    if (Date.now() >= deadline) return Boolean(placement);
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (true);
}
async function keepSourceFocused(window, document, editor, services = {}) {
  // Service adapters intentionally expose only the first open operation. The
  // real workbench needs the second focus assertion after a webview header was
  // revealed; tests can opt into that behavior explicitly.
  if(window!==vscode.window&&services.forceSourceRefocus!==true)return editor;
  try {
    const focused = await window.showTextDocument(document, { viewColumn: editor?.viewColumn, preview: false, preserveFocus: false });
    return isExactSourceEditor(focused, document) ? focused : editor;
  } catch (_) { return editor; }
}
async function reportSourceFallback(message, services = {}) {
  if (typeof services.reportSourceFallback === 'function') return services.reportSourceFallback(message);
  return (services.window || vscode.window)?.showWarningMessage?.(message);
}
function assertSourceCanOpen(record) {
  if (record?.floating !== true) return true;
  record.panel?.reveal?.(record.panel.viewColumn, false);
  throw new Error('Return this AIR Actions Browser to the main window, then open source. The browser was kept open and no source document or editor was opened.');
}
function sourceDestinationColumn(record, document, services = {}) {
  const window = services.window || vscode.window, ViewColumn = services.ViewColumn || vscode.ViewColumn || {}, browserColumn = record?.panel?.viewColumn;
  const visible = Array.isArray(window.visibleTextEditors) ? window.visibleTextEditors : [];
  const exact = visible.find(editor => editor?.document && fileKey(editor.document.fileName) === fileKey(document.fileName) && editor.viewColumn !== browserColumn);
  if (Number.isInteger(exact?.viewColumn) && exact.viewColumn > 0) return exact.viewColumn;
  const owner = characterFolder(document.fileName);
  const peer = owner && visible.find(editor => editor?.viewColumn !== browserColumn && characterFolder(editor?.document?.fileName || '') === owner);
  if (Number.isInteger(peer?.viewColumn) && peer.viewColumn > 0) return peer.viewColumn;
  const beside = ViewColumn.Beside ?? -2, fallback = sourceColumnFor(browserColumn, beside);
  if (fallback !== browserColumn && fallback !== ViewColumn.Active) return fallback;
  if (browserColumn !== 1) return 1;
  if (browserColumn !== 2) return 2;
  throw new Error('No editor column is available beside the AIR Actions Browser. Move or close another group and try again.');
}
function sameNativeSourceUri(left, right) {
  return Boolean(left?.fsPath && right?.fsPath && fileKey(left.fsPath) === fileKey(right.fsPath) &&
    ['scheme', 'authority', 'query', 'fragment'].every(key => left[key] === right[key]));
}
function isExactSourceEditor(editor, document) {
  const opened = editor?.document;
  return Boolean(opened?.fileName && !opened.isClosed && fileKey(opened.fileName) === fileKey(document.fileName) &&
    (!document.uri || sameNativeSourceUri(opened.uri, document.uri)));
}
function exactPanelPlacement(panel, window, viewType) {
  const groups = window?.tabGroups?.all;
  if (!Array.isArray(groups)) return undefined;
  const title = String(panel?.title || '');
  const candidates = [];
  for (const group of groups) {
    if (!Number.isInteger(group?.viewColumn) || group.viewColumn !== panel?.viewColumn) continue;
    for (const tab of group.tabs || []) if (String(tab?.input?.viewType || '').replace(/^mainThreadWebview-/, '') === viewType && (!title || String(tab.label || '') === title)) candidates.push({ group, tab });
  }
  return candidates.length === 1 ? candidates[0] : null;
}
async function focusOwningAirViewer(origin) {
  const { panel, current } = origin, window = vscode.window;
  const placement = () => current() && exactPanelPlacement(panel, window, 'ikemenAirWorkspace');
  const canCreateBeside = () => {
    const target = placement();
    return Boolean(target && panel.active && panel.visible !== false &&
      window.tabGroups.activeTabGroup === target.group && target.group.activeTab === target.tab);
  };
  const owner = placement();
  if (!owner) throw new Error('Open the owning AIR Viewer in an editor group before opening its Right Browser.');
  if (!canCreateBeside()) panel.reveal(owner.group.viewColumn, false);
  const deadline = Date.now() + 750;
  while (!canCreateBeside() && current() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
  if (!canCreateBeside()) throw new Error('The owning AIR Viewer could not be focused in its editor group. Its Right Browser was not opened.');
  return canCreateBeside;
}
async function openPushCatalogSource(record, filename, line, evidence, services = {}) {
  const workspace = services.workspace || vscode.workspace, window = services.window || vscode.window;
  const selectionType = services.Selection || vscode.Selection;
  const liveRecord = services.liveRecord || (airPath => record.browserId ? browserById(record.browserId) : browserForRole(airPath, 'companion'));
  const current = () => !record.disposed && record.airSourceAvailable !== false && liveRecord(record.data.airPath) === record && services.current() && evidence.assigned();
  const sameText = document => document && !document.isClosed && fileKey(document.fileName) === fileKey(filename)
    && document.getText().replace(/^\uFEFF/, '') === evidence.text && (evidence.revision === null || document.version === evidence.revision);
  const assertCurrent = document => {
    if (!current() || !sameText(document) || !Number.isSafeInteger(line) || line < 1 || line > document.lineCount) {
      throw new Error('The linked source or AIR browser changed. Refresh the Push Boxes catalog before opening this location.');
    }
  };
  if (!current()) throw new Error('The AIR browser or linked source assignment changed. Reopen the current Push Boxes catalog.');
  const document = await workspace.openTextDocument(filename);
  assertCurrent(document);
  const selection = new selectionType(line - 1, 0, line - 1, 0);
  const provisional = (services.remember || rememberSourceHandoff)(filename, record, selection);
  (services.ensureListeners || ensureSourceReturnListeners)();
  try {
    const viewColumn = sourceDestinationColumn(record, document, services);
    const editor = await window.showTextDocument(document, { viewColumn, preview: false, preserveFocus: false });
    assertCurrent(editor?.document);
    editor.selection = selection;
    editor.revealRange?.(selection);
    await (services.updateReturnContext || updateSourceReturnContext)(editor);
    return editor;
  } catch (error) {
    (services.rollback || rollbackSourceHandoff)(provisional);
    throw error;
  }
}
function exactSourcePlacement(document, groups, column) {
  const TextTab = vscode.TabInputText;
  if (typeof TextTab !== 'function') return null;
  const wanted = fileKey(document.fileName);
  const candidates = [];
  for (const group of groups) {
    if (column !== undefined && group.viewColumn !== column) continue;
    for (const tab of group.tabs || []) {
      if (!(tab.input instanceof TextTab)) continue;
      const uri = tab.input.uri;
      if (document.uri ? sameNativeSourceUri(uri, document.uri) : uri?.fsPath && fileKey(uri.fsPath) === wanted) candidates.push({ group, tab });
    }
  }
  return candidates.length === 1 ? candidates[0] : null;
}
function airSourceTopology(record, document, companionPanel, window, sourceEditor) {
  const groups = window?.tabGroups?.all;
  if (!Array.isArray(groups)) return Object.freeze({ supported: false, safe: false, reason: 'VS Code did not expose its live tab-group topology.' });
  const browser = exactPanelPlacement(record?.panel, window, VIEW_TYPE);
  const companion = companionPanel ? exactPanelPlacement(companionPanel, window, 'ikemenTextCompanion') : undefined;
  if (!browser) return Object.freeze({ supported: true, safe: false, reason: 'The exact AIR Actions Browser tab is not visible in the live window topology.' });
  if (!companionPanel && (record?.panel?.visible !== true || browser.group.activeTab !== browser.tab)) return Object.freeze({ supported: true, safe: false, reason: 'The exact AIR Actions Browser is not the visible tab in its editor group.' });
  const column = sourceEditor?.viewColumn;
  if (document && sourceEditor !== undefined && (!isExactSourceEditor(sourceEditor, document) || !Number.isInteger(column) || column < 1)) {
    return Object.freeze({ supported: true, safe: false, reason: 'VS Code did not confirm the exact AIR source editor and its group.' });
  }
  const source = document ? exactSourcePlacement(document, groups, column) : undefined;
  if (document && (source?.group === browser.group || !source && exactSourcePlacement(document, groups)?.group === browser.group)) {
    return Object.freeze({ supported: true, safe: false, reason: 'The AIR source would replace the browser in the same editor group.' });
  }
  if (document && !source) return Object.freeze({ supported: true, safe: false, reason: 'The exact AIR source tab is not visible in its returned editor group.' });
  if (document && source.group.activeTab !== source.tab) return Object.freeze({ supported: true, safe: false, reason: 'The exact AIR source is not the visible tab in its editor group.' });
  if (companionPanel && !companion) return Object.freeze({ supported: true, safe: false, reason: 'The required Code Navigation return strip is not visible in the live window topology.' });
  if (companionPanel && companion.group === source.group) return Object.freeze({ supported: true, safe: false, reason: 'The required return strip was placed in the source editor group instead of beside it.' });
  if (companionPanel && (companionPanel.visible !== true || companion.group.activeTab !== companion.tab)) return Object.freeze({ supported: true, safe: false, reason: 'The Return to AIR Browser strip exists but is not the visible tab in its editor group.' });
  return Object.freeze({ supported: true, safe: true, browserColumn: browser.group.viewColumn, sourceColumn: source?.group.viewColumn, companionColumn: companion?.group.viewColumn });
}
function checkedAirSourceTopology(record, document, companionPanel, window, sourceEditor, services = {}) {
  const result = typeof services.verifyAirSourceTopology === 'function'
    ? services.verifyAirSourceTopology({ record, document, companionPanel, window, sourceEditor })
    : airSourceTopology(record, document, companionPanel, window, sourceEditor);
  if (result === true) return Object.freeze({ supported: true, safe: true });
  if (result?.safe === true) return result;
  // Unit/service adapters may supply a deliberately minimal window facade.
  // The live route always uses the real vscode.window and must fail closed if
  // that host cannot expose tab groups.
  if (result?.supported === false && (services.allowUnobservableTopologyForTest === true || window !== vscode.window)) return result;
  throw new Error(result?.reason || 'VS Code could not prove a safe AIR browser/source layout.');
}
async function showSourceBeside(record, document, options = {}, services = {}) {
  services.assertCurrent?.();
  await restoreBrowserToMain(record, services);
  const window = services.window || vscode.window, viewColumn = sourceDestinationColumn(record, document, services);
  await waitForBrowserReveal(record, window, services);
  services.assertCurrent?.();
  // Before opening source we only need to prove that the exact retained
  // browser tab still exists. Requiring it to already be the active tab races
  // VS Code's asynchronous reveal and made the pencil buttons fail randomly.
  if(Array.isArray(window?.tabGroups?.all)&&!exactPanelPlacement(record?.panel,window,VIEW_TYPE))throw new Error('The exact AIR Actions Browser tab is no longer available, so no source editor was opened.');
  // Establish the escape route before the native editor renders. Auxiliary
  // windows do not reliably repaint a CodeLens that is registered only after
  // showTextDocument resolves, which can leave the newly opened source with no
  // visible way back to its AIR browser. Roll the provisional route back if the
  // handoff cannot be confirmed.
  const provisionalHandoff = rememberSourceHandoff(document.fileName, record, options.selection);
  const route = provisionalHandoff?.replacement;
  const handoffIsCurrent = () => !route?.browserId ||
    sourceHandoffs.get(provisionalHandoff.key) === route && liveSourceHandoff(route) === record;
  ensureSourceReturnListeners();
  let editor;
  try {
    editor = await window.showTextDocument(document, { ...options, viewColumn, preview: false, preserveFocus: false });
  } catch (error) {
    rollbackSourceHandoff(provisionalHandoff);
    throw error;
  }
  if (!isExactSourceEditor(editor, document)) {
    rollbackSourceHandoff(provisionalHandoff);
    record?.panel?.reveal?.(record.panel.viewColumn, false);
    await updateSourceReturnContext(editor);
    throw new Error('VS Code returned a different editor instead of the requested AIR source. No return controls were claimed for that editor; the AIR Actions Browser was restored.');
  }
  // Publish native title/status/keyboard escape authority as soon as the exact
  // editor exists. Every later layout/header check is allowed to degrade, but
  // none may strand this source without a visible and keyboard return path.
  await updateSourceReturnContext(editor);
  if (!handoffIsCurrent()) {
    rollbackSourceHandoff(provisionalHandoff);
    await updateSourceReturnContext(window.activeTextEditor || editor);
    throw new Error('The AIR Browser binding changed while its source was opening. Reopen source from the current Browser.');
  }
  if (!Number.isInteger(editor?.viewColumn) || editor.viewColumn < 1 || editor.viewColumn === record?.panel?.viewColumn) {
    throw new Error('VS Code did not confirm a separate editor group for the AIR source. Its exact Return to AIR Browser route remains available; move the browser or source to another group before continuing.');
  }
  try { checkedAirSourceTopology(record, document, null, window, editor, services); }
  catch (error) {
    const focused=await keepSourceFocused(window,document,editor,services);
    await reportSourceFallback(`${error.message} The source stayed open with its exact AIR return controls.`,services);
    return focused;
  }
  // A retained Browser uses the native source return controls. The default
  // text-header resume rebuilds the workbench layout without a scoped origin.
  if (provisionalHandoff?.replacement.browserId && typeof services.attachTextHeader !== 'function') return editor;
  const commands = services.commands || vscode.commands;
  const ownerDef = record?.referenceContext?.defPath || record?.data?.ownerDef || '';
  const characterRoot = characterFolder(ownerDef || record?.data?.airPath || '') || path.dirname(path.resolve(ownerDef || record?.data?.airPath || document.fileName));
  const exactSource = path.resolve(document.fileName);
  const headerOptions = {
    files: [exactSource],
    selectedFile: exactSource,
    preserveConnected: true,
    context: {
      type: 'character',
      key: characterRoot,
      label: path.basename(characterRoot),
      root: characterRoot,
      ownerDef,
      files: [exactSource]
    }
  };
  if (provisionalHandoff?.replacement.browserId) {
    const { origin, browserId, bindingGeneration } = provisionalHandoff.replacement;
    headerOptions.airBrowserOrigin = { origin, browserId, bindingGeneration };
  }
  let header;
  try {
    header = typeof services.attachTextHeader === 'function'
      ? await services.attachTextHeader(headerOptions, editor)
      : await commands.executeCommand('ikemen.textToolbar.resumeFromVisualViewer', headerOptions);
  } catch (error) {
    const focused=await keepSourceFocused(window,document,editor,services);
    await reportSourceFallback(`The Code Navigation header could not be attached. The source stayed open with its editor title, status bar, CodeLens and Escape return controls. ${error.message || error}`,services);
    return focused;
  }
  const attachment = header?.ikemenTextHeaderAttachment || header;
  const exactAttachment = attachment?.attached === true
    && typeof attachment.selectedFile === 'string'
    && fileKey(attachment.selectedFile) === fileKey(exactSource)
    && attachment.airReturnRendered === true;
  if (!exactAttachment) {
    const focused=await keepSourceFocused(window,document,editor,services);
    await reportSourceFallback('The Code Navigation header did not confirm its visible Return control. The source stayed open with its editor title, status bar, CodeLens and Escape return controls.',services);
    return focused;
  }
  try { checkedAirSourceTopology(record, document, attachment.panel, window, editor, services); }
  catch (error) {
    const focused=await keepSourceFocused(window,document,editor,services);
    await reportSourceFallback(`${error.message} The source stayed open with its exact fallback AIR return controls.`,services);
    return focused;
  }
  return keepSourceFocused(window,document,editor,services);
}
function cleanTransformState(value = {}) { const finite = (candidate, fallback) => Number.isFinite(Number(candidate)) ? Number(candidate) : fallback, presets = new Set(['axis', 'center', 'top-left', 'top-right', 'bottom-right', 'bottom-left', 'custom']); return { scaleX: finite(value.scaleX, 1), scaleY: finite(value.scaleY, 1), angle: finite(value.angle, 0), pivotPreset: presets.has(value.pivotPreset) ? value.pivotPreset : 'axis', pivotX: finite(value.pivotX, 0), pivotY: finite(value.pivotY, 0) }; }
function cleanPropertyState(value = {}) {
  const text = (candidate, fallback, maximum = 192) => typeof candidate === 'string' ? candidate.slice(0, maximum) : fallback;
  const integer = (candidate, fallback, minimum, maximum) => Number.isSafeInteger(Number(candidate)) && Number(candidate) >= minimum && Number(candidate) <= maximum ? Number(candidate) : fallback;
  const family = ['eligibility', 'contact', 'queries', 'source'].includes(value.family) ? value.family : 'contact';
  const kinds = family === 'eligibility' ? ['HitBy', 'NotHitBy'] : family === 'contact' ? ['HitDef', 'ModifyHitDef', 'Projectile', 'ModifyProjectile', 'ReversalDef', 'ModifyReversalDef'] : family === 'queries' ? ['ClsnOverlap', 'ProjClsnOverlap'] : [];
  const kind = kinds.includes(value.kind) ? value.kind : kinds[0] || '';
  return { family, kind, attr: text(value.attr, family === 'contact' ? 'S, NA' : 'SCA, AA, AP, AT'), time: integer(value.time, 1, -2147483648, 2147483647), ownerGroup: ['Clsn1', 'Clsn2', 'Size', 'Dummy'].includes(value.ownerGroup) ? value.ownerGroup : 'Clsn1', check: ['Clsn1', 'Clsn2', 'Size', 'All', 'Dummy'].includes(value.check) ? value.check : kind.includes('Reversal') ? 'Clsn1' : 'Clsn2', require: ['None', 'Clsn1', 'Clsn2', 'Size', 'All', 'Dummy'].includes(value.require) ? value.require : 'None', player: text(value.player, 'p2, ID'), projectileListIndex: integer(value.projectileListIndex, 0, 0, 65535), playerno: text(value.playerno, ''), playerid: text(value.playerid, ''), slot: integer(value.slot, 0, 0, 7), stack: value.stack === true, advancedOpen: value.advancedOpen === true };
}
function ownDataValue(value, key) {
  if (!value || typeof value !== 'object' || utilTypes.isProxy(value)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value') ? descriptor.value : undefined;
}
function cleanAssistanceBoxLocks(value, selected) {
  const locks = ownDataValue(value, 'locks');
  if (locks === undefined) return [];
  if (!canonicalPlain(locks) || !exactObjectKeys(locks, ['boxes', 'frames']) || !Array.isArray(locks.frames) || !Array.isArray(locks.boxes) || locks.frames.length + locks.boxes.length > MAX_LOCKS) throw new Error(`Assistance protection locks must be exact bounded data (maximum ${MAX_LOCKS}).`);
  const seen = new Set(), boxes = [];
  for (const item of locks.boxes) {
    if (!canonicalPlain(item) || !exactObjectKeys(item, ['elementIndex', 'groupKey', 'slot']) || !Number.isSafeInteger(item.elementIndex) || item.elementIndex < 0 || item.elementIndex > MAX_SELECTED_FRAMES * 1024 || !['clsn1', 'clsn2'].includes(item.groupKey) || !Number.isSafeInteger(item.slot) || item.slot < 0 || item.slot > MAX_BOX_CAP * 16) throw new Error('Each Assistance box protection must contain exact elementIndex, groupKey, and slot data.');
    if (!selected.has(item.elementIndex)) throw new Error(`Assistance box protection frame ${item.elementIndex} is outside the explicit target selection.`);
    const identity = `${item.elementIndex}|${item.groupKey}|${item.slot}`;
    if (!seen.has(identity)) { seen.add(identity); boxes.push({ elementIndex: item.elementIndex, groupKey: item.groupKey, slot: item.slot }); }
  }
  boxes.sort((a, b) => a.elementIndex - b.elementIndex || a.groupKey.localeCompare(b.groupKey) || a.slot - b.slot);
  return boxes;
}
function cleanAssistanceState(value = {}, options = {}) {
  if (options.includeBoxLocks === true && !canonicalPlain(value)) throw new Error('Assistance request state must be plain accessor-free data.');
  const index = (candidate, fallback = 0) => Number.isSafeInteger(Number(candidate)) && Number(candidate) >= 0 && Number(candidate) <= MAX_SELECTED_FRAMES * 1024 ? Number(candidate) : fallback;
  const cap = candidate => Number.isSafeInteger(Number(candidate)) && Number(candidate) >= 0 && Number(candidate) <= MAX_BOX_CAP ? Number(candidate) : Math.min(4, MAX_BOX_CAP);
  const targets = [...new Set((Array.isArray(value.targetElementIndices) ? value.targetElementIndices : []).map(item => index(item, -1)).filter(item => item >= 0))].sort((a, b) => a - b).slice(0, MAX_SELECTED_FRAMES);
  const selected = new Set(targets), lockValue = ownDataValue(value, 'locks'), frameValues = canonicalPlain(lockValue) && Array.isArray(ownDataValue(lockValue, 'frames')) ? ownDataValue(lockValue, 'frames') : [], frames = [...new Set(frameValues.map(item => index(item, -1)).filter(item => selected.has(item)))].sort((a, b) => a - b);
  const boxes = options.includeBoxLocks === true ? cleanAssistanceBoxLocks(value, selected) : [];
  if (frames.length + boxes.length > MAX_LOCKS) throw new Error(`Assistance protection locks exceed the ${MAX_LOCKS}-lock bound.`);
  return { referenceElementIndex: index(value.referenceElementIndex), targetElementIndices: targets, groups: { clsn1: { enabled: value.groups?.clsn1?.enabled !== false, cap: cap(value.groups?.clsn1?.cap) }, clsn2: { enabled: value.groups?.clsn2?.enabled !== false, cap: cap(value.groups?.clsn2?.cap) } }, locks: { frames, boxes }, targetPosition: index(value.targetPosition) };
}
function canonicalPlain(value, stack = new WeakSet()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object' || utilTypes.isProxy(value) || stack.has(value)) return false;
  stack.add(value); const keys = Object.keys(value), own = Reflect.ownKeys(value), prototype = Object.getPrototypeOf(value);
  const descriptor = key => { const item = Object.getOwnPropertyDescriptor(value, key); return Boolean(item && Object.prototype.hasOwnProperty.call(item, 'value') && canonicalPlain(item.value, stack)); };
  const valid = Array.isArray(value) ? own.length === keys.length + 1 && own.includes('length') && keys.length === value.length && keys.every((key, index) => Number(key) === index && descriptor(key)) : (prototype === Object.prototype || prototype === null) && own.length === keys.length && keys.every(key => !['__proto__', 'prototype', 'constructor'].includes(key) && descriptor(key));
  stack.delete(value); return valid;
}
function exactObjectKeys(value, keys) { return value && Object.keys(value).sort().join(',') === keys.slice().sort().join(','); }
function normalizeAssistanceReviewEnvelope(value) {
  if (!canonicalPlain(value) || !exactObjectKeys(value, ['acceptance', 'action', 'proposalHash', 'request', 'type']) || value.type !== 'reviewCollisionAssistanceAcceptance') throw new Error('Assistance review message is noncanonical or contains unsupported fields.');
  if (!Number.isSafeInteger(value.request) || value.request < 0 || !Number.isSafeInteger(value.action) || !/^[A-F0-9]{64}$/.test(value.proposalHash)) throw new Error('Assistance review correlation, Action, or proposal hash is invalid.');
  const acceptance = value.acceptance;
  if (!exactObjectKeys(acceptance, ['proposalHash', 'targets']) || acceptance.proposalHash !== value.proposalHash || !Array.isArray(acceptance.targets) || acceptance.targets.length > 128) throw new Error('Assistance acceptance must exactly match the bounded proposal hash and target schema.');
  let previousElement = -1, acceptedBoxes = 0; const targets = [];
  for (const target of acceptance.targets) {
    if (!exactObjectKeys(target, ['clsn1', 'clsn2', 'elementIndex']) || !Number.isSafeInteger(target.elementIndex) || target.elementIndex <= previousElement) throw new Error('Assistance acceptance targets must be sorted, duplicate-free exact identities.');
    previousElement = target.elementIndex; const copy = { elementIndex: target.elementIndex };
    for (const groupKey of ['clsn1', 'clsn2']) {
      const group = target[groupKey];
      if (!exactObjectKeys(group, ['boxes', 'mode']) || !['none', 'selected-boxes', 'whole-group'].includes(group.mode) || !Array.isArray(group.boxes) || group.boxes.length > MAX_BOX_CAP) throw new Error(`Assistance ${groupKey} selection is invalid or over cap.`);
      let previousSlot = -1; const boxes = [];
      for (const box of group.boxes) {
        if (!exactObjectKeys(box, ['rect', 'slot']) || !Number.isSafeInteger(box.slot) || box.slot <= previousSlot || !Array.isArray(box.rect) || box.rect.length !== 4 || !box.rect.every(Number.isSafeInteger)) throw new Error(`Assistance ${groupKey} boxes must be sorted exact slots with four safe integers.`);
        previousSlot = box.slot; boxes.push({ slot: box.slot, rect: box.rect.slice() }); acceptedBoxes += 1;
        if (acceptedBoxes > 16384) throw new Error('Assistance acceptance exceeds the accepted-box cap.');
      }
      copy[groupKey] = { mode: group.mode, boxes };
    }
    targets.push(copy);
  }
  const normalized = { type: value.type, request: value.request, action: value.action, proposalHash: value.proposalHash, acceptance: { proposalHash: acceptance.proposalHash, targets } };
  if (Buffer.byteLength(JSON.stringify(normalized), 'utf8') > MAX_ASSISTANCE_ACCEPTANCE_ENVELOPE_BYTES) throw new Error(`Assistance acceptance exceeds ${MAX_ASSISTANCE_ACCEPTANCE_ENVELOPE_BYTES} bytes.`);
  return deepFreeze(normalized);
}
function publicAssistanceAcceptanceReview(plan) {
  const text = (value, maximum = 512) => String(value || '').slice(0, maximum), rect = value => Array.isArray(value) ? value.slice(0, 4).map(Number) : [];
  const countKeys = ['targets', 'acceptedBoxes', 'changedBoxes', 'retainedBoxes', 'changedGroups', 'materializedGroups', 'defaultWrites', 'omittedByCap', 'estimatedRebuildBytes'];
  const counts = Object.fromEntries(countKeys.map(key => [key, Number.isSafeInteger(plan.counts?.[key]) && plan.counts[key] >= 0 ? plan.counts[key] : 0]));
  let omittedSlots = 0;
  const review = {
    status: text(plan.status, 32), ready: plan.ready === true, reason: text(plan.reason, 1024), proposalHash: text(plan.proposalHash, 64), acceptanceHash: text(plan.acceptanceHash, 64), resultingFingerprint: text(plan.resultingFingerprint, 64), counts,
    targets: (plan.targets || []).slice(0, 128).map(target => ({ elementIndex: Number(target.elementIndex), groups: Object.fromEntries(['clsn1', 'clsn2'].map(groupKey => { const group = target.groups?.[groupKey] || {}, sourceSlots = group.slots || [], slots = sourceSlots.slice(0, 2).map(slot => ({ slot: Number(slot.slot), rect: rect(slot.rect), proposalRect: rect(slot.proposalRect), adjusted: slot.adjusted === true, changed: slot.changed === true, provenance: { kind: text(slot.provenance?.kind, 64) } })); omittedSlots += Math.max(0, sourceSlots.length - slots.length); return [groupKey, { mode: text(group.mode, 32), ownership: text(group.ownership, 64), decision: text(group.decision, 64), omittedByCap: Number(group.omittedByCap) || 0, slots, slotsOmitted: Math.max(0, sourceSlots.length - slots.length) }]; })) })),
    ownershipDecisions: (plan.ownershipDecisions || []).slice(0, 64).map(item => ({ kind: text(item.kind, 64), groupKey: text(item.groupKey, 16), elementIndex: Number.isSafeInteger(item.elementIndex) ? item.elementIndex : null, ownerElementIndex: Number.isSafeInteger(item.ownerElementIndex) ? item.ownerElementIndex : null, ownerLine: Number.isSafeInteger(item.ownerLine) ? item.ownerLine : null, sharedOwnerLine: Number.isSafeInteger(item.sharedOwnerLine) ? item.sharedOwnerLine : null, tiedElementIndices: (item.tiedElementIndices || []).slice(0, 16).map(Number), tiedElementIndicesOmitted: Math.max(0, (item.tiedElementIndices || []).length - 16) })),
    reviewHunks: (plan.reviewHunks || []).slice(0, 8).map(item => ({ elementIndex: Number(item.elementIndex), groupKey: text(item.groupKey, 16), slot: Number(item.slot), operation: text(item.operation, 32), ownership: text(item.ownership, 64), before: text(item.before, 8192), replacement: text(item.replacement, 8192), beforeOmitted: Number(item.beforeOmitted) || 0, replacementOmitted: Number(item.replacementOmitted) || 0 })), reviewOmitted: Number(plan.reviewOmitted) || 0,
    conflicts: (plan.conflicts || []).slice(0, 64).map(item => ({ kind: text(item.kind, 64), elementIndex: Number.isSafeInteger(item.elementIndex) ? item.elementIndex : null, groupKey: text(item.groupKey, 16), message: text(item.message, 1024) })), limitations: (plan.limitations || []).slice(0, 64).map(item => text(item, 1024)), publicOmissions: { targets: Math.max(0, (plan.targets || []).length - 128), slots: omittedSlots, ownershipDecisions: Math.max(0, (plan.ownershipDecisions || []).length - 64), reviewHunks: Math.max(0, (plan.reviewHunks || []).length - 8), conflicts: Math.max(0, (plan.conflicts || []).length - 64), limitations: Math.max(0, (plan.limitations || []).length - 64) }, effects: { filesystem: false, editor: false, clipboard: false, command: false, route: false, network: false, mutationAuthority: false, simulation: false }
  };
  const trim = (key) => { if (!review[key].length) return false; review[key].pop(); review.publicOmissions[key] += 1; return true; };
  while (Buffer.byteLength(JSON.stringify(review), 'utf8') > MAX_PUBLIC_ASSISTANCE_REVIEW_BYTES) {
    if (trim('reviewHunks') || trim('ownershipDecisions') || trim('conflicts') || trim('limitations') || trim('targets')) continue;
    throw new Error(`Bounded Assistance review exceeds ${MAX_PUBLIC_ASSISTANCE_REVIEW_BYTES} bytes.`);
  }
  return deepFreeze(review);
}

const { authoredActionLabels } = require('./air_authored_action_labels');

function buildModel(airPath, text, sffPath = '', references = null, initial = {}) {
  const initialView = ['actions', 'sprites', 'layers', 'collisions', 'references', 'pushboxes', 'inspector'].includes(initial.view) ? initial.view : 'actions';
  const authoredLabels = authoredActionLabels(text), fingerprint = sourceFingerprint(text), continuation = initial.alignmentContinuation;
  const descriptor = item => ({ action: Number(item?.action), actionOccurrence: Number(item?.actionOccurrence), elementIndex: Number(item?.elementIndex) });
  const initialAlignment = continuation && continuation.sourceFingerprint === fingerprint && Array.isArray(continuation.alignment) && continuation.alignment.length <= 32 && Array.isArray(continuation.states) && continuation.states.length <= 64
    ? { sourceFingerprint: fingerprint, alignment: continuation.alignment.map(descriptor), onion: { before: Math.max(0, Math.min(4, Number(continuation.onion?.before) || 0)), after: Math.max(0, Math.min(4, Number(continuation.onion?.after) || 0)) }, states: continuation.states.map(item => ({ key: String(item?.key || ''), visible: item?.visible === true, selected: item?.selected === true })), primaryKey: typeof continuation.primaryKey === 'string' ? continuation.primaryKey : null }
    : null;
  return { airPath, sffPath, ...connectedAirState(initial), constantsPath: initial.constantsPath ? path.resolve(initial.constantsPath) : '', ownerDef: initial.ownerDef ? path.resolve(initial.ownerDef) : '', ownerLabel: initial.ownerDef ? path.basename(initial.ownerDef) : '', ...(initial.uiOwner ? { uiOwner: path.resolve(initial.uiOwner), uiOwnerHash: initial.uiOwnerHash || '', uiOwnerLabel: path.basename(initial.uiOwner) } : {}), sourceFingerprint: fingerprint, references: references || { available: false, reason: 'References have not been indexed.', items: [], occurrences: [], issues: [] }, characterCollisionContext: initial.characterCollisionContext || { available: false, status: 'unavailable', reason: 'Character collision context has not been indexed.', cards: [], omissions: { constants: 0, def: 0 }, localOmitted: 0 }, initialAction: Number.isInteger(initial.action) ? initial.action : null, initialElementIndex: Number.isSafeInteger(initial.elementIndex) && initial.elementIndex >= 0 ? initial.elementIndex : 0, initialCollisionGroup: initial.collisionGroup === 'clsn2' ? 'clsn2' : 'clsn1', initialCollisionRecord: Number.isSafeInteger(initial.collisionRecord) && initial.collisionRecord >= 0 ? initial.collisionRecord : 0, initialCollisionSlot: Number.isSafeInteger(initial.collisionSlot) && initial.collisionSlot >= 0 ? initial.collisionSlot : 0, initialCollisionMode: ['inspect', 'transform', 'properties', 'assistance'].includes(initial.collisionMode) ? initial.collisionMode : 'inspect', initialTransform: cleanTransformState(initial.transformState), initialProperty: cleanPropertyState(initial.propertyState), initialAssistance: cleanAssistanceState(initial.assistanceState), initialAlignment, initialOccurrence: typeof initial.occurrenceId === 'string' ? initial.occurrenceId : '', initialReferenceScope: initial.referenceScope === 'all' ? 'all' : 'selected', initialReferenceView: initial.referenceView === 'collision' ? initial.referenceView : 'animations', initialView, forceInitialView: ['actions', 'sprites', 'layers', 'collisions', 'references', 'pushboxes', 'inspector'].includes(initial.view), actions: parseAir(text).map((action, sourceOrder) => { const known = systemName(action.number), authoredName = authoredLabels.get(action.line) || '', namedBuckets = [...new Set([authoredName, known.name].filter(Boolean))]; return { number: action.number, line: action.line, sourceOrder, category: animationCategory(action.number), ...known, name: authoredName || known.name, authoredName, systemName: known.name || '', namedBuckets, frames: action.frames.map((frame) => ({ group: frame.group, index: frame.index, time: Number.isFinite(Number(frame.rawTime)) ? Number(frame.rawTime) : Number.isFinite(Number(frame.time)) ? Number(frame.time) : 1 })) }; }) };
}

function contextHash(text) { return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex').toUpperCase(); }
function currentSourceSnapshot(filename, workspace = vscode.workspace, fileSystem = fs) {
  const resolved = path.normalize(path.resolve(filename)), document = workspace.textDocuments?.find(item => !item.isClosed && fileKey(item.fileName) === fileKey(resolved)); let text;
  if (document) { text = document.getText(); if (Buffer.byteLength(text, 'utf8') > MAX_CHARACTER_CONTEXT_SOURCE_BYTES) throw new Error(`${path.basename(resolved)} exceeds the ${MAX_CHARACTER_CONTEXT_SOURCE_BYTES}-byte character-context source cap.`); }
  else { const before = fileSystem.statSync(resolved); if (!before.isFile()) throw new Error(`${path.basename(resolved)} is not a regular source file.`); if (before.size > MAX_CHARACTER_CONTEXT_SOURCE_BYTES) throw new Error(`${path.basename(resolved)} exceeds the ${MAX_CHARACTER_CONTEXT_SOURCE_BYTES}-byte character-context source cap.`); text = fileSystem.readFileSync(resolved, 'utf8'); const after = fileSystem.statSync(resolved); if (!after.isFile() || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) throw new Error(`${path.basename(resolved)} changed while its bounded source snapshot was read.`); if (Buffer.byteLength(text, 'utf8') > MAX_CHARACTER_CONTEXT_SOURCE_BYTES) throw new Error(`${path.basename(resolved)} exceeds the ${MAX_CHARACTER_CONTEXT_SOURCE_BYTES}-byte character-context source cap.`); }
  return deepFreeze({ filename: resolved, text, sourceHash: contextHash(text), version: Number.isSafeInteger(document?.version) ? document.version : null, open: Boolean(document), dirty: Boolean(document?.isDirty) });
}
function visibleDefLine(line) {
  let quote = ''; for (let index = 0; index < line.length; index += 1) { const character = line[index]; if (quote) { if (character === quote && line[index - 1] !== '\\') quote = ''; } else if (character === '"' || character === "'") quote = character; else if (character === ';') return line.slice(0, index); } return line;
}
function exactAssignedConstants(defPath, defText) {
  let section = ''; const assignments = [];
  for (const raw of String(defText).split(/\r?\n/)) { const visible = visibleDefLine(raw), header = /^\s*\[\s*([^\]]+)\s*\]\s*$/.exec(visible); if (header) { section = header[1].trim().toLowerCase(); continue; } const match = /^\s*cns\s*=\s*(.*?)\s*$/i.exec(visible); if (match && section === 'files') assignments.push(match[1]); }
  if (assignments.length !== 1) return '';
  let literal = assignments[0].trim(); if ((literal[0] === '"' || literal[0] === "'") && literal[literal.length - 1] === literal[0]) literal = literal.slice(1, -1); else if (!literal || /["']/.test(literal)) return '';
  return path.normalize(path.resolve(path.dirname(defPath), literal));
}
function unavailableCharacterContext(reason, generation = 0) { return { projection: deepFreeze({ available: false, status: 'unavailable', reason, cards: [], omissions: { constants: 0, def: 0 }, localOmitted: 0, generation }), authorities: new Map(), generation }; }
function routeCharacterContextProjection(model, generation) {
  const authorities = new Map(), projected = JSON.parse(JSON.stringify(model)), cards = projected.cards.slice(0, MAX_PUBLIC_CHARACTER_CONTEXT_CARDS), localOmitted = Math.max(0, projected.cards.length - cards.length), sourceDescriptor = occurrence => model.sources?.[occurrence.source];
  const issue = occurrence => {
    if (model.constantsBinding?.status !== 'exact' || !occurrence || occurrence.status !== 'exact') return;
    const source = sourceDescriptor(occurrence); if (!source || fileKey(source.filename) !== fileKey(occurrence.filename)) return;
    const token = crypto.randomBytes(24).toString('hex'), sealedSources = ['constants', 'def'].map(kind => ({ kind, filename: model.sources[kind].filename, sourceHash: model.sources[kind].sourceHash, sourceVersion: model.sources[kind].sourceVersion, sourceOpen: model.sources[kind].sourceOpen, sourceDirty: model.sources[kind].sourceDirty })); occurrence.route = token; authorities.set(token, deepFreeze({ schema: 'ikemaker.air-character-context-route', generation, contextHash: model.contextHash, target: { channel: model.target.channel, buildId: model.target.buildId, capabilityFingerprint: model.target.capabilityFingerprint, capabilityStatus: model.target.capabilityStatus, matched: model.target.matched, known: model.target.known }, sources: sealedSources, sourcePath: source.filename, occurrenceId: occurrence.id, occurrenceKey: occurrence.key, start: occurrence.start, end: occurrence.end, bindingAssignedLiteral: model.constantsBinding.assignedLiteral, bindingResolvedFilename: model.constantsBinding.resolvedFilename, bindingOccurrenceId: model.constantsBinding.occurrence?.id || '' }));
  };
  for (const card of cards) { for (const occurrence of card.occurrences || []) issue(occurrence); for (const contributor of card.legacyContributors || []) issue(contributor.occurrence); }
  if (projected.constantsBinding?.status === 'exact') issue(projected.constantsBinding.occurrence);
  return { projection: deepFreeze({ ...projected, available: true, cards, localOmitted, generation }), authorities, generation };
}
function buildCharacterCollisionContext(airPath, generation, ownerDef = '', services = {}) {
  const workspace = services.workspace || vscode.workspace, infer = services.inferCharacterFiles || inferCharacterFiles, runtimeFor = services.collisionRuntimeOptions || collisionRuntimeOptions, create = services.createAirCollisionCharacterContext || createAirCollisionCharacterContext;
  try {
    const inferred = ownerDef === null ? {} : infer(airPath) || {}, defPath = ownerDef ? path.normalize(path.resolve(ownerDef)) : inferred.defPath ? path.normalize(path.resolve(inferred.defPath)) : '';
    if (!defPath) return unavailableCharacterContext('Open this AIR through one exact character DEF to inspect character collision context.', generation);
    const def = currentSourceSnapshot(defPath, workspace, services.fs || fs), assigned = exactAssignedConstants(defPath, def.text), fallback = inferred.defPath && fileKey(inferred.defPath) === fileKey(defPath) && inferred.constantsPath ? path.normalize(path.resolve(inferred.constantsPath)) : '';
    if (!assigned && !fallback) return unavailableCharacterContext('The owning DEF has no uniquely resolvable [Files] cns assignment.', generation);
    const constants = currentSourceSnapshot(assigned || fallback, workspace, services.fs || fs), runtime = runtimeFor(airPath) || {}, fingerprint = String(runtime.capabilityFingerprint || '').toUpperCase();
    if (!/^[A-F0-9]{64}$/.test(fingerprint)) return unavailableCharacterContext('The exact engine capability fingerprint is unavailable.', generation);
    const rawChannel = String(runtime.target?.channel || '').toLowerCase(), channel = rawChannel === 'stable' || rawChannel === 'nightly' ? rawChannel : 'unknown', buildId = String(runtime.targetBuildId || runtime.target?.buildId || runtime.target?.version || '').slice(0, 128), status = channel !== 'unknown' && buildId ? 'supported' : 'unknown', target = deepFreeze({ channel, buildId, capabilityFingerprint: fingerprint }), capability = deepFreeze({ status, capabilityFingerprint: fingerprint }), model = create(deepFreeze({ constants, def, target, capability }));
    return routeCharacterContextProjection(model, generation);
  } catch (error) { return unavailableCharacterContext(`Character collision context is unavailable: ${error.message}`, generation); }
}
function characterContextOccurrence(projection, authority) {
  const occurrences = []; for (const card of projection?.cards || []) { occurrences.push(...(card.occurrences || [])); for (const contributor of card.legacyContributors || []) if (contributor.occurrence) occurrences.push(contributor.occurrence); } if (projection?.constantsBinding?.occurrence) occurrences.push(projection.constantsBinding.occurrence);
  return occurrences.find(item => item.id === authority.occurrenceId && item.key === authority.occurrenceKey && item.status === 'exact' && item.start === authority.start && item.end === authority.end && fileKey(item.filename) === fileKey(authority.sourcePath));
}
function validateCharacterContextRoute(authority, bundle, allowOpenTransition = false) {
  const projection = bundle?.projection, occurrence = characterContextOccurrence(projection, authority), exactTarget = JSON.stringify(projection?.target || null) === JSON.stringify(authority.target || null); if (!projection?.available || !occurrence || !exactTarget || projection.constantsBinding?.status !== 'exact' || projection.constantsBinding.assignedLiteral !== authority.bindingAssignedLiteral || fileKey(projection.constantsBinding.resolvedFilename) !== fileKey(authority.bindingResolvedFilename) || (projection.constantsBinding.occurrence?.id || '') !== authority.bindingOccurrenceId) return false;
  if (!Array.isArray(authority.sources) || authority.sources.length !== 2) return false;
  for (const sealed of authority.sources) { const current = projection.sources?.[sealed.kind], routed = fileKey(sealed.filename) === fileKey(authority.sourcePath); if (!current || fileKey(current.filename) !== fileKey(sealed.filename) || current.sourceHash !== sealed.sourceHash || current.sourceDirty !== sealed.sourceDirty) return false; const transition = allowOpenTransition && routed && sealed.sourceOpen === false; if (transition) { if (!current.sourceOpen || !Number.isSafeInteger(current.sourceVersion)) return false; } else if (current.sourceOpen !== sealed.sourceOpen || current.sourceVersion !== sealed.sourceVersion) return false; }
  return allowOpenTransition || projection.contextHash === authority.contextHash;
}
async function openCharacterContextRoute(record, tokenValue, services = {}) {
  const workspace = services.workspace || vscode.workspace, window = services.window || vscode.window, Range = services.Range || vscode.Range, build = services.buildCharacterCollisionContext || buildCharacterCollisionContext, token = String(tokenValue || '');
  if (!/^[0-9a-f]{48}$/.test(token) || record.consumedCharacterContextRoutes?.has(token)) throw new Error('That character-context source link is invalid or was already used. Refresh the AIR browser and try again.');
  const authority = record.characterContextAuthorities?.get(token), generation = Number(record.characterContextGeneration || 0); record.consumedCharacterContextRoutes ||= new Set(); record.consumedCharacterContextRoutes.add(token); record.characterContextAuthorities?.delete(token);
  if (!authority || authority.generation !== generation || !record.panel.active) throw new Error('The character collision context changed. Refresh before navigating.');
  const before = build(record.data.airPath, generation, record.referenceContext?.defPath || record.data.ownerDef, services); if (!validateCharacterContextRoute(authority, before, false)) throw new Error('The constants, DEF assignment, or engine capability changed. Nothing stale was selected.');
  const sealedRouted = authority.sources.find(item => fileKey(item.filename) === fileKey(authority.sourcePath)), document = await workspace.openTextDocument(authority.sourcePath), afterOpen = build(record.data.airPath, generation, record.referenceContext?.defPath || record.data.ownerDef, services), openedTransition = sealedRouted?.sourceOpen === false;
  if (!sealedRouted || fileKey(document.fileName) !== fileKey(authority.sourcePath) || document.getText && contextHash(document.getText()) !== sealedRouted.sourceHash || !validateCharacterContextRoute(authority, afterOpen, openedTransition)) throw new Error('The exact source or companion DEF/constants evidence changed while opening. Nothing stale was selected.');
  const start = document.positionAt(authority.start), end = document.positionAt(authority.end), selection = new Range(start, end), editor = await showSourceBeside(record, document, { selection }, { ...services, window }), finalBundle = build(record.data.airPath, generation, record.referenceContext?.defPath || record.data.ownerDef, services), rebound = openedTransition ? { ...authority, contextHash: afterOpen.projection.contextHash, sources: authority.sources.map(item => fileKey(item.filename) === fileKey(authority.sourcePath) ? { ...item, sourceOpen: true, sourceVersion: Object.values(afterOpen.projection.sources).find(source => fileKey(source.filename) === fileKey(authority.sourcePath)).sourceVersion } : item) } : authority;
  if (record.panel.visible === false || Number(record.characterContextGeneration || 0) !== generation || !validateCharacterContextRoute(rebound, finalBundle, false) || !editor?.document || fileKey(editor.document.fileName) !== fileKey(authority.sourcePath)) throw new Error('The character collision context changed during navigation. Nothing stale was selected.');
  editor.selection = selection; if (typeof editor.revealRange === 'function') editor.revealRange(selection);
  if (services.sourceOpened) {
    const current = characterContextOccurrence(finalBundle.projection, rebound);
    services.sourceOpened(finalBundle.authorities.get(current?.route));
  }
  return editor;
}

function referenceContext(airPath, airText, generation, ownerDef = '') {
  const inferred = ownerDef === null ? null : ownerDef ? { defPath: path.resolve(ownerDef) } : inferCharacterFiles(airPath), unavailable = reason => ({ defPath: inferred?.defPath || '', defText: '', defDirty: true, airPath, airText, assignedSources: [], sources: [], inventoryComplete: false, generation, reason });
  if (!inferred?.defPath) return unavailable('Open this AIR through an exact character DEF to inspect References.');
  try {
    const defPath = path.resolve(inferred.defPath), defDocument = vscode.workspace.textDocuments.find(item => !item.isClosed && fileKey(item.fileName) === fileKey(defPath));
    if (defDocument?.isDirty) return unavailable('Save or revert the character DEF before inspecting References.');
    const defText = defDocument ? defDocument.getText() : fs.readFileSync(defPath, 'utf8'), assigned = /^\s*(?:anim|air)\s*=\s*([^;\r\n]+)/im.exec(defText), assignedAir = assigned ? path.resolve(path.dirname(defPath), assigned[1].trim().replace(/^['"]|['"]$/g, '')) : '';
    if (!assignedAir || fileKey(assignedAir) !== fileKey(airPath)) return unavailable('The chosen character DEF no longer assigns this AIR file.');
    const assignedSources = exactStateSources(defPath, defText), sources = [];
    if (!assignedSources.length) return unavailable('The complete assigned state-source inventory is unavailable.');
    for (const filename of assignedSources) {
      const document = vscode.workspace.textDocuments.find(item => !item.isClosed && fileKey(item.fileName) === fileKey(filename));
      if (document?.isDirty) return unavailable('Save or revert every assigned state source before inspecting References.');
      if (!document && !fs.existsSync(filename)) return unavailable(`Assigned source ${path.basename(filename)} is unavailable.`);
      const sourceText = document ? document.getText() : fs.readFileSync(filename, 'utf8');
      sources.push({ available: true, dirty: false, filename: path.resolve(filename), syntax: /\.zss$/i.test(filename) ? 'zss' : 'cns', text: sourceText, sourceHash: hash(sourceText), version: Number.isSafeInteger(document?.version) ? document.version : null });
    }
    const runtime = typeof collisionRuntimeOptions === 'function' ? collisionRuntimeOptions(airPath) : {};
    return { defPath, defText, defDirty: false, airPath: path.resolve(airPath), airText: String(airText || ''), assignedSources, sources, inventoryComplete: true, generation, collisionCapabilities: { indexed: runtime.targetBuildId ? runtime.allowIndexed : undefined, stringExpressions: runtime.targetBuildId ? runtime.allowStringExpressions : undefined, dummyGroup: runtime.dummyReferenceDecision, status: runtime.allowIndexed === true ? 'supported' : runtime.targetBuildId ? 'unsupported' : 'unknown', stringExpressionStatus: runtime.allowStringExpressions === true ? 'supported' : runtime.targetBuildId ? 'unsupported' : 'unknown', dummyGroupStatus: runtime.dummyReferenceStatus || 'unknown', fingerprint: runtime.capabilityFingerprint || '' } };
  } catch (error) { return unavailable(`References are unavailable: ${error.message}`); }
}

function buildReferences(airPath, airText, generation, ownerDef = '') {
  const context = referenceContext(airPath, airText, generation, ownerDef), snapshot = buildAirActionUsageSnapshot({ ...context, token: () => crypto.randomBytes(24).toString('hex'), collisionToken: () => crypto.randomBytes(24).toString('hex') });
  return { context, snapshot };
}

async function openReferenceRoute(record, route, services = {}) {
  const workspace = services.workspace || vscode.workspace, window = services.window || vscode.window, contextBuilder = services.referenceContext || referenceContext, Range = services.Range || vscode.Range, token = String(route || '');
  if (!/^[0-9a-f]{48}$/.test(token) || record.consumedReferences.has(token)) throw new Error('That exact reference route is invalid or was already used. Refresh References and try again.');
  const authority = record.referenceAuthorities.get(token), capturedGeneration = Number(record.referenceContext?.generation); record.consumedReferences.add(token); record.referenceAuthorities.delete(token);
  if (!authority || authority.generation !== capturedGeneration || !record.panel.active) throw new Error('The AIR action or authored source changed. Refresh References before navigating.');
  const document = await workspace.openTextDocument(authority.sourcePath);
  const currentAirDocument = workspace.textDocuments.find(item => !item.isClosed && fileKey(item.fileName) === fileKey(record.data.airPath)), currentAirText = currentAirDocument ? currentAirDocument.getText() : fs.readFileSync(record.data.airPath, 'utf8'), currentGeneration = Number(record.referenceContext?.generation);
  if (currentGeneration !== capturedGeneration) throw new Error('The References snapshot changed while opening. Nothing stale was selected.');
  const collisionSchemas = new Set(['ikemaker.collision-source-route', 'ikemaker.collision-query-source-route']), context = contextBuilder(record.data.airPath, currentAirText, currentGeneration, record.referenceContext?.defPath), validated = collisionSchemas.has(authority.schema) ? validateCollisionSourceAuthority(authority, context) : validateAirActionUsageAuthority(authority, context);
  if (!validated || document.getText() !== context.sources.find(item => fileKey(item.filename) === fileKey(document.fileName))?.text) throw new Error('The authored source changed while opening. Nothing stale was selected.');
  const collisionRoute = collisionSchemas.has(authority.schema), sourceStart = authority.schema === 'ikemaker.collision-query-source-route' ? validated.callStart : validated.controllerStart, sourceEnd = authority.schema === 'ikemaker.collision-query-source-route' ? validated.callEnd : validated.controllerEnd, line = Math.max(0, Number.isSafeInteger(validated.line) ? validated.line : document.positionAt ? document.positionAt(sourceStart).line : 0), selection = collisionRoute && document.positionAt ? new Range(document.positionAt(sourceStart), document.positionAt(sourceEnd)) : new Range(line, 0, line, 0), editor = await showSourceBeside(record, document, { selection }, { ...services, window });
  const afterGeneration = Number(record.referenceContext?.generation), afterAirDocument = workspace.textDocuments.find(item => !item.isClosed && fileKey(item.fileName) === fileKey(record.data.airPath)), afterAirText = afterAirDocument ? afterAirDocument.getText() : fs.readFileSync(record.data.airPath, 'utf8');
  const finalContext = contextBuilder(record.data.airPath, afterAirText, afterGeneration, record.referenceContext?.defPath), finalValidated = collisionRoute ? validateCollisionSourceAuthority(authority, finalContext) : validateAirActionUsageAuthority(authority, finalContext), finalSource = finalContext.sources?.find(item => fileKey(item.filename) === fileKey(validated.sourcePath));
  if (afterGeneration !== capturedGeneration || afterAirText !== currentAirText || !finalValidated || !editor?.document || fileKey(editor.document.fileName) !== fileKey(validated.sourcePath) || editor.document.getText() !== finalSource?.text) throw new Error('The source, capability, or AIR snapshot changed during navigation. Nothing stale was selected.');
  if (collisionRoute) { editor.selection = selection; if (typeof editor.revealRange === 'function') editor.revealRange(selection); }
  services.sourceOpened?.(finalValidated);
  return editor;
}

async function currentAirDocument(record, workspace = vscode.workspace) {
  if (record.airSourceAvailable === false) throw new Error('This AIR source was removed or renamed. Reopen a valid AIR path before inspecting collisions.');
  const existing = workspace.textDocuments.find(item => !item.isClosed && fileKey(item.fileName) === fileKey(record.data.airPath));
  return existing || workspace.openTextDocument(record.data.airPath);
}

function unavailableHitRegionSelection(reason) {
  return deepFreeze({ available: false, reason: String(reason || 'Selected-box hit-region evidence is unavailable.'), evidence: null });
}

function buildSelectedBoxHitRegionSelection(record, inspection, request = {}, document, services = {}) {
  const groupKey = request.groupKey === 'clsn2' ? 'clsn2' : 'clsn1', slot = Number.isSafeInteger(Number(request.slot)) && Number(request.slot) >= 0 ? Number(request.slot) : 0;
  if (!inspection?.available) return unavailableHitRegionSelection(inspection?.reason || 'Choose an available AIR Action frame.');
  const group = inspection.groups?.[groupKey], candidate = group?.projection?.candidates?.find(item => item.authoritative === true && item.status === 'parsed'), selectedSlot = candidate?.slots?.find(item => item.slot === slot);
  if (!candidate) return unavailableHitRegionSelection(group?.projection?.reason || 'The effective collision-slot allocation is not authoritative for this engine target.');
  if (!selectedSlot?.filled) return unavailableHitRegionSelection(`Effective ${groupKey === 'clsn1' ? 'Clsn1' : 'Clsn2'} slot ${slot} is not filled on this frame.`);
  const context = services.hitRegionContext || record.referenceContext || {}, generation = Number(record.collisionGeneration || 0), authorities = new Map(), issueRoutes = request.issueRoutes !== false;
  const selectedBox = { airPath: record.data.airPath, airHash: hash(document.getText()), action: inspection.selection.requestedAction, actionOccurrence: inspection.selection.actionOccurrence, elementIndex: inspection.selection.elementIndex, groupKey, effectiveSlot: selectedSlot.slot, authoredLabel: selectedSlot.authoredLabel, ownership: group.ownership };
  const routeFor = issueRoutes ? item => {
    const route = crypto.randomBytes(24).toString('hex');
    authorities.set(route, deepFreeze({ schema: 'ikemaker.selected-box-hit-region-source-route', version: 1, generation, evidenceId: item.id, selectedBox: item.selected, source: item.source }));
    return route;
  } : undefined;
  const runtime = inspection.runtimeAdditions || {}, evidence = (services.buildSelectedBoxHitRegionEvidence || buildSelectedBoxHitRegionEvidence)({ inventoryComplete: context.inventoryComplete === true, assignedSources: context.assignedSources || [], sources: context.sources || [], selectedBox, availableSlots: { authoritative: true, profile: candidate.profile, filledSlots: candidate.slots.filter(item => item.filled).map(item => item.slot) }, runtimeContext: { saved: runtime.counts?.saved || 0, recovery: runtime.counts?.recovery || 0, override: runtime.counts?.override || 0, transform: runtime.counts?.transform || 0, omitted: runtime.omitted?.total || 0 }, actionStateLinks: context.actionStateLinks || [], routeFor });
  return { available: evidence.complete === true, reason: evidence.complete ? evidence.reason : evidence.reason || 'Selected-box hit-region evidence is unavailable.', evidence, authorities };
}

function validateHitRegionSourceAuthority(authority, selection) {
  if (!authority || authority.schema !== 'ikemaker.selected-box-hit-region-source-route' || !selection?.evidence) return null;
  const row = selection.evidence.evidence?.find(item => item.id === authority.evidenceId);
  if (!row?.source || JSON.stringify(selection.evidence.selectedBox) !== JSON.stringify(authority.selectedBox)) return null;
  const expected = authority.source;
  if (fileKey(row.source.filename) !== fileKey(expected.filename) || row.source.sourceHash !== expected.sourceHash || row.source.start !== expected.start || row.source.end !== expected.end || row.source.line !== expected.line) return null;
  return row;
}

function currentAirSourceSnapshot(record, services = {}) {
  if (record.airSourceAvailable === false) throw new Error('This AIR source was removed or renamed. Reopen a valid AIR path before using collision Assistance.');
  const workspace = services.workspace || vscode.workspace, fileSystem = services.fileSystem || fs, filename = path.normalize(path.resolve(record.data.airPath));
  const document = workspace.textDocuments?.find(item => !item.isClosed && fileKey(item.fileName) === fileKey(filename)) || null;
  let text, before = null, after = null;
  if (document) text = document.getText();
  else {
    before = fileSystem.statSync(filename);
    if (!before.isFile()) throw new Error('The AIR Assistance source is not a regular file.');
    if (before.size > MAX_ASSISTANCE_SOURCE_BYTES) throw new Error(`The AIR Assistance source exceeds ${MAX_ASSISTANCE_SOURCE_BYTES} bytes.`);
    text = fileSystem.readFileSync(filename, 'utf8');
    after = fileSystem.statSync(filename);
    if (!after.isFile() || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) throw new Error('The AIR Assistance source changed while its bounded snapshot was read.');
  }
  if (typeof text !== 'string' || text.length > MAX_ASSISTANCE_SOURCE_BYTES || Buffer.byteLength(text, 'utf8') > MAX_ASSISTANCE_SOURCE_BYTES) throw new Error(`The AIR Assistance source exceeds ${MAX_ASSISTANCE_SOURCE_BYTES} bytes.`);
  const snapshot = deepFreeze({ filename, text, sourceFingerprint: sourceFingerprint(text), sourceLength: text.length, version: Number.isSafeInteger(document?.version) && document.version >= 0 ? document.version : null, open: Boolean(document), dirty: Boolean(document?.isDirty), disk: document ? null : { size: before.size, mtimeMs: before.mtimeMs, ctimeMs: before.ctimeMs } });
  return { snapshot, document };
}

async function buildCollisionInspection(record, request = {}, services = {}) {
  const workspace = services.workspace || vscode.workspace, document = await currentAirDocument(record, workspace);
  if (typeof request.isCurrent === 'function' && !request.isCurrent()) return { stale: true };
  const runtimeOptions = (services.collisionRuntimeOptions || collisionRuntimeOptions)(record.data.airPath) || {};
  const action = Number(request.action), elementIndex = Number(request.elementIndex ?? 0), groupKey = request.groupKey === 'clsn2' ? 'clsn2' : 'clsn1', slot = Number.isSafeInteger(Number(request.slot)) && Number(request.slot) >= 0 ? Number(request.slot) : 0, advance = request.advance !== false, issueRoutes = request.issueRoutes !== false;
  if (!Number.isSafeInteger(action) || !Number.isSafeInteger(elementIndex) || elementIndex < 0) throw new Error('Choose an exact AIR Action and element before inspecting collisions.');
  if (advance) { record.collisionGeneration = Number(record.collisionGeneration || 0) + 1; record.collisionAuthorities = new Map(); record.consumedCollisionRoutes = new Set(); record.hitRegionAuthorities = new Map(); record.consumedHitRegionRoutes = new Set(); }
  const generation = Number(record.collisionGeneration || 0), inspection = (services.createAirCollisionInspection || createAirCollisionInspection)({
    text: document.getText(), action, actionOccurrence: 0, elementIndex, target: runtimeOptions.target || null,
    allocationDecision: runtimeOptions.allocationDecision || null, capabilityFingerprint: String(runtimeOptions.capabilityFingerprint || '').toUpperCase(),
    savedRuntimePlans: (services.readRuntimePlan || readRuntimePlan)(record.data.airPath).entries,
    recoveryRuntimePlans: (services.collisionRuntimeDraftEntries || collisionRuntimeDraftEntries)(record.data.airPath)
  });
  const editImpact = (services.createAirCollisionEditImpact || createAirCollisionEditImpact)({ text: document.getText(), inspection, capabilityFingerprint: inspection.capabilityFingerprint, action, actionOccurrence: 0, elementIndex, groupKey, slot, intent: { kind: 'inspect' } });
  if (typeof request.isCurrent === 'function' && !request.isCurrent()) return { stale: true, inspection, editImpact, routes: [] };
  const sourceRoutes = issueRoutes ? (services.buildAirCollisionSourceRoutes || buildAirCollisionSourceRoutes)({ inspection, airPath: record.data.airPath, airVersion: document.version, generation, sourceFingerprint: inspection.sourceFingerprint, capabilityFingerprint: inspection.capabilityFingerprint }) : { publicRoutes: [], authorities: null };
  const hitRegionSelection = buildSelectedBoxHitRegionSelection(record, inspection, { groupKey, slot, issueRoutes }, document, services);
  if (typeof request.isCurrent === 'function' && !request.isCurrent()) return { stale: true, inspection, editImpact, routes: [] };
  if (issueRoutes) { record.collisionContext = { generation, action, elementIndex, airVersion: document.version, sourceFingerprint: inspection.sourceFingerprint, capabilityFingerprint: inspection.capabilityFingerprint, inspectionHash: inspection.inspectionHash }; record.collisionAuthorities = sourceRoutes.authorities; record.consumedCollisionRoutes ||= new Set(); record.hitRegionAuthorities = hitRegionSelection.authorities || new Map(); record.consumedHitRegionRoutes ||= new Set(); }
  const transformAvailable = runtimeOptions.allowIndexed === true && inspection.target?.allocation?.id === 'indexed-label' && inspection.target?.allocation?.authoritative === true;
  return { inspection, editImpact, routes: sourceRoutes.publicRoutes, hitRegionSelection: { available: hitRegionSelection.available, reason: hitRegionSelection.reason, evidence: hitRegionSelection.evidence }, transformAvailability: { available: transformAvailable, reason: transformAvailable ? 'Exact indexed TransformClsn preview is available.' : 'Transform preview requires an exact supporting indexed target and one authoritative indexed AIR projection.' } };
}

function queueCollisionInspection(record, message, post, services = {}) {
  if (record.airSourceAvailable === false) return Promise.reject(new Error('This AIR source was removed or renamed. Reopen a valid AIR path before inspecting collisions.'));
  revokeCollisionDestinationApply(record);
  const request = Number(message.request), epoch = Number(record.collisionEpoch || 0) + 1; record.collisionEpoch = epoch; record.latestCollisionRequest = request;
  record.collisionQueue = (record.collisionQueue || Promise.resolve()).catch(() => undefined).then(async () => {
    // The renderer can be visible before VS Code reports it active after a focus or window move.
    // Only this read-only projection uses visibility. Opening its routes still requires an active panel.
    const current = () => record.collisionEpoch === epoch && record.panel.visible !== false &&
      record.airSourceAvailable !== false && (services.isCurrent?.() ?? true);
    if (!current()) return false;
    const result = await buildCollisionInspection(record, { action: Number(message.action), elementIndex: Number(message.elementIndex), groupKey: message.groupKey, slot: Number(message.slot), advance: true, isCurrent: current }, services);
    if (!current() || result.stale) return false;
    await post({ type: 'collisionInspection', request, ...result }); return true;
  });
  return record.collisionQueue;
}

function requestVisibleCollisionInspection(record, message, post, isCurrent) {
  const job = { waiting: false, running: false, async resume() {
    const current = () => record.latestInspectionJob === job && isCurrent();
    if (job.running || !current()) return;
    job.waiting = record.panel.visible === false;
    if (job.waiting) return;
    job.running = true;
    try {
      const completed = await queueCollisionInspection(record, message, post, { isCurrent: current });
      if (completed || !current()) return;
      job.waiting = record.panel.visible === false;
      if (!job.waiting) await post({ type: 'collisionInspection', request: Number(message.request), stale: true });
    } catch (error) {
      if (current()) await post({ type: 'collisionInspection', request: Number(message.request), stale: true, reason: error.message });
    } finally {
      job.running = false;
      if (record.latestInspectionJob === job && !job.waiting) record.latestInspectionJob = null;
    }
  } };
  record.latestInspectionJob = job;
  return job.resume();
}
async function buildCollisionAssistance(record, request = {}, services = {}) {
  const { snapshot } = currentAirSourceSnapshot(record, services), runtimeOptions = (services.collisionRuntimeOptions || collisionRuntimeOptions)(record.data.airPath) || {}, state = cleanAssistanceState(request.assistanceState, { includeBoxLocks: true });
  const action = Number(request.action);
  if (!Number.isSafeInteger(action) || !state.targetElementIndices.length) throw new Error(`Choose an exact AIR Action and between 1 and ${MAX_SELECTED_FRAMES} target frames.`);
  const text = snapshot.text, fingerprint = snapshot.sourceFingerprint, capabilityFingerprint = String(runtimeOptions.capabilityFingerprint || '').toUpperCase(), exactInput = { text, sourceFingerprint: fingerprint, capabilityFingerprint, target: runtimeOptions.target || null, allocationDecision: runtimeOptions.allocationDecision || null, action, actionOccurrence: 0, referenceElementIndex: state.referenceElementIndex, targetElementIndices: state.targetElementIndices, groups: state.groups, locks: state.locks }, result = (services.createAirCollisionAssistanceProposals || createAirCollisionAssistanceProposals)(exactInput);
  const inspect = services.createAirCollisionInspection || createAirCollisionInspection, originals = result.targets.map(target => { const inspection = inspect({ text, action, actionOccurrence: 0, elementIndex: target.elementIndex, target: runtimeOptions.target || null, allocationDecision: runtimeOptions.allocationDecision || null, capabilityFingerprint, savedRuntimePlans: [], recoveryRuntimePlans: [] }), profile = inspection.target?.allocation?.id; return { elementIndex: target.elementIndex, ownership: Object.fromEntries(['clsn1', 'clsn2'].map(groupKey => [groupKey, String(inspection.groups?.[groupKey]?.ownership || 'none')])), groups: Object.fromEntries(['clsn1', 'clsn2'].map(groupKey => { const candidate = (inspection.groups?.[groupKey]?.projection?.candidates || []).find(item => item.authoritative === true && item.profile === profile && item.status === 'parsed'); return [groupKey, (candidate?.slots || []).filter(item => item.filled).slice(0, MAX_BOX_CAP * 16).map(item => ({ slot: Number(item.slot), rect: item.normalizedRect.map(Number), sourceLine: Number.isSafeInteger(item.sourceLine) ? item.sourceLine : null }))]; })) }; });
  if (typeof request.isCurrent === 'function' && !request.isCurrent()) return { stale: true };
  return { stale: false, projection: deepFreeze({ ...result, originals }), sourceVersion: snapshot.version, _state: deepFreeze(state) };
}
function queueCollisionAssistance(record, message, post, services = {}) {
  if (record.airSourceAvailable === false) return Promise.reject(new Error('This AIR source was removed or renamed. Reopen a valid AIR path before generating assistance.'));
  revokeCollisionAssistanceReview(record);
  const request = Number(message.request), epoch = Number(record.assistanceEpoch || 0) + 1; record.assistanceEpoch = epoch; record.latestAssistanceRequest = request;
  record.assistanceQueue = (record.assistanceQueue || Promise.resolve()).catch(() => undefined).then(async () => {
    const current = () => record.assistanceEpoch === epoch && record.panel.active && record.airSourceAvailable !== false;
    if (!current()) return false;
    const result = await buildCollisionAssistance(record, { action: Number(message.action), assistanceState: message.assistanceState, isCurrent: current }, services);
    if (!current() || result.stale) return false;
    record.assistanceBoxLocks = result._state.locks.boxes;
    await post({ type: 'collisionAssistance', request, action: Number(message.action), projection: result.projection, sourceVersion: result.sourceVersion }); return true;
  });
  return record.assistanceQueue;
}
function buildCollisionAssistanceAcceptanceEvidence(record, envelope, services = {}) {
  const restorable = cleanAssistanceState(record.browserState?.assistanceState), state = deepFreeze({ ...restorable, locks: { frames: restorable.locks.frames, boxes: Array.isArray(record.assistanceBoxLocks) ? record.assistanceBoxLocks.map(item => ({ ...item })) : [] } }), action = Number(envelope.action);
  if (record.browserState?.primaryView !== 'collisions' || record.browserState?.collisionMode !== 'assistance' || record.browserState?.action !== action) throw new Error('Assistance review requires the exact active Collisions > Assistance Action.');
  const { snapshot, document } = currentAirSourceSnapshot(record, services), runtimeOptions = (services.collisionRuntimeOptions || collisionRuntimeOptions)(record.data.airPath) || {}, text = snapshot.text, fingerprint = snapshot.sourceFingerprint, capabilityFingerprint = String(runtimeOptions.capabilityFingerprint || '').toUpperCase();
  const exactInput = { text, sourceFingerprint: fingerprint, capabilityFingerprint, target: runtimeOptions.target || null, allocationDecision: runtimeOptions.allocationDecision || null, action, actionOccurrence: 0, referenceElementIndex: state.referenceElementIndex, targetElementIndices: state.targetElementIndices, groups: state.groups, locks: state.locks };
  const projection = (services.createAirCollisionAssistanceProposals || createAirCollisionAssistanceProposals)(exactInput);
  if (projection.proposalHash !== envelope.proposalHash || envelope.acceptance.proposalHash !== projection.proposalHash) throw new Error('Assistance proposal changed before review; generate it again.');
  const plan = (services.createAirCollisionAssistanceAcceptancePlan || createAirCollisionAssistanceAcceptancePlan)({ request: exactInput, projection, acceptance: envelope.acceptance });
  return { snapshot, document, exactInput: deepFreeze(exactInput), projection, plan };
}
async function buildCollisionAssistanceAcceptanceReview(record, envelope, services = {}) {
  const evidence = buildCollisionAssistanceAcceptanceEvidence(record, envelope, services);
  if (typeof services.isCurrent === 'function' && !services.isCurrent()) return { stale: true };
  return { stale: false, action: evidence.plan.selection.action, proposalHash: evidence.projection.proposalHash, capabilityFingerprint: evidence.plan.capabilityFingerprint, sourceVersion: evidence.snapshot.version, review: publicAssistanceAcceptanceReview(evidence.plan), _evidence: evidence };
}
function assistanceApplyBinding(record, plan, snapshot, sessionId = record.assistanceSessionId) {
  return deepFreeze({ airPath: snapshot.filename, documentVersion: snapshot.version, sourceWasOpen: snapshot.open, sourceWasDirty: snapshot.dirty, sourceFingerprint: plan.sourceFingerprint, sourceLength: snapshot.sourceLength, resultingFingerprint: plan.resultingFingerprint, planHash: plan.planHash, patchHash: assistanceSemanticHash(plan.patch), proposalHash: plan.proposalHash, acceptanceHash: plan.acceptanceHash, capabilityFingerprint: plan.capabilityFingerprint, action: plan.selection.action, actionOccurrence: plan.selection.actionOccurrence, referenceElementIndex: plan.selection.referenceElementIndex, targetElementIndices: plan.selection.targetElementIndices.slice(), allocationProfile: plan.selection.allocationProfile, sessionId, assistanceEpoch: Number(record.assistanceEpoch || 0), assistanceReviewEpoch: Number(record.assistanceReviewEpoch || 0) });
}
function queueCollisionAssistanceAcceptanceReview(record, message, post, services = {}) {
  if (record.airSourceAvailable === false) return Promise.reject(new Error('This AIR source was removed or renamed. Reopen a valid AIR path before reviewing assistance.'));
  const envelope = normalizeAssistanceReviewEnvelope(message); revokeCollisionAssistanceReview(record); const epoch = Number(record.assistanceReviewEpoch || 0); record.latestAssistanceReviewRequest = envelope.request;
  record.assistanceReviewQueue = (record.assistanceReviewQueue || Promise.resolve()).catch(() => undefined).then(async () => {
    const current = () => record.assistanceReviewEpoch === epoch && record.panel.active && record.airSourceAvailable !== false && record.browserState?.primaryView === 'collisions' && record.browserState?.collisionMode === 'assistance' && record.browserState?.action === envelope.action;
    if (!current()) return false;
    const result = await buildCollisionAssistanceAcceptanceReview(record, envelope, { ...services, isCurrent: current });
    if (!current() || result.stale) return false;
    const options = (services.collisionRuntimeOptions || collisionRuntimeOptions)(record.data.airPath) || {};
    if (String(options.capabilityFingerprint || '').toUpperCase() !== result.capabilityFingerprint) return false;
    const finalEvidence = buildCollisionAssistanceAcceptanceEvidence(record, envelope, services);
    if (!current() || finalEvidence.snapshot.text !== result._evidence.snapshot.text || finalEvidence.snapshot.version !== result._evidence.snapshot.version || finalEvidence.snapshot.open !== result._evidence.snapshot.open || finalEvidence.snapshot.dirty !== result._evidence.snapshot.dirty || finalEvidence.plan.planHash !== result._evidence.plan.planHash || finalEvidence.plan.capabilityFingerprint !== result.capabilityFingerprint) return false;
    const binding = assistanceApplyBinding(record, finalEvidence.plan, finalEvidence.snapshot), issued = finalEvidence.plan.ready === true ? (services.issueAirCollisionAssistanceApplyAuthority || issueAirCollisionAssistanceApplyAuthority)({ plan: finalEvidence.plan, binding, sourceText: finalEvidence.snapshot.text, ...(record.assistanceApplyAuthority?.token ? { activeToken: record.assistanceApplyAuthority.token } : {}) }, services.assistanceApplyToken) : null;
    const applyRequest = issued?.authority ? Number(record.latestAssistanceApplyRequest || 0) + 1 : null; if (issued?.authority) record.latestAssistanceApplyRequest = applyRequest;
    record.assistanceApplyAuthority = issued?.authority || null; record.assistanceApplyDocument = issued?.authority && finalEvidence.snapshot.open ? finalEvidence.document : null; record.assistanceApplyContext = issued?.authority ? deepFreeze({ envelope, reviewRequest: envelope.request, applyRequest, action: envelope.action, proposalHash: finalEvidence.plan.proposalHash, acceptanceHash: finalEvidence.plan.acceptanceHash, sessionId: binding.sessionId, assistanceEpoch: binding.assistanceEpoch, assistanceReviewEpoch: binding.assistanceReviewEpoch }) : null;
    await post({ type: 'collisionAssistanceAcceptanceReview', request: envelope.request, applyRequest, action: envelope.action, proposalHash: result.proposalHash, acceptanceHash: finalEvidence.plan.acceptanceHash, review: result.review, sourceVersion: result.sourceVersion, applyAuthority: issued?.public || null }); return true;
  });
  return record.assistanceReviewQueue;
}
function revokeCollisionAssistanceReview(record) { if (!record) return; revokeAirCollisionAssistanceApplyAuthority(record); record.assistanceApplyContext = null; record.assistanceApplyDocument = null; record.assistanceReviewEpoch = Number(record.assistanceReviewEpoch || 0) + 1; record.latestAssistanceReviewRequest = Number(record.latestAssistanceReviewRequest || 0) + 1; }
function exactAssistanceApplyEnvelope(value) {
  if (!value || typeof value !== 'object' || utilTypes.isProxy(value)) return { valid: false, token: null, request: null, action: null, proposalHash: '', acceptanceHash: '' };
  const descriptors = Object.getOwnPropertyDescriptors(value), own = Reflect.ownKeys(value), keys = ['acceptanceHash', 'action', 'proposalHash', 'request', 'token', 'type'];
  const data = key => { const descriptor = descriptors[key]; return descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value') ? descriptor.value : undefined; }, token = data('token'), request = data('request'), action = data('action'), proposalHash = data('proposalHash'), acceptanceHash = data('acceptanceHash');
  const valid = own.length === keys.length && own.every(key => typeof key === 'string' && keys.includes(key)) && keys.every(key => descriptors[key]?.enumerable === true && Object.prototype.hasOwnProperty.call(descriptors[key], 'value')) && data('type') === 'applyCollisionAssistanceAcceptance' && typeof token === 'string' && /^[a-f0-9]{48}$/.test(token) && Number.isSafeInteger(request) && request >= 0 && Number.isSafeInteger(action) && /^[A-F0-9]{64}$/.test(proposalHash) && /^[A-F0-9]{64}$/.test(acceptanceHash);
  return { valid, token: typeof token === 'string' ? token : null, request: Number.isSafeInteger(request) ? request : null, action: Number.isSafeInteger(action) ? action : null, proposalHash: typeof proposalHash === 'string' ? proposalHash : '', acceptanceHash: typeof acceptanceHash === 'string' ? acceptanceHash : '' };
}
function sameAssistanceApplyContext(authority, context) {
  const binding = authority?.binding, plan = authority?.plan;
  return Boolean(binding && plan && context && context.reviewRequest === context.envelope.request && Number.isSafeInteger(context.applyRequest) && context.applyRequest >= 0 && context.action === binding.action && context.action === plan.selection.action && context.proposalHash === binding.proposalHash && context.proposalHash === plan.proposalHash && context.acceptanceHash === binding.acceptanceHash && context.acceptanceHash === plan.acceptanceHash && context.sessionId === binding.sessionId && context.assistanceEpoch === binding.assistanceEpoch && context.assistanceReviewEpoch === binding.assistanceReviewEpoch);
}
function retireAssistanceApply(record, captured) {
  if (!record || record.assistanceApplyAuthority || !captured || record.assistanceSessionId !== captured.sessionId || Number(record.assistanceEpoch || 0) !== captured.assistanceEpoch || Number(record.assistanceReviewEpoch || 0) !== captured.assistanceReviewEpoch) return false;
  record.assistanceApplyContext = null; record.assistanceApplyDocument = null; record.assistanceReviewEpoch += 1; record.latestAssistanceReviewRequest = Number(record.latestAssistanceReviewRequest || 0) + 1; return true;
}
function currentAssistanceApplyBinding(record, authority, evidence) { return assistanceApplyBinding(record, evidence.plan, evidence.snapshot, authority.binding.sessionId); }
function rebuildCollisionAssistanceApplyReview(record, authority, context, services = {}) {
  if (!sameAssistanceApplyContext(authority, context) || record.assistanceSessionId !== context.sessionId || Number(record.assistanceEpoch || 0) !== context.assistanceEpoch || Number(record.assistanceReviewEpoch || 0) !== context.assistanceReviewEpoch || !record.panel.active || record.airSourceAvailable === false) return null;
  const evidence = buildCollisionAssistanceAcceptanceEvidence(record, context.envelope, services), binding = currentAssistanceApplyBinding(record, authority, evidence);
  return sameAirCollisionAssistanceApplyReview(authority, evidence.plan, binding, evidence.snapshot.text) ? evidence : null;
}
function proveOpenedCollisionAssistanceApply(record, authority, context, document, services = {}) {
  try {
    if (authority.binding.sourceWasOpen || record.assistanceApplyAuthority || !sameAssistanceApplyContext(authority, context) || record.assistanceSessionId !== context.sessionId || Number(record.assistanceEpoch || 0) !== context.assistanceEpoch || Number(record.assistanceReviewEpoch || 0) !== context.assistanceReviewEpoch || !record.panel.active || record.airSourceAvailable === false || !document || document.isClosed === true || document.isDirty !== false || fileKey(document.fileName) !== fileKey(authority.binding.airPath) || sourceFingerprint(document.getText()) !== authority.plan.sourceFingerprint) return false;
    const evidence = buildCollisionAssistanceAcceptanceEvidence(record, context.envelope, services);
    return evidence.document === document && evidence.snapshot.open === true && evidence.snapshot.dirty === false && evidence.snapshot.text === document.getText() && evidence.snapshot.sourceFingerprint === authority.plan.sourceFingerprint && evidence.plan.planHash === authority.plan.planHash && evidence.plan.capabilityFingerprint === authority.binding.capabilityFingerprint;
  } catch (_) { return false; }
}
function assistanceConfirmationDetail(authority) {
  const plan = authority.plan, counts = plan.counts, lines = [`Action ${plan.selection.action}`, `${counts.targets} selected frame(s) · ${counts.changedBoxes} changed box(es) · ${counts.changedGroups} changed group(s)`, `${counts.defaultWrites} default write(s) · ${counts.materializedGroups} inherited group(s) materialized`];
  for (const item of plan.reviewHunks.slice(0, 8)) lines.push(`Frame ${item.elementIndex + 1} · ${item.groupKey}[${item.slot}] · ${item.operation}\nBefore: ${item.before || '(empty)'}${item.beforeOmitted ? ` (${item.beforeOmitted} character(s) omitted)` : ''}\nReplacement: ${item.replacement || '(empty)'}${item.replacementOmitted ? ` (${item.replacementOmitted} character(s) omitted)` : ''}`);
  if (plan.reviewOmitted) lines.push(`${plan.reviewOmitted} source character(s) omitted from the bounded previews.`);
  lines.push('One normal VS Code Undo is expected. The extension does not explicitly save; VS Code Auto Save may persist this edit.', 'Cancellation consumes this one-use authority; review the proposals again to apply later.'); return lines.join('\n\n');
}
async function applyCollisionAssistanceReview(record, message, services = {}) {
  const presented = exactAssistanceApplyEnvelope(message), authority = (services.consumeAirCollisionAssistanceApplyAuthority || consumeAirCollisionAssistanceApplyAuthority)(record, presented.token), context = record.assistanceApplyContext, capturedDocument = record.assistanceApplyDocument; record.assistanceApplyContext = null; record.assistanceApplyDocument = null;
  if (!authority) throw new Error('That Assistance Apply authority is invalid, stale, malformed, or already consumed. Review the proposals again.');
  const captured = { sessionId: authority.binding.sessionId, assistanceEpoch: authority.binding.assistanceEpoch, assistanceReviewEpoch: authority.binding.assistanceReviewEpoch };
  if (!presented.valid || !sameAssistanceApplyContext(authority, context) || presented.request !== context.applyRequest || presented.action !== context.action || presented.proposalHash !== context.proposalHash || presented.acceptanceHash !== context.acceptanceHash) { retireAssistanceApply(record, captured); throw new Error('The Assistance Apply request did not exactly match its reviewed one-use authority. Review again.'); }
  if (record.assistanceApplyBusy) { retireAssistanceApply(record, captured); throw new Error('Another reviewed Assistance edit is already being processed. The presented authority was consumed.'); }
  record.assistanceApplyBusy = true;
  try {
    const workspace = services.workspace || vscode.workspace, window = services.window || vscode.window, pre = rebuildCollisionAssistanceApplyReview(record, authority, context, services);
    if (!pre) throw new Error('The AIR source, capability, Assistance controls, Action, or reviewed ownership changed before confirmation.');
    if (authority.binding.sourceWasOpen ? pre.document !== capturedDocument : pre.document !== null) throw new Error('The AIR document open state changed before confirmation.');
    const choice = 'Apply Reviewed Proposals', confirmed = await window.showWarningMessage('Apply these exact reviewed collision Assistance proposals to the AIR editor?', { modal: true, detail: assistanceConfirmationDetail(authority) }, choice);
    if (confirmed !== choice) return { status: 'cancelled', message: 'Assistance edit cancelled. Review again to obtain a new one-use authority.', request: presented.request, action: context.action, proposalHash: context.proposalHash, acceptanceHash: context.acceptanceHash };
    const post = rebuildCollisionAssistanceApplyReview(record, authority, context, services);
    if (!post) throw new Error('The AIR source, capability, Assistance controls, Action, or reviewed ownership changed during confirmation.');
    if (authority.binding.sourceWasOpen ? post.document !== capturedDocument : post.document !== null) throw new Error('The AIR document open state changed during confirmation.');
    const document = authority.binding.sourceWasOpen ? post.document : await workspace.openTextDocument(authority.binding.airPath);
    if (!document || fileKey(document.fileName) !== fileKey(authority.binding.airPath) || document.isClosed === true || !Number.isSafeInteger(document.version) || document.version < 0) throw new Error('The exact reviewed AIR document could not be opened for the final editor edit.');
    if (!authority.binding.sourceWasOpen && !proveOpenedCollisionAssistanceApply(record, authority, context, document, services)) throw new Error('The AIR source, capability, Assistance controls, Action, panel, or review authority changed while the closed source was opening.');
    const patch = authority.plan.patch, operation = deepFreeze({ schema: REVIEWED_WORKSPACE_PATCH_SCHEMA, version: 1, sourcePath: authority.binding.airPath, sourceWasOpen: authority.binding.sourceWasOpen, documentVersion: authority.binding.sourceWasOpen ? authority.binding.documentVersion : null, sourceWasDirty: authority.binding.sourceWasOpen ? authority.binding.sourceWasDirty : false, beforeHash: authority.plan.sourceFingerprint, afterHash: authority.plan.resultingFingerprint, start: patch.start, end: patch.end, before: patch.before, replacement: patch.replacement, policy: patch.start === patch.end ? 'insert' : 'replace' });
    try { await (services.applyReviewedWorkspacePatch || applyReviewedWorkspacePatch)(document, operation, { workspace, WorkspaceEdit: services.WorkspaceEdit || vscode.WorkspaceEdit, Range: services.Range || vscode.Range }); }
    catch (error) {
      if (error?.code === 'reviewed-workspace-patch:apply-rejected') throw new Error('VS Code rejected the reviewed Assistance editor edit. No success is claimed.');
      if (error?.code === 'reviewed-workspace-patch:postcondition') throw new Error('The editor result differs from the reviewed Assistance result. No rollback is claimed; use ordinary editor review or Undo as appropriate.');
      if (error?.code === 'reviewed-workspace-patch:offset-mismatch') throw new Error('The reviewed Assistance edit no longer maps to one exact editor range.');
      throw error;
    }
    retireAssistanceApply(record, captured);
    return { status: 'applied', message: 'Applied the exact reviewed Assistance proposals to the editor. The extension did not explicitly save; VS Code Auto Save may persist the edit. One VS Code Undo is expected.', request: presented.request, action: context.action, proposalHash: context.proposalHash, acceptanceHash: context.acceptanceHash };
  } finally { record.assistanceApplyBusy = false; retireAssistanceApply(record, captured); }
}
function applyBrowserActionSelection(record, actionValue) { const action = Number(actionValue), changed = record.browserState?.action !== action; record.browserState = { ...(record.browserState || {}), action, ...(changed ? { elementIndex: 0, collisionRecord: 0, collisionSlot: 0 } : {}) }; return record.browserState; }

async function collisionScaleInput(record, workspace = vscode.workspace) {
  const filename = record.data.constantsPath;
  if (!filename) return { scale: null, source: null };
  const document = workspace.textDocuments.find(item => !item.isClosed && fileKey(item.fileName) === fileKey(filename));
  if (!document && !fs.existsSync(filename)) return { scale: null, source: null };
  const text = document ? document.getText() : fs.readFileSync(filename, 'utf8'), values = parseRuntimeDefaults(text), scale = Number.isFinite(values.xscale) && Number.isFinite(values.yscale) ? [values.xscale, values.yscale] : null;
  return { scale, source: { path: path.resolve(filename), name: path.basename(filename), open: Boolean(document), dirty: Boolean(document?.isDirty), version: Number.isSafeInteger(document?.version) ? document.version : null, provenance: document ? document.isDirty ? 'open dirty document' : 'open document' : 'disk', fingerprint: hash(text) } };
}
async function buildCollisionTransformPreview(record, message = {}, services = {}) {
  if (record.airSourceAvailable === false) throw new Error('This AIR source was removed or renamed. Reopen a valid AIR path before previewing transforms.');
  const workspace = services.workspace || vscode.workspace, runtimeOptions = (services.collisionRuntimeOptions || collisionRuntimeOptions)(record.data.airPath) || {}, inspectionResult = await buildCollisionInspection(record, { action: Number(message.action), elementIndex: Number(message.elementIndex), advance: false, issueRoutes: false, isCurrent: message.isCurrent }, services);
  if (inspectionResult.stale) return { stale: true };
  const scaleInput = services.collisionScaleInput ? await services.collisionScaleInput(record, workspace) : await collisionScaleInput(record, workspace);
  if (typeof message.isCurrent === 'function' && !message.isCurrent()) return { stale: true };
  const projection = (services.createAirCollisionTransformPreview || createAirCollisionTransformPreview)({ inspection: inspectionResult.inspection, capability: runtimeOptions, groupKey: message.groupKey, index: Number(message.index), scale: message.scale, angle: message.angle, pivotPreset: message.pivotPreset, customPivot: message.customPivot, ...(scaleInput.scale ? { collisionScale: scaleInput.scale } : {}) });
  return { projection, scaleSource: scaleInput.source };
}
function queueCollisionTransformPreview(record, message, post, services = {}) {
  if (record.airSourceAvailable === false) return Promise.reject(new Error('This AIR source was removed or renamed. Reopen a valid AIR path before previewing transforms.'));
  const request = Number(message.request), epoch = Number(record.transformEpoch || 0) + 1, collisionEpoch = Number(record.collisionEpoch || 0); record.transformEpoch = epoch;
  record.transformQueue = (record.transformQueue || Promise.resolve()).catch(() => undefined).then(async () => {
    const current = () => record.transformEpoch === epoch && record.collisionEpoch === collisionEpoch && record.panel.active && record.airSourceAvailable !== false;
    if (!current()) return false;
    const result = await buildCollisionTransformPreview(record, { ...message, isCurrent: current }, services);
    if (!current() || result.stale) return false;
    await post({ type: 'collisionTransformPreview', request, ...result }); return true;
  });
  return record.transformQueue;
}

async function buildCollisionPropertyDraft(record, message = {}, services = {}) {
  if (record.airSourceAvailable === false) throw new Error('This AIR source was removed or renamed. Reopen a valid AIR path before drafting collision properties.');
  const runtimeOptions = (services.collisionRuntimeOptions || collisionRuntimeOptions)(record.data.airPath) || {}, inspectionResult = await buildCollisionInspection(record, { action: Number(message.action), elementIndex: Number(message.elementIndex), advance: false, issueRoutes: false, isCurrent: message.isCurrent }, services);
  if (inspectionResult.stale) return { stale: true };
  if (typeof message.isCurrent === 'function' && !message.isCurrent()) return { stale: true };
  const fingerprint = String(runtimeOptions.capabilityFingerprint || '').toUpperCase(), targetKnown = Boolean(runtimeOptions.targetBuildId), indexedDecision = { capabilityId: 'collision.indexed-controls', enabled: runtimeOptions.allowIndexed === true, status: runtimeOptions.allowIndexed === true ? 'supported' : targetKnown ? 'unsupported' : 'unknown', capabilityFingerprint: fingerprint }, dummyKnown = runtimeOptions.dummyReferenceDecision === true || runtimeOptions.dummyReferenceDecision === false, dummyDecision = { capabilityId: 'collision.dummy-group', enabled: runtimeOptions.dummyReferenceDecision === true, status: runtimeOptions.dummyReferenceDecision === true ? 'supported' : dummyKnown ? 'unsupported' : 'unknown', capabilityFingerprint: fingerprint };
  const projection = (services.createAirCollisionPropertyDraft || createAirCollisionPropertyDraft)({ inspection: inspectionResult.inspection, capabilityFingerprint: fingerprint, target: runtimeOptions.target || null, indexedDecision, dummyDecision, group: message.groupKey === 'clsn2' ? 'Clsn2' : 'Clsn1', index: Number(message.index), draft: message.draft });
  return { projection, airSourceFingerprint: inspectionResult.inspection.sourceFingerprint, capabilityFingerprint: fingerprint };
}
function queueCollisionPropertyDraft(record, message, post, services = {}) {
  if (record.airSourceAvailable === false) return Promise.reject(new Error('This AIR source was removed or renamed. Reopen a valid AIR path before drafting collision properties.'));
  revokeCollisionDestinationApply(record);
  const request = Number(message.request), epoch = Number(record.propertyEpoch || 0) + 1, collisionEpoch = Number(record.collisionEpoch || 0); record.propertyEpoch = epoch;
  record.propertyQueue = (record.propertyQueue || Promise.resolve()).catch(() => undefined).then(async () => {
    const current = () => record.propertyEpoch === epoch && record.collisionEpoch === collisionEpoch && record.panel.active && record.airSourceAvailable !== false;
    if (!current()) return false;
    const result = await buildCollisionPropertyDraft(record, { ...message, isCurrent: current }, services);
    if (!current() || result.stale) return false;
    await post({ type: 'collisionPropertyDraft', request, ...result }); return true;
  });
  return record.propertyQueue;
}

function exactCollisionQueryConditionRequest(message) {
  if (!canonicalPlain(message)) return null;
  const phase = message.phase, keys = ['type', 'request', 'phase', 'action', 'elementIndex', 'groupKey', 'index', 'draft'];
  if (phase === 'anchors') keys.push('stateId');
  if (phase === 'plan') keys.push('stateId', 'anchorId', 'review');
  if (!['states', 'anchors', 'plan'].includes(phase) || !exactObjectKeys(message, keys) || message.type !== 'reviewCollisionQueryCondition' || !Number.isSafeInteger(message.request) || message.request < 0 || !Number.isSafeInteger(message.action) || !Number.isSafeInteger(message.elementIndex) || message.elementIndex < 0 || !['clsn1', 'clsn2'].includes(message.groupKey) || !Number.isSafeInteger(message.index) || message.index < 0) return null;
  if (!exactObjectKeys(message.draft, ['family', 'kind', 'ownerGroup', 'target', 'player', 'projectileListIndex']) || message.draft.family !== 'queries' || !['ClsnOverlap', 'ProjClsnOverlap'].includes(message.draft.kind) || !['Clsn1', 'Clsn2', 'Size', 'Dummy'].includes(message.draft.ownerGroup) || !['Clsn1', 'Clsn2', 'Size'].includes(message.draft.target) || typeof message.draft.player !== 'string' || !message.draft.player.trim() || message.draft.player.length > 192 || /[\0\r\n{};#]/.test(message.draft.player) || !Number.isSafeInteger(message.draft.projectileListIndex) || message.draft.projectileListIndex < 0 || message.draft.projectileListIndex > 65535) return null;
  if (phase !== 'states' && (typeof message.stateId !== 'string' || !/^[A-F0-9]{64}$/.test(message.stateId))) return null;
  if (phase === 'plan' && (typeof message.anchorId !== 'string' || !/^[A-F0-9]{64}$/.test(message.anchorId) || message.review !== true)) return null;
  return message;
}
function queryConditionExcerpt(value, maximum = 160) { const text = String(value || '').replace(/\s+/g, ' ').trim(), excerpt = [...text].slice(0, maximum).join(''); return Buffer.byteLength(excerpt, 'utf8') <= MAX_QUERY_LABEL_BYTES ? excerpt : excerpt.slice(0, Math.floor(maximum / 2)); }
function queryStateSections(source) {
  const masked = maskSource(source.text, 'zss'), markers = [], statePattern = /^[ \t]*\[[ \t]*StateDef\b[^\]\r\n]*\]/gim, functionPattern = /^[ \t]*\[[ \t]*Function\b[^\]\r\n]*\]/gim; let match;
  while ((match = statePattern.exec(masked))) markers.push({ kind: 'state', start: match.index, headerEnd: statePattern.lastIndex });
  while ((match = functionPattern.exec(masked))) markers.push({ kind: 'function', start: match.index, headerEnd: functionPattern.lastIndex });
  markers.sort((left, right) => left.start - right.start); markers.forEach((item, index) => { item.end = markers[index + 1]?.start ?? source.text.length; }); return { masked, markers };
}
function collisionQueryStateCandidates(evidence) {
  const safeEvidenceObject = evidence && typeof evidence === 'object' && !utilTypes.isProxy(evidence), sourceCount = safeEvidenceObject && Array.isArray(evidence.sources) ? evidence.sources.length : 0, all = [], stats = { assignedSources: sourceCount, zssSources: 0, cnsSourcesExcluded: 0, oversizedSources: 0, dynamicStatesExcluded: 0, duplicateStateNumbers: 0, ambiguousStateDeclarations: 0, customStateExcluded: 0, selectableStates: 0, publicOmitted: 0 }, fail = error => ({ error, all: [], public: [], stats: deepFreeze(stats) });
  if (!canonicalPlain(evidence) || !Array.isArray(evidence.sources) || !evidence.sources.length || evidence.sources.length > MAX_SOURCES || !/^[A-F0-9]{64}$/.test(evidence.inventoryHash) || !/^[A-F0-9]{64}$/.test(evidence.capabilityFingerprint)) return fail(`The query-condition evidence is malformed or exceeds the ${MAX_SOURCES}-source cap.`);
  const identities = new Set();
  for (const source of evidence.sources) {
    if (!exactObjectKeys(source, ['filename', 'text', 'sourceHash', 'syntax', 'available', 'open', 'dirty', 'version']) || typeof source.filename !== 'string' || !path.isAbsolute(source.filename) || identities.has(fileKey(source.filename)) || typeof source.text !== 'string' || !/^[A-F0-9]{64}$/.test(source.sourceHash) || source.sourceHash !== hash(source.text).toUpperCase() || !['zss', 'cns'].includes(source.syntax) || source.available !== true || typeof source.open !== 'boolean' || typeof source.dirty !== 'boolean' || !(source.version === null || Number.isSafeInteger(source.version) && source.version >= 0)) return fail('The query-condition assigned-source evidence is malformed, duplicated, or stale.');
    identities.add(fileKey(source.filename));
  }
  let totalBytes = 0, internalStates = 0;
  for (const source of evidence.sources) {
    const bytes = Buffer.byteLength(source.text, 'utf8'); totalBytes += bytes;
    if (bytes > MAX_QUERY_SOURCE_BYTES || totalBytes > MAX_QUERY_TOTAL_BYTES) { stats.oversizedSources += 1; return { error: 'The query StateDef inventory exceeds its reviewed source-byte caps.', all: [], public: [], stats: deepFreeze(stats) }; }
    if (source.syntax !== 'zss') { stats.cnsSourcesExcluded += 1; continue; } stats.zssSources += 1;
    const parsed = parseStateSource(source.text, source.filename, 'zss'), declarations = parsed.declarations || [], sections = queryStateSections(source), stateMarkers = sections.markers.filter(item => item.kind === 'state'); internalStates += stateMarkers.length;
    if (internalStates > MAX_QUERY_INTERNAL_STATES) return { error: `The query StateDef inventory exceeds the ${MAX_QUERY_INTERNAL_STATES}-record cap.`, all: [], public: [], stats };
    if (stateMarkers.length > 256) { stats.oversizedSources += 1; return { error: 'One assigned ZSS source exceeds the reviewed 256-StateDef cap.', all: [], public: [], stats: deepFreeze(stats) }; }
    const staticDeclarations = declarations.filter(item => !item.dynamic && Number.isSafeInteger(item.value)), counts = new Map(); for (const declaration of staticDeclarations) counts.set(declaration.value, (counts.get(declaration.value) || 0) + 1);
    const duplicates = new Set([...counts].filter(([, count]) => count > 1).map(([number]) => number)); stats.duplicateStateNumbers += duplicates.size; stats.ambiguousStateDeclarations += staticDeclarations.filter(item => duplicates.has(item.value)).length; stats.dynamicStatesExcluded += Math.max(0, stateMarkers.length - staticDeclarations.length);
    for (const declaration of staticDeclarations) {
      if (duplicates.has(declaration.value)) continue; const section = stateMarkers.find(item => source.text.slice(0, item.start).split('\n').length - 1 === declaration.line); if (!section) continue;
      if (/@customstate\b/i.test(sections.masked.slice(section.start, section.end))) { stats.customStateExcluded += 1; continue; }
      const header = source.text.slice(section.start, section.headerEnd), destination = deepFreeze({ sourcePath: source.filename, sourceHash: source.sourceHash, sourceVersion: source.version, stateNumber: declaration.value, stateOccurrence: 0, stateHeaderStart: section.start, stateHeaderEnd: section.headerEnd, stateExpression: header, stateHeaderHash: hash(header).toUpperCase() }), snapshot = deepFreeze({ inventoryComplete: true, assignedSources: [source.filename], sources: [deepFreeze({ filename: source.filename, text: source.text, sourceHash: source.sourceHash, syntax: 'zss', available: true, open: source.open, dirty: source.dirty, version: source.version })] }), id = semanticHash({ inventoryHash: evidence.inventoryHash, destination });
      all.push({ id, destination, snapshot, public: deepFreeze({ id, label: `${path.basename(source.filename)} · StateDef ${declaration.value} · line ${declaration.line + 1} · ${source.open ? source.dirty ? 'dirty open' : 'clean open' : 'clean closed'}`, file: path.basename(source.filename), stateNumber: declaration.value, line: declaration.line + 1, open: source.open, dirty: source.dirty }) });
    }
  }
  stats.selectableStates = all.length; stats.publicOmitted = Math.max(0, all.length - MAX_PUBLIC_QUERY_STATES); return { all, public: all.slice(0, MAX_PUBLIC_QUERY_STATES).map(item => item.public), stats: deepFreeze(stats), bindingHash: semanticHash({ inventoryHash: evidence.inventoryHash, ids: all.map(item => item.id) }) };
}
function publicQueryConditionPlan(plan, state, anchor) {
  if (!plan) return null; const patch = plan.patch, preview = plan.preview || {}, query = plan.query, operation = plan.operation;
  return deepFreeze({ schema: plan.schema, version: plan.version, status: plan.status, planHash: plan.planHash, operation: operation ? { kind: operation.kind, evaluationOrder: operation.evaluationOrder } : null, query: query ? { kind: query.kind, text: query.text, hash: query.hash, draftHash: query.draftHash } : null, destination: state ? { label: state.public.label, stateNumber: state.public.stateNumber, line: state.public.line } : null, anchor: anchor ? { id: anchor.id, kind: anchor.public.kind, line: anchor.public.line, character: anchor.public.character, nestingDepth: anchor.public.nestingDepth, excerpt: anchor.public.excerpt } : null, patch: patch ? { start: patch.start, end: patch.end, replacementByteLength: Buffer.byteLength(patch.text, 'utf8') } : null, preview: { before: String(preview.before || ''), after: String(preview.after || ''), omittedBytes: Number(preview.omittedBytes || 0) }, hashes: plan.hashes, conflicts: plan.conflicts, limitations: plan.limitations, effects: plan.effects });
}
function normalizedQueryDraft(projection) {
  const fields = projection?.recipe?.fields || {}, draft = { family: 'queries', kind: projection?.recipe?.kind, ownerGroup: fields.owner || 'Clsn1', target: fields.target || 'Clsn2', player: fields.player || 'p2, ID', projectileListIndex: Number.isSafeInteger(fields.projectileListIndex) ? fields.projectileListIndex : 0 };
  return deepFreeze(draft);
}
function closedQuerySource(filename, io = fs) {
  try { const before = io.statSync(filename); if (!before.isFile()) return null; const text = io.readFileSync(filename, 'utf8'), after = io.statSync(filename), same = before.dev === after.dev && before.ino === after.ino && before.size === after.size && before.mtimeMs === after.mtimeMs; return same ? { text, stat: after } : null; } catch { return null; }
}
async function collisionQueryConditionEvidence(record, services = {}) {
  const workspace = services.workspace || vscode.workspace, io = services.fs || fs, defPath = record.referenceContext?.defPath || record.data.ownerDef || '';
  if (!defPath || !path.isAbsolute(defPath)) return { error: 'Open this AIR through one exact character DEF before reviewing query conditions.' };
  const normalizedDef = path.normalize(defPath), defDocument = exactOpenDocument(workspace, normalizedDef); let defText, defVersion = null, defDirty = false, defOpen = false;
  if (defDocument) { defText = defDocument.getText(); defVersion = Number.isSafeInteger(defDocument.version) ? defDocument.version : null; defDirty = Boolean(defDocument.isDirty); defOpen = true; }
  else { if (!io.existsSync(normalizedDef)) return { error: 'The exact character DEF is unavailable.' }; const closed = closedQuerySource(normalizedDef, io); if (!closed) return { error: 'The character DEF changed while its assigned sources were being resolved.' }; defText = closed.text; }
  if (Buffer.byteLength(defText, 'utf8') > MAX_QUERY_SOURCE_BYTES) return { error: 'The character DEF exceeds the query-condition source cap.' };
  const assignedSources = exactStateSources(normalizedDef, defText).map(filename => path.normalize(path.resolve(filename))); if (!assignedSources.length || assignedSources.length > MAX_SOURCES || new Set(assignedSources.map(fileKey)).size !== assignedSources.length) return { error: 'The complete assigned state-source inventory is unavailable, duplicated, or exceeds the source cap.' };
  const sources = []; let total = 0;
  for (const filename of assignedSources) {
    const extension = path.extname(filename).toLowerCase(), syntax = extension === '.zss' ? 'zss' : extension === '.cns' ? 'cns' : ''; if (!syntax) return { error: `Assigned source ${path.basename(filename)} has no reviewed ZSS/CNS identity.` };
    const document = exactOpenDocument(workspace, filename); let text, open = false, dirty = false, version = null;
    if (document) { text = document.getText(); open = true; dirty = Boolean(document.isDirty); version = Number.isSafeInteger(document.version) ? document.version : null; if (!Number.isSafeInteger(version)) return { error: `Open assigned source ${path.basename(filename)} has no exact document version.` }; }
    else { if (!io.existsSync(filename)) return { error: `Assigned source ${path.basename(filename)} is unavailable.` }; const closed = closedQuerySource(filename, io); if (!closed) return { error: `Assigned source ${path.basename(filename)} changed during acquisition.` }; text = closed.text; }
    const bytes = Buffer.byteLength(text, 'utf8'); total += bytes; if (bytes > MAX_QUERY_SOURCE_BYTES || total > MAX_QUERY_TOTAL_BYTES) return { error: 'The assigned source inventory exceeds the query-condition byte caps.' };
    sources.push(deepFreeze({ filename, text, sourceHash: hash(text).toUpperCase(), syntax, available: true, open, dirty, version }));
  }
  const runtime = (services.collisionRuntimeOptions || collisionRuntimeOptions)(record.data.airPath) || {}, capabilityFingerprint = String(runtime.capabilityFingerprint || '').toUpperCase(), defAuthority = deepFreeze({ path: normalizedDef, hash: hash(defText).toUpperCase(), version: defVersion, dirty: defDirty, open: defOpen }), inventoryHash = semanticHash({ defAuthority, assignedSources, sources: sources.map(item => ({ filename: item.filename, sourceHash: item.sourceHash, syntax: item.syntax, open: item.open, dirty: item.dirty, version: item.version })), capabilityFingerprint });
  return { sources: deepFreeze(sources), assignedSources: deepFreeze(assignedSources), defAuthority, capabilityFingerprint, inventoryHash };
}
async function buildCollisionQueryConditionReview(record, message = {}, services = {}) {
  if (!message || typeof message !== 'object' || utilTypes.isProxy(message)) return { phase: 'states', status: 'unresolved', reason: 'The query-condition review request is malformed.', states: [], anchors: [], plan: null, stats: null };
  const descriptors = Object.getOwnPropertyDescriptors(message); if (Object.values(descriptors).some(item => !Object.prototype.hasOwnProperty.call(item, 'value'))) return { phase: 'states', status: 'unresolved', reason: 'The query-condition review request is malformed.', states: [], anchors: [], plan: null, stats: null };
  const internalCurrent = typeof descriptors.isCurrent?.value === 'function' ? descriptors.isCurrent.value : null, wire = {}; for (const [key, descriptor] of Object.entries(descriptors)) if (key !== 'isCurrent') wire[key] = descriptor.value;
  const safe = exactCollisionQueryConditionRequest(wire); if (!safe) return { phase: 'states', status: 'unresolved', reason: 'The query-condition review request is malformed.', states: [], anchors: [], plan: null, stats: null };
  const property = await buildCollisionPropertyDraft(record, { action: safe.action, elementIndex: safe.elementIndex, groupKey: safe.groupKey, index: safe.index, draft: safe.draft, isCurrent: internalCurrent }, services), projection = property.projection;
  if (property.stale || internalCurrent && !internalCurrent()) return { stale: true };
  if (!projection || projection.status !== 'ready' || projection.recipe?.family !== 'queries') return { phase: safe.phase, status: 'unresolved', reason: projection?.recipe?.reason || 'An exact ready query recipe is required.', states: [], anchors: [], plan: null, stats: null, propertyDraftHash: projection?.draftHash || '' };
  const workspace = services.workspace || vscode.workspace, airDocument = await currentAirDocument(record, workspace), airText = airDocument.getText(), evidence = await (services.collisionQueryConditionEvidence || collisionQueryConditionEvidence)(record, services);
  if (evidence.error) return { phase: safe.phase, status: 'unresolved', reason: evidence.error, states: [], anchors: [], plan: null, stats: null, propertyDraftHash: projection.draftHash };
  if (!/^[A-F0-9]{64}$/.test(String(evidence.capabilityFingerprint || '')) || evidence.capabilityFingerprint !== property.capabilityFingerprint) return { phase: safe.phase, status: 'unresolved', reason: 'The property recipe and assigned-source evidence do not share one exact engine capability fingerprint.', states: [], anchors: [], plan: null, stats: null, propertyDraftHash: projection.draftHash };
  const inventory = collisionQueryStateCandidates(evidence); if (inventory.error) return { phase: safe.phase, status: 'unresolved', reason: inventory.error, states: [], anchors: [], plan: null, stats: inventory.stats, propertyDraftHash: projection.draftHash };
  const state = safe.phase === 'states' ? null : inventory.all.find(item => item.id === safe.stateId) || null; if (safe.phase !== 'states' && !state) return { phase: safe.phase, status: 'conflict', reason: 'The selected StateDef is stale or no longer selectable.', states: inventory.public, selectedStateId: '', anchors: [], plan: null, stats: inventory.stats, inventoryBindingHash: inventory.bindingHash, propertyDraftHash: projection.draftHash };
  let anchorInventory = null, anchors = [], anchor = null;
  if (state) { anchorInventory = (services.inventoryAirCollisionQueryConditionAnchors || inventoryAirCollisionQueryConditionAnchors)(deepFreeze({ snapshot: state.snapshot, destination: state.destination })); if (anchorInventory.status === 'ready') anchors = anchorInventory.anchors.map(item => { const id = semanticHash({ stateId: state.id, anchor: item }); return { id, source: item, public: deepFreeze({ id, kind: item.kind, line: item.line + 1, character: item.character + 1, nestingDepth: item.nestingDepth, excerpt: queryConditionExcerpt(item.condition), label: `${item.kind} · line ${item.line + 1}:${item.character + 1} · depth ${item.nestingDepth} · ${queryConditionExcerpt(item.condition)}` }) }; }); if (safe.phase === 'plan') anchor = anchors.find(item => item.id === safe.anchorId) || null; }
  let plan = null; if (safe.phase === 'plan' && anchor) plan = (services.createAirCollisionQueryConditionPlan || createAirCollisionQueryConditionPlan)(deepFreeze({ propertyProjection: projection, snapshot: state.snapshot, destination: state.destination, anchor: anchor.source, operation: deepFreeze({ kind: 'and-condition' }) }));
  const postAir = await currentAirDocument(record, workspace), postEvidence = await (services.collisionQueryConditionEvidence || collisionQueryConditionEvidence)(record, services); if (postEvidence.error || postAir.getText() !== airText || postEvidence.inventoryHash !== evidence.inventoryHash || !/^[A-F0-9]{64}$/.test(String(postEvidence.capabilityFingerprint || '')) || postEvidence.capabilityFingerprint !== property.capabilityFingerprint || internalCurrent && !internalCurrent()) return { stale: true };
  const status = safe.phase === 'states' ? 'ready' : anchorInventory?.status !== 'ready' ? anchorInventory?.status || 'conflict' : safe.phase === 'plan' && !anchor ? 'conflict' : plan ? plan.status : 'ready', reason = safe.phase === 'states' ? inventory.public.length ? 'Choose one exact assigned ZSS StateDef.' : 'No exact query-condition StateDef is available.' : anchorInventory?.status !== 'ready' ? anchorInventory?.limitations?.join(' · ') || 'Condition anchors are unavailable.' : safe.phase === 'anchors' ? anchors.length ? 'Choose one exact authored condition.' : 'The selected StateDef has no eligible single-line condition.' : !anchor ? 'The selected condition is stale.' : plan?.status === 'ready' ? 'Exact reviewed AND-condition plan is ready.' : plan?.limitations?.join(' · ') || 'The AND-condition plan is unavailable.';
  const source = state?.snapshot?.sources?.[0], authorityInput = safe.phase === 'plan' && plan?.status === 'ready' && state && anchor && source ? deepFreeze({ projection, snapshot: state.snapshot, destination: state.destination, anchor: anchor.source, plan, inventoryHash: evidence.inventoryHash, airSourceFingerprint: property.airSourceFingerprint, capabilityFingerprint: property.capabilityFingerprint, sourceWasOpen: source.open, sourceWasDirty: source.dirty, request: { reviewKind: 'query-condition-replace', reviewRequest: safe.request, action: safe.action, elementIndex: safe.elementIndex, groupKey: safe.groupKey, index: safe.index, stateId: state.id, anchorId: anchor.id, propertyDraftHash: projection.draftHash, inventoryBindingHash: inventory.bindingHash, planHash: plan.planHash } }) : null;
  return { phase: safe.phase, status, reason, states: inventory.public, selectedStateId: state?.id || '', anchors: anchors.map(item => item.public), selectedAnchorId: anchor?.id || '', stats: inventory.stats, inventoryBindingHash: inventory.bindingHash, propertyDraftHash: projection.draftHash, plan: publicQueryConditionPlan(plan, state, anchor), _authorityInput: authorityInput };
}
function invalidateCollisionQueryConditionReview(record) { if (!record) return; record.queryConditionEpoch = Number(record.queryConditionEpoch || 0) + 1; revokeCollisionDestinationApply(record); }
function queryConditionApplyBinding(record, authorityInput, request, queryEpoch, destinationEpoch, airDocument) {
  const source = authorityInput.snapshot.sources[0], projection = authorityInput.projection;
  return deepFreeze({ sessionId: record.queryApplySessionId, airPath: path.normalize(path.resolve(record.data.airPath)), primaryView: record.browserState?.primaryView, collisionMode: record.browserState?.collisionMode, propertyFamily: record.browserState?.propertyState?.family, action: request.action, elementIndex: request.elementIndex, groupKey: request.groupKey, index: request.index, collisionEpoch: Number(record.collisionEpoch || 0), propertyEpoch: Number(record.propertyEpoch || 0), queryConditionEpoch: queryEpoch, destinationEpoch, referenceGeneration: Number(record.referenceContext?.generation || 0), reviewRequest: request.request, applyRequest: authorityInput.request.applyRequest, stateId: authorityInput.request.stateId, anchorId: authorityInput.request.anchorId, inventoryBindingHash: authorityInput.request.inventoryBindingHash, inventoryHash: authorityInput.inventoryHash, airSourceFingerprint: authorityInput.airSourceFingerprint, airDocumentVersion: Number.isSafeInteger(airDocument?.version) ? airDocument.version : null, draftHash: projection.draftHash, inspectionHash: projection.selection?.inspectionHash || '', capabilityFingerprint: authorityInput.capabilityFingerprint, planHash: authorityInput.plan.planHash, destinationPath: path.normalize(path.resolve(authorityInput.destination.sourcePath)), destinationHash: authorityInput.destination.sourceHash, destinationVersion: authorityInput.destination.sourceVersion, destinationOpen: source.open, destinationDirty: source.dirty });
}
function queueCollisionQueryConditionReview(record, message, post, services = {}) {
  revokeCollisionDestinationApply(record); const safe = exactCollisionQueryConditionRequest(message); if (!safe) return Promise.resolve(false); const request = safe.request, epoch = Number(record.queryConditionEpoch || 0) + 1, destinationEpoch = Number(record.destinationEpoch || 0) + 1, collisionEpoch = Number(record.collisionEpoch || 0), propertyEpoch = Number(record.propertyEpoch || 0); record.queryConditionEpoch = epoch; record.destinationEpoch = destinationEpoch;
  record.queryConditionQueue = (record.queryConditionQueue || Promise.resolve()).catch(() => undefined).then(async () => { const current = () => record.queryConditionEpoch === epoch && record.destinationEpoch === destinationEpoch && record.collisionEpoch === collisionEpoch && record.propertyEpoch === propertyEpoch && record.panel.active && record.airSourceAvailable !== false; if (!current()) return false; const result = await buildCollisionQueryConditionReview(record, { ...safe, isCurrent: current }, services); if (!current() || result.stale) return false; const authorityInput = result._authorityInput; let issued = null; if (authorityInput) { const airDocument = await currentAirDocument(record, services.workspace || vscode.workspace); if (!current()) return false; const applyRequest = Number(record.queryApplyRequestCounter || 0) + 1; record.queryApplyRequestCounter = applyRequest; const sealedInput = deepFreeze({ ...authorityInput, request: deepFreeze({ ...authorityInput.request, applyRequest }) }), binding = queryConditionApplyBinding(record, sealedInput, safe, epoch, destinationEpoch, airDocument); issued = (services.issueAirCollisionApplyAuthority || issueAirCollisionApplyAuthority)({ ...sealedInput, binding, currentAuthority: record.destinationApplyAuthority }, services.applyToken); } record.destinationApplyAuthority = issued?.authority || null; const { _authorityInput, ...publicResult } = result; await post({ type: 'collisionQueryConditionReview', request, action: safe.action, elementIndex: safe.elementIndex, groupKey: safe.groupKey, index: safe.index, ...publicResult, applyAuthority: issued?.public || null }); return true; }); return record.queryConditionQueue;
}

const MAX_PUBLIC_RUNTIME_CONTROLLERS = 512;
function exactOpenDocument(workspace, filename) { return workspace.textDocuments.find(item => !item.isClosed && fileKey(item.fileName) === fileKey(filename)) || null; }
async function requestAirDocumentHistory(record, direction, services = {}) {
  const workspace=services.workspace||vscode.workspace,window=services.window||vscode.window,commands=services.commands||vscode.commands,redo=direction==='redo',label=redo?'Redo':'Undo';
  if(!record||record.disposed||record.unavailable||record.airSourceAvailable===false||!record.data?.airPath)return{ok:false,direction:redo?'redo':'undo',message:'AIR source history is unavailable. Reopen the AIR Actions Browser from a valid AIR file.'};
  const filename=path.resolve(record.data.airPath),generation=record.bindingGeneration;
  try{
    let document=exactOpenDocument(workspace,filename);
    if(!document){if(!fs.existsSync(filename))return{ok:false,direction:redo?'redo':'undo',message:'The exact AIR source no longer exists. Reopen the browser from its current path.'};document=await workspace.openTextDocument(filename);}
    if(record.disposed||record.unavailable||record.airSourceAvailable===false||record.bindingGeneration!==generation||fileKey(record.data?.airPath||'')!==fileKey(filename)||!document||document.isClosed||fileKey(document.fileName)!==fileKey(filename))return{ok:false,direction:redo?'redo':'undo',message:'The AIR browser or exact source changed before history could run. Reopen the source and try again.'};
    const editor=await window.showTextDocument(document,{viewColumn:sourceDestinationColumn(record,document,{window,ViewColumn:services.ViewColumn}),preview:false,preserveFocus:false});
    if(record.disposed||record.unavailable||record.airSourceAvailable===false||record.bindingGeneration!==generation||fileKey(record.data?.airPath||'')!==fileKey(filename)||!editor?.document||editor.document.isClosed||fileKey(editor.document.fileName)!==fileKey(filename))return{ok:false,direction:redo?'redo':'undo',message:'The AIR browser retargeted or the exact source editor could not be focused. No history command was sent.'};
    await commands.executeCommand(redo?'redo':'undo');
    return{ok:true,direction:redo?'redo':'undo',message:`${label} was sent only to ${path.basename(filename)}. If that editor has no matching history entry, its source remains unchanged.`};
  }catch(error){return{ok:false,direction:redo?'redo':'undo',message:`Could not ${label.toLowerCase()} the exact AIR source: ${error.message}`};}
}
async function runtimeControllerEvidence(record, services = {}) {
  const workspace = services.workspace || vscode.workspace, runtimeOptions = (services.collisionRuntimeOptions || collisionRuntimeOptions)(record.data.airPath) || {}, defPath = record.referenceContext?.defPath || record.data.ownerDef || '';
  if (!defPath || !path.isAbsolute(defPath)) return { error: 'Open this AIR through one exact character DEF before reviewing runtime collision controllers.' };
  const normalizedDef = path.normalize(defPath), defDocument = exactOpenDocument(workspace, normalizedDef);
  if (!defDocument && !fs.existsSync(normalizedDef)) return { error: 'The exact character DEF is unavailable.' };
  const defText = defDocument ? defDocument.getText() : fs.readFileSync(normalizedDef, 'utf8'); if (Buffer.byteLength(defText, 'utf8') > MAX_SOURCE_BYTES) return { error: 'The character DEF exceeds the exact review limit.' };
  const assignedSources = exactStateSources(normalizedDef, defText).map(filename => path.normalize(path.resolve(filename))); if (!assignedSources.length || assignedSources.length > MAX_SOURCES) return { error: 'The complete assigned state-source inventory is unavailable or exceeds the review cap.' };
  const sources = []; let total = 0, dirty = 0;
  for (const filename of assignedSources) {
    const document = exactOpenDocument(workspace, filename); if (!document && !fs.existsSync(filename)) return { error: `Assigned source ${path.basename(filename)} is unavailable.` };
    const text = document ? document.getText() : fs.readFileSync(filename, 'utf8'), bytes = Buffer.byteLength(text, 'utf8'); total += bytes; if (bytes > MAX_SOURCE_BYTES || total > MAX_TOTAL_SOURCE_BYTES) return { error: 'The assigned source inventory exceeds the exact review byte limits.' };
    const syntax = /\.zss$/i.test(filename) ? 'zss' : /\.cns$/i.test(filename) ? 'cns' : ''; if (!syntax) return { error: `Assigned source ${path.basename(filename)} has no reviewed ZSS/CNS identity.` };
    const isDirty = Boolean(document?.isDirty); if (isDirty) dirty += 1;
    sources.push({ filename, text, sourceHash: hash(text).toUpperCase(), syntax, available: true, dirty: isDirty, version: Number.isSafeInteger(document?.version) ? document.version : null, open: Boolean(document) });
  }
  const fingerprint = String(runtimeOptions.capabilityFingerprint || '').toUpperCase(), channel = String(runtimeOptions.target?.channel || '').toLowerCase(), target = channel === 'nightly' ? 'nightly' : channel === 'stable' ? 'stable' : 'unknown', decision = runtimeOptions.allowIndexed === true ? 'supported' : runtimeOptions.targetBuildId ? 'unsupported' : 'unknown', capability = deepFreeze({ target, decision, fingerprint, indexed: runtimeOptions.allowIndexed === true, dummy: runtimeOptions.dummyReferenceDecision === true });
  if (!/^[A-F0-9]{64}$/.test(fingerprint)) return { error: 'The exact engine capability fingerprint is unavailable.' };
  const snapshot = deepFreeze({ inventoryComplete: true, clean: dirty === 0, assignedSources: [...assignedSources], sources: sources.map(({ open, ...item }) => deepFreeze(item)) }), defAuthority = { path: normalizedDef, hash: hash(defText).toUpperCase(), version: Number.isSafeInteger(defDocument?.version) ? defDocument.version : null, dirty: Boolean(defDocument?.isDirty), open: Boolean(defDocument) }, inventoryHash = semanticHash({ defAuthority, assignedSources, sources: sources.map(item => ({ filename: item.filename, sourceHash: item.sourceHash, syntax: item.syntax, dirty: item.dirty, version: item.version })), capability });
  return { snapshot, sources, capability, defAuthority: deepFreeze(defAuthority), inventoryHash };
}
function runtimeNumberList(text, minimum, maximum, fill) { const parts = String(text || '').split(',').map(item => item.trim()); if (parts.length < minimum || parts.length > maximum || parts.some(item => !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(item))) return null; const values = parts.map(Number); if (values.some(value => !Number.isFinite(value))) return null; while (values.length < maximum) values.push(fill); return values.map(value => Object.is(value, -0) ? 0 : value); }
function runtimeControllerBefore(record) {
  const fields = new Map((record.fields || []).map(field => [field.key, field.expression])), groupNames = { all: -1, none: 0, clsn1: 1, clsn2: 2, size: 3, dummy: 4 }, groupText = fields.get('group'), group = groupText === undefined ? record.label === 'OverrideClsn' ? 0 : -1 : groupNames[String(groupText).trim().toLowerCase()]; if (group === undefined) return null;
  const indexText = fields.get('index'), index = indexText === undefined ? record.label === 'OverrideClsn' ? 0 : -1 : /^[+-]?\d+$/.test(String(indexText).trim()) ? Number(indexText) : NaN; if (!Number.isSafeInteger(index)) return null;
  if (record.label === 'OverrideClsn') { const raw = fields.has('rect') ? runtimeNumberList(fields.get('rect'), 1, 4, 0) : [0, 0, 0, 0]; if (!raw) return null; return { kind: record.label, group, index, rect: [Math.min(raw[0], raw[2]), Math.min(raw[1], raw[3]), Math.max(raw[0], raw[2]), Math.max(raw[1], raw[3])] }; }
  const scale = fields.has('scale') ? runtimeNumberList(fields.get('scale'), 1, 2, 1) : [1, 1], pivot = fields.has('pivot') ? runtimeNumberList(fields.get('pivot'), 1, 2, 0) : [0, 0], angleValues = fields.has('angle') ? runtimeNumberList(fields.get('angle'), 1, 1, 0) : [0]; if (!scale || !pivot || !angleValues) return null; return { kind: record.label, group, index, scale, angle: angleValues[0], pivot };
}
function runtimeControllerCandidates(evidence) {
  const all = [];
  for (const source of evidence.sources) {
    if (source.syntax !== 'zss') continue; const records = parseCollisionReferences(source.text, 'zss'); if (records.length > MAX_CONTROLLERS) return { error: `The source ${path.basename(source.filename)} exceeds the controller review cap.`, all: [], public: [], omitted: 0 };
    for (const record of records) {
      if (!record.sourceExact || !record.available || record.redirect || record.dynamic || record.conditional) continue; const before = runtimeControllerBefore(record); if (!before || before.group === 4 && !evidence.capability.dummy) continue;
      const state = collisionExistingStateDestination(source, { controller: record.label, controllerStart: record.controllerStart, controllerEnd: record.controllerEnd }); if (state.error || state.destination.stateNumber < 0) continue;
      const id = semanticHash({ sourcePath: source.filename, sourceHash: source.sourceHash, sourceVersion: source.version, stateNumber: state.destination.stateNumber, controller: state.destination.controller }); all.push({ id, source, destination: state.destination, before: deepFreeze(before), public: deepFreeze({ id, kind: record.label, file: path.basename(source.filename), stateNumber: state.destination.stateNumber, line: record.controllerLine + 1, before: deepFreeze(before), dirty: source.dirty, open: source.open }) }); if (all.length > MAX_DESTINATION_CANDIDATES) return { error: 'The runtime-controller inventory exceeds the reviewed candidate cap.', all: [], public: [], omitted: 0 };
    }
  }
  return { all, public: all.slice(0, MAX_PUBLIC_RUNTIME_CONTROLLERS).map(item => item.public), omitted: Math.max(0, all.length - MAX_PUBLIC_RUNTIME_CONTROLLERS) };
}
function exactRuntimeDraft(value, kind) {
  if (!value || !exactPlainData(value) || Object.getPrototypeOf(value) !== Object.prototype) return null; const keys = Object.keys(value).sort(), expected = (kind === 'OverrideClsn' ? ['group', 'index', 'kind', 'rect'] : ['angle', 'group', 'index', 'kind', 'pivot', 'scale']).sort(); if (semanticHash(keys) !== semanticHash(expected) || value.kind !== kind || !Number.isSafeInteger(value.group) || ![-1, 0, 1, 2, 3, 4].includes(value.group) || !Number.isSafeInteger(value.index)) return null;
  const list = (items, length) => Array.isArray(items) && items.length === length && items.every(item => typeof item === 'number' && Number.isFinite(item)) ? [...items] : null;
  if (kind === 'OverrideClsn') { const rect = list(value.rect, 4); return rect ? deepFreeze({ kind, group: value.group, index: value.index, rect }) : null; }
  const scale = list(value.scale, 2), pivot = list(value.pivot, 2); return scale && pivot && typeof value.angle === 'number' && Number.isFinite(value.angle) ? deepFreeze({ kind, group: value.group, index: value.index, scale, angle: value.angle, pivot }) : null;
}
async function buildRuntimeControllerReview(record, message = {}, services = {}) {
  const descriptors = message && typeof message === 'object' ? Object.getOwnPropertyDescriptors(message) : {}, accessor = Object.values(descriptors).some(item => !Object.prototype.hasOwnProperty.call(item, 'value')), wire = {}; if (!accessor) for (const [key, descriptor] of Object.entries(descriptors)) if (key !== 'isCurrent') wire[key] = descriptor.value;
  const allowed = new Set(['type', 'request', 'reviewKind', 'candidateId', 'action', 'elementIndex', 'groupKey', 'index', 'draft']), unknown = Object.keys(wire).some(key => !allowed.has(key)), candidateId = message.candidateId === undefined ? '' : message.candidateId;
  if (accessor || unknown || !exactPlainData(wire) || message.reviewKind !== 'runtime-controller-replace' || typeof candidateId !== 'string' || candidateId && !/^[A-F0-9]{64}$/.test(candidateId) || !Number.isSafeInteger(message.action) || !Number.isSafeInteger(message.elementIndex) || message.elementIndex < 0 || !Number.isSafeInteger(message.index) || message.index < 0 || !['clsn1', 'clsn2'].includes(message.groupKey)) return { available: false, reason: 'The runtime-controller review request is malformed.', candidates: [], omitted: 0, plan: null };
  const workspace = services.workspace || vscode.workspace, airDocument = await currentAirDocument(record, workspace), airText = airDocument.getText(), airSourceFingerprint = sourceFingerprint(airText), inspectionResult = await buildCollisionInspection(record, { action: message.action, elementIndex: message.elementIndex, groupKey: message.groupKey, slot: message.index, advance: false, issueRoutes: false, isCurrent: message.isCurrent }, services); if (inspectionResult.stale) return { stale: true };
  const inspection = inspectionResult.inspection, group = inspection?.groups?.[message.groupKey], allocation = inspection?.target?.allocation, candidate = (group?.projection?.candidates || []).find(item => item.authoritative === true && item.profile === 'indexed-label'), selectedSlot = candidate?.slots?.find(item => item.slot === message.index) || null, exactTarget = inspection?.available === true && inspection.selection?.readOnly === false && inspection.selection?.sourceMode === 'authored' && inspection.selection?.authoritativeAction === message.action && allocation?.id === 'indexed-label' && allocation?.authoritative === true && allocation?.status === 'verified' && group?.projection?.status === 'verified' && selectedSlot?.filled === true;
  if (!exactTarget) return { available: false, reason: 'The requested AIR Action, authored element, indexed collision group, or filled slot is not one exact authoritative Nightly target.', candidates: [], omitted: 0, plan: null };
  const targetBinding = deepFreeze({ inspectionHash: inspection.inspectionHash, sourceFingerprint: inspection.sourceFingerprint, capabilityFingerprint: inspection.capabilityFingerprint, allocation: allocation.id, action: inspection.selection.authoritativeAction, elementIndex: inspection.selection.elementIndex, groupKey: message.groupKey, slot: selectedSlot.slot, sourceLine: selectedSlot.sourceLine, authoredLabel: selectedSlot.authoredLabel, normalizedRect: [...selectedSlot.normalizedRect] }), evidence = await (services.runtimeControllerEvidence || runtimeControllerEvidence)(record, services); if (evidence.error) return { available: false, reason: evidence.error, candidates: [], omitted: 0, plan: null }; if (inspection.capabilityFingerprint !== evidence.capability.fingerprint) return { available: false, reason: 'The AIR allocation and runtime-controller capability fingerprints do not match.', candidates: [], omitted: 0, plan: null };
  const inventory = runtimeControllerCandidates(evidence); if (inventory.error) return { available: false, reason: inventory.error, candidates: [], omitted: 0, plan: null }; const chosen = inventory.all.find(item => item.id === candidateId) || null, draft = chosen && message.draft ? exactRuntimeDraft(message.draft, chosen.public.kind) : null;
  let plan = null; if (chosen && message.draft && !draft) return { available: false, reason: 'The reviewed runtime-controller draft is malformed.', candidates: inventory.public, omitted: inventory.omitted, plan: null };
  if (chosen && draft) plan = (services.createAirRuntimeCollisionControllerReplacementPlan || createAirRuntimeCollisionControllerReplacementPlan)({ sourceCommit: PINNED_SOURCE_COMMIT, capability: evidence.capability, snapshot: evidence.snapshot, destination: chosen.destination, draft });
  if (typeof message.isCurrent === 'function' && !message.isCurrent()) return { stale: true };
  const postAir = await currentAirDocument(record, workspace), postEvidence = await (services.runtimeControllerEvidence || runtimeControllerEvidence)(record, services); if (postEvidence.error || postAir.getText() !== airText || postEvidence.inventoryHash !== evidence.inventoryHash) return { available: false, reason: 'The AIR, DEF, capability, or assigned-source inventory changed during review.', candidates: [], omitted: 0, plan: null };
  const projection = chosen ? deepFreeze({ schema: 'ikemaker.air-runtime-controller-review-projection', version: 1, candidateId: chosen.id, capabilityFingerprint: evidence.capability.fingerprint, targetBinding, action: message.action, elementIndex: message.elementIndex, groupKey: message.groupKey, index: message.index }) : null, authorityInput = chosen && draft && plan?.status === 'ready' ? deepFreeze({ projection, snapshot: evidence.snapshot, destination: chosen.destination, plan, inventoryHash: evidence.inventoryHash, airSourceFingerprint, capabilityFingerprint: evidence.capability.fingerprint, sourceWasOpen: chosen.source.open, sourceWasDirty: chosen.source.dirty, request: { reviewKind: 'runtime-controller-replace', candidateId: chosen.id, action: message.action, elementIndex: message.elementIndex, groupKey: message.groupKey, index: message.index, draft } }) : null;
  return { projection, available: evidence.capability.target === 'nightly' && evidence.capability.decision === 'supported' && evidence.capability.indexed, reason: evidence.capability.target === 'nightly' && evidence.capability.decision === 'supported' && evidence.capability.indexed ? inventory.public.length ? 'Choose one exact existing top-level ZSS runtime collision controller.' : 'No exact replaceable runtime collision controller is available.' : 'Runtime collision controller editing requires an exact supporting Nightly target.', candidates: inventory.public, omitted: inventory.omitted, selectedId: chosen?.id || '', selected: chosen?.public || null, plan, geometryStatus: 'The selected-box C9 preview remains known-input geometry. Complete C15A controller-sequence/runtime evidence is not inferred by this source review.', _authorityInput: authorityInput };
}
function queueRuntimeControllerReview(record, message, post, services = {}) {
  revokeCollisionDestinationApply(record); if (!Number.isSafeInteger(message?.request) || message.request < 0) return Promise.resolve(false); const request = message.request, runtimeEpoch = Number(record.runtimeControllerEpoch || 0) + 1, destinationEpoch = Number(record.destinationEpoch || 0) + 1, collisionEpoch = Number(record.collisionEpoch || 0), transformEpoch = Number(record.transformEpoch || 0); record.runtimeControllerEpoch = runtimeEpoch; record.destinationEpoch = destinationEpoch;
  record.runtimeControllerQueue = (record.runtimeControllerQueue || Promise.resolve()).catch(() => undefined).then(async () => {
    const current = () => record.runtimeControllerEpoch === runtimeEpoch && record.destinationEpoch === destinationEpoch && record.collisionEpoch === collisionEpoch && record.transformEpoch === transformEpoch && record.panel.active && record.airSourceAvailable !== false; if (!current()) return false;
    const result = await buildRuntimeControllerReview(record, { ...message, isCurrent: current }, services); if (!current() || result.stale) return false;
    const authorityInput = result._authorityInput, binding = { airPath: record.data.airPath, defPath: record.referenceContext?.defPath ? path.normalize(record.referenceContext.defPath) : path.normalize(record.data.ownerDef || ''), collisionEpoch, transformEpoch, runtimeControllerEpoch: runtimeEpoch, destinationEpoch, generation: Number(record.referenceContext?.generation || 0), inspectionHash: result.projection?.targetBinding?.inspectionHash || '', draftHash: authorityInput?.plan?.planHash || '', capabilityFingerprint: authorityInput?.capabilityFingerprint || '', primaryView: record.browserState?.primaryView, collisionMode: record.browserState?.collisionMode, action: Number(message.action), elementIndex: Number(message.elementIndex), groupKey: message.groupKey, index: Number(message.index) }, issued = authorityInput ? (services.issueAirCollisionApplyAuthority || issueAirCollisionApplyAuthority)({ ...authorityInput, binding }, services.applyToken) : null; record.destinationApplyAuthority = issued?.authority || null; const { _authorityInput, ...publicResult } = result; await post({ type: 'runtimeControllerReview', request, ...publicResult, applyAuthority: issued?.public || null }); return true;
  }); return record.runtimeControllerQueue;
}

const MAX_PUBLIC_DESTINATIONS = 512;
const MAX_DESTINATION_CANDIDATES = 4096;
function collisionDestinationEvidence(context, projection) {
  if (!context?.inventoryComplete || context.defDirty !== false || !Array.isArray(context.assignedSources) || !Array.isArray(context.sources) || context.sources.length !== context.assignedSources.length) return { error: context?.reason || 'The complete clean assigned-source inventory is unavailable.' };
  if (context.sources.length > MAX_SOURCES) return { error: `The assigned-source inventory exceeds the ${MAX_SOURCES}-source review cap.` };
  let totalBytes = 0; const sources = [], seenAssigned = new Set(), seenSources = new Set();
  for (let index = 0; index < context.sources.length; index += 1) {
    const item = context.sources[index], assigned = context.assignedSources[index], text = String(item?.text ?? ''), bytes = Buffer.byteLength(text, 'utf8'), sourceHash = hash(text).toUpperCase(), filename = item?.filename ? path.resolve(item.filename) : '', assignedPath = assigned ? path.resolve(assigned) : '', sourceKey = filename ? fileKey(filename) : '', assignedKey = assignedPath ? fileKey(assignedPath) : '', extension = path.extname(filename).toLowerCase(), canonicalSyntax = item?.syntax === 'zss' && extension === '.zss' || item?.syntax === 'cns' && extension === '.cns'; totalBytes += bytes;
    if (!filename || !assignedPath || sourceKey !== assignedKey || seenAssigned.has(assignedKey) || seenSources.has(sourceKey) || item.available !== true || item.dirty !== false || !canonicalSyntax || item.version !== null && item.version !== undefined && (!Number.isSafeInteger(item.version) || item.version < 0) || bytes > MAX_SOURCE_BYTES || totalBytes > MAX_TOTAL_SOURCE_BYTES || !/^[A-F0-9]{64}$/.test(String(item.sourceHash || '').toUpperCase()) || String(item.sourceHash).toUpperCase() !== sourceHash) return { error: 'The assigned-source inventory contains unavailable, dirty, stale, relabeled, duplicate, mismatched, noncanonical, or oversized evidence.' };
    seenAssigned.add(assignedKey); seenSources.add(sourceKey); sources.push({ filename, text, sourceHash, syntax: item.syntax, available: true, dirty: false, version: item.version ?? null });
  }
  const assignedSources = context.assignedSources.map(filename => path.resolve(filename)), defPath = context.defPath ? path.resolve(context.defPath) : '';
  const inventoryHash = semanticHash({ defPath, assignedSources, sources: sources.map(item => ({ filename: item.filename, sourceHash: item.sourceHash, syntax: item.syntax, available: item.available, dirty: item.dirty, version: item.version })), draftHash: projection.draftHash, inspectionHash: projection.selection?.inspectionHash || '' });
  const snapshot = deepFreeze({ inventoryComplete: true, clean: true, defPath, assignedSources, sources, targetBinding: { draftHash: projection.draftHash, inspectionHash: projection.selection?.inspectionHash || '', target: projection.target } });
  return { snapshot, sources, inventoryHash };
}
function collisionDestinationCandidates(evidence, projection) {
  const candidates = [], contact = projection.recipe?.family === 'contact', requiredKind = String(projection.recipe?.kind || '').toLowerCase(), stats = { assignedSources: evidence.sources.length, zssSources: 0, cnsSourcesExcluded: 0, staticStates: 0, dynamicStatesExcluded: 0, duplicateStateNumbers: 0, ambiguousStateDeclarations: 0, matchingControllers: 0, otherControllerKindsExcluded: 0, inexactControllersExcluded: 0, redirectedControllersExcluded: 0, matchingControllersOutsideStaticStates: 0 };
  for (let sourceIndex = 0; sourceIndex < evidence.sources.length; sourceIndex += 1) {
    const source = evidence.sources[sourceIndex]; if (source.syntax !== 'zss') { stats.cnsSourcesExcluded += 1; continue; } stats.zssSources += 1;
    const parsed = parseStateSource(source.text, source.filename, 'zss'), declarations = parsed.declarations || [], contactRecords = contact ? parseCollisionContactReferences(source.text, 'zss') : [], anchors = [], masked = maskSource(source.text, 'zss');
    if (declarations.length > MAX_STATES || contactRecords.length > MAX_CONTROLLERS) return { error: 'The destination inventory exceeds reviewed StateDef or controller bounds.', all: [], public: [], omitted: 0, stats };
    stats.staticStates += declarations.filter(item => !item.dynamic && Number.isSafeInteger(item.value)).length; stats.dynamicStatesExcluded += declarations.filter(item => item.dynamic || !Number.isSafeInteger(item.value)).length;
    const counts = new Map(); for (const declaration of declarations) if (!declaration.dynamic && Number.isSafeInteger(declaration.value)) counts.set(declaration.value, (counts.get(declaration.value) || 0) + 1); const duplicateNumbers = new Set([...counts].filter(([, count]) => count > 1).map(([value]) => value)); stats.duplicateStateNumbers += duplicateNumbers.size; stats.ambiguousStateDeclarations += declarations.filter(item => duplicateNumbers.has(item.value)).length;
    if (contact) for (const record of contactRecords) { if (record.label.toLowerCase() !== requiredKind) stats.otherControllerKindsExcluded += 1; else if (record.sourceExact !== true) stats.inexactControllersExcluded += 1; else if (record.redirect) stats.redirectedControllersExcluded += 1; else stats.matchingControllers += 1; }
    for (let index = 0; index < declarations.length; index += 1) anchors.push({ kind: 'state', index, start: source.text.lastIndexOf('\n', Math.max(0, declarations[index].start) - 1) + 1 });
    const maskedFunctions = /^[ \t]*function\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/gim; let functionMatch; while ((functionMatch = maskedFunctions.exec(masked))) anchors.push({ kind: 'function', start: functionMatch.index });
    anchors.sort((left, right) => left.start - right.start);
    for (const anchor of anchors) {
      if (anchor.kind !== 'state') continue;
      const declaration = declarations[anchor.index]; if (declaration.dynamic || !Number.isSafeInteger(declaration.value)) continue;
      const anchorPosition = anchors.indexOf(anchor), next = anchors[anchorPosition + 1], end = next?.start ?? source.text.length, matching = contact ? contactRecords.filter(record => record.sourceExact === true && !record.redirect && record.controllerStart >= anchor.start && record.controllerEnd <= end && record.label.toLowerCase() === requiredKind) : [null];
      for (let controllerIndex = 0; controllerIndex < matching.length; controllerIndex += 1) {
        const record = matching[controllerIndex], destination = { sourcePath: source.filename, sourceHash: source.sourceHash, sourceVersion: source.version, stateNumber: declaration.value, stateLine: declaration.line, stateCharacter: declaration.character, stateExpression: declaration.expression, ...(record ? { controller: { kind: record.label, start: record.controllerStart, end: record.controllerEnd, controllerHash: crypto.createHash('sha256').update(source.text.slice(record.controllerStart, record.controllerEnd), 'utf8').digest('hex').toUpperCase() } } : {}) }, line = record ? record.controllerLine + 1 : declaration.line + 1;
        const ambiguousState = duplicateNumbers.has(declaration.value); candidates.push({ id: `d${candidates.length}`, label: `${path.basename(source.filename)} · StateDef ${declaration.value}${ambiguousState ? ' · duplicate/ambiguous' : ''}${record ? ` · ${record.label}` : ''} · line ${line}`, source: path.basename(source.filename), stateNumber: declaration.value, ambiguousState, controller: record?.label || '', destination: deepFreeze(destination) });
        if (candidates.length > MAX_DESTINATION_CANDIDATES) return { error: `The exact destination inventory exceeds the ${MAX_DESTINATION_CANDIDATES}-candidate review cap.`, all: [], public: [], omitted: 0, stats };
      }
    }
  }
  stats.matchingControllersOutsideStaticStates = contact ? Math.max(0, stats.matchingControllers - candidates.length) : 0;
  return { all: candidates, public: candidates.slice(0, MAX_PUBLIC_DESTINATIONS).map(({ destination, ...item }) => item), omitted: Math.max(0, candidates.length - MAX_PUBLIC_DESTINATIONS), stats: deepFreeze(stats) };
}
function normalizedCollisionDraft(projection) {
  const recipe = projection.recipe || {}, fields = recipe.fields || {}, draft = { family: recipe.family, kind: recipe.kind };
  if (recipe.family === 'eligibility') { for (const key of ['attr', 'time', 'playerno', 'playerid', 'slot', 'stack']) if (fields[key] !== undefined) draft[key] = fields[key]; }
  if (recipe.family === 'contact') { for (const key of ['attr', 'reversalAttr', 'p2clsncheck', 'p2clsnrequire']) if (fields[key] !== undefined) draft[key] = fields[key]; }
  return deepFreeze(draft);
}
function exactPlainData(value, depth = 0) {
  if (depth > 12 || value === undefined || typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') return false;
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) return true;
  if (typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype && !Array.isArray(value)) return false;
  const descriptors = Object.getOwnPropertyDescriptors(value); if (Object.values(descriptors).some(item => !Object.prototype.hasOwnProperty.call(item, 'value'))) return false;
  return Object.values(descriptors).every(item => exactPlainData(item.value, depth + 1));
}
function exactCollisionApplyEnvelope(message) {
  if (!message || typeof message !== 'object' || Object.getPrototypeOf(message) !== Object.prototype) return { valid: false, request: null, token: undefined };
  const descriptors = Object.getOwnPropertyDescriptors(message), keys = Object.keys(descriptors).sort(); if (Object.values(descriptors).some(item => !Object.prototype.hasOwnProperty.call(item, 'value'))) return { valid: false, request: null, token: undefined };
  const request = descriptors.request?.value, token = descriptors.token?.value, valid = keys.length === 3 && keys[0] === 'request' && keys[1] === 'token' && keys[2] === 'type' && descriptors.type.value === 'applyCollisionDestination' && Number.isSafeInteger(request) && request >= 0 && typeof token === 'string';
  return { valid, request: Number.isSafeInteger(request) ? request : null, token };
}
function exactCollisionQueryApplyEnvelope(message) {
  if (!message || typeof message !== 'object' || utilTypes.isProxy(message) || Object.getPrototypeOf(message) !== Object.prototype) return { valid: false, request: null, token: undefined };
  const descriptors = Object.getOwnPropertyDescriptors(message), keys = ['type', 'request', 'token', 'action', 'propertyDraftHash', 'stateId', 'anchorId', 'inventoryBindingHash', 'planHash']; if (Object.values(descriptors).some(item => !Object.prototype.hasOwnProperty.call(item, 'value'))) return { valid: false, request: null, token: undefined };
  const value = key => descriptors[key]?.value, request = value('request'), token = value('token'), valid = exactObjectKeys(message, keys) && value('type') === 'applyCollisionQueryCondition' && Number.isSafeInteger(request) && request >= 0 && typeof token === 'string' && /^[a-f0-9]{48}$/.test(token) && Number.isSafeInteger(value('action')) && [value('propertyDraftHash'), value('stateId'), value('anchorId'), value('inventoryBindingHash'), value('planHash')].every(item => typeof item === 'string' && /^[A-F0-9]{64}$/.test(item));
  return { valid, request: Number.isSafeInteger(request) ? request : null, token, action: value('action'), propertyDraftHash: value('propertyDraftHash'), stateId: value('stateId'), anchorId: value('anchorId'), inventoryBindingHash: value('inventoryBindingHash'), planHash: value('planHash') };
}
function collisionExistingFieldId(occurrenceId, field, ordinal) { return semanticHash({ occurrenceId, ordinal, key: field.key, expressionHash: fieldAuthorityHash(field) }); }
function collisionExistingStateDestination(source, item) {
  const parsed = parseStateSource(source.text, source.filename, 'zss'), declarations = parsed.declarations || [], masked = maskSource(source.text, 'zss'), anchors = [];
  if (declarations.length > MAX_STATES) return { error: `The source exceeds the ${MAX_STATES}-StateDef review cap.` };
  for (let index = 0; index < declarations.length; index += 1) anchors.push({ kind: 'state', index, start: source.text.lastIndexOf('\n', Math.max(0, declarations[index].start) - 1) + 1 });
  const functionPattern = /^[ \t]*function\s+[A-Za-z_][A-Za-z0-9_]*\s*\(/gim; let match; while ((match = functionPattern.exec(masked))) anchors.push({ kind: 'function', start: match.index });
  anchors.sort((left, right) => left.start - right.start);
  const containing = anchors.map((anchor, index) => ({ ...anchor, end: anchors[index + 1]?.start ?? source.text.length })).filter(anchor => anchor.kind === 'state' && item.controllerStart >= anchor.start && item.controllerEnd <= anchor.end);
  if (containing.length !== 1) return { error: 'The selected controller is not inside one exact ordinary StateDef.' };
  const declaration = declarations[containing[0].index]; if (!declaration || declaration.dynamic || !Number.isSafeInteger(declaration.value)) return { error: 'The selected controller has no static StateDef declaration.' };
  if (declarations.filter(candidate => !candidate.dynamic && candidate.value === declaration.value).length !== 1) return { error: 'The selected StateDef number is duplicated.' };
  return { destination: deepFreeze({ sourcePath: source.filename, sourceHash: source.sourceHash, sourceVersion: source.version, stateNumber: declaration.value, stateLine: declaration.line, stateCharacter: declaration.character, stateExpression: declaration.expression, controller: { kind: item.controller, start: item.controllerStart, end: item.controllerEnd, controllerHash: crypto.createHash('sha256').update(source.text.slice(item.controllerStart, item.controllerEnd), 'utf8').digest('hex').toUpperCase() } }) };
}
function collisionExistingReplacement(projection, key) {
  const fields = projection.recipe?.fields || {}, family = projection.recipe?.family;
  const recipeKey = family === 'eligibility' ? key === 'clsn.group' ? 'group' : key === 'clsn.index' ? 'index' : key : key === 'reversal.attr' ? 'reversalAttr' : key;
  if (!Object.prototype.hasOwnProperty.call(fields, recipeKey) || family === 'contact' && key === 'p2clsnrequire' && fields[recipeKey] === 'None') return { present: false, value: '' };
  const value = fields[recipeKey]; if (key === 'stack') return { present: true, value: value ? '1' : '0' };
  return { present: true, value: typeof value === 'string' ? value : String(value) };
}
function projectCollisionExistingFields(occurrenceId, projection, parsedFields = [], itemFields = []) {
  const family = projection?.recipe?.family, allowlist = EXISTING_FIELD_ALLOWLISTS[family] || new Set(), supported = [];
  for (let rawOrdinal = 0; rawOrdinal < parsedFields.length; rawOrdinal += 1) {
    const source = parsedFields[rawOrdinal]; if (!allowlist.has(source.key)) continue;
    supported.push({ source, rawOrdinal });
  }
  const visible = supported.slice(0, MAX_PUBLIC_EXISTING_FIELDS), sourceById = new Map(), fields = visible.map(({ source, rawOrdinal }) => {
    const replacement = collisionExistingReplacement(projection, source.key), id = collisionExistingFieldId(occurrenceId, source, rawOrdinal), removable = !replacement.present && !['time', 'clsn.group', 'clsn.index'].includes(source.key) && !(family === 'contact' && !String(projection.recipe.kind).startsWith('Modify') && ['attr', 'reversal.attr'].includes(source.key));
    sourceById.set(id, source);
    return deepFreeze({ id, key: source.key, expression: source.expression, line: null, compatibility: itemFields[rawOrdinal]?.compatibility || '', canReplace: replacement.present, canRemove: removable });
  });
  return { fields, sourceById, omittedFields: Math.max(0, parsedFields.length - fields.length), unsupportedFields: Math.max(0, parsedFields.length - supported.length), cappedFields: Math.max(0, supported.length - fields.length) };
}
async function buildCollisionExistingPropertyReview(record, message = {}, services = {}) {
  const descriptors = message && typeof message === 'object' ? Object.getOwnPropertyDescriptors(message) : {}, accessor = Object.values(descriptors).some(item => !Object.prototype.hasOwnProperty.call(item, 'value')), wireMessage = {}; if (!accessor) for (const [key, descriptor] of Object.entries(descriptors)) if (key !== 'isCurrent') wireMessage[key] = descriptor.value;
  const allowedKeys = new Set(['type', 'request', 'reviewKind', 'occurrenceId', 'fieldId', 'editAction', 'action', 'elementIndex', 'groupKey', 'index', 'draft']), unknownKey = Object.keys(wireMessage).some(key => !allowedKeys.has(key));
  const safeMessage = !accessor && !unknownKey && exactPlainData(wireMessage) && (message.reviewKind === 'existing-field') && typeof message.occurrenceId === 'string' && /^[a-f0-9]{64}$/.test(message.occurrenceId) && (message.fieldId === undefined || typeof message.fieldId === 'string' && (!message.fieldId || /^[A-F0-9]{64}$/.test(message.fieldId))) && (message.editAction === undefined || message.editAction === 'replace' || message.editAction === 'remove') && Number.isSafeInteger(message.action) && Number.isSafeInteger(message.elementIndex) && message.elementIndex >= 0 && Number.isSafeInteger(message.index) && message.index >= 0 && (message.groupKey === 'clsn1' || message.groupKey === 'clsn2') && message.draft && Object.getPrototypeOf(message.draft) === Object.prototype ? message : null;
  if (!safeMessage) return { available: false, reason: 'The existing-field review request is malformed.', fields: [], plan: null };
  const property = await buildCollisionPropertyDraft(record, { action: message.action, elementIndex: message.elementIndex, groupKey: message.groupKey, index: message.index, draft: message.draft, isCurrent: message.isCurrent }, services), projection = property.projection;
  if (property.stale || typeof message.isCurrent === 'function' && !message.isCurrent()) return { stale: true };
  if (!projection || projection.status !== 'ready' || !['eligibility', 'contact'].includes(projection.recipe?.family)) return { projection, available: false, reason: projection?.recipe?.reason || 'This recipe cannot edit an existing reviewed field.', fields: [], plan: null };
  const workspace = services.workspace || vscode.workspace, document = await currentAirDocument(record, workspace), preAirText = document.getText(), contextBuilder = services.referenceContext || referenceContext, generation = Number(record.referenceContext?.generation || 0);
  if (sourceFingerprint(preAirText) !== property.airSourceFingerprint) return { projection, available: false, reason: 'The AIR source changed after the collision recipe was built.', fields: [], plan: null };
  const preContext = contextBuilder(record.data.airPath, preAirText, generation, record.referenceContext?.defPath || record.data.ownerDef || ''), evidence = collisionDestinationEvidence(preContext, projection);
  if (evidence.error) return { projection, available: false, reason: evidence.error, fields: [], plan: null };
  const index = buildAirActionUsageSnapshot({ ...preContext, airPath: record.data.airPath, airText: preAirText }), item = index.complete ? index.publicCollisions.items.find(candidate => candidate.id === message.occurrenceId) : null;
  if (!item) return { projection, available: false, reason: index.reason || 'The exact existing controller occurrence changed or disappeared.', fields: [], plan: null };
  const expectedCategory = projection.recipe.family === 'eligibility' ? 'eligibility-filtering' : 'contact-consumer';
  if (item.category !== expectedCategory || String(item.controller || '').toLowerCase() !== String(projection.recipe.kind || '').toLowerCase() || !item.relatedActions.includes(Number(message.action)) || !['same-state', 'conditional/dynamic'].includes(item.relation)) return { projection, available: false, reason: 'The selected controller is not an exact same-StateDef candidate for this Action and recipe.', fields: [], plan: null };
  const source = evidence.sources.find(candidate => fileKey(candidate.filename) === fileKey(item.sourcePath)); if (!source || source.syntax !== 'zss') return { projection, available: false, reason: 'The exact ZSS source is unavailable.', fields: [], plan: null };
  const records = projection.recipe.family === 'eligibility' ? parseCollisionEligibilityReferences(source.text, 'zss') : parseCollisionContactReferences(source.text, 'zss'), matching = records.filter(candidate => candidate.controllerStart === item.controllerStart && candidate.controllerEnd === item.controllerEnd && candidate.label.toLowerCase() === String(item.controller).toLowerCase());
  if (matching.length !== 1 || matching[0].sourceExact !== true || matching[0].available !== true || matching[0].redirect || (matching[0].fields || []).length > MAX_FIELDS) return { projection, available: false, reason: matching[0]?.reason || 'The existing controller is stale, dynamic, redirected, duplicated, malformed, or oversized.', fields: [], plan: null };
  const state = collisionExistingStateDestination(source, item); if (state.error) return { projection, available: false, reason: state.error, fields: [], plan: null };
  const projected = projectCollisionExistingFields(item.id, projection, matching[0].fields || [], item.fields || []), fields = projected.fields.map(field => deepFreeze({ ...field, line: source.text.slice(0, projected.sourceById.get(field.id).start).split(/\r?\n/).length, compatibility: field.compatibility || item.compatibility }));
  const selectedPublic = fields.find(field => field.id === message.fieldId) || null, selectedSource = selectedPublic ? projected.sourceById.get(selectedPublic.id) : null, action = message.editAction;
  let plan = null;
  if (selectedPublic && selectedSource && (action === 'replace' && selectedPublic.canReplace || action === 'remove' && selectedPublic.canRemove)) {
    const replacement = collisionExistingReplacement(projection, selectedSource.key), edit = deepFreeze(action === 'replace' ? { action, field: { key: selectedSource.key, start: selectedSource.start, end: selectedSource.end, expression: selectedSource.expression, expressionHash: fieldAuthorityHash(selectedSource) }, replacement: replacement.value } : { action, field: { key: selectedSource.key, start: selectedSource.start, end: selectedSource.end, expression: selectedSource.expression, expressionHash: fieldAuthorityHash(selectedSource) } });
    plan = (services.createAirCollisionExistingPropertyEditPlan || createAirCollisionExistingPropertyEditPlan)({ projection, snapshot: evidence.snapshot, destination: state.destination, edit });
  }
  if (typeof message.isCurrent === 'function' && !message.isCurrent()) return { stale: true };
  const postDocument = await currentAirDocument(record, workspace), postAirText = postDocument.getText(), postContext = contextBuilder(record.data.airPath, postAirText, generation, record.referenceContext?.defPath || record.data.ownerDef || ''), postEvidence = collisionDestinationEvidence(postContext, projection);
  if (postEvidence.error || postEvidence.inventoryHash !== evidence.inventoryHash || postAirText !== preAirText) return { projection, available: false, reason: 'The AIR or assigned-source inventory changed while reviewing the existing field.', fields: [], plan: null };
  const authorityInput = selectedPublic && plan?.status === 'ready' ? deepFreeze({ projection, snapshot: evidence.snapshot, destination: state.destination, plan, inventoryHash: evidence.inventoryHash, airSourceFingerprint: property.airSourceFingerprint, capabilityFingerprint: property.capabilityFingerprint, sourceWasOpen: source.version !== null, request: { reviewKind: 'existing-field', action: Number(message.action), elementIndex: Number(message.elementIndex), groupKey: message.groupKey === 'clsn2' ? 'clsn2' : 'clsn1', index: Number(message.index), occurrenceId: item.id, fieldId: selectedPublic.id, editAction: action, draft: normalizedCollisionDraft(projection) } }) : null;
  const reversalWarning = item.controllerPolicy?.reversal ? 'ReversalDef tests the whole Clsn1 group; the selected AIR box is context only, not an independent reversal owner or invulnerable target.' : '';
  return { projection, available: true, reason: fields.length ? 'Choose one exact reviewed field and Replace or Remove.' : 'This exact controller has no reviewed editable literal fields.', selectedOccurrenceId: item.id, selectedFieldId: selectedPublic?.id || '', fields, omittedFields: projected.omittedFields, unsupportedFields: projected.unsupportedFields, cappedFields: projected.cappedFields, controller: { label: item.label, file: item.file, line: item.line + 1, relation: item.relation, compatibility: item.compatibility }, warning: reversalWarning, plan, _authorityInput: authorityInput };
}
async function buildCollisionDestinationReview(record, message = {}, services = {}) {
  if (message.reviewKind === 'existing-field') return buildCollisionExistingPropertyReview(record, message, services);
  if (message.reviewKind !== undefined && message.reviewKind !== 'insert') return { available: false, reason: 'The collision review kind is unsupported.', candidates: [], omitted: 0, plan: null };
  const property = await buildCollisionPropertyDraft(record, { ...message, isCurrent: message.isCurrent }, services), projection = property.projection;
  if (property.stale || typeof message.isCurrent === 'function' && !message.isCurrent()) return { stale: true };
  if (!projection || projection.status !== 'ready' || !['eligibility', 'contact'].includes(projection.recipe?.family)) return { projection, available: false, reason: projection?.recipe?.reason || 'This recipe has no reviewed C11A destination plan.', candidates: [], omitted: 0, plan: null };
  const workspace = services.workspace || vscode.workspace, document = await currentAirDocument(record, workspace), preAirText = document.getText(), contextBuilder = services.referenceContext || referenceContext, generation = Number(record.referenceContext?.generation || 0);
  if (sourceFingerprint(preAirText) !== property.airSourceFingerprint) return { projection, available: false, reason: 'The AIR source changed after the collision recipe was built.', candidates: [], omitted: 0, plan: null };
  const preContext = contextBuilder(record.data.airPath, preAirText, generation, record.referenceContext?.defPath || record.data.ownerDef || ''), evidence = collisionDestinationEvidence(preContext, projection);
  if (evidence.error) return { projection, available: false, reason: evidence.error, candidates: [], omitted: 0, plan: null };
  const destinationId = typeof message.destinationId === 'string' ? message.destinationId : '', inventory = collisionDestinationCandidates(evidence, projection), chosen = inventory.all.find(item => item.id === destinationId), plan = chosen ? (services.createAirCollisionDestinationPlan || createAirCollisionDestinationPlan)({ projection, snapshot: evidence.snapshot, destination: chosen.destination }) : null;
  if (inventory.error) return { projection, available: false, reason: inventory.error, candidates: [], omitted: 0, stats: inventory.stats || null, plan: null };
  if (typeof message.isCurrent === 'function' && !message.isCurrent()) return { stale: true };
  const postDocument = await currentAirDocument(record, workspace), postAirText = postDocument.getText(), postContext = contextBuilder(record.data.airPath, postAirText, generation, record.referenceContext?.defPath || record.data.ownerDef || ''), postEvidence = collisionDestinationEvidence(postContext, projection);
  if (postEvidence.error || postEvidence.inventoryHash !== evidence.inventoryHash || postAirText !== preAirText) return { projection, available: false, reason: 'The AIR or assigned-source inventory changed while reviewing destinations.', candidates: [], omitted: 0, plan: null };
  const source = chosen ? evidence.sources.find(item => fileKey(item.filename) === fileKey(chosen.destination.sourcePath)) : null, authorityInput = chosen && plan?.status === 'ready' ? deepFreeze({ projection, snapshot: evidence.snapshot, destination: chosen.destination, plan, inventoryHash: evidence.inventoryHash, airSourceFingerprint: property.airSourceFingerprint, capabilityFingerprint: property.capabilityFingerprint, sourceWasOpen: source?.version !== null, request: { reviewKind: 'insert', action: Number(message.action), elementIndex: Number(message.elementIndex), groupKey: message.groupKey === 'clsn2' ? 'clsn2' : 'clsn1', index: Number(message.index), destinationId: chosen.id, draft: normalizedCollisionDraft(projection) } }) : null;
  return { projection, available: true, reason: inventory.public.length ? 'Choose an exact ZSS destination to review its non-writing proposal.' : 'No exact matching ZSS destination is available.', candidates: inventory.public, omitted: inventory.omitted, stats: inventory.stats, selectedId: chosen?.id || '', inventoryHash: evidence.inventoryHash, plan, _authorityInput: authorityInput };
}
function revokeCollisionDestinationApply(record) { if (record) record.destinationApplyAuthority = null; }
function invalidateRuntimeControllerReview(record) { if (!record) return; record.runtimeControllerEpoch = Number(record.runtimeControllerEpoch || 0) + 1; record.destinationEpoch = Number(record.destinationEpoch || 0) + 1; revokeCollisionDestinationApply(record); }
function invalidateCollisionDestinationContext(record, collisionChanged = false) { if (!record) return; if (collisionChanged) record.collisionEpoch = Number(record.collisionEpoch || 0) + 1; record.assistanceEpoch = Number(record.assistanceEpoch || 0) + 1; revokeCollisionAssistanceReview(record); record.propertyEpoch = Number(record.propertyEpoch || 0) + 1; record.runtimeControllerEpoch = Number(record.runtimeControllerEpoch || 0) + 1; record.destinationEpoch = Number(record.destinationEpoch || 0) + 1; record.queryConditionEpoch = Number(record.queryConditionEpoch || 0) + 1; revokeCollisionDestinationApply(record); }
function clearCollisionEvidence(record) {
  record.latestInspectionJob = null;
  record.collisionContext = null;
  record.collisionGeneration = Number(record.collisionGeneration || 0) + 1;
  record.collisionAuthorities.clear();
  record.hitRegionAuthorities.clear();
  record.consumedCollisionRoutes.clear();
  record.consumedHitRegionRoutes.clear();
}
function browserCollisionBinding(state = {}) { return { primaryView: state.primaryView, action: state.action, elementIndex: state.elementIndex, collisionGroup: state.collisionGroup, collisionSlot: state.collisionSlot, collisionMode: state.collisionMode, transformState: cleanTransformState(state.transformState), propertyState: state.propertyState || null, assistanceState: cleanAssistanceState(state.assistanceState) }; }
function queueCollisionDestinationReview(record, message, post, services = {}) {
  revokeCollisionDestinationApply(record); if (!Number.isSafeInteger(message?.request) || message.request < 0) return Promise.resolve(false); const request = message.request, epoch = Number(record.destinationEpoch || 0) + 1, collisionEpoch = Number(record.collisionEpoch || 0), propertyEpoch = Number(record.propertyEpoch || 0); record.destinationEpoch = epoch;
  record.destinationQueue = (record.destinationQueue || Promise.resolve()).catch(() => undefined).then(async () => {
    const current = () => record.destinationEpoch === epoch && record.collisionEpoch === collisionEpoch && record.propertyEpoch === propertyEpoch && record.panel.active && record.airSourceAvailable !== false;
    if (!current()) return false; const result = await buildCollisionDestinationReview(record, { ...message, isCurrent: current }, services); if (!current() || result.stale) return false;
    const authorityInput = result._authorityInput, binding = { airPath: record.data.airPath, defPath: record.referenceContext?.defPath ? path.resolve(record.referenceContext.defPath) : '', collisionEpoch, propertyEpoch, destinationEpoch: epoch, generation: Number(record.referenceContext?.generation || 0), inspectionHash: result.projection?.selection?.inspectionHash || '', draftHash: result.projection?.draftHash || '', capabilityFingerprint: authorityInput?.capabilityFingerprint || '' };
    const issued = authorityInput ? (services.issueAirCollisionApplyAuthority || issueAirCollisionApplyAuthority)({ ...authorityInput, binding }, services.applyToken) : null; record.destinationApplyAuthority = issued?.authority || null; const { _authorityInput, ...publicResult } = result; await post({ type: 'collisionDestinationReview', request, ...publicResult, applyAuthority: issued?.public || null }); return true;
  });
  return record.destinationQueue;
}
function currentApplyBinding(record, authority) {
  const source = authority.binding || {}, binding = { airPath: record.data.airPath, defPath: record.referenceContext?.defPath ? path.resolve(record.referenceContext.defPath) : '', collisionEpoch: Number(record.collisionEpoch || 0), destinationEpoch: Number(record.destinationEpoch || 0), generation: Number(record.referenceContext?.generation || 0), inspectionHash: source.inspectionHash, draftHash: source.draftHash, capabilityFingerprint: source.capabilityFingerprint };
  if (Object.prototype.hasOwnProperty.call(source, 'propertyEpoch')) binding.propertyEpoch = Number(record.propertyEpoch || 0);
  if (Object.prototype.hasOwnProperty.call(source, 'transformEpoch')) binding.transformEpoch = Number(record.transformEpoch || 0);
  if (Object.prototype.hasOwnProperty.call(source, 'runtimeControllerEpoch')) binding.runtimeControllerEpoch = Number(record.runtimeControllerEpoch || 0);
  for (const key of ['primaryView', 'collisionMode', 'action', 'elementIndex', 'groupKey', 'index']) if (Object.prototype.hasOwnProperty.call(source, key)) binding[key] = key === 'action' || key === 'elementIndex' || key === 'index' ? Number(source[key]) : record.browserState?.[key] ?? source[key];
  return binding;
}
async function rebuildCollisionApplyReview(record, authority, services = {}) {
  const builder = authority.reviewKind === 'runtime-controller-replace' ? buildRuntimeControllerReview : buildCollisionDestinationReview, review = await builder(record, authority.request, services), binding = currentApplyBinding(record, authority);
  return sameAirCollisionApplyReview(authority, review, binding) ? review : null;
}
async function rebuildCollisionQueryApplyReview(record, authority, services = {}) {
  if (!authority || authority.reviewKind !== 'query-condition-replace') return null;
  const request = authority.request, wire = { type: 'reviewCollisionQueryCondition', request: request.reviewRequest, phase: 'plan', action: request.action, elementIndex: request.elementIndex, groupKey: request.groupKey, index: request.index, draft: normalizedQueryDraft(authority.projection), stateId: request.stateId, anchorId: request.anchorId, review: true }, review = await buildCollisionQueryConditionReview(record, wire, services);
  if (!review?._authorityInput || review.status !== 'ready' || review.plan?.status !== 'ready') return null;
  const sealedInput = deepFreeze({ ...review._authorityInput, request: deepFreeze({ ...review._authorityInput.request, applyRequest: request.applyRequest }) }), sealedReview = { ...review, _authorityInput: sealedInput }, airDocument = await currentAirDocument(record, services.workspace || vscode.workspace), binding = queryConditionApplyBinding(record, sealedInput, wire, Number(record.queryConditionEpoch || 0), Number(record.destinationEpoch || 0), airDocument);
  return sameAirCollisionApplyReview(authority, sealedReview, binding) ? sealedReview : null;
}
async function applyCollisionQueryConditionReview(record, message, services = {}) {
  const envelope = exactCollisionQueryApplyEnvelope(message), authority = (services.consumeAirCollisionApplyAuthority || consumeAirCollisionApplyAuthority)(record, envelope.token);
  if (!authority) throw new Error('That query-condition Apply authority is invalid, stale, or already consumed. Review the AND condition again.');
  if (!envelope.valid || authority.reviewKind !== 'query-condition-replace' || envelope.request !== authority.request.applyRequest || envelope.action !== authority.request.action || envelope.propertyDraftHash !== authority.request.propertyDraftHash || envelope.stateId !== authority.request.stateId || envelope.anchorId !== authority.request.anchorId || envelope.inventoryBindingHash !== authority.request.inventoryBindingHash || envelope.planHash !== authority.request.planHash) throw new Error('The query-condition Apply request is malformed or no longer matches its consumed review.');
  if (record.destinationApplyBusy) throw new Error('Another reviewed connected-code edit is already being processed.');
  record.destinationApplyBusy = true;
  try {
    const workspace = services.workspace || vscode.workspace, window = services.window || vscode.window, sourcePath = path.normalize(path.resolve(authority.destination.sourcePath)), findOpen = () => exactOpenDocument(workspace, sourcePath);
    if (!record.panel.active || record.airSourceAvailable === false) throw new Error('The AIR browser is no longer active.');
    if (!await rebuildCollisionQueryApplyReview(record, authority, services)) throw new Error('The AIR, capability, query recipe, assigned sources, StateDef, condition, or reviewed plan changed before confirmation.');
    const beforePromptDocument = findOpen(); if (authority.sourceWasOpen ? !beforePromptDocument || beforePromptDocument.isDirty !== authority.sourceWasDirty || beforePromptDocument.version !== authority.destination.sourceVersion : Boolean(beforePromptDocument)) throw new Error('The condition source open/dirty/version state changed before confirmation.');
    const choice = 'Apply Reviewed AND Condition', detail = [`${path.basename(sourcePath)}\n${sourcePath}`, `StateDef ${authority.destination.stateNumber} · ${authority.plan.anchor.kind} · line ${authority.plan.anchor.line + 1}`, `Attach: ${authority.plan.query.text}`, `Before: ${authority.plan.anchor.condition}`, `After: ${authority.plan.patch.text}`, 'Original-first evaluation: the authored condition runs first; the collision query runs only when it passes.', authority.plan.query.kind === 'ClsnOverlap' ? 'ClsnOverlap tests a whole runtime collision family; the selected AIR box is browsing context.' : 'ProjClsnOverlap uses the reviewed projectile-list index; the selected AIR box is browsing context.', 'This edits authored ZSS code; it does not prove a live overlap or that this StateDef executes.', 'The authority is consumed on confirmation or cancellation. The extension will not explicitly save. One VS Code Undo is expected; VS Code Auto Save may persist the edit.'].join('\n\n'), confirmed = await window.showWarningMessage('Apply this exact reviewed AND condition to the source document?', { modal: true, detail }, choice);
    if (confirmed !== choice) return { request: envelope.request, action: authority.request.action, propertyDraftHash: authority.request.propertyDraftHash, stateId: authority.request.stateId, anchorId: authority.request.anchorId, inventoryBindingHash: authority.request.inventoryBindingHash, planHash: authority.request.planHash, status: 'cancelled', message: 'Query-condition edit cancelled. Review again to obtain a new one-use authority.' };
    const rebuilt = await rebuildCollisionQueryApplyReview(record, authority, services); if (!rebuilt) throw new Error('The AIR, capability, query recipe, assigned sources, StateDef, condition, or reviewed plan changed during confirmation.');
    const afterPromptDocument = findOpen(); if (authority.sourceWasOpen ? !afterPromptDocument || afterPromptDocument.isDirty !== authority.sourceWasDirty || afterPromptDocument.version !== authority.destination.sourceVersion : Boolean(afterPromptDocument)) throw new Error('The condition source open/dirty/version state changed during confirmation.');
    const document = authority.sourceWasOpen ? afterPromptDocument : await workspace.openTextDocument(sourcePath);
    if (record.destinationApplyAuthority !== null) throw new Error('A newer reviewed connected-code authority was issued while the closed condition source opened.');
    if (!document || fileKey(document.fileName) !== fileKey(sourcePath) || document.isClosed === true || document.isDirty !== (authority.sourceWasOpen && authority.sourceWasDirty) || !Number.isSafeInteger(document.version) || document.version < 0 || authority.sourceWasOpen && document.version !== authority.destination.sourceVersion) throw new Error('The exact reviewed condition source could not be opened without drift.');
    const currentAir = exactOpenDocument(workspace, record.data.airPath); if (!currentAir) throw new Error('The authoritative AIR document closed before the reviewed edit.'); const currentBinding = queryConditionApplyBinding(record, rebuilt._authorityInput, { ...authority.request, request: authority.request.reviewRequest }, Number(record.queryConditionEpoch || 0), Number(record.destinationEpoch || 0), currentAir);
    if (semanticHash(currentBinding) !== semanticHash(authority.binding)) throw new Error('The query-condition browser/session binding changed before the reviewed edit.');
    const before = document.getText(), beforeHash = hash(before).toUpperCase(), patch = authority.plan.patch;
    if (beforeHash !== authority.plan.hashes.before || beforeHash !== authority.destination.sourceHash || patch.start < 0 || patch.end <= patch.start || patch.end > before.length || before.slice(patch.start, patch.end) !== authority.plan.anchor.condition) throw new Error('The condition source bytes or anchor boundary no longer match the reviewed plan.');
    const after = before.slice(0, patch.start) + patch.text + before.slice(patch.end); if (hash(after).toUpperCase() !== authority.plan.hashes.after) throw new Error('The reviewed query-condition after-text hash is inconsistent.');
    const operation = deepFreeze({ schema: REVIEWED_WORKSPACE_PATCH_SCHEMA, version: 1, sourcePath, sourceWasOpen: authority.sourceWasOpen, documentVersion: authority.sourceWasOpen ? authority.destination.sourceVersion : null, sourceWasDirty: authority.sourceWasOpen ? authority.sourceWasDirty : false, beforeHash: authority.plan.hashes.before, afterHash: authority.plan.hashes.after, start: patch.start, end: patch.end, before: authority.plan.anchor.condition, replacement: patch.text, policy: 'replace' });
    try { await (services.applyReviewedWorkspacePatch || applyReviewedWorkspacePatch)(document, operation, { workspace, WorkspaceEdit: services.WorkspaceEdit || vscode.WorkspaceEdit, Range: services.Range || vscode.Range }); }
    catch (error) { if (error?.code === 'reviewed-workspace-patch:apply-rejected') throw new Error('VS Code rejected the reviewed query-condition edit. No success is claimed.'); if (error?.code === 'reviewed-workspace-patch:postcondition') throw new Error('The editor result differs from the reviewed query-condition plan. Use ordinary editor review/Undo as appropriate; no rollback is claimed.'); if (error?.code === 'reviewed-workspace-patch:offset-mismatch') throw new Error('The reviewed condition no longer maps to one exact editor range.'); throw error; }
    record.queryConditionEpoch = Number(record.queryConditionEpoch || 0) + 1; record.destinationEpoch = Number(record.destinationEpoch || 0) + 1; revokeCollisionDestinationApply(record);
    return { request: envelope.request, action: authority.request.action, propertyDraftHash: authority.request.propertyDraftHash, stateId: authority.request.stateId, anchorId: authority.request.anchorId, inventoryBindingHash: authority.request.inventoryBindingHash, planHash: authority.request.planHash, status: 'applied', message: 'Applied the exact reviewed AND condition to the editor. The extension did not explicitly save; VS Code Auto Save may persist it. One VS Code Undo is expected.' };
  } finally { record.destinationApplyBusy = false; }
}
async function applyCollisionDestinationReview(record, token, services = {}) {
  const authority = (services.consumeAirCollisionApplyAuthority || consumeAirCollisionApplyAuthority)(record, token);
  if (!authority) throw new Error('That collision Apply authority is invalid, stale, or already consumed. Review the destination again.');
  if (record.destinationApplyBusy) throw new Error('Another reviewed collision edit is already being processed.');
  record.destinationApplyBusy = true;
  try {
    const workspace = services.workspace || vscode.workspace, window = services.window || vscode.window, sourcePath = authority.destination.sourcePath, findOpen = () => workspace.textDocuments.find(item => !item.isClosed && fileKey(item.fileName) === fileKey(sourcePath));
    if (!record.panel.active || record.airSourceAvailable === false) throw new Error('The AIR browser is no longer active.');
    if (!await rebuildCollisionApplyReview(record, authority, services)) throw new Error('The AIR, capability, collision selection, recipe, source inventory, destination, or reviewed plan changed before confirmation.');
    const beforePromptDocument = findOpen(); if (authority.sourceWasOpen ? !beforePromptDocument || beforePromptDocument.isDirty !== authority.sourceWasDirty || beforePromptDocument.version !== authority.destination.sourceVersion : Boolean(beforePromptDocument)) throw new Error('The destination document open/dirty/version state changed before confirmation.');
    const existingField = authority.reviewKind === 'existing-field', runtimeController = authority.reviewKind === 'runtime-controller-replace', fieldLabel = existingField ? ` · field ${authority.plan.fieldAuthority.key} · ${authority.plan.operation.kind === 'remove-existing-field' ? 'Remove' : 'Replace'}` : '', conditional = (authority.plan.limitations || []).find(item => /conditional|runtime ownership/i.test(item)), reversal = /reversal/i.test(authority.destination.controller?.kind || '') ? 'ReversalDef tests the whole Clsn1 group; the selected AIR box is context only and is not an independent reversal owner or invulnerable target.' : '', operationLabel = runtimeController ? `Replace existing ${authority.destination.controller?.kind || 'runtime collision'} controller body` : `${authority.plan.operation.kind}: ${(authority.plan.operation.fields || []).join(', ') || 'reviewed edit'}`, choice = 'Apply Reviewed Diff', detail = [`${path.basename(sourcePath)}\n${sourcePath}`, `StateDef ${authority.destination.stateNumber}${authority.destination.controller ? ` · ${authority.destination.controller.kind}` : ''}${fieldLabel}`, operationLabel, conditional || '', reversal, authority.plan.preview.diff, 'The extension will not explicitly save. One VS Code Undo is expected; VS Code Auto Save may persist this edit to disk.'].filter(Boolean).join('\n\n'), confirmed = await window.showWarningMessage('Apply this exact reviewed collision diff to the source document?', { modal: true, detail }, choice);
    if (confirmed !== choice) return { status: 'cancelled', message: 'Collision edit cancelled. Review again to obtain a new one-use authority.' };
    if (!await rebuildCollisionApplyReview(record, authority, services)) throw new Error('The AIR, capability, collision selection, recipe, source inventory, destination, or reviewed plan changed during confirmation.');
    const afterPromptDocument = findOpen(); if (authority.sourceWasOpen ? !afterPromptDocument || afterPromptDocument.isDirty !== authority.sourceWasDirty || afterPromptDocument.version !== authority.destination.sourceVersion : Boolean(afterPromptDocument)) throw new Error('The destination document open/dirty/version state changed during confirmation.');
    const document = authority.sourceWasOpen ? afterPromptDocument : await workspace.openTextDocument(sourcePath);
    if (!document || fileKey(document.fileName) !== fileKey(sourcePath) || document.isDirty !== (authority.sourceWasOpen && authority.sourceWasDirty) || !Number.isSafeInteger(document.version) || document.version < 0) throw new Error('The exact reviewed destination document could not be opened.');
    if (authority.sourceWasOpen && document.version !== authority.destination.sourceVersion) throw new Error('The destination document version changed before the reviewed edit.');
    const before = document.getText(), sourceHash = hash(before).toUpperCase(), insertion = runtimeController ? authority.plan.replacement : authority.plan.insertion;
    if (sourceHash !== authority.destination.sourceHash || sourceHash !== authority.plan.hashes.before || insertion.start < 0 || insertion.end < insertion.start || insertion.end > before.length || (existingField || runtimeController) && insertion.end <= insertion.start || !existingField && !runtimeController && insertion.start !== insertion.end) throw new Error('The destination bytes or edit boundary no longer match the reviewed plan.');
    const expected = before.slice(0, insertion.start) + insertion.text + before.slice(insertion.end), expectedHash = hash(expected).toUpperCase(); if (expectedHash !== authority.plan.hashes.after || !runtimeController && expectedHash !== authority.plan.operation.proposedTextHash) throw new Error('The reviewed after-text hash is inconsistent.');
    const operation = deepFreeze({ schema: REVIEWED_WORKSPACE_PATCH_SCHEMA, version: 1, sourcePath: path.normalize(path.resolve(sourcePath)), sourceWasOpen: authority.sourceWasOpen, documentVersion: authority.sourceWasOpen ? authority.destination.sourceVersion : null, sourceWasDirty: authority.sourceWasOpen ? authority.sourceWasDirty : false, beforeHash: authority.plan.hashes.before, afterHash: authority.plan.hashes.after, start: insertion.start, end: insertion.end, before: before.slice(insertion.start, insertion.end), replacement: insertion.text, policy: !existingField && !runtimeController ? 'insert' : insertion.text ? 'replace' : 'remove' });
    try { await (services.applyReviewedWorkspacePatch || applyReviewedWorkspacePatch)(document, operation, { workspace, WorkspaceEdit: services.WorkspaceEdit || vscode.WorkspaceEdit, Range: services.Range || vscode.Range }); }
    catch (error) {
      if (error?.code === 'reviewed-workspace-patch:apply-rejected') throw new Error('VS Code rejected the reviewed editor edit. No success is claimed.');
      if (error?.code === 'reviewed-workspace-patch:postcondition') throw new Error('The editor result differs from the reviewed after-text. The authority was invalidated; use ordinary editor review/Undo as appropriate.');
      if (error?.code === 'reviewed-workspace-patch:offset-mismatch') throw new Error('The reviewed edit no longer maps to one exact editor range.');
      throw error;
    }
    record.destinationEpoch = Number(record.destinationEpoch || 0) + 1; revokeCollisionDestinationApply(record);
    return { status: 'applied', message: `Applied the exact reviewed ${runtimeController ? 'runtime-controller replacement' : existingField ? 'field edit' : 'insertion'} to the editor. The extension did not explicitly save; VS Code Auto Save may persist it. One VS Code Undo is expected.` };
  } finally { record.destinationApplyBusy = false; }
}

async function openCollisionSourceRoute(record, route, services = {}) {
  const workspace = services.workspace || vscode.workspace, window = services.window || vscode.window, Range = services.Range || vscode.Range, validate = services.validateAirCollisionSourceRoute || validateAirCollisionSourceRoute, token = String(route || '');
  if (!/^[0-9a-f]{48}$/.test(token) || record.consumedCollisionRoutes?.has(token)) throw new Error('That exact collision route is invalid or was already used. Refresh Collisions and try again.');
  const authority = record.collisionAuthorities?.get(token), generation = Number(record.collisionGeneration || 0);
  record.consumedCollisionRoutes ||= new Set(); record.consumedCollisionRoutes.add(token); record.collisionAuthorities?.delete(token);
  if (!authority || authority.generation !== generation || !record.panel.active) throw new Error('The AIR Action, element, or collision snapshot changed. Refresh Collisions before navigating.');
  const pre = await buildCollisionInspection(record, { action: authority.requestedAction, elementIndex: authority.elementIndex, advance: false, issueRoutes: false }, services);
  const document = await currentAirDocument(record, workspace);
  const context = { airPath: record.data.airPath, airVersion: document.version, generation, sourceFingerprint: pre.inspection.sourceFingerprint, capabilityFingerprint: pre.inspection.capabilityFingerprint };
  if (!validate(authority, pre.inspection, context)) throw new Error('The AIR source or engine capability changed. Nothing stale was selected.');
  const start = authority.sourceRange.start, end = authority.sourceRange.end, selection = new Range(start.line, start.character, end.line, end.character), editor = await showSourceBeside(record, document, { selection }, { ...services, window });
  const postDocument = await currentAirDocument(record, workspace), post = await buildCollisionInspection(record, { action: authority.requestedAction, elementIndex: authority.elementIndex, advance: false, issueRoutes: false }, services), finalContext = { airPath: record.data.airPath, airVersion: postDocument.version, generation: Number(record.collisionGeneration || 0), sourceFingerprint: post.inspection.sourceFingerprint, capabilityFingerprint: post.inspection.capabilityFingerprint };
  if (record.panel.visible === false || Number(record.collisionGeneration || 0) !== generation || fileKey(postDocument.fileName) !== fileKey(record.data.airPath) || !validate(authority, post.inspection, finalContext) || !editor?.document || fileKey(editor.document.fileName) !== fileKey(record.data.airPath)) throw new Error('The AIR source, capability, or collision selection changed during navigation. Nothing stale was selected.');
  editor.selection = selection; if (typeof editor.revealRange === 'function') editor.revealRange(selection);
  services.sourceOpened?.(authority);
  return editor;
}

async function openHitRegionSourceRoute(record, route, services = {}) {
  const workspace = services.workspace || vscode.workspace, window = services.window || vscode.window, Range = services.Range || vscode.Range, contextBuilder = services.referenceContext || referenceContext, token = String(route || '');
  if (!/^[0-9a-f]{48}$/.test(token) || record.consumedHitRegionRoutes?.has(token)) throw new Error('That exact hit-region source route is invalid or was already used. Refresh the selected collision box and try again.');
  const authority = record.hitRegionAuthorities?.get(token), generation = Number(record.collisionGeneration || 0);
  record.consumedHitRegionRoutes ||= new Set(); record.consumedHitRegionRoutes.add(token); record.hitRegionAuthorities?.delete(token);
  if (!authority || authority.generation !== generation || !record.panel.active) throw new Error('The selected collision box or source inventory changed. Refresh before navigating.');
  const rebuild = async () => {
    const airDocument = await currentAirDocument(record, workspace), context = contextBuilder(record.data.airPath, airDocument.getText(), Number(record.referenceContext?.generation || 0), record.referenceContext?.defPath || record.data.ownerDef || ''), result = await buildCollisionInspection(record, { action: authority.selectedBox.action, elementIndex: authority.selectedBox.elementIndex, groupKey: authority.selectedBox.groupKey, slot: authority.selectedBox.effectiveSlot, advance: false, issueRoutes: false }, { ...services, workspace, hitRegionContext: context });
    const row = validateHitRegionSourceAuthority(authority, result.hitRegionSelection);
    return { airDocument, context, result, row };
  };
  const before = await rebuild();
  if (!before.row || Number(record.collisionGeneration || 0) !== generation) throw new Error('The selected collision box, assigned sources, or hit-region evidence changed. Nothing stale was selected.');
  const document = await workspace.openTextDocument(authority.source.filename);
  if (hash(document.getText()) !== authority.source.sourceHash || document.getText().slice(authority.source.start, authority.source.end) !== before.context.sources.find(item => fileKey(item.filename) === fileKey(authority.source.filename))?.text.slice(authority.source.start, authority.source.end)) throw new Error('The exact hit-region source changed while opening. Nothing stale was selected.');
  const selection = document.positionAt ? new Range(document.positionAt(authority.source.start), document.positionAt(authority.source.end)) : new Range(authority.source.line, 0, authority.source.line, 0), editor = await showSourceBeside(record, document, { selection }, { ...services, window }), after = await rebuild();
  if (!after.row || Number(record.collisionGeneration || 0) !== generation || !editor?.document || fileKey(editor.document.fileName) !== fileKey(authority.source.filename) || hash(editor.document.getText()) !== authority.source.sourceHash) throw new Error('The selected collision box or exact hit-region source changed during navigation. Nothing stale was selected.');
  editor.selection = selection; if (typeof editor.revealRange === 'function') editor.revealRange(selection);
  services.sourceOpened?.(authority);
  return editor;
}

const EXACT_SOURCE_OPENERS = new Map([
  ['openReference', { open: openReferenceRoute, authorities: 'referenceAuthorities', consumed: 'consumedReferences', generation: record => record.referenceContext?.generation }],
  ['openCharacterContextReference', { open: openCharacterContextRoute, authorities: 'characterContextAuthorities', consumed: 'consumedCharacterContextRoutes', generation: record => record.characterContextGeneration }],
  ['openCollisionSource', { open: openCollisionSourceRoute, authorities: 'collisionAuthorities', consumed: 'consumedCollisionRoutes', generation: record => record.collisionGeneration }],
  ['openHitRegionSource', { open: openHitRegionSourceRoute, authorities: 'hitRegionAuthorities', consumed: 'consumedHitRegionRoutes', generation: record => record.collisionGeneration }]
]);
const exactSourceCompletions = new WeakMap();
const EXACT_SOURCE_RECOVERY = 'Reopen this AIR Browser to rebuild its source links.';
const EXACT_SOURCE_STALE = `This exact source link changed or was already used. ${EXACT_SOURCE_RECOVERY}`;

function exactSourceRows(record) {
  const rows = [];
  for (const opener of EXACT_SOURCE_OPENERS.values()) {
    const authorities = record[opener.authorities];
    const completions = exactSourceCompletions.get(authorities);
    if (completions && completions.generation === opener.generation(record)) rows.push(...completions.rows.values());
  }
  return rows;
}

async function completeExactSourceOpen(record, message, post, currentBinding, canOpen, services = {}) {
  const { type: sourceType, route, request } = message, opener = EXACT_SOURCE_OPENERS.get(sourceType);
  if (typeof request !== 'string' || !/^[a-f0-9]{32}$/.test(request) || typeof route !== 'string' || !/^[a-f0-9]{48}$/.test(route)) return;
  const authorities = record[opener.authorities], generation = opener.generation(record);
  let completions = exactSourceCompletions.get(authorities);
  const prior = completions && completions.generation === generation ?
    [...completions.rows.values()].find(entry => entry.replacement === route) : null;
  const row = prior?.row || route;
  if (!canOpen || !authorities?.has(route)) {
    return post({ type: 'exactSourceResult', sourceType, request, route, row, replacement: '', reason: EXACT_SOURCE_STALE });
  }
  if (!completions || completions.generation !== generation) {
    completions = { generation, rows: new Map() };
    exactSourceCompletions.set(authorities, completions);
  }
  // A replacement inherits the original projected row. Only an actually
  // issued route can add an entry, so redraw history is bounded by projection.
  completions.rows.set(row, { sourceType, row, route, pending: true });
  const consumed = record[opener.consumed], state = { ...record.browserState };
  const sameSelection = () => ['primaryView', 'action', 'elementIndex', 'collisionGroup', 'collisionSlot']
    .every(key => record.browserState?.[key] === state[key]);
  let proof, replacement = '', reason = '';
  try {
    await opener.open(record, route, { ...services, sourceOpened: authority => { proof = authority; } });
    if (proof && currentBinding() && record[opener.authorities] === authorities && opener.generation(record) === generation && sameSelection()) {
      replacement = crypto.randomBytes(24).toString('hex');
      authorities.set(replacement, Object.hasOwn(proof, 'route') ? deepFreeze({ ...proof, route: replacement }) : proof);
    } else reason = EXACT_SOURCE_STALE;
  } catch (error) {
    reason = typeof error?.message === 'string' && error.message ? `${error.message.slice(0, 320)} ${EXACT_SOURCE_RECOVERY}` : EXACT_SOURCE_STALE;
  } finally {
    // Older replacement tokens have no whitelist entry. Keep the original
    // one-use tombstone without retaining a new token for every repeat open.
    if (prior) consumed?.delete(route);
  }
  const result = { sourceType, row, route, replacement, reason };
  completions.rows.set(row, result);
  return post({ type: 'exactSourceResult', request, ...result });
}

function enhanceBrowserUx(markup) {
  return markup
    .replace('vscode.setState({airPath:model.airPath', 'vscode.setState({...vscode.getState(),airPath:model.airPath')
    .replace('<button id="browserUndo" title="Undo the last edit in the focused file">↶ Undo</button>', '<button id="browserUndo" aria-describedby="browserHistoryStatus" title="Focus the exact AIR source and undo there" aria-label="Undo AIR" data-ikm-action-icon="↶"><span data-ikm-action-label>Undo AIR</span></button>')
    .replace('<button id="browserRedo" title="Redo the last edit in the focused file">↷ Redo</button>', '<button id="browserRedo" aria-describedby="browserHistoryStatus" title="Focus the exact AIR source and redo there" aria-label="Redo AIR" data-ikm-action-icon="↷"><span data-ikm-action-label>Redo AIR</span></button><span id="browserHistoryStatus" class="muted" role="status" aria-live="polite">Undo/Redo targets the exact AIR source editor, not whichever file was previously focused.</span>')
    .replace('Overlay exact authored AIR elements in the main viewer. Show and Move are independent;', 'Overlay exact authored AIR elements in the main viewer using their source/default palette. Show and Move are independent;')
    .replace("if(!alignmentProjection){alignmentStatus.textContent='Add an exact AIR element or enable adjacent onion layers.';return}", "if(!alignmentProjection){for(const id of ['alignmentApplyMove','alignmentNudgeLeft','alignmentNudgeUp','alignmentNudgeDown','alignmentNudgeRight']){const button=document.getElementById(id);if(button)button.disabled=true}if(!alignmentStatus.dataset.error)alignmentStatus.textContent='Add an exact AIR element or enable adjacent onion layers.';return}delete alignmentStatus.dataset.error;")
    .replace("alignmentProjection.moveTargetKeys.length+' move target(s) · preview only'", "(document.getElementById('alignmentApplyMove').disabled=!alignmentProjection.moveTargetKeys.length,document.getElementById('alignmentNudgeLeft').disabled=!alignmentProjection.moveTargetKeys.length,document.getElementById('alignmentNudgeUp').disabled=!alignmentProjection.moveTargetKeys.length,document.getElementById('alignmentNudgeDown').disabled=!alignmentProjection.moveTargetKeys.length,document.getElementById('alignmentNudgeRight').disabled=!alignmentProjection.moveTargetKeys.length,alignmentProjection.moveTargetKeys.length+' move target(s) · '+(alignmentPreview?alignmentPreview.drawn+' drawn · '+alignmentPreview.missing+' sprites unavailable · '+alignmentPreview.palette+' palette':'preview pending'))")
    .replace("alignmentProjection=message.projection||null;if(message.error)alignmentStatus.textContent=message.error;renderAlignment()", "alignmentProjection=message.projection||null;alignmentPreview=message.preview||null;if(message.error){alignmentStatus.dataset.error='true';alignmentStatus.textContent=message.error}else delete alignmentStatus.dataset.error;renderAlignment();if(message.error)alignmentStatus.textContent=message.error")
    .replace("document.getElementById('alignmentApplyMove').onclick=()=>{const dx=Number(document.getElementById('alignmentDeltaX').value),dy=Number(document.getElementById('alignmentDeltaY').value);alignmentStatus.textContent='Review the exact move in the confirmation dialog.';vscode.postMessage({type:'alignmentMove',request:++alignmentRequest,dx,dy,...alignmentEnvelope()})}", "function applyAlignmentDelta(dx,dy){document.getElementById('alignmentDeltaX').value=String(dx);document.getElementById('alignmentDeltaY').value=String(dy);alignmentStatus.textContent='Review the exact move in the confirmation dialog.';vscode.postMessage({type:'alignmentMove',request:++alignmentRequest,dx,dy,...alignmentEnvelope()})}document.getElementById('alignmentApplyMove').onclick=()=>applyAlignmentDelta(Number(document.getElementById('alignmentDeltaX').value),Number(document.getElementById('alignmentDeltaY').value));for(const [id,dx,dy] of [['alignmentNudgeLeft',-1,0],['alignmentNudgeUp',0,-1],['alignmentNudgeDown',0,1],['alignmentNudgeRight',1,0]])document.getElementById(id).onclick=event=>applyAlignmentDelta(dx*(event.shiftKey?10:1),dy*(event.shiftKey?10:1));alignmentLayers.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)||event.target.matches('input,textarea,select,[contenteditable=true]'))return;event.preventDefault();const step=event.shiftKey?10:1;applyAlignmentDelta(event.key==='ArrowLeft'?-step:event.key==='ArrowRight'?step:0,event.key==='ArrowUp'?-step:event.key==='ArrowDown'?step:0)})")
    .replace('<div class="tabs"><button data-primary="actions">Actions</button><button data-primary="collisions">Collisions</button><button data-primary="references">References</button></div>', '<div class="tabs" role="tablist" aria-label="AIR browser view"><button id="airBrowserActionsTab" role="tab" aria-controls="actionsPanel" data-primary="actions" title="Browse and manage AIR Actions">Actions</button><button id="airBrowserSpritesTab" role="tab" aria-controls="spriteExplorer" data-primary="sprites" title="Choose connected SFF sprites for AIR animations">SFF Sprites</button><button id="airBrowserLayersTab" role="tab" aria-controls="alignmentLayers" data-primary="layers" title="Overlay exact AIR elements for visual alignment">Alignment Layers</button><button id="airBrowserCollisionsTab" role="tab" aria-controls="collisions" data-primary="collisions" title="Inspect and work with collision boxes">Collision boxes</button><button id="airBrowserReferencesTab" role="tab" aria-controls="references" data-primary="references" title="Find state code that uses these Actions or collision features">Code connections</button></div>')
    .replace('<div id="actionControls">', '<section id="actionsPanel" role="tabpanel" aria-labelledby="airBrowserActionsTab"><div id="actionControls">')
    .replace('<div class="list mode-combined" id="list"></div>', '<div class="list mode-combined" id="list"></div></section><section class="sprite-explorer hidden" id="spriteExplorer" role="tabpanel" aria-labelledby="airBrowserSpritesTab"><div class="purpose"><b>SFF Sprite Explorer</b><span data-ikm-help="Building an AIR action from sprites">Select sprites in playback order, then create a new animation or append them to the current Action.</span></div><div class="sprite-filters"><label>Find group<input id="spriteGroupFilter" type="search" placeholder="Filter groups"></label><label>Group <select id="spriteGroup"></select></label><label>Find sprite<input id="spriteFilter" type="search" placeholder="Filter group,index, name or status"></label><label>Review <select id="spriteReviewFilter"><option value="all">All review statuses</option><option value="unreviewed">Unreviewed</option><option value="favorite">Favorite</option><option value="approved">Approved</option><option value="axis">Axis</option><option value="classification">Classification</option><option value="layer">Layer</option><option value="archive">Archive</option></select></label></div><div class="manage"><label>View <select id="spriteView"><option value="grid">Thumbnails</option><option value="list">List</option></select></label><label class="sprite-thumb-toggle"><input id="spriteShowThumbs" type="checkbox" checked> Thumbnails</label><label>Thumbnail size <input id="spriteThumbSize" type="range" min="32" max="112" step="8" value="56"></label><button id="spriteSelectGroup">Select Visible</button><button id="spriteClear">Clear</button></div><div class="manage"><button id="spriteCreate">Create New Animation…</button><button id="spriteAppend">Append to Current Action…</button><span id="spriteStatus" class="status muted" role="status" aria-live="polite"></span></div><div id="spriteList" class="sprite-list"></div></section><dialog id="spriteAnimationDialog" aria-labelledby="spriteDialogTitle" aria-describedby="spriteDialogSummary"><form method="dialog"><h2 id="spriteDialogTitle">Create Animation from SFF Sprites</h2><p id="spriteDialogSummary" class="muted"></p><div class="sprite-dialog-fields"><label id="spriteActionLabel">Action number<input id="spriteActionNumber" type="number" step="1"></label><button id="spriteNextFree" type="button">Use Next Free</button><label id="spriteCommentLabel">Name / source comment<input id="spriteComment" maxlength="160"></label><label>Time in ticks<input id="spriteTime" type="number" min="-1" step="1" value="4"></label></div><b>Exact AIR text to add</b><pre id="spritePreview"></pre><p id="spriteDialogStatus" class="muted" role="status" aria-live="polite"></p><div class="manage"><button id="spriteReview" type="button">Review & Create</button><button id="spriteDialogCancel" type="button">Cancel</button></div></form></dialog>')
    .replace('<section class="collisions hidden" id="collisions">', '<section class="alignment-layers hidden" id="alignmentLayers" role="tabpanel" aria-labelledby="airBrowserLayersTab"><div class="purpose"><b>Alignment Layers</b><span>Overlay exact authored AIR elements in the main viewer using their source/default palette. Show and Move are independent; applying a move is one reviewed, undoable AIR edit.</span></div><div class="alignment-controls"><label>Reference Action<select id="alignmentAction"></select></label><label>Element<input id="alignmentElement" type="number" min="1" step="1" value="1"></label><button id="alignmentAdd">Add element</button><label>Onion before<select id="alignmentBefore"><option>0</option><option>1</option><option>2</option><option>3</option><option>4</option></select></label><label>Onion after<select id="alignmentAfter"><option>0</option><option>1</option><option>2</option><option>3</option><option>4</option></select></label></div><div class="manage"><button id="alignmentSelectVisible">Select visible</button><button id="alignmentBaseOnly">Base only</button><button id="alignmentClear">Remove added layers</button><button id="alignmentRefresh">Refresh preview</button><button id="alignmentTickOnion" title="Open the live AIR viewer with previous, next, or pinned tick onion controls">Tick onion preview…</button></div><div class="alignment-controls"><label>X delta<input id="alignmentDeltaX" type="number" min="-4096" max="4096" step="1" value="0"></label><label>Y delta<input id="alignmentDeltaY" type="number" min="-4096" max="4096" step="1" value="0"></label><button id="alignmentApplyMove">Review & move selected…</button><span id="alignmentStatus" class="status muted" role="status" aria-live="polite"></span></div><div id="alignmentLayerList" class="alignment-layer-list"></div></section><section class="collisions hidden" id="collisions" role="tabpanel" aria-labelledby="airBrowserCollisionsTab" aria-label="Collision box tools"><div class="purpose"><b>Collision boxes</b><span><strong>Clsn1</strong> is an attack/reversal box; <strong>Clsn2</strong> is a hurt/contact box. Choose a frame and task below.</span></div>')
    .replace('<button id="alignmentApplyMove">Review & move selected…</button>', '<span class="alignment-nudges" role="group" aria-label="Nudge selected layers"><button id="alignmentNudgeLeft" title="Nudge left; hold Shift for 10" aria-label="Nudge left" data-ikm-action-icon="←"><span data-ikm-action-label>Nudge left</span></button><button id="alignmentNudgeUp" title="Nudge up; hold Shift for 10" aria-label="Nudge up" data-ikm-action-icon="↑"><span data-ikm-action-label>Nudge up</span></button><button id="alignmentNudgeDown" title="Nudge down; hold Shift for 10" aria-label="Nudge down" data-ikm-action-icon="↓"><span data-ikm-action-label>Nudge down</span></button><button id="alignmentNudgeRight" title="Nudge right; hold Shift for 10" aria-label="Nudge right" data-ikm-action-icon="→"><span data-ikm-action-label>Nudge right</span></button></span><button id="alignmentApplyMove">Review &amp; move selected…</button>')
    .replace('<div class="muted" id="collisionSummary" style="padding:8px"></div>', '<div class="hit-region-summary"><div class="muted" id="collisionSummary" style="padding:8px"></div><button id="hitRegionBadge" class="badge hidden" title="Open selected-box meaning in Code connections" aria-label="Open selected collision box meaning in Code connections">Region ?</button></div>')
    .replace('<option value="clsn1">Clsn1</option><option value="clsn2">Clsn2</option>', '<option value="clsn1">Clsn1 · attack</option><option value="clsn2">Clsn2 · hurt</option>')
    .replace('<b>Authored AIR evidence</b><div id="collisionAuthored">', '<b>AIR text</b><p class="muted">The exact block and coordinates written in this AIR file.</p><div id="collisionAuthored">')
    .replace('<b>Parsed AIR collision preview</b><div class="muted">Pre-runtime target projection; runtime additions are not applied.</div>', '<b>Effective AIR boxes</b><p class="muted">How the selected engine target reads those boxes before state-code changes.</p>')
    .replace('<b>Runtime additions</b><div id="collisionRuntime">', '<b>State-code changes</b><p class="muted">OverrideClsn / TransformClsn plans outside AIR. This panel does not simulate a live match.</p><div id="collisionRuntime">')
    .replace('<section class="references hidden" id="references">', '<section class="references hidden" id="references" role="tabpanel" aria-labelledby="airBrowserReferencesTab"><div class="purpose"><b>Code connections</b><span>Find saved state code that uses this Action or changes/checks collision boxes. “Unresolved” means the link depends on runtime logic—not that it is broken.</span></div>')
    .replace('<div id="referenceList"></div>', '<details id="hitRegionConnections" class="hit-region-connections hidden"><summary>Selected box meaning</summary><div id="hitRegionConnectionBody" class="muted"></div></details><div id="referenceList"></div>')
    .replace('<div class="tabs" role="tablist" aria-label="Reference type">', '<div class="tabs" role="tablist" aria-label="Connection type">')
    .replace('>Animations</button><button data-reference-view="collision">Collision code</button>', '>Action uses</button><button data-reference-view="collision">Collision code</button>')
    .replace('<button data-reference-view="animations">Action uses</button><button data-reference-view="collision">Collision code</button>', '<button id="airReferenceActionsTab" role="tab" aria-controls="referenceList" data-reference-view="animations">Action uses</button><button id="airReferenceCollisionTab" role="tab" aria-controls="referenceList" data-reference-view="collision">Collision code</button>')
    .replace('<div id="referenceList"></div>', '<div id="referenceList" role="tabpanel" aria-labelledby="airReferenceActionsTab"></div>')
    .replace("collisionModeTabs.innerHTML='<button data-collision-mode=\"inspect\">Inspect</button><button data-collision-mode=\"transform\" class=\"hidden\">Transform preview</button><button data-collision-mode=\"properties\">Properties</button><button data-collision-mode=\"assistance\">Assistance</button>';", "collisionModeTabs.setAttribute('role','tablist');collisionModeTabs.setAttribute('aria-label','Collision task');collisionModeTabs.innerHTML='<button id=\"airCollisionInspectTab\" role=\"tab\" aria-controls=\"collisionSummary\" data-collision-mode=\"inspect\" title=\"Compare AIR text, effective boxes, and state-code changes\">Inspect boxes</button><button id=\"airCollisionTransformTab\" role=\"tab\" aria-controls=\"collisionTransform\" data-collision-mode=\"transform\" class=\"hidden\" title=\"Preview scale, rotation, and pivot changes\">Transform</button><button id=\"airCollisionPropertiesTab\" role=\"tab\" aria-controls=\"collisionProperties\" data-collision-mode=\"properties\" title=\"Build or edit HitDef, ReversalDef, eligibility, and query code\">Code recipes</button><button id=\"airCollisionAssistanceTab\" role=\"tab\" aria-controls=\"collisionAssistance\" data-collision-mode=\"assistance\" title=\"Copy collision boxes from one reference frame to selected frames with review\">Copy boxes</button>';const collisionModeHelp=document.createElement('p');collisionModeHelp.id='collisionModeHelp';collisionModeHelp.className='mode-help';collisionModeHelp.setAttribute('role','status');collisionModeTabs.after(collisionModeHelp);")
    .replace("collisionAssistance.className='hidden';collisionAssistance.innerHTML", "collisionAssistance.className='hidden';collisionAssistance.setAttribute('role','tabpanel');collisionAssistance.setAttribute('aria-labelledby','airCollisionAssistanceTab');collisionAssistance.innerHTML")
    .replace("collisionModeTabs.querySelectorAll('[data-collision-mode]').forEach(button=>button.classList.toggle('active',button.dataset.collisionMode===collisionMode));publishBrowserState();", "collisionModeTabs.querySelectorAll('[data-collision-mode]').forEach(button=>{const active=button.dataset.collisionMode===collisionMode;button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1});if(typeof collisionModeHelp!=='undefined'){const copy={inspect:'Compare the exact AIR text with the effective boxes and any known state-code changes.',transform:'Preview scale, rotation, and pivot without simulating a live match.',properties:'Build reviewed state-code recipes or edit an exact existing collision field.',assistance:'Copy boxes from one reference frame to selected target frames, then review before applying.'};collisionModeHelp.textContent=copy[collisionMode]||copy.inspect}publishBrowserState();")
    .replace("document.querySelectorAll('[data-primary]').forEach(button=>button.classList.toggle('active',button.dataset.primary===primaryView));", "document.querySelectorAll('[data-primary]').forEach(button=>{const active=button.dataset.primary===primaryView;button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1});")
    .replace("document.querySelectorAll('[data-reference-view]').forEach(button=>button.classList.toggle('active',button.dataset.referenceView===referenceView));", "document.querySelectorAll('[data-reference-view]').forEach(button=>{const active=button.dataset.referenceView===referenceView;button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1});")
    .replace('<select id="sort">', '<select id="sort" aria-label="Sort Actions" title="Sort Actions">')
    .replace('id="selectionStatus" class="status muted"', 'id="selectionStatus" class="status muted" role="status" aria-live="polite"')
    .replace('<div class="tools"><input id="filter" placeholder="Filter actions"></div>', '<div class="tools"><label class="filter-field"><span>Find</span><input id="filter" aria-label="Filter Actions" title="Filter Actions" placeholder="Action number or name"></label><label class="filter-field"><span>Category</span><select id="actionCategory"><option value="all">All functional categories</option></select></label><label class="filter-field"><span>Comment list</span><select id="actionNamed"><option value="all">All action names / comments</option></select></label></div>')
    .replace("filter.value=sameAir?(saved.filter||''):'';sort.value=sortMode;", "const actionCategory=document.getElementById('actionCategory'),actionNamed=document.getElementById('actionNamed'),visibleWithoutCategory=visible;for(const value of[...new Set(model.actions.map(item=>item.category).filter(Boolean))].sort()){const option=document.createElement('option');option.value=option.textContent=value;actionCategory.append(option)}for(const value of[...new Set(model.actions.flatMap(item=>item.namedBuckets||[item.name]).filter(Boolean))].sort()){const option=document.createElement('option');option.value=value;option.textContent='Name / comment · '+value;actionNamed.append(option)}const offered=(select,value)=>[...select.options].some(option=>option.value===value)?value:'all';actionCategory.value=offered(actionCategory,sameAir?saved.actionCategory:'all');actionNamed.value=offered(actionNamed,sameAir?saved.actionNamed:'all');visible=()=>visibleWithoutCategory().filter(item=>(actionCategory.value==='all'||item.category===actionCategory.value)&&(actionNamed.value==='all'||(item.namedBuckets||[item.name]).includes(actionNamed.value)));actionCategory.onchange=render;actionNamed.onchange=render;filter.value=sameAir?(saved.filter||''):'';sort.value=sortMode;")
    .replace("filter:filter.value,showOnlyMarked,referenceFilter:", "filter:filter.value,actionCategory:document.getElementById('actionCategory')?.value||'all',actionNamed:document.getElementById('actionNamed')?.value||'all',showOnlyMarked,referenceFilter:")
    .replace('<select id="referenceScope">', '<select id="referenceScope" aria-label="Code connection scope" title="Code connection scope">')
    .replace('<select id="referenceStatus">', '<select id="referenceStatus" aria-label="Connection status filter" title="Connection status filter">')
    .replace('<select id="collisionCategory"', '<select id="collisionCategory" aria-label="Collision code category" title="Collision code category"')
    .replace('<select id="collisionRelation"', '<select id="collisionRelation" aria-label="Code relationship" title="Code relationship"')
    .replace('<input id="referenceFilter" placeholder="Filter references">', '<label class="filter-field"><span>Find</span><input id="referenceFilter" aria-label="Filter code connections" title="Filter code connections" placeholder="File, expression, or status"></label>')
    .replace('<select id="collisionGroup">', '<select id="collisionGroup" aria-label="Collision box group" title="Collision box group">')
    .replace('<div class="tabs"><button data-mode="list">List</button><button data-mode="grid">Thumbnails</button><button data-mode="combined">Combined</button></div>', '<div class="tabs" role="group" aria-label="Action view"><button data-mode="list" aria-pressed="false">List</button><button data-mode="grid" aria-pressed="false">Thumbnails</button><button data-mode="combined" aria-pressed="false">Combined</button><label class="animate-thumbnails" title="Animate only thumbnails currently visible. Infinite-time frames receive a short preview duration and the full Action cycles continuously."><input id="animateThumbnails" type="checkbox"> Animate thumbnails</label></div>')
    .replace("document.querySelectorAll('[data-mode]').forEach(button=>button.classList.toggle('active',button.dataset.mode===mode));", "document.querySelectorAll('[data-mode]').forEach(button=>{const active=button.dataset.mode===mode;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active))});")
    .replace('thumbs=new Map(),mutationBusy=false;', "thumbs=new Map(),animatedThumbs=new Map(),animatedThumbPending=new Set(),animationObserver=null,animationHandle=0,animationStarted=performance.now(),mutationBusy=false;")
    .replace("let renderedPrimaryView=primaryView;const windowMode=", "let renderedPrimaryView=primaryView;const animateThumbnails=document.getElementById('animateThumbnails');const thumbnailMotion=("+require('./browser_motion_guard').clientSource()+")(globalThis,()=>{if(!thumbnailMotion.allowed())animateThumbnails.checked=false;render()});animateThumbnails.checked=sameAir&&saved.animateThumbnails===true&&thumbnailMotion.allowed();const windowMode=")
    .replace('anchor,mode,sortMode,filter:filter.value,', 'anchor,mode,sortMode,animateThumbnails:animateThumbnails.checked,filter:filter.value,')
    .replace("function card(a,kind){", "function previewTicks(value){const ticks=Number(value);return Number.isFinite(ticks)&&ticks>0?Math.min(120,Math.max(1,Math.trunc(ticks))):6}function requestVisibleAnimatedThumbs(entries){if(!animateThumbnails.checked||!thumbnailMotion.allowed())return;const actions=[];for(const entry of entries){if(!entry.isIntersecting)continue;const action=Number(entry.target.dataset.animatedAction);if(!Number.isSafeInteger(action)||animatedThumbs.has(action)||animatedThumbPending.has(action))continue;animatedThumbPending.add(action);actions.push(action);if(actions.length>=12)break}if(actions.length)vscode.postMessage({type:'animatedThumbs',actions})}function observeAnimatedThumbs(){if(animationObserver){animationObserver.disconnect();animationObserver=null}if(animationHandle){cancelAnimationFrame(animationHandle);animationHandle=0}animateThumbnails.disabled=!thumbnailMotion.allowed();animateThumbnails.title=thumbnailMotion.reduced()?'Thumbnail animation is off because Reduce Motion is enabled.':'Animate visible thumbnails';if(!animateThumbnails.checked||!thumbnailMotion.allowed()||mode==='list'||primaryView!=='actions')return;animationObserver=new IntersectionObserver(requestVisibleAnimatedThumbs,{root:list,rootMargin:'80px'});for(const card of list.querySelectorAll('[data-animated-action]'))animationObserver.observe(card);animationStarted=performance.now();animationHandle=requestAnimationFrame(playAnimatedThumbs)}function playAnimatedThumbs(now){if(!animateThumbnails.checked||!thumbnailMotion.allowed()||primaryView!=='actions'){animationHandle=0;return}for(const image of list.querySelectorAll('img[data-animated-action]')){const sequence=animatedThumbs.get(Number(image.dataset.animatedAction));if(!sequence?.length)continue;const total=sequence.reduce((sum,frame)=>sum+previewTicks(frame.time),0);let cursor=((now-animationStarted)*60/1000)%Math.max(1,total),frame=sequence[0];for(const candidate of sequence){frame=candidate;cursor-=previewTicks(candidate.time);if(cursor<0)break}if(frame?.dataUri){image.src=frame.dataUri;image.style.visibility='visible'}else image.style.visibility='hidden'}animationHandle=requestAnimationFrame(playAnimatedThumbs)}function card(a,kind){")
    .replace("image.alt='Action '+a.number+' thumbnail';button.append(image)", "image.alt='Action '+a.number+' thumbnail';image.dataset.animatedAction=String(a.number);button.dataset.animatedAction=String(a.number);button.append(image)")
    .replace('updateControls()}\n  function renderCollisionReferences()', 'updateControls();observeAnimatedThumbs()}\n  function renderCollisionReferences()')
    .replace("if(message.type==='thumbs'){thumbs=new Map((message.items||[]).map(item=>[item.action,item.dataUri]));if(primaryView==='actions')render()}", "if(message.type==='thumbs'){thumbs=new Map((message.items||[]).map(item=>[item.action,item.dataUri]));if(primaryView==='actions')render();return}if(message.type==='animatedThumbs'){for(const item of message.items||[]){animatedThumbPending.delete(Number(item.action));animatedThumbs.set(Number(item.action),Array.isArray(item.frames)?item.frames:[])}if(primaryView==='actions'&&animateThumbnails.checked)render()}")
    .replace("button.className='action'+(a===selected?' active':'')+(marked.has(a.number)?' marked':'');", "button.className='action'+(a===selected?' active':'')+(marked.has(a.number)?' marked':'');button.setAttribute('aria-pressed',String(marked.has(a.number)));button.setAttribute('aria-label','Action '+a.number+' · '+label(a)+' · '+a.frames.length+' frames');")
    .replace('collisionInspection=null,collisionEditImpact=null,collisionRoutes=[],collisionRequest=0', 'collisionInspection=null,collisionEditImpact=null,collisionRoutes=[],hitRegionSelection=null,collisionRequest=0')
    .replace("function requestCollisions(){if(primaryView!=='collisions'||!selected)return;", "function requestCollisions(){if(!selected||primaryView!=='collisions'&&!(primaryView==='references'&&referenceView==='collision'))return;")
    .replace('collisionInspection=null;collisionEditImpact=null;collisionRoutes=[];', "collisionInspection=null;collisionEditImpact=null;collisionRoutes=[];hitRegionSelection=null;if(typeof renderHitRegionConnections==='function')renderHitRegionConnections();")
    .replace('collisionRoutes=Array.isArray(message.routes)?message.routes:[];renderCollisions();return', 'collisionRoutes=Array.isArray(message.routes)?message.routes:[];hitRegionSelection=message.hitRegionSelection||null;renderCollisions();return')
    .replace('selected=a;if(event.shiftKey', 'selected=a;hitRegionSelection=null;if(event.shiftKey')
    .replace('if(next&&next!==selected){selected=next;', 'if(next&&next!==selected){selected=next;hitRegionSelection=null;')
    .replace('if(Number.isSafeInteger(message.elementIndex)&&message.elementIndex>=0){collisionElement=message.elementIndex;', 'if(Number.isSafeInteger(message.elementIndex)&&message.elementIndex>=0){collisionElement=message.elementIndex;hitRegionSelection=null;')
    .replace("if(message.collisionGroup==='clsn1'||message.collisionGroup==='clsn2')collisionGroup=message.collisionGroup;", "if(message.collisionGroup==='clsn1'||message.collisionGroup==='clsn2'){collisionGroup=message.collisionGroup;hitRegionSelection=null}")
    .replace('if(Number.isSafeInteger(message.collisionSlot)&&message.collisionSlot>=0)collisionSlot=message.collisionSlot;', 'if(Number.isSafeInteger(message.collisionSlot)&&message.collisionSlot>=0){collisionSlot=message.collisionSlot;hitRegionSelection=null}')
    .replace("document.getElementById('referenceFilter').oninput=renderReferences;", "document.getElementById('referenceFilter').oninput=()=>{renderReferences();persist()};document.getElementById('hitRegionBadge').onclick=()=>{primaryView='references';referenceView='collision';renderPrimary();document.getElementById('hitRegionConnections').open=true};")
    .replace('if(references)renderReferences();else if(collisions){renderCollisions();requestCollisions()}', "if(references){renderReferences();if(referenceView==='collision'&&!hitRegionSelection)requestCollisions()}else if(collisions){renderCollisions();requestCollisions()}")
    .replace('id="collisionSummary" style="padding:8px"', 'id="collisionSummary" role="tabpanel" aria-labelledby="airCollisionInspectTab" aria-live="polite" style="padding:8px"')
    .replace('id="referenceSummary" style="padding:8px"', 'id="referenceSummary" role="status" aria-live="polite" style="padding:8px"')
    .replace('id="assistStatus" class="muted"', 'id="assistStatus" role="status" aria-live="polite" class="muted"')
    .replace('id="assistReviewStatus" class="muted"', 'id="assistReviewStatus" role="status" aria-live="polite" class="muted"')
    .replace('<div class="collision-nav collision-record-nav"><button id="collisionPrevSlot"', '<div class="collision-nav collision-record-nav" id="parsedSlotNavigation"><button id="collisionPrevSlot"')
    .replace('<div class="tools collision-nav collision-record-nav"><button id="collisionPrevRecord"', '<div class="tools collision-nav collision-record-nav" id="authoredRecordNavigation"><button id="collisionPrevRecord"')
    .replace("collisionProperties.innerHTML='<div class=\"property-controls\">", "collisionProperties.innerHTML='<div class=\"purpose\" id=\"propertyPurpose\"><b>Code recipes</b><span>Build reviewed collision-related state code, or inspect/edit exact existing fields. Nothing is written until a diff is reviewed and applied.</span></div><div class=\"property-controls\">")
    .replace('<option value="eligibility">Eligibility</option><option value="contact">Contact</option><option value="queries">Queries</option><option value="source">Existing source</option>', '<option value="eligibility">Indexed hit filtering</option><option value="contact">Hit / reversal contact</option><option value="queries">Collision questions</option><option value="source">Edit existing source</option>')
    .replace('<label>Screen <select id="propertyFamily">', '<label title="Choose the collision-code task to work on.">Task <select id="propertyFamily" aria-label="Collision code task" aria-describedby="propertyPurpose">')
    .replace('<label id="propertyKindLabel">Recipe <select id="propertyKind">', '<label id="propertyKindLabel" title="Choose the code pattern to preview or edit.">Recipe <select id="propertyKind" aria-label="Code recipe">')
    .replace('<label id="propertyAttrLabel">Attributes <input id="propertyAttr"', '<label id="propertyAttrLabel" title="Hit attributes accepted by this recipe, such as state and attack type.">Hit attributes <input id="propertyAttr" aria-label="Hit attributes"')
    .replace('<label id="propertyTimeLabel">Time <input id="propertyTime"', '<label id="propertyTimeLabel" title="Number of ticks the generated filter remains active.">Duration <input id="propertyTime" aria-label="Filter duration in ticks"')
    .replace('<label id="propertyOwnerLabel">Owner group <select id="propertyOwner">', '<label id="propertyOwnerLabel" title="The selected player or projectile box group used as the source.">Own boxes <select id="propertyOwner" aria-label="Own collision box group">')
    .replace('<label id="propertyCheckLabel">Opposing group <select id="propertyCheck">', '<label id="propertyCheckLabel" title="The opposing box group this recipe checks for overlap.">Check against <select id="propertyCheck" aria-label="Opposing collision box group">')
    .replace('<label id="propertyRequireLabel">Required group <select id="propertyRequire">', '<label id="propertyRequireLabel" title="Optional second box group that must also overlap.">Also require <select id="propertyRequire" aria-label="Additional required collision box group">')
    .replace('id="propertyStatus" class="muted"', 'id="propertyStatus" role="status" aria-live="polite" class="muted"')
    .replace("collisionAssistance.innerHTML='<div class=\"property-controls\">", "collisionAssistance.innerHTML='<div class=\"purpose\"><b>Copy boxes between frames</b><span>1. Choose a reference frame. 2. Select target frames. 3. Generate, review, then apply only the boxes you accept.</span></div><div class=\"property-controls assistance-setup\">")
    .replace('<label>Reference frame <span>', '<label class="assist-card">1 · Reference frame <span class="inline-controls">')
    .replace('<label>Target range <span>', '<label class="assist-card">2 · Target frame range <span class="range-fields">')
    .replace('<span><button id="assistAddRange">', '<span class="assist-card assistance-actions"><button id="assistAddRange">')
    .replace('<label><input id="assistClsn1" type="checkbox" checked> Clsn1 cap <input id="assistClsn1Cap"', '<label class="assist-card group-limit"><span><input id="assistClsn1" type="checkbox" checked> Clsn1 · attack</span><input aria-label="Maximum Clsn1 boxes per target frame" id="assistClsn1Cap"')
    .replace('<label><input id="assistClsn2" type="checkbox" checked> Clsn2 cap <input id="assistClsn2Cap"', '<label class="assist-card group-limit"><span><input id="assistClsn2" type="checkbox" checked> Clsn2 · hurt</span><input aria-label="Maximum Clsn2 boxes per target frame" id="assistClsn2Cap"')
    .replace('<label><input id="assistFrameLock" type="checkbox"> Lock viewed target frame</label>', '<label class="assist-card"><span><input id="assistFrameLock" type="checkbox"> Protect the viewed target frame</span></label>')
    .replace('<button id="assistGenerate">Generate / Refresh</button>', '<button id="assistGenerate" title="Create read-only proposals from the chosen reference frame">3 · Generate / Refresh</button>')
    .replace('<canvas id="assistCanvas"', '<div class="assist-canvas-wrap"><canvas id="assistCanvas"')
    .replace('</canvas><pre id="assistReadout"', '</canvas></div><pre id="assistReadout"')
    .replace('<details id="assistSelectionReview">', '<details id="assistSelectionReview" class="assistance-review-grid">')
    .replace('Choose an Action element to inspect its exact AIR evidence.', 'Select an Action frame above. Its exact AIR collision text will appear here.')
    .replace('No target projection loaded.', 'Select a frame to see the effective boxes for the configured engine target.')
    .replace('No runtime-plan summary loaded.', 'Select a frame to check for state-code overrides or transforms.')
    .replace('N/A — no collision-code relationship identified within the supported saved-source scope. This does not prove no runtime effect.', 'No matching saved collision code was found for this scope. Try Whole character or clear the filters. Runtime-generated relationships may still exist.')
    .replace('N/A — no connection identified within the supported saved-source index. Dynamic/runtime use may still exist.', 'No saved code connection was found for this Action. Try Whole character or clear the filters; dynamic runtime use may still exist.')
    .replace('function renderCollisionReferences(){', "function renderHitRegionConnections(){const details=document.getElementById('hitRegionConnections'),body=document.getElementById('hitRegionConnectionBody'),badge=document.getElementById('hitRegionBadge'),semantic=hitRegionSelection?.evidence;body.textContent='';if(!hitRegionSelection){badge.classList.add('hidden');details.classList.add('hidden');return}badge.classList.remove('hidden');details.classList.remove('hidden');const status=semantic?.sourceMeaning?.status||'unresolved',name=semantic?.sourceMeaning?.name||'No named region';badge.textContent=(status==='source-proven'?'✓ ':status==='candidate'?'~ ':'? ')+name;badge.className='badge hit-region-badge '+status;badge.title=(hitRegionSelection.reason||semantic?.sourceMeaning?.reason||'Static source evidence only.')+' Open Code connections.';const line=document.createElement('div');line.textContent='Configured meaning: '+name+' · '+status;const scope=document.createElement('div');scope.textContent='Scope: '+(semantic?.scope?.label||'Unresolved');const candidates=(semantic?.evidence||[]).filter(item=>item.status==='candidate').length,candidateLine=document.createElement('div');candidateLine.textContent='Candidates: '+candidates+' · runtime unresolved';const runtime=document.createElement('div');runtime.textContent=semantic?.runtimeStatus?.reason||hitRegionSelection.reason||'No runtime result is claimed.';body.append(line,scope,candidateLine,runtime);const diagnostics=(semantic?.diagnostics||[]);if(diagnostics.length){const diagnosticDetails=document.createElement('details'),diagnosticSummary=document.createElement('summary'),diagnosticRows=document.createElement('div');diagnosticSummary.textContent='Diagnostics ('+diagnostics.length+')';diagnosticRows.className='hit-region-more';for(const item of diagnostics){const row=document.createElement('div');row.textContent=item.severity.toUpperCase()+' · '+item.message;diagnosticRows.append(row)}diagnosticDetails.append(diagnosticSummary,diagnosticRows);body.append(diagnosticDetails)}const seen=new Set(),allRouted=(semantic?.evidence||[]).filter(item=>{if(!item.route)return false;const key=item.kind+'|'+item.meaning+'|'+item.source?.filename;if(seen.has(key))return false;seen.add(key);return true}),routed=allRouted.slice(0,6),routeButton=item=>{const open=document.createElement('button');open.textContent='Open '+(item.meaning||item.kind);open.title='Open exact source evidence';open.setAttribute('aria-label','Open exact source for '+(item.meaning||item.kind));open.onclick=()=>{open.disabled=true;vscode.postMessage({type:'openHitRegionSource',route:item.route})};return open};for(const item of routed)body.append(routeButton(item));if(allRouted.length>routed.length){const remaining=document.createElement('details'),summary=document.createElement('summary'),rows=document.createElement('div');summary.textContent=(allRouted.length-routed.length)+' more exact source route(s)';rows.className='hit-region-more';for(const item of allRouted.slice(routed.length))rows.append(routeButton(item));remaining.append(summary,rows);body.append(remaining)}if(!routed.length){const unavailable=document.createElement('div');unavailable.textContent=hitRegionSelection.reason||semantic?.sourceMeaning?.reason||'No exact source route is available.';body.append(unavailable)}}function showReferenceEmpty(root,summary,text){summary.textContent=text;const empty=document.createElement('div');empty.className='empty-state';empty.textContent=text+' Next: resolve this reason, then reopen Code connections.';root.append(empty)}function renderCollisionReferences(){")
    .replace('function renderReferences(){referenceStatus', "function renderReferences(){renderHitRegionConnections();document.getElementById('referenceList').setAttribute('aria-labelledby',referenceView==='collision'?'airReferenceCollisionTab':'airReferenceActionsTab');referenceStatus")
    .replace('function renderCollisions(){', 'function renderCollisions(){renderHitRegionConnections();')
    .replace("if(!projection.available){summary.textContent=projection.reason;return}", "if(!projection.available){showReferenceEmpty(root,summary,projection.reason||'Collision-code connections are unavailable.');return}")
    .replace("if(!projection.available){summary.textContent=projection.reason||'Reference coverage is unavailable. This is not evidence that an Action is unused.';return}", "if(!projection.available){showReferenceEmpty(root,summary,projection.reason||'Code connections are unavailable. This is not evidence that an Action is unused.');return}")
    .replace("collisionRecordInput.disabled=!assignments.length;collisionPrevRecordButton.disabled", "collisionRecordInput.disabled=!assignments.length;document.getElementById('authoredRecordNavigation').classList.toggle('hidden',!assignments.length);collisionPrevRecordButton.disabled")
    .replace("collisionSlotInput.disabled=!slotCount;collisionPrevSlotButton.disabled", "collisionSlotInput.disabled=!slotCount;document.getElementById('parsedSlotNavigation').classList.toggle('hidden',!slotCount);document.getElementById('collisionEditImpact').classList.toggle('hidden',!slotCount);collisionPrevSlotButton.disabled")
    .replace("propertyFamily.disabled=!collisionInspection;", "propertyFamily.disabled=!collisionInspection;for(const control of [propertyKind,propertyAttr,propertyTime,propertyOwner,propertyCheck,propertyRequire,propertyPlayer,propertyProjectileIndex,propertyPlayerNo,propertyPlayerId,propertySlot,propertyStack])control.disabled=!collisionInspection;")
    .replace("propertyStatus.textContent=collisionInspection?'Choose a reviewed recipe.':'Load exact collision evidence first.';", "propertyStatus.textContent=collisionInspection?'Choose a reviewed recipe.':'No exact frame evidence is loaded. Next: select an Action frame in Inspect boxes.';")
    .replace("function renderAssistance(){const count=selected?.frames.length||0,max=", "function renderAssistance(){const count=selected?.frames.length||0,hasFrames=count>0,max=")
    .replace("assistReference.max=assistStart.max=assistEnd.max=String(max);", "assistReference.max=assistStart.max=assistEnd.max=String(max);for(const id of ['assistReference','assistStart','assistEnd','assistAddRange','assistAll','assistClsn1','assistClsn2','assistClsn1Cap','assistClsn2Cap','assistFrameLock'])document.getElementById(id).disabled=!hasFrames;")
    .replace("document.getElementById('assistGenerate').disabled=!allocation?.authoritative||!assistTargets.length;", "const assistGenerate=document.getElementById('assistGenerate'),generateDisabled=!hasFrames||!allocation?.authoritative||!assistTargets.length;assistGenerate.disabled=generateDisabled;assistGenerate.title=!hasFrames?'Choose an Action with frames first.':!allocation?.authoritative?'Configure a resolved engine target first.':!assistTargets.length?'Add at least one target frame first.':'Generate read-only box changes.';document.getElementById('assistProtection').classList.toggle('hidden',!assistanceProjection);document.getElementById('assistSelectionReview').classList.toggle('hidden',!assistanceProjection);assistCanvas.parentElement.classList.toggle('hidden',!assistanceProjection);assistReadout.classList.toggle('hidden',!assistanceProjection);")
    .replace("if(!assistanceProjection){assistStatus.textContent=profile+' · read-only source-backed proposals · UI selection limit 128 frames · frame and individual-box protection available.';", "if(!assistanceProjection){assistStatus.textContent=!hasFrames?'No Action frames are available. Next: choose an Action with at least one frame.':!allocation?.authoritative?profile+'. Next: configure a supported engine target.':!assistTargets.length?'No target frames selected. Next: use Add range or All visible.':profile+' · ready. Next: Generate / Refresh.';")
    .replace("empty.textContent='No authored assignments in this block.';", "empty.textContent='This block has no coordinate records. Next: open the block header.';")
    .replace("projection?.reason||'Parsed-slot authority is unavailable.'", "projection?.reason||'No effective AIR boxes are available for this group. Next: choose another frame.'")
    .replace("'Runtime additions are not applied in this view.'", "'No state-code change summary is attached to this frame. Next: open Code connections.'")
    .replace("assistTarget.value=String(Math.min(Number(assistTarget.value)||0,Math.max(0,assistTargets.length-1)));", "assistTarget.value=String(Math.min(Number(assistTarget.value)||0,Math.max(0,assistTargets.length-1)));assistTarget.disabled=!assistTargets.length;document.getElementById('assistTargetPrev').disabled=!assistTargets.length||Number(assistTarget.value)<=0;document.getElementById('assistTargetNext').disabled=!assistTargets.length||Number(assistTarget.value)>=assistTargets.length-1;")
    .replace("document.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>changeActionView(button.dataset.mode));", "function wireTabKeys(root,selector){root?.addEventListener('keydown',event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;const tabs=[...root.querySelectorAll(selector)].filter(button=>!button.classList.contains('hidden')&&!button.disabled),current=tabs.indexOf(document.activeElement);if(current<0||!tabs.length)return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(current+(event.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length;tabs[next].focus();tabs[next].click()})}document.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>changeActionView(button.dataset.mode));animateThumbnails.onchange=()=>{persist();render()};")
    .replace("document.querySelectorAll('[data-reference-view]').forEach(button=>button.onclick=()=>{referenceView=button.dataset.referenceView;renderReferences();persist()});", "document.querySelectorAll('[data-reference-view]').forEach(button=>button.onclick=()=>{referenceView=button.dataset.referenceView;renderReferences();persist()});wireTabKeys(document.querySelector('[aria-label=\"AIR browser view\"]'),'[data-primary]');wireTabKeys(document.querySelector('[aria-label=\"Connection type\"]'),'[data-reference-view]');")
    .replaceAll("open.onclick=()=>{open.disabled=true;vscode.postMessage({type:'openReference',route:item.route})}", "wireExactSource(open,'openReference',item.route)")
    .replace("button.onclick=()=>{button.disabled=true;vscode.postMessage({type:'openCharacterContextReference',route:occurrence.route})}", "wireExactSource(button,'openCharacterContextReference',occurrence.route)")
    .replace("button.onclick=()=>{button.disabled=true;vscode.postMessage({type:'openCollisionSource',route:route.route})}", "wireExactSource(button,'openCollisionSource',route.route)")
    .replace("open.onclick=()=>{open.disabled=true;vscode.postMessage({type:'openHitRegionSource',route:item.route})}", "wireExactSource(open,'openHitRegionSource',item.route)")
    .replace("collisionModeTabs.querySelectorAll('[data-collision-mode]').forEach(button=>button.onclick=()=>setCollisionMode(button.dataset.collisionMode));", "collisionModeTabs.querySelectorAll('[data-collision-mode]').forEach(button=>button.onclick=()=>setCollisionMode(button.dataset.collisionMode));wireTabKeys(collisionModeTabs,'[data-collision-mode]');")
    .replace("collisionModeTabs.querySelector('[data-collision-mode=\"inspect\"]').classList.add('active');", "collisionModeTabs.querySelectorAll('[data-collision-mode]').forEach(button=>{const active=button.dataset.collisionMode==='inspect';button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1});")
    .replace("collisionModeTabs.querySelectorAll('[data-collision-mode]').forEach(button=>button.classList.toggle('active',button.dataset.collisionMode==='inspect'))}else{", "collisionModeTabs.querySelectorAll('[data-collision-mode]').forEach(button=>{const active=button.dataset.collisionMode==='inspect';button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1})}else{")
    .replace('</style>', '.alignment-layers{overflow:auto;min-height:0}.alignment-controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:6px;padding:8px;border-bottom:1px solid var(--vscode-panel-border)}.alignment-controls label{display:grid;gap:3px}.alignment-layer-list{display:grid;gap:5px;padding:8px}.alignment-layer-row{display:grid;grid-template-columns:minmax(130px,1fr) auto auto auto;gap:7px;align-items:center;padding:7px;border:1px solid var(--vscode-panel-border)}.alignment-layer-row.primary{border-color:var(--vscode-focusBorder)}.alignment-layer-row label{display:flex;gap:4px;align-items:center}@media(max-width:520px){.alignment-layer-row{grid-template-columns:1fr auto}.alignment-layer-row .layer-label{grid-column:1/-1}}</style>')
    .replace('</style>', '.tabs{flex-wrap:wrap}.filter-field{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px;align-items:center;width:100%;min-width:0}.filter-field input{min-width:0;width:100%}.reference,.collision-card,.purpose,.mode-help,.muted{overflow-wrap:break-word;word-break:normal}.collision-card,.collision-card>*,.hit-region-connections{min-width:0;max-width:100%}.hit-region-summary{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding-right:8px}.hit-region-summary #collisionSummary{flex:1 1 14rem;min-width:min(100%,14rem)}.hit-region-badge{float:none;flex:0 1 auto;max-width:100%;white-space:normal}.hit-region-badge.source-proven{color:var(--vscode-testing-iconPassed)}.hit-region-badge.candidate{color:var(--vscode-editorWarning-foreground)}.hit-region-badge.unresolved{color:var(--vscode-descriptionForeground)}.hit-region-connections{margin:6px 8px;padding:6px;border:1px solid var(--vscode-panel-border)}.hit-region-connections #hitRegionConnectionBody,.hit-region-more{display:grid;gap:4px}.hit-region-more{padding-top:4px}.hit-region-connections button{justify-self:start;max-width:100%;overflow:hidden;text-overflow:ellipsis}button:disabled,input:disabled,select:disabled{color:var(--vscode-disabledForeground);opacity:.75;cursor:not-allowed}html,body{height:100%;min-height:0}body{display:flex;flex-direction:column}.bar{flex:0 0 auto}.panel{height:auto;flex:1 1 0;min-height:0;overflow:hidden}#actionsPanel,.panel>.references,.panel>.collisions,.panel>.sprite-explorer,.panel>.alignment-layers{flex:1 1 0;min-height:0;overflow-y:auto;overflow-x:hidden}#actionsPanel{display:flex;flex-direction:column}#actionControls{flex:0 0 auto}#actionsPanel>.list{flex:1 1 0;min-height:0}@media(max-width:600px){.panel{height:auto}.collision-nav{grid-template-columns:auto minmax(0,1fr) auto}.collision-nav #collisionGroup{grid-column:1/-1;width:100%}.list.mode-combined{grid-template-columns:1fr;min-width:0;overflow:auto}.combined-list{border-right:0;border-bottom:1px solid var(--vscode-panel-border);max-height:40vh}}</style>');
}

function spriteExplorerClientScript() {
  return String.raw`
  const spriteExplorerModel=model.spriteExplorer||{available:false,reason:'No connected SFF sprites are available.',sprites:[],groups:[],omitted:0},spriteExplorer=document.getElementById('spriteExplorer'),spriteGroupFilter=document.getElementById('spriteGroupFilter'),spriteGroup=document.getElementById('spriteGroup'),spriteFilter=document.getElementById('spriteFilter'),spriteReviewFilter=document.getElementById('spriteReviewFilter'),spriteView=document.getElementById('spriteView'),spriteShowThumbs=document.getElementById('spriteShowThumbs'),spriteThumbSize=document.getElementById('spriteThumbSize'),spriteList=document.getElementById('spriteList'),spriteStatus=document.getElementById('spriteStatus'),spriteDialog=document.getElementById('spriteAnimationDialog'),spriteThumbs=new Map();const savedSprites=sameAir&&saved.sffPath===model.sffPath?saved.spriteState:null,physicalIndexes=new Set(spriteExplorerModel.sprites.map(item=>item.physicalIndex));
  const restoredSprites=savedSprites?.revision===spriteExplorerModel.sourceRevision&&Array.isArray(savedSprites?.selection)?savedSprites.selection:[];
  let spriteSelection=[...new Set((Array.isArray(model.initialSpriteSelection)?model.initialSpriteSelection:restoredSprites).filter(index=>physicalIndexes.has(index)))],spriteMutationMode='create';
  let spriteAnchor=!Array.isArray(model.initialSpriteSelection)&&savedSprites?.revision===spriteExplorerModel.sourceRevision&&physicalIndexes.has(savedSprites?.anchor)
    ?savedSprites.anchor:spriteSelection.at(-1)??null;
  spriteGroupFilter.value=savedSprites?.groupFilter||'';spriteFilter.value=savedSprites?.filter||'';
  for(const [control,value] of [[spriteReviewFilter,savedSprites?.review],[spriteView,savedSprites?.view]])if([...control.options].some(option=>option.value===value))control.value=value;
  spriteShowThumbs.checked=savedSprites?.showThumbs!==false;spriteThumbSize.value=String(savedSprites?.thumbSize||56);
  spriteShowThumbs.disabled=spriteView.value==='list';spriteThumbSize.disabled=spriteView.value==='list'||!spriteShowThumbs.checked;
  function persistSprites(){
    const previous=vscode.getState()||{},spriteState={groupFilter:spriteGroupFilter.value,group:spriteGroup.value,filter:spriteFilter.value,review:spriteReviewFilter.value,view:spriteView.value,showThumbs:spriteShowThumbs.checked,thumbSize:Number(spriteThumbSize.value),revision:spriteExplorerModel.sourceRevision||'',selection:spriteSelection.slice(),anchor:spriteAnchor};
    if(JSON.stringify(previous.spriteState)!==JSON.stringify(spriteState)){vscode.setState({...previous,spriteState});persist()}
  }
  function renderSpriteGroups(){const prior=spriteGroup.value||savedSprites?.group||'all',q=spriteGroupFilter.value.trim().toLowerCase(),groups=spriteExplorerModel.groups.filter(group=>!q||String(group).toLowerCase().includes(q));spriteGroup.innerHTML='<option value="all">All visible groups</option>'+groups.map(group=>'<option value="'+group+'">Group '+group+'</option>').join('');spriteGroup.value=groups.some(group=>String(group)===prior)?prior:'all'}renderSpriteGroups();
  function selectedSpriteRows(){const byIndex=new Map(spriteExplorerModel.sprites.map(item=>[item.physicalIndex,item]));return spriteSelection.map(index=>byIndex.get(index)).filter(Boolean)}
  function visibleSpriteRows(){const groupQuery=spriteGroupFilter.value.trim().toLowerCase(),q=spriteFilter.value.trim().toLowerCase(),review=spriteReviewFilter.value;return spriteExplorerModel.sprites.filter(item=>(!groupQuery||String(item.group).toLowerCase().includes(groupQuery))&&(spriteGroup.value==='all'||item.group===Number(spriteGroup.value))&&(!q||([item.group+','+item.number,item.customName,item.note,...item.flags].join(' ').toLowerCase().includes(q)))&&(review==='all'||(review==='unreviewed'?!item.flags.length:item.flags.includes(review))))}
  function nextFreeSpriteAction(){const used=new Set(model.actions.map(item=>item.number));let number=selected?.number===undefined?0:Math.max(0,selected.number+1);while(used.has(number))number+=1;return number}
  function spriteFrameLines(){const time=Number(document.getElementById('spriteTime').value);return selectedSpriteRows().map(item=>item.group+', '+item.number+', 0, 0, '+time)}
  function updateSpriteDialog(){const rows=selectedSpriteRows(),time=Number(document.getElementById('spriteTime').value),number=Number(document.getElementById('spriteActionNumber').value),comment=document.getElementById('spriteComment').value.trim(),create=spriteMutationMode==='create',validTime=Number.isSafeInteger(time)&&time>=-1,unique=!model.actions.some(item=>item.number===number),validNumber=!create||Number.isSafeInteger(number)&&unique,lines=[];if(create){if(comment)lines.push('; '+comment);lines.push('[Begin Action '+document.getElementById('spriteActionNumber').value+']')}lines.push(...spriteFrameLines());document.getElementById('spritePreview').textContent=lines.join(String.fromCharCode(10));document.getElementById('spriteDialogStatus').textContent=!rows.length?'Select at least one sprite.':!validTime?'Time must be a whole number of -1 or greater.':!validNumber?(Number.isSafeInteger(number)?'Action '+number+' already exists.':'Enter a whole action number.'):(create?'Ready to review a new '+rows.length+'-frame animation.':'Ready to review '+rows.length+' frame(s) appended to Action '+selected?.number+'.');document.getElementById('spriteReview').disabled=!rows.length||!validTime||!validNumber||globalThis.ikemenConnectedAirPaused===true}
  function updateSpriteAvailability(rows){const unavailable=!spriteExplorerModel.available,busyReason='Wait for the current AIR edit to finish.',selectionReason=unavailable?(spriteExplorerModel.reason||'Attach a readable SFF before choosing sprites.'):'Select one or more sprites in playback order first.',appendReason=mutationBusy?busyReason:unavailable||!spriteSelection.length?selectionReason:!selected?'Select a current AIR Action before appending sprites.':'',create=document.getElementById('spriteCreate'),append=document.getElementById('spriteAppend');setActionableDisabled(document.getElementById('spriteSelectGroup'),unavailable||!rows.length,unavailable?(spriteExplorerModel.reason||'Attach a readable SFF first.'):'No sprites match the current filters.','Select every visible sprite');setActionableDisabled(document.getElementById('spriteClear'),!spriteSelection.length,'No sprites are selected.','Clear the selected sprite order');setActionableDisabled(create,mutationBusy||unavailable||!spriteSelection.length,mutationBusy?busyReason:selectionReason,'Create a new AIR animation from the selected sprites');setActionableDisabled(append,mutationBusy||unavailable||!spriteSelection.length||!selected,appendReason,'Append the selected sprites to the current AIR Action');append.textContent=selected?'Append to Action '+selected.number+'…':'Append to Current Action…'}
  function toggleBrowserSprite(index){
    const position=spriteSelection.indexOf(index);
    if(position>=0)spriteSelection.splice(position,1);
    else spriteSelection.push(index);
    spriteAnchor=index;
    renderSpriteExplorer(index);
  }
  function selectBrowserSpriteRange(rows,from,to){
    const indexes=rows.map(item=>item.physicalIndex);
    let start=indexes.indexOf(spriteAnchor);
    if(start<0){spriteAnchor=from;start=indexes.indexOf(from);}
    const end=indexes.indexOf(to),known=new Set(spriteSelection);
    for(const index of indexes.slice(Math.min(start,end),Math.max(start,end)+1))if(!known.has(index))spriteSelection.push(index);
    renderSpriteExplorer(to,true);
  }
  function renderSpriteExplorer(focusPhysicalIndex=null,revealFocus=false){
    const active=document.activeElement,focused=Number.isSafeInteger(focusPhysicalIndex)?focusPhysicalIndex:spriteList.contains(active)?Number(active.dataset.physicalIndex):null;
    persistSprites();const rows=visibleSpriteRows(),selectedSet=new Set(spriteSelection),showThumbs=spriteView.value!=='list'&&spriteShowThumbs.checked,size=Number(spriteThumbSize.value)||56;spriteList.className='sprite-list '+(spriteView.value==='list'?'list-view':'grid-view');spriteList.style.setProperty('--sprite-thumb-size',size+'px');spriteList.textContent='';updateSpriteAvailability(rows);if(!spriteExplorerModel.available){spriteStatus.textContent=spriteExplorerModel.reason;return}for(const item of rows){const button=document.createElement('button'),image=spriteThumbs.get(item.physicalIndex);button.className='sprite-card'+(selectedSet.has(item.physicalIndex)?' selected':'');button.dataset.physicalIndex=String(item.physicalIndex);button.setAttribute('aria-keyshortcuts',browserCardShortcuts);button.setAttribute('aria-pressed',String(selectedSet.has(item.physicalIndex)));button.title='Sprite '+item.group+','+item.number+(item.customName?' · '+item.customName:'')+(item.flags.length?' · '+item.flags.join(', '):' · unreviewed')+' · physical '+item.physicalIndex+' · click to add or remove from playback order';if(showThumbs){if(image){const img=document.createElement('img');img.src=image;img.alt='Sprite '+item.group+','+item.number;button.append(img)}else{const blank=document.createElement('span');blank.className='missing';blank.textContent='Loading';button.append(blank)}}const label=document.createElement('span'),order=spriteSelection.indexOf(item.physicalIndex);label.textContent=(order>=0?(order+1)+'. ':'')+item.group+', '+item.number+(item.customName?' · '+item.customName:'')+(item.flags.length?' · '+item.flags.join(', '):'');button.append(label);button.onclick=()=>toggleBrowserSprite(item.physicalIndex);
    button.onkeydown=event=>handleBrowserCardKey(event,button,'.sprite-card',(target,range)=>{
      if(mutationBusy)return;
      const index=Number(target.dataset.physicalIndex);
      if(range)selectBrowserSpriteRange(rows,item.physicalIndex,index);
      else toggleBrowserSprite(index);
    });spriteList.append(button)}spriteStatus.textContent=rows.length+' shown · '+spriteSelection.length+' selected in playback order'+(spriteExplorerModel.omitted?' · '+spriteExplorerModel.omitted+' sprites omitted by safety limit':'');updateSpriteAvailability(rows);if(Number.isSafeInteger(focused))restoreBrowserItemFocus(spriteList,'physicalIndex',focused,{reveal:revealFocus});const needed=showThumbs?rows.filter(item=>!spriteThumbs.has(item.physicalIndex)).map(item=>item.physicalIndex):[];if(needed.length)vscode.postMessage({type:'spriteExplorerThumbs',physicalIndexes:needed})}
  let spriteDialogOpener=null;
  function restoreSpriteDialogFocus(target,focusAtClose=document.activeElement){requestAnimationFrame(()=>{if(!target?.isConnected||target.disabled)return;const active=document.activeElement,owned=!active||active===document.body||active===spriteDialog||active===focusAtClose||active===target;if(owned&&document.activeElement!==target)target.focus()})}
  function saveSpriteDialogDraft(){globalThis.ikemenSpriteDialogDraft=spriteDialog.open?{mode:spriteMutationMode,openedAction:selected?.number??null,number:document.getElementById('spriteActionNumber').value,comment:document.getElementById('spriteComment').value,time:document.getElementById('spriteTime').value,selection:spriteSelection.slice(),revision:spriteExplorerModel.sourceRevision||'',sffPath:model.sffPath}:null;persist()}
  function clearSpriteDialogDraft(){globalThis.ikemenSpriteDialogDraft=null;persist()}
  function restoreSpriteDialogDraft(){const draft=sameAir?saved.spriteDialogDraft:null;globalThis.ikemenSpriteDialogDraft=null;if(!draft||typeof draft!=='object'||primaryView!=='sprites'||!spriteExplorerModel.available||mutationBusy)return;const selection=Array.isArray(draft.selection)?draft.selection:[];if(!['create','append'].includes(draft.mode)||draft.revision!==(spriteExplorerModel.sourceRevision||'')||draft.sffPath!==model.sffPath||!selection.length||!selection.every(index=>physicalIndexes.has(index))||draft.openedAction!==(selected?.number??null)||(draft.mode==='append'&&!selected))return;spriteSelection=[...new Set(selection)];spriteAnchor=spriteSelection.at(-1)??null;renderSpriteExplorer();openSpriteDialog(draft.mode,document.getElementById(draft.mode==='create'?'spriteCreate':'spriteAppend'),{number:String(draft.number),comment:String(draft.comment).slice(0,160),time:String(draft.time)})}
  function showSpriteDialog(canTakeFocus){
    if(canTakeFocus){spriteDialog.showModal();return}
    // showModal focuses synchronously, even when another editor owns keyboard input.
    const wasInert=spriteDialog.inert;
    spriteDialog.inert=true;
    try{spriteDialog.showModal()}finally{spriteDialog.inert=wasInert}
  }
  function openSpriteDialog(mode,opener=null,draft=null){if(mutationBusy||!spriteSelection.length)return;spriteDialogOpener=opener||document.activeElement;spriteMutationMode=mode;const create=mode==='create';document.getElementById('spriteDialogTitle').textContent=create?'Create Animation from SFF Sprites':'Append SFF Sprites to Action '+selected.number;document.getElementById('spriteDialogSummary').textContent=spriteSelection.length+' selected sprite(s), in the numbered order shown in the explorer.';document.getElementById('spriteActionLabel').classList.toggle('hidden',!create);document.getElementById('spriteNextFree').classList.toggle('hidden',!create);document.getElementById('spriteCommentLabel').classList.toggle('hidden',!create);document.getElementById('spriteActionNumber').value=String(create?nextFreeSpriteAction():selected.number);document.getElementById('spriteComment').value='';document.getElementById('spriteTime').value='4';if(draft){document.getElementById('spriteActionNumber').value=draft.number;document.getElementById('spriteComment').value=draft.comment;document.getElementById('spriteTime').value=draft.time}document.getElementById('spriteReview').textContent=create?'Review & Create':'Review & Append';updateSpriteDialog();
    const canTakeFocus=!draft||mayTakeStartupFocus();
    showSpriteDialog(canTakeFocus);saveSpriteDialogDraft();
    if(canTakeFocus)requestAnimationFrame(()=>{if(spriteDialog.open&&(!draft||mayTakeStartupFocus()))document.getElementById(create?'spriteActionNumber':'spriteTime')?.focus()});
  }
  document.getElementById('spriteSelectGroup').onclick=()=>{for(const item of visibleSpriteRows())if(!spriteSelection.includes(item.physicalIndex))spriteSelection.push(item.physicalIndex);renderSpriteExplorer()};document.getElementById('spriteClear').onclick=()=>{spriteSelection=[];spriteAnchor=null;renderSpriteExplorer()};spriteGroupFilter.oninput=()=>{renderSpriteGroups();renderSpriteExplorer()};spriteGroup.onchange=renderSpriteExplorer;spriteFilter.oninput=renderSpriteExplorer;spriteReviewFilter.onchange=renderSpriteExplorer;spriteView.onchange=()=>{spriteShowThumbs.disabled=spriteView.value==='list';spriteThumbSize.disabled=spriteView.value==='list'||!spriteShowThumbs.checked;renderSpriteExplorer()};spriteShowThumbs.onchange=()=>{spriteThumbSize.disabled=!spriteShowThumbs.checked||spriteView.value==='list';renderSpriteExplorer()};spriteThumbSize.oninput=renderSpriteExplorer;document.getElementById('spriteCreate').onclick=event=>openSpriteDialog('create',event.currentTarget);document.getElementById('spriteAppend').onclick=event=>openSpriteDialog('append',event.currentTarget);spriteDialog.addEventListener('cancel',clearSpriteDialogDraft);spriteDialog.addEventListener('close',()=>{clearSpriteDialogDraft();const target=spriteDialogOpener,focusAtClose=document.activeElement;spriteDialogOpener=null;restoreSpriteDialogFocus(target,focusAtClose)});document.getElementById('spriteDialogCancel').onclick=()=>{clearSpriteDialogDraft();spriteDialog.close('cancel')};document.getElementById('spriteNextFree').onclick=()=>{document.getElementById('spriteActionNumber').value=String(nextFreeSpriteAction());updateSpriteDialog();saveSpriteDialogDraft()};for(const id of ['spriteActionNumber','spriteComment','spriteTime'])document.getElementById(id).oninput=()=>{updateSpriteDialog();saveSpriteDialogDraft()};document.getElementById('spriteReview').onclick=()=>{if(mutationBusy||globalThis.ikemenConnectedAirPaused===true)return;updateSpriteDialog();if(document.getElementById('spriteReview').disabled)return;mutationBusy=true;spriteDialog.close();renderSpriteExplorer();vscode.postMessage({type:'spriteMutation',mode:spriteMutationMode,physicalIndexes:spriteSelection.slice(),selectedSprites:selectedSpriteRows().map(item=>({physicalIndex:item.physicalIndex,group:item.group,number:item.number})),sffRevision:spriteExplorerModel.sourceRevision,action:spriteMutationMode==='create'?Number(document.getElementById('spriteActionNumber').value):selected.number,comment:document.getElementById('spriteComment').value,time:Number(document.getElementById('spriteTime').value),sourceFingerprint:model.sourceFingerprint})};
  const renderPrimaryWithoutSprites=renderPrimary;renderPrimary=()=>{const sprites=primaryView==='sprites';spriteExplorer.classList.toggle('hidden',!sprites);if(sprites){syncPrimarySection();document.getElementById('actionsPanel')?.classList.add('hidden');document.getElementById('actionControls').classList.add('hidden');list.classList.add('hidden');document.getElementById('collisions').classList.add('hidden');document.getElementById('references').classList.add('hidden');document.querySelectorAll('[data-primary]').forEach(button=>{const active=button.dataset.primary==='sprites';button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1});renderSpriteExplorer();persist();return}renderPrimaryWithoutSprites()};
  addEventListener('message',event=>{const message=event.data||{};if(message.type==='spriteExplorerSelection'){spriteSelection=Array.isArray(message.physicalIndexes)?message.physicalIndexes.slice():[];spriteAnchor=spriteSelection.at(-1)??null;primaryView='sprites';renderPrimary();return}if(message.type==='spriteExplorerThumbs'){for(const item of message.items||[])spriteThumbs.set(Number(item.physicalIndex),item.dataUri);if(primaryView==='sprites')renderSpriteExplorer()}if(message.type==='mutationDone'){mutationBusy=false;if(primaryView==='sprites')renderSpriteExplorer()}if(message.type==='status'&&primaryView==='sprites'){mutationBusy=false;spriteStatus.textContent=message.text;renderSpriteExplorer()}});renderPrimary();restoreSpriteDialogDraft();
  `;
}

function alignmentLayersClientScript() {
  return String.raw`
  const alignmentLayers=document.getElementById('alignmentLayers'),alignmentAction=document.getElementById('alignmentAction'),alignmentElement=document.getElementById('alignmentElement'),alignmentBefore=document.getElementById('alignmentBefore'),alignmentAfter=document.getElementById('alignmentAfter'),alignmentLayerList=document.getElementById('alignmentLayerList'),alignmentStatus=document.getElementById('alignmentStatus'),alignmentBootstrap=!sameAir&&model.initialAlignment?.sourceFingerprint===model.sourceFingerprint?model.initialAlignment:null;let alignmentProjection=null,alignmentPreview=null,alignmentRefs=sameAir&&Array.isArray(saved.alignmentRefs)?saved.alignmentRefs.slice(0,32):Array.isArray(alignmentBootstrap?.alignment)?alignmentBootstrap.alignment.slice(0,32):[],alignmentStates=sameAir&&Array.isArray(saved.alignmentStates)?saved.alignmentStates.slice(0,64):Array.isArray(alignmentBootstrap?.states)?alignmentBootstrap.states.slice(0,64):[],alignmentPrimaryKey=sameAir&&typeof saved.alignmentPrimaryKey==='string'?saved.alignmentPrimaryKey:typeof alignmentBootstrap?.primaryKey==='string'?alignmentBootstrap.primaryKey:null,alignmentRequest=0;
  function alignmentDescriptor(actionNumber,elementIndex){return{action:Number(actionNumber),actionOccurrence:0,elementIndex:Number(elementIndex)}}
  function alignmentBase(){return alignmentDescriptor(selected?.number,Math.max(0,Math.min(Math.max(0,(selected?.frames.length||1)-1),collisionElement)))}
  function saveAlignment(){vscode.setState({...vscode.getState(),alignmentRefs,alignmentStates,alignmentPrimaryKey,alignmentBefore:alignmentBefore.value,alignmentAfter:alignmentAfter.value,alignmentAction:Number(alignmentAction.value),alignmentElement:Number(alignmentElement.value),alignmentDeltaDraft:{action:Number(alignmentAction.value),element:Number(alignmentElement.value),x:document.getElementById('alignmentDeltaX').value,y:document.getElementById('alignmentDeltaY').value}})}
  function restoreAlignmentDelta(){const draft=sameAir?saved.alignmentDeltaDraft:null;if(draft&&Number(draft.action)===Number(alignmentAction.value)&&Number(draft.element)===Number(alignmentElement.value)){document.getElementById('alignmentDeltaX').value=String(draft.x);document.getElementById('alignmentDeltaY').value=String(draft.y)}}
  let alignmentDeltaRestored=false;
  function fillAlignmentActions(){const prior=alignmentAction.value===''?saved.alignmentAction:Number(alignmentAction.value),wanted=Number.isSafeInteger(prior)?prior:selected?.number;alignmentAction.textContent='';for(const item of model.actions){const option=document.createElement('option');option.value=String(item.number);option.textContent='Action '+item.number+(item.name?' · '+item.name:'');alignmentAction.append(option)}if(model.actions.some(item=>item.number===wanted))alignmentAction.value=String(wanted);syncAlignmentElement()}
  function updateAlignmentAvailability(){const hasBase=Boolean(selected?.frames?.length),candidate=model.actions.find(item=>item.number===Number(alignmentAction.value)),candidateFrames=candidate?.frames?.length||0,layers=alignmentProjection?.layers||[],moveTargets=alignmentProjection?.moveTargetKeys?.length||0,hasDraft=Boolean(alignmentRefs.length||alignmentStates.length||Number(alignmentBefore.value)||Number(alignmentAfter.value)),chooseReason=!hasBase?'Choose an AIR Action with at least one frame first.':'Choose an Action element first.',projectionReason=!alignmentProjection?'Refresh the exact alignment preview first.':!layers.length?'No exact alignment layers are available.':'';setActionableDisabled(alignmentAction,!model.actions.length,'This AIR has no Actions to align.','Choose the Action containing an alignment layer');setActionableDisabled(alignmentElement,!candidateFrames,candidateFrames?'':chooseReason,'Choose the Action element to add');setActionableDisabled(document.getElementById('alignmentTickOnion'),!candidateFrames,chooseReason,'Open the selected reference element with live tick onion controls');setActionableDisabled(document.getElementById('alignmentAdd'),!candidateFrames||alignmentRefs.length>=32,!candidateFrames?chooseReason:'The 32-layer alignment limit is reached.','Add the chosen exact AIR element');for(const control of [alignmentBefore,alignmentAfter])setActionableDisabled(control,!hasBase,!hasBase?chooseReason:'','Choose adjacent onion layers');setActionableDisabled(document.getElementById('alignmentSelectVisible'),!alignmentProjection||!layers.length,projectionReason,'Select every visible alignment layer for movement');setActionableDisabled(document.getElementById('alignmentBaseOnly'),!alignmentProjection||!layers.length,projectionReason,'Move only the base AIR element');setActionableDisabled(document.getElementById('alignmentClear'),!hasDraft,'No added or onion layers are configured.','Remove added and onion layers');setActionableDisabled(document.getElementById('alignmentRefresh'),!hasBase,!hasBase?chooseReason:'','Refresh the exact alignment preview');const moveReason=!alignmentProjection?'Refresh the exact alignment preview first.':'Select at least one visible layer to move.';for(const id of ['alignmentApplyMove','alignmentNudgeLeft','alignmentNudgeUp','alignmentNudgeDown','alignmentNudgeRight'])setActionableDisabled(document.getElementById(id),!moveTargets,moveReason,id==='alignmentApplyMove'?'Review and move selected layers':'Nudge selected layers; hold Shift for 10')}
  function syncAlignmentElement(){const item=model.actions.find(candidate=>candidate.number===Number(alignmentAction.value)),count=item?.frames.length||0;alignmentElement.max=String(Math.max(1,count));alignmentElement.value=String(Math.max(1,Math.min(count||1,Number(alignmentElement.value)||1)));updateAlignmentAvailability()}
  function alignmentEnvelope(){return{sourceFingerprint:model.sourceFingerprint,base:alignmentBase(),alignment:alignmentRefs,onion:{before:Number(alignmentBefore.value)||0,after:Number(alignmentAfter.value)||0},states:alignmentStates,primaryKey:alignmentPrimaryKey}}
  function requestAlignment(){if(!selected?.frames.length){alignmentStatus.textContent='Choose an authored AIR element first.';return}alignmentRequest+=1;collisionElement=alignmentBase().elementIndex;alignmentStatus.textContent='Refreshing exact element layers…';publishBrowserState();saveAlignment();vscode.postMessage({type:'alignmentLayers',request:alignmentRequest,...alignmentEnvelope()})}
  function updateAlignmentState(key,field,value){const next=new Map(alignmentStates.map(item=>[item.key,item])),prior=next.get(key)||{key,visible:true,selected:false};next.set(key,{key,visible:field==='visible'?value:prior.visible,selected:field==='selected'?value:prior.selected});alignmentStates=[...next.values()].slice(0,64);requestAlignment()}
  function renderAlignment(){alignmentLayerList.textContent='';if(!alignmentProjection){if(!alignmentStatus.dataset.error)alignmentStatus.textContent='Add an exact AIR element or enable adjacent onion layers.';updateAlignmentAvailability();return}delete alignmentStatus.dataset.error;const orphan=new Set(alignmentProjection.orphanStateKeys||[]);if(orphan.size)alignmentStates=alignmentStates.filter(item=>!orphan.has(item.key));for(const layer of alignmentProjection.layers||[]){const row=document.createElement('div');row.className='alignment-layer-row'+(layer.primary?' primary':'');const label=document.createElement('div');label.className='layer-label';label.textContent=(layer.kind==='base'?'Base':layer.kind==='onion'?(layer.relation==='previous'?'Previous ':'Next ')+layer.distance:'Layer')+' · Action '+layer.identity.action+', element '+layer.identity.elementNumber+' · sprite '+layer.sprite.group+','+layer.sprite.index;const visible=document.createElement('label'),visibleBox=document.createElement('input');visibleBox.type='checkbox';visibleBox.checked=layer.visible;visibleBox.disabled=layer.kind==='base';visible.append(visibleBox,'Show');visibleBox.onchange=()=>updateAlignmentState(layer.key,'visible',visibleBox.checked);const selectedLabel=document.createElement('label'),selectedBox=document.createElement('input');selectedBox.type='checkbox';selectedBox.checked=layer.selected;selectedLabel.append(selectedBox,'Move');selectedBox.onchange=()=>updateAlignmentState(layer.key,'selected',selectedBox.checked);const actions=document.createElement('div'),primary=document.createElement('button');primary.textContent=layer.primary?'Primary':'Make primary';setActionableDisabled(primary,!layer.visible||!layer.selected,!layer.visible?'Show this layer before making it primary.':'Select this layer for movement before making it primary.','Use this layer as the alignment primary');primary.onclick=()=>{alignmentPrimaryKey=layer.key;requestAlignment()};actions.append(primary);if(layer.kind==='alignment'){const remove=document.createElement('button');remove.textContent='Remove';remove.onclick=()=>{alignmentRefs=alignmentRefs.filter(item=>!(item.action===layer.identity.action&&item.actionOccurrence===layer.identity.actionOccurrence&&item.elementIndex===layer.identity.elementIndex));alignmentStates=alignmentStates.filter(item=>item.key!==layer.key);requestAlignment()};actions.append(remove)}row.append(label,visible,selectedLabel,actions);alignmentLayerList.append(row)}alignmentStatus.textContent=(alignmentProjection.layers?.length||0)+' exact layer(s) · '+alignmentProjection.moveTargetKeys.length+' move target(s) · '+(alignmentPreview?.unavailable?alignmentPreview.reason:alignmentPreview?alignmentPreview.drawn+' drawn · '+alignmentPreview.missing+' sprites unavailable · '+alignmentPreview.palette+' palette':'preview pending');updateAlignmentAvailability();saveAlignment()}
  document.getElementById('alignmentTickOnion').onclick=()=>{const item=model.actions.find(action=>action.number===Number(alignmentAction.value));if(item?.frames?.length)vscode.postMessage({type:'original',action:item.number,frameIndex:Math.max(0,Math.min(item.frames.length-1,Number(alignmentElement.value)-1))})};alignmentAction.onchange=alignmentElement.oninput=()=>{syncAlignmentElement();saveAlignment();persist()};for(const id of ['alignmentDeltaX','alignmentDeltaY'])document.getElementById(id).oninput=()=>{saveAlignment();persist()};if(sameAir&&Number.isSafeInteger(saved.alignmentElement))alignmentElement.value=String(saved.alignmentElement);alignmentBefore.value=sameAir?String(saved.alignmentBefore||0):String(alignmentBootstrap?.onion?.before||0);alignmentAfter.value=sameAir?String(saved.alignmentAfter||0):String(alignmentBootstrap?.onion?.after||0);alignmentBefore.onchange=requestAlignment;alignmentAfter.onchange=requestAlignment;document.getElementById('alignmentAdd').onclick=()=>{const item=alignmentDescriptor(Number(alignmentAction.value),Math.max(0,Number(alignmentElement.value)-1));if(!alignmentRefs.some(ref=>ref.action===item.action&&ref.actionOccurrence===item.actionOccurrence&&ref.elementIndex===item.elementIndex))alignmentRefs.push(item);requestAlignment()};document.getElementById('alignmentSelectVisible').onclick=()=>{if(!alignmentProjection)return;alignmentStates=(alignmentProjection.layers||[]).map(layer=>({key:layer.key,visible:layer.visible,selected:layer.visible}));requestAlignment()};document.getElementById('alignmentBaseOnly').onclick=()=>{if(!alignmentProjection)return;alignmentStates=(alignmentProjection.layers||[]).map(layer=>({key:layer.key,visible:layer.visible,selected:layer.kind==='base'}));alignmentPrimaryKey=alignmentProjection.baseKey;requestAlignment()};document.getElementById('alignmentClear').onclick=()=>{alignmentRefs=[];alignmentStates=[];alignmentPrimaryKey=null;alignmentBefore.value='0';alignmentAfter.value='0';requestAlignment()};document.getElementById('alignmentRefresh').onclick=requestAlignment;document.getElementById('alignmentApplyMove').onclick=()=>{const dx=Number(document.getElementById('alignmentDeltaX').value),dy=Number(document.getElementById('alignmentDeltaY').value);alignmentStatus.textContent='Review the exact move in the confirmation dialog.';vscode.postMessage({type:'alignmentMove',request:++alignmentRequest,dx,dy,...alignmentEnvelope()})};
  const renderPrimaryWithoutAlignment=renderPrimary;renderPrimary=()=>{const layers=primaryView==='layers';if(!layers&&renderedPrimaryView==='layers'){alignmentRequest+=1;alignmentProjection=null;alignmentPreview=null}alignmentLayers.classList.toggle('hidden',!layers);if(layers){syncPrimarySection();document.getElementById('actionsPanel')?.classList.add('hidden');document.getElementById('actionControls').classList.add('hidden');list.classList.add('hidden');document.getElementById('spriteExplorer').classList.add('hidden');document.getElementById('collisions').classList.add('hidden');document.getElementById('references').classList.add('hidden');document.querySelectorAll('[data-primary]').forEach(button=>{const active=button.dataset.primary==='layers';button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1});fillAlignmentActions();if(!alignmentDeltaRestored){alignmentDeltaRestored=true;restoreAlignmentDelta()}renderAlignment();persist();requestAlignment();return}renderPrimaryWithoutAlignment()};
  addEventListener('message',event=>{const message=event.data||{};if(message.type==='alignmentLayers'&&primaryView==='layers'&&Number(message.request)===alignmentRequest){alignmentProjection=message.projection||null;if(message.error)alignmentStatus.textContent=message.error;renderAlignment()}if(message.type==='alignmentMoveResult'&&primaryView==='layers'&&Number(message.request)===alignmentRequest)alignmentStatus.textContent=message.message||message.status;if(message.type==='selectAction'&&primaryView==='layers'){fillAlignmentActions();requestAlignment()}});renderPrimary();
  `;
}

function airBrowserCloseoutClientScript() {
  return String.raw`
  function explainCurrentDisabled(control,reason,enabledTitle=''){if(!control)return;setActionableDisabled(control,Boolean(control.disabled),control.disabled?(reason||'This action is currently unavailable.'):'',enabledTitle)}
  function updateActionModeSemantics(){const buttons=[...document.querySelectorAll('[data-mode]')],group=buttons[0]?.parentElement;if(group){group.setAttribute('role','group');group.setAttribute('aria-label','Action result layout')}for(const button of buttons){const active=button.dataset.mode===mode;button.setAttribute('aria-pressed',String(active));button.title=(active?'Current layout: ':'Use layout: ')+(button.textContent||button.dataset.mode)}}
  function updateCollisionNavigationAvailability(){const frames=selected?.frames||[],frameCount=frames.length,assignments=collisionInspection?.groups?.[collisionGroup]?.authored?.assignments||[],candidates=collisionInspection?.groups?.[collisionGroup]?.projection?.candidates||[],slotCount=Math.max(0,...candidates.map(candidate=>candidate.slots.length)),frameReason='Choose an AIR Action with at least one frame first.';setActionableDisabled(collisionElementInput,!frameCount,frameReason,'Choose the Action frame to inspect');setActionableDisabled(collisionGroupInput,!frameCount,frameReason,'Choose Clsn1 attack or Clsn2 hurt boxes');setActionableDisabled(collisionPrevElementButton,!frameCount||collisionElement<=0,!frameCount?frameReason:'Already at the first Action frame.','Inspect the previous Action frame');setActionableDisabled(collisionNextElementButton,!frameCount||collisionElement>=frameCount-1,!frameCount?frameReason:'Already at the last Action frame.','Inspect the next Action frame');setActionableDisabled(collisionRecordInput,!assignments.length,'The selected frame has no authored coordinate records.','Choose an authored AIR collision record');setActionableDisabled(collisionPrevRecordButton,!assignments.length||collisionRecord<=0,!assignments.length?'The selected frame has no authored coordinate records.':'Already at the first authored record.','Inspect the previous authored collision record');setActionableDisabled(collisionNextRecordButton,!assignments.length||collisionRecord>=assignments.length-1,!assignments.length?'The selected frame has no authored coordinate records.':'Already at the last authored record.','Inspect the next authored collision record');setActionableDisabled(collisionSlotInput,!slotCount,'No effective collision slots are available for this frame and group.','Choose an effective collision slot');setActionableDisabled(collisionPrevSlotButton,!slotCount||collisionSlot<=0,!slotCount?'No effective collision slots are available for this frame and group.':'Already at the first effective slot.','Inspect the previous effective collision slot');setActionableDisabled(collisionNextSlotButton,!slotCount||collisionSlot>=slotCount-1,!slotCount?'No effective collision slots are available for this frame and group.':'Already at the last effective slot.','Inspect the next effective collision slot')}
  function updatePropertyAvailabilityReasons(){const evidenceReason='Load exact frame evidence in Inspect boxes first.';for(const control of [propertyKind,propertyAttr,propertyTime,propertyOwner,propertyCheck,propertyRequire,propertyPlayer,propertyProjectileIndex,propertyPlayerNo,propertyPlayerId,propertySlot,propertyStack])explainCurrentDisabled(control,evidenceReason,'Edit this reviewed recipe input');const reviewReason=propertyDestinationStatus.textContent||'Open Reviewed collision edit and choose an exact destination first.';for(const control of [propertyDestination,propertyDestinationPrevious,propertyDestinationSlider,propertyDestinationNext,propertyEditAction,propertyExistingValue,propertyReviewField,propertyDestinationApply])explainCurrentDisabled(control,reviewReason,'Review the exact collision-code destination')}
  function updateRuntimeControllerAvailabilityReasons(){const reason=runtimeControllerStatus.textContent||'Open Reviewed source controller and choose one exact controller first.';for(const control of [runtimeController,runtimeControllerSlider,runtimeControllerPrevious,runtimeControllerNext,runtimeControllerGroup,runtimeControllerIndex,...runtimeRectInputs,runtimeControllerReviewButton,runtimeControllerApply])explainCurrentDisabled(control,reason,'Review the exact runtime collision-controller diff')}
  function updateQueryConditionAvailabilityReasons(){const status=document.getElementById('queryConditionStatus'),reason=status?.textContent||'Open Condition destination and choose one exact StateDef and condition first.';for(const id of ['queryConditionState','queryStatePrevious','queryStateSlider','queryStateNext','queryConditionAnchor','queryAnchorPrevious','queryAnchorSlider','queryAnchorNext','queryConditionReviewButton','queryConditionApplyButton'])explainCurrentDisabled(document.getElementById(id),reason,'Review the exact query-condition destination')}
  function updateAssistanceAvailabilityReasons(){const hasFrames=Boolean(selected?.frames?.length),frameReason='Choose an AIR Action with at least one frame first.',hasTargets=assistTargets.length>0,targetReason=hasFrames?'Add at least one target frame first.':frameReason;for(const id of ['assistReference','assistStart','assistEnd','assistAddRange','assistAll','assistClsn1','assistClsn2','assistClsn1Cap','assistClsn2Cap'])explainCurrentDisabled(document.getElementById(id),frameReason,'Configure collision-box copy');setActionableDisabled(document.getElementById('assistClear'),!hasTargets&&!assistLockedFrames.size&&!assistLockedBoxes.size,'No target frames or temporary protections are selected.','Clear target frames and temporary protections');explainCurrentDisabled(assistFrameLock,targetReason,'Protect the viewed target frame');for(const id of ['assistTarget','assistTargetPrev','assistTargetNext'])explainCurrentDisabled(document.getElementById(id),targetReason,'Choose a selected target frame');const protectReason=assistProtectStatus.textContent||'Generate exact proposals to enumerate existing boxes first.';for(const id of ['assistProtectPrev','assistProtectBox','assistProtectNext','assistProtectLock'])explainCurrentDisabled(document.getElementById(id),protectReason,'Review or protect an existing collision box');const reviewReason=assistReviewStatus.textContent||'Generate proposals and select an unlocked box first.';for(const id of ['assistAcceptFrame','assistAcceptGroup','assistBoxPrev','assistBox','assistBoxNext','assistAcceptBox','assistRectX1','assistRectY1','assistRectX2','assistRectY2','assistReviewSelected','assistApplyReviewed'])explainCurrentDisabled(document.getElementById(id),reviewReason,'Review selected collision-box proposals')}
  function installAirBrowserCloseoutSemantics(){for(const id of ['transformStatus','runtimeControllerStatus','propertyStatus','propertyRuntimeEvidenceStatus','propertyDestinationStatus','characterCollisionContextStatus','queryConditionStatus','assistProtectStatus','assistTargetLabel','assistBoxLabel']){const node=document.getElementById(id);if(node){node.setAttribute('role','status');node.setAttribute('aria-live','polite')}}const assistPreview=document.getElementById('assistCanvas');if(assistPreview){assistPreview.setAttribute('role','img');assistPreview.setAttribute('aria-label','Original and proposed collision box comparison');assistPreview.setAttribute('aria-describedby','assistStatus assistReadout')}transformCanvas.setAttribute('aria-describedby','transformStatus transformReadout');transformCanvas.title='Pointer: choose a custom pivot. Keyboard: use the exact Pivot X and Pivot Y fields.';const summary=collisionSummaryNode;summary.setAttribute('role','status');summary.setAttribute('aria-live','polite');summary.removeAttribute('aria-labelledby');const layers=document.querySelector('.collision-layers'),records=document.getElementById('authoredRecordNavigation');if(layers&&records&&!document.getElementById('collisionInspectPanel')){const panel=document.createElement('section');panel.id='collisionInspectPanel';panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','airCollisionInspectTab');layers.before(panel);panel.append(layers,records);collisionInspectParts.splice(0,collisionInspectParts.length,panel);document.getElementById('airCollisionInspectTab')?.setAttribute('aria-controls','collisionInspectPanel')}updateActionModeSemantics();updateCollisionNavigationAvailability();updatePropertyAvailabilityReasons();updateRuntimeControllerAvailabilityReasons();updateQueryConditionAvailabilityReasons();updateAssistanceAvailabilityReasons()}
  const renderCloseoutBase=render;render=(...args)=>{renderCloseoutBase(...args);updateActionModeSemantics()};const renderCollisionsCloseoutBase=renderCollisions;renderCollisions=()=>{renderCollisionsCloseoutBase();updateCollisionNavigationAvailability()};const renderPropertiesCloseoutBase=renderProperties;renderProperties=()=>{renderPropertiesCloseoutBase();updatePropertyAvailabilityReasons();updateQueryConditionAvailabilityReasons()};const renderDestinationReviewCloseoutBase=renderDestinationReview;renderDestinationReview=()=>{renderDestinationReviewCloseoutBase();updatePropertyAvailabilityReasons()};const renderRuntimeControllerReviewCloseoutBase=renderRuntimeControllerReview;renderRuntimeControllerReview=()=>{renderRuntimeControllerReviewCloseoutBase();updateRuntimeControllerAvailabilityReasons()};const renderQueryConditionCloseoutBase=renderQueryCondition;renderQueryCondition=()=>{renderQueryConditionCloseoutBase();updateQueryConditionAvailabilityReasons()};const renderAssistanceCloseoutBase=renderAssistance;renderAssistance=()=>{renderAssistanceCloseoutBase();updateAssistanceAvailabilityReasons()};installAirBrowserCloseoutSemantics();
  `;
}

function html(data) {
  const page = require('./air_pushbox_browser_client').install(require('./air_inspector_companion').installBrowser(htmlBase(data)));
  return protect(data.ownerDef && !data.uiOwner ? require('./air_browser_chrome').install(page) : page);
}
function htmlBase(data) {
  const uxStyles = `.purpose{padding:6px 8px;border-bottom:1px solid var(--vscode-panel-border);background:var(--vscode-sideBar-background);line-height:1.35}.purpose b{margin-right:5px}.mode-help{margin:0;padding:6px 8px;border-bottom:1px solid var(--vscode-panel-border);color:var(--vscode-descriptionForeground);line-height:1.35}.collision-card>p{margin:4px 0 8px}.empty-state{padding:8px;border:1px dashed var(--vscode-panel-border);background:var(--vscode-textCodeBlock-background);color:var(--vscode-descriptionForeground);line-height:1.4}.tools{flex-wrap:wrap}.tools>*{min-width:0}.property-controls>*{min-width:0}.property-controls input,.property-controls select{width:100%;min-width:0}.property-controls.assistance-setup{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:6px;padding:8px}.property-controls.assistance-setup>label{display:grid!important;grid-template-columns:1fr!important;gap:4px}.assist-card{min-width:0;padding:7px;border:1px solid var(--vscode-panel-border);background:var(--vscode-sideBar-background)}.assistance-review-grid label{display:grid;gap:4px}.inline-controls{display:grid!important;grid-template-columns:auto minmax(54px,1fr) auto!important;gap:4px;align-items:center}.range-fields{display:grid!important;grid-template-columns:minmax(54px,1fr) auto minmax(54px,1fr)!important;gap:4px;align-items:center}.property-controls.assistance-setup>.group-limit{display:grid!important;grid-template-columns:auto minmax(54px,1fr)!important;gap:5px;align-items:center}.assistance-actions{display:flex;gap:4px;flex-wrap:wrap;align-items:end}.assist-canvas-wrap{padding:8px;overflow:hidden}.assist-canvas-wrap canvas{display:block;max-width:100%}.property-sources>.tools,.collisions>.tools{min-width:0}.sprite-explorer{overflow:auto;min-height:0}.sprite-filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(145px,1fr));gap:6px;padding:6px 8px;border-bottom:1px solid var(--vscode-panel-border)}.sprite-filters label{display:grid;gap:3px;min-width:0}.sprite-filters input,.sprite-filters select{width:100%;min-width:0}.sprite-thumb-toggle{display:flex;align-items:center;gap:4px}.sprite-list.grid-view{display:grid;grid-template-columns:repeat(auto-fill,minmax(max(96px,var(--sprite-thumb-size,56px)),1fr));gap:6px;padding:8px}.sprite-list.list-view{display:grid;padding:8px}.sprite-card{display:flex;min-width:0;align-items:center;gap:5px;justify-content:flex-start;background:transparent;overflow-wrap:anywhere}.grid-view .sprite-card{min-height:92px;flex-direction:column;justify-content:center}.sprite-card.selected{outline:2px solid var(--vscode-focusBorder);background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}.sprite-card img,.sprite-card .missing{width:var(--sprite-thumb-size,56px);height:var(--sprite-thumb-size,56px);object-fit:contain;image-rendering:pixelated;background:#132033}#spriteAnimationDialog{width:min(680px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow:auto;background:var(--vscode-editor-background);color:var(--vscode-foreground);border:1px solid var(--vscode-focusBorder)}#spriteAnimationDialog::backdrop{background:rgba(0,0,0,.55)}.sprite-dialog-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:8px;align-items:end}.sprite-dialog-fields label{display:grid;gap:4px}#spritePreview{max-height:220px;overflow:auto;padding:8px;border:1px solid var(--vscode-panel-border);white-space:pre-wrap}button:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}@media(max-width:520px){.property-controls.assistance-setup{grid-template-columns:1fr}.collision-nav{grid-template-columns:auto minmax(48px,1fr) auto}.collision-nav>span{grid-column:1/-1}.property-controls{grid-template-columns:1fr}.assistance-review-grid{display:grid;grid-template-columns:1fr}}`;
  const scrollStyles = `html{min-height:100%}body{height:auto!important;min-height:100vh;display:block!important;overflow-x:hidden!important;overflow-y:auto!important}.panel{height:auto!important;display:block!important;overflow:visible!important}.panel>.references,.panel>.collisions,.panel>.sprite-explorer,.panel>.alignment-layers,#actionsPanel,#actionsPanel>.list,.list,.combined-list,.combined-grid{height:auto!important;max-height:none!important;overflow:visible!important}#actionsPanel{display:block!important}.list.mode-combined{overflow:visible!important}@media(max-width:600px){.list.mode-combined{grid-template-columns:1fr!important}.combined-list{max-height:none!important;border-right:0;border-bottom:1px solid var(--vscode-panel-border)}}`;
  const markup = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${uxStyles}${scrollStyles}${companionBrowserStyle()}${entityHeader.style()}${presentation.style()}${contextHelp.style()}
  :root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;height:100vh;overflow:hidden;display:flex;flex-direction:column;font:13px var(--vscode-font-family);background:var(--vscode-editor-background);color:var(--vscode-foreground)}button,input,select{font:inherit;color:inherit;background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);padding:5px}.bar,.manage,.tabs,.tools{display:flex;align-items:center;gap:6px;padding:6px 8px;border-bottom:1px solid var(--vscode-panel-border)}.bar{min-height:44px;flex:0 0 auto;flex-wrap:wrap;overflow-x:hidden;white-space:normal}.bar strong{margin-right:auto}.manage{flex-wrap:wrap}.manage .status{margin-left:auto}.panel{min-height:0;flex:1 1 auto;display:flex;flex-direction:column;border-top:3px solid #4aa3ff}.tabs button.active{background:var(--vscode-button-background);color:var(--vscode-button-foreground);outline:2px solid var(--vscode-focusBorder)}.tools input{width:100%}.list,.references,.collisions{overflow:auto;min-height:0}.action{display:grid;width:100%;grid-template-columns:76px 1fr;gap:10px;align-items:center;text-align:left;border:0;border-bottom:1px solid var(--vscode-panel-border);background:transparent;padding:7px}.action:hover,.action.active{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}.action.marked{box-shadow:inset 3px 0 var(--vscode-charts-green)}.action img,.missing{width:72px;height:60px;object-fit:contain;image-rendering:pixelated;background:#132033}.missing{display:grid;place-items:center;color:var(--vscode-descriptionForeground)}.list.mode-list .action,.combined-list .action{display:block}.list.mode-list .action img,.list.mode-list .missing,.combined-list .action img,.combined-list .missing{display:none}.list.mode-grid,.combined-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(108px,1fr));align-content:start}.list.mode-grid .action,.combined-grid .action{display:flex;min-height:105px;flex-direction:column;text-align:center}.list.mode-combined{display:grid;grid-template-columns:minmax(130px,34%) minmax(108px,1fr);min-width:238px;overflow:hidden}.combined-list,.combined-grid{overflow:auto;min-height:0}.combined-list{border-right:1px solid var(--vscode-panel-border)}.hidden{display:none!important}.reference,.collision-card{padding:8px;border-bottom:1px solid var(--vscode-panel-border);border-left:4px solid var(--vscode-descriptionForeground)}.collision-card.authored{border-left-color:var(--vscode-testing-iconPassed)}.collision-card.parsed{border-left-color:var(--vscode-charts-blue)}.collision-card.runtime{border-left-color:var(--vscode-charts-purple)}.collision-nav{display:grid;grid-template-columns:auto minmax(80px,1fr) auto auto;gap:6px;align-items:center}.collision-record-nav{grid-template-columns:auto minmax(80px,1fr) auto}.collision-nav input{width:100%}.collision-layers{display:grid;grid-template-columns:repeat(3,minmax(180px,1fr));gap:8px;padding:8px}.transform-controls,.property-controls{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:6px;padding:8px}.transform-controls label,.property-controls label{display:grid;grid-template-columns:auto minmax(62px,1fr);gap:5px;align-items:center}.transform-angle{display:grid;grid-template-columns:auto minmax(80px,1fr) auto 70px;gap:4px}.transform-stage{display:grid;grid-template-columns:minmax(260px,2fr) minmax(180px,1fr);gap:8px;padding:8px}.transform-stage canvas{width:100%;height:360px;border:1px solid var(--vscode-panel-border);background:var(--vscode-editor-background);touch-action:none}.transform-readout{white-space:pre-wrap}.property-preview{margin:8px;padding:8px;white-space:pre-wrap;overflow:auto;border:1px solid var(--vscode-panel-border);background:var(--vscode-textCodeBlock-background)}.property-sources{padding:0 8px 8px}.reference.focused{outline:2px solid var(--vscode-focusBorder);outline-offset:-3px;background:var(--vscode-list-inactiveSelectionBackground)}.reference.exact{border-left-color:var(--vscode-testing-iconPassed)}.reference.unresolved,.reference.missing,.reference.ambiguous{border-left-color:var(--vscode-editorWarning-foreground)}.badge{float:right;border:1px solid currentColor;border-radius:8px;padding:1px 6px;font-size:10px}.muted{color:var(--vscode-descriptionForeground)}@media(max-width:760px){.collision-layers,.transform-stage{grid-template-columns:1fr}}@media(max-width:600px){.manage .status{width:100%;margin-left:0}.list.mode-combined{grid-template-columns:minmax(130px,34%) minmax(108px,1fr)}}
  </style></head><body>${entityHeader.html()}<header class="bar"><strong>AIR Actions Browser</strong>${require('./air_browser_picker_control').pickerControlHtml()}<button id="browserUndo" title="Undo the last edit in the focused file">↶ Undo</button><button id="browserRedo" title="Redo the last edit in the focused file">↷ Redo</button><button id="windowMode" data-ikm-action-icon="↗" aria-label="Float Window" title="Float Window"><span data-ikm-action-label>Float Window</span></button><button id="original" data-ikm-action-icon="▣" aria-label="Focus AIR Viewer" title="Focus AIR Viewer"><span data-ikm-action-label>Focus AIR Viewer</span></button><button id="browserOwner" type="button" title="Choose the exact character DEF associated with this AIR">Choose character DEF…</button><span id="browserOwnerStatus" class="muted" role="status"></span><button id="source" data-ikm-action-icon="↗" aria-label="Open AIR Source Beside" title="Open the selected AIR source in a separate editor group and keep this browser available"><span data-ikm-action-label>Open AIR Source Beside</span></button><button id="closeBrowser" data-ikm-action-icon="×" aria-label="Close Browser" title="Close only this AIR Actions Browser"><span data-ikm-action-label>Close Browser</span></button>${presentation.chooserHtml()}</header><main class="panel"><div class="tabs"><button data-primary="actions">Actions</button><button data-primary="collisions">Collisions</button><button data-primary="references">References</button></div><div id="actionControls">${hasRightActionOrganizer(data.browserRole,data)?'<button type="button" id="openOrganizerAction">Open Action</button>':''}<div class="manage"><select id="sort"><option value="number">Actions by number</option><option value="category">Functional categories</option><option value="name">Actions by name</option><option value="source">AIR source order</option></select><button id="newAction">New Action…</button><button id="duplicateAction">Duplicate Action…</button><button id="deleteActions">Delete Selected…</button><button id="markVisible">Mark Visible</button><button id="clearMarks">Clear</button><button id="showMarked" aria-pressed="false">Show marked</button><button id="clearHidden">Clear hidden</button><button id="invertVisible">Invert visible</button><span id="selectionStatus" class="status muted"></span></div><div class="tabs"><button data-mode="list">List</button><button data-mode="grid">Thumbnails</button><button data-mode="combined">Combined</button></div><div class="tools"><input id="filter" placeholder="Filter actions"></div></div><div class="list mode-combined" id="list"></div><section class="collisions hidden" id="collisions"><div class="tools collision-nav"><button id="collisionPrevElement" title="Previous element" aria-label="Previous element" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous element</span></button><input id="collisionElement" type="range" min="0" max="0" value="0" aria-label="Animation element"><button id="collisionNextElement" title="Next element" aria-label="Next element" data-ikm-action-icon="▶"><span data-ikm-action-label>Next element</span></button><select id="collisionGroup"><option value="clsn1">Clsn1</option><option value="clsn2">Clsn2</option></select></div><div class="muted" id="collisionSummary" style="padding:8px"></div><div class="collision-layers"><section class="collision-card authored"><b>Authored AIR evidence</b><div id="collisionAuthored"></div></section><section class="collision-card parsed"><b>Parsed AIR collision preview</b><div class="muted">Pre-runtime target projection; runtime additions are not applied.</div><div class="collision-nav collision-record-nav"><button id="collisionPrevSlot" title="Previous parsed slot" aria-label="Previous parsed slot" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous parsed slot</span></button><input id="collisionSlot" type="range" min="0" max="0" value="0" aria-label="Parsed collision slot"><button id="collisionNextSlot" title="Next parsed slot" aria-label="Next parsed slot" data-ikm-action-icon="▶"><span data-ikm-action-label>Next parsed slot</span></button></div><div id="collisionParsed"></div><details id="collisionEditImpact"><summary>Edit ownership</summary><div id="collisionEditImpactBody" class="muted"></div></details></section><section class="collision-card runtime"><b>Runtime additions</b><div id="collisionRuntime"></div></section></div><div class="tools collision-nav collision-record-nav"><button id="collisionPrevRecord" title="Previous authored record" aria-label="Previous authored record" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous authored record</span></button><input id="collisionRecord" type="range" min="0" max="0" value="0" aria-label="Authored collision record"><button id="collisionNextRecord" title="Next authored record" aria-label="Next authored record" data-ikm-action-icon="▶"><span data-ikm-action-label>Next authored record</span></button></div></section><section class="references hidden" id="references"><div class="tabs" role="tablist" aria-label="Reference type"><button data-reference-view="animations">Animations</button><button data-reference-view="collision">Collision code</button></div><div class="tools"><select id="referenceScope"><option value="selected">Selected Action</option><option value="all">Whole character</option></select><select id="referenceStatus"><option value="all">All reference statuses</option><option value="exact">Exact only</option><option value="unresolved">Unresolved / missing / ambiguous</option></select><select id="collisionCategory" class="hidden"><option value="all">All collision categories</option><option value="geometry-mutation">Geometry mutation</option><option value="eligibility-filtering">Eligibility / filtering</option><option value="contact-consumer">Attack / reversal consumers</option><option value="collision-inspection">Collision reads / queries</option></select><select id="collisionRelation" class="hidden"><option value="all">All relationships</option><option value="same-state">Same StateDef</option><option value="conditional/dynamic">Conditional / dynamic</option><option value="global/shared">Global / shared</option><option value="unresolved">Unresolved</option></select><input id="referenceFilter" placeholder="Filter references"></div><div class="muted" id="referenceSummary" style="padding:8px"></div><div id="referenceList"></div></section></main><script>
  const nativeWebview=acquireVsCodeApi(),wireRenderToken=${json(data.browserRenderToken || '')},renderScopedMessages=new Set(${json([...RENDER_SCOPED_MESSAGES])});
  const vscode=wireRenderToken?{
    getState:()=>nativeWebview.getState(),setState:state=>nativeWebview.setState(state),
    postMessage:message=>nativeWebview.postMessage(renderScopedMessages.has(message.type)?{...message,browserRenderToken:wireRenderToken}:message)
  }:nativeWebview;
  addEventListener('message',event=>{
    const replyToken=event.data?.browserRenderToken;
    if(typeof replyToken==='string'&&replyToken!==wireRenderToken)event.stopImmediatePropagation();
  },true);
  ${presentation.clientScript({vscodeVariable:'vscode'})}${contextHelp.clientScript()}
  const model=${json(data)},localState=vscode.getState()||{};
  const sameConnectedBinding=JSON.stringify(localState.connectedAirBinding??null)===JSON.stringify(model.connectedAirBinding??null)&&(!model.connectedAirBinding||JSON.stringify(localState.ownerDefs)===JSON.stringify(model.ownerDefs));
  const sameSavedBinding=localState.airPath===model.airPath&&localState.sffPath===model.sffPath&&localState.ownerDef===model.ownerDef&&(localState.uiOwner||'')===(model.uiOwner||'')&&(localState.uiOwnerHash||'')===(model.uiOwnerHash||'')&&localState.sourceFingerprint===model.sourceFingerprint&&sameConnectedBinding&&(!model.browserId||!localState.browserId||localState.browserId===model.browserId);
  const sameRender=typeof model.browserRenderToken==='string'&&localState.browserRenderToken===model.browserRenderToken&&sameSavedBinding;
  const saved=sameRender?localState:(model.retargetState||localState),sameAir=Boolean(model.retargetState)||sameSavedBinding,forceInitialView=!sameRender&&(model.forceInitialView||Boolean(model.initialOccurrence));
  const browserViews=['actions','sprites','layers','collisions','references','pushboxes','inspector'];
  if(model.retargetState&&!sameRender)vscode.setState(saved);
  let selected=model.actions.find(a=>a.number===(sameAir&&Number.isInteger(saved.action)&&!forceInitialView?saved.action:model.initialAction))||model.actions[0]||null;
  let marked=new Set(sameAir?(saved.marked||[selected?.number].filter(Number.isInteger)):[selected?.number].filter(Number.isInteger)),anchor=sameAir&&Number.isInteger(saved.anchor)?saved.anchor:selected?.number;
  const organizerOpen=document.getElementById('openOrganizerAction');
  let mode=organizerOpen?(sameAir&&saved.mode)||model.rightActionView||'list':saved.mode||'combined',sortMode=saved.sortMode||'number',primaryView=!forceInitialView&&sameAir&&browserViews.includes(saved.primaryView)?saved.primaryView:model.initialView;
  let lastBrowserCardFocus=null,hasLiveBrowserFocus=false,passiveStartupInput=false;
  let passiveScrollPending=model.passiveRefresh&&sameAir;
  let browserHeaderPinned = saved.browserHeaderPinned !== false;
  let referenceView=forceInitialView&&model.initialView==='references'?model.initialReferenceView:(sameAir?saved.referenceView||'animations':model.initialReferenceView||'animations');
  let focusedOccurrence=(forceInitialView&&model.initialOccurrence)||(sameAir?saved.focusedOccurrence||'':''),collisionElement=forceInitialView?model.initialElementIndex:(sameAir&&Number.isInteger(saved.collisionElement)?saved.collisionElement:model.initialElementIndex);
  let collisionGroup=forceInitialView?model.initialCollisionGroup:(sameAir&&['clsn1','clsn2'].includes(saved.collisionGroup)?saved.collisionGroup:model.initialCollisionGroup),collisionRecord=forceInitialView?model.initialCollisionRecord:(sameAir&&Number.isInteger(saved.collisionRecord)?saved.collisionRecord:model.initialCollisionRecord),collisionSlot=forceInitialView?model.initialCollisionSlot:(sameAir&&Number.isInteger(saved.collisionSlot)?saved.collisionSlot:model.initialCollisionSlot),collisionInspection=null,collisionEditImpact=null,collisionRoutes=[],collisionRequest=0,floating=Boolean(saved.floating),thumbs=new Map(),mutationBusy=false;
  let renderedPrimaryView=primaryView;const windowMode=document.getElementById('windowMode'),original=document.getElementById('original'),source=document.getElementById('source'),closeBrowser=document.getElementById('closeBrowser'),sort=document.getElementById('sort'),filter=document.getElementById('filter'),list=document.getElementById('list'),newAction=document.getElementById('newAction'),duplicateAction=document.getElementById('duplicateAction'),deleteActions=document.getElementById('deleteActions'),markVisible=document.getElementById('markVisible'),clearMarks=document.getElementById('clearMarks'),selectionStatus=document.getElementById('selectionStatus'),referenceScope=document.getElementById('referenceScope'),referenceStatus=document.getElementById('referenceStatus'),collisionCategory=document.getElementById('collisionCategory'),collisionRelation=document.getElementById('collisionRelation'),referenceFilter=document.getElementById('referenceFilter'),collisionElementInput=document.getElementById('collisionElement'),collisionGroupInput=document.getElementById('collisionGroup'),collisionRecordInput=document.getElementById('collisionRecord'),collisionSlotInput=document.getElementById('collisionSlot'),collisionPrevElementButton=document.getElementById('collisionPrevElement'),collisionNextElementButton=document.getElementById('collisionNextElement'),collisionPrevRecordButton=document.getElementById('collisionPrevRecord'),collisionNextRecordButton=document.getElementById('collisionNextRecord'),collisionPrevSlotButton=document.getElementById('collisionPrevSlot'),collisionNextSlotButton=document.getElementById('collisionNextSlot'),collisionSummaryNode=document.getElementById('collisionSummary'),collisionAuthoredNode=document.getElementById('collisionAuthored'),collisionParsedNode=document.getElementById('collisionParsed'),collisionEditImpactBody=document.getElementById('collisionEditImpactBody'),collisionRuntimeNode=document.getElementById('collisionRuntime');
  let collisionMode=forceInitialView?model.initialCollisionMode:(sameAir&&['inspect','transform','properties','assistance'].includes(saved.collisionMode)?saved.collisionMode:model.initialCollisionMode),transformAvailability={resolved:false,available:false,reason:'Load exact collision evidence first.'},transformProjection=null,transformScaleSource=null,transformRequest=0,pivotRequest=0,transformViewport=null,runtimeControllerResponse=null,runtimeControllerRequest=0,runtimeApplyRequest=0,propertyProjection=null,propertyRequest=0,destinationReview=null,destinationRequest=0,applyRequest=0,existingItem=null,existingValue='',assistanceProjection=null,assistanceRequest=0;
  const collisionInspectParts=[document.querySelector('.collision-layers'),collisionRecordInput.closest('.tools')],collisionModeTabs=document.createElement('div');collisionModeTabs.className='tabs';collisionModeTabs.innerHTML='<button data-collision-mode="inspect">Inspect</button><button data-collision-mode="transform" class="hidden">Transform preview</button><button data-collision-mode="properties">Properties</button><button data-collision-mode="assistance">Assistance</button>';collisionSummaryNode.before(collisionModeTabs);
  const collisionTransform=document.createElement('section');collisionTransform.id='collisionTransform';collisionTransform.className='hidden';collisionTransform.setAttribute('role','tabpanel');collisionTransform.setAttribute('aria-labelledby','airCollisionTransformTab');collisionTransform.innerHTML='<div id="transformInputControls" class="transform-controls"><label>Scale X <input id="transformScaleX" type="number" step="0.05" value="1"></label><label>Scale Y <input id="transformScaleY" type="number" step="0.05" value="1"></label><label>Angle <span class="transform-angle"><button id="transformAngleDown" title="Decrease angle" aria-label="Decrease angle" data-ikm-action-icon="◀"><span data-ikm-action-label>Decrease angle</span></button><input id="transformAngle" type="range" min="-360" max="360" step="1" value="0"><button id="transformAngleUp" title="Increase angle" aria-label="Increase angle" data-ikm-action-icon="▶"><span data-ikm-action-label>Increase angle</span></button><input id="transformAngleNumber" type="number" step="1" value="0"></span></label><label>Pivot <select id="transformPivotPreset"><option value="axis">AIR axis</option><option value="center">Box center</option><option value="top-left">Top left</option><option value="top-right">Top right</option><option value="bottom-right">Bottom right</option><option value="bottom-left">Bottom left</option><option value="custom">Custom / drag</option></select></label><label>Pivot X <input id="transformPivotX" type="number" step="0.5" value="0"></label><label>Pivot Y <input id="transformPivotY" type="number" step="0.5" value="0"></label></div><div id="transformStatus" class="muted" style="padding:0 8px">Known-input plan preview — not live runtime.</div><div class="transform-stage"><canvas id="transformCanvas" width="900" height="500" aria-label="Transformed collision preview"></canvas><div id="transformReadout" class="transform-readout muted"></div></div><details id="runtimeControllerReview" class="property-sources"><summary>Reviewed source controller</summary><div class="tools collision-record-nav"><button id="runtimeControllerPrevious" title="Previous exact controller" aria-label="Previous exact controller" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous exact controller</span></button><input id="runtimeControllerSlider" type="range" min="0" max="0" value="0" aria-label="Exact runtime collision controller"><button id="runtimeControllerNext" title="Next exact controller" aria-label="Next exact controller" data-ikm-action-icon="▶"><span data-ikm-action-label>Next exact controller</span></button></div><div class="transform-controls"><label>Controller <select id="runtimeController"><option value="">Choose exact controller</option></select></label><label>Group <select id="runtimeControllerGroup"><option value="-1">All</option><option value="0">None</option><option value="1">Clsn1</option><option value="2">Clsn2</option><option value="3">Size</option><option value="4">Dummy</option></select></label><label>Index <input id="runtimeControllerIndex" type="number" step="1" value="0"></label><label class="runtime-rect">Left <input id="runtimeRectLeft" type="number" step="1" value="0"></label><label class="runtime-rect">Top <input id="runtimeRectTop" type="number" step="1" value="0"></label><label class="runtime-rect">Right <input id="runtimeRectRight" type="number" step="1" value="0"></label><label class="runtime-rect">Bottom <input id="runtimeRectBottom" type="number" step="1" value="0"></label></div><div class="tools"><span id="runtimeControllerKind" class="badge">No controller</span><button id="runtimeControllerReviewButton">Review exact diff</button><button id="runtimeControllerApply" class="hidden" disabled>Apply reviewed diff…</button></div><div id="runtimeControllerStatus" class="muted" style="padding:0 8px">Open this section to scan exact assigned ZSS sources.</div><pre id="runtimeControllerDiff" class="property-preview"></pre></details>';document.getElementById('collisions').append(collisionTransform);
  const transformModeButton=collisionModeTabs.querySelector('[data-collision-mode="transform"]'),transformInputControls=document.getElementById('transformInputControls'),transformScaleX=document.getElementById('transformScaleX'),transformScaleY=document.getElementById('transformScaleY'),transformAngle=document.getElementById('transformAngle'),transformAngleNumber=document.getElementById('transformAngleNumber'),transformPivotPreset=document.getElementById('transformPivotPreset'),transformPivotX=document.getElementById('transformPivotX'),transformPivotY=document.getElementById('transformPivotY'),transformStatus=document.getElementById('transformStatus'),transformCanvas=document.getElementById('transformCanvas'),transformReadout=document.getElementById('transformReadout'),runtimeControllerReview=document.getElementById('runtimeControllerReview'),runtimeController=document.getElementById('runtimeController'),runtimeControllerSlider=document.getElementById('runtimeControllerSlider'),runtimeControllerPrevious=document.getElementById('runtimeControllerPrevious'),runtimeControllerNext=document.getElementById('runtimeControllerNext'),runtimeControllerGroup=document.getElementById('runtimeControllerGroup'),runtimeControllerIndex=document.getElementById('runtimeControllerIndex'),runtimeControllerKind=document.getElementById('runtimeControllerKind'),runtimeControllerStatus=document.getElementById('runtimeControllerStatus'),runtimeControllerDiff=document.getElementById('runtimeControllerDiff'),runtimeControllerReviewButton=document.getElementById('runtimeControllerReviewButton'),runtimeControllerApply=document.getElementById('runtimeControllerApply'),runtimeRectInputs=['runtimeRectLeft','runtimeRectTop','runtimeRectRight','runtimeRectBottom'].map(id=>document.getElementById(id));
  const collisionProperties=document.createElement('section');collisionProperties.id='collisionProperties';collisionProperties.className='hidden';collisionProperties.setAttribute('role','tabpanel');collisionProperties.setAttribute('aria-labelledby','airCollisionPropertiesTab');collisionProperties.innerHTML='<div class="property-controls"><label>Screen <select id="propertyFamily"><option value="eligibility">Eligibility</option><option value="contact">Contact</option><option value="queries">Queries</option><option value="source">Existing source</option></select></label><label id="propertyKindLabel">Recipe <select id="propertyKind"></select></label><label id="propertyAttrLabel">Attributes <input id="propertyAttr" value="SCA, AA, AP, AT"></label><label id="propertyTimeLabel">Time <input id="propertyTime" type="number" value="1"></label><label id="propertyOwnerLabel">Owner group <select id="propertyOwner"><option>Clsn1</option><option>Clsn2</option><option>Size</option></select></label><label id="propertyCheckLabel">Opposing group <select id="propertyCheck"><option>Clsn2</option><option>Clsn1</option><option>Size</option><option>All</option><option>Dummy</option></select></label><label id="propertyRequireLabel">Required group <select id="propertyRequire"><option>None</option><option>Clsn2</option><option>Clsn1</option><option>Size</option><option>All</option><option>Dummy</option></select></label><label id="propertyPlayerLabel">Target player <input id="propertyPlayer" value="p2, ID"></label><label id="propertyProjectileIndexLabel">Projectile list index <input id="propertyProjectileIndex" type="number" min="0" value="0"></label><details id="propertyAdvanced"><summary>Advanced eligibility</summary><div class="property-controls"><label>PlayerNo <input id="propertyPlayerNo"></label><label>PlayerID <input id="propertyPlayerId"></label><label>Slot <input id="propertySlot" type="number" min="0" max="7" value="0"></label><label><input id="propertyStack" type="checkbox"> Stack</label></div></details></div><div id="propertyStatus" class="muted" style="padding:0 8px"></div><pre id="propertyPreview" class="property-preview"></pre><details id="propertyRuntimeEvidence" class="property-sources hidden"><summary>Runtime groups / query evidence</summary><div id="propertyRuntimeEvidenceStatus" class="muted"></div><div id="propertyRuntimeEvidenceRows"></div></details><details id="propertyDestinationReview" class="hidden"><summary>Reviewed collision edit</summary><div class="property-controls"><label id="propertyDestinationLabel">Exact ZSS destination <select id="propertyDestination"><option value="">Choose destination</option></select></label><span><button id="propertyDestinationPrevious" title="Previous reviewed item" aria-label="Previous reviewed item" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous reviewed item</span></button><input id="propertyDestinationSlider" type="range" min="0" max="0" value="0" aria-label="Reviewed item position"><button id="propertyDestinationNext" title="Next reviewed item" aria-label="Next reviewed item" data-ikm-action-icon="▶"><span data-ikm-action-label>Next reviewed item</span></button></span><label id="propertyEditActionLabel" class="hidden">Edit <select id="propertyEditAction"><option value="replace">Replace</option><option value="remove">Remove</option></select></label><label id="propertyExistingValueLabel" class="hidden">Recipe value <input id="propertyExistingValue"></label><button id="propertyReviewField" class="hidden">Review field diff</button><button id="propertyDestinationApply" class="hidden">Apply reviewed diff…</button></div><div id="propertyDestinationStatus" class="muted" style="padding:0 8px"></div><pre id="propertyDestinationDiff" class="property-preview"></pre></details><div id="propertySources" class="property-sources hidden"></div><details id="characterCollisionContext" class="property-sources"><summary>Character collision context</summary><div class="tools"><button id="openMoveConstants">Open Move Constants</button><button id="openAirPushRuntime">Open AIR Push / Runtime</button></div><div id="characterCollisionContextStatus" class="muted"></div><div id="characterCollisionContextRows"></div><div class="muted">Copy Action aliases remain read-only; authoritative Action and source navigation stays in References. Width, Height, Depth, PlayerPush, sizePushOnly, projTypeCollision, clsnProxy, and ownClsnScale remain documented handoffs unless exact source evidence is shown here.</div></details>';document.getElementById('collisions').append(collisionProperties);
  const collisionAssistance=document.createElement('section');collisionAssistance.id='collisionAssistance';collisionAssistance.className='hidden';collisionAssistance.innerHTML='<div class="property-controls"><label>Reference frame <span><button id="assistRefPrev" title="Previous reference frame" aria-label="Previous reference frame" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous reference frame</span></button><input id="assistReference" type="range" min="0" max="0" value="0"><button id="assistRefNext" title="Next reference frame" aria-label="Next reference frame" data-ikm-action-icon="▶"><span data-ikm-action-label>Next reference frame</span></button></span></label><label>Target range <span><input id="assistStart" type="number" min="0" value="0" style="width:70px"> – <input id="assistEnd" type="number" min="0" value="0" style="width:70px"></span></label><span><button id="assistAddRange">Add range</button><button id="assistAll">All visible</button><button id="assistClear">Clear</button></span><label><input id="assistClsn1" type="checkbox" checked> Clsn1 cap <input id="assistClsn1Cap" type="number" min="0" max="64" value="4"></label><label><input id="assistClsn2" type="checkbox" checked> Clsn2 cap <input id="assistClsn2Cap" type="number" min="0" max="64" value="4"></label><label><input id="assistFrameLock" type="checkbox"> Lock viewed target frame</label><button id="assistGenerate">Generate / Refresh</button></div><div id="assistStatus" class="muted" style="padding:0 8px">Read-only source-backed proposals. No AIR edits or runtime simulation.</div><div class="tools collision-nav"><button id="assistTargetPrev" title="Previous target frame" aria-label="Previous target frame" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous target frame</span></button><input id="assistTarget" type="range" min="0" max="0" value="0"><button id="assistTargetNext" title="Next target frame" aria-label="Next target frame" data-ikm-action-icon="▶"><span data-ikm-action-label>Next target frame</span></button><span id="assistTargetLabel"></span></div><details id="assistProtection"><summary>Protection</summary><div class="tools"><button id="assistProtectClsn1">Clsn1</button><button id="assistProtectClsn2">Clsn2</button><button id="assistProtectPrev" title="Previous existing collision box" aria-label="Previous existing collision box" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous existing collision box</span></button><input id="assistProtectBox" type="range" min="0" max="0" value="0" aria-label="Existing collision box"><button id="assistProtectNext" title="Next existing collision box" aria-label="Next existing collision box" data-ikm-action-icon="▶"><span data-ikm-action-label>Next existing collision box</span></button><span id="assistProtectLabel"></span><label><input id="assistProtectLock" type="checkbox"> Protect this existing box</label></div><div id="assistProtectStatus" class="muted">Temporary proposal protection; this does not edit AIR or accept a proposal.</div></details><canvas id="assistCanvas" width="900" height="360" style="width:100%;height:300px;border:1px solid var(--vscode-panel-border)"></canvas><pre id="assistReadout" class="property-preview"></pre><details id="assistSelectionReview"><summary>Selection review</summary><div class="tools"><label><input id="assistAcceptFrame" type="checkbox"> Whole frame</label><button id="assistReviewClsn1">Clsn1</button><button id="assistReviewClsn2">Clsn2</button><label><input id="assistAcceptGroup" type="checkbox"> Whole group</label></div><div class="tools collision-nav"><button id="assistBoxPrev" title="Previous proposal" aria-label="Previous proposal" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous proposal</span></button><input id="assistBox" type="range" min="0" max="0" value="0" aria-label="Assistance proposal box"><button id="assistBoxNext" title="Next proposal" aria-label="Next proposal" data-ikm-action-icon="▶"><span data-ikm-action-label>Next proposal</span></button><span id="assistBoxLabel"></span><label><input id="assistAcceptBox" type="checkbox"> Include box</label></div><div class="transform-controls"><label>X1 <input id="assistRectX1" type="number" step="1"></label><label>Y1 <input id="assistRectY1" type="number" step="1"></label><label>X2 <input id="assistRectX2" type="number" step="1"></label><label>Y2 <input id="assistRectY2" type="number" step="1"></label></div><div class="tools"><button id="assistReviewSelected" disabled>Review selected proposals</button><span id="assistReviewStatus" class="muted">Select unlocked proposals to review.</span></div><pre id="assistReviewReadout" class="property-preview"></pre><div class="tools"><button id="assistApplyReviewed" class="hidden" disabled>Apply reviewed proposals</button></div></details>';document.getElementById('collisions').append(collisionAssistance);
  const propertyFamily=document.getElementById('propertyFamily'),propertyKind=document.getElementById('propertyKind'),propertyAttr=document.getElementById('propertyAttr'),propertyTime=document.getElementById('propertyTime'),propertyOwner=document.getElementById('propertyOwner'),propertyCheck=document.getElementById('propertyCheck'),propertyRequire=document.getElementById('propertyRequire'),propertyPlayer=document.getElementById('propertyPlayer'),propertyProjectileIndex=document.getElementById('propertyProjectileIndex'),propertyPlayerNo=document.getElementById('propertyPlayerNo'),propertyPlayerId=document.getElementById('propertyPlayerId'),propertySlot=document.getElementById('propertySlot'),propertyStack=document.getElementById('propertyStack'),propertyStatus=document.getElementById('propertyStatus'),propertyPreview=document.getElementById('propertyPreview'),propertyRuntimeEvidence=document.getElementById('propertyRuntimeEvidence'),propertyRuntimeEvidenceStatus=document.getElementById('propertyRuntimeEvidenceStatus'),propertyRuntimeEvidenceRows=document.getElementById('propertyRuntimeEvidenceRows'),propertySources=document.getElementById('propertySources'),propertyDestinationReview=document.getElementById('propertyDestinationReview'),propertyDestinationLabel=document.getElementById('propertyDestinationLabel'),propertyDestination=document.getElementById('propertyDestination'),propertyDestinationPrevious=document.getElementById('propertyDestinationPrevious'),propertyDestinationSlider=document.getElementById('propertyDestinationSlider'),propertyDestinationNext=document.getElementById('propertyDestinationNext'),propertyEditActionLabel=document.getElementById('propertyEditActionLabel'),propertyEditAction=document.getElementById('propertyEditAction'),propertyExistingValueLabel=document.getElementById('propertyExistingValueLabel'),propertyExistingValue=document.getElementById('propertyExistingValue'),propertyReviewField=document.getElementById('propertyReviewField'),propertyDestinationApply=document.getElementById('propertyDestinationApply'),propertyDestinationStatus=document.getElementById('propertyDestinationStatus'),propertyDestinationDiff=document.getElementById('propertyDestinationDiff'),characterCollisionContextStatus=document.getElementById('characterCollisionContextStatus'),characterCollisionContextRows=document.getElementById('characterCollisionContextRows');
  const assistReference=document.getElementById('assistReference'),assistStart=document.getElementById('assistStart'),assistEnd=document.getElementById('assistEnd'),assistClsn1=document.getElementById('assistClsn1'),assistClsn2=document.getElementById('assistClsn2'),assistClsn1Cap=document.getElementById('assistClsn1Cap'),assistClsn2Cap=document.getElementById('assistClsn2Cap'),assistFrameLock=document.getElementById('assistFrameLock'),assistTarget=document.getElementById('assistTarget'),assistStatus=document.getElementById('assistStatus'),assistTargetLabel=document.getElementById('assistTargetLabel'),assistProtectBox=document.getElementById('assistProtectBox'),assistProtectLabel=document.getElementById('assistProtectLabel'),assistProtectLock=document.getElementById('assistProtectLock'),assistProtectStatus=document.getElementById('assistProtectStatus'),assistCanvas=document.getElementById('assistCanvas'),assistReadout=document.getElementById('assistReadout'),assistAcceptFrame=document.getElementById('assistAcceptFrame'),assistAcceptGroup=document.getElementById('assistAcceptGroup'),assistAcceptBox=document.getElementById('assistAcceptBox'),assistBox=document.getElementById('assistBox'),assistBoxLabel=document.getElementById('assistBoxLabel'),assistReviewSelected=document.getElementById('assistReviewSelected'),assistReviewStatus=document.getElementById('assistReviewStatus'),assistReviewReadout=document.getElementById('assistReviewReadout'),assistApplyReviewed=document.getElementById('assistApplyReviewed'),assistRectInputs=['assistRectX1','assistRectY1','assistRectX2','assistRectY2'].map(id=>document.getElementById(id)),initialAssistance=sameAir&&saved.assistanceState?saved.assistanceState:model.initialAssistance;let assistTargets=[...(initialAssistance?.targetElementIndices||[])],assistLockedFrames=new Set(initialAssistance?.locks?.frames||[]),assistLockedBoxes=new Set(),assistProtectGroup='clsn1',assistProtectPosition=0,assistUiOmitted=0,assistReviewGroup='clsn1',assistBoxPosition=0,assistanceDraft=null,assistanceReview=null,assistanceReviewAcceptance='',assistanceApplyAuthority=null,assistanceReviewRequest=0,assistanceApplyRequest=-1;assistReference.value=String(initialAssistance?.referenceElementIndex||0);assistClsn1.checked=initialAssistance?.groups?.clsn1?.enabled!==false;assistClsn2.checked=initialAssistance?.groups?.clsn2?.enabled!==false;assistClsn1Cap.value=String(initialAssistance?.groups?.clsn1?.cap??4);assistClsn2Cap.value=String(initialAssistance?.groups?.clsn2?.cap??4);assistTarget.value=String(initialAssistance?.targetPosition||0);
  function label(a){return a.name||('Action '+a.number)}let showOnlyMarked=sameAir&&saved.showOnlyMarked===true;function visible(){const query=filter.value.trim().toLowerCase(),items=model.actions.filter(a=>showOnlyMarked?marked.has(a.number):!query||('action '+a.number+' '+label(a)+' '+(a.category||'')+' '+(a.aliases||[]).join(' ')).toLowerCase().includes(query));if(sortMode==='source')items.sort((a,b)=>a.sourceOrder-b.sourceOrder);else if(sortMode==='name')items.sort((a,b)=>label(a).localeCompare(label(b),undefined,{numeric:true,sensitivity:'base'})||a.number-b.number);else if(sortMode==='category')items.sort((a,b)=>(a.category||'').localeCompare(b.category||'')||a.number-b.number);else items.sort((a,b)=>a.number-b.number);return items}function activeScrollNode(){return document.scrollingElement||document.documentElement}function persist(){
    const active=document.activeElement;
    const keepRetainedFocus=model.passiveRefresh&&sameAir&&!forceInitialView&&primaryView===saved.primaryView&&
      !hasLiveBrowserFocus&&isNeutralBrowserFocus(active);
    const focused=keepRetainedFocus?(saved.browserFocusId||''):(active?.id||'');
    const scrollTop=passiveScrollPending?saved.browserScrollTop:Math.max(0,Math.round(activeScrollNode()?.scrollTop||0));
    const card=keepRetainedFocus?saved.browserCardFocus:active===windowMode?lastBrowserCardFocus:browserCardFocus(active);
    vscode.setState({airPath:model.airPath,sffPath:model.sffPath,ownerDef:model.ownerDef,connectedAirBinding:model.connectedAirBinding,ownerDefs:model.ownerDefs,uiOwner:model.uiOwner,uiOwnerHash:model.uiOwnerHash,sourceFingerprint:model.sourceFingerprint,browserId:model.browserId,browserRole:model.browserRole,browserRenderToken:model.browserRenderToken,action:selected?.number,marked:[...marked],anchor,mode,sortMode,filter:filter.value,showOnlyMarked,referenceFilter:document.getElementById('referenceFilter')?.value||'',referenceStatus:referenceStatus.value,collisionCategory:collisionCategory.value,collisionRelation:collisionRelation.value,primaryView,referenceView,focusedOccurrence,referenceScope:document.getElementById('referenceScope')?.value||model.initialReferenceScope,collisionElement,collisionGroup,collisionRecord,collisionSlot,floating,browserHeaderPinned,browserFocusId:focused,browserCardFocus:card?.section===primaryView?card:null,browserScrollTop:scrollTop,assistanceState:typeof assistanceState==='function'?assistanceState():model.initialAssistance,spriteDialogDraft:globalThis.ikemenSpriteDialogDraft!==undefined?globalThis.ikemenSpriteDialogDraft:(sameAir?saved.spriteDialogDraft??null:null)})}function windowLabel(){const label=floating?'Return to Main Window':'Float Window';windowMode.dataset.ikmActionIcon=floating?'↙':'↗';windowMode.setAttribute('aria-label',label);windowMode.querySelector('[data-ikm-action-label]').textContent=label;windowMode.title=floating?'Retab this workspace in the main VS Code window':'Move this workspace into a floating VS Code window'}function publishSelection(marksOnly=false){persist();vscode.postMessage({type:'selection',action:selected?.number,marked:[...marked],anchor,...(marksOnly?{marksOnly:true}:{})})}
  function setActionableDisabled(control,disabled,reason,enabledTitle=''){if(!control)return;if(!Object.prototype.hasOwnProperty.call(control.dataset,'enabledTitle'))control.dataset.enabledTitle=enabledTitle||control.title||'';if(!Object.prototype.hasOwnProperty.call(control.dataset,'enabledAriaLabel'))control.dataset.enabledAriaLabel=control.getAttribute('aria-label')||'';if(!Object.prototype.hasOwnProperty.call(control.dataset,'enabledAriaDescription'))control.dataset.enabledAriaDescription=control.getAttribute('aria-description')||'';control.disabled=Boolean(disabled);control.title=disabled?(reason||'This action is currently unavailable.'):(enabledTitle||control.dataset.enabledTitle);if(disabled){control.setAttribute('aria-description',control.title);const explicit=control.dataset.enabledAriaLabel,buttonText=String(control.tagName||'').toLowerCase()==='button'?(control.textContent||'').trim():'';if(explicit||buttonText)control.setAttribute('aria-label',(explicit||buttonText)+'. '+control.title)}else{if(control.dataset.enabledAriaLabel)control.setAttribute('aria-label',control.dataset.enabledAriaLabel);else control.removeAttribute('aria-label');if(control.dataset.enabledAriaDescription)control.setAttribute('aria-description',control.dataset.enabledAriaDescription);else control.removeAttribute('aria-description')}}
  const exactSourceStates=new Map();
  function showExactSourceState(button,state){
    const reason=state?.pending?'Opening exact source…':state?.reason;
    setActionableDisabled(button,Boolean(reason),reason);
  }
  function updateExactSourceState(state){
    exactSourceStates.set(state.row,state);
    for(const button of document.querySelectorAll('[data-exact-source-row="'+state.row+'"]')){
      if(button.dataset.exactSourceType===state.sourceType)showExactSourceState(button,state);
    }
  }
  function wireExactSource(button,sourceType,row){
    if(!/^[a-f0-9]{48}$/.test(row))return;
    button.dataset.exactSourceRow=row;button.dataset.exactSourceType=sourceType;
    showExactSourceState(button,exactSourceStates.get(row));
    button.onclick=()=>{
      const state=exactSourceStates.get(row);
      if(state?.pending||state?.reason)return;
      const route=state?.replacement||row;
      const request=Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
      updateExactSourceState({row,sourceType,route,request,pending:true});
      vscode.postMessage({type:sourceType,route,request});
    };
  }
  addEventListener('message',event=>{
    const message=event.data||{};
    if(message.type==='exactSourceResult'){
      const state=exactSourceStates.get(message.row);
      if(state?.pending&&state.request===message.request&&state.route===message.route&&state.sourceType===message.sourceType){
        const reason=message.reason||(/^[a-f0-9]{48}$/.test(message.replacement)&&message.replacement!==message.route?'':'Reopen this AIR Browser to rebuild its source links.');
        updateExactSourceState({...message,reason,pending:false,request:''});
      }
    }else if(message.type==='exactSourceStates'){
      for(const state of message.rows||[]){
        if(/^[a-f0-9]{48}$/.test(state.row)&&!exactSourceStates.get(state.row)?.request)updateExactSourceState(state);
      }
    }
  });
  const browserCardShortcuts='ArrowLeft ArrowRight ArrowUp ArrowDown Home End Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown Shift+Home Shift+End Control+Space Meta+Space';
  const browserCardFocusRequests=new WeakMap();
  let returnedCardRecovery=null,returnedCardRecoveryBlocked=false,browserDocumentBlurred=false;
  function browserCardFocus(active){
    if(!active?.dataset)return null;
    if(primaryView==='actions'&&list.contains(active)&&['list','grid'].includes(active.dataset.actionKind)){
      const action=Number(active.dataset.action),sourceOrder=Number(active.dataset.actionOrder);
      if(Number.isSafeInteger(action)&&active.dataset.actionOrder!==''&&Number.isSafeInteger(sourceOrder)){
        return {section:'actions',action,sourceOrder,kind:active.dataset.actionKind};
      }
    }
    if(primaryView==='sprites'&&active.dataset.physicalIndex!==undefined&&active.closest('#spriteList')){
      const physicalIndex=Number(active.dataset.physicalIndex),revision=spriteExplorerModel.sourceRevision;
      if(Number.isSafeInteger(physicalIndex)&&revision)return {section:'sprites',physicalIndex,revision};
    }
    return null;
  }
  function mayTakeStartupFocus(){return !model.passiveRefresh||(!passiveStartupInput&&document.hasFocus())}
  let exposeBrowserChromeFocus = node => node;
  function restoreBrowserViewFocus(){
    const active=document.activeElement;
    passiveScrollPending=false;
    if(!sameAir||hasLiveBrowserFocus||!isNeutralBrowserFocus(active)){
      if(model.passiveRefresh)persist();
      return;
    }
    const scroller=activeScrollNode();
    if(scroller&&(!model.passiveRefresh||!passiveStartupInput)&&Number.isFinite(Number(saved.browserScrollTop)))scroller.scrollTop=Math.max(0,Number(saved.browserScrollTop));
    if(model.passiveRefresh)persist();
    const card=!forceInitialView&&saved.primaryView===primaryView?saved.browserCardFocus:null;
    if(card?.section==='actions'&&primaryView==='actions'&&['list','grid'].includes(card.kind)&&
        model.actions.some(item=>item.number===card.action&&item.sourceOrder===card.sourceOrder)){
      restoreBrowserItemFocus(list,'actionOrder',card.sourceOrder,{secondaryKey:'actionKind',secondaryValue:card.kind,reveal:true,startup:true});
    }else if(card?.section==='sprites'&&primaryView==='sprites'&&card.revision===spriteExplorerModel.sourceRevision&&Number.isSafeInteger(card.physicalIndex)){
      restoreBrowserItemFocus(spriteList,'physicalIndex',card.physicalIndex,{reveal:true,startup:true});
    }else if(mayTakeStartupFocus()&&typeof saved.browserFocusId==='string'&&/^[A-Za-z][A-Za-z0-9_:-]{0,95}$/.test(saved.browserFocusId)){
      exposeBrowserChromeFocus(document.getElementById(saved.browserFocusId))?.focus();
    }
  }
  function cancelReturnedCardRecovery(){
    returnedCardRecoveryBlocked=true;
    clearTimeout(returnedCardRecovery?.expiry);
    returnedCardRecovery=null;
  }
  function isNeutralBrowserFocus(element){return !element||element===document.body||element===document.documentElement}
  function returnedCardTarget(card){
    if(card?.section!==primaryView)return null;
    if(card.section==='actions'&&['list','grid'].includes(card.kind)&&model.actions.some(item=>item.number===card.action&&item.sourceOrder===card.sourceOrder)){
      return browserItemFocusTarget(list,'actionOrder',card.sourceOrder,'actionKind',card.kind);
    }
    if(card.section==='sprites'&&Number.isSafeInteger(card.physicalIndex)&&card.revision===spriteExplorerModel.sourceRevision){
      return browserItemFocusTarget(spriteList,'physicalIndex',card.physicalIndex);
    }
    return null;
  }
  function focusReturnedCard(card){
    if(!document.hasFocus()||document.visibilityState!=='visible'||!isNeutralBrowserFocus(document.activeElement))return;
    const target=returnedCardTarget(card);
    if(target&&!target.disabled&&target.getClientRects().length)target.focus({preventScroll:true});
  }
  function receiveReturnedCardRecovery(message){
    if(message.browserRenderToken!==model.browserRenderToken||!model.browserRenderToken)return;
    if(message.floating!==false||message.recoverReturnedCard!==true){
      if(returnedCardRecovery)cancelReturnedCardRecovery();
      return;
    }
    if(returnedCardRecoveryBlocked||returnedCardRecovery||sameRender||!model.retargetState||forceInitialView||document.visibilityState!=='visible')return;
    const card=model.retargetState.browserCardFocus,active=document.activeElement;
    const target=returnedCardTarget(card);
    if(!target||(!isNeutralBrowserFocus(active)&&active!==target))return;
    returnedCardRecovery={card,expiry:setTimeout(cancelReturnedCardRecovery,1500)};
    // The workbench can activate the new document before the verified Return
    // arrives. Recover there as well as on a later native focus transition.
    focusReturnedCard(card);
  }
  addEventListener('blur',()=>{browserDocumentBlurred=true});
  addEventListener('focus',()=>{
    if(!returnedCardRecovery||!browserDocumentBlurred||!document.hasFocus()||document.visibilityState!=='visible')return;
    const card=returnedCardRecovery.card;
    cancelReturnedCardRecovery();
    focusReturnedCard(card);
  });
  for(const type of ['pointerdown','keydown','input'])document.addEventListener(type,event=>{
    if(model.passiveRefresh&&event.isTrusted)passiveStartupInput=true;
    cancelReturnedCardRecovery();
  },true);
  if(model.passiveRefresh)document.addEventListener('wheel',event=>{
    if(event.isTrusted)passiveStartupInput=true;
  },{capture:true,passive:true});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')cancelReturnedCardRecovery()});
  document.addEventListener('focusin',event=>{
    hasLiveBrowserFocus=true;
    if(!returnedCardRecoveryBlocked&&model.retargetState&&!isNeutralBrowserFocus(event.target)&&event.target!==returnedCardTarget(model.retargetState.browserCardFocus))cancelReturnedCardRecovery();
    if(event.target===windowMode)return;
    const previous=lastBrowserCardFocus;
    lastBrowserCardFocus=browserCardFocus(event.target);
    if(previous||lastBrowserCardFocus||model.passiveRefresh)persist();
  });
  function browserItemFocusTarget(root,key,value,secondaryKey,secondaryValue){
    if(root.closest('.hidden,[hidden]'))return null;
    const attr='data-'+key.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase());
    return [...root.querySelectorAll('['+attr+']')].find(item=>String(item.dataset[key])===String(value)&&(!secondaryKey||String(item.dataset[secondaryKey])===String(secondaryValue)));
  }
  function restoreBrowserItemFocus(root,key,value,options){
    const {secondaryKey,secondaryValue,reveal,startup}=options||{};
    const ticket={};
    browserCardFocusRequests.set(root,ticket);
    requestAnimationFrame(()=>{
      if(browserCardFocusRequests.get(root)!==ticket)return;
      browserCardFocusRequests.delete(root);
      const active=document.activeElement;
      if(!isNeutralBrowserFocus(active))return;
      const target=browserItemFocusTarget(root,key,value,secondaryKey,secondaryValue);
      if(!startup||mayTakeStartupFocus())target?.focus({preventScroll:true});
      if(reveal&&(!startup||!model.passiveRefresh||!passiveStartupInput))target?.scrollIntoView({block:'nearest',inline:'nearest'});
      if(startup&&model.passiveRefresh)persist();
    });
  }
  function handleBrowserCardKey(event,button,selector,mark){
    if(event.isComposing||event.altKey)return;
    const modified=event.ctrlKey||event.metaKey;
    if(modified&&(event.code==='Space'||event.key===' ')){event.preventDefault();mark(button,false);return;}
    if(modified||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
    const items=[...button.parentElement.querySelectorAll(selector)],at=items.indexOf(button);
    const offset=event.key==='ArrowLeft'||event.key==='ArrowUp'?-1:1;
    const position=event.key==='Home'?0:event.key==='End'?items.length-1:Math.max(0,Math.min(items.length-1,at+offset));
    const target=items[position];
    if(!target)return;
    event.preventDefault();
    if(event.shiftKey)mark(target,true);
    else {
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  }
  function changeActionView(view){
    mode=view;
    if(organizerOpen&&primaryView==='actions')vscode.postMessage({type:'rememberRightActionView',mode:view});
    render();
  }
  function updateOrganizerOpen(shown){
    if(!organizerOpen)return;
    const hasTarget=Boolean(selected&&shown.includes(selected));
    const ambiguous=hasTarget&&model.actions.filter(action=>action.number===selected.number).length!==1;
    organizerOpen.disabled=mutationBusy||!hasTarget||ambiguous;
    organizerOpen.textContent=hasTarget?'Open Action '+selected.number:'Open Action';
    organizerOpen.title=mutationBusy?'Wait for the current AIR edit to finish.':ambiguous?'The Action number occurs more than once in this AIR.':hasTarget?'Open this Action in its AIR Viewer.':'Choose a visible Action first.';
    organizerOpen.setAttribute('aria-description',organizerOpen.title);
  }
  function highlightOrganizerAction(action){
    selected=action;
    for(const button of list.querySelectorAll('.action.active')){
      button.classList.remove('active');
      button.setAttribute('aria-current','false');
    }
    for(const button of list.querySelectorAll('.action[data-action="'+action.number+'"]')){
      if(button.dataset.actionOrder!==String(action.sourceOrder??''))continue;
      button.classList.add('active');
      button.setAttribute('aria-current','true');
    }
    updateControls();
    persist();
  }
  function openOrganizerAction(){
    if(organizerOpen.disabled||primaryView!=='actions')return;
    document.getElementById('browserOwnerStatus').textContent='';
    vscode.postMessage({type:'original',action:selected.number,frameIndex:0});
  }
  if(organizerOpen)organizerOpen.onclick=openOrganizerAction;

  function choose(action,event,kind,reveal=false){
    selected=action;
    if(event.shiftKey&&Number.isInteger(anchor)){
      const shown=visible(),from=shown.findIndex(item=>item.number===anchor),to=shown.indexOf(action);
      if(from>=0&&to>=0){
        for(const item of shown.slice(Math.min(from,to),Math.max(from,to)+1))marked.add(item.number);
      }
    }else if(event.ctrlKey||event.metaKey){
      if(marked.has(action.number))marked.delete(action.number);
      else marked.add(action.number);
      anchor=action.number;
    }else{
      marked.clear();
      marked.add(action.number);
      anchor=action.number;
    }
    publishSelection(Boolean(organizerOpen));
    render({action:action.number,sourceOrder:action.sourceOrder,kind,reveal});
  }
  function card(a,kind){const button=document.createElement('button'),uri=thumbs.get(a.number);button.className='action'+(a===selected?' active':'')+(marked.has(a.number)?' marked':'');button.dataset.action=String(a.number);button.dataset.actionKind=kind;button.dataset.actionOrder=String(a.sourceOrder??'');button.setAttribute('aria-keyshortcuts',organizerOpen?'Enter '+browserCardShortcuts:browserCardShortcuts);button.setAttribute('aria-current',a===selected?'true':'false');if(kind!=='list'){if(uri){const image=document.createElement('img');image.src=uri;image.alt='Action '+a.number+' thumbnail';button.append(image)}else{const missing=document.createElement('span');missing.className='missing';missing.textContent='Missing';button.append(missing)}}const text=document.createElement('span'),strong=document.createElement('b'),detail=document.createElement('span');strong.textContent=a.number+' · '+label(a);detail.className='muted';detail.textContent=a.frames.length+' frame(s)';text.append(strong,document.createElement('br'),detail);button.append(text);button.title='Action '+a.number+(a.category?' · '+a.category:'')+(organizerOpen?' · Enter or double-click to open · Ctrl marks individually · Shift marks a range':' · Ctrl selects individually · Shift selects a range');button.onclick=event=>{
      if(!organizerOpen||event.shiftKey||event.ctrlKey||event.metaKey){choose(a,event,kind);return}
      highlightOrganizerAction(a);
      if(event.detail===0)openOrganizerAction();
    };
    if(organizerOpen)button.ondblclick=event=>{
      if(event.shiftKey||event.ctrlKey||event.metaKey||selected!==a)return;
      openOrganizerAction();
    };
    button.onkeydown=event=>handleBrowserCardKey(event,button,'.action',(target,range)=>{
      if(mutationBusy)return;
      const shown=visible(),number=Number(target.dataset.action),order=target.dataset.actionOrder;
      const item=shown.find(candidate=>candidate.number===number&&String(candidate.sourceOrder??'')===order);
      if(!item)return;
      if(range&&!shown.some(candidate=>candidate.number===anchor))anchor=a.number;
      choose(item,{shiftKey:range,ctrlKey:!range},kind,range);
    });return button}
  function updateControls(){const shown=visible(),visibleSet=new Set(shown.map(item=>item.number)),hidden=[...marked].filter(number=>!visibleSet.has(number)).length;
    updateOrganizerOpen(shown);
    selectionStatus.textContent=marked.size+' marked, '+hidden+' hidden'+(selected?' · Action '+selected.number:'');
    const show=document.getElementById('showMarked');show.setAttribute('aria-pressed',String(showOnlyMarked));show.textContent=showOnlyMarked?'Show filtered':'Show marked';show.disabled=mutationBusy||(!showOnlyMarked&&!marked.size);
    document.getElementById('clearHidden').disabled=mutationBusy||!hidden;document.getElementById('invertVisible').disabled=mutationBusy||!visibleSet.size;const busyReason='Wait for the current AIR edit to finish.';setActionableDisabled(newAction,mutationBusy,busyReason,'Create a new AIR Action');setActionableDisabled(duplicateAction,mutationBusy||!selected||marked.size>1,mutationBusy?busyReason:!selected?'Select an AIR Action to duplicate.':'Mark no more than one Action before duplicating.','Duplicate the current AIR Action');duplicateAction.textContent=selected?'Duplicate Action '+selected.number+'…':'Duplicate Action…';setActionableDisabled(deleteActions,mutationBusy||!marked.size,mutationBusy?busyReason:'Mark one or more Actions to delete.','Delete the marked AIR Actions');const deleteLabel=organizerOpen?'Delete marked':'Delete Selected';deleteActions.textContent=deleteLabel+(marked.size?' ('+marked.size+')':'')+'…';setActionableDisabled(markVisible,mutationBusy,busyReason,'Mark every currently visible Action');setActionableDisabled(clearMarks,mutationBusy||!marked.size,mutationBusy?busyReason:'No Actions are marked.','Clear all marked Actions')}function render(focusItem){
    const active=document.activeElement,prior=list.contains(active)?active.dataset:null;
    const focus=focusItem?.kind?focusItem:prior?.actionKind?{action:prior.action,sourceOrder:prior.actionOrder,kind:prior.actionKind}:null;
    persist();list.className='list mode-'+mode;document.querySelectorAll('[data-mode]').forEach(button=>button.classList.toggle('active',button.dataset.mode===mode));list.textContent='';const shown=visible();if(mode==='combined'){const names=document.createElement('div'),pictures=document.createElement('div');names.className='combined-list';pictures.className='combined-grid';for(const action of shown){names.append(card(action,'list'));pictures.append(card(action,'grid'))}list.append(names,pictures)}else for(const action of shown)list.append(card(action,mode));
    if(focus){
      const key=focus.sourceOrder===undefined||focus.sourceOrder===''?'action':'actionOrder';
      restoreBrowserItemFocus(list,key,key==='action'?focus.action:focus.sourceOrder,{secondaryKey:'actionKind',secondaryValue:focus.kind,reveal:focus.reveal});
    }
    updateControls()}
  function renderCollisionReferences(){const projection=model.references?.collisions||{available:false,reason:'Collision references are unavailable.',items:[]},root=document.getElementById('referenceList'),summary=document.getElementById('referenceSummary'),scope=referenceScope.value,category=collisionCategory.value,relation=collisionRelation.value,query=referenceFilter.value.trim().toLowerCase();root.textContent='';if(!projection.available){summary.textContent=projection.reason;return}const filtered=(projection.items||[]).filter(item=>(scope==='all'||item.relatedActions.includes(selected?.number))&&(category==='all'||item.category===category)&&(relation==='all'||item.relation===relation)&&(!query||(item.label+' '+item.file+' '+item.category+' '+item.relation+' '+item.reason+' '+(item.derivedEvidence||[]).map(evidence=>evidence.label+' '+evidence.detail).join(' ')+' '+item.fields.map(field=>field.key+' '+field.expression).join(' ')).toLowerCase().includes(query))),totals={'proven-explicit':0,'same-state':0,'conditional/dynamic':0,'global/shared':0,unresolved:0};for(const item of filtered)totals[item.relation]=(totals[item.relation]||0)+1;const omitted=Math.max(0,filtered.length-256),rows=filtered.slice(0,256);summary.textContent=(scope==='selected'&&selected?'Action '+selected.number:'Whole character')+' · '+rows.length+' shown'+(omitted?' · '+omitted+' omitted':'')+' · '+totals['proven-explicit']+' proven explicit · '+totals['same-state']+' same-state · '+totals['conditional/dynamic']+' conditional/dynamic · '+totals['global/shared']+' global/shared · '+totals.unresolved+' unresolved';if(!rows.length){const empty=document.createElement('p');empty.className='muted';empty.textContent='N/A — no collision-code relationship identified within the supported saved-source scope. This does not prove no runtime effect.';root.append(empty);return}const compatibilityLabel=value=>value==='nightly'?' (Nightly)':value==='unsupported-on-stable'?' (unsupported on Stable)':value==='unresolved'?' (target unresolved)':'';for(const item of rows){const card=document.createElement('div');card.className='reference '+(item.relation==='same-state'?'exact':'unresolved');card.dataset.occurrenceId=item.id;const badge=document.createElement('span');badge.className='badge';badge.textContent=item.relation.toUpperCase();const title=document.createElement('b');title.textContent=item.label;const where=document.createElement('div');where.className='muted';where.textContent=(item.category==='eligibility-filtering'?'Eligibility / filtering':item.category==='contact-consumer'?'Attack / reversal consumers':item.category==='collision-inspection'?'Collision reads / queries':'Geometry mutation')+' · '+item.file+':'+(item.line+1)+' · '+item.compatibility;const fields=document.createElement('div');fields.className='muted';fields.textContent=item.fields.map(field=>field.key+': '+field.expression+compatibilityLabel(field.compatibility)).join(' · ');const derived=document.createElement('div');derived.className='muted';derived.textContent=(item.derivedEvidence||[]).map(evidence=>evidence.label+' · '+evidence.detail+' · '+evidence.compatibility).join(' | ');const effective=document.createElement('div');effective.className='muted';effective.textContent=item.effectiveExplanation||'';const reason=document.createElement('div');reason.className='muted';reason.textContent=item.reason;card.append(badge,title,where,fields);if(derived.textContent)card.append(derived);if(effective.textContent)card.append(effective);card.append(reason);if(item.route){const open=document.createElement('button');open.textContent='Open exact source';open.onclick=()=>{open.disabled=true;vscode.postMessage({type:'openReference',route:item.route})};card.append(open)}root.append(card)}}
  function renderReferences(){referenceStatus.classList.toggle('hidden',referenceView==='collision');collisionCategory.classList.toggle('hidden',referenceView!=='collision');collisionRelation.classList.toggle('hidden',referenceView!=='collision');document.querySelectorAll('[data-reference-view]').forEach(button=>button.classList.toggle('active',button.dataset.referenceView===referenceView));if(referenceView==='collision')return renderCollisionReferences();const projection=model.references||{available:false,reason:'References are unavailable.',items:[],occurrences:[]},root=document.getElementById('referenceList'),summary=document.getElementById('referenceSummary'),scope=document.getElementById('referenceScope').value,status=document.getElementById('referenceStatus').value,query=document.getElementById('referenceFilter').value.trim().toLowerCase();root.textContent='';if(!projection.available){summary.textContent=projection.reason||'Reference coverage is unavailable. This is not evidence that an Action is unused.';return}const exact=(projection.items||[]).map(item=>({...item,status:'exact',reason:''})),unresolved=(projection.occurrences||[]).filter(item=>item.status!=='exact'),seen=new Set(),rows=exact.concat(unresolved).filter(item=>{const key=item.id?item.status+'|'+item.id:item.status+'|'+item.file+'|'+item.line+'|'+item.kind+'|'+item.expression;if(seen.has(key))return false;seen.add(key);if(scope==='selected'&&item.action!==selected?.number)return false;if(status==='exact'&&item.status!=='exact')return false;if(status==='unresolved'&&item.status==='exact')return false;return !query||(item.label+' '+item.file+' '+item.expression+' '+item.status+' '+(item.reason||'')+' '+(item.warning||'')).toLowerCase().includes(query)});summary.textContent=(scope==='selected'&&selected?'Action '+selected.number:'Whole character')+' · '+rows.length+' shown · '+projection.exactTotal+' exact · '+projection.unresolvedTotal+' unresolved/missing/ambiguous';if(!rows.length){const empty=document.createElement('p');empty.className='muted';empty.textContent=scope==='selected'?'N/A — no connection identified within the supported saved-source index. Dynamic/runtime use may still exist.':'No matching references in the supported saved-source index.';root.append(empty);return}for(const item of rows){const card=document.createElement('div');card.className='reference '+item.status+(item.id&&item.id===focusedOccurrence?' focused':'');if(item.id)card.dataset.occurrenceId=item.id;const badge=document.createElement('span');badge.className='badge';badge.textContent=item.status.toUpperCase();const title=document.createElement('b');title.textContent=item.label;const where=document.createElement('div');where.className='muted';where.textContent=item.file+':'+(item.line+1)+(item.expression?' · '+item.expression:'');card.append(badge,title,where);if(item.reason){const reason=document.createElement('div');reason.className='muted';reason.textContent=item.reason;card.append(reason)}if(item.warning){const warning=document.createElement('div');warning.className='muted';warning.textContent=item.warning;card.append(warning)}if(item.route){const open=document.createElement('button');open.textContent='Open exact source';open.onclick=()=>{open.disabled=true;vscode.postMessage({type:'openReference',route:item.route})};card.append(open)}root.append(card)}requestAnimationFrame(()=>root.querySelector('.reference.focused')?.scrollIntoView({block:'nearest'}))}
  function boundedAssistanceTargets(existing,start,end,limit=128){const combined=[...new Set([...(existing||[]),...Array.from({length:Math.max(0,end-start+1)},(_,index)=>start+index)])].filter(Number.isSafeInteger).sort((a,b)=>a-b);return{targets:combined.slice(0,limit),omitted:Math.max(0,combined.length-limit)}}
  function reconcileAssistanceLifecycle(previousAction,currentAction,beforeCount,afterCount,omitted){return previousAction!==currentAction||afterCount<beforeCount?0:Math.max(0,Number(omitted)||0)}
  function assistLockKey(elementIndex,groupKey,slot){return elementIndex+'|'+groupKey+'|'+slot}function assistanceBoxLocks(){const targets=new Set(assistTargets),items=[];for(const key of assistLockedBoxes){const parts=key.split('|'),elementIndex=Number(parts[0]),groupKey=parts[1],slot=Number(parts[2]);if(parts.length===3&&Number.isSafeInteger(elementIndex)&&targets.has(elementIndex)&&(groupKey==='clsn1'||groupKey==='clsn2')&&Number.isSafeInteger(slot)&&slot>=0)items.push({elementIndex,groupKey,slot})}return items.sort((a,b)=>a.elementIndex-b.elementIndex||a.groupKey.localeCompare(b.groupKey)||a.slot-b.slot)}
  function assistanceState(){return{referenceElementIndex:Number(assistReference.value)||0,targetElementIndices:assistTargets,groups:{clsn1:{enabled:assistClsn1.checked,cap:Number(assistClsn1Cap.value)||0},clsn2:{enabled:assistClsn2.checked,cap:Number(assistClsn2Cap.value)||0}},locks:{frames:[...assistLockedFrames].filter(item=>assistTargets.includes(item)).sort((a,b)=>a-b),boxes:[]},targetPosition:Number(assistTarget.value)||0}}function assistanceRequestState(){const state=assistanceState();state.locks.boxes=assistanceBoxLocks();return state}
  function assistDraftKey(elementIndex,groupKey,slot){return elementIndex+'|'+groupKey+'|'+slot}function assistGroupKey(elementIndex,groupKey){return elementIndex+'|'+groupKey}function normalizedAssistRect(value){if(!Array.isArray(value)||value.length!==4||!value.every(Number.isSafeInteger))return null;return[Math.min(value[0],value[2]),Math.min(value[1],value[3]),Math.max(value[0],value[2]),Math.max(value[1],value[3])]}function sameAssistRect(a,b){return Array.isArray(a)&&Array.isArray(b)&&a.length===4&&a.every((value,index)=>value===b[index])}
  function createAssistanceDraft(projection){const draft={action:selected?.number,proposalHash:projection?.proposalHash||'',modes:{},selected:{},rects:{}};for(const target of projection?.targets||[])for(const groupKey of ['clsn1','clsn2'])for(const proposal of target.groups?.[groupKey]?.proposals||[])draft.rects[assistDraftKey(target.elementIndex,groupKey,proposal.target.slot)]=proposal.rect.slice();return draft}
  function currentAssistTarget(){return assistanceProjection?.targets?.[Number(assistTarget.value)||0]||null}function currentAssistGroup(target=currentAssistTarget()){return target?.groups?.[assistReviewGroup]||null}function assistGroupSelectable(target,groupKey){const group=target?.groups?.[groupKey];return Boolean(target&&!target.frameLocked&&group?.enabled&&group.status==='ready'&&!group.conflicts?.length&&group.proposals?.some(item=>!item.locked))}function assistMode(target,groupKey){return assistanceDraft?.modes?.[assistGroupKey(target.elementIndex,groupKey)]||'none'}function assistProposalIncluded(target,groupKey,proposal){const mode=assistMode(target,groupKey);return mode==='whole-group'&&!proposal.locked||mode==='selected-boxes'&&assistanceDraft?.selected?.[assistDraftKey(target.elementIndex,groupKey,proposal.target.slot)]===true}function assistanceAdjustedRect(target,groupKey,proposal){if(!assistProposalIncluded(target,groupKey,proposal))return null;return normalizedAssistRect(assistanceDraft?.rects?.[assistDraftKey(target.elementIndex,groupKey,proposal.target.slot)]||proposal.rect)}
  function assistanceAcceptance(){if(!assistanceProjection||!assistanceDraft||assistanceDraft.proposalHash!==assistanceProjection.proposalHash)return null;return{proposalHash:assistanceProjection.proposalHash,targets:assistanceProjection.targets.map(target=>{const output={elementIndex:target.elementIndex};for(const groupKey of ['clsn1','clsn2']){const group=target.groups[groupKey],mode=group.enabled?assistMode(target,groupKey):'none',proposals=mode==='whole-group'?group.proposals.filter(item=>!item.locked):mode==='selected-boxes'?group.proposals.filter(item=>!item.locked&&assistanceDraft.selected[assistDraftKey(target.elementIndex,groupKey,item.target.slot)]===true):[];output[groupKey]={mode,boxes:proposals.map(item=>({slot:item.target.slot,rect:normalizedAssistRect(assistanceDraft.rects[assistDraftKey(target.elementIndex,groupKey,item.target.slot)]||item.rect)}))}}return output})}}
  function acceptedAssistanceBoxes(descriptor=assistanceAcceptance()){return descriptor?.targets?.reduce((sum,target)=>sum+target.clsn1.boxes.length+target.clsn2.boxes.length,0)||0}function clearAssistanceApply(){assistanceApplyRequest=-1;assistanceApplyAuthority=null;assistanceReviewAcceptance='';assistApplyReviewed.disabled=true;assistApplyReviewed.classList.add('hidden')}function revokeAssistanceAcceptanceReview(clearDraft,notify=true){assistanceReviewRequest+=1;assistanceReview=null;clearAssistanceApply();if(clearDraft)assistanceDraft=null;assistReviewReadout.textContent='';assistReviewStatus.textContent=clearDraft?'Generate proposals to start a new selection.':'Selection changed; review again when ready.';if(notify)vscode.postMessage({type:'revokeCollisionAssistanceReview'})}
  addEventListener('message',event=>{if(event.data?.type==='restoreSourceFocus')requestAnimationFrame(()=>source?.focus())});
  function renderAssistanceReview(){
    const target=currentAssistTarget(),group=currentAssistGroup(target),proposals=group?.proposals||[],selectable=assistGroupSelectable(target,assistReviewGroup);
    assistBox.max=String(Math.max(0,proposals.length-1));assistBoxPosition=Math.max(0,Math.min(assistBoxPosition,Math.max(0,proposals.length-1)));assistBox.value=String(assistBoxPosition);
    const proposal=proposals[assistBoxPosition],mode=target?assistMode(target,assistReviewGroup):'none',selectableGroups=target?['clsn1','clsn2'].filter(key=>assistGroupSelectable(target,key)):[],activeGroups=target?selectableGroups.filter(key=>assistMode(target,key)!=='none'):[];
    assistAcceptFrame.disabled=!selectableGroups.length;assistAcceptFrame.checked=selectableGroups.length>0&&selectableGroups.every(key=>assistMode(target,key)==='whole-group');assistAcceptFrame.indeterminate=activeGroups.length>0&&!assistAcceptFrame.checked;
    assistAcceptGroup.disabled=!selectable;assistAcceptGroup.checked=mode==='whole-group';assistAcceptGroup.indeterminate=mode==='selected-boxes';assistAcceptBox.disabled=!proposal||proposal.locked||!selectable;assistAcceptBox.checked=Boolean(proposal&&target&&assistProposalIncluded(target,assistReviewGroup,proposal));
    assistBoxLabel.textContent=proposal?assistReviewGroup+'['+proposal.target.slot+']'+(proposal.locked?' · locked':''):'No proposal';
    const rect=proposal&&target?(assistanceDraft?.rects?.[assistDraftKey(target.elementIndex,assistReviewGroup,proposal.target.slot)]||proposal.rect):[];
    assistRectInputs.forEach((input,index)=>{input.value=Number.isSafeInteger(rect[index])?String(rect[index]):'';input.disabled=!proposal||proposal.locked||!assistAcceptBox.checked});
    document.getElementById('assistReviewClsn1').classList.toggle('active',assistReviewGroup==='clsn1');document.getElementById('assistReviewClsn2').classList.toggle('active',assistReviewGroup==='clsn2');
    const descriptor=assistanceAcceptance(),accepted=acceptedAssistanceBoxes(descriptor);assistReviewSelected.disabled=!descriptor||accepted===0;
    if(assistanceReview){
      const review=assistanceReview,lines=[(review.ready?'Ready':'Not ready')+' · '+(review.status||'unavailable')+(review.reason?' · '+review.reason:'')];
      const counts=review.counts||{};lines.push(['Accepted '+(counts.acceptedBoxes??accepted)+' box(es)',counts.changedGroups!==undefined?counts.changedGroups+' changed group(s)':'',counts.retainedBoxes!==undefined?counts.retainedBoxes+' retained box(es)':''].filter(Boolean).join(' · '));
      for(const item of review.targets||[])for(const key of ['clsn1','clsn2']){const reviewed=item.groups?.[key];if(reviewed&&reviewed.mode!=='none')lines.push('Frame '+(Number(item.elementIndex)+1)+' · '+key+' · '+reviewed.mode+' · '+(reviewed.decision||reviewed.ownership||'reviewed'))}
      for(const item of review.ownershipDecisions||[]){const detail=['Ownership',item.kind||'decision',item.groupKey||'',Number.isSafeInteger(item.elementIndex)?'frame '+(item.elementIndex+1):'',Number.isSafeInteger(item.ownerElementIndex)?'owner frame '+(item.ownerElementIndex+1):'',Number.isSafeInteger(item.ownerLine)?'owner line '+(item.ownerLine+1):'',Number.isSafeInteger(item.sharedOwnerLine)?'shared owner line '+(item.sharedOwnerLine+1):''].filter(Boolean);if(item.kind==='materialize-inherited-locally')detail.push('inherited geometry becomes local');if(item.tiedElementIndices?.length)detail.push('Default cohort frames '+item.tiedElementIndices.map(value=>Number(value)+1).join(', '));if(item.tiedElementIndicesOmitted)detail.push(item.tiedElementIndicesOmitted+' cohort frame(s) omitted');lines.push(detail.join(' · '))}
      for(const item of review.reviewHunks||[]){lines.push('Change · frame '+(Number(item.elementIndex)+1)+' · '+item.groupKey+'['+item.slot+'] · '+item.operation+' · '+item.ownership);lines.push('Before'+(item.beforeOmitted?' ('+item.beforeOmitted+' character(s) omitted)':'')+': '+(item.before===''?'(empty)':item.before));lines.push('Replacement'+(item.replacementOmitted?' ('+item.replacementOmitted+' character(s) omitted)':'')+': '+(item.replacement===''?'(empty)':item.replacement))}
      for(const item of review.conflicts||[])lines.push('Conflict · '+item.message);for(const item of review.limitations||[])lines.push('Limit · '+item);if(review.reviewOmitted)lines.push(review.reviewOmitted+' source character(s) omitted from bounded change previews.');const omissions=review.publicOmissions||{};for(const key of ['targets','slots','ownershipDecisions','reviewHunks','conflicts','limitations'])if(omissions[key])lines.push(omissions[key]+' '+key+' omitted by the 128 KiB public review cap.');
      const currentAcceptance=assistanceAcceptance(),exactAcceptance=Boolean(currentAcceptance&&assistanceReviewAcceptance===JSON.stringify(currentAcceptance)),authority=assistanceApplyAuthority;assistApplyReviewed.disabled=!(review.ready&&exactAcceptance&&authority&&authority.action===selected?.number&&authority.token&&authority.changeCount>0);assistApplyReviewed.classList.toggle('hidden',assistApplyReviewed.disabled);assistReviewStatus.textContent=review.ready?'Exact host review is ready.':'Exact host review did not authorize a change.';assistReviewReadout.textContent=lines.join(String.fromCharCode(10));return;
    }
    const warnings=[];if(target?.frameLocked)warnings.push('frame locked');if(group?.omittedByCap)warnings.push(group.omittedByCap+' omitted by cap');if(group?.status&&group.status!=='ready')warnings.push(group.status);if(group?.conflicts?.length)warnings.push(group.conflicts.map(item=>item.message).join(' | '));const original=assistanceProjection?.originals?.[Number(assistTarget.value)||0]?.groups?.[assistReviewGroup]?.length||0,selectedBoxes=descriptor?.targets?.find(item=>item.elementIndex===target?.elementIndex)?.[assistReviewGroup]?.boxes?.length||0;if(original>selectedBoxes)warnings.push((original-selectedBoxes)+' current box(es) retained');assistReviewStatus.textContent=accepted+' selected'+(warnings.length?' · tentative: '+warnings.join(' · '):' · ready for exact host review');assistReviewReadout.textContent='';
  }
  function requestAssistanceAcceptanceReview(){const descriptor=assistanceAcceptance();if(!descriptor||!selected||acceptedAssistanceBoxes(descriptor)===0)return;assistanceReview=null;clearAssistanceApply();assistanceReviewAcceptance=JSON.stringify(descriptor);assistReviewReadout.textContent='';assistReviewStatus.textContent='Rebuilding exact dirty-source ownership and review…';const request=++assistanceReviewRequest;publishBrowserState();vscode.postMessage({type:'reviewCollisionAssistanceAcceptance',request,action:selected.number,proposalHash:descriptor.proposalHash,acceptance:descriptor})}
  function applyReviewedAssistance(){const authority=assistanceApplyAuthority,current=assistanceAcceptance();if(!authority||!current||assistanceReviewAcceptance!==JSON.stringify(current)||!assistanceReview?.ready||authority.action!==selected?.number||!Number.isSafeInteger(assistanceApplyRequest)||assistanceApplyRequest<0)return;const request=assistanceApplyRequest,token=authority.token,action=authority.action,proposalHash=assistanceReview.proposalHash,acceptanceHash=assistanceReview.acceptanceHash;assistanceApplyAuthority=null;assistApplyReviewed.disabled=true;assistApplyReviewed.classList.add('hidden');assistReviewStatus.textContent='Applying the exact reviewed editor patch…';vscode.postMessage({type:'applyCollisionAssistanceAcceptance',request,token,action,proposalHash,acceptanceHash})}
  function publishBrowserState(){const assistance=assistanceState();vscode.setState({...vscode.getState(),assistanceState:assistance});vscode.postMessage({type:'browserState',primaryView,action:selected?.number,elementIndex:collisionElement,collisionGroup,collisionRecord,collisionSlot,collisionMode,transformState:transformState(),propertyState:propertyState(),assistanceState:assistanceRequestState()})}
  function requestCollisions(){if(primaryView!=='collisions'||!selected)return;const max=Math.max(0,selected.frames.length-1);collisionElement=Math.max(0,Math.min(max,collisionElement));collisionInspection=null;collisionEditImpact=null;collisionRoutes=[];transformProjection=null;transformScaleSource=null;transformViewport=null;propertyProjection=null;destinationReview=null;if(typeof assistanceProjection!=='undefined')assistanceProjection=null;transformRequest+=1;pivotRequest+=1;propertyRequest+=1;destinationRequest+=1;applyRequest+=1;if(typeof assistanceRequest==='number')assistanceRequest+=1;if(typeof revokeAssistanceAcceptanceReview==='function')revokeAssistanceAcceptanceReview(true);clearDestinationApply();renderTransform();renderProperties();if(typeof renderAssistance==='function')renderAssistance();collisionEditImpactBody.textContent='Loading edit ownership…';collisionSummaryNode.textContent='Loading exact authored AIR collision evidence…';collisionRequest+=1;publishBrowserState();persist();vscode.postMessage({type:'inspectCollisions',request:collisionRequest,action:selected.number,elementIndex:collisionElement,groupKey:collisionGroup,slot:collisionSlot})}
  const persistBase=persist,initialTransform=sameAir?{scaleX:saved.transformScaleX,scaleY:saved.transformScaleY,angle:saved.transformAngle,pivotPreset:saved.transformPivotPreset,pivotX:saved.transformPivotX,pivotY:saved.transformPivotY}:model.initialTransform,initialProperty=sameAir?{family:saved.propertyFamily,kind:saved.propertyKind,attr:saved.propertyAttr,time:saved.propertyTime,ownerGroup:saved.propertyOwnerGroup,check:saved.propertyCheck,require:saved.propertyRequire,player:saved.propertyPlayer,projectileListIndex:saved.propertyProjectileIndex,playerno:saved.propertyPlayerNo,playerid:saved.propertyPlayerId,slot:saved.propertySlot,stack:saved.propertyStack,advancedOpen:saved.propertyAdvancedOpen}:model.initialProperty;transformScaleX.value=String(initialTransform?.scaleX??1);transformScaleY.value=String(initialTransform?.scaleY??1);transformAngle.value=transformAngleNumber.value=String(initialTransform?.angle??0);transformPivotPreset.value=initialTransform?.pivotPreset||'axis';transformPivotX.value=String(initialTransform?.pivotX??0);transformPivotY.value=String(initialTransform?.pivotY??0);propertyFamily.value=['eligibility','contact','queries','source'].includes(initialProperty?.family)?initialProperty.family:'contact';propertyAttr.value=initialProperty?.attr||'S, NA';propertyTime.value=String(initialProperty?.time??1);propertyOwner.value=['Clsn1','Clsn2','Size'].includes(initialProperty?.ownerGroup)?initialProperty.ownerGroup:'';if(initialProperty?.ownerGroup==='Dummy')propertyOwner.dataset.requested='Dummy';propertyCheck.value=initialProperty?.check||'Clsn2';propertyRequire.value=initialProperty?.require||'None';propertyPlayer.value=initialProperty?.player||'p2, ID';propertyProjectileIndex.value=String(initialProperty?.projectileListIndex??0);propertyPlayerNo.value=initialProperty?.playerno||'';propertyPlayerId.value=initialProperty?.playerid||'';propertySlot.value=String(initialProperty?.slot??0);propertyStack.checked=initialProperty?.stack===true;document.getElementById('propertyAdvanced').open=initialProperty?.advancedOpen===true;function transformState(){return{scaleX:Number(transformScaleX.value),scaleY:Number(transformScaleY.value),angle:Number(transformAngleNumber.value),pivotPreset:transformPivotPreset.value,pivotX:Number(transformPivotX.value),pivotY:Number(transformPivotY.value)}}function propertyState(){return{family:propertyFamily.value,kind:propertyKind.value,attr:propertyAttr.value,time:Number(propertyTime.value),ownerGroup:propertyOwner.dataset.requested||propertyOwner.value,check:propertyCheck.value,require:propertyRequire.value,player:propertyPlayer.value,projectileListIndex:Number(propertyProjectileIndex.value),playerno:propertyPlayerNo.value,playerid:propertyPlayerId.value,slot:Number(propertySlot.value),stack:propertyStack.checked,advancedOpen:document.getElementById('propertyAdvanced').open}}persist=()=>{persistBase();const property=propertyState();vscode.setState({...vscode.getState(),collisionMode,propertyFamily:property.family,propertyKind:property.kind,propertyAttr:property.attr,propertyTime:property.time,propertyOwnerGroup:property.ownerGroup,propertyCheck:property.check,propertyRequire:property.require,propertyPlayer:property.player,propertyProjectileIndex:property.projectileListIndex,propertyPlayerNo:property.playerno,propertyPlayerId:property.playerid,propertySlot:property.slot,propertyStack:property.stack,propertyAdvancedOpen:property.advancedOpen,transformScaleX:transformScaleX.value,transformScaleY:transformScaleY.value,transformAngle:transformAngleNumber.value,transformPivotPreset:transformPivotPreset.value,transformPivotX:transformPivotX.value,transformPivotY:transformPivotY.value})};
  function revokeProperty(){propertyRequest+=1;destinationRequest+=1;applyRequest+=1;propertyProjection=null;destinationReview=null;propertyDestinationApply.dataset.token='';propertyDestinationApply.disabled=true;propertyDestinationApply.classList.add('hidden');vscode.postMessage({type:'revokeCollisionDestinationApply'});renderProperties()}
  function renderAssistanceProtection(){const position=Number(assistTarget.value)||0,original=assistanceProjection?.originals?.[position],elementIndex=original?.elementIndex,boxes=original?.groups?.[assistProtectGroup]||[];assistProtectPosition=Math.max(0,Math.min(assistProtectPosition,Math.max(0,boxes.length-1)));assistProtectBox.max=String(Math.max(0,boxes.length-1));assistProtectBox.value=String(assistProtectPosition);const box=boxes[assistProtectPosition],key=box&&Number.isSafeInteger(elementIndex)?assistLockKey(elementIndex,assistProtectGroup,box.slot):'';assistProtectLock.disabled=!box;assistProtectLock.checked=Boolean(key&&assistLockedBoxes.has(key));assistProtectLabel.textContent=box?assistProtectGroup+'['+box.slot+']':'No existing filled box';document.getElementById('assistProtectClsn1').classList.toggle('active',assistProtectGroup==='clsn1');document.getElementById('assistProtectClsn2').classList.toggle('active',assistProtectGroup==='clsn2');const ownership=original?.ownership?.[assistProtectGroup]||'unavailable';assistProtectStatus.textContent=box?'Frame '+(elementIndex+1)+' · '+ownership+' effective ownership · source line '+(box.sourceLine===null?'unknown':box.sourceLine+1)+' · temporary proposal protection; no AIR edit or acceptance.':assistLockedBoxes.size?assistLockedBoxes.size+' temporary box protection(s) retained. Generate / Refresh to revalidate exact filled slots.':'Generate / Refresh to enumerate exact filled original/effective boxes.'}
  function setAssistProtectGroup(groupKey){assistProtectGroup=groupKey==='clsn2'?'clsn2':'clsn1';assistProtectPosition=0;renderAssistanceProtection()}function setAssistProtectPosition(position){assistProtectPosition=Math.max(0,Math.min(Number(assistProtectBox.max)||0,Number(position)||0));renderAssistanceProtection()}function toggleAssistProtection(){const position=Number(assistTarget.value)||0,original=assistanceProjection?.originals?.[position],box=original?.groups?.[assistProtectGroup]?.[assistProtectPosition];if(!box||!Number.isSafeInteger(original.elementIndex))return;const key=assistLockKey(original.elementIndex,assistProtectGroup,box.slot);if(assistProtectLock.checked)assistLockedBoxes.add(key);else assistLockedBoxes.delete(key);revokeAssistance()}
  function renderAssistance(){const count=selected?.frames.length||0,max=Math.max(0,count-1);assistTargets=assistTargets.filter(item=>Number.isSafeInteger(item)&&item>=0&&item<count).slice(0,128);assistLockedFrames=new Set([...assistLockedFrames].filter(item=>assistTargets.includes(item)));assistLockedBoxes=new Set(assistanceBoxLocks().map(item=>assistLockKey(item.elementIndex,item.groupKey,item.slot)));assistReference.value=String(Math.min(max,Math.max(0,Number(assistReference.value)||0)));assistReference.max=assistStart.max=assistEnd.max=String(max);assistTarget.max=String(Math.max(0,assistTargets.length-1));assistTarget.value=String(Math.min(Number(assistTarget.value)||0,Math.max(0,assistTargets.length-1)));const position=Number(assistTarget.value)||0,target=assistanceProjection?.targets?.[position],viewed=assistTargets[position],allocation=collisionInspection?.target?.allocation,profile=allocation?.authoritative?(allocation.id==='indexed-label'?'Verified Nightly indexed-label':'Stable source-order'):'Unresolved capability';document.getElementById('assistGenerate').disabled=!allocation?.authoritative||!assistTargets.length;assistTargetLabel.textContent=target?'Frame '+(target.elementIndex+1):assistTargets.length?assistTargets.length+' selected':'No target frames selected';assistFrameLock.checked=Number.isSafeInteger(viewed)&&assistLockedFrames.has(viewed);const totals=assistanceProjection?.totals;if(!assistanceProjection){assistStatus.textContent=profile+' · read-only source-backed proposals · UI selection limit 128 frames · frame and individual-box protection available.';assistReadout.textContent='';renderAssistanceProtection();renderAssistanceReview();return}assistStatus.textContent=profile+' · '+(assistanceProjection.status||'unresolved')+' · '+totals.proposed+' proposed · '+totals.locked+' protected · '+totals.conflicts+' conflicts · '+totals.omittedByCap+' omitted by cap';assistReadout.textContent=target?['Frame '+(target.elementIndex+1),...['clsn1','clsn2'].map(key=>key+': '+target.groups[key].status+' · '+target.groups[key].proposals.length+' boxes'+(target.groups[key].conflicts.length?' · '+target.groups[key].conflicts.map(item=>item.message).join(' | '):''))].join(String.fromCharCode(10)):'';const ctx=assistCanvas.getContext('2d'),w=assistCanvas.clientWidth||900,h=300;assistCanvas.width=w;assistCanvas.height=h;ctx.clearRect(0,0,w,h);ctx.strokeStyle='#777';ctx.beginPath();ctx.moveTo(w/2,0);ctx.lineTo(w/2,h);ctx.moveTo(0,h/2);ctx.lineTo(w,h/2);ctx.stroke();const original=assistanceProjection?.originals?.[position];for(const key of ['clsn1','clsn2']){for(const box of original?.groups?.[key]||[]){const r=box.rect,scale=3;ctx.setLineDash([5,4]);ctx.strokeStyle='#888';ctx.lineWidth=1;ctx.strokeRect(w/2+r[0]*scale,h/2+r[1]*scale,(r[2]-r[0])*scale,(r[3]-r[1])*scale)}ctx.setLineDash([]);for(const proposal of target?.groups?.[key]?.proposals||[]){const r=proposal.rect,scale=3;ctx.strokeStyle=proposal.locked?'#d29922':key==='clsn1'?'#f85149':'#58a6ff';ctx.lineWidth=2;ctx.strokeRect(w/2+r[0]*scale,h/2+r[1]*scale,(r[2]-r[0])*scale,(r[3]-r[1])*scale);const adjusted=target&&assistanceAdjustedRect(target,key,proposal);if(adjusted&&!sameAssistRect(adjusted,r)){ctx.setLineDash([2,2]);ctx.strokeStyle='#3fb950';ctx.lineWidth=3;ctx.strokeRect(w/2+adjusted[0]*scale,h/2+adjusted[1]*scale,(adjusted[2]-adjusted[0])*scale,(adjusted[3]-adjusted[1])*scale);ctx.setLineDash([])}}}renderAssistanceProtection();renderAssistanceReview()}
  function requestAssistance(){if(primaryView!=='collisions'||collisionMode!=='assistance'||!selected)return;revokeAssistanceAcceptanceReview(true);assistanceProjection=null;renderAssistance();assistStatus.textContent='Building bounded read-only source-backed proposals…';assistanceRequest+=1;publishBrowserState();vscode.postMessage({type:'generateCollisionAssistance',request:assistanceRequest,action:selected.number,assistanceState:assistanceRequestState()})}
  const queryConditionReview=document.createElement('details');queryConditionReview.id='queryConditionReview';queryConditionReview.className='property-sources hidden';queryConditionReview.innerHTML='<summary>Condition destination</summary><div class="property-controls"><label>StateDef <select id="queryConditionState"><option value="">Choose StateDef</option></select></label><span><button id="queryStatePrevious" title="Previous StateDef" aria-label="Previous StateDef" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous StateDef</span></button><input id="queryStateSlider" type="range" min="0" max="0" value="0" aria-label="StateDef position"><button id="queryStateNext" title="Next StateDef" aria-label="Next StateDef" data-ikm-action-icon="▶"><span data-ikm-action-label>Next StateDef</span></button></span><label>Condition <select id="queryConditionAnchor"><option value="">Choose condition</option></select></label><span><button id="queryAnchorPrevious" title="Previous condition" aria-label="Previous condition" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous condition</span></button><input id="queryAnchorSlider" type="range" min="0" max="0" value="0" aria-label="Condition position"><button id="queryAnchorNext" title="Next condition" aria-label="Next condition" data-ikm-action-icon="▶"><span data-ikm-action-label>Next condition</span></button></span><button id="queryConditionReviewButton" disabled>Review AND condition</button><button id="queryConditionApplyButton" class="hidden" disabled>Apply reviewed AND condition…</button></div><div id="queryConditionStatus" class="muted" style="padding:0 8px">Open this section to inventory exact assigned ZSS conditions.</div><pre id="queryConditionDiff" class="property-preview"></pre>';collisionProperties.insertBefore(queryConditionReview,propertySources);
  const queryConditionState=document.getElementById('queryConditionState'),queryStatePrevious=document.getElementById('queryStatePrevious'),queryStateSlider=document.getElementById('queryStateSlider'),queryStateNext=document.getElementById('queryStateNext'),queryConditionAnchor=document.getElementById('queryConditionAnchor'),queryAnchorPrevious=document.getElementById('queryAnchorPrevious'),queryAnchorSlider=document.getElementById('queryAnchorSlider'),queryAnchorNext=document.getElementById('queryAnchorNext'),queryConditionReviewButton=document.getElementById('queryConditionReviewButton'),queryConditionApplyButton=document.getElementById('queryConditionApplyButton'),queryConditionStatus=document.getElementById('queryConditionStatus'),queryConditionDiff=document.getElementById('queryConditionDiff');let queryConditionRequest=0,queryConditionResponse=null,queryConditionApplyAuthority=null,queryConditionPendingApply=-1;
  runtimeControllerReview.classList.add('hidden');
  function queryDraft(){return{family:'queries',kind:propertyKind.value,ownerGroup:propertyOwner.dataset.requested||propertyOwner.value,target:propertyCheck.value,player:propertyPlayer.value,projectileListIndex:Number(propertyProjectileIndex.value)}}
  function clearQueryConditionApply(){queryConditionApplyAuthority=null;queryConditionPendingApply=-1;queryConditionApplyButton.disabled=true;queryConditionApplyButton.classList.add('hidden')}
  function invalidateQueryCondition(close=false){queryConditionRequest+=1;queryConditionResponse=null;clearQueryConditionApply();queryConditionState.textContent='';queryConditionAnchor.textContent='';queryStateSlider.max=queryAnchorSlider.max='0';queryStateSlider.value=queryAnchorSlider.value='0';queryConditionDiff.textContent='';queryConditionReviewButton.disabled=true;if(close)queryConditionReview.open=false;vscode.postMessage({type:'invalidateCollisionQueryConditionReview'})}
  function fillQuerySelect(select,placeholder,rows,chosen){select.textContent='';const first=document.createElement('option');first.value='';first.textContent=placeholder;select.append(first);for(const row of rows){const option=document.createElement('option');option.value=row.id;option.textContent=row.label;select.append(option)}select.value=rows.some(row=>row.id===chosen)?chosen:''}
  function renderQueryCondition(){const visible=propertyFamily.value==='queries';queryConditionReview.classList.toggle('hidden',!visible);if(!visible)return;const response=queryConditionResponse,states=response?.states||[],anchors=response?.anchors||[],stateId=response?.selectedStateId||queryConditionState.value,anchorId=response?.selectedAnchorId||queryConditionAnchor.value;fillQuerySelect(queryConditionState,'Choose StateDef',states,stateId);fillQuerySelect(queryConditionAnchor,'Choose condition',anchors,anchorId);const statePosition=Math.max(0,states.findIndex(row=>row.id===queryConditionState.value)+1),anchorPosition=Math.max(0,anchors.findIndex(row=>row.id===queryConditionAnchor.value)+1);queryStateSlider.max=String(states.length);queryStateSlider.value=String(statePosition);queryStatePrevious.disabled=!states.length||statePosition<=0;queryStateNext.disabled=!states.length||statePosition>=states.length;queryAnchorSlider.max=String(anchors.length);queryAnchorSlider.value=String(anchorPosition);queryAnchorPrevious.disabled=!anchors.length||anchorPosition<=0;queryAnchorNext.disabled=!anchors.length||anchorPosition>=anchors.length;queryConditionReviewButton.disabled=!(propertyProjection?.status==='ready'&&queryConditionState.value&&queryConditionAnchor.value);const applyReady=Boolean(queryConditionApplyAuthority&&response?.plan?.status==='ready'&&response.selectedStateId===queryConditionState.value&&response.selectedAnchorId===queryConditionAnchor.value&&response.propertyDraftHash===propertyProjection?.draftHash);queryConditionApplyButton.classList.toggle('hidden',!applyReady);queryConditionApplyButton.disabled=!applyReady;const stats=response?.stats||{};queryConditionStatus.textContent=!queryConditionReview.open?'Open this section to inventory exact assigned ZSS conditions.':response?(response.status+' · '+(response.reason||'')+' · '+Number(stats.cnsSourcesExcluded||0)+' CNS excluded · '+Number(stats.dynamicStatesExcluded||0)+' dynamic excluded · '+Number(stats.duplicateStateNumbers||0)+' duplicate numbers · '+Number(stats.publicOmitted||0)+' states omitted'):'Loading exact StateDef inventory…';const plan=response?.plan;queryConditionDiff.textContent=plan?[plan.status+' · AND requirement · original condition evaluates first','Before: '+(plan.preview?.before||''),'After: '+(plan.preview?.after||''),'Omitted bytes: '+Number(plan.preview?.omittedBytes||0),...(plan.limitations||[])].join(String.fromCharCode(10)):''}
  function requestQueryCondition(phase){if(primaryView!=='collisions'||collisionMode!=='properties'||propertyFamily.value!=='queries'||!selected||!queryConditionReview.open)return;clearQueryConditionApply();queryConditionDiff.textContent='';queryConditionReviewButton.disabled=true;const request=++queryConditionRequest,message={type:'reviewCollisionQueryCondition',request,phase,action:selected.number,elementIndex:collisionElement,groupKey:collisionGroup,index:collisionSlot,draft:queryDraft()};if(phase!=='states')message.stateId=queryConditionState.value;if(phase==='plan'){message.anchorId=queryConditionAnchor.value;message.review=true}vscode.postMessage(message)}
  function setQueryStatePosition(position){clearQueryConditionApply();const states=queryConditionResponse?.states||[],bounded=Math.max(0,Math.min(states.length,Number(position)||0)),row=bounded?states[bounded-1]:null;queryConditionState.value=row?.id||'';queryConditionAnchor.value='';queryConditionResponse=queryConditionResponse?{...queryConditionResponse,selectedStateId:row?.id||'',anchors:[],selectedAnchorId:'',plan:null}:null;renderQueryCondition();if(row)requestQueryCondition('anchors')}
  function setQueryAnchorPosition(position){clearQueryConditionApply();const anchors=queryConditionResponse?.anchors||[],bounded=Math.max(0,Math.min(anchors.length,Number(position)||0)),row=bounded?anchors[bounded-1]:null;queryConditionAnchor.value=row?.id||'';if(queryConditionResponse)queryConditionResponse={...queryConditionResponse,selectedAnchorId:row?.id||'',plan:null};queryConditionDiff.textContent='';renderQueryCondition()}
  function applyQueryCondition(){const response=queryConditionResponse,authority=queryConditionApplyAuthority;if(!authority||!Number.isSafeInteger(authority.applyRequest)||authority.applyRequest<0||!response?.plan||!queryConditionState.value||!queryConditionAnchor.value)return;const request=authority.applyRequest;queryConditionPendingApply=request;queryConditionApplyAuthority=null;renderQueryCondition();queryConditionStatus.textContent='Revalidating the exact reviewed AND condition…';vscode.postMessage({type:'applyCollisionQueryCondition',request,token:authority.token,action:selected.number,propertyDraftHash:response.propertyDraftHash,stateId:queryConditionState.value,anchorId:queryConditionAnchor.value,inventoryBindingHash:response.inventoryBindingHash,planHash:response.plan.planHash})}
  queryConditionReview.ontoggle=()=>{invalidateQueryCondition(false);if(queryConditionReview.open&&propertyFamily.value==='queries')requestQueryCondition('states');else renderQueryCondition()};queryConditionState.onchange=()=>{const rows=queryConditionResponse?.states||[],position=rows.findIndex(row=>row.id===queryConditionState.value)+1;setQueryStatePosition(position)};queryStateSlider.oninput=()=>setQueryStatePosition(queryStateSlider.value);queryStatePrevious.onclick=()=>setQueryStatePosition(Number(queryStateSlider.value)-1);queryStateNext.onclick=()=>setQueryStatePosition(Number(queryStateSlider.value)+1);queryConditionAnchor.onchange=()=>{const rows=queryConditionResponse?.anchors||[],position=rows.findIndex(row=>row.id===queryConditionAnchor.value)+1;setQueryAnchorPosition(position)};queryAnchorSlider.oninput=()=>setQueryAnchorPosition(queryAnchorSlider.value);queryAnchorPrevious.onclick=()=>setQueryAnchorPosition(Number(queryAnchorSlider.value)-1);queryAnchorNext.onclick=()=>setQueryAnchorPosition(Number(queryAnchorSlider.value)+1);queryConditionReviewButton.onclick=()=>requestQueryCondition('plan');queryConditionApplyButton.onclick=applyQueryCondition;
  function handleQueryConditionMessage(message){if(!message||typeof message!=='object')return false;if(message.type==='collisionPropertyDraft'&&Number.isSafeInteger(message.request)&&message.request===propertyRequest){Promise.resolve().then(()=>{if(queryConditionReview.open&&propertyFamily.value==='queries'&&propertyProjection?.status==='ready')requestQueryCondition('states')});return true}if(message.type==='collisionQueryConditionApplied'){if(!Number.isSafeInteger(message.request)||message.request!==queryConditionPendingApply||!Number.isSafeInteger(message.action)||message.action!==selected?.number||message.propertyDraftHash!==queryConditionResponse?.propertyDraftHash||message.stateId!==queryConditionResponse?.selectedStateId||message.anchorId!==queryConditionResponse?.selectedAnchorId||message.inventoryBindingHash!==queryConditionResponse?.inventoryBindingHash||message.planHash!==queryConditionResponse?.plan?.planHash)return false;queryConditionPendingApply=-1;queryConditionApplyAuthority=null;queryConditionStatus.textContent=message.message||message.status;if(message.status==='applied')queryConditionResponse=null;renderQueryCondition();return true}if(message.type!=='collisionQueryConditionReview'||!Number.isSafeInteger(message.request)||message.request!==queryConditionRequest||primaryView!=='collisions'||collisionMode!=='properties'||propertyFamily.value!=='queries'||!queryConditionReview.open||!Number.isSafeInteger(message.action)||message.action!==selected?.number||!Number.isSafeInteger(message.elementIndex)||message.elementIndex!==collisionElement||message.groupKey!==collisionGroup||!Number.isSafeInteger(message.index)||message.index!==collisionSlot||message.propertyDraftHash!==propertyProjection?.draftHash)return false;queryConditionPendingApply=-1;queryConditionResponse=message;queryConditionApplyAuthority=message.applyAuthority&&typeof message.applyAuthority.token==='string'&&/^[a-f0-9]{48}$/.test(message.applyAuthority.token)&&Number.isSafeInteger(message.applyAuthority.applyRequest)&&message.applyAuthority.applyRequest>=0&&message.plan?.status==='ready'?message.applyAuthority:null;renderQueryCondition();return true}addEventListener('message',event=>handleQueryConditionMessage(event.data||{}));
  const revokePropertyBase=revokeProperty;revokeProperty=()=>{invalidateQueryCondition(false);return revokePropertyBase()};const requestCollisionsBase=requestCollisions;requestCollisions=()=>{invalidateQueryCondition(false);return requestCollisionsBase()};for(const control of [propertyFamily,propertyKind,propertyOwner,propertyCheck,propertyPlayer,propertyProjectileIndex])control.addEventListener('change',()=>invalidateQueryCondition(propertyFamily.value!=='queries'));
  function clearRuntimeControllerApply(){runtimeControllerApply.disabled=true;runtimeControllerApply.classList.add('hidden');runtimeControllerApply.dataset.token=''}
  function invalidateRuntimeControllerChoice(){runtimeControllerRequest+=1;if(runtimeControllerResponse)runtimeControllerResponse={...runtimeControllerResponse,plan:null,applyAuthority:null};clearRuntimeControllerApply();runtimeControllerDiff.textContent='';vscode.postMessage({type:'invalidateRuntimeControllerReview'})}
  function runtimeCandidate(){return (runtimeControllerResponse?.candidates||[]).find(item=>item.id===runtimeController.value)||null}
  function syncRuntimeControllerSurface(){const override=runtimeCandidate()?.kind==='OverrideClsn';transformInputControls.classList.toggle('hidden',override);for(const control of transformInputControls.querySelectorAll('input,select,button'))control.disabled=override}
  function runtimeOverrideGeometry(){const candidate=runtimeCandidate();if(candidate?.kind!=='OverrideClsn')return null;const values=runtimeRectInputs.map(input=>Number(input.value)),group=Number(runtimeControllerGroup.value),index=Number(runtimeControllerIndex.value);if(!values.every(Number.isFinite)||!Number.isSafeInteger(group)||!Number.isSafeInteger(index))return{status:'invalid',group,index,rect:[]};return{status:'ready',group,index,rect:[Math.min(values[0],values[2]),Math.min(values[1],values[3]),Math.max(values[0],values[2]),Math.max(values[1],values[3])]}}
  function runtimeDraft(){const candidate=runtimeCandidate();if(!candidate)return null;const group=Number(runtimeControllerGroup.value),index=Number(runtimeControllerIndex.value);if(!Number.isSafeInteger(group)||!Number.isSafeInteger(index))return null;if(candidate.kind==='OverrideClsn')return {kind:candidate.kind,group,index,rect:runtimeRectInputs.map(input=>Number(input.value))};return {kind:candidate.kind,group,index,scale:[Number(transformScaleX.value),Number(transformScaleY.value)],angle:Number(transformAngleNumber.value),pivot:[Number(transformPivotX.value),Number(transformPivotY.value)]}}
  function loadRuntimeCandidate(candidate){if(!candidate)return;const before=candidate.before||{};runtimeControllerKind.textContent=candidate.kind+' · StateDef '+candidate.stateNumber+' · '+candidate.file+':'+candidate.line;runtimeControllerGroup.value=String(before.group);runtimeControllerIndex.value=String(before.index);document.querySelectorAll('.runtime-rect').forEach(node=>node.classList.toggle('hidden',candidate.kind!=='OverrideClsn'));if(candidate.kind==='OverrideClsn'&&Array.isArray(before.rect))runtimeRectInputs.forEach((input,index)=>{input.value=String(before.rect[index])});if(candidate.kind==='TransformClsn'){if(Array.isArray(before.scale)){transformScaleX.value=String(before.scale[0]);transformScaleY.value=String(before.scale[1])}transformAngleNumber.value=String(before.angle||0);transformAngle.value=String(Math.max(-360,Math.min(360,Number(before.angle)||0)));transformPivotPreset.value='custom';if(Array.isArray(before.pivot)){transformPivotX.value=String(before.pivot[0]);transformPivotY.value=String(before.pivot[1])}}}
  function renderRuntimeControllerReview(){const response=runtimeControllerResponse,candidates=response?.candidates||[],available=response?.available===true;runtimeControllerReview.classList.toggle('hidden',response&&!available);const previous=runtimeController.value;runtimeController.textContent='';const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Choose exact controller';runtimeController.append(placeholder);for(const item of candidates){const option=document.createElement('option');option.value=item.id;option.textContent=item.kind+' · StateDef '+item.stateNumber+' · '+item.file+':'+item.line;runtimeController.append(option)}const selected=response?.selectedId||previous;runtimeController.value=candidates.some(item=>item.id===selected)?selected:'';const position=Math.max(0,candidates.findIndex(item=>item.id===runtimeController.value)+1);runtimeControllerSlider.max=String(candidates.length);runtimeControllerSlider.value=String(position);runtimeControllerSlider.disabled=!candidates.length;runtimeControllerPrevious.disabled=!candidates.length||position<=0;runtimeControllerNext.disabled=!candidates.length||position>=candidates.length;const candidate=runtimeCandidate();if(candidate&&runtimeController.dataset.loaded!==candidate.id){loadRuntimeCandidate(candidate);runtimeController.dataset.loaded=candidate.id}else if(!candidate){runtimeControllerKind.textContent='No controller';runtimeController.dataset.loaded=''}syncRuntimeControllerSurface();const plan=response?.plan,token=plan?.status==='ready'&&/^[a-f0-9]{48}$/.test(response?.applyAuthority?.token||'')?response.applyAuthority.token:'';clearRuntimeControllerApply();if(token){runtimeControllerApply.dataset.token=token;runtimeControllerApply.disabled=false;runtimeControllerApply.classList.remove('hidden')}runtimeControllerDiff.textContent=plan?.preview?.diff||'';runtimeControllerStatus.textContent=response?[(plan?.status||response.reason),(plan?.limitations||[]).join(' · '),response.geometryStatus,response.omitted?response.omitted+' additional controllers omitted by the view cap':''].filter(Boolean).join(' · '):'Loading exact assigned ZSS controller inventory…';runtimeControllerReviewButton.disabled=!candidate}
  function requestRuntimeController(withDraft=false){if(primaryView!=='collisions'||collisionMode!=='transform'||!selected)return;clearRuntimeControllerApply();runtimeControllerDiff.textContent='';const message={type:'reviewRuntimeController',request:++runtimeControllerRequest,reviewKind:'runtime-controller-replace',candidateId:runtimeController.value||'',action:selected.number,elementIndex:collisionElement,groupKey:collisionGroup,index:collisionSlot};if(withDraft){const draft=runtimeDraft();if(!draft){runtimeControllerStatus.textContent='Enter finite controller values before review.';return}message.draft=draft}runtimeControllerStatus.textContent=withDraft?'Rebuilding the exact source diff…':'Scanning exact assigned ZSS controllers…';vscode.postMessage(message)}
  function refreshRuntimeControllerGeometry(){transformProjection=null;transformScaleSource=null;transformViewport=null;const candidate=runtimeCandidate();if(candidate?.kind==='TransformClsn')requestTransform();else renderTransform()}
  function setRuntimeControllerPosition(position){invalidateRuntimeControllerChoice();const candidates=runtimeControllerResponse?.candidates||[],bounded=Math.max(0,Math.min(candidates.length,Number(position)||0));runtimeController.value=bounded?candidates[bounded-1].id:'';runtimeController.dataset.loaded='';runtimeControllerResponse={...runtimeControllerResponse,selectedId:runtimeController.value,selected:bounded?candidates[bounded-1]:null,plan:null,applyAuthority:null};renderRuntimeControllerReview();refreshRuntimeControllerGeometry()}
  function setCollisionMode(next){const previous=collisionMode;collisionMode=next==='properties'?'properties':next==='assistance'?'assistance':next==='transform'&&transformAvailability.available?'transform':'inspect';if(previous==='properties'&&collisionMode!=='properties'){if(typeof invalidateQueryCondition==='function')invalidateQueryCondition(true);revokeProperty()}if(previous==='assistance'&&collisionMode!=='assistance'){assistanceRequest+=1;assistanceProjection=null;assistLockedBoxes.clear();revokeAssistanceAcceptanceReview(true)}collisionInspectParts.forEach(node=>node?.classList.toggle('hidden',collisionMode!=='inspect'));collisionTransform.classList.toggle('hidden',collisionMode!=='transform');collisionProperties.classList.toggle('hidden',collisionMode!=='properties');collisionAssistance.classList.toggle('hidden',collisionMode!=='assistance');collisionModeTabs.querySelectorAll('[data-collision-mode]').forEach(button=>button.classList.toggle('active',button.dataset.collisionMode===collisionMode));publishBrowserState();if(collisionMode==='transform'){requestTransform();requestRuntimeController(false)}if(collisionMode==='properties'){renderProperties();requestProperty()}if(collisionMode==='assistance')renderAssistance();persist()}
  function requestTransform(){if(primaryView!=='collisions'||collisionMode!=='transform'||!selected||!transformAvailability.available)return;transformProjection=null;transformScaleSource=null;transformViewport=null;pivotRequest+=1;renderTransform();transformStatus.textContent='Building exact known-input transform preview…';transformRequest+=1;vscode.postMessage({type:'previewCollisionTransform',request:transformRequest,action:selected.number,elementIndex:collisionElement,groupKey:collisionGroup,index:collisionSlot,scale:[Number(transformScaleX.value),Number(transformScaleY.value)],angle:Number(transformAngleNumber.value),pivotPreset:transformPivotPreset.value,customPivot:[Number(transformPivotX.value),Number(transformPivotY.value)]});persist()}
  function propertyKinds(){return propertyFamily.value==='eligibility'?['HitBy','NotHitBy']:propertyFamily.value==='contact'?['HitDef','ModifyHitDef','Projectile','ModifyProjectile','ReversalDef','ModifyReversalDef']:propertyFamily.value==='queries'?['ClsnOverlap','ProjClsnOverlap']:[]}
  function setPropertyChoices(){const eligibilityOption=propertyFamily.querySelector('option[value="eligibility"]'),indexedEligibility=collisionInspection?.available===true&&collisionInspection?.target?.allocation?.id==='indexed-label'&&collisionInspection?.target?.allocation?.authoritative===true;propertyFamily.disabled=!collisionInspection;if(eligibilityOption){eligibilityOption.disabled=!indexedEligibility;eligibilityOption.textContent=indexedEligibility?'Eligibility':'Eligibility (Nightly indexed target required)'}if(collisionInspection&&!indexedEligibility&&propertyFamily.value==='eligibility')propertyFamily.value='contact';const before=propertyKind.value,kinds=propertyKinds();propertyKind.textContent='';for(const value of kinds){const option=document.createElement('option');option.value=option.textContent=value;propertyKind.append(option)}propertyKind.value=kinds.includes(before)?before:kinds[0]||'';const family=propertyFamily.value,kind=propertyKind.value,source=family==='source',eligibility=family==='eligibility',contact=family==='contact',queries=family==='queries',projectileQuery=kind==='ProjClsnOverlap',creation=contact&&!kind.startsWith('Modify');document.getElementById('propertyKindLabel').classList.toggle('hidden',source);document.getElementById('propertyAttrLabel').classList.toggle('hidden',!(eligibility||creation));document.getElementById('propertyTimeLabel').classList.toggle('hidden',!eligibility);document.getElementById('propertyOwnerLabel').classList.toggle('hidden',!queries||projectileQuery);document.getElementById('propertyCheckLabel').classList.toggle('hidden',!(contact||queries));document.getElementById('propertyRequireLabel').classList.toggle('hidden',!contact);document.getElementById('propertyPlayerLabel').classList.toggle('hidden',!queries);document.getElementById('propertyProjectileIndexLabel').classList.toggle('hidden',!projectileQuery);document.getElementById('propertyAdvanced').classList.toggle('hidden',!eligibility);propertyPreview.classList.toggle('hidden',source);propertyRuntimeEvidence.classList.toggle('hidden',!queries);propertySources.classList.toggle('hidden',!source);const profile=propertyProjection?.target||{},values=queries?['Clsn2','Clsn1','Size']:['Clsn2','Clsn1','Size',...(profile.indexed?['All']:[]),...(profile.dummy?['Dummy']:[])],fill=(select,choices,fallback)=>{const prior=select.value;select.textContent='';for(const value of choices){const option=document.createElement('option');option.value=option.textContent=value;select.append(option)}select.value=choices.includes(prior)?prior:fallback};fill(propertyCheck,values,kind.includes('Reversal')?'Clsn1':'Clsn2');fill(propertyRequire,['None',...values],'None');const requested=propertyOwner.dataset.requested||propertyOwner.value||(collisionGroup==='clsn2'?'Clsn2':'Clsn1'),ownerChoices=['Clsn1','Clsn2','Size',...(profile.dummy?['Dummy']:[])];fill(propertyOwner,ownerChoices,'');if(ownerChoices.includes(requested)){propertyOwner.value=requested;delete propertyOwner.dataset.requested}else{propertyOwner.value='';propertyOwner.dataset.requested=requested}}
  function propertyDraft(){const family=propertyFamily.value,kind=propertyKind.value,draft={family,kind};if(family==='eligibility'){draft.attr=propertyAttr.value;draft.time=Number(propertyTime.value);if(document.getElementById('propertyAdvanced').open){if(propertyPlayerNo.value.trim())draft.playerno=propertyPlayerNo.value;if(propertyPlayerId.value.trim())draft.playerid=propertyPlayerId.value;draft.slot=Number(propertySlot.value);draft.stack=propertyStack.checked}}else if(family==='contact'){if(!kind.startsWith('Modify')){if(kind.includes('Reversal'))draft.reversalAttr=propertyAttr.value;else draft.attr=propertyAttr.value}draft.p2clsncheck=propertyCheck.value;draft.p2clsnrequire=propertyRequire.value}else if(family==='queries'){draft.target=propertyCheck.value;draft.player=propertyPlayer.value;if(kind==='ClsnOverlap')draft.ownerGroup=propertyOwner.dataset.requested||propertyOwner.value;if(kind==='ProjClsnOverlap')draft.projectileListIndex=Number(propertyProjectileIndex.value)}return draft}
  function existingRecipeDraft(){if(!existingItem)return null;const family=existingItem.category==='eligibility-filtering'?'eligibility':existingItem.category==='contact-consumer'?'contact':'',kind=existingItem.controller,draft={family,kind},values=Object.fromEntries((existingItem.fields||[]).map(field=>[field.key,field.expression])),field=(destinationReview?.fields||[]).find(item=>item.id===propertyDestination.value),action=propertyEditAction.value,key=field?.key;if(action==='replace'&&key)values[key]=propertyExistingValue.value;if(action==='remove'&&key)delete values[key];if(family==='eligibility'){draft.attr=values.attr||'SCA, NA';draft.time=Number(values.time??1);if(values.playerno!==undefined)draft.playerno=values.playerno;if(values.playerid!==undefined)draft.playerid=values.playerid;if(values.slot!==undefined)draft.slot=Number(values.slot);if(values.stack!==undefined)draft.stack=/^(?:1|true)$/i.test(values.stack)}else if(family==='contact'){if(!kind.startsWith('Modify')){if(kind.includes('Reversal'))draft.reversalAttr=values['reversal.attr']||'SCA, AA';else draft.attr=values.attr||'S, NA'}draft.p2clsncheck=values.p2clsncheck||(kind.includes('Reversal')?'Clsn1':'Clsn2');draft.p2clsnrequire=values.p2clsnrequire||'None'}return draft}
  function clearDestinationApply(){propertyDestinationApply.dataset.token='';propertyDestinationApply.disabled=true;propertyDestinationApply.classList.add('hidden')}
  function runtimeEvidenceRows(){const projection=model.references?.collisions||{available:false,items:[]},allowed=new Set(['OverrideClsn','TransformClsn','ClsnVar','ClsnOverlap','ProjClsnOverlap']),dummyKeys=new Set(['group','owner.group','p2clsncheck','p2clsnrequire']);if(!projection.available)return[];return(projection.items||[]).map((item,order)=>({item,order,selected:item.relatedActions?.includes(selected?.number)})).filter(row=>allowed.has(row.item.controller)||(row.item.fields||[]).some(field=>dummyKeys.has(String(field.key||'').trim().toLowerCase())&&/^dummy$/i.test(String(field.expression||'').trim()))).sort((a,b)=>Number(b.selected)-Number(a.selected)||a.order-b.order)}
  function renderRuntimeQueryEvidence(){propertyRuntimeEvidenceRows.textContent='';const projection=model.references?.collisions||{available:false,reason:'Collision references are unavailable.',items:[]},rows=runtimeEvidenceRows(),limit=64,shown=rows.slice(0,limit),localOmitted=Math.max(0,rows.length-limit),inventoryOmitted=Object.values(projection.perActionOmitted||{}).reduce((sum,value)=>sum+(Number(value)||0),0),profile=propertyProjection?.target||{},dummy=profile.dummy?'Dummy supported by exact Nightly capability':profile.known?'Dummy unsupported on this exact target':'Dummy capability unresolved',semantics=propertyKind.value==='ProjClsnOverlap'?'Projectile-list index is independent of the selected AIR box; target is Clsn1, Clsn2, or Size; no result is simulated.':'Owner is a whole runtime group; the selected AIR index is context only; no result is simulated.';propertyRuntimeEvidenceStatus.textContent=!projection.available?projection.reason:dummy+' · '+semantics+' · '+shown.length+' shown'+(localOmitted?' · '+localOmitted+' hidden by this 64-card view':'')+(inventoryOmitted?' · '+inventoryOmitted+' omitted by the authoritative bounded index':'');if(!projection.available)return;for(const row of shown){const item=row.item,card=document.createElement('div');card.className='reference '+(item.relation==='same-state'?'exact':'unresolved');const badge=document.createElement('span');badge.className='badge';badge.textContent=item.relation.toUpperCase();const title=document.createElement('b');title.textContent=item.label;const where=document.createElement('div');where.className='muted';where.textContent=(row.selected?'Selected Action candidate · ':'')+item.file+':'+(item.line+1)+' · '+item.compatibility;const fields=document.createElement('div');fields.className='muted';fields.textContent=(item.fields||[]).map(field=>field.key+': '+field.expression+' ['+field.compatibility+']').join(' · ');const effective=document.createElement('div');effective.className='muted';effective.textContent=item.effectiveExplanation||'';const reason=document.createElement('div');reason.className='muted';reason.textContent=item.reason||'';card.append(badge,title,where,fields,effective,reason);if(item.route){const open=document.createElement('button');open.textContent='Open exact source';open.onclick=()=>{open.disabled=true;vscode.postMessage({type:'openReference',route:item.route})};card.append(open)}propertyRuntimeEvidenceRows.append(card)}}
  function requestProperty(){destinationRequest+=1;applyRequest+=1;destinationReview=null;clearDestinationApply();vscode.postMessage({type:'revokeCollisionDestinationApply'});publishBrowserState();persist();if(primaryView!=='collisions'||collisionMode!=='properties'||!selected||propertyFamily.value==='source'||!collisionInspection)return;propertyProjection=null;renderProperties();propertyStatus.textContent='Building bounded read-only recipe…';propertyRequest+=1;vscode.postMessage({type:'draftCollisionProperty',request:propertyRequest,action:selected.number,elementIndex:collisionElement,groupKey:collisionGroup,index:collisionSlot,draft:propertyDraft()})}
  function requestDestination(destinationId=''){const existing=propertyFamily.value==='source';if(existing&&!existingItem)return;if(!existing&&(!propertyProjection||propertyProjection.status!=='ready'||!['eligibility','contact'].includes(propertyProjection.recipe?.family)))return;const draft=existing?existingRecipeDraft():propertyDraft();applyRequest+=1;clearDestinationApply();destinationRequest+=1;destinationReview=null;renderDestinationReview();vscode.postMessage(existing?{type:'reviewCollisionDestination',request:destinationRequest,reviewKind:'existing-field',occurrenceId:existingItem.id,fieldId:destinationId,editAction:destinationId?propertyEditAction.value:undefined,action:selected.number,elementIndex:collisionElement,groupKey:collisionGroup,index:collisionSlot,draft}:{type:'reviewCollisionDestination',request:destinationRequest,reviewKind:'insert',destinationId,action:selected.number,elementIndex:collisionElement,groupKey:collisionGroup,index:collisionSlot,draft})}
  function renderDestinationReview(){const existing=propertyFamily.value==='source',eligible=existing?Boolean(existingItem):propertyProjection?.status==='ready'&&['eligibility','contact'].includes(propertyProjection.recipe?.family);propertyDestinationReview.classList.toggle('hidden',!eligible);propertyEditActionLabel.classList.toggle('hidden',!existing);propertyExistingValueLabel.classList.toggle('hidden',!existing);propertyReviewField.classList.toggle('hidden',!existing);if(propertyDestinationLabel.firstChild)propertyDestinationLabel.firstChild.nodeValue=existing?'Reviewed field ':'Exact ZSS destination ';clearDestinationApply();if(!eligible){propertyDestination.textContent='';propertyDestinationStatus.textContent='';propertyDestinationDiff.textContent='';return}const candidates=existing?(destinationReview?.fields||[]):(destinationReview?.candidates||[]),prior=existing?(propertyDestination.value||destinationReview?.selectedFieldId||''):(destinationReview?.selectedId||propertyDestination.value);propertyDestination.textContent='';const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent=existing?'Choose field':'Choose destination';propertyDestination.append(placeholder);for(const item of candidates){const option=document.createElement('option');option.value=item.id;option.textContent=existing?(item.key+' · '+item.expression+' · line '+item.line):item.label;propertyDestination.append(option)}propertyDestination.value=candidates.some(item=>item.id===prior)?prior:'';const candidateIndex=candidates.findIndex(item=>item.id===propertyDestination.value),position=candidateIndex<0?0:candidateIndex+1,selectedField=candidateIndex>=0?candidates[candidateIndex]:null;propertyDestinationSlider.max=String(candidates.length);propertyDestinationSlider.value=String(position);propertyDestinationSlider.disabled=!candidates.length;propertyDestinationPrevious.disabled=!candidates.length||position<=0;propertyDestinationNext.disabled=!candidates.length||position>=candidates.length;if(existing&&selectedField){propertyEditAction.querySelector('[value="replace"]').disabled=!selectedField.canReplace;propertyEditAction.querySelector('[value="remove"]').disabled=!selectedField.canRemove;if(propertyEditAction.value==='replace'&&!selectedField.canReplace)propertyEditAction.value='remove';if(propertyEditAction.value==='remove'&&!selectedField.canRemove)propertyEditAction.value='replace';propertyExistingValue.disabled=propertyEditAction.value==='remove';if(propertyDestination.dataset.fieldId!==selectedField.id){propertyDestination.dataset.fieldId=selectedField.id;existingValue=selectedField.expression;propertyExistingValue.value=existingValue}}const plan=destinationReview?.plan,authority=destinationReview?.applyAuthority,token=typeof authority?.token==='string'&&/^[a-f0-9]{48}$/.test(authority.token)&&plan?.status==='ready'?authority.token:'';if(token){propertyDestinationApply.dataset.token=token;propertyDestinationApply.disabled=false;propertyDestinationApply.classList.remove('hidden');propertyDestinationApply.textContent=authority.label||'Apply reviewed diff…'}if(existing){const unsupported=Number(destinationReview?.unsupportedFields||0),capped=Number(destinationReview?.cappedFields||0);propertyDestinationStatus.textContent=destinationReview?[(destinationReview.warning||''),(plan?plan.status+' · '+(plan.limitations||[]).join(' · '):destinationReview.reason||'Choose a reviewed field.'),unsupported?unsupported+' unsupported fields omitted':'',capped?capped+' supported fields beyond the '+32+'-field view cap':''].filter(Boolean).join(' · '):'Loading exact existing-field evidence…'}else{const omitted=Number(destinationReview?.omitted||0),stats=destinationReview?.stats||{},exclusions=['CNS sources '+Number(stats.cnsSourcesExcluded||0),'dynamic StateDefs '+Number(stats.dynamicStatesExcluded||0),'duplicate StateDef numbers '+Number(stats.duplicateStateNumbers||0)+' ('+Number(stats.ambiguousStateDeclarations||0)+' declarations)','other controller kinds '+Number(stats.otherControllerKindsExcluded||0),'inexact controllers '+Number(stats.inexactControllersExcluded||0),'redirected controllers '+Number(stats.redirectedControllersExcluded||0),'unbound matching controllers '+Number(stats.matchingControllersOutsideStaticStates||0),omitted+' exact destinations beyond view'].join(' · ');propertyDestinationStatus.textContent=!propertyDestinationReview.open?'Open reviewed collision edit to scan assigned sources.':destinationReview?((plan?(plan.status+' · '+(plan.limitations||[]).join(' · ')):(destinationReview.reason||'Choose an exact destination.'))+' · excluded/ambiguous: '+exclusions):'Loading exact destination inventory…'}propertyDestinationDiff.textContent=plan?.preview?.diff||''}
  function setDestinationPosition(candidatePosition){const existing=propertyFamily.value==='source',candidates=existing?(destinationReview?.fields||[]):(destinationReview?.candidates||[]),position=Math.max(0,Math.min(candidates.length,Number(candidatePosition)||0)),item=position>0?candidates[position-1]:null;propertyDestinationSlider.value=String(position);propertyDestination.value=item?.id||'';if(existing){destinationRequest+=1;applyRequest+=1;clearDestinationApply();vscode.postMessage({type:'revokeCollisionDestinationApply'});propertyDestinationDiff.textContent='';if(item){propertyDestination.dataset.fieldId=item.id;existingValue=item.expression;propertyExistingValue.value=existingValue;propertyEditAction.value=item.canReplace?'replace':'remove';propertyExistingValue.disabled=propertyEditAction.value==='remove'}renderDestinationReview()}else requestDestination(item?.id||'')}
  function renderPropertySources(){propertySources.textContent='';const projection=model.references?.collisions||{available:false,reason:'Collision references are unavailable.',items:[]};if(!projection.available){propertySources.textContent=projection.reason;return}const rows=(projection.items||[]).map((item,order)=>({item,order,selected:item.relatedActions?.includes(selected?.number)})).sort((a,b)=>Number(b.selected)-Number(a.selected)||a.order-b.order),limit=64,shown=rows.slice(0,limit),localOmitted=Math.max(0,rows.length-limit),inventoryOmitted=Object.values(projection.perActionOmitted||{}).reduce((sum,value)=>sum+(Number(value)||0),0),selectedOmitted=Number(projection.perActionOmitted?.[String(selected?.number)]||0);const heading=document.createElement('div');heading.className='muted';heading.textContent='Exact saved-source evidence · '+shown.length+' shown'+(localOmitted?' · '+localOmitted+' hidden by this 64-card view':'')+(inventoryOmitted?' · '+inventoryOmitted+' omitted by the bounded source index'+(selectedOmitted?' ('+selectedOmitted+' for selected Action)':''):'')+' · selection is context only and does not prove per-index ownership.';propertySources.append(heading);for(const row of shown){const item=row.item,card=document.createElement('div');card.className='reference '+(item.relation==='same-state'?'exact':'unresolved');const badge=document.createElement('span');badge.className='badge';badge.textContent=item.relation.toUpperCase();const title=document.createElement('b');title.textContent=item.label;const where=document.createElement('div');where.className='muted';where.textContent=(row.selected?'Selected Action candidate · ':'')+item.category+' · '+item.file+':'+(item.line+1)+' · '+item.compatibility;const details=document.createElement('div');details.className='muted';details.textContent=(item.fields||[]).map(field=>field.key+': '+field.expression+' ['+field.compatibility+']').join(' · ');const reason=document.createElement('div');reason.className='muted';reason.textContent=item.reason||'';card.append(badge,title,where,details,reason);const supportedKind=['HitBy','NotHitBy','HitDef','ModifyHitDef','Projectile','ModifyProjectile','ReversalDef','ModifyReversalDef'].includes(item.controller),editable=row.selected&&['same-state','conditional/dynamic'].includes(item.relation)&&supportedKind&&item.category==='contact-consumer'||row.selected&&['same-state','conditional/dynamic'].includes(item.relation)&&supportedKind&&item.category==='eligibility-filtering'&&item.compatibility==='nightly-indexed';if(editable){const edit=document.createElement('button');edit.textContent='Edit reviewed fields…';edit.onclick=()=>{existingItem=item;destinationReview=null;propertyDestination.value='';propertyDestination.dataset.fieldId='';propertyDestinationReview.open=true;renderDestinationReview();requestDestination('')};card.append(edit)}if(item.controllerPolicy?.reversal){const warning=document.createElement('div');warning.className='muted';warning.textContent='ReversalDef tests the whole Clsn1 group; one AIR box is context only.';card.append(warning)}if(item.route){const open=document.createElement('button');open.textContent='Open exact source';open.onclick=()=>{open.disabled=true;vscode.postMessage({type:'openReference',route:item.route})};card.append(open)}propertySources.append(card)}}
  function renderCharacterCollisionContext(){const projection=model.characterCollisionContext||{available:false,reason:'Character collision context is unavailable.',cards:[],omissions:{}};characterCollisionContextRows.textContent='';const modelOmitted=(Number(projection.omissions?.constants)||0)+(Number(projection.omissions?.def)||0),localOmitted=Number(projection.localOmitted)||0;characterCollisionContextStatus.textContent=projection.available?(projection.status+' · '+projection.cards.length+' shown'+(localOmitted?' · '+localOmitted+' hidden by the 32-card view':'')+(modelOmitted?' · '+modelOmitted+' source occurrence(s) omitted by the evidence cap':'')+(projection.reason?' · '+projection.reason:'')):(projection.reason||'Character collision context is unavailable.');if(!projection.available)return;const appendRoute=(parent,occurrence,label)=>{if(!occurrence?.route)return;const button=document.createElement('button');button.textContent=label;button.onclick=()=>{button.disabled=true;vscode.postMessage({type:'openCharacterContextReference',route:occurrence.route})};parent.append(button)};if(projection.constantsBinding){const binding=document.createElement('div');binding.className='reference '+(projection.constantsBinding.status==='exact'?'exact':'unresolved');const title=document.createElement('b');title.textContent='Assigned constants source';const detail=document.createElement('div');detail.className='muted';detail.textContent=projection.constantsBinding.status+' · '+(projection.constantsBinding.assignedLiteral||projection.constantsBinding.reason||'No exact [Files] cns assignment');binding.append(title,detail);appendRoute(binding,projection.constantsBinding.occurrence,'Open DEF assignment');characterCollisionContextRows.append(binding)}for(const item of projection.cards||[]){const card=document.createElement('div');card.className='reference '+(item.status.startsWith('exact')?'exact':'unresolved');const badge=document.createElement('span');badge.className='badge';badge.textContent=item.status.toUpperCase();const title=document.createElement('b');title.textContent=item.label;const value=document.createElement('div');value.textContent=Array.isArray(item.values)?item.values.join(', '):'No exact authored value';const meaning=document.createElement('div');meaning.className='muted';meaning.textContent=item.meaning+' '+item.compatibility;const reason=document.createElement('div');reason.className='muted';reason.textContent=item.reason||'';card.append(badge,title,value,meaning,reason);for(const occurrence of item.occurrences||[])appendRoute(card,occurrence,'Open exact '+occurrence.key);for(const contributor of item.legacyContributors||[])appendRoute(card,contributor.occurrence,'Open '+contributor.key);characterCollisionContextRows.append(card)}}
  function renderProperties(){renderCharacterCollisionContext();setPropertyChoices();const selection=propertyProjection?.selection,group=collisionGroup==='clsn2'?'Clsn2':'Clsn1',provenance=collisionInspection?.groups?.[collisionGroup]?.provenance;if(propertyFamily.value==='source'){propertyStatus.textContent='Action '+(selected?.number??'?')+' · element '+(collisionElement+1)+' · '+group+'['+collisionSlot+'] · '+(provenance?.via||'unresolved')+' provenance';propertyPreview.textContent='';renderDestinationReview();renderPropertySources();return}if(propertyFamily.value==='queries')renderRuntimeQueryEvidence();if(!propertyProjection){propertyStatus.textContent=collisionInspection?'Choose a reviewed recipe.':'Load exact collision evidence first.';propertyPreview.textContent='';renderDestinationReview();return}propertyStatus.textContent=group+'['+collisionSlot+'] · '+(selection?.allocation||'unresolved')+' · '+(propertyProjection.status==='ready'?'read-only unbound draft':propertyProjection.recipe?.reason||'unresolved');const preview=propertyProjection.recipe?.preview;propertyPreview.textContent=preview?.available?[preview.label,preview.code,...(preview.notes||[])].join('\\n'):(propertyProjection.recipe?.reason||'No reviewed preview is available.');renderDestinationReview();setPropertyChoices();if(propertyFamily.value==='queries')renderRuntimeQueryEvidence()}
  const renderPropertiesBase=renderProperties;renderProperties=()=>{renderPropertiesBase();renderQueryCondition()};
  function drawPolygon(context,points,stroke,width=2,dash=[]){if(!points?.length)return;context.beginPath();points.forEach((point,index)=>{const x=transformViewport.origin[0]+point[0]*transformViewport.zoom,y=transformViewport.origin[1]+point[1]*transformViewport.zoom;if(index)context.lineTo(x,y);else context.moveTo(x,y)});context.closePath();context.strokeStyle=stroke;context.lineWidth=width;context.setLineDash(dash);context.stroke();context.setLineDash([])}
  function renderTransform(){const result=transformProjection,context=transformCanvas.getContext('2d'),ratio=devicePixelRatio||1,rect=transformCanvas.getBoundingClientRect(),width=Math.max(260,Math.round(rect.width)),height=Math.max(240,Math.round(rect.height));transformCanvas.width=Math.round(width*ratio);transformCanvas.height=Math.round(height*ratio);context.setTransform(ratio,0,0,ratio,0,0);context.clearRect(0,0,width,height);if(!result||result.status!=='ready'){transformStatus.textContent=result?.reason||transformAvailability.reason||'Transform preview is unavailable.';transformReadout.textContent='';transformViewport=null;return}const preview=result.preview,selectedBox=preview.boxes.find(box=>box.group===result.selection.group&&box.index===result.selection.index),original=selectedBox?[ [selectedBox.runtimeRect[0],selectedBox.runtimeRect[1]],[selectedBox.runtimeRect[2],selectedBox.runtimeRect[1]],[selectedBox.runtimeRect[2],selectedBox.runtimeRect[3]],[selectedBox.runtimeRect[0],selectedBox.runtimeRect[3]] ]:[],transformed=selectedBox?.transformedPolygon||[],aabb=selectedBox?.aabb||[],pivot=result.controls.pivot||[0,0],points=[...original,...transformed,pivot,[0,0]];if(aabb.length===4)points.push([aabb[0],aabb[1]],[aabb[2],aabb[3]]);const xs=points.map(point=>point[0]),ys=points.map(point=>point[1]),spanX=Math.max(40,Math.max(...xs)-Math.min(...xs)),spanY=Math.max(40,Math.max(...ys)-Math.min(...ys)),zoom=Math.max(.05,Math.min((width-50)/spanX,(height-50)/spanY)),centerX=(Math.min(...xs)+Math.max(...xs))/2,centerY=(Math.min(...ys)+Math.max(...ys))/2;transformViewport={origin:[width/2-centerX*zoom,height/2-centerY*zoom],zoom};const colors=getComputedStyle(document.documentElement);context.strokeStyle=colors.getPropertyValue('--vscode-descriptionForeground')||'#888';context.lineWidth=1;context.beginPath();context.moveTo(0,transformViewport.origin[1]);context.lineTo(width,transformViewport.origin[1]);context.moveTo(transformViewport.origin[0],0);context.lineTo(transformViewport.origin[0],height);context.stroke();drawPolygon(context,original,colors.getPropertyValue('--vscode-charts-blue')||'#48a9e6',2,[5,4]);drawPolygon(context,transformed,colors.getPropertyValue('--vscode-testing-iconPassed')||'#4ec96b',3);if(aabb.length===4)drawPolygon(context,[[aabb[0],aabb[1]],[aabb[2],aabb[1]],[aabb[2],aabb[3]],[aabb[0],aabb[3]]],colors.getPropertyValue('--vscode-charts-purple')||'#b07adf',1,[3,3]);const px=transformViewport.origin[0]+pivot[0]*zoom,py=transformViewport.origin[1]+pivot[1]*zoom;context.fillStyle=colors.getPropertyValue('--vscode-editorWarning-foreground')||'#e5bd4d';context.beginPath();context.arc(px,py,5,0,Math.PI*2);context.fill();transformStatus.textContent=result.authority.label+' · '+result.authority.coordinateSpace;transformReadout.textContent=result.selection.group+'['+result.selection.index+'] · '+(result.selection.filled?'filled':'allocated, unfilled')+'\\nScale '+result.controls.scale.join(', ')+' · angle '+result.controls.angle+'°\\nPivot '+result.controls.pivot.join(', ')+' ('+result.controls.pivotPreset+')\\nAABB '+(aabb.join(', ')||'N/A')+'\\n'+(result.limitations||[]).join('\\n')+'\\n'+(preview.warnings||[]).join('\\n')}
  const renderTransformBase=renderTransform;renderTransform=()=>{const override=runtimeOverrideGeometry();if(override){const context=transformCanvas.getContext('2d'),ratio=devicePixelRatio||1,bounds=transformCanvas.getBoundingClientRect(),width=Math.max(260,Math.round(bounds.width)),height=Math.max(240,Math.round(bounds.height));transformCanvas.width=Math.round(width*ratio);transformCanvas.height=Math.round(height*ratio);context.setTransform(ratio,0,0,ratio,0,0);context.clearRect(0,0,width,height);const colors=getComputedStyle(document.documentElement),rect=override.rect,points=override.status==='ready'&&override.group!==0?[[rect[0],rect[1]],[rect[2],rect[1]],[rect[2],rect[3]],[rect[0],rect[3]],[0,0]]:[[0,0]],xs=points.map(point=>point[0]),ys=points.map(point=>point[1]),spanX=Math.max(40,Math.max(...xs)-Math.min(...xs)),spanY=Math.max(40,Math.max(...ys)-Math.min(...ys)),zoom=Math.max(.05,Math.min((width-50)/spanX,(height-50)/spanY)),centerX=(Math.min(...xs)+Math.max(...xs))/2,centerY=(Math.min(...ys)+Math.max(...ys))/2;transformViewport={origin:[width/2-centerX*zoom,height/2-centerY*zoom],zoom};context.strokeStyle=colors.getPropertyValue('--vscode-descriptionForeground')||'#888';context.lineWidth=1;context.beginPath();context.moveTo(0,transformViewport.origin[1]);context.lineTo(width,transformViewport.origin[1]);context.moveTo(transformViewport.origin[0],0);context.lineTo(transformViewport.origin[0],height);context.stroke();if(override.status==='ready'&&override.group!==0)drawPolygon(context,points.slice(0,4),colors.getPropertyValue('--vscode-charts-blue')||'#48a9e6',3);const groups={[-1]:'All',[0]:'None',[1]:'Clsn1',[2]:'Clsn2',[3]:'Size',[4]:'Dummy'},newline=String.fromCharCode(10);transformStatus.textContent=override.status==='ready'?'Known-input OverrideClsn source draft · AIR axis · not live runtime.':'OverrideClsn preview values are invalid.';transformReadout.textContent=override.status==='ready'?'OverrideClsn · '+(groups[override.group]||'Unknown')+' · index '+override.index+newline+(override.group===0?'None clears the selected runtime collision group.':'Normalized replacement rect '+override.rect.join(', '))+newline+'The selected AIR box is editing context; this source draft is not current engine state.':'Enter finite rectangle values and integer group/index values.';return}renderTransformBase();if(!transformProjection||transformProjection.status!=='ready')return;const context=transformProjection.preview?.context,source=transformScaleSource,newline=String.fromCharCode(10),scale=context?.collisionScale;if(context?.exact&&Array.isArray(scale)){const provenance=source?(source.name||'constants source')+' · '+source.provenance+(source.version===null?'':' · version '+source.version):'exact source unavailable';transformReadout.textContent+=newline+'Character collision scale '+scale.join(', ')+' · '+provenance}else transformReadout.textContent+=newline+'Character collision scale unavailable · AIR-local / unscaled assumption'};
  function collisionText(root,text,className=''){root.textContent='';const value=document.createElement('div');if(className)value.className=className;value.textContent=text;root.append(value)}
  function sourceButton(root,route,label){if(!route)return;const button=document.createElement('button');button.textContent=label;button.onclick=()=>{button.disabled=true;vscode.postMessage({type:'openCollisionSource',route:route.route})};root.append(button)}
  function renderEditImpact(){collisionEditImpactBody.textContent='';const impact=collisionEditImpact;if(!impact||impact.status==='unavailable'){collisionEditImpactBody.textContent=impact?.reason||'Load exact selected-slot ownership evidence.';return}const labels={'default-owner':'Default owner','inherited-default':'Inherited default','frame-specific':'Frame-specific','new-frame-block':'No local block'},line=document.createElement('div');line.textContent=(labels[impact.status]||impact.status)+' · selected '+(impact.selection?.group||collisionGroup)+'['+(impact.selection?.slot??collisionSlot)+'] · source '+(impact.ownership?.ownerLine?'line '+impact.ownership.ownerLine:'no shared owner');collisionEditImpactBody.append(line);const effect=document.createElement('div'),affected=impact.ownership?.affected;effect.textContent=impact.status==='default-owner'?'Editing this exact default can affect '+affected.count+' tied frame(s): '+affected.ownerCount+' owner and '+affected.inheritorCount+' inheritor(s)'+(affected.omitted?' · '+affected.omitted+' omitted':''):impact.materializationOnEdit?'A first local edit will materialize all '+impact.materializesCount+' effective boxes; the shared default stays unchanged.':impact.status==='frame-specific'?'This frame already owns its local block.': 'A first edit will create a local frame block.';collisionEditImpactBody.append(effect);const preview=document.createElement('div');preview.textContent='Read-only impact preview · '+impact.effectiveBefore.length+' effective box(es) · no AIR text changed';collisionEditImpactBody.append(preview)}
  function renderCollisions(){
    transformModeButton.classList.toggle('hidden',!transformAvailability.available);if(!transformAvailability.resolved){collisionInspectParts.forEach(node=>node?.classList.remove('hidden'));collisionTransform.classList.add('hidden');collisionModeTabs.querySelectorAll('[data-collision-mode]').forEach(button=>button.classList.toggle('active',button.dataset.collisionMode==='inspect'))}else{if(!transformAvailability.available&&collisionMode==='transform')collisionMode='inspect';setCollisionMode(collisionMode)}
    const frames=selected?.frames||[],max=Math.max(0,frames.length-1);collisionElement=Math.max(0,Math.min(max,collisionElement));collisionElementInput.max=String(max);collisionElementInput.value=String(collisionElement);collisionElementInput.disabled=!frames.length;collisionPrevElementButton.disabled=!frames.length||collisionElement<=0;collisionNextElementButton.disabled=!frames.length||collisionElement>=max;collisionGroupInput.value=collisionGroup;
    const inspection=collisionInspection,group=inspection?.groups?.[collisionGroup],assignments=group?.authored?.assignments||[],projection=group?.projection,candidates=projection?.candidates||[],slotCount=Math.max(0,...candidates.map(candidate=>candidate.slots.length));
    collisionRecord=Math.max(0,Math.min(Math.max(0,assignments.length-1),collisionRecord));collisionRecordInput.max=String(Math.max(0,assignments.length-1));collisionRecordInput.value=String(collisionRecord);collisionRecordInput.disabled=!assignments.length;collisionPrevRecordButton.disabled=!assignments.length||collisionRecord<=0;collisionNextRecordButton.disabled=!assignments.length||collisionRecord>=assignments.length-1;
    collisionSlot=Math.max(0,Math.min(Math.max(0,slotCount-1),collisionSlot));collisionSlotInput.max=String(Math.max(0,slotCount-1));collisionSlotInput.value=String(collisionSlot);collisionSlotInput.disabled=!slotCount;collisionPrevSlotButton.disabled=!slotCount||collisionSlot<=0;collisionNextSlotButton.disabled=!slotCount||collisionSlot>=slotCount-1;
    if(!inspection){collisionText(collisionAuthoredNode,'Choose an Action element to inspect its exact AIR evidence.','muted');collisionText(collisionParsedNode,'No target projection loaded.','muted');collisionEditImpactBody.textContent='Load exact selected-slot ownership evidence.';collisionText(collisionRuntimeNode,'No runtime-plan summary loaded.','muted');persist();return}
    collisionSummaryNode.textContent='Action '+inspection.selection.requestedAction+' · element '+inspection.selection.elementNumber+' · '+(group?.group||collisionGroup)+' · '+(inspection.target?.allocation?.reason||inspection.reason||'Exact inspection');collisionAuthoredNode.textContent='';
    if(!group?.authored?.available){collisionText(collisionAuthoredNode,group?.authored?.reason||'No authored collision block supplies this element.','muted')}else{const header=document.createElement('div');header.textContent=group.authored.block.token+': '+group.authored.block.declaredText+' · '+group.ownership;collisionAuthoredNode.append(header);sourceButton(collisionAuthoredNode,collisionRoutes.find(item=>item.kind==='block'&&item.group===group.group),'Open block header');if(assignments.length){const record=assignments[collisionRecord],line=document.createElement('div');line.textContent='Record '+(collisionRecord+1)+' · '+record.rawPrefix+' = '+record.rawCoordinateText;collisionAuthoredNode.append(line);sourceButton(collisionAuthoredNode,collisionRoutes.find(item=>item.kind==='assignment'&&item.group===group.group&&item.recordIndex===collisionRecord),'Open exact record')}else{const empty=document.createElement('div');empty.className='muted';empty.textContent='No authored assignments in this block.';collisionAuthoredNode.append(empty)}for(const diagnostic of group.authored.diagnostics||[]){const row=document.createElement('div');row.className='muted';row.textContent=diagnostic.kind+': '+diagnostic.message;collisionAuthoredNode.append(row)}}
    collisionParsedNode.textContent='';if(!projection||projection.status==='unavailable'){collisionText(collisionParsedNode,projection?.reason||'Parsed-slot authority is unavailable.','muted')}else{const status=document.createElement('div');status.textContent=(projection.profile||'target unresolved')+' · '+projection.status+' · slot '+(collisionSlot+1)+' of '+slotCount;collisionParsedNode.append(status);for(const candidate of candidates){const slot=candidate.slots[collisionSlot],row=document.createElement('div');row.className='muted';if(!slot)row.textContent=(candidate.authoritative?'Authoritative ':'Candidate ')+candidate.profile+' · slot '+collisionSlot+' is not allocated';else row.textContent=(candidate.authoritative?'Authoritative ':'Candidate ')+candidate.profile+' · slot '+slot.slot+' · '+(slot.filled?'filled':'allocated, unfilled')+' · rect '+(slot.normalizedRect?.join(', ')||'N/A')+' · source '+(slot.sourceLine===null?'none':'line '+slot.sourceLine)+' · label '+(slot.authoredLabel===null?'none':slot.authoredLabel)+' · '+slot.allocation;collisionParsedNode.append(row)}}
    renderEditImpact();const runtime=inspection.runtimeAdditions||group?.runtimeAdditions;collisionRuntimeNode.textContent='';if(runtime){const status=document.createElement('div');status.textContent=runtime.label;const counts=document.createElement('div');counts.className='muted';counts.textContent='Saved '+runtime.counts.saved+' · recovery '+runtime.counts.recovery+' · OverrideClsn '+runtime.counts.override+' · TransformClsn '+runtime.counts.transform+' · omitted '+runtime.omitted.total;collisionRuntimeNode.append(status,counts)}else collisionText(collisionRuntimeNode,'Runtime additions are not applied in this view.','muted');persist()
  }
  function syncPrimarySection(){
    if(renderedPrimaryView===primaryView)return;
    cancelReturnedCardRecovery();
    const previous=renderedPrimaryView;
    renderedPrimaryView=primaryView;
    publishBrowserState();
    if(previous==='collisions'||previous==='references'){
      collisionRequest+=1;collisionInspection=null;collisionEditImpact=null;
      collisionRoutes=[];hitRegionSelection=null;
    }
    if(previous==='collisions'){
      transformRequest+=1;pivotRequest+=1;transformProjection=null;transformScaleSource=null;transformViewport=null;
      invalidateRuntimeControllerChoice();runtimeControllerResponse=null;runtimeApplyRequest=0;
      revokeProperty();existingItem=null;invalidateQueryCondition(true);
      assistanceRequest+=1;assistanceProjection=null;assistLockedBoxes.clear();revokeAssistanceAcceptanceReview(true);
    }
  }
  function renderPrimary(){syncPrimarySection();const references=primaryView==='references',collisions=primaryView==='collisions',actions=primaryView==='actions';document.getElementById('actionsPanel')?.classList.toggle('hidden',!actions);document.getElementById('actionControls').classList.toggle('hidden',!actions);list.classList.toggle('hidden',!actions);document.getElementById('collisions').classList.toggle('hidden',!collisions);document.getElementById('references').classList.toggle('hidden',!references);document.querySelectorAll('[data-primary]').forEach(button=>button.classList.toggle('active',button.dataset.primary===primaryView));if(references)renderReferences();else if(collisions){renderCollisions();requestCollisions()}else render();persist()}
  filter.value=sameAir?(saved.filter||''):'';sort.value=sortMode;referenceScope.value=forceInitialView&&model.initialOccurrence?model.initialReferenceScope:(sameAir?saved.referenceScope||model.initialReferenceScope:model.initialReferenceScope);document.getElementById('referenceFilter').value=sameAir?(saved.referenceFilter||''):'';for(const control of [referenceStatus,collisionCategory,collisionRelation]){const value=sameAir?saved[control.id]:null;if([...control.options].some(option=>option.value===value))control.value=value}filter.oninput=render;sort.onchange=()=>{sortMode=sort.value;render()};document.querySelectorAll('[data-mode]').forEach(button=>button.onclick=()=>changeActionView(button.dataset.mode));document.querySelectorAll('[data-primary]').forEach(button=>button.onclick=()=>{primaryView=button.dataset.primary;renderPrimary()});document.querySelectorAll('[data-reference-view]').forEach(button=>button.onclick=()=>{referenceView=button.dataset.referenceView;renderReferences();persist()});for(const id of ['referenceScope','referenceStatus','collisionCategory','collisionRelation'])document.getElementById(id).onchange=()=>{renderReferences();persist()};document.getElementById('referenceFilter').oninput=renderReferences;collisionElementInput.oninput=()=>{const preview=Math.max(0,Math.min(Math.max(0,(selected?.frames.length||1)-1),Number(collisionElementInput.value)||0));collisionSummaryNode.textContent='Frame '+(preview+1)+' / '+(selected?.frames.length||0)+' · release to inspect';};collisionElementInput.onchange=()=>{collisionElement=Number(collisionElementInput.value);collisionRecord=0;collisionSlot=0;requestCollisions()};collisionGroupInput.onchange=()=>{collisionGroup=collisionGroupInput.value;collisionRecord=0;collisionSlot=0;revokeProperty();requestCollisions()};collisionRecordInput.oninput=()=>{collisionRecord=Number(collisionRecordInput.value);publishBrowserState();renderCollisions()};collisionSlotInput.oninput=()=>{collisionSlot=Number(collisionSlotInput.value);revokeProperty();requestCollisions()};collisionPrevElementButton.onclick=()=>{collisionElement=Math.max(0,collisionElement-1);collisionRecord=0;collisionSlot=0;requestCollisions()};collisionNextElementButton.onclick=()=>{collisionElement=Math.min(Math.max(0,(selected?.frames.length||1)-1),collisionElement+1);collisionRecord=0;collisionSlot=0;requestCollisions()};collisionPrevRecordButton.onclick=()=>{collisionRecord=Math.max(0,collisionRecord-1);publishBrowserState();renderCollisions()};collisionNextRecordButton.onclick=()=>{const count=collisionInspection?.groups?.[collisionGroup]?.authored?.assignments?.length||0;collisionRecord=Math.min(Math.max(0,count-1),collisionRecord+1);publishBrowserState();renderCollisions()};collisionPrevSlotButton.onclick=()=>{collisionSlot=Math.max(0,collisionSlot-1);revokeProperty();requestCollisions()};collisionNextSlotButton.onclick=()=>{const candidates=collisionInspection?.groups?.[collisionGroup]?.projection?.candidates||[],count=Math.max(0,...candidates.map(candidate=>candidate.slots.length));collisionSlot=Math.min(Math.max(0,count-1),collisionSlot+1);revokeProperty();requestCollisions()};document.getElementById('showMarked').onclick=()=>{if(mutationBusy)return;showOnlyMarked=!showOnlyMarked;render()};
  document.getElementById('clearHidden').onclick=()=>{if(mutationBusy)return;const shown=new Set(visible().map(item=>item.number));for(const number of marked)if(!shown.has(number))marked.delete(number);if(!marked.has(anchor))anchor=null;publishSelection(true);render()};
  document.getElementById('invertVisible').onclick=()=>{if(mutationBusy)return;for(const item of visible()){if(marked.has(item.number))marked.delete(item.number);else marked.add(item.number)}if(!marked.has(anchor))anchor=null;publishSelection(true);render()};
  markVisible.onclick=()=>{for(const action of visible())marked.add(action.number);publishSelection(true);render()};clearMarks.onclick=()=>{marked.clear();anchor=null;publishSelection(true);render()};function mutate(command){if(mutationBusy)return;mutationBusy=true;updateControls();const shown=visible();vscode.postMessage({type:'mutation',command,sourceAction:selected?.number,actions:[...marked],chooseScope:command==='deleteActions',markedActions:[...marked],visibleActions:shown.map(item=>item.number),currentAction:selected?.number,group:selected?.category,sourceFingerprint:model.sourceFingerprint})}newAction.onclick=()=>mutate('createAction');duplicateAction.onclick=()=>mutate('duplicateAction');deleteActions.onclick=()=>mutate('deleteActions');
  windowMode.onclick=()=>{
    const active=document.activeElement,cardFocus=active===windowMode?lastBrowserCardFocus:browserCardFocus(active);
    floating=!floating;windowLabel();renderPrimary();vscode.postMessage({type:floating?'floatWindow':'returnToMain',cardFocus});
  };
  original.onclick=()=>{if(organizerOpen&&primaryView==='actions')document.getElementById('browserOwnerStatus').textContent='';vscode.postMessage({type:'original',action:selected?.number,frameIndex:selected?.frames.length?Math.max(0,Math.min(selected.frames.length-1,collisionElement)):undefined})};const browserOwner=document.getElementById('browserOwner'),browserOwnerStatus=document.getElementById('browserOwnerStatus');if(model.uiOwnerLabel){browserOwner.textContent='Screenpack or lifebar DEF: '+model.uiOwnerLabel;browserOwner.title='Focus the AIR Viewer for this exact Screenpack or lifebar DEF';browserOwner.setAttribute('aria-label',browserOwner.textContent)}else if(model.ownerLabel)browserOwner.textContent='Character DEF: '+model.ownerLabel;browserOwner.onclick=()=>{browserOwnerStatus.textContent='';vscode.postMessage({type:'chooseBrowserOwner'})};addEventListener('message',event=>{if(event.data?.type==='browserOwnerStatus')browserOwnerStatus.textContent=event.data.text||''});source.onclick=()=>{publishBrowserState();persist();vscode.postMessage({type:'source',line:selected?.line||1})};closeBrowser.onclick=()=>{publishBrowserState();persist();vscode.postMessage({type:'closeBrowser'})};
  addEventListener('message',event=>{const message=event.data||{};if(message.type==='selectAction'){const next=Number.isInteger(message.action)?model.actions.find(a=>a.number===message.action):null;if(next&&next!==selected){selected=next;collisionElement=0;collisionRecord=0;collisionSlot=0;revokeProperty()}if(Number.isSafeInteger(message.elementIndex)&&message.elementIndex>=0){collisionElement=message.elementIndex;collisionRecord=0;collisionSlot=0;revokeProperty()}if(browserViews.includes(message.primaryView)&&message.primaryView!=='inspector')primaryView=message.primaryView;if(message.referenceView==='animations'||message.referenceView==='collision')referenceView=message.referenceView;if(typeof message.occurrenceId==='string')focusedOccurrence=message.occurrenceId;if(message.referenceScope==='all'||message.referenceScope==='selected')referenceScope.value=message.referenceScope;if(Array.isArray(message.marked))marked=new Set(message.marked.map(Number));if(message.anchor===null||Number.isInteger(Number(message.anchor)))anchor=message.anchor===null?null:Number(message.anchor);renderPrimary();return}if(message.type==='collisionInspection'){if(Number(message.request)!==collisionRequest||primaryView!=='collisions'&&!(primaryView==='references'&&referenceView==='collision'))return;if(message.stale){const summary=primaryView==='collisions'?collisionSummaryNode:document.getElementById('referenceSummary');summary.textContent=message.reason||'The collision selection changed. Select this section again to inspect the current element.';return}collisionInspection=message.inspection||null;collisionEditImpact=message.editImpact||null;collisionRoutes=Array.isArray(message.routes)?message.routes:[];renderCollisions();return}if(message.type==='collisionPropertyDraft'){if(Number(message.request)!==propertyRequest||collisionMode!=='properties')return;propertyProjection=message.projection||null;renderProperties();if(propertyDestinationReview.open)requestDestination('');return}if(message.type==='collisionDestinationReview'){if(Number(message.request)!==destinationRequest||collisionMode!=='properties'||!propertyDestinationReview.open)return;destinationReview=message;renderDestinationReview();return}if(message.type==='runtimeControllerReview'){if(Number(message.request)!==runtimeControllerRequest||collisionMode!=='transform')return;runtimeControllerResponse=message;renderRuntimeControllerReview();return}if(message.type==='collisionDestinationApplied'){if(Number(message.request)===runtimeApplyRequest&&runtimeApplyRequest>0){runtimeApplyRequest=0;runtimeControllerResponse=null;clearRuntimeControllerApply();runtimeControllerDiff.textContent='';runtimeControllerStatus.textContent=message.message||'The reviewed runtime-controller replacement finished.';if(message.status==='applied')requestRuntimeController(false);return}if(Number(message.request)!==applyRequest)return;destinationReview=null;clearDestinationApply();propertyDestinationDiff.textContent='';propertyDestinationStatus.textContent=message.message||'The reviewed collision insertion finished.';return}if(message.type==='windowMoved'){
    const returningToRenderedBrowser=!floating&&message.floating===false&&message.recoverReturnedCard===true&&
      Boolean(model.browserRenderToken)&&message.browserRenderToken===model.browserRenderToken;
    floating=Boolean(message.floating);windowLabel();
    // A verified replacement already rendered in its main-window mode. Do
    // not replace a live card or filter while delivering the focus result.
    if(!returningToRenderedBrowser)renderPrimary();
    receiveReturnedCardRecovery(message);
    return;
  }if(message.type==='mutationDone'){mutationBusy=false;updateControls();return}if(message.type==='status'){mutationBusy=false;if(primaryView==='collisions')collisionSummaryNode.textContent=message.text;else selectionStatus.textContent=message.text;updateControls();return}if(message.type==='thumbs'){thumbs=new Map((message.items||[]).map(item=>[item.action,item.dataUri]));if(primaryView==='actions')render()}});windowLabel();setPropertyChoices();if(propertyKinds().includes(initialProperty?.kind))propertyKind.value=initialProperty.kind;renderPrimary();vscode.postMessage({type:'thumbs'});
  collisionModeTabs.querySelectorAll('[data-collision-mode]').forEach(button=>button.onclick=()=>setCollisionMode(button.dataset.collisionMode));function changedTransform(){invalidateRuntimeControllerChoice();if(collisionMode==='transform')requestTransform();else persist()}for(const input of [transformScaleX,transformScaleY,transformPivotPreset,transformPivotX,transformPivotY])input.onchange=changedTransform;transformAngle.oninput=()=>{transformAngleNumber.value=transformAngle.value};transformAngle.onchange=changedTransform;transformAngleNumber.onchange=()=>{transformAngle.value=String(Math.max(-360,Math.min(360,Number(transformAngleNumber.value)||0)));changedTransform()};document.getElementById('transformAngleDown').onclick=()=>{transformAngleNumber.value=String((Number(transformAngleNumber.value)||0)-1);transformAngleNumber.onchange()};document.getElementById('transformAngleUp').onclick=()=>{transformAngleNumber.value=String((Number(transformAngleNumber.value)||0)+1);transformAngleNumber.onchange()};runtimeControllerReview.ontoggle=()=>{if(runtimeControllerReview.open)requestRuntimeController(false);else invalidateRuntimeControllerChoice()};runtimeController.onchange=()=>{const candidates=runtimeControllerResponse?.candidates||[];setRuntimeControllerPosition(candidates.findIndex(item=>item.id===runtimeController.value)+1)};runtimeControllerSlider.oninput=()=>setRuntimeControllerPosition(runtimeControllerSlider.value);runtimeControllerPrevious.onclick=()=>setRuntimeControllerPosition(Number(runtimeControllerSlider.value)-1);runtimeControllerNext.onclick=()=>setRuntimeControllerPosition(Number(runtimeControllerSlider.value)+1);for(const input of [runtimeControllerGroup,runtimeControllerIndex,...runtimeRectInputs])input.onchange=()=>{invalidateRuntimeControllerChoice();refreshRuntimeControllerGeometry()};runtimeControllerReviewButton.onclick=()=>requestRuntimeController(true);runtimeControllerApply.onclick=()=>{const token=runtimeControllerApply.dataset.token||'';if(!/^[a-f0-9]{48}$/.test(token))return;runtimeApplyRequest=++applyRequest;clearRuntimeControllerApply();runtimeControllerStatus.textContent='Revalidating the exact reviewed controller diff…';vscode.postMessage({type:'applyCollisionDestination',request:runtimeApplyRequest,token})};function choosePivot(event){if(!transformViewport||collisionMode!=='transform'||runtimeCandidate()?.kind==='OverrideClsn')return;invalidateRuntimeControllerChoice();pivotRequest+=1;vscode.postMessage({type:'convertCollisionPivot',request:pivotRequest,point:[event.offsetX,event.offsetY],viewport:transformViewport})}transformCanvas.onpointerdown=event=>{transformCanvas.setPointerCapture(event.pointerId);choosePivot(event)};transformCanvas.onpointermove=event=>{if(event.buttons)choosePivot(event)};addEventListener('resize',()=>{if(collisionMode==='transform')renderTransform()});
  document.getElementById('openMoveConstants').onclick=()=>vscode.postMessage({type:'characterContextHandoff',destination:'move-constants'});document.getElementById('openAirPushRuntime').onclick=()=>vscode.postMessage({type:'characterContextHandoff',destination:'air-viewer'});propertyFamily.onchange=()=>{propertyProjection=null;existingItem=null;destinationReview=null;setPropertyChoices();renderProperties();requestProperty()};propertyKind.onchange=()=>{propertyProjection=null;if(propertyKind.value.includes('Reversal'))propertyCheck.value='Clsn1';if(propertyKind.value==='Projectile')propertyAttr.value='S, AP';else if(propertyKind.value==='HitDef')propertyAttr.value='S, NA';else if(propertyKind.value==='ReversalDef')propertyAttr.value='SCA, AA, AP';setPropertyChoices();requestProperty()};propertyOwner.onchange=()=>{delete propertyOwner.dataset.requested;propertyProjection=null;requestProperty()};for(const input of [propertyAttr,propertyTime,propertyCheck,propertyRequire,propertyPlayer,propertyProjectileIndex,propertyPlayerNo,propertyPlayerId,propertySlot,propertyStack])input.onchange=()=>{propertyProjection=null;requestProperty()};propertyDestinationReview.ontoggle=()=>{if(!propertyDestinationReview.open){destinationRequest+=1;applyRequest+=1;destinationReview=null;clearDestinationApply();vscode.postMessage({type:'revokeCollisionDestinationApply'});renderDestinationReview()}else requestDestination('')};propertyDestination.onchange=()=>{const candidates=propertyFamily.value==='source'?(destinationReview?.fields||[]):(destinationReview?.candidates||[]),index=candidates.findIndex(item=>item.id===propertyDestination.value);setDestinationPosition(index<0?0:index+1)};propertyDestinationSlider.onchange=()=>setDestinationPosition(propertyDestinationSlider.value);propertyDestinationPrevious.onclick=()=>setDestinationPosition(Number(propertyDestinationSlider.value)-1);propertyDestinationNext.onclick=()=>setDestinationPosition(Number(propertyDestinationSlider.value)+1);for(const input of [propertyEditAction,propertyExistingValue])input.onchange=()=>{applyRequest+=1;clearDestinationApply();vscode.postMessage({type:'revokeCollisionDestinationApply'});propertyExistingValue.disabled=propertyEditAction.value==='remove';propertyDestinationDiff.textContent=''};propertyReviewField.onclick=()=>{if(propertyDestination.value)requestDestination(propertyDestination.value)};propertyDestinationApply.onclick=()=>{const token=propertyDestinationApply.dataset.token||'';if(!/^[a-f0-9]{48}$/.test(token))return;const request=++applyRequest;clearDestinationApply();if(destinationReview)destinationReview.applyAuthority=null;propertyDestinationStatus.textContent='Revalidating the exact reviewed diff…';vscode.postMessage({type:'applyCollisionDestination',request,token})};document.getElementById('propertyAdvanced').ontoggle=()=>{if(collisionMode==='properties')requestProperty()};
  const scheduleBrowserViewFocus=()=>requestAnimationFrame(restoreBrowserViewFocus);
  if(model.passiveRefresh&&document.readyState!=='complete')addEventListener('load',scheduleBrowserViewFocus,{once:true});
  else scheduleBrowserViewFocus();
  function handleTransformMessage(message){if(message.type==='collisionInspection'&&Number(message.request)===collisionRequest){transformAvailability={resolved:true,...(message.transformAvailability||{available:false,reason:'Transform preview is unavailable.'})};renderCollisions();return true}if(message.type==='collisionTransformPreview'&&Number(message.request)===transformRequest){transformProjection=message.projection||null;transformScaleSource=message.scaleSource||null;renderTransform();return true}if(message.type==='collisionPivotConverted'&&Number(message.request)===pivotRequest&&Array.isArray(message.point)){transformPivotPreset.value='custom';transformPivotX.value=String(message.point[0]);transformPivotY.value=String(message.point[1]);requestTransform();return true}return false}addEventListener('message',event=>handleTransformMessage(event.data||{}));collisionModeTabs.querySelector('[data-collision-mode="inspect"]').classList.add('active');
  addEventListener('message',event=>{const message=event.data||{};if(message.type!=='selectAction')return;if(message.collisionGroup==='clsn1'||message.collisionGroup==='clsn2')collisionGroup=message.collisionGroup;if(Number.isSafeInteger(message.collisionSlot)&&message.collisionSlot>=0)collisionSlot=message.collisionSlot;if(['inspect','transform','properties','assistance'].includes(message.collisionMode))collisionMode=message.collisionMode;if(primaryView==='collisions'){renderCollisions();requestCollisions()}});
  function revokeAssistance(){assistanceRequest+=1;assistanceProjection=null;revokeAssistanceAcceptanceReview(true);renderAssistance();publishBrowserState()}
  function clearAssistGroupSelection(target,groupKey){if(!assistanceDraft||!target)return;assistanceDraft.modes[assistGroupKey(target.elementIndex,groupKey)]='none';for(const proposal of target.groups?.[groupKey]?.proposals||[])delete assistanceDraft.selected[assistDraftKey(target.elementIndex,groupKey,proposal.target.slot)]}
  function changeAssistSelection(change){if(!assistanceDraft)return;change();revokeAssistanceAcceptanceReview(false);renderAssistance()}
  function setAssistTargetPosition(position){assistTarget.value=String(Math.max(0,Math.min(Number(assistTarget.max)||0,Number(position)||0)));renderAssistance()}
  function setAssistReviewGroup(groupKey){assistReviewGroup=groupKey==='clsn2'?'clsn2':'clsn1';assistBoxPosition=0;renderAssistance()}
  function setAssistBoxPosition(position){assistBoxPosition=Math.max(0,Math.min(Number(assistBox.max)||0,Number(position)||0));renderAssistance()}
  function toggleAssistFrame(checked=assistAcceptFrame.checked){changeAssistSelection(()=>{const target=currentAssistTarget();if(!target)return;for(const key of ['clsn1','clsn2']){clearAssistGroupSelection(target,key);if(checked&&assistGroupSelectable(target,key))assistanceDraft.modes[assistGroupKey(target.elementIndex,key)]='whole-group'}})}
  function toggleAssistGroup(checked=assistAcceptGroup.checked){changeAssistSelection(()=>{const target=currentAssistTarget();if(!target)return;clearAssistGroupSelection(target,assistReviewGroup);if(checked&&assistGroupSelectable(target,assistReviewGroup))assistanceDraft.modes[assistGroupKey(target.elementIndex,assistReviewGroup)]='whole-group'})}
  function toggleAssistBox(checked=assistAcceptBox.checked){changeAssistSelection(()=>{const target=currentAssistTarget(),group=currentAssistGroup(target),proposal=group?.proposals?.[assistBoxPosition];if(!target||!proposal||proposal.locked||!assistGroupSelectable(target,assistReviewGroup))return;const groupId=assistGroupKey(target.elementIndex,assistReviewGroup),boxId=assistDraftKey(target.elementIndex,assistReviewGroup,proposal.target.slot),before=assistMode(target,assistReviewGroup);if(checked){assistanceDraft.modes[groupId]='selected-boxes';assistanceDraft.selected[boxId]=true;return}if(before==='whole-group'){for(const item of group.proposals||[])if(!item.locked&&item.target.slot!==proposal.target.slot)assistanceDraft.selected[assistDraftKey(target.elementIndex,assistReviewGroup,item.target.slot)]=true;assistanceDraft.modes[groupId]=Object.keys(assistanceDraft.selected).some(key=>key.startsWith(target.elementIndex+'|'+assistReviewGroup+'|'))?'selected-boxes':'none'}else{delete assistanceDraft.selected[boxId];assistanceDraft.modes[groupId]=(group.proposals||[]).some(item=>assistanceDraft.selected[assistDraftKey(target.elementIndex,assistReviewGroup,item.target.slot)]===true)?'selected-boxes':'none'}})}
  function editAssistRect(){const target=currentAssistTarget(),group=currentAssistGroup(target),proposal=group?.proposals?.[assistBoxPosition],values=assistRectInputs.map(item=>item.value.trim());if(!target||!proposal||proposal.locked||!assistProposalIncluded(target,assistReviewGroup,proposal))return false;if(!values.every(value=>/^-?\\d+$/.test(value)&&Number.isSafeInteger(Number(value)))){assistanceReview=null;assistanceReviewRequest+=1;assistReviewSelected.disabled=true;assistReviewStatus.textContent='Coordinates require four finite safe integers.';assistReviewReadout.textContent='';vscode.postMessage({type:'revokeCollisionAssistanceReview'});return false}assistanceDraft.rects[assistDraftKey(target.elementIndex,assistReviewGroup,proposal.target.slot)]=normalizedAssistRect(values.map(Number));revokeAssistanceAcceptanceReview(false);renderAssistance();return true}
  function handleAssistanceMessage(message){if(message.type==='collisionAssistanceInvalidated'){assistanceRequest+=1;assistanceProjection=null;assistLockedBoxes.clear();revokeAssistanceAcceptanceReview(true,false);renderAssistance();return true}if(message.type==='collisionAssistance'&&Number(message.request)===assistanceRequest&&collisionMode==='assistance'&&primaryView==='collisions'&&selected?.number===Number(message.action)){assistanceProjection=message.projection||null;assistanceDraft=assistanceProjection?createAssistanceDraft(assistanceProjection):null;assistanceReview=null;assistanceReviewRequest+=1;clearAssistanceApply();assistReviewReadout.textContent='';renderAssistance();return true}if(message.type==='collisionAssistanceAcceptanceReview'&&Number(message.request)===assistanceReviewRequest&&collisionMode==='assistance'&&primaryView==='collisions'&&selected?.number===Number(message.action)&&assistanceProjection?.proposalHash===message.proposalHash&&assistanceDraft?.proposalHash===message.proposalHash&&assistanceDraft?.action===selected.number&&assistanceReviewAcceptance===JSON.stringify(assistanceAcceptance())){assistanceReview=message.review||null;assistanceApplyAuthority=message.applyAuthority&&message.review?.ready&&message.acceptanceHash===message.review?.acceptanceHash&&Number.isSafeInteger(message.applyRequest)&&message.applyRequest>=0?message.applyAuthority:null;assistanceApplyRequest=assistanceApplyAuthority?message.applyRequest:-1;renderAssistance();return true}if(message.type==='collisionAssistanceAcceptanceApplied'&&Number(message.request)===assistanceApplyRequest&&selected?.number===Number(message.action)&&assistanceReview?.proposalHash===message.proposalHash&&assistanceReview?.acceptanceHash===message.acceptanceHash){clearAssistanceApply();assistReviewStatus.textContent=message.message||message.status;if(message.status==='applied'){assistanceProjection=null;assistanceDraft=null;assistanceReview=null;assistReviewReadout.textContent='';requestCollisions()}return true}return false}
  document.getElementById('assistGenerate').onclick=requestAssistance;document.getElementById('assistClear').onclick=()=>{assistTargets=[];assistLockedFrames.clear();assistLockedBoxes.clear();assistUiOmitted=0;revokeAssistance()};document.getElementById('assistAll').onclick=()=>{const count=selected?.frames.length||0,bounded=boundedAssistanceTargets([],0,Math.max(-1,count-1));assistTargets=bounded.targets;assistUiOmitted=bounded.omitted;revokeAssistance()};document.getElementById('assistAddRange').onclick=()=>{const max=Math.max(0,(selected?.frames.length||1)-1),start=Math.max(0,Math.min(max,Number(assistStart.value)||0)),end=Math.max(start,Math.min(max,Number(assistEnd.value)||0)),bounded=boundedAssistanceTargets(assistTargets,start,end);assistTargets=bounded.targets;assistUiOmitted=bounded.omitted;revokeAssistance()};document.getElementById('assistRefPrev').onclick=()=>{assistReference.value=String(Math.max(0,Number(assistReference.value)-1));revokeAssistance()};document.getElementById('assistRefNext').onclick=()=>{assistReference.value=String(Math.min(Number(assistReference.max),Number(assistReference.value)+1));revokeAssistance()};document.getElementById('assistTargetPrev').onclick=()=>setAssistTargetPosition(Number(assistTarget.value)-1);document.getElementById('assistTargetNext').onclick=()=>setAssistTargetPosition(Number(assistTarget.value)+1);assistTarget.oninput=()=>setAssistTargetPosition(assistTarget.value);for(const input of [assistReference,assistClsn1,assistClsn2,assistClsn1Cap,assistClsn2Cap])input.onchange=revokeAssistance;assistFrameLock.onchange=()=>{const viewed=assistTargets[Number(assistTarget.value)||0];if(Number.isSafeInteger(viewed)){if(assistFrameLock.checked)assistLockedFrames.add(viewed);else assistLockedFrames.delete(viewed)}revokeAssistance()};document.getElementById('assistProtectClsn1').onclick=()=>setAssistProtectGroup('clsn1');document.getElementById('assistProtectClsn2').onclick=()=>setAssistProtectGroup('clsn2');document.getElementById('assistProtectPrev').onclick=()=>setAssistProtectPosition(assistProtectPosition-1);document.getElementById('assistProtectNext').onclick=()=>setAssistProtectPosition(assistProtectPosition+1);assistProtectBox.oninput=()=>setAssistProtectPosition(assistProtectBox.value);assistProtectLock.onchange=toggleAssistProtection;
  document.getElementById('assistReviewClsn1').onclick=()=>setAssistReviewGroup('clsn1');document.getElementById('assistReviewClsn2').onclick=()=>setAssistReviewGroup('clsn2');assistBox.oninput=()=>setAssistBoxPosition(assistBox.value);document.getElementById('assistBoxPrev').onclick=()=>setAssistBoxPosition(assistBoxPosition-1);document.getElementById('assistBoxNext').onclick=()=>setAssistBoxPosition(assistBoxPosition+1);assistAcceptFrame.onchange=()=>toggleAssistFrame();assistAcceptGroup.onchange=()=>toggleAssistGroup();assistAcceptBox.onchange=()=>toggleAssistBox();for(const input of assistRectInputs)input.onchange=editAssistRect;assistReviewSelected.onclick=requestAssistanceAcceptanceReview;assistApplyReviewed.onclick=applyReviewedAssistance;renderAssistance();
  addEventListener('message',event=>handleAssistanceMessage(event.data||{}));
  let assistActionNumber=selected?.number;const renderAssistanceBase=renderAssistance;renderAssistance=()=>{const before=assistTargets.length,currentAction=selected?.number,previousAction=assistActionNumber;if(previousAction!==currentAction)assistLockedBoxes.clear();renderAssistanceBase();assistUiOmitted=reconcileAssistanceLifecycle(previousAction,currentAction,before,assistTargets.length,assistUiOmitted);assistActionNumber=currentAction;if(assistUiOmitted)assistStatus.textContent+=' · '+assistUiOmitted+' target frame(s) omitted by the 128-frame UI cap';const position=Number(assistTarget.value)||0,target=assistanceProjection?.targets?.[position],original=assistanceProjection?.originals?.[position];if(!target)return;const lines=[];for(const key of ['clsn1','clsn2']){for(const box of original?.groups?.[key]||[])lines.push('Original frame '+(target.elementIndex+1)+' · '+key+'['+box.slot+'] · '+(original?.ownership?.[key]||'unknown')+' ownership · source line '+(box.sourceLine===null?'unknown':box.sourceLine+1));for(const proposal of target.groups?.[key]?.proposals||[])lines.push('Proposed frame '+(target.elementIndex+1)+' · '+key+'['+proposal.target.slot+'] · '+(proposal.locked?'protected target':'copied reference frame '+(proposal.provenance.elementIndex+1))+' · source line '+(proposal.provenance.sourceLine==null?'unknown':proposal.provenance.sourceLine+1))}if(lines.length)assistReadout.textContent+=(assistReadout.textContent?String.fromCharCode(10):'')+lines.join(String.fromCharCode(10))};
  const persistCollisionBase=persist;persist=()=>{persistCollisionBase();vscode.setState({...vscode.getState(),assistanceState:assistanceState()})};
  ${spriteExplorerClientScript()}
  ${alignmentLayersClientScript()}
  ${airBrowserCloseoutClientScript()}
  globalThis.ikemenIsBusy=()=>mutationBusy===true;${viewerCloseClientScript()}
  ${require('./air_browser_picker_wiring').draftTrackerClientScript()}${require('./air_browser_picker_control').pickerControlClientScript()}vscode.postMessage({type:'airPickerReady'});
  const browserHistoryStatus=document.getElementById('browserHistoryStatus');document.getElementById('browserUndo').onclick=()=>{browserHistoryStatus.textContent='Opening the exact AIR source for Undo…';vscode.postMessage({type:'documentUndo'})};document.getElementById('browserRedo').onclick=()=>{browserHistoryStatus.textContent='Opening the exact AIR source for Redo…';vscode.postMessage({type:'documentRedo'})};addEventListener('message',event=>{if(event.data?.type==='documentHistoryResult')browserHistoryStatus.textContent=event.data.message||'AIR source history request finished.'});
  let connectedAirInteracted=false;
  if(model.connectedAirBinding){
    for(const type of ['pointerdown','keydown','input','change'])addEventListener(type,event=>{if(event.isTrusted)connectedAirInteracted=true},true);
    const recovery=document.createElement('div'),reason=document.createElement('span'),resume=document.createElement('button');
    recovery.className='air-browser-recovery';recovery.hidden=true;reason.setAttribute('role','status');resume.type='button';resume.textContent='Reload connected AIR Browser';
    resume.onclick=()=>vscode.postMessage({type:'resumeConnectedAir'});
    const recoveryHeader=document.querySelector('header.bar');
    recovery.append(reason,resume);recoveryHeader.before(recovery);
    spriteDialog.addEventListener('close',()=>{if(spriteDialog.contains(recovery))recoveryHeader.before(recovery);if(!recovery.hidden)for(const surface of document.querySelectorAll('header,main.panel'))surface.inert=true});
    addEventListener('message',event=>{
      const message=event.data;
      if(message?.type!=='connectedAirRecoveryStatus'||message.browserRenderToken!==model.browserRenderToken)return;
      globalThis.ikemenConnectedAirPaused=true;recovery.hidden=false;reason.textContent=message.reason;resume.disabled=!message.canReload;
      if(spriteDialog.open){
        for(const field of spriteDialog.querySelectorAll('input,textarea,select,button')){
          if(field!==resume&&field.id!=='spriteDialogCancel')field.inert=true;
        }
        document.getElementById('spriteReview').disabled=true;
        if(!spriteDialog.contains(recovery))spriteDialog.querySelector('form').prepend(recovery);
      }
      const keep=spriteDialog.open?spriteDialog:null,quiesce=node=>{if(!keep||!node.contains(keep)){node.inert=true;return}for(const child of node.children)if(child!==keep)quiesce(child)};
      for(const surface of document.querySelectorAll('header,main.panel'))quiesce(surface);
    });
  }
  addEventListener('message',event=>{
    const message=event.data;
    if(message?.type!=='captureAirBrowserRetargetState'||typeof message.token!=='string')return;
    persist();
    vscode.postMessage({type:'airBrowserRetargetState',token:message.token,state:vscode.getState()||{},
      ...(message.connectedAirRecovery?{connectedAirRecovery:{untouched:!connectedAirInteracted,busy:globalThis.ikemenIsBusy?.()===true}}:{})});
  });
  ${entityHeader.clientScript({vscodeVariable:'vscode'})}${companionBrowserClientScript()}${require('./universal_toolbar_webview').companionBrowserShortcutClientScript()}vscode.postMessage({type:'browserReady',renderToken:model.browserRenderToken});</script></body></html>`;
  return enhanceBrowserUx(markup).replace('<body>','<body class="ikemaker-companion-browser">');
}

function armBrowserReady(record, renderToken) {
  record.browserRenderToken = renderToken;
  record.browserReady = new Promise(resolve => { record.resolveBrowserReady = resolve; });
}

function postBrowserRender(record, message, renderToken = record.browserRenderToken) {
  if (record.connectedAirPause && !['connectedAirRecoveryStatus', 'captureAirBrowserRetargetState'].includes(message.type)) return false;
  return record.panel.webview?.postMessage?.(renderToken ? { ...message, browserRenderToken: renderToken } : message);
}

function browserRenderData(record) {
  const state = record.browserState || {};
  return { ...record.data, retargetState:record.retargetState||record.retainedState||null, initialView: state.primaryView || record.data.initialView, initialAction: Number.isSafeInteger(state.action) ? state.action : record.data.initialAction, initialElementIndex: Number.isSafeInteger(state.elementIndex) ? state.elementIndex : record.data.initialElementIndex, initialCollisionGroup: state.collisionGroup || record.data.initialCollisionGroup, initialCollisionRecord: Number.isSafeInteger(state.collisionRecord) ? state.collisionRecord : record.data.initialCollisionRecord, initialCollisionSlot: Number.isSafeInteger(state.collisionSlot) ? state.collisionSlot : record.data.initialCollisionSlot, initialCollisionMode: state.collisionMode || record.data.initialCollisionMode, initialTransform: state.transformState || record.data.initialTransform, initialProperty: state.propertyState || record.data.initialProperty, initialAssistance: state.assistanceState || record.data.initialAssistance };
}

function retainedBrowserSections(data, state, actions) {
  const sameOwner = sameBoundFile(state.airPath, data?.airPath) && sameBoundFile(state.ownerDef, data?.ownerDef) &&
    sameBrowserUiBinding(state, data) && sameBrowserConnectedAir(state, data);
  const sameSource = sameOwner && state.sourceFingerprint === data?.sourceFingerprint;
  const bounded = value => typeof value === 'string' ? value.slice(0, 256) : '';
  const pick = (value, options, fallback = 'all') => options.includes(value) ? value : fallback;
  const limit = (value, min, max, fallback = min) => Number.isSafeInteger(Number(value)) ? Math.max(min, Math.min(max, Number(value))) : fallback;
  const list = (value, max) => Array.isArray(value) ? value.slice(0, max) : [];
  const layerKey = value => typeof value === 'string' && /^[A-F0-9]{64}$/.test(value);
  const layerRefs = sameSource ? list(state.alignmentRefs, 32).filter(item => item && Number.isSafeInteger(item.action) && item.actionOccurrence === 0 &&
    Number.isSafeInteger(item.elementIndex) && item.elementIndex >= 0 && item.elementIndex < (actions.get(item.action)?.frames?.length || 0)) : [];
  const layerStates = sameSource ? list(state.alignmentStates, 64).filter(item => item && layerKey(item.key)) : [];
  const spriteModel = data?.spriteExplorer, sprite = sameOwner && sameBoundFile(state.sffPath, data?.sffPath) ? state.spriteState : null;
  const spriteIndexes = new Set((spriteModel?.sprites || []).map(item => item.physicalIndex));
  const sameArchive = sprite?.revision && sprite.revision === spriteModel?.sourceRevision;
  const selectedSprites = sameArchive
    ? [...new Set(list(sprite.selection, 4096).filter(index => Number.isSafeInteger(index) && spriteIndexes.has(index)))] : [];
  return {
    ...require('./air_inspector_companion').retainedDrafts(sameSource ? state : null),
    showOnlyMarked: state.showOnlyMarked === true,
    referenceStatus: pick(state.referenceStatus, ['all', 'exact', 'unresolved']),
    collisionCategory: pick(state.collisionCategory, ['all', 'geometry-mutation', 'eligibility-filtering', 'contact-consumer', 'collision-inspection']),
    collisionRelation: pick(state.collisionRelation, ['all', 'same-state', 'conditional/dynamic', 'global/shared', 'unresolved']),
    alignmentRefs: layerRefs.map(item => ({ action: item.action, actionOccurrence: 0, elementIndex: item.elementIndex })),
    alignmentStates: [...new Map(layerStates.map(item => [item.key, { key: item.key, visible: item.visible === true, selected: item.selected === true }])).values()],
    alignmentPrimaryKey: sameSource && layerKey(state.alignmentPrimaryKey) ? state.alignmentPrimaryKey : null,
    alignmentBefore: sameSource ? limit(state.alignmentBefore, 0, 4) : 0,
    alignmentAfter: sameSource ? limit(state.alignmentAfter, 0, 4) : 0,
    alignmentAction: sameSource && actions.has(state.alignmentAction) ? state.alignmentAction : null,
    alignmentElement: sameSource ? limit(state.alignmentElement, 1, Math.max(1, actions.get(state.alignmentAction)?.frames?.length || 0)) : 1,
    alignmentDeltaDraft: (() => {
      const draft = state.alignmentDeltaDraft;
      if (!sameSource || !draft || typeof draft !== 'object' || draft.action !== state.alignmentAction || !actions.has(draft.action)) return null;
      const delta = value => Number.isSafeInteger(Number(value)) ? Math.max(-4096, Math.min(4096, Number(value))) : 0, x = delta(draft.x), y = delta(draft.y);
      return x || y ? { action: draft.action, element: limit(draft.element, 1, Math.max(1, actions.get(draft.action)?.frames?.length || 0)), x, y } : null;
    })(),
    spriteDialogDraft: (() => {
      const draft = state.spriteDialogDraft, selection = Array.isArray(draft?.selection) ? [...new Set(draft.selection)].slice(0, 4096) : [];
      const firstAction = draft?.mode === 'create' && draft.openedAction === null && state.action == null && actions.size === 0;
      const existingAction = Number.isSafeInteger(draft?.openedAction) && draft.openedAction === state.action && actions.has(draft.openedAction);
      if (!sameSource || !draft || typeof draft !== 'object' || !['create', 'append'].includes(draft.mode) || !spriteModel?.available || !spriteModel.sourceRevision ||
          !sameBoundFile(state.sffPath, data?.sffPath) || !sameBoundFile(draft.sffPath, data?.sffPath) || draft.revision !== spriteModel.sourceRevision ||
          (!firstAction && !existingAction) ||
          !selection.length || !selection.every(index => Number.isSafeInteger(index) && spriteIndexes.has(index))) return null;
      return { mode: draft.mode, openedAction: draft.openedAction, number: String(draft.number ?? '').slice(0, 32), comment: String(draft.comment ?? '').slice(0, 160),
        time: String(draft.time ?? '').slice(0, 32), selection, revision: spriteModel.sourceRevision, sffPath: String(data.sffPath) };
    })(),
    spriteState: {
      groupFilter: bounded(sprite?.groupFilter), filter: bounded(sprite?.filter),
      group: spriteModel?.groups?.some(group => String(group) === sprite?.group) ? sprite.group : 'all',
      review: pick(sprite?.review, ['all', 'unreviewed', 'favorite', 'approved', 'axis', 'classification', 'layer', 'archive']),
      view: sprite?.view === 'list' ? 'list' : 'grid', showThumbs: sprite?.showThumbs !== false,
      thumbSize: limit(sprite?.thumbSize, 32, 112, 56), revision: spriteModel?.sourceRevision || '', selection: selectedSprites,
      anchor: sameArchive && Number.isSafeInteger(sprite.anchor) && spriteIndexes.has(sprite.anchor) ? sprite.anchor : null
    },
    pushOpenProfiles: sameOwner && Array.isArray(state.pushOpenProfiles) ? [...new Set(list(state.pushOpenProfiles, 512).filter(id => typeof id === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(id)))] : null,
    pushConstantsOpen: !sameOwner || state.pushConstantsOpen !== false,
    pushFrameDraftsOpen: sameOwner && state.pushFrameDraftsOpen === true
  };
}

function retainedBrowserCardFocus(data, state) {
  const focus = state.browserCardFocus;
  if (!focus || focus.section !== state.primaryView || !data?.sourceFingerprint || data.sourceFingerprint !== state.sourceFingerprint ||
      !sameBoundFile(data.airPath, state.airPath) || !sameBoundFile(data.ownerDef, state.ownerDef) || !sameBoundFile(data.sffPath, state.sffPath) ||
      !sameBrowserUiBinding(data, state) ||
      (data.browserId && state.browserId && data.browserId !== state.browserId)) return null;
  if (focus.section === 'actions' && ['list', 'grid'].includes(focus.kind) &&
      Number.isSafeInteger(focus.action) && Number.isSafeInteger(focus.sourceOrder) &&
      data.actions?.some(item => item.number === focus.action && item.sourceOrder === focus.sourceOrder)) {
    return { section: 'actions', action: focus.action, sourceOrder: focus.sourceOrder, kind: focus.kind };
  }
  if (focus.section === 'sprites' && Number.isSafeInteger(focus.physicalIndex) && focus.revision &&
      focus.revision === data.spriteExplorer?.sourceRevision &&
      data.spriteExplorer.sprites?.some(item => item.physicalIndex === focus.physicalIndex)) {
    return { section: 'sprites', physicalIndex: focus.physicalIndex, revision: focus.revision };
  }
  return null;
}

function safeAirBrowserRetainedState(data, value = {}) {
  const state=value&&typeof value==='object'&&!Array.isArray(value)?value:{}, actions=Array.isArray(data?.actions)?data.actions:[], byAction=new Map(actions.map(item=>[item.number,item]));
  const fallback=Number.isSafeInteger(data?.initialAction)&&byAction.has(data.initialAction)?data.initialAction:actions[0]?.number??null, action=Number.isSafeInteger(state.action)&&byAction.has(state.action)?state.action:fallback, selected=byAction.get(action), frameMax=Math.max(0,(selected?.frames?.length||1)-1);
  const bounded=(input,max=256)=>String(input||'').slice(0,max), integer=(input,fallbackValue=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(Number(input))?Math.max(0,Math.min(max,Number(input))):fallbackValue;
  const primary=['actions','sprites','layers','collisions','references','pushboxes','inspector'].includes(state.primaryView)?state.primaryView:(data?.initialView||'actions'), mode=['list','grid','combined'].includes(state.mode)?state.mode:'combined', sortMode=['number','category','name','source'].includes(state.sortMode)?state.sortMode:'number';
  return Object.freeze({...retainedBrowserSections(data,state,byAction),...connectedAirState(data),airPath:String(data?.airPath||''),sffPath:String(data?.sffPath||''),ownerDef:String(data?.ownerDef||''),...(data?.uiOwner?{uiOwner:data.uiOwner,uiOwnerHash:data.uiOwnerHash||''}:{}),sourceFingerprint:String(data?.sourceFingerprint||''),action,marked:[...new Set((Array.isArray(state.marked)?state.marked:[]).filter(item=>Number.isSafeInteger(item)&&byAction.has(item)).slice(0,4096))],anchor:Number.isSafeInteger(state.anchor)&&byAction.has(state.anchor)?state.anchor:action,mode,sortMode,filter:bounded(state.filter),actionCategory:bounded(state.actionCategory,160)||'all',actionNamed:bounded(state.actionNamed,160)||'all',referenceFilter:bounded(state.referenceFilter),primaryView:primary,referenceView:state.referenceView==='collision'?'collision':'animations',focusedOccurrence:bounded(state.focusedOccurrence,256),referenceScope:state.referenceScope==='all'?'all':'selected',collisionElement:integer(state.collisionElement,0,frameMax),collisionGroup:state.collisionGroup==='clsn2'?'clsn2':'clsn1',collisionRecord:integer(state.collisionRecord,0,4095),collisionSlot:integer(state.collisionSlot,0,4095),collisionMode:['inspect','transform','properties','assistance'].includes(state.collisionMode)?state.collisionMode:'inspect',floating:state.floating===true,browserHeaderPinned:state.browserHeaderPinned!==false,browserFocusId:/^[A-Za-z][A-Za-z0-9_:-]{0,95}$/.test(String(state.browserFocusId||''))?String(state.browserFocusId):'',browserCardFocus:retainedBrowserCardFocus(data,state),browserScrollTop:Math.min(10000000,integer(state.browserScrollTop)),animateThumbnails:state.animateThumbnails===true,transformScaleX:Number(state.transformScaleX)||1,transformScaleY:Number(state.transformScaleY)||1,transformAngle:Number(state.transformAngle)||0,transformPivotPreset:bounded(state.transformPivotPreset,32)||'axis',transformPivotX:Number(state.transformPivotX)||0,transformPivotY:Number(state.transformPivotY)||0,propertyFamily:bounded(state.propertyFamily,32),propertyKind:bounded(state.propertyKind,64),propertyAttr:bounded(state.propertyAttr,128),propertyTime:Number(state.propertyTime)||0,propertyOwnerGroup:bounded(state.propertyOwnerGroup,32),propertyCheck:bounded(state.propertyCheck,32),propertyRequire:bounded(state.propertyRequire,32),propertyPlayer:bounded(state.propertyPlayer,64),propertyProjectileIndex:integer(state.propertyProjectileIndex,0,4095),propertyPlayerNo:bounded(state.propertyPlayerNo,64),propertyPlayerId:bounded(state.propertyPlayerId,64),propertySlot:integer(state.propertySlot,0,4095),propertyStack:state.propertyStack===true,propertyAdvancedOpen:state.propertyAdvancedOpen===true,assistanceState:cleanAssistanceState(state.assistanceState)});
}

async function captureAirBrowserRetainedState(record, services = {}, onLiveCapture) {
  if(typeof services.captureRetainedState==='function')return safeAirBrowserRetainedState(record.data,await services.captureRetainedState(record));
  if(record.disposed||record.unavailable)return record.retainedState||safeAirBrowserRetainedState(record.data,record.browserState);
  const token=crypto.randomBytes(24).toString('hex'),timeout=Math.max(20,Math.min(500,Number(services.captureTimeoutMs)||160));
  return new Promise(resolve=>{
    const finish=(value,live=false,recovery)=>{const pending=record.pendingRetargetCaptures?.get(token);if(!pending)return;record.pendingRetargetCaptures.delete(token);clearTimeout(pending.timer);const retained=safeAirBrowserRetainedState(record.data,value||record.browserState);record.retainedState=retained;if(live&&value)onLiveCapture?.(recovery);resolve(retained);},timer=setTimeout(()=>finish(record.retainedState||record.browserState),timeout);
    record.pendingRetargetCaptures||=new Map();record.pendingRetargetCaptures.set(token,{finish,timer});
    Promise.resolve(postBrowserRender(record,{type:'captureAirBrowserRetargetState',token,...(services.connectedAirRecovery?{connectedAirRecovery:true}:{})})).then(sent=>{if(sent===false)finish(record.retainedState||record.browserState)},()=>finish(record.retainedState||record.browserState));
  });
}

function renderBrowser(record, retainedMove = false, passiveRefresh = false) {
  if (record.connectedAirPause) return;
  traceBrowserLifecycle('render.html',{section:record.browserState?.primaryView,floating:record.floating===true});require('./air_inspector_companion').registerBrowser(record);require('./viewer_browser_state').registerBrowser('air',record);
  const renderToken = crypto.randomBytes(24).toString('hex');
  armBrowserReady(record, renderToken);
  record.latestInspectionJob = null;
  bindBrowserMessages(record);
  const data = browserRenderData(record);
  const rightActionView = hasRightActionOrganizer(record.browserRole, data) ? extensionContext?.workspaceState?.get?.(RIGHT_ACTION_VIEW_KEY) : undefined;
  record.panel.webview.html = html({ ...data, ...(ACTION_VIEWS.has(rightActionView) ? { rightActionView } : {}), ...(retainedMove ? { forceInitialView: false, initialOccurrence: '' } : {}),
    ...(passiveRefresh ? { passiveRefresh: true } : {}),
    browserId: record.browserId, browserRole: record.browserRole, browserRenderToken: renderToken });
}

function completeBrowserReady(record, renderToken) {
  if (!record || typeof renderToken !== 'string' || renderToken !== record.browserRenderToken) return false;
  traceBrowserLifecycle('renderer.ready',{section:record.browserState?.primaryView,floating:record.floating===true});
  record.resolveBrowserReady?.(true);
  record.resolveBrowserReady = null;
  record.retargetState = null;
  return true;
}

function attach(panel, data, archive, referenceBundle = {}, existingRecord = null, restoredState = null, browserRole = 'companion') {
  const referenceAuthorities = new Map([...(referenceBundle.snapshot?.authorities || new Map()), ...(referenceBundle.snapshot?.collisionAuthorities || new Map())]);
  const characterContext = referenceBundle.characterContext || unavailableCharacterContext('Character collision context has not been indexed.');
  const initialState={ primaryView: data.initialView, action: data.initialAction, elementIndex: data.initialElementIndex, collisionGroup: data.initialCollisionGroup, collisionRecord: data.initialCollisionRecord, collisionSlot: data.initialCollisionSlot };
  const record = existingRecord || { panel, sequence: 0, floating: false, disposed:false, retainedStates:new Map(), pendingRetargetCaptures:new Map(), browserState:initialState, collisionGeneration: 0, collisionEpoch: 0, assistanceEpoch: 0, assistanceReviewEpoch: 0, assistanceSessionId: `air-assistance:${crypto.randomBytes(16).toString('hex')}`, assistanceBoxLocks: [], assistanceApplyAuthority: null, assistanceApplyContext: null, assistanceApplyDocument: null, assistanceApplyBusy: false, transformEpoch: 0, propertyEpoch: 0, runtimeControllerEpoch: 0, destinationEpoch: 0, queryConditionEpoch: 0, queryApplySessionId: crypto.randomBytes(24).toString('hex'), queryApplyRequestCounter: 0, latestCollisionRequest: 0, latestAssistanceRequest: 0, latestAssistanceReviewRequest: 0, latestAssistanceApplyRequest: 0, collisionQueue: Promise.resolve(), assistanceQueue: Promise.resolve(), assistanceReviewQueue: Promise.resolve(), transformQueue: Promise.resolve(), propertyQueue: Promise.resolve(), queryConditionQueue: Promise.resolve(), runtimeControllerQueue: Promise.resolve(), destinationQueue: Promise.resolve(), destinationApplyAuthority: null, destinationApplyBusy: false, collisionAuthorities: new Map(), consumedCollisionRoutes: new Set(), hitRegionAuthorities: new Map(), consumedHitRegionRoutes: new Set() };
  record.browserRole ||= restoredState?.browserRole === 'right' || browserRole === 'right' ? 'right' : 'companion';
  record.browserId ||= persistedBrowserId(restoredState) || crypto.randomUUID();
  if (!canBindBrowser(record, data.airPath)) throw new Error(browserConflict(record.browserRole));
  Object.assign(record,{panel,data,archive,boundSffPath:data.sffPath||(data.ownerDef||data.uiOwner?restoredState?.sffPath||'':''),airSourceAvailable:true,sourceHandoffsUnavailable:false,unavailable:false,referenceContext:referenceBundle.context,referenceAuthorities,consumedReferences:new Set(),characterContextGeneration:characterContext.generation,characterContextAuthorities:new Map(characterContext.authorities||[]),consumedCharacterContextRoutes:new Set(),byKey:new Map((archive.sprites||[]).map(sprite=>[`${sprite.group},${sprite.number}`,sprite])),bindingGeneration:Number(record.bindingGeneration||0)+1});
  record.retainedStates||=new Map();record.pendingRetargetCaptures||=new Map();record.browserState=record.retargetState?{...initialState,primaryView:record.retargetState.primaryView,action:record.retargetState.action,elementIndex:record.retargetState.collisionElement,collisionGroup:record.retargetState.collisionGroup,collisionRecord:record.retargetState.collisionRecord,collisionSlot:record.retargetState.collisionSlot,collisionMode:record.retargetState.collisionMode,transformState:cleanTransformState({scaleX:record.retargetState.transformScaleX,scaleY:record.retargetState.transformScaleY,angle:record.retargetState.transformAngle,pivotPreset:record.retargetState.transformPivotPreset,pivotX:record.retargetState.transformPivotX,pivotY:record.retargetState.transformPivotY}),propertyState:cleanPropertyState({family:record.retargetState.propertyFamily,kind:record.retargetState.propertyKind,attr:record.retargetState.propertyAttr,time:record.retargetState.propertyTime,ownerGroup:record.retargetState.propertyOwnerGroup,check:record.retargetState.propertyCheck,require:record.retargetState.propertyRequire,player:record.retargetState.propertyPlayer,projectileListIndex:record.retargetState.propertyProjectileIndex,playerno:record.retargetState.propertyPlayerNo,playerid:record.retargetState.propertyPlayerId,slot:record.retargetState.propertySlot,stack:record.retargetState.propertyStack,advancedOpen:record.retargetState.propertyAdvancedOpen}),assistanceState:cleanAssistanceState(record.retargetState.assistanceState)}:(existingRecord?record.browserState:initialState);
  if(!record.minimumWidth)record.minimumWidth = createMinimumWidthController(panel, vscode.commands, undefined, { floatingOnly: true, storage: extensionContext?.workspaceState, preferenceKey: 'ikemaker.companionBrowserWidth.v2.air', resizeNative: resizeActiveAuxiliaryWindowBy });
  record.browserState.collisionMode = data.initialCollisionMode;
  record.browserState.transformState = data.initialTransform;
  record.browserState.propertyState = data.initialProperty;
  record.browserState.assistanceState = data.initialAssistance;
  if(restoredState){record.retargetState=safeAirBrowserRetainedState(data,restoredState);record.retainedState=record.retargetState;record.browserState={...record.browserState,primaryView:record.retargetState.primaryView,action:record.retargetState.action};}
  if(!record.lifecycleBound){record.lifecycleBound=true;panel.onDidDispose(() => forgetSourceHandoffs(record));supportViewerClose(panel, { isBusy: () => Boolean(record.destinationApplyBusy || record.assistanceApplyBusy || record.mutationBusy || record.pushCatalogBusy) });}
  if(!record.lifecycleEventsBound){record.lifecycleEventsBound=true;
    if (typeof panel.onDidChangeViewState === 'function') panel.onDidChangeViewState(() => {
      invalidateCollisionQueryConditionReview(record); record.assistanceEpoch += 1; record.assistanceBoxLocks = []; record.latestAssistanceRequest += 1;
      revokeCollisionAssistanceReview(record); void postBrowserRender(record, { type: 'collisionAssistanceInvalidated' });
      publishSections();
      if (panel.visible !== false && record.latestInspectionJob?.waiting) return record.latestInspectionJob.resume();
    });
    panel.onDidDispose(() => {
      record.disposed = true;
      try {
        record.messageHandler?.dispose?.();
        for (const pending of record.pendingRetargetCaptures?.values() || []) {
          clearTimeout(pending.timer);
          pending.finish(record.retainedState || record.browserState);
        }
        record.pendingRetargetCaptures?.clear();
        invalidateAirBrowserAuthorities(record);
      } finally { unbindBrowserSession(record); publishSections(); }
    });
    require('./entity_switch_runtime').attachEntitySurface(panel,{surfaceId:'air.browser',createAdapter:()=>createAirBrowserRetargetAdapter(record)});
  }
  if (!bindBrowserSession(record, data.airPath)) throw new Error(browserConflict(record.browserRole));
  panel.webview.options = { enableScripts: true, localResourceRoots: [] }; renderBrowser(record);
  return record;
}

function persistedBrowserId(state) {
  return typeof state?.browserId === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(state.browserId) ? state.browserId.toLowerCase() : '';
}

function bindBrowserMessages(record) {
  const { panel, data, archive } = record;
  const boundOwner = { ownerDef: data.ownerDef || '', ...(data.uiOwner ? { uiOwner: data.uiOwner, uiOwnerHash: data.uiOwnerHash, sffPath: data.sffPath } : {}) };
  record.messageHandler?.dispose?.();
  const boundGeneration=record.bindingGeneration,boundFingerprint=data.sourceFingerprint,boundRenderToken=record.browserRenderToken;
  const bindingCurrent=()=>!record.disposed&&record.bindingGeneration===boundGeneration&&record.browserRenderToken===boundRenderToken&&record.data?.sourceFingerprint===boundFingerprint,postBound=payload=>bindingCurrent()?postBrowserRender(record,{...payload,bindingGeneration:boundGeneration,sourceFingerprint:boundFingerprint},boundRenderToken):false;
  if (data.connectedAirBinding) {
    boundOwner.assertCurrent = () => {
      if (!bindingCurrent() || record.airSourceAvailable === false) throw new Error('The connected AIR Browser binding changed. Nothing was applied.');
      proveBrowserConnectedAir(data.airPath, data);
    };
  }
  let sourceDocumentGeneration = 0;
  const syncExactSources = () => {
    const rows = exactSourceRows(record);
    if (rows.length) return postBound({ type: 'exactSourceStates', rows });
  };
  record.messageHandler=panel.webview.onDidReceiveMessage?.(async (message) => { try {
    if (message?.type === 'browserSections') {
      if (!record.disposed && record.panel === panel && require('./air_section_relay').accept(record, message)) publishSections();
      return;
    }
    const typeDescriptor = message && typeof message === 'object' && !utilTypes.isProxy(message) ? Object.getOwnPropertyDescriptor(message, 'type') : null, messageType = typeDescriptor && Object.prototype.hasOwnProperty.call(typeDescriptor, 'value') && typeof typeDescriptor.value === 'string' ? typeDescriptor.value : '';
    if (presentation.isMessage({type:messageType})) {
      if (!record.disposed && record.panel === panel && record.bindingGeneration === boundGeneration) return presentation.handle(message,panel);
      return;
    }
    if (record.connectedAirPause) {
      if (record.disposed || record.browserRenderToken !== boundRenderToken ||
          !['airBrowserRetargetState', 'resumeConnectedAir'].includes(messageType)) return;
      const fields = Object.getOwnPropertyDescriptors(message);
      if (fields.browserRenderToken?.value !== boundRenderToken) return;
      if (messageType === 'airBrowserRetargetState') {
        record.pendingRetargetCaptures?.get(fields.token?.value)?.finish(fields.state?.value, true, fields.connectedAirRecovery?.value);
      } else {
        await recoverConnectedAir(record, true);
      }
      return;
    }
    if (!bindingCurrent()) return;
    if (messageType === 'browserReady') {
      if (completeBrowserReady(record, message.renderToken)) { sourceDocumentGeneration += 1; await syncExactSources(); }
      return;
    }
    if (!RENDER_SCOPED_MESSAGES.has(messageType)) return;
    const fields = Object.getOwnPropertyDescriptors(message);
    if (fields.browserRenderToken?.value !== boundRenderToken) return;
    delete fields.browserRenderToken;
    message = Object.create(Object.getPrototypeOf(message), fields);
    if (['pushCatalogSnapshot', 'pushCatalogChooseOwner', 'pushCatalogOpenConstants', 'pushCatalogEdit'].includes(messageType)) {
      // AIR edits rerender this listener's panel with a new source fingerprint.
      const { airPath, ownerDef, sourceFingerprint } = record.data;
      const current = () => !record.disposed && record.bindingGeneration === boundGeneration &&
        record.browserRenderToken === boundRenderToken && airPath === data.airPath && record.data.airPath === airPath && record.data.ownerDef === ownerDef &&
        record.data.sourceFingerprint === sourceFingerprint && record.airSourceAvailable !== false;
      await require('./air_pushbox_workspace').dispatchPushCatalogMessage(vscode, record, message, {
        current, post: postBound,
        runtime: collisionRuntimeOptions,
        language: (ownerDef, text) => require('./air_viewer').airPushLanguage({ airPath }, { ownerDef }, text),
        changed: require('./air_viewer').refreshAirPushCatalog,
        openSource: (filename, line, evidence) => openPushCatalogSource(record, filename, line, evidence, {
          current: () => current() && record.browserRenderToken === message.renderToken
        })
      });
      return;
    }
    if (require('./air_browser_picker_host').MESSAGES.includes(messageType)) {
      await require('./air_browser_picker_host').handlePickerMessage(record, message, {
        post: payload => bindingCurrent() ? postBrowserRender(record, payload, boundRenderToken) : false,
        load, capture: captureAirBrowserRetainedState, blocked: browserOwnerChangeBlocked,
        rebind: (target, loaded, retained) => rebindAirBrowserRecord(target, loaded, { retainedState: retained })
      });
      return;
    }
    if(message?.type==='ikemenBrowserShortcut'){await require('./viewer_browser_shortcut').handleCompanion(message,'air',data.airPath,panel,{api:vscode,lookup:()=>browserById(record.browserId)});return;}
    if (messageType === 'airBrowserRetargetState') { const token=String(message.token||''),pending=record.pendingRetargetCaptures?.get(token);if(pending)pending.finish(message.state,true);return; }
    if (messageType === 'documentUndo' || messageType === 'documentRedo') { const result=await requestAirDocumentHistory(record,messageType==='documentRedo'?'redo':'undo');if(bindingCurrent())await postBound({type:'documentHistoryResult',...result});return; }
    if (messageType === 'companionBrowserViewport') { await record.minimumWidth.handle(message); return; }
    if (messageType === 'floatWindow') { await floatRecord(record, message.cardFocus); return; }
    if (messageType === 'closeBrowser') { if (await prepareViewerClose([panel], vscode)) panel.dispose(); return; }
    if (messageType === 'returnToMain') { await restoreBrowserToMain(record, { captureCurrentState: true, explicitReturn: true, cardFocus: message.cardFocus }); return; }
    if (messageType === 'original' || messageType === 'chooseBrowserOwner') {
      try {
        if (messageType === 'original') await returnToBrowserViewer(record, message, bindingCurrent);
        else if (data.uiOwner) await returnToBrowserViewer(record, {}, bindingCurrent);
        else {
          if (browserOwnerChangeBlocked(record)) throw new Error('Finish the current AIR edit before changing its character DEF.');
          const choice = await require('./viewer_character_owner_choice').chooseOwner(vscode, data.airPath, 'air', [], { forceChoose: true });
          if (!bindingCurrent() || choice.cancelled) return;
          if (!choice.owner) throw new Error('No verified character DEF assigns this AIR.');
          await rebindAirBrowserOwner(record, choice.owner.defPath, {}, choice.owner.defHash);
        }
      } catch (error) { await postBound({ type: 'browserOwnerStatus', text: error.message }); }
      return;
    }
    const section = record.browserState?.primaryView;
    const currentLayerBase = base => record.browserState?.primaryView === 'layers' &&
      Number(base?.action) === record.browserState.action && Number(base?.elementIndex) === record.browserState.elementIndex;
    if (messageType === 'alignmentMove') {
      const request = Number(message.request);
      if (!currentLayerBase(message.base)) return postBound({ type: 'alignmentMoveResult', request, status: 'stale', message: 'The selected AIR element changed. Refresh Layers and review the move again.' });
      const move = {
        sourceFingerprint: String(message.sourceFingerprint || ''), dx: Number(message.dx), dy: Number(message.dy),
        base: { action: Number(message.base?.action), actionOccurrence: Number(message.base?.actionOccurrence), elementIndex: Number(message.base?.elementIndex) },
        alignment: Array.isArray(message.alignment) ? message.alignment.slice(0, 33).map(item => ({ action: Number(item?.action), actionOccurrence: Number(item?.actionOccurrence), elementIndex: Number(item?.elementIndex) })) : [],
        onion: { before: Number(message.onion?.before), after: Number(message.onion?.after) },
        states: Array.isArray(message.states) ? message.states.slice(0, 65).map(item => ({ key: String(item?.key || ''), visible: item?.visible === true, selected: item?.selected === true })) : [],
        primaryKey: message.primaryKey === null || message.primaryKey === undefined ? null : String(message.primaryKey)
      };
      record.mutationBusy=true;
      try { const result = await applyAirAlignmentMove(data.airPath, move, { assertCurrent: boundOwner.assertCurrent }); if(!bindingCurrent())return;await postBound({ type: 'alignmentMoveResult', request, status: result.status, message: result.message }); if (result.status === 'applied') await refreshRecord(record, { alignmentContinuation: result.continuation }); }
      catch (error) { if(bindingCurrent())await postBound({ type: 'alignmentMoveResult', request, status: 'error', message: error.message }); }
      finally{record.mutationBusy=false;}
      return;
    }
    if (messageType === 'alignmentLayers') {
      const request = Number(message.request), renderToken = record.browserRenderToken;
      if (!currentLayerBase(message.base)) return postBound({ type: 'alignmentLayers', request, projection: null, error: 'The selected AIR element changed. Refresh Layers and try again.' });
      record.latestAlignmentRequest = request;
      const current = () => bindingCurrent() && record.browserRenderToken === renderToken &&
        record.latestAlignmentRequest === request && currentLayerBase(message.base);
      try {
        const document = await currentAirDocument(record);
        if (!current()) return;
        const projection = createAirAlignmentLayers({
          airPath: path.normalize(path.resolve(data.airPath)), text: document.getText(), sourceFingerprint: String(message.sourceFingerprint || ''),
          base: { action: Number(message.base?.action), actionOccurrence: Number(message.base?.actionOccurrence), elementIndex: Number(message.base?.elementIndex) },
          alignment: Array.isArray(message.alignment) ? message.alignment.slice(0, 33).map(item => ({ action: Number(item?.action), actionOccurrence: Number(item?.actionOccurrence), elementIndex: Number(item?.elementIndex) })) : [],
          onion: { before: Number(message.onion?.before), after: Number(message.onion?.after) },
          states: Array.isArray(message.states) ? message.states.slice(0, 65).map(item => ({ key: String(item?.key || ''), visible: item?.visible === true, selected: item?.selected === true })) : [],
          primaryKey: message.primaryKey === null || message.primaryKey === undefined ? null : String(message.primaryKey)
        });
        const preview = await showAirAlignmentLayers(data.airPath, projection, current, record.browserRole === 'right' ? {
          browserBinding: { ...boundOwner, sffPath: data.sffPath || '', sourceFingerprint: data.sourceFingerprint }
        } : undefined);
        if (!current() || preview?.stale) return;
        await postBound({ type: 'alignmentLayers', request, projection, preview });
      } catch (error) {
        if (current()) await postBound({ type: 'alignmentLayers', request, projection: null, error: error.message });
      }
      return;
    }
    if (messageType === 'selection') {
      const action = Number(message.action), marksOnly = message.marksOnly === true;
      if (!marksOnly) {
        invalidateCollisionDestinationContext(record, true);
        record.selection = { version: 1, contextUri: data.airPath, kind: 'air-action', value: action, sourceRevision: 'open', origin: 'air-actions-browser', sequence: ++record.sequence };
        applyBrowserActionSelection(record, action);
      }
      if (record.browserRole !== 'right') {
        const browserBinding = { ...boundOwner, sffPath: data.sffPath || '', sourceFingerprint: data.sourceFingerprint };
        const followed = require('./air_viewer').selectAirAction(data.airPath, action, undefined, message.marked, message.anchor, { marksOnly, browserBinding });
        if (!marksOnly) await postBound({ type: 'browserOwnerStatus', text: followed ? '' :
          data.uiOwner ? 'The Action is selected in this Browser. Use Focus AIR Viewer to reconnect its exact Screenpack or lifebar AIR binding.' :
            'The Action is selected in this Browser. Use Focus AIR Viewer to open this exact AIR binding, or choose the character DEF to reconnect it.' });
      }
      return;
    }
    if (messageType === 'rememberRightActionView') {
      if (hasRightActionOrganizer(record.browserRole, data) && section === 'actions' && ACTION_VIEWS.has(message.mode)) {
        const storage = extensionContext?.workspaceState;
        if (storage?.get?.(RIGHT_ACTION_VIEW_KEY) !== message.mode) {
          try { await storage?.update?.(RIGHT_ACTION_VIEW_KEY, message.mode); }
          catch { await postBound({ type: 'browserOwnerStatus', text: 'The Action layout could not be remembered for the next Right Browser.' }); }
        }
      }
      return;
    }
    if (messageType === 'browserState') {
      const leavingCollisions = section === 'collisions' && message.primaryView !== 'collisions';
      if (leavingCollisions) {
        invalidateCollisionDestinationContext(record, true);
        record.assistanceBoxLocks = [];
        clearCollisionEvidence(record);
      } else if (section === 'references' && message.primaryView !== 'references') {
        record.collisionEpoch = Number(record.collisionEpoch || 0) + 1;
        clearCollisionEvidence(record);
      }
      if (section === 'layers' && message.primaryView !== 'layers') record.latestAlignmentRequest = Number(record.latestAlignmentRequest || 0) + 1;
      const action = Number.isSafeInteger(Number(message.action)) ? Number(message.action) : null;
      const elementIndex = Number.isSafeInteger(Number(message.elementIndex)) && Number(message.elementIndex) >= 0 ? Number(message.elementIndex) : 0;
      if (message.primaryView === 'layers') {
        record.browserState = { ...record.browserState, primaryView: 'layers', action, elementIndex };
        return;
      }
      const previous = browserCollisionBinding(record.browserState), previousBoxLocks = record.assistanceBoxLocks || [];
      const requestAssistance = cleanAssistanceState(message.assistanceState, { includeBoxLocks: true });
      const next = {
        primaryView: ['actions', 'sprites', 'collisions', 'references', 'pushboxes', 'inspector'].includes(message.primaryView) ? message.primaryView : 'actions',
        action, elementIndex,
        collisionGroup: message.collisionGroup === 'clsn2' ? 'clsn2' : 'clsn1',
        collisionRecord: Number.isSafeInteger(Number(message.collisionRecord)) && Number(message.collisionRecord) >= 0 ? Number(message.collisionRecord) : 0,
        collisionSlot: Number.isSafeInteger(Number(message.collisionSlot)) && Number(message.collisionSlot) >= 0 ? Number(message.collisionSlot) : 0,
        collisionMode: ['inspect', 'transform', 'properties', 'assistance'].includes(message.collisionMode) ? message.collisionMode : 'inspect',
        transformState: cleanTransformState(message.transformState), propertyState: cleanPropertyState(message.propertyState),
        assistanceState: cleanAssistanceState(message.assistanceState)
      };
      const wasAssistance = previous.primaryView === 'collisions' && previous.collisionMode === 'assistance';
      const sessionBoxLocks = wasAssistance && next.primaryView === 'collisions' && next.collisionMode === 'assistance' && previous.action === next.action ? requestAssistance.locks.boxes : [];
      const changed = semanticHash(previous) !== semanticHash(browserCollisionBinding(next)) || semanticHash(previousBoxLocks) !== semanticHash(sessionBoxLocks);
      const collisionChanged = previous.action !== next.action || previous.elementIndex !== next.elementIndex || previous.collisionGroup !== next.collisionGroup || previous.collisionSlot !== next.collisionSlot;
      if (changed && !leavingCollisions) invalidateCollisionDestinationContext(record, collisionChanged);
      record.assistanceBoxLocks = deepFreeze(sessionBoxLocks.map(item => ({ ...item })));
      record.browserState = next;
      return;
    }
    if (EXACT_SOURCE_OPENERS.has(messageType)) {
      const documentGeneration = sourceDocumentGeneration;
      const canOpen = section === 'collisions' || section === 'references' && messageType !== 'openCollisionSource';
      await completeExactSourceOpen(record, message, postBound, bindingCurrent, canOpen);
      if (bindingCurrent() && documentGeneration !== sourceDocumentGeneration) await syncExactSources();
      return;
    }
    if (messageType === 'characterContextHandoff') { if (message.destination === 'move-constants') return vscode.commands.executeCommand('ikemen.moveConstants.open', vscode.Uri.file(record.referenceContext?.defPath || data.ownerDef)); if (message.destination === 'air-viewer') return await returnToBrowserViewer(record, {}, bindingCurrent); throw new Error('Unknown character collision-context destination.'); }
    if (section !== 'collisions' && COLLISION_SECTION_MESSAGES.has(messageType)) return;
    // Code connections uses collision inspection to show selected hit-region evidence.
    if (section !== 'collisions' && section !== 'references' && messageType === 'inspectCollisions') return;
    if (messageType === 'inspectCollisions') {
      const renderToken = record.browserRenderToken;
      const isCurrent = () => {
        const state = record.browserState;
        return bindingCurrent() && record.browserRenderToken === renderToken && state?.primaryView === section &&
          state.action === Number(message.action) && state.elementIndex === Number(message.elementIndex) &&
          state.collisionGroup === message.groupKey && state.collisionSlot === Number(message.slot);
      };
      if (isCurrent()) return requestVisibleCollisionInspection(record, message, postBound, isCurrent);
      return postBound({ type: 'collisionInspection', request: Number(message.request), stale: true });
    }
    if (messageType === 'generateCollisionAssistance') return queueCollisionAssistance(record, message, postBound);
    if (messageType === 'reviewCollisionAssistanceAcceptance') return queueCollisionAssistanceAcceptanceReview(record, message, postBound);
    if (messageType === 'revokeCollisionAssistanceReview') { revokeCollisionAssistanceReview(record); return; }
    if (messageType === 'applyCollisionAssistanceAcceptance') { const correlation = exactAssistanceApplyEnvelope(message); try { const result = await applyCollisionAssistanceReview(record, message); if(!bindingCurrent())return;await postBound({ type: 'collisionAssistanceAcceptanceApplied', ...result }); if (result.status === 'applied') { await postBound({ type: 'collisionAssistanceInvalidated' }); await refreshRecord(record); } } catch (error) { if(bindingCurrent())await postBound({ type: 'collisionAssistanceAcceptanceApplied', request: correlation.request, action: correlation.action, proposalHash: correlation.proposalHash, acceptanceHash: correlation.acceptanceHash, status: 'error', message: error.message }); } return; }
    if (messageType === 'previewCollisionTransform') return queueCollisionTransformPreview(record, message, postBound);
    if (messageType === 'draftCollisionProperty') return queueCollisionPropertyDraft(record, message, postBound);
    if (messageType === 'reviewCollisionQueryCondition') return queueCollisionQueryConditionReview(record, message, postBound);
    if (messageType === 'invalidateCollisionQueryConditionReview') { invalidateCollisionQueryConditionReview(record); return; }
    if (messageType === 'applyCollisionQueryCondition') { const envelope = exactCollisionQueryApplyEnvelope(message); try { const result = await applyCollisionQueryConditionReview(record, message); if(!bindingCurrent())return;await postBound({ type: 'collisionQueryConditionApplied', ...result }); if (result.status === 'applied') await refreshRecord(record); } catch (error) { if(bindingCurrent())await postBound({ type: 'collisionQueryConditionApplied', request: envelope.request, action: envelope.action, propertyDraftHash: envelope.propertyDraftHash, stateId: envelope.stateId, anchorId: envelope.anchorId, inventoryBindingHash: envelope.inventoryBindingHash, planHash: envelope.planHash, status: 'error', message: error.message }); } return; }
    if (messageType === 'reviewRuntimeController') return queueRuntimeControllerReview(record, message, postBound);
    if (messageType === 'invalidateRuntimeControllerReview') { invalidateRuntimeControllerReview(record); return; }
    if (messageType === 'reviewCollisionDestination') return queueCollisionDestinationReview(record, message, postBound);
    if (messageType === 'revokeCollisionDestinationApply') { revokeCollisionDestinationApply(record); return; }
    if (messageType === 'applyCollisionDestination') { const envelope = exactCollisionApplyEnvelope(message), request = envelope.request; try { if (!envelope.valid) { consumeAirCollisionApplyAuthority(record, envelope.token); throw new Error('The collision Apply request is malformed and its presented authority was consumed.'); } const result = await applyCollisionDestinationReview(record, envelope.token); if(bindingCurrent())await postBound({ type: 'collisionDestinationApplied', request, ...result }); } catch (error) { if(bindingCurrent())await postBound({ type: 'collisionDestinationApplied', request, status: 'error', message: error.message }); } return; }
    if (messageType === 'convertCollisionPivot') { const point = canvasPointToCollisionSpace(message.point, message.viewport); return postBound({ type: 'collisionPivotConverted', request: Number(message.request), point }); }
    if (messageType === 'mutation') { record.mutationBusy = true; try { const payload = { type: message.command, sourceAction: Number(message.sourceAction), actions: message.actions, chooseScope: Boolean(message.chooseScope), markedActions: message.markedActions, visibleActions: message.visibleActions, currentAction: Number(message.currentAction), group: message.group, sourceFingerprint: message.sourceFingerprint, actionRequestId: ++record.sequence }; await require('./air_viewer').mutateAirActions(data.airPath, payload, boundOwner); await postBound({ type: 'mutationDone' }); } finally { record.mutationBusy = false; } return; }
    if (messageType === 'spriteMutation') { record.mutationBusy = true; try { if (message.sourceFingerprint !== record.data.sourceFingerprint) throw new Error('The AIR source changed after this sprite selection was reviewed. Review it again.'); resolveSelectedSprites(record.archive, message.selectedSprites, message.sffRevision); const freshArchive=readSff(record.data.sffPath), frames = resolveSelectedSprites(freshArchive, message.selectedSprites, message.sffRevision), command = message.mode === 'append' ? 'appendSpritesToAction' : 'createActionFromSprites', payload = { type: command, action: Number(message.action), comment: String(message.comment || ''), time: Number(message.time), frames, spriteSource:{filename:record.data.sffPath,revision:message.sffRevision,selections:message.selectedSprites}, sourceFingerprint: message.sourceFingerprint, actionRequestId: ++record.sequence }; await require('./air_viewer').mutateAirActions(data.airPath, payload, boundOwner); await postBound({ type: 'mutationDone' }); } finally { record.mutationBusy = false; } return; }
    if (messageType === 'source') {
      const document = await vscode.workspace.openTextDocument(data.airPath);
      const line = Math.max(0, Number(message.line) - 1);
      return await showSourceBeside(record, document, { selection: new vscode.Range(line, 0, line, 0) }, { assertCurrent: boundOwner.assertCurrent });
    }
    if (messageType === 'thumbs') { const items = data.actions.map((action) => { const frame = action.frames.find((candidate) => record.byKey.has(`${candidate.group},${candidate.index}`)), sprite = frame && record.byKey.get(`${frame.group},${frame.index}`); let dataUri = ''; try { if (sprite) dataUri = spriteDataUri(archive, sprite); } catch (_) {} return { action: action.number, dataUri }; }); return postBound({ type: 'thumbs', items }); }
    if (messageType === 'animatedThumbs') { const requested = new Set([...new Set((message.actions || []).map(Number).filter(Number.isSafeInteger))].slice(0, 12)), cache = new Map(), items = []; for (const action of data.actions) { if (!requested.has(action.number)) continue; const frames = []; for (const frame of action.frames.slice(0, 128)) { const key = `${frame.group},${frame.index}`, sprite = record.byKey.get(key); let dataUri = cache.get(key) || ''; if (!cache.has(key)) { try { if (sprite) dataUri = spriteDataUri(archive, sprite); } catch (_) {} cache.set(key, dataUri); } frames.push({ dataUri, time: Number.isFinite(Number(frame.time)) ? Number(frame.time) : 1 }); } items.push({ action: action.number, frames }); } return postBound({ type: 'animatedThumbs', items }); }
    if (messageType === 'spriteExplorerThumbs') { const items = []; for (const physicalIndex of [...new Set((message.physicalIndexes || []).map(Number))].slice(0, 512)) { const sprite = archive.sprites?.[physicalIndex]; if (!sprite) continue; try { items.push({ physicalIndex, dataUri: spriteDataUri(archive, sprite) }); } catch (_) {} } return postBound({ type: 'spriteExplorerThumbs', items }); }
  } catch (error) { await postBound({ type: 'status', text: error.message }); } });
}

function invalidateAirBrowserAuthorities(record) {
  if(!record)return;
  invalidateCollisionQueryConditionReview(record);revokeCollisionAssistanceReview(record);revokeCollisionDestinationApply(record);
  for(const key of ['collisionEpoch','assistanceEpoch','assistanceReviewEpoch','transformEpoch','propertyEpoch','runtimeControllerEpoch','destinationEpoch','queryConditionEpoch','collisionGeneration','characterContextGeneration','latestCollisionRequest','latestAssistanceRequest','latestAssistanceReviewRequest','latestAssistanceApplyRequest','latestAlignmentRequest'])record[key]=Number(record[key]||0)+1;
  record.assistanceSessionId=`air-assistance:${crypto.randomBytes(16).toString('hex')}`;record.queryApplySessionId=crypto.randomBytes(24).toString('hex');record.queryApplyRequestCounter=0;record.assistanceBoxLocks=[];record.assistanceApplyAuthority=null;record.assistanceApplyContext=null;record.assistanceApplyDocument=null;record.destinationApplyAuthority=null;
  for(const key of ['referenceAuthorities','characterContextAuthorities','collisionAuthorities','hitRegionAuthorities'])record[key]=new Map();
  for(const key of ['consumedReferences','consumedCharacterContextRoutes','consumedCollisionRoutes','consumedHitRegionRoutes'])record[key]=new Set();
  for(const key of ['collisionQueue','assistanceQueue','assistanceReviewQueue','transformQueue','propertyQueue','queryConditionQueue','runtimeControllerQueue','destinationQueue'])record[key]=Promise.resolve();
}

function airBrowserSourceText(filename, services = {}) {
  const exact=path.resolve(filename),workspace=services.workspace||vscode.workspace,document=workspace?.textDocuments?.find(item=>!item.isClosed&&fileKey(item.fileName)===fileKey(exact));
  return document?document.getText():(services.fs||fs).readFileSync(exact,'utf8');
}

async function rebindAirBrowserRecord(record, loaded, options = {}, services = {}) {
  const data=loaded?.data,archive=loaded?.archive,references=loaded?.references;
  if(!record||record.disposed||!data?.airPath||!archive||!references)throw new Error('The AIR companion browser could not adopt an incomplete destination.');
  const destination=fileKey(data.airPath),occupied=browserForRole(destination,record.browserRole||'companion');
  if(occupied&&occupied!==record||record.browserId&&!canBindBrowser(record,destination))throw new Error(browserConflict(record.browserRole));
  const connected = proveBrowserConnectedAir(data.airPath, data);
  if (connected) data.connectedAirBindingKind = connected.kind;
  const previousOrigin = record.data?.airPath ? fileKey(record.data.airPath) : '';
  invalidateAirBrowserAuthorities(record);record.messageHandler?.dispose?.();record.retargetState=Object.freeze({...safeAirBrowserRetainedState(data,options.retainedState||record.retainedState||record.browserState),floating:record.floating===true});record.retainedState=record.retargetState;record.ownerTargets=options.targets||null;record.ownerFingerprint=options.targets?.ownerRevision?.sourceHash||'';
  const rebound=(services.attach||attach)(record.panel,data,archive,references,record);if(!rebound||fileKey(rebound.data?.airPath)!==destination)throw new Error('The AIR companion browser could not adopt the exact destination AIR.');
  if (previousOrigin) notifyInvalidatedSourceHandoffs(previousOrigin, record.browserId || '');
  record.panel.title=browserTitle(data.airPath,record.browserRole);return record;
}

function readBrowserOwner(airPath, ownerDef) {
  return require('./viewer_character_owner_choice').readOwner(airPath, 'air', ownerDef, { openDocuments: vscode.workspace.textDocuments });
}

function readBrowserUiBinding(airPath, options) {
  const proof = require('./air_viewer').resolveUiAirAssignment?.(airPath, options.uiOwner, { savedOnly: true });
  if (!proof?.uiOwnerHash || options.ownerDef || options.uiOwnerHash !== proof.uiOwnerHash ||
      (options.sffPath !== undefined && !sameBoundFile(options.sffPath, proof.sffPath)) ||
      (options.savedSffPath && !sameBoundFile(options.savedSffPath, proof.sffPath))) return null;
  return proof;
}

function sameBrowserUiBinding(left, right) {
  return sameBoundFile(left?.uiOwner, right?.uiOwner) && (left?.uiOwnerHash || '') === (right?.uiOwnerHash || '');
}

function returnCardBindingStamp(data) {
  try {
    if (sourceFingerprint(airBrowserSourceText(data.airPath)) !== data.sourceFingerprint) return null;
    if (data.uiOwner) return readBrowserUiBinding(data.airPath, data)?.uiOwnerHash || null;
    if (!data.ownerDef) return '';
    const owner = readBrowserOwner(data.airPath, data.ownerDef);
    return owner && !owner.dirty && sameBoundFile(owner.sffPath, data.sffPath) ? owner.defHash : null;
  } catch {
    return null;
  }
}

async function returnCardArchiveCurrent(data, archive, card) {
  if (card.section !== 'sprites') return true;
  const bytes = archive?.buffer;
  if (!data.sffPath || !Buffer.isBuffer(bytes) || !bytes.length) return false;
  const signal = AbortSignal.timeout(750);
  const timedOut = new Promise(resolve => signal.addEventListener('abort', () => resolve(false), { once: true }));
  const check = async () => {
    try {
      const initial = await fs.promises.stat(data.sffPath);
      if (signal.aborted || !initial.isFile() || initial.size !== bytes.length) return false;
      let offset = 0;
      for await (const chunk of fs.createReadStream(data.sffPath, { end: bytes.length - 1, signal })) {
        if (!chunk.equals(bytes.subarray(offset, offset + chunk.length))) return false;
        offset += chunk.length;
      }
      const current = await fs.promises.stat(data.sffPath);
      return offset === bytes.length && current.size === initial.size && current.ino === initial.ino &&
        current.mtimeMs === initial.mtimeMs && current.ctimeMs === initial.ctimeMs;
    } catch {
      return false;
    }
  };
  return Promise.race([check(), timedOut]);
}

async function returnToBrowserViewer(record, message = {}, isCurrent = () => !record.disposed) {
  const data = record.data, { airPath, sffPath, ownerDef, uiOwner, sourceFingerprint: fingerprint } = data;
  const action = Number.isSafeInteger(message.action) ? message.action : record.browserState?.action;
  const matches = Number.isSafeInteger(action) ? record.data.actions.filter(item => item.number === action) : [];
  if (Number.isSafeInteger(action) && matches.length !== 1) throw new Error('Choose one exact AIR Action before returning to the AIR Viewer.');
  const frames = matches[0]?.frames?.length || 0;
  const requestedFrame = message.frameIndex ?? (record.browserState?.action === action ? record.browserState.elementIndex : 0);
  if (frames && (!Number.isSafeInteger(requestedFrame) || requestedFrame < 0 || requestedFrame >= frames)) throw new Error('The selected AIR element changed. Choose a current element and try again.');
  const document = await currentAirDocument(record);
  if (!isCurrent() || !document || sourceFingerprint(document.getText()) !== fingerprint) throw new Error('The AIR source changed. Refresh the browser before returning to its Viewer.');
  const owner = ownerDef ? readBrowserOwner(airPath, ownerDef) : null;
  const ui = uiOwner ? readBrowserUiBinding(airPath, data) : null;
  const connected = proveBrowserConnectedAir(airPath, data);
  if (uiOwner && !ui) throw new Error('The saved Screenpack or lifebar DEF, AIR or SFF assignment changed. Reopen this Browser from its UI AIR Viewer.');
  if (ownerDef && (!owner || sffPath && (!owner.sffPath || fileKey(sffPath) !== fileKey(owner.sffPath)))) {
    throw new Error('The selected character DEF or its SFF assignment changed. Choose the current owner before returning.');
  }
  const version = document.version;
  let refusal = '';
  const sourceReturnGuard = () => {
    try {
      if (!isCurrent() || record.data !== data || record.airSourceAvailable === false ||
          (!document.isClosed && document.version !== version) || sourceFingerprint(airBrowserSourceText(airPath)) !== fingerprint) {
        refusal = 'The AIR source or browser binding changed before its Viewer selected the element.';
      } else if (ui && !readBrowserUiBinding(airPath, ui)) {
        refusal = 'The Screenpack or lifebar DEF or its SFF assignment changed before its Viewer selected the element.';
      } else if (connected && proveBrowserConnectedAir(airPath, data)?.stamp !== connected.stamp) {
        refusal = 'The parent character DEF changed before its connected AIR Viewer selected the element.';
      } else if (owner) {
        const currentOwner = readBrowserOwner(airPath, owner.defPath);
        const currentArchive = currentOwner?.sffPath ? fileKey(currentOwner.sffPath) : '';
        const expectedArchive = owner.sffPath ? fileKey(owner.sffPath) : '';
        if (currentOwner?.defHash !== owner.defHash || currentArchive !== expectedArchive) {
          refusal = 'The character DEF or its SFF assignment changed before its Viewer selected the element.';
        }
      }
    } catch {
      refusal = 'The AIR source became unavailable before its Viewer selected the element.';
    }
    return !refusal;
  };
  if (record.browserRole === 'right' && ownerDef && !uiOwner && matches.length && record.browserState?.primaryView === 'actions') {
    if (browserOwnerChangeBlocked(record)) throw new Error('Wait for the current AIR edit to finish.');
    const savedOwnerReason = 'Save or revert the character DEF before opening an Action in its AIR Viewer.';
    if (owner?.dirty) throw new Error(savedOwnerReason);
    const result = await require('./air_inspector_companion').navigateRightBrowserViewer(record, {
      action, frameIndex: frames ? requestedFrame : 0
    }, () => {
      if (record.browserState?.primaryView !== 'actions' || !sourceReturnGuard()) return false;
      if (readBrowserOwner(airPath, ownerDef)?.dirty) refusal = savedOwnerReason;
      return !refusal;
    });
    if (refusal || result) throw new Error(refusal || result);
    return true;
  }
  const selection = matches.length ? { action, ...(frames ? { frameIndex: requestedFrame } : {}) } : {};
  const viewerBinding = ui ? { uiOwner: ui.uiOwner, uiOwnerHash: ui.uiOwnerHash } :
    connected ? connectedAirState(connected) : owner ? { ownerDef: owner.defPath } : { forceChooseOwner: true };
  const opened = await vscode.commands.executeCommand('air.openAnimationPreview', vscode.Uri.file(airPath),
    { ...selection, ...viewerBinding, sourceReturnGuard,
      ...(record.browserRole === 'right' ? { rightBrowserSelectionOrigin: record.browserId } : {}) });
  if (refusal) throw new Error(refusal);
  return opened;
}

function browserOwnerChangeBlocked(record) {
  return record.mutationBusy || record.destinationApplyBusy || record.assistanceApplyBusy || record.pushCatalogBusy;
}

async function rebindAirBrowserOwner(record, ownerDef, options = {}, expectedHash) {
  const { data, browserRenderToken, bindingGeneration } = record;
  if (browserOwnerChangeBlocked(record)) throw new Error('Finish the current AIR edit before changing its DEF.');
  if (record.connectedAirPause) throw new Error('Resume the connected AIR Browser before changing its DEF.');
  const ui = options.uiOwner ? readBrowserUiBinding(data.airPath, options) : null;
  const owner = options.uiOwner ? null : readBrowserOwner(data.airPath, ownerDef);
  if (options.uiOwner && !ui) throw new Error('The saved Screenpack or lifebar DEF no longer provides this exact AIR/SFF binding.');
  if (!options.uiOwner && (!owner || expectedHash && owner.defHash !== expectedHash)) throw new Error('The selected character DEF no longer assigns this exact AIR.');
  if (options.requireSavedOwner && owner?.dirty) throw new Error('Save or revert the selected character DEF before reconnecting its AIR Browser.');
  const retained = await captureAirBrowserRetainedState(record);
  const next = { ...retained, primaryView: options.view || retained.primaryView,
    action: Number.isSafeInteger(options.action) ? options.action : retained.action,
    collisionElement: Number.isSafeInteger(options.elementIndex) ? options.elementIndex : retained.collisionElement,
    collisionGroup: options.collisionGroup || retained.collisionGroup, collisionSlot: options.collisionSlot ?? retained.collisionSlot,
    collisionMode: options.collisionMode || retained.collisionMode, referenceView: options.referenceView || retained.referenceView };
  const binding = ui ? { ...ui, ownerDef: null } : { ownerDef: owner.defPath };
  const loaded = await load(data.airPath, { ...options, ...binding, action: next.action, elementIndex: next.collisionElement,
    view: next.primaryView, referenceView: next.referenceView, collisionGroup: next.collisionGroup, collisionSlot: next.collisionSlot, collisionMode: next.collisionMode });
  const freshOwner = owner ? readBrowserOwner(data.airPath, owner.defPath) : null;
  if (record.disposed || record.data !== data || record.browserRenderToken !== browserRenderToken || record.bindingGeneration !== bindingGeneration || browserOwnerChangeBlocked(record) ||
      options.viewerOrigin && (!options.viewerOrigin.current() || options.viewerOrigin.sourceFingerprint && options.viewerOrigin.sourceFingerprint !== loaded.data.sourceFingerprint) ||
      (ui ? !readBrowserUiBinding(data.airPath, ui) : freshOwner?.defHash !== owner.defHash || options.requireSavedOwner && freshOwner.dirty)) {
    throw new Error('The Browser or its DEF changed while rebinding. Reopen it from the exact AIR Viewer.');
  }
  const sprites = verifiedSpriteHandoff(loaded.archive, options.spriteHandoff);
  if (sprites) loaded.data.initialSpriteSelection = sprites;
  return rebindAirBrowserRecord(record, loaded, { retainedState: next });
}

function suspendAirBrowserRecord(record, descriptor, reason, services = {}) {
  if(!record||record.disposed)return record;
  forgetSourceHandoffs(record);invalidateAirBrowserAuthorities(record);record.messageHandler?.dispose?.();record.bindingGeneration=Number(record.bindingGeneration||0)+1;record.unavailable=true;require('./viewer_browser_state').refreshBrowser('air',record);record.airSourceAvailable=false;unbindBrowserSession(record);record.entityIdentity=String(descriptor?.identity||descriptor?.id||'');
  const ownerFile=typeof descriptor?.ownerFile==='string'?path.resolve(descriptor.ownerFile):'',kind=String(descriptor?.kind||descriptor?.type||'workspace'),registry=services.contextRegistry||require('./authoring_context_registry');
  registry.registerAuthoringPanel(record.panel,{type:kind,key:ownerFile||record.entityIdentity||kind,label:String(descriptor?.label||kind),root:ownerFile?path.dirname(ownerFile):'',ownerDef:kind==='character'?ownerFile:'',files:ownerFile?[ownerFile]:[]});
  record.panel.title=`AIR Browser · ${String(descriptor?.label||'Unavailable')}`;record.panel.webview.html=(services.unavailableHtml||require('./entity_unavailable_view').entityUnavailableHtml)({surface:'air.browser',label:String(descriptor?.label||'Selected entity'),reason});return record;
}

function createAirBrowserRetargetAdapter(record, services = {}) {
  if(!record?.panel)throw new Error('AIR companion retargeting requires an attached browser record.');
  const resolveTargets=services.resolveTargets||require('./entity_target_resolver').resolveEntityTargets,stillCurrent=services.targetsStillCurrent||require('./entity_target_resolver').targetsStillCurrent,loader=services.load||load,rebind=services.rebind||rebindAirBrowserRecord,suspend=services.suspend||suspendAirBrowserRecord,fileSystem=services.fs||fs;
  const sourceStamp=filename=>sourceFingerprint(airBrowserSourceText(filename,services)),sffStamp=filename=>filename&&fileSystem.existsSync(filename)?hash(fileSystem.readFileSync(filename)):'';
  return{id:'air.browser',surfaceId:'air.browser',transferPinned:false,
    async supports(){return !record.disposed;},
    async prepare(transaction){
      if(record.disposed)return{ok:false,reason:'The AIR companion browser closed during switching.'};
      if(record.connectedAirPause)return{ok:false,reason:'The connected AIR Browser is paused to protect unapplied edits. Restore its assignment and reload the Browser before switching entities. If the assignment cannot be restored, close the Browser tab without applying its edits and reopen it from the current AIR Viewer.'};
      if(record.mutationBusy||record.destinationApplyBusy||record.assistanceApplyBusy)return{ok:false,reason:'Wait for the current AIR browser edit or Apply operation to finish.'};
      const retainedState=await captureAirBrowserRetainedState(record,services),capture=record.unavailable?{unavailable:true,descriptor:transaction.from,retainedState}:{unavailable:false,loaded:{data:record.data,archive:record.archive,references:{context:record.referenceContext,snapshot:{authorities:new Map(record.referenceAuthorities||[]),collisionAuthorities:new Map()},characterContext:{generation:record.characterContextGeneration,authorities:new Map(record.characterContextAuthorities||[]),projection:record.data?.characterCollisionContext}}},retainedState,targets:record.ownerTargets,sourceFingerprint:record.data?.sourceFingerprint||'',sffFingerprint:record.data?.sffPath?sffStamp(record.data.sffPath):''};
      if(transaction.to.kind!=='character')return{ok:true,capture,target:null,targetReason:'AIR Actions Browser is available only for a character with an assigned AIR file.',retainedState,recordGeneration:record.bindingGeneration};
      let targets;try{targets=resolveTargets(transaction.to,services);}catch(error){return{ok:true,capture,target:null,targetReason:error.message,retainedState,recordGeneration:record.bindingGeneration};}
      if(!targets.air?.available)return{ok:true,capture,target:null,targetReason:targets.air?.reason||'This character has no available AIR assignment.',retainedState,recordGeneration:record.bindingGeneration};
      const airPath=path.resolve(targets.air.filename),occupied=browserForRole(airPath,record.browserRole||'companion');if(occupied&&occupied!==record)return{ok:false,reason:browserConflict(record.browserRole)};
      const sffPath=targets.sff?.available?path.resolve(targets.sff.filename):'',destinationRetained=transaction.toState?.adapterRetainedState?.['air.browser']||record.retainedStates?.get(fileKey(airPath))||retainedState,loadOptions={ownerDef:path.resolve(transaction.to.ownerFile),sffPath,generation:Number(record.referenceContext?.generation||0)+1};let loaded;try{loaded=await loader(airPath,loadOptions);}catch(error){loaded=await (services.degradedLoad||degradedLoad)(airPath,loadOptions,error);}const targetState=safeAirBrowserRetainedState(loaded.data,destinationRetained);
      if(fileKey(loaded.data?.airPath)!==fileKey(airPath)||sffPath&&fileKey(loaded.data?.sffPath)!==fileKey(sffPath))return{ok:false,reason:'The AIR browser loader did not return the exact resolved AIR/SFF destination.'};
      return{ok:true,capture,target:{airPath,sffPath,loaded,targets,sourceFingerprint:loaded.data.sourceFingerprint,sffFingerprint:sffPath?sffStamp(sffPath):'',retainedState:targetState},retainedState,recordGeneration:record.bindingGeneration};
    },
    async validate(_transaction,prepared){
      if(record.disposed||record.bindingGeneration!==prepared.recordGeneration||record.mutationBusy||record.destinationApplyBusy||record.assistanceApplyBusy)return{ok:false,reason:'The AIR companion browser changed while switching.'};if(!prepared.target)return true;
      try{return sourceStamp(prepared.target.airPath)===prepared.target.sourceFingerprint&&(!prepared.target.sffPath||sffStamp(prepared.target.sffPath)===prepared.target.sffFingerprint)&&stillCurrent(prepared.target.targets,services)||{ok:false,reason:'The destination AIR, SFF, or exact DEF assignment changed while switching.'};}catch(_){return{ok:false,reason:'The destination AIR or SFF became unavailable while switching.'};}
    },
    async commit(transaction,prepared){
      if(record.disposed||record.bindingGeneration!==prepared.recordGeneration)throw new Error('The AIR companion browser changed before switching.');
      if(record.data?.airPath&&prepared.retainedState)record.retainedStates.set(fileKey(record.data.airPath),prepared.retainedState);
      if(!prepared.target)suspend(record,transaction.to,prepared.targetReason||'This entity has no applicable AIR resource.',services);else await rebind(record,prepared.target.loaded,{retainedState:prepared.target.retainedState,targets:prepared.target.targets},services);prepared.committed=true;
    },
    async rollback(transaction,prepared){
      if(!prepared?.committed||prepared.rolledBack)return;
      if(prepared.capture?.unavailable)suspend(record,transaction.from,'The prior entity has no applicable AIR resource.',services);
      else if(prepared.capture?.loaded){
        let loaded=prepared.capture.loaded;
        const {airPath,ownerDef,sffPath,uiOwner,uiOwnerHash}=loaded.data;
        const binding={ownerDef,sffPath,...connectedAirState(loaded.data),...(uiOwner?{uiOwner,uiOwnerHash}:{})};
        try { proveBrowserConnectedAir(airPath, binding); }
        catch (error) {
          suspend(record, transaction.from, error.message, services);
          prepared.rolledBack=true;
          return;
        }
        let refresh;
        try{refresh=sourceStamp(airPath)!==prepared.capture.sourceFingerprint||sffPath&&sffStamp(sffPath)!==prepared.capture.sffFingerprint||
          uiOwner&&!readBrowserUiBinding(airPath,binding);}
        catch(_){refresh=true;}
        try {
          if(refresh)loaded=await loader(airPath,binding);
          await rebind(record,loaded,{retainedState:prepared.capture.retainedState,targets:prepared.capture.targets},services);
        } catch (error) {
          if (!binding.connectedAirBinding) throw error;
          suspend(record, transaction.from, error.message, services);
        }
      }
      prepared.rolledBack=true;prepared.committed=false;
    }
  };
}

async function showInspector(record) {
  if (record.disposed) return;
  const request = crypto.randomBytes(16).toString('hex');
  let resolveShown, expectedRender;
  const shown = new Promise(resolve => { resolveShown = resolve; });
  const listener = record.panel.webview.onDidReceiveMessage(message => {
    if (message?.type === 'airInspectorShown' && message.browserRenderToken === expectedRender && message.request === request) resolveShown(true);
  });
  let timer;
  try {
    const show = () => {
      expectedRender = record.browserRenderToken;
      return postBrowserRender(record, { type: 'airInspectorShow', request }, expectedRender);
    };
    await show();
    const acknowledged = () => Promise.race([shown, new Promise(resolve => {
      timer = setTimeout(() => resolve(false), 1500);
    })]);
    if (await acknowledged() || record.disposed) return;
    clearTimeout(timer);
    // VS Code may restore the floating tab without a live webview document.
    renderBrowser(record);
    const rendererReady = await ensureFloatingBrowserReady(record);
    if (record.disposed) return;
    await show();
    if (await acknowledged() || rendererReady || record.disposed || record.destinationApplyBusy ||
        record.assistanceApplyBusy || record.mutationBusy) return;
    traceBrowserLifecycle('inspector.unacknowledged',{section:record.browserState?.primaryView,floating:record.floating===true});
  } finally {
    clearTimeout(timer);
    listener.dispose();
  }
}

async function ensureFloatingBrowserReady(record, retainedMove = false) {
  const waitForReady = () => Promise.race([
    record.browserReady,
    new Promise(resolve => setTimeout(() => resolve(false), 3000))
  ]);
  if (await waitForReady()) return true;
  if (record.disposed) return false;
  if (retainedMove) renderBrowser(record, true);
  else renderBrowser(record);
  return waitForReady();
}

async function captureBrowserMoveState(record, services = {}) {
  const { bindingGeneration, browserRenderToken, data } = record;
  const { cardFocus } = services;
  let liveCapture = false;
  let state = await captureAirBrowserRetainedState(record, services, () => { liveCapture = true; });
  // The native reveal can blur the old webview before its capture reply. A
  // later live card or control focus takes precedence over the click snapshot.
  if (cardFocus && !state.browserCardFocus && (!state.browserFocusId || state.browserFocusId === 'windowMode')) {
    const focus = retainedBrowserCardFocus(data, {...state, browserCardFocus: cardFocus});
    if (focus) state = Object.freeze({ ...state, browserCardFocus: focus });
  }
  return { bindingGeneration, browserRenderToken, sourceFingerprint: data.sourceFingerprint, liveCapture, state };
}

async function rehydrateMovedBrowser(record, state) {
  if (record.disposed || state.bindingGeneration !== record.bindingGeneration || state.browserRenderToken !== record.browserRenderToken ||
      state.sourceFingerprint !== record.data.sourceFingerprint) return null;
  const retained = Object.freeze({ ...state.state, floating: record.floating === true });
  record.retargetState = record.retainedState = retained;
  record.browserState = { ...record.browserState, primaryView: retained.primaryView, action: retained.action, elementIndex: retained.collisionElement,
    collisionGroup: retained.collisionGroup, collisionRecord: retained.collisionRecord, collisionSlot: retained.collisionSlot, collisionMode: retained.collisionMode };
  invalidateCollisionDestinationContext(record, true);
  clearCollisionEvidence(record);
  record.assistanceBoxLocks = [];
  record.latestAlignmentRequest = Number(record.latestAlignmentRequest || 0) + 1;
  renderBrowser(record, true);
  return ensureFloatingBrowserReady(record, true);
}

async function floatRecord(record, cardFocus, origin) {
  if (!record || record.floating || record.connectedAirPause) return;
  const renderToken = record.browserRenderToken;
  const ready = await Promise.race([record.browserReady || Promise.resolve(true), new Promise(resolve => setTimeout(() => resolve(false), 3000))]);
  if (record.disposed || record.browserRenderToken !== renderToken || record.connectedAirPause) {
    if (origin) throw new Error('The AIR Browser changed before it could float.');
    return;
  }
  if (!ready && origin) throw new Error('Wait for the AIR Browser to finish loading before floating it.');
  if (!ready) { record.panel.reveal(record.panel.viewColumn, false); return; }
  const moveState = await captureBrowserMoveState(record, { cardFocus });
  if (record.disposed || record.connectedAirPause) {
    if (origin) throw new Error('The AIR Browser changed before it could float.');
    return;
  }
  record.panel.reveal(record.panel.viewColumn, false);
  if (origin) {
    const { panel, data } = record;
    const current = () => !record.disposed && !record.connectedAirPause &&
      record.bindingGeneration === moveState.bindingGeneration && record.data === data &&
      record.browserRenderToken === renderToken && browserById(record.browserId) === record &&
      !browserOwnerChangeBlocked(record) && origin.current();
    const focused = () => {
      const target = exactPanelPlacement(panel, vscode.window, VIEW_TYPE);
      return Boolean(target && panel.active && panel.visible !== false &&
        vscode.window.tabGroups.activeTabGroup === target.group && target.group.activeTab === target.tab);
    };
    const deadline = Date.now() + 750;
    while (!focused() && current() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
    if (!focused() || !current()) throw new Error('The exact AIR Browser could not be focused. No editor was moved.');
    const draft = await require('./viewer_close').inspect(panel);
    if (!draft?.clean || draft.busy || !focused() || !current()) {
      throw new Error('Finish the current Browser edit and focus its tab before floating it. No editor was moved.');
    }
  }
  if (!origin) {
    const {focusBrowser,focusedBrowser}=require('./companion_browser_lifecycle');
    const panel=record.panel;
    const current=()=>!record.disposed && !record.connectedAirPause && record.panel===panel &&
      record.browserRenderToken===renderToken && record.bindingGeneration===moveState.bindingGeneration;
    if (!await focusBrowser(vscode,panel,VIEW_TYPE,current) || !current() || !focusedBrowser(vscode,panel,VIEW_TYPE)) {
      if (current()) void vscode.window.showWarningMessage('The AIR Browser could not be focused. No editor was moved.');
      return;
    }
  }
  if (await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow')===false) return;
  record.floating = true;require('./viewer_browser_state').refreshBrowser('air',record);
  // VS Code can move the WebviewPanel tab but drop its renderer document. Rehydrate
  // after the move and require the replacement document to announce readiness.
  if (await rehydrateMovedBrowser(record, moveState) === null && !record.disposed) {
    renderBrowser(record);
    await ensureFloatingBrowserReady(record);
  }
  if (record.disposed) return;
  if (!origin && require('./companion_browser_lifecycle').focusedBrowser(vscode,record.panel,VIEW_TYPE)) {
    record.minimumWidth.beginOpening();
    await record.minimumWidth.request();
  }
  await postBrowserRender(record, { type: 'windowMoved', floating: true });
  if (!origin && !record.disposed && require('./companion_browser_lifecycle').focusedBrowser(vscode,record.panel,VIEW_TYPE)) try { await vscode.commands.executeCommand('workbench.action.enableWindowAlwaysOnTop'); } catch (_) {}
}

function spriteReviewData(sffPath) { if (!sffPath) return {}; try { return require('./sff_viewer').readReviewData(sffPath).archive.sprites || {}; } catch (_) { return {}; } }
function browserSpriteBinding(airPath, options, inferred) {
  if (options.uiOwner) {
    const ui = readBrowserUiBinding(airPath, options);
    if (ui) return ui;
    return { sffPath: '', uiOwnerHash: options.uiOwnerHash || '',
      reason: 'The saved Screenpack or lifebar DEF must provide this exact fight-effects AIR/SFF assignment.' };
  }
  const assigned = options.ownerDef
    ? readBrowserOwner(airPath, options.ownerDef)
    : inferred;
  if (options.ownerDef && !assigned) return { sffPath: '', reason: 'The saved character DEF no longer assigns this AIR. Choose its active owner to connect sprites.' };
  const requested = typeof options.sffPath === 'string' ? options.sffPath : assigned?.sffPath;
  if (!options.ownerDef && !requested) return { sffPath: '', reason: 'The character DEF for this AIR is unresolved. Choose its owner to connect sprites.' };
  if (options.ownerDef && requested && (!assigned.sffPath || fileKey(requested) !== fileKey(assigned.sffPath))) {
    return { sffPath: '', reason: 'The requested SFF does not match the exact character DEF assignment.' };
  }
  if (options.savedSffPath && (!requested || fileKey(options.savedSffPath) !== fileKey(requested))) {
    return { sffPath: '', reason: 'The connected SFF assignment changed since this AIR Browser was saved. Reopen it from the AIR Viewer to use the current archive.' };
  }
  const sffPath = requested && fs.existsSync(requested) ? path.resolve(requested) : '';
  return { sffPath, reason: !sffPath && options.ownerDef ? 'The exact character DEF has no readable connected SFF.' : '' };
}

function browserSpriteArchive(airPath, options, inferred) {
  const binding = browserSpriteBinding(airPath, options, inferred);
  let reason = binding.reason;
  if (binding.sffPath) {
    try {
      const archive = readSff(binding.sffPath);
      return { ...binding, archive, spriteExplorer: buildSpriteExplorerModel(archive, spriteReviewData(binding.sffPath)) };
    } catch (error) { reason = `The connected SFF could not be read: ${error.message}`; }
  }
  const archive = { sprites: [], palettes: [], buffer: Buffer.alloc(0) };
  return { ...binding, sffPath: '', archive, spriteExplorer: { ...buildSpriteExplorerModel(archive), ...(reason ? { reason } : {}) } };
}

async function load(airPath, options = {}) {
  const connected = proveBrowserConnectedAir(airPath, options);
  if (connected) options = { ...options, ...connected };
  const referenceOwner = options.uiOwner ? null : options.ownerDef;
  const inferred = !options.uiOwner && (options.ownerDef === undefined || options.ownerDef === '') ? inferCharacterFiles(airPath) : null;
  const { sffPath, uiOwnerHash, archive, spriteExplorer } = browserSpriteArchive(airPath, options, inferred);
  if (connected && !sffPath) throw new Error('The exact connected AIR sprite archive could not be read.');
  const text = (await vscode.workspace.openTextDocument(airPath)).getText(), generation = Number(options.generation) || Date.now();
  if (connected && proveBrowserConnectedAir(airPath, options)?.stamp !== connected.stamp) {
    throw new Error('The parent character DEF changed while opening its connected AIR Browser.');
  }
  const references = buildReferences(airPath, text, generation, referenceOwner), characterContext = buildCharacterCollisionContext(airPath, generation, references.context.defPath || referenceOwner);
  const projection = { ...references.snapshot.publicUses, collisions: references.snapshot.publicCollisions };
  const data = buildModel(airPath, text, sffPath, projection, { ...options, uiOwnerHash, constantsPath: characterContext.projection?.sources?.constants?.filename || inferred?.constantsPath || '', ownerDef: connected?.ownerDef || references.context.defPath || '', characterCollisionContext: characterContext.projection });
  if (connected) data.connectedAirBindingKind = connected.kind;
  references.characterContext = characterContext;
  data.spriteExplorer = spriteExplorer;
  return { data, archive, references };
}
async function degradedLoad(airPath, options, failure) {
  const document = await vscode.workspace.openTextDocument(airPath), text = document.getText(), reason = `Advanced AIR browser evidence is unavailable: ${failure.message}`, generation = Number(options.generation) || Date.now(), unavailable = { available: false, reason, items: [], occurrences: [], issues: [], total: 0, exactTotal: 0, unresolvedTotal: 0 }, collisionUnavailable = { available: false, reason, items: [], total: 0 }, context = { airPath: path.resolve(airPath), airText: text, assignedSources: [], sources: [], inventoryComplete: false, generation, reason, defPath: options.ownerDef ? path.resolve(options.ownerDef) : '' }, snapshot = { authorities: new Map(), collisionAuthorities: new Map(), publicUses: unavailable, publicCollisions: collisionUnavailable }, characterContext = unavailableCharacterContext(reason, generation);
  const { sffPath, uiOwnerHash, archive, spriteExplorer } = browserSpriteArchive(airPath, options, null);
  const data = buildModel(airPath, text, sffPath, { ...unavailable, collisions: collisionUnavailable }, { ...options, uiOwnerHash, ownerDef: options.uiOwner ? '' : context.defPath, characterCollisionContext: characterContext.projection });
  data.spriteExplorer = spriteExplorer;
  return { data, archive, references: { context, snapshot, characterContext } };
}
function assignedAir(defPath) { try { const text = fs.readFileSync(defPath, 'utf8'), match = /^\s*(?:anim|air)\s*=\s*([^;\r\n]+)/im.exec(text); if (!match) return ''; return path.resolve(path.dirname(defPath), match[1].trim().replace(/^['"]|['"]$/g, '')); } catch (_) { return ''; } }
function verifiedSpriteHandoff(archive, handoff) {
  if (!handoff) return null;
  if (!archive?.filename || fileKey(archive.filename)!==fileKey(handoff.sffPath||'')) throw new Error('The AIR browser is connected to a different SFF. The marked sprite handoff was not used.');
  if(require('./air_sprite_explorer').spriteSourceRevision(archive)!==handoff.revision)throw new Error('The AIR browser has an older SFF snapshot. Refresh its Sprite Explorer before using this selection.');
  const fresh=readSff(archive.filename),selected=resolveSelectedSprites(fresh,handoff.selections,handoff.revision);
  if(selected.some(item=>item.physicalIndex>=require('./air_sprite_explorer').MAX_PUBLIC_SPRITES))throw new Error('The AIR Sprite Explorer shows only the first 4096 physical sprites. This marked selection includes an omitted sprite. Narrow the selection or use another AIR editing route.');
  return selected.map(item=>item.physicalIndex);
}
async function contextualAir(uri) { if (uri?.fsPath && /\.air$/i.test(uri.fsPath)) return uri.fsPath; const context = currentContext(), candidates = []; for (const file of context?.files || []) { if (/\.air$/i.test(file) && fs.existsSync(file)) candidates.push(file); if (/\.def$/i.test(file)) { const air = assignedAir(file); if (air && fs.existsSync(air)) candidates.push(air); } } if (context?.root && fs.existsSync(context.root)) for (const name of fs.readdirSync(context.root).filter((item) => /\.def$/i.test(item))) { const air = assignedAir(path.join(context.root, name)); if (air && fs.existsSync(air)) candidates.push(air); } const active = vscode.window.activeTextEditor?.document.fileName; if (active && /\.air$/i.test(active)) candidates.push(active); const unique = [...new Set(candidates.map((item) => path.resolve(item)))]; if (unique.length === 1) return unique[0]; if (unique.length > 1) { const picked = await vscode.window.showQuickPick(unique.map((filename) => ({ label: path.basename(filename), description: filename, filename })), { title: 'Open current character AIR Actions Browser' }); if (picked) return picked.filename; } return ''; }
function browserTitle(filename, role) { return `${path.basename(filename)} · ${role === 'right' ? 'AIR Right Browser' : 'AIR Actions Browser'}`; }
function browserConflict(role) { return `The destination ${role === 'right' ? 'AIR Right Browser' : 'AIR companion browser'} is already open.`; }
function sameBoundFile(left, right) {
  return !left && !right || typeof left === 'string' && typeof right === 'string' && Boolean(left && right && fileKey(left) === fileKey(right));
}
async function open(uri, options = {}) {
  const assetSourceCurrent = () => !options.assetSourceGuard || options.assetSourceGuard() === true;
  if (!assetSourceCurrent()) return null;
  if (options.viewerOrigin?.connectedAirBinding) options = { ...options, ...connectedAirState(options.viewerOrigin) };
  const requested = typeof uri?.fsPath === 'string' && path.isAbsolute(uri.fsPath) ? uri.fsPath : '';
  const exact = options.viewerOrigin?.airPath || (requested && (options.exclusiveCreate || options.uiOwner || options.ownerDef && readBrowserOwner(requested, options.ownerDef)) ? requested : '');
  if (options.assetSourceGuard && !exact) return null;
  let airPath = exact || await contextualAir(uri);
  if (!airPath) airPath = await chooseFileOrFolder({ title: 'Open AIR Actions Browser', filters: { 'IKEMEN/MUGEN animations': ['air'] }, extensions: ['air'] });
  if (!airPath) return;
  if (options.viewerOrigin && !options.viewerOrigin.current()) return null;
  if (!options.uiOwner && !Object.prototype.hasOwnProperty.call(options, 'ownerDef')) {
    let unavailable;
    const viewerBinding = require('./air_inspector_companion').activeBrowserOwnerBinding(airPath, reason => { unavailable = reason; });
    if (unavailable) {
      await vscode.window.showWarningMessage?.(unavailable);
      return null;
    }
    if (viewerBinding) options = { ...options, ...viewerBinding };
  }
  const connected = proveBrowserConnectedAir(airPath, options);
  if (connected) options = { ...options, ...connected };
  const browserRole = options.browserRole === 'right' ? 'right' : 'companion';
  const ui = options.uiOwner ? readBrowserUiBinding(airPath, options) : null;
  if (options.uiOwner) {
    if (browserRole === 'right') throw new Error('Use the existing AIR Browser and Inspector routes for Screenpack AIR.');
    if (!ui) throw new Error('Save or reopen the exact Screenpack or lifebar DEF before opening its AIR Browser.');
    options = { ...options, ...ui, ownerDef: null };
  }
  const requireCurrentUi = () => {
    if (ui && !readBrowserUiBinding(airPath, ui)) throw new Error('The Screenpack or lifebar DEF or its SFF assignment changed while opening the AIR Browser.');
  };
  const associated = browserRole === 'right' ? hostedRightBrowser(options.viewerOrigin?.panel, options.viewerOrigin?.airPath) : null;
  const old = browserForRole(airPath, browserRole);
  if (options.assetSourceGuard && old && (old.connectedAirPause ||
      !sameBoundFile(old.data.ownerDef, options.ownerDef) ||
      !sameBoundFile(old.data.sffPath, options.sffPath))) {
    throw new Error('The open AIR Browser belongs to another or unresolved owner. Finish or close it before opening these Actions.');
  }
  if (associated && associated !== old) {
    if (!options.exclusiveCreate) associated.panel.reveal();
    return null;
  }
  if (old && options.exclusiveCreate) return null;
  if (old) {
    if (old.connectedAirPause) {
      old.panel.reveal();
      return old;
    }
    const origin = options.viewerOrigin;
    const useDirectOwner = Boolean(old.data.connectedAirBinding && !connected && !ui && origin?.ownerDef && origin.sffPath &&
      sameBoundFile(origin.ownerDef, old.data.ownerDef) && sameBoundFile(origin.sffPath, old.data.sffPath) && origin.current());
    if (useDirectOwner || (connected && !sameBrowserConnectedAir(old.data, connected)) ||
        (ui && (!sameBrowserUiBinding(old.data, ui) || !sameBoundFile(old.data.sffPath, ui.sffPath))) ||
        (options.ownerDef && (!sameBoundFile(old.data.ownerDef, options.ownerDef) ||
        options.sffPath && !sameBoundFile(old.data.sffPath, options.sffPath)))) {
      try {
        if (useDirectOwner) {
          await rebindAirBrowserOwner(old, origin.ownerDef, { ...options, sffPath: origin.sffPath, requireSavedOwner: true });
        } else {
          await rebindAirBrowserOwner(old, options.ownerDef, options);
        }
      }
      catch (error) {
        if (options.spriteHandoff) throw error;
        old.panel.reveal();
        await postBrowserRender(old, { type: 'browserOwnerStatus', text: error.message });
        return old;
      }
      if (options.viewerOrigin && !options.viewerOrigin.current()) return null;
      old.panel.reveal();
      if (options.autoFloat) await floatRecord(old);
      return old;
    }
    let refreshed=false;
    if (old.airSourceAvailable === false) {
      if (!fs.existsSync(airPath)) { old.panel.reveal(); await old.panel.webview.postMessage({ type: 'status', text: 'This AIR source no longer exists. Open a valid AIR path.' }); return old; }
      old.airSourceAvailable = true;
      old.sourceHandoffsUnavailable = false;
      old.bindingGeneration++;
      await refreshRecord(old, { spriteHandoff: options.spriteHandoff, refreshSprites: true });
      refreshed = true;
    }
    if (options.ownerDef) old.referenceContext = { ...(old.referenceContext || {}), defPath: path.resolve(options.ownerDef) };
    const needsRefresh = Boolean(options.ownerDef || ui || options.spriteHandoff || options.occurrenceId || options.view === 'references');
    if(needsRefresh&&!refreshed){try{await refreshRecord(old,{spriteHandoff:options.spriteHandoff,refreshSprites:Boolean(options.ownerDef||ui||options.spriteHandoff)});refreshed=true;}catch(error){if(options.spriteHandoff)throw error;failClosedRecord(old,`References are stale because the requested view could not be refreshed: ${error.message}`);}}
    requireCurrentUi();
    if (!assetSourceCurrent()) return null;
    if (options.viewerOrigin && !options.viewerOrigin.current()) return null;
    if (options.viewerOrigin?.sourceFingerprint && options.viewerOrigin.sourceFingerprint !== old.data.sourceFingerprint) throw new Error('Refresh the owning AIR Viewer before opening its Browser. The AIR source changed.');
    if (options.occurrenceId) {
      const current = (old.data.references?.occurrences || []).find(item => item.id === options.occurrenceId);
      if (!current) { old.panel.reveal(); await old.panel.webview.postMessage({ type: 'status', text: 'That animation occurrence changed or disappeared. References were not retargeted.' }); return old; }
    }
    const handedSprites=refreshed?null:verifiedSpriteHandoff(old.archive,options.spriteHandoff);
    old.panel.reveal();
    if(!refreshed||!options.spriteHandoff)await old.panel.webview.postMessage({ type: 'selectAction', action: Number.isInteger(options.action) ? options.action : null, elementIndex: Number.isSafeInteger(options.elementIndex) ? options.elementIndex : undefined, collisionGroup: options.collisionGroup, collisionSlot: options.collisionSlot, collisionMode: options.collisionMode, primaryView: options.view, referenceView: options.referenceView, occurrenceId: options.occurrenceId || '', referenceScope: options.referenceScope });
    if(handedSprites)await old.panel.webview.postMessage({type:'spriteExplorerSelection',physicalIndexes:handedSprites});
    if (options.autoFloat) await floatRecord(old);
    return old;
  }
  let loaded;
  try { loaded = await load(airPath, options); }
  catch (error) { if (connected) throw error; loaded = await degradedLoad(airPath, options, error); }
  requireCurrentUi();
  if (!assetSourceCurrent() || options.viewerOrigin && !options.viewerOrigin.current()) return null;
  if (options.viewerOrigin?.sourceFingerprint && options.viewerOrigin.sourceFingerprint !== loaded.data.sourceFingerprint) throw new Error('Refresh the owning AIR Viewer before opening its Browser. The AIR source changed.');
  if (browserForRole(airPath, browserRole)) return open(vscode.Uri.file(airPath), options);
  const { data, archive, references } = loaded;
  // An ordinary character Right Browser starts with its connected sprites.
  // Leave the explicit-view flag clear so retained sections still win.
  if (browserRole === 'right' && options.viewerOrigin?.ownerDef && data.spriteExplorer?.available &&
      !data.forceInitialView && !data.initialOccurrence) {
    data.initialView = 'sprites';
  }
  const handedSprites=verifiedSpriteHandoff(archive,options.spriteHandoff);
  if(handedSprites)data.initialSpriteSelection=handedSprites;
  if (options.occurrenceId && !(references.snapshot.publicUses.occurrences || []).some(item => item.id === options.occurrenceId)) data.references = { available: false, reason: 'That animation occurrence changed or disappeared. References were not retargeted.', items: [], occurrences: [], issues: [], total: 0, exactTotal: 0, unresolvedTotal: 0 };
  let column = preferredViewerColumn(vscode.ViewColumn.Beside);
  if (browserRole === 'right' && options.viewerOrigin) {
    const ownerReady = await focusOwningAirViewer(options.viewerOrigin);
    if (browserForRole(airPath, browserRole)) return open(vscode.Uri.file(airPath), options);
    if (!ownerReady()) throw new Error('The owning AIR Viewer changed groups before its Right Browser could open.');
    column = vscode.ViewColumn.Beside;
  }
  const panel = trackViewerPanel(vscode.window.createWebviewPanel(VIEW_TYPE, browserTitle(airPath, browserRole), column, { enableScripts: true, retainContextWhenHidden: true }));
  let record;
  try { record = attach(panel, data, archive, references, null, null, browserRole); }
  catch (error) { panel.dispose(); throw error; }
  if (browserRole === 'right' && options.viewerOrigin) { record.rightViewerPanel = options.viewerOrigin.panel; record.rightViewerAir = options.viewerOrigin.airPath; }
  if (options.autoFloat) await floatRecord(record);
  return record;
}
// Only while the hosting Viewer still shows the file it opened this Right Browser from.
function hostedRightBrowser(panel, airPath) {
  return panel && airPath ? allBrowserRecords().find(record => record.browserRole === 'right' && record.rightViewerPanel === panel &&
    record.rightViewerAir && sameBoundFile(record.rightViewerAir, airPath) && !record.disposed && !record.unavailable) || null : null;
}
// The Viewer's Browser: its own Right Browser, else the companion (docked or floating). Either is used only when the
// Viewer's owner is proved current and the Browser shows that same AIR, DEF and SFF.
function sectionState(session) {
  const origin = !session.disposed && !session.unavailable && !session.transferPinned ?
    require('./air_inspector_companion').browserViewerOrigin(session.airPath, session.panel) : null;
  const owned = Boolean(origin && !origin.unresolvedOwner && origin.ownerDef && origin.current());
  const same = (left, right) => (!left && !right) || Boolean(left && right && sameBoundFile(left, right));
  const found = [hostedRightBrowser(session.panel, session.airPath), browserForRole(session.airPath, 'companion')]
    .filter(record => record && !record.disposed);
  const target = found.find(record => owned && !record.unavailable && !record.connectedAirPause && record.airSourceAvailable !== false &&
    same(record.data.airPath, session.airPath) && same(record.data.ownerDef, origin.ownerDef) && same(record.data.sffPath, origin.sffPath) &&
    (!record.data.sourceFingerprint || !origin.sourceFingerprint || record.data.sourceFingerprint === origin.sourceFingerprint)) || null;
  return { target, message: require('./air_section_relay').viewerState(session, target, found.length > 0) };
}
function publishSections(only) {
  for (const session of only ? [only] : require('./air_inspector_companion').viewerSessions()) {
    if (!session.disposed) void session.panel.webview?.postMessage?.(sectionState(session).message);
  }
}
function sectionCommand(session, message) {
  const relay = require('./air_section_relay');
  if (message.command === 'cancel') return relay.takePrepared(session.panel);
  const { target, message: state } = sectionState(session);
  if (message.command === 'prepare') return state.blocked ? undefined : relay.prepare(session, message.section);
  // The Browser's report, not this request, changes the recorded section.
  if (state.open && message.command === 'activate' && target.sections.some(section => section.id === message.section)) {
    void postBrowserRender(target, { type: 'showBrowserSection', section: message.section });
  } else if (state.open && message.command === 'reveal') target.panel.reveal(target.panel.viewColumn, true);
  publishSections(session);
}
// The open request has finished; drop an unused hint and tell the Viewer the outcome.
function sectionSettled(session) {
  require('./air_section_relay').takePrepared(session.panel);
  publishSections(session);
}

async function toggleRightBrowser(filename, ownerPanel) {
  const companion = require('./air_inspector_companion');
  const binding = companion.browserViewerOrigin(filename, ownerPanel);
  const prepared = require('./air_section_relay').takePrepared(ownerPanel, binding?.ownerContext);
  const restriction = ownerPanel || binding ? companion.rightBrowserUnavailableReason(ownerPanel || binding.panel) : '';
  if (restriction) {
    await vscode.window.showInformationMessage?.(restriction);
    return false;
  }
  if (!binding) {
    await vscode.window.showInformationMessage?.('Open the exact AIR Viewer and choose its current character DEF before opening Right Browser.');
    return false;
  }
  const hosted = hostedRightBrowser(binding.panel, binding.airPath);
  const right = hosted || browserForRole(binding.airPath, 'right');
  if (right) {
    // This Viewer's own Right Browser may now show another connected file; otherwise the binding must match.
    const switchedHere = hosted && !sameBoundFile(hosted.data.airPath, binding.airPath);
    if (!switchedHere && (!sameBoundFile(binding.ownerDef, right.data.ownerDef) || !sameBoundFile(binding.sffPath, right.data.sffPath) ||
        (right.rightViewerPanel !== binding.panel && companion.isViewerPanelLive(right.rightViewerPanel, binding.airPath)))) {
      await vscode.window.showInformationMessage?.('Another AIR Viewer’s Right Browser is open.');
      return false;
    }
    const generation = right.bindingGeneration;
    if (!await prepareViewerClose([right.panel], vscode) || !binding.current() || browserById(right.browserId) !== right || right.bindingGeneration !== generation) return false;
    right.panel.dispose();
    return true;
  }
  try {
    const origin = await companion.captureBrowserViewerSelection(binding);
    if (!origin) throw new Error('The current AIR Viewer selection is not ready. Try Right Browser again.');
    const opened = await open(vscode.Uri.file(origin.airPath), {
      browserRole: 'right', viewerOrigin: origin, ownerDef: origin.ownerDef, sffPath: origin.sffPath,
      action: origin.action, elementIndex: origin.elementIndex, exclusiveCreate: true,
      ...(prepared ? { view: prepared } : {})
    });
    if (!opened && !origin.current()) throw new Error('The owning AIR Viewer changed before its Right Browser could open.');
    return opened || false;
  } catch (error) {
    await vscode.window.showInformationMessage?.(error.message);
    return false;
  }
}
async function toggle(uri) { const airPath = await contextualAir(uri); if (airPath) { const record = browserForRole(airPath, 'companion'); if (record) { record.panel.dispose(); return { closed: true }; } } return open(uri, { autoFloat: true }); }
function browserSnapshot(filename){return browserForRole(filename,'companion');}
async function browseLists(uri) {
  try {
    let airPath = await contextualAir(uri);
    if (!airPath) airPath = await chooseFileOrFolder({ title: 'Open AIR Lists / Thumbnails', filters: { 'IKEMEN/MUGEN animations': ['air'] }, extensions: ['air'] });
    if (!airPath) return;
    const existing = browserForRole(airPath, 'companion');
    return await open(vscode.Uri.file(airPath), { view: 'actions', autoFloat: !existing });
  } catch (error) {
    await vscode.window.showErrorMessage(`AIR Lists / Thumbnails could not open: ${error.message}`);
    return null;
  }
}

async function openFromAirViewer(origin, { floating = false } = {}) {
  if (!origin?.current() || origin.unresolvedOwner) return false;
  let record = browserForRole(origin.airPath, 'companion');
  if (record) {
    // Focusing the exact, already open companion must retain its page and drafts.
    // A stale or differently owned companion is left in place for its owner.
    if (record.connectedAirPause || record.airSourceAvailable === false ||
        !sameBoundFile(record.data.ownerDef, origin.ownerDef) || !sameBoundFile(record.data.sffPath, origin.sffPath) ||
        record.data.sourceFingerprint !== origin.sourceFingerprint ||
        (Boolean(record.data.connectedAirBinding || origin.connectedAirBinding) && !sameBrowserConnectedAir(record.data, origin))) {
      throw new Error('The open AIR Browser has a different or stale binding. Return to it before opening another view.');
    }
    record.panel.reveal(record.panel.viewColumn, false);
  } else {
    record = await open(vscode.Uri.file(origin.airPath), {
      viewerOrigin: origin, ownerDef: origin.ownerDef, sffPath: origin.sffPath,
      action: origin.action, elementIndex: origin.elementIndex, view: 'actions', exclusiveCreate: true
    });
  }
  if (!record || !origin.current()) return false;
  if (floating) await floatRecord(record, undefined, origin);
  return record;
}
function traceBrowserLifecycle(phase,fields={}){
  const entry={time:new Date().toISOString(),pid:process.pid,phase,...fields};const line=JSON.stringify(entry);console.info('[IKEMaker AIR Browser] '+line);
  const folder=extensionContext?.logUri?.fsPath;if(folder)try{fs.mkdirSync(folder,{recursive:true});fs.appendFile(path.join(folder,'air-browser-lifecycle.jsonl'),line+'\n',()=>{});}catch(_){}
}
function restore(panel,state){
  panel.webview.options={enableScripts:true};
  const ticket=require('./air_browser_restore_lifecycle').deferAirBrowserRestore(panel,state,()=>restoreInPlace(panel,state,ticket),{trace:traceBrowserLifecycle});
  return Promise.resolve();
}
async function restoreInPlace(panel, state, lifecycle) {
  const airPath = state?.airPath;
  const role = state?.browserRole === 'right' ? 'right' : 'companion';
  const id = persistedBrowserId(state);
  const conflictingPanel = () => [browserForRole(airPath, role), id && browserById(id)]
    .some(record => record?.panel && record.panel !== panel);
  const discardConflict = () => {
    traceBrowserLifecycle('hydrate.conflict', { role, duplicateId: Boolean(id && browserById(id)?.panel !== panel && browserById(id)) });
    if (!reportedRestoreConflict) {
      reportedRestoreConflict = true;
      void vscode.window.showInformationMessage?.('VS Code restored a duplicate AIR Browser tab. The existing Browser was kept.');
    }
    return panel.dispose();
  };
  try {
    if (!airPath || !fs.existsSync(airPath)) return panel.dispose();
    if (conflictingPanel()) return discardConflict();
    panel.webview.options = { enableScripts: true };
    panel.webview.html = protect('<!doctype html><html><head><meta charset="utf-8"></head><body><main role="status">Restoring AIR Browser… Reconnecting the source and saved section.</main></body></html>');
    traceBrowserLifecycle('hydrate.wait-settle');
    await waitForWorkbenchRestoreSettled(vscode);
    traceBrowserLifecycle('hydrate.settled');
    if (lifecycle?.disposed) return;
    if (conflictingPanel()) return discardConflict();
    trackViewerPanel(panel);
    const options = {
      action: state.action, elementIndex: state.collisionElement, collisionGroup: state.collisionGroup,
      collisionRecord: state.collisionRecord, collisionSlot: state.collisionSlot, collisionMode: state.collisionMode,
      transformState: { scaleX: state.transformScaleX, scaleY: state.transformScaleY, angle: state.transformAngle,
        pivotPreset: state.transformPivotPreset, pivotX: state.transformPivotX, pivotY: state.transformPivotY },
      propertyState: { family: state.propertyFamily, kind: state.propertyKind, attr: state.propertyAttr, time: state.propertyTime,
        ownerGroup: state.propertyOwnerGroup, check: state.propertyCheck, require: state.propertyRequire, player: state.propertyPlayer,
        projectileListIndex: state.propertyProjectileIndex, playerno: state.propertyPlayerNo, playerid: state.propertyPlayerId,
        slot: state.propertySlot, stack: state.propertyStack, advancedOpen: state.propertyAdvancedOpen },
      assistanceState: cleanAssistanceState(state.assistanceState), view: state.primaryView, referenceView: state.referenceView,
      ownerDef: state.uiOwner ? null : state.ownerDef || null, savedSffPath: state.sffPath || '', ...connectedAirState(state),
      ...(state.uiOwner ? { uiOwner: state.uiOwner, uiOwnerHash: state.uiOwnerHash || '' } : {})
    };
    let loaded;
    traceBrowserLifecycle('hydrate.load-start');
    try { loaded = await load(airPath, options); }
    catch (error) {
      if (options.connectedAirBinding != null) throw error;
      traceBrowserLifecycle('hydrate.load-fallback', { error: error?.message });
      loaded = await degradedLoad(airPath, options, error);
    }
    traceBrowserLifecycle('hydrate.load-finished');
    if (lifecycle?.disposed) return;
    if (conflictingPanel()) return discardConflict();
    const old = browserForRole(airPath, role);
    if (old) traceBrowserLifecycle('hydrate.existing-session', { samePanel: old.panel === panel });
    const record = attach(panel, loaded.data, loaded.archive, loaded.references, old, state, role);
    traceBrowserLifecycle('hydrate.attached', { section: record.browserState?.primaryView });
    record.floating = state.floating === true;
    require('./viewer_browser_state').refreshBrowser('air', record);
    if (record.floating) {
      // VS Code can defer the floating renderer until deserializeWebviewPanel returns.
      setTimeout(async () => {
        if (record.disposed) return;
        try {
          await ensureFloatingBrowserReady(record);
          if (record.disposed || !record.floating || record.panel !== panel ||
              !require('./companion_browser_lifecycle').focusedBrowser(vscode,panel,VIEW_TYPE)) return;
          record.minimumWidth.beginOpening();
          await record.minimumWidth.request();
        } catch (error) { if (!record.disposed) console.warn('AIR Browser floating restore:', error); }
      }, 0);
    }
    return record;
  } catch (error) {
    if (lifecycle?.disposed) return;
    const record = browserForRole(airPath, role);
    if (record?.panel === panel) unbindBrowserSession(record);
    traceBrowserLifecycle('hydrate.failed', { error: error?.message || String(error) });
    panel.webview.html = protect('<!doctype html><html><head><meta charset="utf-8"></head><body><main role="alert">AIR Browser could not restore. Close this tab and reopen AIR Lists / Thumbnails. Your AIR source has not been changed.</main></body></html>');
    vscode.window.showErrorMessage?.('AIR Browser restore failed: ' + (error?.message || String(error)));
  }
}
function selectAction(airPath, action, marked, anchor, browserBinding) {
  const record = browserForRole(airPath, 'companion');
  if (!record || record.disposed || record.unavailable || record.connectedAirPause) return false;
  if (browserBinding && (record.airSourceAvailable === false || browserBinding.unresolvedOwner === true ||
      !browserBinding.sourceFingerprint || browserBinding.sourceFingerprint !== record.data.sourceFingerprint ||
      !sameBoundFile(browserBinding.ownerDef, record.data.ownerDef) || !sameBoundFile(browserBinding.sffPath, record.data.sffPath) ||
      !sameBrowserUiBinding(browserBinding, record.data) ||
      (record.data.uiOwner && !readBrowserUiBinding(record.data.airPath, record.data)))) return false;
  void postBrowserRender(record, { type: 'selectAction', action: Number(action), marked, anchor });
  return true;
}
function hasSession(airPath) { return hasAirBrowserSession(airPath); }
function focusActionsBrowser(uri) {
  const filename = typeof uri === 'string' ? uri : uri?.fsPath || uri?.path || vscode.window?.activeTextEditor?.document?.fileName || '';
  const route = filename ? sourceHandoffs.get(fileKey(filename)) : null, handoff = liveSourceHandoff(route);
  if (handoff) { handoff.panel.reveal(handoff.panel.viewColumn, false); void handoff.panel.webview?.postMessage?.({ type: 'restoreSourceFocus' }); return true; }
  if (!uri || route || !filename || !/\.air$/i.test(filename)) return false;
  const record = defaultBrowserForAir(filename);
  if (!record) return false;
  record.panel.reveal(record.panel.viewColumn, false);
  void record.panel.webview?.postMessage?.({ type: 'restoreSourceFocus' });
  return true;
}
async function reopenActionsBrowser(uri) {
  const source = typeof uri === 'string' ? uri : uri?.fsPath || uri?.path || '';
  const route = source && sourceHandoffs.get(fileKey(source));
  const details = sourceHandoffDetails(uri);
  if (!details?.origin) return false;
  if (details.available) return focusActionsBrowser(uri);
  const options = details.browserId ? { browserRole: details.browserRole, ownerDef: details.ownerDef || null,
    savedSffPath: details.sffPath, exclusiveCreate: true, ...connectedAirState(details),
    ...(details.uiOwner ? { uiOwner: details.uiOwner, uiOwnerHash: details.uiOwnerHash } : {}) } : {};
  if (details.browserRole === 'right') {
    const origin = require('./air_inspector_companion').browserViewerOrigin(details.origin);
    if (origin && fileKey(origin.ownerDef || '.') === fileKey(details.ownerDef || '.') && fileKey(origin.sffPath || '.') === fileKey(details.sffPath || '.')) options.viewerOrigin = origin;
  }
  const record = await open(vscode.Uri.file(details.origin), { ...options, autoFloat: false });
  if (!record || fileKey(record.data?.airPath || '') !== details.origin) return false;
  if (details.browserId) {
    if (sourceHandoffs.get(fileKey(source)) !== route ||
        (record.data.ownerDef ? fileKey(record.data.ownerDef) : '') !== (details.ownerDef ? fileKey(details.ownerDef) : '') ||
        (record.data.sffPath ? fileKey(record.data.sffPath) : '') !== (details.sffPath ? fileKey(details.sffPath) : '') ||
        !sameBrowserUiBinding(record.data, details) || !sameBrowserConnectedAir(record.data, details)) {
      record.panel.dispose();
      return false;
    }
    rememberSourceHandoff(source, record, { start: { line: details.line } });
  } else notifySourceHandoffChanged(source, true);
  record.panel.reveal(record.panel.viewColumn, false);
  return true;
}
async function closeSourceAndReturn(uri, services = {}) {
  const window = services.window || vscode.window, commands = services.commands || vscode.commands;
  const filename = typeof uri === 'string' ? uri : uri?.fsPath || uri?.path || window?.activeTextEditor?.document?.fileName || '';
  const key = filename ? fileKey(filename) : '', route = sourceHandoffs.get(key), record = liveSourceHandoff(route), active = window?.activeTextEditor;
  if (!record || !active?.document || fileKey(active.document.fileName) !== fileKey(filename)) return false;
  sourceCloseInProgress.add(key);
  try { await commands.executeCommand('workbench.action.closeActiveEditor'); }
  finally { sourceCloseInProgress.delete(key); }
  const stillActive = window?.activeTextEditor;
  if (stillActive?.document && fileKey(stillActive.document.fileName) === fileKey(filename)) {
    await updateSourceReturnContext(stillActive);
    return false;
  }
  // The document-close event normally removes this route while the close
  // command is pending. Clear it here as well so a host that dispatches the
  // event later cannot focus the browser a second time.
  const remaining = sourceHandoffs.get(key);
  if (remaining && remaining !== route || liveSourceHandoff(route) !== record) return false;
  if (remaining) forgetSourceHandoff(filename);
  record.panel.reveal(record.panel.viewColumn, false);
  await record.panel.webview?.postMessage?.({ type: 'restoreSourceFocus' });
  await updateSourceReturnContext(window?.activeTextEditor);
  return true;
}
async function returnToActionsBrowser(uri) {
  const handoff = sourceHandoffRecord(uri);
  if (handoff) { handoff.panel.reveal(handoff.panel.viewColumn, false); return { focused: true, opened: false }; }
  if (focusActionsBrowser(uri)) return { focused: true, opened: false };
  const record = await open(uri, { autoFloat: false });
  return record ? { focused: false, opened: true } : { focused: false, opened: false };
}
function browserUsesArchiveOrOwner(record, filename) {
  const key = fileKey(filename);
  return [record.boundSffPath, record.data.sffPath, record.data.ownerDef, record.data.uiOwner].some(candidate => candidate && fileKey(candidate) === key) ||
    connectedAirUsesDef(record.data, key);
}
function connectedAirUsesDef(data, key) {
  const binding = data?.connectedAirBinding;
  if (!binding) return false;
  const parents = binding.ownerDef ? [binding.ownerDef] : data.ownerDefs;
  return [data.ownerDef, ...parents].some(candidate => candidate && fileKey(candidate) === key);
}
function recordUsesFile(record, filename) {
  if (!filename || !record?.data) return false;
  const key = fileKey(filename), same = candidate => Boolean(candidate) && key === fileKey(candidate);
  return browserUsesArchiveOrOwner(record, filename) || same(record.data.airPath) || same(record.data.constantsPath) ||
    same(record.referenceContext?.defPath) || (record.referenceContext?.assignedSources || []).some(same);
}
function showConnectedAirRecovery(record, reason, canReload = false) {
  return postBrowserRender(record, { type: 'connectedAirRecoveryStatus', reason, canReload });
}
function pauseConnectedAir(record, error) {
  if (!record.connectedAirPause) {
    const source = fileKey(record.data.airPath);
    const handoff = sourceHandoffs.get(source);
    const document = vscode.workspace?.textDocuments?.find(item => !item.isClosed && fileKey(item.fileName) === source);
    const exactAirHandoff = document && liveSourceHandoff(handoff) === record && handoff.origin === source &&
      handoff.sourceFingerprint === record.data.sourceFingerprint && sourceFingerprint(document.getText()) === handoff.sourceFingerprint
      ? { handoff, document } : null;
    record.connectedAirPause = { pending: false, exactAirHandoff };
    record.bindingGeneration++;
    record.airSourceAvailable = false;
    invalidateAirBrowserAuthorities(record);
    forgetSourceHandoffs(record);
  }
  return showConnectedAirRecovery(record, error.message);
}
function connectedAirRecoveryProof(record) {
  const { airPath, ownerDef, sffPath } = record.data;
  const proof = proveBrowserConnectedAir(airPath, record.data);
  const archive = browserSpriteArchive(airPath, { ownerDef, savedSffPath: sffPath }, null);
  if (!archive.sffPath) throw new Error(archive.spriteExplorer.reason || 'The exact connected AIR sprite archive could not be read.');
  return { stamp: proof.stamp, archive };
}
async function recoverConnectedAir(record, explicit = false) {
  const pause = record.connectedAirPause;
  if (!pause || pause.pending || record.disposed || record.unavailable) return;
  pause.pending = true;
  const ready = 'The connected AIR binding is valid again. Reload to use it. Reloading can discard unapplied Browser edits.';
  try {
    const available = connectedAirRecoveryProof(record);
    if (browserOwnerChangeBlocked(record)) return await showConnectedAirRecovery(record, 'Wait for the interrupted AIR edit to finish, then reload the connected Browser.', true);
    if (explicit) {
      const choice = 'Reload and discard unapplied Browser edits';
      if (await vscode.window.showWarningMessage?.(ready, { modal: true }, choice) !== choice) return;
    }
    let capture;
    const retained = await captureAirBrowserRetainedState(record, { connectedAirRecovery: true }, response => { capture = response; });
    if (record.disposed || record.connectedAirPause !== pause) return;
    const current = connectedAirRecoveryProof(record);
    if (current.stamp !== available.stamp || browserOwnerChangeBlocked(record)) return await showConnectedAirRecovery(record, ready, true);
    if (!explicit && (capture?.untouched !== true || capture.busy !== false || Object.keys(retained.airInspectorDrafts || {}).length || retained.alignmentDeltaDraft || retained.spriteDialogDraft)) {
      return await showConnectedAirRecovery(record, ready, true);
    }
    record.retainedState = explicit ? { ...retained, airInspectorDraftContext: '', airInspectorDrafts: {}, alignmentDeltaDraft: null, spriteDialogDraft: null } : retained;
    if (record.retargetState) record.retargetState = record.retainedState;
    await refreshRecord(record, { passiveRefresh: true, connectedResume: pause, recoveredArchive: current.archive });
  } catch (error) {
    if (!record.disposed && record.connectedAirPause === pause) await showConnectedAirRecovery(record, error.message);
  } finally {
    pause.pending = false;
  }
}
async function refreshRecord(record, options = {}) {
  if (record.disposed || record.unavailable) return;
  const { airPath, ownerDef, uiOwner, uiOwnerHash, sffPath, spriteExplorer: previousSprites } = record.data;
  let connected;
  try { connected = proveBrowserConnectedAir(airPath, record.data); }
  catch (error) { return pauseConnectedAir(record, error); }
  if (record.connectedAirPause && options.connectedResume !== record.connectedAirPause) return recoverConnectedAir(record);
  const airText = airBrowserSourceText(airPath);
  const generation = Number(record.referenceContext?.generation || 0) + 1;
  const references = buildReferences(airPath, airText, generation, uiOwner ? null : ownerDef || null);
  const characterContext = buildCharacterCollisionContext(airPath, generation, uiOwner ? null : ownerDef || null);
  const nativeArchive = record.boundSffPath || sffPath;
  const archiveOptions = uiOwner ? { uiOwner, uiOwnerHash, savedSffPath: nativeArchive } :
    ownerDef ? { ownerDef, savedSffPath: nativeArchive } : { sffPath: nativeArchive };
  const needsArchiveRefresh = options.refreshSprites || uiOwner && !readBrowserUiBinding(airPath, record.data);
  const boundArchive = options.recoveredArchive || (needsArchiveRefresh ? browserSpriteArchive(airPath, archiveOptions, null) : null);
  if (connected && boundArchive && !boundArchive.sffPath) {
    return pauseConnectedAir(record, new Error(boundArchive.spriteExplorer.reason || 'The exact connected AIR sprite archive could not be read.'));
  }
  const nextSff = boundArchive ? boundArchive.sffPath : sffPath;
  const archive = boundArchive?.archive || record.archive;
  const spriteExplorer = boundArchive?.spriteExplorer || previousSprites || buildSpriteExplorerModel(archive, spriteReviewData(nextSff));
  const state = record.browserState || {};
  const data = buildModel(airPath, airText, nextSff, { ...references.snapshot.publicUses, collisions: references.snapshot.publicCollisions }, {
    constantsPath: characterContext.projection?.sources?.constants?.filename || record.data.constantsPath || '',
    ownerDef, uiOwner, uiOwnerHash, ...connectedAirState(record.data), characterCollisionContext: characterContext.projection,
    action: options.alignmentContinuation?.base?.action ?? state.action,
    elementIndex: options.alignmentContinuation?.base?.elementIndex ?? state.elementIndex,
    collisionGroup: state.collisionGroup, collisionRecord: state.collisionRecord, collisionSlot: state.collisionSlot,
    collisionMode: state.collisionMode, transformState: state.transformState, propertyState: state.propertyState,
    assistanceState: state.assistanceState, alignmentContinuation: options.alignmentContinuation, view: state.primaryView
  });
  if (connected) data.connectedAirBindingKind = connected.kind;
  data.spriteExplorer = spriteExplorer;
  if (options.spriteHandoff) {
    data.initialSpriteSelection = verifiedSpriteHandoff(archive, options.spriteHandoff);
    data.initialView = 'sprites';
    record.browserState.primaryView = 'sprites';
  }
  invalidateAirBrowserAuthorities(record);
  record.referenceContext = references.context;
  record.referenceAuthorities = new Map([...references.snapshot.authorities, ...references.snapshot.collisionAuthorities]);
  record.characterContextGeneration = generation;
  record.characterContextAuthorities = new Map(characterContext.authorities);
  record.archive = archive;
  if (boundArchive) {
    record.boundSffPath = nativeArchive || nextSff;
    record.byKey = new Map(archive.sprites.map(sprite => [`${sprite.group},${sprite.number}`, sprite]));
  }
  record.data = data;
  const retained = record.retargetState || record.retainedState;
  if (retained) {
    record.retainedState = safeAirBrowserRetainedState(data, retained);
    if (record.retargetState) record.retargetState = record.retainedState;
  }
  if (options.connectedResume) {
    record.connectedAirPause = null;
    record.airSourceAvailable = true;
    record.sourceHandoffsUnavailable = false;
  }
  renderBrowser(record, false, options.passiveRefresh);
  if (options.connectedResume) {
    const { handoff, document } = options.connectedResume.exactAirHandoff || {};
    if (handoff && sourceHandoffs.get(fileKey(airPath)) === handoff &&
        !document.isClosed && vscode.workspace?.textDocuments?.includes(document) &&
        handoff.sourceFingerprint === data.sourceFingerprint &&
        sameBoundFile(handoff.ownerDef, data.ownerDef) && sameBoundFile(handoff.sffPath, data.sffPath) &&
        sameBrowserConnectedAir(handoff, data)) {
      rememberSourceHandoff(airPath, record, { start: { line: handoff.line } });
    } else {
      notifySourceHandoffChanged(airPath, true);
    }
  }
}
function failClosedRecord(record, reason, passiveRefresh = false) { invalidateCollisionQueryConditionReview(record); const generation = Number(record.referenceContext?.generation || 0) + 1; record.referenceAuthorities = new Map(); record.consumedReferences = new Set(); record.characterContextGeneration = generation; record.characterContextAuthorities = new Map(); record.consumedCharacterContextRoutes = new Set(); record.collisionEpoch = Number(record.collisionEpoch || 0) + 1; record.assistanceEpoch = Number(record.assistanceEpoch || 0) + 1; record.assistanceBoxLocks = []; revokeCollisionAssistanceReview(record); record.transformEpoch = Number(record.transformEpoch || 0) + 1; record.propertyEpoch = Number(record.propertyEpoch || 0) + 1; record.runtimeControllerEpoch = Number(record.runtimeControllerEpoch || 0) + 1; record.destinationEpoch = Number(record.destinationEpoch || 0) + 1; revokeCollisionDestinationApply(record); record.latestCollisionRequest = Number(record.latestCollisionRequest || 0) + 1; record.latestAssistanceRequest = Number(record.latestAssistanceRequest || 0) + 1; record.collisionGeneration = Number(record.collisionGeneration || 0) + 1; record.collisionAuthorities = new Map(); record.consumedCollisionRoutes = new Set(); record.hitRegionAuthorities = new Map(); record.consumedHitRegionRoutes = new Set(); record.referenceContext = { ...(record.referenceContext || {}), generation, inventoryComplete: false, reason }; record.data = { ...record.data, references: { available: false, reason, items: [], occurrences: [], issues: [], total: 0, exactTotal: 0, unresolvedTotal: 0 }, characterCollisionContext: { available: false, status: 'unavailable', reason, cards: [], omissions: { constants: 0, def: 0 }, localOmitted: 0, generation } }; renderBrowser(record, false, passiveRefresh); }
async function refreshAffected(filenames, records = allBrowserRecords()) {
  const files = (filenames || []).map(item => typeof item === 'string' ? item : item?.fsPath).filter(Boolean);
  await Promise.all([...records.values()].map(async record => {
    if (record.disposed || record.unavailable || record.airSourceAvailable === false && !record.connectedAirPause || !files.some(filename => recordUsesFile(record, filename))) return;
    try { await refreshRecord(record, { passiveRefresh: true, refreshSprites: files.some(filename => browserUsesArchiveOrOwner(record, filename)) }); }
    catch (error) {
      if (record.unavailable) return;
      if (record.data.connectedAirBinding) return pauseConnectedAir(record, error);
      failClosedRecord(record, `References are stale because a source could not be refreshed: ${error.message}`, true);
      await postBrowserRender(record, { type: 'status', text: record.data.references.reason });
    }
  }));
}
function invalidateRemovedAirRecords(records, filenames, reason) {
  const keys = new Set((filenames || []).map(item => typeof item === 'string' ? item : item?.fsPath).filter(Boolean).map(fileKey));
  const invalidated = new Set();
  for (const record of records.values()) {
    if (record.disposed || record.unavailable || !record.data?.airPath || !keys.has(fileKey(record.data.airPath))) continue;
    record.airSourceAvailable = false;
    forgetSourceHandoffs(record);
    failClosedRecord(record, reason);
    invalidated.add(record);
    void postBrowserRender(record, { type: 'status', text: reason });
  }
  return invalidated;
}
async function handleDeletedFiles(files) {
  const records = allBrowserRecords();
  const invalidated = invalidateRemovedAirRecords(records, files, 'The AIR source was deleted. Collision and reference routes were invalidated.');
  return refreshAffected(files, records.filter(record => !invalidated.has(record)));
}
async function handleRenamedFiles(files) {
  const records = allBrowserRecords(), oldFiles = (files || []).map(item => item.oldUri);
  const allFiles = (files || []).flatMap(item => [item.oldUri, item.newUri]);
  const invalidated = invalidateRemovedAirRecords(records, oldFiles, 'The AIR source was renamed. Reopen it at the new path before using collision or reference routes.');
  return refreshAffected(allFiles, records.filter(record => !invalidated.has(record)));
}
async function refreshCapabilityReferences(records = allBrowserRecords(), refresh = refreshRecord) {
  await Promise.all([...records.values()].map(async record => {
    if (record.disposed || record.unavailable || record.airSourceAvailable === false) return;
    record.referenceAuthorities = new Map();
    record.consumedReferences = new Set();
    record.characterContextAuthorities = new Map();
    record.consumedCharacterContextRoutes = new Set();
    record.characterContextGeneration = Number(record.characterContextGeneration || 0) + 1;
    try { await refresh(record); }
    catch (error) { if (!record.unavailable) failClosedRecord(record, `References are stale because engine capability evidence changed: ${error.message}`); }
  }));
}
function register(context) {
  extensionContext = context;
  traceBrowserLifecycle('serializer.register');
  installSourceReturnStatus(context);
  require('./air_source_escape_provider').registerAirSourceEscapeProvider(context, {
    vscode, routedLookup: sourceHandoffDetails, directLookup: filename => Boolean(defaultBrowserForAir(filename)), onDidChange: onDidChangeSourceHandoff
  });
  context.subscriptions.push(
    vscode.commands.registerCommand('air.openDockingWorkspaceExperimental', (uri, options) => open(uri, options)),
    vscode.commands.registerCommand('air.toggleBrowser', uri => toggle(uri)),
    vscode.commands.registerCommand('air.toggleRightBrowser', uri => toggleRightBrowser(uri?.fsPath || '')),
    vscode.commands.registerCommand('air.browseLists', uri => browseLists(uri)),
    vscode.commands.registerCommand('air.focusActionsBrowser', uri => focusActionsBrowser(uri)),
    vscode.commands.registerCommand('air.focusSourceViewer', uri => focusSourceViewer(uri)),
    vscode.commands.registerCommand('air.reopenActionsBrowser', uri => reopenActionsBrowser(uri)),
    vscode.commands.registerCommand('air.closeSourceAndReturn', uri => closeSourceAndReturn(uri)),
    vscode.window.registerWebviewPanelSerializer(VIEW_TYPE, { deserializeWebviewPanel: restore }),
    vscode.workspace.onDidChangeTextDocument(event => {
      const { document, contentChanges } = event;
      const filename = document.fileName;
      if (contentChanges?.length) return refreshAffected([filename]);
      if (!filename || document.isClosed) return;
      // Undo can restore the text before VS Code reports that the DEF is clean.
      const key = fileKey(filename);
      const records = [...allBrowserRecords().values()].filter(record => !record.disposed && !record.unavailable &&
        (document.isDirty || record.connectedAirPause) && connectedAirUsesDef(record.data, key));
      if (records.length) return refreshAffected([filename], records);
    }),
    vscode.workspace.onDidSaveTextDocument(document => refreshAffected([document.fileName])),
    vscode.workspace.onDidDeleteFiles(event => handleDeletedFiles(event.files)),
    vscode.workspace.onDidRenameFiles(event => handleRenamedFiles(event.files)),
    require('./engine_capability_events').onDidChangeEngineCapabilities(() => { void refreshCapabilityReferences(); })
  );
  const spriteFiles = vscode.workspace.createFileSystemWatcher?.('**/*.[sS][fF][fF]');
  if (spriteFiles) {
    const refresh = uri => { void refreshAffected([uri]); };
    context.subscriptions.push(spriteFiles, spriteFiles.onDidChange(refresh), spriteFiles.onDidCreate(refresh), spriteFiles.onDidDelete(refresh));
  }
}
module.exports = { VIEW_TYPE, MAX_PUBLIC_DESTINATIONS, MAX_PUBLIC_EXISTING_FIELDS, MAX_PUBLIC_RUNTIME_CONTROLLERS, MAX_PUBLIC_CHARACTER_CONTEXT_CARDS, MAX_ASSISTANCE_ACCEPTANCE_ENVELOPE_BYTES, MAX_PUBLIC_ASSISTANCE_REVIEW_BYTES, MAX_PUBLIC_QUERY_STATES, authoredActionLabels, buildModel, html, open, toggle, restore, register, selectAction, hasSession, sourceHandoffRecord, sourceHandoffDetails, focusActionsBrowser, closeSourceAndReturn, sourceDestinationColumn, airSourceTopology, showSourceBeside, requestAirDocumentHistory, referenceContext, buildReferences, openReferenceRoute, currentAirDocument, currentAirSourceSnapshot, buildSelectedBoxHitRegionSelection, validateHitRegionSourceAuthority, openHitRegionSourceRoute, buildCollisionInspection, queueCollisionInspection, cleanAssistanceState, buildCollisionAssistance, queueCollisionAssistance, normalizeAssistanceReviewEnvelope, publicAssistanceAcceptanceReview, buildCollisionAssistanceAcceptanceEvidence, buildCollisionAssistanceAcceptanceReview, assistanceApplyBinding, queueCollisionAssistanceAcceptanceReview, revokeCollisionAssistanceReview, exactAssistanceApplyEnvelope, rebuildCollisionAssistanceApplyReview, applyCollisionAssistanceReview, applyBrowserActionSelection, collisionScaleInput, buildCollisionTransformPreview, queueCollisionTransformPreview, buildCollisionPropertyDraft, queueCollisionPropertyDraft, exactCollisionQueryConditionRequest, collisionQueryStateCandidates, collisionQueryConditionEvidence, publicQueryConditionPlan, normalizedQueryDraft, buildCollisionQueryConditionReview, queryConditionApplyBinding, queueCollisionQueryConditionReview, invalidateCollisionQueryConditionReview, exactCollisionQueryApplyEnvelope, rebuildCollisionQueryApplyReview, applyCollisionQueryConditionReview, runtimeControllerEvidence, runtimeControllerBefore, runtimeControllerCandidates, exactRuntimeDraft, buildRuntimeControllerReview, queueRuntimeControllerReview, invalidateRuntimeControllerReview, normalizedCollisionDraft, collisionDestinationEvidence, collisionDestinationCandidates, collisionExistingFieldId, collisionExistingStateDestination, projectCollisionExistingFields, buildCollisionExistingPropertyReview, buildCollisionDestinationReview, queueCollisionDestinationReview, revokeCollisionDestinationApply, invalidateCollisionDestinationContext, browserCollisionBinding, rebuildCollisionApplyReview, applyCollisionDestinationReview, exactCollisionApplyEnvelope, openCollisionSourceRoute, exactAssignedConstants, currentSourceSnapshot, buildCharacterCollisionContext, validateCharacterContextRoute, openCharacterContextRoute, recordUsesFile, refreshRecord, refreshAffected, invalidateRemovedAirRecords, handleDeletedFiles, handleRenamedFiles, refreshCapabilityReferences, failClosedRecord, completeBrowserReady, safeAirBrowserRetainedState, captureAirBrowserRetainedState, invalidateAirBrowserAuthorities, rebindAirBrowserRecord, suspendAirBrowserRecord, createAirBrowserRetargetAdapter, attach };
module.exports.forgetSourceHandoffs = forgetSourceHandoffs;
module.exports.openPushCatalogSource = openPushCatalogSource;
module.exports.reopenActionsBrowser = reopenActionsBrowser;
module.exports.browseLists = browseLists;
module.exports.browserSnapshot = browserSnapshot;
module.exports.toggleRightBrowser = toggleRightBrowser;
module.exports.sectionCommand = sectionCommand;
module.exports.sectionSettled = sectionSettled;
module.exports.openFromAirViewer = openFromAirViewer;

module.exports.showInspector = showInspector;
module.exports.returnToBrowserViewer = returnToBrowserViewer;
module.exports.verifiedSpriteHandoff = verifiedSpriteHandoff;
module.exports.completeExactSourceOpen = completeExactSourceOpen;
module.exports.withViewerSourceHandoff = withViewerSourceHandoff;
module.exports.focusSourceViewer = focusSourceViewer;
