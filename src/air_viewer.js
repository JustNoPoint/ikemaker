'use strict';
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const crypto = require('crypto');
const { readSff, parseSffBuffer, spriteDataUri } = require('./sff_reader');
const { parseAir, updateFrameElement, updateFrameDirectives, insertFrameElement, deleteFrameElement, moveFrameElementPatch, moveFrameBlockPatch, actionSourceRanges, createActionPatch, duplicateActionPatch, deleteActionPatches, applyActionPatches, requireActionMutationBaseline: requireActionMutationSnapshot, selectionAtLine } = require('./air_preview_model');
const airFramePropertyBatch = require('./air_frame_property_batch');
const airOnionSkin = require('./air_onion_skin_model');
const airCharacterShell = require('./air_character_shell');
const airViewerRenderer = require('./air_viewer_renderer');
const { createAirAlignmentLayers } = require('./air_alignment_layers_model');
const { parseSizeboxes, updateSizebox, readConfiguredLanguage, readPushboxPlan, pushboxFrameContext, pushboxRecipeRevision, projectPushboxPlan, setFrameOverride, removeFrameOverride, controllerSnippet } = require('./pushbox_authoring');
const { classification: classifyClsn2Role, actionHeading: clsn2ActionHeading, frameRole: clsn2FrameRole, standardRoleHints, DEFAULT_STANDARDS } = require('./air_clsn2_batch_model');
const { ownerCandidates: clsn2OwnerCandidates } = require('./air_clsn2_batch_service');
const { POSES: PUSH_POSES, actionRevisions: pushPoseRevisions, projectPreferences: projectPushPosePreferences, AirPushboxPreferences } = require('./air_pushbox_preferences');
const { parseRuntimeDefaults, readRuntimePlan, setRuntimeEntry, removeRuntimeEntry, controllerSnippet: runtimeControllerSnippet } = require('./runtime_geometry');
const { generateCollisionCode } = require('./collision_bridge');
const { availabilityForFile: dummyCollisionAvailability } = require('./nightly_collision');
const { inspectSources } = require('./zss_collision_inspector');
const { animationCategory } = require('./organizer');
const { systemName } = require('./sff_names');
const { authoredActionLabels } = require('./air_authored_action_labels');
const { previewPreferences, savePreviewPreference, clearGroupPreviewPreference, clearScreenPreviewPreference } = require('./palette_preview');
const { mode } = require('./experience');
const { workspaceExperience } = require('./experience_model');
const { workflowFor, workflowHtml, advancedActionBarHtml, taskRecipesHtml, workflowClientScript } = require('./guided_workflows');
const { launchControlsHtml, launchControlsClientScript, handleLaunchMessage } = require('./launch_controls');
const { preferredViewerColumn, companionColumn, trackViewerPanel, restoredAssetColumn } = require('./viewer_group');
const activeDefChoice = require('./viewer_character_owner_choice');
let airOwnerChoiceStorage;
const { inferCharacterFiles, inferSff } = require('./character_asset_resolver');
const { chooseFileOrFolder } = require('./open_target_picker');
const { characterLabel, reusableViewColumn, sourceColumnFor, registerCharacterPanel, addCharacterPanelOwner, characterPanelOwners, rebindCharacterPanel } = require('./character_view_policy');
const { isClosingFile, isClosingOwner } = require('./authoring_context_registry');
const { gifActionBlock, actionRange, upsertGifAction, timingAnalysis } = require('./gif_air_model');
const { RuntimeDraftStore } = require('./air_runtime_drafts');
const { sourceState, saveSourceDocument } = require('./source_document_save');
const airBatchScope = require('./air_batch_scope');
const { AssetWorkSets } = require('./asset_work_sets');
const { hash, transactionalWrite, optionsFromConfig } = require('./mutation_safety');
const { connectedAssetInventory } = require('./connected_asset_inventory');
const { resolveAssigned } = require('./related_work');
const { exactStateSources } = require('./exact_state_sources');
const { proveExactController, proveControllerResourceReference } = require('./exact_controller_resource_authority');
const { validateStateAnimationOriginSource } = require('./state_animation_authority');
const { validateStateChangeAnimationOriginSource } = require('./state_change_animation_authority');
const { buildAirActionUsageSnapshot, validateAirActionUsageAuthority, MAX_SOURCE_FILES: MAX_EXACT_USAGE_FILES, MAX_SOURCE_TOTAL_BYTES: MAX_EXACT_USAGE_TOTAL_BYTES } = require('./air_action_usage_authority');
const { buildAirReferenceSummary } = require('./air_reference_summary');
const { createAirCollisionInspection, deepFreeze } = require('./air_collision_inspection_model');
const { createAirCollisionEditImpact } = require('./air_collision_edit_impact_model');
const { createAirCollisionEditPlan } = require('./air_collision_edit_plan');
const { buildGroupConversion, buildOwnershipConversion } = require('./air_collision_conversion');
const { issueAirCollisionEditApplyAuthority, consumeAirCollisionEditApplyAuthority, revokeAirCollisionEditApplyAuthority, sameAirCollisionEditApplyReview } = require('./air_collision_edit_apply_authority');
const { composeCollisionReview, prepareCollisionReview } = require('./air_collision_review');
const { SCHEMA: REVIEWED_WORKSPACE_PATCH_SCHEMA, applyReviewedWorkspacePatch } = require('./reviewed_workspace_patch_writer');
const { MAX_EXPORT_BYTES: MAX_AIR_SEQUENCE_SOURCE_BYTES, readBoundedStableFile, planAirActionSequence, executeAirActionSequence } = require('./air_action_sequence_export');

const openPanels = new (require('./multi_viewer_registry').MultiViewerRegistry)();
const airHistoryCaretGuards = new WeakMap();
const airHistorySourceSnapshots = new WeakMap();
let externalAirHistoryCaret;
const transferPanels = new Map();
let runtimeDraftStore = new RuntimeDraftStore();
let pushboxPreferences = new AirPushboxPreferences();
const MAX_EXACT_DEF_BYTES = 1024 * 1024, MAX_EXACT_SOURCE_BYTES = 4 * 1024 * 1024, MAX_EXACT_AIR_BYTES = 16 * 1024 * 1024;
let clsn2BatchService = null;
let assetWorkSets = null;
let capabilityResolver = () => ({});
let airExtensionContext = null;
let collisionAppearanceWrite = Promise.resolve();
const COLLISION_APPEARANCE_STORAGE_KEY = 'ikemaker.airCollisionAppearance';
const COLLISION_APPEARANCE_SCHEMA = 'ikemaker.air-collision-appearance';
const COLLISION_APPEARANCE_DEFAULTS = Object.freeze({ opacity: 1, lineWidth: 1, scaleWithZoom: false, colors: Object.freeze({ clsn1: '#ff3b45', clsn1Default: '#ffd84a', clsn2: '#3d8dff', clsn2Default: '#b26cff', push: '#35d06f', selected: '#ffffff', active: '#ffffff' }) });
function normalizeCollisionAppearancePreference(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {}, sourceColors = source.colors && typeof source.colors === 'object' && !Array.isArray(source.colors) ? source.colors : {}, clamp = (input, min, max, fallback) => { const number = Number(input); return Number.isFinite(number) ? Math.max(min, Math.min(max, number)) : fallback; }, color = (name) => /^#[0-9a-f]{6}$/i.test(String(sourceColors[name] || '')) ? String(sourceColors[name]).toLowerCase() : COLLISION_APPEARANCE_DEFAULTS.colors[name], lineWidth = Math.round(clamp(source.lineWidth, 1, 8, 1) * 2) / 2, opacity = Math.round(clamp(source.opacity, .1, 1, 1) * 100) / 100;
  return Object.freeze({ opacity, lineWidth, scaleWithZoom: source.scaleWithZoom === true, colors: Object.freeze({ clsn1: color('clsn1'), clsn1Default: color('clsn1Default'), clsn2: color('clsn2'), clsn2Default: color('clsn2Default'), push: color('push'), selected: color('selected'), active: color('active') }) });
}
function decodeCollisionAppearancePreference(stored) { const configured = Boolean(stored && stored.schema === COLLISION_APPEARANCE_SCHEMA && stored.version === 1 && stored.value && typeof stored.value === 'object'); return Object.freeze({ configured, value: normalizeCollisionAppearancePreference(configured ? stored.value : COLLISION_APPEARANCE_DEFAULTS) }); }
function loadCollisionAppearancePreference(state = airExtensionContext?.workspaceState) { return decodeCollisionAppearancePreference(state?.get?.(COLLISION_APPEARANCE_STORAGE_KEY)); }
async function saveCollisionAppearancePreference(value, state = airExtensionContext?.workspaceState) { const normalized = normalizeCollisionAppearancePreference(value), envelope = Object.freeze({ schema: COLLISION_APPEARANCE_SCHEMA, version: 1, value: normalized }); if (state?.update) await state.update(COLLISION_APPEARANCE_STORAGE_KEY, envelope); return normalized; }
const SOURCE_OWNED_RUNTIME_KINDS = new Set(['overrideclsn', 'transformclsn']);
function assertLegacyRuntimeWriterAllowed(message, nestedEntry = false) {
  if (!message || typeof message !== 'object') throw new Error('The runtime geometry request is invalid.');
  let container = message;
  if (nestedEntry) {
    const entryDescriptor = Object.getOwnPropertyDescriptor(message, 'entry');
    if (!entryDescriptor || !Object.prototype.hasOwnProperty.call(entryDescriptor, 'value') || !entryDescriptor.value || typeof entryDescriptor.value !== 'object') throw new Error('The runtime geometry entry is invalid.');
    container = entryDescriptor.value;
  }
  const kindDescriptor = Object.getOwnPropertyDescriptor(container, 'kind');
  if (!kindDescriptor || !Object.prototype.hasOwnProperty.call(kindDescriptor, 'value') || typeof kindDescriptor.value !== 'string') throw new Error('The runtime geometry kind is invalid.');
  const kind = kindDescriptor.value.trim().toLowerCase();
  if (SOURCE_OWNED_RUNTIME_KINDS.has(kind)) throw new Error('OverrideClsn and TransformClsn source editing is owned by the reviewed AIR Actions Browser.');
  return kindDescriptor.value;
}
function nonce() { return [...Array(32)].map(() => Math.floor(Math.random() * 36).toString(36)).join(''); }
function airActionListAvailability(input = {}) {
  const busy = Boolean(input.busy), hasAction = Boolean(input.hasAction), visibleCount = Math.max(0, Number(input.visibleCount) || 0), markedCount = Math.max(0, Number(input.markedCount) || 0), currentVisible = Boolean(input.currentVisible), allVisibleMarked = visibleCount > 0 && Boolean(input.allVisibleMarked);
  const wait = 'Wait for the current animation edit to finish.';
  const navigationReason = busy ? wait : !hasAction ? 'Select or create an AIR animation first.' : !visibleCount ? 'Clear or change the action filter; no animations are visible.' : !currentVisible ? 'Clear the filter or select a visible animation before using Previous or Next.' : '';
  return Object.freeze({
    previous: Object.freeze({ disabled: Boolean(navigationReason), reason: navigationReason }),
    next: Object.freeze({ disabled: Boolean(navigationReason), reason: navigationReason }),
    markVisible: Object.freeze({ disabled: busy || !visibleCount || allVisibleMarked, reason: busy ? wait : !visibleCount ? 'Clear or change the action filter; there are no visible animations to mark.' : allVisibleMarked ? 'Every visible animation is already marked.' : '' }),
    clearMarks: Object.freeze({ disabled: busy || !markedCount, reason: busy ? wait : !markedCount ? 'No animations are marked.' : '' })
  });
}
function airActionFocusIndex(length, current, key) {
  const count = Math.max(0, Number(length) || 0), at = Math.max(0, Math.min(count - 1, Number(current) || 0));
  if (!count) return -1;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  if (key === 'ArrowDown' || key === 'ArrowRight') return (at + 1) % count;
  if (key === 'ArrowUp' || key === 'ArrowLeft') return (at - 1 + count) % count;
  return -1;
}
function ensureFrameBatchSecret(session) {
  if (!Buffer.isBuffer(session.frameBatchSecret) || session.frameBatchSecret.length < 32) session.frameBatchSecret = crypto.randomBytes(32);
  return session.frameBatchSecret;
}
function frameBatchToken(session, sourceFingerprint, actionNumber, frameIndex, frame) {
  return crypto.createHmac('sha256', ensureFrameBatchSecret(session))
    .update(JSON.stringify([String(sourceFingerprint), Number(actionNumber), Number(frameIndex), Number(frame?.line), Number(frame?.group), Number(frame?.index)]))
    .digest('hex').toUpperCase();
}
function resolveFrameBatchTargets(session, text, submittedTokens, following = null) {
  const selectedAction = Number(session?.selectedAction);
  if (!Number.isInteger(selectedAction)) throw new Error('Select the AIR action again before applying a batch property.');
  if (!Array.isArray(submittedTokens) || !submittedTokens.length || submittedTokens.length > 512) throw new Error('Select between 1 and 512 AIR elements for a batch property edit.');
  const tokens = submittedTokens.map((value) => String(value || '').toUpperCase());
  if (tokens.some((value) => !/^[0-9A-F]{64}$/.test(value)) || new Set(tokens).size !== tokens.length) throw new Error('The marked AIR element selection is invalid or duplicated. Re-mark the elements and try again.');
  const sourceFingerprint = airBatchScope.sourceFingerprint(text), actions = parseAir(text).filter((item) => item.number === selectedAction);
  const [action] = actions;
  if (!action) throw new Error(`Action ${selectedAction} no longer exists in the current AIR source.`);
  if (following && (actions.length !== 1 || action.readOnly || following.action !== selectedAction ||
      !Number.isSafeInteger(following.frameIndex) || following.frameIndex < 0 || following.frameIndex >= action.frames.length - 1)) {
    throw new Error('Select an exact authored AIR frame with following frames before reviewing the batch.');
  }
  const available = new Map(action.frames.map((frame, frameIndex) => [frameBatchToken(session, sourceFingerprint, action.number, frameIndex, frame), frameIndex]));
  const frameIndices = tokens.map((token) => available.get(token));
  if (frameIndices.some((value) => !Number.isInteger(value))) throw new Error(`The marked elements are stale or do not belong to selected Action ${selectedAction}. Re-mark them before editing.`);
  frameIndices.sort((a, b) => a - b);
  if (following && (frameIndices.length !== action.frames.length - following.frameIndex - 1 ||
      frameIndices.some((index, position) => index !== following.frameIndex + position + 1))) {
    throw new Error('Review the exact following frames. The AIR frame selection is incomplete or includes an earlier frame.');
  }
  return Object.freeze({ action: selectedAction, frameIndices: Object.freeze(frameIndices), sourceFingerprint });
}
function shaderAirCommandOptions(session, text, actionValue, frameValue, paletteIndices) {
  if (!session?.sffPath) throw new Error('Attach an SFF before opening this animation in Shader Workshop.');
  const actionNumber = Number(actionValue), action = parseAir(String(text || '')).find(item => item.number === actionNumber);
  if (!action) throw new Error('The selected AIR action no longer exists.');
  const frameIndex = Math.max(0, Math.min(action.frames.length - 1, Number(frameValue) || 0)), frame = action.frames[frameIndex], sprite = frame && session.byKey.get(`${frame.group},${frame.index}`);
  const spriteSelection = sprite ? { physicalIndex: sprite.index, group: sprite.group, number: sprite.number } : null;
  const palettes = new Map();
  if (paletteIndices && typeof paletteIndices === 'object') for (const {group} of action.frames) {
    const value = paletteIndices[group];
    if (Number.isInteger(value) && session.archive?.palettes?.[value]) palettes.set(group,value);
  }
  return Object.freeze({ kind: 'air', ...(palettes.size ? {paletteForGroup: group => palettes.get(group) ?? null} : {}), sffPath: path.resolve(session.sffPath), airPath: path.resolve(session.airPath), actionNumber, frameIndex, spriteSelection: spriteSelection && Object.freeze(spriteSelection) });
}

function sourceScan(session) {
  const sources = (session.sourcePaths || []).map((filename) => {
    try { const document = vscode.workspace.textDocuments.find((item) => path.resolve(item.fileName) === path.resolve(filename)); const stat = document ? null : fs.statSync(filename); return { filename, text: document ? document.getText() : fs.readFileSync(filename, 'utf8'), revision: document ? `open:${document.version}` : `disk:${stat.size}:${stat.mtimeMs}` }; }
    catch (_) { return { filename, text: '', revision: 'unavailable' }; }
  });
  const signature = sources.map((source) => `${source.filename}:${source.revision}`).join('|');
  if (session.sourceCache && session.sourceCache.signature === signature) return session.sourceCache;
  session.sourceCache = { signature, files: sources.map((source) => source.filename), findings: inspectSources(sources) };
  return session.sourceCache;
}

function saveAirCopy(filename, text, bom = false, io = fs, mutationOptions = {}) {
  const target = path.resolve(filename || '');
  if (!/\.air$/i.test(target)) throw new Error('AIR Save As requires a .air destination.');
  if (io.existsSync(target)) throw new Error('Choose a new filename. AIR Save As does not replace an existing file.');
  const source = String(text ?? ''), output = Buffer.from((bom && source.charCodeAt(0) !== 0xfeff ? '\ufeff' : '') + source, 'utf8');
  return transactionalWrite(io, target, output, { ...mutationOptions, label: 'save-air-copy', allowExisting: false, expectedHash: hash(Buffer.alloc(0)) });
}

function exactUsageContext(session, airText, services = {}) {
  const openDocuments = services.openDocuments || vscode.workspace.textDocuments || [], exists = services.existsSync || fs.existsSync, stat = services.statSync || fs.statSync, read = services.readFileSync || fs.readFileSync;
  const unavailable = reason => ({ defPath: session.defPath || '', defText: '', defDirty: true, airPath: session.airPath, airText: String(airText || ''), assignedSources: [], sources: [], inventoryComplete: false, generation: session.exactUsageGeneration, reason });
  try {
    const defPath = path.resolve(session.defPath || ''); if (!session.defPath) return unavailable('Open this AIR through an exact character DEF to inspect authored uses.');
    const defDocument = openDocuments.find(item => !item.isClosed && airPanelKey(item.fileName) === airPanelKey(defPath));
    if (defDocument?.isDirty) return unavailable('Save or revert the character DEF before inspecting exact authored uses.');
    if (!defDocument && (!exists(defPath) || stat(defPath).size > MAX_EXACT_DEF_BYTES)) return unavailable('The character DEF is unavailable or exceeds the assignment limit.');
    const defText = defDocument ? defDocument.getText() : read(defPath, 'utf8'); if (Buffer.byteLength(defText, 'utf8') > MAX_EXACT_DEF_BYTES) return unavailable('The character DEF exceeds the assignment limit.');
    const assigned = resolveAssigned(defPath, defText); if (!assigned.air || airPanelKey(assigned.air) !== airPanelKey(session.airPath)) return unavailable('This AIR is no longer the character DEF’s exact animation assignment.');
    const assignedSources = exactStateSources(defPath, defText); if (!assignedSources.length || assignedSources.length > MAX_EXACT_USAGE_FILES) return unavailable('The complete bounded assigned state-source inventory is unavailable.');
    const sources = []; let aggregate = 0;
    for (const filename of assignedSources) {
      const document = openDocuments.find(item => !item.isClosed && airPanelKey(item.fileName) === airPanelKey(filename));
      if (document?.isDirty) return unavailable('Save or revert every assigned state source before inspecting exact authored uses.');
      if (!document && (!exists(filename) || stat(filename).size > MAX_EXACT_SOURCE_BYTES)) return unavailable('An assigned state source is unavailable or exceeds the inspection limit.');
      const text = document ? document.getText() : read(filename, 'utf8'), bytes = Buffer.byteLength(text, 'utf8'); aggregate += bytes;
      if (bytes > MAX_EXACT_SOURCE_BYTES || aggregate > MAX_EXACT_USAGE_TOTAL_BYTES) return unavailable('The assigned state-source inventory exceeds the exact-reference limits.');
      sources.push({ available: true, dirty: false, filename: path.resolve(filename), syntax: /\.zss$/i.test(filename) ? 'zss' : 'cns', text, sourceHash: hash(text) });
    }
    return { defPath, defText, defDirty: false, airPath: path.resolve(session.airPath), airText: String(airText || ''), assignedSources: assignedSources.map(item => path.resolve(item)), sources, inventoryComplete: true, generation: session.exactUsageGeneration };
  } catch (error) { return unavailable(`Exact authored animation uses are unavailable: ${error.message}`); }
}
function decorateExactReferenceSnapshot(session, airText, collisionCapabilities = {}, services = {}) {
  session.exactUsageGeneration = Number(session.exactUsageGeneration || 0) + 1; session.exactUsageRoutes = new Map(); session.exactUsageConsumed = new Set();
  const context = exactUsageContext(session, airText, services), snapshot = buildAirActionUsageSnapshot({ ...context, collisionCapabilities, token: () => crypto.randomBytes(24).toString('hex') });
  for (const [route, authority] of snapshot.authorities) session.exactUsageRoutes.set(route, { authority });
  session.exactUsageModel = snapshot.publicUses; session.collisionReferenceModel = snapshot.publicCollisions; return snapshot;
}
function decorateExactActionUses(session, airText, services = {}) { return decorateExactReferenceSnapshot(session, airText, {}, services).publicUses; }
function currentExactActionUseRoute(session, record, { requireActive = false } = {}, services = {}) {
  if (!record || session.disposed || requireActive && !airInspectorOwnerActive(session) || Number(session.selectedAction) !== Number(record.authority.action)) return null;
  const open = services.openTextDocument || vscode.workspace.openTextDocument, airDocument = (services.openDocuments || vscode.workspace.textDocuments || []).find(item => !item.isClosed && airPanelKey(item.fileName) === airPanelKey(session.airPath));
  const airText = airDocument ? airDocument.getText() : services.airText;
  if (typeof airText !== 'string') return null;
  const context = exactUsageContext(session, airText, services), authority = validateAirActionUsageAuthority(record.authority, context);
  return authority ? { authority, context, open } : null;
}
async function openExactActionUseRoute(session, route, services = {}) {
  const warning = services.showWarningMessage || vscode.window.showWarningMessage, open = services.openTextDocument || vscode.workspace.openTextDocument;
  if (typeof route !== 'string' || !/^[0-9a-f]{48}$/.test(route) || session.exactUsageConsumed?.has(route)) return warning('That exact authored-use route is invalid or was already used. Refresh the AIR viewer before trying again.');
  const record = session.exactUsageRoutes?.get(route); session.exactUsageConsumed?.add(route); session.exactUsageRoutes?.delete(route);
  let current = currentExactActionUseRoute(session, record, { requireActive: true }, services); if (!current) return warning('The selected AIR action or authored source use changed. Refresh the AIR viewer before opening it.');
  const document = await open(current.authority.sourcePath); current = currentExactActionUseRoute(session, record, { requireActive: true }, { ...services, openDocuments: services.openDocuments || vscode.workspace.textDocuments });
  if (!current || airPanelKey(document.fileName) !== airPanelKey(current.authority.sourcePath) || document.getText() !== current.context.sources.find(item => airPanelKey(item.filename) === airPanelKey(document.fileName))?.text) return warning('The authored source changed while opening. Nothing stale was selected.');
  const line = current.authority.line, selection = new vscode.Selection(line, 0, line, 0);
  const editor = await showSourceWithAirEscape(session, document, { preserveFocus: false, preview: false, selection }, services);
  current = currentExactActionUseRoute(session, record, { requireActive: false }, { ...services, openDocuments: services.openDocuments || vscode.workspace.textDocuments });
  if (!current) return warning('The authored source or AIR action changed during navigation. Refresh before navigating again.');
  if (!editor?.document || airPanelKey(editor.document.fileName) !== airPanelKey(current.authority.sourcePath)) return warning('The authored source editor changed during navigation. Nothing stale was selected.');
  editor.selection = selection; if (typeof editor.revealRange === 'function') editor.revealRange(selection); return editor;
}

async function captureAirFileCaret(window, document, originColumn) {
  const visible = (window.visibleTextEditors || []).find(editor => editor.document === document);
  if (visible?.selection) return { selection: visible.selection, version: document.version };

  // A background text tab has a caret but is absent from visibleTextEditors.
  // Reveal that existing tab in place before the text layout moves its source.
  const groups = (window.tabGroups?.all || []).filter(group =>
    Number.isInteger(group.viewColumn) && group.viewColumn > 0 && (group.tabs || []).some(tab =>
      tab.input?.uri?.scheme === 'file' && !tab.input.viewType && !tab.input.modified && !tab.input.original &&
      tab.input.uri.fsPath && airPanelKey(tab.input.uri.fsPath) === airPanelKey(document.fileName)));
  const group = groups.find(candidate => candidate.viewColumn === originColumn) || (groups.length === 1 ? groups[0] : null);
  if (!group) return null;
  const column = group.viewColumn, version = document.version;
  const editor = await window.showTextDocument(document, { viewColumn: column, preserveFocus: true, preview: false });
  if (document.isClosed || editor?.document !== document || editor.viewColumn !== column ||
    !(window.tabGroups?.all || []).includes(group) || group.viewColumn !== column) {
    throw new Error('The open AIR source tab changed before its caret could be retained.');
  }
  return { selection: editor.selection, version };
}

async function showSourceWithAirEscape(session, document, options = {}, services = {}) {
  if (typeof services.showSourceWithEscape === 'function') return services.showSourceWithEscape(session, document, options);
  const window = services.window || vscode.window;
  const commands = services.commands || vscode.commands;
  let token;
  try{token=require('./air_source_return').prepareAirSourceReturn(session,{documents:vscode.workspace.textDocuments,sourceFile:document.fileName,
    ...(Object.hasOwn(services,'sourceReturnSelection')?{selection:services.sourceReturnSelection}:{})});}catch(_){/* Source access remains available without a return token. */}
  return require('./air_docking_workspace').withViewerSourceHandoff(document, options.selection, token, async () => {
    const menuSource = services.menuSourceScope;
    const caret = menuSource === 'file' && !options.selection
      ? await captureAirFileCaret(window, document, session.panel?.viewColumn)
      : null;
    if (caret) services.assertMenuSourceCurrent?.();
    const showMenuSource = viewColumn => {
      const selection = options.selection || (caret?.version === document.version ? caret?.selection : undefined);
      return require('./native_source_focus').showNativeSource({ window, commands }, document, {
        ...options, viewColumn, preview: false, ...(selection ? { selection } : {})
      });
    };
    if(session?.panel&&typeof commands?.executeCommand==='function'){
      const exactSource=path.resolve(document.fileName),ownerDef=session.defPath?path.resolve(session.defPath):'',root=ownerDef?path.dirname(ownerDef):path.dirname(path.resolve(session.airPath||exactSource));
      try{
        const attachment=await commands.executeCommand('ikemen.textToolbar.resumeFromVisualViewer',{files:[exactSource],selectedFile:exactSource,preserveConnected:true,transitionPanel:session.panel,context:{type:'character',key:root,label:path.basename(root),root,ownerDef,files:[exactSource]}});
        if(attachment?.aborted===true){await window.showInformationMessage?.('The visual workspace could not switch safely to the text editor. The viewer was kept open.');return false;}
        if(attachment?.attached===true){
          const visible=(window.visibleTextEditors||[]).find(editor=>airPanelKey(editor.document?.fileName)===airPanelKey(exactSource)),editor=visible||((window.activeTextEditor&&airPanelKey(window.activeTextEditor.document?.fileName)===airPanelKey(exactSource))?window.activeTextEditor:null);
          if (menuSource) {
            if (attachment.selectedFile && airPanelKey(attachment.selectedFile) !== airPanelKey(exactSource)) return false;
            const column = Number.isInteger(attachment.nativeColumn) && attachment.nativeColumn > 0
              ? attachment.nativeColumn : editor?.viewColumn || vscode.ViewColumn.Active;
            return showMenuSource(column);
          }
          if(editor){const focused=await window.showTextDocument(document,{...options,viewColumn:editor.viewColumn,preserveFocus:false,preview:false});return focused||editor;}
          return window.showTextDocument(document,{...options,viewColumn:vscode.ViewColumn.Active,preserveFocus:false,preview:false});
        }
      }catch(_){/* Older hosts fall through to the native source route. */}
    }
    const visible = (window.visibleTextEditors || []).find((editor) => airPanelKey(editor.document?.fileName) === airPanelKey(document.fileName));
    if (menuSource) return showMenuSource(visible?.viewColumn || options.viewColumn || vscode.ViewColumn.Beside);
    return window.showTextDocument(document, { ...options, viewColumn: visible?.viewColumn || options.viewColumn || vscode.ViewColumn.Beside, preserveFocus: false, preview: false });
  });
}

function openAirDocument(filename) {
  return filename && vscode.workspace.textDocuments.find(item => !item.isClosed && airPanelKey(item.fileName) === airPanelKey(filename));
}

function airPushOwnerScope(session) {
  if(session.activeOwner){const owner=session.activeOwner;return {ownerDef:owner.defPath,owners:[owner.defPath],ambiguous:false,constantsPath:owner.constantsPath,assigned:owner.constantsPath};}
  const known = (session.ownerDefs || []).filter(Boolean);
  const candidates = known.length ? known : session.pushDiscoveredOwners ??= clsn2OwnerCandidates(session.airPath);
  const owners = [...new Map(candidates.map(filename => [airPanelKey(filename), filename])).values()];
  const selection = session.pushOwnerScope;
  const explicit = owners.length > 1 && (selection === '' || owners.some(filename => airPanelKey(filename) === selection));
  const ownerDef = owners.length === 1 ? owners[0] : explicit && selection ? owners.find(filename => airPanelKey(filename) === selection) : '';
  const ambiguous = owners.length > 1 && !explicit;
  const assigned = ownerDef ? resolveAssigned(ownerDef, openAirDocument(ownerDef)?.getText()).constants : '';
  const constantsPath = assigned && (openAirDocument(assigned) || fs.existsSync(assigned)) ? assigned : '';
  return { ownerDef, owners, ambiguous, constantsPath, assigned };
}

function airConstantsText(scope) {
  const filename = scope.constantsPath;
  return filename ? openAirDocument(filename)?.getText() ?? fs.readFileSync(filename, 'utf8') : '';
}

function selectPushCatalogUse(session, options) {
  const preview = options?.pushboxPreview;
  if (!preview || !/^[a-f0-9-]{36}$/i.test(preview.profileId) || !/^[a-f0-9-]{36}$/i.test(preview.useId)) return;
  const ownerDef = (options.ownerDefs || [])[0], scope = airPushOwnerScope(session);
  if (ownerDef && scope.owners.some(owner => airPanelKey(owner) === airPanelKey(ownerDef))) session.pushOwnerScope = airPanelKey(ownerDef);
  else if (!ownerDef && scope.owners.length > 1) session.pushOwnerScope = '';
  session.pushCatalogSelection = { profileId: preview.profileId, useId: preview.useId, stamp: crypto.randomUUID() };
}

function airPushLanguage(session, scope, constantsText) {
  if (!/^\s*\[[a-z]+(?:-[a-z]+)?\.size\]/im.test(constantsText)) return '';
  const root = require('./character_context').gameRoot(scope.ownerDef || session.airPath);
  if (!root) return '';
  for (const relative of ['save/config.ini', 'resources/defaultConfig.ini']) {
    const filename = path.join(root, relative), document = openAirDocument(filename);
    if (!document && !fs.existsSync(filename)) continue;
    const value = readConfiguredLanguage(document?.getText() ?? fs.readFileSync(filename, 'utf8'));
    if (value) return /^[a-z]{2}(?:-[a-z]+)?$/.test(value) ? value : '';
  }
  return '';
}

function pushPreferenceContext(session, scope) {
  return airBatchScope.sourceFingerprint(JSON.stringify([airPanelKey(session.airPath), scope.ownerDef ? airPanelKey(scope.ownerDef) : '', scope.ambiguous, session.activeOwner?.defHash||'', session.bindingGeneration || 0]));
}

async function updateAirPushOverlay(session, message) {
  const owner = session.activeOwner, filename = session.airPath, context = pushPreferenceContext(session, airPushOwnerScope(session));
  const assertCurrent = () => {
    if (!owner || session.disposed || session.unavailable || session.activeOwner !== owner || session.airPath !== filename ||
        message.context !== context || pushPreferenceContext(session, airPushOwnerScope(session)) !== context) throw Error('The exact AIR owner changed. Open the current viewer and try again.');
    assertAirSelectedOwnerCurrent(session);
  };
  assertCurrent();
  const values = await pushboxPreferences.chooseOverlay(filename, owner.defPath, message.overlay, message.visible, assertCurrent);
  assertCurrent();
  await session.panel.webview.postMessage({type:'pushOverlayChanged', context, request:message.request, overlay:message.overlay, visible:values[message.overlay]});
}

async function updateAirPushPreference(session, message) {
  const filename = session.airPath;
  const document = openAirDocument(filename) || await vscode.workspace.openTextDocument(filename);
  const scope = airPushOwnerScope(session), context = pushPreferenceContext(session, scope);
  if (session.disposed || session.unavailable || session.airPath !== filename || scope.ambiguous || message.context !== context) throw new Error('The push-box preview owner changed. Choose the owner and try again.');
  const revisions = pushPoseRevisions(document.getText()), anchor = revisions.get(message.action);
  if (!anchor || anchor.revision !== message.revision || !Number.isSafeInteger(message.element) || message.element < 1 || message.element > anchor.count) throw new Error('The AIR element changed after this choice. Review the current element again.');
  await pushboxPreferences.choose(filename, scope.ownerDef, message.action, message.element, anchor.revision, message.poses);
  const current = !session.disposed && session.airPath === filename && pushPreferenceContext(session, airPushOwnerScope(session)) === context;
  if (!current) return;
  await session.panel.webview.postMessage({
    type: 'pushPreferencesChanged', request: message.request, context,
    preferences: projectPushPosePreferences(pushboxPreferences.records(filename, scope.ownerDef), pushPoseRevisions(document.getText()))
  });
}

async function chooseAirPushOwner(session) {
  const filename = session.airPath, scope = airPushOwnerScope(session);
  if (scope.owners.length < 2) return;
  const choice = await vscode.window.showQuickPick([
    ...scope.owners.map(owner => ({ label: path.basename(owner), description: owner, owner: airPanelKey(owner) })),
    { label: 'AIR-only preview', description: path.basename(filename), owner: '' }
  ], { title: 'Push-box preview owner' });
  if (!choice || session.disposed || session.unavailable || session.airPath !== filename) return;
  const current = airPushOwnerScope(session);
  if (choice.owner && !current.owners.some(owner => airPanelKey(owner) === choice.owner)) throw new Error('That character no longer owns this AIR preview. Refresh the owner choices.');
  const document = openAirDocument(filename) || await vscode.workspace.openTextDocument(filename);
  if (session.disposed || session.unavailable || session.airPath !== filename) return;
  session.pushOwnerScope = choice.owner;
  await session.panel.webview.postMessage({ type: 'model', model: clientModel(session, document.getText()) });
}

function airPushboxContext(session, scope, text, constantsText, runtimeOptions, parsed = {}) {
  const constantsKey = scope.assigned ? airPanelKey(scope.assigned) : '';
  const language = airPushLanguage(session, scope, constantsText);
  const context = pushboxFrameContext(text, {
    ...runtimeOptions, ...parsed, ownerDef: scope.ownerDef, ownerAmbiguous: scope.ambiguous,
    constantsFingerprint: airBatchScope.sourceFingerprint(JSON.stringify([language, constantsText.replace(/^\uFEFF/, '')]))
  });
  context.language = language;
  context.token = airBatchScope.sourceFingerprint(JSON.stringify([pushPreferenceContext(session, scope), constantsKey, context.sourceFingerprint, context.constantsFingerprint, context.capabilityFingerprint]));
  return context;
}

async function resolveAirPushboxRequest(session, message, options = {}) {
  const filename = session.airPath, scope = airPushOwnerScope(session);
  const airDocument = openAirDocument(filename) || await vscode.workspace.openTextDocument(filename);
  const constantsDocument = options.editConstants && scope.constantsPath ? await vscode.workspace.openTextDocument(scope.constantsPath) : null;
  const currentScope = airPushOwnerScope(session);
  if (session.disposed || session.unavailable || session.airPath !== filename || scope.constantsPath !== currentScope.constantsPath) throw new Error('The AIR viewer changed context. Select the element again.');
  const text = airDocument.getText(), constantsText = constantsDocument?.getText() ?? airConstantsText(currentScope);
  const context = airPushboxContext(session, currentScope, text, constantsText, collisionRuntimeOptions(filename));
  if (!message.pushContext || message.pushContext !== context.token) throw new Error('The AIR, constants, or owner changed. Reopen the current push-box controls before applying this request.');
  if (context.ownerAmbiguous) throw new Error('Choose a character owner before editing or copying push boxes.');
  if (!context.frameFingerprint(message.action, message.element)) throw new Error('Select one exact authored AIR element before editing or copying push boxes.');
  return { airDocument, constantsDocument, constantsText, context };
}

function airRunContext(session) {
  return {
    filename: session.airPath, binding: session.sourceReturnContext,
    disposed: session.disposed, unavailable: session.unavailable || !airCharacterShell.supports(session),
    transferPinned: session.transferPinned
  };
}

// After a paired save or Undo wrote the AIR, the editor may still hold its earlier, clean text: VS Code reloads such a
// document late, and may not watch a file outside the workspace at all. Until it does, the Viewer shows the file.
const EDITOR_BEHIND = 'VS Code has not reloaded this AIR. This Viewer shows the saved file; editing is held. Use “Reload AIR from disk” in this AIR Viewer, which opens the file beside it and keeps the Viewer open.';
// A repeated sprite ID means its first physical row, so later rows are entered first and overwritten.
const spritesByKey = archive => new Map([...archive.sprites].reverse().map(sprite => [sprite.group + ',' + sprite.number, sprite]));
// A refused edit answers the page, so that nothing there is left changed or waiting.
function refuseBehind(session, message) {
  const post = reply => { if (!session.disposed) session.panel.webview.postMessage(reply); };
  post({ type: 'error', held: true, operation: message?.type, message: EDITOR_BEHIND, editRequestId: message?.editRequestId, runtimeRequestId: message?.runtimeRequestId, actionRequestId: message?.actionRequestId });
  if (/^saveAir/.test(message?.type || '')) post({ type: 'sourceSaveStatus', state: sourceState(airLiveDocument(session.airPath), path.basename(session.airPath)), message: EDITOR_BEHIND });
  vscode.window.showWarningMessage(EDITOR_BEHIND);
}
// On request only: opens the exact file beside the Viewer and waits for VS Code to reload it. Nothing is saved or
// reverted: a revert command cannot be limited to one document, so it is left to the person.
async function reloadBehindAir(session) {
  if (!airEditorBehind(session)) return;
  const say = text => { if (!session.disposed) session.panel.webview.postMessage({ type: 'airGestureStatus', text, idle: true }); };
  const filename = session.airPath, dirty = () => airLiveDocument(filename)?.isDirty;
  const caughtUp = async () => {
    for (let step = 0; step < 20; step += 1) {
      const document = airLiveDocument(filename);
      if (document && (document.isDirty || document.getText() === savedAirText(filename))) return !document.isDirty;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    return false;
  };
  try {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(filename));
    if (document.isDirty) return say('This AIR has unsaved editor changes, so it was not reloaded.');
    await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside, preview: false });
    const done = await caughtUp();
    if (!done) return say(dirty() ? 'This AIR has unsaved editor changes, so it was not reloaded. Editing stays held.'
      : 'VS Code still has the earlier text, so editing stays held. In the opened ' + path.basename(filename) + ' editor, check that it has no changes of yours, then run “File: Revert File”.');
    delete session.editorBehind;
    if (!session.disposed) await session.panel.webview.postMessage({ type: 'model', model: clientModel(session, airLiveDocument(filename).getText()) });
    say('AIR reloaded from disk. Editing is available again.');
  } catch (error) { say('The AIR could not be reloaded: ' + error.message); }
}
const savedAirText = filename => fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, '');
// Held until the editor's document is exactly the saved file and clean, or is closed. An edit made to the outdated
// document does not end the hold.
function airEditorBehind(session) {
  if (!session.editorBehind) return false;
  const document = airLiveDocument(session.airPath);
  try { if (document && (document.isDirty || document.getText() !== savedAirText(session.airPath))) return true; } catch (_) { return true; }
  delete session.editorBehind;
  return false;
}
// Messages that only look or navigate. Everything else could edit from the editor's outdated text.
const BEHIND_ALLOWED = new Set(['frame', 'airViewerRendererReady', 'airViewerRendererConfirm', 'actionSelected', 'runtimeDraftSync', 'revokeCollisionEditReview', 'saveCollisionAppearance', 'configureExperience', 'actionThumbnails', 'thumbnails', 'airTickSelection', 'airHeaderSizeReady', 'reveal', 'revealSource', 'openAirCodeSource',
  'openSff', 'openReferences', 'openExactActionUse', 'openConnectedAir', 'setPreviewPalette', 'clearGroupPreviewPalette', 'previewLayerFrame', 'tickOnionFrame', 'copyText']);

// Shows a finished paired write in the open AIR Viewers. No document is changed. Returns what could not be refreshed.
async function refreshPairedAir(airPath, sffPath) {
  const archive = readSff(sffPath), airKey = airPanelKey(airPath), sffKey = airPanelKey(sffPath), notices = [];
  for (const session of new Set([...openPanels.values(), ...transferPanels.values()])) {
    if (session.disposed || session.unavailable) continue;
    const air = airPanelKey(session.airPath) === airKey, sff = Boolean(session.sffPath) && airPanelKey(session.sffPath) === sffKey;
    if (!air && !sff) continue;
    const name = path.basename(session.airPath);
    try {
      const document = airLiveDocument(session.airPath);
      // The hold comes first, so that it applies even when the page cannot be refreshed.
      if (air && document && document.getText() !== savedAirText(session.airPath)) session.editorBehind = true;
      else delete session.editorBehind;
      if (session.sourceMutationBusy || session.sourceSaveBusy || session.runtimeBusy) { notices.push('The AIR Viewer of ' + name + ' is busy and was not refreshed.'); continue; }
      if (!await require('./asset_workspace').capture(session.panel)) { notices.push('The AIR Viewer of ' + name + ' has unfinished edits or did not answer, and was not refreshed.'); continue; }
      if (air && airLiveDocument(session.airPath)?.isDirty) notices.push(name + ' has unsaved editor changes, so its Viewer shows the editor text, not the saved file.');
      if (sff) { session.archive = archive; session.byKey = spritesByKey(archive); }
      await session.panel.webview.postMessage({ type: 'model', model: clientModel(session, readAirSource(session.airPath).text) });
      if (session.editorBehind) notices.push(EDITOR_BEHIND);
    } catch (error) { notices.push('The AIR Viewer of ' + name + ' could not be refreshed: ' + error.message); }
  }
  return [...new Set(notices)];
}

function clientModel(session, text) {
  // Covers every later redraw: an outdated clean editor text is replaced by the file's; an edited one is shown as it is.
  if (airEditorBehind(session) && !airLiveDocument(session.airPath).isDirty) text = savedAirText(session.airPath);
  const airDocument = openAirDocument(session.airPath);
  const layerAirEvidence=airDocument?.getText()===text?(airDocument.isDirty?'unsaved-editor':'saved'):'loaded-snapshot';
  const airSourceState = sourceState(airDocument, path.basename(session.airPath));
  // A preview can have exact source text after its VS Code text document is gone.
  // This is display evidence only and does not confer permission to save.
  if (!airDocument && !session.unavailable && typeof text === 'string') airSourceState.previewLoaded = true;
  const pushScope = airPushOwnerScope(session), constantsText = airConstantsText(pushScope);
  const scan = sourceScan(session);
  const capabilitySnapshot = capabilityResolver(vscode.Uri.file(session.airPath)) || {}, indexedDecision = capabilitySnapshot.capabilities?.['collision.indexed-controls'];
  const sourceFingerprint = airBatchScope.sourceFingerprint(text), parsedActions = parseAirPreview(text, session.airPath, capabilitySnapshot), sourceLines = text.split(/\r?\n/), authoredLabels = authoredActionLabels(text);
  const standards = vscode.workspace.getConfiguration?.('ikemenZss', vscode.Uri.file(session.airPath))?.get?.('animationStandardSets', DEFAULT_STANDARDS);
  const roles = clsn2BatchService?.roleOptions?.({ ownerDef: pushScope.ownerDef, airPath: session.airPath }) || { standardRoles: standardRoleHints(Array.isArray(standards) ? standards : DEFAULT_STANDARDS) };
  const poseRevisions = pushPoseRevisions(text, parsedActions);
  const actions = parsedActions.map((action, sourceOrder) => ({
    ...action, sourceText: sourceLines.slice(action.line - 1, (parsedActions[sourceOrder + 1]?.line || sourceLines.length + 1) - 1).join('\n'), sourceOrder, category: animationCategory(action.number), ...systemName(action.number), authoredName: authoredLabels.get(action.line) || '',
    pushPoseRevision: poseRevisions.get(action.number)?.revision || '',
    pushRole: classifyClsn2Role({ number: action.number, heading: clsn2ActionHeading(sourceLines, action.line - 1) }, roles),
    frames: action.frames.map((frame, frameIndex) => ({ ...frame, batchToken: frameBatchToken(session, sourceFingerprint, action.number, frameIndex, frame), spritePaletteIndex: session.byKey.get(`${frame.group},${frame.index}`)?.paletteIndex ?? null, spriteMissing: frame.group >= 0 && !session.byKey.has(`${frame.group},${frame.index}`) }))
  }));
  const editorBehind = Boolean(session.editorBehind);
  const uiOwnerHash=session.uiOwner?(savedUiAirBinding(session)?.uiOwnerHash||''):'';
  const returnIdentity=[session.airPath,session.sffPath,session.defPath||'',session.activeOwner?.defHash||'',Number(session.bindingGeneration)||0];
  if(session.uiOwner)returnIdentity.push(session.uiOwner,uiOwnerHash);
  const returnContext=crypto.createHash('sha256').update(JSON.stringify(returnIdentity)).digest('hex');
  if (session.airHistoryReady && (session.airHistoryReady.context !== returnContext ||
      session.airHistoryReady.sourceFingerprint !== sourceFingerprint)) session.airHistoryReady = null;
  if(session.sourceReturnContext!==returnContext){session.sourceReturnRequestId=-1;session.sourceReturnSelection=null;}
  session.sourceReturnContext=returnContext;session.sourceReturnFrameRefs=new Map(actions.flatMap(action=>action.frames.map((frame,index)=>[`${action.number}:${index}`,{group:frame.group,index:frame.index}])));
  const dummyCollision = dummyCollisionAvailability(session.airPath);

  const collisionCapabilities = {
    indexed: indexedDecision?.enabled === true,
    status: indexedDecision?.status || 'unknown',
    reason: indexedDecision?.message || (indexedDecision?.enabled ? 'Exact indexed collision controls are available.' : 'Exact indexed collision controls are not verified for this project target.'),
    target: capabilitySnapshot.target || null,
    fingerprint: crypto.createHash('sha256').update(JSON.stringify({ target: capabilitySnapshot.target || null, status: indexedDecision?.status || 'unknown' })).digest('hex')
  };
  const runtimeCollision = collisionRuntimeOptions(session.airPath), referenceCollisionCapabilities = { indexed: runtimeCollision.targetBuildId ? runtimeCollision.allowIndexed : undefined, stringExpressions: runtimeCollision.targetBuildId ? runtimeCollision.allowStringExpressions : undefined, dummyGroup: runtimeCollision.dummyReferenceDecision, status: runtimeCollision.allowIndexed === true ? 'supported' : runtimeCollision.targetBuildId ? 'unsupported' : 'unknown', stringExpressionStatus: runtimeCollision.allowStringExpressions === true ? 'supported' : runtimeCollision.targetBuildId ? 'unsupported' : 'unknown', dummyGroupStatus: runtimeCollision.dummyReferenceStatus, fingerprint: runtimeCollision.capabilityFingerprint || '' };
  const pushContext = airPushboxContext(session, pushScope, text, constantsText, runtimeCollision, { sourceFingerprint, actions: parsedActions });
  const exactReferences = decorateExactReferenceSnapshot(session, text, referenceCollisionCapabilities);
  const storedLayers=require('./preview_layers_store').loadPreviewLayers(session.airPath,'air',vscode.workspace.getWorkspaceFolder?.(vscode.Uri.file(session.airPath))?.uri.fsPath);
  const destinationDeps = airCharacterDefDeps(session);
  const defRoute = require('./air_destination_strip').ownerDefState(session, destinationDeps);
  const codeProjection = require('./air_code_destination').ownerCodeProjection(session, destinationDeps);
  const output = {
    sharedLayout:require('./shared_character_layers').bind(session.panel,session.sffPath,storedLayers),
    previewLayers: storedLayers,
    sourceReturnContext:returnContext,layerAirEvidence,uiOwnerHash,
    runOptions: require('./viewer_run_options').state(airRunContext(session), vscode),
    commandOptions: require('./air_cmd_destination').state(session, destinationDeps),
    soundDestinationReason: require('./air_snd_destination').state(session, destinationDeps),
    editorBehind, title: path.basename(session.airPath) + (editorBehind ? ' · saved file (editor not reloaded, editing held)' : ''), uiOwner: session.uiOwner || '', airPath: session.airPath, sffPath: session.sffPath, sourceFingerprint, bindingGeneration:Number(session.bindingGeneration)||0, activeOwnerLabel:session.activeOwner?.defPath?path.basename(session.activeOwner.defPath)+(session.activeOwner.dirty?' (saved DEF; unsaved edits pending)':''):'Choose', sessionActiveOwnerDef:session.activeOwner?.defPath||'',sessionActiveOwnerHash:session.activeOwner?.defHash||'', sessionOwnerDefs: session.ownerDefs || [], sessionOwnershipVersion: 1, ownerDefRoute: defRoute, ownerCodeRoute: codeProjection.code, ownerNavigatorRoute: codeProjection.navigator, ownerResourcesRoute: require('./air_resources_destination').ownerResourcesState(defRoute), connectedAirBinding: session.connectedAirBinding || null, connectedAirs: connectedAirDisplayItems(session.airPath, airNavigationOwnerDefs(session)),
    firstAttackAction: session.firstAttackAction || null, initialAction: session.initialAction, initialFrame: session.initialFrame, initialRightBrowserSelectionOrigin: session.initialRightBrowserSelectionOrigin, initialMarkedActions: session.initialMarkedActions || [], initialActionAnchor: session.initialActionAnchor ?? null, actions, missingSpriteFrames: actions.reduce((sum, action) => sum + action.frames.filter((frame) => frame.spriteMissing).length, 0), palettes: session.archive.palettes.map((palette) => ({ index: palette.index, group: palette.group, number: palette.number })), palettePreview: previewPreferences(session.archive, session.sffPath || session.airPath, 'air'),
    pushboxes: pushScope.ambiguous ? {} : parseSizeboxes(constantsText, { language: pushContext.language }),
    pushOverrides: projectPushboxPlan(readPushboxPlan(session.airPath), pushContext), pushContext: pushContext.token,
    pushOwnerAmbiguous: pushScope.ambiguous, pushOwnerLabel: pushScope.ownerDef ? path.basename(pushScope.ownerDef) : 'AIR-only preview', pushOwnerChoices: pushScope.owners.length > 1,
    pushOwnerSelection: session.pushOwnerScope ?? null,
    pushCanEditConstants: Boolean(pushScope.constantsPath),
    pushPreferenceContext: pushPreferenceContext(session, pushScope),
    pushOverlayOwner: Boolean(session.activeOwner),
    pushOverlays: pushboxPreferences.overlays(session.airPath,session.activeOwner?.defPath),
    pushPreferences: projectPushPosePreferences(pushScope.ambiguous ? [] : pushboxPreferences.records(session.airPath, pushScope.ownerDef), poseRevisions),
    pushCatalogUses: pushScope.ambiguous ? [] : require('./air_pushbox_workspace').forViewer(vscode, session.airPath, pushScope.ownerDef, text, runtimeCollision, { constantsText, language: pushContext.language, actions: parsedActions }),
    pushCatalogSelection: session.pushCatalogSelection || null,
    runtimeDefaults: parseRuntimeDefaults(constantsText), runtimeEntries: readRuntimePlan(session.airPath).entries, runtimeDrafts: runtimeDraftStore.read(session.airPath),
    dummyCollision, collisionCapabilities,
    sourceFiles: scan.files, sourceFindings: scan.findings, exactActionUses: exactReferences.publicUses, collisionReferences: exactReferences.publicCollisions,
    referenceSummaries: Object.fromEntries(actions.map(item => [item.number, buildAirReferenceSummary(exactReferences.publicUses, exactReferences.publicCollisions, item.number)])),
    experience: workspaceExperience('air', mode('assets', vscode.Uri.file(session.airPath))),
    sourceState: airSourceState, collisionAppearance: normalizeCollisionAppearancePreference(session.collisionAppearance), collisionAppearanceConfigured: session.collisionAppearanceConfigured === true,
    transfer: session.transferPinned ? { role: session.transferRole, sessionId: session.transferSessionId, handleId: session.transferHandleId || '' } : null
  };
  session.lastClientModel = output;
  return output;
}

function collisionCapabilityProjection(snapshot = {}, legacyDummy = false) {
  const indexed = snapshot.capabilities?.['collision.indexed-controls']?.enabled === true, allocation = snapshot.capabilities?.['collision.air-index-allocation'] || {}, stringExpressions = snapshot.capabilities?.['zss.expanded-string-expressions']?.enabled === true, dummyCapability = snapshot.capabilities?.['collision.dummy-group'], exactDummy = dummyCapability?.enabled === true, targetChannel = String(snapshot.target?.channel || '').toLowerCase(), targetVersion = String(snapshot.target?.version || '').toLowerCase(), exactStable = targetChannel === 'stable' || (/^1\.0(?:\.0)?$/.test(targetVersion) && targetChannel !== 'nightly'), dummyReferenceDecision = exactDummy ? true : dummyCapability?.status === 'removed' || exactStable ? false : undefined, dummyReferenceStatus = exactDummy ? 'supported' : dummyReferenceDecision === false ? 'unsupported' : 'unknown';
  const capabilityFingerprint = crypto.createHash('sha256').update(JSON.stringify({ target: snapshot.target || null, indexed, allocation: { enabled: allocation.enabled === true, status: allocation.status || 'unknown' }, stringExpressions, exactDummy: dummyReferenceDecision, dummyReferenceStatus })).digest('hex').toUpperCase();
  const allocationDecision = { capability: { id: 'collision.air-index-allocation' }, capabilityId: 'collision.air-index-allocation', enabled: allocation.enabled === true, status: allocation.status || 'unknown', message: allocation.message || '', capabilityFingerprint };
  return { allowDummy: legacyDummy, allowDummyReferences: exactDummy, dummyReferenceDecision, dummyReferenceStatus, allowIndexed: indexed, allowPivot: indexed, allowStringExpressions: stringExpressions, allocationDecision, target: snapshot.target || null, capabilityFingerprint, targetBuildId: snapshot.target?.buildId || snapshot.target?.version || '' };
}
function parseAirPreview(text, filename, snapshot) {
  const target = (snapshot || capabilityResolver(vscode.Uri.file(filename)) || {}).target;
  const channel = require('./air_guard_source_targets').previewChannel(target);
  return channel ? parseAir(text, { channel }) : parseAir(text);
}
function collisionRuntimeOptions(filename) { return collisionCapabilityProjection(capabilityResolver(vscode.Uri.file(filename)) || {}, dummyCollisionAvailability(filename).enabled); }
function collisionRuntimeDraftEntries(filename) { return Object.values(runtimeDraftStore.read(filename) || {}).map(record => record?.value).filter(value => value && typeof value === 'object'); }

function collisionCapabilityIdentity(runtimeOptions) {
  const supplied = runtimeOptions || {}, fingerprint = /^[A-F0-9]{64}$/.test(String(supplied.capabilityFingerprint || ''))
    ? String(supplied.capabilityFingerprint)
    : crypto.createHash('sha256').update(JSON.stringify({ target: supplied.target || null, decision: supplied.allocationDecision || null }), 'utf8').digest('hex').toUpperCase();
  const target = supplied.target || null, decision = supplied.allocationDecision || null;
  return { target, allocationDecision: decision, capabilityFingerprint: fingerprint };
}

function collisionEditCapabilityEvidence(runtimeOptions, text, selection) {
  const identity = collisionCapabilityIdentity(runtimeOptions);
  const { target, allocationDecision: decision } = identity;
  const resolved = String(target?.channel || '').toLowerCase() === 'stable' || /^1\.0(?:\.0)?$/.test(String(target?.version || '').toLowerCase()) || decision?.enabled === true;
  if (resolved) return { ...identity, inferredSourceOrder: false };
  const action = parseAir(String(text || '')).filter(item => item.number === Number(selection?.action))[Number(selection?.actionOccurrence || 0)], frame = action?.frames?.[Number(selection?.elementIndex)], key = selection?.groupKey === 'clsn2' ? 'clsn2' : 'clsn1', records = frame?.[`${key}AuthoredRecords`] || [];
  const sequential = records.every((record, index) => Number(record.authoredIndex ?? record.index) === index);
  if (!frame || !sequential) return { ...identity, inferredSourceOrder: false };
  return { ...identity, target: { channel: 'stable', version: '1.0', buildId: 'sequential-source-order-fallback' }, inferredSourceOrder: true };
}

function rotateCollisionEditSession(session) { session.collisionEditSessionId = crypto.randomBytes(24).toString('hex'); session.collisionEditEpoch = 0; session.collisionEditPrepareRequest = null; session.collisionEditPrepareGeneration = 0; }
function revokeAirCollisionEditReview(session, options = {}) {
  if (!session) return 0;
  revokeAirCollisionEditApplyAuthority(session);
  session.collisionEditReviewRequest = null;
  if (options.terminal) session.collisionEditSourceAvailable = false;
  const current = Number(session.collisionEditEpoch || 0);
  if (!Number.isSafeInteger(current) || current >= Number.MAX_SAFE_INTEGER) rotateCollisionEditSession(session); else session.collisionEditEpoch = current + 1;
  return session.collisionEditEpoch;
}
function revokeAirCollisionEditReviewForRequest(session, request) {
  if (!Number.isSafeInteger(request) || session?.collisionEditReviewRequest !== request) return false;
  revokeAirCollisionEditReview(session); return true;
}
function exactCollisionEditRequest(request) {
  try {
    if (!request || Object.getPrototypeOf(request) !== Object.prototype) return null;
    const expected = ['action', 'actionOccurrence', 'elementIndex', 'groupKey', 'operation', 'request', 'slot'];
    if (Object.keys(request).sort().join(',') !== expected.join(',')) return null;
    const operation = request.operation;
    if (!operation || Object.getPrototypeOf(operation) !== Object.prototype || typeof operation.kind !== 'string') return null;
    const operationKeys = Object.keys(operation).sort(), rectOperation = operation.kind === 'add' || operation.kind === 'edit';
    if (rectOperation ? operationKeys.join(',') !== 'kind,rect' : operationKeys.join(',') !== 'kind' || !['delete', 'return-to-default'].includes(operation.kind)) return null;
    if (rectOperation && (!Array.isArray(operation.rect) || operation.rect.length !== 4 || !operation.rect.every(Number.isSafeInteger))) return null;
    const normalized = rectOperation ? { kind: operation.kind, rect: operation.rect.map(Number) } : { kind: operation.kind };
    if (!Number.isSafeInteger(request.request) || request.request < 0 || !Number.isSafeInteger(request.action) || request.actionOccurrence !== 0 || !Number.isSafeInteger(request.elementIndex) || request.elementIndex < 0 || !['clsn1', 'clsn2'].includes(request.groupKey) || !Number.isSafeInteger(request.slot) || request.slot < 0) return null;
    return deepFreeze({ request: request.request, action: request.action, actionOccurrence: 0, elementIndex: request.elementIndex, groupKey: request.groupKey, slot: request.slot, operation: normalized });
  } catch (_) { return null; }
}
function airInspectorOwnerActive(session){return Boolean(session?.panel?.active&&session.panel.visible!==false||require('./air_inspector_companion').hasActiveInspector(session));}
function collisionEditSessionCurrent(session, epoch, request) { return Boolean(session && !session.disposed && session.collisionEditSourceAvailable !== false && airInspectorOwnerActive(session) && session.collisionEditEpoch === epoch && session.collisionEditReviewRequest === request); }
async function currentCollisionEditDocument(session, workspace) {
  const wanted = path.resolve(session.airPath), open = (workspace.textDocuments || []).find(item => !item.isClosed && path.resolve(item.fileName) === wanted);
  const document = open || await workspace.openTextDocument(session.airPath);
  if (!document || document.isClosed || path.resolve(document.fileName) !== wanted || !Number.isSafeInteger(document.version) || document.version < 0) throw new Error('The exact open AIR document is unavailable.');
  return document;
}
const MAX_COLLISION_EDIT_PREPARE_AFFECTED = 128;
function exactCollisionEditPrepareRequest(request) {
  try {
    if (!request || Object.getPrototypeOf(request) !== Object.prototype) return null;
    const expected = ['action', 'actionOccurrence', 'elementIndex', 'groupKey', 'intent', 'request', 'slot', 'viewerEditEpoch'];
    if (Object.keys(request).sort().join(',') !== expected.join(',')) return null;
    const descriptors = Object.getOwnPropertyDescriptors(request);
    if (expected.some(key => !descriptors[key] || !Object.prototype.hasOwnProperty.call(descriptors[key], 'value'))) return null;
    const value = key => descriptors[key].value, intent = typeof value('intent') === 'string' ? value('intent') : '', slot = value('slot');
    if (!['begin', 'select', 'indexed-edit', 'add', 'delete', 'clear', 'return-to-default', 'make-local'].includes(intent)) return null;
    if (!Number.isSafeInteger(value('request')) || value('request') < 0 || !Number.isSafeInteger(value('viewerEditEpoch')) || value('viewerEditEpoch') < 0 || !Number.isSafeInteger(value('action')) || value('actionOccurrence') !== 0 || !Number.isSafeInteger(value('elementIndex')) || value('elementIndex') < 0 || !['clsn1', 'clsn2'].includes(value('groupKey'))) return null;
    if (intent === 'add' ? slot !== 'append-next' : !Number.isSafeInteger(slot) || slot < 0 || intent === 'make-local' && slot !== 0) return null;
    return deepFreeze({ request: value('request'), viewerEditEpoch: value('viewerEditEpoch'), action: value('action'), actionOccurrence: 0, elementIndex: value('elementIndex'), groupKey: value('groupKey'), slot, intent });
  } catch (_) { return null; }
}
function exactCollisionEditPrepareEnvelope(message) {
  try {
    if (!message || Object.getPrototypeOf(message) !== Object.prototype) return null;
    const keys = ['action', 'actionOccurrence', 'elementIndex', 'groupKey', 'intent', 'request', 'slot', 'type', 'viewerEditEpoch'];
    if (Object.keys(message).sort().join(',') !== keys.join(',')) return null;
    const descriptors = Object.getOwnPropertyDescriptors(message);
    if (keys.some(key => !descriptors[key] || !Object.prototype.hasOwnProperty.call(descriptors[key], 'value')) || descriptors.type.value !== 'prepareCollisionEdit') return null;
    return exactCollisionEditPrepareRequest(Object.fromEntries(keys.filter(key => key !== 'type').map(key => [key, descriptors[key].value])));
  } catch (_) { return null; }
}
function collisionEditPrepareCurrent(session, epoch, request) {
  return Boolean(session && !session.disposed && session.collisionEditSourceAvailable !== false && session.panel?.visible !== false && session.collisionEditEpoch === epoch && session.collisionEditPrepareRequest === request);
}
function publicCollisionEditPrepare(exact, document, inspection, impact, hostBinding = {}, tickOwnership = {}) {
  const records = (impact.effectiveBefore || []).map(record => ({ slot: Number(record.slot), filled: record.filled === true, normalizedRect: Array.isArray(record.normalizedRect) ? record.normalizedRect.map(Number) : null, sourceLine: Number.isSafeInteger(record.sourceLine) ? record.sourceLine : null, authoredLabel: Number.isSafeInteger(record.authoredLabel) ? record.authoredLabel : null, allocation: String(record.allocation || 'unknown') }));
  const affectedAll = impact.ownership?.affected?.frames || [], affected = affectedAll.slice(0, MAX_COLLISION_EDIT_PREPARE_AFFECTED).map(frame => ({ elementIndex: Number(frame.elementIndex), elementNumber: Number(frame.elementNumber), frameLine: Number(frame.frameLine), ownership: String(frame.ownership || '') })), upstreamOmitted = Number(impact.ownership?.affected?.omitted || 0);
  const seed = {
    request: exact.request, viewerEditEpoch: exact.viewerEditEpoch, status: 'ready', available: true,
    binding: { documentVersion: document.version, sourceFingerprint: impact.sourceFingerprint, capabilityFingerprint: impact.capabilityFingerprint, inspectionHash: inspection.inspectionHash, impactHash: impact.impactHash, airIdentityFingerprint: String(hostBinding.airIdentityFingerprint || ''), sessionFingerprint: String(hostBinding.sessionFingerprint || ''), runtimePlansFingerprint: String(hostBinding.runtimePlansFingerprint || ''), hostEditEpoch: Number(hostBinding.hostEditEpoch) },
    selection: { action: exact.action, actionOccurrence: 0, elementIndex: exact.elementIndex, groupKey: exact.groupKey, slot: exact.slot === 'append-next' ? records.length : exact.slot, intent: exact.intent, profile: impact.selection.profile },
    group: impact.selection.group, records,
    ownership: { kind: impact.ownership.kind, ownerLine: impact.ownership.ownerLine, fallbackLine: impact.ownership.fallbackLine, materializationOnEdit: impact.materializationOnEdit === true, materializesCount: Number(impact.materializesCount || 0), affected: { count: Number(impact.ownership.affected.count || 0), ownerCount: Number(impact.ownership.affected.ownerCount || 0), inheritorCount: Number(impact.ownership.affected.inheritorCount || 0), frames: affected, omitted: Math.max(0, affectedAll.length - affected.length) + upstreamOmitted } },
    returnToDefaultsAvailable: impact.returnToDefaultsAvailable === true,
    ...tickOwnership,
    limitations: (impact.limitations || []).map(String)
  };
  return deepFreeze(seed);
}

function prepareTickCollisionOwnership(session, claim, exact, text, capability, impact, workspace) {
  if (!currentAirTickMode(session) || !['begin', 'select', 'indexed-edit', 'return-to-default', 'make-local'].includes(exact.intent)) return;
  const unavailable = (returnReason, makeLocalReason = returnReason) => ({
    tickReturnToDefault: { available: false, reason: returnReason },
    tickMakeLocal: { available: false, reason: makeLocalReason }
  });
  const invalidSelection = () => unavailable('Select one current finite tick to return its local collision block to Default.',
    'Select one current finite tick to make its inherited collision block local.');
  if (!claim || claim !== session.airTickSelection || claim.intervals ||
      claim.origin !== airViewerRenderer.currentIdentity(session, claim.origin) || claim.fingerprint !== impact.sourceFingerprint ||
      claim.action !== exact.action || claim.frameIndex !== exact.elementIndex ||
      exact.action !== session.selectedAction || exact.elementIndex !== session.selectedFrame) {
    return invalidSelection();
  }
  try {
    requireAirTickOwner(session, activeDefChoice.readOwner, workspace);
    const { frameElementRanges } = require('./air_preview_model');
    const ownership = frameElementRanges(text, exact.action);
    const location = require('./air_tick_edit').locateEditableTick(ownership.action, claim.tick);
    if (!location || location.frameIndex !== claim.frameIndex || location.offset !== claim.offset) {
      return invalidSelection();
    }
    const { createTickCollisionReturnEditor, createTickCollisionMakeLocalEditor } = require('./air_collision_edit_plan');
    const proofFor = createEditor => {
      try {
        const proof = createEditor(text, { groupKey: exact.groupKey, profile: impact.selection.profile,
          inferredSourceOrder: capability.inferredSourceOrder })(ownership, exact.elementIndex, claim.offset);
        const { fallbackLine, declaresOnOriginalElement, offset, afterOwnership } = proof.witness;
        return { available: true, selectionId: claim.id, fallbackLine, rects: proof.rects,
          ...(declaresOnOriginalElement && { declaresOnOriginalElement, offset, afterOwnership }) };
      } catch (error) {
        return { available: false, reason: error.message };
      }
    };
    return { tickReturnToDefault: proofFor(createTickCollisionReturnEditor), tickMakeLocal: proofFor(createTickCollisionMakeLocalEditor) };
  } catch (error) {
    return unavailable(error.message);
  }
}

async function buildAirCollisionEditPrepare(session, request, services = {}) {
  const exact = exactCollisionEditPrepareRequest(request);
  if (!exact) throw new Error('The collision editor preparation request is incomplete or contains unsupported authority fields.');
  const epoch = revokeAirCollisionEditReview(session); session.collisionEditPrepareRequest = exact.request;
  const tickClaim = session.airTickSelection;
  if (!collisionEditPrepareCurrent(session, epoch, exact.request)) throw new Error('The AIR collision editor is hidden, closed, or unavailable.');
  const document = await currentCollisionEditDocument(session, services.workspace || vscode.workspace);
  if (!collisionEditPrepareCurrent(session, epoch, exact.request)) return { stale: true, request: exact.request, viewerEditEpoch: exact.viewerEditEpoch };
  const runtimeOptions = (services.collisionRuntimeOptions || collisionRuntimeOptions)(session.airPath) || {}, text = document.getText(), capability = collisionEditCapabilityEvidence(runtimeOptions, text, exact), capabilityFingerprint = capability.capabilityFingerprint, savedRuntimePlans = (services.readRuntimePlan || readRuntimePlan)(session.airPath).entries, recoveryRuntimePlans = (services.collisionRuntimeDraftEntries || collisionRuntimeDraftEntries)(session.airPath);
  const inspection = (services.createAirCollisionInspection || createAirCollisionInspection)({ text, action: exact.action, actionOccurrence: 0, elementIndex: exact.elementIndex, target: capability.target, allocationDecision: capability.allocationDecision, capabilityFingerprint, savedRuntimePlans, recoveryRuntimePlans });
  let inspectSlot = exact.slot === 'append-next' ? 0 : exact.slot;
  let impact = (services.createAirCollisionEditImpact || createAirCollisionEditImpact)({ text, inspection, capabilityFingerprint, action: exact.action, actionOccurrence: 0, elementIndex: exact.elementIndex, groupKey: exact.groupKey, slot: inspectSlot, intent: { kind: 'inspect' } });
  if (impact.status !== 'unavailable' && exact.slot === 'append-next') {
    inspectSlot = impact.effectiveBefore.length;
    impact = (services.createAirCollisionEditImpact || createAirCollisionEditImpact)({ text, inspection, capabilityFingerprint, action: exact.action, actionOccurrence: 0, elementIndex: exact.elementIndex, groupKey: exact.groupKey, slot: inspectSlot, intent: { kind: 'inspect' } });
  }
  if (!collisionEditPrepareCurrent(session, epoch, exact.request)) return { stale: true, request: exact.request, viewerEditEpoch: exact.viewerEditEpoch };
  if (impact.status === 'unavailable') return deepFreeze({ request: exact.request, viewerEditEpoch: exact.viewerEditEpoch, status: 'unavailable', available: false, reason: impact.reason || 'The exact collision edit seed is unavailable.', returnToDefaultsAvailable: false });
  const bindingHash = value => crypto.createHash('sha256').update(String(value), 'utf8').digest('hex').toUpperCase();
  const ownership = prepareTickCollisionOwnership(session, tickClaim, exact, text, capability, impact, services.workspace || vscode.workspace);
  return publicCollisionEditPrepare(exact, document, inspection, impact, { airIdentityFingerprint: bindingHash(path.normalize(path.resolve(session.airPath))), sessionFingerprint: bindingHash(session.collisionEditSessionId), runtimePlansFingerprint: bindingHash(JSON.stringify({ saved: savedRuntimePlans, recovery: recoveryRuntimePlans })), hostEditEpoch: epoch }, ownership);
}
async function handleAirCollisionEditPrepareMessage(session, message, services = {}) {
  const generation = Number.isSafeInteger(session.collisionEditPrepareGeneration) ? session.collisionEditPrepareGeneration + 1 : 1;
  session.collisionEditPrepareGeneration = generation;
  const exact = exactCollisionEditPrepareEnvelope(message), post = services.postMessage || (payload => session.panel.webview.postMessage(payload));
  try {
    if (!exact) throw new Error('The collision editor preparation request is incomplete or contains unsupported authority fields.');
    const result = await (services.buildAirCollisionEditPrepare || buildAirCollisionEditPrepare)(session, exact, services);
    if (session.collisionEditPrepareGeneration !== generation || result.stale) return false;
    await post({ type: 'collisionEditPrepared', ...result }); return true;
  } catch (error) {
    if (session.collisionEditPrepareGeneration !== generation) return false;
    const request = exact?.request ?? null, viewerEditEpoch = exact?.viewerEditEpoch ?? null;
    if (request !== null && session.collisionEditPrepareRequest === request) revokeAirCollisionEditReview(session);
    await post({ type: 'collisionEditPrepared', request, viewerEditEpoch, status: 'error', available: false, reason: error.message }); return true;
  }
}
function collisionEditEvidence(session, request, document, services = {}) {
  const runtimeOptions = (services.collisionRuntimeOptions || collisionRuntimeOptions)(session.airPath) || {}, text = document.getText(), capability = collisionEditCapabilityEvidence(runtimeOptions, text, request), capabilityFingerprint = capability.capabilityFingerprint, savedRuntimePlans = (services.readRuntimePlan || readRuntimePlan)(session.airPath).entries, recoveryRuntimePlans = (services.collisionRuntimeDraftEntries || collisionRuntimeDraftEntries)(session.airPath);
  const inspection = (services.createAirCollisionInspection || createAirCollisionInspection)({ text, action: request.action, actionOccurrence: 0, elementIndex: request.elementIndex, target: capability.target, allocationDecision: capability.allocationDecision, capabilityFingerprint, savedRuntimePlans, recoveryRuntimePlans });
  const impact = (services.createAirCollisionEditImpact || createAirCollisionEditImpact)({ text, inspection, capabilityFingerprint, action: request.action, actionOccurrence: 0, elementIndex: request.elementIndex, groupKey: request.groupKey, slot: request.slot, intent: request.operation });
  const plan = (services.createAirCollisionEditPlan || createAirCollisionEditPlan)({ text, inspection, impact, capabilityFingerprint, action: request.action, actionOccurrence: 0, elementIndex: request.elementIndex, groupKey: request.groupKey, slot: request.slot, operation: request.operation, savedRuntimePlans, recoveryRuntimePlans });
  return { document, text, runtimeOptions, capabilityFingerprint, inspection, impact, plan };
}
function collisionEditBinding(session, evidence) { const selection = evidence.plan.selection; return deepFreeze({ airPath: path.normalize(path.resolve(session.airPath)), documentVersion: evidence.document.version, sourceFingerprint: evidence.plan.sourceFingerprint, planHash: evidence.plan.planHash, inspectionHash: evidence.plan.inspectionHash, impactHash: evidence.plan.impactHash, resultingFingerprint: evidence.plan.resultingFingerprint, capabilityFingerprint: evidence.plan.capabilityFingerprint, action: selection.action, actionOccurrence: selection.actionOccurrence, elementIndex: selection.elementIndex, groupKey: selection.groupKey, slot: selection.slot, operation: JSON.parse(JSON.stringify(selection.operation)), sessionId: session.collisionEditSessionId, editEpoch: session.collisionEditEpoch }); }
async function buildAirCollisionEditReview(session, request, services = {}) {
  if (session.airTickReviewBusy || currentAirTickMode(session)) throw new Error('Use the selected tick’s CLSN controls, or switch to Traditional timing.');
  const exact = exactCollisionEditRequest(request); if (!exact) throw new Error('The collision edit request is incomplete or contains unsupported scope evidence.');
  const epoch = revokeAirCollisionEditReview(session); session.collisionEditReviewRequest = exact.request;
  if (!collisionEditSessionCurrent(session, epoch, exact.request)) throw new Error('The AIR collision editor is hidden, closed, or unavailable.');
  const workspace = services.workspace || vscode.workspace, document = await currentCollisionEditDocument(session, workspace);
  if (!collisionEditSessionCurrent(session, epoch, exact.request)) return { stale: true, request: exact.request };
  const evidence = collisionEditEvidence(session, exact, document, services);
  if (!collisionEditSessionCurrent(session, epoch, exact.request)) return { stale: true, request: exact.request };
  if (evidence.plan.status !== 'ready' || evidence.plan.ready !== true) return { request: exact.request, status: evidence.plan.status, available: false, reason: evidence.plan.reason || evidence.impact.reason || 'This exact collision edit is unavailable.', returnToDefaultsAvailable: evidence.impact.returnToDefaultsAvailable === true };
  const binding = collisionEditBinding(session, evidence), issued = (services.issueAirCollisionEditApplyAuthority || issueAirCollisionEditApplyAuthority)({ plan: evidence.plan, binding }, services.tokenFactory);
  if (!issued || !collisionEditSessionCurrent(session, epoch, exact.request)) { revokeAirCollisionEditReview(session); return { stale: true, request: exact.request }; }
  session.collisionEditApplyAuthority = issued.authority;
  return { request: exact.request, status: 'ready', available: true, review: issued.public, returnToDefaultsAvailable: evidence.impact.returnToDefaultsAvailable === true };
}
async function rebuildAirCollisionEditReview(session, authority, services = {}) {
  if (!authority || session.collisionEditSourceAvailable === false || session.disposed || !airInspectorOwnerActive(session) || authority.binding.sessionId !== session.collisionEditSessionId || authority.binding.editEpoch !== session.collisionEditEpoch) return null;
  const request = deepFreeze({ request: Number(session.collisionEditReviewRequest), action: authority.plan.selection.action, actionOccurrence: authority.plan.selection.actionOccurrence, elementIndex: authority.plan.selection.elementIndex, groupKey: authority.plan.selection.groupKey, slot: authority.plan.selection.slot, operation: JSON.parse(JSON.stringify(authority.plan.selection.operation)) });
  const document = await currentCollisionEditDocument(session, services.workspace || vscode.workspace);
  if (session.collisionEditSourceAvailable === false || session.disposed || !airInspectorOwnerActive(session) || authority.binding.sessionId !== session.collisionEditSessionId || authority.binding.editEpoch !== session.collisionEditEpoch) return null;
  const evidence = collisionEditEvidence(session, request, document, services), binding = collisionEditBinding(session, evidence);
  return (services.sameAirCollisionEditApplyReview || sameAirCollisionEditApplyReview)(authority, evidence.plan, binding) ? { request, evidence, binding } : null;
}
function currentCollisionApplyEnvelope(session, message) {
  try { return Boolean(message && Object.getPrototypeOf(message) === Object.prototype && Object.keys(message).sort().join(',') === 'request,token,type' && message.type === 'applyReviewedCollisionEdit' && Number.isSafeInteger(message.request) && message.request === session.collisionEditReviewRequest); }
  catch (_) { return false; }
}
function retireCollisionEditAttempt(session, authority) {
  const binding = authority?.binding;
  if (binding && session.collisionEditSessionId === binding.sessionId && session.collisionEditEpoch === binding.editEpoch && !session.collisionEditApplyAuthority) revokeAirCollisionEditReview(session);
}
async function applyReviewedAirCollisionEdit(session, token, services = {}, envelope = null) {
  if (session.airTickReviewBusy) throw new Error('Finish the current tick review before applying a collision edit.');
  if (currentAirTickMode(session)) throw new Error('Switch to Traditional timing before applying a Traditional collision review.');
  const authority = (services.consumeAirCollisionEditApplyAuthority || consumeAirCollisionEditApplyAuthority)(session, token);
  if (!authority) throw new Error('That AIR collision edit review is invalid, stale, or already consumed. Review the draft again.');
  if (envelope !== null && !currentCollisionApplyEnvelope(session, envelope)) { retireCollisionEditAttempt(session, authority); throw new Error('The collision Apply request contains unsupported or stale fields. Review the draft again.'); }
  if (session.collisionEditApplyBusy) { retireCollisionEditAttempt(session, authority); throw new Error('Another reviewed AIR collision edit is already being applied.'); }
  session.collisionEditApplyBusy = true;
  let fullDiff, pathDetails;
  try {
    const first = await rebuildAirCollisionEditReview(session, authority, services); if (!first) throw new Error('The AIR source, capability, runtime plans, selection, or reviewed collision edit changed before confirmation.');
    const { text: reviewText, plan: reviewPlan } = first.evidence;
    const selection = reviewPlan.selection, filename = authority.binding.airPath;
    const owner = session.activeOwner?.defHash ? session.activeOwner.defPath : '';
    const summary = composeCollisionReview({
      air: filename, owner, text: reviewText, patch: reviewPlan.patch,
      target: `Action ${selection.action} · element ${selection.elementIndex + 1} · ${selection.group}[${selection.slot}] · ${selection.operation.kind}`,
      impactText: [reviewPlan.impact, reviewPlan.ownership?.kind].filter(Boolean).join('\n'),
      footer: 'The extension will not explicitly save. One VS Code Undo is expected; VS Code Auto Save may persist the editor change.'
    });
    const api = services.collisionReviewApi || vscode, detail = summary.detail;
    fullDiff = prepareCollisionReview(api, session.panel, filename, { before: reviewText, after: summary.after });
    if (summary.pathDetails !== null) pathDetails = prepareCollisionReview(api, session.panel, filename, { pathDetails: summary.pathDetails });
    const window = services.window || vscode.window, choice = 'Apply Reviewed AIR Edit';
    const diffChoice = 'Open Full Diff', pathChoice = 'Open Path Details';
    const choices = [choice, diffChoice];
    if (pathDetails) choices.push(pathChoice);
    const confirmed = await window.showWarningMessage('Apply this exact reviewed AIR collision edit?', { modal: true, detail }, ...choices);
    const preview = confirmed === diffChoice ? fullDiff : confirmed === pathChoice ? pathDetails : null;
    if (preview) {
      const description = confirmed === diffChoice ? 'diff' : 'path details';
      await preview.open(async () => {
        if (!await rebuildAirCollisionEditReview(session, authority, services)) {
          throw new Error(`The AIR source, capability, runtime plans, selection, or reviewed collision edit changed before opening the read-only ${description}.`);
        }
      });
      return { status: 'cancelled', message: `Opened the read-only AIR ${description}. Return to the viewer and review the draft again before applying.` };
    }
    if (confirmed !== choice) return { status: 'cancelled', message: 'AIR collision edit cancelled. Review the draft again before applying.' };
    const final = await rebuildAirCollisionEditReview(session, authority, services); if (!final) throw new Error('The AIR source, capability, runtime plans, selection, or reviewed collision edit changed during confirmation.');
    const { document, text, plan } = final.evidence, patch = plan.patch, expected = text.slice(0, patch.start) + patch.replacement + text.slice(patch.end);
    if (path.resolve(document.fileName) !== path.resolve(session.airPath) || document.version !== authority.binding.documentVersion || airBatchScope.sourceFingerprint(text) !== plan.sourceFingerprint || text.slice(patch.start, patch.end) !== patch.before || airBatchScope.sourceFingerprint(expected) !== plan.resultingFingerprint) throw new Error('The exact AIR document or reviewed patch changed before Apply.');
    const operation = deepFreeze({ schema: REVIEWED_WORKSPACE_PATCH_SCHEMA, version: 1, sourcePath: path.normalize(path.resolve(session.airPath)), sourceWasOpen: true, documentVersion: authority.binding.documentVersion, sourceWasDirty: document.isDirty, beforeHash: plan.sourceFingerprint, afterHash: plan.resultingFingerprint, start: patch.start, end: patch.end, before: patch.before, replacement: patch.replacement, policy: patch.start === patch.end ? 'insert' : patch.replacement ? 'replace' : 'remove' });
    try { await (services.applyReviewedWorkspacePatch || applyReviewedWorkspacePatch)(document, operation, { workspace: services.workspace || vscode.workspace, WorkspaceEdit: services.WorkspaceEdit || vscode.WorkspaceEdit, Range: services.Range || vscode.Range }); }
    catch (error) {
      if (error?.code === 'reviewed-workspace-patch:apply-rejected') throw new Error('VS Code rejected the reviewed AIR collision edit. No success is claimed.');
      if (error?.code === 'reviewed-workspace-patch:postcondition') throw new Error('The editor result differs from the reviewed AIR text. Use ordinary editor review or Undo; no rollback was guessed.');
      if (error?.code === 'reviewed-workspace-patch:offset-mismatch') throw new Error('The reviewed AIR patch no longer maps to exact editor positions.');
      throw error;
    }
    revokeAirCollisionEditReview(session); return { status: 'applied', message: 'Applied the exact reviewed AIR collision edit to the open document. The extension did not explicitly save; VS Code Undo is available.' };
  } finally {
    try { pathDetails?.discard(); }
    finally {
      try { fullDiff?.discard(); }
      finally { session.collisionEditApplyBusy = false; retireCollisionEditAttempt(session, authority); }
    }
  }
}
async function handleAirCollisionEditApplyMessage(session, message, services = {}) {
  const request = message && Number.isSafeInteger(message.request) ? message.request : null;
  try { const result = await applyReviewedAirCollisionEdit(session, message?.token, services, message); await session.panel.webview.postMessage({ type: 'collisionEditApplied', request, ...result }); }
  catch (error) { await session.panel.webview.postMessage({ type: 'collisionEditApplied', request, status: 'error', message: error.message }); }
}

function viewerHtml(model, session) {
  model = { ...model, experience: model.experience || workspaceExperience('air', 'learning') };
  if (session && airCharacterShell.supports(model) && !session.transferPinned && !session.connectedAirBinding) {
    const explorer = require('./viewer_project_explorer');
    const route = require('./air_destination_strip').ownerDefRoute(session, airCharacterDefDeps(session));
    const project = explorer.snapshot(route, explorer.fileStamp, 'air');
    session.projectExplorer = { model: project, binding: crypto.randomUUID() };
    model.projectExplorer = explorer.projection(project, session.projectExplorer.binding);
  }
  const stageSource = model.sourceKind === 'stage';
  const actionListSection = stageSource ? 'airStageActions' : model.transfer ? 'airTransferActions' : 'airActions';
  const actionListDeleteHint = model.transfer?.role === 'source'
    ? 'This Transfer Source is read-only. Open the destination or exit Transfer to edit this AIR.'
    : stageSource && model.capabilities?.actionDelete === false
      ? 'Animation deletion is unavailable for this Stage AIR.'
      : stageSource || model.transfer ? 'Focus an animation and press Delete to review deletion in this viewer.' : '';
  // A Stage host supplies explicit authority for each shared control. Character AIR keeps its existing defaults.
  const stageCapabilities = stageSource ? {
    save: true, saveAs: false, actionCreate: true, actionDuplicate: true, actionDelete: true,
    frameEdit: true, collisionEdit: true, source: true, palette: true,
    gifImport: false, actionLog: false, characterReferences: false, runtime: false,
    push: false, transfer: false, ...(model.capabilities || {})
  } : null;
  const stageHeaderOptions = stageSource ? { universalModel: model.toolbarModel || require('./stage_workspace').stageToolbarModel({filename:model.airPath,payload:{filename:model.airPath,sffPath:model.sffPath}}), universalSurfaceId:'stage.workspace', includeUniversal:true, includeLayout:false } : { roster: !model.transfer, airFileGroup: airCharacterShell.supports(model) };
  model.dummyCollision = model.dummyCollision || { enabled: false, reason: 'Dummy collision requires a project assigned to IKEMEN Nightly.' };
  model.collisionCapabilities = model.collisionCapabilities || { indexed: false, status: 'unsupported', reason: 'Indexed collision controls require a verified supporting engine target.', target: null, fingerprint: '' };
  const constants = model.runtimeDefaults || {}, pairText = (value) => Array.isArray(value) ? value.join(', ') : 'not declared';
  const collisionContext = `Character scale ${constants.xscale ?? 'default'} × ${constants.yscale ?? 'default'} · pushfactor ${constants.pushFactor ?? 'default'} · weight ${constants.weight ?? 'default'}\nPlayer guard distance X ${pairText(constants.guardWidth)} · Y ${pairText(constants.guardHeight)} · Z ${pairText(constants.guardDepth)}\nProjectile guard distance X ${pairText(constants.projectileGuardWidth)} · Y ${pairText(constants.projectileGuardHeight)} · Z ${pairText(constants.projectileGuardDepth)}\nPlayer depth ${pairText(constants.playerDepth)} · default attack.depth ${pairText(constants.attackDepth)}`;
  const token = nonce(), initial = JSON.stringify(model).replace(/</g, '\\u003c');
  const hostedToken = session && !model.transfer && !stageSource ? token : null;
  const tickEditClient = require('./air_tick_edit_client');
  if (session) {
    session.airHistoryReady = null;
    session.airRenderer = hostedToken ? { token: hostedToken, issued: 0, current: null } : null;
  }
  let page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'nonce-${token}'; style-src-attr 'unsafe-inline'; script-src 'nonce-${token}';">
  <style nonce="${token}">
  *{box-sizing:border-box}body{margin:0;height:100vh;overflow:hidden;color:var(--vscode-foreground);background:var(--vscode-editor-background);font-family:var(--vscode-font-family)}button,select,input{color:inherit;background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);padding:5px}button{cursor:pointer}button.active{outline:2px solid var(--vscode-focusBorder)}.muted{color:var(--vscode-descriptionForeground);font-size:12px}.toolbar{height:68px;border-bottom:1px solid var(--vscode-panel-border);display:flex;align-items:center;gap:6px;padding:7px 10px;flex-wrap:wrap}.title{font-weight:700;margin-right:8px}.workspace{height:calc(100vh - 68px);display:grid;grid-template-columns:245px minmax(430px,1fr) 360px}.rail{overflow:auto;padding:10px}.left{border-right:1px solid var(--vscode-panel-border)}.right{border-left:1px solid var(--vscode-panel-border)}.center{min-width:0;display:grid;grid-template-rows:minmax(300px,1fr) 126px;overflow:hidden}.stage{position:relative;overflow:hidden;background:#292929}.stage canvas{position:absolute;inset:0;display:block;width:100%;height:100%;image-rendering:pixelated;cursor:grab}.stage canvas.panning{cursor:grabbing}.stage canvas.editing{cursor:crosshair}.strip{border-top:1px solid var(--vscode-panel-border);display:flex;gap:7px;overflow:auto;padding:8px}.frame{min-width:100px;height:106px;padding:4px;background:transparent;border:1px solid var(--vscode-panel-border);display:grid;grid-template-rows:72px 1fr;color:inherit}.frame.marked{box-shadow:inset 0 0 0 2px var(--vscode-charts-green)}.frame.collision-affected{outline:2px dashed var(--vscode-editorWarning-foreground);outline-offset:-3px}.frame.missing{border:2px solid var(--vscode-errorForeground)}#strip .frame.missing{border-color:var(--vscode-errorForeground)!important}body[data-viewer-colors="on"] #strip .frame.selected{position:relative;background:var(--vscode-list-activeSelectionBackground)!important;color:var(--vscode-list-activeSelectionForeground)!important}body[data-viewer-colors="on"] #strip .frame.selected::after{content:"";position:absolute;left:6px;right:6px;top:2px;height:2px;background:var(--vscode-list-activeSelectionForeground)}body:is(.vscode-high-contrast,.vscode-high-contrast-light) #strip .frame.selected{position:relative;background:transparent!important;color:var(--vscode-foreground)!important}body:is(.vscode-high-contrast,.vscode-high-contrast-light) #strip .frame.selected::after{content:"";position:absolute;left:6px;right:6px;top:2px;height:2px;background:currentColor}.frame.selected{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}.frame-thumbnail{width:90px;height:68px;display:grid;place-items:center;font-size:12px;background:var(--vscode-editor-background);color:var(--vscode-descriptionForeground)}.frame img{width:90px;height:68px;object-fit:contain;image-rendering:pixelated;background:#252525}.action{display:block;width:100%;text-align:left;border:0;background:transparent;padding:6px}.action:hover{background:var(--vscode-list-hoverBackground)}.action.selected{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}h3{margin:8px 0}label.block{display:block;margin:8px 0 4px}.readout{padding:7px;background:var(--vscode-textBlockQuote-background);margin:8px 0;white-space:pre-wrap}.tabs{display:flex;gap:3px;flex-wrap:wrap}.tab{flex:1;min-width:56px}.panel{display:none}.panel.active{display:block}.row{display:grid;grid-template-columns:1fr 64px 64px;gap:5px;align-items:center;margin:7px 0}.frame-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.frame-fields label{font-size:11px}.frame-fields input{display:block;width:100%;margin-top:2px}.legend{display:grid;grid-template-columns:16px 1fr;gap:6px;align-items:center;margin:5px 0}.swatch{width:14px;height:14px}.outline{background:transparent!important;border:2px dashed currentColor}.collision-appearance{margin:10px 0;padding:8px;border:1px solid var(--vscode-panel-border)}.collision-appearance legend{font-weight:700}.appearance-row{display:grid;grid-template-columns:94px minmax(80px,1fr) 58px;gap:5px;align-items:center;margin:5px 0}.appearance-row input[type=range]{width:100%;padding:0}.appearance-row input[type=number]{width:58px}.appearance-colors{display:grid;grid-template-columns:1fr 1fr;gap:5px}.appearance-colors label{display:grid;grid-template-columns:1fr 34px;align-items:center;font-size:11px}.appearance-colors input[type=color]{width:34px;height:26px;padding:1px}.box-list{font-family:var(--vscode-editor-font-family);font-size:12px;white-space:pre-wrap}.coords{display:grid;grid-template-columns:repeat(4,1fr);gap:4px}.coords input{width:100%}.runtime-values{display:grid;grid-template-columns:repeat(2,1fr);gap:5px}.runtime-values label{font-size:11px}.runtime-values input{display:block;width:100%;margin-top:2px}.edit-buttons{display:flex;gap:4px;flex-wrap:wrap;margin:6px 0}.finding{border:1px solid var(--vscode-panel-border);border-left:4px solid var(--vscode-descriptionForeground);padding:7px;margin:7px 0}.finding.explicit{border-left-color:#45d483}.finding.inferred{border-left-color:#f0c24b}.finding.ambiguous,.finding.shared{border-left-color:#e8894a}.finding-title{display:flex;gap:6px;align-items:center;font-weight:700}.badge{font-size:10px;border:1px solid currentColor;border-radius:8px;padding:1px 5px;margin-left:auto}.finding button{margin-top:6px}.error{color:var(--vscode-errorForeground)}
  
body{display:flex;flex-direction:column}.toolbar{height:auto;min-height:68px;flex:none}.workspace{height:auto;flex:1;min-height:0;grid-template-columns:minmax(160px,245px) minmax(240px,1fr) minmax(250px,360px)}.rail{min-width:0}.rail input,.rail select{min-width:0;max-width:100%}.readout,.box-list{overflow-wrap:anywhere}.center{grid-template-rows:minmax(240px,1fr) 126px}
@media(max-width:850px){.workspace{overflow:auto;grid-template-columns:minmax(150px,1fr) minmax(0,2fr);grid-template-rows:390px auto;align-content:start}.center{grid-column:2;grid-row:1}.left{grid-column:1;grid-row:1}.right{grid-column:1 / -1;grid-row:2;overflow:visible}.toolbar{gap:4px}.right .tabs{position:sticky;top:0;background:var(--vscode-editor-background);z-index:2}}
 @media(max-width:480px){.workspace{display:flex;flex-direction:column}.center{order:-1;min-height:360px;flex:none}.left{max-height:220px;flex:none}.right{flex:none}}
 .stage{background:#132033}
${require('./viewer_appearance_preferences').css(require('./viewer_appearance_preferences').read(vscode,'air',model.airPath))}</style></head><body>
  <div class="toolbar"><span class="title" id="title"></span><button id="experience" title="Configure expanded or compact explanations for SFF, AIR, SND, and palette work">${model.experience.label}</button><button id="saveAir" title="Save the complete open AIR document to disk; viewer-only drafts are not applied">Save AIR</button><button id="saveAirAs" title="Save a copy of the focused AIR file under a new name">Save AIR As</button><span class="muted" id="airSaveStatus"></span><button id="previousAction" title="Select the previous visible animation" data-ikm-action-icon="◀" aria-label="Previous animation"><span data-ikm-action-label>Previous Animation</span></button><button id="nextAction" title="Select the next visible animation" data-ikm-action-icon="▶" aria-label="Next animation"><span data-ikm-action-label>Next Animation</span></button><button id="play">Play</button><button id="prev" title="Previous frame" data-ikm-action-icon="◀" aria-label="Previous frame"><span data-ikm-action-label>◀ Frame</span></button><button id="next" title="Next frame" data-ikm-action-icon="▶" aria-label="Next frame"><span data-ikm-action-label>Frame ▶</span></button><button id="fit">Fit</button><button id="actual">100%</button>${airCharacterShell.supports(model) ? '<input hidden type="checkbox" id="previewGuidesToggle" title="Drag guides in clear preview space; collision editing, sprite moves and Preview Layers take priority. Use View > Guide positions when covered."><button hidden type="button" id="previewGuidePositionsAction" title="Adjust guide positions or reset to origin"></button><button hidden type="button" id="airExtraCrossToggle" title="Open or hide the world-coordinate Extra cross tool"></button><button hidden type="button" id="airSecondaryCrossToggle" title="Show or hide the placed element origin"></button><button hidden type="button" id="airRulersToggle" title="Show or hide the pixel rulers"></button><button hidden type="button" id="airZoomOut" title="Zoom out around the preview center"></button><button hidden type="button" id="airZoomIn" title="Zoom in around the preview center"></button>' : ''}<label>Zoom <input id="zoom" type="range" min="25" max="800" value="100" style="width:100px"></label><button id="axis" class="active">Axis</button><button id="axisLayer">Axis: Front</button><button id="grid" class="active">Grid</button><label title="Proof animation frames against common backgrounds without changing AIR or SFF data">Proof <select id="proofBackground"><option value="dark">Dark</option><option value="black">Black</option><option value="white">White</option><option value="gray">Gray</option><option value="blue">Blue</option><option value="custom">Custom</option></select></label><input id="proofColor" type="color" value="#7040a0" title="Custom proof background" style="width:32px;height:28px;padding:1px"><button id="exportPreview" title="Export the visible AIR frame, layers, axes, and enabled boxes without changing source files">Export Preview PNG</button><label title="Follow each AIR frame’s assigned sprite palette. Choosing a palette temporarily previews only the current frame; turn Follow off to carry a palette across frames."><input id="followSpritePalette" type="checkbox" checked> Follow Sprite Palette</label><select id="palette" title="Temporary current-frame preview while Follow is on; turn Follow off to carry this palette across frames"></select><button id="saveAirPalette" title="Remember the selected palette for this AIR screen">Set Screen</button><button id="saveAirGroupPalette" title="Remember the selected palette for the current sprite group">Set Group</button><button id="clearAirGroupPalette" title="Clear the current sprite-group preview override">Clear Group</button><button id="palFx">PalFX</button><button id="openSff">Open SFF</button><button id="airText">Animation AIR Text</button><button id="airSource">Open AIR Text Editor</button><span class="spacer"></span><span class="muted" id="sync">Live AIR preview</span></div>
  <div class="air-character-context"><button id="chooseAirCharacterOwner" ${model.uiOwner||model.connectedAirBinding||model.transfer||stageSource?'hidden disabled':''}>Character DEF: ${String(model.activeOwnerLabel||'Choose').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[c])}</button></div>
  <dialog id="newActionDialog" style="width:min(620px,92vw);background:var(--vscode-editor-background);color:var(--vscode-foreground);border:1px solid var(--vscode-focusBorder)"><h2>New AIR Animation</h2><p class="muted" data-ikm-help="Action insertion help">Review one convention-preserving source insertion. Current-frame values are offered as a starting point; no SFF sprite is created.</p><div class="grid"><label>Action number<input id="newActionNumber" type="number" step="1"></label><label>Name / source comment<input id="newActionComment" maxlength="160" placeholder="Optional"></label><label>Starter sprite group<input id="newActionGroup" type="number" step="1"></label><label>Starter sprite index<input id="newActionIndex" type="number" step="1"></label><label>X offset<input id="newActionX" type="number" step="1"></label><label>Y offset<input id="newActionY" type="number" step="1"></label><label>Time in ticks<input id="newActionTime" type="number" min="-1" step="1"></label><label>Frame flags<select id="newActionFlags"><option value="">None</option><option value="H">H · horizontal flip</option><option value="V">V · vertical flip</option><option value="HV">HV · both flips</option></select></label></div><label><input id="newActionLoop" type="checkbox"> Insert LoopStart before the starter frame</label><p id="newActionHint" role="status" class="muted"></p><b>Exact block preview</b><pre id="newActionPreview" style="max-height:160px;overflow:auto;border:1px solid var(--vscode-panel-border);padding:8px;white-space:pre-wrap"></pre><div class="edit-buttons"><button id="newActionReview">Review & Create</button><button id="newActionCancel">Cancel</button></div></dialog><dialog id="airTextDialog" style="position:fixed;z-index:1000;top:min(180px,10vh);right:12px;left:auto;margin:0;width:min(700px,calc(100vw - 24px));height:min(50vh,calc(100vh - 24px));background:var(--vscode-editor-background);color:var(--vscode-foreground);border:1px solid var(--vscode-panel-border)"><div><b id="airTextTitle">Current animation AIR text</b> <button id="airTextEdit">Open Text Editor</button> <button id="airTextClose">Close</button></div><pre id="airTextContent" tabindex="0" style="height:calc(100% - 48px);overflow:auto;white-space:pre;user-select:text"></pre></dialog><div class="workspace"><aside class="rail left"><select id="actionSort" style="width:100%;margin-bottom:7px"><option value="number">Actions by number</option><option value="category">Functional categories</option><option value="name">Actions by name</option><option value="source">AIR source order</option></select><input id="search" placeholder="Filter actions"><div class="edit-buttons"><button id="newAction">New Action…</button><button id="duplicateAction">Duplicate Action…</button><button id="deleteSelectedActions">Delete Selected…</button></div><div class="edit-buttons"><button id="markVisibleActions" title="Mark every animation shown by the current filter">Mark Visible</button><button id="clearActionMarks" title="Clear the animation batch selection">Clear</button></div><div class="edit-buttons"><button id="showMarkedActions" aria-pressed="false">Show marked</button><button id="clearHiddenActions">Clear hidden</button><button id="invertVisibleActions">Invert visible</button></div><div id="actionSelectionStatus" class="muted">0 animations marked</div>${actionListDeleteHint ? '<p id="airActionDeleteHint" class="muted" data-air-shell-visible>' + actionListDeleteHint + '</p>' : ''}<div id="actions" role="group" aria-label="AIR animations"${actionListDeleteHint ? ' aria-describedby="airActionDeleteHint"' : ''} data-vscode-context='{"webviewSection":"${actionListSection}"}'></div></aside><main class="center"><div class="stage" id="stage"><canvas id="canvas"></canvas></div><div class="strip" id="strip"></div></main><aside class="rail right">
  <div class="tabs" role="tablist" aria-label="AIR editing panels"><button class="tab active" data-panel="framePanel" role="tab" aria-selected="true" tabindex="0">Frame</button><button class="tab" data-panel="collisionPanel" role="tab" aria-selected="false" tabindex="-1">Collision</button>${model.collisionCapabilities.indexed ? '<button class="tab" data-panel="indexedCollisionPanel" role="tab" aria-selected="false" tabindex="-1">Indexed</button>' : ''}<button class="tab" data-panel="pushPanel" role="tab" aria-selected="false" tabindex="-1">Push</button><button class="tab" data-panel="runtimePanel" role="tab" aria-selected="false" tabindex="-1">Runtime</button><button class="tab" data-panel="sourcePanel" role="tab" aria-selected="false" tabindex="-1">Source</button><button class="tab" data-panel="layerPanel" role="tab" aria-selected="false" tabindex="-1">Layers</button></div>
  <section class="panel active" id="framePanel"><details ${model.experience.guidanceOpen ? 'open' : ''}><summary><b>What am I editing?</b></summary><p class="muted"><b>${model.experience.title}.</b> ${model.experience.guidance}</p></details><h3>Animation element</h3><div class="readout" id="frameInfo"></div><div class="frame-fields"><label>Sprite group<input id="frameGroup" type="number" step="1"></label><label>Sprite index<input id="frameIndexValue" type="number" step="1"></label><label>X offset<input id="frameX" type="number" step="1"></label><label>Y offset<input id="frameY" type="number" step="1"></label><label>Time (ticks; -1 hold)<input id="frameTime" type="number" step="1"></label><label>Flip (H, V, HV)<input id="frameFlags" maxlength="2"></label><label>Blend<input id="frameBlend" placeholder="AS256D128"></label><label>X scale<input id="frameScaleX" type="number" step="any"></label><label>Y scale<input id="frameScaleY" type="number" step="any"></label><label>Angle<input id="frameAngle" type="number" step="any"></label></div><div class="edit-buttons"><button id="applyFrame">Apply Frame</button><button id="revertFrame">Revert Fields</button><button id="addFrame">Add After</button><button id="duplicateFrame">Duplicate</button><button id="moveFrameEarlier" title="Move the selected AIR element one position earlier">Move Earlier</button><button id="moveFrameLater" title="Move the selected AIR element one position later">Move Later</button><button id="deleteFrame">Delete</button><button id="batchFrameProperties" title="Apply one reviewed property to the marked AIR elements">Batch Property…</button></div><div class="muted" id="frameEditStatus">Select a timeline frame to edit it.</div><div class="edit-buttons"><button id="goCode">Open AIR Source Tab</button><button id="center">Center view</button></div><div class="row"><span>Pan view</span><button id="panUp" aria-label="Pan preview up" data-ikm-action-icon="↑"><span data-ikm-action-label>Pan preview up</span></button><span></span><button id="panLeft" title="Pan preview left" aria-label="Pan preview left" data-ikm-action-icon="←"><span data-ikm-action-label>Pan preview left</span></button><button id="panDown" aria-label="Pan preview down" data-ikm-action-icon="↓"><span data-ikm-action-label>Pan preview down</span></button><button id="panRight" title="Pan preview right" aria-label="Pan preview right" data-ikm-action-icon="→"><span data-ikm-action-label>Pan preview right</span></button></div><p class="muted" data-ikm-help="Frame editing help">Click a frame in the timeline to edit it. Changes update the AIR file and support VS Code Undo. Ctrl-click or Shift-click timeline cards to mark elements for reviewed batch edits.</p></section>
  <section class="panel" id="collisionPanel"><h3>Parsed AIR collision preview</h3><p class="muted">Pre-runtime target projection. Saved and recovery runtime additions are not applied here.</p><div class="edit-buttons"><button id="inspectCollisions" title="Inspect exact authored AIR evidence, parsed slots, and runtime-plan badges in the AIR browser" aria-label="Inspect collisions in AIR browser">⌕ Inspect</button></div><label class="block"><input id="clsn1" type="checkbox" checked> Clsn1 attack boxes</label><label class="block"><input id="clsn2" type="checkbox" checked> Clsn2 hit boxes</label><label class="block"><input id="fillBoxes" type="checkbox" checked> Translucent fill</label><div class="legend"><span class="swatch" style="background:#ff3b45"></span><span>Clsn1 element</span><span class="swatch" style="background:#ffd84a"></span><span>Clsn1Default</span><span class="swatch" style="background:#3d8dff"></span><span>Clsn2 element</span><span class="swatch" style="background:#b26cff"></span><span>Clsn2Default</span></div><div class="readout box-list" id="collisionInfo"></div><h3>Box editor</h3><div class="row"><select id="editKind" aria-label="Box type"><option value="clsn1">Clsn1</option><option value="clsn2">Clsn2</option><option value="size">Push / Size</option></select><select id="editScope" aria-label="Edit scope"><option value="element">This element</option><option value="baseline">Baseline sizebox</option><option value="frame">Size draft for this frame</option></select><button id="beginBoxEdit">Start Edit</button></div><select id="boxSelect" class="block"></select><div class="coords"><input id="boxX1" type="number" title="X1"><input id="boxY1" type="number" title="Y1"><input id="boxX2" type="number" title="X2"><input id="boxY2" type="number" title="Y2"></div><div class="edit-buttons"><button id="addBox">Draw One New Box</button><button id="deleteBox">Delete This Box</button><button id="applyBoxEdit">Review AIR edit…</button><button id="revertBoxEdit">Revert</button></div><div class="row"><b id="collisionOwnershipChip" hidden></b><span class="muted" id="collisionAffectedStatus"></span></div><p class="muted" id="editStatus">Select one visible box to move, resize, or delete. Draw New creates one reviewed box. Shared defaults and inherited boxes are resolved by the host.</p><section id="collisionEditReview" hidden><div class="readout" id="collisionEditReviewSummary"></div><b>Before</b><pre class="box-list" id="collisionEditReviewBefore"></pre><b>Replacement</b><pre class="box-list" id="collisionEditReviewReplacement"></pre><div class="edit-buttons"><button id="applyReviewedCollisionEdit">Apply reviewed edit</button><button id="returnCollisionDefaults" hidden aria-label="Return to defaults" data-ikm-action-icon="↶"><span data-ikm-action-label>Return to defaults…</span></button><button id="cancelCollisionReview">Cancel review</button></div></section><button id="goClsn1">Go to Clsn1 source</button><button id="goClsn2">Go to Clsn2 source</button><button id="batchClsn2">Batch Apply Clsn2…</button><button id="assignRegion">Assign Hit Region</button></section>
  ${model.collisionCapabilities.indexed ? '<section class="panel" id="indexedCollisionPanel"><h3>Indexed collision browser</h3><p class="muted" data-ikm-help="Collision index help">Exact authored indexes are preserved. Element numbers are 1-based; collision indexes are the authored 0-based labels.</p><label class="block">Collision group<select id="indexedGroup"><option value="Clsn1">Clsn1 · attack</option><option value="Clsn2">Clsn2 · hurt</option></select></label><div class="edit-buttons"><button id="indexedPrevious" title="Previous authored collision box" aria-label="Previous box" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous box</span></button><input id="indexedSlider" type="range" min="0" max="0" value="0" step="1" aria-label="Authored collision box"><button id="indexedNext" title="Next authored collision box" aria-label="Next box" data-ikm-action-icon="▶"><span data-ikm-action-label>Next box</span></button></div><div class="readout box-list" id="indexedCollisionInfo"></div><div class="edit-buttons"><button id="indexedEdit" title="Edit the selected authored AIR rectangle">Edit Box</button><button id="indexedTransform" title="Open axis, pivot, rotation, and scale controls for this exact collision index">Transform / Override</button><button id="indexedQueries" title="Open collision queries and behavior recipes for this exact collision index">Queries / Properties</button></div><p class="muted" id="indexedCapability"></p></section>' : ''}
  <section class="panel" id="pushPanel"><h3>Push boxes</h3><button id="openPushBoxesBrowser" type="button">Open Push Boxes Browser…</button><label class="block"><input id="showPushLinked" type="checkbox"> Authored source preview</label><label class="block"><input id="showPushDraft" type="checkbox"> Preview unplaced draft</label><label class="block" for="pushType">Baseline edit target</label><select id="pushType"><option value="stand">Standing</option><option value="crouch">Crouching</option><option value="air">Airborne</option><option value="down">Laydown</option></select><div class="readout" id="pushInfo"></div><div class="edit-buttons"><button id="editBaselinePush">Edit Baseline</button><button id="editFramePush">Edit Frame Draft</button><button id="removeFramePush">Remove Draft</button><button id="copyPushController">Copy ZSS Draft</button></div><p class="muted">Baseline edits update the matching native .sizebox line in the character constants. Per-frame edits are stored in a reviewed authoring plan and produce an OverrideClsn controller with group: Size; they are never written as fake AIR Clsn data.</p></section>
  <section class="panel" id="runtimePanel"><h3>Runtime geometry bridge</h3><label class="block"><input id="showRuntime" type="checkbox"> Show planned runtime geometry</label><div class="legend"><span class="swatch outline" style="color:#20e0d0"></span><span>Proximity guard range</span><span class="swatch outline" style="color:#ff9f43"></span><span>Width / Height effective Size</span><span class="swatch outline" style="color:#ff62d0"></span><span>Z depth (shown as labeled stage band)</span><span class="swatch outline" style="color:#ffffff"></span><span>TransformClsn result</span><span class="swatch outline" style="color:#00c2ff"></span><span>OverrideClsn runtime replacement</span></div><label class="block">Controller / field</label><select id="runtimeKind"><option value="guarddist">Guard distance / AttackDist</option><option value="width">Width addition</option><option value="height">Height addition</option><option value="depth">Player Depth</option><option value="attackdepth">HitDef attack.depth</option><option value="overrideclsn">OverrideClsn</option><option value="transformclsn">TransformClsn</option></select><div id="runtimeFields" class="runtime-values"></div><div class="readout" id="runtimeInfo"></div><div class="edit-buttons"><button id="saveRuntime">Save Frame Plan</button><button id="removeRuntime">Remove Plan</button><button id="copyRuntime">Copy Native Code</button></div><p class="muted">These settings are runtime-only and are never written into AIR. The plan previews intent; copied code must be placed in the owning state. Z-depth is not a side-view rectangle, so it is represented by a labeled band.</p><h3>Character collision context</h3><div class="readout" id="collisionConstants">${collisionContext}</div><p class="muted">Size boxes, scale, pushfactor, weight, proximity-guard distance, and depth come from character constants—not AIR. Projectile guard distance is shown separately because it is not an editable collision rectangle.</p><h3>Related native features</h3><p class="muted"><b>OverrideClsn</b> replaces Clsn1, Clsn2, or Size boxes${model.dummyCollision.enabled ? ', plus Nightly Dummy logic boxes' : ''}. <b>TransformClsn</b> scales/rotates active boxes. <b>Width</b>, <b>Height</b>, and <b>Depth</b> last one frame. Helper <b>clsnProxy</b> redirects helper collision to its parent; <b>ownClsnScale</b> uses the helper's own size scale. Those helper flags belong on Helper creation, so they are documented here but not drawn as new boxes.</p></section>
  <section class="panel" id="sourcePanel"><details id="actionReferences"><summary><b>References</b> · <span id="exactUseSummary">No AIR action selected.</span></summary><div class="edit-buttons"><button id="openAnimationReferences">Animation references</button><button id="openCollisionReferences">Collision references</button></div><p class="muted" id="referenceCaveat">Exact animation links and related collision code are separate authored-source evidence; neither proves runtime execution.</p></details><hr><h3>Additional collision hints (heuristic)</h3><label class="block">Show confidence</label><select id="sourceConfidence"><option value="matched">Matched to this action/frame</option><option value="all">Include shared and ambiguous candidates</option><option value="explicit">Explicit conditions only</option></select><div class="readout" id="sourceSummary"></div><div id="sourceFindings"></div><p class="muted">These remaining families are not yet authoritative References. OverrideClsn and TransformClsn are shown only in the reviewed References section. Heuristic findings require human review and do not provide direct source navigation.</p></section>
  <section class="panel" id="rulesPanel"><h3>Collision queries and properties</h3><label class="block">Native feature</label><select id="bridgeKind"><optgroup label="Read collision data"><option value="animelemcount">Count current boxes</option><option value="clsnvar">Read one box edge</option><option value="clsnoverlap">Test player box overlap</option><option value="projclsnoverlap">Test projectile overlap</option><option value="debugclsn">Check engine collision display</option><option value="isclsnproxy">Check whether helper is a proxy</option></optgroup><optgroup label="Hit and reversal contact"><option value="p2clsncheck">Contact group field</option><option value="p2clsnrequire">Required defender group field</option><option value="hitdefcontact">Create HitDef contact recipe</option><option value="modifyhitdefcontact">Modify active HitDef contact recipe</option><option value="reversaldef">Create ReversalDef contact recipe</option><option value="modifyreversaldef">Modify active ReversalDef recipe</option><option value="projectilecontact">Create Projectile contact recipe</option><option value="modifyprojectilecontact">Modify active Projectile contact recipe</option>${model.collisionCapabilities.indexed ? '<option value="hitbyindex">HitBy for selected collision index</option><option value="nothitbyindex">NotHitBy for selected collision index</option>' : ''}</optgroup><optgroup label="Choose collision behavior"><option value="playerpush">Player push control</option><option value="sizepushonly">Push using Size boxes only</option><option value="projtypecollision">Projectile-style Clsn2 clash</option><option value="helpercollision">Helper collision ownership/scaling</option><option value="projectilecollision">Projectile collision transform</option></optgroup></select><div id="bridgeBox" class="runtime-values"><label>Own box<select id="bridgeGroup"><option>Clsn1</option><option>Clsn2</option><option>Size</option>${model.dummyCollision.enabled ? '<option>Dummy</option>' : ''}</select></label><label>Target box<select id="bridgeTarget"><option>Clsn2</option><option>Clsn1</option><option>Size</option>${model.dummyCollision.enabled ? '<option>Dummy</option>' : ''}</select></label></div><div id="bridgeContact" class="runtime-values"><label>Required target group<select id="bridgeRequire"><option>None</option><option>Clsn2</option><option>Clsn1</option><option>Size</option>${model.dummyCollision.enabled ? '<option>Dummy</option>' : ''}</select></label></div><div id="bridgeIndex" class="runtime-values"><label>Collision / projectile list index<input id="bridgeIndexValue" type="number" value="0"></label><label>Edge<select id="bridgeEdge"><option>Back</option><option>Front</option><option>Top</option><option>Bottom</option></select></label></div><label class="block" id="bridgePlayer">Target player expression<input id="bridgePlayerValue" value="p2, ID" style="width:100%"></label><div id="bridgeAttributes" class="runtime-values"><label>Hit attributes<input id="bridgeAttributeValue" value="SCA, AA, AP, AT"></label><label>Duration<input id="bridgeDuration" type="number" min="1" value="1"></label></div><div id="bridgeReversal" class="runtime-values"><label>Reversal attributes<input id="bridgeReversalValue" value="SCA, AA, AP"></label></div><div id="bridgePush" class="runtime-values"><label><input id="bridgePushValue" type="checkbox" checked> Push enabled</label><label>Priority<input id="bridgePriority" type="number" value="0"></label><label>Affected team<select id="bridgeTeam"><option value="E">Enemies</option><option value="F">Allies</option><option value="B">Both</option></select></label></div><div id="bridgeHelper" class="runtime-values"><label><input id="bridgeProxy" type="checkbox"> Credit helper collision to parent</label><label><input id="bridgeOwnScale" type="checkbox"> Use helper's own scale</label></div><div id="bridgeProjectile" class="runtime-values"><label>Collision scale X<input id="bridgeScaleX" type="number" step="any" value="1"></label><label>Collision scale Y<input id="bridgeScaleY" type="number" step="any" value="1"></label><label>Collision angle<input id="bridgeAngle" type="number" step="any" value="0"></label></div><div class="readout" id="bridgeInfo"></div><button id="copyBridge">Copy Reviewed Native Code</button><p class="muted">Queries inspect effective engine collision, including transformed boxes.${model.dummyCollision.enabled ? ' Dummy is a Nightly-only custom logic collision group and can be selected only where the current engine supports it; it is not itself an attack or hurt box.' : ''} ReversalDef uses the owner’s whole Clsn1 group as its reversal area. Per-index HitBy/NotHitBy is deliberately bypassed by ReversalDef and cannot make one reversal box invulnerable. Contact selectors choose an opposing group and do not create AIR rectangles.</p></section>
  <section class="panel" id="layerPanel"><h3>Layer preview</h3><p class="muted">The base is order 0. Negative values draw behind it. Banks follow group + 10000 × bank.</p><div id="layers"></div></section><p class="error" id="error"></p></aside></div>
  <script nonce="${token}">
  const airPlayback=(${require('./air_playback').runtime.toString()})();
  const airVisual=(${require('./air_visual').runtime.toString()})();
  const airActionListAvailability=${airActionListAvailability.toString()};
  const airActionFocusIndex=${airActionFocusIndex.toString()};
  const visualClock=airPlayback.createClock();
  let lastRenderedAirTiming=null;
  let activePreview = null;
  const airSelectionRenderToken=${JSON.stringify(token)};let airSelectionReady=false;const vscode=acquireVsCodeApi(),saved=vscode.getState()||{};let model=__IKEMAKER_AIR_MODEL_${token}__,secondaryCrossVisible=!(${airCharacterShell.supports(model)}&&saved.airPath===model.airPath&&saved.sffPath===model.sffPath&&saved.sessionActiveOwnerDef===model.sessionActiveOwnerDef&&saved.secondaryCrossVisible===false),rulersVisible=!(${airCharacterShell.supports(model)}&&saved.airPath===model.airPath&&saved.sffPath===model.sffPath&&saved.rulersVisible===false),action=null,frameIndex=0,playing=false,timer=null,frameAutoTimer=null,frameFieldsTouched=false,requestId=0,images=new Map(),alignmentImages=new Map(),alignmentCompositionHash='',imageCache=new Map(),thumbs=new Map(),actionThumbs=new Map(),selectedActions=new Set(saved.selectedActions||[]),showOnlyMarkedActions=false,actionAnchor=null,actionMutationBusy=false,actionMutationSerial=0,airSavePending=false,zoom=1,panX=0,panY=0,axisFront=true,edit=null,editDrag=null,pendingCollisionPick=null,selectedFrames=new Set(),frameRangeAnchor=null,manualPaletteIndex=null,manualPaletteFrame='',followSpritePalette=(${require('./air_preview_palette').initialAirPaletteFollow.toString()})(saved,model),onionDepth=Math.max(0,Math.min(2,Number(saved.onionDepth)||0)),indexedGroup='Clsn2',indexedPosition=0,collisionEditReview=null,collisionEditReviewRequest=0,pendingCollisionReview=null,collisionContextPending=null,collisionEditPrepareRequest=0,collisionViewerEditEpoch=0,collisionEditPreparePending=null;const canvas=document.getElementById('canvas'),ctx=canvas.getContext('2d'),stage=document.getElementById('stage');const previewGuides=${airCharacterShell.supports(model)}?(${require('./preview_guides').mount.toString()})({canvas,ctx,initial:saved.airPath===model.airPath&&saved.sffPath===model.sffPath&&saved.sessionActiveOwnerDef===model.sessionActiveOwnerDef?saved.previewGuides:null,camera:()=>({x:panX,y:panY,zoom}),rulers:()=>rulersVisible,repaint:()=>draw(),persist:()=>saveAirView()}):null;const extraCross=${airCharacterShell.supports(model)}?(${require('./air_extra_cross').mount.toString()})({initial:saved.airPath===model.airPath&&saved.sffPath===model.sffPath&&saved.sessionActiveOwnerDef===model.sessionActiveOwnerDef?saved.extraCross:null,allowed:()=>originMarkersAllowed(),repaint:()=>draw(),persist:()=>saveAirView(),paintMarker:(x,y)=>drawPreviewCrossAt(canvas.width/2+panX+x*zoom,canvas.height/2+panY+y*zoom,'#13843b'),fallbackFocus:canvas,canvas}):null;${require('./edit_request_tracker').clientScript()}${require('./air_runtime_drafts').clientScript(model.runtimeDrafts||{})}function saveAirView(extra={}){vscode.setState({...vscode.getState(),airPath:model.airPath,sffPath:model.sffPath,sourceFingerprint:model.sourceFingerprint,followSpritePalette,previewPaletteIndex:followSpritePalette?null:manualPaletteIndex,sessionActiveOwnerDef:model.sessionActiveOwnerDef,sessionActiveOwnerHash:model.sessionActiveOwnerHash,sessionOwnerDefs:model.sessionOwnerDefs||[],sessionOwnershipVersion:1,uiOwner:model.uiOwner,uiOwnerHash:model.uiOwnerHash,pushOwnerScope:model.pushOwnerSelection,connectedAirBinding:model.connectedAirBinding||null,...(airSelectionReady?{airSelectionRenderToken,activeAction:action?.number,activeFrame:action?frameIndex:undefined}:{}),selectedActions:[...selectedActions],proofBackground:document.getElementById('proofBackground').value,proofColor:document.getElementById('proofColor').value,onionDepth:typeof onionDepth==='number'?onionDepth:0,...(${airCharacterShell.supports(model)}?{rulersVisible,secondaryCrossVisible,extraCross:extraCross?.state(),previewGuides:previewGuides?.state()}:{}),...extra})}if(!followSpritePalette&&Number.isInteger(saved.previewPaletteIndex)&&saved.previewPaletteIndex>=0)manualPaletteIndex=saved.previewPaletteIndex;saveAirView();window.addEventListener('message',event=>{const m=event.data;if(m.type==='sessionOwners'){model.sessionOwnerDefs=Array.isArray(m.ownerDefs)?m.ownerDefs:[];saveAirView()}if(m.type==='connectedAirBinding'){model.connectedAirBinding=m.value||null;saveAirView()}if(m.type==='connectedAirInventory'){connectedAirs=m.items||[];connectedAirPending='';renderConnectedAirs()}if(m.type==='connectedAirOpenResult'&&m.requestId===connectedAirPending){connectedAirPending='';renderConnectedAirs()}});
  const airRendererIdentity=(${airViewerRenderer.installClient.toString()})(${JSON.stringify(hostedToken)},()=>model.sourceReturnContext,message=>vscode.postMessage(message),()=>{requestFrame();tickEdit?.rendererConfirmed();});
  const collisionBusy = () => Boolean(frameFormsDirty() || actionMutationBusy || airSavePending ||
    collisionEditPreparePending || collisionEditReview || editRequests.busy() || runtimeDrafts.busy() ||
    collisionClipboardPending || collisionNudgePending);
  const tickEditApi = {
    state: () => ({ action, frameIndex, model, renderer: airRendererIdentity() }),
    busy: () => Boolean(edit || collisionBusy()),
    collisionBusy,
    hasCollisionDraft: () => Boolean(edit?.dirty),
    collisionPreparePending: () => Boolean(collisionEditPreparePending),
    propertyFieldsReadonly: () => !current() || Boolean(action?.readOnly || sourceFrameRestriction()),
    syncBlend: value => syncTimelineBlend(value),
    customBlendPrefix: mode => timelineCustomBlendPrefix(mode),
    syncPlaybackControls: reason => {
      const compact = document.querySelector('#airCompactActionTools [data-air-proxy="play"]');
      if (!compact) return;
      compact.title = reason || 'Play or pause the current animation';
      if (reason) {
        compact.setAttribute('aria-disabled', 'true');
        compact.setAttribute('aria-description', reason);
      } else {
        compact.removeAttribute('aria-disabled');
        compact.removeAttribute('aria-description');
      }
    },
    playheadElapsed: () => visualClock.elapsed(),
    buildPreviewPlan: airPlayback.buildPreviewPlan,
    playbackRunning: () => playing,
    previewProgress: () => visualClock.previewProgress(),
    clearPreviewPlan,
    freezePlaybackPose: () => settlePlayback(false),
    seekSelectedTick,
    play: startPlayback,
    pause: pausePlayback,
    post: message => vscode.postMessage(message),
    finishCollision: () => { if(edit){edit=null;editDrag=null;canvas.classList.remove('editing');renderBoxEditor();draw();} }
  };
  const tickEdit = ${tickEditClient.clientScript()};
  function currentAirSourceReturn(){
    const frame=current();if(!action||!frame)return null;
    return {context:model.sourceReturnContext,airPath:model.airPath,sffPath:model.sffPath,action:action.number,frameIndex,
      sourceFingerprint:model.sourceFingerprint,renderer:airRendererIdentity(),sprite:{group:frame.group,index:frame.index}};
  }
  function revealAirSourceAt(line){vscode.postMessage({type:'reveal',line${hostedToken?',sourceReturnSelection:currentAirSourceReturn()':''}});}
  const layers=document.getElementById('layers');for(let i=1;i<=4;i++){const row=document.createElement('div');row.className='row';row.innerHTML='<label><input id="layerOn'+i+'" type="checkbox"> Layer '+i+'</label><input id="layerBank'+i+'" type="number" value="'+i+'" title="Layer bank"><input id="layerOrder'+i+'" type="number" value="'+i+'" title="Draw order">';layers.append(row);for(const el of row.querySelectorAll('input'))el.onchange=requestFrame}
  const actionSort=document.getElementById('actionSort');actionSort.value=saved.actionSort||'number';actionSort.onchange=()=>{saveAirView({actionSort:actionSort.value});renderActions()};
  function activateAirPanelTab(tab,focus=false){for(const candidate of airPanelTabs){const selected=candidate===tab;candidate.setAttribute('aria-selected',String(selected));candidate.tabIndex=selected?0:-1}tab.click();if(focus)tab.focus()}
  function navigateAirPanelTabs(tab,key){const at=airPanelTabs.indexOf(tab),next=key==='Home'?0:key==='End'?airPanelTabs.length-1:key==='ArrowRight'||key==='ArrowDown'?(at+1)%airPanelTabs.length:key==='ArrowLeft'||key==='ArrowUp'?(at-1+airPanelTabs.length)%airPanelTabs.length:-1;if(next<0)return false;activateAirPanelTab(airPanelTabs[next],true);return true}
  const airPanelTabs=[...document.querySelectorAll('.tab[data-panel]')];for(const [index,tab] of airPanelTabs.entries()){const panel=document.getElementById(tab.dataset.panel),tabId='airPanelTab'+index;tab.id=tabId;tab.setAttribute('aria-controls',tab.dataset.panel);if(panel){panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tabId)}tab.addEventListener('click',()=>{for(const candidate of airPanelTabs){const selected=candidate===tab;candidate.setAttribute('aria-selected',String(selected));candidate.tabIndex=selected?0:-1}});tab.addEventListener('keydown',event=>{if(navigateAirPanelTabs(tab,event.key))event.preventDefault()})}
  function renderExactUses(){const summary=document.getElementById('exactUseSummary'),caveat=document.getElementById('referenceCaveat');if(!action){summary.textContent='No AIR action selected.';return}const item=(model.referenceSummaries||{})[action.number]||{available:false,reason:'References are unavailable.'};if(!item.available){summary.textContent=item.reason||'References are unavailable.';caveat.textContent='Coverage is unavailable or incomplete; this is not evidence that the Action is unused.';return}summary.textContent=item.empty?'Action '+action.number+' · N/A':'Action '+action.number+' · animation '+item.exact+' exact / '+item.unresolved+' unresolved'+(item.animationOmitted?' / '+item.animationOmitted+' omitted':'')+' · related collision '+item.sameState+' same-state / '+item.conditional+' conditional'+(item.collisionOmitted?' / '+item.collisionOmitted+' omitted':'');caveat.textContent=item.empty?'N/A means no connection was identified within supported saved source; it does not mean the Action is unused.':('Collision counts are related authored code, not proof they affect this Action.'+(item.uncertainWholeCharacter?' '+item.uncertainWholeCharacter+' uncertain whole-character collision row(s) remain separate.':''))}
  document.getElementById('openAnimationReferences').onclick=()=>vscode.postMessage({type:'openReferences',action:action?.number,referenceView:'animations'});document.getElementById('openCollisionReferences').onclick=()=>vscode.postMessage({type:'openReferences',action:action?.number,referenceView:'collision'});document.getElementById('inspectCollisions').onclick=()=>{const record=selectedIndexedRecord();vscode.postMessage({type:'openCollisionBrowser',action:action?.number,elementIndex:frameIndex,collisionGroup:indexedGroup.toLowerCase(),collisionSlot:record?.index})};
  function setDisabledReason(id,disabled,reason='',enabledTitle=''){const control=document.getElementById(id);if(!control)return;if(!Object.prototype.hasOwnProperty.call(control.dataset,'enabledTitle'))control.dataset.enabledTitle=enabledTitle||control.title||'';if(!Object.prototype.hasOwnProperty.call(control.dataset,'enabledAriaDescription'))control.dataset.enabledAriaDescription=control.getAttribute?.('aria-description')||'';control.disabled=Boolean(disabled);control.title=disabled?(reason||'This control is currently unavailable.'):(enabledTitle||control.dataset.enabledTitle);if(disabled)control.setAttribute?.('aria-description',control.title);else if(control.dataset.enabledAriaDescription)control.setAttribute?.('aria-description',control.dataset.enabledAriaDescription);else control.removeAttribute?.('aria-description')}
  function canOpenBoundSffWithoutFrame(){return Boolean(model.sffPath&&model.sourceKind!=='stage'&&!model.transfer&&!model.uiOwner)}
  function initialAirSelection(next){
    const sameBinding=saved.airPath===next.airPath&&(saved.sessionActiveOwnerDef||'')===(next.sessionActiveOwnerDef||'')&&(saved.uiOwner||'')===(next.uiOwner||'');
    const explicit=Number.isInteger(next.initialAction)&&next.actions.some(item=>item.number===next.initialAction);
    if(sameBinding&&(!explicit||saved.airSelectionRenderToken===airSelectionRenderToken)&&next.actions.some(item=>item.number===saved.activeAction)){
      return {action:saved.activeAction,frame:Number.isSafeInteger(saved.activeFrame)&&saved.activeFrame>=0?saved.activeFrame:0};
    }
    return {action:explicit?next.initialAction:undefined,frame:explicit&&Number.isSafeInteger(next.initialFrame)&&next.initialFrame>=0?next.initialFrame:0,rightBrowserSelectionOrigin:explicit?next.initialRightBrowserSelectionOrigin:undefined,syncCompanion:explicit};
  }
  function updateActionAvailability(){const hasAction=Boolean(action),hasFrame=Boolean(current()),reason='Select or create an AIR animation first.';for(const id of ['play','prev','next','exportActionSequence','shaderWorkshop','airSource','airTextEdit'])setDisabledReason(id,!hasAction,reason);for(const id of ['palFx','saveAirGroupPalette','clearAirGroupPalette'])setDisabledReason(id,!hasFrame,reason);setDisabledReason('openSff',!hasFrame&&!canOpenBoundSffWithoutFrame(),reason)}
  function current(){return action&&action.frames[frameIndex]}
  function sourceFrameRestriction(operation='element'){
    if(model.transfer?.role==='source')return'This AIR is pinned as the read-only Transfer Source.';
    if(model.sourceKind==='stage'&&operation!=='element')return{
      following:'Following-element batches are unavailable for embedded Stage AIR.',
      marked:'Marked-element batches are unavailable for embedded Stage AIR. Move one element at a time.',
      split:'Split Element is available in a standalone AIR file.'
    }[operation]||'This edit is available in a standalone AIR file.';
    return'';
  }
  function allowFrameMutation(operation){
    if(tickEdit?.active()){document.getElementById('timelineStatus').textContent='Use the selected tick’s sprite, offset, or CLSN controls, or switch to Traditional.';return false;}
    const reason=sourceFrameRestriction(operation);
    if(!reason)return true;
    document.getElementById('timelineStatus').textContent=reason;
    return false;
  }
  function setFrameControlsDisabled(disabled){for(const id of ['frameGroup','frameIndexValue','frameX','frameY','frameTime','frameFlags','frameBlend','frameScaleX','frameScaleY','frameAngle','applyFrame','revertFrame','addFrame','duplicateFrame','moveFrameEarlier','moveFrameLater','deleteFrame','goCode','timelineGroup','timelineIndex','timelineX','timelineY','timelineTime','timelineFlags','timelineTransparency','timelineBlendSource','timelineBlendDest','timelineBlend','timelineScaleX','timelineScaleY','timelineAngle','timelineLoopStart','timelineInterpolateBlend','timelineInterpolateOffset','timelineInterpolateScale','timelineInterpolateAngle','timelineApply','timelineRevert','timelineAdd','timelineDuplicate','timelineMoveEarlier','timelineMoveLater','timelineDelete','timelineOpenSource']){const control=document.getElementById(id);if(control)control.disabled=disabled||(id!=='goCode'&&id!=='timelineOpenSource'&&Boolean(sourceFrameRestriction()))}for(const id of ['airOffsetUp','airOffsetDown','airOffsetLeft','airOffsetRight']){const control=document.getElementById(id);if(control)control.disabled=disabled||Boolean(sourceFrameRestriction())}}function clearActionState(){requestId++;images.clear();imageCache.clear();thumbs.clear();setFrameControlsDisabled(true);for(const id of ['frameGroup','frameIndexValue','frameX','frameY','frameTime','frameFlags','frameBlend','frameScaleX','frameScaleY','frameAngle','timelineGroup','timelineIndex','timelineX','timelineY','timelineTime','timelineFlags','timelineBlend','timelineScaleX','timelineScaleY','timelineAngle'])document.getElementById(id).value='';for(const id of ['timelineLoopStart','timelineInterpolateBlend','timelineInterpolateOffset','timelineInterpolateScale','timelineInterpolateAngle'])document.getElementById(id).checked=false;document.getElementById('frameInfo').textContent='No AIR action selected. Use New Action to create one.';document.getElementById('collisionInfo').textContent='No animation frame is selected.';document.getElementById('frameEditStatus').textContent='No animation frame is selected.';document.getElementById('timelineStatus').textContent='No animation frame is selected.';document.getElementById('runtimeFields').textContent='';document.getElementById('runtimeInfo').textContent='No AIR action is selected.';document.getElementById('exactUseSummary').textContent='No AIR action selected.';document.getElementById('sourceSummary').textContent='No AIR action selected.';document.getElementById('sourceFindings').textContent='';document.getElementById('goClsn1').disabled=true;document.getElementById('goClsn2').disabled=true;document.getElementById('airTextContent').textContent='';document.getElementById('airTextTitle').textContent='No AIR action selected';draw()}function focusActionButton(number){const target=document.querySelector('[data-action="'+number+'"]');target?.scrollIntoView({block:'nearest'});target?.focus()}function focusFrameButton(index){const target=document.querySelector('[data-frame-card="'+index+'"]');target?.scrollIntoView({block:'nearest',inline:'nearest'});target?.focus()}function selectAction(number,keepFrame=false,rightBrowserSelectionOrigin,syncCompanion=true){tickEdit?.cancelHistoryTick();tickEdit?.stopPlayback();const previous=action&&action.number;action=model.actions.find(a=>a.number===Number(number))||model.actions[0]||null;if(!action||action.number!==previous){collisionViewerEditEpoch++;collisionEditPreparePending=null;clearCollisionEditReview();renderCollisionOwnership();thumbs.clear();selectedFrames.clear();frameRangeAnchor=null;edit=null;editDrag=null;canvas.classList.remove('editing');renderBoxEditor()}frameIndex=keepFrame?Math.min(frameIndex,Math.max(0,(action?.frames.length||1)-1)):0;renderActions();renderStrip();if(action){requestFrame();schedule()}else clearActionState();document.getElementById('airTextContent').textContent=action?.sourceText||'';document.getElementById('airTextTitle').textContent=action?'AIR Action '+action.number+' · line '+action.line:'No AIR action selected';saveAirView();vscode.postMessage({type:'actionSelected',action:action?.number,frameIndex,marked:[...selectedActions],anchor:actionAnchor,rightBrowserSelectionOrigin,...(syncCompanion?{}:{syncCompanion:false})})}
  function navigationAllowed(){if(tickEdit&&!tickEdit.mayNavigate())return false;if(frameFormsDirty()){document.getElementById('frameEditStatus').textContent='Finish or wait for the current frame-field edit before changing frames.';document.getElementById('timelineStatus').textContent='Finish or wait for the current frame-field edit before changing frames.';return false}if(runtimeDrafts.busy()){document.getElementById('runtimeInfo').textContent='Wait for the current frame plan to finish saving before changing frames.';return false}if(editRequests.busy()){document.getElementById('editStatus').textContent='Wait for the pending box edit to finish before changing frames.';return false}if(!edit||!edit.dirty)return true;document.getElementById('editStatus').textContent='Apply or Revert the current box edit before changing frames.';return false}function actionLabel(item){return item.name||('Action '+item.number)}function actionList(){const list=model.actions.slice(),mode=actionSort.value;if(mode==='source')list.sort((a,b)=>a.sourceOrder-b.sourceOrder);else if(mode==='name')list.sort((a,b)=>actionLabel(a).localeCompare(actionLabel(b),undefined,{numeric:true,sensitivity:'base'})||a.number-b.number);else if(mode==='category')list.sort((a,b)=>a.category.localeCompare(b.category)||a.number-b.number);else list.sort((a,b)=>a.number-b.number);return list}function visibleActions(){const q=document.getElementById('search').value.toLowerCase();return actionList().filter(item=>showOnlyMarkedActions?selectedActions.has(item.number):!q||('action '+item.number+' '+actionLabel(item)+' '+item.category+' '+(item.aliases||[]).join(' ')).toLowerCase().includes(q))}function updateActionSelection(){tickEdit?.syncCollisionActions?.();const count=selectedActions.size;const visible=new Set(visibleActions().map(item=>item.number)),hidden=[...selectedActions].filter(number=>!visible.has(number)).length;document.getElementById('actionSelectionStatus').textContent=count+' marked, '+hidden+' hidden';
    const show=document.getElementById('showMarkedActions');show.setAttribute('aria-pressed',String(showOnlyMarkedActions));show.textContent=showOnlyMarkedActions?'Show filtered':'Show marked';show.disabled=actionMutationBusy||(!showOnlyMarkedActions&&!count);
    document.getElementById('clearHiddenActions').disabled=actionMutationBusy||!hidden;document.getElementById('invertVisibleActions').disabled=actionMutationBusy||!visible.size;const sourceReadOnly=Boolean(sourceFrameRestriction());document.getElementById('newAction').disabled=actionMutationBusy||sourceReadOnly;document.getElementById('duplicateAction').disabled=actionMutationBusy||sourceReadOnly||!action||count>1;document.getElementById('duplicateAction').textContent=action?'Duplicate Action '+action.number+'…':'Duplicate Action…';document.getElementById('deleteSelectedActions').disabled=actionMutationBusy||!count||model.transfer?.role==='source'||model.sourceKind==='stage'&&model.capabilities?.actionDelete===false;document.getElementById('deleteSelectedActions').textContent=count?'Delete Selected ('+count+')…':'Delete Selected…';updateFrameMoveControls();saveAirView({actionSort:actionSort.value})}function pickAction(item,event){if(!navigationAllowed()||actionMutationBusy)return;const list=visibleActions(),numbers=list.map(entry=>entry.number);if(event.shiftKey&&actionAnchor!==null){const from=numbers.indexOf(actionAnchor),to=numbers.indexOf(item.number);if(from>=0&&to>=0)for(let at=Math.min(from,to);at<=Math.max(from,to);at++)selectedActions.add(numbers[at])}else if(event.ctrlKey||event.metaKey){if(selectedActions.has(item.number))selectedActions.delete(item.number);else selectedActions.add(item.number);actionAnchor=item.number}else{selectedActions.clear();selectedActions.add(item.number);actionAnchor=item.number}updateActionSelection();selectAction(item.number)}function renderActions(){const root=document.getElementById('actions'),show=document.getElementById('showActionThumbs')?.checked;root.textContent='';updateActionSelection();let last='';for(const item of visibleActions()){if(actionSort.value==='category'&&item.category!==last){const heading=document.createElement('div');heading.className='muted';heading.style.cssText='padding:9px 6px 3px;font-weight:700';heading.textContent=item.category;root.append(heading);last=item.category}const b=document.createElement('button');b.dataset.action=String(item.number);b.className='action'+(action&&item.number===action.number?' selected':'')+(selectedActions.has(item.number)?' marked':'');if(show&&actionThumbs.get(item.number)){const img=document.createElement('img');img.className='action-thumb';img.src=actionThumbs.get(item.number);img.alt='Static Action '+item.number+' thumbnail';b.append(img)}const label=document.createElement('span');label.textContent=item.number+' · '+actionLabel(item)+' · '+item.frames.length+' frame'+(item.frames.length===1?'':'s');b.append(label);b.title=item.category+(item.family?' · '+item.family:'')+' · Ctrl selects individually · Shift selects a range';if(model.sourceKind==='stage'&&item.shadowedDuplicate){label.textContent='Shadowed duplicate Action '+item.number+' · read only · line '+item.line+' · open source';b.title='This later duplicate does not control Stage preview. Open its exact Stage DEF source line.';b.onclick=()=>stagePostMessage({type:'reveal',line:item.line});b.setAttribute('aria-label',b.title)}else b.onclick=event=>pickAction(item,event);root.append(b)}updateActionSelection();if(show&&model.actions.some(item=>!actionThumbs.has(item.number)))vscode.postMessage({type:'actionThumbnails',paletteGeneration:thumbs.generation||0,actions:model.actions.map(item=>({...item,frames:item.frames.map(f=>({...f,paletteIndex:paletteValue(f.group,false)}))}))})}
  function updateFrameThumbnail(holder,frame,index){holder.replaceChildren();const label=frame.group<0?'Blank':frame.spriteMissing?'Missing':!thumbs.get(index)?'Loading…':null;if(label){holder.textContent=label;holder.setAttribute('aria-label',label+' sprite '+frame.group+','+frame.index);return}holder.setAttribute('aria-label','Sprite '+frame.group+','+frame.index);const img=document.createElement('img');img.alt='Sprite '+frame.group+','+frame.index;img.onerror=()=>{holder.replaceChildren();holder.textContent='Unavailable';holder.setAttribute('aria-label','Could not display sprite '+frame.group+','+frame.index)};img.src=thumbs.get(index);holder.append(img)}
  function seekSelectedTick({ frameIndex: index, offset }, acknowledge = true, snapPreview = false) {
    if (index !== frameIndex) return selectFrame(index, offset);
    if (!navigationAllowed() || !visualClock.seek(action, index, offset, snapPreview)) return false;
    playing = false;
    document.getElementById('play').textContent = 'Play';
    if (acknowledge) tickEdit?.frameSelected();
    schedule();
    draw();
    return true;
  }
  function selectFrame(index, tickOffset) {
    if (!action || !navigationAllowed() || (tickOffset !== undefined && !visualClock.seek(action, index, tickOffset))) return false;
    tickEdit?.cancelHistoryTick();
    if (tickOffset === undefined) { tickEdit?.stopPlayback(); clearPreviewPlan(); }
    collisionViewerEditEpoch++;
    collisionEditPreparePending = null;
    clearCollisionEditReview();
    renderCollisionOwnership();
    playing = false;
    document.getElementById('play').textContent = 'Play';
    frameIndex = Math.max(0, Math.min(Number(index) || 0, action.frames.length - 1));
    tickEdit?.frameSelected();
    edit = null;
    canvas.classList.remove('editing');
    renderStrip();
    requestFrame();
    schedule();
    saveAirView();
    return true;
  }
  function toggleFrameMark(index){if(selectedFrames.has(index))selectedFrames.delete(index);else selectedFrames.add(index);frameRangeAnchor=index;renderStrip()}
  function markFrameRange(from,to){if(frameRangeAnchor===null)frameRangeAnchor=from;const first=Math.min(frameRangeAnchor,to),last=Math.max(frameRangeAnchor,to);for(let index=first;index<=last;index++)selectedFrames.add(index)}
  function renderStrip(){const root=document.getElementById('strip');root.setAttribute('role','listbox');root.setAttribute('aria-label','Animation frames');root.setAttribute('aria-orientation','horizontal');root.setAttribute('aria-multiselectable','true');root.textContent='';if(!action){updateFrameMoveControls();return}action.frames.forEach((f,i)=>{const b=document.createElement('button');b.dataset.frameCard=String(i);b.setAttribute('role','option');b.setAttribute('aria-selected',String(selectedFrames.has(i)));if(i===frameIndex)b.setAttribute('aria-current','true');b.tabIndex=i===frameIndex?0:-1;b.setAttribute('aria-label','Frame '+(i+1)+' of '+action.frames.length+', sprite '+f.group+','+f.index+(f.spriteMissing?', missing sprite':''));b.setAttribute('aria-description',selectedFrames.has(i)?'Marked for batch edit':'Space toggles a mark; Shift with arrows marks a range');b.className='frame'+(i===frameIndex?' selected':'')+(selectedFrames.has(i)?' marked':'')+(f.spriteMissing?' missing':'');b.title=f.group<0?'Blank frame — no sprite is drawn.':f.spriteMissing?'Missing sprite '+f.group+','+f.index+' — no sprite is drawn during this element.':'';const thumbnail=document.createElement('span');thumbnail.className='frame-thumbnail';thumbnail.dataset.frame=String(i);updateFrameThumbnail(thumbnail,f,i);const span=document.createElement('span');span.textContent=(selectedFrames.has(i)?'✓ ':'')+(i+1)+': '+f.group+','+f.index+(f.group<0?' · BLANK':f.spriteMissing?' · MISSING':'');b.append(thumbnail,span);b.onkeydown=e=>{
      if(e.defaultPrevented||e.isComposing||e.altKey)return;
      if(e.key===' '){e.preventDefault();if(navigationAllowed()){toggleFrameMark(i);focusFrameButton(i)}return}
      const target=e.key==='Home'?0:e.key==='End'?action.frames.length-1:e.key==='ArrowRight'||e.key==='ArrowDown'?Math.min(action.frames.length-1,i+1):e.key==='ArrowLeft'||e.key==='ArrowUp'?Math.max(0,i-1):null;
      if(target===null||e.ctrlKey||e.metaKey)return;
      e.preventDefault();
      if(e.shiftKey&&navigationAllowed())markFrameRange(i,target);
      if(selectFrame(target)){if(!e.shiftKey)frameRangeAnchor=target;focusFrameButton(target)}
    };b.onclick=e=>{
      if(e.ctrlKey||e.metaKey){if(navigationAllowed()){toggleFrameMark(i);focusFrameButton(i)}return}
      if(e.shiftKey){if(navigationAllowed()){markFrameRange(frameIndex,i);renderStrip();focusFrameButton(frameIndex)}return}
      if(selectFrame(i)){frameRangeAnchor=i;focusFrameButton(i)}
    };root.append(b)});const batch=document.getElementById('batchFrameProperties');if(batch){const restriction=sourceFrameRestriction('marked');batch.disabled=Boolean(restriction)||!selectedFrames.size;batch.title=restriction||(selectedFrames.size?'Apply one reviewed property to '+selectedFrames.size+' marked element(s)':'Press Space or use Shift with the arrow keys to mark elements first')}updateFrameMoveControls();if(edit?.prepareSeed)renderCollisionOwnership(edit.prepareSeed);if(thumbs.size<action.frames.length)vscode.postMessage({type:'thumbnails',paletteGeneration:thumbs.generation||0,actionNumber:action.number,frames:action.frames.map(f=>({...f,paletteIndex:paletteValue(f.group,false)}))})}
  function issueTargets(){const targets=[];for(const item of model.actions)for(let index=0;index<item.frames.length;index++){const frame=item.frames[index],reasons=[];if(frame.spriteMissing)reasons.push('Missing SFF sprite '+frame.group+','+frame.index);if(reasons.length)targets.push({action:item.number,frameIndex:index,reasons})}return targets}
  function navigateIssue(direction){const targets=issueTargets();if(!targets.length){document.getElementById('sync').textContent='AIR issue navigation · no confirmed frame issues';return}let currentIndex=targets.findIndex(item=>action&&item.action===action.number&&item.frameIndex===frameIndex),next;if(currentIndex>=0)next=(currentIndex+direction+targets.length)%targets.length;else{const actionOrder=model.actions.findIndex(item=>action&&item.number===action.number),after=targets.findIndex(item=>model.actions.findIndex(candidate=>candidate.number===item.action)>actionOrder||(item.action===action?.number&&item.frameIndex>frameIndex));next=direction>0?(after>=0?after:0):(after>0?after-1:targets.length-1)}const target=targets[next];selectAction(target.action);frameIndex=target.frameIndex;renderStrip();requestFrame();schedule();document.getElementById('sync').textContent='AIR issue '+(next+1)+' / '+targets.length+' · Action '+target.action+', element '+(target.frameIndex+1)+' · '+target.reasons.join('; ')}
  const pushPoseKeys=${JSON.stringify(PUSH_POSES)},pushPoseRole=${clsn2FrameRole.toString()};
  const pendingPushChoices=new Map(),pushPoseInputs=Object.fromEntries(pushPoseKeys.map(pose=>[pose,document.getElementById('pushPose-'+pose)]));
  let pushPreferenceRequest=0,pushPreferenceError='';
  function pushChoiceKey(){return model.pushPreferenceContext+'|'+action?.pushPoseRevision+'|'+action?.number+':'+(frameIndex+1)}
  function pushOverlayChoice(){
    const address=action?.number+':'+(frameIndex+1),proposed=action?.pushRole||{role:'unknown',source:'unclassified'};
    const role=pushPoseRole(proposed,frameIndex),pose=role==='grounded-start'?'stand':role,suggested=pushPoseKeys.includes(pose)?[pose]:[];
    const pending=pendingPushChoices.get(pushChoiceKey()),manual=pending?pending.poses:model.pushPreferences?.manual?.[address];
    const available=Boolean(current()&&!model.pushOwnerAmbiguous&&model.pushPreferenceContext&&action?.pushPoseRevision);
    return {available,source:proposed.source,role,manual:Array.isArray(manual),poses:available?(Array.isArray(manual)?manual:suggested):[],suggested,review:model.pushPreferences?.review?.includes(action?.number)===true}
  }
  function updatePushPoseControls(){
    const choice=pushOverlayChoice(),owner=document.getElementById('choosePushOwner'),status=document.getElementById('pushPoseStatus');
    for(const pose of pushPoseKeys){const input=pushPoseInputs[pose];input.checked=choice.poses.includes(pose);input.disabled=!choice.available}
    document.getElementById('resetPushPoses').disabled=!choice.available||!(choice.manual||choice.review);
    owner.hidden=!model.pushOwnerChoices;owner.textContent=model.pushOwnerAmbiguous?'Choose owner…':model.pushOwnerLabel||'Owner…';
    status.textContent=pushPreferenceError||(model.pushOwnerAmbiguous?'Choose an owner or the AIR-only preview.':!current()?'':!choice.available?'Choose an exact authored element.':
      choice.manual?(choice.poses.length?'Saved for this element':'All overlays hidden for this element'):
      choice.suggested.length?'Suggested · '+choice.source:'Unclassified · '+choice.role);
    if(choice.available&&choice.review&&!pushPreferenceError)status.textContent+=' · Earlier choices need review';
  }
  function savePushPoseChoice(poses){
    const currentChoice=pushOverlayChoice();if(!currentChoice.available)return;
    const next=poses??currentChoice.suggested;
    if(edit?.kind==='size'&&edit.scope==='baseline'&&currentChoice.poses.includes(edit.pushType)&&!next.includes(edit.pushType)){
      if(edit.dirty||editRequests.busy()){pushPreferenceError='Apply or Revert the current push-box edit before hiding its pose.';updatePushPoseControls();return}
      edit=null;editDrag=null;canvas.classList.remove('editing');renderBoxEditor()
    }
    pushPreferenceError='';const request=++pushPreferenceRequest,context=model.pushPreferenceContext,key=pushChoiceKey();
    pendingPushChoices.set(key,{request,poses});updatePushPoseControls();draw();
    vscode.postMessage({type:'savePushFramePreference',context,request,action:action.number,element:frameIndex+1,revision:action.pushPoseRevision,poses});
  }
  for(const input of Object.values(pushPoseInputs))input.onchange=()=>savePushPoseChoice(pushPoseKeys.filter(pose=>pushPoseInputs[pose].checked));
  document.getElementById('resetPushPoses').onclick=()=>savePushPoseChoice(null);
  document.getElementById('choosePushOwner').onclick=()=>{if(navigationAllowed())vscode.postMessage({type:'choosePushOwner'})};
  addEventListener('message',event=>{
    const message=event.data;
    if(message.type==='model'){
      for(const key of pendingPushChoices.keys())if(!key.startsWith(message.model.pushPreferenceContext+'|'))pendingPushChoices.delete(key);
      queueMicrotask(()=>{pushPreferenceError='';updatePushPoseControls();saveAirView()});return;
    }
    if(message.type!=='pushPreferencesChanged'||message.context&&message.context!==model.pushPreferenceContext)return;
    for(const [key,record] of pendingPushChoices)if(record.request===message.request)pendingPushChoices.delete(key);
    if(message.preferences)model.pushPreferences=message.preferences;
    pushPreferenceError=message.error||'';updatePushPoseControls();updateCompactCollisionButtons();draw();
  });
  let appliedCatalogPreview='';
  function catalogUsesOnFrame(){
    return (model.pushCatalogUses||[]).filter(use=>use.action===action?.number&&use.elements?.includes(frameIndex+1));
  }
  function selectedCatalogUse(){
    const selected=model.pushCatalogSelection;
    return selected?catalogUsesOnFrame().find(use=>use.profileId===selected.profileId&&use.useId===selected.useId):null;
  }
  let pushOverlayContext='',pushOverlaySerial=0;const pushOverlayRequests=new Map(),pushOverlayControls={authored:document.getElementById('showPushLinked'),draft:document.getElementById('showPushDraft')};
  function syncPushOverlays(){const context=model.pushPreferenceContext||'';if(pushOverlayContext===context)return;pushOverlayContext=context;pushOverlayRequests.clear();for(const [key,control] of Object.entries(pushOverlayControls)){control.checked=model.pushOverlays?.[key]===true;control.title=model.pushOverlayOwner?'Remember for this exact AIR and character DEF':'Preview for this tab. Choose an exact character DEF to remember this setting.'}}
  function changePushOverlay(overlay){draw();if(!model.pushOverlayOwner)return;const request=++pushOverlaySerial;pushOverlayRequests.set(overlay,request);vscode.postMessage({type:'savePushOverlay',context:model.pushPreferenceContext,overlay,visible:pushOverlayControls[overlay].checked,request})}
  addEventListener('message',event=>{const message=event.data;if(message.type!=='pushOverlayChanged'||message.context!==model.pushPreferenceContext||pushOverlayRequests.get(message.overlay)!==message.request)return;pushOverlayRequests.delete(message.overlay);const control=pushOverlayControls[message.overlay];if(!control)return;if(message.error){control.checked=model.pushOverlays?.[message.overlay]===true;document.getElementById('error').textContent=message.error}else{model.pushOverlays={...model.pushOverlays,[message.overlay]:message.visible===true};control.checked=message.visible===true}draw()});
  function applyCatalogPreviewSelection(){
    const selected=selectedCatalogUse(),stamp=model.pushCatalogSelection?.stamp;
    if(!selected||appliedCatalogPreview===stamp)return;
    appliedCatalogPreview=stamp;
    switchRightPanel('pushPanel');
    if(selected.status==='installed')document.getElementById('showPushLinked').checked=true;
    else if(selected.status==='draft'||selected.status==='missing')document.getElementById('showPushDraft').checked=true;
    updatePushInfo();
  }
  function drawPushOverlays(frame){
    const appearance=collisionAppearance(),pattern={stand:[],crouch:[9,4],air:[4,3],down:[10,3,2,3]};
    const active=edit?.kind==='size'?edit:null,editingPose=active?.scope==='baseline'?active.pushType:null;
    for(const pose of pushOverlayChoice().poses){
      if(pose===editingPose)continue;
      const baseline=model.pushboxes?.[pose];
      if(baseline?.box&&!baseline.unsupportedLines?.length&&!baseline.localizedLines?.length)drawBoxes([baseline.box],appearance.colors.push,frame,{fill:false,dash:pattern[pose]});
    }
    if(editingPose&&active.boxes[0])drawBoxes([active.boxes[0]],appearance.colors.push,frame,{dash:pattern[editingPose]});
    const draft=active?.scope==='frame'?active.boxes[0]:document.getElementById('showPushDraft').checked?framePushOverride()?.rect:null;
    if(draft)drawBoxes([draft],appearance.colors.push,frame,{fill:false,dash:[2,5]});
    if(document.getElementById('showPushLinked').checked)for(const use of catalogUsesOnFrame())if(use.status==='installed'&&use.rect)drawBoxes([use.rect],appearance.colors.push,frame,{fill:false,dash:[12,3,2,3]});
    const selected=selectedCatalogUse();
    if(document.getElementById('showPushDraft').checked&&selected?.draftRect&&['draft','missing'].includes(selected.status))drawBoxes([selected.draftRect],appearance.colors.push,frame,{fill:false,dash:[2,5]});
  }
  function openPushTools(){
    if(model.sourceKind==='stage')return;
    switchRightPanel('pushPanel');
    (Object.values(pushPoseInputs).find(input=>!input.disabled)||document.getElementById('choosePushOwner')).focus();
  }
  function updatePushInfo(){
    const pose=document.getElementById('pushType').value,base=model.pushboxes?.[pose],draft=framePushRecipe(),info=document.getElementById('pushInfo'),canEdit=Boolean(current()&&!action?.readOnly&&model.pushContext&&!model.pushOwnerAmbiguous);
    info.textContent=model.pushOwnerAmbiguous?'Choose a character owner to preview and edit its push boxes.':base?pose+'.sizebox'+(base.localizedLines?.length||base.unsupportedLines?.length?'':' = '+base.box.join(', '))+'\\nSource: '+base.provenance+(base.line?' · constants line '+base.line:''):'No constants baseline available.';
    if(base?.duplicateLines?.length)info.textContent+='\\nThe first '+pose+'.sizebox wins. Ignored duplicate lines '+base.duplicateLines.join(', ')+'.';
    if(base?.localizedLines?.length)info.textContent+='\\nSet the engine language to resolve localized Size lines '+base.localizedLines.join(', ')+'.';
    if(base?.unsupportedLines?.length)info.textContent+='\\nResolve the unsupported coordinates on constants line '+base.unsupportedLines.join(', ')+'.';
    if(draft)info.textContent+='\\n'+(draft.status==='draft'?'Unplaced draft: '+draft.rect.join(', '):'Draft needs review. '+draft.reason);
    for(const use of catalogUsesOnFrame()){info.textContent+='\\n'+use.profile+' · '+(use.status==='installed'?'Authored source preview'+(use.dirty?' · unsaved source':' · saved source')+(use.edited?' · edited source':''):use.status==='draft'?'Unplaced profile draft':use.status)+(use.description?' · '+use.description:'')+(use.reason?' · '+use.reason:'');if(use.animationScope)info.textContent+='\\n'+use.animationScope;if(use.interactions?.length)info.textContent+='\\n'+use.interactions.length+' other Size override controller(s) in this state may interact.'}
    if(model.pushCatalogUses?.[0]?.status==='unresolved')info.textContent+='\\nPush box catalog: '+model.pushCatalogUses[0].reason;
    const sourceRestriction=sourceFrameRestriction();
    setDisabledReason('editBaselinePush',Boolean(sourceRestriction)||!canEdit||!base||!model.pushCanEditConstants||Boolean(base?.localizedLines?.length),sourceRestriction||'Choose an editable Size baseline in the character constants.');
    setDisabledReason('editFramePush',Boolean(sourceRestriction)||!canEdit,sourceRestriction||'Choose an exact editable AIR element for a Size draft.');
    setDisabledReason('removeFramePush',Boolean(sourceRestriction)||!canEdit||!draft,sourceRestriction||'This frame has no push-box override to remove.');
    document.getElementById('copyPushController').disabled=!canEdit||draft?.status!=='draft';
  }function paletteValue(group,includeTransient=true){const key=action?String(action.number)+':'+frameIndex+':'+String(current()?.group)+','+String(current()?.index):'';if(followSpritePalette&&manualPaletteFrame!==key){manualPaletteIndex=null;manualPaletteFrame=''}if(followSpritePalette&&includeTransient&&manualPaletteFrame===key&&Number.isInteger(manualPaletteIndex)&&manualPaletteIndex>=0)return manualPaletteIndex;return (${require('./air_preview_palette').resolveAirPreviewPalette.toString()})(model.palettePreview,group,manualPaletteIndex,followSpritePalette)}function requestFrame(){tickEdit?.sync();updatePushPoseControls();const f=current();if(!f)return;const selected=[];for(let i=1;i<=4;i++)if(document.getElementById('layerOn'+i).checked)selected.push({slot:i,bank:Number(document.getElementById('layerBank'+i).value)||0,order:Number(document.getElementById('layerOrder'+i).value)||0});requestId++;const paletteIndex=paletteValue(f.group);document.getElementById('palette').value=paletteIndex===null?'sprite':String(paletteIndex);const saveGroup=document.getElementById('saveAirGroupPalette'),saveScreen=document.getElementById('saveAirPalette');if(saveGroup){saveGroup.disabled=paletteIndex===null;saveGroup.title=paletteIndex===null?'Choose an explicit recolor palette to save for this group.':''}if(saveScreen){saveScreen.disabled=paletteIndex===null&&!model.palettePreview.screenPaletteExplicit;saveScreen.title=paletteIndex===null?'Clear the saved AIR recolor; use each sprite palette.':''}vscode.postMessage({type:'frame',requestId,frame:f,layers:selected,paletteIndex,followSpritePalette});updateInfo();updatePushInfo();applyCatalogPreviewSelection();renderIndexedCollision();renderRuntimeEditor();draw()}
  function indexedRecords(group=indexedGroup){const f=current();if(!f)return[];const key=group.toLowerCase()+'Records',fallback=group.toLowerCase();return Array.isArray(f[key])&&f[key].length?f[key]:(f[fallback]||[]).map((rect,index)=>({index,rect,line:f[group.toLowerCase()+'Line']||null}))}
  function selectedIndexedRecord(){const records=indexedRecords();indexedPosition=Math.max(0,Math.min(indexedPosition,Math.max(0,records.length-1)));return records[indexedPosition]||null}
  function renderIndexedCollision(){const info=document.getElementById('indexedCollisionInfo');if(!info)return;const records=indexedRecords(),slider=document.getElementById('indexedSlider'),record=selectedIndexedRecord();slider.max=String(Math.max(0,records.length-1));slider.value=String(indexedPosition);slider.disabled=!records.length;document.getElementById('indexedPrevious').disabled=records.length<2;document.getElementById('indexedNext').disabled=records.length<2;document.getElementById('indexedEdit').disabled=!record;document.getElementById('indexedTransform').disabled=!record;document.getElementById('indexedQueries').disabled=!record;info.textContent=record?indexedGroup+'['+record.index+'] · '+(indexedPosition+1)+' / '+records.length+'\\nAIR rectangle: '+record.rect.join(', ')+'\\nSource: '+(current()[indexedGroup.toLowerCase()+'Source']||'none')+(record.line?' · line '+record.line:''):'No effective '+indexedGroup+' boxes on this element.';document.getElementById('indexedCapability').textContent=model.collisionCapabilities.reason+'\\nTarget: '+(model.collisionCapabilities.target?.buildId||model.collisionCapabilities.target?.version||'unassigned')}
  function switchRightPanel(id){const tab=document.querySelector('.tab[data-panel="'+id+'"]'),panel=document.getElementById(id);if(!tab||!panel)return false;for(const candidate of document.querySelectorAll('.tab[data-panel]')){const selected=candidate===tab;candidate.classList.toggle('active',selected);candidate.setAttribute('aria-selected',String(selected));candidate.tabIndex=selected?0:-1}for(const candidate of document.querySelectorAll('.panel'))candidate.classList.toggle('active',candidate===panel);panel.hidden=false;return panel.classList.contains('active')}
  const activateViewerRightPanel = switchRightPanel;
  function activateCanvasEditPanel(id){
    if(document.body.dataset.airInspectorLocal==='true')return switchRightPanel(id);
    return activateViewerRightPanel(id);
  }
  function runtimeEntry(kind=document.getElementById('runtimeKind').value){const candidates=(model.runtimeEntries||[]).filter(item=>action&&item.action===action.number&&item.element===frameIndex+1&&item.kind===kind);if(!['overrideclsn','transformclsn'].includes(kind))return candidates[0];const selected=selectedIndexedRecord();return candidates.find(item=>item.group===indexedGroup&&selected&&item.index===selected.index)||candidates[0]}
  function runtimePreset(kind){const d=model.runtimeDefaults||{},f=current(),push=activePush(),c2=f&&f.clsn2&&f.clsn2[0],indexed=selectedIndexedRecord();if(kind==='guarddist')return[...(d.guardWidth||[160,0]),...(d.guardHeight||[1000,1000]),...(d.guardDepth||[4,4])];if(kind==='attackdepth')return d.attackDepth||[4,4];if(kind==='depth')return[...(d.playerDepth||[3,3]),0,0];if(kind==='width'||kind==='height')return[0,0];if(kind==='overrideclsn')return{group:'Clsn2',index:0,rect:c2||push&&push.box||[0,-60,20,0]};if(kind==='transformclsn')return{group:indexed?indexedGroup:'Clsn2',index:indexed?indexed.index:-1,scale:[1,1],angle:0,pivot:[0,0],values:[1,1,0]};return[]}
  const runtimeLabels={guarddist:['Front X','Back X','Top Y','Bottom Y','Front Z','Back Z'],attackdepth:['Front Z','Back Z'],depth:['Player front Z','Player back Z','Edge front Z','Edge back Z'],width:['Front add','Back add'],height:['Top add','Bottom add'],transformclsn:['Scale X','Scale Y','Angle °']};
  function runtimeNumber(root,label,value,index){const l=document.createElement('label');l.textContent=label;const input=document.createElement('input');input.type='number';input.step='any';input.dataset.runtimeValue=index;input.value=Number(value)||0;input.oninput=draw;l.append(input);root.append(l)}
  function renderRuntimeEditor(){const discardAll=document.getElementById('discardRuntimeDrafts');if(discardAll)discardAll.hidden=!runtimeDrafts.dirty(runtimePrefix());const root=document.getElementById('runtimeFields'),kind=document.getElementById('runtimeKind').value,saved=runtimeEntry(kind),preset=runtimeDrafts.read(runtimeKey(kind))||saved||(kind==='overrideclsn'?runtimePreset(kind):{values:runtimePreset(kind)});root.textContent='';if(kind==='overrideclsn'){const group=document.createElement('select');group.id='runtimeGroup';for(const name of ['Clsn1','Clsn2','Size',...(model.dummyCollision.enabled?['Dummy']:[])]){const o=document.createElement('option');o.value=name;o.textContent=name+(name==='Dummy'?' · Nightly logic':'');group.append(o)}group.value=preset.group||'Clsn2';const index=document.createElement('input');index.id='runtimeIndex';index.type='number';index.value=Number.isInteger(preset.index)?preset.index:0;const gl=document.createElement('label');gl.textContent='Group';gl.append(group);const il=document.createElement('label');il.textContent='Index (-1 = all)';il.append(index);root.append(gl,il);['X1','Y1','X2','Y2'].forEach((name,i)=>runtimeNumber(root,name,(preset.rect||[0,-60,20,0])[i],i))}else{runtimeLabels[kind].forEach((name,i)=>runtimeNumber(root,name,(preset.values||[])[i],i))}document.getElementById('saveRuntime').disabled=runtimeDrafts.busy();const exists=!!saved;document.getElementById('runtimeInfo').textContent=(exists?'Saved plan for this frame.':'Showing native/default starting values; not yet saved.')+'\\nAction '+(action?action.number:'—')+', element '+(frameIndex+1)+(kind==='guarddist'?'\\nThis is proximity-guard range, not attack collision.':kind==='attackdepth'||kind==='depth'?'\\nZ-axis values use a diagram band, not a false 2D box.':kind==='overrideclsn'&&preset.group==='Dummy'?'\\nDummy is Nightly-only logic geometry; it is not an attack or hurt box.':'');document.getElementById('removeRuntime').disabled=!exists;document.getElementById('copyRuntime').disabled=!exists}
  function runtimePayload(){const kind=document.getElementById('runtimeKind').value,base={action:action.number,element:frameIndex+1,kind};if(kind==='overrideclsn')return{...base,group:document.getElementById('runtimeGroup').value,index:Number(document.getElementById('runtimeIndex').value),rect:[...document.querySelectorAll('[data-runtime-value]')].map(e=>Number(e.value)||0)};return{...base,values:[...document.querySelectorAll('[data-runtime-value]')].map(e=>Number(e.value)||0)}}
  renderRuntimeEditor=function(){tickEdit?.syncCollisionActions?.();const discardAll=document.getElementById('discardRuntimeDrafts');if(discardAll)discardAll.hidden=!runtimeDrafts.dirty(runtimePrefix());const root=document.getElementById('runtimeFields'),kind=document.getElementById('runtimeKind').value,saved=runtimeEntry(kind),preset=runtimeDrafts.read(runtimeKey(kind))||saved||(['overrideclsn','transformclsn'].includes(kind)?runtimePreset(kind):{values:runtimePreset(kind)});root.textContent='';if(['overrideclsn','transformclsn'].includes(kind)){const group=document.createElement('select');group.id='runtimeGroup';for(const name of ['Clsn1','Clsn2','Size',...(model.dummyCollision.enabled?['Dummy']:[])]){const option=document.createElement('option');option.value=name;option.textContent=name+(name==='Dummy'?' · Nightly logic':'');group.append(option)}group.value=preset.group||'Clsn2';const index=document.createElement('input');index.id='runtimeIndex';index.type='number';index.min='-1';index.step='1';index.value=Number.isInteger(preset.index)?preset.index:-1;const groupLabel=document.createElement('label');groupLabel.textContent='Group';groupLabel.append(group);const indexLabel=document.createElement('label');indexLabel.textContent='Index (-1 = explicit all)';indexLabel.append(index);root.append(groupLabel,indexLabel);if(kind==='overrideclsn')['X1','Y1','X2','Y2'].forEach((name,i)=>runtimeNumber(root,name,(preset.rect||[0,-60,20,0])[i],i));else{const values=[...(preset.scale||preset.values?.slice(0,2)||[1,1]),preset.angle??preset.values?.[2]??0,...(preset.pivot||[0,0])];['Scale X','Scale Y','Angle °','Pivot X · axis 0','Pivot Y · axis 0'].forEach((name,i)=>runtimeNumber(root,name,values[i],i))}}else{runtimeLabels[kind].forEach((name,i)=>runtimeNumber(root,name,(preset.values||[])[i],i))}document.getElementById('saveRuntime').disabled=runtimeDrafts.busy();const exists=!!saved,legacy=!!saved?.needsReview;document.getElementById('runtimeInfo').textContent=(legacy?'Legacy unscoped TransformClsn plan: choose an exact group and index, then save the reviewed replacement.':exists?'Saved plan for this frame.':'Showing native/default starting values; not yet saved.')+'\\nAction '+(action?action.number:'—')+', element '+(frameIndex+1)+(kind==='transformclsn'?'\\nPivot 0,0 is the character AIR axis. Index -1 deliberately targets every box in the selected group.':kind==='guarddist'?'\\nThis is proximity-guard range, not attack collision.':kind==='attackdepth'||kind==='depth'?'\\nZ-axis values use a diagram band, not a false 2D box.':kind==='overrideclsn'&&preset.group==='Dummy'?'\\nDummy is Nightly-only logic geometry; it is not an attack or hurt box.':'');document.getElementById('removeRuntime').disabled=!exists;document.getElementById('copyRuntime').disabled=!exists||legacy}
  runtimePayload=function(){const kind=document.getElementById('runtimeKind').value,base={action:action.number,element:frameIndex+1,kind};if(kind==='overrideclsn')return{...base,group:document.getElementById('runtimeGroup').value,index:Number(document.getElementById('runtimeIndex').value),rect:[...document.querySelectorAll('[data-runtime-value]')].map(e=>Number(e.value)||0)};if(kind==='transformclsn'){const values=[...document.querySelectorAll('[data-runtime-value]')].map(e=>Number(e.value)||0);return{...base,group:document.getElementById('runtimeGroup').value,index:Number(document.getElementById('runtimeIndex').value),scale:values.slice(0,2),angle:values[2],pivot:values.slice(3,5),values:values.slice(0,3)}}return{...base,values:[...document.querySelectorAll('[data-runtime-value]')].map(e=>Number(e.value)||0)}}
  function bridgeOptions(){return{group:document.getElementById('bridgeGroup').value,target:document.getElementById('bridgeTarget').value,require:document.getElementById('bridgeRequire').value,index:Number(document.getElementById('bridgeIndexValue').value),edge:document.getElementById('bridgeEdge').value,player:document.getElementById('bridgePlayerValue').value,attributes:document.getElementById('bridgeAttributeValue').value,time:Number(document.getElementById('bridgeDuration').value),reversalAttr:document.getElementById('bridgeReversalValue').value,value:document.getElementById('bridgePushValue').checked,priority:Number(document.getElementById('bridgePriority').value),affectTeam:document.getElementById('bridgeTeam').value,clsnProxy:document.getElementById('bridgeProxy').checked,ownClsnScale:document.getElementById('bridgeOwnScale').checked,scaleX:Number(document.getElementById('bridgeScaleX').value),scaleY:Number(document.getElementById('bridgeScaleY').value),angle:Number(document.getElementById('bridgeAngle').value)}}
  function updateBridge(){const kind=document.getElementById('bridgeKind').value,show=(id,value)=>document.getElementById(id).style.display=value?'':'none',usesBoxes=['animelemcount','clsnvar','clsnoverlap'].includes(kind),usesIndex=['clsnvar','projclsnoverlap'].includes(kind),usesPlayer=['clsnoverlap','projclsnoverlap'].includes(kind);show('bridgeBox',usesBoxes||['p2clsncheck','p2clsnrequire'].includes(kind));show('bridgeIndex',usesIndex);show('bridgePlayer',usesPlayer);show('bridgePush',kind==='playerpush');show('bridgeHelper',kind==='helpercollision');show('bridgeProjectile',kind==='projectilecollision');const notes={animelemcount:'Reads the effective box count on the current animation element.',clsnvar:'Reads one effective AIR-space coordinate.',clsnoverlap:'Tests transformed player collision using the engine.',projclsnoverlap:'Tests an owned projectile against a player box family.',debugclsn:'Reports whether engine collision display is active.',isclsnproxy:'Reports whether the current helper redirects collision to its parent.',p2clsncheck:'HitDef field selecting which defender box family contact checks.',p2clsnrequire:'Prevents contact when the defender lacks the selected family.',playerpush:'One-frame push behavior and priority controller.',sizepushonly:'Uses Size overlap without also requiring Clsn2 overlap.',projtypecollision:'Makes overlapping Clsn2 participate in projectile-style clashes.',helpercollision:'Parameters belong inside Helper creation.',projectilecollision:'Parameters belong inside the Projectile controller.'};document.getElementById('bridgeInfo').textContent=notes[kind]||''}
  function renderSourceInspector(){const root=document.getElementById('sourceFindings'),summary=document.getElementById('sourceSummary'),mode=document.getElementById('sourceConfidence').value,element=frameIndex+1,legacy=(model.sourceFindings||[]).filter(item=>!['overrideclsn','transformclsn'].includes(String(item.controller||'').toLowerCase()));root.textContent='';if(!action){summary.textContent='No AIR action selected.';return}const applicable=legacy.filter(item=>{const actionMatch=!item.actions.length||item.actions.includes(action.number),elementMatch=!item.elements.length||item.elements.includes(element);if(!actionMatch||!elementMatch)return false;if(mode==='explicit')return item.confidence==='explicit';if(mode==='matched')return item.actions.length>0;return true});summary.textContent=(model.sourceFiles||[]).length+' declared code file(s) scanned · '+legacy.length+' additional heuristic finding(s) total\\nAction '+action.number+', element '+element+' · '+applicable.length+' shown';if(!applicable.length){const empty=document.createElement('p');empty.className='muted';empty.textContent='No additional heuristic collision hint matched this selection.';root.append(empty);return}for(const item of applicable){const card=document.createElement('div');card.className='finding '+item.confidence;const title=document.createElement('div');title.className='finding-title';const name=document.createElement('span');name.textContent=item.controller;const badge=document.createElement('span');badge.className='badge';badge.textContent=item.confidence.toUpperCase();title.append(name,badge);const where=document.createElement('div');where.className='muted';where.textContent=item.displayFile+':'+item.line+' · '+item.declaration;const detail=document.createElement('div');detail.className='box-list';detail.textContent=(item.details&&item.details.length?item.details.join('\\n'):'Controller found')+'\\nScope: '+item.reason+(item.actions.length?' · action '+item.actions.join(', '):'')+(item.elements.length?' · element '+item.elements.join(', '):'');card.append(title,where,detail);root.append(card)}}
  updateBridge=function(){const kind=document.getElementById('bridgeKind').value,show=(id,value)=>document.getElementById(id).style.display=value?'':'none',indexed=['hitbyindex','nothitbyindex'].includes(kind),reversal=['reversaldef','modifyreversaldef'].includes(kind),contact=['hitdefcontact','modifyhitdefcontact','reversaldef','modifyreversaldef','projectilecontact','modifyprojectilecontact'].includes(kind),usesBoxes=['animelemcount','clsnvar','clsnoverlap'].includes(kind)||indexed||contact,usesIndex=['clsnvar','projclsnoverlap'].includes(kind)||indexed,usesPlayer=['clsnoverlap','projclsnoverlap'].includes(kind),dummy=model.dummyCollision.enabled?'Dummy':null,setChoices=(id,values,fallback)=>{const select=document.getElementById(id),before=select.value;select.textContent='';for(const value of values.filter(Boolean)){const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option)}select.value=values.includes(before)?before:fallback};let own=['Clsn1','Clsn2','Size',dummy],target=['Clsn2','Clsn1','Size',dummy];if(kind==='animelemcount')own=['Clsn1','Clsn2'];if(kind==='clsnoverlap')target=['Clsn2','Clsn1','Size'];if(kind==='projclsnoverlap')target=['Clsn2','Clsn1','Size'];setChoices('bridgeGroup',own,'Clsn1');setChoices('bridgeTarget',target,reversal?'Clsn1':'Clsn2');setChoices('bridgeRequire',['None','Clsn2','Clsn1','Size',dummy],'None');show('bridgeBox',usesBoxes||['p2clsncheck','p2clsnrequire'].includes(kind));show('bridgeContact',contact);show('bridgeIndex',usesIndex);show('bridgePlayer',usesPlayer);show('bridgeAttributes',indexed);show('bridgeReversal',reversal);show('bridgePush',kind==='playerpush');show('bridgeHelper',kind==='helpercollision');show('bridgeProjectile',kind==='projectilecollision');const edge=document.getElementById('bridgeEdge').closest('label');if(edge)edge.style.display=kind==='clsnvar'?'':'none';const indexLabel=document.getElementById('bridgeIndexValue').closest('label');if(indexLabel)indexLabel.firstChild.textContent=kind==='projclsnoverlap'?'Projectile list index':'Collision box index';const notes={animelemcount:'Reads the effective Clsn1 or Clsn2 count on the current animation element.',clsnvar:'Reads one effective AIR-space coordinate.',clsnoverlap:'Tests transformed groups. Dummy is valid only for the self group; the target is limited to Clsn1, Clsn2, or Size.',projclsnoverlap:'The numeric value is a projectile-list index, never a collision-box index. Its target excludes Dummy.',debugclsn:'Reports whether engine collision display is active.',isclsnproxy:'Reads HelperVar(ClsnProxy) for the current helper.',p2clsncheck:'Shared contact field selecting the opposing collision group. None and All are intentionally not offered.',p2clsnrequire:'Prevents contact when the defender lacks the selected group; None removes the requirement.',hitdefcontact:'Creates a group-wide HitDef contact recipe. The attacker still uses its whole Clsn1.',modifyhitdefcontact:'Changes the active HitDef contact groups without editing AIR geometry.',reversaldef:'Creates a reviewed ReversalDef. Its whole Clsn1 is the reversal area; per-index HitBy/NotHitBy is bypassed by reversals.',modifyreversaldef:'Changes active ReversalDef contact groups. It has no own-box index selector.',projectilecontact:'Creates group-wide Projectile contact selection; its whole Clsn1 remains the attacking geometry.',modifyprojectilecontact:'Changes active Projectile contact groups without editing its AIR geometry.',hitbyindex:'Applies HitBy eligibility to one effective collision index. ReversalDef deliberately bypasses this filter.',nothitbyindex:'Applies NotHitBy immunity to one effective collision index. ReversalDef deliberately bypasses this filter.',playerpush:'One-frame push behavior and priority controller.',sizepushonly:'Uses Size overlap without also requiring Clsn2 overlap.',projtypecollision:'Makes overlapping Clsn2 participate in projectile-style clashes.',helpercollision:'Parameters belong inside Helper creation.',projectilecollision:'Parameters belong inside the Projectile controller.'};document.getElementById('bridgeInfo').textContent=notes[kind]||''}
  function frameFormValues(){return{group:document.getElementById('frameGroup').value,index:document.getElementById('frameIndexValue').value,x:document.getElementById('frameX').value,y:document.getElementById('frameY').value,time:document.getElementById('frameTime').value,flags:document.getElementById('frameFlags').value,blend:document.getElementById('frameBlend').value,scaleX:document.getElementById('frameScaleX').value,scaleY:document.getElementById('frameScaleY').value,angle:document.getElementById('frameAngle').value}}
  function timelineFormValues(){return{group:document.getElementById('timelineGroup').value,index:document.getElementById('timelineIndex').value,x:document.getElementById('timelineX').value,y:document.getElementById('timelineY').value,time:document.getElementById('timelineTime').value,flags:document.getElementById('timelineFlags').value,blend:document.getElementById('timelineBlend').value,scaleX:document.getElementById('timelineScaleX').value,scaleY:document.getElementById('timelineScaleY').value,angle:document.getElementById('timelineAngle').value}}
  function frameFormsDirty(){return frameFieldsTouched||frameAutoTimer!==null}
  const renderHeuristicSourceInspector=renderSourceInspector;renderSourceInspector=function(){renderExactUses();return renderHeuristicSourceInspector()};
  function frameMetadataReason(from,to){if(!action)return'';const elements=new Set([from+1,to+1]),push=(model.pushOverrides||[]).find(item=>item.action===action.number&&elements.has(item.element));if(push)return'Saved push-box metadata exists on element '+push.element+'.';const runtime=(model.runtimeEntries||[]).find(item=>item.action===action.number&&elements.has(item.element));return runtime?'Saved '+runtime.kind+' metadata exists on element '+runtime.element+'.':''}
  function frameMoveReason(direction){const restriction=sourceFrameRestriction();if(restriction)return restriction;if(!action||action.frames.length<2)return'At least two elements are required.';if(selectedFrames.size>1)return'Select only one element to move.';if(selectedFrames.size===1&&!selectedFrames.has(frameIndex))return'The marked element must also be the active element.';const to=frameIndex+(direction==='earlier'?-1:1);if(to<0)return'This is already the first element.';if(to>=action.frames.length)return'This is already the last element.';if(frameFormsDirty())return'Finish or wait for the current frame-field edit.';const metadata=frameMetadataReason(frameIndex,to);if(metadata)return metadata;if(runtimeDrafts.busy()||runtimeDrafts.dirty(runtimePrefix()))return'Save or Revert unfinished frame plans first.';if(editRequests.busy()||edit?.dirty)return'Apply or Revert the collision edit first.';return''}
  function updateFrameMoveControls(){for(const [direction,ids] of [['earlier',['moveFrameEarlier','timelineMoveEarlier']],['later',['moveFrameLater','timelineMoveLater']]]){const reason=actionMutationBusy?'Another AIR edit is still being reviewed.':frameMoveReason(direction);for(const id of ids){const button=document.getElementById(id);if(!button)continue;button.disabled=Boolean(reason);button.title=reason||('Move the selected AIR element one position '+direction)}}}
  function timelineCustomBlendPrefix(mode){
    return {custom:'AS','custom-sub':'SS','custom-subadd':'SAS'}[mode];
  }
  function syncTimelineBlend(code){
    const raw=String(code||'').trim(),normalized=raw.toUpperCase(),match=/^(AS|SS|SAS)([0-9]+)D([0-9]+)$/.exec(normalized);
    const editable=Boolean(match&&Number(match[2])<=256&&Number(match[3])<=256);
    const custom=editable?{AS:'custom',SS:'custom-sub',SAS:'custom-subadd'}[match[1]]:'raw';
    const mode=normalized===''?'none':normalized==='A'?'a':normalized==='A1'?'a1':normalized==='S'?'s':custom;
    const select=document.getElementById('timelineTransparency'),source=document.getElementById('timelineBlendSource'),dest=document.getElementById('timelineBlendDest');
    const authored=document.getElementById('timelineBlendRaw'),rawOption=select.querySelector('[value="raw"]');
    rawOption.hidden=mode!=='raw';rawOption.disabled=mode!=='raw';
    select.value=mode;
    authored.hidden=mode!=='raw';authored.textContent=mode==='raw'?'Authored blend: '+raw:'';
    source.value=editable?match[2]:'';dest.value=editable?match[3]:'';
    source.disabled=dest.disabled=!editable||select.disabled;
    document.getElementById('timelineBlend').value=raw;
  }
  function timelineBlendCode(initialize){
    const mode=document.getElementById('timelineTransparency').value;
    if(mode==='none')return'';
    if(mode==='a')return'A';
    if(mode==='a1')return'A1';
    if(mode==='s')return'S';
    if(mode==='raw')return document.getElementById('timelineBlend').value;
    const prefix=timelineCustomBlendPrefix(mode);
    const inputs=['timelineBlendSource','timelineBlendDest'].map(id=>document.getElementById(id));
    const values=inputs.map(input=>initialize&&input.value===''&&!input.validity.badInput?'256':input.value);
    if(!prefix||inputs.some(input=>input.validity.badInput)||values.some(value=>!/^[0-9]+$/.test(value)||Number(value)>256))return null;
    return prefix+values[0]+'D'+values[1];
  }
  function setDefaultFrameStatus(restriction) {
    const prefix = 'Editing Action ' + action.number + ', element ' + (frameIndex + 1) + '. ';
    for (const id of ['frameEditStatus', 'timelineStatus']) {
      const status = document.getElementById(id);
      if (restriction) { status.textContent = restriction; continue; }
      const traditional = document.createElement('span'), perTick = document.createElement('span');
      traditional.dataset.airTraditionalTiming = '';
      traditional.textContent = prefix + 'Fields update automatically; Delete also removes collision blocks explicitly attached to it.';
      perTick.dataset.airPerTickTiming = '';
      perTick.textContent = prefix + 'Select ticks and review the AIR changes before applying.';
      status.replaceChildren(traditional, perTick);
    }
  }
  function populateFrameFields(f){
    if(!f)return;
    const hadDraft=frameFormsDirty();
    frameFieldsTouched=false;
    setFrameControlsDisabled(false);
    const values={Group:f.group,Index:f.index,X:f.x,Y:f.y,Time:f.rawTime,Flags:f.flags||'',Blend:f.blend||'',ScaleX:f.scaleX,ScaleY:f.scaleY,Angle:f.angle};
    for(const [name,value] of Object.entries(values)){
      const right=document.getElementById(name==='Index'?'frameIndexValue':'frame'+name),timeline=document.getElementById('timeline'+name);
      if(right)right.value=value;
      if(timeline)timeline.value=value;
    }
    syncTimelineBlend(f.blend||'');
    document.getElementById('timelineLoopStart').checked=(action.loopMarkers||[]).includes(frameIndex);
    const interpolation=new Set(f.interpolate||[]);
    for(const kind of ['Blend','Offset','Scale','Angle'])document.getElementById('timelineInterpolate'+kind).checked=interpolation.has(kind.toLowerCase());
    const single=action.frames.length<=1,restriction=sourceFrameRestriction();
    document.getElementById('deleteFrame').disabled=single||Boolean(restriction);
    document.getElementById('timelineDelete').disabled=single||Boolean(restriction);
    setDefaultFrameStatus(restriction);
    updateFrameMoveControls();
    tickEdit?.syncPropertyFields();
    if(hadDraft&&!frameFormsDirty())document.dispatchEvent(new Event('ikemakerAirFrameDraftCleared'));
  }
  function updateInfo(){const f=current();if(!f)return;document.getElementById('frameInfo').textContent=(f.spriteMissing?'ERROR: Sprite '+f.group+','+f.index+' is missing from the assigned SFF. The character will not draw for this element.\\n':'')+'Action '+action.number+' · element '+(frameIndex+1)+' / '+action.frames.length+'\\nSprite '+f.group+','+f.index+' · offset '+f.x+','+f.y+'\\nDuration '+(f.rawTime===-1&&frameIndex===action.frames.length-1?'hold':f.rawTime+' tick(s)')+(f.flags?' · flags '+f.flags:'')+(f.blend?' · blend '+f.blend:'')+'\\nAIR line '+f.line;populateFrameFields(f);const fmt=(name,boxes,source)=>name+' ('+source+', '+boxes.length+')\\n'+(boxes.length?boxes.map((b,i)=>'  ['+i+'] '+b.join(', ')).join('\\n'):'  none');document.getElementById('collisionInfo').textContent=fmt('Clsn1',f.clsn1,f.clsn1Source)+'\\n\\n'+fmt('Clsn2',f.clsn2,f.clsn2Source);document.getElementById('goClsn1').disabled=!f.clsn1Line;document.getElementById('goClsn2').disabled=!f.clsn2Line;renderSourceInspector()}
  function clearCollisionEditReview(notify=true){collisionEditReview=null;pendingCollisionReview=null;collisionContextPending=null;const panel=document.getElementById('collisionEditReview');if(panel)panel.hidden=true;for(const id of ['collisionEditReviewSummary','collisionEditReviewBefore','collisionEditReviewReplacement']){const node=document.getElementById(id);if(node)node.textContent=''}if(notify)vscode.postMessage({type:'revokeCollisionEditReview'})}
  function renderCollisionEditReview(){const panel=document.getElementById('collisionEditReview'),summary=document.getElementById('collisionEditReviewSummary'),before=document.getElementById('collisionEditReviewBefore'),replacement=document.getElementById('collisionEditReviewReplacement'),apply=document.getElementById('applyReviewedCollisionEdit'),restore=document.getElementById('returnCollisionDefaults');if(!collisionEditReview||!collisionEditReview.available){panel.hidden=true;if(collisionEditReview?.reason)document.getElementById('editStatus').textContent=collisionEditReview.reason;return}panel.hidden=false;const review=collisionEditReview.review;summary.textContent=[review.target,review.ownership,review.impact].filter(Boolean).join('\\n');before.textContent=review.before.text+(review.before.omittedBytes?'\\n… '+review.before.omittedBytes+' byte(s) omitted':'');replacement.textContent=review.replacement.text+(review.replacement.omittedBytes?'\\n… '+review.replacement.omittedBytes+' byte(s) omitted':'');apply.disabled=false;restore.hidden=!collisionEditReview.returnToDefaultsAvailable}
  function framePushRecipe(){const matches=(model.pushOverrides||[]).filter(item=>action&&item.action===action.number&&item.element===frameIndex+1);return matches.find(item=>!item.unbound)||matches[0]}
  function framePushOverride(){const draft=framePushRecipe();return draft?.status==='draft'?draft:null}
  function pushTarget(){return action&&current()&&model.pushContext?{action:action.number,element:frameIndex+1,pushContext:model.pushContext}:null}
  function visiblePushEditTargets(){
    const pose=document.getElementById('pushType').value,base=model.pushboxes?.[pose],draft=framePushOverride(),targets=[];
    if(pushOverlayChoice().poses.includes(pose)&&base&&!base.unsupportedLines?.length&&!base.localizedLines?.length)targets.push({box:base.box,scope:'baseline'});
    if(draft&&document.getElementById('showPushDraft').checked)targets.push({box:draft.rect,scope:'frame'});
    return targets
  }
  function activePush(){return visiblePushEditTargets()[0]||null}function normalized(box){return [Math.min(box[0],box[2]),Math.min(box[1],box[3]),Math.max(box[0],box[2]),Math.max(box[1],box[3])]}function sourceBoxes(kind,scope){const f=current();if(!f)return[];if(kind==='size'){const override=framePushOverride(),type=document.getElementById('pushType').value,base=(model.pushboxes||{})[type];if(scope==='frame')return[override?.rect||base?.box||[-16,-60,16,0]].map(normalized);return base?[base.box].map(normalized):[]}return(f[kind]||[]).map(normalized)}
  function makeEdit(kind,scope,selected=-1){
    if(kind==='size'&&sourceFrameRestriction())return false;
    clearCollisionEditReview();const actualScope=kind==='size'?scope:'element',boxes=sourceBoxes(kind,actualScope);edit={kind,scope:actualScope,pushType:kind==='size'?document.getElementById('pushType').value:null,pushTarget:kind==='size'?pushTarget():null,boxes,records:null,selected,selectedSet:new Set(selected>=0?[selected]:[]),dirty:false,drawNew:false,adding:false,operation:null,prepared:false};document.getElementById('editKind').value=kind;document.getElementById('editScope').value=actualScope;canvas.classList.add('editing');renderBoxEditor();draw();return true}
  function collisionOwnershipLabel(kind){return kind==='default-owner'?'Shared Default':kind==='inherited-default'?'Inherited Default':kind==='frame-specific'?'Frame-specific':'New frame block'}
  function renderCollisionOwnership(seed=null){const chip=document.getElementById('collisionOwnershipChip'),affected=document.getElementById('collisionAffectedStatus'),cards=document.querySelectorAll?.('[data-frame-card]')||[];for(const card of cards){card.classList.remove('collision-affected');card.removeAttribute?.('data-collision-ownership')}if(!chip||!affected)return;if(!seed){chip.hidden=true;chip.textContent='';affected.textContent='';return}chip.hidden=false;chip.textContent=collisionOwnershipLabel(seed.ownership.kind);if(tickEdit?.active()){affected.textContent='Selected ticks only · shared defaults stay unchanged';return}const info=seed.ownership.affected||{},shown=info.frames?.length||0,omitted=Number(info.omitted||0),shared=Number(info.count||0);if(seed.ownership.kind==='default-owner')affected.textContent=shared?shared+' affected frame'+(shared===1?'':'s')+(omitted?' · '+shown+' shown, '+omitted+' omitted':''):'';else if(seed.ownership.kind==='inherited-default')affected.textContent='Selected frame only · shared source used by '+shared+' frame'+(shared===1?'':'s');else affected.textContent='Selected frame only';if(seed.ownership.kind==='default-owner')for(const frame of info.frames||[]){const card=document.querySelector?.('[data-frame-card="'+frame.elementIndex+'"]');if(card){card.classList.add('collision-affected');card.setAttribute?.('data-collision-ownership',frame.ownership||'affected')}}}
  function applyCollisionEditSeed(seed,pending){pendingCollisionPick=null;const records=(seed.records||[]).map(record=>({index:record.slot,slot:record.slot,rect:[...(record.normalizedRect||[0,0,0,0])],filled:record.filled===true,sourceLine:record.sourceLine,authoredLabel:record.authoredLabel,allocation:record.allocation})),boxes=records.map(record=>normalized(record.rect)),selectedSlot=Number(seed.selection.slot),selected=records.findIndex(record=>record.slot===selectedSlot),ownership=seed.ownership.kind,scope=ownership==='default-owner'?'default':'element',visualScope=ownership==='default-owner'||ownership==='inherited-default'?'default':'element';edit={kind:seed.selection.groupKey,scope,visualScope,pushType:null,boxes,records,selected:selected>=0?selected:(pending.intent==='return-to-default'?0:-1),selectedSet:new Set(selected>=0?[selected]:[]),dirty:false,drawNew:false,adding:false,operation:null,prepared:true,prepareBinding:seed.binding,prepareSeed:seed,ownership,returnToDefaultsAvailable:seed.returnToDefaultsAvailable===true};document.getElementById('editKind').value=edit.kind;document.getElementById('editScope').value='element';canvas.classList.add('editing');renderCollisionOwnership(seed);if(pending.intent==='add'){edit.pendingAddSlot=selectedSlot;edit.drawNew=true}else if(pending.intent==='clear'){edit.operation={kind:'clear'};markCollisionDraftDirty();edit.visualScope='element'}else if(pending.intent==='return-to-default'){if(tickEdit?.active()){if(stageTickCollisionOwnership(seed,'return-to-default')){renderBoxEditor();draw();return}renderBoxEditor();draw();document.getElementById('editStatus').textContent=seed.tickReturnToDefault?.reason||'Reselect the tick and reopen its exact collision group.';return}renderBoxEditor();draw();requestCollisionReview('return-to-default');return}else if(pending.intent==='make-local'&&tickEdit?.active()){const staged=stageTickCollisionOwnership(seed,'make-local');renderBoxEditor();draw();if(!staged)document.getElementById('editStatus').textContent=seed.tickMakeLocal?.reason||'Reselect the tick and reopen its exact collision group.';return}renderBoxEditor();draw()}
  function requestCollisionEditSeed(kind,slot,intent='begin'){if(tickEdit&&!tickEdit.allowCollision(kind,intent))return;if(tickEdit?.active()&&edit?.dirty){document.getElementById('editStatus').textContent='Review or revert the current collision draft before selecting another box.';return;}if(!allowStandaloneCollisionTools()||!action||!['clsn1','clsn2'].includes(kind))return;clearCollisionEditReview();const request=++collisionEditPrepareRequest,viewerEditEpoch=++collisionViewerEditEpoch;collisionEditPreparePending={request,viewerEditEpoch,action:action.number,elementIndex:frameIndex,groupKey:kind,slot,intent};document.getElementById('editStatus').textContent='Loading authoritative collision ownership and effective boxes…';for(const id of ['beginBoxEdit','addBox','deleteBox','applyBoxEdit'])document.getElementById(id).disabled=true;tickEdit?.syncCollisionActions?.();vscode.postMessage({type:'prepareCollisionEdit',request,viewerEditEpoch,action:action.number,actionOccurrence:0,elementIndex:frameIndex,groupKey:kind,slot,intent})}
  function beginEdit(){const kind=document.getElementById('editKind').value;if(tickEdit&&!tickEdit.allowCollision(kind,'begin'))return;let scope=document.getElementById('editScope').value;if(kind==='size'){if(!['baseline','frame'].includes(scope))scope='baseline';if(!makeEdit(kind,scope))return;if(edit.boxes.length){edit.selected=0;edit.selectedSet=new Set([0]);renderBoxEditor();draw()}return}requestCollisionEditSeed(kind,0,'begin')}
  function stageTickCollisionOwnership(seed, kind) {
    if (!tickEdit.currentCollisionOwnershipSeed(seed, kind)) return false;
    const makingLocal = kind === 'make-local';
    const { rects } = makingLocal ? seed.tickMakeLocal : seed.tickReturnToDefault;
    edit.boxes = rects.map(rect => normalized(rect));
    edit.selected = -1;
    edit.selectedSet.clear();
    edit.operation = { kind };
    edit.visualScope = makingLocal ? 'element' : 'default';
    markCollisionDraftDirty();
    return true;
  }
  function pendingTickCollisionGroupDraft(){return Boolean(tickEdit?.active()&&['delete','clear','return-to-default','make-local'].includes(edit?.operation?.kind))}
  function renderBoxEditor(){const select=document.getElementById('boxSelect'),apply=document.getElementById('applyBoxEdit'),pending=Boolean(collisionEditPreparePending);tickEdit?.syncCollisionActions?.();select.textContent='';document.getElementById('beginBoxEdit').disabled=pending||Boolean(tickEdit?.collisionReferenceBlocked());document.getElementById('addBox').disabled=pending;if(!edit){select.disabled=true;apply.disabled=true;apply.textContent='Review AIR edit…';document.getElementById('deleteBox').disabled=true;for(const id of ['boxX1','boxY1','boxX2','boxY2']){const input=document.getElementById(id);input.disabled=false;input.value='';}return}const groupDraft=pendingTickCollisionGroupDraft();select.disabled=pending||groupDraft;edit.boxes.forEach((box,index)=>{const o=document.createElement('option');o.value=index;o.textContent=(index===edit.selected?'▶ ':'')+'Box '+(edit.records?.[index]?.index??index)+(edit.records?.[index]?.filled===false?' · allocated/unfilled':'')+' · '+box.map(v=>Math.round(v*100)/100).join(', ');select.append(o)});if(edit.selected>=0)select.value=edit.selected;const box=edit.boxes[edit.selected];['boxX1','boxY1','boxX2','boxY2'].forEach((id,index)=>{const input=document.getElementById(id);input.disabled=groupDraft;input.value=box?Math.round(box[index]*100)/100:'';});const group=edit.kind.toUpperCase(),scope=edit.kind==='size'?(edit.scope==='frame'?'Editing an unplaced Size draft for this element.':'Editing '+edit.pushType+'.sizebox in the character constants.') : edit.operation?.kind==='clear'?'Clear '+group+' on the selected ticks. Shared defaults stay available to other ticks.' : edit.operation?.kind==='make-local'?'Make '+group+' local at the selected tick. Shared defaults and box geometry stay unchanged.' : 'Editing one exact '+group+' box from the authoritative '+collisionOwnershipLabel(edit.ownership)+'.';document.getElementById('editStatus').textContent=(edit.dirty?'UNREVIEWED · ':'')+scope+(edit.ownership==='inherited-default'&&!edit.dirty?' The first change will materialize every effective same-group box locally.':'')+(edit.drawNew?' Drag on the canvas to draw one new box.':'');apply.textContent=edit.kind==='size'?(edit.scope==='frame'?'Save Frame Override':'Apply to CNS'):tickEdit?.interpolationSplitReviewAvailable?.()?'Review exact interpolation collision split…':'Review AIR edit…';apply.disabled=pending||!edit.dirty||editRequests.busy();document.getElementById('deleteBox').disabled=pending||edit.kind!=='size'&&!Number.isInteger(edit.selected)}
  function markCollisionDraftDirty() {
    tickEdit?.cancelHistoryTick();
    edit.dirty = true;
  }
  function markEdited(){if(!edit)return;clearCollisionEditReview();markCollisionDraftDirty();if(edit.kind!=='size'){edit.operation={kind:edit.adding?'add':'edit'};if(edit.ownership==='inherited-default')edit.visualScope='element'}renderBoxEditor();draw()}function selectBox(index){if(!edit)return;clearCollisionEditReview();const value=Number(index);edit.selectedSet=new Set([value]);edit.selected=value;edit.adding=false;edit.operation=null;renderBoxEditor();draw()}function localPoint(event){const rect=canvas.getBoundingClientRect(),sx=(event.clientX-rect.left)*canvas.width/rect.width,sy=(event.clientY-rect.top)*canvas.height/rect.height;return[(sx-(canvas.width/2+panX))/zoom,(sy-(canvas.height/2+panY))/zoom]}
  let lastPick={signature:'',cycle:-1,x:0,y:0};function boxHit(box,point,tolerance){if(!box)return null;const b=normalized(box),insideX=point[0]>=b[0]-tolerance&&point[0]<=b[2]+tolerance,insideY=point[1]>=b[1]-tolerance&&point[1]<=b[3]+tolerance,corners=[[b[0],b[1],0],[b[2],b[1],1],[b[2],b[3],2],[b[0],b[3],3]];for(const c of corners)if(Math.abs(point[0]-c[0])<=tolerance&&Math.abs(point[1]-c[1])<=tolerance)return{mode:'corner',corner:c[2]};if(insideY&&Math.abs(point[0]-b[0])<=tolerance)return{mode:'edge',edge:'left'};if(insideY&&Math.abs(point[0]-b[2])<=tolerance)return{mode:'edge',edge:'right'};if(insideX&&Math.abs(point[1]-b[1])<=tolerance)return{mode:'edge',edge:'top'};if(insideX&&Math.abs(point[1]-b[3])<=tolerance)return{mode:'edge',edge:'bottom'};if(point[0]>=b[0]&&point[0]<=b[2]&&point[1]>=b[1]&&point[1]<=b[3])return{mode:'move'};return null}
  function pickCandidates(point){const f=current(),items=[],tolerance=7/zoom;for(const kind of ['clsn1','clsn2']){if(!document.getElementById(kind).checked)continue;const effective=edit&&edit.kind===kind?edit.boxes:f[kind],scope=edit&&edit.kind===kind?edit.scope:f[kind+'Source'];effective.forEach((box,index)=>{const hit=boxHit(box,point,tolerance);if(hit)items.push({kind,scope,index,box,area:Math.abs((box[2]-box[0])*(box[3]-box[1])),...hit})})}for(const push of edit?.kind==='size'?[{box:edit.boxes[0],scope:edit.scope}]:visiblePushEditTargets()){
    if(!push.box)continue;const box=normalized(push.box),hit=boxHit(box,point,tolerance);
    if(hit)items.push({kind:'size',scope:push.scope,index:0,box,area:Math.abs((box[2]-box[0])*(box[3]-box[1])),...hit});
  }const priority=item=>item.mode==='corner'?0:edit&&item.kind===edit.kind?1:item.kind==='size'?3:2;items.sort((a,b)=>priority(a)-priority(b)||a.area-b.area||a.kind.localeCompare(b.kind)||a.index-b.index);return items}
  function cyclePick(point,advance=false){const items=pickCandidates(point);if(!items.length)return null;const key=item=>item.kind+':'+item.scope+':'+item.index,ordered=items,signature=ordered.map(key).join('|'),same=signature===lastPick.signature&&Math.abs(point[0]-lastPick.x)<3/zoom&&Math.abs(point[1]-lastPick.y)<3/zoom;let picked=items[0];if(same){const at=ordered.findIndex(item=>key(item)===lastPick.key);picked=advance?ordered[(Math.max(-1,at)+1)%ordered.length]:items.find(item=>key(item)===lastPick.key)||items[0]}const cycle=ordered.findIndex(item=>key(item)===key(picked));lastPick={signature,key:key(picked),cycle,x:point[0],y:point[1]};return picked}
  function beginCanvasCollisionSelection(picked){if(!picked||!['clsn1','clsn2'].includes(picked.kind))return false;if(tickEdit?.playingPreview()&&!tickEdit.allowCollision(picked.kind,'select'))return false;const f=current(),record=(f?.[picked.kind+'Records']||[])[picked.index],slot=Number.isSafeInteger(record?.index)?record.index:picked.index;playing=false;document.getElementById('play').textContent='Play';activateCanvasEditPanel('collisionPanel');document.getElementById('editKind').value=picked.kind;pendingCollisionPick={kind:picked.kind,index:picked.index,slot,box:normalized(picked.box)};document.getElementById('editStatus').textContent='Selecting exact '+picked.kind.toUpperCase()+'['+slot+']…';draw();requestCanvasCollisionSelection(picked.kind,slot);return true}
  function size(){const r=stage.getBoundingClientRect(),width=Math.round(r.width),height=Math.round(r.height);if(width<1||height<1)return;if(canvas.width===width&&canvas.height===height)return;canvas.width=width;canvas.height=height;draw()}new ResizeObserver(size).observe(stage);
  const proofBackground = document.getElementById('proofBackground');
  const characterCanvas = ${airCharacterShell.supports(model)};
  const viewerDefaultProof = 'viewer-default';
  const airForcedColors = characterCanvas ? window.matchMedia?.('(forced-colors: active)') : null;
  function airHighContrast() {
    return airForcedColors?.matches || document.body.classList.contains('vscode-high-contrast') ||
      document.body.classList.contains('vscode-high-contrast-light');
  }
  if (characterCanvas) {
    const defaultOption = document.createElement('option');
    defaultOption.value = viewerDefaultProof;
    defaultOption.textContent = 'Viewer default';
    proofBackground.prepend(defaultOption);
    proofBackground.add(new Option('AIR muted blue','ff-blue'));
    proofBackground.add(new Option('SFF checkerboard','checker'));
    let previousContrast = airHighContrast();
    const syncContrast = () => {
      const contrast = airHighContrast();
      if (contrast === previousContrast) return;
      previousContrast = contrast;
      if (proofBackground.value === viewerDefaultProof || proofBackground.value === 'ff-blue') draw();
    };
    airForcedColors?.addEventListener('change', syncContrast);
    new MutationObserver(syncContrast).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  }
  let legacyExportPaint = false;
  function usesAirCanvasStyle() {
    return characterCanvas && !legacyExportPaint && (proofBackground.value === viewerDefaultProof || proofBackground.value === 'ff-blue') && !airHighContrast();
  }
  var studioExport=false;
  function studioOn(){return !studioExport&&usesAirCanvasStyle()&&appearanceTools.studioTheme()}
  function drawGrid(){if(!document.getElementById('grid').classList.contains('active'))return;if(studioOn()){appearanceTools.paintStudioGrid(ctx,canvas.width/2+panX,canvas.height/2+panY,32*zoom);return}ctx.strokeStyle=usesAirCanvasStyle()?'rgba(168,209,247,.52)':'#34475e';ctx.lineWidth=1;const step=32*zoom,ox=(canvas.width/2+panX)%step,oy=(canvas.height/2+panY)%step;for(let x=ox;x<canvas.width;x+=step){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,canvas.height);ctx.stroke()}for(let y=oy;y<canvas.height;y+=step){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(canvas.width,y);ctx.stroke()}}
  const configuredCanvasBackground=${JSON.stringify(require('./viewer_canvas_background').read(vscode,'air',model.airPath)).replace(/</g,'\\u003c')},canvasBackgroundImage=new Image();canvasBackgroundImage.onload=()=>draw();if(configuredCanvasBackground.image)canvasBackgroundImage.src=configuredCanvasBackground.image;const backgroundChoice=document.createElement('option');backgroundChoice.value='configured';backgroundChoice.textContent=configuredCanvasBackground.error?'Configured background unavailable':'Configured background';backgroundChoice.title=configuredCanvasBackground.error||'';document.getElementById('proofBackground').append(backgroundChoice);function paintConfiguredBackground(){(${require('./viewer_canvas_background').paint.toString()})(ctx,canvas.width,canvas.height,zoom,panX,panY,configuredCanvasBackground,canvasBackgroundImage)}
  const appearanceTools=(${require('./viewer_canvas_preferences').appearanceRuntime.toString()})(${require('./viewer_canvas_preferences').normalizeAppearance.toString()});
  if (characterCanvas) appearanceTools.watchStudio(() => draw());
  const configuredOrigin=${JSON.stringify(require('./viewer_canvas_preferences').read(vscode,model.airPath))};
  const canvasAppearance=characterCanvas?appearanceTools.mount({
    background:proofBackground,initial:saved.canvasAppearance,origin:configuredOrigin,boundsDefault:()=>false,
    grid:document.getElementById('grid'),axis:document.getElementById('axis'),redraw:()=>draw(),
    save:canvasAppearance=>saveAirView({canvasAppearance}),sheetColor:()=>appearanceTools.sheetColor(proofBackground.value==='configured'?configuredCanvasBackground.color:proofColor())
  }):null;
  let coverage=null,drawnBase=null;
  function spritePlacement(entry,frame){
    const matrix=new DOMMatrix([zoom,0,0,zoom,canvas.width/2+panX,canvas.height/2+panY]).multiply(new DOMMatrix(airVisual.transform(frame)));
    return {image:entry.image,matrix,x:-entry.sprite.axisX,y:-entry.sprite.axisY};
  }
  function drawAxis(){if(!document.getElementById('axis').classList.contains('active'))return;(${require('./viewer_canvas_preferences').drawCrosshair.toString()})(ctx,canvas.width,canvas.height,canvas.width/2+panX,canvas.height/2+panY,canvasAppearance?.origin()||configuredOrigin,usesAirCanvasStyle()?'#c8e0f8':'#5cb6ff')}
  function originMarkersAllowed(){return characterCanvas&&(canvasAppearance?.origin()||configuredOrigin).style!=='none'}
  function secondaryCrossShown(){return secondaryCrossVisible&&originMarkersAllowed()}
  function drawSecondaryCross(frame){
    if(!frame||!secondaryCrossShown())return;
    const [, , , , x, y]=airVisual.transform(frame);
    const px=canvas.width/2+panX+x*zoom,py=canvas.height/2+panY+y*zoom;
    // Preview-only marker at the rendered element origin, independent of sprite axes.
    drawPreviewCrossAt(px,py,'#2548eb');
  }
  function drawPreviewCrossAt(px,py,color){
    ctx.save();ctx.beginPath();ctx.moveTo(px-8,py);ctx.lineTo(px+8,py);ctx.moveTo(px,py-8);ctx.lineTo(px,py+8);
    ctx.lineCap='square';ctx.strokeStyle=color;ctx.lineWidth=5;ctx.stroke();ctx.strokeStyle='#e8efff';ctx.lineWidth=1;ctx.stroke();ctx.restore();
  }
  function drawAuxiliaryCrosses(frame){if(studioExport||legacyExportPaint)return;drawSecondaryCross(frame);extraCross?.paint()}
  function drawPixelRulers(){if(!rulersVisible&&!legacyExportPaint&&!studioExport)return;const width=canvas.width,height=canvas.height,ox=width/2+panX,oy=height/2+panY,majorChoices=[1,2,5,10,25,50,100,200,500,1000],major=majorChoices.find(value=>value*zoom>=48)||1000,minor=major/5,top=22,left=38;const styled=usesAirCanvasStyle(),studio=studioOn();ctx.save();ctx.fillStyle=studio?'#555555':styled?'#303943':'rgba(37,37,37,.94)';ctx.fillRect(0,0,width,top);ctx.fillRect(0,0,left,height);ctx.strokeStyle=studio?'#aaaaaa':styled?'#9badbf':'#8a8a8a';ctx.fillStyle=studio?'#eeeeee':styled?'#e1edf7':'#d0d0d0';ctx.font='10px '+getComputedStyle(document.body).fontFamily;ctx.textAlign='center';ctx.textBaseline='top';const firstX=Math.floor(((0-ox)/zoom)/minor)*minor,lastX=(width-ox)/zoom;for(let value=firstX;value<=lastX;value+=minor){const x=ox+value*zoom,isMajor=Math.abs(value/major-Math.round(value/major))<.001;ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,top-(isMajor?8:4));ctx.stroke();if(isMajor&&x>left+14&&x<width-14)ctx.fillText(String(Math.round(value*100)/100),x,2)}ctx.textAlign='right';ctx.textBaseline='middle';const firstY=Math.floor(((0-oy)/zoom)/minor)*minor,lastY=(height-oy)/zoom;for(let value=firstY;value<=lastY;value+=minor){const y=oy+value*zoom,isMajor=Math.abs(value/major-Math.round(value/major))<.001;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(left-(isMajor?8:4),y);ctx.stroke();if(isMajor&&y>top+7&&y<height-7)ctx.fillText(String(Math.round(value*100)/100),left-10,y)}ctx.strokeStyle=studio?'#aaaaaa':styled?'#a1b5c9':'#b0b0b0';ctx.beginPath();ctx.moveTo(left,top);ctx.lineTo(width,top);ctx.moveTo(left,top);ctx.lineTo(left,height);ctx.stroke();ctx.restore()}
  function drawSprite(entry,f){ctx.save();if(entry.opacity!==0&&(coverage||entry.slot===0&&canvasAppearance?.bounds())){const placement=spritePlacement(entry,f);if(coverage)coverage.push(placement);if(entry.slot===0)drawnBase=placement;}ctx.translate(canvas.width/2+panX,canvas.height/2+panY);ctx.scale(zoom,zoom);for(const [x,y] of airVisual.corners({...entry.sprite,width:entry.image.width,height:entry.image.height},f))airScrollbars.point(x*zoom,y*zoom);airVisual.drawSprite(ctx,entry.image,entry.sprite,f);ctx.restore()}
  function drawBoxes(boxes,color,f,options={}){if(!boxes.length)return;const ox=canvas.width/2+panX,oy=canvas.height/2+panY;ctx.save();ctx.translate(ox,oy);ctx.scale(zoom,zoom);ctx.lineWidth=Math.max(1,1/zoom);ctx.strokeStyle=color;ctx.fillStyle=color+'30';ctx.setLineDash((options.dash||[]).map(v=>v/zoom));if(options.scale)ctx.scale(options.scale[0],options.scale[1]);if(options.angle)ctx.rotate(options.angle*Math.PI/180);for(const b of boxes){const x=Math.min(b[0],b[2]),y=Math.min(b[1],b[3]),w=Math.abs(b[2]-b[0]),h=Math.abs(b[3]-b[1]);if((options.fill!==false)&&document.getElementById('fillBoxes').checked)ctx.fillRect(x,y,w,h);ctx.strokeRect(x,y,w,h)}ctx.restore()}
  function drawDepthBand(values,label,color){const front=Math.abs(values[0]||0),back=Math.abs(values[1]||0),cx=canvas.width/2+panX,width=Math.max(48,(front+back)*zoom*3),y=canvas.height-34;ctx.save();ctx.strokeStyle=color;ctx.fillStyle=color+'28';ctx.setLineDash([7,4]);ctx.fillRect(cx-width/2,y,width,18);ctx.strokeRect(cx-width/2,y,width,18);ctx.setLineDash([]);ctx.fillStyle=color;ctx.font='12px '+getComputedStyle(document.body).fontFamily;ctx.fillText(label+' Z '+values[0]+', '+values[1],Math.max(4,cx-width/2),y-4);ctx.restore()}
  function drawRuntime(f){if(!document.getElementById('showRuntime').checked)return;const entries=(model.runtimeEntries||[]).filter(item=>action&&item.action===action.number&&item.element===frameIndex+1);for(const entry of entries){const v=entry.values||[];if(entry.kind==='guarddist')drawBoxes([[-v[1],-v[2],v[0],v[3]]],'#20e0d0',f,{dash:[8,5],fill:false});if(entry.kind==='width'||entry.kind==='height'){const push=activePush();if(push){const b=[...push.box];if(entry.kind==='width'){b[0]-=v[1];b[2]+=v[0]}else{b[1]-=v[0];b[3]+=v[1]}drawBoxes([b],'#ff9f43',f,{dash:[7,4],fill:false})}}if(entry.kind==='depth')drawDepthBand(v,'PLAYER','#ff62d0');if(entry.kind==='attackdepth')drawDepthBand(v,'ATTACK','#ff62d0');if(entry.kind==='overrideclsn')drawBoxes([entry.rect],'#00c2ff',f,{dash:[3,3]});if(entry.kind==='transformclsn')drawBoxes([...(f.clsn1||[]),...(f.clsn2||[])],'#ffffff',f,{dash:[9,4],fill:false,scale:[v[0],v[1]],angle:v[2]})}}
  function collisionRecordsForRuntime(f,group){if(group==='Size'){const push=activePush();return push&&push.box?[{index:0,rect:[...push.box]}]:[]}if(group==='Dummy')return[];const key=group.toLowerCase(),records=f[key+'Records'];return Array.isArray(records)&&records.length?records.map(record=>({index:record.index,rect:[...record.rect]})):(f[key]||[]).map((rect,index)=>({index,rect:[...rect]}))}
  function transformPolygon(rect,scale,angle,pivot){const scaled=[rect[0]*scale[0],rect[1]*scale[1],rect[2]*scale[0],rect[3]*scale[1]],normalized=[Math.min(scaled[0],scaled[2]),Math.min(scaled[1],scaled[3]),Math.max(scaled[0],scaled[2]),Math.max(scaled[1],scaled[3])],r=angle*Math.PI/180,s=Math.sin(r),c=Math.cos(r);return[[normalized[0],normalized[1]],[normalized[2],normalized[1]],[normalized[2],normalized[3]],[normalized[0],normalized[3]]].map(point=>{const x=point[0]-pivot[0],y=point[1]-pivot[1];return[c*x-s*y+pivot[0],s*x+c*y+pivot[1]]})}
  function drawRuntimePolygon(points,color,dash=[]){const ox=canvas.width/2+panX,oy=canvas.height/2+panY;ctx.save();ctx.translate(ox,oy);ctx.scale(zoom,zoom);ctx.strokeStyle=color;ctx.fillStyle=color+'24';ctx.lineWidth=Math.max(1,1/zoom);ctx.setLineDash(dash.map(value=>value/zoom));ctx.beginPath();points.forEach((point,index)=>index?ctx.lineTo(point[0],point[1]):ctx.moveTo(point[0],point[1]));ctx.closePath();if(document.getElementById('fillBoxes').checked)ctx.fill();ctx.stroke();ctx.restore()}
  function drawRuntimePivot(pivot){const ox=canvas.width/2+panX+pivot[0]*zoom,oy=canvas.height/2+panY+pivot[1]*zoom;ctx.save();ctx.strokeStyle='#ffffff';ctx.fillStyle='#111111';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(ox-7,oy);ctx.lineTo(ox+7,oy);ctx.moveTo(ox,oy-7);ctx.lineTo(ox,oy+7);ctx.stroke();ctx.fillRect(ox-2,oy-2,4,4);ctx.restore()}
  const drawRuntimeLegacy=drawRuntime;drawRuntime=function(f){if(!document.getElementById('showRuntime').checked)return;let entries=(model.runtimeEntries||[]).filter(item=>action&&item.action===action.number&&item.element===frameIndex+1);try{const kind=document.getElementById('runtimeKind').value;if(['overrideclsn','transformclsn'].includes(kind)&&document.getElementById('runtimeGroup')){const draft=runtimePayload();entries=entries.filter(item=>item.kind!==kind).concat(draft)}}catch{}for(const entry of entries){const values=entry.values||[];if(entry.kind==='guarddist')drawBoxes([[-values[1],-values[2],values[0],values[3]]],'#20e0d0',f,{dash:[8,5],fill:false});if(entry.kind==='width'||entry.kind==='height'){const push=activePush();if(push){const box=[...push.box];if(entry.kind==='width'){box[0]-=values[1];box[2]+=values[0]}else{box[1]-=values[0];box[3]+=values[1]}drawBoxes([box],'#ff9f43',f,{dash:[7,4],fill:false})}}if(entry.kind==='depth')drawDepthBand(values,'PLAYER','#ff62d0');if(entry.kind==='attackdepth')drawDepthBand(values,'ATTACK','#ff62d0');if(entry.kind==='overrideclsn')drawBoxes([entry.rect],'#00c2ff',f,{dash:[3,3],fill:false});if(entry.kind==='transformclsn'&&!entry.needsReview){const group=entry.group||'Clsn2',index=Number.isInteger(entry.index)?entry.index:-1,override=entries.find(item=>item.kind==='overrideclsn'&&item.group===group),scale=entry.scale||values.slice(0,2)||[1,1],angle=Number(entry.angle??values[2]??0),pivot=entry.pivot||[0,0],records=collisionRecordsForRuntime(f,group);for(const record of records){if(index>=0&&record.index!==index)continue;let rect=[...record.rect];if(override&&(override.index===-1||override.index===record.index))rect=[...override.rect];drawBoxes([rect],'#9a9a9a',f,{dash:[3,3],fill:false});drawRuntimePolygon(transformPolygon(rect,scale,angle,pivot),'#ffffff',[9,4])}drawRuntimePivot(pivot)}}}
  function drawIndexedSelection(){const panel=document.getElementById('indexedCollisionPanel');if(!panel||!panel.classList.contains('active'))return;const record=selectedIndexedRecord(),f=current();if(record&&f)drawBoxes([record.rect],collisionAppearance().colors.selected,f,{dash:[5,3],fill:false})}
  const drawBase=draw;draw=function(){drawBase();drawIndexedSelection()}
  function drawHandles(f){if(!edit||!edit.selectedSet.size)return;const ox=canvas.width/2+panX,oy=canvas.height/2+panY;ctx.save();ctx.fillStyle=collisionAppearance().colors.selected;ctx.strokeStyle='#111111';for(const index of edit.selectedSet){const raw=edit.boxes[index];if(!raw)continue;const b=normalized(raw),mx=(b[0]+b[2])/2,my=(b[1]+b[3])/2;for(const point of [[b[0],b[1]],[mx,b[1]],[b[2],b[1]],[b[2],my],[b[2],b[3]],[mx,b[3]],[b[0],b[3]],[b[0],my]]){const x=ox+point[0]*zoom,y=oy+point[1]*zoom;ctx.fillRect(x-4,y-4,8,8);ctx.strokeRect(x-4,y-4,8,8)}const cx=ox+mx*zoom,cy=oy+my*zoom;ctx.beginPath();ctx.moveTo(cx-5,cy);ctx.lineTo(cx+5,cy);ctx.moveTo(cx,cy-5);ctx.lineTo(cx,cy+5);ctx.stroke()}ctx.restore()}
  var airScrollbars;function draw(){extraCross?.updateAvailability();airScrollbars ||= (${require('./canvas_scrollbars').createCanvasScrollbars.toString()})(canvas,(horizontal,value)=>{if(horizontal)panX=value;else panY=value;draw()});airScrollbars.reset();ctx.clearRect(0,0,canvas.width,canvas.height);paintAirCanvasBackground();drawGrid();if(!axisFront)drawAxis();const f=current();const elapsed=f?visualClock.elapsed():0;const picture=f?airVisual.sample(action,frameIndex,elapsed):null;if(characterCanvas)lastRenderedAirTiming=f?{action,frameIndex,elapsed}:null;if(f){coverage=canvasAppearance?.pads()?[]:null;drawnBase=null;[...alignmentImages.values()].sort((a,b)=>a.order-b.order).forEach(e=>drawSprite(e,e.frame));[...images.values()].filter(e=>e.onion).sort((a,b)=>Math.abs(b.relative)-Math.abs(a.relative)).forEach(e=>drawSprite(e,e.frame));[...images.values()].filter(e=>!e.onion&&e.order<0).sort((a,b)=>a.order-b.order).forEach(e=>drawSprite(e,picture));const base=images.get(0);if(base)drawSprite(base,picture);[...images.values()].filter(e=>!e.onion&&e.order>=0&&e.slot!==0).sort((a,b)=>a.order-b.order).forEach(e=>drawSprite(e,picture));
    if(drawnBase){
      if(coverage)canvasAppearance.paintPadding(ctx,drawnBase,coverage);
      if(canvasAppearance.bounds())appearanceTools.drawBounds(ctx,drawnBase,canvasAppearance.outline());
    }
    coverage=null;
    if(edit||pendingCollisionPick)drawAuxiliaryCrosses(picture);
    const c1=edit&&edit.kind==='clsn1'?edit.boxes:f.clsn1,c2=edit&&edit.kind==='clsn2'?edit.boxes:f.clsn2,s1=edit&&edit.kind==='clsn1'?(edit.visualScope||edit.scope):f.clsn1Source,s2=edit&&edit.kind==='clsn2'?(edit.visualScope||edit.scope):f.clsn2Source;if(document.getElementById('clsn1').checked)drawBoxes(c1,s1==='default'?'#ffd84a':'#ff3b45',f);if(document.getElementById('clsn2').checked)drawBoxes(c2,s2==='default'?'#b26cff':'#3d8dff',f);drawPushOverlays(f);drawRuntime(f);drawHandles(f);if(pendingCollisionPick)drawBoxes([pendingCollisionPick.box],collisionAppearance().colors.active,f,{fill:false,dash:[4,3]})}if(axisFront)drawAxis();if(!edit&&!pendingCollisionPick)drawAuxiliaryCrosses(picture);if(!studioExport&&!legacyExportPaint)previewGuides?.paint();drawPixelRulers();airScrollbars.update(panX,panY)}
  function renderAirSaveState(state,message=''){const status=document.getElementById('airSaveStatus');status.textContent=message||(!state?.available?(state?.previewLoaded?'Source loaded':'Source unavailable'):state.dirty?'Unsaved document changes':'Saved to disk');status.title=(state?.filename||model.airPath)+' — Save AIR writes the complete open AIR document; viewer-only drafts remain separate.';const reason=airSavePending?'Wait for the current AIR save to finish.':!state?.available?(state?.previewLoaded?'The preview is loaded. No open AIR document is available to save.':'The AIR source is unavailable.'):!state?.dirty?'The AIR source has no unsaved document changes.':'',save=document.getElementById('saveAir');save.disabled=Boolean(reason);save.title=reason||'Save the complete open AIR document to disk; viewer-only drafts are not applied';tickEdit?.syncCollisionActions?.()}
  function refreshActionableDisabledReasons(){const count=selectedActions.size;setDisabledReason('newAction',actionMutationBusy,'Wait for the current animation edit to finish.');setDisabledReason('duplicateAction',actionMutationBusy||!action||count>1,actionMutationBusy?'Wait for the current animation edit to finish.':!action?'Select an AIR animation to duplicate.':'Mark no more than one animation before duplicating.');setDisabledReason('deleteSelectedActions',actionMutationBusy||!count,actionMutationBusy?'Wait for the current animation edit to finish.':'Mark one or more animations to delete.');const override=framePushOverride(),sourceRestriction=sourceFrameRestriction();setDisabledReason('removeFramePush',Boolean(sourceRestriction)||!override,sourceRestriction||'This frame has no push-box override to remove.');setDisabledReason('copyPushController',!override,'This frame has no push-box override to copy as code.');const indexed=indexedRecords();for(const id of ['indexedSlider','indexedEdit','indexedTransform','indexedQueries'])setDisabledReason(id,!indexed.length,'This AIR element has no effective '+indexedGroup+' box.');for(const id of ['indexedPrevious','indexedNext'])setDisabledReason(id,indexed.length<2,indexed.length?'Only one effective '+indexedGroup+' box is available.':'This AIR element has no effective '+indexedGroup+' box.');const kind=document.getElementById('runtimeKind')?.value,entry=kind?runtimeEntry(kind):null;setDisabledReason('removeRuntime',!entry,'No saved '+(kind||'runtime')+' frame plan exists to remove.');setDisabledReason('copyRuntime',!entry||Boolean(entry?.needsReview),entry?.needsReview?'Review and save this legacy plan before copying code.':'No saved '+(kind||'runtime')+' frame plan exists to copy.');updateActionAvailability()}
  const selectActionBeforeAvailability=selectAction;selectAction=(...args)=>{const result=selectActionBeforeAvailability(...args);refreshActionableDisabledReasons();return result};
  const updateActionSelectionBeforeReasons=updateActionSelection;updateActionSelection=()=>{const result=updateActionSelectionBeforeReasons();refreshActionableDisabledReasons();return result};const updatePushInfoBeforeReasons=updatePushInfo;updatePushInfo=()=>{const result=updatePushInfoBeforeReasons();refreshActionableDisabledReasons();return result};const renderIndexedCollisionBeforeReasons=renderIndexedCollision;renderIndexedCollision=()=>{const result=renderIndexedCollisionBeforeReasons();refreshActionableDisabledReasons();return result};const renderRuntimeEditorBeforeReasons=renderRuntimeEditor;renderRuntimeEditor=()=>{const result=renderRuntimeEditorBeforeReasons();refreshActionableDisabledReasons();return result};
  function stepAction(direction){if(actionMutationBusy){document.getElementById('actionSelectionStatus').textContent='Wait for the current animation edit to finish before changing animations.';return}if(!action||!navigationAllowed()){document.getElementById('actionSelectionStatus').textContent='Finish or revert the current frame, box, or runtime draft before changing animations.';return}const list=visibleActions(),at=list.findIndex(item=>item.number===action.number);if(at<0||!list.length){document.getElementById('actionSelectionStatus').textContent=list.length?'Clear the filter or select a visible animation before using Previous or Next.':'Clear or change the action filter; no animations are visible.';refreshActionListAvailability();return}playing=false;document.getElementById('play').textContent='Play';selectAction(list[(at+direction+list.length)%list.length].number);focusActionButton(action.number)}
  renderAirSaveState(model.sourceState);
  window.addEventListener('message',event=>{const message=event.data;if(message.type==='sourceSaveStatus'){airSavePending=false;model.sourceState=message.state;renderAirSaveState(message.state,message.message||'')}if(message.type==='model'&&message.model?.sourceState)renderAirSaveState(message.model.sourceState)});
  function requestAirFileAction(type){
    const ordinary=Boolean(document.querySelector('[data-air-header-entities]'));
    if(ordinary&&(frameFormsDirty()||edit?.dirty||editRequests.busy()||runtimeDrafts.busy()||actionMutationBusy||airSavePending)){
      renderAirSaveState(model.sourceState,'Finish or revert the current AIR draft, or wait for the current edit or save.');
      return;
    }
    if(type==='saveAir'){
      airSavePending=true;
      renderAirSaveState(model.sourceState,'Saving complete AIR document…');
    }
    vscode.postMessage(ordinary?{type,context:model.sourceReturnContext}:{type});
  }
  document.getElementById('saveAirAs').onclick=()=>requestAirFileAction('saveAirAs');
  window.addEventListener('message',event=>{const message=event.data;if(message.type==='ikemenFileSave')document.getElementById('saveAir').click();if(message.type==='ikemenFileSaveAs')document.getElementById('saveAirAs').click()});
  function clearPreviewPlan() {
    activePreview = null;
    visualClock.clearPreview();
  }
  function presentPlaybackPosition(position) {
    if (position && frameIndex !== position.index) {
      frameIndex = position.index;
      renderStrip();
      requestFrame();
    }
  }
  function startPlayback() {
    activePreview = tickEdit?.previewRequest() || null;
    const position = activePreview && visualClock.playPreview(action, frameIndex, activePreview.plan);
    playing = true;
    document.getElementById('play').textContent = 'Pause';
    presentPlaybackPosition(position);
    schedule();
    tickEdit?.sync();
    draw();
  }
  function pausePlayback() {
    playing = false;
    document.getElementById('play').textContent = 'Play';
    schedule();
    tickEdit?.renderPlaybackPosition();
  }
  function settlePlayback(keepRunning = true) {
    if (!playing || !action || activePreview && !tickEdit?.previewRequestCurrent(activePreview)) return null;
    const position = visualClock.settle(keepRunning);
    presentPlaybackPosition(position);
    return position;
  }
  function schedule(){
    clearTimeout(timer);
    timer = null;
    if (playing && activePreview && !tickEdit?.previewRequestCurrent(activePreview)) {
      clearPreviewPlan();
      playing = false;
      if (!tickEdit?.stopPlayback('The AIR source, owner, or Action changed. Select a finite tick to edit.')) pausePlayback();
      return;
    }
    visualClock.sync(action, frameIndex, playing);
    const position = settlePlayback();
    if (position?.ended) {
      pausePlayback();
      tickEdit?.previewFinished();
      tickEdit?.sync();
      draw();
      return;
    }
    if (!position) return;
    const remainingTicks = position.remaining ?? position.duration - visualClock.elapsed();
    if (!Number.isFinite(remainingTicks)) return;
    const remaining = remainingTicks * 1000 / (60 * visualClock.rate());
    const delay = Math.max(1, Math.min(2147483647, remaining));
    const scheduledAction = action, scheduledPreview = activePreview;
    const scheduledTimer = setTimeout(() => {
      if (timer === scheduledTimer && playing && action === scheduledAction && activePreview === scheduledPreview) schedule();
    }, delay);
    timer = scheduledTimer;
  }
  const previewRate = document.getElementById('airPreviewRate');
  if (previewRate) previewRate.onchange = () => {
    const requested = Number(previewRate.value);
    if (requested === visualClock.rate()) return;
    if (!visualClock.setRate(requested)) {
      previewRate.value = String(visualClock.rate());
      return;
    }
    if (playing) schedule();
  };
  function animateInterpolation(){if(playing){draw();tickEdit?.renderPlaybackPosition()}requestAnimationFrame(animateInterpolation)}requestAnimationFrame(animateInterpolation);
  function paintAirCanvasBackground() {
    if (proofBackground.value === 'configured') {
      paintConfiguredBackground();
      return;
    }
    if (studioOn()) { appearanceTools.paintStudioBackdrop(ctx, canvas.height / 2 + panY); return; }
    if (usesAirCanvasStyle() || proofBackground.value === 'checker') {
      appearanceTools.paintPreset(ctx,usesAirCanvasStyle()?'ff-blue':'checker');
      return;
    }
    ctx.fillStyle = proofColor();
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  function proofColor(){const mode=document.getElementById('proofBackground').value;return({dark:'#132033',black:'#000000',white:'#ffffff',gray:'#777777',blue:'#365f91',custom:document.getElementById('proofColor').value})[mode]||'#132033'}function applyProofBackground(save=true){stage.style.background=proofColor();draw();document.getElementById('proofColor').style.display=document.getElementById('proofBackground').value==='custom'?'block':'none';if(save)saveAirView({actionSort:actionSort.value})}function exportPreview(){
    const out = document.createElement('canvas');
    out.width = canvas.width;
    out.height = canvas.height;
    const exportContext = out.getContext('2d');
    exportContext.fillStyle = proofColor();
    exportContext.fillRect(0, 0, out.width, out.height);
    if (proofBackground.value === viewerDefaultProof && usesAirCanvasStyle() && out.width && out.height) {
      // Use the same live compositor for the legacy export and restore the view before returning.
      const displayed = document.createElement('canvas');
      displayed.width = out.width;
      displayed.height = out.height;
      displayed.getContext('2d').drawImage(canvas, 0, 0);
      legacyExportPaint = true;
      try {
        draw();
        exportContext.drawImage(canvas, 0, 0);
      } finally {
        legacyExportPaint = false;
        ctx.drawImage(displayed, 0, 0);
      }
    } else if (studioOn() || !rulersVisible || previewGuides?.visible() || secondaryCrossShown() || extraCross?.visible()) {
      // Export with the original ruler-inclusive preview, then repaint the view.
      studioExport = true;
      try { draw(); exportContext.drawImage(canvas, 0, 0); } finally { studioExport = false; draw(); }
    } else {
      exportContext.drawImage(canvas, 0, 0);
    }
    vscode.postMessage({ type: 'exportPreview', dataUri: out.toDataURL('image/png'), action: action && action.number, element: frameIndex + 1 });
  }function setZoom(value){zoom=Math.max(.25,Math.min(8,Number(value)||1));document.getElementById('zoom').value=Math.round(zoom*100);draw()}function center(){panX=0;panY=0;draw()}function fit(){const base=images.get(0),f=current();if(!f)return;const points=globalThis.ikemenPreviewLayers?.fitPoints()??(base?airVisual.corners({...base.sprite,width:base.image.width,height:base.image.height},f):[]);if(!points.length)return;const left=Math.min(...points.map(p=>p[0])),right=Math.max(...points.map(p=>p[0])),top=Math.min(...points.map(p=>p[1])),bottom=Math.max(...points.map(p=>p[1]));setZoom(Math.min(canvas.width*.8/Math.max(1,right-left),canvas.height*.8/Math.max(1,bottom-top),4));panX=-(left+right)*zoom/2;panY=-(top+bottom)*zoom/2;draw()}
  function applyModel(next){tickEdit?.stopPlayback();if(model.airPath!==next.airPath||model.sffPath!==next.sffPath||model.sessionActiveOwnerDef!==next.sessionActiveOwnerDef){previewGuides?.resetBinding();extraCross?.resetBinding()}if(!(${require('./air_preview_palette').sameAirPreviewContext.toString()})(model,next)){manualPaletteIndex=null;manualPaletteFrame='';followSpritePalette=true;}document.getElementById('followSpritePalette').checked=followSpritePalette;const selection=airSelectionReady?{action:action?.number,frame:frameIndex}:initialAirSelection(next);const previewBinding=!playing&&tickEdit?.previewBinding(),previewOffset=visualClock.elapsed();model=next;syncPushOverlays();document.getElementById('title').textContent=model.title;const assigned=model.palettePreview.assignedDefault;document.getElementById('sync').textContent='Live AIR preview · '+model.actions.length+' actions · '+model.missingSpriteFrames+' missing sprite frame(s) · DEF default '+assigned.group+','+assigned.number;const pal=document.getElementById('palette');pal.textContent='';const own=document.createElement('option');own.value='sprite';own.textContent='Sprite palettes (default)';pal.append(own);for(const p of model.palettes){const o=document.createElement('option');o.value=p.index;o.textContent='Palette '+p.group+','+p.number;pal.append(o)}pal.value='sprite';thumbs.clear();thumbs.generation=(thumbs.generation||0)+1;actionThumbs.clear();imageCache.clear();frameIndex=selection.frame;selectAction(selection.action,true,selection.rightBrowserSelectionOrigin,selection.syncCompanion===true);if(previewBinding&&previewBinding===tickEdit?.previewBinding()&&visualClock.seek(action,frameIndex,previewOffset))draw();airSelectionReady=true;saveAirView()}
  function currentPushEditMessage(){return edit?.kind==='size'&&edit.pushTarget?{type:'updatePushbox',...edit.pushTarget,scope:edit.scope,pushType:edit.pushType,rect:edit.boxes[0]}:null}
  window.addEventListener('message',e=>{if(e.data?.type==='error')document.getElementById('error').textContent=e.data.message||'The AIR operation failed.'});
  window.addEventListener('message',e=>{if(e.data?.type==='error'&&e.data.operation==='updateFrameDirectives'){frameFieldsTouched=true;document.getElementById('timelineStatus').textContent='AIR directive edit failed: '+e.data.message;}});
  function applyViewerModel(message) {
    const apply = () => {
      collisionViewerEditEpoch++;
      collisionEditPreparePending = null;
      clearCollisionEditReview(false);
      renderCollisionOwnership();
      applyModel(message.model);
    };
    if (tickEdit) tickEdit.applyHistoryModel(message.history, message.model, apply);
    else apply();
  }
  window.addEventListener('message',e=>{const m=e.data;if(m.type==='viewerLayoutState'&&m.surface==='air'){requestAnimationFrame(()=>{size();draw()});return}if(m.type==='frameEditApplied'){tickEdit?.cancelHistoryTick();clearTimeout(frameAutoTimer);frameAutoTimer=null;frameFieldsTouched=false;if(action&&action.number===Number(m.action)){frameIndex=Math.min(Number(m.frameIndex)||0,Math.max(0,action.frames.length-1));renderStrip();requestFrame()}const status=m.status||'AIR frame updated.';document.getElementById('frameEditStatus').textContent=status;document.getElementById('timelineStatus').textContent=status;return}if(m.type==='model'){applyViewerModel(m);return}if(m.type==='collisionEditPrepared'){const pending=collisionEditPreparePending;if(!pending||Number(m.request)!==pending.request||Number(m.viewerEditEpoch)!==pending.viewerEditEpoch||pending.viewerEditEpoch!==collisionViewerEditEpoch||pending.action!==action?.number||pending.elementIndex!==frameIndex)return;collisionEditPreparePending=null;settleCanvasCollisionSelection(pending,m);document.getElementById('beginBoxEdit').disabled=false;document.getElementById('addBox').disabled=false;if(!m.available){if(collisionContextPending?.prepare===pending)collisionContextPending=null;renderCollisionOwnership();document.getElementById('editStatus').textContent=m.reason||'The authoritative collision edit seed is unavailable.';renderBoxEditor();return}applyCollisionEditSeed(m,pending);return}if(m.type==='collisionEditReview'){acceptCollisionEditReview(m);return}if(m.type==='collisionEditApplied'){if(Number(m.request)!==collisionEditReviewRequest)return;tickEdit?.cancelHistoryTick();clearCollisionEditReview(false);document.getElementById('editStatus').textContent=m.message||'The reviewed AIR collision edit finished.';if(m.status==='applied'){edit=null;editDrag=null;renderCollisionOwnership();canvas.classList.remove('editing');renderBoxEditor();draw()}return}if(m.type==='collisionEditUnavailable'){const reason=m.message||'The AIR collision source is unavailable.';reportCanvasCollisionUnavailable(reason);tickEdit?.cancelHistoryTick();collisionViewerEditEpoch++;collisionEditPreparePending=null;clearCollisionEditReview(false);renderCollisionOwnership();document.getElementById('editStatus').textContent=reason;renderCanvasCollisionControls();return}if(m.type==='palettePreviewChanged'){model.palettePreview=m.preferences;manualPaletteIndex=null;thumbs.clear();thumbs.generation=(thumbs.generation||0)+1;actionThumbs.clear();imageCache.clear();renderActions();renderStrip();requestFrame();return}if(m.type==='editCancelled'){editRequests.cancel(m.editRequestId);renderBoxEditor();return}if(m.type==='pushApplied'){const unchanged=editRequests.finish(m.editRequestId,edit,currentPushEditMessage());if(unchanged===null)return;if(!unchanged||editDrag){renderBoxEditor();document.getElementById('editStatus').textContent='The submitted Size edit was applied. Newer changes remain unapplied.';return}edit=null;editDrag=null;canvas.classList.remove('editing');renderBoxEditor();document.getElementById('editStatus').textContent=m.code?'Saved the unplaced Size draft.':'Updated character constants. Use VS Code Undo to revert.';draw();return}if(m.type==='error'){if(m.actionRequestId!==undefined&&Number(m.actionRequestId)===actionMutationSerial){actionMutationBusy=false;updateActionSelection()}if(editRequests.cancel(m.editRequestId))renderBoxEditor();if(m.operation==='updateFrame'||m.operation==='insertFrame'||m.operation==='deleteFrame'){clearTimeout(frameAutoTimer);frameAutoTimer=null;frameFieldsTouched=true;const status='AIR frame edit failed: '+m.message+' Correct the value or use Revert.';document.getElementById('frameEditStatus').textContent=status;document.getElementById('timelineStatus').textContent=status;return}document.getElementById('error').textContent=m.message;return}if(m.type==='thumbnails'){if(m.paletteGeneration!==(thumbs.generation||0)||m.actionNumber!==action?.number)return;for(const item of m.items||[])thumbs.set(item.frame,item.dataUri);renderStripImages();return}if(m.type==='images')acceptFrameImages(m)});
  function acceptFrameImages(m){const paletteGeneration=thumbs.generation||0;if(m.requestId!==requestId||paletteGeneration!==(thumbs.generation||0))return;const nextImages=new Map();let pending=m.items.length;const publish=()=>{if(m.requestId!==requestId||paletteGeneration!==(thumbs.generation||0))return;images=nextImages;requestAnimationFrame(()=>{if(m.requestId===requestId&&paletteGeneration===(thumbs.generation||0))draw()})};if(!pending){publish();return}const ready=(item,img)=>{if(m.requestId!==requestId||paletteGeneration!==(thumbs.generation||0))return;if(img)nextImages.set(item.slot,{...item,image:img});if(!--pending)publish()};for(const item of m.items){if(imageCache.has(item.cacheKey)){ready(item,imageCache.get(item.cacheKey));continue}const img=new Image();img.onload=async()=>{try{await img.decode();if(m.requestId!==requestId||paletteGeneration!==(thumbs.generation||0))return;imageCache.set(item.cacheKey,img);ready(item,img)}catch{ready(item,null)}};img.onerror=()=>ready(item,null);img.src=item.dataUri}}
  function renderStripImages(){for(const holder of document.querySelectorAll('.frame-thumbnail')){const i=Number(holder.dataset.frame),f=action?.frames[i];if(f)updateFrameThumbnail(holder,f,i)}}
  document.getElementById('airText').textContent='View Current Action Text';document.getElementById('airSource').textContent='Open AIR Source Tab';document.getElementById('airTextEdit').textContent='Open AIR Source Tab';const previousIssue=document.createElement('button'),nextIssue=document.createElement('button');previousIssue.id='previousAirIssue';previousIssue.textContent='Previous Issue';previousIssue.title='Go to the previous confirmed AIR frame issue';nextIssue.id='nextAirIssue';nextIssue.textContent='Next Issue';nextIssue.title='Go to the next confirmed AIR frame issue';document.getElementById('airText').before(previousIssue,nextIssue);previousIssue.onclick=()=>navigateIssue(-1);nextIssue.onclick=()=>navigateIssue(1);
  function revertFrameFields(statusId) {
    clearTimeout(frameAutoTimer);
    frameAutoTimer = null;
    populateFrameFields(current());
    document.getElementById(statusId).textContent = 'Frame fields restored from the AIR source.';
  }
  document.getElementById('applyFrame').onclick=()=>{if(!action||!allowFrameMutation())return;document.getElementById('frameEditStatus').textContent='Applying frame edit…';vscode.postMessage({type:'updateFrame',action:action.number,frameIndex,...frameFormValues()})};document.getElementById('revertFrame').onclick=()=>revertFrameFields('frameEditStatus');document.getElementById('addFrame').onclick=()=>{if(action&&allowFrameMutation())vscode.postMessage({type:'insertFrame',action:action.number,frameIndex,copy:false})};document.getElementById('duplicateFrame').onclick=()=>{if(action&&allowFrameMutation())vscode.postMessage({type:'insertFrame',action:action.number,frameIndex,copy:true})};document.getElementById('deleteFrame').onclick=()=>{if(action&&action.frames.length>1&&allowFrameMutation())vscode.postMessage({type:'deleteFrame',action:action.number,frameIndex})};
  document.getElementById('timelineApply').onclick=()=>{if(!action||!allowFrameMutation())return;document.getElementById('timelineStatus').textContent='Applying frame edit…';vscode.postMessage({type:'updateFrame',action:action.number,frameIndex,...timelineFormValues()})};document.getElementById('timelineRevert').onclick=()=>revertFrameFields('timelineStatus');document.getElementById('timelineAdd').onclick=()=>{if(action&&allowFrameMutation())vscode.postMessage({type:'insertFrame',action:action.number,frameIndex,copy:false})};document.getElementById('timelineDuplicate').onclick=()=>{if(action&&allowFrameMutation())vscode.postMessage({type:'insertFrame',action:action.number,frameIndex,copy:true})};document.getElementById('timelineDelete').onclick=()=>{if(action&&action.frames.length>1&&allowFrameMutation())vscode.postMessage({type:'deleteFrame',action:action.number,frameIndex})};document.getElementById('timelineOpenSource').onclick=()=>{const f=current();if(f)vscode.postMessage({type:'reveal',line:f.line})};
  document.getElementById('batchFrameProperties').onclick=()=>{if(action&&selectedFrames.size&&allowFrameMutation('marked'))vscode.postMessage({type:'batchFrameProperties',frameIndex,batchTokens:[...selectedFrames].map(index=>action.frames[index]?.batchToken).filter(Boolean)})};
  function beginFrameMove(direction){const reason=frameMoveReason(direction);if(reason){document.getElementById('timelineStatus').textContent=reason;document.getElementById('frameEditStatus').textContent=reason;return false}return beginActionMutation({type:'moveFrame',action:action.number,frameIndex,direction,wasMarked:selectedFrames.has(frameIndex)})}for(const [id,direction] of [['moveFrameEarlier','earlier'],['timelineMoveEarlier','earlier'],['moveFrameLater','later'],['timelineMoveLater','later']])document.getElementById(id).onclick=()=>beginFrameMove(direction);
  document.getElementById('saveAir').onclick=()=>requestAirFileAction('saveAir');document.getElementById('previousAction').onclick=()=>stepAction(-1);document.getElementById('nextAction').onclick=()=>stepAction(1);
  const invalidFrameNumberStatus='Finish typing a valid number; nothing has been written yet.';
  function validFrameForm(values){return['group','index','x','y','time'].every(key=>/^-?\\d+$/.test(String(values[key]).trim()))&&['scaleX','scaleY','angle'].every(key=>String(values[key]).trim()!==''&&Number.isFinite(Number(values[key])))}function queueFrameAutoApply(source){
    if(!allowFrameMutation())return;
    clearTimeout(frameAutoTimer);
    frameAutoTimer=null;
    frameFieldsTouched=true;
    const timeline=source==='timeline',values=timeline?timelineFormValues():frameFormValues();
    const status=document.getElementById(timeline?'timelineStatus':'frameEditStatus'),targetAction=action?.number,targetFrame=frameIndex;
    const visibleStatus=!timeline&&document.body.dataset.airInspectorLocal!=='true'?document.getElementById('timelineStatus'):null;
    if(timeline&&timelineBlendCode(false)===null){
      status.textContent='Enter both alpha values as whole numbers from 0 to 256.';
      updateFrameMoveControls();
      return;
    }
    if(!validFrameForm(values)){
      status.textContent=invalidFrameNumberStatus;
      // Inspector edits use the rail input. Its status is hidden in the character Viewer.
      if(visibleStatus)visibleStatus.textContent=invalidFrameNumberStatus;
      updateFrameMoveControls();
      return;
    }
    status.textContent='Editing… AIR will update automatically.';
    if(visibleStatus?.textContent===invalidFrameNumberStatus)visibleStatus.textContent=status.textContent;
    frameAutoTimer=setTimeout(()=>{
      frameAutoTimer=null;
      if(!Number.isInteger(targetAction)||!allowFrameMutation())return;
      frameFieldsTouched=false;
      status.textContent='AIR update submitted. Saving status is reported separately.';
      document.getElementById('airSaveStatus').textContent='Applying frame edit…';
      updateFrameMoveControls();
      vscode.postMessage({type:'updateFrame',action:targetAction,frameIndex:targetFrame,...values});
    },240);
    updateFrameMoveControls();
  }
  const pairs=[['Group','Group'],['IndexValue','Index'],['X','X'],['Y','Y'],['Time','Time'],['Flags','Flags'],['Blend','Blend'],['ScaleX','ScaleX'],['ScaleY','ScaleY'],['Angle','Angle']];for(const [rightName,timelineName] of pairs){const right=document.getElementById('frame'+rightName),timeline=document.getElementById('timeline'+timelineName);right.addEventListener('input',()=>{timeline.value=right.value;queueFrameAutoApply('right')});timeline.addEventListener('input',()=>{right.value=timeline.value;queueFrameAutoApply('timeline')})}document.getElementById('applyFrame').hidden=true;document.getElementById('timelineApply').hidden=true;
  function commitTimelineBlend(event){
    if(!allowFrameMutation())return;
    const code=timelineBlendCode(event.type==='change');
    if(code===null){queueFrameAutoApply('timeline');return;}
    document.getElementById('timelineBlend').value=code;
    document.getElementById('frameBlend').value=code;
    syncTimelineBlend(code);
    queueFrameAutoApply('timeline');
  }
  document.getElementById('timelineTransparency').addEventListener('change',commitTimelineBlend);
  for(const id of ['timelineBlendSource','timelineBlendDest'])document.getElementById(id).addEventListener('input',commitTimelineBlend);
  document.getElementById('frameBlend').addEventListener('input',e=>syncTimelineBlend(e.target.value));function submitTimelineDirectives(){if(!action||!allowFrameMutation())return;frameFieldsTouched=true;document.getElementById('timelineStatus').textContent='Applying loop and interpolation directives…';vscode.postMessage({type:'updateFrameDirectives',action:action.number,frameIndex,loopStart:document.getElementById('timelineLoopStart').checked,interpolate:['blend','offset','scale','angle'].filter(kind=>document.getElementById('timelineInterpolate'+kind[0].toUpperCase()+kind.slice(1)).checked)})}for(const id of ['timelineLoopStart','timelineInterpolateBlend','timelineInterpolateOffset','timelineInterpolateScale','timelineInterpolateAngle'])document.getElementById(id).addEventListener('change',submitTimelineDirectives);
  document.getElementById('search').oninput=renderActions;document.getElementById('play').onclick=()=>{if(tickEdit?.active())return tickEdit.togglePlayback();if(edit&&edit.dirty)return navigationAllowed();if(playing){settlePlayback(false);pausePlayback();tickEdit?.sync()}else startPlayback()};document.getElementById('prev').onclick=()=>{if(action)selectFrame((frameIndex-1+action.frames.length)%action.frames.length)};document.getElementById('next').onclick=()=>{if(action)selectFrame((frameIndex+1)%action.frames.length)};document.getElementById('fit').onclick=fit;document.getElementById('actual').onclick=()=>setZoom(1);document.getElementById('zoom').oninput=e=>setZoom(Number(e.target.value)/100);document.getElementById('axis').onclick=e=>{e.currentTarget.classList.toggle('active');draw()};document.getElementById('axisLayer').onclick=e=>{axisFront=!axisFront;e.currentTarget.textContent=axisFront?'Axis: Front':'Axis: Behind';draw()};document.getElementById('grid').onclick=e=>{e.currentTarget.classList.toggle('active');draw()};document.getElementById('followSpritePalette').checked=followSpritePalette;document.getElementById('followSpritePalette').onchange=e=>{const f=current(),displayed=paletteValue(f?.group),pin=Number.isInteger(displayed)?displayed:Number.isInteger(f?.spritePaletteIndex)?f.spritePaletteIndex:null;followSpritePalette=e.target.checked;manualPaletteIndex=followSpritePalette?null:pin;manualPaletteFrame='';saveAirView();thumbs.clear();thumbs.generation=(thumbs.generation||0)+1;actionThumbs.clear();imageCache.clear();renderActions();renderStrip();requestFrame()};document.getElementById('palette').onchange=e=>{manualPaletteIndex=e.target.value==='sprite'?-1:Number(e.target.value);manualPaletteFrame=action?String(action.number)+':'+frameIndex+':'+String(current()?.group)+','+String(current()?.index):'';saveAirView();thumbs.clear();thumbs.generation=(thumbs.generation||0)+1;actionThumbs.clear();imageCache.clear();renderActions();renderStrip();requestFrame()};document.getElementById('saveAirPalette').onclick=()=>vscode.postMessage({type:'setPreviewPalette',scope:'screen',paletteIndex:document.getElementById('palette').value==='sprite'?null:Number(document.getElementById('palette').value)});document.getElementById('saveAirGroupPalette').onclick=()=>{const f=current();if(f)vscode.postMessage({type:'setPreviewPalette',scope:'group',group:f.group,paletteIndex:document.getElementById('palette').value==='sprite'?null:Number(document.getElementById('palette').value)})};document.getElementById('clearAirGroupPalette').onclick=()=>{const f=current();if(f)vscode.postMessage({type:'clearGroupPreviewPalette',group:f.group})};document.getElementById('palFx').onclick=()=>vscode.postMessage({type:'command',command:'zss.openPalFxEditor'});document.getElementById('airText').onclick=()=>document.getElementById('airTextDialog').show();document.getElementById('airTextClose').onclick=()=>document.getElementById('airTextDialog').close();document.getElementById('airTextEdit').onclick=document.getElementById('airSource').onclick=()=>{if(action)vscode.postMessage({type:'reveal',line:action.line})};document.getElementById('openSff').onclick=()=>{const frame=current();if(frame)vscode.postMessage({type:'openSff',navigationSelection:{group:action.number,frameIndex},group:frame.group,number:frame.index,line:frame.line});else if(canOpenBoundSffWithoutFrame())vscode.postMessage(action?{type:'openSff',navigationSelection:{group:action.number}}:{type:'openSff'})};document.getElementById('goCode').onclick=()=>{const f=current();if(f)vscode.postMessage({type:'reveal',line:f.line})};document.getElementById('goClsn1').onclick=()=>{const f=current();if(f&&f.clsn1Line)vscode.postMessage({type:'reveal',line:f.clsn1Line})};document.getElementById('goClsn2').onclick=()=>{const f=current();if(f&&f.clsn2Line)vscode.postMessage({type:'reveal',line:f.clsn2Line})};document.getElementById('batchClsn2').onclick=()=>{if(!allowStandaloneCollisionTools()||actionMutationBusy||!action||!navigationAllowed())return;vscode.postMessage({type:'batchClsn2',action:action.number,frameIndex,pendingGuardPassed:true,sourceSnapshot:{action:action.number,frameIndex,actionText:action.sourceText}})};document.getElementById('assignRegion').onclick=()=>vscode.postMessage({type:'command',command:'air.assignClsn2HitReactionRegion'});document.getElementById('center').onclick=center;document.getElementById('panLeft').onclick=()=>{panX-=32;draw()};document.getElementById('panRight').onclick=()=>{panX+=32;draw()};document.getElementById('panUp').onclick=()=>{panY-=32;draw()};document.getElementById('panDown').onclick=()=>{panY+=32;draw()};for(const id of ['clsn1','clsn2','fillBoxes'])document.getElementById(id).onchange=draw;for(const tab of document.querySelectorAll('.tab[data-panel]'))tab.onclick=()=>switchRightPanel(tab.dataset.panel);
  const indexedGroupControl=document.getElementById('indexedGroup');if(indexedGroupControl){indexedGroupControl.value=indexedGroup;indexedGroupControl.onchange=()=>{clearCollisionEditReview();indexedGroup=indexedGroupControl.value;indexedPosition=0;renderIndexedCollision();draw()};const moveIndexed=delta=>{const records=indexedRecords();if(!records.length)return;clearCollisionEditReview();indexedPosition=(indexedPosition+delta+records.length)%records.length;renderIndexedCollision();draw()};document.getElementById('indexedPrevious').onclick=()=>moveIndexed(-1);document.getElementById('indexedNext').onclick=()=>moveIndexed(1);document.getElementById('indexedSlider').oninput=e=>{clearCollisionEditReview();indexedPosition=Number(e.target.value)||0;renderIndexedCollision();draw()};document.getElementById('indexedEdit').onclick=()=>{const record=selectedIndexedRecord();if(!record||!current())return;const kind=indexedGroup.toLowerCase();switchRightPanel('collisionPanel');requestCollisionEditSeed(kind,record.index,'indexed-edit')};document.getElementById('indexedTransform').onclick=()=>{const record=selectedIndexedRecord();if(!record)return;switchRightPanel('runtimePanel');document.getElementById('runtimeKind').value='transformclsn';renderRuntimeEditor();document.getElementById('runtimeGroup').value=indexedGroup;document.getElementById('runtimeIndex').value=String(record.index);document.getElementById('showRuntime').checked=true;draw()};document.getElementById('indexedQueries').onclick=()=>{const record=selectedIndexedRecord();if(!record)return;vscode.postMessage({type:'openCollisionBrowser',action:action?.number,elementIndex:frameIndex,collisionGroup:indexedGroup.toLowerCase(),collisionSlot:record.index,collisionMode:'properties'})}}
  function exactCollisionDraft(operationOverride){if(!edit||!action||edit.kind==='size')return null;const kind=operationOverride||edit.operation?.kind||(edit.adding?'add':'edit');const groupOperation=kind==='clear'||['return-to-default','make-local'].includes(kind)&&tickEdit?.active();if(!groupOperation&&(!Number.isInteger(edit.selected)||edit.selected<0))return null;const record=edit.records?.[edit.selected],slot=groupOperation?0:Number.isSafeInteger(record?.index)?record.index:edit.selected,operation=kind==='add'||kind==='edit'?{kind,rect:normalized(edit.boxes[edit.selected]).map(value=>Math.round(value))}:{kind};return{type:'reviewCollisionEdit',request:++collisionEditReviewRequest,action:action.number,actionOccurrence:0,elementIndex:frameIndex,groupKey:edit.kind,slot,operation}}
  function requestCollisionReview(operationOverride,confirmationOrigin){
    if(staleCanvasCollisionDraft())return;
    const message=exactCollisionDraft(operationOverride);if(!message)return;
    if(tickEdit?.active()){tickEdit.reviewCollision(message,edit.prepareSeed);return;}
    clearCollisionEditReview();
    pendingCollisionReview={request:message.request,draft:edit,epoch:collisionViewerEditEpoch,confirmationOrigin};
    document.getElementById('editStatus').textContent='Rebuilding exact AIR ownership and source evidence…';
    vscode.postMessage(message);
  }
  function acceptCollisionEditReview(message){
    const pending=pendingCollisionReview;
    if(!pending||Number(message.request)!==pending.request)return;
    pendingCollisionReview=null;
    if(pending.draft!==edit||pending.epoch!==collisionViewerEditEpoch||tickEdit?.active()||staleCanvasCollisionDraft())return;
    collisionEditReview=message;renderCollisionEditReview();
    if(message.available&&pending.confirmationOrigin)document.getElementById('applyReviewedCollisionEdit').click();
  }
  document.getElementById('beginBoxEdit').onclick=()=>{if(tickEdit?.playingPreview())return beginEdit();playing=false;document.getElementById('play').textContent='Play';beginEdit()};document.getElementById('boxSelect').onchange=e=>selectBox(e.target.value);for(const [index,id] of ['boxX1','boxY1','boxX2','boxY2'].entries())document.getElementById(id).oninput=e=>{if(!edit||edit.selected<0||pendingTickCollisionGroupDraft())return;edit.boxes[edit.selected][index]=Number(e.target.value)||0;edit.boxes[edit.selected]=normalized(edit.boxes[edit.selected]);markEdited()};
  document.getElementById('addBox').onclick=()=>{const target=edit?.kind||document.getElementById('editKind').value;if(tickEdit?.active()&&(!tickEdit.allowCollision(target,'add')||edit?.dirty))return;if(!edit){const kind=document.getElementById('editKind').value;if(kind==='size'){beginEdit();if(edit){edit.drawNew=true;renderBoxEditor()}}else requestCollisionEditSeed(kind,'append-next','add');return}if(edit.kind==='size'){edit.drawNew=true;renderBoxEditor();return}clearCollisionEditReview();if(edit.adding&&Number.isInteger(edit.selected))return;edit.pendingAddSlot=edit.records?.length??edit.boxes.length;edit.drawNew=true;renderBoxEditor();draw()};
  document.getElementById('deleteBox').onclick=()=>{if(!edit||edit.kind==='size'||!Number.isInteger(edit.selected)||edit.selected<0)return;if(tickEdit?.active()&&(!tickEdit.allowCollision(edit.kind,'delete')||edit.dirty||!edit.records?.[edit.selected]?.filled))return;clearCollisionEditReview();edit.adding=false;edit.operation={kind:'delete'};markCollisionDraftDirty();if(edit.ownership==='inherited-default')edit.visualScope='element';renderBoxEditor();draw()};

  function requestSelectedCollisionDelete(){
    const ready=edit&&!edit.dirty;
    document.getElementById('deleteBox').click();
    if(!tickEdit?.active()||(ready&&edit?.operation?.kind==='delete'))document.getElementById('applyBoxEdit').click();
  }
  function applySelectedBoxEdit(confirmationOrigin){
    if(!edit?.dirty||document.getElementById('applyBoxEdit').disabled)return;
    if(edit.kind!=='size'){
      requestCollisionReview(undefined,confirmationOrigin);
      return;
    }
    if(sourceFrameRestriction())return;
    const message=currentPushEditMessage();if(!message)return;
    const id=editRequests.begin(edit,message);if(id===null)return;
    renderBoxEditor();
    vscode.postMessage({...message,editRequestId:id});
  }
  document.getElementById('applyBoxEdit').onclick=()=>applySelectedBoxEdit();
  document.getElementById('applyReviewedCollisionEdit').onclick=()=>{const token=collisionEditReview?.review?.token;if(typeof token!=='string')return;const request=collisionEditReview.request;clearCollisionEditReview(false);document.getElementById('editStatus').textContent='Revalidating the exact reviewed AIR edit… Confirm the VS Code review dialog when it appears.';vscode.postMessage({type:'applyReviewedCollisionEdit',request,token})};
  document.getElementById('returnCollisionDefaults').onclick=()=>{if(!edit||edit.kind==='size')return;if(tickEdit?.active()){if(edit.dirty||!tickEdit.currentCollisionOwnershipSeed(edit.prepareSeed,'return-to-default'))return;requestCollisionEditSeed(edit.kind,0,'return-to-default');return}const record=edit.records?.[edit.selected],slot=Number.isSafeInteger(record?.index)?record.index:0;requestCollisionEditSeed(edit.kind,slot,'return-to-default')};document.getElementById('cancelCollisionReview').onclick=()=>{clearCollisionEditReview();document.getElementById('editStatus').textContent='Review cancelled. The local draft remains available.'};document.getElementById('revertBoxEdit').onclick=()=>{collisionViewerEditEpoch++;collisionEditPreparePending=null;clearCollisionEditReview();edit=null;editDrag=null;renderCollisionOwnership();canvas.classList.remove('editing');renderBoxEditor();draw()};
  document.getElementById('editBaselinePush').onclick=()=>makeEdit('size','baseline',0);document.getElementById('editFramePush').onclick=()=>makeEdit('size','frame',0);pushOverlayControls.draft.onchange=()=>changePushOverlay('draft');pushOverlayControls.authored.onchange=()=>changePushOverlay('authored');document.getElementById('openPushBoxesBrowser').onclick=document.getElementById('openPushCatalogQuick').onclick=()=>{if(navigationAllowed())vscode.postMessage({type:'openPushBoxesBrowser',action:action?.number,elementIndex:frameIndex})};document.getElementById('removeFramePush').onclick=()=>{if(sourceFrameRestriction())return;const target=pushTarget(),draft=framePushRecipe();if(target&&draft)vscode.postMessage({type:'removePushOverride',...target,unbound:draft.unbound,recipeRevision:draft.revision})};document.getElementById('copyPushController').onclick=()=>{const target=pushTarget(),draft=framePushOverride();if(target&&draft)vscode.postMessage({type:'copyPushController',...target,recipeRevision:draft.revision})};
  document.getElementById('runtimeKind').onchange=()=>{renderRuntimeEditor();draw()};document.getElementById('showRuntime').onchange=draw;document.getElementById('saveRuntime').onclick=()=>{if(!action||runtimeDrafts.busy())return;const entry=runtimePayload(),key=runtimeKey();runtimeDrafts.stage(key,entry);const id=runtimeDrafts.submit(key);document.getElementById('saveRuntime').disabled=true;tickEdit?.syncCollisionActions?.();vscode.postMessage({type:'saveRuntime',entry,runtimeRequestId:id,runtimeDraftKey:key,runtimeDraftRecord:runtimeDrafts.record(key)})};document.getElementById('removeRuntime').onclick=()=>{if(action){const entry=runtimePayload();vscode.postMessage({type:'removeRuntime',...entry})}};document.getElementById('copyRuntime').onclick=()=>{if(action){const entry=runtimePayload();vscode.postMessage({type:'copyRuntime',...entry})}};
  document.getElementById('bridgeKind').onchange=updateBridge;document.getElementById('copyBridge').onclick=()=>vscode.postMessage({type:'copyCollisionBridge',kind:document.getElementById('bridgeKind').value,options:bridgeOptions()});document.getElementById('sourceConfidence').onchange=renderSourceInspector;document.getElementById('chooseAirCharacterOwner').onclick=()=>vscode.postMessage({type:'chooseAirCharacterOwner'});${require('./air_destination_strip').pageScript()}document.getElementById('experience').onclick=()=>vscode.postMessage({type:'configureExperience'});updateBridge();
  function beginActionMutation(message){const operation=message.type==='moveFrameBlock'?'marked':message.type==='splitElement'?'split':'element';if(!allowFrameMutation(operation)||actionMutationBusy||!navigationAllowed())return false;playing=false;document.getElementById('play').textContent='Play';actionMutationBusy=true;const actionRequestId=++actionMutationSerial;updateActionSelection();vscode.postMessage({...message,actionRequestId});return true}const newActionDialog=document.getElementById('newActionDialog'),newActionIds=['Number','Comment','Group','Index','X','Y','Time','Flags'];function suggestedNewAction(){const used=new Set(model.actions.map(item=>item.number));let value=action?Math.max(0,action.number+1):0;while(used.has(value))value++;return value}function updateNewActionHint(){const value=Number(document.getElementById('newActionNumber').value),used=model.actions.some(item=>item.number===value),comment=document.getElementById('newActionComment').value.trim(),flags=document.getElementById('newActionFlags').value,loop=document.getElementById('newActionLoop').checked,lines=[];if(comment)lines.push('; '+comment);lines.push('[Begin Action '+document.getElementById('newActionNumber').value+']');if(loop)lines.push('LoopStart');lines.push(['Group','Index','X','Y','Time'].map(id=>document.getElementById('newAction'+id).value).join(', ')+(flags?', '+flags:''));document.getElementById('newActionPreview').textContent=lines.join('\\n');document.getElementById('newActionHint').textContent=!Number.isInteger(value)?'Enter a whole action number.':used?'Action '+value+' already exists. Choose another number.':'Action '+value+' is available · '+(loop?'LoopStart will precede the starter frame.':'No LoopStart will be inserted.');document.getElementById('newActionReview').disabled=!Number.isInteger(value)||used}function openNewActionDialog(){if(!allowFrameMutation()||actionMutationBusy||!navigationAllowed())return;const starter=action?.frames?.[frameIndex]||null,defaults={Number:suggestedNewAction(),Comment:'',Group:starter?.group??(action?.number??0),Index:starter?.index??0,X:starter?.x??0,Y:starter?.y??0,Time:starter?.rawTime??starter?.time??1,Flags:starter?.flags||''};for(const id of newActionIds)document.getElementById('newAction'+id).value=String(defaults[id]);document.getElementById('newActionLoop').checked=false;updateNewActionHint();newActionDialog.showModal();document.getElementById('newActionNumber').focus()}function reviewNewAction(){const numberFields=['Number','Group','Index','X','Y','Time'],draft={comment:document.getElementById('newActionComment').value,flags:document.getElementById('newActionFlags').value,loopStart:document.getElementById('newActionLoop').checked};for(const id of numberFields){const value=Number(document.getElementById('newAction'+id).value);if(!Number.isInteger(value)||(id==='Time'&&value< -1)){document.getElementById('newActionHint').textContent=id+' must be a whole number'+(id==='Time'?' of -1 or greater.':'.');document.getElementById('newAction'+id).focus();return}draft[id.toLowerCase()]=value}if(model.actions.some(item=>item.number===draft.number)){updateNewActionHint();return}if(beginActionMutation({type:'createAction',draft}))newActionDialog.close()}document.getElementById('newAction').onclick=openNewActionDialog;for(const id of newActionIds)document.getElementById('newAction'+id).oninput=updateNewActionHint;document.getElementById('newActionFlags').onchange=updateNewActionHint;document.getElementById('newActionLoop').onchange=updateNewActionHint;document.getElementById('newActionReview').onclick=reviewNewAction;document.getElementById('newActionCancel').onclick=()=>newActionDialog.close();document.getElementById('duplicateAction').onclick=()=>{if(action)beginActionMutation({type:'duplicateAction',sourceAction:action.number})};document.getElementById('deleteSelectedActions').onclick=()=>requestActionDeletion();document.getElementById('showMarkedActions').onclick=()=>{if(!navigationAllowed()||actionMutationBusy)return;showOnlyMarkedActions=!showOnlyMarkedActions;renderActions()};
  document.getElementById('clearHiddenActions').onclick=()=>{if(!navigationAllowed()||actionMutationBusy)return;const visible=new Set(visibleActions().map(item=>item.number));for(const number of selectedActions)if(!visible.has(number))selectedActions.delete(number);if(!selectedActions.has(actionAnchor))actionAnchor=null;renderActions()};
  document.getElementById('invertVisibleActions').onclick=()=>{if(!navigationAllowed()||actionMutationBusy)return;for(const item of visibleActions()){if(selectedActions.has(item.number))selectedActions.delete(item.number);else selectedActions.add(item.number)}if(!selectedActions.has(actionAnchor))actionAnchor=null;renderActions()};
  document.getElementById('markVisibleActions').onclick=()=>{if(actionMutationBusy)return;for(const item of visibleActions())selectedActions.add(item.number);updateActionSelection();renderActions()};document.getElementById('clearActionMarks').onclick=()=>{if(actionMutationBusy)return;selectedActions.clear();actionAnchor=null;updateActionSelection();renderActions()};proofBackground.value = [...proofBackground.options].some(option => option.value === saved.proofBackground)
    ? saved.proofBackground : configuredCanvasBackground.mode !== 'default' ? 'configured' : characterCanvas ? viewerDefaultProof : 'dark';document.getElementById('proofColor').value=saved.proofColor||'#7040a0';document.getElementById('proofBackground').onchange=()=>applyProofBackground();document.getElementById('proofColor').oninput=()=>applyProofBackground();document.getElementById('exportPreview').onclick=exportPreview;applyProofBackground(false);
  let pointer=null,startX=0,startY=0,originX=0,originY=0;
  canvas.onpointerdown=e=>{if(e.button===2)return;pointer=e.pointerId;canvas.setPointerCapture(e.pointerId);const point=localPoint(e);if(edit&&edit.drawNew){clearCollisionEditReview();edit.boxes.push([point[0],point[1],point[0],point[1]]);edit.selected=edit.boxes.length-1;edit.selectedSet=new Set([edit.selected]);if(edit.kind!=='size'){if(edit.records)edit.records.push({index:Number.isSafeInteger(edit.pendingAddSlot)?edit.pendingAddSlot:edit.selected,rect:[...edit.boxes[edit.selected]],filled:true});edit.adding=true;edit.operation={kind:'add'}}edit.pendingAddSlot=null;editDrag={mode:'new',start:point,moved:false};edit.drawNew=false;renderBoxEditor();draw();return}const picked=cyclePick(point,false);if(picked){if(edit&&edit.dirty&&(edit.kind!==picked.kind||edit.scope!==(picked.kind==='size'?picked.scope:edit.scope))){document.getElementById('editStatus').textContent='Apply or Revert before switching to another collision group.';pointer=null;return}const switching=!edit||edit.kind!==picked.kind;if(switching){if(picked.kind==='size'){pointer=null;openPushEditChoice(picked);return}else{pointer=null;beginCanvasCollisionSelection(picked);return}}selectBox(picked.index);if(!edit.selectedSet.has(picked.index)){editDrag=null;return}const originals=new Map([[picked.index,[...edit.boxes[picked.index]]]]);editDrag={mode:picked.mode,corner:picked.corner,edge:picked.edge,start:point,originals,moved:false};return}if(edit){edit.selected=-1;edit.selectedSet.clear();clearCollisionEditReview();renderBoxEditor();draw();pointer=null;return}startX=e.clientX;startY=e.clientY;originX=panX;originY=panY;canvas.classList.add('panning')};
  canvas.onpointermove=e=>{if(e.pointerId!==pointer)return;if(edit&&editDrag){const point=localPoint(e),dx=point[0]-editDrag.start[0],dy=point[1]-editDrag.start[1];if(Math.abs(dx)+Math.abs(dy)>.05)editDrag.moved=true;if(editDrag.mode==='new'){const box=edit.boxes[edit.selected];box[2]=point[0];box[3]=point[1]}else if(editDrag.mode==='move'){for(const [index,o] of editDrag.originals)edit.boxes[index]=[o[0]+dx,o[1]+dy,o[2]+dx,o[3]+dy]}else if(editDrag.mode==='corner'){const o=editDrag.originals.get(edit.selected),box=[...o];if(editDrag.corner===0){box[0]=point[0];box[1]=point[1]}if(editDrag.corner===1){box[2]=point[0];box[1]=point[1]}if(editDrag.corner===2){box[2]=point[0];box[3]=point[1]}if(editDrag.corner===3){box[0]=point[0];box[3]=point[1]}edit.boxes[edit.selected]=box}else if(editDrag.mode==='edge'){const o=editDrag.originals.get(edit.selected),box=[...o];if(editDrag.edge==='left')box[0]=point[0];if(editDrag.edge==='right')box[2]=point[0];if(editDrag.edge==='top')box[1]=point[1];if(editDrag.edge==='bottom')box[3]=point[1];edit.boxes[edit.selected]=box}if(editDrag.moved){clearCollisionEditReview();markCollisionDraftDirty();if(edit.kind!=='size'){edit.operation={kind:edit.adding?'add':'edit'};if(edit.ownership==='inherited-default')edit.visualScope='element'}renderBoxEditor();draw()}return}if(edit)return;panX=originX+e.clientX-startX;panY=originY+e.clientY-startY;draw()};
  function requestActionDeletion(){if(!selectedActions.size){document.getElementById('error').textContent='Select one or more animations first.';return}beginActionMutation({type:'deleteActions',actions:[...selectedActions]})}
  document.addEventListener('keydown',event=>{if(event.key!=='Delete'||event.defaultPrevented||event.isComposing||event.repeat||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||event.target.closest('input,textarea,select,[contenteditable],dialog,[role=dialog]')||document.querySelector('dialog[open]'))return;if(event.target.closest('.frame')){event.preventDefault();if(action&&action.frames.length>1&&allowFrameMutation())vscode.postMessage({type:'deleteFrame',action:action.number,frameIndex});return}if(event.target.closest('.action')){event.preventDefault();requestActionDeletion()}});
  function finishFrameMove(m){if(Number(m.actionRequestId)!==actionMutationSerial)return;tickEdit?.cancelHistoryTick();actionMutationBusy=false;const targetAction=Number(m.action),targetFrame=Number(m.to);if(!Number.isInteger(targetFrame)||!model.actions.some(item=>item.number===targetAction)){updateActionSelection();return}if(!action||action.number!==targetAction)selectAction(targetAction);frameIndex=Math.min(targetFrame,Math.max(0,action.frames.length-1));selectedFrames.clear();frameRangeAnchor=null;if(m.wasMarked)selectedFrames.add(frameIndex);renderStrip();requestFrame();schedule();document.getElementById('frameEditStatus').textContent=m.status||'Frame moved. Element numbers changed; review CNS/ZSS AnimElem references. VS Code Undo is available.';document.getElementById('timelineStatus').textContent=m.status||'Frame moved. Element numbers changed; review CNS/ZSS AnimElem references. VS Code Undo is available.';updateActionSelection();requestAnimationFrame(()=>focusFrameButton(frameIndex))}function finishActionMutation(m){if(Number(m.actionRequestId)!==actionMutationSerial)return;tickEdit?.cancelHistoryTick();actionMutationBusy=false;for(const number of m.deleted||[])selectedActions.delete(Number(number));const requested=m.action===null||m.action===undefined?null:Number(m.action),requestedExists=Number.isInteger(requested)&&model.actions.some(item=>item.number===requested);let target=requestedExists?requested:null;if(target===null&&action&&model.actions.some(item=>item.number===action.number))target=action.number;if(target===null&&model.actions.length)target=model.actions[0].number;if(target!==null){if(requestedExists)document.getElementById('search').value='';selectedActions.clear();selectedActions.add(target);actionAnchor=target;selectAction(target);requestAnimationFrame(()=>focusActionButton(target))}else{action=null;frameIndex=0;selectedActions.clear();actionAnchor=null;renderActions();renderStrip();clearActionState();requestAnimationFrame(()=>document.getElementById('newAction').focus())}updateActionSelection()}window.addEventListener('message',e=>{const m=e.data;if(m.type==='requestDelete'){requestActionDeletion();return}if(m.type==='actionMutationCancelled'){if(Number(m.actionRequestId)===actionMutationSerial){actionMutationBusy=false;updateActionSelection()}return}if(m.type==='frameMoveApplied'){finishFrameMove(m);return}if(m.type==='actionMutationApplied'){finishActionMutation(m);return}if(m.type==='selectAction')receiveAirActionSelection(m)});
  function receiveAirActionSelection(m){
    const number=Number(m.action),browserSelectionBinding=m.browserSelectionBinding;
    if(browserSelectionBinding&&(!browserSelectionBinding.ownerContext||
        browserSelectionBinding.ownerContext!==model.sourceReturnContext||
        browserSelectionBinding.sourceFingerprint!==model.sourceFingerprint))return;
    if(actionMutationBusy||!model.actions.some(item=>item.number===number))return;
    const marksOnly=m.marksOnly===true;
    if(marksOnly?(!browserSelectionBinding||action?.number!==number||!Array.isArray(m.marked)):!navigationAllowed())return;
    if(Array.isArray(m.marked)){selectedActions=new Set(m.marked.map(Number).filter(value=>model.actions.some(item=>item.number===value)));actionAnchor=m.anchor===null?null:(Number.isInteger(Number(m.anchor))?Number(m.anchor):number)}
    else{selectedActions.clear();selectedActions.add(number);actionAnchor=number}
    if(marksOnly){
      renderActions();
      vscode.postMessage({type:'actionSelected',action:number,frameIndex,marked:[...selectedActions],anchor:actionAnchor,marksOnly:true,browserSelectionBinding});
      return;
    }
    selectAction(number,false,m.rightBrowserSelectionOrigin);const requested=Number(m.frameIndex);if(Number.isInteger(requested)&&requested>=0&&action){frameIndex=Math.min(requested,Math.max(0,action.frames.length-1));renderStrip();requestFrame();saveAirView();schedule()}return true;
  }
  function navigateRightBrowserAction(request){
    if(!request.ownerContext||request.ownerContext!==model.sourceReturnContext||request.sourceFingerprint!==model.sourceFingerprint)return false;
    const matches=model.actions.filter(item=>item.number===request.action);
    if(matches.length!==1||!Number.isSafeInteger(request.frameIndex)||request.frameIndex<0||
        request.frameIndex>=Math.max(1,matches[0].frames.length))return false;
    if(!globalThis.ikemenCanLeaveAsset())return 'draft';
    return receiveAirActionSelection({
      action:request.action,frameIndex:request.frameIndex,rightBrowserSelectionOrigin:request.rightBrowserSelectionOrigin,
      browserSelectionBinding:{ownerContext:request.ownerContext,sourceFingerprint:request.sourceFingerprint}
    })||'draft';
  }
  const end=e=>{if(e.pointerId!==pointer)return;if(edit&&editDrag){if(editDrag.moved){for(const index of edit.selectedSet)if(edit.boxes[index])edit.boxes[index]=normalized(edit.boxes[index]);clearCollisionEditReview();markCollisionDraftDirty();if(edit.kind!=='size')edit.operation={kind:edit.adding?'add':'edit'}}editDrag=null;renderBoxEditor();draw()}pointer=null;canvas.classList.remove('panning');canvas.style.cursor=edit&&Number.isInteger(edit.selected)?'grab':'move'};canvas.onpointerup=end;canvas.onpointercancel=end;canvas.onlostpointercapture=end;canvas.onwheel=e=>{e.preventDefault();setZoom(zoom*(e.deltaY<0?1.12:.89))};canvas.ondblclick=e=>{const point=localPoint(e),picked=cyclePick(point,true);if(!picked){if(!edit)center();return}e.preventDefault();if(picked.kind==='size'){openPushEditChoice(picked);return}beginCanvasCollisionSelection(picked)};renderBoxEditor();applyModel(model);const frameEditorRail=document.querySelector('.workspace>.left'),portableFrameEditor=document.getElementById('timelineEditor');if(frameEditorRail&&portableFrameEditor)frameEditorRail.append(portableFrameEditor);
  const actionLabelWithoutCopy=actionLabel;actionLabel=function(item){const base=actionLabelWithoutCopy(item);return item.copyError?(Number.isInteger(item.copyAction)?base+' · broken Copy Action '+item.copyAction:base+' · broken Copy Action'):item.readOnly?base+(item.fallthroughAction!==undefined?' · inherited from Action '+item.resolvedFrom:' · copied from Action '+item.resolvedFrom):base};
  const populateFrameFieldsWithoutCopy=populateFrameFields;populateFrameFields=function(f){populateFrameFieldsWithoutCopy(f);if(!action?.readOnly)return;setFrameControlsDisabled(true);document.getElementById('goCode').disabled=false;document.getElementById('timelineOpenSource').disabled=false;const via=action.fallthroughAction!==undefined?' (empty action)':' via Copy Action '+action.copyAction;const status='Inherited from Action '+action.resolvedFrom+via+'. Preview is read-only; '+(action.fallthroughAction!==undefined?'edit the source action.':'edit the authoritative action or materialize the copy first.');document.getElementById('frameEditStatus').textContent=status;document.getElementById('timelineStatus').textContent=status};
  const updateInfoWithoutCopy=updateInfo;updateInfo=function(){updateInfoWithoutCopy();const f=current();if(!f)return;const exact=(name,records,source)=>name+' ('+source+', '+records.length+')\\n'+(records.length?records.map(record=>'  ['+record.index+'] '+record.rect.join(', ')).join('\\n'):'  none');document.getElementById('collisionInfo').textContent=exact('Clsn1',f.clsn1Records||[],f.clsn1Source)+'\\n\\n'+exact('Clsn2',f.clsn2Records||[],f.clsn2Source);if(action.readOnly)document.getElementById('frameInfo').textContent+='\\nInherited by '+(action.fallthroughAction!==undefined?'empty action fallback to Action '+action.fallthroughAction:'Copy Action '+action.copyAction)+' · authoritative Action '+action.resolvedFrom+' · read-only preview'};
  const requestFrameWithoutCopy=requestFrame;requestFrame=function(){const f=current();if(f)return requestFrameWithoutCopy();setFrameControlsDisabled(true);document.getElementById('frameInfo').textContent=action?.copyError||'This AIR action has no resolved frames.';document.getElementById('collisionInfo').textContent='No authoritative collision geometry is available.';document.getElementById('frameEditStatus').textContent=action?.copyError?'Open the Copy Action alias in Source to repair its target.':action?.copyResolved?'Action '+action.resolvedFrom+' has no frames. The copy is read-only.':'This action has no frames to edit. Open its AIR source.';renderIndexedCollision();draw()};
  const makeEditWithoutCopy=makeEdit;makeEdit=function(...args){if(action?.readOnly){document.getElementById('editStatus').textContent='This box is inherited from authoritative Action '+action.resolvedFrom+'. Edit the source action.';return}return makeEditWithoutCopy(...args)};
  const renderIndexedCollisionWithoutCopy=renderIndexedCollision;renderIndexedCollision=function(){renderIndexedCollisionWithoutCopy();const editButton=document.getElementById('indexedEdit');if(editButton&&action?.readOnly){editButton.disabled=true;editButton.title='Inherited boxes are read-only; edit authoritative Action '+action.resolvedFrom+'.'}if(action?.readOnly){document.getElementById('goCode').title='Open authoritative Action '+action.resolvedFrom+' source';document.getElementById('airSource').title='Open Action '+action.number+' source'}};
  function enhanceTransformControls(){if(document.getElementById('runtimeKind').value!=='transformclsn')return;const root=document.getElementById('runtimeFields'),values=[...root.querySelectorAll('[data-runtime-value]')],angle=values[2],pivotX=values[3],pivotY=values[4];if(!angle||!pivotX||!pivotY)return;const preset=document.createElement('select');preset.id='runtimePivotPreset';for(const [value,label] of [['axis','Character axis (0,0)'],['center','Selected box center'],['top-left','Selected box top-left'],['top-right','Selected box top-right'],['bottom-left','Selected box bottom-left'],['bottom-right','Selected box bottom-right'],['custom','Custom']]){const option=document.createElement('option');option.value=value;option.textContent=label;preset.append(option)}preset.value=(Number(pivotX.value)===0&&Number(pivotY.value)===0)?'axis':'custom';const presetLabel=document.createElement('label');presetLabel.textContent='Pivot preset';presetLabel.append(preset);const slider=document.createElement('input');slider.type='range';slider.id='runtimeAngleSlider';slider.min='-180';slider.max='180';slider.step='1';slider.value=String(Math.max(-180,Math.min(180,Number(angle.value)||0)));const sliderLabel=document.createElement('label');sliderLabel.textContent='Angle slider';sliderLabel.append(slider);root.append(presetLabel,sliderLabel);const changed=input=>input.dispatchEvent(new Event('input',{bubbles:true}));slider.oninput=()=>{angle.value=slider.value;changed(angle);draw()};angle.oninput=()=>{slider.value=String(Math.max(-180,Math.min(180,Number(angle.value)||0)));preset.value='custom';draw()};preset.onchange=()=>{if(preset.value==='custom')return;let x=0,y=0;const record=selectedIndexedRecord()||collisionRecordsForRuntime(current(),document.getElementById('runtimeGroup').value)[0];if(preset.value!=='axis'&&record){const [x1,y1,x2,y2]=record.rect,left=Math.min(x1,x2),right=Math.max(x1,x2),top=Math.min(y1,y2),bottom=Math.max(y1,y2);if(preset.value==='center'){x=(left+right)/2;y=(top+bottom)/2}else{x=preset.value.endsWith('left')?left:right;y=preset.value.startsWith('top')?top:bottom}}pivotX.value=String(x);pivotY.value=String(y);changed(pivotX);changed(pivotY);draw()}}
  const renderRuntimeEditorWithoutTransformAids=renderRuntimeEditor;renderRuntimeEditor=function(){renderRuntimeEditorWithoutTransformAids();enhanceTransformControls()};
  let pivotDrag=false;const pointerDownWithoutPivot=canvas.onpointerdown,pointerMoveWithoutPivot=canvas.onpointermove,pointerEndWithoutPivot=canvas.onpointerup;canvas.onpointerdown=e=>{if(e.button===2)return;if(document.getElementById('runtimeKind').value==='transformclsn'&&document.getElementById('showRuntime').checked&&!edit){const values=[...document.querySelectorAll('[data-runtime-value]')],point=localPoint(e),px=Number(values[3]?.value)||0,py=Number(values[4]?.value)||0;if(Math.hypot(point[0]-px,point[1]-py)<=10/zoom){pivotDrag=true;pointer=e.pointerId;canvas.setPointerCapture(e.pointerId);e.preventDefault();return}}pointerDownWithoutPivot(e)};canvas.onpointermove=e=>{if(pivotDrag&&e.pointerId===pointer){const values=[...document.querySelectorAll('[data-runtime-value]')],point=localPoint(e);values[3].value=String(Math.round(point[0]*100)/100);values[4].value=String(Math.round(point[1]*100)/100);document.getElementById('runtimePivotPreset').value='custom';values[3].dispatchEvent(new Event('input',{bubbles:true}));draw();return}pointerMoveWithoutPivot(e)};const endPivot=e=>{if(pivotDrag&&e.pointerId===pointer){pivotDrag=false;pointer=null;canvas.releasePointerCapture?.(e.pointerId);return}pointerEndWithoutPivot(e)};canvas.onpointerup=endPivot;canvas.onpointercancel=endPivot;canvas.onlostpointercapture=endPivot;
  const updateInfoWithTargetIndexSemantics=updateInfo;updateInfo=function(){updateInfoWithTargetIndexSemantics();const f=current();if(!f||model.collisionCapabilities.indexed)return;const effective=(name,records,source)=>name+' ('+source+', '+records.length+')\\n'+(records.length?records.map((record,position)=>'  ['+position+'] '+record.rect.join(', ')+(record.index===position?'':' · authored label '+record.index+' is not authoritative for this target')).join('\\n'):'  none');document.getElementById('collisionInfo').textContent=effective('Clsn1',f.clsn1Records||[],f.clsn1Source)+'\\n\\n'+effective('Clsn2',f.clsn2Records||[],f.clsn2Source)};

  const openRuntimeControllerReview=document.createElement('button');openRuntimeControllerReview.id='openRuntimeControllerReview';openRuntimeControllerReview.textContent='Review Source Controller…';openRuntimeControllerReview.title='Open the compact AIR browser to review and replace one exact existing OverrideClsn or TransformClsn source controller.';document.getElementById('saveRuntime').parentElement.append(openRuntimeControllerReview);const renderRuntimeEditorWithSourceHandoff=renderRuntimeEditor;renderRuntimeEditor=function(){renderRuntimeEditorWithSourceHandoff();const sourceOwned=['overrideclsn','transformclsn'].includes(document.getElementById('runtimeKind').value);for(const id of ['saveRuntime','removeRuntime','copyRuntime'])document.getElementById(id).hidden=sourceOwned;for(const control of document.getElementById('runtimeFields').querySelectorAll('input,select,button'))control.disabled=sourceOwned;openRuntimeControllerReview.hidden=!sourceOwned;if(sourceOwned)document.getElementById('runtimeInfo').textContent+=String.fromCharCode(10)+'Read-only summary. Source controller editing is owned by the reviewed AIR Actions Browser.'};openRuntimeControllerReview.onclick=()=>{const record=selectedIndexedRecord();vscode.postMessage({type:'openCollisionBrowser',action:action?.number,elementIndex:frameIndex,collisionGroup:indexedGroup.toLowerCase(),collisionSlot:record?.index??0,collisionMode:'transform'})};renderRuntimeEditor();if(action?.copyAction!==undefined)requestFrame();
  </script></body></html>`;
  page = page.replace('<input id="newActionNumber" type="number" step="1">', '<input id="newActionNumber" type="number" step="1"><button id="newActionNextFree" type="button" title="Choose the next unused AIR action number">Use Next Free</button>');
  page = page.replace('<button id="newAction">New Action…</button>', '<button id="newAction" title="Create a new complete AIR animation action">New Action…</button>')
    .replace('<button id="duplicateAction">Duplicate Action…</button>', '<button id="duplicateAction" title="Duplicate the entire selected AIR animation, including all frames and collision data">Duplicate Entire Animation…</button>')
    .replace('<button id="deleteSelectedActions">Delete Selected…</button>', '<button id="deleteSelectedActions" title="Delete the selected complete AIR animation actions, not merely one frame">Delete Selected Animations…</button>')
    .replace('<button id="addFrame">Add After</button>', '<button id="addFrame" title="Add one frame after the selected frame in this animation">Add Frame After</button>')
    .replace('<button id="duplicateFrame">Duplicate</button>', '<button id="duplicateFrame" title="Duplicate only the selected AIR frame, not the whole animation">Duplicate Frame</button>')
    .replace('<button id="deleteFrame">Delete</button>', '<button id="deleteFrame" title="Delete only the selected AIR frame, not the whole animation">Delete Frame</button>');
  page = page.replace('<aside class="rail left"><select id="actionSort"', '<aside class="rail left"><div id="connectedAirHost"></div><select id="actionSort"')
    .replace("document.getElementById('newAction').onclick=openNewActionDialog;", "const connectedAirHost=document.getElementById('connectedAirHost');let connectedAirs=Array.isArray(model.connectedAirs)?model.connectedAirs:[],connectedAirPending='';function renderConnectedAirs(){connectedAirHost.textContent='';connectedAirHost.removeAttribute('data-current-air');if(!connectedAirs.length)return;const label=document.createElement('b'),bar=document.createElement('div'),previous=document.createElement('button'),select=document.createElement('select'),next=document.createElement('button'),readout=document.createElement('div'),current=connectedAirs.findIndex(item=>item.current),openable=connectedAirs.filter(item=>!item.current&&item.available!==false);label.textContent='Connected AIR';bar.className='edit-buttons';for(const [button,name,icon] of [[previous,'Previous AIR','◀'],[next,'Next AIR','▶']]){const caption=document.createElement('span');caption.dataset.ikmActionLabel='';caption.textContent=name;button.dataset.ikmActionIcon=icon;button.setAttribute('aria-label',name);button.append(caption)}select.setAttribute('aria-label','Connected AIR file');for(const item of connectedAirs){const option=document.createElement('option');option.value=item.id;option.textContent=item.available===false&&item.reason?item.label+' · '+item.reason:item.label;option.disabled=item.available===false;option.title=item.reason||item.displayPath||'';select.append(option)}if(current>=0){select.value=connectedAirs[current].id;select.title=connectedAirs[current].displayPath||connectedAirs[current].label;connectedAirHost.setAttribute('data-current-air','')}const openAt=index=>{if(connectedAirPending||current<0||connectedAirs.length<2)return;const target=connectedAirs[(index+connectedAirs.length)%connectedAirs.length];if(target.current)return;if(target.available===false){readout.textContent=target.reason||'This connected AIR is unavailable until its owner assignment is repaired.';return}connectedAirPending='air-'+Date.now();renderConnectedAirs();vscode.postMessage({type:'openConnectedAir',id:target.id,requestId:connectedAirPending})},step=delta=>{for(let offset=1;offset<=connectedAirs.length;offset++){const index=(current+delta*offset+connectedAirs.length)%connectedAirs.length,target=connectedAirs[index];if(!target.current&&target.available!==false)return openAt(index)}readout.textContent='No other connected AIR is currently available.'};previous.onclick=()=>step(-1);next.onclick=()=>step(1);select.onchange=()=>openAt(connectedAirs.findIndex(item=>item.id===select.value));select.disabled=previous.disabled=next.disabled=Boolean(connectedAirPending)||!openable.length;const unavailable=connectedAirs.find(item=>item.available===false);previous.title=previous.disabled?(unavailable?.reason||'No previous connected AIR is available.'):'Previous connected AIR';next.title=next.disabled?(unavailable?.reason||'No next connected AIR is available.'):'Next connected AIR';readout.className='muted';readout.setAttribute('role','status');readout.setAttribute('aria-live','polite');readout.textContent=connectedAirPending?'Opening…':(current+1)+' / '+connectedAirs.length+(unavailable?' · '+unavailable.reason:'');bar.append(select,previous,next);connectedAirHost.append(label,bar,readout)}renderConnectedAirs();document.getElementById('newAction').onclick=openNewActionDialog;");
  page = page.replace("document.getElementById('newAction').onclick=openNewActionDialog;", "document.getElementById('newAction').onclick=openNewActionDialog;document.getElementById('newActionNextFree').onclick=()=>{document.getElementById('newActionNumber').value=String(suggestedNewAction());updateNewActionHint();document.getElementById('newActionNumber').focus()};");
  const collisions = (model.actions || []).reduce((total, action) => total + (action.frames || []).filter((frame) => (frame.clsn1 || []).length || (frame.clsn2 || []).length).length, 0);
  page = page.replace('</style>', '.timeline-editor{border-top:1px solid var(--vscode-panel-border);padding:6px 8px;display:grid;grid-template-columns:repeat(auto-fit,minmax(86px,1fr));gap:5px;align-items:end}.timeline-editor label{font-size:10px;min-width:0}.timeline-editor input{display:block;width:100%;margin-top:2px}.timeline-editor .timeline-actions{display:flex;gap:4px;flex-wrap:wrap;grid-column:1/-1}.timeline-editor .timeline-status{grid-column:1/-1}.workspace{display:flex!important;min-width:0!important}.workspace>.left{display:block!important;flex:0 0 270px!important;min-width:230px!important;overflow:auto!important;border-right:1px solid var(--vscode-panel-border)!important}.workspace>.left>*:not(.timeline-editor):not(#connectedAirHost):not([data-air-shell-visible]){display:none!important}#connectedAirHost{display:block!important;padding:6px 8px;border-bottom:1px solid var(--vscode-panel-border)}#connectedAirHost .edit-buttons{display:flex;gap:4px;margin-top:4px}#connectedAirHost select{flex:1;min-width:0}html:not([data-ikm-action-labels="icons"]) #connectedAirHost .edit-buttons{display:grid;grid-template-columns:1fr 1fr}html:not([data-ikm-action-labels="icons"]) #connectedAirHost select{grid-column:1/-1;grid-row:1}#compactActionNavigation input,#compactFrameNavigation input{min-width:25px}.workspace>.left>.timeline-editor{display:grid!important;max-height:none!important;overflow:visible!important;border-top:0!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;align-content:start}.workspace>.center{display:flex!important;flex-direction:column!important;flex:1 1 auto!important;min-width:0!important;overflow:hidden!important}.workspace>.center>.stage{flex:1 1 auto!important;min-height:80px!important}.workspace>.center>.strip{order:2;flex:0 0 126px!important;min-height:126px!important;max-height:126px!important}.workspace>.right{flex:0 1 360px;min-width:250px}@media(max-width:850px){.workspace{flex-direction:column!important;overflow:auto!important}.workspace>.center{order:1;flex:0 0 min(68vh,620px)!important;min-height:300px!important}.workspace>.left{order:2;flex:0 0 auto!important;width:auto!important;min-width:0!important;max-height:38vh!important}.workspace>.left>.timeline-editor{grid-template-columns:repeat(auto-fit,minmax(86px,1fr))!important}.workspace>.right{order:3;flex:0 0 auto!important;min-width:0!important;overflow:visible!important}}</style>');
  page = page.replace('<div class="strip" id="strip"></div></main>', '<div class="strip" id="strip"></div><div id="pushPoseBar" role="group" aria-label="Push-box overlays"><b>Push boxes</b><label><input id="pushPose-stand" type="checkbox"> Standing</label><label><input id="pushPose-crouch" type="checkbox"> Crouching</label><label><input id="pushPose-air" type="checkbox"> Airborne</label><label><input id="pushPose-down" type="checkbox"> Laydown</label><button id="resetPushPoses" type="button">Reset to suggested</button><button id="openPushCatalogQuick" type="button">Push Boxes Browser…</button><button id="choosePushOwner" type="button" hidden>Choose owner…</button><span id="pushPoseStatus" class="muted" role="status" aria-live="polite"></span></div><div class="timeline-editor" id="timelineEditor"><label>Group<input id="timelineGroup" type="number" step="1"></label><label>Index<input id="timelineIndex" type="number" step="1"></label><label>X offset<input id="timelineX" type="number" step="1"></label><label>Y offset<input id="timelineY" type="number" step="1"></label><label>Time<input id="timelineTime" type="number" step="1"></label><label>Flip<select id="timelineFlags"><option value="">None</option><option value="H">H</option><option value="V">V</option><option value="HV">HV</option></select></label><label>Transparency<select id="timelineTransparency"><option value="none">None</option><option value="a">Add · A</option><option value="a1">Add alpha · A1</option><option value="s">Subtract · S</option><option value="custom">Custom add</option><option value="custom-sub">Custom subtract</option><option value="custom-subadd">Custom subtract + add</option></select></label><label>Source<input id="timelineBlendSource" type="number" min="0" max="256" step="1" value="256"></label><label>Destination<input id="timelineBlendDest" type="number" min="0" max="256" step="1" value="256"></label><input id="timelineBlend" type="hidden"><label>X scale<input id="timelineScaleX" type="number" step="any"></label><label>Y scale<input id="timelineScaleY" type="number" step="any"></label><label>Angle<input id="timelineAngle" type="number" step="any"></label><label class="timeline-wide timeline-check"><input id="timelineLoopStart" type="checkbox"> Start loop on this frame</label><fieldset class="timeline-wide timeline-interpolation"><legend>Interpolate into this frame</legend><label><input id="timelineInterpolateBlend" type="checkbox"> Blend</label><label><input id="timelineInterpolateOffset" type="checkbox"> Offset</label><label><input id="timelineInterpolateScale" type="checkbox"> Scale</label><label><input id="timelineInterpolateAngle" type="checkbox"> Angle</label></fieldset><div class="timeline-actions"><b>Selected AIR frame</b><button id="timelineApply" title="Apply the selected frame fields">Apply Frame</button><button id="timelineRevert" title="Revert unsaved fields for the selected frame">Revert Frame</button><button id="timelineAdd" title="Add one frame after the selected frame">Add Frame After</button><button id="timelineDuplicate" title="Duplicate only the selected frame, not the whole animation">Duplicate Frame</button><button id="timelineMoveEarlier" title="Move the selected AIR frame one position earlier">Move Frame Earlier</button><button id="timelineMoveLater" title="Move the selected AIR frame one position later">Move Frame Later</button><button id="timelineDelete" title="Delete only the selected frame, not the whole animation">Delete Frame</button><button id="timelineOpenSource" title="Open the AIR source at this selected frame">Open AIR Source Tab</button></div><div class="muted timeline-status" id="timelineStatus">Select a timeline frame to edit it.</div></div></main>');
  page = page.replace('<option value="custom">Custom add</option><option value="custom-sub">Custom subtract</option><option value="custom-subadd">Custom subtract + add</option></select>', '<option value="custom">Custom add</option><option value="custom-sub">Custom subtract</option><option value="custom-subadd">Custom subtract + add</option><option value="raw" hidden disabled>Authored</option></select>')
    .replace('<input id="timelineBlend" type="hidden">', '<input id="timelineBlend" type="hidden"><output id="timelineBlendRaw" class="timeline-wide muted" hidden></output>');
  page = page.replace('<label>X offset<input id="timelineX" type="number" step="1"></label><label>Y offset<input id="timelineY" type="number" step="1"></label>', '<label>X offset<span class="timeline-field-action"><input id="timelineX" type="number" step="1"><button id="timelineBatchOffset" title="Apply this X/Y offset to all following frames">↕</button></span></label><label>Y offset<input id="timelineY" type="number" step="1"></label>')
    .replace('<label>Time<input id="timelineTime" type="number" step="1"></label>', '<label>Time<span class="timeline-field-action"><input id="timelineTime" type="number" step="1"><button id="timelineBatchTime" title="Apply this time to all following frames">⧖</button></span></label>')
    .replace('<label>Flip<select id="timelineFlags">', '<label>Flip<span class="timeline-field-action"><select id="timelineFlags">')
    .replace('</select></label><label>Transparency<select id="timelineTransparency">', '</select><button id="timelineBatchFlip" title="Apply this flip to all following frames">⇵</button></span></label><label>Transparency<span class="timeline-field-action"><select id="timelineTransparency">')
    .replace('</select></label><label>Source<input id="timelineBlendSource"', '</select><button id="timelineBatchBlend" title="Apply this transparency to all following frames">A</button></span></label><label>Source<input id="timelineBlendSource"')
    .replace('<label>X scale<input id="timelineScaleX" type="number" step="any"></label>', '<label>X scale<span class="timeline-field-action"><input id="timelineScaleX" type="number" step="any"><button id="timelineBatchScale" title="Apply this X/Y scale to all following frames">↗</button></span></label>')
    .replace('<label>Angle<input id="timelineAngle" type="number" step="any"></label>', '<label>Angle<span class="timeline-field-action"><input id="timelineAngle" type="number" step="any"><button id="timelineBatchAngle" title="Apply this angle to all following frames">∠</button></span></label>')
    .replace('</dialog><div class="workspace">', '</dialog><dialog id="alignmentDialog" aria-labelledby="alignmentDialogTitle"><h2 id="alignmentDialogTitle">Offset Whole Actions</h2><label>Operation<select id="alignmentOperation"><option value="offset">Offset every element axis</option></select></label><div class="frame-fields"><label>X delta<input id="alignmentX" type="number" step="1" value="0"></label><label>Y delta<input id="alignmentY" type="number" step="1" value="0"></label></div><label class="block">Actions<select id="alignmentActions" multiple size="10" style="width:100%"></select></label><div class="edit-buttons"><button id="alignmentClear">Clear selection</button><button id="alignmentInvert">Invert selection</button><button id="alignmentAll">Select all</button></div><div class="edit-buttons"><button id="alignmentApply">Review & Apply</button><button id="alignmentClose">Close</button></div><p class="muted">This bulk command offsets every element in each selected Action. For visual alignment between individual elements, use Alignment Layers in the AIR browser. Read-only Copy Action aliases are excluded.</p></dialog><div class="workspace">');
  page = page.replace('<div class="timeline-editor" id="timelineEditor">', '<div class="timeline-editor" id="timelineEditor"><div class="timeline-actions" id="airCompactActionTools"><button data-air-proxy="newAction" title="Create a new complete AIR animation" aria-label="New animation" data-ikm-action-icon="✳"><span data-ikm-action-label>New animation</span></button><button data-air-proxy="deleteSelectedActions" title="Delete selected complete AIR animations" aria-label="Delete animations" data-ikm-action-icon="✕"><span data-ikm-action-label>Delete animations</span></button><button data-air-proxy="duplicateAction" title="Duplicate the entire selected AIR animation" aria-label="Duplicate animation" data-ikm-action-icon="▣"><span data-ikm-action-label>Duplicate animation</span></button><button data-air-proxy="airSource" title="Edit the current animation in AIR source" aria-label="Edit AIR source" data-ikm-action-icon="✎"><span data-ikm-action-label>Edit AIR source</span></button><button data-air-proxy="play" title="Play or pause the current animation" aria-label="Play / Pause" data-ikm-action-icon="▶"><span data-ikm-action-label>Play / Pause</span></button><button data-air-proxy="play" title="Stop the current animation preview" aria-label="Stop" data-ikm-action-icon="■"><span data-ikm-action-label>Stop</span></button></div><label>Action number<input id="compactActionNumber" type="number" readonly></label><label>Action name<input id="compactActionName" readonly></label><div class="timeline-actions"><button data-air-proxy="previousAction" title="Previous animation" aria-label="Previous action" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous action</span></button><input id="compactActionScroll" type="range" min="0" value="0" step="1" aria-label="Animation selection" style="flex:1"><button data-air-proxy="nextAction" title="Next animation" aria-label="Next action" data-ikm-action-icon="▶"><span data-ikm-action-label>Next action</span></button></div><div class="timeline-actions"><button data-air-proxy="prev" title="Previous frame in the current animation" aria-label="Previous frame" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous frame</span></button><input id="compactFrameScroll" type="range" min="0" value="0" step="1" aria-label="Frame selection" style="flex:1"><button data-air-proxy="next" title="Next frame in the current animation" aria-label="Next frame" data-ikm-action-icon="▶"><span data-ikm-action-label>Next frame</span></button></div>');
  page = page.replace('<div class="timeline-actions"><b>Selected AIR frame</b>', '<div class="timeline-actions" id="compactFrameTools"><b>Selected AIR frame actions</b>')
    .replace('>Revert Frame</button>', ' aria-label="Revert selected AIR frame fields">↶</button>')
    .replace('>Add Frame After</button>', ' aria-label="Add one AIR frame after the selected frame">✳</button>')
    .replace('>Duplicate Frame</button>', ' aria-label="Duplicate the selected AIR frame">▣</button>')
    .replace('>Move Frame Earlier</button>', ' aria-label="Move the selected AIR frame earlier">←</button>')
    .replace('>Move Frame Later</button>', ' aria-label="Move the selected AIR frame later">→</button>')
    .replace('>Delete Frame</button>', ' aria-label="Delete the selected AIR frame">✕</button>')
    .replace('>Open AIR Source Tab</button>', ' aria-label="Open the selected AIR frame in source">✎</button>')
    .replace('<label>Action number<input id="compactActionNumber"', '<label class="compact-action-field">Action number<input id="compactActionNumber"')
    .replace('<label>Action name<input id="compactActionName"', '<label class="compact-action-field">Action name<input id="compactActionName"')
    .replace('<div class="timeline-actions"><button data-air-proxy="previousAction"', '<div class="timeline-actions" id="compactActionNavigation"><button data-air-proxy="previousAction"')
    .replace('<div class="timeline-actions"><button data-air-proxy="prev"', '<div class="timeline-actions" id="compactFrameNavigation"><button data-air-proxy="prev"')
    .replace('</style>', '.timeline-editor>*{order:5}#airCompactActionTools{order:0}#compactFrameTools{order:7}#timelineEditor>.compact-action-field{order:2}#compactActionNavigation{order:3}#compactFrameNavigation{order:4}.timeline-editor>.timeline-status{order:6}html[data-ikm-action-labels="icons"] :is(#airCompactActionTools,#compactFrameTools) button[data-ikm-action-icon]:not([hidden]){box-sizing:border-box;width:28px!important;height:28px!important;min-width:28px!important;max-width:28px!important;padding:0!important;display:inline-grid;place-items:center;line-height:1}#compactFrameTools #pinCurrentOnion{width:auto!important;min-width:max-content!important;max-width:none!important;padding:0 6px!important;white-space:nowrap;flex:none}#compactFrameTools b{flex-basis:100%}.timeline-editor input[type=number]::-webkit-inner-spin-button,.timeline-editor input[type=number]::-webkit-outer-spin-button{opacity:1}.timeline-wide{grid-column:1/-1}.timeline-check{display:flex!important;align-items:center;gap:6px}.timeline-check input,.timeline-interpolation input{width:auto!important;margin:0!important}.timeline-interpolation{display:flex;gap:8px;flex-wrap:wrap;padding:5px;border:1px solid var(--vscode-panel-border)}.timeline-interpolation legend{font-size:11px}.timeline-interpolation label{display:flex;gap:4px;align-items:center}#timelineBlendSource:disabled,#timelineBlendDest:disabled{opacity:.55}.timeline-field-action{display:flex;align-items:stretch;gap:3px}.timeline-field-action>input,.timeline-field-action>select{min-width:0;flex:1}.timeline-field-action>button{width:28px;min-width:28px;padding:0}#alignmentDialog{width:min(520px,92vw);background:var(--vscode-editor-background);color:var(--vscode-foreground);border:1px solid var(--vscode-focusBorder)}</style>');
  page = page.replace('<div class="timeline-actions" id="compactFrameTools"><b>Selected AIR frame actions</b>', '<div class="timeline-actions" id="compactFrameTools"><b>Selected AIR frame actions</b><button id="compactOnion" data-air-proxy="onion" title="Cycle adjacent-frame onion skin: Off, 1, or 2 frames each side" aria-label="Onion: Off" data-ikm-action-icon="◉"><span data-ikm-action-label>Onion: Off</span></button><button id="openAlignmentLayers" title="Open exact-element Alignment Layers in the AIR browser" aria-label="Alignment layers" data-ikm-action-icon="✥"><span data-ikm-action-label>Alignment layers</span></button><button id="openAlignmentTool" title="Offset every element in one or more complete Actions" aria-label="Offset animations" data-ikm-action-icon="↩"><span data-ikm-action-label>Offset animations</span></button><button id="openIkemenCollisionTools" title="Open IKEMEN collision properties, indexed boxes, Dummy collision, overlap queries, transforms, rotation, and controller bridges" aria-label="Collision tools" data-ikm-action-icon="◆"><span data-ikm-action-label>Collision tools</span></button>')
    .replace('<label class="compact-action-field">Action number<input id="compactActionNumber"', '<div id="airOffsetCross" aria-label="Move selected frame offset"><button id="airOffsetUp" title="Move selected frame up one AIR unit" aria-label="Move up" data-ikm-action-icon="↑"><span data-ikm-action-label>Move up</span></button><button id="airOffsetLeft" title="Move selected frame left one AIR unit" aria-label="Move left" data-ikm-action-icon="←"><span data-ikm-action-label>Move left</span></button><button id="airOffsetDown" title="Move selected frame down one AIR unit" aria-label="Move down" data-ikm-action-icon="↓"><span data-ikm-action-label>Move down</span></button><button id="airOffsetRight" title="Move selected frame right one AIR unit" aria-label="Move right" data-ikm-action-icon="→"><span data-ikm-action-label>Move right</span></button></div><div class="timeline-actions" id="compactCollisionTools"><b>Contact box actions</b><button id="quickToggleClsn1" class="clsn1-tool" title="Show or hide Clsn1 attack boxes" aria-label="Toggle Clsn1" data-ikm-action-icon="1"><span data-ikm-action-label>Toggle Clsn1</span></button><button id="quickAddClsn1" class="clsn1-tool" title="Add one Clsn1 attack box to this frame" aria-label="Add Clsn1" data-ikm-action-icon="1+"><span data-ikm-action-label>Add Clsn1</span></button><button id="quickDefaultClsn1" class="clsn1-default-tool" title="Inspect the exact Clsn1Default owner or materialize a local Clsn1 block" aria-label="Clsn1 default" data-ikm-action-icon="D1"><span data-ikm-action-label>Clsn1 default</span></button><button id="quickToggleClsn2" class="clsn2-tool" title="Show or hide Clsn2 collision boxes" aria-label="Toggle Clsn2" data-ikm-action-icon="2"><span data-ikm-action-label>Toggle Clsn2</span></button><button id="quickAddClsn2" class="clsn2-tool" title="Add one Clsn2 collision box to this frame" aria-label="Add Clsn2" data-ikm-action-icon="2+"><span data-ikm-action-label>Add Clsn2</span></button><button id="quickDefaultClsn2" class="clsn2-default-tool" title="Inspect the exact Clsn2Default owner or materialize a local Clsn2 block" aria-label="Clsn2 default" data-ikm-action-icon="D2"><span data-ikm-action-label>Clsn2 default</span></button><button id="quickClearClsn1" type="button" class="danger-tool" hidden title="Clear Clsn1 boxes only on the selected ticks" aria-label="Clear Clsn1 on selected ticks" data-ikm-action-icon="1×"><span data-ikm-action-label>Clear Clsn1</span></button><button id="quickClearClsn2" type="button" class="danger-tool" hidden title="Clear Clsn2 boxes only on the selected ticks" aria-label="Clear Clsn2 on selected ticks" data-ikm-action-icon="2×"><span data-ikm-action-label>Clear Clsn2</span></button><button id="quickShowPush" class="push-tool" title="Open Push Box tools" aria-label="Push boxes" data-ikm-action-icon="Push"><span data-ikm-action-label>Push boxes</span></button><button id="quickDummy" class="dummy-tool" title="Open Nightly Dummy collision query and controller tools" aria-label="Dummy tools" data-ikm-action-icon="D"><span data-ikm-action-label>Dummy tools</span></button><button id="quickDeleteClsn" class="danger-tool" title="Delete the selected contact box after exact-source confirmation (Delete)" aria-label="Delete box" data-ikm-action-icon="✕"><span data-ikm-action-label>Delete box</span></button><button id="quickDeleteFrameClsn" title="Open tools to delete or replace all contact boxes on this frame" aria-label="Frame box tools" data-ikm-action-icon="⊠"><span data-ikm-action-label>Frame box tools</span></button><button id="quickDeleteActionClsn" title="Open tools for contact boxes across this animation" aria-label="Animation box tools" data-ikm-action-icon="⊗"><span data-ikm-action-label>Animation box tools</span></button><button id="quickSwitchClsnType" title="Convert the selected local Clsn1 boxes to Clsn2, or Clsn2 boxes to Clsn1" aria-label="Box type" data-ikm-action-icon="1⇄2"><span data-ikm-action-label>Box type</span></button><button id="quickSwitchClsnDefault" title="Convert the selected collision block between local and Default ownership" aria-label="Box ownership" data-ikm-action-icon="L⇄D"><span data-ikm-action-label>Box ownership</span></button><button id="quickCopyPreviousClsn" title="Copy both Clsn1 and Clsn2 boxes from the previous frame into this frame" aria-label="Copy previous boxes" data-ikm-action-icon="⧉"><span data-ikm-action-label>Copy previous boxes</span></button><button id="quickReuseClsn" title="Open tools to review matching sprite instances and reusable contact boxes" aria-label="Reuse boxes" data-ikm-action-icon="∞"><span data-ikm-action-label>Reuse boxes</span></button><span id="compactCollisionProvenance" class="muted"></span></div><div class="timeline-actions" id="compactReferenceTools"><b>Connected code</b><button id="quickAnimationReferences" title="Open exact and unresolved state/animation references" aria-label="Animation references" data-ikm-action-icon="Anim ↗"><span data-ikm-action-label>Animation references</span></button><button id="quickCollisionReferences" title="Open Code connections for the currently selected exact Clsn1 or Clsn2 box" aria-label="Open selected collision box Code connections" data-ikm-action-icon="Clsn ↗"><span data-ikm-action-label>Open selected collision box Code connections</span></button><button id="quickAirSource" title="Open this animation at its AIR source line" aria-label="Open AIR source" data-ikm-action-icon="AIR ↗"><span data-ikm-action-label>Open AIR source</span></button></div><label class="compact-action-field">Action number<input id="compactActionNumber"')
    .replace('</style>', '#airOffsetCross{display:grid;grid-template-columns:28px 28px 28px;grid-template-rows:28px 28px 28px;justify-content:start;gap:2px}#airOffsetCross button{width:28px;height:28px;padding:0}#airOffsetUp{grid-column:2;grid-row:1}#airOffsetLeft{grid-column:1;grid-row:2}#airOffsetRight{grid-column:3;grid-row:2}#airOffsetDown{grid-column:2;grid-row:3}#compactOffsetRow{grid-column:1/-1;display:grid;grid-template-columns:88px minmax(0,1fr) minmax(0,1fr);gap:6px;align-items:end;order:5}#compactOffsetRow>#airOffsetCross{grid-column:1;grid-row:1}#compactOffsetRow>label{min-width:0}#compactCollisionTools{order:6}#compactReferenceTools{order:8}.timeline-editor>.timeline-status{order:9!important}html[data-ikm-action-labels="icons"] #compactCollisionTools button[data-ikm-action-icon]{box-sizing:border-box;width:calc(32px * var(--ikemaker-control-scale,1))!important;height:calc(28px * var(--ikemaker-control-scale,1))!important;min-width:calc(32px * var(--ikemaker-control-scale,1))!important;max-width:calc(32px * var(--ikemaker-control-scale,1))!important;padding:0!important;display:inline-grid;place-items:center;font-size:calc(11px * var(--ikemaker-control-scale,1));font-weight:700}.clsn1-tool{border-color:#e34b52!important;color:#ff777d!important}.clsn1-default-tool{border-color:#d8b928!important;color:#ffe36a!important}.clsn2-tool{border-color:#377fd2!important;color:#6ca9ff!important}.clsn2-default-tool{border-color:#9562d8!important;color:#c69aff!important}.push-tool{border-color:#35a966!important;color:#62dc8d!important}.dummy-tool{border:1px dotted #b8bec7!important;color:#d5d9df!important}.danger-tool{border-color:var(--vscode-errorForeground)!important}#compactCollisionProvenance{flex-basis:100%;font-size:10px}#compactReferenceTools button{min-height:28px;padding:2px 6px;font-size:11px}</style>');
  page = page.replace('</style>', '#compactOffsetRow{grid-template-columns:88px minmax(0,1fr);grid-template-rows:auto auto;gap:4px 6px;align-items:start}#compactOffsetRow>#airOffsetCross{grid-column:1;grid-row:1/3}#compactOffsetRow>label{grid-column:2;min-width:0}#compactOffsetRow>label:nth-of-type(1){grid-row:1}#compactOffsetRow>label:nth-of-type(2){grid-row:2}</style>');
  page = page.replace('<select id="boxSelect" class="block"></select>', '<select id="boxSelect" class="block" multiple size="4" title="Ctrl-click the list to select more than one exact collision box"></select>')
    .replace("o.value=index;o.textContent=", "o.value=index;o.selected=edit.selectedSet.has(index);o.textContent=")
    .replace("if(edit.selected>=0)select.value=edit.selected;const box=", "const box=")
    .replace("function selectBox(index){if(!edit)return;clearCollisionEditReview();const value=Number(index);edit.selectedSet=new Set([value]);edit.selected=value;", "function selectBox(index,toggle=false){if(!edit)return;clearCollisionEditReview();const value=Number(index);if(toggle){if(edit.selectedSet.has(value)&&edit.selectedSet.size>1)edit.selectedSet.delete(value);else edit.selectedSet.add(value)}else edit.selectedSet=new Set([value]);edit.selected=value;")
    .replace("document.getElementById('boxSelect').onchange=e=>selectBox(e.target.value);", "document.getElementById('boxSelect').onchange=e=>{if(!edit)return;const values=[...e.target.selectedOptions].map(option=>Number(option.value));if(!values.length)return;edit.selectedSet=new Set(values);edit.selected=values.at(-1);edit.adding=false;edit.operation=null;clearCollisionEditReview();renderBoxEditor();draw()};")
    .replace("selectBox(picked.index);if(!edit.selectedSet.has(picked.index))", "selectBox(picked.index,e.ctrlKey||e.metaKey);if(!edit.selectedSet.has(picked.index))");
  page = page.replace('</script></body>', `
  const compactActionScroll=document.getElementById('compactActionScroll'),compactFrameScroll=document.getElementById('compactFrameScroll');
  const compactOffsetRow=document.createElement('div');compactOffsetRow.id='compactOffsetRow';const offsetPad=document.getElementById('airOffsetCross'),offsetXLabel=document.getElementById('timelineX').closest('label'),offsetYLabel=document.getElementById('timelineY').closest('label'),indexLabel=document.getElementById('timelineIndex').closest('label');indexLabel.after(compactOffsetRow);compactOffsetRow.append(offsetPad,offsetXLabel,offsetYLabel);const compactCollisionTools=document.getElementById('compactCollisionTools'),compactReferenceTools=document.getElementById('compactReferenceTools'),interpolationTools=document.getElementById('timelineInterpolateBlend').closest('fieldset');interpolationTools.after(compactCollisionTools,document.getElementById('compactFrameTools'),compactReferenceTools);const pushTypeControl=document.getElementById('pushType');if(pushPoseKeys.includes(saved.pushType))pushTypeControl.value=saved.pushType;let activePushType=pushTypeControl.value;document.getElementById('quickDummy').hidden=!model.dummyCollision.enabled;
  function updateCompactCollisionButtons(){const f=current(),show1=document.getElementById('clsn1').checked,show2=document.getElementById('clsn2').checked,showSize=pushOverlayChoice().poses.length>0;document.getElementById('quickToggleClsn1').classList.toggle('active',show1);document.getElementById('quickToggleClsn2').classList.toggle('active',show2);document.getElementById('quickShowPush').classList.toggle('active',showSize);document.getElementById('quickDefaultClsn1').classList.toggle('active',f?.clsn1Source==='default');document.getElementById('quickDefaultClsn2').classList.toggle('active',f?.clsn2Source==='default');const override=framePushOverride(),pose=pushTypeControl.value,base=(model.pushboxes||{})[pose],pushSource=override?'unplaced Size draft':base?(base.provenance||pose+'.sizebox'):'no '+pose+' Size source';const counts=document.body.hasAttribute('data-air-character-shell'),clsn1=counts&&f?(f.clsn1?.length||0)+' ('+f.clsn1Source+')':f?.clsn1Source,clsn2=counts&&f?(f.clsn2?.length||0)+' ('+f.clsn2Source+')':f?.clsn2Source;document.getElementById('compactCollisionProvenance').textContent=f?'Clsn1: '+clsn1+' · Clsn2: '+clsn2+' · Push: '+pushSource+' · '+pose+' preview pose.':'No AIR frame selected.';
    const compactCollisionCount = document.getElementById('compactCollisionCount');
    if (compactCollisionCount) compactCollisionCount.textContent = f
      ? 'Clsn1 ' + (f.clsn1?.length || 0) + ' · Clsn2 ' + (f.clsn2?.length || 0) : '';
  }
  function compactActionDisplay(item){if(!item)return{text:'',secondary:''};const full=actionLabel(item),plain=item.name||('Action '+item.number),suffix=full.startsWith(plain)?full.slice(plain.length):'';return item.authoredName?{text:item.authoredName+suffix,secondary:'Standard name: '+plain}:{text:full,secondary:''}}
  function applyCompactActionName(item){const input=document.getElementById('compactActionName'),display=compactActionDisplay(item);input.value=display.text;if(display.secondary){input.title=display.secondary;input.setAttribute('aria-description',display.secondary)}else{input.removeAttribute('title');input.removeAttribute('aria-description')}}
  function updateFollowingFrameAvailability() {
    const reason = sourceFrameRestriction('following') || (!current() || action.readOnly
      ? 'Select an authored AIR frame first.'
      : frameIndex >= action.frames.length - 1 ? 'There are no following frames in this animation.' : '');
    for (const id of ['timelineBatchOffset', 'timelineBatchTime', 'timelineBatchFlip', 'timelineBatchBlend', 'timelineBatchScale', 'timelineBatchAngle']) {
      setDisabledReason(id, Boolean(reason), reason);
    }
  }
  const actionRailCount = document.querySelector('[data-air-rail-count="action"]');
  const frameRailCount = document.querySelector('[data-air-rail-count="frame"]');
  function syncCompactAirControls() {
    const actionPosition = Math.max(0, model.actions.findIndex(item => action && item.number === action.number));
    const actionTotal = model.actions.length;
    const frameTotal = action?.frames.length || 0;
    const framePosition = Math.max(0, frameIndex);
    document.getElementById('compactActionNumber').value = action?.number ?? '';
    applyCompactActionName(action);
    compactActionScroll.max = Math.max(0, actionTotal - 1);
    compactActionScroll.value = actionPosition;
    compactFrameScroll.max = Math.max(0, frameTotal - 1);
    compactFrameScroll.value = framePosition;
    if (actionRailCount && frameRailCount) {
      const duration = action?.frames[framePosition]?.rawTime;
      const timing = duration === -1 && framePosition === frameTotal - 1
        ? 'hold' : Number.isInteger(duration) ? duration + (duration === 1 ? ' tick' : ' ticks') : '';
      actionRailCount.textContent = actionTotal ? (actionPosition + 1) + ' / ' + actionTotal : '0 / 0';
      frameRailCount.textContent = (frameTotal ? (framePosition + 1) + ' / ' + frameTotal : '0 / 0')
        + (timing ? ' · ' + timing : '');
      compactActionScroll.setAttribute('aria-valuetext', actionTotal ? 'Action ' + (actionPosition + 1) + ' of ' + actionTotal : 'No actions');
      compactFrameScroll.setAttribute('aria-valuetext', frameTotal
        ? 'Frame ' + (framePosition + 1) + ' of ' + frameTotal + (timing ? ', ' + timing : '') : 'No frames');
    }
    updateCompactCollisionButtons();
    updateFollowingFrameAvailability();
  }
  for(const button of document.querySelectorAll('[data-air-proxy]'))button.onclick=()=>document.getElementById(button.dataset.airProxy)?.click();
  compactActionScroll.oninput = event => {
    if (!navigationAllowed()) { syncCompactAirControls(); return; }
    const item = model.actions[Number(event.target.value)];
    document.getElementById('compactActionNumber').value = item?.number ?? '';
    applyCompactActionName(item);
  };
  compactActionScroll.onchange = event => {
    if (!navigationAllowed()) { syncCompactAirControls(); return; }
    const item = model.actions[Number(event.target.value)];
    if (item && item.number !== action?.number) selectAction(item.number);
  };
  compactFrameScroll.onchange=event=>{if(selectFrame(Number(event.target.value))===false)syncCompactAirControls()};
  const compactRenderStrip=renderStrip;renderStrip=()=>{compactRenderStrip();syncCompactAirControls()};
  const compactSelectAction=selectAction;selectAction=(...args)=>{const result=compactSelectAction(...args);syncCompactAirControls();return result};
  syncCompactAirControls();
  function applyToFollowing(properties,mode='set'){if(!allowFrameMutation('following'))return;if(!action||frameFormsDirty()){document.getElementById('timelineStatus').textContent='Wait for the current frame edit to finish before applying values forward.';return}const frames=action.frames.slice(frameIndex+1),batchTokens=frames.map(frame=>frame.batchToken).filter(Boolean);if(!batchTokens.length){document.getElementById('timelineStatus').textContent='There are no following frames in this animation.';return}vscode.postMessage({type:'applyFollowingFrameProperties',action:action.number,frameIndex,batchTokens,properties,mode})}
  document.getElementById('timelineBatchOffset').onclick=()=>applyToFollowing([{property:'x',value:document.getElementById('timelineX').value},{property:'y',value:document.getElementById('timelineY').value}]);
  document.getElementById('timelineBatchTime').onclick=()=>applyToFollowing([{property:'time',value:document.getElementById('timelineTime').value}]);
  document.getElementById('timelineBatchFlip').onclick=()=>applyToFollowing([{property:'flags',value:document.getElementById('timelineFlags').value}]);
  document.getElementById('timelineBatchBlend').onclick=()=>applyToFollowing([{property:'blend',value:document.getElementById('timelineBlend').value}]);
  document.getElementById('timelineBatchScale').onclick=()=>applyToFollowing([{property:'scaleX',value:document.getElementById('timelineScaleX').value},{property:'scaleY',value:document.getElementById('timelineScaleY').value}]);
  document.getElementById('timelineBatchAngle').onclick=()=>applyToFollowing([{property:'angle',value:document.getElementById('timelineAngle').value}]);
  const alignmentDialog=document.getElementById('alignmentDialog'),alignmentActions=document.getElementById('alignmentActions');
  document.getElementById('openAlignmentTool').onclick=()=>{alignmentActions.textContent='';for(const item of model.actions.filter(candidate=>!candidate.readOnly)){const option=document.createElement('option');option.value=String(item.number);option.textContent=actionLabel(item);option.selected=item.number===action?.number;alignmentActions.append(option)}alignmentDialog.showModal()};
  document.getElementById('openAlignmentLayers').onclick=()=>vscode.postMessage({type:'openAlignmentLayers',action:action?.number,elementIndex:frameIndex});
  document.getElementById('alignmentClear').onclick=()=>{for(const option of alignmentActions.options)option.selected=false};document.getElementById('alignmentAll').onclick=()=>{for(const option of alignmentActions.options)option.selected=true};document.getElementById('alignmentInvert').onclick=()=>{for(const option of alignmentActions.options)option.selected=!option.selected};document.getElementById('alignmentClose').onclick=()=>alignmentDialog.close();document.getElementById('alignmentApply').onclick=()=>{const actions=[...alignmentActions.selectedOptions].map(option=>Number(option.value));if(!actions.length){document.getElementById('timelineStatus').textContent='Select at least one animation to align.';return}alignmentDialog.close();vscode.postMessage({type:'alignActions',actions,x:document.getElementById('alignmentX').value,y:document.getElementById('alignmentY').value})};
  function nudgeFrameOffset(dx,dy){if(!allowFrameMutation())return;if(!action||(frameFormsDirty()&&!frameAutoTimer)){document.getElementById('timelineStatus').textContent='Wait for the current frame edit to finish before moving its offset.';return}const x=document.getElementById('timelineX'),y=document.getElementById('timelineY');x.value=String((Number(x.value)||0)+dx);y.value=String((Number(y.value)||0)+dy);document.getElementById('frameX').value=x.value;document.getElementById('frameY').value=y.value;queueFrameAutoApply('timeline')}
  document.getElementById('airOffsetUp').onclick=()=>nudgeFrameOffset(0,-1);document.getElementById('airOffsetLeft').onclick=()=>nudgeFrameOffset(-1,0);document.getElementById('airOffsetDown').onclick=()=>nudgeFrameOffset(0,1);document.getElementById('airOffsetRight').onclick=()=>nudgeFrameOffset(1,0);
  function allowStandaloneCollisionTools(){
    if(model.sourceKind!=='stage')return true;
    document.getElementById('timelineStatus').textContent=stageCollisionToolsReason();
    return false;
  }
  function stageCollisionToolsReason(){return'Use Canvas actions to review Stage collision boxes in the owning DEF.'}
  function openCompactCollisionTools(label,group='clsn1'){if(!allowStandaloneCollisionTools())return;document.getElementById('timelineStatus').textContent=label+' opened in the exact AIR collision tools.';vscode.postMessage({type:'openCollisionBrowser',action:action?.number,elementIndex:frameIndex,collisionGroup:group,collisionSlot:0,collisionMode:'properties'})}
  document.getElementById('openIkemenCollisionTools').onclick=()=>openCompactCollisionTools('IKEMEN collision properties');
  document.getElementById('quickToggleClsn1').onclick=()=>{const control=document.getElementById('clsn1');control.checked=!control.checked;control.dispatchEvent(new Event('change',{bubbles:true}));updateCompactCollisionButtons()};
  document.getElementById('quickAddClsn1').onclick=()=>{switchRightPanel('collisionPanel');document.getElementById('editKind').value='clsn1';requestCollisionEditSeed('clsn1','append-next','add')};
  document.getElementById('quickDefaultClsn1').onclick=()=>{switchRightPanel('collisionPanel');document.getElementById('editKind').value='clsn1';requestCollisionEditSeed('clsn1',0,'begin');document.getElementById('timelineStatus').textContent='Resolving the exact Clsn1 or Clsn1Default owner before editing.'};
  document.getElementById('quickToggleClsn2').onclick=()=>{const control=document.getElementById('clsn2');control.checked=!control.checked;control.dispatchEvent(new Event('change',{bubbles:true}));updateCompactCollisionButtons()};
  document.getElementById('quickAddClsn2').onclick=()=>{switchRightPanel('collisionPanel');document.getElementById('editKind').value='clsn2';requestCollisionEditSeed('clsn2','append-next','add')};
  for (const [id, groupKey] of [['quickClearClsn1','clsn1'],['quickClearClsn2','clsn2']]) {
    document.getElementById(id).onclick=()=>{
      if(!tickEdit?.active()||!tickEdit.allowCollision(groupKey,'clear'))return;
      requestCollisionEditSeed(groupKey,0,'clear');
    };
  }
  document.getElementById('quickDefaultClsn2').onclick=()=>{switchRightPanel('collisionPanel');document.getElementById('editKind').value='clsn2';requestCollisionEditSeed('clsn2',0,'begin');document.getElementById('timelineStatus').textContent='Resolving the exact Clsn2 or Clsn2Default owner before editing.'};
  pushTypeControl.onchange=()=>{
    if(edit?.kind==='size'&&(edit.dirty||editRequests.busy())){pushTypeControl.value=activePushType;navigationAllowed();return}
    if(edit?.kind==='size'){edit=null;editDrag=null;canvas.classList.remove('editing');renderBoxEditor()}
    activePushType=pushTypeControl.value;saveAirView({pushType:activePushType});updatePushInfo();updateCompactCollisionButtons();draw();
  };document.getElementById('quickShowPush').onclick=openPushTools;
  document.getElementById('quickDummy').onclick=()=>{if(!model.dummyCollision.enabled)return;switchRightPanel('rulesPanel');document.getElementById('bridgeKind').value='clsnvar';document.getElementById('bridgeGroup').value='Dummy';updateBridge();document.getElementById('timelineStatus').textContent='Dummy is Nightly-only logic collision. It is not an AIR attack, hurt, or push rectangle.'};
  document.getElementById('quickDeleteClsn').onclick=()=>{if(!allowStandaloneCollisionTools())return;switchRightPanel('collisionPanel');if(edit&&edit.kind!=='size'&&Number.isInteger(edit.selected)){requestSelectedCollisionDelete()}else document.getElementById('editStatus').textContent='Select an exact Clsn1 or Clsn2 box on the canvas, then use this delete action again.'};
  function requestCollisionConversion(conversion){if(!allowStandaloneCollisionTools())return;if(!action||!edit||!['clsn1','clsn2'].includes(edit.kind)||edit.dirty||collisionEditPreparePending||editRequests.busy()){switchRightPanel('collisionPanel');document.getElementById('editStatus').textContent='Select one or more exact Clsn1/Clsn2 boxes and finish any pending edit before conversion.';return}const slots=[...edit.selectedSet].map(index=>edit.records?.[index]?.slot??edit.records?.[index]?.index).filter(Number.isSafeInteger);if(!slots.length){document.getElementById('editStatus').textContent='Select at least one exact collision box first.';return}document.getElementById('timelineStatus').textContent='Preparing reviewed collision conversion…';vscode.postMessage({type:'convertCollision',conversion,action:action.number,elementIndex:frameIndex,groupKey:edit.kind,slots})}
  document.getElementById('quickDeleteFrameClsn').onclick=()=>openCompactCollisionTools('Current-frame contact-box actions');document.getElementById('quickDeleteActionClsn').onclick=()=>openCompactCollisionTools('Current-animation contact-box actions');document.getElementById('quickSwitchClsnType').onclick=()=>requestCollisionConversion('group');document.getElementById('quickSwitchClsnDefault').onclick=()=>requestCollisionConversion('ownership');document.getElementById('quickCopyPreviousClsn').onclick=()=>{if(!allowStandaloneCollisionTools())return;if(!action||frameIndex<1){document.getElementById('timelineStatus').textContent='This is the first frame; there is no previous frame to copy contact boxes from.';return}document.getElementById('timelineStatus').textContent='Copying Clsn1 and Clsn2 boxes from frame '+frameIndex+'…';vscode.postMessage({type:'copyPreviousCollisions',action:action.number,elementIndex:frameIndex})};document.getElementById('quickReuseClsn').onclick=()=>openCompactCollisionTools('Reusable contact-box actions');
  document.getElementById('quickAnimationReferences').onclick=()=>document.getElementById('openAnimationReferences').click();document.getElementById('quickCollisionReferences').onclick=()=>{const record=selectedIndexedRecord();if(!record){document.getElementById('timelineStatus').textContent='Select an exact Clsn1 or Clsn2 box first.';return}vscode.postMessage({type:'openCollisionBrowser',action:action?.number,elementIndex:frameIndex,collisionGroup:indexedGroup.toLowerCase(),collisionSlot:record.index,view:'references',referenceView:'collision'})};document.getElementById('quickAirSource').onclick=()=>document.getElementById('timelineOpenSource').click();updateCompactCollisionButtons();
  let keyboardCollisionDeletePending=false,collisionBoxClipboard=null,collisionClipboardPending=false;
  function collisionClipboardSelection(){if(!edit||!['clsn1','clsn2'].includes(edit.kind)||!edit.selectedSet?.size)return null;const indices=[...edit.selectedSet].filter(index=>Number.isSafeInteger(index)&&edit.boxes?.[index]&&edit.records?.[index]).sort((a,b)=>a-b),boxes=indices.map(index=>normalized(edit.boxes[index]).map(value=>Math.round(value))),slots=indices.map(index=>Number(edit.records[index].slot??edit.records[index].index));if(!indices.length||slots.some(slot=>!Number.isSafeInteger(slot)))return null;return{kind:edit.kind,boxes,slots}}
  function copyCollisionSelection(){const payload=collisionClipboardSelection();if(!payload){document.getElementById('editStatus').textContent='Select one or more Clsn1 or Clsn2 boxes first.';return false}collisionBoxClipboard={kind:payload.kind,boxes:payload.boxes.map(rect=>[...rect])};const label=payload.kind==='clsn1'?'Clsn1':'Clsn2',message='Copied '+payload.boxes.length+' selected '+label+' box'+(payload.boxes.length===1?'':'es')+'.';document.getElementById('editStatus').textContent=message;document.getElementById('timelineStatus').textContent=message;return true}
  function cutCollisionSelection(){const payload=collisionClipboardSelection();if(!payload){document.getElementById('editStatus').textContent='Select one or more Clsn1 or Clsn2 boxes first.';return}if(action?.readOnly||sourceFrameRestriction()||edit?.dirty||collisionEditPreparePending||editRequests.busy()||collisionClipboardPending){document.getElementById('editStatus').textContent='Finish the pending collision edit before cutting selected boxes.';return}collisionBoxClipboard={kind:payload.kind,boxes:payload.boxes.map(rect=>[...rect])};collisionClipboardPending=true;vscode.postMessage({type:'collisionClipboardMutation',mode:'cut',action:action.number,elementIndex:frameIndex,groupKey:payload.kind,boxes:payload.boxes,slots:payload.slots})}
  function pasteCollisionSelection(){if(!collisionBoxClipboard){document.getElementById('editStatus').textContent='Copy or cut one or more collision boxes first.';return}if(!action||action.readOnly||sourceFrameRestriction()||edit?.dirty||collisionEditPreparePending||editRequests.busy()||collisionClipboardPending){document.getElementById('editStatus').textContent='Finish the pending collision edit before pasting boxes.';return}collisionClipboardPending=true;vscode.postMessage({type:'collisionClipboardMutation',mode:'paste',action:action.number,elementIndex:frameIndex,groupKey:collisionBoxClipboard.kind,boxes:collisionBoxClipboard.boxes})}
  addEventListener('message',event=>{const message=event.data;if(message.type==='collisionConversionResult'){document.getElementById('timelineStatus').textContent=message.message||'Collision conversion finished.';if(message.applied){edit=null;editDrag=null;renderCollisionOwnership();renderBoxEditor();draw()}}if(message.type==='copyPreviousCollisionsResult'){document.getElementById('timelineStatus').textContent=message.message||'Previous-frame contact boxes copied.'}if(message.type==='collisionClipboardMutationResult'){collisionClipboardPending=false;document.getElementById('timelineStatus').textContent=message.message||'Collision-box clipboard operation finished.';if(message.applied){edit=null;editDrag=null;renderCollisionOwnership();renderBoxEditor();draw()}}if(message.type==='error'&&message.operation==='collisionClipboardMutation')collisionClipboardPending=false;if(message.type==='collisionEditReview'&&keyboardCollisionDeletePending){keyboardCollisionDeletePending=false;if(message.available)document.getElementById('applyReviewedCollisionEdit').click()}});
  canvas.tabIndex=0;canvas.setAttribute('aria-label','AIR sprite and collision-box canvas');canvas.addEventListener('pointerdown',()=>canvas.focus());
  function collisionHandleCursor(hit){if(!hit)return edit?'crosshair':'grab';if(hit.mode==='move')return'move';if(hit.mode==='edge')return hit.edge==='left'||hit.edge==='right'?'ew-resize':'ns-resize';if(hit.mode==='corner')return hit.corner===0||hit.corner===2?'nwse-resize':'nesw-resize';return'crosshair'}
  canvas.addEventListener('pointermove',event=>{if(pointer!==null||!edit||!Number.isInteger(edit.selected))return;const hit=boxHit(edit.boxes[edit.selected],localPoint(event),7/zoom);canvas.style.cursor=hit?.mode==='move'?'grab':collisionHandleCursor(hit)});canvas.addEventListener('pointerleave',()=>{if(pointer===null)canvas.style.cursor=''});
  document.addEventListener('keydown',event=>{if(event.target!==canvas||event.altKey||!(event.ctrlKey||event.metaKey))return;const key=event.key.toLowerCase();if(!['c','x','v'].includes(key))return;if(key!=='v'&&!collisionClipboardSelection())return;event.preventDefault();event.stopImmediatePropagation();if(key==='c')copyCollisionSelection();else if(key==='x')cutCollisionSelection();else pasteCollisionSelection()},true);
  document.addEventListener('keydown',event=>{if(event.target!==canvas||event.ctrlKey||event.metaKey||event.altKey||!edit||edit.kind==='size'||!edit.selectedSet.size)return;const key=event.key.toLowerCase();if(!['delete','1','2','d'].includes(key))return;event.preventDefault();event.stopImmediatePropagation();if(key==='delete'){if(edit.selectedSet.size!==1){document.getElementById('editStatus').textContent='Delete one selected contact box at a time.';return}keyboardCollisionDeletePending=!tickEdit?.active();requestSelectedCollisionDelete();return}if(key==='1'){if(edit.kind==='clsn2')requestCollisionConversion('group');return}if(key==='2'){if(edit.kind==='clsn1')requestCollisionConversion('group');return}requestCollisionConversion('ownership')},true);
  </script></body>`);
  page = page.replace('<div class="coords"><input id="boxX1" type="number" title="X1"><input id="boxY1" type="number" title="Y1"><input id="boxX2" type="number" title="X2"><input id="boxY2" type="number" title="Y2"></div>', '<div class="coords" aria-label="Selected collision box coordinates"><label>X1<input id="boxX1" type="number" step="1" title="Left edge X coordinate"></label><label>Y1<input id="boxY1" type="number" step="1" title="Top edge Y coordinate"></label><label>X2<input id="boxX2" type="number" step="1" title="Right edge X coordinate"></label><label>Y2<input id="boxY2" type="number" step="1" title="Bottom edge Y coordinate"></label></div><p class="muted">Drag a corner to resize two sides, drag an edge handle to resize one side, or drag inside the selected box to move it.</p>')
    .replace('</style>', '.coords label{display:grid;gap:2px;font-size:10px}.coords label input{width:100%}</style>');
  page = page.replace('<h3>Animation element', '<h3>Animation frame');
  page = page.replace('<button id="play">Play</button>', '<button id="play">Play</button><button id="onion" title="Show adjacent AIR elements behind the current frame without changing source">Onion: Off</button>')
    .replace("vscode.postMessage({type:'frame',requestId,frame:f,layers:selected,paletteIndex,followSpritePalette});", "vscode.postMessage({type:'frame',requestId,frame:f,layers:selected,paletteIndex,followSpritePalette,navigationSelection:currentAirSourceReturn(),onion:onionDepth?{action:action.number,frameIndex,depth:onionDepth}:null});")
    .replace('function drawSprite(entry,f){ctx.save();', 'function drawSprite(entry,f){ctx.save();ctx.globalAlpha=Number.isFinite(entry.opacity)?entry.opacity:1;')
    .replace('const picture=airVisual.sample(action,frameIndex,visualClock.elapsed());[...images.values()].filter(e=>e.order<0)', 'const picture=airVisual.sample(action,frameIndex,visualClock.elapsed());[...images.values()].filter(e=>e.onion).sort((a,b)=>Math.abs(b.relative)-Math.abs(a.relative)).forEach(e=>drawSprite(e,e.frame));[...images.values()].filter(e=>!e.onion&&e.order<0)')
    .replace('[...images.values()].filter(e=>e.order>=0&&e.slot!==0)', '[...images.values()].filter(e=>!e.onion&&e.order>=0&&e.slot!==0)');
  page = page.replace('</script></body>', `function updateOnionButton(){const button=document.getElementById('onion'),compact=document.getElementById('compactOnion'),active=onionDepth>0,title=active?'Showing up to '+onionDepth+' prior and next elements. Click to cycle Off, 1, 2.':'Show adjacent AIR elements behind the current frame without changing source';button.textContent=active?'Onion: '+onionDepth:'Onion: Off';button.classList.toggle('active',active);button.title=title;if(compact){compact.dataset.ikmActionIcon=active?'◉'+onionDepth:'◉';const caption=compact.querySelector('[data-ikm-action-label]');caption.textContent=button.textContent;compact.setAttribute('aria-label',caption.textContent);compact.classList.toggle('active',active);compact.title=title}}document.getElementById('onion').onclick=()=>{onionDepth=(onionDepth+1)%3;updateOnionButton();saveAirView();requestFrame()};updateOnionButton();</script></body>`);
  page = page.replace("if(m.type==='thumbnails'){if(m.paletteGeneration!==(thumbs.generation||0)||m.actionNumber!==action?.number)return;for(const item of m.items||[])thumbs.set(item.frame,item.dataUri);renderStripImages();return}if(m.type==='images')acceptFrameImages(m)});", "if(m.type==='thumbnails'){if(m.paletteGeneration!==(thumbs.generation||0)||m.actionNumber!==action?.number)return;for(const item of m.items||[])thumbs.set(item.frame,item.dataUri);renderStripImages();return}if(m.type==='alignmentLayersPreview'){acceptAlignmentImages(m);return}if(m.type==='images')acceptFrameImages(m)});")
    .replace('function acceptFrameImages(m){', "function acceptAlignmentImages(m){const compositionHash=String(m.compositionHash||'');alignmentCompositionHash=compositionHash;const next=new Map(),items=Array.isArray(m.items)?m.items:[];let pending=items.length;if(!pending){if(alignmentCompositionHash===compositionHash){alignmentImages=next;draw()}return}const ready=(item,img)=>{if(alignmentCompositionHash!==compositionHash)return;if(img)next.set(item.slot,{...item,image:img});if(!--pending&&alignmentCompositionHash===compositionHash){alignmentImages=next;draw()}};for(const item of items){if(imageCache.has(item.cacheKey)){ready(item,imageCache.get(item.cacheKey));continue}const img=new Image();img.onload=async()=>{try{await img.decode();if(alignmentCompositionHash!==compositionHash)return;imageCache.set(item.cacheKey,img);ready(item,img)}catch{ready(item,null)}};img.onerror=()=>ready(item,null);img.src=item.dataUri}}function acceptFrameImages(m){");
  page = page.replace('</style>', '#pushPoseBar{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px;padding:4px 10px;border-top:1px solid var(--vscode-panel-border);font-size:11px}#pushPoseBar label{display:inline-flex;align-items:center;gap:3px;white-space:nowrap}#pushPoseBar input{margin:0}#pushPoseBar button{white-space:nowrap}#pushPoseBar .muted{min-width:0;overflow-wrap:anywhere}</style>');
  const collisionAppearanceHtml = `<fieldset id="collisionAppearanceControls" class="collision-appearance" tabindex="-1"><legend>Collision appearance</legend><div class="appearance-row"><span>Opacity</span><input id="collisionOpacity" type="range" min="10" max="100" value="100"><input id="collisionOpacityValue" type="number" min="10" max="100" value="100" aria-label="Collision opacity percent"></div><div class="appearance-row"><span>Line width</span><input id="collisionLineWidth" type="range" min="1" max="8" step="0.5" value="1"><input id="collisionLineWidthValue" type="number" min="1" max="8" step="0.5" value="1" aria-label="Collision line width"></div><label class="block"><input id="collisionScaleWidth" type="checkbox"> Scale line width with zoom</label><div class="appearance-colors"><label>Clsn1<input id="collisionColorClsn1" type="color" value="#ff3b45"></label><label>Clsn1Default<input id="collisionColorClsn1Default" type="color" value="#ffd84a"></label><label>Clsn2<input id="collisionColorClsn2" type="color" value="#3d8dff"></label><label>Clsn2Default<input id="collisionColorClsn2Default" type="color" value="#b26cff"></label><label>Push / Size<input id="collisionColorPush" type="color" value="#35d06f"></label><label>Selected boxes / handles<input id="collisionColorSelected" type="color" value="#ffffff"></label><label>Active / hovered boxes<input id="collisionColorActive" type="color" value="#ffffff"></label></div><button id="resetCollisionAppearance" type="button">Reset appearance</button><p class="muted">These settings affect only the preview. Fixed line width stays readable while zooming; enable scaling when the outline should grow with the sprite.</p></fieldset>`;
  page = page.replace('<label class="block"><input id="fillBoxes" type="checkbox" checked> Translucent fill</label><div class="legend">', '<label class="block"><input id="fillBoxes" type="checkbox" checked> Translucent fill</label>'+collisionAppearanceHtml+'<div class="legend">')
    .replace('<span class="swatch" style="background:#ff3b45"></span><span>Clsn1 element</span><span class="swatch" style="background:#ffd84a"></span><span>Clsn1Default</span><span class="swatch" style="background:#3d8dff"></span><span>Clsn2 element</span><span class="swatch" style="background:#b26cff"></span><span>Clsn2Default</span>', '<span id="legendClsn1" class="swatch" style="background:#ff3b45"></span><span>Clsn1 element</span><span id="legendClsn1Default" class="swatch" style="background:#ffd84a"></span><span>Clsn1Default</span><span id="legendClsn2" class="swatch" style="background:#3d8dff"></span><span>Clsn2 element</span><span id="legendClsn2Default" class="swatch" style="background:#b26cff"></span><span>Clsn2Default</span>')
    .replace("function drawBoxes(boxes,color,f,options={}){if(!boxes.length)return;const ox=canvas.width/2+panX,oy=canvas.height/2+panY;ctx.save();ctx.translate(ox,oy);ctx.scale(zoom,zoom);ctx.lineWidth=Math.max(1,1/zoom);ctx.strokeStyle=color;ctx.fillStyle=color+'30';ctx.setLineDash((options.dash||[]).map(v=>v/zoom));if(options.scale)ctx.scale(options.scale[0],options.scale[1]);if(options.angle)ctx.rotate(options.angle*Math.PI/180);for(const b of boxes){const x=Math.min(b[0],b[2]),y=Math.min(b[1],b[3]),w=Math.abs(b[2]-b[0]),h=Math.abs(b[3]-b[1]);if((options.fill!==false)&&document.getElementById('fillBoxes').checked)ctx.fillRect(x,y,w,h);ctx.strokeRect(x,y,w,h)}ctx.restore()}", "function drawBoxes(boxes,color,f,options={}){if(!boxes.length)return;const appearance=collisionAppearance(),ox=canvas.width/2+panX,oy=canvas.height/2+panY;ctx.save();ctx.translate(ox,oy);ctx.scale(zoom,zoom);ctx.lineWidth=appearance.scaleWithZoom?appearance.lineWidth:appearance.lineWidth/zoom;ctx.strokeStyle=color;ctx.fillStyle=color;ctx.setLineDash((options.dash||[]).map(v=>v/zoom));if(options.scale)ctx.scale(options.scale[0],options.scale[1]);if(options.angle)ctx.rotate(options.angle*Math.PI/180);for(const b of boxes){const x=Math.min(b[0],b[2]),y=Math.min(b[1],b[3]),w=Math.abs(b[2]-b[0]),h=Math.abs(b[3]-b[1]);if((options.fill!==false)&&document.getElementById('fillBoxes').checked){ctx.globalAlpha=appearance.opacity*.19;ctx.fillRect(x,y,w,h)}ctx.globalAlpha=appearance.opacity;ctx.strokeRect(x,y,w,h)}ctx.restore()}")
    .replace("if(document.getElementById('clsn1').checked)drawBoxes(c1,s1==='default'?'#ffd84a':'#ff3b45',f);if(document.getElementById('clsn2').checked)drawBoxes(c2,s2==='default'?'#b26cff':'#3d8dff',f);", "const appearance=collisionAppearance();if(document.getElementById('clsn1').checked)drawBoxes(c1,s1==='default'?appearance.colors.clsn1Default:appearance.colors.clsn1,f);if(document.getElementById('clsn2').checked)drawBoxes(c2,s2==='default'?appearance.colors.clsn2Default:appearance.colors.clsn2,f);")
    ;
  page = page.replace('</script></body>', `const collisionAppearanceDefaults={opacity:1,lineWidth:1,scaleWithZoom:false,colors:{clsn1:'#ff3b45',clsn1Default:'#ffd84a',clsn2:'#3d8dff',clsn2Default:'#b26cff',push:'#35d06f',selected:'#ffffff',active:'#ffffff'}};function collisionAppearance(){const clamp=(value,min,max,fallback)=>{const number=Number(value);return Number.isFinite(number)?Math.max(min,Math.min(max,number)):fallback},hex=(id,fallback)=>{const value=String(document.getElementById(id)?.value||'');return /^#[0-9a-f]{6}$/i.test(value)?value:fallback};return{opacity:clamp(document.getElementById('collisionOpacityValue')?.value,10,100,100)/100,lineWidth:clamp(document.getElementById('collisionLineWidthValue')?.value,1,8,1),scaleWithZoom:document.getElementById('collisionScaleWidth')?.checked===true,colors:{clsn1:hex('collisionColorClsn1','#ff3b45'),clsn1Default:hex('collisionColorClsn1Default','#ffd84a'),clsn2:hex('collisionColorClsn2','#3d8dff'),clsn2Default:hex('collisionColorClsn2Default','#b26cff'),push:hex('collisionColorPush','#35d06f'),selected:hex('collisionColorSelected','#ffffff'),active:hex('collisionColorActive','#ffffff')}}}function persistCollisionAppearance(value){saveAirView({collisionAppearance:value});vscode.postMessage({type:'saveCollisionAppearance',value})}function applyCollisionAppearance(value,persist=true){const source=value&&typeof value==='object'?value:collisionAppearanceDefaults,opacity=Math.round(Math.max(.1,Math.min(1,Number(source.opacity)||1))*100),lineWidth=Math.max(1,Math.min(8,Number(source.lineWidth)||1)),colors={...collisionAppearanceDefaults.colors,...(source.colors||{})};document.getElementById('collisionOpacity').value=String(opacity);document.getElementById('collisionOpacityValue').value=String(opacity);document.getElementById('collisionLineWidth').value=String(lineWidth);document.getElementById('collisionLineWidthValue').value=String(lineWidth);document.getElementById('collisionScaleWidth').checked=source.scaleWithZoom===true;for(const [name,id] of Object.entries({clsn1:'collisionColorClsn1',clsn1Default:'collisionColorClsn1Default',clsn2:'collisionColorClsn2',clsn2Default:'collisionColorClsn2Default',push:'collisionColorPush',selected:'collisionColorSelected',active:'collisionColorActive'}))document.getElementById(id).value=/^#[0-9a-f]{6}$/i.test(colors[name])?colors[name]:collisionAppearanceDefaults.colors[name];for(const [name,id] of Object.entries({clsn1:'legendClsn1',clsn1Default:'legendClsn1Default',clsn2:'legendClsn2',clsn2Default:'legendClsn2Default'}))document.getElementById(id).style.background=document.getElementById({clsn1:'collisionColorClsn1',clsn1Default:'collisionColorClsn1Default',clsn2:'collisionColorClsn2',clsn2Default:'collisionColorClsn2Default'}[name]).value;if(persist)persistCollisionAppearance(collisionAppearance());draw()}function bindCollisionPair(rangeId,numberId){const range=document.getElementById(rangeId),number=document.getElementById(numberId),sync=event=>{const source=event.currentTarget,target=source===range?number:range;target.value=source.value;applyCollisionAppearance(collisionAppearance())};range.oninput=sync;number.oninput=sync}bindCollisionPair('collisionOpacity','collisionOpacityValue');bindCollisionPair('collisionLineWidth','collisionLineWidthValue');for(const id of ['collisionScaleWidth','collisionColorClsn1','collisionColorClsn1Default','collisionColorClsn2','collisionColorClsn2Default','collisionColorPush','collisionColorSelected','collisionColorActive'])document.getElementById(id).oninput=()=>applyCollisionAppearance(collisionAppearance());document.getElementById('resetCollisionAppearance').onclick=()=>applyCollisionAppearance(collisionAppearanceDefaults);const initialCollisionAppearance=model.collisionAppearanceConfigured?model.collisionAppearance:(saved.collisionAppearance||model.collisionAppearance||collisionAppearanceDefaults);applyCollisionAppearance(initialCollisionAppearance,false);if(!model.collisionAppearanceConfigured&&saved.collisionAppearance)persistCollisionAppearance(collisionAppearance());window.addEventListener('message',event=>{const message=event.data;if(message.type!=='collisionAppearancePreferenceChanged')return;applyCollisionAppearance(message.value,false);saveAirView({collisionAppearance:collisionAppearance()});if(typeof syncCollisionAppearanceDialog==='function')syncCollisionAppearanceDialog();const status=document.getElementById('appearanceDialogStatus');if(status)status.textContent='Collision appearance saved and synchronized across AIR viewers.'});</script></body>`);
  page = page.replace('</script></body>', `window.addEventListener('message',event=>{const message=event.data;if(message.type!=='error'||message.operation!=='saveCollisionAppearance')return;const status=document.getElementById('appearanceDialogStatus');if(status)status.textContent=message.message||'Collision appearance could not be remembered.'});</script></body>`);
  page = page.replace('Changes update the AIR file and support VS Code Undo.', 'Changes apply to the open AIR document and support VS Code Undo. Use Save AIR to write the complete document to disk.');
  // These controls must exist before destination styling rewrites their
  // anchor buttons. Their client bindings run during startup; a missing
  // control would stop the AIR model before any animation can render.
  page = page.replace(
    '<button id="experience" title="Configure expanded or compact explanations for SFF, AIR, SND, and palette work">',
    `${launchControlsHtml(stageSource ? 'stage' : 'air', stageHeaderOptions)}<button id="experience" title="Configure expanded or compact explanations for SFF, AIR, SND, and palette work">`
  ).replace(
    '<button id="openSff">Open SFF</button><button id="airText">Animation AIR Text</button><button id="airSource">Open AIR Text Editor</button>',
    '<button id="openSff">Open SFF</button><button id="airText">Animation AIR Text</button><button id="airSource">Open AIR Text Editor</button><button id="gifToAir" title="Deliberately create or replace one AIR action from a GIF frame sequence; this is separate from SFF intake">GIF → AIR…</button><button id="actionLog" title="Open the editable AIR action log; use Refresh AIR Action Log to regenerate entries">AIR Log</button>'
  );
  page = page.replace('<button id="experience"', '<button data-ikemen-destination="help" id="experience"')
    .replace('<select id="palette" title="Temporary current-frame preview while Follow is on; turn Follow off to carry this palette across frames">', '<button id="exportActionSequence" title="Export every element in the selected AIR Action as ordered PNG files plus an exact timing and provenance manifest">Export Animation PNGs…</button><select id="palette" title="Temporary current-frame preview while Follow is on; turn Follow off to carry this palette across frames">')
    .replace('<button id="palFx">', '<button data-ikemen-destination="palette" id="palFx">')
    .replace('<button id="openSff">', '<button data-ikemen-destination="sff" id="openSff">')
    .replace('<button id="airSource">', '<button data-ikemen-destination="code" id="airSource">')
    .replace('<button id="goCode">', '<button data-ikemen-destination="code" id="goCode">')
    .replace('<button id="goClsn1">', '<button data-ikemen-destination="code" id="goClsn1">')
    .replace('<button id="goClsn2">', '<button data-ikemen-destination="code" id="goClsn2">')
    .replace('<button id="timelineOpenSource">', '<button data-ikemen-destination="code" id="timelineOpenSource">');
  page = page.replace("document.getElementById('exportPreview').onclick=exportPreview;applyProofBackground(false);", "document.getElementById('exportPreview').onclick=exportPreview;document.getElementById('exportActionSequence').onclick=()=>{if(action)vscode.postMessage({type:'exportActionSequence',action:action.number,paletteIndex:followSpritePalette?null:paletteValue(current()?.group,false),sourceFingerprint:model.sourceFingerprint})};applyProofBackground(false);");
  page = page.replace('actionThumbs=new Map(),selectedActions=new Set(saved.selectedActions||[])', "actionThumbs=new Map(),sameAir=saved.airPath===model.airPath&&saved.sffPath===model.sffPath&&saved.sourceFingerprint===model.sourceFingerprint&&(saved.sessionActiveOwnerDef||'')===(model.sessionActiveOwnerDef||'')&&(saved.sessionActiveOwnerHash||'')===(model.sessionActiveOwnerHash||'')&&(saved.uiOwner||'')===(model.uiOwner||'')&&(saved.uiOwnerHash||'')===(model.uiOwnerHash||''),selectedActions=new Set(sameAir?(saved.selectedActions||[]):[])")
    .replace("function requestActionDeletion(){if(!selectedActions.size){document.getElementById('error').textContent='Select one or more animations first.';return}beginActionMutation({type:'deleteActions',actions:[...selectedActions]})}", "function requestActionDeletion(){if(model.transfer?.role==='source'||model.sourceKind==='stage'&&model.capabilities?.actionDelete===false){document.getElementById('error').textContent=document.getElementById('airActionDeleteHint').textContent;return}if(!selectedActions.size&&action)selectedActions.add(action.number);if(!selectedActions.size){document.getElementById('error').textContent='Select one or more animations first.';return}beginActionMutation({type:'deleteActions',chooseScope:true,actions:[...selectedActions],markedActions:[...selectedActions],visibleActions:visibleActions().map(item=>item.number),currentAction:action&&action.number,group:action&&action.category,sourceFingerprint:model.sourceFingerprint})}");
  page = page.replace('<button data-ikemen-destination="palette" id="palFx">PalFX</button>', '<button data-ikemen-destination="palette" id="palFx">PalFX</button><button id="shaderWorkshop" title="Preview this animation in Shader Workshop" aria-label="Shader Workshop" data-ikm-action-icon="◈"><span data-ikm-action-label>Shader Workshop</span></button>')
    .replace("document.getElementById('palFx').onclick=()=>vscode.postMessage({type:'command',command:'zss.openPalFxEditor'});", "document.getElementById('palFx').onclick=()=>{if(action&&navigationAllowed())vscode.postMessage({type:'palFxPreview',action:action.number,frameIndex,sourceFingerprint:model.sourceFingerprint,elementPalette:paletteValue(current().group),palettes:followSpritePalette?null:Object.fromEntries(action.frames.map(f=>[f.group,paletteValue(f.group,false)]))})};document.getElementById('shaderWorkshop').onclick=()=>{if(action)vscode.postMessage({type:'shaderPreview',action:action.number,frameIndex,palettes:followSpritePalette?null:Object.fromEntries(action.frames.map(f=>[f.group,paletteValue(f.group,false)]))})};");
  const collisionContextHtml = `<div id="collisionContextMenu" class="collision-context-menu" hidden role="dialog" aria-label="Collision box and sprite actions"><div id="collisionContextDragHandle" class="collision-context-title" title="Drag to move this panel" aria-label="Collision actions panel header; drag to move"><b id="collisionContextTitle">Collision box and sprite</b><span class="collision-context-drag-hint">Drag panel</span><button id="collisionContextClose" type="button" aria-label="Close collision box menu" data-ikm-action-icon="✕"><span data-ikm-action-label>Close collision box menu</span></button></div><div class="collision-context-shortcuts"><b>Shortcuts</b><span><kbd>Ctrl+C</kbd> copy · <kbd>Ctrl+X</kbd> cut · <kbd>Ctrl+V</kbd> paste selected boxes<br><kbd>Delete</kbd> remove · <kbd>1</kbd>/<kbd>2</kbd> change type · <kbd>D</kbd> local/default<br>Double-click cycles nested boxes · Ctrl-click adds/removes same-group boxes<br><kbd>X</kbd> + drag moves the current sprite and updates its AIR X/Y offset</span></div><div class="collision-context-actions"><button id="collisionContextSelectSprite" type="button">Select sprite to move</button><button id="collisionContextAppearance" type="button">Color &amp; thickness…</button>${airCharacterShell.supports(model)?'<button id="openCanvasAppearance" type="button">Canvas appearance…</button>':''}<button id="collisionContextPush" type="button">Push Box tools</button><button id="collisionContextEditPush" type="button">Edit push box…</button><button id="collisionContextCoordinates" type="button">Show coordinate panel</button></div><b>Boxes under pointer</b><div id="collisionContextBoxes" class="collision-context-boxes"></div><label for="collisionContextSource">Hovered box AIR text</label><textarea id="collisionContextSource" rows="3" spellcheck="false" aria-label="Editable AIR text for hovered collision box"></textarea><div class="collision-context-actions"><button id="collisionContextSelect" type="button">Select box</button><button id="collisionContextCopy" type="button">Copy selected</button><button id="collisionContextCut" type="button">Cut selected</button><button id="collisionContextPaste" type="button">Paste boxes</button><button id="collisionContextStage" type="button">Apply Edited Coordinates</button></div><div id="collisionContextStatus" class="muted" aria-live="polite"></div></div><dialog id="pushEditChoiceDialog" aria-labelledby="pushEditChoiceTitle"><h2 id="pushEditChoiceTitle">Edit push box</h2><p>Choose where this change belongs. Native constants affect the selected pose everywhere. State code applies only where you place the generated controller.</p><div class="edit-buttons"><button id="pushEditConstant" type="button">Modify native sizebox constant</button><button id="pushEditState" type="button">Prepare state code</button><button id="pushEditCancel" type="button">Cancel</button></div></dialog><dialog id="pushCodeDialog" aria-labelledby="pushCodeTitle"><h2 id="pushCodeTitle">Push-box state code</h2><p class="muted">The frame plan was saved. Review and place this code in the owning state or another explicitly chosen update hook.</p><textarea id="pushCodeText" rows="9" spellcheck="false" readonly></textarea><div class="edit-buttons"><button id="pushCodeCopy" type="button">Copy code</button><button id="pushCodeClose" type="button">Close</button></div></dialog>`;
  const collisionAppearanceDialogHtml = `<dialog id="collisionAppearanceDialog" class="collision-appearance-dialog" aria-labelledby="collisionAppearanceDialogTitle"><form method="dialog"><div id="collisionAppearanceDialogDragHandle" class="collision-appearance-dialog-title" title="Drag to move this panel"><h2 id="collisionAppearanceDialogTitle">Collision box color &amp; thickness</h2><button id="collisionAppearanceDialogClose" type="button" aria-label="Close collision appearance" data-ikm-action-icon="✕"><span data-ikm-action-label>Close collision appearance</span></button></div><p class="muted">Changes preview immediately and are remembered for this AIR viewer. They do not modify the AIR file.</p><div class="appearance-dialog-row"><label for="appearanceDialogLineWidth">Line thickness</label><input id="appearanceDialogLineWidth" type="range" min="1" max="8" step="0.5"><input id="appearanceDialogLineWidthValue" type="number" min="1" max="8" step="0.5" aria-label="Collision line thickness"></div><div class="appearance-dialog-row"><label for="appearanceDialogOpacity">Opacity</label><input id="appearanceDialogOpacity" type="range" min="10" max="100" step="1"><input id="appearanceDialogOpacityValue" type="number" min="10" max="100" step="1" aria-label="Collision opacity percent"></div><label class="block"><input id="appearanceDialogScaleWidth" type="checkbox"> Scale line thickness with viewer zoom</label><div class="appearance-dialog-colors"><label>Clsn1 boxes<input id="appearanceDialogClsn1" type="color"></label><label>Clsn1 default boxes<input id="appearanceDialogClsn1Default" type="color"></label><label>Clsn2 boxes<input id="appearanceDialogClsn2" type="color"></label><label>Clsn2 default boxes<input id="appearanceDialogClsn2Default" type="color"></label><label>Push / Size boxes<input id="appearanceDialogPush" type="color"></label><label>Selected boxes / handles<input id="appearanceDialogSelected" type="color"></label><label>Active / hovered boxes<input id="appearanceDialogActive" type="color"></label></div><div class="edit-buttons"><button id="appearanceDialogReset" type="button">Reset appearance</button><button id="appearanceDialogDone" type="button">Done</button></div><div id="appearanceDialogStatus" class="muted" role="status" aria-live="polite">Adjust a value to preview it on the current frame.</div></form></dialog>`;
  page = page.replace('<dialog id="pushEditChoiceDialog"', collisionAppearanceDialogHtml+'<dialog id="pushEditChoiceDialog"');
  const canvasCollisionControlsHtml = `<div id="canvasCollisionControls" hidden><b id="canvasCollisionTitle">Selected collision box</b><div class="canvas-coordinate-grid"><label>X1<input id="canvasBoxX1" type="number" step="1"></label><label>Y1<input id="canvasBoxY1" type="number" step="1"></label><label>X2<input id="canvasBoxX2" type="number" step="1"></label><label>Y2<input id="canvasBoxY2" type="number" step="1"></label></div><div class="collision-context-actions"><button id="makeCollisionLocal" type="button" hidden data-ikm-action-icon="D→L"><span data-ikm-action-label>Make collision local</span></button><button id="canvasApplyCoordinates" type="button">Apply Edited Coordinates</button><button id="canvasRevertCoordinates" type="button">Revert</button></div><span class="muted" id="canvasCollisionHint">Drag corners, sides, or the box center.</span></div>`;
  const canvasActionsHtml = '<button id="openCanvasActions" type="button" aria-haspopup="dialog" aria-controls="'+(stageSource?'airLocalDetailsDialog':'collisionContextMenu')+'" aria-expanded="false" aria-label="Canvas actions" title="Open canvas actions. On the preview, press Context Menu or Shift+F10." data-ikm-action-icon="⋯"><span data-ikm-action-label>Canvas actions…</span></button>';
  const canvasActionsShortcut = ' aria-keyshortcuts="ContextMenu Shift+F10"';
  const canvasControls = '<div id="canvasActionOverlay"><div id="canvasPrimaryActions">'+canvasActionsHtml+'<span id="canvasSelectionStatus" role="status" hidden></span></div>'+canvasCollisionControlsHtml+'</div>';
  page = page.replace('<canvas id="canvas"></canvas>', '<canvas id="canvas" tabindex="0"'+canvasActionsShortcut+' aria-label="'+(model.transfer?.role==='source'||stageSource?'AIR frame preview':'AIR frame preview; arrow keys move selected collision boxes or the armed sprite, Shift moves by ten')+'"></canvas>'+canvasControls);
  page = page.replace('</style>', '#canvasActionOverlay{position:absolute;inset:6px 8px auto 6px;z-index:5;display:grid;gap:6px;pointer-events:none}#canvasPrimaryActions{display:flex;align-items:center;flex-wrap:wrap;gap:4px;max-width:calc(100% - min(112px,45%));width:max-content}#canvasPrimaryActions>button{pointer-events:auto;max-width:100%;background:var(--vscode-editor-background);border-color:var(--vscode-panel-border)}#canvasSelectionStatus:not([hidden]){max-width:100%;overflow-wrap:anywhere;padding:2px 4px;color:var(--vscode-editor-foreground);background:var(--vscode-editor-background)}#canvasActionOverlay>#canvasCollisionControls{position:static;justify-self:end;max-width:100%}#openCanvasActions:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}</style>');
  page = page.replace('</style>', `.collision-context-menu{position:fixed;z-index:1000;width:min(370px,calc(100vw - 16px));max-height:min(520px,calc(100vh - 16px));overflow:auto;padding:9px;background:var(--vscode-menu-background,var(--vscode-editor-background));color:var(--vscode-menu-foreground,var(--vscode-foreground));border:1px solid var(--vscode-menu-border,var(--vscode-focusBorder));box-shadow:0 8px 24px rgba(0,0,0,.45)}.collision-context-menu.destination-open{width:min(310px,calc(100vw - 16px));max-height:min(300px,calc(100vh - 84px));border-color:var(--vscode-focusBorder)}.collision-context-title,.collision-context-actions{display:flex;gap:5px;align-items:center;flex-wrap:wrap}.collision-context-title{justify-content:space-between;margin-bottom:6px;cursor:grab;user-select:none;touch-action:none}.collision-context-menu.dragging .collision-context-title{cursor:grabbing}.collision-context-title button{width:28px;height:26px;padding:0;cursor:pointer}.collision-context-drag-hint{margin-left:auto;color:var(--vscode-descriptionForeground);font-size:10px;font-weight:400}.collision-context-shortcuts{display:grid;gap:3px;padding:6px;margin-bottom:7px;background:var(--vscode-textBlockQuote-background);font-size:11px}.collision-context-shortcuts[hidden]{display:none}.collision-context-shortcuts kbd{border:1px solid var(--vscode-panel-border);padding:1px 4px}.collision-context-boxes{display:grid;gap:3px;margin:5px 0 7px}.collision-context-boxes button{text-align:left;width:100%}.collision-context-boxes button.hovered{outline:2px solid var(--vscode-focusBorder)}#collisionContextSource{width:100%;resize:vertical;font-family:var(--vscode-editor-font-family);color:inherit;background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);margin:4px 0 6px;padding:6px}.collision-context-menu>.muted{min-height:17px;margin-top:5px}.collision-appearance.context-target{outline:3px solid var(--vscode-focusBorder);outline-offset:2px;box-shadow:0 0 0 6px color-mix(in srgb,var(--vscode-focusBorder) 25%,transparent);background:color-mix(in srgb,var(--vscode-list-activeSelectionBackground) 22%,var(--vscode-editor-background))}#pushEditChoiceDialog,#pushCodeDialog{color:var(--vscode-foreground);background:var(--vscode-editor-background);border:1px solid var(--vscode-focusBorder)}.collision-appearance-dialog{position:fixed;inset:auto;margin:0;width:min(620px,calc(100vw - 32px));max-height:calc(100vh - 32px);overflow:auto;padding:16px;color:var(--vscode-foreground);background:var(--vscode-editor-background);border:1px solid var(--vscode-focusBorder)}.collision-appearance-dialog::backdrop{background:rgba(0,0,0,.55)}.collision-appearance-dialog form{display:grid;gap:12px}.collision-appearance-dialog-title{display:flex;align-items:center;justify-content:space-between;gap:12px;cursor:grab;user-select:none;touch-action:none}.collision-appearance-dialog.dragging .collision-appearance-dialog-title{cursor:grabbing}.collision-appearance-dialog-title h2{margin:0;font-size:17px}.collision-appearance-dialog-title button{width:30px;height:28px;padding:0;cursor:pointer}.appearance-dialog-row{display:grid;grid-template-columns:120px minmax(120px,1fr) 72px;align-items:center;gap:8px}.appearance-dialog-row input[type=number]{width:100%}.appearance-dialog-colors{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}.appearance-dialog-colors label{display:grid;grid-template-columns:1fr 52px;align-items:center;gap:8px;padding:8px;border:1px solid var(--vscode-panel-border)}.appearance-dialog-colors input[type=color]{width:52px;height:34px;padding:2px}#canvasCollisionControls{position:absolute;z-index:5;top:8px;right:8px;width:min(390px,calc(100% - 16px));padding:8px;background:color-mix(in srgb,var(--vscode-editor-background) 94%,transparent);border:1px solid var(--vscode-focusBorder);box-shadow:0 4px 16px rgba(0,0,0,.4);pointer-events:auto}#canvasCollisionControls[hidden]{display:none}.canvas-coordinate-grid{display:grid;grid-template-columns:repeat(4,minmax(54px,1fr));gap:5px;margin:6px 0}.canvas-coordinate-grid label{display:grid;gap:2px;font-size:10px}.canvas-coordinate-grid input{width:100%;min-width:0}@media(max-width:520px){.appearance-dialog-row{grid-template-columns:1fr}.appearance-dialog-colors{grid-template-columns:1fr}}</style>`)
    .replace('</script></body>', `
  const collisionContextMenu=document.getElementById('collisionContextMenu'),collisionContextTitle=document.getElementById('collisionContextTitle'),collisionContextBoxes=document.getElementById('collisionContextBoxes'),collisionContextSource=document.getElementById('collisionContextSource'),collisionContextStatus=document.getElementById('collisionContextStatus'),collisionContextDragHandle=document.getElementById('collisionContextDragHandle');let collisionContextItem=null,collisionContextHover=null,collisionContextReturnFocus=null,collisionContextPosition=null,collisionContextDrag=null;
  function collisionContextFocusables(){return[...collisionContextMenu.querySelectorAll('button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')].filter(item=>!item.hidden)}
  function openCollisionContextFocus(opener=document.activeElement){collisionContextReturnFocus=opener;collisionContextMenu.hidden=false;document.getElementById('openCanvasActions')?.setAttribute('aria-expanded','true');requestAnimationFrame(()=>{if(collisionContextMenu.hidden||collisionContextReturnFocus!==opener)return;const target=collisionContextBoxes.querySelector('button:not([disabled])')||collisionContextFocusables()[0];target?.focus()})}
  function trapCollisionContextFocus(event){if(collisionContextMenu.hidden||document.querySelector?.('dialog[open]'))return false;if(event.key==='Escape'){event.preventDefault();collisionContextPending=null;closeCollisionContext();return true}if(event.key!=='Tab')return false;const focusable=collisionContextFocusables(),first=focusable[0],last=focusable[focusable.length-1];if(!first)return false;if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();return true}if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();return true}return false}
  function collisionContextEventInside(event){const path=typeof event?.composedPath==='function'?event.composedPath():[];return path.includes(collisionContextMenu)||collisionContextMenu.contains(event?.target)}
  function protectCollisionContextInteraction(event){event.stopPropagation()}
  function dismissCollisionContextFromPointer(event){if(collisionContextMenu.hidden||event?.isTrusted===false||collisionContextEventInside(event))return false;closeCollisionContext();return true}
  function clampCollisionContextPosition(left,top){const margin=8,width=Math.min(Number(collisionContextMenu.offsetWidth)||0,Math.max(0,window.innerWidth-margin*2)),height=Math.min(Number(collisionContextMenu.offsetHeight)||0,Math.max(0,window.innerHeight-margin*2)),maxLeft=Math.max(margin,window.innerWidth-width-margin),maxTop=Math.max(margin,window.innerHeight-height-margin);return{left:Math.max(margin,Math.min(Number(left)||0,maxLeft)),top:Math.max(margin,Math.min(Number(top)||0,maxTop))}}
  function positionCollisionContext(left,top){const placed=clampCollisionContextPosition(left,top);collisionContextPosition=placed;collisionContextMenu.style.left=placed.left+'px';collisionContextMenu.style.top=placed.top+'px';return placed}
  function beginCollisionContextDrag(event){if(event.button!==0||event.target?.closest?.('button'))return false;const rect=collisionContextMenu.getBoundingClientRect(),placed=clampCollisionContextPosition(rect.left,rect.top);collisionContextDrag={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,left:placed.left,top:placed.top};collisionContextDragHandle.setPointerCapture?.(event.pointerId);collisionContextMenu.classList.add('dragging');event.preventDefault();event.stopPropagation();return true}
  function moveCollisionContextDrag(event){if(!collisionContextDrag||event.pointerId!==collisionContextDrag.pointerId)return false;positionCollisionContext(collisionContextDrag.left+event.clientX-collisionContextDrag.startX,collisionContextDrag.top+event.clientY-collisionContextDrag.startY);event.preventDefault();event.stopPropagation();return true}
  function finishCollisionContextDrag(event){if(!collisionContextDrag||event.pointerId!==collisionContextDrag.pointerId)return false;collisionContextDragHandle.releasePointerCapture?.(event.pointerId);collisionContextDrag=null;collisionContextMenu.classList.remove('dragging');event.preventDefault();event.stopPropagation();return true}
  function collisionContextLine(item){const values=normalized(item.box).map(value=>Math.round(value*100)/100);if(item.kind==='size')return'Push / Size = '+values.join(', ');const label=item.kind==='clsn1'?'Clsn1':'Clsn2';return label+'['+item.slot+'] = '+values.join(', ')}
  function collisionContextItemLabel(item){return(item.kind==='size'?'Push / Size':(item.kind==='clsn1'?'Clsn1':'Clsn2')+'['+item.slot+']')+' · '+item.scope+' · '+item.box.join(', ')}
  function collisionContextBoxItem(item,record){
    if(item.kind==='size')return {...item,slot:0,box:normalized(item.box),filled:true,sourceLine:null};
    const slot=Number.isSafeInteger(record?.index)?record.index:record?.slot;
    const sourceLine=Number.isSafeInteger(record?.line)?record.line:record?.sourceLine;
    return {...item,slot:Number.isSafeInteger(slot)?slot:item.index,box:normalized(item.box),filled:record?.filled!==false,sourceLine:Number.isSafeInteger(sourceLine)?sourceLine:null};
  }
  function collisionContextItems(point){const frame=current();return pickCandidates(point).filter(item=>item.kind==='clsn1'||item.kind==='clsn2'||item.kind==='size').map(item=>collisionContextBoxItem(item,frame?.[item.kind+'Records']?.[item.index]))}
  function collisionContextRestriction(){
    if(tickEdit?.playingPreview())return 'Pause or select a tick before editing collision boxes.';
    return sourceFrameRestriction()||(tickEdit?.collisionReferenceBlocked()?'Inspect a selected tick before editing the range’s collision boxes.':
      pendingTickCollisionGroupDraft()?'Review or revert the current collision draft before editing coordinates.':'');
  }
  function showCollisionContextItem(item,button){collisionContextItem=item;collisionContextHover=item;const push=item.kind==='size',restriction=collisionContextRestriction();collisionContextSource.readOnly=Boolean(action?.readOnly||restriction);collisionContextSource.value=item.filled?collisionContextLine(item):'';collisionContextSource.disabled=push||!item.filled||Boolean(action?.readOnly);document.getElementById('collisionContextStage').disabled=push||!item.filled||Boolean(action?.readOnly)||Boolean(restriction);const ownership=push?(item.scope==='frame'?'Frame Size override':'Native sizebox constant'):item.scope==='default'?'Shared Default owner':item.scope==='element'?'Frame-specific':'Inherited Default';collisionContextStatus.textContent=restriction?restriction+' · '+ownership+(item.sourceLine?' · source line '+item.sourceLine:''):push?'Select this push box to choose whether to modify the native constant or prepare state code. · '+ownership:(item.filled?'Edit the four coordinates, then apply them through normal AIR review.':'No authored AIR line exists for this allocated slot.')+' · '+ownership+(item.sourceLine?' · source line '+item.sourceLine:'');for(const candidate of collisionContextBoxes.querySelectorAll('button'))candidate.classList.toggle('hovered',candidate===button);draw()}
  function clearCollisionAppearanceDestination(){collisionContextMenu.classList.remove('destination-open');document.getElementById('collisionAppearanceControls')?.classList.remove('context-target');const button=document.getElementById('collisionContextAppearance');if(button)button.textContent='Color & thickness…'}
  function closeCollisionContext(){
    const restore=collisionContextMenu.contains(document.activeElement),target=collisionContextReturnFocus;
    collisionContextMenu.hidden=true;document.getElementById('openCanvasActions')?.setAttribute('aria-expanded','false');collisionContextHover=null;collisionContextReturnFocus=null;collisionContextDrag=null;collisionContextMenu.classList.remove('dragging');clearCollisionAppearanceDestination();draw();
    if(restore){const visible=target?.isConnected&&target.getClientRects?.().length!==0;(visible?target:document.getElementById('canvas'))?.focus()}
  }
  function selectCollisionContextItem(item=collisionContextItem){if(!item)return;const restriction=tickEdit?.playingPreview()?collisionContextRestriction():sourceFrameRestriction();if(restriction){collisionContextStatus.textContent=restriction;return}if(action?.readOnly){collisionContextStatus.textContent='This Copy Action preview is read-only. Open its authoritative Action before editing.';return}if(item.kind==='size'){openPushEditChoice(item);return}if(collisionEditPreparePending||editRequests.busy()){collisionContextStatus.textContent='Wait for the current collision request to finish.';return}if(edit?.dirty&&edit.kind!==item.kind){collisionContextStatus.textContent='Apply or Revert the current '+edit.kind.toUpperCase()+' edit before switching groups.';return}playing=false;document.getElementById('play').textContent='Play';activateCanvasEditPanel('collisionPanel');document.getElementById('editKind').value=item.kind;requestCanvasCollisionSelection(item.kind,item.slot);collisionContextStatus.textContent='Selecting the exact '+item.kind.toUpperCase()+'['+item.slot+'] source box…'}
  function applyCollisionContextCoordinates(item,coords){if(!edit||edit.kind!==item.kind||!Array.isArray(edit.records))return false;const index=edit.records.findIndex(record=>(record.slot??record.index)===item.slot);if(index<0)return false;edit.boxes[index]=normalized(coords);edit.selected=index;edit.selectedSet=new Set([index]);edit.adding=false;edit.operation={kind:'edit'};markEdited();collisionContextHover={...item,box:[...edit.boxes[index]]};collisionContextSource.value=collisionContextLine(collisionContextHover);collisionContextStatus.textContent='Validating the edited coordinates for the focused AIR file…';return true}
  function applyCollisionContextToAir(){
    if(document.getElementById('applyBoxEdit').disabled)return;
    collisionContextStatus.textContent='Applying the reviewed coordinates to the focused AIR file…';
    applySelectedBoxEdit('context');
  }
  function stageCollisionContextText(){if(collisionContextRestriction()||!collisionContextItem||action?.readOnly||!collisionContextItem.filled)return;if(staleCanvasCollisionDraft()){collisionContextStatus.textContent='This collision draft is stale. Use Revert before editing again.';return}const match=/^\\s*Clsn([12])\\s*\\[\\s*(\\d+)\\s*\\]\\s*=\\s*(-?\\d+(?:\\.\\d+)?)\\s*,\\s*(-?\\d+(?:\\.\\d+)?)\\s*,\\s*(-?\\d+(?:\\.\\d+)?)\\s*,\\s*(-?\\d+(?:\\.\\d+)?)\\s*$/i.exec(collisionContextSource.value);if(!match){collisionContextStatus.textContent='Use: Clsn1[index] = x1, y1, x2, y2 (or Clsn2).';return}const kind='clsn'+match[1],slot=Number(match[2]),coords=match.slice(3).map(Number);if(kind!==collisionContextItem.kind||slot!==collisionContextItem.slot||!coords.every(Number.isFinite)){collisionContextStatus.textContent='Keep this hovered box type and index and enter exactly four finite coordinates.';return}if(applyCollisionContextCoordinates(collisionContextItem,coords)){applyCollisionContextToAir();return}const item={...collisionContextItem},previous=collisionEditPreparePending;selectCollisionContextItem(collisionContextItem);if(collisionEditPreparePending&&collisionEditPreparePending!==previous)collisionContextPending={item,coords,prepare:collisionEditPreparePending}}
  const applyCollisionEditSeedBeforeContext=applyCollisionEditSeed;
  applyCollisionEditSeed=(seed,pending)=>{
    applyCollisionEditSeedBeforeContext(seed,pending);
    const draft=collisionContextPending;
    if(!draft||draft.prepare!==pending)return;
    collisionContextPending=null;
    if(!staleCanvasCollisionDraft()&&applyCollisionContextCoordinates(draft.item,draft.coords))applyCollisionContextToAir();
  };
  const drawBeforeCollisionContext=draw;draw=()=>{drawBeforeCollisionContext();if(collisionContextHover)drawBoxes([collisionContextHover.box],collisionAppearance().colors.active,current(),{fill:false,dash:[4,3]})};
  function selectedCollisionContextItems(){
    const selection=edit?.prepareSeed?.selection;
    if(!selection||!current()||!['clsn1','clsn2'].includes(edit.kind)||selection.groupKey!==edit.kind||selection.action!==action.number||selection.elementIndex!==frameIndex||edit.prepareBinding?.sourceFingerprint!==model.sourceFingerprint||!edit.selectedSet?.size)return [];
    const indexes=[...edit.selectedSet].sort((a,b)=>(a===edit.selected?-1:0)-(b===edit.selected?-1:0)||a-b),items=[];
    const scope=edit.ownership==='inherited-default'?'inherited':edit.scope;
    for(const index of indexes){
      const record=edit.records?.[index],box=edit.boxes?.[index];
      if(Number.isSafeInteger(index)&&record?.filled===true&&Number.isSafeInteger(record.slot??record.index)&&box)items.push(collisionContextBoxItem({kind:edit.kind,scope,index,box,fromSelection:true},record));
    }
    return items;
  }
  function syncCollisionCoordinateAction() {
    const button = document.getElementById('collisionContextCoordinates');
    const label = showCanvasCoordinatePanel ? 'Hide coordinate panel' : 'Show coordinate panel';
    button.textContent = label;
    button.setAttribute('aria-label', label);
  }
  function openCollisionContext(opener,left,top,point=null){
    const frame=current(),items=point?(frame?collisionContextItems(point):[]):selectedCollisionContextItems();
    const restriction=collisionContextRestriction(),readOnly=Boolean(action?.readOnly||restriction),dirty=Boolean(edit?.dirty),push=activePush();
    const hasSelection=point?Boolean(edit&&['clsn1','clsn2'].includes(edit.kind)&&edit.selectedSet?.size):Boolean(items.length&&collisionClipboardSelection());
    clearCollisionAppearanceDestination();
    collisionContextTitle.textContent=(point?'Boxes at '+Math.round(point[0])+', '+Math.round(point[1]):'Canvas actions')+(frame?' · Action '+action.number+' · frame '+(frameIndex+1):'');
    document.getElementById('collisionContextListTitle').textContent=point?'Boxes under pointer':'Selected collision boxes';
    collisionContextBoxes.textContent='';collisionContextItem=null;collisionContextHover=null;
    collisionContextSource.value='';collisionContextSource.disabled=!items.length||Boolean(action?.readOnly);collisionContextSource.readOnly=readOnly;collisionContextSource.setAttribute('aria-label',readOnly?'AIR text for hovered collision box':'Editable AIR text for hovered collision box');
    collisionContextMenu.querySelector('.collision-context-shortcuts').hidden=Boolean(restriction);
    document.getElementById('collisionContextSelect').disabled=!point||!items.length||readOnly;
    document.getElementById('collisionContextCopy').disabled=!hasSelection;
    document.getElementById('collisionContextCut').disabled=!hasSelection||readOnly||dirty;
    document.getElementById('collisionContextPaste').disabled=!frame||!collisionBoxClipboard||readOnly||dirty;
    document.getElementById('collisionContextStage').disabled=!items.length||readOnly;
    document.getElementById('collisionContextSelectSprite').disabled=!frame||readOnly;
    document.getElementById('collisionContextEditPush').disabled=!push?.box||readOnly;
    syncCollisionCoordinateAction();
    if(!items.length){
      const empty=document.createElement('span');empty.className='muted';
      empty.textContent=point?'No visible collision or push box is under the pointer.':'No authored collision box is selected.';
      collisionContextBoxes.append(empty);
      collisionContextStatus.textContent=frame?(point?'You can still change appearance, paste copied boxes, or edit the active push box.':'Select a collision box to inspect its AIR text.'):'Select an AIR frame to inspect its collision boxes.';
    }else items.forEach((item,index)=>{
      const row=document.createElement('button');row.type='button';
      row.dataset.kind=item.kind;row.dataset.slot=String(item.slot);row.textContent=collisionContextItemLabel(item);
      if(point)row.onmouseenter=()=>showCollisionContextItem(item,row);
      row.onfocus=()=>showCollisionContextItem(item,row);
      row.onclick=point&&!readOnly?()=>selectCollisionContextItem(item):()=>showCollisionContextItem(item,row);
      collisionContextBoxes.append(row);
      if(index===0)showCollisionContextItem(item,row);
    });
    if(readOnly)collisionContextStatus.textContent=restriction||'This Copy Action preview is read-only. Open its authoritative Action before editing.';
    document.getElementById('collisionContextPush').hidden=model.sourceKind==='stage';
    openCollisionContextFocus(opener);positionCollisionContext(left,top);
  }
  function openCanvasCollisionActions(opener,stagePoint){
    if(document.querySelector('dialog[open]')){document.getElementById('timelineStatus').textContent='Close the open AIR dialog before opening Canvas actions.';return}
    if(model.sourceKind==='stage'){
      if(globalThis.ikemenOpenStageCanvasActions)globalThis.ikemenOpenStageCanvasActions(opener,stagePoint);
      else document.getElementById('timelineStatus').textContent='The Stage collision editor is unavailable. Reopen this Stage AIR Viewer.';
      return;
    }
    if(!collisionContextMenu.hidden){
      if(!collisionContextMenu.contains(document.activeElement))document.getElementById('collisionContextClose').focus();
      return;
    }
    if(pendingCollisionReview?.confirmationOrigin==='context'){document.getElementById('timelineStatus').textContent='Wait for the current collision edit to finish.';return}
    const placement=canvas.getBoundingClientRect();
    openCollisionContext(opener,placement.left+8,placement.top+8);
  }
  let collisionContextKeyTimer=0;
  function clearCanvasContextKey(){clearTimeout(collisionContextKeyTimer);collisionContextKeyTimer=0}
  function suppressCanvasKeyboardContextMenu(event){
    if(!collisionContextKeyTimer||(event.target!==canvas&&!collisionContextMenu.contains(event.target)&&!(model.sourceKind==='stage'&&document.getElementById('airLocalDetailsDialog')?.contains(event.target))))return;
    clearCanvasContextKey();event.preventDefault();event.stopPropagation();
  }
  function handleCanvasCollisionActionsKey(event){
    if(event.key!=='ContextMenu'&&!(event.shiftKey&&event.key==='F10'))return;
    if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey)return;
    const onCanvas=event.target===canvas&&document.activeElement===canvas;
    const panelRepeat=event.repeat&&collisionContextKeyTimer&&collisionContextMenu.contains(event.target)&&!event.target.matches?.('input,textarea,select,[contenteditable]');
    if(!onCanvas&&!panelRepeat)return;
    event.preventDefault();
    clearCanvasContextKey();collisionContextKeyTimer=setTimeout(clearCanvasContextKey,750);
    if(!event.repeat)openCanvasCollisionActions(canvas);
  }
  canvas.oncontextmenu=event=>{
    event.preventDefault();canvas.focus();
    if(model.sourceKind==='stage'){openCanvasCollisionActions(canvas,localPoint(event));return}
    openCollisionContext(canvas,event.clientX,event.clientY,localPoint(event));
  };
  const canvasActionsButton=document.getElementById('openCanvasActions');
  if(canvasActionsButton){
    canvasActionsButton.addEventListener('pointerdown',protectCollisionContextInteraction);
    canvasActionsButton.addEventListener('click',event=>{event.stopPropagation();openCanvasCollisionActions(canvasActionsButton)});
    document.addEventListener('keydown',handleCanvasCollisionActionsKey);
    document.addEventListener('pointerdown',clearCanvasContextKey,true);
    document.addEventListener('contextmenu',suppressCanvasKeyboardContextMenu,true);
  }
  const collisionAppearanceDialog=document.getElementById('collisionAppearanceDialog'),collisionAppearanceDialogDragHandle=document.getElementById('collisionAppearanceDialogDragHandle'),appearanceDialogColorIds={clsn1:'appearanceDialogClsn1',clsn1Default:'appearanceDialogClsn1Default',clsn2:'appearanceDialogClsn2',clsn2Default:'appearanceDialogClsn2Default',push:'appearanceDialogPush',selected:'appearanceDialogSelected',active:'appearanceDialogActive'};let collisionAppearanceDialogDrag=null,collisionAppearanceDialogPosition=vscode.getState()?.collisionAppearanceDialogPosition||null;
  function clampCollisionAppearanceDialogPosition(left,top){const margin=8,width=Math.min(Number(collisionAppearanceDialog.offsetWidth)||0,Math.max(0,innerWidth-margin*2)),height=Math.min(Number(collisionAppearanceDialog.offsetHeight)||0,Math.max(0,innerHeight-margin*2));return{left:Math.max(margin,Math.min(Number(left)||0,Math.max(margin,innerWidth-width-margin))),top:Math.max(margin,Math.min(Number(top)||0,Math.max(margin,innerHeight-height-margin)))}}
  function positionCollisionAppearanceDialog(left,top,persist=true){const placed=clampCollisionAppearanceDialogPosition(left,top);collisionAppearanceDialogPosition=placed;collisionAppearanceDialog.style.left=placed.left+'px';collisionAppearanceDialog.style.top=placed.top+'px';if(persist)vscode.setState({...vscode.getState(),collisionAppearanceDialogPosition:placed});return placed}
  function placeCollisionAppearanceDialog(){if(collisionAppearanceDialogPosition){positionCollisionAppearanceDialog(collisionAppearanceDialogPosition.left,collisionAppearanceDialogPosition.top,false);return}positionCollisionAppearanceDialog((innerWidth-collisionAppearanceDialog.offsetWidth)/2,(innerHeight-collisionAppearanceDialog.offsetHeight)/2,false)}
  function beginCollisionAppearanceDialogDrag(event){if(event.button!==0||event.target?.closest?.('button'))return;const rect=collisionAppearanceDialog.getBoundingClientRect(),placed=clampCollisionAppearanceDialogPosition(rect.left,rect.top);collisionAppearanceDialogDrag={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,left:placed.left,top:placed.top};collisionAppearanceDialogDragHandle.setPointerCapture?.(event.pointerId);collisionAppearanceDialog.classList.add('dragging');event.preventDefault();event.stopPropagation()}
  function moveCollisionAppearanceDialogDrag(event){if(!collisionAppearanceDialogDrag||event.pointerId!==collisionAppearanceDialogDrag.pointerId)return;positionCollisionAppearanceDialog(collisionAppearanceDialogDrag.left+event.clientX-collisionAppearanceDialogDrag.startX,collisionAppearanceDialogDrag.top+event.clientY-collisionAppearanceDialogDrag.startY,false);event.preventDefault();event.stopPropagation()}
  function finishCollisionAppearanceDialogDrag(event){if(!collisionAppearanceDialogDrag||event.pointerId!==collisionAppearanceDialogDrag.pointerId)return;collisionAppearanceDialogDragHandle.releasePointerCapture?.(event.pointerId);collisionAppearanceDialogDrag=null;collisionAppearanceDialog.classList.remove('dragging');if(collisionAppearanceDialogPosition)vscode.setState({...vscode.getState(),collisionAppearanceDialogPosition});event.preventDefault();event.stopPropagation()}
  function syncCollisionAppearanceDialog(){const value=collisionAppearance(),opacity=Math.round(value.opacity*100);document.getElementById('appearanceDialogLineWidth').value=String(value.lineWidth);document.getElementById('appearanceDialogLineWidthValue').value=String(value.lineWidth);document.getElementById('appearanceDialogOpacity').value=String(opacity);document.getElementById('appearanceDialogOpacityValue').value=String(opacity);document.getElementById('appearanceDialogScaleWidth').checked=value.scaleWithZoom;for(const [name,id] of Object.entries(appearanceDialogColorIds))document.getElementById(id).value=value.colors[name]}
  function appearanceDialogValue(){const clamp=(value,min,max,fallback)=>{const number=Number(value);return Number.isFinite(number)?Math.max(min,Math.min(max,number)):fallback};return{lineWidth:clamp(document.getElementById('appearanceDialogLineWidthValue').value,1,8,1),opacity:clamp(document.getElementById('appearanceDialogOpacityValue').value,10,100,100)/100,scaleWithZoom:document.getElementById('appearanceDialogScaleWidth').checked,colors:Object.fromEntries(Object.entries(appearanceDialogColorIds).map(([name,id])=>[name,document.getElementById(id).value]))}}
  function previewCollisionAppearanceDialog(){applyCollisionAppearance(appearanceDialogValue());syncCollisionAppearanceDialog();document.getElementById('appearanceDialogStatus').textContent='Preview updated and saved for this AIR viewer.'}
  function bindAppearanceDialogPair(rangeId,numberId){const range=document.getElementById(rangeId),number=document.getElementById(numberId),sync=event=>{const source=event.currentTarget,target=source===range?number:range;target.value=source.value;previewCollisionAppearanceDialog()};range.oninput=sync;number.oninput=sync}
  bindAppearanceDialogPair('appearanceDialogLineWidth','appearanceDialogLineWidthValue');bindAppearanceDialogPair('appearanceDialogOpacity','appearanceDialogOpacityValue');for(const id of ['appearanceDialogScaleWidth',...Object.values(appearanceDialogColorIds)])document.getElementById(id).oninput=previewCollisionAppearanceDialog;document.getElementById('appearanceDialogReset').onclick=()=>{applyCollisionAppearance(collisionAppearanceDefaults);syncCollisionAppearanceDialog();document.getElementById('appearanceDialogStatus').textContent='Default collision colors and line thickness restored.'};document.getElementById('collisionAppearanceDialogClose').onclick=()=>collisionAppearanceDialog.close('close');document.getElementById('appearanceDialogDone').onclick=()=>collisionAppearanceDialog.close('done');collisionAppearanceDialogDragHandle.addEventListener('pointerdown',beginCollisionAppearanceDialogDrag);collisionAppearanceDialogDragHandle.addEventListener('pointermove',moveCollisionAppearanceDialogDrag);collisionAppearanceDialogDragHandle.addEventListener('pointerup',finishCollisionAppearanceDialogDrag);collisionAppearanceDialogDragHandle.addEventListener('pointercancel',finishCollisionAppearanceDialogDrag);collisionAppearanceDialog.addEventListener('close',()=>{collisionAppearanceDialogDrag=null;collisionAppearanceDialog.classList.remove('dragging');document.getElementById('collisionContextAppearance')?.focus({preventScroll:true})});addEventListener('resize',()=>{if(collisionAppearanceDialog.open&&collisionAppearanceDialogPosition)positionCollisionAppearanceDialog(collisionAppearanceDialogPosition.left,collisionAppearanceDialogPosition.top,false)});
  function focusCollisionAppearanceFromContext(){const button=document.getElementById('collisionContextAppearance');if(!collisionAppearanceDialog||typeof collisionAppearanceDialog.showModal!=='function'){collisionContextStatus.textContent='Collision appearance screen is unavailable. Reopen the AIR Viewer and try again.';return false}syncCollisionAppearanceDialog();document.getElementById('appearanceDialogStatus').textContent='Adjust a value to preview it on the current frame.';collisionAppearanceDialog.showModal();placeCollisionAppearanceDialog();if(button)button.textContent='Color & thickness…';collisionContextStatus.textContent='Collision appearance screen opened. Adjust line thickness or set custom Clsn1, Clsn2, default, push, selected, and active colors.';requestAnimationFrame(()=>document.getElementById('appearanceDialogLineWidth')?.focus({preventScroll:true}));return collisionAppearanceDialog.open===true}
  const openCanvasAppearance=document.getElementById('openCanvasAppearance');
  if(openCanvasAppearance)openCanvasAppearance.onclick=()=>{const opener=collisionContextReturnFocus;closeCollisionContext();canvasAppearance.open(opener);};
  document.getElementById('collisionContextClose').onclick=closeCollisionContext;document.getElementById('collisionContextSelect').onclick=()=>selectCollisionContextItem();document.getElementById('collisionContextCopy').onclick=()=>{if(copyCollisionSelection())collisionContextStatus.textContent='Copied the selected collision boxes.';else collisionContextStatus.textContent=document.getElementById('editStatus').textContent||'Select one or more collision boxes first.'};document.getElementById('collisionContextCut').onclick=()=>{const wasPending=collisionClipboardPending;cutCollisionSelection();collisionContextStatus.textContent=!wasPending&&collisionClipboardPending?'Cutting the selected collision boxes through one undoable AIR edit…':document.getElementById('editStatus').textContent||'The selected collision boxes could not be cut.'};document.getElementById('collisionContextPaste').onclick=()=>{const wasPending=collisionClipboardPending;pasteCollisionSelection();collisionContextStatus.textContent=!wasPending&&collisionClipboardPending?'Pasting the copied collision boxes through one undoable AIR edit…':document.getElementById('editStatus').textContent||'The copied collision boxes could not be pasted.'};document.getElementById('collisionContextStage').onclick=stageCollisionContextText;document.getElementById('collisionContextAppearance').onclick=focusCollisionAppearanceFromContext;document.getElementById('collisionContextPush').onclick=()=>{closeCollisionContext();openPushTools()};document.getElementById('collisionContextEditPush').onclick=()=>openPushEditChoice();document.getElementById('collisionContextCoordinates').onclick=()=>{showCanvasCoordinatePanel=!showCanvasCoordinatePanel;vscode.setState({...vscode.getState(),showCollisionCoordinatePanel:showCanvasCoordinatePanel});syncCollisionCoordinateAction();renderCanvasCollisionControls();collisionContextStatus.textContent=showCanvasCoordinatePanel?'The selected box coordinate panel is visible on the canvas.':'The selected box coordinate panel is hidden.'};
  addEventListener('message',event=>{const message=event.data;if(collisionContextMenu.hidden)return;if(message.type==='collisionClipboardMutationResult')collisionContextStatus.textContent=message.message||'Collision-box clipboard operation finished.';else if(message.type==='error'&&message.operation==='collisionClipboardMutation')collisionContextStatus.textContent=message.message||'The collision-box clipboard operation failed. Nothing was changed.';else if(message.type==='collisionEditReview'&&!message.available)collisionContextStatus.textContent=message.message||'The edited coordinates could not be reviewed. Check the AIR source and try again.';else if(message.type==='collisionEditUnavailable'){collisionContextStatus.textContent=message.message||'The edited coordinates could not be applied. Review the AIR source and try again.'}});
  const canvasCollisionControls=document.getElementById('canvasCollisionControls'),canvasCoordinateIds=['X1','Y1','X2','Y2'];let spriteMoveModifier=false,spriteMoveArmed=false,spriteOffsetDrag=null,showCanvasCoordinatePanel=Boolean(vscode.getState()?.showCollisionCoordinatePanel),pendingPushChoice=null;
  function syncTickCollisionReturn(apply, seed, group, groupDraft, makeLocalGroup) {
    const button = document.getElementById('returnCollisionDefaults'), label = button.querySelector('[data-ikm-action-label]');
    if (!tickEdit?.active()) {
      const cancel = document.getElementById('cancelCollisionReview');
      if (button.parentNode !== cancel.parentNode) cancel.parentNode.insertBefore(button, cancel);
      if (label.textContent !== 'Return to defaults…') label.textContent = 'Return to defaults…';
      button.setAttribute('aria-label', 'Return to defaults…');
      button.removeAttribute('title');
      button.disabled = false;
      button.hidden = !collisionEditReview?.available || !collisionEditReview.returnToDefaultsAvailable;
      return;
    }
    if (button.parentNode !== apply.parentNode) apply.parentNode.insertBefore(button, apply);
    const title = 'Return selected tick to ' + group + 'Default';
    if (label.textContent !== title) label.textContent = title;
    button.setAttribute('aria-label', title);
    button.hidden = !seed?.tickReturnToDefault || groupDraft || makeLocalGroup;
    button.disabled = Boolean(edit?.dirty || tickEdit.collisionOwnershipBlocked(seed, 'return-to-default'));
    button.title = button.disabled ? seed?.tickReturnToDefault?.reason || 'Select one current finite tick and reopen the collision group.' :
      seed.tickReturnToDefault.afterOwnership === 'default-declared-for-this-element'
        ? title + '. The resulting element declares the existing shared Default.' : title;
  }
  const canvasSelectionStatus=document.getElementById('canvasSelectionStatus');
  let canvasCollisionSelection=null, canvasCollisionDraft=null, canvasSpriteSelection=null, canvasUnavailable=null;
  function canvasSelectionPose(){return {model,action,frameIndex}}
  function sameCanvasSelectionPose(selection){
    return Boolean(selection&&selection.model===model&&selection.action===action&&selection.frameIndex===frameIndex);
  }
  function requestCanvasCollisionSelection(kind,slot){
    const previous=collisionEditPreparePending;
    requestCollisionEditSeed(kind,slot,'select');
    if(document.body.dataset.airInspectorLocal==='true'||!collisionEditPreparePending||collisionEditPreparePending===previous)return;
    canvasCollisionSelection={...canvasSelectionPose(),pending:collisionEditPreparePending};
    clearCanvasSpriteSelection();
    canvasUnavailable=null;
    syncCanvasSelectionStatus();
  }
  function settleCanvasCollisionSelection(pending,result){
    if(canvasCollisionSelection?.pending===pending&&sameCanvasSelectionPose(canvasCollisionSelection)){
      canvasCollisionSelection.pending=null;
      if(result.available){
        canvasCollisionSelection.seed=result;
        canvasCollisionDraft={seed:result,...canvasCollisionContext()};
      }
      else canvasCollisionSelection.refused={epoch:pending.viewerEditEpoch,
        message:result.reason||'The authoritative collision edit seed is unavailable.'};
    }
  }
  function canvasSelectedCollision(){
    return sameCanvasSelectionPose(canvasCollisionSelection)&&Boolean(canvasCollisionSelection.seed)&&
      edit?.prepareSeed===canvasCollisionSelection.seed;
  }
  function canvasCollisionContext(){
    return {airPath:model.airPath,ownerDef:model.sessionActiveOwnerDef,ownerContext:model.sourceReturnContext,
      fingerprint:model.sourceFingerprint,actionNumber:action?.number,elementIndex:frameIndex};
  }
  function sameCanvasCollisionContext(binding){
    return binding&&Object.entries(canvasCollisionContext()).every(([key,value])=>binding[key]===value);
  }
  function retainCanvasCollisionDraft(){
    if(!canvasCollisionDraft||edit?.prepareSeed!==canvasCollisionDraft.seed){
      canvasCollisionDraft=null;
      return false;
    }
    // Retain the exact object so Revert remains reachable. Once stale, a model echo cannot reauthorize it.
    if(!sameCanvasCollisionContext(canvasCollisionDraft))canvasCollisionDraft.stale=true;
    return Boolean(edit.dirty);
  }
  function staleCanvasCollisionDraft(){return retainCanvasCollisionDraft()&&canvasCollisionDraft.stale===true}
  function reportCanvasCollisionUnavailable(reason){
    if(canvasCollisionSelection?.pending||canvasSelectedCollision()||retainCanvasCollisionDraft()){
      canvasUnavailable={...canvasCollisionContext(),reason};
    }
    if(canvasCollisionDraft)canvasCollisionDraft.stale=true;
  }
  function clearCanvasSpriteSelection(){
    if(!canvasSpriteSelection)return;
    canvasSpriteSelection=null;
    spriteMoveArmed=false;
    setSpriteMoveModifier(spriteMoveModifier);
  }
  function syncCanvasSelectionStatus(){
    let message='';
    const retainedDraft=retainCanvasCollisionDraft();
    if(!sameCanvasSelectionPose(canvasCollisionSelection)||
      (canvasCollisionSelection.pending&&canvasCollisionSelection.pending!==collisionEditPreparePending)||
      (canvasCollisionSelection.seed&&!canvasSelectedCollision())||
      (canvasCollisionSelection.refused&&canvasCollisionSelection.refused.epoch!==collisionViewerEditEpoch))canvasCollisionSelection=null;
    const frameStatus=document.getElementById('frameEditStatus').textContent;
    if(canvasSpriteSelection&&(!sameCanvasSelectionPose(canvasSpriteSelection)||
      tickEdit?.active()||edit?.dirty||
      (!spriteMoveArmed&&canvasSpriteSelection.finishedStatus!==frameStatus)))clearCanvasSpriteSelection();
    if(!sameCanvasCollisionContext(canvasUnavailable))canvasUnavailable=null;
    if(canvasUnavailable)message=canvasUnavailable.reason;
    else if(retainedDraft&&canvasCollisionDraft.stale)message='This collision draft belongs to a previous or unavailable AIR source. Use Revert before editing again.';
    else if(canvasSpriteSelection)message=frameStatus;
    else if(canvasCollisionSelection?.refused)message=canvasCollisionSelection.refused.message;
    else if(canvasCollisionSelection?.pending||canvasSelectedCollision()||retainedDraft){
      message=document.getElementById('editStatus').textContent;
      if(canvasSelectedCollision()&&!tickEdit?.active()&&!showCanvasCoordinatePanel&&!edit.dirty){
        message+=' Use Coordinates in Canvas actions to show the fields.';
      }
    }
    canvasSelectionStatus.hidden=!message;
    if(canvasSelectionStatus.textContent!==message)canvasSelectionStatus.textContent=message;
  }
  function renderCanvasCollisionControls(){
    syncCanvasSelectionStatus();
    const operation=tickEdit?.active()?edit?.operation?.kind:null;
    const groupDraft=pendingTickCollisionGroupDraft();
    const box=edit?.boxes?.[edit.selected];
    const apply=document.getElementById('canvasApplyCoordinates');
    const group=edit?.kind==='clsn1'?'Clsn1':'Clsn2', seed=edit?.prepareSeed;
    const makingLocal=operation==='make-local', returning=operation==='return-to-default';
    const returnProof=returning?seed.tickReturnToDefault:null;
    const declaresDefault=returnProof?.afterOwnership==='default-declared-for-this-element';
    const makeLocalGroup=Boolean(seed?.tickMakeLocal)&&seed.ownership.kind!=='frame-specific';
    const showMakeLocal=makeLocalGroup&&tickEdit?.singleCollisionSelectionReady()&&
      !operation&&!edit.dirty&&!edit.drawNew&&!edit.adding&&!collisionEditPreparePending;
    const makeLocal=document.getElementById('makeCollisionLocal');
    makeLocal.hidden=!showMakeLocal;
    makeLocal.disabled=!showMakeLocal||tickEdit.collisionOwnershipBlocked(seed,'make-local');
    const makeLocalLabel='Make '+group+' local on selected tick';
    const makeLocalText=makeLocal.querySelector('[data-ikm-action-label]');
    if(makeLocalText.textContent!==makeLocalLabel)makeLocalText.textContent=makeLocalLabel;
    makeLocal.setAttribute('aria-label',makeLocalLabel);
    syncTickCollisionReturn(apply, seed, group, groupDraft, makeLocalGroup);
    const showReturn=tickEdit?.active()&&Boolean(seed?.tickReturnToDefault)&&!groupDraft&&!makeLocalGroup;
    const groupOperation=operation==='clear'||returning||makingLocal||(showReturn||showMakeLocal)&&!box;
    const keptCanvasDraft=retainCanvasCollisionDraft(), staleCanvasDraft=keptCanvasDraft&&canvasCollisionDraft.stale;
    const keepDirtyCanvasEditor=!tickEdit?.active()&&keptCanvasDraft;
    if(staleCanvasDraft)document.getElementById('applyBoxEdit').disabled=true;
    const available=(showCanvasCoordinatePanel||tickEdit?.active()||keepDirtyCanvasEditor)&&Boolean(box||groupOperation);
    canvasCollisionControls.hidden=!available;
    if(!available)return;
    const slot=edit.records?.[edit.selected]?.slot??edit.records?.[edit.selected]?.index??edit.selected;
    const label=edit.kind==='size'?'Push / Size':edit.kind.toUpperCase();
    document.getElementById('canvasCollisionTitle').textContent=returning?(declaresDefault?'Declared ':'Inherit ')+group+'Default':
      makingLocal?'Make '+group+' local':operation==='clear'?'Clear '+label:
      (showReturn||showMakeLocal)&&!box?group+' ownership':label+'['+slot+'] coordinates';
    const coordinateGrid=canvasCollisionControls.querySelector('.canvas-coordinate-grid');
    coordinateGrid.hidden=groupOperation;
    coordinateGrid.style.display=groupOperation?'none':'';
    const coordinates=box&&normalized(box);
    canvasCoordinateIds.forEach((suffix,index)=>{
      const input=document.getElementById('canvasBox'+suffix);
      if(document.activeElement!==input)input.value=coordinates?String(Math.round(coordinates[index]*100)/100):'';
      input.disabled=Boolean(collisionEditPreparePending)||groupDraft||staleCanvasDraft;
    });
    apply.disabled=document.getElementById('applyBoxEdit').disabled||Boolean(collisionEditPreparePending)||editRequests.busy();
    const exactInterpolation=edit.kind!=='size'&&tickEdit?.interpolationSplitReviewAvailable?.();
    const reviewLabel=operation==='add'?'Review Box Addition':operation==='delete'?'Review Box Deletion':
      operation==='clear'?'Review Group Clear':returning?'Review Return to '+group+'Default':
      makingLocal?'Review Make '+group+' local':null;
    apply.textContent=exactInterpolation?(reviewLabel||'Review Box Coordinates')+' with exact interpolation split…':
      reviewLabel?reviewLabel+'…':'Apply Edited Coordinates';
    apply.setAttribute('aria-label',apply.textContent);
    const hints={add:'Add this box on the selected ticks.',delete:'Delete this box on the selected ticks.',clear:'Clear this group on the selected ticks.'};
    const returnCount=returnProof?.rects.length;
    const localProof=showMakeLocal||makingLocal?seed.tickMakeLocal:null;
    const localHint=localProof?.available
      ? (localProof.declaresOnOriginalElement?'The original element declares ':'Inherited from ')+
        group+'Default at AIR line '+localProof.fallbackLine+'. '+
        (localProof.rects.length?'The local block keeps the same box geometry.':'The local block adds an explicit '+group+': 0.')
      : localProof?.reason;
    document.getElementById('canvasCollisionHint').textContent=returning
      ? (declaresDefault
        ? 'The resulting element declares '+group+'Default at AIR line '+returnProof.fallbackLine+'. Previewing '+returnCount+' '+(returnCount===1?'box':'boxes')+'.'
        : 'Previewing '+returnCount+' inherited '+(returnCount===1?'box':'boxes')+' from '+group+'Default at AIR line '+returnProof.fallbackLine+'.')+
        ' Review before applying.'
      : makingLocal ? localHint+' Review before applying.'
      : showMakeLocal ? (localHint||'Make local is unavailable on this tick.')+
        (localProof.available&&!tickEdit.currentCollisionOwnershipSeed(seed,'make-local')?
          ' Reopen the collision group on the current finite tick before editing.':'')
      : showReturn&&!box ? seed.tickReturnToDefault.reason||'This tick has an explicit local block with no boxes.'
      : hints[operation] ? hints[operation]+' Shared defaults are preserved.' : 'Drag corners, sides, or the box center.';
    document.getElementById('canvasRevertCoordinates').disabled=Boolean(collisionEditPreparePending);
  }
  function openPushEditChoice(picked=activePush()){if(tickEdit?.active()||!picked?.box||action?.readOnly||sourceFrameRestriction()||!pushTarget()||model.pushOwnerAmbiguous)return;pendingPushChoice=picked;closeCollisionContext();document.getElementById('pushEditConstant').disabled=!model.pushCanEditConstants||Boolean(model.pushboxes?.[document.getElementById('pushType').value]?.localizedLines?.length);document.getElementById('pushEditChoiceDialog').showModal()}
  function beginChosenPushEdit(scope){document.getElementById('pushEditChoiceDialog').close();pendingPushChoice=null;switchRightPanel('pushPanel');if(!makeEdit('size',scope,0))return;document.getElementById('editStatus').textContent=scope==='baseline'?'Editing the native '+document.getElementById('pushType').value+'.sizebox constant.':'Editing an unplaced Size draft. Apply to prepare code for review.';canvas.focus()}
  let pushCodeTarget=null;function showPushCode(code,target){pushCodeTarget=target;document.getElementById('pushCodeText').value=String(code||'');document.getElementById('pushCodeDialog').showModal()}
  document.getElementById('pushEditConstant').onclick=()=>beginChosenPushEdit('baseline');document.getElementById('pushEditState').onclick=()=>beginChosenPushEdit('frame');document.getElementById('pushEditCancel').onclick=()=>{pendingPushChoice=null;document.getElementById('pushEditChoiceDialog').close()};document.getElementById('pushCodeClose').onclick=()=>document.getElementById('pushCodeDialog').close();document.getElementById('pushCodeCopy').onclick=()=>{if(pushCodeTarget)vscode.postMessage({type:'copyPushController',...pushCodeTarget})};addEventListener('message',event=>{if(event.data?.type==='pushApplied'&&event.data.code)showPushCode(event.data.code,event.data.recipeTarget)});
  const renderBoxEditorBeforeCanvasControls=renderBoxEditor;renderBoxEditor=()=>{renderBoxEditorBeforeCanvasControls();renderCanvasCollisionControls()};
  const canvasSelectionObserver=new MutationObserver(syncCanvasSelectionStatus);
  for(const id of ['editStatus','frameEditStatus'])canvasSelectionObserver.observe(document.getElementById(id),{childList:true});
  document.getElementById('makeCollisionLocal').onclick=()=>{
    if(!tickEdit?.active()||!edit||edit.kind==='size'||edit.dirty||
        tickEdit.collisionOwnershipBlocked(edit.prepareSeed,'make-local'))return;
    requestCollisionEditSeed(edit.kind,0,'make-local');
  };
  canvasCoordinateIds.forEach(suffix=>{document.getElementById('canvasBox'+suffix).oninput=event=>{const source=document.getElementById('box'+suffix);source.value=event.target.value;source.dispatchEvent(new Event('input',{bubbles:true}))}});
  document.getElementById('canvasApplyCoordinates').onclick=()=>applySelectedBoxEdit('canvas');document.getElementById('canvasRevertCoordinates').onclick=()=>document.getElementById('revertBoxEdit').click();
  function spriteMoveTypingTarget(target){return Boolean(target?.matches?.('input,textarea,select,[contenteditable="true"]'))}
  function setSpriteMoveModifier(value){spriteMoveModifier=Boolean(value);if(!spriteOffsetDrag)canvas.style.cursor=spriteMoveModifier||spriteMoveArmed?'grab':'move'}
  document.addEventListener('keydown',event=>{if(event.key.toLowerCase()==='x'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!spriteMoveTypingTarget(event.target)){setSpriteMoveModifier(true);if(document.activeElement===canvas)event.preventDefault()}},true);document.addEventListener('keyup',event=>{if(event.key.toLowerCase()==='x')setSpriteMoveModifier(false)},true);addEventListener('blur',()=>setSpriteMoveModifier(false));
  function syncSpriteOffsetFields(frame){for(const id of ['frameX','timelineX'])document.getElementById(id).value=String(frame.x);for(const id of ['frameY','timelineY'])document.getElementById(id).value=String(frame.y)}
  const pointerDownBeforeSpriteMove=canvas.onpointerdown,pointerMoveBeforeSpriteMove=canvas.onpointermove,pointerUpBeforeSpriteMove=canvas.onpointerup,pointerCancelBeforeSpriteMove=canvas.onpointercancel,pointerLostBeforeSpriteMove=canvas.onlostpointercapture;
  canvas.onpointerdown=event=>{if(pendingTickCollisionGroupDraft())return;if(event.button===0&&(spriteMoveModifier||spriteMoveArmed)){if(tickEdit?.active())return;const frame=current();if(!frame||action?.readOnly){document.getElementById('frameEditStatus').textContent='This sprite frame is not editable.';return}if(edit?.dirty){document.getElementById('editStatus').textContent='Apply or Revert the collision-box edit before moving the sprite.';return}playing=false;document.getElementById('play').textContent='Play';pointer=event.pointerId;canvas.setPointerCapture(event.pointerId);spriteOffsetDrag={pointerId:event.pointerId,start:localPoint(event),frame,originalX:Number(frame.x)||0,originalY:Number(frame.y)||0,moved:false};canvas.style.cursor='grabbing';document.getElementById('frameEditStatus').textContent='Moving sprite AIR offset…';event.preventDefault();return}pointerDownBeforeSpriteMove(event);if(editDrag)canvas.style.cursor=editDrag.mode==='move'?'grabbing':collisionHandleCursor(editDrag)};
  canvas.onpointermove=event=>{if(spriteOffsetDrag&&event.pointerId===spriteOffsetDrag.pointerId){const point=localPoint(event),dx=Math.round(point[0]-spriteOffsetDrag.start[0]),dy=Math.round(point[1]-spriteOffsetDrag.start[1]);spriteOffsetDrag.frame.x=spriteOffsetDrag.originalX+dx;spriteOffsetDrag.frame.y=spriteOffsetDrag.originalY+dy;spriteOffsetDrag.moved=spriteOffsetDrag.moved||dx!==0||dy!==0;syncSpriteOffsetFields(spriteOffsetDrag.frame);draw();return}pointerMoveBeforeSpriteMove(event)};
  function finishSpriteOffsetDrag(event,apply){if(!spriteOffsetDrag||event.pointerId!==spriteOffsetDrag.pointerId)return false;const draft=spriteOffsetDrag;spriteOffsetDrag=null;pointer=null;canvas.releasePointerCapture?.(event.pointerId);if(!apply){draft.frame.x=draft.originalX;draft.frame.y=draft.originalY;syncSpriteOffsetFields(draft.frame);document.getElementById('frameEditStatus').textContent='Sprite move cancelled.';draw()}else if(draft.moved){queueFrameAutoApply('timeline');document.getElementById('frameEditStatus').textContent='Sprite offset changed. Updating the focused AIR frame…'}if(sameCanvasSelectionPose(canvasSpriteSelection)&&(draft.moved||!apply))canvasSpriteSelection.finishedStatus=document.getElementById('frameEditStatus').textContent;spriteMoveArmed=false;syncCanvasSelectionStatus();canvas.style.cursor=spriteMoveModifier?'grab':'move';return true}
  canvas.onpointerup=event=>{if(!finishSpriteOffsetDrag(event,true))pointerUpBeforeSpriteMove(event)};canvas.onpointercancel=event=>{if(!finishSpriteOffsetDrag(event,false))pointerCancelBeforeSpriteMove(event)};canvas.onlostpointercapture=event=>{if(!finishSpriteOffsetDrag(event,false))pointerLostBeforeSpriteMove(event)};
  canvas.addEventListener('pointermove',event=>{if(pointer!==null||spriteOffsetDrag||previewGuides?.active())return;if(spriteMoveModifier||spriteMoveArmed){canvas.style.cursor='grab';return}const point=localPoint(event);if(edit&&Number.isInteger(edit.selected)){const hit=boxHit(edit.boxes[edit.selected],point,7/zoom);if(hit){canvas.style.cursor=collisionHandleCursor(hit);return}}canvas.style.cursor=pickCandidates(point).some(item=>item.kind==='clsn1'||item.kind==='clsn2'||item.kind==='size')?'pointer':'move'});canvas.addEventListener('pointerleave',()=>{if(pointer===null&&!spriteOffsetDrag)canvas.style.cursor=spriteMoveModifier||spriteMoveArmed?'grab':'move'});canvas.style.cursor='move';
  document.getElementById('collisionContextSelectSprite').onclick=()=>{if(!current()||action?.readOnly||sourceFrameRestriction()){collisionContextStatus.textContent=sourceFrameRestriction()||'This sprite frame is not editable.';return}if(document.body.dataset.airInspectorLocal!=='true'&&(tickEdit?.active()||edit?.dirty)){collisionContextStatus.textContent=edit?.dirty?'Apply or Revert the collision-box edit before moving the sprite.':'Use Per-tick sprite controls, or switch to Traditional to drag the sprite.';return}spriteMoveArmed=true;activateCanvasEditPanel('framePanel');document.getElementById('frameEditStatus').textContent='Sprite selected. Drag it once, or hold X whenever you want to move its AIR X/Y offset.';if(document.body.dataset.airInspectorLocal!=='true'){canvasSpriteSelection=canvasSelectionPose();syncCanvasSelectionStatus()}closeCollisionContext();canvas.focus();canvas.style.cursor='grab'};
  tickEditApi.syncCollisionReturn = renderCanvasCollisionControls;
  renderCanvasCollisionControls();
  function collisionContextSelectionSnapshot(){return collisionContextMenu.hidden?null:{action:action?.number,frameIndex,item:collisionContextItem?{...collisionContextItem,box:[...collisionContextItem.box]}:null}}
  function invalidateCollisionContext(message){
    if(collisionContextItem?.fromSelection){
      if(collisionContextMenu.contains(document.activeElement))document.getElementById('collisionContextClose').focus();
      collisionContextBoxes.textContent='';document.getElementById('collisionContextCopy').disabled=true;document.getElementById('collisionContextCut').disabled=true;
    }
    collisionContextItem=null;collisionContextHover=null;collisionContextPending=null;collisionContextSource.value='';collisionContextSource.disabled=true;document.getElementById('collisionContextSelect').disabled=true;document.getElementById('collisionContextStage').disabled=true;collisionContextStatus.textContent=message;draw();
  }
  function refreshedCollisionContextItem(snapshot){const prior=snapshot?.item,frame=current();if(!prior||!frame)return null;if(prior.fromSelection)return selectedCollisionContextItems().find(item=>item.kind===prior.kind&&item.slot===prior.slot)||null;if(prior.kind==='size'){const push=activePush();return push?.box?{...prior,...push,kind:'size',slot:0,box:normalized(push.box),filled:true}:null}if(!['clsn1','clsn2'].includes(prior.kind))return null;const records=frame[prior.kind+'Records']||[],index=records.findIndex((record,at)=>(Number.isSafeInteger(record?.index)?record.index:at)===prior.slot),record=records[index],box=frame[prior.kind]?.[index];return box?{...prior,index,box:normalized(box),filled:record?.filled!==false,sourceLine:Number.isSafeInteger(record?.line)?record.line:Number.isSafeInteger(record?.sourceLine)?record.sourceLine:null}:null}
  function restoreCollisionContextAfterSelection(snapshot){if(!snapshot||collisionContextMenu.hidden)return;if(action?.number!==snapshot.action||frameIndex!==snapshot.frameIndex){invalidateCollisionContext('The AIR animation or frame changed. Reopen Canvas actions to inspect the current frame.');return}if(!snapshot.item)return;const refreshed=refreshedCollisionContextItem(snapshot);if(!refreshed){invalidateCollisionContext('That collision or push box is no longer present. Reopen Canvas actions to inspect the current frame.');return}collisionContextItem=refreshed;collisionContextHover=refreshed;collisionContextSource.value=refreshed.filled?collisionContextLine(refreshed):'';const button=[...collisionContextBoxes.querySelectorAll('button[data-kind][data-slot]')].find(candidate=>candidate.dataset.kind===refreshed.kind&&Number(candidate.dataset.slot)===refreshed.slot);if(button)button.textContent=collisionContextItemLabel(refreshed);draw()}
  const selectActionBeforeCollisionContext=selectAction;selectAction=(...args)=>{const snapshot=collisionContextSelectionSnapshot(),result=selectActionBeforeCollisionContext(...args);restoreCollisionContextAfterSelection(snapshot);return result};const selectFrameBeforeCollisionContext=selectFrame;selectFrame=(...args)=>{const snapshot=collisionContextSelectionSnapshot(),result=selectFrameBeforeCollisionContext(...args);restoreCollisionContextAfterSelection(snapshot);return result};const applyModelBeforeCollisionContext=applyModel;applyModel=(...args)=>{const snapshot=collisionContextSelectionSnapshot(),result=applyModelBeforeCollisionContext(...args);restoreCollisionContextAfterSelection(snapshot);return result};
  collisionContextDragHandle.addEventListener('pointerdown',beginCollisionContextDrag);collisionContextDragHandle.addEventListener('pointermove',moveCollisionContextDrag);collisionContextDragHandle.addEventListener('pointerup',finishCollisionContextDrag);collisionContextDragHandle.addEventListener('pointercancel',finishCollisionContextDrag);for(const type of ['pointerdown','click','wheel','selectstart'])collisionContextMenu.addEventListener(type,protectCollisionContextInteraction);document.addEventListener('pointerdown',dismissCollisionContextFromPointer);document.addEventListener('click',dismissCollisionContextFromPointer);document.addEventListener('keydown',trapCollisionContextFocus,true);addEventListener('resize',()=>{if(!collisionContextMenu.hidden&&collisionContextPosition)positionCollisionContext(collisionContextPosition.left,collisionContextPosition.top)});
  </script></body>`).replace('<script nonce="' + token + '">', collisionContextHtml.replace('<dialog id="pushEditChoiceDialog"', collisionAppearanceDialogHtml+'<dialog id="pushEditChoiceDialog"') + '<script nonce="' + token + '">');
  page = page.replace('<div id="collisionContextDragHandle" class="collision-context-title" title=', '<div id="collisionContextDragHandle" class="collision-context-title" role="group" title=');
  page = page.replace('<b>Boxes under pointer</b>', '<b id="collisionContextListTitle">Boxes under pointer</b>')
    .replace('Hovered box AIR text</label>', 'Collision box AIR text</label>')
    .replace('aria-label="Editable AIR text for hovered collision box"','aria-label="Editable collision box AIR text"');
  page = page.replace('<kbd>X</kbd> + drag moves the current sprite and updates its AIR X/Y offset', '<kbd>Arrow keys</kbd> move selected boxes or the selected sprite by 1 · <kbd>Shift</kbd> moves by 10<br><kbd>X</kbd> + drag moves the current sprite and updates its AIR X/Y offset');
  page = page.replace('</script></body>', `
  let keyboardCollisionNudge=null,keyboardNudgeTimer=0,collisionNudgePending=false,keyboardPushNudgeEdit=null;
  function abandonKeyboardCollisionNudge(){clearTimeout(keyboardNudgeTimer);keyboardNudgeTimer=0;keyboardCollisionNudge=null}
  function restoreKeyboardCollisionNudge(){const state=keyboardCollisionNudge;abandonKeyboardCollisionNudge();if(!state||!edit||edit.kind!==state.kind||action?.number!==state.action||frameIndex!==state.elementIndex)return;for(const [index,box] of state.originals)if(edit.boxes[index])edit.boxes[index]=[...box];edit.dirty=false;edit.operation=null;renderBoxEditor();draw()}
  function submitKeyboardCollisionNudge(){clearTimeout(keyboardNudgeTimer);keyboardNudgeTimer=0;const state=keyboardCollisionNudge;if(!state||collisionNudgePending)return;if(!edit||edit.kind!==state.kind||action?.number!==state.action||frameIndex!==state.elementIndex){abandonKeyboardCollisionNudge();return}const indices=[...state.originals.keys()],afterBoxes=indices.map(index=>normalized(edit.boxes[index]).map(value=>Math.round(value))),beforeBoxes=indices.map(index=>state.originals.get(index).map(value=>Math.round(value)));collisionNudgePending=true;document.getElementById('editStatus').textContent='Reviewing '+indices.length+' keyboard-nudged collision box'+(indices.length===1?'':'es')+'…';vscode.postMessage({type:'collisionNudgeMutation',action:state.action,elementIndex:state.elementIndex,groupKey:state.kind,slots:state.slots,beforeBoxes,afterBoxes,dx:state.dx,dy:state.dy})}
  const selectActionBeforeKeyboardNudge=selectAction;selectAction=(...args)=>{abandonKeyboardCollisionNudge();keyboardPushNudgeEdit=null;return selectActionBeforeKeyboardNudge(...args)};const selectFrameBeforeKeyboardNudge=selectFrame;selectFrame=(...args)=>{abandonKeyboardCollisionNudge();keyboardPushNudgeEdit=null;return selectFrameBeforeKeyboardNudge(...args)};const applyModelBeforeKeyboardNudge=applyModel;applyModel=(...args)=>{abandonKeyboardCollisionNudge();keyboardPushNudgeEdit=null;return applyModelBeforeKeyboardNudge(...args)};
  function nudgeCollisionSelection(dx,dy){if(!edit?.selectedSet?.size)return false;if(tickEdit?.active()){document.getElementById('editStatus').textContent='Edit one CLSN box through its coordinate controls in Per-tick mode.';return true;}if(model.transfer?.role==='source'||action?.readOnly||collisionEditPreparePending||editRequests.busy()||collisionClipboardPending||collisionNudgePending||collisionEditReview){document.getElementById('editStatus').textContent='Wait for the current reviewed collision or Size edit before nudging.';return true}const indices=[...edit.selectedSet].filter(index=>Number.isSafeInteger(index)&&edit.boxes?.[index]);if(!indices.length)return false;if(edit.kind==='size'){if(edit.dirty&&keyboardPushNudgeEdit!==edit){document.getElementById('editStatus').textContent='Apply or Revert the pending Size edit before keyboard nudging.';return true}const box=edit.boxes[edit.selected];if(!box)return false;if(!edit.dirty)keyboardPushNudgeEdit=edit;edit.boxes[edit.selected]=[box[0]+dx,box[1]+dy,box[2]+dx,box[3]+dy];markEdited();document.getElementById('editStatus').textContent='Nudged the selected Push / Size box by '+dx+', '+dy+'. Use the existing '+(edit.scope==='frame'?'Save Frame Override':'Apply to CNS')+' action to review its chosen destination.';return true}if(!['clsn1','clsn2'].includes(edit.kind))return false;if(edit.dirty&&!keyboardCollisionNudge){document.getElementById('editStatus').textContent='Apply or Revert the pending collision edit before keyboard nudging.';return true}if(!keyboardCollisionNudge){const slots=indices.map(index=>Number(edit.records?.[index]?.slot??edit.records?.[index]?.index));if(slots.some(slot=>!Number.isSafeInteger(slot))){document.getElementById('editStatus').textContent='The selected collision indices are not authoritative enough to nudge.';return true}keyboardCollisionNudge={action:action.number,elementIndex:frameIndex,kind:edit.kind,slots,originals:new Map(indices.map(index=>[index,[...normalized(edit.boxes[index])]])),dx:0,dy:0}}const state=keyboardCollisionNudge;if(state.action!==action.number||state.elementIndex!==frameIndex||state.kind!==edit.kind){restoreKeyboardCollisionNudge();document.getElementById('editStatus').textContent='The AIR selection changed before the collision nudge could be reviewed.';return true}for(const index of state.originals.keys()){const box=edit.boxes[index];edit.boxes[index]=[box[0]+dx,box[1]+dy,box[2]+dx,box[3]+dy]}state.dx+=dx;state.dy+=dy;clearCollisionEditReview();markCollisionDraftDirty();edit.operation={kind:'edit'};renderBoxEditor();draw();document.getElementById('editStatus').textContent='Nudged '+state.originals.size+' selected '+edit.kind.toUpperCase()+' box'+(state.originals.size===1?'':'es')+' by '+state.dx+', '+state.dy+'. Release the keys to review one undoable AIR edit.';clearTimeout(keyboardNudgeTimer);keyboardNudgeTimer=setTimeout(submitKeyboardCollisionNudge,220);return true}
  function nudgeArmedSprite(dx,dy){if(!spriteMoveArmed)return false;if(tickEdit?.active())return true;const frame=current();if(!frame||model.transfer?.role==='source'||action?.readOnly||actionMutationBusy||editRequests.busy()||collisionEditPreparePending||collisionClipboardPending||collisionNudgePending||collisionEditReview||edit?.dirty){document.getElementById('frameEditStatus').textContent=action?.readOnly||model.transfer?.role==='source'?'This sprite frame is read-only.':'Finish the pending edit before nudging the selected sprite.';return true}if(frameFormsDirty()&&!frameAutoTimer){document.getElementById('frameEditStatus').textContent='Wait for the current frame-field edit before nudging the selected sprite.';return true}frame.x=(Number(frame.x)||0)+dx;frame.y=(Number(frame.y)||0)+dy;syncSpriteOffsetFields(frame);draw();queueFrameAutoApply('timeline');const message='Nudged selected sprite AIR offset by '+dx+', '+dy+'. The current frame will update automatically; VS Code Undo is available.';document.getElementById('frameEditStatus').textContent=message;document.getElementById('timelineStatus').textContent=message;return true}
  document.addEventListener('keydown',event=>{if(event.target!==canvas||spriteMoveTypingTarget(event.target)||event.ctrlKey||event.metaKey||event.altKey)return;const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];if(!delta)return;const step=event.shiftKey?10:1,dx=delta[0]*step,dy=delta[1]*step;if(nudgeCollisionSelection(dx,dy)||nudgeArmedSprite(dx,dy)){event.preventDefault();event.stopImmediatePropagation()}},true);
  document.getElementById('revertBoxEdit').addEventListener('click',()=>{abandonKeyboardCollisionNudge();keyboardPushNudgeEdit=null});
  addEventListener('message',event=>{const message=event.data;if(message.type==='collisionNudgeMutationResult'){collisionNudgePending=false;if(message.applied){keyboardCollisionNudge=null;edit=null;editDrag=null;canvas.classList.remove('editing');renderCollisionOwnership();renderBoxEditor();draw()}else restoreKeyboardCollisionNudge();document.getElementById('editStatus').textContent=message.message||'Collision-box nudge finished.'}else if(message.type==='error'&&message.operation==='collisionNudgeMutation'){collisionNudgePending=false;restoreKeyboardCollisionNudge();document.getElementById('editStatus').textContent=message.message||'Collision-box nudge failed.'}else if(message.type==='pushApplied')keyboardPushNudgeEdit=null});
  </script></body>`);
  page = page.replace('<button id="collisionContextSelectSprite" type="button">Select sprite to move</button>', '<button id="collisionContextSelectSprite" type="button">Select sprite to move</button><button id="collisionContextAlignmentLayers" type="button">Add / remove alignment layers…</button>')
    .replace("document.getElementById('collisionContextSelectSprite').onclick=", "document.getElementById('collisionContextAlignmentLayers').onclick=()=>{closeCollisionContext();vscode.postMessage({type:'openAlignmentLayers',action:action?.number,elementIndex:frameIndex})};document.getElementById('collisionContextSelectSprite').onclick=");
  page = page.replace('>Stage text edit</button>', '>Apply Edited Coordinates</button>');
  page = page.replace('selectedActions=new Set(saved.selectedActions||[]),actionAnchor=null', 'selectedActions=new Set((saved.airPath===model.airPath?saved.selectedActions:model.initialMarkedActions)||[]),actionAnchor=model.initialActionAnchor??null');
  const transferControls = model.transfer
    ? `<b>TRANSFER ${String(model.transfer.role || 'endpoint').toUpperCase()}</b><button data-air-transfer="quick">Quick Transfer…</button><button data-air-transfer="copy"${model.transfer.role === 'source' ? '' : ' hidden'}>Copy Selected</button><button data-air-transfer="browser">Open Lists</button><button data-air-transfer="source">Change Source…</button><button data-air-transfer="destination">Change Destination…</button><button data-air-transfer="swap">Swap Sides</button><button data-air-transfer="exit">Exit Transfer</button>`
    : '<button data-air-transfer="quick">Quick Transfer…</button><button id="openAirTransfer" type="button" data-air-transfer="open" aria-label="Open pinned AIR Transfer" title="Pin this AIR as the Source and choose a Destination AIR" data-ikm-action-icon="⇄"><span data-ikm-action-label>Open pinned AIR Transfer</span></button>';
  if(model.transfer) {
    page=page.replace('<div class="workspace">', '<section id="airTransferEndpoints" aria-label="Pinned AIR Transfer">'+transferControls+'</section><div class="workspace">')
      .replace('</style>', '#airTransferEndpoints{display:flex;flex-wrap:wrap;align-items:center;gap:4px 7px;flex:none;min-width:0;padding:4px 8px;border-bottom:1px solid var(--vscode-panel-border)}#airTransferEndpoints>button{max-width:100%}</style>');
  } else if(!stageSource) {
    page=page.replace('<span class="title" id="title"></span>', '<span class="title" id="title"></span>'+transferControls);
  }
  page=page.replace('</script></body>', `for(const button of document.querySelectorAll('[data-air-transfer]'))button.onclick=()=>vscode.postMessage({type:'airTransferCommand',command:button.dataset.airTransfer,marked:[...selectedActions]});if(model.transfer?.role==='source'){for(const id of['saveAir','saveAirAs','newAction','duplicateAction','deleteSelectedActions','applyFrame','timelineApply','timelineAdd','timelineDuplicate','timelineMoveEarlier','timelineMoveLater','timelineDelete','addFrame','duplicateFrame','moveFrameEarlier','moveFrameLater','deleteFrame','batchFrameProperties','applyBoxEdit','addBox','deleteBox','batchClsn2','saveRuntime','removeRuntime']){const control=document.getElementById(id);if(control)control.disabled=true}document.getElementById('sync').textContent='Pinned read-only Transfer Source'}</script></body>`);
  page = page.replace("if(control)control.disabled=true}document.getElementById('sync').textContent='Pinned read-only Transfer Source'", "if(control){control.disabled=true;control.title='This AIR is pinned as the read-only Transfer Source. Switch or exit Transfer mode to edit it.'}}document.getElementById('sync').textContent='Pinned read-only Transfer Source'");
  page = page.replace('<dialog id="newActionDialog" ', '<dialog id="newActionDialog" aria-labelledby="newActionDialogTitle" ')
    .replace('<h2>New AIR Animation</h2>', '<h2 id="newActionDialogTitle">New AIR Animation</h2>')
    .replace('<dialog id="airTextDialog" ', '<dialog id="airTextDialog" aria-labelledby="airTextTitle" ')
    .replace('<select id="actionSort" ', '<label class="block" for="actionSort">Sort animations</label><select id="actionSort" ')
    .replace('<div id="actionSelectionStatus" class="muted">', '<div id="actionSelectionStatus" class="muted" role="status" aria-live="polite">');
  page = page.replace('</script></body>', `
  function refreshActionListAvailability(){const list=visibleActions(),state=airActionListAvailability({busy:actionMutationBusy,hasAction:Boolean(action),visibleCount:list.length,markedCount:selectedActions.size,currentVisible:Boolean(action&&list.some(item=>item.number===action.number)),allVisibleMarked:list.length>0&&list.every(item=>selectedActions.has(item.number))});setDisabledReason('previousAction',state.previous.disabled,state.previous.reason,'Select the previous visible animation');setDisabledReason('nextAction',state.next.disabled,state.next.reason,'Select the next visible animation');setDisabledReason('markVisibleActions',state.markVisible.disabled,state.markVisible.reason,'Mark every animation shown by the current filter');setDisabledReason('clearActionMarks',state.clearMarks.disabled,state.clearMarks.reason,'Clear the animation batch selection')}
  function decorateActionListAccessibility(){const root=document.getElementById('actions'),buttons=[...root.querySelectorAll('[data-action]')];for(const [index,button] of buttons.entries()){const number=Number(button.dataset.action);button.setAttribute('aria-current',String(Boolean(action&&action.number===number)));button.setAttribute('aria-pressed',String(selectedActions.has(number)));button.addEventListener('click',()=>focusActionButton(number));button.addEventListener('keydown',event=>{const next=airActionFocusIndex(buttons.length,index,event.key);if(next<0)return;event.preventDefault();buttons[next].focus()})}if(!buttons.length){const empty=document.createElement('p');empty.className='muted';empty.setAttribute('role','status');empty.textContent=model.actions.length?'No animations match the current filter. Clear or change the filter.':'No AIR animations exist yet. Use New Action to create one.';root.append(empty)}}
  const refreshActionableDisabledReasonsBeforeActionList=refreshActionableDisabledReasons;refreshActionableDisabledReasons=function(){const result=refreshActionableDisabledReasonsBeforeActionList();refreshActionListAvailability();return result};
  const renderActionsBeforeAccessibility=renderActions;renderActions=function(){const result=renderActionsBeforeAccessibility();decorateActionListAccessibility();refreshActionListAvailability();return result};
  renderActions();
  </script></body>`);
  page = page.replace('</script></body>', `
  ${require('./media_input').clientScript()}
  function zoomAirAt(value,clientX,clientY){const next=Math.max(.25,Math.min(8,value)),rect=canvas.getBoundingClientRect();if(!rect.width||!rect.height||next===zoom)return;const x=(clientX-rect.left)*canvas.width/rect.width-canvas.width/2,y=(clientY-rect.top)*canvas.height/rect.height-canvas.height/2,ratio=next/zoom;panX=x-(x-panX)*ratio;panY=y-(y-panY)*ratio;setZoom(next)}
  canvas.onwheel=null;canvas.addEventListener('wheel',event=>{event.preventDefault();zoomAirAt(zoom*mediaWheelFactor(event),event.clientX,event.clientY)},{passive:false});
  function zoomAirCentered(direction){const rect=canvas.getBoundingClientRect();zoomAirAt(zoom*(direction>0?1.2:1/1.2),rect.left+rect.width/2,rect.top+rect.height/2)}
  canvas.addEventListener('keydown',event=>{if(event.target!==canvas)return;const direction=mediaZoomKey(event);if(!direction)return;event.preventDefault();zoomAirCentered(direction)});
  function guideDragHit(event){
    if(!previewGuides?.visible()||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||edit||pendingTickCollisionGroupDraft()||tickEdit?.active()||spriteMoveModifier||spriteMoveArmed||spriteOffsetDrag||pointer!==null)return null;
    if(globalThis.ikemenPreviewLayers&&!document.getElementById('layerPanel')?.hidden)return null;
    if(document.getElementById('runtimeKind').value==='transformclsn'&&document.getElementById('showRuntime').checked)return null;
    const hit=previewGuides.hit(event);
    return hit&&(!current()||!pickCandidates(localPoint(event)).length)?hit:null;
  }
  if(previewGuides){
    const beforeGuide={down:canvas.onpointerdown,move:canvas.onpointermove,up:canvas.onpointerup,cancel:canvas.onpointercancel,lost:canvas.onlostpointercapture,double:canvas.ondblclick};
    canvas.onpointerdown=event=>{if(previewGuides.active())return;if(event.button===0&&guideDragHit(event)&&previewGuides.begin(event))return;beforeGuide.down?.(event)};
    canvas.onpointermove=event=>{if(!previewGuides.move(event))beforeGuide.move?.(event)};
    canvas.onpointerup=event=>{if(!previewGuides.end(event))beforeGuide.up?.(event)};
    canvas.onpointercancel=event=>{if(!previewGuides.end(event,true))beforeGuide.cancel?.(event)};
    canvas.onlostpointercapture=event=>{if(!previewGuides.end(event,true))beforeGuide.lost?.(event)};
    canvas.ondblclick=event=>{if(guideDragHit(event)){event.preventDefault();return}beforeGuide.double?.(event)};
    canvas.addEventListener('pointermove',event=>{if(previewGuides.active())return;const hit=guideDragHit(event);if(hit)canvas.style.cursor=hit==='x'?'ew-resize':'ns-resize'});
    document.getElementById('previewGuidesToggle').addEventListener('change',()=>document.dispatchEvent(new Event('ikemaker-toolbar-state-changed')));
  }
  const rulersToggle=document.getElementById('airRulersToggle');
  if(rulersToggle){
    rulersToggle.ikemakerToolbarSync=()=>rulersToggle.setAttribute('aria-pressed',String(rulersVisible));
    rulersToggle.ikemakerToolbarRun=()=>{rulersVisible=!rulersVisible;rulersToggle.ikemakerToolbarSync();saveAirView();draw()};
    rulersToggle.ikemakerToolbarSync();
    const axis=document.getElementById('axis');
    axis.ikemakerToolbarSync=()=>axis.setAttribute('aria-pressed',String(axis.classList.contains('active')));
    axis.ikemakerToolbarSync();
    const secondary=document.getElementById('airSecondaryCrossToggle');
    secondary.ikemakerToolbarSync=()=>{
      const hidden=(canvasAppearance?.origin()||configuredOrigin).style==='none';
      secondary.disabled=hidden;
      secondary.title=hidden?'Canvas origin style is Hidden. Choose a visible origin style to show the Secondary cross.':'Show or hide the placed element origin';
      secondary.setAttribute('aria-pressed',String(secondaryCrossShown()));
    };
    secondary.ikemakerToolbarRun=()=>{if((canvasAppearance?.origin()||configuredOrigin).style==='none')return;secondaryCrossVisible=!secondaryCrossVisible;secondary.ikemakerToolbarSync();saveAirView();draw()};
    secondary.ikemakerToolbarSync();
    for(const [checkboxId,buttonId] of [['clsn1','quickToggleClsn1'],['clsn2','quickToggleClsn2']]){
      const checkbox=document.getElementById(checkboxId),button=document.getElementById(buttonId);
      button.ikemakerToolbarSync=()=>{
        button.classList.toggle('active',checkbox.checked);
        button.setAttribute('aria-pressed',String(checkbox.checked));
      };
      checkbox.addEventListener('change',()=>{button.ikemakerToolbarSync();document.dispatchEvent(new Event('ikemaker-toolbar-state-changed'))});
      button.ikemakerToolbarSync();
    }
  }
  for(const [id,direction] of [['airZoomOut',-1],['airZoomIn',1]]){const button=document.getElementById(id);if(button)button.ikemakerToolbarRun=()=>zoomAirCentered(direction); }
  const airViewerDialogOpeners=new WeakMap();
  function restoreAirViewerDialogFocus(dialog,target,focusAtClose=document.activeElement){requestAnimationFrame(()=>{if(!target?.isConnected||target.disabled)return;const active=document.activeElement,owned=!active||active===document.body||active===dialog||active===focusAtClose||active===target;if(owned&&document.activeElement!==target)target.focus()})}
  function bindAirViewerDialog(openerId,dialogId,initialId){const opener=document.getElementById(openerId),dialog=document.getElementById(dialogId),initial=document.getElementById(initialId);if(!opener||!dialog)return;opener.addEventListener('click',event=>{airViewerDialogOpeners.set(dialog,event.currentTarget);requestAnimationFrame(()=>{const active=document.activeElement;if(dialog.open&&initial?.isConnected&&(active===event.currentTarget||active===document.body||active===dialog))initial.focus()})},true);dialog.addEventListener('close',()=>{const target=airViewerDialogOpeners.get(dialog),focusAtClose=document.activeElement;airViewerDialogOpeners.delete(dialog);restoreAirViewerDialogFocus(dialog,target,focusAtClose)})}
  bindAirViewerDialog('newAction','newActionDialog','newActionNumber');bindAirViewerDialog('airText','airTextDialog','airTextContent');bindAirViewerDialog('openAlignmentTool','alignmentDialog','alignmentX');bindAirViewerDialog('collisionContextEditPush','pushEditChoiceDialog','pushEditConstant');
  for(const id of ['airSaveStatus','frameEditStatus','editStatus','timelineStatus','collisionAffectedStatus','collisionContextStatus','sourceSummary','sourceConfidence','error']){const node=document.getElementById(id);if(node){node.setAttribute('role','status');node.setAttribute('aria-live','polite')}}
  document.getElementById('pushCodeText')?.setAttribute('aria-label','Generated push-box state code');
  </script></body>`);
  page = page.replace('</p></details><h3>Animation frame', `</p>${workflowHtml(workflowFor('air', { hasSff: Boolean(model.sffPath), actions: (model.actions || []).length, collisions, hasRuntime: Boolean((model.pushboxes || []).length || (model.pushOverrides || []).length || (model.runtimeEntries || []).length), hasSources: Boolean((model.sourceFiles || []).length) }))}</details>${taskRecipesHtml('air', model.experience)}${advancedActionBarHtml('air', model.experience)}<h3>Animation frame`).replace('<button id="experience" title="Configure expanded or compact explanations for SFF, AIR, SND, and palette work">', `${launchControlsHtml(stageSource ? 'stage' : 'air', stageHeaderOptions)}<button id="experience" title="Configure expanded or compact explanations for SFF, AIR, SND, and palette work">`).replace('<button id="openSff">Open SFF</button><button id="airText">Animation AIR Text</button><button id="airSource">Open AIR Text Editor</button>', '<button id="openSff">Open SFF</button><button id="airText">Animation AIR Text</button><button id="airSource">Open AIR Text Editor</button><button id="gifToAir" title="Deliberately create or replace one AIR action from a GIF frame sequence; this is separate from SFF intake">GIF → AIR…</button><button id="actionLog" title="Open the editable AIR action log; use Refresh AIR Action Log to regenerate entries">AIR Log</button>').replace('<input id="search" placeholder="Filter actions">', '<details><summary>Action list display</summary><label class="block"><input id="showActionThumbs" type="checkbox"> Static thumbnails</label><p class="muted">Thumbnails never animate. Ctrl selects individual actions; Shift selects a range. Delete removes the selection after review.</p></details><label class="block" for="search">Find animation</label><input id="search" aria-label="Find AIR animation" placeholder="Filter actions">').replace('.action.selected{background:', '.action.marked{box-shadow:inset 3px 0 var(--vscode-charts-green)}.action-thumb{width:48px;height:48px;object-fit:contain;image-rendering:pixelated;background:#252525;margin-right:7px;vertical-align:middle}.action.selected{background:').replace("document.getElementById('airText').onclick=()=>document.getElementById('airTextDialog').show();document.getElementById('airTextClose').onclick=()=>document.getElementById('airTextDialog').close();document.getElementById('airTextEdit').onclick=document.getElementById('airSource').onclick=()=>{if(action)vscode.postMessage({type:'reveal',line:action.line})};document.getElementById('openSff').onclick=()=>{const frame=current();if(frame)vscode.postMessage({type:'openSff',navigationSelection:{group:action.number,frameIndex},group:frame.group,number:frame.index,line:frame.line});else if(canOpenBoundSffWithoutFrame())vscode.postMessage(action?{type:'openSff',navigationSelection:{group:action.number}}:{type:'openSff'})};", "document.getElementById('airText').onclick=()=>document.getElementById('airTextDialog').show();document.getElementById('airTextClose').onclick=()=>document.getElementById('airTextDialog').close();document.getElementById('airTextEdit').onclick=document.getElementById('airSource').onclick=()=>{if(action)vscode.postMessage({type:'reveal',line:action.line})};document.getElementById('openSff').onclick=()=>{const frame=current();if(frame)vscode.postMessage({type:'openSff',navigationSelection:{group:action.number,frameIndex},group:frame.group,number:frame.index,line:frame.line});else if(canOpenBoundSffWithoutFrame())vscode.postMessage(action?{type:'openSff',navigationSelection:{group:action.number}}:{type:'openSff'})};document.getElementById('gifToAir').onclick=()=>vscode.postMessage({type:'gifToAir',action:action&&action.number});document.getElementById('actionLog').onclick=()=>vscode.postMessage({type:'command',command:'air.openActionLog'});").replace("document.getElementById('search').oninput=renderActions;", "document.getElementById('search').oninput=renderActions;document.getElementById('showActionThumbs').onchange=renderActions;").replace("window.addEventListener('message',e=>{const m=e.data;", "window.addEventListener('message',e=>{const m=e.data;if(m.type==='actionThumbnails'){if(m.paletteGeneration!==(thumbs.generation||0))return;for(const item of model.actions)actionThumbs.set(item.number,null);for(const item of m.items||[])actionThumbs.set(item.action,item.dataUri);renderActions();return}if(m.type==='actionsDeleted'){for(const number of m.actions||[])selectedActions.delete(number);actionAnchor=null;return}").replace('</script>', `document.getElementById('runtimeFields').addEventListener('input',()=>{runtimeDrafts.stage(runtimeKey(),runtimePayload());document.getElementById('discardRuntimeDrafts').hidden=false});document.getElementById('runtimeFields').addEventListener('change',()=>{runtimeDrafts.stage(runtimeKey(),runtimePayload());document.getElementById('discardRuntimeDrafts').hidden=false});const revertRuntime=document.createElement('button');revertRuntime.textContent='Revert Frame Plan';revertRuntime.onclick=()=>{runtimeDrafts.discard(runtimeKey());renderRuntimeEditor();draw();};const discardRuntime=document.createElement('button');discardRuntime.id='discardRuntimeDrafts';discardRuntime.textContent='Discard All Frame Drafts';discardRuntime.title='Discard unsaved frame plans for this AIR file, including plans for removed actions. Saved authoring plans are unchanged.';discardRuntime.hidden=!runtimeDrafts.dirty(runtimePrefix());discardRuntime.onclick=()=>{runtimeDrafts.discardPrefix(runtimePrefix());renderRuntimeEditor();draw();};document.getElementById('saveRuntime').parentElement.append(revertRuntime,discardRuntime);addEventListener('message',event=>{const m=event.data;if(m.type==='runtimePlanSaved'||m.type==='error'){if(runtimeDrafts.finish(m.runtimeRequestId,m.type==='runtimePlanSaved')!==null){renderRuntimeEditor();draw();}}});globalThis.ikemenIsBusy=()=>actionMutationBusy||editRequests.busy()||runtimeDrafts.busy();globalThis.ikemenCanLeaveAsset=()=>!frameFormsDirty()&&!actionMutationBusy&&!editRequests.busy()&&!edit?.dirty&&!runtimeDrafts.busy()&&!runtimeDrafts.dirty(runtimePrefix());globalThis.ikemenHasUnappliedForms=()=>!globalThis.ikemenCanLeaveAsset();globalThis.ikemenCanKeepDraft=()=>!actionMutationBusy&&!editRequests.busy()&&!edit?.dirty&&!runtimeDrafts.busy()&&runtimeDrafts.dirty(runtimePrefix());globalThis.ikemenCanRestoreNavigation=ref=>model.actions.some(item=>item.number===ref.group)&&navigationAllowed();globalThis.ikemenNavigationSelection=()=>action?({group:action.number,frameIndex}):undefined;${launchControlsClientScript()}${workflowClientScript()}${require('./asset_workspace').clientScript()}</script>`) .replace(/<style(?![^>]*\bnonce\s*=)(?=[\s>])/gi, `<style nonce="${token}"`);
  // Keep the canonical toolbar and compact palette while making narrow inspector access explicit.
  page = page.replace('<span class="spacer"></span>', '<button id="airInspectorJump" type="button" title="Jump to the Frame, Collision, Source, and Layers inspector">Inspector ↓</button><span class="spacer"></span>');
  page = page.replace('</style>', `button:focus-visible,input:focus-visible,select:focus-visible,summary:focus-visible,.frame:focus-visible{outline:2px solid var(--vscode-focusBorder,#73a8ff);outline-offset:2px}#airCompactActionTools [data-air-proxy="play"][aria-disabled="true"]{opacity:.5;cursor:not-allowed}@media(min-width:851px){#airInspectorJump{display:none}}@media(max-width:850px){#airInspectorJump{display:inline-flex}.workspace>.right{scroll-margin-top:8px}}@media(forced-colors:active){.frame.selected,.tab[aria-selected="true"]{outline:2px solid Highlight;outline-offset:-2px}.frame.marked{border:2px dashed Highlight}button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid Highlight}}@media(prefers-reduced-motion:reduce){*,*::before,*::after{scroll-behavior:auto!important;animation-duration:0.01ms!important;transition-duration:0.01ms!important}}</style>`);
  page = page.replace('</script></body>', `for(const button of document.querySelectorAll('#airCompactActionTools button,#compactFrameTools button,#compactCollisionTools button,#compactReferenceTools button,#airOffsetCross button')){if(!button.getAttribute('aria-label'))button.setAttribute('aria-label',button.title||button.textContent.trim())}const compactPlayButtons=[...document.querySelectorAll('#airCompactActionTools [data-air-proxy="play"]')];if(compactPlayButtons[1]){compactPlayButtons[1].onclick=()=>{if(tickEdit?.stopPlaybackByUser())return;settlePlayback(false);pausePlayback();tickEdit?.sync()}}document.getElementById('airInspectorJump').onclick=()=>{const inspector=document.querySelector('.workspace>.right');inspector?.scrollIntoView({block:'start'});airPanelTabs.find(tab=>tab.getAttribute('aria-selected')==='true')?.focus()};for(const button of document.querySelectorAll('button'))if(button.textContent.trim()==='Go'&&!button.getAttribute('aria-label')){const row=button.closest('li,tr,.row,section,div');const label=row?.querySelector('b,strong,label,span')?.textContent?.trim();if(label)button.setAttribute('aria-label','Go to '+label.slice(0,100))}</script></body>`);
  if(stageSource){
    const sourceContext=model.sourceContext||{}, caps=stageCapabilities;
    page=page.replaceAll('vscode.postMessage(', 'stagePostMessage(');
    page=page.replace('function navigationAllowed(){', 'function navigationAllowed(){if(!stageCollisionNavigationAllowed())return false;');
    page=page.replace('const vscode=acquireVsCodeApi(),saved=', "const stageMutationMessages=new Set(['createAction','duplicateAction','deleteActions','updateFrame','updateFrameDirectives','insertFrame','moveFrame','moveFrameBlock','deleteFrame','batchFrameProperties','applyFollowingFrameProperties','prepareCollisionEdit','reviewCollisionEdit','applyReviewedCollisionEdit','collisionClipboardMutation','collisionNudgeMutation','convertCollision','copyPreviousCollisions','batchClsn2','alignActions','stageCollisionReview','stageCollisionApply']);const vscode=acquireVsCodeApi(),saved=");
    page=page.replace('<section class="panel" id="collisionPanel"><h3>Parsed AIR collision preview</h3>', '<section class="panel" id="collisionPanel"><h3>Parsed AIR collision preview</h3><fieldset id="stageCollisionEditor"><legend>Stage AIR collision boxes</legend><p class="muted">Edit one box per line as x1, y1, x2, y2. Review the exact Stage DEF change before applying.</p><label class="block">Box type<select id="stageCollisionKind"><option value="clsn1">Clsn1 attack</option><option value="clsn2">Clsn2 hit</option></select></label><label class="block">Ownership<select id="stageCollisionScope"><option value="element">This frame</option><option value="default">Shared Default block</option></select></label><label class="block">Coordinates<textarea id="stageCollisionBoxes" rows="6" spellcheck="false" aria-label="Stage AIR collision box coordinates, one box per line"></textarea></label><div class="edit-buttons" id="stageCollisionButtons"><button id="stageCollisionReview" type="button">Review Stage DEF edit</button><button id="stageCollisionApply" type="button" disabled>Apply reviewed edit</button><button id="stageCollisionRevert" type="button">Revert boxes</button></div><div id="stageCollisionReviewDetails" class="readout" hidden><b id="stageCollisionSummary"></b><pre id="stageCollisionBefore"></pre><pre id="stageCollisionReplacement"></pre></div><p id="stageCollisionStatus" class="muted" role="status" aria-live="polite"></p></fieldset>');
    page=page.replace('<body>', '<body data-air-source-kind="stage">');
    page=page.replace('function requestFrame(){', 'function requestFrame(){setTimeout(stageCollisionPopulate,0);');
    page=page.replace('<span class="spacer"></span>', '<span id="stageAirSourceChip" class="stage-air-chip" role="status"></span><button id="stageOpenDef" type="button" title="Open the owning Stage DEF, including empty or duplicate Action definitions">Open Stage DEF</button><span class="spacer"></span>');
    page=page.replace('</script></body>', "document.getElementById('stageOpenDef').onclick=()=>vscode.postMessage({type:'stageOpenDef'});</script></body>");
    page=page.replace('</style>', 'body[data-air-source-kind="stage"] .toolbar>#stageOpenDef,body[data-air-source-kind="stage"] .toolbar>#stageAirSourceChip{display:inline-flex!important;max-width:100%;align-items:center}</style>');
    page=page.replace('</style>', `.stage-air-chip{max-width:min(38vw,440px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border:1px solid var(--vscode-panel-border);padding:3px 6px;font-size:11px}[hidden]{display:none!important}@media(max-width:850px){body[data-air-source-kind=stage] .viewer-icon-row{flex-wrap:wrap;flex:1 1 auto;min-width:0;max-width:100%}}</style>`);
    page=page.replace('</script></body>', `const stageAirCapabilities=${JSON.stringify(caps)};const stageAirContext=${JSON.stringify(sourceContext).replace(/</g,'\\u003c')};const stageAirChip=document.getElementById('stageAirSourceChip');function updateStageAirChip(){const context=model.sourceContext||stageAirContext;const def=context.defLabel||context.defPath||'Stage DEF',sff=context.sffLabel||context.sffPath||'Stage SFF unavailable',selected=action||model.actions?.[0],line=selected?.line||context.line;stageAirChip.textContent=def+' · Action '+(selected?.number??context.actionNumber??'—')+(line?' · line '+line:'')+' · '+sff;stageAirChip.title='Embedded AIR in '+def+'. Preview sprites use the Stage SFF: '+sff}updateStageAirChip();document.getElementById('saveAir').textContent='Save Stage DEF';document.getElementById('saveAir').title='Save the complete open Stage DEF; unapplied viewer drafts are not included';document.getElementById('airSource').textContent='Open Stage DEF Source';document.getElementById('goCode').textContent='Open Stage DEF Source';document.getElementById('sync').textContent='Live Stage AIR preview';document.getElementById('newActionDialog').querySelector('h2').textContent='New Stage AIR Animation';for(const [key,ids] of Object.entries({save:['saveAir'],saveAs:['saveAirAs'],actionCreate:['newAction'],actionDuplicate:['duplicateAction'],actionDelete:['deleteSelectedActions'],gifImport:['gifToAir'],actionLog:['actionLog'],characterReferences:['openAnimationReferences','openCollisionReferences','quickAnimationReferences','quickCollisionReferences','inspectCollisions','openAlignmentLayers','openAlignmentTool','openIkemenCollisionTools','quickDummy'],runtime:['showRuntime','saveRuntime','removeRuntime'],push:['pushPoseBar','openPushBoxesBrowser','showPushLinked','showPushDraft','editBaselinePush','editFramePush','removeFramePush','copyPushController','quickShowPush','quickEditPush']})){if(stageAirCapabilities[key]===false)for(const id of ids){const el=document.getElementById(id);if(el)el.hidden=true}}for(const [key,target] of Object.entries({push:'pushPanel',runtime:'runtimePanel'}))if(stageAirCapabilities[key]===false){document.getElementById(target)?.setAttribute('hidden','');document.querySelector('[data-panel="'+target+'"]')?.setAttribute('hidden','')}if(!stageAirCapabilities.characterReferences){document.getElementById('actionReferences')?.setAttribute('hidden','');document.getElementById('sourceConfidence')?.closest('section')?.classList.add('stage-source-panel')}document.getElementById('sourcePanel')?.insertAdjacentHTML('afterbegin','<p class="muted">Embedded Stage AIR source. Preview uses the Stage SFF.</p>');addEventListener('message',event=>{if(event.data?.type==='stageAirOpenNewAction')document.getElementById('newAction')?.click();if(event.data?.type==='stageAirFocusActions')(document.getElementById('search')||document.querySelector('[data-action]'))?.focus();if(event.data?.type==='model'||event.data?.type==='selectAction')setTimeout(updateStageAirChip,0)});</script></body>`);
    page=page.replace('</style>', `.stage-source-panel>h3,.stage-source-panel>#sourceConfidence,.stage-source-panel>#sourceSummary,.stage-source-panel>#sourceFindings{display:none}</style>`);
    page=page.replace('</style>', `body[data-air-source-kind=stage] #collisionPanel .edit-buttons:not(#stageCollisionButtons),body[data-air-source-kind=stage] #indexedCollisionPanel,body[data-air-source-kind=stage] [data-panel="indexedCollisionPanel"],body[data-air-source-kind=stage] #collisionContextMenu{display:none!important}#stageCollisionEditor{margin:8px 0;border:1px solid var(--vscode-panel-border);min-width:0}#stageCollisionBoxes{display:block;width:100%;font-family:var(--vscode-editor-font-family,monospace)}#stageCollisionReviewDetails pre{white-space:pre-wrap;overflow-wrap:anywhere;max-height:130px;overflow:auto}</style>`);
    page=page.replace('</script></body>', `let stageCollisionToken=null,stageCollisionLoadedKey='',stageCollisionDirty=false,stageCollisionStale=false,stageCollisionReviewPending=false,stageCollisionApplyPending=false,stageCollisionAwaitingModel=false,stageCollisionModelChangedDuringApply=false,stageCollisionReviewSerial=0,stageCollisionActiveReviewId=0,stageCollisionBaseline=null;const stageCollisionKind=document.getElementById('stageCollisionKind'),stageCollisionScope=document.getElementById('stageCollisionScope'),stageCollisionBoxes=document.getElementById('stageCollisionBoxes'),stageCollisionReviewButton=document.getElementById('stageCollisionReview'),stageCollisionApplyButton=document.getElementById('stageCollisionApply'),stageCollisionRevertButton=document.getElementById('stageCollisionRevert'),stageCollisionStatus=document.getElementById('stageCollisionStatus');function stageCollisionPopulate(force=false){const f=current();if(!f)return;const kind=stageCollisionKind.value,key=[model.sourceFingerprint,model.sourceVersion,model.generation,action?.number,frameIndex,kind].join(':');if(!force&&key===stageCollisionLoadedKey)return;if((stageCollisionDirty||stageCollisionReviewPending||stageCollisionApplyPending||stageCollisionToken)&&!force){if(stageCollisionApplyPending){stageCollisionModelChangedDuringApply=true;stageCollisionStale=true;stageCollisionStatus.textContent='Stage DEF changed while applying. Your typed boxes are preserved until the host confirms the edit.';return}else if(stageCollisionAwaitingModel){stageCollisionAwaitingModel=false;stageCollisionDirty=false;stageCollisionReviewPending=false;stageCollisionActiveReviewId=0;stageCollisionToken=null;stageCollisionSetApplying(false);stageCollisionStatus.textContent='Stage collision edit applied. Showing current source.'}else{stageCollisionStale=true;stageCollisionReviewPending=false;stageCollisionActiveReviewId=0;stageCollisionToken=null;stageCollisionApplyButton.disabled=true;document.getElementById('stageCollisionReviewDetails').hidden=true;stageCollisionStatus.textContent='Stage DEF changed. Your typed boxes are preserved; Revert boxes to load the current source before another review or navigation.';return}}stageCollisionLoadedKey=key;stageCollisionStale=false;stageCollisionScope.value=f[kind+'Source']==='default'?'default':'element';stageCollisionBoxes.value=(f[kind]||[]).map(box=>box.join(', ')).join('\\n');stageCollisionBaseline={scope:stageCollisionScope.value,boxes:stageCollisionBoxes.value};stageCollisionDirty=false;stageCollisionToken=null;stageCollisionApplyButton.disabled=true;document.getElementById('stageCollisionReviewDetails').hidden=true}function stageCollisionNavigationAllowed(){if(!stageCollisionDirty&&!stageCollisionStale&&!stageCollisionReviewPending&&!stageCollisionApplyPending&&!stageCollisionAwaitingModel&&!stageCollisionToken)return true;stageCollisionStatus.textContent=stageCollisionStale?'Stage DEF changed. Revert boxes to current source before navigating.':stageCollisionAwaitingModel?'Wait for the refreshed Stage DEF before navigating.':'Apply or Revert the Stage collision boxes before changing actions or frames.';return false}function stageCollisionSetApplying(value){for(const field of [stageCollisionKind,stageCollisionScope,stageCollisionBoxes,stageCollisionReviewButton,stageCollisionRevertButton])field.disabled=value}stageCollisionKind.onchange=()=>{if(!stageCollisionNavigationAllowed()){stageCollisionKind.value=stageCollisionLoadedKey.split(':').at(-1)||'clsn1';return}stageCollisionPopulate(true)};for(const field of [stageCollisionScope,stageCollisionBoxes])field.addEventListener('input',()=>{stageCollisionDirty=stageCollisionScope.value!==stageCollisionBaseline?.scope||stageCollisionBoxes.value!==stageCollisionBaseline?.boxes;stageCollisionToken=null;stageCollisionReviewPending=false;stageCollisionActiveReviewId=0;stageCollisionApplyButton.disabled=true;document.getElementById('stageCollisionReviewDetails').hidden=true;stageCollisionStatus.textContent=stageCollisionDirty?'Unsaved Stage collision boxes. Review and Apply, or Revert boxes.':''});stageCollisionRevertButton.onclick=()=>{if(stageCollisionApplyPending||stageCollisionAwaitingModel){stageCollisionStatus.textContent='Wait for the refreshed Stage DEF before reverting.';return}stageCollisionDirty=false;stageCollisionStale=false;stageCollisionReviewPending=false;stageCollisionActiveReviewId=0;stageCollisionAwaitingModel=false;stageCollisionModelChangedDuringApply=false;stageCollisionToken=null;stageCollisionPopulate(true);stageCollisionStatus.textContent='Stage collision boxes restored from the current source.'};stageCollisionReviewButton.onclick=()=>{if(stageCollisionStale){stageCollisionStatus.textContent='Stage DEF changed. Revert boxes to current source before reviewing.';return}if(stageCollisionReviewPending||stageCollisionApplyPending)return;if(!action){stageCollisionStatus.textContent='Select an animation and frame first.';return}const lines=stageCollisionBoxes.value.split(/\\r?\\n/).map(line=>line.trim()).filter(Boolean),boxes=[];for(const line of lines){const values=line.split(',').map(value=>Number(value.trim()));if(values.length!==4||!values.every(Number.isInteger)){stageCollisionStatus.textContent='Each line needs four whole-number coordinates separated by commas.';return}boxes.push(values)}stageCollisionReviewPending=true;stageCollisionActiveReviewId=++stageCollisionReviewSerial;stageCollisionStatus.textContent='Reviewing the exact Stage DEF edit...';stagePostMessage({type:'stageCollisionReview',reviewRequestId:stageCollisionActiveReviewId,action:action.number,frameIndex,kind:stageCollisionKind.value,scope:stageCollisionScope.value,boxes})};stageCollisionApplyButton.onclick=()=>{if(!stageCollisionToken||stageCollisionStale)return;stageCollisionApplyPending=true;stageCollisionSetApplying(true);stageCollisionApplyButton.disabled=true;stageCollisionStatus.textContent='Applying reviewed Stage DEF edit...';stagePostMessage({type:'stageCollisionApply',action:action?.number,token:stageCollisionToken})};addEventListener('message',event=>{const m=event.data;if(m.type==='stageCollisionReviewReady'){if(!stageCollisionReviewPending||m.reviewRequestId!==stageCollisionActiveReviewId)return;stageCollisionReviewPending=false;stageCollisionActiveReviewId=0;if(m.action!==action?.number||m.frameIndex!==frameIndex||m.kind!==stageCollisionKind.value||m.scope!==stageCollisionScope.value)return;stageCollisionToken=m.token;stageCollisionApplyButton.disabled=!m.token;document.getElementById('stageCollisionReviewDetails').hidden=false;document.getElementById('stageCollisionSummary').textContent=m.summary||'Review the Stage DEF edit.';document.getElementById('stageCollisionBefore').textContent=m.before||'';document.getElementById('stageCollisionReplacement').textContent=m.replacement||'';stageCollisionStatus.textContent='Review ready.'}else if(m.type==='stageCollisionApplied'){stageCollisionApplyPending=false;stageCollisionToken=null;stageCollisionApplyButton.disabled=true;if(m.status==='applied'){if(stageCollisionModelChangedDuringApply){stageCollisionModelChangedDuringApply=false;stageCollisionStale=false;stageCollisionDirty=false;stageCollisionAwaitingModel=false;stageCollisionPopulate(true);stageCollisionSetApplying(false);stageCollisionStatus.textContent='Stage collision edit applied. Showing current source.'}else{stageCollisionAwaitingModel=stageCollisionDirty;stageCollisionStatus.textContent=stageCollisionAwaitingModel?'Stage collision edit applied. Waiting for current source.':'Stage collision edit applied.';if(stageCollisionAwaitingModel)setTimeout(()=>stageCollisionPopulate(),0);else stageCollisionSetApplying(false)}}else{stageCollisionSetApplying(false);stageCollisionStatus.textContent='Edit cancelled. Your typed boxes are still here; Apply a new review or Revert boxes.'}}else if(m.type==='error'&&(m.operation==='stageCollisionReview'||m.operation==='stageCollisionApply')){if(m.operation==='stageCollisionReview'&&(!stageCollisionReviewPending||m.reviewRequestId!==stageCollisionActiveReviewId))return;stageCollisionSetApplying(false);stageCollisionReviewPending=false;stageCollisionActiveReviewId=0;stageCollisionApplyPending=false;stageCollisionModelChangedDuringApply=false;stageCollisionAwaitingModel=false;stageCollisionToken=null;stageCollisionApplyButton.disabled=true;stageCollisionStatus.textContent=(m.message||'Stage collision edit could not be applied.')+' Your typed boxes are still here.'}});canvas.addEventListener('pointerdown',event=>{if(event.button!==0)return;const picked=pickCandidates(localPoint(event)).find(item=>item.kind==='clsn1'||item.kind==='clsn2');if(!picked)return;event.stopImmediatePropagation();canvas.focus();switchRightPanel('collisionPanel');if(!stageCollisionNavigationAllowed())return;stageCollisionKind.value=picked.kind;stageCollisionPopulate(true);stageCollisionStatus.textContent='Selected '+(picked.kind==='clsn1'?'Clsn1':'Clsn2')+' boxes for Stage DEF review.'},true);
globalThis.ikemenOpenStageCanvasActions=(opener,point)=>{
  if(document.querySelector('dialog[open]'))return;
  opener.focus();
  if(!switchRightPanel('collisionPanel'))return;
  const dialog=document.getElementById('airLocalDetailsDialog'),button=document.getElementById('openCanvasActions');
  if(!dialog?.open)return;
  button.setAttribute('aria-expanded','true');
  dialog.addEventListener('close',()=>button.setAttribute('aria-expanded','false'),{once:true});
  const picked=point&&pickCandidates(point).find(item=>item.kind==='clsn1'||item.kind==='clsn2');
  if(picked&&picked.kind!==stageCollisionKind.value&&stageCollisionNavigationAllowed()){
    stageCollisionKind.value=picked.kind;
    stageCollisionPopulate(true);
    stageCollisionStatus.textContent='Selected '+picked.kind.toUpperCase()+' boxes for Stage DEF review.';
  }else stageCollisionPopulate();
  if(!stageCollisionKind.disabled)stageCollisionKind.focus();
};
for(const id of ['quickAddClsn1','quickDefaultClsn1','quickAddClsn2','quickDefaultClsn2','quickDeleteClsn','quickDeleteFrameClsn','quickDeleteActionClsn','quickSwitchClsnType','quickSwitchClsnDefault','quickCopyPreviousClsn','quickReuseClsn','batchClsn2','assignRegion'])setDisabledReason(id,true,stageCollisionToolsReason());
const stageCollisionToolGuide=document.createElement('p');
stageCollisionToolGuide.className='muted';
stageCollisionToolGuide.textContent=stageCollisionToolsReason();
document.getElementById('compactCollisionTools').append(stageCollisionToolGuide);
stageCollisionPopulate();const baseStageCanLeave=globalThis.ikemenCanLeaveAsset,baseStageIsBusy=globalThis.ikemenIsBusy;globalThis.ikemenCanLeaveAsset=()=>baseStageCanLeave()&&stageCollisionNavigationAllowed();globalThis.ikemenHasUnappliedForms=()=>!globalThis.ikemenCanLeaveAsset();globalThis.ikemenCanKeepDraft=()=>false;globalThis.ikemenIsBusy=()=>baseStageIsBusy()||stageCollisionReviewPending||stageCollisionApplyPending;</script></body>`);

    page=page.replace('</script></body>', `function stagePostMessage(message){if(['updatePushbox','removePushOverride','copyPushController','savePushFramePreference','choosePushOwner','openPushBoxesBrowser'].includes(message.type))return;if(!stageMutationMessages.has(message.type))return vscode.postMessage(message);const targetNumber=message.action??message.sourceAction??message.currentAction??action?.number;const target=model.actions.find(item=>item.number===Number(targetNumber));const stageBlock=target?.stageBlock??model.stageBlock??null;const stageBlocks=(message.actions||[]).map(number=>{const item=model.actions.find(entry=>entry.number===Number(number));return{action:number,identity:item?.stageBlock??null}});return vscode.postMessage({...message,sourceFingerprint:model.sourceFingerprint,sourceVersion:model.sourceVersion,generation:model.generation,stageBlock,stageBlocks})}</script></body>`);

  }
  page=page.replace('<button id="deleteFrame" title="Delete only the selected AIR frame, not the whole animation">Delete Frame</button>', '<button id="deleteFrame" title="Delete only the selected AIR frame, not the whole animation">Delete Frame</button></div><div class="edit-buttons" role="group" aria-label="Move marked AIR elements"><button id="airMoveStart" title="Move marked elements to the start in one reviewed AIR edit">Move to Start…</button><button id="airMoveEnd" title="Move marked elements to the end in one reviewed AIR edit">Move to End…</button><label>Position <input id="airMovePosition" type="number" min="1" step="1" value="1" style="width:5em" aria-label="Destination AIR element position"></label><button id="airMoveAt">Move to Position…</button>');
  page=page.replace('if(m.wasMarked)selectedFrames.add(frameIndex);renderStrip();requestFrame();schedule();', 'if(Array.isArray(m.selectedIndices))for(const index of m.selectedIndices)selectedFrames.add(index);else if(m.wasMarked)selectedFrames.add(frameIndex);renderStrip();requestFrame();schedule();');
  page=page.replace('</script></body>', `(()=>{
    const moveStart=document.getElementById('airMoveStart'),moveEnd=document.getElementById('airMoveEnd'),moveAt=document.getElementById('airMoveAt'),positionField=document.getElementById('airMovePosition'),strip=document.getElementById('strip');
    const focusMove=document.createElement('button');focusMove.id='airMoveFocus';focusMove.hidden=true;document.body.append(focusMove);focusMove.onclick=()=>{switchRightPanel('framePanel');positionField.scrollIntoView({block:'nearest'});(positionField.disabled?document.querySelector('.tab[data-panel="framePanel"]'):positionField).focus();if(positionField.disabled)document.getElementById('frameEditStatus').textContent=movementReason()||'Select an animation to move its elements.'};
    const edgeVelocity=(${require('./view_list_move').edgeScrollVelocity.toString()});
    const markedElements=()=>action?[...selectedFrames].filter(index=>Number.isInteger(index)&&index>=0&&index<action.frames.length).sort((a,b)=>a-b):[];
    function movementReason(){const restriction=sourceFrameRestriction('marked');if(restriction)return restriction;if(!action||action.frames.length<2)return'Choose an animation with at least two elements.';if(actionMutationBusy)return'Wait for the current AIR edit to finish.';if(frameFormsDirty())return'Finish the current frame-field edit first.';if(runtimeDrafts.busy()||runtimeDrafts.dirty(runtimePrefix()))return'Save or Revert unfinished frame plans first.';if(editRequests.busy()||edit?.dirty)return'Apply or Revert the collision edit first.';return''}
    function syncMovement(){const reason=movementReason(),count=markedElements().length||1,max=Math.max(1,(action?.frames.length||0)-count+1);positionField.max=String(max);for(const control of [moveStart,moveEnd,moveAt,positionField]){control.disabled=Boolean(reason);control.title=reason||'Moves marked elements together in their original order. The exact AIR edit is reviewed and supports VS Code Undo.'}}
    function moveTo(position,dragIndices){const reason=movementReason();if(reason){document.getElementById('frameEditStatus').textContent=reason;return false}const frameIndices=dragIndices||markedElements(),chosen=frameIndices.length?frameIndices:[frameIndex],maximum=action.frames.length-chosen.length+1;if(!Number.isSafeInteger(position)||position<1||position>maximum){document.getElementById('frameEditStatus').textContent='Choose a destination position from 1 to '+maximum+'.';positionField.focus();return false}return beginActionMutation({type:'moveFrameBlock',action:action.number,frameIndices:chosen,activeFrameIndex:frameIndex,position,wasMarked:chosen.some(index=>selectedFrames.has(index))})}
    moveStart.onclick=()=>moveTo(1);moveEnd.onclick=()=>moveTo(Number(positionField.max));moveAt.onclick=()=>moveTo(Number(positionField.value));positionField.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();moveTo(Number(positionField.value))}};
    let drag=null,edgeFrame=0,edgeStep=0,dragJustEnded=false;
    function stopDrag(){drag=null;edgeStep=0;if(edgeFrame)cancelAnimationFrame(edgeFrame);edgeFrame=0;for(const card of strip.querySelectorAll('.frame.drag-target'))card.classList.remove('drag-target')}
    function edgeTick(){edgeFrame=0;if(!drag||!drag.armed||!edgeStep)return;if(!drag.node.isConnected){stopDrag();return}strip.scrollBy({left:edgeStep});edgeFrame=requestAnimationFrame(edgeTick)}
    function attachFrameDrag(){for(const card of strip.querySelectorAll('[data-frame-card]')){card.addEventListener('click',event=>{if(!dragJustEnded)return;dragJustEnded=false;event.preventDefault();event.stopImmediatePropagation()},true);card.addEventListener('pointerdown',event=>{if(event.button!==0||movementReason())return;drag={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,clientX:event.clientX,armed:false,node:card,source:Number(card.dataset.frameCard)};card.setPointerCapture?.(event.pointerId)});card.addEventListener('pointermove',event=>{if(!drag||event.pointerId!==drag.pointerId)return;if(event.buttons===0){stopDrag();return}drag.clientX=event.clientX;if(!drag.armed&&Math.hypot(event.clientX-drag.startX,event.clientY-drag.startY)>=8)drag.armed=true;if(!drag.armed)return;event.preventDefault();const bounds=strip.getBoundingClientRect();edgeStep=edgeVelocity(event.clientX,bounds.left,bounds.right);if(edgeStep&&!edgeFrame)edgeFrame=requestAnimationFrame(edgeTick);for(const item of strip.querySelectorAll('.frame.drag-target'))item.classList.remove('drag-target');document.elementFromPoint(event.clientX,event.clientY)?.closest?.('[data-frame-card]')?.classList.add('drag-target')});card.addEventListener('pointerup',event=>{if(!drag||event.pointerId!==drag.pointerId)return;const held=drag,wasArmed=drag.armed;stopDrag();if(!wasArmed)return;dragJustEnded=true;setTimeout(()=>{dragJustEnded=false},0);const target=document.elementFromPoint(event.clientX,event.clientY)?.closest?.('[data-frame-card]');if(!target)return;const marks=markedElements(),chosen=marks.includes(held.source)?marks:[held.source],selectedSet=new Set(chosen),remaining=action.frames.map((_,index)=>index).filter(index=>!selectedSet.has(index)),targetIndex=Number(target.dataset.frameCard),at=remaining.indexOf(targetIndex);if(at<0)return;const after=event.clientX>target.getBoundingClientRect().left+target.getBoundingClientRect().width/2;moveTo(at+1+(after?1:0),chosen)});card.addEventListener('pointercancel',stopDrag);card.addEventListener('lostpointercapture',stopDrag)}}
    const renderBeforeMove=renderStrip;renderStrip=()=>{const result=renderBeforeMove();attachFrameDrag();syncMovement();return result};
    for(const id of ['frameGroup','frameIndexValue','frameX','frameY','frameTime','frameFlags','frameBlend','frameScaleX','frameScaleY','frameAngle'])document.getElementById(id)?.addEventListener('input',syncMovement);
    syncMovement();attachFrameDrag();window.addEventListener('pointerup',stopDrag);window.addEventListener('blur',stopDrag);
  })();</script></body>`);
  page=page.replace('</style>', '.frame.drag-target{outline:2px solid var(--vscode-focusBorder);outline-offset:-2px}</style>');
  page = require('./air_action_identity').install(require('./air_frame_clipboard').install(page));
  page = require('./air_authoring_review').install(require('./air_transform_controls').install(require('./air_bulk_actions').install(page)));
  // Insert the character data after all UI template transformations.
  const onionPage = require('./air_tick_onion').install(page, { elementControls: airCharacterShell.supports(model) });
  page=require('./air_layer_transform_apply').install(require('./air_preview_layers').install(require('./first_attack_air_handoff').install(onionPage)));
  page=require('./air_inspector_companion').installViewer(page,model);
  page=require('./air_animation_export_client').install(page);
  if (hostedToken) {
    page = page.replace('</script></body>', `
      const airSourceControl = document.getElementById('airSource');
      function requestAirCodeSource(scope) {
        if (!navigationAllowed() || scope === 'action' && !action) return;
        vscode.postMessage({
          type: 'openAirCodeSource', scope, renderer: airRendererIdentity(),
          sourceReturnSelection: currentAirSourceReturn(),
          ...(scope === 'action' ? { action: action.number, sourceFingerprint: model.sourceFingerprint } : {})
        });
      }
      function airCodeSourceControl(id, label, scope) {
        const button = document.createElement('button');
        button.id = id;
        button.type = 'button';
        button.hidden = true;
        button.textContent = label;
        button.onclick = () => requestAirCodeSource(scope);
        airSourceControl.after(button);
        return button;
      }
      airCodeSourceControl('airFileSource', 'Edit file code', 'file');
      const airActionCodeSource = airCodeSourceControl('airActionCodeSource', 'Edit Action code', 'action');
      globalThis.ikemakerAirDestinationOption = option => {
        // Sprite Viewer placements: an ordinary click replaces this tab; the menu may ask for beside, tab or window.
        const placement = { spriteBeside: 'beside', spriteTab: 'tab', spriteWindow: 'window' }[option] || 'here';
        const beside = placement !== 'here';
        if (beside) option = 'sprite';
        const context = model.sourceReturnContext, renderer = airRendererIdentity();
        const opensSffTool = ${JSON.stringify(require('./air_sff_destination').options)}.includes(option);
        const actionNumber = action?.number, element = frameIndex, fingerprint = model.sourceFingerprint;
        const draftReason = 'Finish or revert the current AIR draft first.';
        const reason = () => {
          if (!context || !renderer || model.sourceReturnContext !== context || airRendererIdentity() !== renderer) {
            return 'The AIR viewer is loading or has changed. Reopen its options.';
          }
          if (option !== 'focus' && (actionMutationBusy || frameFormsDirty() ||
              runtimeDrafts.busy() || editRequests.busy() || edit?.dirty)) return draftReason;
          if (${JSON.stringify(require('./air_cmd_destination').options)}.includes(option) || option === 'commandTool') {
            return model.commandOptions?.[option === 'commandTool' ? 'command' : option] ?? 'The current character command assignments are not available.';
          }
          if (option === 'throwCreator') {
            if (model.ownerDefRoute?.available !== true) return model.ownerDefRoute?.reason || 'Choose the exact character DEF first.';
            if (model.ownerDefRoute.dirty) return 'Save or revert the selected character DEF before opening Throw Creator.';
          }
          if (${JSON.stringify(require('./air_snd_destination').options)}.includes(option)) {
            return model.soundDestinationReason ?? 'The current character sound assignment is not available.';
          }
          if (opensSffTool && (action?.number !== actionNumber || frameIndex !== element || model.sourceFingerprint !== fingerprint)) {
            return 'The selected AIR element changed. Reopen its sprite options.';
          }
          if (opensSffTool) {
            if (!model.sffPath) return 'Open an AIR with an attached sprite archive.';
            if (model.ownerDefRoute?.available !== true) return model.ownerDefRoute?.reason || 'Choose the exact character DEF for this AIR.';
            if (model.ownerDefRoute.dirty) return 'Save or revert the selected character DEF before opening its sprite tools.';
            if (!['spriteBrowser', 'spriteLayerTools'].includes(option) && !/\\.sff$/i.test(model.sffPath)) return 'This destination requires an assigned archive with a .sff filename.';
          }
          if (option === 'sprite' && (!model.sffPath || document.getElementById('openSff').disabled)) {
            return 'Open an AIR with an attached sprite archive.';
          }
          if (['sprite', 'actions', 'right', 'floating'].includes(option) && !model.sessionActiveOwnerDef && model.sessionOwnerDefs?.length) {
            return 'Choose the exact character DEF for this AIR first.';
          }
          return '';
        };
        const unavailableNow = reason();
        return { boundWorkshop: option === 'paletteWorkshop' && Boolean(model.sessionActiveOwnerDef), boundSound: option === 'soundViewer' && Boolean(model.sessionActiveOwnerDef), boundSprite: option === 'sprite' && Boolean(model.sessionActiveOwnerDef), reason: unavailableNow, draftBlocked: unavailableNow === draftReason, run: () => {
          const unavailable = reason();
          if (unavailable) return unavailable;
          if (option !== 'focus' && !navigationAllowed()) return draftReason;
          if (option === 'text') document.getElementById('airFileSource').click();
          else if (option === 'sprite') {
            if (!model.sessionActiveOwnerDef) {
              if (beside) return 'Opening a sprite beside, in a new tab or in a new window requires a bound AIR owner. Bind the owner first, or choose here.';
              document.getElementById('openSff').click();
            } else {
              if (action?.number !== actionNumber || frameIndex !== element || model.sourceFingerprint !== fingerprint)
                return 'This AIR view changed since it was opened. Refresh and try again.';
              const frame = current();
              if (frame) {
                vscode.postMessage({ type: 'openSff', navigationSelection: { group: action.number, frameIndex }, group: frame.group, number: frame.index, line: frame.line, headerAction: placement, context, renderer });
              } else if (canOpenBoundSffWithoutFrame()) {
                const base = action ? { type: 'openSff', navigationSelection: { group: action.number } } : { type: 'openSff' };
                vscode.postMessage({ ...base, headerAction: placement, context, renderer });
              } else {
                return 'No frame is open and this AIR has no SFF to open. Bind an SFF first.';
              }
            }
          }
          else vscode.postMessage({ type: ${JSON.stringify(require('./air_destination_strip').CONTEXT_MESSAGE)}, option, context, renderer });
        } };
      };
      const spriteLayerTools = document.createElement('button');
      spriteLayerTools.id = 'airSpriteLayerTools';
      spriteLayerTools.type = 'button';
      spriteLayerTools.hidden = true;
      spriteLayerTools.ikemakerToolbarUnavailable = () => globalThis.ikemakerAirDestinationOption('spriteLayerTools').reason;
      spriteLayerTools.onclick = () => {
        const reason = globalThis.ikemakerAirDestinationOption('spriteLayerTools').run();
        if (reason) document.getElementById('timelineStatus').textContent = reason;
      };
      airActionCodeSource.after(spriteLayerTools);
      const alignmentLayerTools = document.createElement('button');
      alignmentLayerTools.id = 'airAlignmentLayerTools';
      alignmentLayerTools.type = 'button';
      alignmentLayerTools.hidden = true;
      alignmentLayerTools.ikemakerToolbarUnavailable = () =>
        (actionMutationBusy || frameFormsDirty() || runtimeDrafts.busy() || editRequests.busy() || edit?.dirty)
          ? 'Finish or revert the current AIR draft first.' : '';
      alignmentLayerTools.onclick = () => {
        if (!alignmentLayerTools.ikemakerToolbarUnavailable() && navigationAllowed()) document.getElementById('openAlignmentLayers').click();
      };
      airActionCodeSource.after(alignmentLayerTools);
      function airMenuControl(id, activate, unavailable) {
        const button = document.createElement('button');
        button.id = id;
        button.type = 'button';
        button.hidden = true;
        button.ikemakerToolbarUnavailable = unavailable;
        button.onclick = () => { if (!unavailable?.()) activate(); };
        airActionCodeSource.after(button);
      }
      function focusProofControl(custom) {
        const field = custom ? document.getElementById('proofColor') : proofBackground;
        if (custom && proofBackground.value !== 'custom') {
          proofBackground.value = 'custom';
          proofBackground.dispatchEvent(new Event('change', { bubbles: true }));
        }
        for (let parent = field.parentElement; parent; parent = parent.parentElement) {
          if (parent.tagName === 'DETAILS') parent.open = true;
        }
        field.focus();
      }
      airMenuControl('airChooseProofBackground', () => focusProofControl(false));
      airMenuControl('airChooseProofColor', () => focusProofControl(true));
      for (const [id, key, type] of [
        ['airStateCode', 'ownerCodeRoute', ${JSON.stringify(require('./air_destination_strip').OPEN_CODE_MESSAGE)}],
        ['airStateNavigator', 'ownerNavigatorRoute', ${JSON.stringify(require('./air_destination_strip').OPEN_NAVIGATOR_MESSAGE)}]
      ]) {
        airMenuControl(id, () => { if (navigationAllowed()) vscode.postMessage({ type }); }, () =>
          alignmentLayerTools.ikemakerToolbarUnavailable() ||
          (model[key]?.available === true ? '' : model[key]?.reason || 'Choose the exact character DEF first.'));
      }
      for (const [id, option] of [['airStateCommands', 'commandTool'], ['airStateThrowCreator', 'throwCreator']]) {
        airMenuControl(id, () => {
          const reason = globalThis.ikemakerAirDestinationOption(option).run();
          if (reason) document.getElementById('timelineStatus').textContent = reason;
        }, () => globalThis.ikemakerAirDestinationOption(option).reason);
      }
      document.getElementById('palFx').ikemakerToolbarUnavailable = () => alignmentLayerTools.ikemakerToolbarUnavailable() ||
        (!current() || !model.sffPath ? 'Select an AIR frame with an attached SFF before previewing PalFX.' : '');
      const airOptimize = document.createElement('button');
      airOptimize.id = 'airOptimize';
      airOptimize.type = 'button';
      airOptimize.hidden = true;
      airOptimize.textContent = 'Optimize…';
      airOptimize.title = 'Review collision blocks that can share AIR defaults';
      airOptimize.onclick = () => {
        const renderer = airRendererIdentity();
        if (renderer) vscode.postMessage({
          type: 'reviewAirOptimization', renderer, context: model.sourceReturnContext,
          sourceFingerprint: model.sourceFingerprint, action: action?.number ?? null
        });
      };
      airSourceControl.after(airOptimize);
      function airReviewedBoxesControl(id, label, messageType) {
        const wholeAction = messageType === 'reviewAirClearActionBoxes';
        const button = document.createElement('button');
        button.id = id;
        button.type = 'button';
        button.hidden = true;
        button.textContent = label;
        button.onclick = () => {
          const renderer = airRendererIdentity();
          if (renderer && action?.frames.length && !action.readOnly && (wholeAction || current())) vscode.postMessage({
            type: messageType, renderer,
            context: model.sourceReturnContext, sourceFingerprint: model.sourceFingerprint, action: action.number,
            ...(wholeAction ? {} : { frameIndex })
          });
        };
        airSourceControl.after(button);
        return button;
      }
      const clearFrameBoxes = airReviewedBoxesControl('airClearFrameBoxes', 'Clear frame boxes…', 'reviewAirClearFrameBoxes');
      const clearActionBoxes = airReviewedBoxesControl('airClearActionBoxes', 'Clear Action boxes…', 'reviewAirClearActionBoxes');
      const reuseMatchingBoxes = airReviewedBoxesControl('airReuseMatchingBoxes', 'Reuse boxes on matching frames…', 'reviewAirReuseMatchingBoxes');
      const updateBeforeAirCodeSource = updateActionAvailability;
      updateActionAvailability = () => {
        updateBeforeAirCodeSource();
        setDisabledReason(airActionCodeSource.id, !action, 'Select or create an AIR animation first.');
        setDisabledReason(clearFrameBoxes.id, !current() || action?.readOnly, 'Select an authored AIR frame first.');
        setDisabledReason(clearActionBoxes.id, !action?.frames.length || action.readOnly, 'Select an AIR Action with authored frames first.');
        const frame = current();
        setDisabledReason(reuseMatchingBoxes.id, !model.sffPath || !frame || frame.group < 0 || frame.index < 0 || action.readOnly,
          'Select a non-blank authored frame in an AIR Viewer with its assigned SFF.');
      };
      updateActionAvailability();
    </script></body>`);
  }
  page = page.replace('<div class="muted" id="frameEditStatus">', '<label class="block" title="Only exact, hash-marked generated layer Actions are eligible. A layer element with its own value keeps that exception."><input id="linkedFrameScope" type="checkbox"> Update exact generated layer pair(s) with this element</label><div class="muted" id="frameEditStatus">')
    .replaceAll("type:'updateFrame',action:", "type:'updateFrame',...(document.getElementById('linkedFrameScope')?.checked?{linkedScope:'paired-frame'}:{}),action:")
    .replaceAll("type:'updateFrameDirectives',action:", "type:'updateFrameDirectives',...(document.getElementById('linkedFrameScope')?.checked?{linkedScope:'paired-frame'}:{}),action:")
    .replaceAll("type:'insertFrame',action:", "type:'insertFrame',...(document.getElementById('linkedFrameScope')?.checked?{linkedScope:'paired-frame'}:{}),action:")
    .replaceAll("type:'deleteFrame',action:", "type:'deleteFrame',...(document.getElementById('linkedFrameScope')?.checked?{linkedScope:'paired-frame'}:{}),action:")
    .replaceAll("type:'moveFrame',action:", "type:'moveFrame',...(document.getElementById('linkedFrameScope')?.checked?{linkedScope:'paired-frame'}:{}),action:")
    .replaceAll("type:'moveFrameBlock',action:", "type:'moveFrameBlock',...(document.getElementById('linkedFrameScope')?.checked?{linkedScope:'paired-frame'}:{}),action:")
    .replaceAll("type:'splitElement',action:", "type:'splitElement',...(document.getElementById('linkedFrameScope')?.checked?{linkedScope:'paired-frame'}:{}),action:")
    .replaceAll("type:'batchFrameProperties',frameIndex:", "type:'batchFrameProperties',...(document.getElementById('linkedFrameScope')?.checked?{linkedScope:'paired-frame'}:{}),frameIndex:")
    .replaceAll("type:'applyFollowingFrameProperties',action:", "type:'applyFollowingFrameProperties',...(document.getElementById('linkedFrameScope')?.checked?{linkedScope:'paired-frame'}:{}),action:");
  if (airCharacterShell.supports(model)) page = tickEditClient.install(page);
  page = airCharacterShell.install(page, model, token);
  if (airCharacterShell.supports(model) && !session.transferPinned) page = require('./air_section_relay').install(page, token);
  const gesture = !session.transferPinned && !session.uiOwner && !model.transfer && model.sourceKind !== 'stage';
  return (gesture ? require('./air_gesture_client').inject : value => value)(page.replaceAll(/vscode\.postMessage\(\{type:'reveal',line:(item\.line|action\.line|f\.(?:line|clsn1Line|clsn2Line))\}\)/g, 'revealAirSourceAt($1)')
    .replace('__IKEMAKER_AIR_MODEL_'+token+'__',()=>initial));
}

function loadSession(airPath, sffPath, constantsPath, sourcePaths, panel, text, defPath = '', ownerDefs = [], preparedArchive = null, connectedAirBinding = null) {
  const archive = preparedArchive || (sffPath ? readSff(sffPath) : { filename: '', buffer: Buffer.alloc(0), header: { version: [2, 1, 0, 0], numberOfSprites: 0, numberOfPalettes: 0 }, palettes: [], sprites: [] }), session = { airPath, sffPath: sffPath || '', constantsPath, sourcePaths: sourcePaths || [], archive, byKey: spritesByKey(archive), panel };
  session.defPath = defPath || '';
  session.activeOwner = defPath ? activeDefChoice.readOwner(airPath,'air',defPath,{openDocuments:vscode.workspace.textDocuments||[]}) : null;
  session.ownerDefs = [...new Set([...(ownerDefs || []), defPath].filter(value => typeof value === 'string' && path.isAbsolute(value)).map(value => path.resolve(value)))];
  session.connectedAirBinding = connectedAirBinding || null;
  { const storedAppearance = loadCollisionAppearancePreference(); session.collisionAppearance = storedAppearance.value; session.collisionAppearanceConfigured = storedAppearance.configured; }
  session.collisionEditSourceAvailable = true; rotateCollisionEditSession(session);
  return session;
}

function scopeActions(text) { return parseAir(text).map((action, sourceOrder) => ({ number: action.number, sourceOrder, category: animationCategory(action.number) })); }

async function prepareAirActionSequenceSources(input) {
  const chosen = await input.chooseDestination(); if (!chosen) return null;
  if (Number.isInteger(input.currentAction()) && input.currentAction() !== Number(input.action)) throw new Error('The selected AIR Action changed while choosing the export folder. Reopen the export.');
  const airBytes = readBoundedStableFile(input.fs, input.airPath, MAX_EXACT_AIR_BYTES, 'AIR source'), sffBytes = readBoundedStableFile(input.fs, input.sffPath, MAX_AIR_SEQUENCE_SOURCE_BYTES, 'Connected SFF'), airText = airBytes.toString('utf8').replace(/^\uFEFF/, '');
  if (airBatchScope.sourceFingerprint(airText) !== String(input.sourceFingerprint || '')) throw new Error('The AIR changed after the export was requested. Reopen the export.');
  const matches = parseAir(airText).filter(item => item.number === Number(input.action));
  if (matches.length !== 1) throw new Error(matches.length ? `Action ${input.action} is duplicated. Choose an exact unique Action before exporting.` : `Action ${input.action} no longer exists.`);
  return { chosen, airBytes, sffBytes, action: matches[0], archive: parseSffBuffer(sffBytes, input.sffPath) };
}

async function chooseAirBatchScope(session, text, request = {}, title = 'Choose AIR animation scope') {
  const scopeSnapshot = airBatchScope.snapshot(text, scopeActions(text), session.airPath), marked = Array.isArray(request.markedActions) ? request.markedActions : [], visible = Array.isArray(request.visibleActions) ? request.visibleActions : [];
  const visibleSet = new Set(visible), visibleMarked = marked.filter(number=>visibleSet.has(number));
  if (request.sourceFingerprint !== scopeSnapshot.fingerprint) throw new Error('The AIR source changed after the visible selection was captured. Reopen the action and review the current animation list.');
  while (true) {
    const workSets = assetWorkSets?.read('air-action', session.airPath) || [], currentWorkSets = workSets.filter(item => item.fingerprint === scopeSnapshot.fingerprint), staleWorkSets = workSets.filter(item => item.fingerprint !== scopeSnapshot.fingerprint);
    const current = scopeSnapshot.entries.find(entry => entry.number === Number(request.currentAction)), group = current?.group || request.group;
    const choices = [
      ...(current ? [{ label: `Current animation (${current.number})`, mode: 'current' }] : []),
      ...(marked.length ? [{ label: `Marked animations (${marked.length})`, description: visible.length ? `${marked.length-visibleMarked.length} hidden by current view.` : 'Marked selection across the current archive/source.', mode: 'marked' }] : []),
      ...(visibleMarked.length ? [{ label: `Visible marked animations (${visibleMarked.length})`, description: 'Only marked rows currently shown by the view.', mode: 'visible-marked' }] : []),
      ...(visible.length ? [{ label: `Visible / filtered animations (${visible.length})`, description: 'Exactly the action rows visible when this action was opened.', mode: 'visible' }] : []),
      ...(group ? [{ label: `Current category (${group})`, description: 'AIR uses its functional category as the shared Group scope.', mode: 'group' }] : []),
      { label: 'Action-number range…', description: 'Choose an inclusive numeric AIR action range.', mode: 'range' },
      ...(currentWorkSets.length ? [{ label: `Saved work set… (${currentWorkSets.length})`, description: 'Reusable selection for this exact AIR revision.', mode: 'work-set' }] : []),
      ...(staleWorkSets.length ? [{ label: `Review and rebind saved work set… (${staleWorkSets.length})`, mode: 'rebind-work-set' }] : []),
      ...(marked.length || visible.length ? [{ label: '$(save) Save selection as work set…', description: 'Saved for this project and this exact AIR revision.', mode: 'save-work-set' }] : []),
      { label: `All animations (${scopeSnapshot.entries.length})`, mode: 'all' }
    ];
    const picked = await vscode.window.showQuickPick(choices, { title, placeHolder: 'The current open AIR document is rechecked after review and before the edit.' }); if (!picked) return null;
    if (picked.mode === 'rebind-work-set') {
      try { await require('./asset_work_set_rebind_ui').reviewSavedWorkSet(vscode, assetWorkSets, 'air-action', session.airPath, staleWorkSets, async () => { const doc = await vscode.workspace.openTextDocument(session.airPath); const value = doc.getText(); return airBatchScope.snapshot(value, scopeActions(value), session.airPath); }); }
      catch (error) { await vscode.window.showErrorMessage(error.message); }
      const current = await (async () => { const doc = await vscode.workspace.openTextDocument(session.airPath); const value = doc.getText(); return airBatchScope.snapshot(value, scopeActions(value), session.airPath); })();
      if (current.fingerprint !== scopeSnapshot.fingerprint) return null;
      continue;
    }
    if (picked.mode === 'save-work-set') {
      const source = await vscode.window.showQuickPick([...(marked.length ? [{ label: `Marked animations (${marked.length})`, numbers: marked }] : []), ...(visible.length ? [{ label: `Visible / filtered animations (${visible.length})`, numbers: visible }] : [])], { title: 'Save which selection as a work set?' }); if (!source) continue;
      const name = await vscode.window.showInputBox({ title: 'Name this AIR work set', prompt: 'Use a short purpose such as Normals or Hit reactions.', validateInput: value => String(value).trim() ? undefined : 'Enter a name.' }); if (name === undefined) continue;
      const item = airBatchScope.createWorkSet(scopeSnapshot, name, source.numbers); await assetWorkSets.upsert('air-action', session.airPath, item); vscode.window.showInformationMessage(`Saved AIR work set “${item.name}” for this exact source revision.`); continue;
    }
    const scopeRequest = { mode: picked.mode === 'visible-marked' ? 'marked' : picked.mode, fingerprint: scopeSnapshot.fingerprint, currentAction: Number(request.currentAction), markedActions: picked.mode === 'visible-marked' ? visibleMarked : marked, visibleActions: visible, group };
    if (picked.mode === 'range') { const value = await vscode.window.showInputBox({ title: 'Inclusive AIR action-number range', prompt: 'Enter first-last, for example 200-299.', value: current ? `${current.number}-${current.number}` : '', validateInput: input => /^\s*-?\d+\s*-\s*-?\d+\s*$/.test(input) ? undefined : 'Use first-last, for example 200-299.' }); if (value === undefined) continue; const match = /^\s*(-?\d+)\s*-\s*(-?\d+)\s*$/.exec(value); scopeRequest.first = Number(match[1]); scopeRequest.last = Number(match[2]); }
    if (picked.mode === 'work-set') { const item = await vscode.window.showQuickPick(currentWorkSets.map(value => ({ label: value.name, description: `${value.entryIds.length} animation(s)`, id: value.id })), { title: 'Choose a saved AIR work set' }); if (!item) continue; scopeRequest.workSetId = item.id; }
    try { return airBatchScope.resolveScope(scopeSnapshot, scopeRequest, workSets, { requireFingerprint: true }); } catch (error) { await vscode.window.showErrorMessage(`AIR scope is not safe to apply: ${error.message}`); }
  }
}

function verifyAirSourceClick(session, request, document) {
  const selection = require('./air_source_return').verifyAirReturnSelection(session, request, request?.sprite);
  if (!selection?.origin || session.disposed || session.unavailable || airPanelKey(document.fileName) !== airPanelKey(session.airPath) ||
      airBatchScope.sourceFingerprint(document.getText()) !== selection.sourceFingerprint) return null;
  if (session.uiOwner) {
    const owner = savedUiAirBinding(session);
    if (!owner || owner.uiOwnerHash !== session.lastClientModel?.uiOwnerHash) return null;
  } else if (session.activeOwner) {
    const owner = session.connectedAirBinding ? resolveAirCharacterFiles(session.airPath, session.ownerDefs, {}, session.connectedAirBinding) :
      activeDefChoice.readOwner(session.airPath, 'air', session.activeOwner.defPath, { openDocuments: vscode.workspace.textDocuments });
    if (!owner || owner.dirty || owner.defHash !== session.activeOwner.defHash || airPanelKey(owner.defPath) !== airPanelKey(session.activeOwner.defPath) ||
        !owner.sffPath || airPanelKey(owner.sffPath) !== airPanelKey(session.sffPath)) return null;
  } else if (session.defPath || session.ownerDefs?.length) return null;
  return selection;
}

async function revealAirLine(session, line, sourceReturnSelection) {
  const renderer = sourceReturnSelection?.renderer;
  const currentRenderer = () => !renderer || airViewerRenderer.currentIdentity(session, renderer);
  if (!currentRenderer()) return;
  const document = await vscode.workspace.openTextDocument(session.airPath);
  if (!currentRenderer()) return;
  const at = Math.max(0, line - 1);
  const services = session.airRenderer && sourceReturnSelection !== undefined ? { sourceReturnSelection: verifyAirSourceClick(session, sourceReturnSelection, document) } : {};
  await showSourceWithAirEscape(session, document, { preserveFocus: false, preview: false, selection: new vscode.Range(at, 0, at, 0) }, services);
}

async function openAirCodeSource(session, message) {
  const actionScope = message.scope === 'action';
  const fields = ['renderer', 'scope', 'sourceReturnSelection', 'type', ...(actionScope ? ['action', 'sourceFingerprint'] : [])];
  if ((message.scope !== 'file' && !actionScope) ||
    Object.keys(message).sort().join('|') !== fields.sort().join('|')) throw new Error('Invalid AIR source request.');

  const filename = session.airPath, generation = session.bindingGeneration;
  const assertCurrent = (requireActive = true) => {
    if (session.disposed || session.unavailable || session.transferPinned || session.sourceKind === 'stage' ||
      (requireActive && session.panel?.active === false) || session.bindingGeneration !== generation || session.airPath !== filename ||
      !path.isAbsolute(filename) || !openPanels.hasValue(airPanelKey(filename), session) ||
      !airViewerRenderer.currentIdentity(session, message.renderer) || isClosingFile(filename) || isClosingOwner(session.defPath)) {
      throw new Error('The current AIR file or viewer binding changed. Open the current AIR viewer before editing its source.');
    }
    if (session.uiOwner) {
      const owner = savedUiAirBinding(session);
      if (!owner || owner.uiOwnerHash !== session.lastClientModel?.uiOwnerHash) throw new Error('The AIR screenpack binding changed.');
    } else if (session.connectedAirBinding) {
      const owner = resolveAirCharacterFiles(filename, session.ownerDefs, {}, session.connectedAirBinding);
      if (!owner || owner.defHash !== session.activeOwner?.defHash ||
        airPanelKey(owner.defPath) !== airPanelKey(session.defPath)) throw new Error('The connected AIR owner changed.');
    } else {
      assertAirSelectedOwnerCurrent(session);
    }
    if (actionScope && (!Number.isSafeInteger(message.action) || message.action !== session.selectedAction ||
      message.sourceFingerprint !== session.lastClientModel?.sourceFingerprint)) throw new Error('Select the current AIR Action again before editing its code.');
  };

  assertCurrent();
  const document = await vscode.workspace.openTextDocument(filename);
  assertCurrent();
  if (!document || document.isClosed || airPanelKey(document.fileName) !== airPanelKey(filename)) {
    throw new Error('The opened text document is not the current AIR file.');
  }
  const options = { preserveFocus: false, preview: false };
  if (actionScope) {
    const text = document.getText();
    if (airBatchScope.sourceFingerprint(text) !== message.sourceFingerprint) throw new Error('The AIR changed. Refresh the viewer before editing the Action header.');
    const matches = actionSourceRanges(text.replace(/^\uFEFF/, '')).filter(item => item.number === message.action);
    if (matches.length !== 1) throw new Error('The selected AIR Action header is missing or ambiguous.');
    const line = matches[0].lineIndex;
    options.selection = new vscode.Range(line, 0, line, 0);
  }
  return showSourceWithAirEscape(session, document, options, {
    sourceReturnSelection: verifyAirSourceClick(session, message.sourceReturnSelection, document),
    menuSourceScope: message.scope,
    assertMenuSourceCurrent: () => assertCurrent(false)
  });
}

async function openAirProjectExplorer(session, message) {
  const explorer = require('./viewer_project_explorer'), project = session.projectExplorer;
  const { panel, airPath, defPath, bindingGeneration } = session;
  const bound = () => !session.transferPinned && !session.connectedAirBinding && !session.uiOwner &&
    airCharacterShell.supports(session) && !session.disposed && !session.unavailable &&
    session.panel === panel && session.projectExplorer === project && session.airPath === airPath &&
    session.bindingGeneration === bindingGeneration && openPanels.hasValue(airPanelKey(airPath), session) &&
    !isClosingFile(airPath) && !isClosingOwner(defPath);
  const sourceIdle = () => !session.sourceMutationBusy && !session.sourceSaveBusy && !session.runtimeBusy &&
    !session.collisionEditApplyBusy && session.collisionEditReviewRequest == null && !session.openSffRequest;
  const idle = () => bound() && panel.active === true && panel.visible !== false &&
    session.activeMessageCount === 1 && sourceIdle() &&
    !session.projectExplorerBusy;
  if (!project || message.binding !== project.binding || !idle()) return false;
  const deps = airCharacterDefDeps(session, true);
  const owner = () => bound() ? require('./air_destination_strip').ownerDefRoute(session, deps) : { available:false, reason:'The AIR binding changed.' };
  const choice = explorer.choose(message, project.model, owner, explorer.fileStamp);
  const source = readAirSource(airPath), stamp = explorer.fileStamp(airPath);
  const sourceCurrent = () => {
    if (!bound() || !sourceIdle() || !stamp || explorer.fileStamp(airPath) !== stamp) return false;
    try {
      const fresh = readAirSource(airPath);
      return !fresh.dirty && fresh.sourceHash === source.sourceHash &&
        (source.documentVersion === null || source.documentVersion === fresh.documentVersion) &&
        airBatchScope.sourceFingerprint(fresh.text) === session.lastClientModel?.sourceFingerprint;
    } catch (_) { return false; }
  };
  const verify = () => {
    choice.verify();
    if (!sourceCurrent()) throw Error('The current AIR source changed or has unsaved edits. Save or revert it before opening a project file.');
  };
  verify();
  let selection;
  if (!await require('./asset_workspace').capture(panel, snapshot => { selection = snapshot.reference; }) || !idle()) {
    throw Error('Finish or revert the current AIR draft before opening another view.');
  }
  verify();
  session.projectExplorerBusy = true;
  const guarded = () => { try { verify(); return true; } catch (_) { return false; } };
  try {
    if (choice.row.kind === 'air') return panel.webview.postMessage({type:'airProjectExplorerFocus', binding:project.binding});
    if (choice.row.kind === 'text' || choice.row.kind === 'config') {
      return await explorer.openText(vscode, project.model, {row:choice.row, verify});
    }
    if (choice.row.kind === 'snd') return await require('./air_snd_destination').open(session, 'soundViewer', deps, guarded);
    // Open the assigned archive itself. Unlike the existing frame shortcut, a project file
    // row does not require that the selected AIR element references a present sprite.
    if (choice.row.kind === 'sff') {
      const navigation = require('./viewer_navigation');
      const actions = parseAirPreview(source.text, airPath), action = actions.find(item => item.number === selection?.group);
      const frame = action?.frames[selection?.frameIndex], line = Math.max(0, (frame?.line || action?.line || 1)-1);
      const origin = {filename:airPath, line, character:0, text:source.text.split(/\r?\n/)[line] || ''};
      const from = navigation.currentPoint(airPath,'air',{navigationSelection:selection},panel);
      return await navigation.openConnected(airPath,'sff',undefined,origin,from,{def:defPath},{
        exactAirSff:{filename:choice.row.filename,sourceGuard:guarded,cancelOpen:()=>{
          void vscode.window.showInformationMessage('The assigned sprite archive changed. Reopen the current AIR project explorer.');
        }}
      });
    }
    return false;
  } finally { session.projectExplorerBusy = false; }
}

async function openAirDestinationContext(session, message) {
  const { option, context, renderer } = message;
  const sffDestination = require('./air_sff_destination');
  const sndDestination = require('./air_snd_destination');
  const opensSffTool = sffDestination.options.includes(option);
  const opensSndTool = sndDestination.options.includes(option);
  const opensStageTool = ['stageViewer', 'stageOpen', 'stageCreate'].includes(option);
  if (Object.keys(message).sort().join('|') !== 'context|option|renderer|type' ||
      (!opensSffTool && !opensSndTool && !opensStageTool && !['focus', 'actions', 'right', 'floating', ...require('./air_cmd_destination').options, 'commandTool', 'throwCreator'].includes(option))) return false;
  const { airPath, panel, bindingGeneration } = session;
  const current = () => panel.active === true && panel.visible !== false && !session.transferPinned &&
    !session.disposed && !session.unavailable && airCharacterShell.supports(session) &&
    session.panel === panel && session.airPath === airPath && session.bindingGeneration === bindingGeneration &&
    Boolean(context) && session.sourceReturnContext === context && path.isAbsolute(airPath) &&
    openPanels.hasValue(airPanelKey(airPath), session) && airViewerRenderer.currentIdentity(session, renderer) &&
    !isClosingFile(airPath) && !isClosingOwner(session.defPath);
  if (!current()) return false;
  if (option === 'focus') {
    panel.reveal(panel.viewColumn, false);
    return true;
  }
  const idle = () => current() && !session.sourceMutationBusy && !session.sourceSaveBusy && !session.runtimeBusy &&
    !session.collisionEditApplyBusy && session.collisionEditReviewRequest == null;
  if (!idle() || !await require('./asset_workspace').capture(panel) || !idle()) {
    throw new Error('Finish or revert the current AIR draft before opening another view.');
  }
  const cmdDestination = require('./air_cmd_destination');
  if (cmdDestination.options.includes(option) || option === 'commandTool') {
    return cmdDestination.open(session, option, airCharacterDefDeps(session, true), idle);
  }
  if (option === 'throwCreator') {
    const route = require('./air_destination_strip').ownerDefRoute(session, airCharacterDefDeps(session, true));
    if (!route.available) throw new Error(route.reason);
    if (route.dirty) throw new Error('Save or revert the selected character DEF before opening Throw Creator.');
    if (!require('./character_picker').isCharacterDef(route.defPath) || !idle()) {
      throw new Error('The current character DEF could not be verified for Throw Creator.');
    }
    return vscode.commands.executeCommand('ikemen.throwCreator.open', vscode.Uri.file(route.defPath));
  }
  if (opensSndTool) return sndDestination.open(session, option, airCharacterDefDeps(session, true), idle, option !== 'soundBrowser');
  if (opensStageTool) {
    if (session.activeOwner?.defHash) assertAirSelectedOwnerCurrent(session);
    if (option === 'stageViewer') return vscode.commands.executeCommand('ikemen.stage.openStart');
    if (option === 'stageOpen') return vscode.commands.executeCommand('ikemen.stage.openWorkspace', undefined, { forcePicker: true });
    return vscode.commands.executeCommand('ikemen.stage.createNew');
  }
  const companion = require('./air_inspector_companion');
  const origin = companion.browserViewerOrigin(airPath, panel);
  if (!origin || !origin.current() || origin.unresolvedOwner || !idle()) {
    throw new Error('Open the current AIR with its exact owner before using its connected tools.');
  }
  const browser = require('./air_docking_workspace');
  if (option === 'right') return browser.toggleRightBrowser(airPath, panel);
  const selected = await companion.captureBrowserViewerSelection(origin);
  if (!selected || !idle() || !origin.current()) throw new Error('The current AIR selection changed or is not ready.');
  if (opensSffTool) return sffDestination.open(option, session, selected, idle, vscode);
  return browser.openFromAirViewer(selected, { floating: option === 'floating' });
}

async function rememberPushPoseRemap(session, beforeText, afterText, changes) {
  if (!changes?.length) return;
  const filename = session.airPath;
  const owners = new Set(['', ...(session.ownerDefs || []), ...(session.pushDiscoveredOwners ??= clsn2OwnerCandidates(filename))]);
  const populated = [...owners].filter(owner => pushboxPreferences.records(filename, owner).length);
  if (!populated.length) return;
  const before = pushPoseRevisions(beforeText), after = pushPoseRevisions(afterText);
  const mappings = changes.flatMap(change => {
    const count = before.get(change.action)?.count || 0;
    const delta = change.insertAfter !== undefined ? 1 : change.deleteElement !== undefined ? -1 : 0;
    if (!count || after.get(change.nextAction ?? change.action)?.count !== count + delta) return [];
    const positions = change.positions || Array.from({ length: count }, (_, index) => {
      const element = index + 1;
      if (change.insertAfter !== undefined) return element > change.insertAfter ? element + 1 : element;
      if (change.deleteElement !== undefined) return element === change.deleteElement ? null : element > change.deleteElement ? element - 1 : element;
      if (change.swap) return element === change.swap[0] ? change.swap[1] : element === change.swap[1] ? change.swap[0] : element;
      return element;
    });
    return [{ ...change, positions }];
  });
  try { await Promise.all(populated.map(owner => pushboxPreferences.rebind(filename, owner, before, after, mappings))); }
  catch (error) { void vscode.window.showWarningMessage('The AIR edit completed. Review the earlier push-box visibility choices before reusing them. ' + error.message); }
}

function assertAirSelectedOwnerCurrent(session, write = false, workspace = vscode.workspace) {
  const owner = session.activeOwner;
  if (!owner?.defHash) {
    if (session.defPath && !session.uiOwner) throw new Error('Choose the character DEF again before using this AIR context.');
    return;
  }
  const fresh = activeDefChoice.readOwner(session.airPath, 'air', owner.defPath, { openDocuments: workspace?.textDocuments || [] });
  if (!fresh || fresh.defHash !== owner.defHash) throw new Error('The selected character DEF changed. Reopen this AIR and review its exact owner.');
  if (write && fresh.dirty) throw new Error('Save or revert the changed character DEF before editing this AIR.');
}

function claimAirLayerOrder(session, request, sprite) {
  const { panel, bindingGeneration, airPath, sffPath, lastClientModel: model } = session;
  const origin = airViewerRenderer.currentIdentity(session, request);
  if (!origin || !Number.isSafeInteger(request.id) || request.id <= origin.lastLayerOrderId || typeof request.layer !== 'string' ||
      !/^(base|layer[1-4])$/.test(request.layer) || !sffPath || !model?.sharedLayout?.key || !request.context ||
      request.layoutKey !== model.sharedLayout.key || request.context !== session.sourceReturnContext ||
      request.sourceFingerprint !== model.sourceFingerprint || request.sprite !== sprite) return null;
  if (sprite === null) {
    const action = model.actions.find(item => item.number === request.action);
    if (request.element !== null || (request.action === null ? model.actions.length > 0 : !action || action.frames.length > 0)) return null;
  } else {
    if (!Number.isSafeInteger(request.action) || !Number.isSafeInteger(request.element) || request.element < 0) return null;
    const frame = session.sourceReturnFrameRefs?.get(`${request.action}:${request.element}`);
    if (!frame || `${frame.group},${frame.index}` !== sprite) return null;
  }
  let archiveStamp;
  try { archiveStamp = airFileStamp(sffPath); } catch (_) { return null; }
  const bindingCurrent = () => {
    if (session.disposed || session.unavailable || session.transferPinned || session.panel !== panel ||
        session.bindingGeneration !== bindingGeneration || session.airPath !== airPath || session.sffPath !== sffPath ||
        session.sourceReturnContext !== request.context || session.lastClientModel?.sourceFingerprint !== request.sourceFingerprint ||
        session.lastClientModel?.sharedLayout?.key !== request.layoutKey || isClosingFile(airPath) || isClosingOwner(session.defPath)) return false;
    try {
      if (session.uiOwner) {
        const fresh = savedUiAirBinding(session);
        if (!fresh || fresh.uiOwnerHash !== model.uiOwnerHash) return false;
      } else if (session.connectedAirBinding) {
        const fresh = resolveAirCharacterFiles(airPath, session.ownerDefs, {}, session.connectedAirBinding);
        if (!fresh || fresh.defHash !== session.activeOwner?.defHash || fresh.sffPath !== sffPath) return false;
      } else {
        assertAirSelectedOwnerCurrent(session);
      }
      return readAirSource(airPath).sourceHash.toUpperCase() === request.sourceFingerprint && airFileStamp(sffPath) === archiveStamp;
    } catch (_) { return false; }
  };
  if (!bindingCurrent()) return null;
  origin.lastLayerOrderId = request.id;
  return () => airViewerRenderer.currentIdentity(session, request) === origin && origin.lastLayerOrderId === request.id && bindingCurrent();
}

// What an ordinary Viewer shows, for dragging an Action to another one.
function airGestureSessions(){return [...openPanels.values()].filter(session=>!session.disposed&&!session.transferPinned&&!session.uiOwner);}
function airGesturePanels(){return airGestureSessions().map(session=>session.panel);}
function airGestureOwner(panel){
  const session=airGestureSessions().find(item=>item.panel===panel);if(!session)return null;
  let source;try{source=readAirSource(session.airPath);}catch(_){return null;}
  session.gestureInstance||=crypto.randomUUID();
  return {instanceId:session.gestureInstance,generation:Number(session.bindingGeneration)||0,filename:session.airPath,text:source.text,
    sourceFingerprint:airBatchScope.sourceFingerprint(source.text),documentVersion:source.documentVersion,document:airLiveDocument(session.airPath)||null,dirty:source.dirty,
    ownerDef:session.activeOwner?.defPath||'',defHash:session.activeOwner?.defHash||'',sffPath:session.sffPath||'',
    connected:Boolean(session.connectedAirBinding),unavailable:Boolean(session.unavailable),behind:airEditorBehind(session),
    busy:Boolean(session.sourceMutationBusy||session.sourceSaveBusy||session.runtimeBusy),check:()=>captureAirTransferSourceOwner(session)};
}
function captureAirTransferSourceOwner(session) {
  const { airPath, sffPath, activeOwner, bindingGeneration, panel } = session;
  if (!activeOwner?.defHash || session.uiOwner || session.connectedAirBinding) return null;
  const { defPath, defHash } = activeOwner;
  const key = airPanelKey(airPath);
  const source = readAirSource(airPath);
  const sffStamp = airFileStamp(sffPath);
  return expectedAirPath => {
    const stale = () => new Error('The originating AIR, character DEF or SFF changed. Reopen pinned Transfer from the current AIR Viewer.');
    if (airPanelKey(expectedAirPath) !== key || !openPanels.hasValue(key, session) || session.panel !== panel ||
        session.airPath !== airPath || session.bindingGeneration !== bindingGeneration || session.activeOwner !== activeOwner ||
        activeOwner.defPath !== defPath || activeOwner.defHash !== defHash ||
        session.sffPath !== sffPath || session.disposed || session.unavailable || session.sourceMutationBusy ||
        session.sourceSaveBusy || isClosingFile(airPath) || isClosingOwner(defPath)) throw stale();
    const fresh = activeDefChoice.readOwner(airPath, 'air', defPath, { openDocuments: vscode.workspace.textDocuments });
    if (fresh?.dirty) throw new Error('Save or revert the selected character DEF before opening pinned AIR Transfer.');
    if (!fresh || fresh.defHash !== defHash || !sameAirBinding(session, fresh.sffPath, fresh.constantsPath, fresh.sourcePaths) ||
        airFileStamp(fresh.sffPath) !== sffStamp) throw stale();
    const current = readAirSource(airPath);
    if (current.sourceHash !== source.sourceHash || current.dirty !== source.dirty ||
        (source.documentVersion !== null && current.documentVersion !== source.documentVersion)) throw stale();
    return fresh;
  };
}

async function openAirSpriteArchive(session, message) {
  const { airPath, sffPath, activeOwner, bindingGeneration } = session;
  const ordinaryAir = session.sourceKind !== 'stage' && !session.uiOwner && !session.transferPinned;
  const explicitOwner = ordinaryAir ? activeOwner : null;
  const header = Object.hasOwn(message,'headerAction');
  const origin = session.panel.viewColumn;
  if (header && (!explicitOwner || !['here','beside','tab','window'].includes(message.headerAction) ||
      !Number.isInteger(origin) || origin < 1 || session.panel.active !== true || session.panel.visible === false)) {
    return vscode.window.showInformationMessage('Select the exact AIR owner and retry in its active editor group.');
  }
  if (ordinaryAir && !explicitOwner && (session.ownerDefs?.length || session.defPath)) {
    return vscode.window.showInformationMessage('Choose the exact character DEF before opening this AIR’s SFF.');
  }
  if (!sffPath) {
    return vscode.window.showInformationMessage('No SFF is attached yet. Add sprite = file.sff and anim = file.air to a nearby character DEF; the AIR workspace will discover it automatically.');
  }
  let cancellationReported = false;
  const cancelOpen = () => {
    if (cancellationReported) return;
    cancellationReported = true;
    void vscode.window.showInformationMessage('Open SFF was cancelled. Check the current AIR, DEF and SFF, finish any open edits, then try again.');
  };
  const airByteHash = hash(fs.readFileSync(airPath));
  let sourceDocument = airLiveDocument(airPath);
  let sourceVersion = sourceDocument?.version;
  const sourceGuard = () => {
    if (header && (session.panel.viewColumn !== origin || session.transferPinned || !message.context ||
        message.context !== session.sourceReturnContext || !airViewerRenderer.currentIdentity(session,message.renderer))) return false;
    if (session.disposed || session.unavailable || session.bindingGeneration !== bindingGeneration ||
        session.airPath !== airPath || session.sffPath !== sffPath || session.activeOwner !== explicitOwner ||
        (sourceDocument && (sourceDocument.isClosed || sourceDocument.version !== sourceVersion))) return false;
    if (explicitOwner) {
      if (isClosingOwner(explicitOwner.defPath)) return false;
      const fresh = activeDefChoice.readOwner(airPath, 'air', explicitOwner.defPath, { openDocuments: vscode.workspace.textDocuments });
      if (!fresh || fresh.defHash !== explicitOwner.defHash ||
          activeDefChoice.identity(fresh.sffPath) !== activeDefChoice.identity(sffPath)) return false;
    } else if (session.ownerDefs?.length || session.defPath) return false;
    try { return hash(fs.readFileSync(airPath)) === airByteHash; }
    catch (_) { return false; }
  };
  if (ordinaryAir && !sourceGuard()) return cancelOpen();
  const document = await vscode.workspace.openTextDocument(airPath);
  if (!sourceDocument) {
    if (ordinaryAir && document.isDirty) return cancelOpen();
    sourceDocument = document;
    sourceVersion = document.version;
  }
  if (ordinaryAir && !sourceGuard()) return cancelOpen();
  const selection = message.navigationSelection;
  const frameRequested = ['group', 'number', 'line'].some(key => Object.hasOwn(message, key)) ||
    (selection !== null && typeof selection === 'object' && Object.hasOwn(selection, 'frameIndex'));
  const group = Number(message.group), number = Number(message.number);
  const actionNumber = Number(selection?.group), frameIndex = Number(selection?.frameIndex);
  let line = Math.max(0, Number(message.line) - 1);
  if (ordinaryAir) {
    const actions = parseAirPreview(document.getText(), airPath);
    const action = actions.find(item => item.number === actionNumber);
    if (frameRequested) {
      const frame = action?.frames[frameIndex];
      if (!frame || frame.group !== group || frame.index !== number || frame.line !== line + 1) return cancelOpen();
    } else {
      if (selection === undefined ? actions.length > 0 : !action || action.frames.length > 0) return cancelOpen();
      line = Math.max(0, (action?.line || 1) - 1);
    }
  }
  const navigation = require('./viewer_navigation');
  const reference = frameRequested || !ordinaryAir ? {
    group, number,
    paletteReturnContext: {
      kind: 'air', airPath: path.resolve(airPath), airByteHash,
      actionNumber, frameIndex,
      sourceLine: Number(message.line), referencedSprite: { group, number }
    }
  } : undefined;
  const open=()=>navigation.openConnected(airPath, 'sff', reference, { filename: airPath, line, character: 0, text: document.lineAt(line).text },
  navigation.currentPoint(airPath, 'air', message, session.panel),
  explicitOwner ? { def: explicitOwner.defPath } : undefined,
  ordinaryAir ? { headerSwitch:header, exactAirSff: { filename: sffPath, sourceGuard, cancelOpen, standalone: !explicitOwner,
    ...(header ? { headerPlacement: { origin, beside: message.headerAction === 'beside' } } : {}) } } : undefined);
  return header ? navigation.switchAsset(session.panel,message.headerAction,open) : open();
}

async function replaceAirDocument(session, updated, authority = null) {
  const document = authority?.document || await vscode.workspace.openTextDocument(session.airPath);
  if (authority && (document.version !== authority.version || document.getText() !== authority.text)) throw new Error('The AIR source changed immediately before the edit. Review the current source and try again.');
  assertAirSelectedOwnerCurrent(session, true);
  const edit = new vscode.WorkspaceEdit();
  if(Array.isArray(authority?.patches)) {
    if(applyActionPatches(authority.text,authority.patches)!==updated)throw new Error('The reviewed AIR source ranges no longer reproduce the overlay edit.');
    for(const patch of authority.patches)edit.replace(document.uri,new vscode.Range(document.positionAt(patch.start),document.positionAt(patch.end)),patch.text);
    if(authority.patches.length&&!await vscode.workspace.applyEdit(edit))throw new Error('VS Code rejected the AIR frame edit.');
  } else {
    const lastLine = Math.max(0, document.lineCount - 1);
    edit.replace(document.uri, new vscode.Range(0, 0, lastLine, document.lineAt(lastLine).text.length), updated);
    if (!await vscode.workspace.applyEdit(edit)) throw new Error('VS Code rejected the AIR frame edit.');
  }
  const current = vscode.workspace.textDocuments.find((item) => path.resolve(item.fileName) === path.resolve(session.airPath)) || document;
  if (Array.isArray(authority?.patches) && current.getText() !== updated) throw new Error('The overlay edit was submitted but the resulting AIR text changed before it could be verified. Review the open source and use Undo if needed.');
  if (authority?.pushPoseMappings && current.getText() === updated) await rememberPushPoseRemap(session, authority.text, updated, authority.pushPoseMappings);
  await session.panel.webview.postMessage({ type: 'model', model: clientModel(session, current.getText()) });
  return current;
}
function linkedAirComposition(session) {
  const root=vscode.workspace.getWorkspaceFolder?.(vscode.Uri.file(session.airPath))?.uri.fsPath;
  return require('./preview_layers_model').normalizePreviewLayers(require('./preview_layers_store').loadPreviewLayers(session.airPath,'air',root));
}

function readTickLinkedContext(session, services) {
  const workspace = services.workspace || vscode.workspace;
  const root = workspace.getWorkspaceFolder?.(vscode.Uri.file(session.airPath))?.uri.fsPath || path.dirname(session.airPath);
  const stored = require('./preview_layers_store').readPreviewLayersWitness(session.airPath, 'air', root);
  const value = services.linkedAirComposition ? services.linkedAirComposition(session, root) : stored.value;
  const composition = require('./preview_layers_model').normalizePreviewLayers(value);
  require('./air_collision_inspection_model').deepFreeze(composition);
  return Object.freeze({ root: airPanelKey(root), authority: stored.authority, composition });
}

function tickLinkedRequest(action, plan, changesTiming = false) {
  const affectedFrom = plan?.affectedFrom ?? (plan?.added ? plan.remapping.find(item => item.count > 1).from : null);
  return { action, operation: 'edit', affectedFrom, changesTiming };
}

function tickLinkedProof(text, context, request) {
  const proof = require('./air_linked_layer_edit').inspectTickLinkedMetadata(text, context.composition, request);
  return Object.freeze({ ...proof, root: context.root, authority: context.authority });
}

function sameTickLinkedProof(before, after) {
  return before?.root === after.root && before?.fingerprint === after.fingerprint &&
    JSON.stringify(before.authority) === JSON.stringify(after.authority);
}

async function finishFrameEdit(session, document, message) {
  // Release the guarded frame form before disk persistence. A failed or delayed
  // save must never strand the viewer in its "current frame-field edit" state.
  await session.panel.webview.postMessage({ type: 'frameEditApplied', ...message });
  return autoSaveAirDocument(session, document);
}

async function autoSaveAirDocument(session, document) {
  const scope = vscode.Uri?.file ? vscode.Uri.file(session.airPath) : undefined;
  const enabled = Boolean(vscode.workspace.getConfiguration?.('ikemenZss', scope)?.get('autoSave', false));
  if (!enabled) return null;
  const result = await saveSourceDocument(document, path.basename(session.airPath));
  await session.panel.webview.postMessage({ type: 'sourceSaveStatus', state: sourceState(document, path.basename(session.airPath)), message: result.message });
  if (!result.ok) throw new Error(result.message);
  return result;
}

function actionMutationBaseline(document) { return { version: document.version, text: document.getText() }; }
function requireActionMutationBaseline(document, baseline) {
  return requireActionMutationSnapshot(baseline, { version: document.version, text: document.getText() });
}
async function applyActionMutation(session, document, patches, message, assertCurrentUiBinding, verifyResult = false) {
  assertCurrentUiBinding?.();
  const beforeText = document.getText(), beforeVersion = document.version;
  const nextText = applyActionPatches(beforeText, patches), nextModel = session.actionMutationModel ? session.actionMutationModel(nextText) : clientModel(session, nextText), edit = new vscode.WorkspaceEdit();
  for (const patch of [...patches].sort((a, b) => b.start - a.start)) edit.replace(document.uri, new vscode.Range(document.positionAt(patch.start), document.positionAt(patch.end)), patch.text);
  assertAirSelectedOwnerCurrent(session, true);
  if (!await vscode.workspace.applyEdit(edit)) throw new Error('VS Code rejected the AIR action edit.');
  if (verifyResult && (document.isClosed || document.version !== beforeVersion + 1 || document.getText() !== nextText)) {
    throw new Error('The AIR edit was submitted but its result could not be verified. Review the document and use Undo if needed.');
  }
  // The preflight model was built before applyEdit; publish the committed dirty state.
  if (message.pushPoseMappings && document.getText() === nextText) await rememberPushPoseRemap(session, beforeText, nextText, message.pushPoseMappings);
  const preview = message.pushPoseMappings && !session.actionMutationModel ? clientModel(session, document.getText()) : nextModel;
  const committedModel={...preview,sourceState:sourceState(document,path.basename(session.airPath))};
  if(session.lastClientModel===preview)session.lastClientModel=committedModel;
  await session.panel.webview.postMessage({ type: 'model', model: committedModel });
  const completionType = message.completionType || 'actionMutationApplied', completion = { ...message }; delete completion.completionType; delete completion.pushPoseMappings;
  await session.panel.webview.postMessage({ type: completionType, ...completion });
  if (completionType === 'actionMutationApplied' && completion.action !== undefined && completion.action !== null) await session.panel.webview.postMessage({ type: 'selectAction', action: Number(completion.action) });
}

function airReviewedDiskIdentity(filename) {
  const file = fs.statSync(filename, { bigint: true });
  return [fs.realpathSync(filename), file.dev, file.ino, file.size, file.mtimeNs, file.ctimeNs].join('\0');
}

function airReviewedDiskSnapshot(filename, maxBytes = MAX_EXACT_AIR_BYTES, label = 'AIR source') {
  const before = airReviewedDiskIdentity(filename);
  const bytes = readBoundedStableFile(fs, filename, maxBytes, label);
  if (before !== airReviewedDiskIdentity(filename)) throw new Error(label + ' changed while it was being read.');
  return { identity: before, bytes };
}

function airOptimizationSummary(plan) {
  const counts = plan.counts;
  const actions = [...new Set(plan.patches.map(patch => patch.action))];
  return [
    plan.scope === 'action' ? `Scope: Action ${plan.action}.` : 'Scope: current AIR file.',
    `Checked ${counts.actionsChecked} of ${counts.actionsInScope} Actions and ${counts.framesChecked} frames.`,
    actions.length ? `Affected Actions: ${actions.join(', ')}. Removes ${counts.removedLocalBlocks} local blocks and ${counts.removedLines} lines. Adds ${counts.promotedDefaults} shared defaults.` : 'No safe collision changes found.',
    actions.length && 'Existing frames retain their collision geometry and order. Frames that inherit a shared default will follow future edits to that default. Newly inserted frames may inherit it too.',
    ...plan.skips.map(skip => [
      Number.isSafeInteger(skip.action) ? `Action ${skip.action}` : 'File',
      skip.kind && (skip.kind === 'clsn1' ? 'Clsn1' : 'Clsn2'),
      skip.frame && `frame ${skip.frame}`
    ].filter(Boolean).join(' · ') + `: ${skip.reason}`)
  ].filter(Boolean).join('\n');
}

const AIR_COLLISION_SOURCE_REVIEW = new Map([
  ['reviewAirClearFrameBoxes', 'Clear frame boxes'],
  ['reviewAirClearActionBoxes', 'Clear Action boxes'],
  ['reviewAirReuseMatchingBoxes', 'Reuse boxes on matching frames'],
  ['reviewAirOptimization', 'Optimize']
]);

function airMatchingPose(pose) {
  return `Offset ${pose.x}, ${pose.y} · Flip ${pose.flip || 'none'} · Scale ${pose.scaleX}, ${pose.scaleY} · Angle ${pose.angle}`;
}

async function prepareAirMatchingBoxReview(text, sourceSelection, sffPath, archive, assertCurrent, requireCleanViewer) {
  const planner = require('./air_matching_box_reuse');
  const inventory = planner.listMatchingAirBoxTargets(text, sourceSelection);
  const source = inventory.source;
  const sprite = `${source.group},${source.index}`;
  const spriteCount = archive.sprites.filter(item => item.group === source.group && item.number === source.index).length;
  if (spriteCount !== 1) throw new Error(`Sprite ${sprite} must occur exactly once in the assigned SFF. Found ${spriteCount} entries.`);
  const origin = `Action ${source.action}, frame ${source.frameIndex + 1} · Sprite ${sprite}`;
  const skippedFrames = inventory.skipped.reduce((total, item) => total + item.frameIndices.length, 0);
  const skipped = skippedFrames ? [
    `${skippedFrames} matching ${skippedFrames === 1 ? 'frame was' : 'frames were'} excluded for source or ownership conflicts.`,
    ...inventory.skipped.slice(0, 5).map(item => `Action ${item.action}: ${item.reason}`),
    ...(inventory.skipped.length > 5 ? [`Additional excluded entries: ${inventory.skipped.length - 5}.`] : [])
  ] : [];
  if (!inventory.targets.length) {
    await vscode.window.showInformationMessage('No eligible matching AIR frames.', { modal: true, detail: [origin, ...skipped].join('\n') });
    return;
  }
  const countDescription = count => count ? `${count} source ${count === 1 ? 'box' : 'boxes'}` : 'Empty source group will be skipped';
  const groupChoices = [
    { label: 'Clsn1', group: 'clsn1', description: countDescription(source.groups.clsn1) },
    { label: 'Clsn2', group: 'clsn2', description: countDescription(source.groups.clsn2) },
    { label: 'Clsn1 and Clsn2', group: 'both', description: 'Copy populated groups and skip empty groups' }
  ];
  const group = await vscode.window.showQuickPick(groupChoices, { title: 'Choose collision groups · ' + origin });
  if (!groupChoices.includes(group)) return;
  assertCurrent();
  const choices = inventory.targets.map(row => ({
    label: `Action ${row.action}, frame ${row.frameIndex + 1}`,
    description: 'Sprite ' + sprite,
    detail: (row.differences.length ? 'Different pose · ' : 'Same pose · ') + airMatchingPose(row.pose),
    targetId: row.id
  }));
  const picked = await vscode.window.showQuickPick(choices, {
    canPickMany: true, matchOnDescription: true, matchOnDetail: true,
    title: 'Choose matching frames · ' + origin,
    placeHolder: `Source ${airMatchingPose(source.pose)}. Check target frames to review.`
  });
  if (!Array.isArray(picked) || !picked.length || picked.some(item => !choices.includes(item))) return;
  await requireCleanViewer();
  assertCurrent();
  const plan = planner.planMatchingAirBoxReuse(text, {
    source: sourceSelection, kind: group.group, targetIds: picked.map(item => item.targetId), sourceFingerprint: inventory.sourceFingerprint
  });
  const name = kind => kind === 'clsn1' ? 'Clsn1' : 'Clsn2';
  const summary = [
    origin + ' · ' + path.basename(sffPath),
    'Source ' + airMatchingPose(source.pose),
    'Copy raw collision geometry into frame-local blocks with no pose transformation. Shared defaults and the source frame stay as authored.',
    ...plan.skippedGroups.map(kind => name(kind) + ' source is empty. Target boxes in this group are preserved.'),
    ...plan.rows.map(row => `Action ${row.action}, frame ${row.frameIndex + 1} · ${row.copiedGroups.length
      ? row.copiedGroups.map(name).join(' and ') : 'No box changes'}${row.differences.length ? ' · Different pose · ' + airMatchingPose(row.pose) : ''}`),
    ...skipped
  ].join('\n');
  return { plan, summary };
}

async function reviewAirCollisionSource(session, message) {
  const clearFrame = message.type === 'reviewAirClearFrameBoxes';
  const clearAction = message.type === 'reviewAirClearActionBoxes';
  const clearing = clearFrame || clearAction;
  const matching = message.type === 'reviewAirReuseMatchingBoxes';
  const frameBound = clearFrame || matching;
  const operation = AIR_COLLISION_SOURCE_REVIEW.get(message.type);
  const keys = frameBound ? 'action|context|frameIndex|renderer|sourceFingerprint|type' : 'action|context|renderer|sourceFingerprint|type';
  if (Object.keys(message).sort().join('|') !== keys ||
      !(message.action === null || Number.isSafeInteger(message.action)) ||
      ((clearing || matching) && message.action === null) ||
      (frameBound && (!Number.isSafeInteger(message.frameIndex) || message.frameIndex < 0))) {
    throw new Error('Invalid AIR ' + operation + ' request.');
  }
  const { airPath, sffPath, archive, panel, defPath, uiOwner, activeOwner, connectedAirBinding, bindingGeneration } = session;
  const origin = airViewerRenderer.currentIdentity(session, message.renderer);
  const parentDef = connectedAirBinding?.ownerDef;
  const uiOwnerHash = session.lastClientModel?.uiOwnerHash;
  let parentHash;
  let ownsDiff;
  let sffIdentity;
  const assertAssignedSff = owner => {
    if (!matching) return;
    if (!owner?.sffPath || !sffPath || airPanelKey(owner.sffPath) !== airPanelKey(sffPath) ||
        session.archive !== archive || !Buffer.isBuffer(archive?.buffer) ||
        !path.isAbsolute(archive.filename || '') || airPanelKey(archive.filename) !== airPanelKey(sffPath) || isClosingFile(sffPath)) {
      throw new Error('Reuse boxes requires the saved DEF assignment and its exact SFF. Reopen the AIR through its owner.');
    }
    if (sffIdentity && airReviewedDiskIdentity(sffPath) !== sffIdentity) {
      throw new Error('The assigned SFF changed during review. Reopen the AIR before reusing boxes.');
    }
  };
  const assertSffBytes = () => {
    const snapshot = airReviewedDiskSnapshot(sffPath, MAX_AIR_SEQUENCE_SOURCE_BYTES, 'Assigned SFF');
    if ((sffIdentity && snapshot.identity !== sffIdentity) || !archive.buffer.equals(snapshot.bytes)) {
      throw new Error('The assigned SFF or retained sprite inventory changed. Reopen the AIR before reusing boxes.');
    }
    sffIdentity = snapshot.identity;
  };
  const assertBinding = () => {
    if (vscode.workspace.isTrusted !== true) throw new Error('AIR ' + operation + ' requires a trusted workspace.');
    if (!origin || session.disposed || session.unavailable || session.transferPinned || session.sourceKind === 'stage' ||
        !session.sourceMutationBusy || session.sourceSaveBusy || session.collisionEditApplyBusy || session.collisionEditReviewRequest != null ||
        session.panel !== panel || session.bindingGeneration !== bindingGeneration || session.airPath !== airPath ||
        session.sffPath !== sffPath || session.defPath !== defPath || session.uiOwner !== uiOwner ||
        session.activeOwner !== activeOwner || session.connectedAirBinding !== connectedAirBinding ||
        !path.isAbsolute(airPath) || !openPanels.hasValue(airPanelKey(airPath), session) ||
        (panel.active !== true && !ownsDiff?.()) || airViewerRenderer.currentIdentity(session, message.renderer) !== origin ||
        !message.context || message.context !== session.sourceReturnContext ||
        message.sourceFingerprint !== session.lastClientModel?.sourceFingerprint ||
        message.action !== (session.selectedAction ?? null) || isClosingFile(airPath) || isClosingOwner(defPath)) {
      throw new Error('The AIR viewer, selection, or source changed. Review the proposed edit again.');
    }
    if (uiOwner) {
      const owner = savedUiAirBinding(session);
      if (!owner || owner.uiOwnerHash !== uiOwnerHash) throw new Error('The AIR screenpack binding changed.');
      assertAssignedSff(owner);
    } else if (connectedAirBinding) {
      if (parentDef) {
        const current = hash(readBoundedStableFile(fs, parentDef, MAX_EXACT_DEF_BYTES, 'Connected character DEF'));
        parentHash ??= current;
        if (isClosingOwner(parentDef) || airLiveDocument(parentDef)?.isDirty || current !== parentHash) {
          throw new Error('The connected character DEF changed or has an unfinished draft.');
        }
      }
      const owner = resolveAirCharacterFiles(airPath, session.ownerDefs, {}, connectedAirBinding);
      if (!owner || owner.defHash !== activeOwner?.defHash || airPanelKey(owner.defPath) !== airPanelKey(defPath)) {
        throw new Error('The connected AIR owner changed.');
      }
      assertAssignedSff(owner);
    } else {
      assertAirSelectedOwnerCurrent(session, true);
      assertAssignedSff(activeOwner);
    }
  };
  const requireCleanViewer = async () => {
    let selection;
    if (!await require('./asset_workspace').capture(panel, snapshot => { selection = snapshot.reference; }) ||
        Object.keys(runtimeDraftStore.read(airPath)).length) {
      throw new Error('Finish or revert the current AIR viewer draft before editing collision source.');
    }
    if ((clearing || matching) && (selection?.group !== message.action || (frameBound && selection.frameIndex !== message.frameIndex))) {
      throw new Error(frameBound ? 'The AIR frame selection changed. Review the current frame again.' : 'The AIR Action selection changed. Review the current Action again.');
    }
    assertBinding();
  };

  assertBinding();
  await requireCleanViewer();
  const document = await vscode.workspace.openTextDocument(airPath);
  assertBinding();
  if (document?.uri?.scheme !== 'file' || document.isClosed || airPanelKey(document.fileName) !== airPanelKey(airPath) || document.isDirty) {
    throw new Error('Save or revert the current AIR source before editing collision source.');
  }
  const baseline = actionMutationBaseline(document);
  const saved = airReviewedDiskSnapshot(airPath);
  const savedText = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(saved.bytes);
  if ((savedText !== baseline.text && savedText.replace(/^\uFEFF/, '') !== baseline.text) ||
      airBatchScope.sourceFingerprint(baseline.text) !== message.sourceFingerprint) {
    throw new Error('The AIR buffer and saved source differ. Reopen the exact saved AIR file before editing collision source.');
  }
  const assertCurrent = () => {
    assertBinding();
    requireActionMutationBaseline(document, baseline);
    const disk = airReviewedDiskSnapshot(airPath);
    if (document.isClosed || document.isDirty || saved.identity !== disk.identity || !saved.bytes.equals(disk.bytes)) {
      throw new Error('The saved AIR changed or was replaced during review. Nothing was applied.');
    }
  };
  let plan, summary;
  if (matching) {
    assertSffBytes();
    const proposed = await prepareAirMatchingBoxReview(baseline.text, { action: message.action, frameIndex: message.frameIndex },
      sffPath, archive, assertCurrent, requireCleanViewer);
    if (!proposed) return;
    ({ plan, summary } = proposed);
  } else {
    const collisionScope = clearFrame ? 'on this frame' : 'throughout this Action, including shared defaults';
    const choices = clearing ? [
      { label: 'Clsn1', description: 'Attack boxes ' + collisionScope, group: 'clsn1' },
      { label: 'Clsn2', description: 'Hit boxes ' + collisionScope, group: 'clsn2' },
      { label: 'Clsn1 and Clsn2', description: 'Both groups ' + collisionScope, group: 'both' }
    ] : [
      ...(message.action === null ? [] : [{ label: `Current Action ${message.action}`, scope: 'action', action: message.action }]),
      { label: 'Current AIR file', description: path.basename(airPath), scope: 'file' }
    ];
    const target = `Action ${message.action}` + (clearFrame ? `, frame ${message.frameIndex + 1}` : '');
    const choice = await vscode.window.showQuickPick(choices, clearing
      ? { title: operation + ' · ' + target, placeHolder: 'Choose which collision groups to clear' }
      : { title: 'Optimize AIR collision blocks', placeHolder: 'Choose the AIR source to review' });
    if (!choices.includes(choice)) return;
    if (clearing) await requireCleanViewer();
    assertCurrent();
    const cleanup = clearing ? require('./air_collision_cleanup') : null;
    plan = clearAction ? cleanup.planActionBoxClear(baseline.text, message.action, choice.group)
      : clearFrame ? cleanup.planFrameBoxClear(baseline.text, message.action, message.frameIndex, choice.group)
        : require('./air_optimize_plan').planAirOptimization(baseline.text, choice);
    const effects = clearAction
      ? `Scope covers all ${plan.framesInScope} authored frames in this Action. A cleared shared default supplies zero boxes wherever it is inherited, including by future frames. Runtime collision additions stay as authored.`
      : 'The AIR defaults, other frames, and runtime collision additions stay as authored.';
    summary = clearing ? [target + '.', ...plan.rows, effects].join('\n') : airOptimizationSummary(plan);
  }
  if (summary.length > 12000) throw new Error(matching
    ? 'The matching box report is too long for review. Select fewer target frames.'
    : 'The Optimize report is too long for review. Review smaller Action scopes.');
  if (!plan.patches.length) {
    const notice = matching ? 'No matching box changes to apply.' : clearing ? 'The selected AIR boxes are already empty.' : 'AIR Optimize found no changes to apply.';
    await vscode.window.showInformationMessage(notice, { modal: true, detail: summary });
    return;
  }
  const review = require('./stage_source_review');
  const approved = await review.reviewAirSources(vscode, {
    rows: [{ filename: airPath, before: plan.beforeText, after: plan.afterText }],
    title: matching ? 'Apply reviewed boxes to the matching AIR frames?' :
      clearing ? `Clear the reviewed AIR ${clearAction ? 'Action' : 'frame'} boxes?` : 'Apply AIR collision optimization?',
    summary,
    approveLabel: matching ? 'Reuse Matching Boxes' : clearAction ? 'Clear Action Boxes' : clearFrame ? 'Clear Frame Boxes' : 'Apply Optimization',
    approvalNote: 'One undoable AIR buffer edit. ' + operation + ' does not save the file.',
    assertCurrent,
    ownerActive: () => panel.active === true,
    onDispose: callback => panel.onDidDispose(callback),
    beginReadonlyReview: isOwned => {
      ownsDiff = isOwned;
      return () => { ownsDiff = undefined; };
    },
    returnToOwner: () => review.returnToReviewPanel(panel,
      () => !session.disposed && session.panel === panel && session.bindingGeneration === bindingGeneration, 'AIR Viewer')
  });
  if (!approved) return;
  if (await vscode.workspace.openTextDocument(airPath) !== document) {
    throw new Error('The exact AIR document changed during review. Nothing was applied.');
  }
  await requireCleanViewer();
  if (matching) assertSffBytes();
  await applyActionMutation(session, document, plan.patches,
    { completionType: matching ? 'airMatchingBoxesReused' : clearAction ? 'airActionBoxesCleared' : clearFrame ? 'airFrameBoxesCleared' : 'airOptimizationApplied' }, assertCurrent, true);
  const result = matching ? 'AIR boxes copied to matching frames.' :
    clearing ? `AIR ${clearAction ? 'Action' : 'frame'} boxes cleared.` : 'AIR optimization applied.';
  void vscode.window.showInformationMessage(result + ' Use Undo to restore the previous source.');
}

function frameMoveBlockers(session, action, from, to) {
  if (session.frameMoveBlockers) return session.frameMoveBlockers(action, from, to);
  const elements = new Set([Number(from) + 1, Number(to) + 1]);
  return framePlanBlockers(session, action, element => elements.has(element));
}

function framePlanBlockers(session, action, includes) {
  const blockers = [];
  for (const entry of readPushboxPlan(session.airPath).overrides || []) if (entry.action === Number(action) && includes(entry.element)) blockers.push(`saved push-box plan on element ${entry.element}`);
  for (const entry of readRuntimePlan(session.airPath).entries || []) if (entry.action === Number(action) && includes(entry.element)) blockers.push(`saved ${entry.kind} plan on element ${entry.element}`);
  const prefix = `${path.resolve(session.airPath).replace(/\\/g, '/').toLowerCase()}|${Number(action)}|`;
  for (const key of Object.keys(runtimeDraftStore.read(session.airPath))) {
    if (!key.startsWith(prefix)) continue;
    const element = Number(key.slice(prefix.length).split('|')[0]);
    if (includes(element)) blockers.push(`unfinished frame plan on element ${element}`);
  }
  return [...new Set(blockers)];
}

function actionDeletionBlockers(session, numbers) {
  const actions = new Set((numbers || []).map(Number)), blockers = [];
  for (const entry of readPushboxPlan(session.airPath).overrides || []) if (actions.has(Number(entry.action))) blockers.push(`Action ${entry.action} has a saved push-box plan.`);
  for (const entry of readRuntimePlan(session.airPath).entries || []) if (actions.has(Number(entry.action))) blockers.push(`Action ${entry.action} has a saved ${entry.kind} frame plan.`);
  const root = `${path.resolve(session.airPath).replace(/\\/g, '/').toLowerCase()}|`;
  for (const key of Object.keys(runtimeDraftStore.read(session.airPath))) {
    if (!key.startsWith(root)) continue;
    const action = Number(key.slice(root.length).split('|')[0]);
    if (actions.has(action)) blockers.push(`Action ${action} has an unfinished frame-plan draft.`);
  }
  return [...new Set(blockers)];
}

async function actionNumberInput(title, value, baselineText, unavailable = []) {
  const used = new Set(actionSourceRanges(baselineText).map((item) => item.number)), blocked = new Set(unavailable.map(Number));
  const answer = await vscode.window.showInputBox({ title, value: String(value), validateInput: (text) => {
    const clean = String(text).trim(); if (!/^-?\d+$/.test(clean)) return 'Enter an explicit decimal whole-number AIR action ID.';
    const number = Number(clean); if (!Number.isSafeInteger(number) || number < -2147483648 || number > 2147483647) return 'Enter an AIR action ID from -2147483648 through 2147483647.';
    if (used.has(number) || blocked.has(number)) return `Action ${number} already exists.`;
    return null;
  } });
  return answer === undefined ? null : Number(String(answer).trim());
}

function nextActionNumber(ranges, preferred = 0) {
  const used = new Set((ranges || []).map((item) => item.number)), candidate = Number(preferred);
  if (Number.isSafeInteger(candidate) && candidate >= -2147483648 && candidate <= 2147483647 && !used.has(candidate)) return candidate;
  for (let offset = 0; offset <= used.size; offset += 1) if (!used.has(offset)) return offset;
  throw new Error('No unused AIR action number is available in the supported range.');
}

async function revealSourceLine(session, filename, line) {
  const document = await vscode.workspace.openTextDocument(filename);
  const at = Math.max(0, Number(line || 1) - 1);
  await showSourceWithAirEscape(session, document, { preserveFocus: false, preview: false, selection: new vscode.Range(at, 0, at, 0) });
}

function probeGif(filename) {
  const configured = vscode.workspace.getConfiguration('ikemenZss').get('ffmpegPath', 'ffmpeg');
  const probe = path.basename(configured).toLowerCase().startsWith('ffmpeg') ? path.join(path.dirname(configured), path.basename(configured).replace(/ffmpeg/i, 'ffprobe')) : 'ffprobe';
  const result = spawnSync(probe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=nb_frames:frame=pkt_duration_time,duration_time', '-of', 'json', filename], { windowsHide: true, encoding: 'utf8' });
  if (result.error || result.status !== 0) return { frameCount: 0, delaysMs: [] };
  try { const data = JSON.parse(result.stdout || '{}'), delaysMs = (data.frames || []).map((frame) => Math.round(Number(frame.pkt_duration_time || frame.duration_time || 0) * 1000)); return { frameCount: Number(data.streams?.[0]?.nb_frames) || delaysMs.length, delaysMs }; } catch (_) { return { frameCount: 0, delaysMs: [] }; }
}

async function integerInput(title, value, minimum = null) {
  const answer = await vscode.window.showInputBox({ title, value: String(value), validateInput: (text) => { const number = Number(text); return Number.isInteger(number) && (minimum === null || number >= minimum) ? null : `Enter a whole number${minimum === null ? '' : ` of at least ${minimum}`}.`; } });
  return answer === undefined ? null : Number(answer);
}

async function strictIntegerInput(title, value, minimum = -2147483648, maximum = 2147483647) {
  const answer = await vscode.window.showInputBox({ title, value: String(value), validateInput: (text) => {
    const clean = String(text).trim(); if (!/^-?\d+$/.test(clean)) return 'Enter an explicit decimal whole number.';
    const number = Number(clean); return Number.isSafeInteger(number) && number >= minimum && number <= maximum ? null : `Enter a whole number from ${minimum} through ${maximum}.`;
  } });
  return answer === undefined ? null : Number(String(answer).trim());
}

async function importGifToAir(session, suggestedAction, handoff = {}) {
  const target = { airPath: path.resolve(session.airPath), sffPath: session.sffPath || '', owners: JSON.stringify(session.ownerDefs || []) };
  const assertTarget = () => { if (path.resolve(session.airPath) !== target.airPath || (session.sffPath || '') !== target.sffPath || JSON.stringify(session.ownerDefs || []) !== target.owners) throw new Error('The AIR/SFF owner context changed during GIF review. Nothing was applied.'); };
  const sffEvidence = () => {
    if (!target.sffPath) return null;
    if (!fs.existsSync(target.sffPath)) return { filename: target.sffPath, exists: false };
    const before = fs.statSync(target.sffPath), bytes = fs.readFileSync(target.sffPath), after = fs.statSync(target.sffPath);
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeMs !== after.mtimeMs) throw new Error('The attached SFF changed while its GIF mapping was captured. Reopen review.');
    return { filename: target.sffPath, exists: true, identity: `${after.dev}:${after.ino}`, size: after.size, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
  };
  const sffBaseline = sffEvidence();
  if (handoff.expectedSffHash !== undefined && (!sffBaseline?.exists || sffBaseline.sha256 !== handoff.expectedSffHash)) throw new Error('The verified SFF output changed before GIF AIR review. Nothing was applied.');
  if (sffBaseline?.exists && (!Buffer.isBuffer(session.archive?.buffer) || crypto.createHash('sha256').update(session.archive.buffer).digest('hex') !== sffBaseline.sha256)) throw new Error('The attached SFF preview is stale. Reopen it before reviewing GIF sprite identities.');
  let gifPath = String(handoff.gifPath || '').trim();
  if (!gifPath) { const picked = await vscode.window.showOpenDialog({ title: 'Choose a GIF to convert deliberately into one AIR action', canSelectMany: false, filters: { 'Animation GIF': ['gif'] } }); if (!picked?.[0]) return; gifPath = picked[0].fsPath; }
  if (!fs.existsSync(gifPath)) throw new Error(`GIF source is missing: ${gifPath}`);
  const gifHash = crypto.createHash('sha256').update(fs.readFileSync(gifPath)).digest('hex');
  if (handoff.sourceHash !== undefined && handoff.sourceHash !== gifHash) throw new Error('The reviewed GIF source changed. Reopen intake before creating its AIR mapping.');
  const observed = handoff.frameCount === undefined || handoff.delaysMs === undefined ? probeGif(gifPath) : { frameCount: 0, delaysMs: [] };
  if (handoff.frameCount !== undefined && (!Number.isSafeInteger(handoff.frameCount) || handoff.frameCount < 1 || handoff.frameCount > 65535)) throw new Error('Reviewed GIF frame count must be from 1 through 65535.');
  const frameCount = handoff.frameCount ?? (observed.frameCount || await strictIntegerInput('GIF frame count (FFprobe could not determine it)', 1, 1, 65535)); if (frameCount === null) return;
  if (!Number.isSafeInteger(frameCount) || frameCount < 1 || frameCount > 65535) throw new Error('GIF frame count must be from 1 through 65535.');
  const delaysMs = handoff.delaysMs === undefined ? observed.delaysMs : handoff.delaysMs;
  let timingSummary = null, timingReason = '';
  try { if (!Array.isArray(delaysMs) || delaysMs.length !== frameCount) throw new Error('A positive delay is unavailable for one or more frames.'); timingSummary = timingAnalysis(delaysMs); } catch (error) { timingReason = error.message; }
  const action = await strictIntegerInput('AIR action number', Number.isInteger(suggestedAction) ? suggestedAction : 0); if (action === null) return;
  const suppliedRefs = handoff.spriteRefs;
  if (suppliedRefs !== undefined && (!Array.isArray(suppliedRefs) || suppliedRefs.length !== frameCount || suppliedRefs.some(item => !Number.isSafeInteger(item?.group) || item.group < 0 || item.group > 65535 || !Number.isSafeInteger(item?.index) || item.index < 0 || item.index > 65535))) throw new Error('Every GIF frame needs one exact reviewed SFF group/index from 0 through 65535.');
  const exactRefs = Array.isArray(suppliedRefs), group = exactRefs ? suppliedRefs[0].group : await strictIntegerInput('SFF sprite group used by the GIF frames', Number.isSafeInteger(handoff.group) ? handoff.group : Math.max(0, action), 0, 65535); if (group === null) return;
  const startIndex = exactRefs ? suppliedRefs[0].index : await strictIntegerInput('First SFF sprite index', Number.isSafeInteger(handoff.startIndex) ? handoff.startIndex : 0, 0, 65535); if (startIndex === null) return;
  const choices = [
    { label: 'Uniform 1 tick - assign timing later', description: 'Use one tick for every source frame.', mode: 'uniform', ticks: 1 },
    { label: 'Uniform custom duration...', description: 'Use one deliberate duration for every imported AIR element.', mode: 'custom' }
  ];
  if (timingSummary) choices.push({ label: 'Use GIF delays as reference', description: 'Every source frame has a verified positive delay.', mode: 'gif' });
  const timing = await vscode.window.showQuickPick(choices, { title: timingSummary ? 'How should the new AIR action receive timing?' : 'GIF delays unavailable: choose uniform timing', placeHolder: timingReason }); if (!timing) return;
  if (!choices.some(choice => choice.mode === timing.mode)) throw new Error('GIF timing selection is no longer available. Review timing again.');
  let ticks = timing.ticks ?? 1; if (timing.mode === 'custom') { ticks = await strictIntegerInput('Ticks per AIR element', 1, 1); if (ticks === null) return; }
  let resampleTo60 = false;
  if (timing.mode === 'gif' && timingSummary.fasterFrames) {
    const policy = await vscode.window.showQuickPick([
      { label: 'Resample to 60 Hz', description: `Preserve approximate duration; ${timingSummary.fasterFrames} sub-tick frame(s) may be omitted.`, resample: true },
      { label: 'Preserve every GIF frame', description: `Keep every image at a minimum of one tick; playback may exceed ${Math.round(timingSummary.sourceMs)} ms.`, resample: false }
    ], { title: 'This GIF changes faster than AIR can represent one-to-one' }); if (!policy) return; resampleTo60 = policy.resample;
  }
  const playback = await vscode.window.showQuickPick([{ label: 'Loop AIR action', mode: 'loop' }, { label: 'Play once, then hold final frame', mode: 'hold-last' }], { title: 'Choose AIR playback explicitly', placeHolder: Number.isSafeInteger(handoff.gifLoopCount) ? `GIF loop metadata: ${handoff.gifLoopCount}. Finite GIF repeat counts are not reproduced automatically.` : 'GIF repeat metadata is unknown; AIR playback is a separate choice.' }); if (!playback) return;
  const spriteRefs = exactRefs ? suppliedRefs.map(item => ({ group: item.group, index: item.index })) : Array.from({ length: frameCount }, (_, index) => ({ group, index: startIndex + index }));
  const missing = spriteRefs.map(item => `${item.group},${item.index}`).filter(key => !session.byKey.has(key));
  if (missing.length) { const answer = await vscode.window.showWarningMessage(`${missing.length} mapped sprites are not currently present in the attached SFF.`, { modal: true, detail: `${missing.slice(0, 12).join(', ')}\nYou may continue when the SFF will be assembled afterward.` }, 'Create AIR Mapping'); if (answer !== 'Create AIR Mapping') return; }
  assertTarget();
  const document = await vscode.workspace.openTextDocument(target.airPath), baseline = actionMutationBaseline(document), existing = require('./gif_air_model').gifReplacementInfo(baseline.text, action), block = gifActionBlock({ action, group, startIndex, frameCount, spriteRefs, ticks, useGifTiming: timing.mode === 'gif', resampleTo60, delaysMs, loopMode: playback.mode, sourceName: path.basename(gifPath) });
  const updated = upsertGifAction(baseline.text, action, block, Boolean(existing), { replaceAuthoredData: true });
  // Reuse the AIR editor's native exact-diff review pattern. The preview is not
  // the authority: only the original, revalidated proposal can be applied.
  const preview = await vscode.workspace.openTextDocument({ content: updated, language: document.languageId || 'air' });
  await vscode.commands.executeCommand('vscode.diff', document.uri, preview.uri, `GIF mapping preview - ${path.basename(session.airPath)}`, { preview: true });
  const approve = existing?.authoredData ? 'Replace Authored AIR Data' : existing ? 'Replace Action' : 'Apply GIF Mapping';
  const answer = await vscode.window.showWarningMessage(`${existing ? 'Replace' : 'Create'} AIR Action ${action}?`, { modal: true, detail: `${target.airPath}\nThe full before/after diff shows every affected AIR directive. ${existing?.authoredData ? 'This explicitly removes the action\'s authored directives and extended frame fields, including collision, loop, interpolation, flip, blend, scale or angle data, along with its old frames. Cancel preserves it; choose a new action to retain it.' : 'Neighboring actions and their leading comments stay unchanged.'}\n${sffBaseline?.exists ? 'Attached SFF bytes and identity are captured and will be revalidated.' : 'No existing SFF byte proof: this is a mapping for sprites to be assembled afterward.'}\n${timing.mode === 'gif' ? 'Use reviewed GIF timing.' : 'Use explicitly chosen uniform timing.'} Playback: ${playback.mode}. GIF finite repeat counts are not reproduced. One native Undo; Save AIR controls disk output.` }, approve); if (answer !== approve) return;
  assertTarget();
  const current = await vscode.workspace.openTextDocument(target.airPath); requireActionMutationBaseline(current, baseline);
  if (preview.getText() !== updated) throw new Error('The GIF mapping preview changed. Reopen review; nothing was applied.');
  if (crypto.createHash('sha256').update(fs.readFileSync(gifPath)).digest('hex') !== gifHash) throw new Error('The GIF source changed during review. Nothing was applied.');
  assertTarget(); if (JSON.stringify(sffEvidence()) !== JSON.stringify(sffBaseline)) throw new Error('The attached SFF changed during GIF review. Nothing was applied.');
  const edit = new vscode.WorkspaceEdit(); edit.replace(current.uri, new vscode.Range(current.positionAt(0), current.positionAt(baseline.text.length)), updated);
  assertAirSelectedOwnerCurrent(session, true);
  if (!await vscode.workspace.applyEdit(edit)) throw new Error('VS Code rejected the GIF-to-AIR edit.');
  const emittedTimes = parseAir(block)[0].frames.map(frame => Number(frame.rawTime ?? frame.time)), timingNote = emittedTimes.includes(-1) ? ` ${emittedTimes.length} AIR elements; final frame holds indefinitely.` : ` ${emittedTimes.length} AIR elements, ${emittedTimes.reduce((sum, value) => sum + value, 0)} ticks${resampleTo60 ? ' after resampling' : ''}.`;
  vscode.window.showInformationMessage(`Mapped the GIF to Action ${action}.${timingNote} Review offsets, collisions and playback before saving.`);
  return { action, group, startIndex, spriteRefs, frameCount, timingMode: timing.mode, resampleTo60, loopMode: playback.mode };
}

async function importGifTimingHandoff(handoff = {}) {
  let airPath = String(handoff.airPath || '').trim();
  const activePath = vscode.window.activeTextEditor?.document?.fileName || '';
  if (!airPath && /\.air$/i.test(activePath)) airPath = activePath;
  if (!airPath) {
    const picked = await vscode.window.showOpenDialog({ title: 'Choose the AIR file that should receive the reviewed GIF timing', canSelectFiles: true, canSelectFolders: false, canSelectMany: false, filters: { 'IKEMEN/MUGEN animations': ['air'] } });
    if (!picked?.[0]) return;
    airPath = picked[0].fsPath;
  }
  const session = await openAirPreview(vscode.Uri.file(airPath), { preserveFocus: false, allowEmpty: true, action: Number.isInteger(Number(handoff.suggestedAction)) ? Number(handoff.suggestedAction) : undefined });
  if (!session) throw new Error('The AIR workspace could not be opened for GIF timing review.');
  if (handoff.expectedSffPath !== undefined && (!session.sffPath || path.resolve(session.sffPath).toLowerCase() !== path.resolve(handoff.expectedSffPath).toLowerCase())) throw new Error('The chosen AIR is not connected to the reviewed target SFF. Choose its assigned AIR or review the character DEF source links first.');
  return importGifToAir(session, handoff.suggestedAction, handoff);
}

async function handleActionMutation(session, message, assertCurrentUiBinding) {
  if (!['createAction','duplicateAction','deleteActions','createActionFromSprites','appendSpritesToAction'].includes(message.type)) return false;
  try {
    if (message.type === 'createAction') {
      const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document), ranges = actionSourceRanges(baseline.text), suggested = nextActionNumber(ranges, ranges.length ? Math.max(...ranges.map((item) => item.number).filter(Number.isSafeInteger)) + 1 : 0);
      let action, group, index, x, y, time, comment = '', flags = '', loopStart = false;
      if (message.draft && typeof message.draft === 'object') {
        action = Number(message.draft.number); group = Number(message.draft.group); index = Number(message.draft.index); x = Number(message.draft.x); y = Number(message.draft.y); time = Number(message.draft.time); comment = String(message.draft.comment || '').trim(); flags = String(message.draft.flags || '').trim(); loopStart = Boolean(message.draft.loopStart);
        createActionPatch(baseline.text, { action, group, index, x, y, time, comment, flags, loopStart });
      } else {
        action = await actionNumberInput('New AIR action number', suggested, baseline.text); if (action === null) { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return true; }
        group = await strictIntegerInput('Starter sprite group (the sprite may be added later)', action); if (group === null) { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return true; }
        index = await strictIntegerInput('Starter sprite index (the sprite may be added later)', 0); if (index === null) { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return true; }
        x = await strictIntegerInput('Starter frame X offset', 0); if (x === null) { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return true; }
        y = await strictIntegerInput('Starter frame Y offset', 0); if (y === null) { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return true; }
        time = await strictIntegerInput('Starter frame duration in ticks (-1 holds)', 1, -1); if (time === null) { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return true; }
      }
      const current = await vscode.workspace.openTextDocument(session.airPath); requireActionMutationBaseline(current, baseline);
      const patch = createActionPatch(current.getText(), { action, group, index, x, y, time, comment, flags, loopStart });
      await applyActionMutation(session, current, [patch], { actionRequestId: message.actionRequestId, action, deleted: [] }, assertCurrentUiBinding); return true;
    }
    if (message.type === 'createActionFromSprites' || message.type === 'appendSpritesToAction') {
      const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document);
      const explorer = require('./air_sprite_explorer'), action = Number(message.action), time = Number(message.time), source = message.spriteSource;
      const currentFrames = () => {
        if (!source || !session.sffPath || path.resolve(source.filename || '') !== path.resolve(session.sffPath)) throw new Error('The selected SFF owner/source changed. Reopen the Sprite Explorer.');
        return explorer.resolveSelectedSprites(readSff(session.sffPath), source.selections, source.revision);
      };
      const frames = currentFrames();
      const create = message.type === 'createActionFromSprites';
      const patch = create
        ? explorer.createActionFromSpritesPatch(baseline.text, { action, comment: message.comment, time, frames })
        : explorer.appendSpritesToActionPatch(baseline.text, { action, time, frames });
      const current = await vscode.workspace.openTextDocument(session.airPath); requireActionMutationBaseline(current, baseline);
      if (JSON.stringify(currentFrames()) !== JSON.stringify(frames)) throw new Error('The selected SFF sprites changed before Apply. Reopen the Sprite Explorer.');
      const currentPatch = create
        ? explorer.createActionFromSpritesPatch(current.getText(), { action, comment: message.comment, time, frames })
        : explorer.appendSpritesToActionPatch(current.getText(), { action, time, frames });
      await applyActionMutation(session, current, [currentPatch], { actionRequestId: message.actionRequestId, action, deleted: [] }, assertCurrentUiBinding); return true;
    }
    if (message.type === 'duplicateAction') {
      const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document), sourceAction = Number(message.sourceAction), ranges = actionSourceRanges(baseline.text), sourceMatches = ranges.filter((item) => item.number === sourceAction);
      if (sourceMatches.length !== 1) throw new Error(sourceMatches.length ? `Action ${sourceAction} is defined more than once. Resolve duplicate IDs in Source first.` : `Action ${sourceAction} could not be located.`);
      const suggested = nextActionNumber(ranges, sourceAction + 1);
      const destination = await actionNumberInput(`Duplicate Action ${sourceAction} as`, suggested, baseline.text); if (destination === null) { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return true; }
      const answer = await vscode.window.showWarningMessage(`Duplicate AIR Action ${sourceAction} as ${destination}?`, { modal: true, detail: 'The action body is copied byte-for-byte and only the copied header number changes. A trailing standalone comment block immediately before the next action is left with that next section. References, runtime plans, and sidecar metadata are not copied or rewritten. VS Code Undo is available.' }, 'Duplicate Action');
      if (answer !== 'Duplicate Action') { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return true; }
      const current = await vscode.workspace.openTextDocument(session.airPath); requireActionMutationBaseline(current, baseline);
      const patch = duplicateActionPatch(current.getText(), sourceAction, destination);
      await applyActionMutation(session, current, [patch], { actionRequestId: message.actionRequestId, action: destination, deleted: [] }, assertCurrentUiBinding); return true;
    }
    if (message.type === 'deleteActions') {
      const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document);
      if (message.sourceFingerprint !== airBatchScope.sourceFingerprint(baseline.text)) throw new Error('The AIR source fingerprint is missing or changed. Review the current animation list.');
      let numbers;
      if (message.chooseScope) {
        const scope = await chooseAirBatchScope(session, baseline.text, message, 'Delete which AIR animations?');
        if (!scope) { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return true; }
        numbers = [...scope.numbers];
      } else numbers = [...new Set((message.actions || []).map(Number).filter(Number.isInteger))].sort((a, b) => a - b);
      if (!numbers.length) throw new Error('Select at least one AIR animation to delete.');
      const blockers = actionDeletionBlockers(session, numbers);
      if (blockers.length) throw new Error(`Deletion is blocked to avoid orphaning action-owned metadata:\n${blockers.join('\n')}\nRemove or reassign those plans first.`);
      const ranges = actionSourceRanges(baseline.text); deleteActionPatches(baseline.text, numbers);
      const firstDeleted = Math.min(...numbers.map((number) => ranges.findIndex((item) => item.number === number)).filter((index) => index >= 0)), survivors = ranges.filter((item) => !numbers.includes(item.number));
      const next = survivors.find((item) => ranges.indexOf(item) > firstDeleted) || survivors.at(-1) || null;
      const visible = Array.isArray(message.visibleActions) ? new Set(message.visibleActions) : null;
      const hiddenCount = visible ? numbers.filter(number=>!visible.has(number)).length : 0;
      const hiddenDetail = hiddenCount ? `\n${hiddenCount} of these are hidden by the current filters.` : '';
      const answer = await vscode.window.showWarningMessage(`Delete ${numbers.length} AIR animation${numbers.length === 1 ? '' : 's'}?`, { modal: true, detail: `Actions: ${numbers.join(', ')}${hiddenDetail}\nOnly the exact selected action ranges are removed. Trailing standalone section comments remain. References and runtime plans are not rewritten. The current open AIR, including reviewed unsaved text, is the baseline. VS Code Undo is available; your Auto Save setting still applies.` }, 'Delete Animations');
      if (answer !== 'Delete Animations') { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return true; }
      const current = await vscode.workspace.openTextDocument(session.airPath); requireActionMutationBaseline(current, baseline);
      const patches = deleteActionPatches(current.getText(), numbers);
      await applyActionMutation(session, current, patches, { actionRequestId: message.actionRequestId, action: next ? next.number : null, deleted: numbers }, assertCurrentUiBinding); return true;
    }
  } finally { }
  return true;
}

function reviewedFramePropertySequence(text, requests) {
  let output = String(text || ''); const plans = [];
  for (const request of requests) { const plan = airFramePropertyBatch.review(output, request); output = airFramePropertyBatch.applyReviewed(output, plan); plans.push(plan); }
  return { output, plans };
}

async function applyCollisionConversion(session, message) {
  const document = await vscode.workspace.openTextDocument(session.airPath), baselineText = document.getText(), baselineVersion = document.version, runtimeOptions = collisionRuntimeOptions(session.airPath), options = { text: baselineText, action: Number(message.action), elementIndex: Number(message.elementIndex), groupKey: message.groupKey, slots: Array.isArray(message.slots) ? message.slots : [], target: runtimeOptions.target || null, allocationDecision: runtimeOptions.allocationDecision || null, capabilityFingerprint: runtimeOptions.capabilityFingerprint, savedRuntimePlans: readRuntimePlan(session.airPath).entries, recoveryRuntimePlans: collisionRuntimeDraftEntries(session.airPath) };
  const plan = message.conversion === 'ownership' ? buildOwnershipConversion(options) : buildGroupConversion(options), before = plan.patch.before || '(insertion)', replacement = plan.patch.replacement || '(removal)', clipped = value => value.length > 1600 ? value.slice(0, 1600) + '\n…' : value;
  const answer = await vscode.window.showWarningMessage(plan.kind === 'group' ? `Convert ${plan.count} selected collision box${plan.count === 1 ? '' : 'es'} from ${plan.sourceGroup === 'clsn1' ? 'Clsn1' : 'Clsn2'} to ${plan.targetGroup === 'clsn1' ? 'Clsn1' : 'Clsn2'}?` : `Convert ${plan.groupKey === 'clsn1' ? 'Clsn1' : 'Clsn2'} ownership ${plan.direction === 'local-to-default' ? 'from local to Default' : 'from Default to local'}?`, { modal: true, detail: `${plan.impact}\n\nBefore:\n${clipped(before)}\n\nReplacement:\n${clipped(replacement)}\n\nThe open AIR document is revalidated after confirmation. This is one undoable editor change and is not saved to disk automatically.` }, 'Apply Conversion');
  if (answer !== 'Apply Conversion') return { applied: false, message: 'Collision conversion cancelled.' };
  const current = await vscode.workspace.openTextDocument(session.airPath), currentText = current.getText();
  if (current.version !== baselineVersion || crypto.createHash('sha256').update(currentText, 'utf8').digest('hex').toUpperCase() !== plan.sourceFingerprint || currentText.slice(plan.patch.start, plan.patch.end) !== plan.patch.before) throw new Error('The AIR source changed while the collision conversion was being reviewed. Nothing was applied.');
  const edit = new vscode.WorkspaceEdit(); edit.replace(current.uri, new vscode.Range(current.positionAt(plan.patch.start), current.positionAt(plan.patch.end)), plan.patch.replacement);
  assertAirSelectedOwnerCurrent(session, true);
  if (!await vscode.workspace.applyEdit(edit)) throw new Error('VS Code rejected the reviewed collision conversion.');
  return { applied: true, message: plan.impact + ' Use Save AIR when you are ready to write the document to disk.' };
}

function collisionCopyContext(session, text, action, elementIndex, evidence = null) {
  const runtimeOptions = evidence || collisionRuntimeOptions(session.airPath) || {}, capabilityFingerprint = String(runtimeOptions.capabilityFingerprint || '').toUpperCase();
  return { text, action, actionOccurrence: 0, elementIndex, target: runtimeOptions.target || null, allocationDecision: runtimeOptions.allocationDecision || null, capabilityFingerprint, savedRuntimePlans: evidence ? [] : readRuntimePlan(session.airPath).entries, recoveryRuntimePlans: evidence ? [] : collisionRuntimeDraftEntries(session.airPath) };
}

function effectiveCollisionSlots(session, text, action, elementIndex, groupKey, evidence = null) {
  const context = collisionCopyContext(session, text, action, elementIndex, evidence), inspection = createAirCollisionInspection(context), group = inspection.groups?.[groupKey], profile = inspection.target?.allocation?.id;
  const candidate = (group?.projection?.candidates || []).find(item => item.authoritative === true && item.profile === profile && item.status === 'parsed');
  if (inspection.available && inspection.target?.allocation?.authoritative && group?.ownership === 'none') return [];
  if (!inspection.available || !candidate) throw new Error(group?.projection?.reason || inspection.reason || `The exact ${groupKey} boxes are unavailable.`);
  return candidate.slots.filter(item => item.filled).map(item => ({ slot: Number(item.slot), rect: item.normalizedRect.map(Number) }));
}

function applyCollisionCopyStep(session, text, action, elementIndex, groupKey, slot, operation, evidence = null, impactLog = null) {
  const context = collisionCopyContext(session, text, action, elementIndex, evidence), inspection = createAirCollisionInspection(context), impact = createAirCollisionEditImpact({ ...context, inspection, groupKey, slot, intent: operation });
  if (impact.status === 'unavailable') throw new Error(impact.reason || `The exact ${groupKey}[${slot}] edit is unavailable.`);
  if (Array.isArray(impactLog)) impactLog.push({ kind: impact.ownership?.kind || impact.status, affectedCount: Number(impact.ownership?.affected?.count || 0), ownerCount: Number(impact.ownership?.affected?.ownerCount || 0), inheritorCount: Number(impact.ownership?.affected?.inheritorCount || 0), materializationRequired: impact.materializationRequired === true, materializesCount: Number(impact.materializesCount || 0) });
  const plan = createAirCollisionEditPlan({ ...context, inspection, impact, groupKey, slot, operation });
  if (plan.status !== 'ready' || !plan.patch || text.slice(plan.patch.start, plan.patch.end) !== plan.patch.before) throw new Error(plan.reason || `The exact ${groupKey}[${slot}] copy plan is unavailable.`);
  return text.slice(0, plan.patch.start) + plan.patch.replacement + text.slice(plan.patch.end);
}

function previousCollisionCopyPlan(session, text, action, elementIndex, evidence = null) {
  if (!Number.isSafeInteger(action) || !Number.isSafeInteger(elementIndex) || elementIndex < 1) throw new Error('A previous AIR frame is required.');
  let working = text; const copied = { clsn1: 0, clsn2: 0 };
  for (const groupKey of ['clsn1', 'clsn2']) {
    const desired = effectiveCollisionSlots(session, text, action, elementIndex - 1, groupKey, evidence), wanted = new Map(desired.map(item => [item.slot, item.rect]));
    let existing = effectiveCollisionSlots(session, working, action, elementIndex, groupKey, evidence);
    for (const record of existing.filter(item => !wanted.has(item.slot)).sort((a, b) => b.slot - a.slot)) working = applyCollisionCopyStep(session, working, action, elementIndex, groupKey, record.slot, { kind: 'delete' }, evidence);
    for (const desiredRecord of desired.sort((a, b) => a.slot - b.slot)) {
      existing = effectiveCollisionSlots(session, working, action, elementIndex, groupKey, evidence); const current = existing.find(item => item.slot === desiredRecord.slot);
      if (current && current.rect.every((value, index) => value === desiredRecord.rect[index])) continue;
      working = applyCollisionCopyStep(session, working, action, elementIndex, groupKey, desiredRecord.slot, { kind: current ? 'edit' : 'add', rect: desiredRecord.rect }, evidence); copied[groupKey] += 1;
    }
  }
  let start = 0; while (start < text.length && start < working.length && text[start] === working[start]) start += 1;
  let end = text.length, replacementEnd = working.length; while (end > start && replacementEnd > start && text[end - 1] === working[replacementEnd - 1]) { end -= 1; replacementEnd -= 1; }
  return { sourceFingerprint: airBatchScope.sourceFingerprint(text), resultingFingerprint: airBatchScope.sourceFingerprint(working), patch: { start, end, before: text.slice(start, end), replacement: working.slice(start, replacementEnd) }, copied };
}

const MAX_COLLISION_CLIPBOARD_BOXES = 256;

function collisionNudgeMutationPlan(session, text, request, evidence = null) {
  const action=Number(request?.action),elementIndex=Number(request?.elementIndex),groupKey=request?.groupKey,dx=Number(request?.dx),dy=Number(request?.dy),slots=Array.isArray(request?.slots)?request.slots.map(Number):[],beforeBoxes=request?.beforeBoxes,afterBoxes=request?.afterBoxes;
  if(!Number.isSafeInteger(action)||!Number.isSafeInteger(elementIndex)||elementIndex<0)throw new Error('Select an exact AIR frame before nudging collision boxes.');
  if(!['clsn1','clsn2'].includes(groupKey))throw new Error('Only selected Clsn1 or Clsn2 boxes can be nudged in AIR source.');
  if(!Number.isSafeInteger(dx)||!Number.isSafeInteger(dy)||(dx===0&&dy===0)||Math.abs(dx)>1000000||Math.abs(dy)>1000000)throw new Error('The collision-box nudge delta is invalid.');
  if(!slots.length||slots.length>MAX_COLLISION_CLIPBOARD_BOXES||new Set(slots).size!==slots.length||slots.some(slot=>!Number.isSafeInteger(slot)||slot<0||slot>255))throw new Error(`Select between 1 and ${MAX_COLLISION_CLIPBOARD_BOXES} distinct collision boxes.`);
  const boxes=(value,label)=>{if(!Array.isArray(value)||value.length!==slots.length)throw new Error(`${label} collision coordinates do not match the selected boxes.`);return value.map(rect=>{if(!Array.isArray(rect)||rect.length!==4)throw new Error(`Each ${label.toLowerCase()} collision box must contain four coordinates.`);const result=rect.map(Number);if(result.some(item=>!Number.isSafeInteger(item)||Math.abs(item)>1000000))throw new Error(`${label} collision coordinates must be whole numbers between -1,000,000 and 1,000,000.`);return result;});},before=boxes(beforeBoxes,'Original'),after=boxes(afterBoxes,'Nudged');
  for(let index=0;index<slots.length;index++)for(let coordinate=0;coordinate<4;coordinate++){const expected=before[index][coordinate]+(coordinate%2===0?dx:dy);if(after[index][coordinate]!==expected)throw new Error('The nudged collision coordinates do not preserve the selected boxes’ relative geometry.');}
  const existing=new Map(effectiveCollisionSlots(session,text,action,elementIndex,groupKey,evidence).map(item=>[item.slot,item.rect]));
  for(let index=0;index<slots.length;index++){const current=existing.get(slots[index]);if(!current||!current.every((value,coordinate)=>value===before[index][coordinate]))throw new Error(`The exact ${groupKey}[${slots[index]}] source box changed before the nudge could be reviewed.`);}
  let working=text;const impactLog=[];for(const slot of slots.map((slot,index)=>({slot,index})).sort((a,b)=>a.slot-b.slot))working=applyCollisionCopyStep(session,working,action,elementIndex,groupKey,slot.slot,{kind:'edit',rect:after[slot.index]},evidence,impactLog);
  let start=0;while(start<text.length&&start<working.length&&text[start]===working[start])start++;let end=text.length,replacementEnd=working.length;while(end>start&&replacementEnd>start&&text[end-1]===working[replacementEnd-1]){end--;replacementEnd--;}
  const sharedDefault=impactLog.filter(item=>item.kind==='default-owner').reduce((summary,item)=>({affectedCount:Math.max(summary.affectedCount,item.affectedCount),ownerCount:Math.max(summary.ownerCount,item.ownerCount),inheritorCount:Math.max(summary.inheritorCount,item.inheritorCount)}),{affectedCount:0,ownerCount:0,inheritorCount:0}),inheritedSteps=impactLog.filter(item=>item.kind==='inherited-default'&&item.materializationRequired),materializedDefault=inheritedSteps.reduce((maximum,item)=>Math.max(maximum,item.materializesCount),0);
  return{action,elementIndex,groupKey,dx,dy,slots,beforeBoxes:before,afterBoxes:after,ownershipImpact:{editsSharedDefault:sharedDefault.affectedCount>0,sharedDefault,materializesInheritedDefault:inheritedSteps.length>0,materializesCount:materializedDefault},sourceFingerprint:airBatchScope.sourceFingerprint(text),resultingFingerprint:airBatchScope.sourceFingerprint(working),patch:{start,end,before:text.slice(start,end),replacement:working.slice(start,replacementEnd)}};
}

function collisionClipboardMutationPlan(session, text, request, evidence = null) {
  const mode = request?.mode, action = Number(request?.action), elementIndex = Number(request?.elementIndex), groupKey = request?.groupKey;
  if (!['paste', 'cut'].includes(mode)) throw new Error('The collision-box clipboard operation must be paste or cut.');
  if (!Number.isSafeInteger(action) || !Number.isSafeInteger(elementIndex) || elementIndex < 0) throw new Error('Select an exact AIR frame before using the collision-box clipboard.');
  if (!['clsn1', 'clsn2'].includes(groupKey)) throw new Error('Only selected Clsn1 or Clsn2 boxes can use the collision-box clipboard.');
  const rawBoxes = request?.boxes;
  if (!Array.isArray(rawBoxes) || rawBoxes.length < 1 || rawBoxes.length > MAX_COLLISION_CLIPBOARD_BOXES) throw new Error(`Select between 1 and ${MAX_COLLISION_CLIPBOARD_BOXES} collision boxes.`);
  const boxes = rawBoxes.map((rect) => {
    if (!Array.isArray(rect) || rect.length !== 4) throw new Error('Each copied collision box must contain exactly four coordinates.');
    const values = rect.map(Number);
    if (values.some(value => !Number.isSafeInteger(value) || Math.abs(value) > 1000000)) throw new Error('Collision-box clipboard coordinates must be whole numbers between -1,000,000 and 1,000,000.');
    return values;
  });
  let working = text; const affectedSlots = [], impactLog = [];
  if (mode === 'cut') {
    const slots = Array.isArray(request?.slots) ? [...new Set(request.slots.map(Number))] : [];
    if (slots.length !== boxes.length || slots.some(slot => !Number.isSafeInteger(slot) || slot < 0 || slot > 255)) throw new Error('The selected collision-box indices changed before the cut could be prepared.');
    const existing = new Map(effectiveCollisionSlots(session, working, action, elementIndex, groupKey, evidence).map(item => [item.slot, item.rect]));
    for (let index = 0; index < slots.length; index += 1) {
      const current = existing.get(slots[index]);
      if (!current || !current.every((value, coordinate) => value === boxes[index][coordinate])) throw new Error(`The exact ${groupKey}[${slots[index]}] source box changed before the cut could be prepared.`);
    }
    for (const slot of [...slots].sort((a, b) => b - a)) {
      working = applyCollisionCopyStep(session, working, action, elementIndex, groupKey, slot, { kind: 'delete' }, evidence, impactLog);
      affectedSlots.push(slot);
    }
  } else {
    for (const rect of boxes) {
      const existing = effectiveCollisionSlots(session, working, action, elementIndex, groupKey, evidence), slot = existing.reduce((maximum, item) => Math.max(maximum, item.slot), -1) + 1;
      if (slot > 255) throw new Error(`The ${groupKey} block cannot accept another box because index 255 is already in use.`);
      working = applyCollisionCopyStep(session, working, action, elementIndex, groupKey, slot, { kind: 'add', rect }, evidence, impactLog);
      affectedSlots.push(slot);
    }
  }
  let start = 0; while (start < text.length && start < working.length && text[start] === working[start]) start += 1;
  let end = text.length, replacementEnd = working.length; while (end > start && replacementEnd > start && text[end - 1] === working[replacementEnd - 1]) { end -= 1; replacementEnd -= 1; }
  const sharedDefault = impactLog.filter(item => item.kind === 'default-owner').reduce((summary, item) => ({ affectedCount: Math.max(summary.affectedCount, item.affectedCount), ownerCount: Math.max(summary.ownerCount, item.ownerCount), inheritorCount: Math.max(summary.inheritorCount, item.inheritorCount) }), { affectedCount: 0, ownerCount: 0, inheritorCount: 0 }), inheritedSteps = impactLog.filter(item => item.kind === 'inherited-default' && item.materializationRequired), materializedDefault = inheritedSteps.reduce((summary, item) => ({ materializesCount: Math.max(summary.materializesCount, item.materializesCount) }), { materializesCount: 0 });
  return { mode, action, elementIndex, groupKey, boxes, affectedSlots, ownershipImpact: { editsSharedDefault: sharedDefault.affectedCount > 0, sharedDefault, materializesInheritedDefault: inheritedSteps.length > 0, materializedDefault }, sourceFingerprint: airBatchScope.sourceFingerprint(text), resultingFingerprint: airBatchScope.sourceFingerprint(working), patch: { start, end, before: text.slice(start, end), replacement: working.slice(start, replacementEnd) } };
}

async function mutateCollisionClipboard(session, message) {
  const document = await vscode.workspace.openTextDocument(session.airPath), baselineText = document.getText(), baselineVersion = document.version, plan = collisionClipboardMutationPlan(session, baselineText, message);
  if (plan.sourceFingerprint === plan.resultingFingerprint) return { applied: false, mode: plan.mode, message: 'The collision-box clipboard operation would not change the AIR source.' };
  const verb = plan.mode === 'cut' ? 'Cut' : 'Paste', group = plan.groupKey === 'clsn1' ? 'Clsn1' : 'Clsn2', coordinatePreview = plan.boxes.slice(0, 8).map(rect => rect.join(', ')).join('\n'), omitted = Math.max(0, plan.boxes.length - 8), choice = `${verb} ${plan.boxes.length} ${group} Box${plan.boxes.length === 1 ? '' : 'es'}`, ownershipDetail = plan.ownershipImpact.editsSharedDefault ? `WARNING: This edits a shared ${group}Default declaration used by ${plan.ownershipImpact.sharedDefault.affectedCount} frame(s): ${plan.ownershipImpact.sharedDefault.ownerCount} owner and ${plan.ownershipImpact.sharedDefault.inheritorCount} inheritor(s). All of those frames are affected.` : plan.ownershipImpact.materializesInheritedDefault ? `This frame inherits ${group}Default. The operation first materializes its ${plan.ownershipImpact.materializedDefault.materializesCount} effective box(es) into a frame-local ${group} block; the shared Default remains unchanged.` : `This operation changes only the selected frame's local ${group} block.`;
  const answer = await vscode.window.showWarningMessage(`${verb} ${plan.boxes.length} selected ${group} box${plan.boxes.length === 1 ? '' : 'es'} ${plan.mode === 'paste' ? 'into' : 'from'} Action ${plan.action}, frame ${plan.elementIndex + 1}?`, { modal: true, detail: `${ownershipDetail}\n\n${coordinatePreview}${omitted ? `\n…and ${omitted} more` : ''}\n\nThis is one undoable AIR editor change and is not saved to disk automatically.` }, choice);
  if (answer !== choice) return { applied: false, mode: plan.mode, message: `${verb} cancelled. The copied boxes remain available.` };
  const current = await vscode.workspace.openTextDocument(session.airPath), currentText = current.getText();
  if (current.version !== baselineVersion || airBatchScope.sourceFingerprint(currentText) !== plan.sourceFingerprint || currentText.slice(plan.patch.start, plan.patch.end) !== plan.patch.before) throw new Error(`The AIR source changed while the collision-box ${plan.mode} was being reviewed. Nothing was applied.`);
  const expectedText = currentText.slice(0, plan.patch.start) + plan.patch.replacement + currentText.slice(plan.patch.end), expectedVersion = current.version + 1, edit = new vscode.WorkspaceEdit();
  edit.replace(current.uri, new vscode.Range(current.positionAt(plan.patch.start), current.positionAt(plan.patch.end)), plan.patch.replacement);
  assertAirSelectedOwnerCurrent(session, true);
  if (!await vscode.workspace.applyEdit(edit)) throw new Error(`VS Code rejected the collision-box ${plan.mode}.`);
  const verified = await vscode.workspace.openTextDocument(session.airPath);
  if (verified !== current || verified.version !== expectedVersion || verified.getText() !== expectedText) throw new Error(`The collision-box ${plan.mode} was submitted, but the resulting AIR buffer could not be verified. Review the open AIR and use Undo if needed.`);
  return { applied: true, mode: plan.mode, message: `${verb} ${plan.boxes.length} ${group} box${plan.boxes.length === 1 ? '' : 'es'}. Use Save AIR when ready.` };
}

async function mutateCollisionNudge(session,message,services={}){
  const workspace=services.workspace||vscode.workspace,window=services.window||vscode.window,WorkspaceEdit=services.WorkspaceEdit||vscode.WorkspaceEdit,Range=services.Range||vscode.Range,planBuilder=services.collisionNudgeMutationPlan||collisionNudgeMutationPlan;
  const document=await workspace.openTextDocument(session.airPath),baselineText=document.getText(),baselineVersion=document.version,plan=planBuilder(session,baselineText,message);
  if(plan.sourceFingerprint===plan.resultingFingerprint)return{applied:false,message:'The selected collision boxes are already at those coordinates.'};
  const group=plan.groupKey==='clsn1'?'Clsn1':'Clsn2',choice=`Move ${plan.slots.length} ${group} Box${plan.slots.length===1?'':'es'}`,ownership=plan.ownershipImpact.editsSharedDefault?`WARNING: This edits a shared ${group}Default declaration used by ${plan.ownershipImpact.sharedDefault.affectedCount} frame(s).` : plan.ownershipImpact.materializesInheritedDefault?`This frame inherits ${group}Default. The nudge materializes ${plan.ownershipImpact.materializesCount} effective box(es) locally; the shared Default stays unchanged.`:`This changes only the selected frame's local ${group} block.`,answer=await window.showWarningMessage(`Move ${plan.slots.length} selected ${group} box${plan.slots.length===1?'':'es'} by ${plan.dx}, ${plan.dy}?`,{modal:true,detail:`${ownership}\n\nAll selected boxes retain their relative geometry. This is one undoable AIR editor change and is not saved to disk automatically.`},choice);
  if(answer!==choice)return{applied:false,cancelled:true,message:'Collision-box nudge cancelled.'};
  const current=await workspace.openTextDocument(session.airPath),currentText=current.getText();if(current.version!==baselineVersion||airBatchScope.sourceFingerprint(currentText)!==plan.sourceFingerprint||currentText.slice(plan.patch.start,plan.patch.end)!==plan.patch.before)throw new Error('The AIR source changed while the collision-box nudge was being reviewed. Nothing was applied.');
  const expectedText=currentText.slice(0,plan.patch.start)+plan.patch.replacement+currentText.slice(plan.patch.end),expectedVersion=current.version+1,edit=new WorkspaceEdit();edit.replace(current.uri,new Range(current.positionAt(plan.patch.start),current.positionAt(plan.patch.end)),plan.patch.replacement);assertAirSelectedOwnerCurrent(session,true,workspace);if(!await workspace.applyEdit(edit))throw new Error('VS Code rejected the reviewed collision-box nudge.');const verified=await workspace.openTextDocument(session.airPath);if(verified!==current||verified.version!==expectedVersion||verified.getText()!==expectedText)throw new Error('The collision-box nudge was submitted, but the resulting AIR buffer could not be verified. Review the open AIR and use Undo if needed.');return{applied:true,message:`Moved ${plan.slots.length} ${group} box${plan.slots.length===1?'':'es'} by ${plan.dx}, ${plan.dy}. VS Code Undo is available.`};
}

async function copyPreviousFrameCollisions(session, message) {
  const document = await vscode.workspace.openTextDocument(session.airPath), baselineText = document.getText(), baselineVersion = document.version, plan = previousCollisionCopyPlan(session, baselineText, Number(message.action), Number(message.elementIndex));
  if (plan.sourceFingerprint === plan.resultingFingerprint) return { applied: false, message: 'The current frame already has the same Clsn1 and Clsn2 boxes as the previous frame.' };
  const choice = 'Copy Previous Boxes', answer = await vscode.window.showWarningMessage(`Copy contact boxes from frame ${Number(message.elementIndex)} into frame ${Number(message.elementIndex) + 1}?`, { modal: true, detail: 'This replaces the current frame’s Clsn1 and Clsn2 geometry with the previous frame’s geometry. It is one undoable AIR editor change and is not explicitly saved to disk.' }, choice);
  if (answer !== choice) return { applied: false, message: 'Previous-frame contact-box copy cancelled.' };
  const current = await vscode.workspace.openTextDocument(session.airPath), currentText = current.getText();
  if (current.version !== baselineVersion || airBatchScope.sourceFingerprint(currentText) !== plan.sourceFingerprint || currentText.slice(plan.patch.start, plan.patch.end) !== plan.patch.before) throw new Error('The AIR source changed while the previous-frame boxes were being reviewed. Nothing was applied.');
  const expectedText = currentText.slice(0, plan.patch.start) + plan.patch.replacement + currentText.slice(plan.patch.end), expectedVersion = current.version + 1;
  const edit = new vscode.WorkspaceEdit(); edit.replace(current.uri, new vscode.Range(current.positionAt(plan.patch.start), current.positionAt(plan.patch.end)), plan.patch.replacement);
  assertAirSelectedOwnerCurrent(session, true);
  if (!await vscode.workspace.applyEdit(edit)) throw new Error('VS Code rejected the previous-frame contact-box copy.');
  const verified = await vscode.workspace.openTextDocument(session.airPath);
  if (verified !== current || verified.version !== expectedVersion || verified.getText() !== expectedText) throw new Error('The previous-frame contact-box copy was submitted, but the exact resulting AIR buffer could not be verified. Review the open AIR and use Undo if needed.');
  return { applied: true, message: 'Copied Clsn1 and Clsn2 boxes from the previous frame. Use Save AIR when ready.' };
}

const PINNED_SOURCE_READ_ONLY_MESSAGES=new Set(['bulkExportActions','airTransferCommand','actionSelected','openReferences','openCollisionBrowser','openAlignmentLayers','openExactActionUse','prepareCollisionEdit','reviewCollisionEdit','revokeCollisionEditReview','configureExperience','setPreviewPalette','clearGroupPreviewPalette','exportActionSequence','exportPreview','prepareAnimatedAirExport','animatedAirExportFrames','applyAnimatedAirExport','cancelAnimatedAirExport','shaderPreview','palFxPreview','frame','tickOnionFrame','previewLayerFrame','savePreviewLayers','thumbnails','actionThumbnails','copyText','copyPushController','copyRuntime','copyCollisionBridge','revealSource','reveal','openSff','openConnectedAir','viewerToolbarReady','viewerToolbarActivityReady','viewerToolbarActivitySave','viewerLayoutReady','viewerLayoutSave','viewerLayoutReset','viewerHistoryRestored','viewerSelectionChanged','viewerUsedBy','viewerHistory','viewerBackToSource','ikemenViewer','ikemenRelatedWork','ikemenCloseState','ikemenPresetState','playerNavigate','ikemenMaps','ikemenLaunch']);
function pinnedSourceMessageAllowed(message){const type=String(message?.type||'');if(PINNED_SOURCE_READ_ONLY_MESSAGES.has(type)||['savePushFramePreference','choosePushOwner','openPushBoxesBrowser'].includes(type))return true;if(type==='command')return message?.command==='air.openActionLog';if(type==='ikemaker.universal-toolbar.invoke')return !['save','save-as','auto-save'].includes(String(message?.slotId||''));return false;}

function airHistoryTextPosition(text, position) {
  const { line, character } = position || {};
  if (!Number.isSafeInteger(line) || line < 0 || !Number.isSafeInteger(character) || character < 0) return;
  const endings = /\r\n|\r|\n/g;
  for (let row = 0; row < line; row++) {
    if (!endings.exec(text)) return;
  }
  const start = endings.lastIndex;
  const eol = endings.exec(text);
  if (character > (eol?.index ?? text.length) - start) return;
  return { start, end: eol ? endings.lastIndex : text.length, offset: start + character };
}

function exactAirHistorySplice(previousText, text, contentChanges) {
  if (!Array.isArray(contentChanges) || contentChanges.length !== 1 || Buffer.byteLength(text, 'utf8') > MAX_EXACT_AIR_BYTES) return;
  const change = contentChanges[0];
  if (!change || typeof change.text !== 'string') return;
  const from = airHistoryTextPosition(previousText, change.range?.start)?.offset;
  const to = airHistoryTextPosition(previousText, change.range?.end)?.offset;
  if (from === undefined || to === undefined || from > to || from !== change.rangeOffset || to - from !== change.rangeLength ||
      previousText.slice(0, from) + change.text + previousText.slice(to) !== text) return;
  return { from, to, insertedLength: change.text.length };
}

function mappedAirRedoCaret(document, snapshot, text, contentChanges) {
  const splice = exactAirHistorySplice(snapshot.text, text, contentChanges);
  if (!splice) return;
  const { from, to, insertedLength } = splice;
  const { start, end, offset } = snapshot.caret;
  if ((from === to && from === offset) || (to > start && from < end)) return;
  // A replacement ending at the untouched line moves the line after its inserted text.
  const mappedOffset = to <= start ? offset + insertedLength - (to - from) : offset;
  const mapped = document.positionAt(mappedOffset);
  const line = airHistoryTextPosition(text, mapped);
  if (line?.offset === mappedOffset && mapped.character === snapshot.character &&
      text.slice(line.start, line.end) === snapshot.text.slice(start, end)) return mapped;
}

function beginAirHistoryCaretGuard(session, document, editor, previousEditor, caret, generation, window, activeBefore, redo) {
  const pending = airHistoryCaretGuards.get(session);
  if (pending) {
    pending.invalid = true;
    pending.executions++;
    return pending;
  }
  const guard = { executions: 1, invalid: true };
  airHistoryCaretGuards.set(session, guard);
  const selection = session.airTickSelection;
  const renderer = selection && airViewerRenderer.currentIdentity(session, selection.origin);
  const context = session.sourceReturnContext;
  const visibleHistory = session.panel?.visible === true && previousEditor === editor && activeBefore === editor;
  if (!visibleHistory && (redo || session.panel?.visible !== false || !previousEditor || previousEditor === editor ||
      previousEditor.viewColumn === editor.viewColumn)) return guard;
  const caretLine = caret?.line;
  if (editor.document !== document || window.activeTextEditor !== editor ||
      !Number.isSafeInteger(caretLine) || !Number.isSafeInteger(document.version) || !Number.isSafeInteger(selection?.tick) ||
      previousEditor.selection?.active?.line !== caretLine ||
      !renderer || !context || !session.activeOwner?.defHash || selection.fingerprint !== session.lastClientModel?.sourceFingerprint) return guard;
  if (redo) {
    if (editor.selection?.active?.character !== caret.character) return guard;
    const text = document.getText();
    if (Buffer.byteLength(text, 'utf8') > MAX_EXACT_AIR_BYTES || airBatchScope.sourceFingerprint(text) !== selection.fingerprint) return guard;
    const position = airHistoryTextPosition(text, caret);
    if (!position) return guard;
    guard.redoSnapshot = { text, caret: position, character: caret.character };
  }
  Object.assign(guard, { document, editor, previousEditor, caretLine, generation, context, renderer, invalid: false,
    panel: session.panel, airPath: session.airPath, owner: session.activeOwner, visibleHistory, direction: redo ? 'redo' : 'undo',
    previousVersion: document.version, previousFingerprint: selection.fingerprint });
  return guard;
}

function airHistoryCaretBindingCurrent(session, guard, sourceFingerprint) {
  return !session.disposed && !session.unavailable && session.panel === guard.panel && session.panel.visible === guard.visibleHistory &&
    session.bindingGeneration === guard.generation && session.airPath === guard.airPath &&
    session.sourceReturnContext === guard.context && session.activeOwner === guard.owner &&
    session.lastClientModel?.sourceFingerprint === sourceFingerprint &&
    airViewerRenderer.currentIdentity(session, guard.renderer) === guard.renderer;
}

function matchAirHistoryCaretChange(session, document, history, sourceFingerprint, text, contentChanges) {
  const guard = airHistoryCaretGuards.get(session);
  if (!guard || guard.invalid) return;
  if (guard.visibleHistory) {
    if (guard.visibleProof || session.airHistoryReady ||
        document !== guard.document || !Number.isSafeInteger(document.version) || document.version <= guard.previousVersion ||
        history?.direction !== guard.direction || history.visible !== true || history.previousFingerprint !== guard.previousFingerprint ||
        !airHistoryCaretBindingCurrent(session, guard, sourceFingerprint)) {
      guard.invalid = true;
    } else {
      const mapped = guard.redoSnapshot && mappedAirRedoCaret(document, guard.redoSnapshot, text, contentChanges);
      if (guard.redoSnapshot && !mapped) guard.invalid = true;
      else guard.visibleProof = { version: document.version, sourceFingerprint, used: false, mapped };
    }
    return;
  }
  const ready = session.airHistoryReady;
  if (guard.ready || document !== guard.document || !Number.isSafeInteger(document.version) || document.version <= guard.previousVersion ||
      history?.direction !== 'undo' || history.visible !== false || history.previousFingerprint !== guard.previousFingerprint ||
      ready?.context !== guard.context || ready.renderer !== guard.renderer || ready.generation !== guard.generation ||
      ready.sourceFingerprint !== sourceFingerprint) {
    guard.invalid = true;
    return;
  }
  guard.ready = ready;
  guard.version = document.version;
}

function isAirHistoryCaretRemap(session, event) {
  const guard = airHistoryCaretGuards.get(session);
  const proof = guard?.visibleHistory ? guard.visibleProof : guard?.ready;
  if (!proof || guard.invalid ||
      (guard.visibleHistory ? proof.used || session.airHistoryReady : session.airHistoryReady !== guard.ready) ||
      event.kind !== undefined || event.textEditor !== guard.previousEditor ||
      event.textEditor.document !== guard.document || guard.document.isClosed ||
      guard.document.version !== (guard.visibleHistory ? proof.version : guard.version) ||
      event.selections[0].active.line !== (proof.mapped?.line ?? guard.caretLine) ||
      (proof.mapped && event.selections[0].active.character !== proof.mapped.character) ||
      vscode.window.activeTextEditor !== guard.editor ||
      !airHistoryCaretBindingCurrent(session, guard, proof.sourceFingerprint)) return false;
  try { assertAirSelectedOwnerCurrent(session, true); }
  catch { return false; }
  // The visible branch suppresses at most one indistinguishable same-editor notification.
  if (guard.visibleHistory) proof.used = true;
  return true;
}

function expireExternalAirHistoryCaret(session) {
  if (externalAirHistoryCaret?.session === session) externalAirHistoryCaret = undefined;
}

function forgetAirHistorySource(session) {
  airHistorySourceSnapshots.delete(session);
  expireExternalAirHistoryCaret(session);
}

function soleAirHistorySourceEditor(document) {
  const sourceEditors = (vscode.window?.visibleTextEditors || []).filter(editor => editor.document === document);
  return sourceEditors.length === 1 ? sourceEditors[0] : undefined;
}

function rememberAirHistorySource(session, claim, origin, previous) {
  if (session.panel.visible !== true || !session.activeOwner?.defHash || !session.sourceReturnContext ||
      !vscode.workspace?.textDocuments) return;
  const document = openAirDocument(session.airPath);
  if (!document || !Number.isSafeInteger(document.version)) return;
  const editor = soleAirHistorySourceEditor(document);
  if (!editor || editor.viewColumn === session.panel.viewColumn || editor.selections?.length !== 1 || !editor.selection?.isEmpty) return;
  const { line, character } = editor.selection.active;
  const version = document.version;
  const reusable = previous?.document === document && previous.version === version && previous.fingerprint === claim.fingerprint;
  const text = reusable ? previous.text : document.getText();
  if (!reusable && (Buffer.byteLength(text, 'utf8') > MAX_EXACT_AIR_BYTES || airBatchScope.sourceFingerprint(text) !== claim.fingerprint)) return;
  const position = airHistoryTextPosition(text, { line, character });
  if (!position || document.version !== version) return;
  airHistorySourceSnapshots.set(session, { document, editor, version, text, line, character, offset: position.offset,
    claim, fingerprint: claim.fingerprint, panel: session.panel, visibleHistory: true, airPath: session.airPath,
    generation: session.bindingGeneration, context: session.sourceReturnContext, owner: session.activeOwner, renderer: origin });
}

function proveExternalAirHistoryCaret(session, snapshot, document, history, model, text, contentChanges) {
  if (!snapshot || history?.visible !== true || session.airHistoryReady || airHistoryCaretGuards.has(session) ||
      openPanels.get(airPanelKey(document.fileName)) !== session ||
      snapshot.claim !== session.airTickSelection || snapshot.fingerprint !== history.previousFingerprint ||
      snapshot.document !== document || document.isClosed || document.version !== snapshot.version + 1 ||
      vscode.window.activeTextEditor !== snapshot.editor || soleAirHistorySourceEditor(document) !== snapshot.editor ||
      !airHistoryCaretBindingCurrent(session, snapshot, model.sourceFingerprint)) return;
  const splice = exactAirHistorySplice(snapshot.text, text, contentChanges);
  if (!splice || splice.from === splice.to || snapshot.offset < splice.from || snapshot.offset > splice.to) return;
  const offset = splice.from + splice.insertedLength;
  const expected = document.positionAt(offset);
  if (airHistoryTextPosition(text, expected)?.offset !== offset ||
      (snapshot.line === expected.line && snapshot.character === expected.character)) return;
  const action = model.actions.find(action => action.number === snapshot.claim.action);
  const { buildTickIndex, locateIndexedTick } = require('./air_tick_selection');
  if (!action || action.readOnly || !locateIndexedTick(buildTickIndex(action), snapshot.claim.tick)) return;
  const { panel, visibleHistory, airPath, generation, context, owner, renderer, editor } = snapshot;
  externalAirHistoryCaret = { session, document, editor, version: document.version, expected,
    sourceFingerprint: model.sourceFingerprint, panel, visibleHistory, airPath, generation, context, owner, renderer };
}

function consumeExternalAirHistoryCaret(session, event) {
  const proof = externalAirHistoryCaret;
  if (!proof || airPanelKey(proof.airPath) !== airPanelKey(event.textEditor.document.fileName)) return false;
  externalAirHistoryCaret = undefined;
  const selection = event.selections[0];
  if (proof.session !== session || airHistoryCaretGuards.has(session) || session.airHistoryReady ||
      event.kind !== undefined || event.selections.length !== 1 || !selection?.isEmpty ||
      selection.active.line !== proof.expected.line || selection.active.character !== proof.expected.character ||
      event.textEditor !== proof.editor || vscode.window.activeTextEditor !== proof.editor ||
      event.textEditor.document !== proof.document || proof.document.isClosed || proof.document.version !== proof.version ||
      soleAirHistorySourceEditor(proof.document) !== proof.editor ||
      !airHistoryCaretBindingCurrent(session, proof, proof.sourceFingerprint)) return false;
  try { assertAirSelectedOwnerCurrent(session, true); }
  catch { return false; }
  return true;
}

async function requestAirViewerHistory(session,direction,services={}){
  const workspace=services.workspace||vscode.workspace,window=services.window||vscode.window,commands=services.commands||vscode.commands,redo=direction==='redo',generation=Number(session?.bindingGeneration)||0,filename=session?.airPath?path.resolve(session.airPath):'';
  if (session) forgetAirHistorySource(session);
  if(!session||session.disposed||session.unavailable||session.sourceMutationBusy||session.sourceSaveBusy||!filename)return{ok:false,reason:'The exact AIR Viewer source is unavailable or busy.'};
  const pendingCaret = airHistoryCaretGuards.get(session);
  if (pendingCaret) pendingCaret.invalid = true;
  const current=()=>!session.disposed&&!session.unavailable&&!session.sourceMutationBusy&&!session.sourceSaveBusy&&(Number(session.bindingGeneration)||0)===generation&&airPanelKey(session.airPath)===airPanelKey(filename);
  try{
    const document=(workspace.textDocuments||[]).find(item=>!item.isClosed&&airPanelKey(item.fileName)===airPanelKey(filename))||await workspace.openTextDocument(filename);
    if(!current()||!document||document.isClosed||airPanelKey(document.fileName)!==airPanelKey(filename))return{ok:false,reason:'The AIR Viewer retargeted before history could focus its source.'};
    const sourceEditors = !pendingCaret && session.panel?.visible === true
      ? (window.visibleTextEditors || []).filter(editor => editor.document === document && editor.viewColumn !== session.panel.viewColumn)
      : [];
    const previousEditor = sourceEditors.length === 1 ? sourceEditors[0] : undefined;
    const previousPosition = previousEditor?.selection?.active;
    const caret = previousPosition && { line: previousPosition.line, character: previousPosition.character };
    const activeBefore = window.activeTextEditor;
    const editor=await window.showTextDocument(document,{preview:false,preserveFocus:false});
    if(!current()||!editor?.document||editor.document.isClosed||airPanelKey(editor.document.fileName)!==airPanelKey(filename)||window.activeTextEditor?.document&&airPanelKey(window.activeTextEditor.document.fileName)!==airPanelKey(filename))return{ok:false,reason:'The AIR Viewer retargeted or the exact AIR source editor could not be focused.'};
    const guard = beginAirHistoryCaretGuard(session, document, editor, previousEditor, caret, generation, window, activeBefore, redo);
    try { await commands.executeCommand(redo?'redo':'undo'); }
    finally { if (--guard.executions === 0 && airHistoryCaretGuards.get(session) === guard) airHistoryCaretGuards.delete(session); }
    return{ok:true,direction:redo?'redo':'undo',document,generation,filename};
  }catch(error){return{ok:false,reason:`Could not ${redo?'redo':'undo'} the exact AIR Viewer source: ${error.message}`};}
}

function readAirTickSelection(session, message, ownsDiff) {
  const origin = airViewerRenderer.currentIdentity(session, message.renderer);
  if (!origin || session.disposed || session.unavailable || (session.panel.visible === false && !ownsDiff?.()) ||
      !airCharacterShell.supports(session) || session.transferPinned || session.connectedAirBinding ||
      message.context !== session.sourceReturnContext || message.sourceFingerprint !== session.lastClientModel?.sourceFingerprint) {
    throw new Error('The exact AIR Viewer binding changed. Select the tick again.');
  }
  return origin;
}

function currentAirTickMode(session) {
  return Boolean(session.airTickMode && airViewerRenderer.currentIdentity(session, session.airTickMode));
}

function setAirTickSelection(session, message) {
  const origin = readAirTickSelection(session, message);
  const previous = airHistorySourceSnapshots.get(session);
  airHistorySourceSnapshots.delete(session);
  const selection = message.selection;
  const entering = (message.active === true || selection !== null) && !currentAirTickMode(session);
  if (entering && (session.sourceSaveBusy || session.collisionEditApplyBusy || session.sourceMutationBusy)) {
    throw new Error('Finish the current AIR edit or save before entering Per-tick timing.');
  }
  if (selection === null) {
    if (entering) revokeAirCollisionEditReview(session);
    session.airTickMode = message.active === true ? origin : null;
    session.airTickSelection = null;
    return;
  }
  if (Array.isArray(selection?.intervals)) {
    session.airTickSelection = null;
    const action = session.lastClientModel?.actions?.find(item => item.number === session.selectedAction);
    const referenceFrame = session.selectedFrame;
    if (!action || action.readOnly || selection.action !== action.number || !Number.isSafeInteger(selection.id) || selection.id < 1 ||
        !Number.isSafeInteger(referenceFrame) || !action.frames[referenceFrame] || message.referenceFrame !== referenceFrame) {
      throw new Error('Select finite ticks in the current authored Action.');
    }
    const { buildTickIndex, canonicalTickIntervals } = require('./air_tick_selection');
    const intervals = canonicalTickIntervals(selection.intervals, buildTickIndex(action));
    if (!intervals.length) throw new Error('Select at least one finite tick.');
    if (entering) revokeAirCollisionEditReview(session);
    session.airTickMode = origin;
    session.airTickSelection = { id: selection.id, action: selection.action, intervals, referenceFrame, origin, fingerprint: message.sourceFingerprint };
    return { selectionId: selection.id, referenceFrame };
  }
  if (![selection?.action, selection?.frameIndex, selection?.tick, selection?.offset, selection?.id].every(Number.isSafeInteger) ||
      selection.action !== session.selectedAction || selection.frameIndex !== session.selectedFrame ||
      selection.frameIndex < 0 || selection.tick < 0 || selection.offset < 0 || selection.id < 1) {
    throw new Error('Select a finite tick in the current authored Action.');
  }
  const { id, action, frameIndex, tick, offset } = selection;
  if (entering) revokeAirCollisionEditReview(session);
  session.airTickMode = origin;
  session.airTickSelection = { id, action, frameIndex, tick, offset, origin, fingerprint: message.sourceFingerprint };
  rememberAirHistorySource(session, session.airTickSelection, origin, previous);
}

function requireAirTickOwner(session, readOwner = activeDefChoice.readOwner, workspace = vscode.workspace) {
  const existing = session.activeOwner;
  if (!existing?.defHash || !existing.defPath || !session.defPath || !session.sffPath || airPanelKey(existing.defPath) !== airPanelKey(session.defPath)) {
    throw new Error('Open this AIR through its exact character DEF before editing a tick.');
  }
  const current = readOwner(session.airPath, 'air', existing.defPath, { openDocuments: workspace.textDocuments || [] });
  if (!current || current.dirty || current.defHash !== existing.defHash || !current.sffPath ||
      airPanelKey(current.sffPath) !== airPanelKey(session.sffPath)) {
    throw new Error('The character DEF or its assigned AIR/SFF changed. Reopen the exact owner before editing.');
  }
  return current;
}

// Host authority for the strip's DEF destination (see air_destination_strip.ownerDefRoute).
// `forOpen` adds the live-registry check; the display projection omits it because a
// session can be rendered before it is registered, and the click re-verifies anyway.
function airCharacterDefDeps(session, forOpen = false) {
  return {
    api: vscode, workspace: vscode.workspace, readOwner: activeDefChoice.readOwner, identity: activeDefChoice.identity, isClosingOwner,
    ...(forOpen ? { isCurrent: () => { try { return !session.disposed && openPanels.hasValue(airPanelKey(session.airPath), session); } catch (_) { return false; } } } : {}),
    column: (current, defPath) => {
      const open = (vscode.window.visibleTextEditors || []).find(editor => editor.document && activeDefChoice.identity(editor.document.fileName) === activeDefChoice.identity(defPath));
      return open?.viewColumn || sourceColumnFor(current.panel?.viewColumn, vscode.ViewColumn.Beside);
    }
  };
}

function requireAirTickClaim(session, message, origin) {
  const selection = session.airTickSelection;
  if (!selection || selection.id !== message.selectionId || selection.origin !== origin ||
      selection.fingerprint !== message.sourceFingerprint || selection.action !== session.selectedAction ||
      (selection.intervals ? selection.referenceFrame !== session.selectedFrame ||
        JSON.stringify(selection.intervals) !== JSON.stringify(message.intervals) : selection.frameIndex !== session.selectedFrame)) {
    throw new Error('The selected AIR tick changed or another edit is active. Select it again.');
  }
  return selection;
}

function requireCurrentTickClipboard(session, message, context, clipboard, id, error) {
  const { origin, definition, document, baseline, stamp } = context;
  if (!clipboard || clipboard.id !== id || clipboard.origin !== origin || clipboard.panel !== session.panel ||
      clipboard.generation !== session.bindingGeneration || clipboard.airPath !== session.airPath ||
      clipboard.sffPath !== session.sffPath || clipboard.archive !== session.archive ||
      clipboard.sffStamp !== stamp(session.sffPath) || clipboard.airStamp !== stamp(session.airPath) ||
      clipboard.defHash !== definition.defHash || airPanelKey(clipboard.defPath) !== airPanelKey(definition.defPath) ||
      clipboard.document !== document || clipboard.version !== baseline.version || clipboard.fingerprint !== message.sourceFingerprint) {
    throw new Error(error);
  }
}

function requireTickPropertyClipboard(session, message, context) {
  const clipboard = session.tickPropertyClipboard;
  requireCurrentTickClipboard(session, message, context, clipboard, message.clipboardId,
    'The copied AIR properties are unavailable or the source or owner changed. Copy authored properties again.');
  const fields = require('./air_tick_property').selectClipboardProperties(clipboard.fields, message.fieldMask);
  return { clipboard, change: { kind: 'property', fields } };
}

function tickRunCollisionCapability(airPath, services) {
  const identity = collisionCapabilityIdentity((services.collisionRuntimeOptions || collisionRuntimeOptions)(airPath));
  const allocation = require('./air_collision_inspection_model').allocationProfile(identity);
  if (!allocation.authoritative && identity.allocationDecision?.enabled) throw new Error('The collision allocation profile is unresolved. Select a proven engine target to copy tick runs.');
  return { profile: allocation.authoritative ? allocation.id : 'stable-source-order', inferredSourceOrder: !allocation.authoritative,
    fingerprint: identity.capabilityFingerprint };
}

function requireTickRunClipboard(session, message, context, services) {
  const clipboard = session.tickRunClipboard;
  requireCurrentTickClipboard(session, message, context, clipboard, message.runClipboardId,
    'The copied AIR tick runs are unavailable or the source or owner changed. Copy tick runs again.');
  if (JSON.stringify(clipboard.capability) !== JSON.stringify(tickRunCollisionCapability(session.airPath, services))) {
    throw new Error('The collision allocation profile changed. Copy tick runs again.');
  }
  const sourceLinks = tickLinkedProof(context.baseline.text, context.linked, { action: clipboard.data.sourceAction, operation: 'copy-runs' });
  if (!sameTickLinkedProof(clipboard.sourceLinks, sourceLinks)) throw new Error('The copied Action’s linked scope changed. Copy tick runs again.');
  return clipboard;
}

function tickPropertyRequest(selection, change) {
  return selection.intervals ? { ...selection, change } :
    { action: selection.action, intervals: [[selection.tick, selection.tick]], single: selection, change };
}

async function prepareAirTickClipboard(session, message, services = {}) {
  const runs = message.type === 'copyAirTickRuns' || message.type === 'checkAirTickRunInsertion';
  const copy = message.type === 'copyAirTickProperties' || message.type === 'copyAirTickRuns';
  const origin = readAirTickSelection(session, message);
  const owner = () => requireAirTickOwner(session, services.readOwner, services.workspace);
  const open = services.openTextDocument || (filename => vscode.workspace.openTextDocument(filename));
  const stamp = services.airFileStamp || airFileStamp;
  const selection = requireAirTickClaim(session, message, origin);
  const { panel, airPath, sffPath, archive, bindingGeneration: generation } = session;
  const busy = () => session.sourceMutationBusy || session.sourceSaveBusy || session.collisionEditApplyBusy ||
    session.collisionEditReviewRequest != null;
  if (panel.active !== true || busy() || (!runs && copy && selection.intervals)) {
    if (runs) throw new Error('Finish the current AIR edit before using the tick clipboard.');
    throw new Error(copy ? 'Choose one finite tick and finish the current AIR edit before copying authored properties.' :
      'Finish the current AIR edit before preparing a property paste.');
  }
  if (runs && !copy && selection.intervals) throw new Error('Choose one exact finite destination tick before checking the insertion.');
  const definition = owner();
  const airStamp = stamp(airPath), sffStamp = stamp(sffPath);
  const linkedBefore = runs || !copy ? readTickLinkedContext(session, services) : null;
  const document = await open(airPath);
  const baseline = actionMutationBaseline(document);
  const currentOwner = owner();
  if (readAirTickSelection(session, message) !== origin || requireAirTickClaim(session, message, origin) !== selection ||
      panel.active !== true || session.panel !== panel || busy() || session.bindingGeneration !== generation ||
      session.airPath !== airPath || session.sffPath !== sffPath || session.archive !== archive ||
      currentOwner.defHash !== definition.defHash || airPanelKey(currentOwner.defPath) !== airPanelKey(definition.defPath) ||
      stamp(airPath) !== airStamp || stamp(sffPath) !== sffStamp || document.isClosed ||
      airPanelKey(document.fileName) !== airPanelKey(airPath) ||
      airBatchScope.sourceFingerprint(baseline.text) !== selection.fingerprint) {
    throw new Error('The exact AIR source, owner, or selection changed. Select it again.');
  }
  const linked = linkedBefore && readTickLinkedContext(session, services);
  const context = { origin, definition, document, baseline, stamp, linked };
  const checkLinks = request => {
    const previous = tickLinkedProof(baseline.text, linkedBefore, request);
    const current = tickLinkedProof(baseline.text, linked, request);
    if (!sameTickLinkedProof(previous, current)) throw new Error('The linked scope changed. Check the current AIR selection again.');
    return current;
  };
  const clipboardBinding = () => ({ id: crypto.randomUUID(), origin, panel, airPath, sffPath, archive, generation,
    airStamp, sffStamp, defPath: definition.defPath, defHash: definition.defHash, document, version: baseline.version, fingerprint: selection.fingerprint });
  if (runs) {
    if (['change', 'fieldMask', 'runs'].some(key => Object.hasOwn(message, key))) throw new Error('AIR reads the runs from the exact tick clipboard.');
    const planner = require('./air_tick_run_clipboard');
    if (copy) {
      const sourceLinks = checkLinks({ action: selection.action, operation: 'copy-runs' });
      const capability = Object.freeze(tickRunCollisionCapability(airPath, services));
      const data = planner.captureTickRuns(baseline.text, tickPropertyRequest(selection), capability);
      const record = session.tickRunClipboard = Object.freeze({ ...clipboardBinding(), capability, data, sourceLinks });
      return { status: 'copied', clipboard: { id: record.id, sourceAction: data.sourceAction, tickCount: data.tickCount, runCount: data.runs.length } };
    }
    checkLinks(tickLinkedRequest(selection.action));
    const record = requireTickRunClipboard(session, message, context, services);
    const plan = planner.planTickRunInsertion(baseline.text, { action: selection.action, single: selection, side: message.side }, record.data);
    const { warning } = checkLinks(tickLinkedRequest(selection.action, plan, true));
    return { status: 'ready', boundary: plan.boundary, insertedTicks: plan.insertedTicks, insertedRuns: plan.insertedRuns, joinsLoop: plan.joinsLoop,
      ...(warning ? { linkedWarning: warning } : {}) };
  }
  if (copy) {
    const { frameElementRanges } = require('./air_preview_model');
    const { buildTickIndex, locateIndexedTick } = require('./air_tick_selection');
    const authored = frameElementRanges(baseline.text, selection.action);
    const location = locateIndexedTick(buildTickIndex(authored.action), selection.tick);
    if (authored.action.readOnly || !location || location.frameIndex !== selection.frameIndex || location.offset !== selection.offset) {
      throw new Error('Choose one exact finite tick in the authored AIR source.');
    }
    const fields = require('./air_tick_property').captureAuthoredProperties(authored.blocks[location.frameIndex].text);
    const from = Object.freeze({ action: selection.action, tick: selection.tick, element: selection.frameIndex + 1 });
    const record = session.tickPropertyClipboard = Object.freeze({ ...clipboardBinding(), fields, from });
    return { status: 'copied', clipboard: { id: record.id, fields, from } };
  }
  if (Object.hasOwn(message, 'change')) throw new Error('Choose the copied fields. AIR reads their values from the exact clipboard.');
  const initialLinks = checkLinks(tickLinkedRequest(selection.action));
  const { change } = requireTickPropertyClipboard(session, message, context);
  const plan = require('./air_tick_edit').planTickRangeEdit(baseline.text, tickPropertyRequest(selection, change));
  const { warning } = plan.added ? checkLinks(tickLinkedRequest(selection.action, plan)) : initialLinks;
  return { status: 'ready', changedTicks: plan.changedTicks, added: plan.added,
    affectsInterpolation: Boolean(plan.propertyDependencies.requiredElements.length), ...(warning ? { linkedWarning: warning } : {}) };
}

function airTickCodeImpact(session, text, action, consumers = []) {
  const context = exactUsageContext(session, text);
  const usage = buildAirActionUsageSnapshot({ ...context, token: () => crypto.randomBytes(24).toString('hex') });
  const { items, occurrences, issues } = usage.publicUses;
  const related = new Set([action, ...consumers.map(consumer => consumer.action)]);
  const exact = items.filter(item => related.has(item.action));
  const omitted = new Map(exact.map(item => [item.action, item.omitted || 0]));
  const count = exact.length + [...omitted.values()].reduce((total, count) => total + count, 0);
  const possible = occurrences.filter(item => item.status !== 'exact' && (related.has(item.action) || item.action === null));
  const lines = exact.slice(0, 6).map(item => `${item.file}:${item.line + 1} · ${consumers.length ? `Action ${item.action} · ` : ''}${item.label}`);
  if (count > lines.length) lines.push(`${count - lines.length} further exact Action use(s) omitted from this review.`);
  if (possible.length) {
    lines.push(`${possible.length} possible or unresolved assigned reference(s).`);
    lines.push(...possible.slice(0, 4).map(item => `${item.file}:${item.line + 1} · ${item.label} · ${item.reason || item.warning || item.status}`));
  }
  lines.push(...issues.filter(item => related.has(item.action)).map(item => item.reason));
  return {
    proof: usage.inventoryHash,
    detail: usage.complete
      ? [`Connected Code: ${count} proven Action use(s) in the assigned sources${consumers.length ? ' for the authority and the listed consumers' : ''}.`, ...lines].join('\n')
      : `Connected Code exact attribution unavailable. ${context.reason || usage.reason}`
  };
}

async function reviewAirTickEdit(session, message, services = {}) {
  const open = services.openTextDocument || (filename => vscode.workspace.openTextDocument(filename));
  const owner = () => requireAirTickOwner(session, services.readOwner, services.workspace);
  const stamp = services.airFileStamp || airFileStamp;
  const origin = readAirTickSelection(session, message);
  const selection = requireAirTickClaim(session, message, origin);
  const usesClipboard = Object.hasOwn(message, 'clipboardId');
  const insertsRuns = Object.hasOwn(message, 'runClipboardId');
  const side = insertsRuns ? message.side : undefined;
  if (insertsRuns && (usesClipboard || selection.intervals || ['change', 'fieldMask', 'runs'].some(key => Object.hasOwn(message, key)))) {
    throw new Error('Choose one exact destination tick and the side for the copied AIR runs.');
  }
  if (usesClipboard && Object.hasOwn(message, 'change')) throw new Error('Choose the copied fields. AIR reads their values from the exact clipboard.');
  const changeDescriptor = Object.getOwnPropertyDescriptor(message, 'change');
  let change = changeDescriptor?.value;
  const kindDescriptor = change == null ? undefined : Object.getOwnPropertyDescriptor(change, 'kind');
  if ((changeDescriptor && !Object.hasOwn(changeDescriptor, 'value')) ||
      (change != null && (!kindDescriptor || !Object.hasOwn(kindDescriptor, 'value')))) {
    throw new Error('Review one exact tick edit operation.');
  }
  const editsInterpolation = kindDescriptor?.value === 'interpolation';
  const editsEndpoint = change?.kind === 'endpoint';
  const editsSplitSprite = change?.kind === 'sprite-offset-split';
  const editsSplitCollision = change?.kind === 'collision-offset-split';
  const sampledKind = kindDescriptor?.value;
  const editsSampledScale = sampledKind === 'scale-sampled-split';
  const editsSampledAngle = sampledKind === 'angle-sampled-split';
  const editsSampledBlend = sampledKind === 'blend-sampled-split';
  const editsFlip = sampledKind === 'flip-interpolated-split';
  const editsBlendMode = sampledKind === 'blend-mode-interpolated-split';
  const editsSampled = sampledKind === 'offset-sampled-split' || editsSampledScale || editsSampledAngle || editsSampledBlend;
  const sampledChannel = editsSampledScale ? 'scale' : editsSampledAngle ? 'angle' : editsSampledBlend ? 'blend' : 'offset';
  const editsSplitProperty = editsSampled || editsFlip || editsBlendMode;
  const editsInterpolationSplit = editsSplitSprite || editsSplitCollision || editsSplitProperty;
  const editsAuthoredElement = editsInterpolation || editsEndpoint;
  const { interpolationLabels, normalizeInterpolationChanges, planTickInterpolation } = require('./air_tick_interpolation');
  const sampledName = interpolationLabels[sampledChannel], sampledWitnessKey = 'sampled' + sampledName + 'Witness';
  const splitChannelName = editsFlip ? 'Flip' : editsBlendMode ? 'Blend mode' : sampledName;
  const splitPropertyName = editsSampled ? 'sampled ' + splitChannelName : splitChannelName;
  const splitPropertyWitness = editsFlip ? 'flipWitness' : editsBlendMode ? 'blendModeWitness' : sampledWitnessKey;
  const { normalizeEndpointFields, planTickEndpointEdit } = require('./air_tick_endpoint');
  const { MAX_OFFSET_SPLIT_TICKS, normalizeSplitSprite, normalizeSplitCollision, normalizeSampledOffsetFields, normalizeSampledScaleFields, normalizeSampledAngleFields,
    normalizeSampledBlendFields, normalizeInterpolatedFlipFields, normalizeInterpolatedBlendModeFields,
    planTickInterpolatedSpriteEdit, planTickInterpolatedCollisionEdit, planTickInterpolatedOffsetEdit,
    planTickInterpolatedScaleEdit, planTickInterpolatedAngleEdit, planTickInterpolatedBlendEdit, planTickInterpolatedFlipEdit,
    planTickInterpolatedBlendModeEdit } = require('./air_tick_offset_split');
  const readSplitPropertyRequest = () => {
    const request = Object.getOwnPropertyDescriptor(message, 'change')?.value;
    if (!request || typeof request !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(request)) ||
        Object.getOwnPropertyDescriptor(request, 'kind')?.value !== sampledKind ||
        Reflect.ownKeys(request).length !== 2 || selection.intervals ||
        ['intervals', 'clipboardId', 'runClipboardId', 'fieldMask', 'side', 'runs', 'referenceFrame', 'collisionProfile',
          'collisionCapabilityFingerprint'].some(key => Object.hasOwn(message, key))) {
      throw new Error('Select one exact finite tick to review the ' + splitPropertyName + ' edit.');
    }
    const fields = Object.getOwnPropertyDescriptor(request, 'fields')?.value;
    return editsFlip ? normalizeInterpolatedFlipFields(fields) : editsBlendMode ? normalizeInterpolatedBlendModeFields(fields) :
      editsSampledScale ? normalizeSampledScaleFields(fields) :
      editsSampledAngle ? normalizeSampledAngleFields(fields) :
        editsSampledBlend ? normalizeSampledBlendFields(fields) : normalizeSampledOffsetFields(fields);
  };
  const splitPropertyFields = editsSplitProperty ? readSplitPropertyRequest() : undefined;
  const splitPropertyAction = editsSplitProperty ? selection.action : undefined;
  const splitPropertyClaim = editsSplitProperty ? Object.freeze({
    tick: selection.tick, frameIndex: selection.frameIndex, offset: selection.offset
  }) : undefined;
  const readSplitSpriteRequest = () => {
    const request = message.change;
    if (!request || Object.getOwnPropertyDescriptor(request, 'kind')?.value !== 'sprite-offset-split' ||
        Reflect.ownKeys(request).length !== 3 || !Object.hasOwn(request, 'group') || !Object.hasOwn(request, 'index') ||
        selection.intervals || ['intervals', 'clipboardId', 'runClipboardId', 'fieldMask', 'side', 'runs']
          .some(key => Object.hasOwn(message, key))) {
      throw new Error('Select one exact finite tick and sprite to review an interpolation split.');
    }
    return normalizeSplitSprite({
      group: Object.getOwnPropertyDescriptor(request, 'group').value,
      index: Object.getOwnPropertyDescriptor(request, 'index').value
    });
  };
  const splitSprite = editsSplitSprite ? readSplitSpriteRequest() : undefined;
  const readExactTickCollisionRequest = (kind = 'collision-offset-split', operation) => {
    const request = message.change;
    const own = (object, key) => Object.getOwnPropertyDescriptor(object, key)?.value;
    if (!request || ![Object.prototype, null].includes(Object.getPrototypeOf(request)) ||
        own(request, 'kind') !== kind || Reflect.ownKeys(request).length !== 3 ||
        selection.intervals || ['intervals', 'clipboardId', 'runClipboardId', 'fieldMask', 'side', 'runs']
          .some(key => Object.hasOwn(message, key))) {
      throw new Error(kind === 'collision' ? operation === 'make-local' ?
        'Select one exact finite tick to make its inherited collision block local.' :
        'Select one exact finite tick to return its local collision block to Default.' :
        'Select one exact finite tick and collision box group to review an interpolation split.');
    }
    const collision = normalizeSplitCollision({ groupKey: own(request, 'groupKey'), operation: own(request, 'operation') });
    const binding = Object.freeze({ referenceFrame: own(message, 'referenceFrame'),
      profile: own(message, 'collisionProfile'), fingerprint: own(message, 'collisionCapabilityFingerprint') });
    if (!Number.isSafeInteger(binding.referenceFrame) || !['stable-source-order', 'indexed-label'].includes(binding.profile) ||
        typeof binding.fingerprint !== 'string' || !binding.fingerprint) {
      throw new Error('Reopen the exact collision group on the selected element before reviewing ' +
        (kind === 'collision' ? 'the collision edit.' : 'the interpolation split.'));
    }
    return Object.freeze({ collision, binding });
  };
  const splitCollision = editsSplitCollision ? readExactTickCollisionRequest() : undefined;
  const operationDescriptor = change?.kind === 'collision' && Object.getOwnPropertyDescriptor(change, 'operation');
  const collisionOperation = splitCollision?.collision.operation.kind ||
    (operationDescriptor?.value && Object.getOwnPropertyDescriptor(operationDescriptor.value, 'kind')?.value);
  const editsCollisionOwnership = collisionOperation === 'return-to-default' || collisionOperation === 'make-local';
  const ordinaryOwnership = editsCollisionOwnership && !splitCollision ? readExactTickCollisionRequest('collision', collisionOperation) : undefined;
  const ownershipClaim = editsCollisionOwnership && Object.freeze({ tick: selection.tick, frameIndex: selection.frameIndex, offset: selection.offset });
  if (ordinaryOwnership) change = Object.freeze({ kind: 'collision', groupKey: ordinaryOwnership.collision.groupKey, operation: ordinaryOwnership.collision.operation });
  const readAuthoredElementRequest = () => {
    const request = message.change;
    const kind = editsEndpoint ? 'endpoint' : 'interpolation', key = editsEndpoint ? 'fields' : 'changes';
    if (!request || Object.getOwnPropertyDescriptor(request, 'kind')?.value !== kind ||
        Reflect.ownKeys(request).length !== 2 || !Object.hasOwn(request, key) ||
        selection.intervals || ['intervals', 'clipboardId', 'runClipboardId', 'fieldMask', 'side', 'runs']
          .some(key => Object.hasOwn(message, key))) {
      throw new Error('Select one exact finite tick to review ' + (editsEndpoint ? 'an authored endpoint.' : 'incoming interpolation.'));
    }
    const value = Object.getOwnPropertyDescriptor(request, key).value;
    return editsEndpoint ? normalizeEndpointFields(value) : normalizeInterpolationChanges(value);
  };
  const authoredElementChanges = editsAuthoredElement ? readAuthoredElementRequest() : undefined;
  const deletesTicks = change?.kind === 'delete-ticks';
  const consolidates = change?.kind === 'consolidate-elements';
  const balancesDurations = change?.kind === 'balance-durations';
  const manualDurations = change?.kind === 'redistribute-durations';
  const editsDurations = balancesDurations || manualDurations;
  const runAllocation = manualDurations && change.allocationScope === 'selected-runs';
  const exactTimingRequest = kind => message.change?.kind === kind &&
    (manualDurations ? Reflect.ownKeys(message.change).length === (runAllocation ? 3 : 2) &&
      Object.hasOwn(message.change, 'kind') && Object.hasOwn(message.change, 'durations') &&
      (runAllocation ? Object.hasOwn(message.change, 'allocationScope') && message.change.allocationScope === 'selected-runs' :
        !Object.hasOwn(message.change, 'allocationScope')) : Reflect.ownKeys(message.change).length === 1) &&
    !['clipboardId', 'runClipboardId', 'fieldMask', 'side', 'runs'].some(key => Object.hasOwn(message, key));
  if (deletesTicks && !exactTimingRequest('delete-ticks')) throw new Error('Review deletion for only the exact finite tick selection.');
  const range = Boolean(selection?.intervals);
  if (consolidates && (!range || !exactTimingRequest('consolidate-elements'))) {
    throw new Error('Review consolidation for only the exact range of adjacent whole elements.');
  }
  if (editsDurations && (!range || !exactTimingRequest(change.kind))) {
    throw new Error(runAllocation ? 'Review duration changes for only the exact selected tick runs.' :
      'Review duration changes for only the exact range of whole selected elements.');
  }
  let durationSnapshot;
  if (manualDurations) {
    const values = change.durations;
    const frameCount = session.lastClientModel?.actions?.find(action => action.number === selection.action)?.frames.length;
    // Two ordered nonoverlapping sets produce at most n + k - 1 intersections.
    const maximumRows = runAllocation ? frameCount + selection.intervals.length - 1 : frameCount;
    if (!Array.isArray(values) || !frameCount || values.length > maximumRows) {
      throw new Error(runAllocation ? 'Enter one duration for each selected tick run.' : 'Enter one duration for each selected element.');
    }
    const copy = [];
    for (let index = 0; index < values.length; index++) {
      const value = values[index];
      if (!Object.hasOwn(values, index) || !Number.isSafeInteger(value) || value <= 0) throw new Error('Each duration must be a positive safe integer.');
      copy.push(value);
    }
    durationSnapshot = Object.freeze(copy);
  }
  const timingKind = change?.kind;
  const offset = change?.kind === 'offset';
  const property = usesClipboard || offset || change?.kind === 'property';
  const structuralCollision = change?.kind === 'collision' && Object.hasOwn(change, 'operation');
  const reviewDiff = range || property || structuralCollision || insertsRuns || deletesTicks || editsAuthoredElement || editsInterpolationSplit;
  const selectedFrame = session.selectedFrame;
  if ((reviewDiff && session.panel.active !== true) ||
      !session.sourceMutationBusy || session.sourceSaveBusy || session.collisionEditApplyBusy) {
    throw new Error('The selected AIR tick changed or another edit is active. Select it again.');
  }
  const { airPath, sffPath, bindingGeneration, panel } = session;
  const selectedOwner = session.activeOwner;
  const definition = owner();
  const archive = session.archive, archiveStamp = stamp(sffPath);
  const document = await open(airPath);
  const baseline = actionMutationBaseline(document);
  const linked = readTickLinkedContext(session, services);
  let linkedRequest = tickLinkedRequest(selection.action);
  let linkedWitness = tickLinkedProof(baseline.text, linked, linkedRequest);
  let linkedConsumers = [];
  let ownsDiff, clipboard;
  const assertCurrent = () => {
    const currentOwner = owner();
    if (session.airTickSelection !== selection || readAirTickSelection(session, message, ownsDiff) !== origin ||
        (reviewDiff && panel.active !== true && !ownsDiff?.()) ||
        session.selectedAction !== selection.action || session.selectedFrame !== selectedFrame ||
        session.bindingGeneration !== bindingGeneration || session.panel !== panel ||
        session.airPath !== airPath || session.sffPath !== sffPath || session.archive !== archive || stamp(sffPath) !== archiveStamp ||
        !session.sourceMutationBusy || session.sourceSaveBusy || session.collisionEditApplyBusy ||
        currentOwner.defHash !== definition.defHash || airPanelKey(currentOwner.defPath) !== airPanelKey(definition.defPath) ||
        document.isClosed || airPanelKey(document.fileName) !== airPanelKey(airPath) ||
        airBatchScope.sourceFingerprint(baseline.text) !== selection.fingerprint) {
      throw new Error('The AIR source, selected tick, or owner changed during review. Nothing was applied.');
    }
    requireActionMutationBaseline(document, baseline);
    if (editsSplitProperty) {
      let current;
      try { current = readSplitPropertyRequest(); } catch { /* Refuse an altered request below. */ }
      if (!current || JSON.stringify(current) !== JSON.stringify(splitPropertyFields) ||
          requireAirTickClaim(session, message, origin) !== selection ||
          splitPropertyAction !== selection.action ||
          Object.keys(splitPropertyClaim).some(key => splitPropertyClaim[key] !== selection[key])) {
        throw new Error('The reviewed ' + splitPropertyName + ' request or exact tick claim changed. Nothing was applied.');
      }
    }
    if (editsSplitSprite) {
      let current;
      try { current = readSplitSpriteRequest(); } catch { /* Refuse an altered request below. */ }
      if (!current || current.group !== splitSprite.group || current.index !== splitSprite.index ||
          !session.byKey?.has(`${current.group},${current.index}`) || requireAirTickClaim(session, message, origin) !== selection) {
        throw new Error('The reviewed interpolation split request or attached sprite changed. Nothing was applied.');
      }
    }
    if (editsSplitCollision || ordinaryOwnership) {
      let current;
      try { current = readExactTickCollisionRequest(ordinaryOwnership ? 'collision' : undefined, collisionOperation); } catch { /* Refuse an altered request below. */ }
      if (!current || JSON.stringify(current) !== JSON.stringify(splitCollision || ordinaryOwnership) ||
          requireAirTickClaim(session, message, origin) !== selection ||
          ownershipClaim && Object.keys(ownershipClaim).some(key => ownershipClaim[key] !== selection[key])) {
        throw new Error('The reviewed collision operation or exact collision claim changed. Nothing was applied.');
      }
    }
    if (editsAuthoredElement) {
      let current;
      try { current = readAuthoredElementRequest(); } catch { /* Refuse an altered request below. */ }
      const keys = Object.keys(authoredElementChanges);
      if (!current || Object.keys(current).length !== keys.length ||
          !keys.every(key => Object.hasOwn(current, key) && Object.is(current[key], authoredElementChanges[key])) ||
          requireAirTickClaim(session, message, origin) !== selection) {
        throw new Error('The reviewed ' + (editsEndpoint ? 'authored endpoint' : 'incoming interpolation') + ' request changed. Nothing was applied.');
      }
    }
    if ((deletesTicks || editsDurations || consolidates) && (!exactTimingRequest(timingKind) ||
        requireAirTickClaim(session, message, origin) !== selection)) {
      throw new Error(`The reviewed ${deletesTicks ? 'tick deletion' : consolidates ? 'consolidation' : 'duration'} selection changed. Nothing was applied.`);
    }
    if (durationSnapshot) {
      const current = message.change.durations;
      if (!Array.isArray(current) || current.length !== durationSnapshot.length ||
          !durationSnapshot.every((value, index) => Object.hasOwn(current, index) && current[index] === value)) {
        throw new Error('The assigned durations changed during review. Review the allocation again.');
      }
    }
    const currentLinks = readTickLinkedContext(session, services);
    if (!sameTickLinkedProof(linkedWitness, tickLinkedProof(baseline.text, currentLinks, linkedRequest))) {
      throw new Error('The linked AIR scope changed during review. Nothing was applied.');
    }
    for (const { request, witness } of linkedConsumers) {
      if (!sameTickLinkedProof(witness, tickLinkedProof(baseline.text, currentLinks, request))) {
        throw new Error('A linked same-AIR consumer changed during review. Nothing was applied.');
      }
    }
    if (clipboard) {
      if (insertsRuns) {
        if (requireTickRunClipboard(session, message, { origin, definition: currentOwner, document, baseline, stamp, linked: currentLinks }, services) !== clipboard ||
            message.side !== side || ['change', 'fieldMask', 'runs', 'clipboardId'].some(key => Object.hasOwn(message, key))) {
          throw new Error('The copied runs or requested boundary changed during review. Nothing was applied.');
        }
        return;
      }
      const current = requireTickPropertyClipboard(session, message, { origin, definition: currentOwner, document, baseline, stamp });
      if (current.clipboard !== clipboard || JSON.stringify(current.change) !== JSON.stringify(change)) {
        throw new Error('The copied AIR properties or requested fields changed during review. Copy them again.');
      }
    }
  };
  assertCurrent();
  if (usesClipboard) ({ clipboard, change } = requireTickPropertyClipboard(session, message, { origin, definition, document, baseline, stamp }));
  if (insertsRuns) clipboard = requireTickRunClipboard(session, message, { origin, definition, document, baseline, stamp, linked }, services);
  if (!range && !usesClipboard && change?.kind === 'property' && Object.hasOwn(change.fields || {}, 'blend')) {
    const { frameElementRanges } = require('./air_preview_model');
    const { buildTickIndex, locateIndexedTick } = require('./air_tick_selection');
    const { createTickInspectTools } = require('./air_tick_inspect');
    const authored = frameElementRanges(baseline.text, selection.action).action;
    const index = buildTickIndex(authored);
    const location = locateIndexedTick(index, selection.tick), inspect = createTickInspectTools(require('./air_visual'));
    const modeReview = inspect.interpolationBlendModeReview(authored, index, location);
    if (modeReview) {
      if (!modeReview.available) throw new Error(modeReview.reason);
      throw new Error(inspect.sampledBlendForEdit(authored, index, location) ?
        'Use Transparency to review the exact Blend mode, or Edit sampled Blend to change alpha at this tick.' :
        'Use Transparency to change the Blend mode here. To change alpha only, use the authored endpoint scope or select a tick range.');
    }
  }
  if (change?.kind === 'sprite' && !session.byKey?.has(`${change.group},${change.index}`)) throw new Error('Choose a sprite in the exact attached SFF.');
  const rangeCollision = reviewDiff && (change?.kind === 'collision' || editsSplitCollision);
  const collisionCapability = () => {
    const runtimeOptions = (services.collisionRuntimeOptions || collisionRuntimeOptions)(airPath);
    const witness = (splitCollision || ordinaryOwnership)?.binding || { referenceFrame: message.referenceFrame,
      profile: message.collisionProfile, fingerprint: message.collisionCapabilityFingerprint };
    const capability = collisionEditCapabilityEvidence(runtimeOptions, baseline.text, {
      action: selection.action, elementIndex: selectedFrame, groupKey: splitCollision?.collision.groupKey || change.groupKey
    });
    const allocation = require('./air_collision_inspection_model').allocationProfile(capability), profile = allocation.id;
    if (witness.referenceFrame !== selectedFrame || !allocation.authoritative ||
        witness.profile !== profile || witness.fingerprint !== capability.capabilityFingerprint) {
      throw new Error('The reference element or collision allocation changed. Inspect the selected tick and reopen its collision box.');
    }
    return { profile, inferredSourceOrder: capability.inferredSourceOrder, referenceFrame: selectedFrame };
  };
  const tickEdit = require('./air_tick_edit');
  const initialCollision = rangeCollision ? collisionCapability() : null;
  const request = ordinaryOwnership ? { action: selection.action, intervals: [[ownershipClaim.tick, ownershipClaim.tick]], single: ownershipClaim, change } :
    property || structuralCollision ? tickPropertyRequest(selection, change) : { ...selection, change };
  const splitPropertyPlanner = editsFlip ? planTickInterpolatedFlipEdit : editsBlendMode ? planTickInterpolatedBlendModeEdit :
    editsSampledScale ? planTickInterpolatedScaleEdit :
    editsSampledAngle ? planTickInterpolatedAngleEdit : editsSampledBlend ? planTickInterpolatedBlendEdit : planTickInterpolatedOffsetEdit;
  const createPlan = collision => editsSplitProperty ? splitPropertyPlanner(baseline.text, {
    action: splitPropertyAction, single: splitPropertyClaim, fields: splitPropertyFields
  }) : editsSplitSprite ? planTickInterpolatedSpriteEdit(baseline.text, {
    action: selection.action, single: selection, sprite: splitSprite
  }) : editsSplitCollision ? planTickInterpolatedCollisionEdit(baseline.text, {
    action: selection.action, single: ownershipClaim || selection,
    collision: { ...splitCollision.collision, profile: collision.profile, inferredSourceOrder: Boolean(collision.inferredSourceOrder) }
  }) : editsInterpolation ? planTickInterpolation(baseline.text, {
    action: selection.action, single: selection, changes: authoredElementChanges
  }) : editsEndpoint ? planTickEndpointEdit(baseline.text, {
    action: selection.action, single: selection, fields: authoredElementChanges
  }) : deletesTicks ? require('./air_tick_delete').planTickDeletion(baseline.text, {
    action: selection.action, intervals: selection.intervals || [[selection.tick, selection.tick]],
    single: selection.intervals ? undefined : selection
  }) : consolidates ? require('./air_tick_consolidation').planTickConsolidation(baseline.text, {
    action: selection.action, intervals: selection.intervals
  }) : editsDurations ? require('./air_tick_redistribution').planTickRedistribution(baseline.text, {
    action: selection.action, intervals: selection.intervals, ...(durationSnapshot ? { durations: durationSnapshot } : {}),
    ...(runAllocation ? { allocationScope: 'selected-runs' } : {})
  }) : insertsRuns ? require('./air_tick_run_clipboard').planTickRunInsertion(baseline.text,
    { action: selection.action, single: selection, side }, clipboard.data) : reviewDiff ? tickEdit.planTickRangeEdit(baseline.text, request, collision) : tickEdit.planTickEdit(baseline.text, request, (text, request) => {
    const { plan } = collisionEditEvidence(session, request, { getText: () => text }, services);
    if (!plan.ready || !plan.patch) throw new Error(plan.reason || 'The collision slot cannot be edited safely on this tick.');
    return { ...plan.patch, profile: plan.selection.profile };
  });
  const plan = createPlan(initialCollision);
  const changesTiming = insertsRuns || deletesTicks || editsDurations || consolidates;
  if (plan.added || changesTiming) {
    linkedRequest = tickLinkedRequest(plan.action, plan, changesTiming);
    linkedWitness = tickLinkedProof(baseline.text, linked, linkedRequest);
  }
  if (editsInterpolationSplit || editsCollisionOwnership) linkedConsumers = plan.consumers.map(consumer => {
    const request = tickLinkedRequest(consumer.action, plan);
    return { request, witness: tickLinkedProof(baseline.text, linked, request) };
  });
  const blockers = () => linkedRequest.affectedFrom === null ? [] : reviewDiff
    ? [linkedRequest, ...linkedConsumers.map(item => item.request)].flatMap(request =>
      (services.rangeBlockers || framePlanBlockers)(session, request.action, element => element >= request.affectedFrom))
    : plan.remapping
    .filter(item => item.from >= selection.frameIndex + 1)
    .flatMap(item => frameMoveBlockers(session, plan.action, item.from - 1, item.from - 1));
  const originalBlockers = blockers();
  if (originalBlockers.length) throw new Error((deletesTicks ? 'Tick deletion' : insertsRuns ? 'Tick insertion' : consolidates ? 'Consolidation' : runAllocation ? 'Tick run redistribution' : 'Tick isolation') + ' is blocked by element-indexed plans: ' + [...new Set(originalBlockers)].join('; '));
  const codeImpact = services.codeImpact || airTickCodeImpact;
  const impact = codeImpact(session, baseline.text, plan.action, plan.consumers);
  const changes = plan.remapping?.filter(item => item.from !== item.to || item.count > 1) || [];
  const renumbered = changes.slice(0, 12).map(item => item.to === null ? `${item.from} removed` :
    `${item.from} → ${item.to}${item.toLast ? ' and ' + item.toLast : item.count > 1 ? '–' + (item.to + item.count - 1) : ''}`).join(', ');
  const elementNumbers = changes.length ? `Element numbers: ${renumbered}${changes.length > 12 ? ` and ${changes.length - 12} later elements` : ''}.` : 'Existing element numbers are unchanged.';
  const deletionRepeat = deletesTicks && (plan.repeatTicksBefore === null ?
    'No repeat is reached before or after deletion because the Action ends in a hold.' :
    plan.repeatTicksBefore === undefined || plan.repeatTicksAfter === undefined ?
      'The preview repeat duration is outside the exact tick range.' :
      `Preview repeat duration: ${plan.repeatTicksBefore} → ${plan.repeatTicksAfter} ticks.`);
  const balanceRepeat = editsDurations && (plan.repeatStartBefore === null ?
    'The preview reaches no positive finite repeat before or after this edit.' :
    `Preview repeat starts at tick ${plan.repeatStartBefore} → ${plan.repeatStartAfter} (0-based). Repeat duration: ${plan.repeatTicksBefore} → ${plan.repeatTicksAfter} ticks.`);
  const balanceChanges = editsDurations && plan.elementChanges.map(row =>
    `${runAllocation ? 'Original element' : 'Element'} ${row.element}${row.selected ? '' : ' (unselected)'}: ${row.durationBefore} → ${row.durationAfter} ticks, starts at tick ${row.startBefore} → ${row.startAfter}.`).join('\n');
  const runChanges = runAllocation && plan.runChanges.map(row =>
    `Original element ${row.element}, ticks ${row.startBefore}–${row.endBefore} → element ${row.childElement}, ticks ${row.startAfter}–${row.endAfter} (0-based), ${row.durationBefore} → ${row.durationAfter} ticks.`).join('\n');
  const runBoundaryChanges = runAllocation && (
    `Timing changes begin in original element ${plan.elementChanges[0].element}. ` +
    (plan.added ? `${plan.added} new element ${plan.added === 1 ? 'boundary' : 'boundaries'}. The first split is in original element ${plan.affectedFrom}. ` : 'No element boundaries are added. ') +
    (plan.duplicateCommentLines ? `Splitting repeats ${plan.duplicateCommentLines} authored comment ${plan.duplicateCommentLines === 1 ? 'line' : 'lines'}. ` : '') +
    'Unselected portions keep their durations and poses. Their start ticks can move. Splits can change element-relative timing and controller behavior.');
  const consolidationMap = consolidates && (() => {
    const { retainedElement, remapping, mergedElements } = plan;
    const last = mergedElements.at(-1), firstLater = remapping[last], final = remapping.at(-1);
    const span = (first, end) => first === end ? String(first) : `${first}–${end}`;
    return `Element numbers: ${retainedElement}–${last} → ${retainedElement}.` +
      (retainedElement > 1 ? ` Elements before ${retainedElement} keep their numbers.` : '') +
      (firstLater ? ` Later elements ${span(firstLater.from, final.from)} → ${span(firstLater.to, final.to)} in order.` : '');
  })();
  const consolidationRepeat = consolidates && (plan.hasHold ? 'The terminal hold is preserved and no repeat is reached.' :
    plan.repeatStartBefore === null ? 'No positive finite repeat is reached before or after this edit.' :
      `Preview repeat starts at tick ${plan.repeatStartBefore} → ${plan.repeatStartAfter} (0-based). Repeat duration: ${plan.repeatTicksBefore} → ${plan.repeatTicksAfter} ticks.`);
  const interpolationLabel = 'Apply Incoming Interpolation Changes';
  const endpointLabel = 'Apply Authored Endpoint Changes';
  const interpolationSplitLabel = editsFlip ? 'Apply Flip Edit' : editsBlendMode ? 'Apply Blend Mode Edit' : editsSampled ? 'Apply Sampled ' + sampledName + ' Edit' :
    editsSplitCollision ? 'Apply Exact Interpolation Collision Split' : 'Apply Exact Interpolation Sprite Split';
  const describeInterpolation = (kind, value) => {
    if (kind === 'offset') return `(${value.x}, ${value.y})`;
    if (kind === 'scale') return `(${value.scaleX}, ${value.scaleY})`;
    if (kind === 'angle') return `${value.degrees}°`;
    if (typeof value === 'string') return value || '(blank)';
    return `${value.mode} (${value.src}, ${value.dst})`;
  };
  const describeSamples = (kind, impact) => {
    const samples = ({ first, last }) => `${describeInterpolation(kind, first)} / ${describeInterpolation(kind, last)}`;
    return `Preview first/last: ${samples(impact.before)} → ${samples(impact.after)}.` +
      (impact.noEffectReason ? ` No sampled change. ${impact.noEffectReason}` : '');
  };
  const spanTicks = edge => edge.startTick === edge.endTick ? String(edge.startTick) : `${edge.startTick}–${edge.endTick}`;
  const describeConsumers = (editsAuthoredElement || editsInterpolationSplit || editsCollisionOwnership) && [
    plan.consumers.length ? (editsCollisionOwnership ? 'Same-AIR consumers inherit the reviewed collision change. ' : editsInterpolationSplit ? 'Same-AIR consumers inherit the ' + (plan.added ? 'added boundaries and ' : '') + 'reviewed ' +
      (editsSplitProperty ? splitChannelName : editsSplitCollision ? 'collision' : 'sprite') + ' change. ' :
      'Same-AIR consumers inherit the reviewed preview changes. ') + 'Their source bytes stay unchanged: ' +
      plan.consumers.map(consumer => `Action ${consumer.action} (${consumer.via === 'copy-action' ? 'Copy Action' : 'fallthrough to Action'} ${consumer.targetAction})`).join(', ') + '.' :
      'No resolved same-AIR Copy Action or fallthrough consumers.',
    (editsInterpolationSplit || editsCollisionOwnership) && plan.consumers.some(consumer => consumer.via === 'fallthrough') ?
      'Fallthrough here describes Maker Preview and legacy stable behavior. The pinned nightly can keep empty Actions instead.' : '',
    'External or common AIR consumers were not verified.'
  ].filter(Boolean).join('\n');
  const collisionOwnershipWitness = plan.collisionWitness ?? plan.collisionWitnesses?.[0];
  const returnsDeclaringDefault = collisionOperation === 'return-to-default' &&
    collisionOwnershipWitness?.afterOwnership === 'default-declared-for-this-element';
  const collisionOwnershipDetail = ({ fallbackLine, beforeCount, afterCount, declaresOnOriginalElement }, group) => {
    const declaration = group + 'Default at AIR line ' + fallbackLine;
    if (collisionOperation === 'make-local') {
      return 'Make ' + group + ' local at Action tick ' + selection.tick + ' (0-based) using ' + declaration + '. ' +
        (declaresOnOriginalElement ? 'The original element declares this Default. ' : '') +
        'The shared declaration stays unchanged. ' + (afterCount === 0 ? 'Writes an explicit ' + group + ': 0.' :
          'Copies ' + afterCount + ' ' + (afterCount === 1 ? 'box' : 'boxes') + ' with identical geometry.');
    }
    const ownership = returnsDeclaringDefault ? ' The resulting element declares ' + declaration + '.' :
      declaresOnOriginalElement ? ' The resulting element inherits ' + declaration + '.' : '';
    return 'Return Action tick ' + selection.tick + ' (0-based) to ' + declaration + '. Remove only the local block.' +
      ownership + ' ' + beforeCount + ' → ' + afterCount + ' boxes; the shared declaration stays unchanged.';
  };
  const interpolationDetail = editsInterpolation && (() => {
    const edges = plan.edges.flatMap(edge => {
      return [`Element ${edge.fromElement} → ${edge.toElement}${edge.wraps ? ' (repeat wrap)' : ''}, Action ticks ${spanTicks(edge)} (0-based).`,
        ...Object.entries(edge.channels).map(([kind, impact]) => {
          const value = item => describeInterpolation(kind, item);
          return `${interpolationLabels[kind]}: Authored ${value(impact.authoredFrom)} → ${value(impact.authoredTarget)}. ` +
            describeSamples(kind, impact);
        })];
    });
    const choices = Object.entries(plan.changes).map(([kind, enabled]) => `${enabled ? 'Enable' : 'Disable'} ${interpolationLabels[kind]}`);
    return [`Element ${plan.isolatedIndex + 1}: ${choices.join('; ')}. The selected tick identifies the whole authored element.`,
      'Element count, timing, LoopStart and element-indexed plans stay unchanged.',
      ...(Object.hasOwn(plan.changes, 'angle') ? ['Angle preview interpolates directly between the authored values without taking the shortest turn.'] : []),
      ...(Object.hasOwn(plan.changes, 'blend') ? ['Blend preview retains the predecessor’s blend mode. Alpha values interpolate only when that mode is non-normal.'] : []),
      'These sampled values describe Maker Preview. Runtime rendering and pixels can differ.',
      ...plan.preservedComments.map(kind => `The removed ${interpolationLabels[kind]} directive’s comment is preserved on its own line.`),
      ...edges].join('\n');
  })();
  const endpointDetail = editsEndpoint && (() => {
    const fieldLabels = { x: 'X offset', y: 'Y offset', scaleX: 'X scale', scaleY: 'Y scale', angle: 'Angle', blend: 'Blend' };
    const authored = Object.entries(plan.authoredChanges).map(([field, values]) =>
      `${fieldLabels[field]}: ${values.before === '' ? '(blank)' : values.before} → ${values.after === '' ? '(blank)' : values.after}`).join(', ');
    const spans = plan.affectedSpans.flatMap(span => {
      const relationship = span.toElement === null ? `element ${span.fromElement}` : `element ${span.fromElement} → ${span.toElement}`;
      return [`${span.roles.join(' + ')}: ${relationship}${span.wraps ? ' (repeat wrap)' : ''}, Action ticks ${spanTicks(span)} (0-based).`,
        ...Object.entries(span.channels).map(([kind, impact]) => `${interpolationLabels[kind]}: ${describeSamples(kind, impact)}`)];
    });
    return [`Change the authored endpoint on element ${plan.isolatedIndex + 1}: ${authored}.`,
      'Only that frame row is written. Neighboring ticks shown below describe preview impact. Element count, timing, LoopStart, collision boxes and indexed plans stay unchanged.',
      'These sampled values describe Maker Preview. Runtime rendering and pixels can differ.', ...spans].join('\n');
  })();
  const interpolationSplitDetail = editsInterpolationSplit && (() => {
    const { channels, children, incoming, samplesChecked, loopStart, predecessorRepairs = [],
      receivesOnly: receivesOnlySpriteBox, dormantIncoming } = plan.interpolationWitness;
    const channelNames = kinds => kinds.map(kind => interpolationLabels[kind]).join(', ');
    const childSpans = children.map(child => {
      const samples = Object.entries(child.channels).map(([kind, { first, last }]) =>
        `${interpolationLabels[kind]} ${describeInterpolation(kind, first)} → ${describeInterpolation(kind, last)}`);
      return `Element ${child.element}, Action ticks ${spanTicks(child)} (0-based): ${samples.join('; ')}.`;
    });
    const incomingSpans = incoming.filter(span => !predecessorRepairs.some(repair => repair.fromElement === span.fromElement)).map(span =>
      `Incoming ${channelNames(span.channels)} from original element ${span.fromElement}${span.wraps ? ' (repeat wrap)' : ''}, Action ${span.startTick === span.endTick ? 'tick' : 'ticks'} ${spanTicks(span)}, ` +
      (span.verification === 'samples' ? 'keeps its original samples despite the changed ' + splitChannelName + ' target.' :
        editsBlendMode && span.channels.includes('blend') ? 'keeps its original samples. Incoming Blend uses the predecessor’s mode and can ignore target alpha when it draws normally.' :
          'keeps its original operands.'));
    const repairSpans = predecessorRepairs.map(repair => {
      const self = repair.fromElement === selection.frameIndex + 1;
      const edge = self ? ' (self-wrap)' : repair.wraps ? ' (repeat wrap)' : '';
      return `Incoming ${channelNames(repair.channels)} from original element ${repair.fromElement}${edge} keeps all ${self ? 'unselected ' : ''}samples at Action ticks ${spanTicks(repair)}. ` +
        `Its ${repair.durations.join(' + ')} partition puts the one-tick tail at Action tick ${repair.tailTick} (0-based) in resulting element ${repair.tailElement}, targeting resulting element ${repair.targetElement}.`;
    });
    let target = editsSplitSprite ? `Replace the sprite only at Action tick ${plan.tick} (0-based) with ${splitSprite.group}, ${splitSprite.index}.` : '';
    if (editsSplitCollision) {
      const { groupKey, operation, profile, slot, localCopy, beforeCount, afterCount } = plan.collisionWitness;
      const group = groupKey === 'clsn1' ? 'Clsn1' : 'Clsn2';
      const verbs = { edit: 'Edit', add: 'Add one box to', delete: 'Delete one box from', clear: 'Clear' };
      const selected = slot === null ? group : `${group} slot ${slot}`;
      target = editsCollisionOwnership ? collisionOwnershipDetail(plan.collisionWitness, group) + ` Allocation: ${profile}.` :
        `${verbs[operation]} ${selected} only at Action tick ${plan.tick} (0-based). Allocation: ${profile}. ${beforeCount} → ${afterCount} boxes.` +
        (localCopy ? ' A frame-local override isolates the shared Default.' : '') +
        (afterCount === 0 ? ` An explicit ${group}: 0 keeps this tick empty.` : '');
    }
    const flip = plan.flipWitness;
    if (flip) {
      const flags = { '': 'None', H: 'H', V: 'V', HV: 'HV' };
      target = `Change authored Flip only at Action tick ${plan.tick} (0-based): ${flags[flip.before]} → ${flags[flip.after]}. ` +
        'The review preserves sampled AIR Offset, signed Scale, Angle and Blend before rendering. Flipping can move rendered sprite pixels around the anchor. ' +
        'Native renderers can differ in the final pixel placement.';
    }
    const sampled = plan[sampledWitnessKey];
    const receivesOnly = sampled?.receivesOnly;
    const outgoingChannels = sampled?.outgoingChannels;
    const blendMode = plan.blendModeWitness;
    const blendLabel = { none: 'Normal', add: 'Add', sub: 'Subtract', subadd: 'Subtract + add' };
    const blendSample = value => `${blendLabel[value.mode]} (source ${value.src}, destination ${value.dst})`;
    const formatSample = value => editsSampledBlend ? blendSample(value) :
      describeInterpolation(sampledChannel, value);
    let sampledBridge = '';
    if (sampled?.bridge) {
      const { tick, element } = sampled.bridge;
      if (outgoingChannels) {
        const bridge = children.find(child => child.element === element);
        const values = outgoingChannels.map(kind => {
          const value = bridge.channels[kind].first;
          return `${interpolationLabels[kind]} ${kind === 'blend' ? blendSample(value) : describeInterpolation(kind, value)}`;
        });
        sampledBridge = `An extra one-tick element at Action tick ${tick} preserves the original Maker Preview samples for the outgoing directives (${values.join(', ')}).`;
      } else {
        sampledBridge = `An extra one-tick element at Action tick ${tick} keeps its original ${sampledName} ${formatSample(sampled.bridge[sampledChannel])} so the preceding ticks retain their interpolation.`;
      }
    }
    if (blendMode) {
      const { before, after, authoredToken } = blendMode;
      target = `Change Blend mode only at Action tick ${plan.tick} (0-based). Maker Preview before compositing: ${blendSample(before.maker)} → ${blendSample(after.maker)}.`;
      if (['mode', 'src', 'dst'].some(key => before.maker[key] !== before.native[key] || after.maker[key] !== after.native[key])) {
        target += ` Pinned native Blend arithmetic: ${blendSample(before.native)} → ${blendSample(after.native)}.`;
      }
      target += ` Authored Blend token: ${authoredToken || '(blank, Normal)'}. Blend alpha packing, brightness and runtime transparency overrides can affect rendered pixels.`;
    }
    if (sampled) {
      const axisLabel = axis => editsSampledBlend ? `Blend ${axis === 'src' ? 'source' : 'destination'} alpha` : axis.slice(-1).toUpperCase();
      const fields = editsSampledAngle ? 'Angle' : sampled.editedAxes.map(axisLabel).join(' and ');
      const coordinateSpace = editsSampledAngle ? ' before facing and drawing transforms' : editsSampledScale ? ' before H/V flips' :
        editsSampledBlend ? ' before compositing' : '';
      target = `Change sampled ${fields} only at Action tick ${plan.tick} (0-based). Maker Preview ${sampledName}${coordinateSpace}: ${formatSample(sampled.before.maker)} → ${formatSample(sampled.after.maker)}.`;
      if (outgoingChannels) {
        target += ` Offset uses the authored X and Y values on this element. The outgoing Interpolate directives are ${channelNames(outgoingChannels)}.`;
      }
      if (Object.keys(sampled.before.maker).some(axis => sampled.before.maker[axis] !== sampled.before.native[axis] ||
          sampled.after.maker[axis] !== sampled.after.native[axis])) {
        target += ` Pinned native arithmetic ${sampledName}: ${formatSample(sampled.before.native)} → ${formatSample(sampled.after.native)}.`;
      }
      if (editsSampledScale) {
        const tokens = Object.entries(sampled.canonicalTokens).map(([axis, token]) => `${axisLabel(axis)} = ${token}`).join(', ');
        target += ` Authored Scale decimals: ${tokens}. H/V flags and sampled AIR Offset values stay unchanged. Rescaling can move the sprite's rendered pixels relative to its anchor.`;
        const hasZeroAxis = scale => scale.scaleX === 0 || scale.scaleY === 0;
        const makerBlank = [sampled.before.maker, sampled.after.maker].map(hasZeroAxis);
        const nativeBlank = [sampled.before.native, sampled.after.native].map(hasZeroAxis);
        if (makerBlank.some(Boolean) || nativeBlank.some(Boolean)) {
          const visibility = blank => blank.map(value => value ? 'hidden by zero Scale' : 'not hidden by Scale').join(' → ');
          target += ` Maker Preview sprite: ${visibility(makerBlank)}.`;
          if (nativeBlank.some((value, index) => value !== makerBlank[index])) {
            target += ` Pinned native Scale: ${visibility(nativeBlank)}.`;
          }
        }
        if ([sampled.before.maker, sampled.after.maker, sampled.before.native, sampled.after.native]
          .some(scale => scale.scaleX < 0 || scale.scaleY < 0)) {
          target += ' A negative Scale reverses its axis before H/V flips.';
        }
      }
      if (editsSampledAngle) {
        target += ` Authored Angle in degrees: ${sampled.canonicalTokens.angle}. AIR interpolates through the numbers as written, without wrapping or choosing a shorter turn. H/V flags and sampled Offset, Scale and Blend stay unchanged. Rotation can move the sprite's rendered pixels relative to its anchor.`;
      }
      if (editsSampledBlend) {
        const { maker: prior } = sampled.before, { maker: next } = sampled.after;
        const alphaPair = ({ src, dst }) => [Math.floor(src), Math.floor(dst)];
        const [previousSrc, previousDst] = alphaPair(prior), [nextSrc, nextDst] = alphaPair(next);
        target += ` Authored Blend token: ${sampled.authoredToken}. The Blend mode stays ${blendLabel[next.mode]}.`;
        if (previousSrc + previousDst === 256 || nextSrc + nextDst === 256) {
          target += ' Maker Preview uses destination alpha 255 minus source when the truncated alphas sum to 256.';
          const packedDestination = (src, dst) => src + dst === 256 ? 255 - src : dst;
          if (previousSrc === nextSrc && packedDestination(previousSrc, previousDst) === packedDestination(nextSrc, nextDst)) {
            target += ' This edit keeps the same packed alpha coefficients.';
          }
        }
      }
    }
    const boundaries = predecessorRepairs.length ?
      (plan.childTimes.length > 1 ? `The selected element becomes ${plan.childTimes.join(' + ')} ticks.` :
        'The selected element already spans one tick and keeps its original duration.') +
      ` This edit adds ${plan.added} new element ${plan.added === 1 ? 'boundary' : 'boundaries'} in total.` :
      plan.added ?
      `The source element becomes ${plan.childTimes.join(' + ')} ticks with ${plan.added} new element ${plan.added === 1 ? 'boundary' : 'boundaries'}.` :
      'The selected element already spans one tick. No boundaries are added.';
    const originalTicks = samplesChecked === 1 ? 'the original tick' : `all ${samplesChecked} original ticks`;
    return [target,
      boundaries +
        (blendMode ? ` Other samples match exactly within Maker Preview and, separately, within the pinned native AIR interpolation arithmetic across ${originalTicks}${predecessorRepairs.length ? ' of the selected element and all unselected ticks of the split predecessors' : ''}.` :
          sampled ? (receivesOnly ? ` Only the isolated tick gets the requested ${editsSampledBlend ? 'Blend alpha' : 'sampled ' + sampledName}. Only the first resulting element carries the original incoming Interpolate lines.` : plan.added ?
          ` The reviewed rows author the requested ${sampledName} on the isolated tick, along with the values needed to preserve the surrounding samples.` :
          editsSampledBlend ? ' Only the selected element’s Blend token is written.' : ` Only the requested ${sampledName} fields are written.`) +
          ` Other samples${editsSampledAngle ? '' : `, including any unedited ${editsSampledBlend ? 'alpha lane' : 'axis'} on the selected tick,`} match exactly within Maker Preview and, separately, within the pinned native arithmetic model across ${originalTicks}${predecessorRepairs.length ? ' of the selected element and all unselected ticks of the split predecessors' : ''}.` :
          (receivesOnlySpriteBox ? ' Only the first resulting element carries the original incoming Interpolate lines.' : '') +
          ` Before and after ${flip || receivesOnlySpriteBox || dormantIncoming ? 'samples for the checked channels' : 'samples'} match exactly within Maker Preview and, separately, within the pinned native ${plan.offsetWitness ? 'Offset' : 'AIR interpolation'} arithmetic model across all ${samplesChecked} original ticks.`),
      dormantIncoming ? `The original Interpolate lines are dormant. The loop target is element ${loopStart.after} after the split, so no element targets the first element. Only the first resulting element carries those lines.` : '',
      sampledBridge,
      flip?.bridge ? `An extra one-tick element at Action tick ${flip.bridge.tick} keeps its original Offset ${describeInterpolation('offset', flip.bridge.offset)} so the preceding ticks retain their interpolation.` : '',
      blendMode?.bridge ? `An extra one-tick element at Action tick ${blendMode.bridge.tick} keeps its original Blend ${blendSample(blendMode.bridge.blend)} so the preceding ticks retain their interpolation.` : '',
      `The exact check covers up to ${MAX_OFFSET_SPLIT_TICKS} ticks per element.`,
      `Loop entry element ${loopStart.before} → ${loopStart.after}${loopStart.tick === null ? '.' : ` at unchanged Action tick ${loopStart.tick}.`}`,
      plan.duplicateCommentLines ? `${plan.duplicateCommentLines} ordinary comment ${plan.duplicateCommentLines === 1 ? 'line is' : 'lines are'} repeated in the split.` : '',
      (editsSplitCollision ? 'Sprites, shared defaults and other collision boxes stay intact.' :
        sampled || flip || blendMode ? 'Sprites, collision boxes and shared defaults stay intact.' : 'Collision boxes and shared defaults stay intact.') +
        ' Total duration is unchanged.' + (plan.added ? ' The added boundaries can change element-relative controller behavior' +
          (sampled || flip || blendMode ? ' such as AnimElem and AnimElemTime.' : '.') : '') + ` ${flip || blendMode || receivesOnly || receivesOnlySpriteBox || dormantIncoming || outgoingChannels ? 'Checked' : 'Sampled'} channels: ${channelNames(channels)}.`,
      ...childSpans, ...incomingSpans, ...repairSpans].filter(Boolean).join('\n');
  })();
  const warnings = [
    deletesTicks ? `${elementNumbers} Finite duration: ${plan.finiteTicksBefore} → ${plan.finiteTicksAfter} ticks. Later surviving ticks may move earlier. Element-scoped controllers on shortened elements can run for fewer ticks. Saved drafts tied to the previous AIR revision may need review before copying.` :
      insertsRuns ? `${elementNumbers} The finite duration increases by ${plan.insertedTicks} ${plan.insertedTicks === 1 ? 'tick' : 'ticks'}. Later ticks move by that amount.` :
      editsDurations ? `${elementNumbers} Finite duration: ${plan.finiteTicksBefore} → ${plan.finiteTicksAfter} ticks. Intermediate start ticks can move, including in unselected elements. Review timing-sensitive CNS/ZSS events and linked preview plans.` :
      consolidates ? `${consolidationMap} Finite duration: ${plan.finiteTicksBefore} → ${plan.finiteTicksAfter} ticks. Removed boundaries change element-relative timing and can change controller behavior even when tick poses are preserved.` :
      changes.length ? `${elementNumbers} Total duration is unchanged.` : 'Element numbers and duration are unchanged.',
    deletionRepeat,
    balanceRepeat,
    balanceChanges,
    runChanges,
    runBoundaryChanges,
    consolidationRepeat,
    describeConsumers,
    linkedWitness.warning,
    ...linkedConsumers.map(item => item.witness.warning),
    impact.detail,
    editsSplitProperty && !plan.added ? 'Element indices and timing stay intact. Code is not rewritten.' :
      'Exact Action uses do not prove exact element impact. AnimElem, AnimElemTime, AnimElemNo, ChangeAnim and ChangeAnim2 elem references may observe this edit. Code is not rewritten.',
    'One VS Code Undo restores the AIR edit.'
  ].filter(Boolean);
  if (reviewDiff) {
    const review = require('./stage_source_review');
    const editLabel = manualDurations ? 'Apply Assigned Durations' : balancesDurations ? 'Balance Element Durations' : consolidates ? 'Consolidate Selected Elements' : deletesTicks ? 'Delete Selected Ticks' : insertsRuns ? 'Insert Copied Ticks' : offset ? 'Offset' : property ? 'Property' : rangeCollision ? 'Collision' : 'Sprite';
    const fieldLabels = { x: 'X', y: 'Y', flags: 'flip', blend: 'blend', scaleX: 'X scale', scaleY: 'Y scale', angle: 'angle' };
    const operation = structuralCollision ? change.operation.kind : null;
    const collisionGroup = rangeCollision ? change.groupKey.toUpperCase() : '';
    const collisionChanges = structuralCollision && !editsCollisionOwnership ? plan.collisionWitnesses.map(witness => {
      const tickList = witness.intervals.map(([first, last]) => first === last ? String(first) : first + '–' + last).join(', ');
      const lead = 'Element ' + witness.element + ', ticks ' + tickList + ': ';
      return lead + (operation === 'clear' ? witness.beforeCount + ' boxes cleared, local ' + collisionGroup + ': 0' :
        'slot ' + witness.slot + ' (authored label ' + witness.label + '), ' + witness.rect.join(', '));
    }) : [];
    const reviewDetail = editsInterpolationSplit ? interpolationSplitDetail : editsInterpolation ? interpolationDetail : editsEndpoint ? endpointDetail : runAllocation ?
      `Redistribute ${plan.selectedTicks} ticks across ${plan.runChanges.length} selected tick runs using the assigned durations.` : manualDurations ?
      `Redistribute ${plan.selectedTicks} ticks across ${plan.selectedElements.length} whole selected elements using the assigned durations.` : balancesDurations ?
      `Balance ${plan.selectedTicks} ticks across ${plan.selectedElements.length} whole selected elements. Each gets ${plan.allocation.baseDuration} ${plan.allocation.baseDuration === 1 ? 'tick' : 'ticks'}.` +
        (plan.allocation.remainder ? ` Add one tick to ${plan.allocation.remainder === 1 ? 'element' : 'each of elements'} ${plan.allocation.extraTickElements.join(', ')} in source order.` : '') : consolidates ?
      `Merge ${plan.mergedElements.length} adjacent selected elements into element ${plan.retainedElement} for ${plan.mergedDuration} ticks.` +
      (plan.duplicateCommentLines ? ` Removes ${plan.duplicateCommentLines} duplicate comment ${plan.duplicateCommentLines === 1 ? 'line' : 'lines'} while preserving the retained copy.` : '') : deletesTicks ?
      `Delete ${plan.deletedTicks} selected ${plan.deletedTicks === 1 ? 'tick' : 'ticks'} from Action ${plan.action}.` +
        (plan.removedElements.length ? ' Removed original elements: ' + plan.removedElements.join(', ') + '. Comments owned by those elements are removed with them.' : '') +
        (plan.hasHold ? ' The original hold is preserved.' : plan.remapping[plan.loopStartBefore].to === null ?
          ' The implicit repeat now starts at the first surviving element.' : ` The repeat starts at element ${plan.loopStartAfter + 1} after deletion.`)
      : insertsRuns ?
      `Insert ${plan.insertedTicks} ${plan.insertedTicks === 1 ? 'tick' : 'ticks'} in ${plan.insertedRuns} ${plan.insertedRuns === 1 ? 'run' : 'runs'} ${side} tick ${selection.tick} (0-based). The copied collision boxes become local. Shared defaults and the original LoopStart stay in place. The copied LoopStart is excluded. ` +
       (plan.joinsLoop ? 'Inserted ticks are part of the repeat.' : plan.hasHold ? 'This Action reaches a hold after the finite prefix.' : 'Inserted ticks are before the repeat.') : ordinaryOwnership
       ? collisionOwnershipDetail(plan.collisionWitnesses[0], change.groupKey === 'clsn1' ? 'Clsn1' : 'Clsn2') +
         ` Allocation: ${initialCollision.profile}.` : structuralCollision
      ? (operation === 'add' ? 'Append a box to ' : operation === 'delete' ? 'Delete one box from ' : 'Clear ') + collisionGroup +
        ' on ' + plan.changedTicks + ' selected ticks. Shared defaults are preserved. Allocation: ' + initialCollision.profile + '.\n' + collisionChanges.join('\n')
      : rangeCollision
      ? `Edit existing ${change.groupKey.toUpperCase()}[${change.slot}] on ${plan.changedTicks} ticks across ${plan.affected} authored elements. ${plan.localCopies} local collision blocks. Shared defaults are preserved.`
      : property ? `Set authored ${Object.entries(plan.propertyValues).map(([field, value]) => `${fieldLabels[field]} = ${value === '' ? 'None' : value}`).join(', ')} on ${plan.changedTicks} ${plan.changedTicks === 1 ? 'tick' : 'ticks'} across ${plan.affected} ${plan.affected === 1 ? 'element' : 'elements'}.` +
        (plan.propertyDependencies.requiredElements.length ? (offset ? ' Offset interpolation can also move other selected ticks.' : ' Interpolation can also affect other selected ticks.') : '')
      : `Replace the sprite on ${plan.changedTicks} ticks across ${plan.affected} authored elements.`;
    const approved = await (services.reviewAirSources || review.reviewAirSources)(vscode, {
      rows: [{ filename: airPath, before: baseline.text, after: plan.output }],
      title: editsInterpolationSplit ? `${interpolationSplitLabel} in Action ${plan.action}?` : editsAuthoredElement ? `${editsEndpoint ? endpointLabel : interpolationLabel} in Action ${plan.action}?` : runAllocation ? `Apply assigned tick run durations in Action ${plan.action}?` : manualDurations ? `Apply assigned element durations in Action ${plan.action}?` : balancesDurations ? `Balance selected element durations in Action ${plan.action}?` : consolidates ? `Consolidate selected elements in Action ${plan.action}?` : deletesTicks ? `Delete selected ticks from Action ${plan.action}?` : insertsRuns ? `Insert copied ticks into Action ${plan.action}?` : `Apply the ${editLabel.toLowerCase()} edit to Action ${plan.action}?`,
      summary: [insertsRuns ? `Authored tick runs copied from Action ${clipboard.data.sourceAction}.` : clipboard && `Authored clipboard from Action ${clipboard.from.action}, element ${clipboard.from.element}, tick ${clipboard.from.tick}.`,
        changesTiming || editsAuthoredElement || editsInterpolationSplit ? reviewDetail : `${reviewDetail} ${plan.added} new element boundaries.`, ...warnings].filter(Boolean).join('\n\n'),
      approveLabel: editsInterpolationSplit ? interpolationSplitLabel : editsAuthoredElement ? (editsEndpoint ? endpointLabel : interpolationLabel) : changesTiming ? editLabel : `Apply ${editLabel} Tick Edit`,
      assertCurrent,
      ownerActive: () => panel.active === true,
      onDispose: callback => panel.onDidDispose(callback),
      beginReadonlyReview: isOwned => {
        ownsDiff = isOwned;
        return () => { ownsDiff = undefined; };
      },
      returnToOwner: () => review.returnToReviewPanel(panel, () => !session.disposed && session.panel === panel &&
        session.bindingGeneration === bindingGeneration && session.airTickSelection === selection, 'AIR Viewer')
    });
    if (!approved) return { status: 'cancelled' };
  } else {
    const detail = ['Before\n' + plan.before, 'After\n' + plan.patch.text, ...warnings].join('\n\n');
    if (detail.length > 12000) throw new Error('The exact before/after review is too large to display. Use AIR Source.');
    const warn = services.showWarningMessage || ((...args) => vscode.window.showWarningMessage(...args));
    const answer = await warn(`Apply the ${change.kind === 'sprite' ? 'sprite' : change.groupKey.toUpperCase()} change to Action ${plan.action}, tick ${plan.tick}?`, { modal: true, detail }, 'Apply Tick Edit');
    if (answer !== 'Apply Tick Edit') return { status: 'cancelled' };
  }
  const current = await open(airPath);
  if (current !== document) throw new Error('The exact AIR document changed during review. Nothing was applied.');
  assertCurrent();
  const finalCollision = rangeCollision ? collisionCapability() : null;
  const currentPlan = createPlan(finalCollision);
  const currentImpact = codeImpact(session, baseline.text, plan.action, currentPlan.consumers);
  if (blockers().length || finalCollision?.inferredSourceOrder !== initialCollision?.inferredSourceOrder ||
      (editsSplitCollision && JSON.stringify(currentPlan.collisionWitness) !== JSON.stringify(plan.collisionWitness)) ||
      (editsSplitProperty && JSON.stringify(currentPlan[splitPropertyWitness]) !== JSON.stringify(plan[splitPropertyWitness])) ||
      currentPlan.output !== plan.output || ((editsAuthoredElement || editsInterpolationSplit || editsCollisionOwnership) &&
        JSON.stringify([currentPlan.consumers, currentPlan.interpolationWitness || currentPlan.affectedSpans || currentPlan.edges]) !==
          JSON.stringify([plan.consumers, plan.interpolationWitness || plan.affectedSpans || plan.edges])) ||
      (structuralCollision && JSON.stringify(currentPlan.collisionWitnesses) !== JSON.stringify(plan.collisionWitnesses)) ||
      currentImpact.proof !== impact.proof || currentImpact.detail !== impact.detail) {
    throw new Error('The reviewed AIR edit or connected evidence changed. Review it again.');
  }
  const apply = services.applyActionMutation || applyActionMutation;
  const nextFrame = editsDurations && !runAllocation ? selectedFrame : range && !deletesTicks && !consolidates ? (plan.remapping[selectedFrame]?.to ?? 1) - 1 : plan.isolatedIndex;
  await apply(session, current, [plan.patch], {
    completionType: 'frameEditApplied', action: plan.action, frameIndex: nextFrame,
    status: editsFlip ? `Flip updated in Action ${plan.action}. VS Code Undo restores the edit.` :
      returnsDeclaringDefault ? `The selected tick’s element now declares the shared collision Default in Action ${plan.action}. VS Code Undo restores the edit.` :
      collisionOperation === 'return-to-default' ? `Selected tick returned to the shared collision Default in Action ${plan.action}. VS Code Undo restores the edit.` :
      collisionOperation === 'make-local' ? `Selected collision group made local at the same tick in Action ${plan.action}. VS Code Undo restores the edit.` :
      editsBlendMode ? `Blend mode updated in Action ${plan.action}. VS Code Undo restores the edit.` :
      editsSampled ? `Sampled ${sampledName} updated in Action ${plan.action}. VS Code Undo restores the edit.` :
      editsInterpolationSplit ? `Exact interpolation ${editsSplitCollision ? 'collision' : 'sprite'} split applied in Action ${plan.action}. VS Code Undo restores the edit.` :
      editsEndpoint ? `Authored endpoint updated in Action ${plan.action}. VS Code Undo restores the edit.` :
      editsInterpolation ? `Incoming interpolation updated in Action ${plan.action}. VS Code Undo restores the edit.` :
      runAllocation ? `Redistributed selected tick runs in Action ${plan.action}. VS Code Undo restores the edit.` :
      manualDurations ? `Redistributed element durations in Action ${plan.action}. VS Code Undo restores the edit.` :
      balancesDurations ? `Balanced element durations in Action ${plan.action}. VS Code Undo restores the edit.` :
      consolidates ? `Consolidated ${plan.mergedElements.length} elements in Action ${plan.action}. VS Code Undo restores the edit.` :
      deletesTicks ? `Deleted ${plan.deletedTicks} ${plan.deletedTicks === 1 ? 'tick' : 'ticks'} from Action ${plan.action}. VS Code Undo restores the edit.` :
      insertsRuns ? `Inserted copied ticks into Action ${plan.action}. VS Code Undo restores the edit.` : range ? `Updated Action ${plan.action}, ${plan.changedTicks} ticks. VS Code Undo restores the edit.` :
      `Updated Action ${plan.action}, tick ${selection.tick}. VS Code Undo restores the edit.`
  }, assertCurrent, true);
  if (session.sourceMutationBusy && !session.disposed && !session.unavailable &&
      session.panel === panel && session.bindingGeneration === bindingGeneration &&
      session.airPath === airPath && session.sffPath === sffPath && session.activeOwner === selectedOwner &&
      session.airTickSelection === selection && session.selectedAction === selection.action && session.selectedFrame === selectedFrame) {
    session.selectedFrame = nextFrame;
    if (deletesTicks || editsDurations || consolidates) session.airTickSelection = null;
  }
  await (services.autoSaveAirDocument || autoSaveAirDocument)(session, current);
  return { status: 'applied', frameIndex: nextFrame };
}

function attachMessages(session, batchService = clsn2BatchService) {
  forgetAirHistorySource(session);
  require('./air_inspector_companion').registerViewer(session);
  const sourceMutationTypes = new Set(['applyOverlaySourceProperties','gifToAir','batchClsn2','batchFrameProperties','applyFollowingFrameProperties','alignActions','updateFrame','updateFrameDirectives','insertFrame','deleteFrame','moveFrame','moveFrameBlock','splitElement','bulkImportActions','editActionIdentity','copyAirFrames','pasteAirFrames','copyPinnedCollisions','reviewCollisionCleanup','reviewSuggestedNames','createAction','duplicateAction','deleteActions','createActionFromSprites','appendSpritesToAction','updatePushbox','removePushOverride','convertCollision','copyPreviousCollisions','collisionClipboardMutation','collisionNudgeMutation']);
  session.messageHandler?.dispose?.();
  const handlerGeneration=Number(session.bindingGeneration)||0;
  sourceMutationTypes.add('reviewAirTickEdit');
  for (const type of AIR_COLLISION_SOURCE_REVIEW.keys()) sourceMutationTypes.add(type);
  const receive=async (message) => {
    if (message.type === 'airViewerRendererReady') return airViewerRenderer.acceptMessage(session, message);
    if (message.type === 'airViewerRendererConfirm') {
      const previous = session.airRenderer?.current;
      await airViewerRenderer.acceptMessage(session, message);
      if (session.airRenderer?.current !== previous) {
        if (session.airHistoryReady && session.airHistoryReady.renderer !== session.airRenderer.current) session.airHistoryReady = null;
        if ((session.airTickMode || session.airTickSelection) && !currentAirTickMode(session)) {
          session.airTickMode = session.airTickSelection = null;
          revokeAirCollisionEditReview(session);
        }
      }
      return;
    }
    if (['copyAirTickProperties', 'checkAirTickPropertyPaste', 'copyAirTickRuns', 'checkAirTickRunInsertion'].includes(message.type)) {
      const type = message.type === 'copyAirTickRuns' || message.type === 'checkAirTickRunInsertion' ? 'airTickRunClipboardResult' : 'airTickPropertyClipboardResult';
      const reply = { type, operation: message.type, requestId: message.requestId, selectionId: message.selectionId };
      try {
        if (!Number.isSafeInteger(message.requestId) || message.requestId < 1) throw new Error('The tick clipboard request is stale.');
        const result = await prepareAirTickClipboard(session, message);
        await session.panel.webview.postMessage({ ...reply, ...result });
      } catch (error) { await session.panel.webview.postMessage({ ...reply, status: 'refused', reason: error.message }); }
      return;
    }
    if (['airTickSelection', 'airTickFrameSelected', 'stepAirTickSprite'].includes(message.type)) {
      const rangeClaim = message.type === 'airTickSelection' && Array.isArray(message.selection?.intervals);
      const rangeReply = rangeClaim && { type: 'airTickRangeClaim', selectionId: message.selection.id,
        referenceFrame: message.referenceFrame, renderer: message.renderer, context: message.context, sourceFingerprint: message.sourceFingerprint };
      try {
        if (message.type === 'airTickSelection') {
          const accepted = setAirTickSelection(session, message);
          if (accepted) await session.panel.webview.postMessage({ ...rangeReply, ...accepted, status: 'accepted' });
          return;
        }
        if (message.type === 'airTickFrameSelected') {
          readAirTickSelection(session, message);
          if (message.action === session.selectedAction && Number.isSafeInteger(message.frameIndex) && message.frameIndex >= 0) {
            if (session.selectedFrame !== message.frameIndex) session.airTickSelection = null;
            session.selectedFrame = message.frameIndex;
          }
          return;
        }
        const origin = readAirTickSelection(session, message), selection = session.airTickSelection;
        if (selection?.origin !== origin || selection.id !== message.selectionId || ![-1, 1].includes(message.direction)) throw new Error('Select the exact tick again.');
        requireAirTickOwner(session);
        const sprites = session.archive?.sprites || [];
        const index = sprites.findIndex(sprite => sprite.group === message.group && sprite.number === message.index);
        const next = sprites[index < 0 ? (message.direction > 0 ? 0 : sprites.length - 1) : index + message.direction];
        if (!next) throw new Error('There is no further sprite in that direction.');
        await session.panel.webview.postMessage({ type: 'airTickSprite', selectionId: selection.id, stepId: message.stepId, group: next.group, index: next.number });
      } catch (error) {
        const reply = rangeClaim ? { ...rangeReply, status: 'rejected', message: error.message }
          : { type: 'error', operation: message.type, message: error.message,
            selectionId: message.type === 'airTickSelection' ? message.selection?.id : message.selectionId, stepId: message.stepId };
        await session.panel.webview.postMessage(reply);
      }
      return;
    }
    if ((message.type === 'airHeaderSizeReady' || message.type === 'airHeaderSizeChange') && !session.transferPinned && airCharacterShell.supports(session)) return airCharacterShell.handleHeaderMessage(message, session.panel);
    if(message.type==='airTransferCommand'){
      const command=String(message.command||''),callbacks=session.transferCallbacks;
      if(command==='quick')return vscode.commands.executeCommand('air.quickTransfer',vscode.Uri.file(session.airPath));
      if(command==='open'){
        try {
          if(session.transferPinned)throw new Error('Exit the current pinned AIR Transfer before opening another pair.');
          return await require('./air_transfer_host').openFromViewer(vscode.Uri.file(session.airPath),captureAirTransferSourceOwner(session));
        } catch(error) {
          if(!session.disposed)await vscode.window.showWarningMessage('AIR Transfer: '+error.message);
          return;
        }
      }
      if(!session.transferPinned||!callbacks)throw new Error('This AIR viewer is not a current pinned Transfer endpoint.');
      if(command==='copy')return callbacks.copy?.(Array.isArray(message.marked)?message.marked:[]);
      if(command==='browser')return callbacks.browser?.();
      if(command==='source'||command==='destination')return callbacks.change?.(command);
      if(command==='swap')return callbacks.swap?.();
      if(command==='exit')return callbacks.exit?.();
      return;
    }
    if(message.type==='saveCollisionAppearance'){const value=normalizeCollisionAppearancePreference(message.value),write=collisionAppearanceWrite.catch(()=>undefined).then(()=>saveCollisionAppearancePreference(value));collisionAppearanceWrite=write;try{await write}catch(error){await session.panel.webview.postMessage({type:'error',operation:'saveCollisionAppearance',message:`Collision appearance could not be remembered: ${error.message}`});return}for(const target of [...openPanels.values(),...transferPanels.values()])if(!target.disposed){target.collisionAppearance=value;target.collisionAppearanceConfigured=true;await target.panel.webview.postMessage({type:'collisionAppearancePreferenceChanged',value})}return;}
    if(session.transferPinned&&session.transferRole==='source'&&!pinnedSourceMessageAllowed(message)){session.panel.webview.postMessage({type:'error',operation:message.type,message:'The pinned AIR Transfer Source is read-only. Copy selected actions to the Destination or exit Transfer.'});return;}
    if(session.transferPinned&&session.transferRole==='source'&&(sourceMutationTypes.has(message.type)||['saveAir','saveAirAs','runtimeDraftSync','saveRuntime','removeRuntime'].includes(message.type))){session.panel.webview.postMessage({type:'error',operation:message.type,message:'The pinned AIR Transfer Source is read-only. Copy selected actions to the Destination or exit Transfer.'});return;}
    if(message.type==='chooseAirCharacterOwner'){
      if(session.transferPinned||session.uiOwner||session.connectedAirBinding)return;
      try { return await chooseAirOwnerInPlace(session); }
      catch(error) { if (!session.disposed) await session.panel.webview.postMessage({type:'error',operation:message.type,message:error.message}); return; }
    }
    if (message.type === require('./viewer_run_options').MESSAGE) {
      try {
        return await require('./viewer_run_options').handle(message, {
          ...airRunContext(session), active: session.panel.active
        }, vscode);
      } catch (error) {
        if (!session.disposed) await vscode.window.showErrorMessage(error.message);
        return false;
      }
    }
    if (message.type === 'airProjectExplorerOpen') {
      try { return await openAirProjectExplorer(session, message); }
      catch (error) { if (!session.disposed) await vscode.window.showInformationMessage(error.message); return false; }
    }
    if (message.type === require('./air_destination_strip').CONTEXT_MESSAGE) {
      try { return await openAirDestinationContext(session, message); }
      catch (error) {
        if (!session.disposed) await vscode.window.showInformationMessage(error.message);
        return false;
      } finally {
        if (message.option === 'right') require('./air_docking_workspace').sectionSettled(session);
      }
    }
    if(message.type===require('./air_destination_strip').OPEN_DEF_MESSAGE){
      try { await require('./air_destination_strip').openOwnerDef(session, message, airCharacterDefDeps(session, true)); }
      catch(error) { if (!session.disposed) await session.panel.webview.postMessage({type:'error',operation:message.type,message:error.message}); }
      return;
    }
    if(message.type===require('./air_destination_strip').OPEN_CODE_MESSAGE){
      try { await require('./air_code_destination').openOwnerCode(session, message, airCharacterDefDeps(session, true)); }
      catch(error) { if (!session.disposed) await session.panel.webview.postMessage({type:'error',operation:message.type,message:error.message}); }
      return;
    }
    if(Object.hasOwn(require('./air_destination_strip').NAVIGATOR_PLACEMENT,message.type)){
      try { await require('./air_code_destination').openOwnerNavigator(session, message, airCharacterDefDeps(session, true)); }
      catch(error) { if (!session.disposed) await session.panel.webview.postMessage({type:'error',operation:message.type,message:error.message}); }
      return;
    }
    if(message.type===require('./air_destination_strip').OPEN_RESOURCES_MESSAGE){
      try {
        const openAlternateAir = (id, defPath) => openConnectedAir({ id }, session, vscode, isClosingOwner, [defPath]);
        await require('./air_resources_destination').openOwnerResources(session, message, airCharacterDefDeps(session, true), openAlternateAir);
      }
      catch(error) { if (!session.disposed) await session.panel.webview.postMessage({type:'error',operation:message.type,message:error.message}); }
      return;
    }
    const reviewedCollisionSource = AIR_COLLISION_SOURCE_REVIEW.get(message.type);
    const writing=sourceMutationTypes.has(message.type)||['viewerAssetHistory','saveRuntime','removeRuntime','runtimeDraftSync','placePushBox','applyCollisionEdit','createLayerAir','useCostumeLayer'].includes(message.type);
    if((writing&&!reviewedCollisionSource)||['openReferences','openCollisionBrowser','openAlignmentLayers','openExactActionUse'].includes(message.type)){
      try { assertAirSelectedOwnerCurrent(session, writing); }
      catch (error) { await session.panel.webview.postMessage({type:'error',operation:message.type,message:error.message}); return; }
    }
    if(message.type==='viewerHistory'&&message.direction==='edit'){const edits=require('./edit_history_controls');edits.followDocument(vscode,session.panel,session.airPath);edits.send(session.panel);return;}
    if(message.type==='viewerAssetHistory'){const result=await requestAirViewerHistory(session,message.direction);if(!result.ok){vscode.window.showErrorMessage(result.reason);return}if(session.disposed||session.unavailable||(Number(session.bindingGeneration)||0)!==result.generation||airPanelKey(session.airPath)!==airPanelKey(result.filename))return;await session.panel.webview.postMessage({type:'model',model:clientModel(session,result.document.getText())});session.panel.reveal(undefined,true);await session.panel.webview.postMessage({type:'assetHistoryApplied',direction:result.direction,changes:[]});return;}
    if (message.type === 'actionSelected') {
      if (!session.transferPinned && message.marksOnly !== true) require('./home_recent').note(session.airPath || airPath, 'air', { group: Number(message.action), frameIndex: Number(message.frameIndex) });
      const marksOnly=message.marksOnly===true,binding=message.browserSelectionBinding;
      if(marksOnly){
        if(session.transferPinned||!binding?.ownerContext||binding.ownerContext!==session.sourceReturnContext||
            binding.sourceFingerprint!==session.lastClientModel?.sourceFingerprint)return;
      }else{
        revokeAirCollisionEditReview(session);
        if (message.action !== session.selectedAction || Number(message.frameIndex) !== session.selectedFrame) session.airTickSelection = null;
        session.selectedAction = Number.isInteger(Number(message.action)) ? Number(message.action) : null;
        session.selectedFrame = Math.max(0, Number(message.frameIndex) || 0);
      }
      session.markedActions = Array.isArray(message.marked) ? message.marked.map(Number).filter(Number.isSafeInteger).slice(0,512) : [];
      session.actionAnchor = message.anchor!==null&&Number.isSafeInteger(Number(message.anchor)) ? Number(message.anchor) : null;
      if(marksOnly)return;
      if(session.transferPinned)session.transferCallbacks?.selectionChanged?.(session.markedActions,session.selectedAction);
      if (message.syncCompanion !== false && !isRightBrowserSelectionOrigin(message.rightBrowserSelectionOrigin)) {
        const exact=viewerCompanionSelectionBinding(session);
        if(exact)require('./air_docking_workspace').selectAction(session.airPath,message.action,message.marked,message.anchor,exact.browserBinding);
      }
      return;
    }
    if (message.type === 'openReferences') { await openBoundAirBrowser(session, { action: Number.isInteger(message.action) ? message.action : null, view: 'references', referenceView: message.referenceView === 'collision' ? 'collision' : 'animations', ownerDef: session.defPath || '', autoFloat: true }); return; }
    if (message.type === 'openCollisionBrowser') { const requestedView = message.view === 'references' ? 'references' : 'collisions'; await openBoundAirBrowser(session, { action: Number.isInteger(message.action) ? message.action : null, elementIndex: Number.isSafeInteger(message.elementIndex) && message.elementIndex >= 0 ? message.elementIndex : 0, collisionGroup: message.collisionGroup === 'clsn2' ? 'clsn2' : 'clsn1', collisionSlot: Number.isSafeInteger(message.collisionSlot) && message.collisionSlot >= 0 ? message.collisionSlot : 0, collisionMode: ['properties', 'transform'].includes(message.collisionMode) ? message.collisionMode : 'inspect', view: requestedView, referenceView: requestedView === 'references' ? 'collision' : undefined, ownerDef: session.defPath || '', autoFloat: true }); return; }
    if (message.type === 'openAlignmentLayers') { await openBoundAirBrowser(session, { action: Number.isInteger(message.action) ? message.action : null, elementIndex: Number.isSafeInteger(message.elementIndex) && message.elementIndex >= 0 ? message.elementIndex : 0, view: 'layers', ownerDef: session.defPath || '', autoFloat: true }); return; }
    if (message.type === 'openExactActionUse') { await openExactActionUseRoute(session, message.route); return; }
    if (message.type === 'savePushOverlay') {
      try { await updateAirPushOverlay(session,message); }
      catch (error) { await session.panel.webview.postMessage({type:'pushOverlayChanged',context:message.context,request:message.request,overlay:message.overlay,error:error.message}); }
      return;
    }
    if (message.type === 'savePushFramePreference') {
      try { await updateAirPushPreference(session, message); }
      catch (error) { await session.panel.webview.postMessage({ type: 'pushPreferencesChanged', request: message.request, context: message.context, error: error.message }); }
      return;
    }
    if (message.type === 'choosePushOwner') {
      try { await chooseAirPushOwner(session); }
      catch (error) { await session.panel.webview.postMessage({ type: 'pushPreferencesChanged', error: error.message }); }
      return;
    }
    if (message.type === 'openPushBoxesBrowser') {
      const scope = airPushOwnerScope(session);
      await openBoundAirBrowser(session, {
        action: message.action, elementIndex: message.elementIndex, ownerDef: scope.ownerDef, view: 'pushboxes', autoFloat: true
      });
      return;
    }
    if (message.type === 'prepareCollisionEdit') {
      await handleAirCollisionEditPrepareMessage(session, message); return;
    }
    if (message.type === 'reviewCollisionEdit') {
      try { const { type, ...request } = message, result = await buildAirCollisionEditReview(session, request); if (!result.stale) await session.panel.webview.postMessage({ type: 'collisionEditReview', ...result }); }
      catch (error) { const request = Number(message.request); if (revokeAirCollisionEditReviewForRequest(session, request)) await session.panel.webview.postMessage({ type: 'collisionEditReview', request, status: 'error', available: false, reason: error.message }); }
      return;
    }
    if (message.type === 'applyReviewedCollisionEdit') {
      await handleAirCollisionEditApplyMessage(session, message); return;
    }
    if (message.type === 'revokeCollisionEditReview') { revokeAirCollisionEditReview(session); return; }
    if (['saveAir','saveAirAs','airToggleFileAutoSave'].includes(message.type)) {
      const filename=session.airPath, leaf=path.basename(filename), panel=session.panel;
      const generation=session.bindingGeneration, owner=session.activeOwner, context=session.sourceReturnContext;
      const ordinary = Boolean(context && !session.transferPinned && airCharacterShell.supports(session));
      const save=message.type==='saveAir', copy=message.type==='saveAirAs';
      const status = (text, document=openAirDocument(filename)) =>
        panel.webview.postMessage({ type:'sourceSaveStatus', state:sourceState(document,leaf), message:text });
      const assertCurrent = () => {
        if (session.disposed || session.unavailable || session.panel!==panel || session.airPath!==filename ||
            session.bindingGeneration!==generation || session.activeOwner!==owner || isClosingFile(filename) ||
            (owner?.defPath && isClosingOwner(owner.defPath)) ||
            (ordinary && (context!==session.sourceReturnContext || message.context!==context ||
              panel.active===false || panel.visible===false))) {
          throw Error('The focused AIR or its owner changed. Reopen the exact AIR and try again.');
        }
        assertAirSelectedOwnerCurrent(session,true);
      };
      if (!save && !copy && !ordinary) return;
      if (session.sourceMutationBusy || session.sourceSaveBusy || ordinary && (session.runtimeBusy || session.collisionEditApplyBusy)) {
        const reason='Wait for the current AIR edit or save to finish.';
        return save ? status(reason) : vscode.window.showInformationMessage(reason);
      }
      session.sourceSaveBusy = true;
      try {
        assertCurrent();
        if (!save && !copy) return await handleLaunchMessage({type:'ikemenToggleAutoSave'},filename,'air',panel);
        const document=await vscode.workspace.openTextDocument(filename);
        assertCurrent();
        if (document.isClosed || airPanelKey(document.fileName)!==airPanelKey(filename)) throw Error('The exact AIR document is unavailable.');
        if (save) {
          const result=await saveSourceDocument(document,leaf);
          return status(result.message,document);
        }
        const sourceVersion=document.version, sourceText=document.getText(), diskIdentity=airReviewedDiskIdentity(filename);
        const sourceDisk=fs.readFileSync(filename), sourceDiskHash=crypto.createHash('sha256').update(sourceDisk).digest('hex');
        const bom=sourceDisk.length>=3 && sourceDisk[0]===0xef && sourceDisk[1]===0xbb && sourceDisk[2]===0xbf;
        const target=await vscode.window.showSaveDialog({
          title:ordinary ? `Save a copy of ${filename}` : `Save ${leaf} As`,
          saveLabel:'Save AIR Copy',
          defaultUri:vscode.Uri.file(path.join(path.dirname(filename),path.basename(filename,'.air')+' copy.air')),
          filters:{'IKEMEN/MUGEN animations':['air']}
        });
        if (!target) return;
        assertCurrent();
        if (document.isClosed || document.version!==sourceVersion || document.getText()!==sourceText ||
            airReviewedDiskIdentity(filename)!==diskIdentity ||
            crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex')!==sourceDiskHash ||
            airReviewedDiskIdentity(filename)!==diskIdentity) {
          throw Error('The focused AIR changed while Save As was open. Nothing was copied. Try again.');
        }
        saveAirCopy(target.fsPath,sourceText,bom,fs,optionsFromConfig(vscode,target.fsPath,'save-air-copy',{journalRoot:path.dirname(target.fsPath)}));
        return vscode.window.showInformationMessage(`Saved AIR copy of ${leaf}: ${target.fsPath}`);
      } catch (error) {
        if (!session.disposed && session.bindingGeneration===generation && session.airPath===filename) {
          if (save) return status(`${leaf} could not be saved: ${error.message}`);
          return vscode.window.showWarningMessage(error.message);
        }
      } finally { session.sourceSaveBusy=false; }
    }
    const sourceMutation = sourceMutationTypes.has(message.type);
    if (sourceMutation && message.type !== 'reviewAirTickEdit' && currentAirTickMode(session)) {
      return session.panel.webview.postMessage({ type: 'error', operation: message.type, message: 'Switch to Traditional timing for that AIR source edit.' });
    }
    if (message.type === 'reviewAirTickEdit' && (session.collisionEditApplyBusy || session.collisionEditReviewRequest != null)) {
      return session.panel.webview.postMessage({ type: 'error', operation: message.type, selectionId: message.selectionId, message: 'Finish or cancel the active collision review before editing a tick.' });
    }
    if (sourceMutation && (session.sourceMutationBusy || session.sourceSaveBusy)) return session.panel.webview.postMessage({ type: 'error', operation: message.type, ...(message.type === 'reviewAirTickEdit' ? { selectionId: message.selectionId } : {}), message: 'Wait for the current AIR edit or save to finish.' });
    if (sourceMutation) {
      if (!reviewedCollisionSource) revokeAirCollisionEditReview(session);
      session.sourceMutationBusy = true;
    }
    try {
      if (reviewedCollisionSource) {
        try { await reviewAirCollisionSource(session, message); }
        catch (error) {
          if (!session.disposed) void vscode.window.showWarningMessage('AIR ' + reviewedCollisionSource + ': ' + error.message);
        }
        return;
      }
      if (message.type === 'reviewAirTickEdit') {
        session.airTickReviewBusy = true;
        try {
          const result = await reviewAirTickEdit(session, message);
          await session.panel.webview.postMessage({ type: 'airTickEditResult', selectionId: message.selectionId, ...result });
        } finally { session.airTickReviewBusy = false; }
        return;
      }
      if (message.type === 'runtimeDraftSync') {
        revokeAirCollisionEditReview(session);
        if (airPanelKey(String(message.airPath || '')) !== airPanelKey(session.airPath)) return;
        try { await runtimeDraftStore.sync(session.airPath, message.entries); }
        catch (error) { vscode.window.showWarningMessage('The AIR frame-plan draft remains in this view but could not be stored for reopening: ' + error.message); }
        return;
      }
      if (message.type === require('./viewer_roster').MESSAGE) {
        const filename = session.airPath, generation = session.bindingGeneration;
        return handleLaunchMessage(message, filename, 'air', session.panel, {
          roster: !session.transferPinned && session.sourceKind !== 'stage',
          rosterContext: {
            owner: () => session.activeOwner, owners: () => session.ownerDefs || [], closing: isClosingOwner,
            current: () => !session.disposed && !session.unavailable && session.bindingGeneration === generation &&
              session.airPath === filename && openPanels.hasValue(airPanelKey(filename), session)
          }
        });
      }
      if (await handleLaunchMessage(message, session.airPath, 'air', session?.panel, {airFileGroup:!session.transferPinned && airCharacterShell.supports(session)})) return;
      if (message.type === 'convertCollision') { const result = await applyCollisionConversion(session, message); await session.panel.webview.postMessage({ type: 'collisionConversionResult', ...result }); return; }
      if (message.type === 'copyPreviousCollisions') { const result = await copyPreviousFrameCollisions(session, message); await session.panel.webview.postMessage({ type: 'copyPreviousCollisionsResult', ...result }); return; }
      if (message.type === 'collisionClipboardMutation') { const result = await mutateCollisionClipboard(session, message); await session.panel.webview.postMessage({ type: 'collisionClipboardMutationResult', ...result }); return; }
      if (message.type === 'collisionNudgeMutation') { const result = await mutateCollisionNudge(session, message); await session.panel.webview.postMessage({ type: 'collisionNudgeMutationResult', ...result }); return; }
      if (message.type === 'gifToAir') { await importGifToAir(session, message.action); return; }
      if (message.type === 'configureExperience') { await vscode.commands.executeCommand('ikemen.experience.configure', vscode.Uri.file(session.airPath)); const document = vscode.workspace.textDocuments.find((item) => path.resolve(item.fileName) === path.resolve(session.airPath)) || await vscode.workspace.openTextDocument(session.airPath); session.panel.webview.html = viewerHtml(clientModel(session, document.getText()), session); return; }
      if (message.type === 'setPreviewPalette') { if (!['screen','group'].includes(message.scope)) throw Error('Unknown palette preview scope.'); const preferences = message.paletteIndex === null ? (message.scope === 'screen' ? clearScreenPreviewPreference(session.archive, session.sffPath, 'air') : clearGroupPreviewPreference(session.archive, session.sffPath, 'air', Number(message.group))) : savePreviewPreference(session.archive, session.sffPath, 'air', message.scope, Number(message.paletteIndex), Number(message.group)); session.panel.webview.postMessage({ type: 'palettePreviewChanged', preferences }); return; }
      if (message.type === 'clearGroupPreviewPalette') { const preferences = clearGroupPreviewPreference(session.archive, session.sffPath, 'air', Number(message.group)); session.panel.webview.postMessage({ type: 'palettePreviewChanged', preferences }); return; }
      if (require('./air_animation_export').TYPES.has(message.type)) { try { await require('./air_animation_export').handle({ session, message, vscode, context: airExtensionContext }); } catch(error) { session.animatedExport=null; await session.panel.webview.postMessage({type:'animatedAirExportError',requestId:message.requestId,message:error.message}); } return; }
      if (message.type === 'exportActionSequence') {
        if (!session.sffPath || !fs.existsSync(session.sffPath)) throw new Error('The selected AIR has no available connected SFF to export.');
        const document = await vscode.workspace.openTextDocument(session.airPath);
        if (document.isDirty) throw new Error('Save the AIR before exporting an animation sequence so the manifest can certify the exact source file.');
        const prepared = await prepareAirActionSequenceSources({ fs, airPath: session.airPath, sffPath: session.sffPath, action: message.action, sourceFingerprint: message.sourceFingerprint, currentAction: () => session.selectedAction, chooseDestination: async () => (await vscode.window.showOpenDialog({ title: `Choose parent folder for Action ${message.action} PNG sequence`, openLabel: 'Export Here', canSelectFiles: false, canSelectFolders: true, canSelectMany: false }))?.[0]?.fsPath || null });
        if (!prepared) return;
        const currentDocument = await vscode.workspace.openTextDocument(session.airPath); if (currentDocument.isDirty) throw new Error('The AIR changed while choosing the export folder. Save it and reopen the export.');
        const destination = path.join(prepared.chosen, `${path.parse(session.airPath).name}_action_${message.action}_png_sequence`), paletteIndex = Number.isInteger(message.paletteIndex) ? message.paletteIndex : null;
        const plan = planAirActionSequence(fs, { action: prepared.action, archive: prepared.archive, destination, airPath: session.airPath, sffPath: session.sffPath, airHash: hash(prepared.airBytes), sffHash: hash(prepared.sffBytes), paletteForGroup: () => Number.isInteger(paletteIndex) ? paletteIndex : null });
        const summary = plan.manifest.summary, answer = await vscode.window.showWarningMessage(`Export Action ${message.action} as ${plan.manifest.action.elementCount} ordered PNG element(s)?`, { modal: true, detail: `Drawable sprites: ${summary.drawable}\nBlank elements: ${summary.blank}\nMissing sprites: ${summary.missing}\nAmbiguous duplicate sprite identities: ${summary.ambiguous}\nOutput: ${destination}\n\nBlank, missing, or ambiguous elements receive transparent placeholder PNGs and remain explicitly labeled in the manifest. Timing, LoopStart, offsets, flags, sprite identities, palette choice, and exact AIR/connected-SFF hashes are retained. Existing files are never replaced. AIR and SFF files will not change.` }, 'Export PNG Sequence');
        if (answer !== 'Export PNG Sequence') return;
        const result = executeAirActionSequence(fs, plan);
        vscode.window.showInformationMessage(`Exported Action ${message.action}: ${plan.manifest.action.elementCount} PNG element(s) and provenance manifest to ${result.destination}.`); return;
      }
      if (message.type === 'exportPreview') {
        const suffix = `action_${Number(message.action) || 0}_element_${Number(message.element) || 1}_proof.png`, target = await vscode.window.showSaveDialog({ title: 'Export non-destructive AIR proof preview', defaultUri: vscode.Uri.file(path.join(path.dirname(session.airPath), `${path.parse(session.airPath).name}_${suffix}`)), filters: { PNG: ['png'] } });
        if (!target) return;
        const match = String(message.dataUri || '').match(/^data:image\/png;base64,(.+)$/); if (!match) throw new Error('The AIR canvas did not provide valid PNG data.');
        await vscode.workspace.fs.writeFile(target, Buffer.from(match[1], 'base64')); vscode.window.showInformationMessage('Exported AIR proof preview. AIR, SFF, palettes, and collision data were not changed.'); return;
      }
      if (message.type === 'palFxPreview') {
        const document = await vscode.workspace.openTextDocument(session.airPath);
        const text = document.getText();
        if (message.sourceFingerprint !== airBatchScope.sourceFingerprint(text)) throw Error('The AIR changed. Refresh the animation and open PalFX again.');
        const action = parseAir(text).find(item => item.number === message.action);
        if (!action || !action.frames[message.frameIndex] || !session.sffPath) throw Error('Select an AIR element and attach its SFF before previewing PalFX.');
        const paletteForGroup = (group, element) => {
          const index = element === message.frameIndex ? message.elementPalette : message.palettes?.[group];
          return Number.isInteger(index) && session.archive.palettes[index] ? index : null;
        };
        const archive=session.archive, byKey=session.byKey;
        const frames=action.frames.map((frame,element)=>{
          const sprite=byKey.get(frame.group+','+frame.index), flags=String(frame.flags||'');
          return {group:frame.group,index:frame.index,palette:paletteForGroup(frame.group,element),x:frame.x,y:frame.y,angle:frame.angle,blend:frame.blend,
            scaleX:frame.scaleX*(flags.includes('H')?-1:1),scaleY:frame.scaleY*(flags.includes('V')?-1:1),
            ticks:Math.max(1,frame.time),hold:frame.rawTime===-1,missing:!sprite,
            width:sprite?.width||0,height:sprite?.height||0,axisX:sprite?.axisX||0,axisY:sprite?.axisY||0};
        });
        return vscode.commands.executeCommand('zss.openPalFxEditor', document.uri, {airPreview:{
          label:path.basename(session.airPath)+' · Action '+action.number,frames,loopStart:action.loopStart,frameIndex:message.frameIndex,
          imageFor(index){
            const frame=frames[index],sprite=byKey.get(frame.group+','+frame.index);
            return sprite?spriteDataUri(archive,sprite,paletteForGroup(frame.group,index)):null;
          }
        }});
      }
      if (message.type === 'shaderPreview') {
        const document = await vscode.workspace.openTextDocument(session.airPath);
        await vscode.commands.executeCommand('ikemen.shader.openWorkshop', shaderAirCommandOptions(session, document.getText(), message.action, message.frameIndex, message.palettes));
        return;
      }
      if (message.type === 'useTimedEffect') {
        if (session.transferPinned || session.sourceKind === 'stage') return;
        require('./air_preview_layers').validateBinding(session.airPath, session.sffPath, message);
        await require('./air_explod_effect_workspace').openAirEffect({ownerDefs:session.ownerDefs,airPath:session.airPath,composition:message.value,action:message.action});
        return;
      }
      if (message.type === 'reviewExistingLayer') {
        require('./air_preview_layers').validateBinding(session.airPath, session.sffPath, message);
        await vscode.commands.executeCommand('ikemen.links.show', {fsPath:session.airPath,ownerDef:session.defPath||undefined,reviewLayer:true,loadBank:true});
        return;
      }
      if (message.type === 'setLinkedElementException') {
        require('./air_preview_layers').validateBinding(session.airPath,session.sffPath,message);
        const document=await vscode.workspace.openTextDocument(session.airPath);
        const text=require('./air_linked_layer_edit').setElementException(document.getText(),message);
        const current=await replaceAirDocument(session,text);
        await autoSaveAirDocument(session,current);
        return;
      }
      if (message.type === 'useCostumeLayer' || message.type === 'createLayerAir') {
        if (session.transferPinned) return;
        require('./air_preview_layers').validateBinding(session.airPath, session.sffPath, message);
        const composition = require('./preview_layers_model').normalizePreviewLayers(message.value);
        await require('./costume_explod_workspace').openCostumeLayer({airOnly:message.type === 'createLayerAir', ownerDefs:session.activeOwner?[session.activeOwner.defPath]:session.ownerDefs, airPath:session.airPath, sffPath:session.sffPath,
          sprites:session.archive?.sprites || [], composition, action:message.action});
        return;
      }
      if(message.type==='orderCharacterLayers'){
        if(session.transferPinned)return;
        require('./air_preview_layers').validateBinding(session.airPath,session.sffPath,message);
        const { orderFocus } = message, { panel } = session;
        const isCurrent = orderFocus === undefined ? undefined : claimAirLayerOrder(session, orderFocus, message.frame);
        if (orderFocus !== undefined && !isCurrent) return;
        const outcome = await require('./shared_character_layers').reorder(vscode,panel,session.sffPath,message,isCurrent);
        if (orderFocus && outcome && panel.active && panel.visible && isCurrent()) {
          await panel.webview.postMessage({type:'characterLayerOrderFinished',outcome,orderFocus});
        }
        return;
      }
      if (message.type === 'savePreviewLayers') {
        require('./air_preview_layers').validateBinding(session.airPath,session.sffPath,message);
        const value = require('./preview_layers_model').normalizePreviewLayers(message.value);
        require('./preview_layers_store').savePreviewLayers(session.airPath, 'air', value, vscode.workspace.getWorkspaceFolder?.(vscode.Uri.file(session.airPath))?.uri.fsPath);
        if(!session.transferPinned)require('./shared_character_layers').saveChanges(session.panel,session.sffPath,value,message.bankEdits);
        return;
      }
      if (message.type === 'previewLayerFrame') {
        require('./air_preview_layers').validateBinding(session.airPath,session.sffPath,message);
        const group = Number(message.frame?.group), index = Number(message.frame?.index);
        if (!Number.isSafeInteger(group) || !Number.isSafeInteger(index)) return;
        const sprite = session.byKey.get(`${group},${index}`), palette = Number.isInteger(message.paletteIndex) ? message.paletteIndex : null;
        const item = sprite ? { sprite: { axisX: sprite.axisX, axisY: sprite.axisY }, dataUri: spriteDataUri(session.archive, sprite, palette), paletteEvidence:require('./air_preview_layers').paletteEvidence(session.archive,sprite,palette) } : null;
        await session.panel.webview.postMessage({ type: 'previewLayerImage', requestId: message.requestId, key: String(message.key), item }); return;
      }
      if (message.type === 'tickOnionFrame') {
        const reply = require('./air_tick_onion').spriteReply(session, message, spriteDataUri);
        await session.panel.webview.postMessage(reply); return;
      }
      if (message.type === 'frame') {
        const renderer = message.navigationSelection?.renderer;
        const currentRenderer = () => renderer ? airViewerRenderer.currentIdentity(session, renderer) : !session.airRenderer?.current;
        if (!currentRenderer()) return;
        require('./air_source_return').recordAirReturnFrame(session,message);
        const document = message.onion ? await vscode.workspace.openTextDocument(session.airPath) : null;
        if (!currentRenderer()) return;
        let onion = { layers: [] }, onionWarning = '';
        if (message.onion) { try { onion = airOnionSkin.snapshot(document.getText(), message.onion); } catch (error) { onionWarning = 'Element onion unavailable: ' + error.message; } }
        const wanted = [
          ...onion.layers.map((frame) => ({ slot: `onion:${frame.relative}`, group: frame.group, index: frame.index, order: -100 + frame.relative, onion: true, opacity: frame.opacity, relative: frame.relative, frame })),
          { slot: 0, group: message.frame.group, index: message.frame.index, order: 0 },
          ...(message.layers || []).map((layer) => ({ slot: layer.slot, group: message.frame.group + layer.bank * 10000, index: message.frame.index, order: layer.order }))
        ];
        const items = wanted.map((item) => { const sprite = session.byKey.get(`${item.group},${item.index}`), palette = message.followSpritePalette===true&&item.slot!==0?null:Number.isInteger(message.paletteIndex) ? message.paletteIndex : null; return sprite && { ...item, cacheKey: `${item.group},${item.index}:p${palette === null ? 'sprite' : palette}`, sprite: { axisX: sprite.axisX, axisY: sprite.axisY }, dataUri: spriteDataUri(session.archive, sprite, palette), paletteEvidence:require('./air_preview_layers').paletteEvidence(session.archive,sprite,palette) }; }).filter(Boolean);
        session.panel.webview.postMessage({ type: 'images', requestId: message.requestId, items, onionWarning }); return;
      }
      if (message.type === 'thumbnails') {
        const items = (message.frames || []).map((frame, index) => { const sprite = session.byKey.get(`${frame.group},${frame.index}`); return sprite && { frame: index, dataUri: spriteDataUri(session.archive, sprite, Number.isInteger(frame.paletteIndex) ? frame.paletteIndex : null) }; }).filter(Boolean);
        session.panel.webview.postMessage({ type: 'thumbnails', paletteGeneration: message.paletteGeneration, actionNumber: message.actionNumber, items }); return;
      }
      if (message.type === 'actionThumbnails') {
        const items = (message.actions || []).map((action) => { const frame = (action.frames || []).find((candidate) => candidate.group >= 0 && session.byKey.has(`${candidate.group},${candidate.index}`)); const sprite = frame && session.byKey.get(`${frame.group},${frame.index}`); return sprite && { action: Number(action.number), dataUri: spriteDataUri(session.archive, sprite, Number.isInteger(frame.paletteIndex) ? frame.paletteIndex : Number.isInteger(message.paletteIndex) ? message.paletteIndex : null) }; }).filter(Boolean);
        session.panel.webview.postMessage({ type: 'actionThumbnails', paletteGeneration: message.paletteGeneration, items }); return;
      }
      if (message.type === 'batchClsn2') {
        if (!batchService) throw new Error('The shared AIR Clsn2 batch service is unavailable. Reload IKEMaker and try again.');
        const source = await batchService.visualSource(session, message);
        source.session.refreshAfterClsn2 = async (document, selection) => {
          await session.panel.webview.postMessage({ type: 'model', model: clientModel(session, document.getText()) });
          await session.panel.webview.postMessage({ type: 'selectAction', ...selection });
        };
        await batchService.run(source); return;
      }
      if (message.type === 'updateFrame') {
        const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document);
        const linked = require('./air_linked_layer_edit').propagateFrame(baseline.text, message, message.linkedScope, linkedAirComposition(session));
        const current = await replaceAirDocument(session, linked.text, { document, ...baseline, pushPoseMappings: [{ action: Number(message.action) }] });
        await finishFrameEdit(session, current, { action: Number(message.action), frameIndex: Number(message.frameIndex), status: `Frame values applied to the open AIR document${linked.paired.length ? ` and ${linked.paired.length} exact generated layer pair(s)` : ''}—not saved to disk yet. Auto Save follows separately; VS Code Undo is available.` }); return;
      }
      if (message.type === 'updateFrameDirectives') {
        const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document);
        const linked = require('./air_linked_layer_edit').propagateDirectives(baseline.text, message, message.linkedScope, linkedAirComposition(session));
        const current = await replaceAirDocument(session, linked.text, { document, ...baseline, pushPoseMappings: [{ action: Number(message.action) }] });
        await finishFrameEdit(session, current, { action: Number(message.action), frameIndex: Number(message.frameIndex), status: 'Loop and interpolation directives applied to the open AIR document—not saved to disk yet. Auto Save follows separately; VS Code Undo is available.' }); return;
      }
      if (message.type === 'batchFrameProperties') {
        const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document), selection = resolveFrameBatchTargets(session, baseline.text, message.batchTokens);
        const property = await vscode.window.showQuickPick(Object.entries(airFramePropertyBatch.PROPERTIES).map(([id, spec]) => ({ label: spec.label, description: id, id, modes: spec.modes })), { title: `Batch edit Action ${selection.action} · ${selection.frameIndices.length} marked element(s)`, placeHolder: 'Choose the one property to change' });
        if (!property) return;
        const mode = property.modes.length === 1 ? property.modes[0] : (await vscode.window.showQuickPick(property.modes.map((id) => ({ label: id === 'set' ? 'Set the same value' : id === 'add' ? 'Add a relative amount' : 'Multiply existing values', id })), { title: `${property.label} operation` }))?.id;
        if (!mode) return;
        let validationMessage = '';
        const value = await vscode.window.showInputBox({ title: `${property.label} · ${mode} · Action ${selection.action}`, prompt: `Targets: Action ${selection.action}, elements ${selection.frameIndices.map((index) => index + 1).join(', ')}. This value is reviewed before any AIR text changes.`, ignoreFocusOut: true, validateInput: (input) => { try { airFramePropertyBatch.review(baseline.text, { action: selection.action, frameIndices: selection.frameIndices, property: property.id, mode, value: input }); validationMessage = ''; return undefined; } catch (error) { validationMessage = error.message; return error.message; } } });
        if (value === undefined) return;
        if (validationMessage) throw new Error(validationMessage);
        const plan = airFramePropertyBatch.review(baseline.text, { action: selection.action, frameIndices: selection.frameIndices, property: property.id, mode, value });
        const sample = plan.changes.slice(0, 8).map((item) => `Element ${item.element} (${item.sprite.join(',')}): ${String(item.before) || '(empty)'} → ${String(item.after) || '(empty)'}`), omitted = plan.changes.length - sample.length;
        const targetList = selection.frameIndices.slice(0, 32).map((index) => index + 1).join(', '), targetOmitted = selection.frameIndices.length - Math.min(32, selection.frameIndices.length);
        const answer = await vscode.window.showWarningMessage(`Apply ${property.label} to Action ${plan.action} · ${plan.changes.length} marked element(s)?`, { modal: true, detail: `Exact target: Action ${plan.action}; elements ${targetList}${targetOmitted > 0 ? ` …plus ${targetOmitted} more` : ''}.\n\n${sample.join('\n')}${omitted > 0 ? `\n…plus ${omitted} more.` : ''}\n\nOnly the chosen frame-line field changes. LoopStart, interpolation, collision blocks, comments, and line endings remain intact. One VS Code Undo restores the edit; Auto Save remains unchanged.` }, 'Apply Batch Property');
        if (answer !== 'Apply Batch Property') return;
        const current = await vscode.workspace.openTextDocument(session.airPath), currentBaseline = actionMutationBaseline(current), updated = airFramePropertyBatch.applyReviewed(currentBaseline.text, plan);
        const output=message.linkedScope==='paired-frame'?require('./air_linked_layer_edit').propagateFrameBatch(currentBaseline.text,updated,selection.action,selection.frameIndices,linkedAirComposition(session)).text:updated;
        const applied = await replaceAirDocument(session, output, { document: current, ...currentBaseline });
        await finishFrameEdit(session, applied, { action: plan.action, frameIndex: Number(message.frameIndex), status: `${property.label} applied to Action ${plan.action} · ${plan.changes.length} marked element(s)—not saved to disk yet. VS Code Undo is available.` }); return;
      }
      if(message.type==='applyOverlaySourceProperties'){return require('./air_layer_transform_apply').handle({session,message,vscode,loadLayers:()=>require('./preview_layers_store').loadPreviewLayers(session.airPath,'air',vscode.workspace.getWorkspaceFolder?.(vscode.Uri.file(session.airPath))?.uri.fsPath),baseline:actionMutationBaseline,requireBaseline:requireActionMutationBaseline,frameToken:frameBatchToken,reviewSequence:reviewedFramePropertySequence,replace:replaceAirDocument,finish:finishFrameEdit});}
      if (message.type === 'applyFollowingFrameProperties') {
        const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document);
        const selection = resolveFrameBatchTargets(session, baseline.text, message.batchTokens, message);
        const properties = Array.isArray(message.properties) ? message.properties : [], allowed = new Set(['x','y','time','flags','blend','scaleX','scaleY','angle']);
        if (!properties.length || properties.length > 2 || properties.some((item) => !item || !allowed.has(item.property)) || new Set(properties.map((item) => item.property)).size !== properties.length) throw new Error('The forward frame-property request is invalid.');
        const requests = properties.map((item) => ({ action: selection.action, frameIndices: selection.frameIndices, property: item.property, mode: message.mode||'set', value: item.value }));
        const preview = reviewedFramePropertySequence(baseline.text, requests), labels = preview.plans.map((plan) => airFramePropertyBatch.PROPERTIES[plan.property].label), elements = selection.frameIndices.map((index) => index + 1);
        const answer = await vscode.window.showWarningMessage(`Apply ${labels.join(' and ')} to ${elements.length} following frame${elements.length === 1 ? '' : 's'}?`, { modal: true, detail: `Operation: ${String(message.mode||'set')}. Values: ${properties.map(item=>item.property+' = '+item.value).join(', ')}.\n\nAction ${selection.action}; elements ${elements.slice(0,32).join(', ')}${elements.length > 32 ? ` …plus ${elements.length - 32} more` : ''}.\n\nThe selected frame supplies the displayed value but is not rewritten. Only following frame-line fields change. LoopStart, interpolation, collision blocks, comments, and line endings remain intact. One VS Code Undo restores the edit.` }, 'Apply to Following Frames');
        if (answer !== 'Apply to Following Frames') return;
        const current = await vscode.workspace.openTextDocument(session.airPath); requireActionMutationBaseline(current, baseline);
        if (session.selectedAction !== selection.action) throw new Error('The selected AIR Action changed during review. Nothing was applied.');
        const output=message.linkedScope==='paired-frame'?require('./air_linked_layer_edit').propagateFrameBatch(baseline.text,preview.output,selection.action,selection.frameIndices,linkedAirComposition(session)).text:preview.output;
        const applied = await replaceAirDocument(session, output, { document: current, ...baseline });
        await finishFrameEdit(session, applied, { action: selection.action, frameIndex: Number(message.frameIndex), status: `${labels.join(' and ')} applied to ${elements.length} following frame(s)—not saved to disk yet. VS Code Undo is available.` }); return;
      }
      if (message.type === 'alignActions') {
        const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document), parsed = parseAir(baseline.text), requested = [...new Set((message.actions || []).map(Number))];
        if (!requested.length || requested.length > 256 || requested.some((number) => !Number.isSafeInteger(number))) throw new Error('Select between 1 and 256 authored animations to align.');
        const actions = requested.map((number) => { const matches = parsed.filter((item) => item.number === number); if (matches.length !== 1 || matches[0].readOnly) throw new Error(`Action ${number} is missing, duplicated, or read-only.`); return matches[0]; });
        const total = actions.reduce((sum, item) => sum + item.frames.length, 0); if (total > 4096) throw new Error('Alignment is limited to 4,096 total animation elements per reviewed operation.');
        const x = Number(message.x), y = Number(message.y); if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw new Error('Alignment X and Y offsets must be whole numbers.');
        const requests = []; for (const item of actions) { const frameIndices = item.frames.map((_, index) => index); requests.push({ action:item.number, frameIndices, property:'x', mode:'add', value:x }, { action:item.number, frameIndices, property:'y', mode:'add', value:y }); }
        const preview = reviewedFramePropertySequence(baseline.text, requests), answer = await vscode.window.showWarningMessage(`Offset ${actions.length} animation${actions.length === 1 ? '' : 's'} by X ${x}, Y ${y}?`, { modal:true, detail:`Actions: ${actions.map((item) => item.number).join(', ')}\nElements: ${total}\n\nEvery selected animation element receives the relative axis offset. Collision coordinates remain AIR-axis-relative and are not rewritten. One VS Code Undo restores the complete alignment operation.` }, 'Apply Alignment');
        if (answer !== 'Apply Alignment') return;
        const current = await vscode.workspace.openTextDocument(session.airPath); requireActionMutationBaseline(current, baseline);
        const applied = await replaceAirDocument(session, preview.output, { document: current, ...baseline });
        await finishFrameEdit(session, applied, { action: Number(message.actions[0]), frameIndex: 0, status: `Aligned ${actions.length} animation(s), ${total} element(s)—not saved to disk yet. VS Code Undo is available.` }); return;
      }
      if (message.type === 'splitElement') {
        const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document);
        const patch = require('./air_element_split').splitElementPatch(baseline.text, message);
        const frames = parseAir(baseline.text).find(item => item.number === patch.action).frames;
        const blockers = frames.flatMap((_, index) => index >= message.frameIndex ? frameMoveBlockers(session, patch.action, index, index) : []);
        if (blockers.length) throw Error('Split is blocked by element-indexed plans: ' + [...new Set(blockers)].join('; '));
        const answer = await vscode.window.showWarningMessage(`Split Action ${patch.action} element ${message.frameIndex + 1} into ${message.firstTicks} and ${frames[message.frameIndex].rawTime - message.firstTicks} ticks?`, { modal: true, detail: 'Sprite properties and collision boxes repeat in both elements. Total duration is unchanged. LoopStart stays on the first element. Elements after the split are renumbered. CNS/ZSS AnimElem, AnimElemTime, AnimElemNo and ChangeAnim elem references may now target a different element; review those source references separately. They are not rewritten. One VS Code Undo restores the original. Configured Auto Save applies.' }, 'Split Element');
        if (answer !== 'Split Element') { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return; }
        const current = await vscode.workspace.openTextDocument(session.airPath); requireActionMutationBaseline(current, baseline);
        const changedPlans = frames.flatMap((_, index) => index >= message.frameIndex ? frameMoveBlockers(session, patch.action, index, index) : []);
        if (changedPlans.length) throw Error('Element-indexed plans changed during split review. Nothing was written.');
        const pushPoseMappings = [{ action: patch.action, insertAfter: message.frameIndex + 1 }];
        if (message.linkedScope === 'paired-frame') {
          const linked=require('./air_linked_layer_edit').propagateStructure(current.getText(),message,message.linkedScope,session.archive?.sprites,linkedAirComposition(session));
          await replaceAirDocument(session,linked.text,{document:current,...baseline,pushPoseMappings});
          await session.panel.webview.postMessage({type:'frameMoveApplied',actionRequestId:message.actionRequestId,action:patch.action,from:message.frameIndex,to:message.frameIndex,wasMarked:false,status:`Element split with ${linked.paired.length} exact generated layer pair(s). Review AnimElem references.`});
          await autoSaveAirDocument(session,current);return;
        }
        await applyActionMutation(session, current, [patch], { completionType: 'frameMoveApplied', actionRequestId: message.actionRequestId, pushPoseMappings, action: patch.action, from: message.frameIndex, to: message.frameIndex, wasMarked: false, status: 'Element split with total duration preserved. Later element numbers changed; review AnimElem references. VS Code Undo is available.' });
        await autoSaveAirDocument(session, current); return;
      }
      if (message.type === 'editActionIdentity') { await require('./air_action_identity').handle({session,message,vscode,actionMutationBaseline,requireActionMutationBaseline,applyActionMutation}); return; }
      if (message.type === 'copyAirFrames' || message.type === 'pasteAirFrames') { await require('./air_frame_clipboard').handle({session,message,vscode,actionMutationBaseline,requireActionMutationBaseline,applyActionMutation}); return; }
      if (message.type === 'copyPinnedCollisions' || message.type === 'reviewCollisionCleanup' || message.type === 'reviewSuggestedNames') { await require('./air_authoring_review').handle({ session, message, vscode, context: airExtensionContext, actionMutationBaseline, requireActionMutationBaseline, applyActionMutation }); return; }
      if (message.type === 'bulkImportActions' || message.type === 'bulkExportActions') {
        const uiOwnerHash = session.lastClientModel?.uiOwnerHash;
        let sffIdentity;
        const assertProjectImportOwner = () => {
          if (isClosingFile(session.airPath) || isClosingOwner(session.defPath)) throw new Error('The destination AIR or its DEF is closing.');
          if (session.uiOwner) {
            if (savedUiAirBinding(session)?.uiOwnerHash !== uiOwnerHash || !uiOwnerHash) {
              throw new Error('The destination screenpack DEF changed during project import.');
            }
          } else if (session.connectedAirBinding) {
            const parent = session.connectedAirBinding.ownerDef;
            const owner = resolveAirCharacterFiles(session.airPath, session.ownerDefs, {}, session.connectedAirBinding);
            if (!owner || owner.defPath !== session.defPath || owner.defHash !== session.activeOwner?.defHash ||
                owner.sffPath !== session.sffPath || parent && (isClosingOwner(parent) || airLiveDocument(parent)?.isDirty)) {
              throw new Error('The destination connected AIR owner changed during project import.');
            }
          } else assertAirSelectedOwnerCurrent(session, true);
          if (session.sffPath && session.archive) {
            const identity = airReviewedDiskIdentity(session.sffPath);
            sffIdentity ??= identity;
            if (identity !== sffIdentity || isClosingFile(session.sffPath)) {
              throw new Error('The destination SFF changed during project import. Review the sprite dependencies again.');
            }
          }
        };
        await require('./air_bulk_actions').handle({
          session, message, vscode, fs, actionMutationBaseline, requireActionMutationBaseline,
          applyActionMutation, autoSaveAirDocument, assertProjectImportOwner
        });
        return;
      }
      if (message.type === 'insertFrame') {
        const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document), next = Number(message.frameIndex) + 1;
        if (message.linkedScope === 'paired-frame' && message.copy === false) {
          const mappingPairs=require('./air_linked_layer_edit').pairs(document.getText(),Number(message.action)).filter(item=>item.marker.source==='mapping');
          message.layerTargets={};
          for(const pair of mappingPairs){
            const answer=await vscode.window.showInputBox({title:`Mapped sprite for paired Action ${pair.number}`,prompt:'Enter group,index for the new layer element, or - for an explicit blank.',value:'-',validateInput:value=>value.trim()==='-'||/^\d+\s*,\s*\d+$/.test(value)?undefined:'Enter group,index or -.'});
            if(answer===undefined)return;
            message.layerTargets[String(pair.number)]=answer.trim()==='-'?null:answer.split(',').map(value=>Number(value.trim()));
          }
        }
        const linked = require('./air_linked_layer_edit').propagateStructure(baseline.text, message, message.linkedScope, session.archive?.sprites,linkedAirComposition(session));
        const current = await replaceAirDocument(session, linked.text, { document, ...baseline, pushPoseMappings: [{ action: Number(message.action), insertAfter: next }] });
        await finishFrameEdit(session, current, { action: Number(message.action), frameIndex: next, status: message.copy === false ? 'Added a new frame to the open AIR document—not saved to disk yet. Auto Save follows separately.' : 'Duplicated the selected frame in the open AIR document—not saved to disk yet. Auto Save follows separately.' }); return;
      }
      if (message.type === 'deleteFrame') {
        const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document);
        const linked = require('./air_linked_layer_edit').propagateStructure(baseline.text, message, message.linkedScope, session.archive?.sprites,linkedAirComposition(session));
        const current = await replaceAirDocument(session, linked.text, { document, ...baseline, pushPoseMappings: [{ action: Number(message.action), deleteElement: Number(message.frameIndex) + 1 }] });
        await finishFrameEdit(session, current, { action: Number(message.action), frameIndex: Math.max(0, Number(message.frameIndex) - 1), status: 'Deleted the frame and its explicit collision blocks from the open AIR document—not saved to disk yet. Auto Save follows separately; VS Code Undo is available.' }); return;
      }
      if (message.type === 'moveFrameBlock') {
        const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document);
        const preview = moveFrameBlockPatch(baseline.text, message);
        const blockers = [...new Set(preview.changedPositions.flatMap(position => frameMoveBlockers(session, preview.action, position, position)))];
        if (blockers.length) throw new Error(`AIR element movement is blocked by ${blockers.join('; ')}. Review that element-indexed plan before moving frames.`);
        const implications = [preview.loopStartBefore === null ? '' : `LoopStart moves from element ${preview.loopStartBefore + 1} to ${preview.loopStartAfter + 1}.`, preview.holdBefore !== preview.holdAfter ? `The first -1 hold moves from element ${preview.holdBefore + 1} to ${preview.holdAfter + 1}; reachable playback changes. Timing values are unchanged.` : '', preview.interpolationCount ? `${preview.interpolationCount} interpolation directive(s) in the reordered span stay with their owning elements; neighboring playback relationships can change.` : ''].filter(Boolean).join('\n');
        const answer = await vscode.window.showWarningMessage(`Move ${preview.count} selected Action ${preview.action} element${preview.count === 1 ? '' : 's'} to position ${Math.min(...preview.selectedIndices) + 1}?`, { modal: true, detail: `The exact open AIR text is the reviewed baseline. Inline comments, explicit collision boxes and LoopStart stay with their owning elements. Unattached comments and crossed defaults are refused.\n${implications ? implications + '\n' : ''}Element numbers change in the reordered span. CNS/ZSS AnimElem, AnimElemTime, AnimElemNo and ChangeAnim elem references may target different elements; review them separately. References are not rewritten. One AIR document edit supports VS Code Undo; configured Auto Save applies.` }, 'Move Elements');
        if (answer !== 'Move Elements') { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return; }
        const current = await vscode.workspace.openTextDocument(session.airPath); requireActionMutationBaseline(current, baseline);
        const currentBlockers = [...new Set(preview.changedPositions.flatMap(position => frameMoveBlockers(session, preview.action, position, position)))];
        if (currentBlockers.length) throw new Error(`Element-indexed metadata changed during review: ${currentBlockers.join('; ')}. Nothing was written.`);
        const patch = moveFrameBlockPatch(current.getText(), message);
        const pushPoseMappings = [{ action: patch.action, positions: patch.reorderedElements }];
        if (message.linkedScope === 'paired-frame') {
          const linked=require('./air_linked_layer_edit').propagateStructure(current.getText(),message,message.linkedScope,session.archive?.sprites,linkedAirComposition(session));
          await replaceAirDocument(session,linked.text,{document:current,...baseline,pushPoseMappings});
          await session.panel.webview.postMessage({type:'frameMoveApplied',actionRequestId:message.actionRequestId,action:patch.action,from:patch.from,to:patch.to,selectedIndices:message.wasMarked?patch.selectedIndices:undefined,wasMarked:Boolean(message.wasMarked),status:`Moved element(s) with ${linked.paired.length} exact generated layer pair(s). Review AnimElem references.`});
          await autoSaveAirDocument(session,current); return;
        }
        await applyActionMutation(session, current, [patch], { completionType: 'frameMoveApplied', actionRequestId: message.actionRequestId, pushPoseMappings, action: patch.action, from: patch.from, to: patch.to, selectedIndices: message.wasMarked ? patch.selectedIndices : undefined, wasMarked: Boolean(message.wasMarked) }); await autoSaveAirDocument(session, current); return;
      }
      if (message.type === 'moveFrame') {
        const document = await vscode.workspace.openTextDocument(session.airPath), baseline = actionMutationBaseline(document);
        const preview = moveFrameElementPatch(baseline.text, message), blockers = frameMoveBlockers(session, preview.action, preview.from, preview.to);
        if (blockers.length) throw new Error(`Frame reorder is blocked by ${blockers.join('; ')}. Remove or review that element-indexed metadata first.`);
        const interpolation = [preview.movingInterpolation.length ? `moving element: ${preview.movingInterpolation.join(', ')}` : '', preview.neighborInterpolation.length ? `adjacent element: ${preview.neighborInterpolation.join(', ')}` : ''].filter(Boolean);
        const implications = [preview.loopStartBefore === null ? '' : `LoopStart moves from element ${preview.loopStartBefore + 1} to ${preview.loopStartAfter + 1}.`, interpolation.length ? `Interpolation-bearing elements in this swap (${interpolation.join('; ')}) change their neighboring relationship.` : '', preview.holdBefore !== preview.holdAfter ? `The first -1 hold moves from element ${preview.holdBefore + 1} to ${preview.holdAfter + 1}; normally reachable elements change from ${preview.reachableBefore} to ${preview.reachableAfter}. Timing values are not rewritten.` : ''].filter(Boolean).join('\n');
        const answer = await vscode.window.showWarningMessage(`Move Action ${preview.action} element ${preview.from + 1} ${String(message.direction).toLowerCase()}?`, { modal: true, detail: `Move sprite ${preview.movingSprite.join(',')} to element ${preview.to + 1}; adjacent sprite ${preview.neighborSprite.join(',')} moves to element ${preview.from + 1}.\n${implications ? implications + '\n' : ''}Element numbers change in the swapped span. CNS/ZSS AnimElem and ChangeAnim elem references may target different elements; review them separately. References are not rewritten. The exact open AIR text is the reviewed baseline. One narrow edit supports VS Code Undo; configured Auto Save applies.` }, 'Move Frame');
        if (answer !== 'Move Frame') { await session.panel.webview.postMessage({ type: 'actionMutationCancelled', actionRequestId: message.actionRequestId }); return; }
        const current = await vscode.workspace.openTextDocument(session.airPath); requireActionMutationBaseline(current, baseline);
        const currentBlockers = frameMoveBlockers(session, preview.action, preview.from, preview.to); if (currentBlockers.length) throw new Error(`Frame metadata changed while the move was being reviewed: ${currentBlockers.join('; ')}. Nothing was written.`);
        const patch = moveFrameElementPatch(current.getText(), message);
        const pushPoseMappings = [{ action: patch.action, swap: [patch.from + 1, patch.to + 1] }];
        if (message.linkedScope === 'paired-frame') {
          const linked=require('./air_linked_layer_edit').propagateStructure(current.getText(),message,message.linkedScope,session.archive?.sprites,linkedAirComposition(session));
          await replaceAirDocument(session,linked.text,{document:current,...baseline,pushPoseMappings});
          await session.panel.webview.postMessage({type:'frameMoveApplied',actionRequestId:message.actionRequestId,action:patch.action,from:patch.from,to:patch.to,wasMarked:Boolean(message.wasMarked),status:`Moved the element with ${linked.paired.length} exact generated layer pair(s). Review AnimElem references.`});
          await autoSaveAirDocument(session,current); return;
        }
        await applyActionMutation(session, current, [patch], { completionType: 'frameMoveApplied', actionRequestId: message.actionRequestId, pushPoseMappings, action: patch.action, from: patch.from, to: patch.to, wasMarked: Boolean(message.wasMarked) }); await autoSaveAirDocument(session, current); return;
      }
      if (await handleActionMutation(session, message)) return;
      if (message.type === 'copyText') {
        const value = String(message.text || ''); if (!value) throw new Error('There is no reviewed text to copy.');
        await vscode.env.clipboard.writeText(value); vscode.window.showInformationMessage(`Copied ${String(message.label || 'reviewed text')}.`); return;
      }
      if (message.type === 'updatePushbox') {
        if (!Array.isArray(message.rect) || message.rect.length !== 4) throw new Error('The edited push box is incomplete.');
        if (!['baseline', 'frame'].includes(message.scope)) throw new Error('Choose a baseline pose or per-frame draft.');
        const { airDocument, constantsDocument, constantsText, context } = await resolveAirPushboxRequest(session, message, { editConstants: message.scope === 'baseline' });
        let code = '', recipeTarget;
        if (message.scope === 'baseline') {
          if (!constantsDocument) throw new Error('No character constants file was found through the DEF cns entry.');
          const updated = updateSizebox(constantsText, message.pushType, message.rect, { language: context.language });
          if (updated !== constantsText) {
            const lastLine = Math.max(0, constantsDocument.lineCount - 1), edit = new vscode.WorkspaceEdit();
            edit.replace(constantsDocument.uri, new vscode.Range(0, 0, lastLine, constantsDocument.lineAt(lastLine).text.length), updated);
            assertAirSelectedOwnerCurrent(session, true);
            if (!await vscode.workspace.applyEdit(edit)) throw new Error('VS Code rejected the native sizebox edit.');
          }
        } else {
          const { entry } = setFrameOverride(session.airPath, message.action, message.element, message.rect, context);
          code = controllerSnippet(entry, context);
          recipeTarget = { action: entry.action, element: entry.element, pushContext: context.token, recipeRevision: pushboxRecipeRevision(entry) };
        }
        await session.panel.webview.postMessage({ type: 'model', model: clientModel(session, airDocument.getText()) });
        await session.panel.webview.postMessage({ type: 'pushApplied', editRequestId: message.editRequestId, code, recipeTarget });
        return;
      }
      if (message.type === 'removePushOverride') {
        const { airDocument, context } = await resolveAirPushboxRequest(session, message);
        const entry = projectPushboxPlan(readPushboxPlan(session.airPath), context).find(item => item.action === message.action && item.element === message.element && item.unbound === (message.unbound === true));
        if (!entry || message.recipeRevision !== entry.revision) throw new Error('The push-box draft changed. Refresh the current draft before removing it.');
        removeFrameOverride(session.airPath, message.action, message.element, context, message.unbound === true);
        await session.panel.webview.postMessage({ type: 'model', model: clientModel(session, airDocument.getText()) });
        return;
      }
      if (message.type === 'copyPushController') {
        const { context } = await resolveAirPushboxRequest(session, message);
        const plan = readPushboxPlan(session.airPath);
        const entry = projectPushboxPlan(plan, context).find(item => item.action === message.action && item.element === message.element && !item.unbound);
        if (!entry || entry.status !== 'draft') throw new Error(entry?.reason || 'This element has no verified Size draft to copy.');
        if (message.recipeRevision !== entry.revision) throw new Error('The push-box draft changed. Refresh the current draft before copying it.');
        const record = plan.overrides.find(item => item.action === entry.action && item.element === entry.element && !item.unbound && item.ownerDef === context.ownerDef);
        await vscode.env.clipboard.writeText(controllerSnippet(record, context));
        vscode.window.showInformationMessage(`Copied the Action ${entry.action}, element ${entry.element} Size draft.`);
        return;
      }
      if (message.type === 'saveRuntime') {
        assertLegacyRuntimeWriterAllowed(message, true);
        revokeAirCollisionEditReview(session);
        session.runtimeBusy = true;
        try {
          const currentDocument = vscode.workspace.textDocuments.find((item) => path.resolve(item.fileName) === path.resolve(session.airPath)) || await vscode.workspace.openTextDocument(session.airPath), runtimeOptions = { ...collisionRuntimeOptions(session.airPath), sourceFingerprint: airBatchScope.sourceFingerprint(currentDocument.getText()) };
          const result = setRuntimeEntry(session.airPath, message.entry, runtimeOptions); let cleanupError;
          try { await runtimeDraftStore.finish(session.airPath, message.runtimeDraftKey, message.runtimeDraftRecord); }
          catch (error) { cleanupError = error; }
          const airDocument = vscode.workspace.textDocuments.find((item) => path.resolve(item.fileName) === path.resolve(session.airPath)) || await vscode.workspace.openTextDocument(session.airPath);
          if (!session.disposed) {
            session.panel.webview.postMessage({ type: 'model', model: clientModel(session, airDocument.getText()) });
            session.panel.webview.postMessage({type:'runtimePlanSaved',runtimeRequestId:message.runtimeRequestId});
          }
          if (cleanupError) vscode.window.showWarningMessage('The AIR frame plan was saved, but clearing its stored recovery draft failed. An older draft may appear when reopened: ' + cleanupError.message);
          vscode.window.showInformationMessage('Saved ' + result.entry.kind + ' authoring plan for Action ' + result.entry.action + ', element ' + result.entry.element + '.');
        } finally { session.runtimeBusy = false; }
        return;
      }
      if (message.type === 'removeRuntime') {
        assertLegacyRuntimeWriterAllowed(message);
        revokeAirCollisionEditReview(session);
        session.runtimeBusy = true;
        try {
          removeRuntimeEntry(session.airPath, message.action, message.element, message.kind, message.group ?? null, message.index ?? null); const airDocument = vscode.workspace.textDocuments.find((item) => path.resolve(item.fileName) === path.resolve(session.airPath)) || await vscode.workspace.openTextDocument(session.airPath);
          if (!session.disposed) session.panel.webview.postMessage({ type: 'model', model: clientModel(session, airDocument.getText()) });
        } finally { session.runtimeBusy = false; }
        return;
      }
      if (message.type === 'copyRuntime') {
        assertLegacyRuntimeWriterAllowed(message);
        const entry = readRuntimePlan(session.airPath).entries.find((item) => item.action === Number(message.action) && item.element === Number(message.element) && item.kind === String(message.kind) && (!['overrideclsn','transformclsn'].includes(item.kind) || (item.group === String(message.group) && item.index === Number(message.index))));
        if (!entry) throw new Error('Save this runtime geometry plan before copying native code.');
        const currentDocument = vscode.workspace.textDocuments.find((item) => path.resolve(item.fileName) === path.resolve(session.airPath)) || await vscode.workspace.openTextDocument(session.airPath), runtimeOptions = { ...collisionRuntimeOptions(session.airPath), sourceFingerprint: airBatchScope.sourceFingerprint(currentDocument.getText()) };
        await vscode.env.clipboard.writeText(runtimeControllerSnippet(entry, runtimeOptions)); vscode.window.showInformationMessage('Copied native ' + entry.kind + ' code for Action ' + entry.action + ', element ' + entry.element + '.'); return;
      }
      if (message.type === 'copyCollisionBridge') {
        const code = generateCollisionCode(message.kind, { ...message.options, ...collisionRuntimeOptions(session.airPath) });
        await vscode.env.clipboard.writeText(code); vscode.window.showInformationMessage('Copied native collision query or rule code.'); return;
      }
      if (message.type === 'revealSource') return revealSourceLine(session, message.filename, message.line);
      if (message.type === 'reveal') return revealAirLine(session, Number(message.line) || 1, message.sourceReturnSelection);
      if (message.type === 'openAirCodeSource') return await openAirCodeSource(session, message);
      if (message.type === 'command') { await revealAirLine(session, 1); return vscode.commands.executeCommand(message.command); }
      if (message.type === 'openSff') {
        if (session.openSffRequest) return;
        const request = session.openSffRequest = {};
        try { return await openAirSpriteArchive(session, message); }
        finally { if (session.openSffRequest === request) delete session.openSffRequest; }
      }
      if (message.type === 'openConnectedAir') { const ok = await openConnectedAir(message, session); if (!session.disposed) await session.panel.webview.postMessage({ type: 'connectedAirOpenResult', requestId: String(message.requestId || ''), ok }); return; }
    } catch (error) { if (!session.disposed) session.panel.webview.postMessage({ type: 'error', operation:message.type, message: error.message, editRequestId:message.editRequestId, runtimeRequestId:message.runtimeRequestId, actionRequestId:message.actionRequestId, ...(message.type === 'reviewAirTickEdit' ? { selectionId: message.selectionId } : {}) }); }
    finally { if (sourceMutation) session.sourceMutationBusy = false; }
  };
  session.messageHandler=session.panel.webview.onDidReceiveMessage(async(message)=>{
    if(message?.type==='airGesture'){if(!session.disposed&&handlerGeneration===(Number(session.bindingGeneration)||0))return require('./air_gesture_service').handle(session.panel,message.event);return;}
    if (!session.disposed && handlerGeneration === (Number(session.bindingGeneration) || 0)) expireExternalAirHistoryCaret(session);
    if(require('./entity_header').isEntityHeaderIntent(message))return;

    if(session.disposed||handlerGeneration!==(Number(session.bindingGeneration)||0))return;
    if (message?.type === 'airBrowserSection') return require('./air_docking_workspace').sectionCommand(session, message);
    if (message?.type === 'assetWorkspaceCaptured') return require('./asset_workspace').handle(message, session.panel);
    if (message?.type === 'reloadBehindAir') return reloadBehindAir(session);
    if (!BEHIND_ALLOWED.has(message?.type) && airEditorBehind(session)) { refuseBehind(session, message); return; }
    session.activeMessageCount=(Number(session.activeMessageCount)||0)+1;
    try{return await receive(message);}finally{session.activeMessageCount=Math.max(0,(Number(session.activeMessageCount)||1)-1);}
  });
}

function airPanelKey(filename){const key=path.resolve(filename);return process.platform==='win32'?key.toLowerCase():key;}
function connectedAirInventory(airPath,ownerDefs=[]){return connectedAssetInventory(airPath,ownerDefs,'air',{resolveAssigned:ownerDef=>{const exact=path.resolve(ownerDef),document=(vscode.workspace.textDocuments||[]).find(item=>!item.isClosed&&airPanelKey(item.fileName)===airPanelKey(exact));if(!document&&!fs.existsSync(exact))return{};try{return resolveAssigned(exact,document?.getText?.()??fs.readFileSync(exact,'utf8'));}catch(_){return{};}}});}
function connectedAirDisplayItems(airPath, ownerDefs) {
  const inventory = connectedAirInventory(airPath, ownerDefs);
  const names = new Map();
  for (const item of inventory) {
    const name = path.basename(item.filename).toLowerCase();
    names.set(name, (names.get(name) || 0) + 1);
  }
  return inventory.map(({ id, label, current, available, reason, filename }) => {
    const name = path.basename(filename);
    const displayPath = path.relative(path.dirname(path.resolve(airPath)), filename) || name;
    if (names.get(name.toLowerCase()) > 1 && label.endsWith(name)) label = label.slice(0, -name.length) + displayPath;
    return { id, label, current, available, reason, displayPath };
  });
}

function airRetainedState(session) {
  if(session?.unavailable)return Object.freeze({unavailable:true,entityIdentity:String(session.entityIdentity||'')});
  const marked=[...new Set((session?.markedActions||[]).map(Number).filter(Number.isSafeInteger))].slice(0,512);
  return Object.freeze({action:Number.isSafeInteger(Number(session?.selectedAction))?Number(session.selectedAction):null,frame:Math.max(0,Number(session?.selectedFrame)||0),marked:Object.freeze(marked),anchor:Number.isSafeInteger(Number(session?.actionAnchor))?Number(session.actionAnchor):null});
}

function airLiveDocument(filename, services = {}) {
  const documents=services.openDocuments||vscode.workspace.textDocuments||[];
  return documents.find(item=>!item.isClosed&&airPanelKey(item.fileName)===airPanelKey(filename));
}

function readAirSource(filename, services = {}) {
  const document=airLiveDocument(filename,services),fileSystem=services.fs||fs,text=document?document.getText():(services.readFileSync||fileSystem.readFileSync.bind(fileSystem))(filename,'utf8');
  if(Buffer.byteLength(text,'utf8')>MAX_EXACT_AIR_BYTES)throw new Error('The exact AIR source exceeds the viewer retarget limit.');
  return {text,sourceHash:hash(text),documentVersion:Number.isSafeInteger(document?.version)?document.version:null,dirty:document?.isDirty===true};
}

function airFileStamp(filename, services = {}) {
  if(!filename)return '';
  const stat=(services.fs||fs).statSync(filename);
  return `${path.resolve(filename)}\0${stat.size}\0${Math.trunc(stat.mtimeMs)}`;
}

function normalizeAirRetainedState(text, state, reference) {
  const actions=parseAir(text),numbers=new Set(actions.map(item=>item.number));
  const captured=Number.isSafeInteger(reference?.group)?actions.find(item=>item.number===reference.group):null;
  const capturedFrame=reference?.frameIndex;
  const exact=Boolean(captured&&Number.isSafeInteger(capturedFrame)&&capturedFrame>=0&&capturedFrame<Math.max(1,captured.frames.length));
  const requested=exact?captured.number:Number(state?.action),action=numbers.has(requested)?requested:(actions[0]?.number??null);
  const selected=actions.find(item=>item.number===action),frame=exact?capturedFrame:Math.max(0,Math.min(Math.max(0,(selected?.frames.length||1)-1),Number(state?.frame)||0));
  return {action,frame,marked:[...new Set((state?.marked||[]).map(Number).filter(value=>numbers.has(value)))].slice(0,512),anchor:numbers.has(Number(state?.anchor))?Number(state.anchor):null};
}

function prepareAirBinding(descriptor, retainedState, services = {}) {
  const resolveTargets=services.resolveTargets||require('./entity_target_resolver').resolveEntityTargets;
  const readOwnerText=services.readOwnerText||((filename)=>{const document=airLiveDocument(filename,services);return document?{text:document.getText(),version:document.version}:null;});
  const kind=String(descriptor?.kind||descriptor?.type||'').toLowerCase();
  if(kind!=='character')return {available:false,reason:'AIR animation editing only applies to character entities.',targets:null};
  const targets=resolveTargets(descriptor,{...services,readOwnerText});
  if(!targets.air?.available)return {available:false,reason:targets.air?.reason||'No AIR is assigned by this exact character DEF.',targets};
  const airPath=path.resolve(targets.air.filename),ownerDef=path.resolve(targets.ownerFile),inferred=resolveAirCharacterFiles(airPath,[ownerDef],services);
  if(!inferred||airPanelKey(inferred.defPath)!==airPanelKey(ownerDef))throw new Error('The exact character owner no longer binds the selected AIR and related files.');
  const source=readAirSource(airPath,services),selection=normalizeAirRetainedState(source.text,retainedState),sffStamp=inferred.sffPath?airFileStamp(inferred.sffPath,services):'',archive=inferred.sffPath?(services.readSff||readSff)(inferred.sffPath):null;
  return {available:true,targets,airPath,sffPath:inferred.sffPath||'',constantsPath:inferred.constantsPath||'',sourcePaths:inferred.sourcePaths||[],ownerDef,ownerDefs:[ownerDef],text:source.text,sourceHash:source.sourceHash,documentVersion:source.documentVersion,sffStamp,archive,selection};
}

function applyAirBinding(session, target, services = {}) {
  const key = airPanelKey(target.airPath), oldKey=session.airPath?airPanelKey(session.airPath):'';
  const occupied=openPanels.get(key), sameOwnerChoice=services.samePanelOwnerChoice===true&&oldKey===key&&openPanels.hasValue(key,session);
  if(occupied&&occupied!==session&&!sameOwnerChoice)throw new Error('The destination AIR already has another ordinary viewer open.');
  const panel=session.panel, fresh=loadSession(target.airPath,target.sffPath,target.constantsPath,target.sourcePaths,panel,target.text,target.ownerDef,target.ownerDefs,target.archive);
  if(sameOwnerChoice&&fresh.activeOwner?.defHash!==target.ownerDefHash)throw new Error('The selected DEF changed before the AIR viewer could switch owners.');
  if(oldKey)openPanels.release(oldKey,session);
  revokeAirCollisionEditReview(session,{terminal:true});session.messageHandler?.dispose?.();
  const generation=(Number(session.bindingGeneration)||0)+1,disposed=session.disposed===true,activeMessageCount=Number(session.activeMessageCount)||0;
  for(const key of Object.keys(session))if(!['panel'].includes(key))delete session[key];
  Object.assign(session,fresh,{panel,disposed,bindingGeneration:generation,activeMessageCount,entityIdentity:String(target.targets?.identity||''),unavailable:false,initialAction:target.selection.action,initialFrame:target.selection.frame,initialMarkedActions:target.selection.marked,initialActionAnchor:target.selection.anchor,selectedAction:target.selection.action,selectedFrame:target.selection.frame,markedActions:target.selection.marked,actionAnchor:target.selection.anchor,bindingSourceHash:target.sourceHash});
  if(sameOwnerChoice)require('./character_view_policy').setVerifiedOwnerNavigation(panel,null);
  openPanels.set(key,session);rebindCharacterPanel(panel,target.airPath,target.ownerDefs,target.ownerDef);attachMessages(session,services.batchService||clsn2BatchService);
  panel.title=`${characterLabel(target.airPath)} · AIR: ${path.basename(target.airPath)}`;
  panel.webview.html=require('./asset_workspace').decorate(panel,target.airPath,'air',viewerHtml(clientModel(session,target.text),session),Number.isInteger(target.selection.action));
  return session;
}

async function chooseAirOwnerInPlace(session) {
  const { airPath, bindingGeneration, panel, activeOwner } = session, key = airPanelKey(airPath);
  const currentBinding = () => openPanels.hasValue(key, session) && session.panel === panel &&
    session.airPath === airPath && session.bindingGeneration === bindingGeneration && session.activeOwner === activeOwner &&
    !session.disposed && !session.unavailable && !session.sourceMutationBusy && !session.sourceSaveBusy &&
    !session.runtimeBusy && Number(session.activeMessageCount) <= 1 && !isClosingFile(airPath);
  if (!currentBinding()) return;
  const before = readAirSource(airPath);
  const choice = await activeDefChoice.chooseOwner(vscode, airPath, 'air', session.ownerDefs || [], { forceChoose: true });
  const selected = choice?.owner;
  if (!selected) return;
  if (!currentBinding() || isClosingOwner(selected.defPath)) throw new Error('The AIR viewer changed while choosing its owner. Choose the owner again.');
  if (activeDefChoice.identity(selected.defPath) === activeDefChoice.identity(activeOwner?.defPath) &&
      selected.defHash === activeOwner.defHash && sameAirBinding(session, selected.sffPath, selected.constantsPath, selected.sourcePaths)) return session;
  const sffStamp = selected.sffPath ? airFileStamp(selected.sffPath) : '';
  await runtimeDraftStore?.flush();
  if (!currentBinding()) return;
  let capturedReference;
  if (!await require('./asset_workspace').beforeReplace(panel, snapshot => { capturedReference = snapshot.reference; }) || !currentBinding()) return;
  const fresh = activeDefChoice.readOwner(airPath, 'air', selected.defPath, { openDocuments: vscode.workspace.textDocuments });
  const source = readAirSource(airPath);
  if (!fresh || fresh.defHash !== selected.defHash || isClosingOwner(fresh.defPath) ||
      !sameAirBinding(selected, fresh.sffPath, fresh.constantsPath, fresh.sourcePaths) ||
      (fresh.sffPath ? airFileStamp(fresh.sffPath) : '') !== sffStamp ||
      source.sourceHash !== before.sourceHash || source.documentVersion !== before.documentVersion) {
    throw new Error('The AIR, DEF or SFF changed while choosing its owner. Review the source and choose the owner again.');
  }
  const archive = fresh.sffPath ? readSff(fresh.sffPath) : null;
  const rebound = applyAirBinding(session, {
    ...fresh, ...source, archive, ownerDef: fresh.defPath, ownerDefHash: fresh.defHash,
    ownerDefs: [...new Set([fresh.defPath, ...(session.ownerDefs || [])])],
    selection: normalizeAirRetainedState(source.text, airRetainedState(session), capturedReference)
  }, { samePanelOwnerChoice:true });
  try { await activeDefChoice.rememberOwner(airOwnerChoiceStorage, airPath, 'air', fresh.defPath); }
  catch (_) { void vscode.window.showInformationMessage('The AIR owner changed, but its preference could not be saved for next time.'); }
  return rebound;
}

function suspendAirPanel(session, descriptor, reason, services = {}) {
  forgetAirHistorySource(session);
  require('./asset_workspace').suspend(session.panel);
  const oldKey=session.airPath?airPanelKey(session.airPath):'';if(oldKey)openPanels.release(oldKey,session);
  session.airHistoryReady = null;
  revokeAirCollisionEditReview(session,{terminal:true});session.messageHandler?.dispose?.();session.messageHandler=null;session.bindingGeneration=(Number(session.bindingGeneration)||0)+1;session.unavailable=true;session.entityIdentity=String(descriptor?.identity||descriptor?.id||'');
  require('./character_view_policy').setVerifiedOwnerNavigation(session.panel,null);
  session.panel.title=`AIR · ${String(descriptor?.label||'Unavailable')}`;
  session.panel.webview.html=(services.unavailableHtml||require('./entity_unavailable_view').entityUnavailableHtml)({surface:'air.viewer',label:String(descriptor?.label||'Selected entity'),reason});
  return session;
}

function createAirRetargetAdapter(panel, services = {}) {
  const session=services.session||[...openPanels.values(),...transferPanels.values()].find(item=>item.panel===panel);
  if(!session)throw new Error('AIR retargeting requires an open ordinary AIR viewer panel.');
  const prepareBinding=services.prepareBinding||prepareAirBinding,applyBinding=services.applyBinding||applyAirBinding,suspendPanel=services.suspendPanel||suspendAirPanel;
  const currentBusy=()=>Boolean(session.sourceMutationBusy||session.sourceSaveBusy||session.runtimeBusy||Number(session.activeMessageCount)>0);
  return {
    id:'air.viewer',surfaceId:'air.viewer',transferPinned:session.transferPinned===true,
    async supports(){return !session.disposed;},
    async prepare(transaction){
      if(session.disposed)return{ok:false,reason:'The AIR viewer closed during switching.'};
      if(session.transferPinned)return{ok:false,reason:'This AIR viewer belongs to a pinned Transfer endpoint.'};
      if(currentBusy())return{ok:false,reason:'Wait for the current AIR viewer operation to finish.'};
      await (services.runtimeDraftStore||runtimeDraftStore).flush();
      const capture={unavailable:session.unavailable===true,descriptor:transaction.from,retainedState:airRetainedState(session)};
      const retained=transaction.toState?.adapterRetainedState?.['air.viewer'];let target;
      try{target=prepareBinding(transaction.to,retained,services);}catch(error){return{ok:false,reason:`The destination AIR binding could not be prepared: ${error.message}`};}
      if(target.available){const occupied=openPanels.get(airPanelKey(target.airPath));if(occupied&&occupied!==session)return{ok:false,reason:'The destination AIR already has another ordinary viewer open.'};}
      return{ok:true,capture,target,retainedState:airRetainedState(session)};
    },
    async validate(_transaction,prepared){
      if(session.disposed||currentBusy())return{ok:false,reason:'The AIR viewer changed while switching.'};
      if(!prepared.target?.available)return true;
      const current=readAirSource(prepared.target.airPath,services);if(current.sourceHash!==prepared.target.sourceHash)return{ok:false,reason:'The destination AIR changed while switching.'};
      if(prepared.target.sffPath&&airFileStamp(prepared.target.sffPath,services)!==prepared.target.sffStamp)return{ok:false,reason:'The destination SFF changed while switching.'};
      const stillCurrent=(services.targetsStillCurrent||require('./entity_target_resolver').targetsStillCurrent)(prepared.target.targets,{...services,readOwnerText:services.readOwnerText||((filename)=>{const document=airLiveDocument(filename,services);return document?{text:document.getText(),version:document.version}:null;})});
      return stillCurrent||{ok:false,reason:'The destination character assignments changed while switching.'};
    },
    async commit(transaction,prepared){
      if(!prepared.target?.available){suspendPanel(session,transaction.to,prepared.target?.reason||'This entity has no applicable AIR resource.',services);prepared.committed=true;return;}
      applyBinding(session,prepared.target,services);prepared.committed=true;
    },
    async rollback(transaction,prepared){
      if(!prepared?.committed||prepared.rolledBack)return;
      if(prepared.capture?.unavailable)suspendPanel(session,transaction.from,'This entity has no applicable AIR resource.',services);
      else{const restored=prepareBinding(transaction.from,prepared.capture?.retainedState,services);if(!restored.available)throw new Error('The prior exact AIR binding is no longer available for rollback.');applyBinding(session,restored,services);}
      prepared.rolledBack=true;prepared.committed=false;
    }
  };
}

function makeConnectedAirBinding(session, target) {
  const ownerDefs=session.ownerDefs||[];
  const retainedParent=session.connectedAirBinding?.ownerDef;
  const preferred=retainedParent||(!session.connectedAirBinding?session.activeOwner?.defPath:'');
  const preferredOwner=preferred&&ownerDefs.find(ownerDef=>airPanelKey(ownerDef)===airPanelKey(preferred));
  const preferredTarget=preferredOwner&&connectedAirInventory(session.airPath,[preferredOwner]).find(item=>item.id===target.id&&item.available&&!item.ambiguous);
  const exactParent=preferredTarget?preferredOwner:target.bindingKind==='primary'?retainedParent:undefined;
  return {schema:'ikemaker.connected-air-binding',version:1,originAirPath:path.resolve(session.airPath),targetId:target.id,
    ...(exactParent?{ownerDef:exactParent}:{})};
}

async function openConnectedAir(message, session, api = vscode, closing = isClosingOwner, ownerDefs = airNavigationOwnerDefs(session)) {
  const target = connectedAirInventory(session.airPath, ownerDefs).find(item => item.id === message?.id);
  if (!target) { api.window.showWarningMessage('That connected AIR is no longer available. Refresh the viewer and try again.'); return false; }
  if (target.available === false || target.ambiguous) { api.window.showWarningMessage(target.reason || 'That connected AIR has an ambiguous sprite-archive assignment. Review its owning DEF before opening it.'); return false; }
  if (ownerDefs.some(closing) || session.ownerDefs?.some(closing)) { api.window.showWarningMessage('This character workbench is closing, so another AIR was not opened.'); return false; }
  const connectedAirBinding=makeConnectedAirBinding({...session,ownerDefs},target);
  if(target.bindingKind==='primary'&&!resolveAirCharacterFiles(target.filename,ownerDefs,{},connectedAirBinding)){
    api.window.showWarningMessage('The connected primary AIR has no unique saved character DEF and SFF binding. Open it directly and choose its character DEF.');
    return false;
  }
  const opened = await api.commands.executeCommand('air.openAnimationPreview', api.Uri.file(target.filename), { ownerDefs, viewerColumn: session.panel.viewColumn, preserveFocus: false, connectedAirRequest: true, connectedAirBinding });
  if (!opened) { api.window.showWarningMessage(`Could not focus ${path.basename(target.filename)}. The current AIR viewer was left unchanged.`); return false; }
  return true;
}

function validateExactAirAuthority(filename, expected) {
  if (!expected) return { available: true, action: undefined };
  if (expected.schema !== 'ikemaker.air-action-authority' || expected.version !== 1 || typeof expected.defPath !== 'string' || typeof expected.defHash !== 'string' || airPanelKey(expected.filename) !== airPanelKey(filename) || !Number.isSafeInteger(expected.action) || typeof expected.sourceHash !== 'string' || typeof expected.actionHash !== 'string') return { available: false, reason: 'The exact AIR action authority is invalid.' };
  try {
    const defPath=path.resolve(expected.defPath),defDocument=(vscode.workspace.textDocuments||[]).find(item=>!item.isClosed&&airPanelKey(item.fileName)===airPanelKey(defPath));
    if(defDocument?.isDirty)return{available:false,reason:'The character DEF has unsaved assignment changes.'};
    if(!defDocument&&(!fs.existsSync(defPath)||fs.statSync(defPath).size>MAX_EXACT_DEF_BYTES))return{available:false,reason:'The character DEF is unavailable or exceeds the assignment limit.'};
    const defText=defDocument?defDocument.getText():fs.readFileSync(defPath,'utf8');
    if(Buffer.byteLength(defText,'utf8')>MAX_EXACT_DEF_BYTES||hash(defText)!==expected.defHash)return{available:false,reason:'The character DEF assignment changed before exact AIR navigation.'};
    const assigned=resolveAssigned(defPath,defText);
    if(expected.origin?.schema==='ikemaker.state-default-animation-authority'){
      const origin=expected.origin;if(!Number.isSafeInteger(origin.action)||origin.action!==expected.action)return{available:false,reason:'The authored StateDef default animation does not match this AIR action.'};const sourcePath=path.resolve(origin.filename||'.'),assignedSources=exactStateSources(defPath,defText);if(!assignedSources.some(item=>airPanelKey(item)===airPanelKey(sourcePath)))return{available:false,reason:'The StateDef source is no longer an assigned state source.'};
      const sourceDocument=(vscode.workspace.textDocuments||[]).find(item=>!item.isClosed&&airPanelKey(item.fileName)===airPanelKey(sourcePath));if(sourceDocument?.isDirty)return{available:false,reason:'The StateDef source has unsaved changes.'};if(!sourceDocument&&(!fs.existsSync(sourcePath)||fs.statSync(sourcePath).size>MAX_EXACT_SOURCE_BYTES))return{available:false,reason:'The exact StateDef source is unavailable or exceeds the inspection limit.'};
      const sourceText=sourceDocument?sourceDocument.getText():fs.readFileSync(sourcePath,'utf8');if(!validateStateAnimationOriginSource(origin,{defPath,sourceText}))return{available:false,reason:'The exact authored StateDef default animation changed or is ambiguous.'};expected={...expected,origin:null};
    }
    if(expected.origin?.schema==='ikemaker.state-change-animation-authority'){
      const origin=expected.origin;if(!Number.isSafeInteger(origin.action)||origin.action!==expected.action)return{available:false,reason:'The authored ChangeAnim value does not match this AIR action.'};const sourcePath=path.resolve(origin.filename||'.'),assignedSources=exactStateSources(defPath,defText);if(!assignedSources.some(item=>airPanelKey(item)===airPanelKey(sourcePath)))return{available:false,reason:'The ChangeAnim source is no longer an assigned state source.'};
      const sourceDocument=(vscode.workspace.textDocuments||[]).find(item=>!item.isClosed&&airPanelKey(item.fileName)===airPanelKey(sourcePath));if(sourceDocument?.isDirty)return{available:false,reason:'The ChangeAnim source has unsaved changes.'};if(!sourceDocument&&(!fs.existsSync(sourcePath)||fs.statSync(sourcePath).size>MAX_EXACT_SOURCE_BYTES))return{available:false,reason:'The exact ChangeAnim source is unavailable or exceeds the inspection limit.'};
      const sourceText=sourceDocument?sourceDocument.getText():fs.readFileSync(sourcePath,'utf8');if(!validateStateChangeAnimationOriginSource(origin,{defPath,sourceText}))return{available:false,reason:'The exact authored ChangeAnim controller changed or is ambiguous.'};expected={...expected,origin:null};
    }
    if(!assigned.air||airPanelKey(assigned.air)!==airPanelKey(filename))return{available:false,reason:'This AIR is no longer the character DEF’s exact animation assignment.'};
    if(expected.origin){const origin=expected.origin;if(origin.schema!=='ikemaker.related-source-authority'||origin.version!==1||typeof origin.identity!=='string'||!origin.identity||typeof origin.filename!=='string'||typeof origin.sourceHash!=='string'||typeof origin.rangeHash!=='string')return{available:false,reason:'The exact related-source authority is invalid.'};const sourcePath=path.resolve(origin.filename),assignedSources=exactStateSources(defPath,defText);if(!assignedSources.some(item=>airPanelKey(item)===airPanelKey(sourcePath)))return{available:false,reason:'The related source is no longer an assigned state source.'};const sourceDocument=(vscode.workspace.textDocuments||[]).find(item=>!item.isClosed&&airPanelKey(item.fileName)===airPanelKey(sourcePath));if(!sourceDocument&&(!fs.existsSync(sourcePath)||fs.statSync(sourcePath).size>MAX_EXACT_SOURCE_BYTES))return{available:false,reason:'The exact related source is unavailable or exceeds the inspection limit.'};const sourceText=sourceDocument?sourceDocument.getText():fs.readFileSync(sourcePath,'utf8');if(Buffer.byteLength(sourceText,'utf8')>MAX_EXACT_SOURCE_BYTES||hash(sourceText)!==origin.sourceHash)return{available:false,reason:'The related source changed before exact AIR navigation.'};if(origin.resourceField===true){if(!['projectile','hitdef'].includes(origin.controllerKind)||!['cns','zss'].includes(origin.syntax)||!['sparkno','guard.sparkno'].includes(origin.field)||typeof origin.expression!=='string')return{available:false,reason:'The exact controller AIR resource authority is invalid.'};const evidence={kind:origin.controllerKind,defPath,sourcePath,sourceHash:origin.sourceHash,rangeHash:origin.rangeHash,syntax:origin.syntax,identity:origin.identity,startLine:origin.startLine,endLine:origin.endLine,startOffset:origin.startOffset,endOffset:origin.endOffset,signature:origin.signature,occurrence:origin.occurrence},proven=proveExactController(evidence,{defPath,sourcePath,sourceText,sourceDocument,assignedSources}),parsed=proveControllerResourceReference(proven,origin,sourceText);if(!proven||!parsed||parsed.kind!=='air'||parsed.action!==expected.action)return{available:false,reason:'The exact controller spark property changed, is ambiguous, or does not match this AIR action.'};}else{if(!Number.isSafeInteger(origin.startLine)||!Number.isSafeInteger(origin.endLine)||origin.startLine<0||origin.endLine<origin.startLine)return{available:false,reason:'The exact related-source line range is invalid.'};const lines=sourceText.split(/\r?\n/),range=lines.slice(origin.startLine,origin.endLine+1).join(sourceText.includes('\r\n')?'\r\n':'\n');if(hash(range)!==origin.rangeHash)return{available:false,reason:'The exact related-source range changed before AIR navigation.'};}}
    const document = (vscode.workspace.textDocuments || []).find(item => !item.isClosed && airPanelKey(item.fileName) === airPanelKey(filename));
    if (!document && (!fs.existsSync(filename) || fs.statSync(filename).size > MAX_EXACT_AIR_BYTES)) return { available: false, reason: 'The exact AIR source is unavailable or exceeds the navigation limit.' };
    const text = document ? document.getText() : fs.readFileSync(filename, 'utf8');
    if (Buffer.byteLength(text, 'utf8') > MAX_EXACT_AIR_BYTES || hash(text) !== expected.sourceHash) return { available: false, reason: 'The AIR source changed before exact action navigation.' };
    const matches = parseAir(text).filter(action => action.number === expected.action);
    if (matches.length !== 1 || matches[0].line !== expected.line || hash(JSON.stringify(matches[0])) !== expected.actionHash) return { available: false, reason: 'The exact AIR action changed or is ambiguous.' };
    return { available: true, action: expected.action };
  } catch (_) { return { available: false, reason: 'The exact AIR action could not be verified.' }; }
}

function rejectStaleExactAir(filename, expected) {
  const result = validateExactAirAuthority(filename, expected);
  if (!result.available) vscode.window.showWarningMessage(`${result.reason} Nothing stale was opened or selected.`);
  return !result.available;
}

function airViewerColumn(sourceColumn = 0, requestedColumn = 0, beside = false) {
  if ((Number.isInteger(requestedColumn) && requestedColumn > 0) || requestedColumn === vscode.ViewColumn.Beside) return requestedColumn;
  // Only the optional automatic companion opens beside its code.
  if (!beside) return preferredViewerColumn(vscode.ViewColumn.Active);
  const existing = reusableViewColumn(openPanels.values(), 0) || restoredAssetColumn(vscode.window.tabGroups?.all,sourceColumn);
  const empty = (vscode.window.tabGroups?.all || []).find((group) => group.viewColumn !== sourceColumn && !(group.tabs || []).length);
  return companionColumn(existing && existing !== sourceColumn ? existing : (empty?.viewColumn || vscode.ViewColumn.Beside), sourceColumn);
}

function resolveAirCharacterFiles(airPath, ownerDefs = [], services = {}, connectedBinding = null) {
  const options={...services,openDocuments:services.openDocuments||vscode.workspace.textDocuments||[]};
  if(connectedBinding) {
    if(connectedBinding.schema!=='ikemaker.connected-air-binding'||connectedBinding.version!==1||
        typeof connectedBinding.originAirPath!=='string'||!path.isAbsolute(connectedBinding.originAirPath)||typeof connectedBinding.targetId!=='string')return null;
    const preferred=connectedBinding.ownerDef;
    if(preferred!==undefined&&(typeof preferred!=='string'||!path.isAbsolute(preferred)))return null;
    const scopedDefs=preferred?ownerDefs.filter(defPath=>airPanelKey(defPath)===airPanelKey(preferred)):ownerDefs;
    if(!scopedDefs.length)return null;
    const target=connectedAirInventory(path.resolve(connectedBinding.originAirPath),scopedDefs).find(item=>item.id===connectedBinding.targetId);
    if(!target||target.available===false||target.ambiguous||airPanelKey(target.filename)!==airPanelKey(airPath))return null;
    let owner;
    if(target.bindingKind==='shared')owner=activeDefChoice.readOwner(airPath,'air',target.definitionPath,options);
    else if(target.bindingKind==='primary'){
      let unreadable=false;
      const matches=activeDefChoice.candidateOwners(airPath,'air',scopedDefs,{...options,onUnreadable:()=>{unreadable=true;}});
      if(!unreadable&&matches.length===1&&airPanelKey(matches[0].defPath)===airPanelKey(target.ownerDef))owner=matches[0];
    }
    if(owner&&!owner.dirty&&airPanelKey(owner.sffPath||'.')===airPanelKey(target.declaredSffPath||'.'))return {...owner,connectedBindingKind:target.bindingKind};
    return null;
  }
  const unreadable=[];
  const matches=activeDefChoice.candidateOwners(airPath,'air',ownerDefs,{...options,onUnreadable:filename=>{if(ownerDefs.includes(filename))unreadable.push(filename)}});
  return matches.length===1&&!unreadable.length?matches[0]:null;
}

function proveConnectedAirBrowserBinding(airPath, context) {
  const binding = context.connectedAirBinding;
  const validPath = value => typeof value === 'string' && !value.includes('\0') && path.isAbsolute(value);
  if (binding?.schema !== 'ikemaker.connected-air-binding' || binding.version !== 1 ||
      !validPath(binding.originAirPath) || !/^air-[a-f0-9]{24}$/.test(binding.targetId) ||
      (binding.ownerDef !== undefined && !validPath(binding.ownerDef)) || !Array.isArray(context.ownerDefs) ||
      !context.ownerDefs.length || context.ownerDefs.length > 128 || !context.ownerDefs.every(validPath)) {
    throw new Error('The connected AIR Browser has no exact parent binding. Reopen it from its AIR Viewer.');
  }
  const ownerDefs = [...new Map(context.ownerDefs.map(file => [airPanelKey(file), path.resolve(file)])).values()];
  const parents = binding.ownerDef ? ownerDefs.filter(file => airPanelKey(file) === airPanelKey(binding.ownerDef)) : ownerDefs;
  if (!parents.length) throw new Error('The connected AIR parent is outside the verified owner list.');
  const openDocuments = vscode.workspace.textDocuments || [];
  const openDef = file => openDocuments.find(item => !item.isClosed && airPanelKey(item.fileName) === airPanelKey(file));
  const parentStamps = parents.map(file => {
    if (openDef(file)?.isDirty) throw new Error('Save or revert the parent character DEF before using its connected AIR Browser.');
    try {
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > MAX_EXACT_DEF_BYTES) throw new Error('Invalid parent DEF');
      return [file, hash(fs.readFileSync(file))];
    } catch (_) {
      throw new Error('The parent character DEF is missing or unreadable. Reopen the connected AIR from its Viewer.');
    }
  });
  if (context.ownerDef && openDef(context.ownerDef)?.isDirty) {
    throw new Error('Save or revert the displayed AIR’s owning DEF before using its connected AIR Browser.');
  }
  const owner = resolveAirCharacterFiles(airPath, ownerDefs, { openDocuments }, binding);
  if (!['shared', 'primary'].includes(owner?.connectedBindingKind) || !owner.sffPath || !fs.existsSync(owner.sffPath) ||
      (context.ownerDef && airPanelKey(context.ownerDef) !== airPanelKey(owner.defPath)) ||
      (context.sffPath && airPanelKey(context.sffPath) !== airPanelKey(owner.sffPath)) ||
      (context.savedSffPath && airPanelKey(context.savedSffPath) !== airPanelKey(owner.sffPath))) {
    throw new Error('The parent character DEF no longer provides the exact connected AIR, DEF and SFF assignment.');
  }
  return {
    ownerDef: owner.defPath, sffPath: owner.sffPath, ownerDefs,
    kind: owner.connectedBindingKind,
    connectedAirBinding: { schema: binding.schema, version: binding.version, originAirPath: path.resolve(binding.originAirPath),
      targetId: binding.targetId, ...(binding.ownerDef ? { ownerDef: path.resolve(binding.ownerDef) } : {}) },
    stamp: JSON.stringify([parentStamps, owner.defPath, owner.defHash, owner.sffPath])
  };
}

function resolveUiAirAssignment(airPath, owner, { savedOnly = false } = {}) {
  if (typeof owner !== 'string' || !path.isAbsolute(owner) || isClosingOwner(owner)) return null;
  try {
    const opening = require('./entity_open_modes'), def = require('./def_model');
    if (savedOnly && airLiveDocument(owner)?.isDirty) return null;
    const savedBytes = savedOnly ? fs.readFileSync(owner) : null;
    const text = savedBytes ? savedBytes.toString('utf8') : opening.readResourceText(vscode, owner);
    const document = def.parseDef(text, owner);
    if (!['screenpack', 'lifebar'].includes(def.kind(document))) return null;
    const files = document.sections.filter(section => section.normalized === 'files');
    if (files.length !== 1) return null;
    const resolve = require('./stage_workspace').resolveAsset;
    const assigned = key => {
      const entries = files[0].entries.filter(entry => entry.normalized === key);
      return entries.length === 1 ? resolve(def.unquote(entries[0].value), owner) : null;
    };
    const animation = assigned('fightfx.air');
    if (!animation || airPanelKey(animation) !== airPanelKey(airPath)) return null;
    const sprite = assigned('fightfx.sff');
    const sffPath = sprite && fs.existsSync(sprite) ? sprite : '';
    if(savedOnly&&!sffPath)return null;
    return { uiOwner: path.resolve(owner), sffPath, ...(savedBytes ? { uiOwnerHash: hash(savedBytes) } : {}) };
  } catch (_) { return null; }
}

function savedUiAirBinding(session) {
  const proof=session.uiOwner&&resolveUiAirAssignment(session.airPath,session.uiOwner,{savedOnly:true});
  return proof&&airPanelKey(proof.sffPath||'.')===airPanelKey(session.sffPath||'.')?proof:null;
}

function openBoundAirBrowser(session, options) {
  let binding={};
  if(session.uiOwner){
    binding=savedUiAirBinding(session);
    if(!binding)return vscode.window.showInformationMessage('Save or reopen the UI DEF before using its AIR Browser.');
  } else if (session.connectedAirBinding) {
    binding = { connectedAirBinding: session.connectedAirBinding, ownerDefs: session.ownerDefs,
      ownerDef: session.activeOwner?.defPath || session.defPath, sffPath: session.sffPath };
  } else if (['references', 'collisions', 'layers'].includes(options.view) && session.sourceKind !== 'stage' &&
      !session.transfer && !session.transferPinned && session.activeOwner?.defPath && session.sffPath) {
    const origin = require('./air_inspector_companion').browserViewerOrigin(session.airPath, session.panel);
    if (!origin?.ownerDef || !origin.sffPath || !origin.current()) {
      return vscode.window.showInformationMessage('Refresh the exact AIR Viewer before opening its Browser.');
    }
    binding = { viewerOrigin: origin, ownerDef: origin.ownerDef, sffPath: origin.sffPath };
  }
  return vscode.commands.executeCommand('air.openDockingWorkspaceExperimental',vscode.Uri.file(session.airPath),{...options,...binding});
}

function sameAirBinding(session, sffPath = '', constantsPath = '', sourcePaths = []) {
  const key=value=>value?airPanelKey(value):'';
  const sources=values=>[...new Set((values||[]).filter(Boolean).map(key))].sort();
  return key(session?.sffPath)===key(sffPath)&&key(session?.constantsPath)===key(constantsPath)&&JSON.stringify(sources(session?.sourcePaths))===JSON.stringify(sources(sourcePaths));
}

function isRightBrowserSelectionOrigin(value) {
  return typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
}
function rightBrowserSelectionOrigin(options) {
  return typeof options?.sourceReturnGuard === 'function' && isRightBrowserSelectionOrigin(options.rightBrowserSelectionOrigin)
    ? options.rightBrowserSelectionOrigin : undefined;
}

function airNavigationOwnerDefs({ ownerDefs = [], connectedAirBinding, defPath }) {
  // The shared definition owns the loaded file, but the parent DEFs grant
  // access through the connected picker. Treating it as its own parent can
  // recreate a removed shared assignment as an ordinary primary AIR.
  if (!connectedAirBinding || !defPath) return ownerDefs;
  const assignmentKey = airPanelKey(defPath);
  return ownerDefs.filter(ownerDef => airPanelKey(ownerDef) !== assignmentKey);
}

async function openAirPreview(uri, options = {}) {
  if(options.sourceReturnGuard&&options.sourceReturnGuard()!==true)return;
  const requestedOwnerDefs=[...new Set([...(options.ownerDefs||[]),options.ownerDef,options.exactAuthority?.defPath].filter(value=>typeof value==='string'&&path.isAbsolute(value)).map(value=>path.resolve(value)))];
  if(requestedOwnerDefs.some(isClosingOwner))return;
  let airPath = uri && uri.fsPath || (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.fileName);
  if (!airPath || (!uri?.fsPath && !/\.air$/i.test(airPath))) airPath = await chooseFileOrFolder({ title: 'Open AIR Animation', filters: { 'IKEMEN/MUGEN animations': ['air'] }, extensions: ['air'], emptyMessage: 'No AIR files were found in that folder.' });
  if (!airPath) return;
  airPath = path.resolve(airPath);
  if(!options.automatic&&!options.keepTextHeader){
    const suspendedTextHeader=await vscode.commands.executeCommand('ikemen.textToolbar.suspendForVisualViewer');
    if(suspendedTextHeader)options={...options,sourceColumn:0,viewerColumn:vscode.window.tabGroups?.activeTabGroup?.viewColumn||vscode.ViewColumn.One};
  }
  if(options.exactAuthority){if(options.action!==undefined&&Number(options.action)!==options.exactAuthority.action){vscode.window.showWarningMessage('The requested AIR action does not match its exact host authority. Nothing stale was opened or selected.');return;}options.action=options.exactAuthority.action;}
  if (rejectStaleExactAir(airPath, options.exactAuthority)) return;
  const keepFocus = require('./viewer_open_focus').preserveFocus(vscode,airPath,options);
  const restoreFocus = require('./viewer_open_focus').capture(vscode,keepFocus);
  if(keepFocus&&!options.assetOpenMode&&!options.automatic)options={...options,assetOpenMode:'new'};
  if(!await require('./asset_workspace').beforeOpen(airPath,options))return;
  if(options.sourceReturnGuard&&options.sourceReturnGuard()!==true)return;
  if (rejectStaleExactAir(airPath, options.exactAuthority)) return;
  if (options.automatic && isClosingFile(airPath)) return;
  const key = airPanelKey(airPath);
  const existingContext=openPanels.get(key);
  const choice=options.uiOwner||options.connectedAirBinding?null:await activeDefChoice.chooseOwner(vscode,airPath,'air',requestedOwnerDefs,{
    explicit:options.ownerDef||options.exactAuthority?.defPath||(!options.forceChooseOwner&&requestedOwnerDefs.length===1?requestedOwnerDefs[0]:undefined),current:existingContext?.activeOwner?.defPath,storage:airOwnerChoiceStorage,prompt:!options.automatic,forceChoose:options.forceChooseOwner===true
  });
  if(choice?.cancelled||choice?.stale||(!choice?.owner&&(choice?.candidates.length>1||choice?.unreadable?.length)))return;
  const inferred = options.uiOwner ? resolveUiAirAssignment(airPath, options.uiOwner, {savedOnly:Boolean(options.uiOwnerHash)}) : options.connectedAirBinding ?
    resolveAirCharacterFiles(airPath,requestedOwnerDefs,{},options.connectedAirBinding):choice?.owner;
  if(options.sourceReturnGuard&&options.sourceReturnGuard()!==true)return;
  if (options.uiOwner && (!inferred || options.uiOwnerHash && options.uiOwnerHash!==inferred.uiOwnerHash)) return;
  if((requestedOwnerDefs.length||options.connectedAirBinding)&&!inferred){if(!options.connectedAirRequest)vscode.window.showWarningMessage(`The selected character DEF no longer assigns ${path.basename(airPath)}. Nothing was opened with a guessed owner or sprite archive.`);return;}
  if(inferred?.defPath&&isClosingOwner(inferred.defPath))return;
  const connectedAirBinding=inferred?.connectedBindingKind==='shared'?options.connectedAirBinding:null;
  const bindingCurrent=()=>{
    if(options.connectedAirBinding){
      const fresh=resolveAirCharacterFiles(airPath,requestedOwnerDefs,{},options.connectedAirBinding);
      return fresh?.defPath===inferred.defPath&&fresh.defHash===inferred.defHash&&fresh.sffPath===inferred.sffPath;
    }
    if(options.uiOwnerHash){
      const fresh=resolveUiAirAssignment(airPath,options.uiOwner,{savedOnly:true});
      return fresh?.uiOwnerHash===inferred.uiOwnerHash&&fresh.sffPath===inferred.sffPath;
    }
    return true;
  };
  const expectedSff=inferred?.sffPath||'',expectedConstants=inferred?.constantsPath||'',expectedSources=inferred?.sourcePaths||[];
  const uiOwner=inferred?.uiOwner;
  let headerPlan;
  if (options.headerPlacement) {
    headerPlan = await require('./air_header_placement').planAirHeader(options, {
      owner: inferred?.defPath, besideColumn:vscode.ViewColumn.Beside,
      dirty: () => Boolean(airLiveDocument(airPath)?.isDirty),
      sameFile: () => [...openPanels.values()].filter(item=>!item.disposed && airPanelKey(item.airPath)===key),
      matches: item => !item.uiOwner && item.defPath===inferred.defPath && item.activeOwner?.defHash===inferred.defHash &&
        sameAirBinding(item,expectedSff,expectedConstants,expectedSources),
      capture: panel=>require('./asset_workspace').capture(panel)
    });
    options={...options, viewerColumn:headerPlan.column};
  }
  let existing = headerPlan ? headerPlan.existing : options.assetOpenMode==='new'&&!options.reuseOpenAsset?null:
    uiOwner?findUiAirSession(key,uiOwner):openPanels.get(key);
  if (headerPlan) { headerPlan.verify(); } else if (options.reuseOpenAsset) {
    existing = [...openPanels.values()].find(item => !item.disposed && !item.unavailable && airPanelKey(item.airPath) === key
      && (item.uiOwner || '') === (inferred?.uiOwner || '') && (item.defPath||'')===(inferred?.defPath||'') && (!inferred?.defHash||item.activeOwner?.defHash===inferred.defHash) && sameAirBinding(item, expectedSff, expectedConstants, expectedSources));
  } else if (existing && ((existing.uiOwner||'')!==(inferred?.uiOwner||'') || (existing.defPath||'')!==(inferred?.defPath||'') || (inferred?.defHash&&existing.activeOwner?.defHash!==inferred.defHash) || (options.uiOwnerHash&&existing.lastClientModel?.uiOwnerHash!==options.uiOwnerHash) || !sameAirBinding(existing, expectedSff, expectedConstants, expectedSources))) {
    if (!await require('./asset_workspace').beforeReplace(existing.panel)) return;
    if (!bindingCurrent() || options.sourceReturnGuard && options.sourceReturnGuard() !== true) return;
    existing.panel.dispose();
    existing = null;
  }
  const verifiedFingerprints = Array.isArray(options.verifiedSourceFingerprints) ? options.verifiedSourceFingerprints : [];
  const verified = verifiedFingerprints.length > 0;
  if (verified && existing) {
    const generation = existing.bindingGeneration;
    const canNavigate = () => openPanels.get(key) === existing && existing.bindingGeneration === generation &&
      !existing.disposed && !existing.unavailable && !existing.sourceMutationBusy && !existing.sourceSaveBusy &&
      !existing.runtimeBusy && !(Number(existing.activeMessageCount) > 0) &&
      verifiedFingerprints.includes(existing.lastClientModel?.sourceFingerprint);
    if (!canNavigate() || !await require('./asset_workspace').capture(existing.panel) || !canNavigate() ||
        options.sourceReturnGuard?.() !== true) return;
  }
  if (existing) { headerPlan?.verify(); if (!bindingCurrent() || rejectStaleExactAir(airPath, options.exactAuthority)) return; if (!options.automatic) require('./character_view_policy').setVerifiedOwnerNavigation(existing.panel,verified&&typeof options.sourceReturnGuard==='function'?options.verifiedOwnerNavigation:null);for(const ownerDef of requestedOwnerDefs)addCharacterPanelOwner(existing.panel,ownerDef);existing.ownerDefs=characterPanelOwners(existing.panel);if(options.pushboxPreview){selectPushCatalogUse(existing,options);refreshAirPushCatalog(airPath)}const attackRequest=options.createActionIfMissing?require('./first_attack_air_handoff').request(options,airPath,requestedOwnerDefs):null;if(attackRequest){const spriteRefresh=require('./first_attack_air_handoff').refreshArchive(existing,{readSff},previewPreferences);if(spriteRefresh)existing.panel.webview.postMessage({type:'firstAttackSpriteArchive',value:spriteRefresh});existing.panel.webview.postMessage({type:'firstAttackAction',request:attackRequest});}if(options.connectedAirBinding&&existing.connectedAirBinding!==connectedAirBinding){existing.connectedAirBinding=connectedAirBinding;existing.panel.webview.postMessage({type:'connectedAirBinding',value:connectedAirBinding});} if (!options.automatic) existing.panel.reveal(Number.isInteger(options.viewerColumn) && options.viewerColumn > 0 ? options.viewerColumn : (existing.panel.viewColumn || airViewerColumn(options.sourceColumn, options.viewerColumn)), keepFocus); if(Number.isInteger(options.action)) { if (rejectStaleExactAir(airPath, options.exactAuthority)) return; existing.panel.webview.postMessage({type:'selectAction',action:options.action,frameIndex:options.frameIndex,rightBrowserSelectionOrigin:rightBrowserSelectionOrigin(options)}); } if(options.openLayerWorkspace===true)existing.panel.webview.postMessage({type:'openLayerWorkspace'}); await restoreFocus(existing.panel); return existing; }
  let sffPath = inferred && inferred.sffPath, constantsPath = inferred && inferred.constantsPath, sourcePaths = inferred && inferred.sourcePaths || [];
  const ownerDefs=requestedOwnerDefs.length?requestedOwnerDefs:(inferred?.defPath?[path.resolve(inferred.defPath)]:[]);
  if(ownerDefs.some(isClosingOwner))return;
  if (!sffPath && !options.allowEmpty && !options.automatic) vscode.window.showInformationMessage('No SFF was found, so the AIR workspace is starting with an empty visual canvas. Attach it through a nearby character DEF when ready.');
  const document = vscode.workspace.textDocuments.find((item) => airPanelKey(item.fileName) === key) || await vscode.workspace.openTextDocument(airPath);
  if(!bindingCurrent()||options.sourceReturnGuard&&options.sourceReturnGuard()!==true)return;
  if (rejectStaleExactAir(airPath, options.exactAuthority)) return;
  if (verified && (document.isDirty ||
      !verifiedFingerprints.includes(airBatchScope.sourceFingerprint(document.getText())))) return;
  headerPlan?.verify();
  const column = airViewerColumn(options.sourceColumn, options.viewerColumn, options.automatic === true);
  const panel = trackViewerPanel(vscode.window.createWebviewPanel('ikemenAirWorkspace', `${characterLabel(airPath)} · AIR: ${path.basename(airPath)}`, require('./viewer_open_focus').placement(column,keepFocus), { enableScripts: true, retainContextWhenHidden: true }));
  require('./asset_workspace').setOpenDisposition(panel,options);
  const session = await restoreAirSession(panel, airPath, sffPath, constantsPath, sourcePaths, document.getText(), options.action, inferred?.defPath||'', ownerDefs, null, connectedAirBinding, options.frameIndex, options.createActionIfMissing?require('./first_attack_air_handoff').request(options,airPath,ownerDefs):null, options.openLayerWorkspace===true,options.assetOpenMode==='new',verified&&typeof options.sourceReturnGuard==='function'?options.verifiedOwnerNavigation:null,undefined,options);
  if (!session || (verified && session.panel !== panel)) return;
  if(session.panel!==panel&&Number.isInteger(options.action)){
    // The restore path can adopt a matching Viewer that opened while the old binding was being replaced.
    if(session.disposed||session.unavailable||!bindingCurrent()||
        (inferred?.defHash&&session.activeOwner?.defHash!==inferred.defHash)||
        (options.uiOwnerHash&&session.lastClientModel?.uiOwnerHash!==options.uiOwnerHash)||
        (options.sourceReturnGuard&&options.sourceReturnGuard()!==true)||rejectStaleExactAir(airPath,options.exactAuthority))return;
    const sourceFingerprint=session.lastClientModel?.sourceFingerprint,ownerContext=session.sourceReturnContext;
    if(!sourceFingerprint||!ownerContext||sourceFingerprint!==airBatchScope.sourceFingerprint(document.getText()))return;
    session.panel.webview.postMessage({type:'selectAction',action:options.action,frameIndex:options.frameIndex,
      rightBrowserSelectionOrigin:rightBrowserSelectionOrigin(options),browserSelectionBinding:{sourceFingerprint,ownerContext}});
  }
  if(!keepFocus)session.panel.reveal(session.panel.viewColumn || column,false); await restoreFocus(session.panel); return session;
}

function tabFilename(tab) {
  const input = tab && tab.input;
  return (input?.uri || input?.modified || input?.original)?.fsPath || '';
}

function existingAirSourceColumn(filename, visibleEditors = [], tabGroups = []) {
  const wanted = path.resolve(filename || '').toLowerCase();
  if (!wanted) return 0;
  const visible = (visibleEditors || []).find((editor) => editor?.document?.fileName
    && path.resolve(editor.document.fileName).toLowerCase() === wanted);
  if (visible && Number.isInteger(visible.viewColumn) && visible.viewColumn > 0) return visible.viewColumn;
  for (const group of tabGroups || []) {
    if ((group.tabs || []).some((tab) => {
      const candidate = tabFilename(tab);
      return candidate && path.resolve(candidate).toLowerCase() === wanted;
    })) return Number.isInteger(group.viewColumn) && group.viewColumn > 0 ? group.viewColumn : 0;
  }
  return 0;
}

async function synchronizeAirSource(session, preserveFocus = true) {
  if (!session || !session.airPath) return;
  if (isClosingFile(session.airPath)) return;
  const document = vscode.workspace.textDocuments.find((item) => path.resolve(item.fileName) === path.resolve(session.airPath)) || await vscode.workspace.openTextDocument(session.airPath);
  const docking = require('./air_docking_workspace');
  await docking.open(vscode.Uri.file(session.airPath), { autoFloat: false, action: session.selectedAction });
  // Opening a character can reveal the AIR source and start its visual workspace
  // at nearly the same time. Reuse that tab instead of forcing the same document
  // into a second editor group beside the preview.
  const existingColumn = existingAirSourceColumn(session.airPath, vscode.window.visibleTextEditors, vscode.window.tabGroups?.all);
  return vscode.window.showTextDocument(document, { viewColumn: existingColumn || sourceColumnFor(session.panel.viewColumn, vscode.ViewColumn.Beside), preserveFocus, preview: false });
}

function findUiAirSession(identity,uiOwner) {
  const uiIdentity=airPanelKey(uiOwner);
  const matches=[...openPanels.values()].filter(session=>airPanelKey(session.airPath)===identity&&session.uiOwner&&
    airPanelKey(session.uiOwner)===uiIdentity&&!session.disposed&&!session.unavailable&&!session.panel?.disposed);
  return matches.find(session=>session.panel.active===true)||matches[0];
}

async function restoreAirSession(panel, airPath, sffPath, constantsPath, sourcePaths, text, initialAction, defPath = '', ownerDefs = [], transfer = null, connectedAirBinding = null, initialFrame = undefined, firstAttackAction = null, openLayerWorkspace = false, duplicateTab = false, verifiedOwnerNavigation, pushOwnerScope, pushboxPreviewOptions) {
  const key = transfer?.sessionId ? `${transfer.sessionId}:${transfer.role}:${airPanelKey(airPath)}` : airPanelKey(airPath), registry = transfer?.sessionId ? transferPanels : openPanels;
  const uiOwner=pushboxPreviewOptions?.uiOwner;
  const existing=uiOwner&&registry===openPanels?findUiAirSession(key,uiOwner):registry.get(key);
  const exactOwners=[...new Set([...(ownerDefs||[]),defPath].filter(value=>typeof value==='string'&&path.isAbsolute(value)).map(value=>path.resolve(value)))];
  if(exactOwners.some(isClosingOwner)||pushboxPreviewOptions?.sourceReturnGuard?.()===false){panel.dispose();return;}
  // Auto-open and serializer restoration can finish together for the same AIR.
  if (existing && existing.panel !== panel && !duplicateTab) {
    if((existing.uiOwner||'')!==(pushboxPreviewOptions?.uiOwner||'')||(existing.defPath||'')!==defPath||!sameAirBinding(existing,sffPath,constantsPath,sourcePaths)){if(!await require('./asset_workspace').beforeReplace(existing.panel)||pushboxPreviewOptions?.sourceReturnGuard?.()===false){panel.dispose();return;}existing.panel.dispose();}
    else{for(const ownerDef of exactOwners)addCharacterPanelOwner(existing.panel,ownerDef);existing.ownerDefs=characterPanelOwners(existing.panel);panel.dispose();return existing;}
  }
  trackViewerPanel(panel);
  const session = loadSession(airPath, sffPath, constantsPath, sourcePaths, panel, text, defPath, exactOwners, null, connectedAirBinding);
  session.uiOwner = pushboxPreviewOptions?.uiOwner || '';
  if (typeof pushOwnerScope === 'string') session.pushOwnerScope = pushOwnerScope;
  selectPushCatalogUse(session, pushboxPreviewOptions);
  if(transfer?.sessionId){session.transferPinned=true;session.transferRole=transfer.role;session.transferSessionId=transfer.sessionId;session.transferCallbacks=transfer.callbacks||null;session.transferHandleId=transfer.handleId||'';}
  session.bindingGeneration=1;session.activeMessageCount=0;session.unavailable=false;
  panel.title = `${session.transferPinned?`Transfer ${session.transferRole} · `:''}${characterLabel(airPath)} · AIR: ${path.basename(airPath)}`;
  panel.webview.options = { enableScripts: true };
  registry.set(key, session); attachMessages(session);
  registerCharacterPanel(panel, airPath, 'air', undefined, {ownerDefs:session.ownerDefs,authoringOwnerDef:session.activeOwner?.defPath,verifiedOwnerNavigation,standalone:!session.ownerDefs.length,onOwnersChanged:changed=>{session.ownerDefs=changed;const document=openAirDocument(session.airPath);if(document)panel.webview.postMessage({type:'model',model:clientModel(session,document.getText())});panel.webview.postMessage({type:'sessionOwners',ownerDefs:changed});panel.webview.postMessage({type:'connectedAirInventory',items:connectedAirDisplayItems(session.airPath,airNavigationOwnerDefs(session))});}});
  require('./viewer_close').support(panel, { isBusy: () => session.runtimeBusy === true, keepDraft: () => runtimeDraftStore.flush() });
  session.firstAttackAction = firstAttackAction;
  session.initialAction = initialAction;
  session.initialFrame = initialFrame;
  session.initialRightBrowserSelectionOrigin = rightBrowserSelectionOrigin(pushboxPreviewOptions);
  panel.onDidDispose(() => { forgetAirHistorySource(session); session.airHistoryReady = null; revokeAirCollisionEditReview(session, { terminal: true }); session.messageHandler?.dispose?.();session.disposed = true; if(registry===openPanels)registry.release(airPanelKey(session.airPath),session);else if(registry.get(key)===session)registry.delete(key);session.transferCallbacks?.closed?.(session.transferHandleId); require('./air_gesture_service').disposed(panel); });
  if (typeof panel.onDidChangeViewState === 'function') panel.onDidChangeViewState(event => {
    if (event.webviewPanel === panel) {
      expireExternalAirHistoryCaret(session);
      if (panel.visible === false) airHistorySourceSnapshots.delete(session);
    }
    if (!event.webviewPanel?.visible) revokeAirCollisionEditReview(session);
    const caretGuard = airHistoryCaretGuards.get(session);
    if (event.webviewPanel === panel && panel.visible === false && caretGuard?.visibleHistory) caretGuard.invalid = true;
    if (event.webviewPanel === panel && panel.visible === true) return postAirHistoryTickReady(session, panel);
  });
  // Attach the host image handlers before the webview requests its first sprites.
  if(session.transferPinned)require('./asset_workspace').pinTransfer(panel,session.transferSessionId);
  const initialModel=clientModel(session,text);
  if(openLayerWorkspace)initialModel.openLayerWorkspace=true;
  panel.webview.html = require('./asset_workspace').decorate(panel,airPath,'air',viewerHtml(initialModel,session),Number.isInteger(initialAction));
  session.firstAttackAction=null;
  session.initialRightBrowserSelectionOrigin = undefined;
  require('./entity_switch_runtime').attachEntitySurface(panel,{surfaceId:'air.viewer',createAdapter:()=>createAirRetargetAdapter(panel)});
  return session;
}

async function openAirTransferEndpoint(filename, options) {
  const exact=path.resolve(filename),document=await vscode.workspace.openTextDocument(exact);
  const inferred=options.role==='source'&&options.sourceOwner ? options.sourceOwner(exact) : resolveAirCharacterFiles(exact,[]);
  const sffPath=inferred?.sffPath||'',constantsPath=inferred?.constantsPath||'',sourcePaths=inferred?.sourcePaths||[],transferColumn=options.role==='source'?vscode.ViewColumn.One:vscode.ViewColumn.Beside,panel=trackViewerPanel(vscode.window.createWebviewPanel('ikemenAirWorkspace',`Transfer ${options.role} · AIR: ${path.basename(exact)}`,transferColumn,{enableScripts:true,retainContextWhenHidden:true}));
  return restoreAirSession(panel,exact,sffPath,constantsPath,sourcePaths,document.getText(),undefined,inferred?.defPath||'',inferred?.defPath?[inferred.defPath]:[],options);
}

function bindAirTransferHandle(session,handleId){if(!session?.transferPinned)throw new Error('Only a pinned AIR Transfer endpoint can receive a handle.');session.transferHandleId=String(handleId);return true;}
function updateAirTransferRole(session,role,sessionId){if(!session?.transferPinned||session.transferSessionId!==sessionId||!['source','destination'].includes(role))return false;session.transferRole=role;session.panel.title=`Transfer ${role} · ${characterLabel(session.airPath)} · AIR: ${path.basename(session.airPath)}`;const document=vscode.workspace.textDocuments.find(item=>airPanelKey(item.fileName)===airPanelKey(session.airPath));if(document)session.panel.webview.html=require('./asset_workspace').decorate(session.panel,session.airPath,'air',viewerHtml(clientModel(session,document.getText())));return true;}
function focusAirTransferEndpoint(session){if(!session?.transferPinned)return false;session.panel.reveal(session.panel.viewColumn||vscode.ViewColumn.Beside,false);return true;}
function closeAirTransferSession(sessionId){for(const session of [...transferPanels.values()])if(session.transferSessionId===sessionId)try{session.panel.dispose()}catch(_){}}

async function deserializeAirPanel(panel, state) {
  panel.webview.options = { enableScripts: true };
  panel.webview.html = airRestoreStatusHtml('Restoring AIR viewer…', 'Reconnecting the AIR source, sprite archive, and retained viewer state.');
  try {
    const airPath = state && state.airPath;
    if (!airPath || !fs.existsSync(airPath)) { panel.dispose(); return vscode.window.showWarningMessage('The restored AIR file is no longer available.'); }
    const modern=state?.sessionOwnershipVersion===1,ownerDefs=modern&&Array.isArray(state.sessionOwnerDefs)?state.sessionOwnerDefs.filter(value=>typeof value==='string'&&path.isAbsolute(value)).map(value=>path.resolve(value)):[];
    if(isClosingFile(airPath)||ownerDefs.some(isClosingOwner)){panel.dispose();return;}
    const connectedAirBinding=modern&&state?.connectedAirBinding&&typeof state.connectedAirBinding==='object'?state.connectedAirBinding:null;
    const inferred = modern && state.uiOwner ? resolveUiAirAssignment(airPath, state.uiOwner, {savedOnly:true}) : resolveAirCharacterFiles(airPath,connectedAirBinding?ownerDefs:state.sessionActiveOwnerDef?[state.sessionActiveOwnerDef]:ownerDefs,{},connectedAirBinding);
    if (modern && state.uiOwner && (!inferred||state.uiOwnerHash&&state.uiOwnerHash!==inferred.uiOwnerHash)) { panel.dispose(); return vscode.window.showWarningMessage('The restored UI no longer assigns this AIR file.'); }
    if((ownerDefs.length||state.sessionActiveOwnerDef||connectedAirBinding)&&!inferred){panel.dispose();return vscode.window.showWarningMessage(`The restored character owner no longer assigns ${path.basename(airPath)}. The stale AIR viewer was not restored.`);}
    const sffPath = inferred && inferred.sffPath && fs.existsSync(inferred.sffPath) ? inferred.sffPath : '';
    const document = vscode.workspace.textDocuments.find((item) => airPanelKey(item.fileName) === airPanelKey(airPath)) || await vscode.workspace.openTextDocument(airPath);
    if(isClosingFile(airPath)||ownerDefs.some(isClosingOwner)){panel.dispose();return;}
    if(inferred?.uiOwner&&resolveUiAirAssignment(airPath,inferred.uiOwner,{savedOnly:true})?.uiOwnerHash!==inferred.uiOwnerHash){
      panel.dispose();return vscode.window.showWarningMessage('The restored UI assignment changed while opening AIR.');
    }
    const restoredOwners=modern?ownerDefs:(inferred?.defPath?[path.resolve(inferred.defPath)]:[]);
    return await restoreAirSession(panel, airPath, sffPath, inferred && inferred.constantsPath, inferred && inferred.sourcePaths || [], document.getText(), undefined, inferred?.defPath||'', restoredOwners, null, connectedAirBinding,undefined,null,false,state.assetOpenMode==='new',undefined,state.pushOwnerScope,{ uiOwner: inferred?.uiOwner });
  } catch (error) {
    panel.webview.html = airRestoreStatusHtml('AIR viewer could not be restored', 'Close this tab and reopen the AIR Viewer. Your AIR file was not changed.', true);
    vscode.window.showErrorMessage(`AIR Viewer restore failed: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}

function airRestoreStatusHtml(title, detail, failed = false) {
  const escape=value=>String(value).replace(/[&<>"']/g,character=>({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[character]);
  return `<!doctype html><html><head><meta charset="utf-8"><style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--vscode-editor-background);color:var(--vscode-foreground);font:13px var(--vscode-font-family)}main{max-width:520px;padding:24px;border:1px solid var(--vscode-panel-border);background:var(--vscode-sideBar-background)}h1{font-size:16px;margin:0 0 8px}.status{border-left:3px solid ${failed?'var(--vscode-errorForeground)':'var(--vscode-progressBar-background)'};padding-left:12px}.muted{color:var(--vscode-descriptionForeground)}</style></head><body><main role="status" aria-live="polite"><div class="status"><h1>${escape(title)}</h1><p class="muted">${escape(detail)}</p></div></main></body></html>`;
}

function airDocumentSessions(document, panels) {
  const changed = airPanelKey(document.fileName);
  return [...panels.values()].filter(session =>
    !session.disposed && !session.unavailable && !session.panel?.disposed && session.airPath && airPanelKey(session.airPath) === changed);
}

async function postAirHistoryTickReady(session, panel) {
  const ready = session.airHistoryReady;
  if (!ready) return;
  session.airHistoryReady = null;
  const { context, sourceFingerprint, renderer, generation } = ready;
  if (session.disposed || session.unavailable || panel.disposed || session.panel !== panel ||
      session.bindingGeneration !== generation || session.sourceReturnContext !== context ||
      session.lastClientModel?.sourceFingerprint !== sourceFingerprint ||
      airViewerRenderer.currentIdentity(session, renderer) !== renderer ||
      !airCharacterShell.supports(session) || session.transferPinned || session.connectedAirBinding) return;
  try {
    const document = openAirDocument(session.airPath);
    if (!document || airBatchScope.sourceFingerprint(document.getText()) !== sourceFingerprint) return;
    assertAirSelectedOwnerCurrent(session);
    await panel.webview.postMessage({ type: 'airHistoryTickReady', context, sourceFingerprint });
  } catch (_) {
    // A stale source or owner cannot authorize readiness.
  }
}

function updateAirPreview(document, sessions = airDocumentSessions(document, openPanels), historyDirection, contentChanges) {
  for (const session of sessions) {
    const snapshot = contentChanges?.length ? airHistorySourceSnapshots.get(session) : undefined;
    if (snapshot) airHistorySourceSnapshots.delete(session);
    revokeAirCollisionEditReview(session);
    try {
      const previousFingerprint = session.lastClientModel?.sourceFingerprint;
      const text = document.getText();
      const model = clientModel(session, text);
      const message = { type: 'model', model };
      if (historyDirection && previousFingerprint && model.sourceFingerprint !== previousFingerprint &&
          airCharacterShell.supports(session) && !session.transferPinned && !session.connectedAirBinding) {
        const visible = session.panel.visible === true;
        message.history = { direction: historyDirection, previousFingerprint, visible };
        if (!visible) {
          session.airTickSelection = null;
          const context = session.sourceReturnContext;
          const renderer = session.airRenderer?.current;
          if (context && renderer && airViewerRenderer.currentIdentity(session, renderer) === renderer) {
            session.airHistoryReady = { context, sourceFingerprint: model.sourceFingerprint, renderer, generation: session.bindingGeneration };
          }
        }
      }
      matchAirHistoryCaretChange(session, document, message.history, model.sourceFingerprint, text, contentChanges);
      proveExternalAirHistoryCaret(session, snapshot, document, message.history, model, text, contentChanges);
      session.panel.webview.postMessage(message);
    }
    catch (error) { session.panel.webview.postMessage({ type: 'error', message: `AIR preview update failed: ${error.message}` }); }
  }
}

function refreshAirPushCatalog(filename) {
  const session = openPanels.get(airPanelKey(filename));
  if (!session || session.disposed) return;
  const document = openAirDocument(filename);
  if (document) updateAirPreview(document);
  else session.panel.webview.postMessage({ type: 'model', model: clientModel(session, fs.readFileSync(filename, 'utf8')) });
}

function updatePinnedAirTransferPreviews(document){for(const session of transferPanels.values())if(!session.disposed&&airPanelKey(session.airPath)===airPanelKey(document.fileName)){revokeAirCollisionEditReview(session);session.panel.webview.postMessage({type:'model',model:clientModel(session,document.getText())});}}

function handleAirDocumentChange(event, panels = openPanels) {
  if (event.contentChanges?.length) externalAirHistoryCaret = undefined;
  const sessions = airDocumentSessions(event.document, panels);
  if (sessions.length || /\.air$/i.test(event.document.fileName)) {
    if (Array.isArray(event.contentChanges) && event.contentChanges.length === 0) {
      for (const session of sessions) session.panel.webview.postMessage({ type: 'sourceSaveStatus', state: sourceState(event.document, path.basename(event.document.fileName)) });
      updatePinnedAirTransferPreviews(event.document);return;
    }
    let historyDirection;
    if (event.contentChanges?.length && vscode.TextDocumentChangeReason) {
      if (event.reason === vscode.TextDocumentChangeReason.Undo) historyDirection = 'undo';
      if (event.reason === vscode.TextDocumentChangeReason.Redo) historyDirection = 'redo';
    }
    updateAirPreview(event.document, sessions, historyDirection, event.contentChanges);updatePinnedAirTransferPreviews(event.document);return;
  }
  for (const session of panels.values()) {
    const changed = airPanelKey(event.document.fileName), pushScope = airPushOwnerScope(session);
    const relevant = [session.defPath, session.constantsPath, pushScope.ownerDef, pushScope.constantsPath, ...(session.sourcePaths || [])].some(filename => filename && airPanelKey(filename) === changed);
    if (!relevant) continue;
    const airDocument = vscode.workspace.textDocuments.find((item) => path.resolve(item.fileName) === path.resolve(session.airPath));
    if (airDocument) session.panel.webview.postMessage({ type: 'model', model: clientModel(session, airDocument.getText()) });
  }
}

function refreshAirSessionsForFiles(files, panels = openPanels) {
  const changed = new Set((files || []).map(item => path.resolve(typeof item === 'string' ? item : item?.fsPath || '')));
  for (const session of panels.values()) {
    if (changed.has(path.resolve(session.airPath))) { forgetAirHistorySource(session); session.airHistoryReady = null; revokeAirCollisionEditReview(session, { terminal: true }); session.panel.webview.postMessage({ type: 'collisionEditUnavailable', message: 'This AIR source was removed or renamed. Reopen the valid AIR path before editing collisions.' }); continue; }
    const relevant = [session.defPath, session.constantsPath, ...(session.sourcePaths || [])].filter(Boolean).some(filename => changed.has(path.resolve(filename)));
    if (!relevant) continue;
    const airDocument = vscode.workspace.textDocuments.find(item => !item.isClosed && airPanelKey(item.fileName) === airPanelKey(session.airPath));
    if (!airDocument) continue;
    try { session.panel.webview.postMessage({ type: 'model', model: clientModel(session, airDocument.getText()) }); }
    catch (error) { session.panel.webview.postMessage({ type: 'error', message: `AIR References became unavailable: ${error.message}` }); }
  }
}

function refreshAirCapabilityReferences(panels = openPanels, build = clientModel, documents = vscode.workspace.textDocuments, read = fs.readFileSync) {
  for (const session of panels.values()) {
    revokeAirCollisionEditReview(session);
    const document = documents.find(item => !item.isClosed && airPanelKey(item.fileName) === airPanelKey(session.airPath));
    session.exactUsageRoutes = new Map(); session.exactUsageConsumed = new Set(); session.exactUsageModel = { available: false, reason: 'Engine capability evidence is refreshing.', items: [], occurrences: [], issues: [] }; session.collisionReferenceModel = { available: false, reason: 'Engine capability evidence is refreshing.', items: [], perActionOmitted: {} };
    try { const text = document ? document.getText() : read(session.airPath, 'utf8'); session.panel.webview.postMessage({ type: 'model', model: build(session, text) }); }
    catch (error) { const reason = `AIR References are unavailable because capability refresh failed: ${error.message}`, prior = session.lastClientModel || { actions: [] }, unavailableUses = { available: false, reason, items: [], occurrences: [], issues: [] }, unavailableCollisions = { available: false, reason, items: [], perActionOmitted: {} }, model = { ...prior, exactActionUses: unavailableUses, collisionReferences: unavailableCollisions, referenceSummaries: Object.fromEntries((prior.actions || []).map(item => [item.number, { available: false, reason }])) }; session.exactUsageModel = unavailableUses; session.collisionReferenceModel = unavailableCollisions; session.lastClientModel = model; session.panel.webview.postMessage({ type: 'model', model }); session.panel.webview.postMessage({ type: 'error', message: reason }); }
  }
}

function requestActiveAirActionDeletion(context) {
  const viewType = 'ikemenAirWorkspace';
  if (context !== undefined && (!context || Array.isArray(context) || typeof context !== 'object' ||
      context.webviewSection !== 'airActions' || context.webview !== viewType)) return;
  const group = vscode.window.tabGroups?.activeTabGroup;
  const activeType = String(group?.activeTab?.input?.viewType || '').replace(/^mainThreadWebview-/, '');
  const matching = [...openPanels.values()].filter(session => {
    const panel = session.panel;
    return panel?.active === true && panel.viewType === viewType && !session.disposed && !session.unavailable &&
      !session.transferPinned && (!Number.isInteger(panel.viewColumn) || panel.viewColumn === group?.viewColumn);
  });
  if (activeType !== viewType || matching.length !== 1) {
    return vscode.window.showInformationMessage?.('Focus an animation in its AIR viewer, then use Delete there to review the selection.');
  }
  return matching[0].panel.webview.postMessage({ type: 'requestDelete' });
}

function registerAirViewer(context, sharedClsn2BatchService = null, sharedCapabilityResolver = null) {
  airOwnerChoiceStorage=context.workspaceState;
  airCharacterShell.configureHeader(context.globalState);
  airExtensionContext = context;
  clsn2BatchService = sharedClsn2BatchService;
  capabilityResolver = typeof sharedCapabilityResolver === 'function' ? sharedCapabilityResolver : () => ({});
  runtimeDraftStore = new RuntimeDraftStore(context.workspaceState);
  pushboxPreferences = new AirPushboxPreferences(context.workspaceState);
  assetWorkSets = new AssetWorkSets(context.workspaceState, vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath || process.cwd());
  context.subscriptions.push(
    vscode.commands.registerCommand('air.openAnimationPreview', (uri, options = {}) => { const forwarded={ ...options };if(Object.prototype.hasOwnProperty.call(options,'exactAuthority'))Object.defineProperty(forwarded,'exactAuthority',{value:options.exactAuthority});return openAirPreview(uri,forwarded); }),
    vscode.commands.registerCommand('air.importGifTimingHandoff', importGifTimingHandoff),
    vscode.commands.registerCommand('air.deleteSelectedFromViewer', requestActiveAirActionDeletion),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (externalAirHistoryCaret && editor !== externalAirHistoryCaret.editor) externalAirHistoryCaret = undefined;
      if (editor && /\.air$/i.test(editor.document.fileName) && !isClosingFile(editor.document.fileName) && !require('./entity_open_modes').isTextOnlySource(editor.document.fileName, context) && vscode.workspace.getConfiguration('ikemenZss').get('airAutoOpenWorkspace', false)) openAirPreview(editor.document.uri, { automatic: true, preserveFocus: true, sourceColumn: editor.viewColumn });
    }),
    vscode.window.onDidChangeTextEditorSelection((event) => {
      const session = openPanels.get(airPanelKey(event.textEditor.document.fileName));
      if (session) airHistorySourceSnapshots.delete(session);
      if (consumeExternalAirHistoryCaret(session, event) || !event.selections.length || !session || isAirHistoryCaretRemap(session, event)) return;
      const selection = selectionAtLine(event.textEditor.document.getText(), event.selections[0].active.line);
      if (selection) session.panel.webview.postMessage({ type: 'selectAction', ...selection });
    }),
    vscode.workspace.onDidChangeTextDocument(handleAirDocumentChange),
    vscode.workspace.onDidSaveTextDocument((document) => { const session = openPanels.get(airPanelKey(document.fileName)); if (session) session.panel.webview.postMessage({ type: 'sourceSaveStatus', state: sourceState(document, path.basename(document.fileName)) }); }),
    vscode.workspace.onDidDeleteFiles((event) => refreshAirSessionsForFiles(event.files)),
    vscode.workspace.onDidRenameFiles((event) => refreshAirSessionsForFiles(event.files.flatMap(item => [item.oldUri, item.newUri]))),
    require('./engine_capability_events').onDidChangeEngineCapabilities(() => refreshAirCapabilityReferences()),
    vscode.window.registerWebviewPanelSerializer('ikemenAirWorkspace', { deserializeWebviewPanel: deserializeAirPanel })
  );
  const releaseClosedSources = filenames => require('./entity_open_modes').releaseClosedSources(vscode, filenames);
  const tabsListener = vscode.window.tabGroups?.onDidChangeTabs?.(event => {
    if (event.closed?.length) releaseClosedSources(event.closed.filter(tab => !tab.input?.viewType).map(tab => tab.input?.uri?.fsPath));
  });
  const closeListener = tabsListener || vscode.workspace.onDidCloseTextDocument?.(document => releaseClosedSources([document.fileName]));
  if (closeListener) context.subscriptions.push(closeListener);
  const active = vscode.window.activeTextEditor; if (active && /\.air$/i.test(active.document.fileName) && !require('./entity_open_modes').isTextOnlySource(active.document.fileName, context) && vscode.workspace.getConfiguration('ikemenZss').get('airAutoOpenWorkspace', false)) openAirPreview(active.document.uri, { automatic: true, preserveFocus: true });
}

async function showAirAlignmentLayers(filename, projection, isCurrent = () => true, services = {}) {
  const resolved = path.resolve(filename || '');
  if (!isCurrent()) return { stale: true, drawn: 0, missing: 0 };
  const workspace = services.workspace || vscode.workspace, openPreview = services.openAirPreview || openAirPreview;
  const identity = airPanelKey(resolved), browserBinding = services.browserBinding;
  const match = browserBinding ? exactBrowserViewer(identity, browserBinding) : null;
  if (browserBinding && !match) return { unavailable: true, reason: 'Preview unavailable. Use Focus AIR Viewer to open the exact Viewer for this AIR.' };
  const current = () => {
    if (!isCurrent()) return false;
    if (!match) return true;
    const live = exactBrowserViewer(identity, browserBinding);
    return live?.candidate === match.candidate && live.exact.viewerBinding.ownerContext === match.exact.viewerBinding.ownerContext;
  };
  let session = match?.candidate || services.session || openPanels.get(identity);
  if (!session) session = await openPreview(vscode.Uri.file(resolved), { preserveFocus: true });
  if (!isCurrent()) return { stale: true, drawn: 0, missing: 0 };
  if (!session || !projection || projection.airPath !== resolved || !/^[A-F0-9]{64}$/.test(String(projection.sourceFingerprint || ''))) throw new Error('The Alignment Layers preview is not bound to this AIR source.');
  const document = (workspace.textDocuments || []).find(item => !item.isClosed && airPanelKey(item.fileName) === airPanelKey(resolved)) || await workspace.openTextDocument(resolved);
  if (airBatchScope.sourceFingerprint(document.getText()) !== projection.sourceFingerprint) throw new Error('The AIR source changed before the Alignment Layers preview could be shown. Refresh the browser first.');
  if (!current()) return { stale: true, drawn: 0, missing: 0 };
  const base = (projection.layers || []).find(layer => layer.kind === 'base');
  if (!base) throw new Error('The Alignment Layers preview has no exact base element.');
  await session.panel.webview.postMessage({ type: 'selectAction', action: base.identity.action, frameIndex: base.identity.elementIndex,
    ...(match ? { browserSelectionBinding: match.exact.viewerBinding } : {}) });
  const requested = (projection.layers || []).filter(layer => layer.kind !== 'base' && layer.visible === true), missingKeys = [];
  const items = requested.map((layer, order) => {
    const sprite = session.byKey.get(`${layer.sprite.group},${layer.sprite.index}`);
    if (!sprite) { missingKeys.push(layer.key); return null; }
    return { slot: `alignment:${layer.key}`, order: -80 + order, opacity: layer.kind === 'onion' ? 0.28 : layer.primary ? 0.72 : 0.5, frame: { group: layer.sprite.group, index: layer.sprite.index, x: layer.authored.x, y: layer.authored.y, flags: layer.authored.flags, blend: layer.authored.blend, scaleX: layer.authored.scaleX, scaleY: layer.authored.scaleY, angle: layer.authored.angle }, sprite: { axisX: sprite.axisX, axisY: sprite.axisY }, cacheKey: `alignment:${layer.sprite.group},${layer.sprite.index}`, dataUri: spriteDataUri(session.archive, sprite, null) };
  }).filter(Boolean);
  if (!current()) return { stale: true, drawn: 0, missing: 0 };
  await session.panel.webview.postMessage({ type: 'alignmentLayersPreview', compositionHash: projection.compositionHash, items });
  return { stale: false, drawn: items.length, missing: missingKeys.length, missingKeys: missingKeys.slice(0, 16), missingKeysOmitted: Math.max(0, missingKeys.length - 16), palette: 'source/default' };
}

function moveAirAlignmentLayerText(text, projection, dx, dy) {
  if (!projection || projection.schema !== 'ikemaker.air-alignment-layers' || projection.status !== 'ready' || projection.effects?.mutationAuthority !== false) throw new Error('The Alignment Layers projection is not a reviewed read-only model.');
  if (!Number.isSafeInteger(dx) || !Number.isSafeInteger(dy) || Math.abs(dx) > 4096 || Math.abs(dy) > 4096 || dx === 0 && dy === 0) throw new Error('Alignment movement must use whole X/Y deltas from -4096 to 4096, with at least one non-zero value.');
  const targets = projection.layers.filter(layer => layer.effectiveMoveTarget);
  if (!targets.length) throw new Error('Select at least one visible Alignment Layer as a move target.');
  let updated = String(text);
  for (const layer of targets) updated = updateFrameElement(updated, { action: layer.identity.action, frameIndex: layer.identity.elementIndex, group: layer.sprite.group, index: layer.sprite.index, x: layer.authored.x + dx, y: layer.authored.y + dy, time: layer.authored.rawTime, flags: layer.authored.flags, blend: layer.authored.blend, scaleX: layer.authored.scaleX, scaleY: layer.authored.scaleY, angle: layer.authored.angle });
  return { text: updated, targets };
}

function rebindAirAlignmentProjection(text, projection, request) {
  const logicalKey = layer => `${layer.kind}|${layer.identity.action}|${layer.identity.actionOccurrence}|${layer.identity.elementIndex}`;
  const sourceFingerprint = airBatchScope.sourceFingerprint(text), exactInput = {
    airPath: projection.airPath, text, sourceFingerprint,
    base: { action: Number(request.base.action), actionOccurrence: Number(request.base.actionOccurrence), elementIndex: Number(request.base.elementIndex) },
    alignment: request.alignment.map(item => ({ action: Number(item.action), actionOccurrence: Number(item.actionOccurrence), elementIndex: Number(item.elementIndex) })),
    onion: { before: Number(request.onion.before), after: Number(request.onion.after) }, states: [], primaryKey: null
  };
  const seed = createAirAlignmentLayers(exactInput), prior = new Map(projection.layers.map(layer => [logicalKey(layer), layer])), nextByLogical = new Map(seed.layers.map(layer => [logicalKey(layer), layer]));
  if (prior.size !== nextByLogical.size || [...prior.keys()].some(key => !nextByLogical.has(key))) throw new Error('The edited AIR elements could not be rebound to the reviewed alignment composition. Use Undo and refresh the browser.');
  const states = seed.layers.map(layer => { const old = prior.get(logicalKey(layer)); return { key: layer.key, visible: old.visible, selected: old.selected }; });
  const priorPrimary = projection.layers.find(layer => layer.key === projection.primaryKey), primaryKey = priorPrimary ? nextByLogical.get(logicalKey(priorPrimary))?.key || null : null;
  const rebound = createAirAlignmentLayers({ ...exactInput, states, primaryKey });
  return deepFreeze({
    sourceFingerprint, base: exactInput.base, alignment: exactInput.alignment, onion: exactInput.onion,
    states: rebound.layers.map(layer => ({ key: layer.key, visible: layer.visible, selected: layer.selected })), primaryKey: rebound.primaryKey,
    compositionHash: rebound.compositionHash
  });
}

async function applyAirAlignmentMove(filename, request, services = {}) {
  const resolved = path.resolve(filename || ''), session = services.session || openPanels.get(airPanelKey(resolved));
  if (!session) throw new Error('Open the AIR viewer before applying an Alignment Layers move.');
  if (session.sourceMutationBusy || session.sourceSaveBusy) throw new Error('Wait for the current AIR edit or save to finish.');
  const workspace = services.workspace || vscode.workspace, window = services.window || vscode.window, replaceDocument = services.replaceAirDocument || replaceAirDocument, finishEdit = services.finishFrameEdit || finishFrameEdit;
  const dx = Number(request.dx), dy = Number(request.dy);
  if (!Number.isSafeInteger(dx) || !Number.isSafeInteger(dy) || Math.abs(dx) > 4096 || Math.abs(dy) > 4096 || dx === 0 && dy === 0) throw new Error('Alignment movement must use whole X/Y deltas from -4096 to 4096, with at least one non-zero value.');
  const document = await workspace.openTextDocument(resolved), text = document.getText(), fingerprint = airBatchScope.sourceFingerprint(text);
  const projection = createAirAlignmentLayers({ airPath: path.normalize(resolved), text, sourceFingerprint: String(request.sourceFingerprint || ''), base: request.base, alignment: request.alignment, onion: request.onion, states: request.states, primaryKey: request.primaryKey });
  if (projection.sourceFingerprint !== fingerprint) throw new Error('The AIR source changed before the alignment move review.');
  const planned = moveAirAlignmentLayerText(text, projection, dx, dy), targets = planned.targets;
  const choice = `Move ${targets.length} element${targets.length === 1 ? '' : 's'}`;
  const answer = await window.showWarningMessage(`Move ${targets.length} exact AIR element${targets.length === 1 ? '' : 's'} by X ${dx >= 0 ? '+' : ''}${dx}, Y ${dy >= 0 ? '+' : ''}${dy}?`, { modal: true, detail: 'This applies one reviewed edit to the open AIR document. It supports VS Code Undo; saving still follows the AIR Auto Save setting.' }, choice);
  if (answer !== choice) return { status: 'cancelled', message: 'Alignment move cancelled.' };
  if (session.sourceMutationBusy || session.sourceSaveBusy) throw new Error('Another AIR edit or save started while the alignment move was being reviewed. Nothing was applied.');
  const currentDocument = await workspace.openTextDocument(resolved);
  if (currentDocument !== document || currentDocument.version !== document.version || currentDocument.getText() !== text) throw new Error('The AIR source changed while the alignment move was being reviewed. Nothing was applied.');
  if (session.sourceMutationBusy || session.sourceSaveBusy) throw new Error('Another AIR edit or save started while the alignment move was being reviewed. Nothing was applied.');
  const continuation = rebindAirAlignmentProjection(planned.text, projection, request);
  services.assertCurrent?.();
  session.sourceMutationBusy = true;
  try {
    const current = await replaceDocument(session, planned.text, { document: currentDocument, version: currentDocument.version, text });
    await finishEdit(session, current, { action: projection.layers[0].identity.action, frameIndex: projection.layers[0].identity.elementIndex, status: `Moved ${targets.length} exact AIR element${targets.length === 1 ? '' : 's'}. VS Code Undo is available.` });
    return { status: 'applied', message: `Moved ${targets.length} exact AIR element${targets.length === 1 ? '' : 's'}.`, continuation };
  } finally { session.sourceMutationBusy = false; }
}

function viewerCompanionSelectionBinding(session) {
  if(!openPanels.hasValue(airPanelKey(session.airPath),session))return null;
  const origin=require('./air_inspector_companion').browserViewerOrigin(session.airPath,session.panel);
  if(!origin?.ownerContext||!origin.sourceFingerprint||origin.unresolvedOwner||!origin.current())return null;
  if(origin.ownerDef&&airLiveDocument(origin.ownerDef)?.isDirty)return null;
  try { if(readAirSource(session.airPath).sourceHash.toUpperCase()!==origin.sourceFingerprint)return null; }
  catch(_){return null;}
  const {sourceFingerprint,ownerContext}=origin;
  return {
    browserBinding:{ownerDef:origin.ownerDef||'',sffPath:origin.sffPath||'',sourceFingerprint,
      ...(origin.uiOwner?{uiOwner:origin.uiOwner,uiOwnerHash:origin.uiOwnerHash}:{})},
    viewerBinding:{sourceFingerprint,ownerContext}
  };
}

async function captureAssignedAirFrameSprite(owner) {
  const same = (left, right) => Boolean(left && right && activeDefChoice.identity(left) === activeDefChoice.identity(right));
  const matches = () => [...openPanels.values()].filter(session =>
    !session.disposed && !session.unavailable && !session.transferPinned && !session.uiOwner &&
    same(session.airPath, owner.airPath) && same(session.sffPath, owner.sffPath) &&
    same(session.activeOwner?.defPath, owner.defPath));
  const candidates = matches();
  if (candidates.length !== 1) throw new Error(candidates.length
    ? 'More than one matching AIR Viewer is open. Close the extra tab and choose the intended AIR frame.'
    : 'Open the assigned AIR in the Viewer for this Character DEF and select a frame first.');
  const [session] = candidates;
  const generation = session.bindingGeneration, panel = session.panel;
  const current = () => {
    const open = matches();
    if (open.length !== 1 || open[0] !== session || session.panel !== panel ||
        session.bindingGeneration !== generation || session.sourceMutationBusy || session.sourceSaveBusy ||
        session.runtimeBusy || isClosingFile(session.airPath) || isClosingOwner(owner.defPath) ||
        session.activeOwner?.defHash !== owner.defHash) return false;
    const fresh = activeDefChoice.readOwner(session.airPath, 'air', owner.defPath,
      { openDocuments: vscode.workspace.textDocuments || [] });
    return Boolean(fresh && !fresh.dirty && fresh.defHash === owner.defHash && same(fresh.sffPath, owner.sffPath));
  };
  if (!current()) throw new Error('The AIR Viewer or its Character DEF changed. Reopen the exact assigned AIR.');

  let snapshot;
  if (!await require('./asset_workspace').capture(panel, value => { snapshot = value; }, 'air-frame-sprite')) {
    throw new Error('Finish or revert AIR edits first. If the AIR Viewer did not respond, keep it open beside the SFF Viewer and try again.');
  }
  const selected = session.sourceReturnSelection;
  const source = readAirSource(session.airPath);
  const saved = readBoundedStableFile(fs,session.airPath,MAX_EXACT_AIR_BYTES,'AIR source').toString('utf8');
  if (source.dirty) throw new Error('Save or revert the assigned AIR before switching to its frame sprite.');
  if (saved.replace(/^\uFEFF/,'') !== source.text.replace(/^\uFEFF/,''))
    throw new Error('The open AIR no longer matches its saved source. Refresh the AIR Viewer and select the frame again.');
  if (!current() || !selected || selected.origin !== session.airRenderer?.current ||
      snapshot?.reference?.group !== selected.action || snapshot.reference.frameIndex !== selected.frameIndex ||
      selected.sourceFingerprint !== source.sourceHash.toUpperCase()) {
    throw new Error('The AIR frame is missing or stale. Select an exact authored frame again in the assigned AIR Viewer.');
  }
  const token = require('./air_source_return').prepareAirSourceReturn(session, { documents: vscode.workspace.textDocuments || [] });
  if (!token || !same(token.ownerDef, owner.defPath) || !same(token.sffPath, owner.sffPath) ||
      token.action !== selected.action || token.frameIndex !== selected.frameIndex ||
      !Number.isSafeInteger(token.frameGroup) || !Number.isSafeInteger(token.frameNumber) ||
      token.frameGroup < 0 || token.frameNumber < 0) {
    throw new Error('Choose a unique authored AIR Action frame that references a sprite.');
  }
  return { group:token.frameGroup, number:token.frameNumber, sffHash:token.sffHash,
    isCurrent() {
      return current() && session.sourceReturnSelection === selected &&
        !airLiveDocument(session.airPath)?.isDirty && readAirSource(session.airPath).sourceHash === source.sourceHash;
    } };
}

function exactBrowserViewer(identity, browserBinding) {
  const uiOwner=browserBinding?.uiOwner??'';
  if(!browserBinding||typeof browserBinding.ownerDef!=='string'||typeof browserBinding.sffPath!=='string'||typeof uiOwner!=='string')return null;
  const pathKey=value=>value?airPanelKey(value):'';
  const matches=[];
  for(const candidate of openPanels.values()){
    if(airPanelKey(candidate.airPath)!==identity||pathKey(candidate.uiOwner)!==pathKey(uiOwner))continue;
    const exact=viewerCompanionSelectionBinding(candidate),expected=exact?.browserBinding;
    if(expected&&browserBinding.sourceFingerprint===expected.sourceFingerprint&&pathKey(browserBinding.ownerDef)===pathKey(expected.ownerDef)&&
        pathKey(browserBinding.sffPath)===pathKey(expected.sffPath)&&(browserBinding.uiOwnerHash??'')===(expected.uiOwnerHash??'')){
      matches.push({candidate,exact});
    }
  }
  const active=matches.filter(match=>match.candidate.panel.active===true);
  return active.length===1?active[0]:matches.length===1?matches[0]:null;
}

function selectAirAction(filename, action, frameIndex, marked, anchor, options={}) {
  const identity=airPanelKey(filename),{browserBinding,marksOnly}=options;
  let session=openPanels.get(identity),browserSelectionBinding;
  if(browserBinding!==undefined||marksOnly===true){
    const match=exactBrowserViewer(identity,browserBinding);
    if(!match)return false;
    session=match.candidate;
    browserSelectionBinding=match.exact.viewerBinding;
  }
  if(!session)return false;
  session.panel.webview.postMessage({type:'selectAction',action:Number(action),frameIndex,marked,anchor,
    ...(browserSelectionBinding?{browserSelectionBinding,marksOnly:marksOnly===true}:{})});
  return true;
}
async function mutateAirActions(filename, message, options = {}) {
  options.assertCurrent?.();
  const key=airPanelKey(filename);
  const assertUiAssignment=options.uiOwner?()=>{
    const proof=resolveUiAirAssignment(filename,options.uiOwner,{savedOnly:true});
    if(!proof||proof.uiOwnerHash!==options.uiOwnerHash||airPanelKey(proof.sffPath||'.')!==airPanelKey(options.sffPath||'.')||
        readAirSource(filename).sourceHash.toUpperCase()!==message.sourceFingerprint){
      throw new Error('The UI AIR, its owning DEF or SFF changed. Refresh the Actions Browser before editing.');
    }
    return proof;
  }:null;
  const ui=assertUiAssignment?.();
  let session = ui?findUiAirSession(key,ui.uiOwner):openPanels.get(key);
  if (!session) session = await openAirPreview(vscode.Uri.file(filename), {
    preserveFocus: true, ownerDef: options.ownerDef, ...ui, ...(ui?{assetOpenMode:'new'}:{})
  });
  if (!session) throw new Error('The AIR workspace could not be opened.');
  if((session.uiOwner||'')!==(ui?.uiOwner||''))throw new Error('The Actions Browser and AIR Viewer have different UI bindings. Open the exact UI AIR before editing.');
  if (options.ownerDef && activeDefChoice.identity(options.ownerDef) !== activeDefChoice.identity(session.defPath)) {
    throw new Error('The Actions Browser and AIR Viewer have different character DEFs. Choose the same owner in both before editing.');
  }
  assertAirSelectedOwnerCurrent(session, true);
  if (session.sourceMutationBusy || session.sourceSaveBusy) throw new Error('Wait for the current AIR edit or save to finish.');
  const {panel,bindingGeneration:generation}=session;
  const assertCurrentBinding = assertUiAssignment || options.assertCurrent ? () => {
    options.assertCurrent?.();
    if (assertUiAssignment) {
      if(!openPanels.hasValue(key,session)||session.panel!==panel||session.disposed||session.unavailable||session.bindingGeneration!==generation||
          session.uiOwner!==ui.uiOwner||airPanelKey(session.sffPath||'.')!==airPanelKey(ui.sffPath||'.')){
        throw new Error('The UI AIR Viewer changed. Reopen its exact Actions Browser before editing.');
      }
      assertUiAssignment();
    }
  } : undefined;
  assertCurrentBinding?.();
  session.sourceMutationBusy = true;
  try { return await handleActionMutation(session, message, assertCurrentBinding); }
  finally { session.sourceMutationBusy = false; }
}

module.exports = { MAX_EXACT_DEF_BYTES, MAX_EXACT_SOURCE_BYTES, MAX_EXACT_AIR_BYTES, MAX_COLLISION_EDIT_PREPARE_AFFECTED, COLLISION_APPEARANCE_DEFAULTS, COLLISION_APPEARANCE_STORAGE_KEY, COLLISION_APPEARANCE_SCHEMA, normalizeCollisionAppearancePreference, decodeCollisionAppearancePreference, loadCollisionAppearancePreference, saveCollisionAppearancePreference, parseAir, inferSff, inferCharacterFiles, clientModel, viewerHtml, airRestoreStatusHtml, airActionListAvailability, airActionFocusIndex, existingAirSourceColumn, validateExactAirAuthority, openAirPreview, openConnectedAir, makeConnectedAirBinding, connectedAirInventory, connectedAirDisplayItems, resolveAirCharacterFiles, proveConnectedAirBrowserBinding, deserializeAirPanel, updateAirPreview, handleAirDocumentChange, refreshAirSessionsForFiles, refreshAirCapabilityReferences, chooseAirBatchScope, registerAirViewer, attachMessages, pinnedSourceMessageAllowed, requestAirViewerHistory, autoSaveAirDocument, saveAirCopy, finishFrameEdit, selectAirAction, showAirAlignmentLayers, moveAirAlignmentLayerText, rebindAirAlignmentProjection, applyAirAlignmentMove, mutateAirActions, importGifToAir, importGifTimingHandoff, shaderAirCommandOptions, frameBatchToken, resolveFrameBatchTargets, reviewedFramePropertySequence, replaceAirDocument, exactUsageContext, decorateExactReferenceSnapshot, decorateExactActionUses, currentExactActionUseRoute, openExactActionUseRoute, showSourceWithAirEscape, collisionCapabilityProjection, collisionRuntimeOptions, collisionRuntimeDraftEntries, assertLegacyRuntimeWriterAllowed, revokeAirCollisionEditReview, revokeAirCollisionEditReviewForRequest, exactCollisionEditPrepareRequest, exactCollisionEditPrepareEnvelope, buildAirCollisionEditPrepare, handleAirCollisionEditPrepareMessage, buildAirCollisionEditReview, applyReviewedAirCollisionEdit, handleAirCollisionEditApplyMessage, previousCollisionCopyPlan, collisionClipboardMutationPlan, collisionNudgeMutationPlan, mutateCollisionNudge, airRetainedState, normalizeAirRetainedState, prepareAirBinding, applyAirBinding, suspendAirPanel, createAirRetargetAdapter, openAirTransferEndpoint, bindAirTransferHandle, updateAirTransferRole, focusAirTransferEndpoint, closeAirTransferSession };
module.exports.captureAssignedAirFrameSprite = captureAssignedAirFrameSprite;
module.exports.airGestureOwner = airGestureOwner;
module.exports.airGesturePanels = airGesturePanels;
module.exports.prepareAirActionSequenceSources = prepareAirActionSequenceSources;
module.exports.reviewAirTickEdit = reviewAirTickEdit;
module.exports.prepareAirTickPropertyClipboard = prepareAirTickClipboard;
module.exports.prepareAirTickClipboard = prepareAirTickClipboard;
module.exports.setAirTickSelection = setAirTickSelection;
module.exports.airPushLanguage = airPushLanguage;
module.exports.resolveUiAirAssignment = resolveUiAirAssignment;
module.exports.refreshAirPushCatalog = refreshAirPushCatalog;
module.exports.captureSourceReturnForPanel=(panel,sourceFile)=>{const session=[...openPanels.values()].find(item=>item.panel===panel);if(!session)return false;try{return require('./air_source_return').captureAirSourceReturn(session,{documents:vscode.workspace.textDocuments,sourceFile});}catch(_){return false;}};

module.exports.refreshPairedAir=refreshPairedAir;
module.exports.refreshTransferredSprites=async function(archive){
  const key=airPanelKey(archive.filename);
  for(const session of new Set([...openPanels.values(),...transferPanels.values()])){
    if(session.disposed||!session.sffPath||airPanelKey(session.sffPath)!==key)continue;
    session.archive=archive;
    session.byKey=spritesByKey(archive);
    await session.panel.webview.postMessage({type:'model',model:clientModel(session,readAirSource(session.airPath).text)});
  }
};
