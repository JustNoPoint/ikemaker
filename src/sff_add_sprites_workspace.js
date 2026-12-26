'use strict';

const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const vscode = require('vscode');
const { preferredViewerColumn, trackViewerPanel } = require('./viewer_group');
const { launchControlsHtml, launchControlsClientScript, handleLaunchMessage } = require('./launch_controls');
const writerPreference = require('./sff_writer_preference');
const creator = require('./sff_creator_workspace');
const needsPaletteHandoff = require('./sff_needs_palette_handoff');
const { prepareGuidedSource } = require('./sff_guided_intake');
const { COMPACT_LAYER_PREPARATION, prepareCompactLayerConversion } = require('./sff_compact_layer_conversion_review');

const COMMAND = 'sff.openAddSprites';
const NEAREST_REVIEW_PAGE_SIZE = 16;
const compactNewInputHelp = 'This view imports ordinary indexed PNG8 images. For other inputs, open Full Quick Add before choosing images.';
const compactNewActions = new Set([
  'batchPreview','chooseFiles','chooseNewSff','removeDestination','changeWriter','invalidateWriteReview','reviewAlternate','writeAlternate','cancel'
]);
const sessions = new Map();
let newOnlyCounter = 0;
const addSpritesPanels = new Set(); // full panels that can receive the development-only Arm handshake
let armRequest = null; // { token, panel, consumed } — one finite command-issued arm request
function currentActiveAddSpritesPanel() {
  const actives = [...addSpritesPanels].filter(panel => panel && panel.active === true);
  return actives.length === 1 ? actives[0] : null;
}
const json = value => JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
const keyOf = filename => path.resolve(filename).toLowerCase();
const MAX_COMPACT_SOURCES = 4096, MAX_SOURCE_BYTES = 64 * 1024 * 1024, MAX_TOTAL_BYTES = 256 * 1024 * 1024, MAX_TOTAL_PIXELS = 268435456;
function finiteIntakeValue(value) { const number = Number(value); return Number.isSafeInteger(number) && number >= 0 && number <= 65535 ? number : undefined; }
function targetGroupOccupancy(target = {}) {
  const groups = new Map();
  for (const identity of Array.isArray(target.identities) ? target.identities : []) {
    const match = /^(\d+),(\d+)$/.exec(String(identity));
    if (!match) continue;
    const group = Number(match[1]), index = Number(match[2]);
    if (!Number.isSafeInteger(group) || group < 0 || group > 65535 || !Number.isSafeInteger(index) || index < 0 || index > 65535) continue;
    if (!groups.has(group)) groups.set(group, new Set());
    groups.get(group).add(index);
  }
  return Object.freeze(Object.fromEntries([...groups].sort(([a], [b]) => a - b).map(([group, indexes]) => [String(group), Object.freeze([...indexes].sort((a, b) => a - b))])));
}
function byteHash(filename) { return crypto.createHash('sha256').update(fs.readFileSync(filename)).digest('hex').toUpperCase(); }
function createStageAuthority() { let consumed = false; return Object.freeze({ consume() { if (consumed) throw new Error('This reviewed Add Sprites request was already used. Reopen it for another batch.'); consumed = true; }, get consumed() { return consumed; } }); }
function addSpritesControlAvailability(state = {}) {
  const count = Math.max(0, Number(state.sourceCount) || 0), pending = state.pending === true, terminal = state.terminal === true;
  const common = pending ? 'Wait for the current Add Sprites action to finish.' : terminal ? 'This reviewed Add Sprites session is complete. Close and reopen it for another batch.' : '';
  const sourceReason = !count ? 'Choose images or a sprite sheet first.' : state.nonPng ? 'Standard Add Sprites accepts PNG sources only. Choose PNG files or use Advanced SFF Creator.' : '';
  const guidedReason = String(state.guidedProblem || ''), appliedReason = String(state.appliedPaletteProblem || '');
  const coordinateReason = state.coordinatesValid === false ? 'Enter whole-number group, index, and axis values within the displayed limits.' : '';
  const writerReason = state.paletteChoice === 'true-color' && state.writerMode === 'both' ? 'Both writers comparison cannot yet validate True Color safely. Select IKEMaker or SprMake2 in Output above.' : state.writerStale ? 'The shared writer changed elsewhere. Review shared writer or choose Output above; selected images and review choices are retained.' : '';
  const trueColorReason = state.trueColor && state.paletteChoice !== 'true-color' && state.paletteChoice !== 'needs-palette' && state.paletteChoice !== 'quick-index' && !String(state.paletteChoice).startsWith('master:') && !state.exactImageEligible
    ? (state.targetVersion === '2.1' ? 'Choose True Color or Needs Palette for the selected true-color PNGs.' : `SFF ${state.targetVersion || ''} requires true-color PNGs to use Needs Palette.`)
    : state.paletteChoice === 'true-color' && state.targetVersion !== '2.1' ? `SFF ${state.targetVersion || ''} cannot store true-color sprites. Choose Needs Palette.` : '';
  const stageReason = common || sourceReason || coordinateReason || guidedReason || appliedReason || trueColorReason || (state.paletteChoice === 'needs-palette' ? 'Continue to Palette Workshop or Advanced SFF Creator to resolve Needs Palette.' : '') || writerReason;
  const advancedReason = common || sourceReason || coordinateReason || trueColorReason || writerReason;
  const paletteReason = common || sourceReason || (state.paletteChoice !== 'needs-palette' ? 'Choose Needs Palette before opening Palette Workshop.' : '');
  return Object.freeze({
    choose: Object.freeze({ disabled: Boolean(common), reason: common }),
    clear: Object.freeze({ disabled: Boolean(common || !count), reason: common || (!count ? 'There are no selected images to clear.' : '') }),
    stage: Object.freeze({ disabled: Boolean(stageReason), reason: stageReason }),
    advanced: Object.freeze({ disabled: Boolean(advancedReason), reason: advancedReason }),
    paletteWorkshop: Object.freeze({ disabled: Boolean(paletteReason), reason: paletteReason }),
    cancel: Object.freeze({ disabled: pending, reason: pending ? 'Wait for the current Add Sprites action to finish before closing.' : '' }),
    reviewFields: Object.freeze({ disabled: Boolean(common), reason: common })
  });
}
async function consumeStageAuthority(authority, operation) { authority.consume(); return operation(); }
function boundedPngSource(filename, pixelBudget = MAX_TOTAL_PIXELS, io = fs) {
  const absolute = path.resolve(filename), fd = io.openSync(absolute, 'r');
  try {
    const before = io.fstatSync(fd);
    if (!before.isFile() || before.size > MAX_SOURCE_BYTES) throw new Error(`${path.basename(absolute)} exceeds the 64 MiB Standard intake limit.`);
    const buffer = Buffer.allocUnsafe(before.size + 1); let offset = 0;
    while (offset < buffer.length) { const count = io.readSync(fd, buffer, offset, buffer.length - offset, offset); if (!count) break; offset += count; }
    const after = io.fstatSync(fd);
    if (offset !== before.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.dev !== before.dev || after.ino !== before.ino) throw new Error(`${path.basename(absolute)} changed while it was being admitted. Choose it again.`);
    const admitted = buffer.subarray(0, offset);
    if (admitted.length < 33 || admitted.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a' || admitted.toString('ascii', 12, 16) !== 'IHDR') throw new Error(`${path.basename(absolute)} is not a valid PNG.`);
    const width = admitted.readUInt32BE(16), height = admitted.readUInt32BE(20), pixels = width * height;
    if (!width || !height || !Number.isSafeInteger(pixels) || pixels > pixelBudget) throw new Error(`${path.basename(absolute)} exceeds the remaining Standard intake decoded-pixel limit.`);
    const source = creator.sourceFromFile(absolute, {}, admitted);
    return { source, buffer: admitted, bytes: admitted.length, pixels, hash: crypto.createHash('sha256').update(admitted).digest('hex').toUpperCase() };
  } finally { io.closeSync(fd); }
}

function selectedSpriteDefaults(filename, physicalIndex) {
  const fallback = Object.freeze({ group: 0, startIndex: 0, anchor: 'bottom-center', offsetX: 0, offsetY: 0, sourcePhysicalIndex: null });
  const index = Number(physicalIndex);
  if (!Number.isSafeInteger(index) || index < 0) return fallback;
  const sprite = require('./sff_reader').readSff(path.resolve(filename)).sprites[index];
  if (!sprite || sprite.index !== index) return fallback;
  return Object.freeze({
    group: sprite.group,
    startIndex: Math.min(65535, sprite.number + 1),
    anchor: 'top-left',
    offsetX: sprite.axisX,
    offsetY: sprite.axisY,
    sourcePhysicalIndex: index
  });
}

async function chooseGuidedBatch(api, sourcePaths = null, sheet = false, reviewCuts, { indexedOnly = false } = {}) {
  let picked;
  if (sourcePaths) {
    picked = sourcePaths.map(fsPath => ({ fsPath }));
  } else {
    picked = await api.window.showOpenDialog({
      title: indexedOnly ? 'Choose indexed PNG8 sprite sources' : sheet ? 'Choose a sprite sheet' : 'Choose PNG, GIF or PSD sprite sources',
      canSelectFiles: true, canSelectFolders: false, canSelectMany: !sheet,
      filters: indexedOnly ? { 'Indexed PNG sprites': ['png'] } : sheet ? { 'Sprite sheets': ['png', 'psd', 'pcx'] } : { 'Sprite sources': ['png', 'gif', 'psd'] }
    });
  }
  if (!picked?.length) return null;
  if (indexedOnly && picked.some(item => !/\.png$/i.test(item.fsPath))) throw Error(compactNewInputHelp);
  if (picked.length > MAX_COMPACT_SOURCES) throw new Error(`Guided intake accepts at most ${MAX_COMPACT_SOURCES} source files.`);
  if (picked.reduce((sum, item) => sum + fs.statSync(item.fsPath).size, 0) > MAX_TOTAL_BYTES) throw new Error('The selected source batch exceeds the 256 MiB guided intake limit.');
  const psdCount = picked.filter(item => /\.psd$/i.test(item.fsPath)).length;
  const psdChoice = psdCount && !sheet ? await api.window.showQuickPick([{ label: 'Flattened composites', description: `One authored composite per PSD (${psdCount} documents).`, mode: 'composite' }, { label: 'Separate body / cosmetic layers…', description: 'Import Base and up to four artwork layers, plus an optional solid transparency background.', mode: 'layers' }, { label: 'Isolated raw layers (ignore layer appearance)…', description: 'Intentionally ignore layer visibility, opacity and blend settings; preserve stored pixel alpha instead of merged appearance.', mode: 'raw-layers' }], { title: `How should the ${psdCount} PSD document(s) enter this batch?` }) : null;
  if (psdCount && !sheet && !psdChoice) return null;
  const records = new Map(), sources = [], batches = []; let totalBytes = 0, totalPixels = 0, psdOrdinal = 0;
  try {
    for (const item of picked) {
      const documentOrdinal = /\.psd$/i.test(item.fsPath) ? psdOrdinal++ : null;
      const configuration = api.workspace?.getConfiguration?.('ikemenZss');
      const prepare = sheet ? require('./sff_quick_sheet_intake').prepareQuickSheet : prepareGuidedSource;
      const batch = await prepare(item.fsPath, api, { reviewCuts, psdMode: psdChoice?.mode, ffmpeg: configuration?.get('ffmpegPath', 'ffmpeg') || 'ffmpeg', imageMagick: configuration?.get('imageMagickPath', 'magick') || 'magick' });
      if (!batch) { for (const owned of batches) owned.dispose(); return null; }
      batches.push(batch);
      for (const row of batch.rows) {
        const sequenceOrdinal = sheet ? row.sequenceOrdinal : documentOrdinal;
        if (sources.length >= MAX_COMPACT_SOURCES) throw new Error('The extracted batch exceeds the 4096-image guided intake limit.');
        const admitted = boundedPngSource(row.filename, MAX_TOTAL_PIXELS - totalPixels), source = admitted.source, id = `guided-${crypto.randomUUID()}`;
        if (indexedOnly && (source.colorType !== 3 || source.bitDepth !== 8 || row.role !== 'image')) throw Error(compactNewInputHelp);
        totalBytes += admitted.bytes; totalPixels += admitted.pixels;
        if (totalBytes > MAX_TOTAL_BYTES) throw new Error('The extracted PNG batch exceeds the 256 MiB guided intake limit.');
        records.set(id, { name: row.label + (row.layerRole ? ` · ${row.layerRole}` : ''), path: row.filename, hash: admitted.hash, bytes: admitted.bytes, width: source.width, height: source.height, bitDepth: source.bitDepth, colorType: source.colorType, originalProof: batch.assertSourceOriginal || row.assertOriginal, provenance: {...row.provenance,sequenceOrdinal} });
        sources.push({ ...(sources.length < 32 ? require('./sff_intake_preview').previewData(admitted.buffer) : {}), id, name: row.label + (row.layerRole ? ` · ${row.layerRole}` : ''), width: source.width, height: source.height, kind: 'png', indexed: source.colorType === 3 && [1, 2, 4, 8].includes(source.bitDepth), role: row.role, sourceKey: `${row.provenance.sourceFile}:${row.provenance.sourceByteHash}`, sourceFrameCount: row.provenance.sourceFrameCount, sourceOrdinal: row.provenance.sourceOrdinal, layerRole: row.layerRole || null, suggestedSlot: row.suggestedSlot, sequenceOrdinal, sheetIdentity: row.provenance?.sheet?.identity || null, imagePalette: require('./sff_exact_image_palette').imagePaletteAvailability(admitted.buffer), layerMetadata: row.layerMetadata || null, layerPolicy: row.provenance.layerPolicy, delayMs: row.delayMs ?? null, timingAvailable: row.timingAvailable ?? null });
      }
    }
    if (['layers', 'raw-layers'].includes(psdChoice?.mode)) {
      const separate = sources.filter(item => item.role === 'separate-layer'), supported = item => { const layer = item.layerMetadata; return layer.metadataKnown?.visibility && layer.metadataKnown?.opacity && layer.metadataKnown?.blend && layer.visible !== false && layer.opacity === 1 && (!layer.compose || ['normal', 'over'].includes(layer.compose)); };
      const selected = await api.window.showQuickPick(separate.map(item => ({ label: item.name, description: `${item.width}×${item.height} canvas; page ${item.layerMetadata.index}; offset ${item.layerMetadata.x},${item.layerMetadata.y}; ${item.layerMetadata.metadataKnown?.visibility ? (item.layerMetadata.visible ? 'visible' : 'hidden') : 'visibility unknown'}; opacity ${item.layerMetadata.metadataKnown?.opacity ? item.layerMetadata.opacity : 'unknown'}; blend ${item.layerMetadata.compose || 'unknown'}`, detail: psdChoice.mode === 'raw-layers' ? 'Layer appearance ignored in isolated raw mode.' : supported(item) ? undefined : 'Unavailable in Separate layers. Choose Flattened composites to retain its appearance.', picked: psdChoice.mode === 'raw-layers' || supported(item), item })), { title: `Review ${separate.length} ${psdChoice.mode === 'raw-layers' ? 'isolated raw' : 'separate'} pages across ${psdCount} PSDs`, canPickMany: true, placeHolder: 'Keep the body/cosmetic pages you intend; unselected and absent pages are not invented.' });
      if (!selected?.length) { for (const batch of batches) batch.dispose(); return null; }
      if (psdChoice.mode !== 'raw-layers' && selected.some(choice => !supported(choice.item))) throw new Error('A selected PSD layer has unknown or unsupported visibility, opacity or blend settings that isolated import cannot reproduce. Deselect it or choose flattened composites.');
      const keep = new Set(selected.map(choice => choice.item.id));
      for (let at = sources.length - 1; at >= 0; at--) if (sources[at].role === 'separate-layer' && !keep.has(sources[at].id)) { records.delete(sources[at].id); sources.splice(at, 1); }
    }
    return { records, sources, batches, dispose() { for (const batch of batches) batch.dispose(); } };
  } catch (error) { for (const batch of batches) batch.dispose(); throw error; }
}

function embeddedWritePlan(result, targetSeal, writer, sources, admitted, message) {
  if (!result.buildReady || !result.plan.ready.length) throw Error(result.limitation || 'There are no sprites ready to write.');
  const storedPalette = result.draft.storedSpritePaletteId || '';
  const rows = result.plan.ready.map(row => ({
    source: row.source.provenance?.quickLayer && row.source.provenance.layerMetadata?.name
      ? path.basename(row.source.provenance.sourceFile)+' · '+row.source.provenance.layerMetadata.name
      : row.source.name,
    identity: row.identity || `${row.group},${row.number}`,
    palette: row.paletteId || (row.paletteChoice !== 'true-color' && result.draft.configuration.paletteMode === 'target' ? result.draft.addedSpritePaletteId : ''),
    paletteChoice: row.paletteChoice,
    axisX: row.axisX, axisY: row.axisY,
    sourceHash: row.source.byteHash
  }));
  const skipped = result.skippedSourceRows.map(row => ({ identity: row.identity, reason: row.reason }));
  const assignmentNotes = [];
  if (Array.isArray(message.layerPlan)) {
    const slots = new Map(message.layerPlan.flatMap(row => row.sourceIds.map(id => [id, row.slot])));
    for (const source of sources) {
      if (slots.get(source.id)==='skip') skipped.push({ identity:source.name, reason:'Skip assignment' });
    }
    const backgrounds = sources.filter(source => slots.get(source.id)==='background');
    if (backgrounds.length) assignmentNotes.push('Transparency background only (no sprite): '+backgrounds.map(source => source.name).join(', ')+'.');
    if (Number.isInteger(admitted.bakeSlot)) assignmentNotes.push('Layer '+admitted.bakeSlot+' opens a separate silhouette review after a successful save.');
  }
  return { destination: targetSeal.path, targetHash: targetSeal.hash, version: targetSeal.version,
    writer: writer.label, sources: sources.map(source => source.name), rows, skipped,
    storedPalette, assignmentNotes,
    pairedAir: message.directAir === true || Boolean(admitted.airRows?.length) };
}

function createEmbeddedSession(filename, api = vscode, options = {}) {
  const standalone = options.standalone === true;
  const scratch = options.noActive === true ? require('./sff_quick_scratch_target').create() : null;
  if (scratch) filename = scratch.path;
  const absolute = path.resolve(filename), target = creator.targetFromFile(absolute), sourceMap = new Map();
  let capturedWriter = writerPreference.snapshot();
  const targetSeal = { path: absolute, hash: target.fingerprint.toUpperCase(), bytes: fs.statSync(absolute).size, version: target.sffVersion, palettes: target.palettes.map(item => `${item.id}:${item.colorHash}`).join('|') };
  let stageAuthority = createStageAuthority(); let ownedSelection = null, disposed = false, operationPending = false, completedQuick = null, reviewedMaster = null;
  const requireWriteReview = options.requireWriteReview === true;
  const compactNew = Boolean(scratch && requireWriteReview);
  const targetBytesCurrent = () => {
    try { return byteHash(absolute) === targetSeal.hash; }
    catch (_) { return false; }
  };
  let writeReview = null, pendingAirMapping = null, writeReviewRevision = 0, activeDestinationWritten = false;
  let managingDestinations = false, destinationSequence = 0;
  const pickedDestinations = new Map();
  const pickedDestinationState = () => ({ managing:managingDestinations, destinations:[...pickedDestinations.values()] });
  const invalidateWriteReview = () => { writeReview = pendingAirMapping = null; writeReviewRevision++; };
  const writeReviewIntent = message => {
    const { action, writeReviewToken, writeReviewRequest, ...intent } = message;
    return require('./sff_capability_report').hashCanonical(intent);
  };
  const storedOpacity = require('./sff_stored_applied_opacity');
  let opacityRevision = 0, combinedOpacity = null;
  const invalidateOpacity = () => { opacityRevision++; combinedOpacity = null; };
  const assertOpacityCurrent = revision => {
    if (disposed || revision !== opacityRevision) {
      const error = Error('Stored Applied review changed. Review the current sources, settings and destination before writing.');
      error.opacityStale = true;
      throw error;
    }
  };
  const opacityKey = message => JSON.stringify([message.sourceIds, message.palette, message.appliedText, message.storeApplied,
    message.storedPaletteId, creator.compactIntakeConfiguration({ ...message, preferredWriter: capturedWriter.mode })]);
  const opacityDecision = (decision, ids) => {
    const error = Error(decision === 'base' ? 'Store turned off. Applied remains a preview. Review and click Write again to store Base.' :
      'Stored Applied approval was cancelled. No SFF was written.');
    error.opacityDeclined = true;
    if (decision === 'base') error.keepBase = ids;
    return error;
  };
  let nearestRefusal = null;
  let scopedV20Grant = null, scopedSplit = null, scopedNew = null;
  const revokeOwnedScopedV20Grant = () => {
    if (!scopedV20Grant) return false;
    scopedV20Grant.revoke();
    scopedV20Grant = null;
    scopedSplit = null;
    scopedNew = null;
    return true;
  };
  const cutLifetime = new AbortController();
  const reviewCuts = options.reviewCuts || ((api, model) => require('./sff_quick_sheet_review').reviewQuickSheetCuts(api, model, options.sheetPanel?.(), cutLifetime.signal));
  // Explicit Applied Palette intent: the page sends the typed Applied text and the Store flag with Stage/Write. Store ON must store exactly the
  // reviewed, existing Applied palette or be refused; it is never reduced to the Base palette, and an unmatched stored pointer is never dropped silently.
  const assertAppliedIntent = message => {
    const text = String(message.appliedText ?? '').trim(), explicit = text !== '' && !/^same as base$/i.test(text), store = message.storeApplied === true;
    const stored = String(message.storedPaletteId ?? '').replace(/\s+/g, '');
    if (!stored && !(explicit && store)) return;
    if (!(explicit && store)) throw new Error('A stored palette pointer was supplied without a matching Applied Palette and Store choice. Review the Applied Palette and Store choice again.');
    const baseMatch = /^(target|master):(\d+,\d+)$/.exec(String(message.palette || ''));
    const candidates = require('./sff_base_palette_host').candidatesFromArchive(require('./sff_reader').readSff(absolute));
    const parsed = require('./sff_base_palette_match').parsePaletteId(text, candidates);
    if (!parsed.ok) throw new Error(`Applied Palette ${text} cannot be stored: ${parsed.reason} Choose an existing Applied Palette, Same as Base, or turn Store off.`);
    if (!baseMatch) throw new Error('Store as the default palette needs a Base Palette. Choose a Base Palette or turn Store off.');
    const expected = parsed.id === baseMatch[2] ? '' : parsed.id;
    if (stored !== expected) throw new Error('The stored palette pointer does not match the Applied Palette you reviewed. Review the Applied Palette again.');
    if (expected && baseMatch[1] !== 'target') throw new Error('Store as the default palette needs an exact embedded Base Palette; this Base uses index mapping. Turn Store off or choose a matching Base Palette.');
  };
  const masterKey = (message, transparency) => JSON.stringify([message.palette, message.sourceIds, transparency,
    message.masterNearest === true, message.reversed === true, capturedWriter.mode]);
  const clearMasterReview = () => {
    reviewedMaster?.admission.dispose();
    reviewedMaster = null;
    nearestRefusal = null;
  };
  const requireNearestReview = (key, token) => {
    if (reviewedMaster?.key === key && reviewedMaster.token && reviewedMaster.token === token) return reviewedMaster.admission;
    if (nearestRefusal?.key === key) throw Error(nearestRefusal.reason);
    throw Error('Review the master index choices and the current nearest-color replacements before continuing.');
  };
  const nearestReviewPage = (review, message) => {
    const rows = review.admission.masterReplacements;
    const pages = Math.max(1, Math.ceil(rows.length / NEAREST_REVIEW_PAGE_SIZE));
    const requested = message.masterReviewToken === review.token ? message.masterReviewPage : undefined;
    const page = Number.isInteger(requested) ? Math.max(0, Math.min(requested, pages - 1)) : 0;
    return { token: review.token, total: rows.length, page, pages,
      rows: rows.slice(page * NEAREST_REVIEW_PAGE_SIZE, (page + 1) * NEAREST_REVIEW_PAGE_SIZE) };
  };
  const nearestState = message => {
    const nearestReview = nearestReviewPage(reviewedMaster, message);
    return { type: 'masterState', requestId: message.requestId, enabled: true, needsReview: false, nearestReview,
      reason: `${nearestReview.total} color(s) will be replaced by the nearest master color.` };
  };
  const selected = compactNew ? null : selectedSpriteDefaults(absolute, options.selectedPhysicalIndex);
  const defaults = compactNew ? { group:0, startIndex:0, offsetX:0, offsetY:0, anchor:'top-left' }
    : requireWriteReview ? { ...selected, offsetX:0, offsetY:0 } : selected;
  const writeAvailability=Object.fromEntries(writerPreference.MODES.map(mode=>[mode,require('./sff_quick_write_availability').quickWriteAvailability(target,mode)]));
  // Recompute writeAvailability in place so the existing Write control reflects the current advice (an armed dev-host authorization, or the normal reviewed Windows x64 raw8 route).
  const refreshWriteAvailability = () => {
    const refreshed = Object.fromEntries(writerPreference.MODES.map(mode => [mode, require('./sff_quick_write_availability').quickWriteAvailability(target, mode)]));
    Object.assign(writeAvailability, refreshed);
    return writeAvailability;
  };
  const previewArchive = require('./sff_reader').readSff(absolute);
  const axisArchiveStat = requireWriteReview ? fs.statSync(absolute, { bigint:true }) : null;
  const axisArchiveSealed = requireWriteReview && crypto.createHash('sha256').update(previewArchive.buffer).digest('hex').toUpperCase() === targetSeal.hash;
  const airTargets = () => require('./sff_assigned_air').airSources(absolute, {api,ownerDefs:options.ownerDefs}).files;
  const model = Object.freeze({
    predecessorAxes:requireWriteReview && !scratch, noActive:Boolean(scratch), targetName:scratch ? 'No SFF open' : target.name,
    targetPath:scratch ? '' : absolute, targetVersion:compactNew ? '' : target.sffVersion,
    quickIndex:!compactNew, directAir:!compactNew,
    airTargets:(!compactNew && (api.workspace?.textDocuments || options.ownerDefs) ? airTargets() : []).map(file => ({ filename:file.filename,label:file.label||path.basename(file.filename) })),
    writeAvailability:compactNew ? {} : writeAvailability,
    palettes:compactNew ? [] : target.palettes.map(item => ({ id:item.id, colors:require('./sff_reader').paletteRgba(previewArchive,item.physicalIndex) })),
    writerMode:capturedWriter.mode, writerLabel:capturedWriter.label, defaults,
    occupiedIndexesByGroup:compactNew ? {} : targetGroupOccupancy(target)
  });
  let choosing = 0;
  const chooseFiles = async (paths = null, sheet = false) => {
    let batch;
    choosing++;
    try { batch = await chooseGuidedBatch(api, paths, sheet, reviewCuts, { indexedOnly:compactNew }); }
    finally { choosing--; }
    if (!batch) return null;
    if (disposed) { batch.dispose(); throw new Error('The Add Sprites owner closed during selection. Nothing was staged.'); }
    invalidateOpacity();
    ownedSelection?.dispose(); reviewedMaster?.admission.dispose();reviewedMaster=null;ownedSelection = batch;
    sourceMap.clear(); for (const [id, source] of batch.records) sourceMap.set(id, source);
    return batch.sources;
  };
  let workshopReview;
  const restoreRetained = handoff => {
    const restored = needsPaletteHandoff.revalidate(handoff), choices = restored.returnContext.quickIntake;
    if (!choices || restored.target.filename !== absolute) throw new Error('The retained Quick Import belongs to another target.');
    if (choices.preferredWriter && choices.preferredWriter !== capturedWriter.mode) {
      throw new Error('The shared writer changed while Palette Workshop was open. Restore the reviewed writer and retry the return.');
    }
    const records = new Map(), sources = [];
    const originalProof = () => {
      const originals = new Set();
      for (const row of restored.sources) require('./sff_guided_intake').assertGuidedProvenance(row.intake.provenance, originals);
    };
    let totalPixels = 0;
    for (const row of restored.sources) {
      const { id, name, provenance } = row.intake;
      const fresh = boundedPngSource(row.filename, MAX_TOTAL_PIXELS - totalPixels);
      totalPixels += fresh.pixels;
      if (fresh.hash.toLowerCase() !== row.byteHash) throw new Error(name + ' changed during the Quick Import return.');
      records.set(id, { ...row, name, path: row.filename, hash: fresh.hash, bytes: fresh.bytes, originalProof, provenance });
      sources.push({
        ...(sources.length < 32 ? require('./sff_intake_preview').previewData(fresh.buffer) : {}),
        id, name, width: row.width, height: row.height, kind: 'png', indexed: row.colorType === 3 && [1, 2, 4, 8].includes(row.bitDepth),
        role: provenance.role, layerRole: provenance.layerRole, suggestedSlot: provenance.suggestedSlot,
        sequenceOrdinal: provenance.sequenceOrdinal, sheetIdentity: provenance.sheet?.identity || null,
        sourceKey: `${provenance.sourceFile}:${provenance.sourceByteHash}`, sourceFrameCount: provenance.sourceFrameCount,
        sourceOrdinal: provenance.sourceOrdinal, layerMetadata: provenance.layerMetadata, layerPolicy: provenance.layerPolicy, delayMs: provenance.delayMs,
        timingAvailable: provenance.timingAvailable, imagePalette: require('./sff_exact_image_palette').imagePaletteAvailability(fresh.buffer)
      });
    }
    for (const [id, row] of records) sourceMap.set(id, row);
    ownedSelection = { records, sources, dispose() {} };
    workshopReview = restored.workshopReview;
    const quickIndex = workshopReview && { settings: workshopReview.settings, destination: workshopReview.destination };
    return { sources, choices: { ...choices, tilingMethod: restored.tilingMethod, quickIndex } };
  };
  const admit = message => {
    if (writerPreference.snapshot().mode !== capturedWriter.mode) throw new Error('Writer changed in another viewer. Close and reopen Add Sprites to review the new choice.');
    if (compactNew) {
      if (!targetBytesCurrent()) throw Error('The new-file Quick Add session changed. Close and reopen Add Sprites.');
    } else {
      const freshTarget = creator.targetFromFile(absolute);
      if (byteHash(absolute) !== targetSeal.hash || freshTarget.sffVersion !== targetSeal.version || freshTarget.palettes.map(item => `${item.id}:${item.colorHash}`).join('|') !== targetSeal.palettes) throw new Error('The target SFF changed after Add Sprites opened. Close and reopen the popup to review the current archive.');
    }
    const ids = Array.isArray(message.sourceIds) ? message.sourceIds : [], evidence = ids.map(id => sourceMap.get(String(id))).filter(Boolean), paths = evidence.map(item => item.path);
    if (!paths.length || paths.length !== ids.length) throw new Error('Choose at least one exact PNG source again before continuing.');
    let totalBytes = 0, totalPixels = 0; const admittedBuffers = [], verifiedProofs = new Set();
    for (const sealed of evidence) {
      if (sealed.originalProof && !verifiedProofs.has(sealed.originalProof)) {
        sealed.originalProof();
        verifiedProofs.add(sealed.originalProof);
      }
      const fresh = boundedPngSource(sealed.path, MAX_TOTAL_PIXELS - totalPixels), source = fresh.source; totalBytes += fresh.bytes; totalPixels += fresh.pixels;
      if (totalBytes > MAX_TOTAL_BYTES || fresh.bytes !== sealed.bytes || fresh.hash !== sealed.hash || source.width !== sealed.width || source.height !== sealed.height || source.bitDepth !== sealed.bitDepth || source.colorType !== sealed.colorType) throw new Error(`${path.basename(sealed.path)} changed after selection. Choose it again.`);
      admittedBuffers.push(fresh.buffer);
    }
    const palette = String(message.palette || 'image');
    if (palette === 'true-color' && target.sffVersion !== '2.1') throw new Error(`SFF ${target.sffVersion} cannot store true-color sprites. Choose Needs Palette.`);
    if (palette === 'true-color' && capturedWriter.mode === 'both') throw new Error('Both writers comparison cannot yet validate True Color safely. Select IKEMaker or SprMake2 in Output above. The writer was not changed.');
    const paletteMode = palette.startsWith('target:') || palette.startsWith('master:') ? 'target' : palette === 'needs-palette' ? 'needs-palette' : palette === 'true-color' ? 'true-color' : 'image';
    if (palette.startsWith('target:')) {
      require('./sff_base_palette_host').assertEmbeddedSlot0Opacity({
        buffers: admittedBuffers, archive: require('./sff_reader').readSff(absolute), baseId: palette.slice(7),
        // SFF 2.1 Stored Applied is checked against the final write plan. This
        // raw admission still validates Base, and keeps the existing 2.0 gate.
        storedId: target.sffVersion === '2.1' ? '' : String(message.storedPaletteId ?? '').replace(/\s+/g, '')
      });
    }
    return { paths, admittedBuffers, sourceProvenance: evidence.map(item => item.provenance || null), palette, paletteMode, paletteId: paletteMode === 'target' ? palette.slice(7) : '' };
  };
  const sameSplitReview = (left, right) => left.activeSettings === right.activeSettings && left.hashes.every((hash, index) => hash === right.hashes[index]);
  const destinationHost = require('./sff_destination_host');
  const destinationContext = () => ({creator,noActive:Boolean(scratch),defaultDirectory:scratch?(api.workspace?.workspaceFolders?.[0]?.uri?.fsPath||require('os').homedir()):path.dirname(absolute),activePath:absolute,activeSffVersion:target.sffVersion,writerMode:capturedWriter.mode,showSaveDialog:options=>api.window.showSaveDialog(options),showOpenDialog:options=>api.window.showOpenDialog(options),fileUri:file=>api.Uri.file(file),privateDirectory:require('./sff_private_storage').directory('builds'),sourceNames:new Map([...sourceMap].map(([id,item])=>[id,item.name])),admit});
  const masterOptions = (message, admission) => ({ ...transparencyOptions(message, admission), ...(message.masterNearest === true ? { nearest: true } : {}), order: message.reversed === true ? 'reversed' : 'auto' });
  const transparencyOptions = (message, admission) => {
    const selected = message.masterTransparency;
    if (!selected || selected.mode === 'alpha') return {};
    if (!['corner','explicit'].includes(selected.mode)) throw Error('Choose a valid Quick Index transparency policy for exact master mapping.');
    const { mode, corner, scope, tolerance, color, sourceId } = selected;
    if (mode === 'explicit') return { transparency: { mode, scope, tolerance, color }, reviewedPartialAlpha: true };
    const { draft } = creator.compactIntakeBaseDraft(absolute, (message.conversionDestination || 'write') === 'write');
    const settings = { ...message, paletteChoice:'image', paletteMode:'image', preferredWriter:capturedWriter.mode };
    const { finalRows } = require('./sff_quick_index_admission').resolveCompactQuickIndex(creator, draft, admission, settings);
    const eligible = finalRows.filter(row => admission.admittedBuffers[row.ordinal][25] !== 3);
    const source = sourceId === undefined ? eligible[0] : eligible.find(row => message.sourceIds[row.ordinal] === sourceId);
    if (!source) throw Error('The Quick Index corner sample is outside the admitted conversion images. Choose a current source in Quick Index or use existing alpha.');
    return { transparency: { mode, corner, scope, tolerance, sourceIndex: source.ordinal }, reviewedPartialAlpha: true };
  };
  const quickIndex = require('./sff_quick_index_intake').createQuickIndexReview(message => {
    if (message.palette !== 'quick-index' || message.reversed) throw Error('Choose Quick Index and use the reviewed palette order.');
    const destination = message.quickIndexDestination;
    const write = destination === 'write';
    if (!['write', 'stage'].includes(destination)) throw Error('Choose Write SFF or Stage for Creator as the Quick Index review destination.');
    if (['stage','openAdvanced','buildNow'].includes(message.action) && (message.action === 'buildNow') !== write) throw Error('Review Quick Index for this destination before continuing.');
    const admission = admit(message);
    const { draft } = creator.compactIntakeBaseDraft(absolute, write);
    const settings = { ...message, paletteChoice: 'image', paletteMode: 'image', preferredWriter: capturedWriter.mode };
    const { finalRows, skipped } = require('./sff_quick_index_admission').resolveCompactQuickIndex(creator, draft, admission, settings);
    const pendingPaletteIds = (draft.configuration.importedPalettes || []).map(item => item.id);
    const occupiedPalettes = new Set([...target.palettes.map(item => item.id), ...pendingPaletteIds]);
    return { admission, options: { sourceIds: message.sourceIds, settings: message.quickIndexSettings, targetRevision: targetSeal.hash, workshopReview, occupiedPalettes, pendingPaletteIds,
      supportsPartialAlpha: target.sffVersion === '2.1' && capturedWriter.mode === 'ikemaker', finalRows,
      destination: { intent: destination, ...creator.compactIntakeConfiguration(settings), skipped, paletteGroup: draft.configuration.imagePaletteGroup } } };
  });
  const conversionReview = require('./sff_compact_conversion_review').createCompactConversionReview({
    creator, targetPath:absolute, targetRevision:targetSeal.hash, writer:()=>capturedWriter.mode, admit,
    prepare: async (message, admission) => {
      if (Array.isArray(message.layerPlan)) {
        if (capturedWriter.mode !== 'ikemaker') throw Error('Choose the IKeMaker writer to import named PSD layers.');
        const directory = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ikemaker-compact-layer-preview-'));
        const dispose = () => fs.rmSync(directory, { recursive: true, force: true });
        try {
          return { admission:{layerConversion:prepareCompactLayerConversion(message,admission,previewArchive,directory)}, dispose };
        } catch (error) { dispose(); throw error; }
      }
      if (!message.palette || message.palette === 'image') {
        const mapped = require('./sff_exact_image_palette').prepareImagePaletteAdmission(admission,capturedWriter.mode);
        return { admission:mapped, dispose:()=>mapped.dispose?.() };
      }
      if (String(message.palette).startsWith('master:')) {
        const options = masterOptions(message, admission), key = masterKey(message, options.transparency);
        if (options.nearest) return { admission: requireNearestReview(key, message.masterReviewToken) };
        if (reviewedMaster?.key !== key) {
          const mapped = await require('./sff_master_intake').prepareMasterAdmission(api,absolute,admission,()=>admit(message),options);
          if (!mapped) return null;
          reviewedMaster?.admission.dispose();
          reviewedMaster = {key,admission:mapped};
        }
        return {admission:reviewedMaster.admission};
      }
      throw Error('Choose image palettes or an exact master palette for this conversion preview.');
    }
  });
  const batchPreview = require('./sff_add_batch_preview').createBatchPreview((message, ids) => {
    const palette = String(message.palette || 'image'), keyed = message.masterTransparency?.mode === 'corner', sourceIds = keyed ? message.sourceIds : ids;
    const admission = admit({ ...message, palette:'image', sourceIds });
    let options = {}, sample;
    if (palette.startsWith('master:')) {
      options = masterOptions(message, admission);
      if (keyed) { sample = admission.admittedBuffers[options.transparency.sourceIndex]; }
    }
    const reviewed = options.nearest && reviewedMaster?.key === masterKey(message, options.transparency) ? reviewedMaster.admission.masterReplacements : null;
    return { buffers:ids.map(id => admission.admittedBuffers[sourceIds.indexOf(id)]), archive:previewArchive, writerMode:capturedWriter.mode, reversed:message.reversed === true,
      master:{ ...options, sample, ...(sample ? { transparency:{ ...options.transparency, sourceIndex:0 } } : {}) }, replacements:reviewed,
      quickIndex:id => {
        const { same, ...row } = quickIndex.thumbnail(id, message.quickIndexApproval?.token);
        return same ? { ...row, result:require('./sff_intake_preview').sourcePreview(admission.admittedBuffers[sourceIds.indexOf(id)]) } : row;
      } };
  });
  let layeredReview;
  const layerAdmission = require('./sff_quick_layer_admission');
  function planLayerAir(layer, ready, current, ids = new Map(ready.map(row => [row.sourceId, row.sourceId]))) {
    const edits = Object.entries(layer.frameOverrides || {});
    if (edits.some(([id]) => !ids.has(id))) throw Error('A reviewed PSD AIR frame was skipped. Review its frame settings again.');
    return require('./sff_intake_air_model').planIntakeAir({ sffPath:absolute, ownerDef:current.ownerDef, airPath:current.snapshot.filename,
      airText:current.text, airByteHash:current.snapshot.hash, ready, sourceIds:ready.map(row => row.sourceId),
      mode:layer.operation === 'append' ? 'append' : 'new', action:layer.action, name:layer.name, duration:layer.duration, x:layer.x, y:layer.y, loopAt:layer.loopAt,
      frameOverrides:Object.fromEntries(edits.map(([id, value]) => [ids.get(id), value])) });
  }
  function prepareLayerReview(message) {
    if (capturedWriter.mode !== 'ikemaker' || target.sffVersion !== '2.1') throw Error('Advanced Layered writes require the IKEMaker SFF 2.1 writer.');
    if (!Array.isArray(message.layerPlan)) throw Error('Review the PSD layer assignments first.');
    const base = require('./sff_layer_intake_controls').advancedLayerBase(message, message.layerPlan);
    const { admission, review } = layerAdmission.resolveAdvancedLayerIntake(admit({ ...message, palette:'image' }), message.sourceIds, message.layerPlan, message.advancedLayered, base, { targetVersion:target.sffVersion });
    const connected = review.airRows.length ? airTargets() : [], air = new Map();
    for (const layer of review.airRows) {
      const target = connected.find(file => keyOf(file.filename) === keyOf(layer.target));
      if (!target) throw Error('Choose a currently connected AIR file for every enabled layer.');
      const current = require('./sff_intake_air_artifacts').readAirTarget(target.filename, api);
      air.set(layer.key, { ...current, ownerDef:target.ownerDef });
    }
    const airProof = [...air].map(([key, current]) => [key, current.snapshot, current.ownerDef]);
    const staged = require('./sff_layered_intake_review').stageLayeredIntake(admission, review, previewArchive, { targetRevision:targetSeal.hash, supportsPartialAlpha:true, airProof });
    for (const layer of review.airRows) planLayerAir(layer, staged.airReady.filter(row => row.layerKey === layer.key), air.get(layer.key));
    return { admission, staged, review, air };
  }
  function embeddedDestinationRequest(message, reviewing) {
    if (compactNew && (!pickedDestinations.size || message.groupedRunBases || Object.keys(message.destinationPalettes || {}).length)) throw Error('Choose only new SFF files for this batch.');
    if (!managingDestinations && !message.destinationPalettes?.active && !message.groupedRunBases) throw Error('Choose the destination again.');
    const sources = ownedSelection?.sources || [], sourceIds = sources.map(source => source.id);
    if (sourceIds.length !== message.sourceIds?.length || sourceIds.some((id, index) => id !== message.sourceIds[index])) {
      throw Error('Review the complete current image batch for this destination.');
    }
    if (!sources.length || sourceIds.some(id => {
      const source = sourceMap.get(id);
      return source.colorType !== 3 || source.bitDepth !== 8 || source.provenance?.role !== 'image';
    })) throw Error(compactNew ? compactNewInputHelp : 'This destination supports ordinary indexed PNG8 images. Choose the current SFF for the other intake routes.');
    if (capturedWriter.mode !== 'ikemaker' || message.palette !== 'image') throw Error('Use the IKeMaker writer and image palettes for this destination.');
    if (message.layerPlan || message.directAir || message.gifAirAfterBuild || message.previewConversion) {
      throw Error('Use the current SFF for layered, paired AIR or reviewed conversion imports.');
    }
    const choices = message.sourceDestinations;
    if (!Array.isArray(choices) || choices.length !== sourceIds.length ||
        choices.some(choice => scratch ? pickedDestinations.get(choice)?.kind !== 'new' : choice !== 'active' && !pickedDestinations.has(choice))) {
      throw Error(scratch ? 'Assign every image to a picked new SFF before reviewing.' : 'Assign every image to the current or a picked SFF before reviewing.');
    }
    const ctx = destinationContext();
    if (message.groupedRunBases) {
      const edits = message.runBaseChoices;
      if (message.reversed || !Array.isArray(edits) || edits.length !== sourceIds.length ||
          edits.some(choice => choice !== null && choice !== 'image' && (typeof choice !== 'string' || !/^\d{1,5},\d{1,5}$/.test(choice)))) {
        throw Error('Review the Base choices for the assigned archives.');
      }
      ctx.groupedBaseChoices = new Map(sourceIds.map((id,index) => [id,edits[index]]));
    }
    ctx.embeddedSplit = choices.includes('active');
    const submitted = message.destinationPalettes ?? {};
    if (typeof submitted !== 'object' || Array.isArray(submitted)) throw Error('Review the palette choices for the assigned archives.');
    ctx.embeddedPalettes = new Map(Object.entries(submitted));
    for (const [id, palette] of ctx.embeddedPalettes) {
      const destination = id === 'active' ? { kind:'existing', version:target.sffVersion } : pickedDestinations.get(id);
      if (!choices.includes(id) || destination?.kind !== 'existing' || !palette || typeof palette !== 'object' || Array.isArray(palette) ||
          (palette.store != null && typeof palette.store !== 'boolean')) throw Error('Choose palette settings only for an assigned existing SFF.');
      if (palette.store && destination.version !== '2.1') throw Error('Store Applied is available here for an existing SFF 2.1. Use Applied as a preview for SFF 2.0.');
    }
    ctx.includePalettePreview = reviewing;
    ctx.alternateConfiguration = creator.compactIntakeConfiguration({ ...message, ...(!compactNew ? { offsetX:0, offsetY:0 } : {}), preferredWriter:capturedWriter.mode });
    const assigned = new Set(choices);
    const request = { ...message, action:'destinationPlan', destinations:[...pickedDestinations.values()].filter(destination => assigned.has(destination.id)),
      assignments:Object.fromEntries(sourceIds.map((id, index) => [id, choices[index]])) };
    return { ctx, request, sourceIds, choices, assigned };
  }
  async function destinationAxisSuggestion({ ctx, request }, prepareBases = false) {
    const { resolvedPredecessorRuns } = require('./sff_quick_add_predecessor_axes');
    const configuration = ctx.alternateConfiguration;
    const planning = { ...ctx, includePalettePreview:false, alternateConfiguration:{ ...configuration, anchor:'top-left', cropMode:'none' },
      describeRunAxes(outputs) {
      const runs = [], unresolved = [], resolvedIds = new Set();
      let unresolvedReason = '';
      for (const output of outputs) {
        if (!output.sprites.length || output.conflicts.length) {
          unresolved.push(output.path);
          unresolvedReason ||= output.reason;
          continue;
        }
        const archive = output.kind === 'existing' ? require('./sff_reader').readSff(output.path) : null;
        if (archive && crypto.createHash('sha256').update(archive.buffer).digest('hex') !== output.fingerprint.toLowerCase()) {
          throw Error('A picked SFF changed. Choose it again before reviewing its axes.');
        }
        const scope = output.active ? 'active' : crypto.createHash('sha256').update(JSON.stringify([
          output.kind, keyOf(output.path), output.version, output.fingerprint
        ])).digest('hex');
        const admitted = new Map(output.draft.sources.map((source,index) => [source.id,{ source, id:output.sourceIds[index] }]));
        const sourcesById = new Map();
        const ready = output.sprites.map(row => {
          const {source,id} = admitted.get(row.sourceId);
          const [group,number] = row.id.split(',').map(Number);
          resolvedIds.add(id);
          sourcesById.set(id,source);
          return { source, sourceId:id, group, number, identity:row.id };
        });
        const duplicateLabel = outputs.some(candidate => candidate !== output && candidate.label === output.label);
        const readSource = id => {
          const source = sourcesById.get(id), fresh = boundedPngSource(source.path);
          if (fresh.hash.toLowerCase() !== source.byteHash.toLowerCase()) throw Error('A run image changed. Select it again.');
          return fresh.buffer;
        };
        const choices = ctx.groupedBaseChoices;
        const eligible = archive && output.version === '2.1' && !ctx.embeddedPalettes.has(output.destinationId);
        const suggestBase = choices && ((previous, members) => {
          const selected = new Set(members.map(member => choices.get(member.sourceId) ?? null));
          if (!eligible) {
            if ([...selected].some(choice => choice !== null)) throw Error('That assigned archive does not use run Base choices. Review its palette settings.');
            return ctx.embeddedPalettes.has(output.destinationId)
              ? { disabled:'Destination Base / Applied settings take precedence. Run choices are held.' } : undefined;
          }
          if (selected.size > 1) return { choice:'mixed', blocked:true, reason:'This run combines different Base choices. Choose one Base for the whole run.', paletteIds:output.existing.paletteIds };
          const [choice] = selected;
          const base = require('./sff_quick_add_predecessor_base').exactPredecessorBase(previous, members, archive, readSource, prepareBases, choice);
          return { ...base, choice, paletteIds:output.existing.paletteIds };
        });
        runs.push(...resolvedPredecessorRuns(ready, archive, {
          scope, destination:output.path, destinationLabel:duplicateLabel ? output.path : output.label,
          configuration, palette:output.draft.configuration.paletteMode, writerMode:ctx.writerMode,
          normalizeImagePalette:false, readSource, suggestBase
        }).map(run => ({ ...run, destinationId:output.destinationId })));
      }
      return { runs, unresolved, unresolvedReason, skippedSourceIds:request.sourceIds.filter(id => !resolvedIds.has(id)) };
    } };
    const result = await destinationHost.handle(request, planning);
    return result.axisPlan;
  }
  async function handleEmbeddedAlternate(message) {
    const { action, writeReviewRequest } = message;
    const reviewReply = { type:'writeReview', request:writeReviewRequest };
    if (operationPending || stageAuthority.consumed) throw Error('Wait for the current Quick Add operation.');
    if (['chooseNewSff', 'chooseExistingSff', 'removeDestination', 'useActiveDestination'].includes(action)) {
      invalidateWriteReview();
      if (action === 'useActiveDestination') {
        pickedDestinations.clear();
        managingDestinations = false;
        return { type:'destinationPicked', ...pickedDestinationState() };
      }
      const existing = pickedDestinations.get(message.destinationId);
      if (action === 'removeDestination') {
        if (!existing) return { type:'destinationPicked', ...pickedDestinationState(), error:'That destination is no longer in the batch.' };
        pickedDestinations.delete(existing.id);
        return { type:'destinationPicked', ...pickedDestinationState() };
      }
      operationPending = true;
      try {
        const kind = action === 'chooseNewSff' ? 'new' : 'existing';
        if (message.destinationId && existing?.kind !== kind) throw Error('Choose the current destination again.');
        const nextId = destinationSequence ? 'alternate-'+(destinationSequence+1) : 'alternate';
        const id = existing?.id || nextId;
        const version = existing?.version || message.version;
        const ctx = destinationContext();
        ctx.otherDestinations = [...pickedDestinations.values()].filter(destination => destination.id !== id);
        const response = await destinationHost.handle({ action, destinationId:id, version }, ctx);
        if (response.path) {
          await options.assertCurrent?.();
          if (disposed || !targetBytesCurrent()) throw Error(compactNew ? 'The new-file Quick Add session changed during destination selection.' : 'The originating SFF Viewer changed during destination selection.');
          const picked = kind === 'existing' ? creator.targetFromFile(response.path) : null;
          const destination = { kind, id, path:response.path, version:picked?.sffVersion || version,
            ...(picked ? { expectedFingerprint:picked.fingerprint } : {}) };
          require('./sff_destination_plan').normalizeDestinations([...ctx.otherDestinations, destination], absolute);
          if (!existing) destinationSequence++;
          pickedDestinations.set(id, destination);
          managingDestinations = true;
        }
        return { type:'destinationPicked', ...pickedDestinationState(), error:response.error };
      } catch (error) {
        return { type:'destinationPicked', ...pickedDestinationState(), error:error.message };
      } finally { operationPending = false; }
    }
    const reviewing = action === 'reviewAlternate';
    if (reviewing) invalidateWriteReview();
    const approval = writeReview;
    writeReview = null;
    const revision = writeReviewRevision;
    const intent = writeReviewIntent(message);
    if (!reviewing && (!approval?.alternate || approval.token !== message.writeReviewToken || approval.intent !== intent)) {
      return { type:'result', ok:false, terminal:false, message:'Review the selected destination before writing.' };
    }
    operationPending = true;
    let prepared;
    try {
      const { ctx, request, sourceIds, choices, assigned } = embeddedDestinationRequest(message, reviewing);
      const assertCurrent = async () => {
        await options.assertCurrent?.();
        if (disposed || revision !== writeReviewRevision) throw Error('The reviewed destination or its viewer changed before the write could commit.');
        admit(message);
      };
      await assertCurrent();
      let runs = [];
      if (!compactNew) {
        const { confirmRunEdits } = require('./sff_quick_add_predecessor_axes');
        const axisPlan = await destinationAxisSuggestion({ctx,request}, Boolean(ctx.groupedBaseChoices));
        if (!reviewing && axisPlan.unresolvedReason) throw Error(axisPlan.unresolvedReason);
        runs = confirmRunEdits(axisPlan.runs, message.predecessorRunAxes);
      }
      ctx.runAxesByDestination = new Map();
      if (ctx.groupedBaseChoices) {
        const blocked = runs.find(run => run.base?.blocked);
        if (blocked) throw Error('Run '+blocked.first+' in '+blocked.destinationLabel+': '+blocked.base.reason);
        const keys = runs.map(run => [run.key,run.base?.key??null]);
        if (JSON.stringify(keys) !== JSON.stringify(message.runBaseKeys)) throw Error('The destination Base choices changed. Review the assigned runs again.');
        const eligible = runs.filter(run => run.base && !run.base.disabled);
        ctx.runBaseDestinations = new Set(eligible.map(run => run.destinationId));
        const replacements = new Map(eligible.flatMap(run => [...(run.base.replacements || [])]));
        if (replacements.size) {
          prepared = require('./sff_quick_add_predecessor_base').preparePredecessorBase(admit(message), sourceIds, { replacements });
          ctx.runBaseFiles = new Map(sourceIds.flatMap((id,index) => replacements.has(id)
            ? [[id,{ path:prepared.paths[index], buffer:prepared.admittedBuffers[index] }]] : []));
        }
      }
      for (const run of runs) {
        const rows = ctx.runAxesByDestination.get(run.destinationId) || new Map();
        for (const member of run.members) rows.set(member.sourceId, {
          identity:member.identity, offsetX:run.applied.X, offsetY:run.applied.Y,
          ...(run.base?.paletteId ? { paletteId:run.base.paletteId } : {})
        });
        ctx.runAxesByDestination.set(run.destinationId,rows);
      }
      const { outputs } = await destinationHost.handle(request, ctx);
      if (outputs.length !== assigned.size || outputs.some(output => !assigned.has(output.destinationId))) {
        throw Error('An assigned destination is no longer available. Choose it again before reviewing.');
      }
      const proposals = Object.fromEntries(outputs.map(output => [output.destinationId, output.proposalHash]));
      const plans = outputs.map(output => ({
        destination:output.path, version:output.version, versionSource:output.versionSource,
        sources:output.images, rows:output.sprites.map(row => ({
          source:row.source, identity:row.id,
          palette:output.reviewedBaseIds?.get(row.id) || (output.paletteChoice?.stored ? output.paletteChoice.applied : output.paletteChoice?.base),
          newImagePalette:Boolean(output.reviewedBaseIds && row.paletteId==='image palette')
        })),
        runBases:runs.filter(run=>run.destinationId===output.destinationId && run.base && !run.base.disabled).map(({ first, destination, base }) =>
          ({ first, destination, predecessor:base.predecessor, paletteId:base.paletteId, choice:base.choice, reason:base.reason })),
        paletteSummary:output.paletteChoice ? output.palette : '', palettePreview:output.palettePreview, paletteWarnings:output.paletteWarnings,
        opacityChanges:output.opacityChanges,
        runAxes:runs.filter(run => run.destinationId === output.destinationId).map(({ base, ...run }) => ({
          ...run, ...output.storedRunAxes?.find(row => row.id===run.first)
        })),
        problem:!output.canWrite ? (output.reason || output.write.reason || 'Every assigned image needs a writable sprite ID.') : '',
        conflicts:output.conflicts.map(row => row.id)
      }));
      const blocked = plans.find(plan => plan.problem);
      if (reviewing) {
        await assertCurrent();
        writeReview = { alternate:true, token:crypto.randomUUID(), intent, proposals };
        const plan = { ...plans[0], writer:capturedWriter.label, skipped:[],
          ...(plans.length > 1 ? { outputs:plans, sources:plans.flatMap(output => output.sources), rows:plans.flatMap(output => output.rows),
            problem:blocked?.problem || '', conflicts:[], runAxes:plans.flatMap(output => output.runAxes), runBases:plans.flatMap(output => output.runBases) } : {}) };
        return { ...reviewReply, token:writeReview.token, plan };
      }
      if (blocked || Object.keys(approval.proposals).length !== outputs.length ||
          outputs.some(output => approval.proposals[output.destinationId] !== output.proposalHash)) {
        throw Error(blocked?.problem || 'The destination plan changed. Review it again before writing.');
      }
      ctx.assertCurrent = assertCurrent;
      ctx.reviewStoredOpacity = async entries => {
        if (!entries.length) return null;
        await assertCurrent();
        const decision = await storedOpacity.confirm(api, entries.map(item => item.report));
        await assertCurrent();
        if (decision !== 'approve') throw opacityDecision(decision, entries.map(item => item.id));
        return revision;
      };
      ctx.assertStoredOpacityCurrent = expected => {
        if (expected != null && (disposed || expected !== writeReviewRevision)) throw Error('Review the current Stored Applied opacity before writing.');
      };
      ctx.userOwner = { isCurrent:() => !disposed && revision === writeReviewRevision, assertCurrent };
      const result = await destinationHost.handle({ ...request, action:'destinationWrite', includeActiveWrite:false,
        reviewedProposals:approval.proposals }, ctx);
      activeDestinationWritten = result.saved.some(output => output.destinationId === 'active');
      if (result.failed.length) {
        let activeChanged = false;
        try { activeChanged = byteHash(absolute) !== targetSeal.hash; } catch (_) { activeChanged = true; }
        const failures = result.failed.map(output => output.label + ' (' + output.error + ')').join(', ');
        const saved = result.saved.map(output => output.label).join(', ');
        if (activeChanged) {
          activeDestinationWritten = true; // Close refreshes the current Viewer when adoption could not be verified.
          stageAuthority.consume();
          return { type:'result', ok:false, terminal:true, retainUntilClose:true,
            message:(saved ? 'Saved '+saved+'. ' : '')+'Could not verify '+failures+'. Close and inspect the current SFF before retrying.' };
        }
        if (!result.saved.length) throw Error('No destination was verified. '+failures+'. Review the remaining destinations before retrying.');
        if (disposed || !ownedSelection) throw Error('Saved '+saved+'. Could not write '+failures+'. The intake Viewer closed.');
        const savedIds = new Set(result.saved.flatMap(output => output.sourceIds));
        ownedSelection.sources = ownedSelection.sources.filter(source => !savedIds.has(source.id));
        for (const id of savedIds) sourceMap.delete(id);
        for (const output of result.saved) pickedDestinations.delete(output.destinationId);
        managingDestinations = pickedDestinations.size > 0;
        const remainingAssignments = Object.fromEntries(sourceIds.flatMap((id, index) => savedIds.has(id) ? [] : [[id, choices[index]]]));
        return { type:'destinationPartial', ...pickedDestinationState(), assignments:remainingAssignments,
          sources:ownedSelection.sources, message:'Saved '+saved+'. Could not write '+failures+
          '. Only the remaining images are available to review and retry.' };
      }
      if (result.saved.length !== outputs.length) throw Error('The destination write could not be verified.');
      stageAuthority.consume();
      ownedSelection.dispose(); ownedSelection = null;
      return { type:'destinationWritten', message:result.message + (compactNew ? ' Source images are unchanged.' : activeDestinationWritten
        ? ' Source images are unchanged. Close to refresh the current SFF Viewer.'
        : ' Source images and the originating SFF are unchanged.') };
    } catch (error) {
      return reviewing ? { ...reviewReply, error:error.message } : { type:'result', ok:false, terminal:false, message:error.message, ...(error.keepBase ? { keepBase:error.keepBase } : {}) };
    } finally { try { prepared?.dispose(); } finally { operationPending = false; } }
  }
  function axisSuggestion(message, prepareBase = false) {
    const ids = message.sourceIds, sources = Array.isArray(ids) ? ids.map(id => {
      const source = sourceMap.get(id);
      return { ...source, id, name:source && require('./sff_quick_index_admission').compactSourceMetadata(source.path, source.provenance).label };
    }) : [];
    if (!sources.length || managingDestinations || message.previewConversion ||
        !['consecutive','stepped'].includes(message.numberingMode) ||
        !(message.palette === 'image' || /^target:\d+,\d+$/.test(message.palette)) ||
        sources.some(source => source.colorType !== 3 || source.provenance?.role !== 'image') ||
        Object.keys(message.destinationPalettes || {}).length) {
      return { reason:'Axis suggestions are available for numbered runs of indexed images in the current SFF.' };
    }
    const stat = fs.statSync(absolute, { bigint:true });
    if (!axisArchiveSealed || ['dev','ino','size','mtimeNs','ctimeNs'].some(key => stat[key]!==axisArchiveStat[key])) {
      throw Error('The current SFF changed. Reopen Quick Add before using its sprite axes.');
    }
    const readSource = id => {
      const source = sourceMap.get(id);
      source.originalProof?.();
      const fresh = boundedPngSource(source.path);
      if (fresh.hash !== source.hash) throw Error('The selected source changed. Choose it again before reviewing the predecessor.');
      return fresh.buffer;
    };
    const runChoices = message.runBaseChoices;
    const runBases = runChoices !== undefined;
    const suggestBase = (message.suggestPredecessorBase === true || runBases) &&
      capturedWriter.mode === 'ikemaker' && target.sffVersion === '2.1' && !target.sffVersionAmbiguous &&
      (runBases ? message.detect === true : !message.detect && !message.separateAxisRuns && !message.predecessorRunAxes) && !message.reversed &&
      !message.directAir && !message.gifAirAfterBuild && !message.layerPlan && !message.storedPaletteId &&
      !message.appliedText && !message.storeApplied && message.palette === 'image' &&
      sources.length === ownedSelection?.sources.length &&
      sources.every((source,index) => source.id === ownedSelection.sources[index].id)
      ? (previous, ready) => {
        const choices = new Set(ready.map(row => bySource.get(row.sourceId) ?? null));
        if (choices.size > 1) return { choice:'mixed', blocked:true, reason:'This run combines different Base choices. Choose one Base for the whole run.' };
        const choice = [...choices][0];
        if (!draft || draft.sources.length) {
          const reason = 'Finish the existing Creator draft before using embedded Base assignments.';
          if (choice !== 'image') return { choice, reason, ...(choice ? { blocked:true } : {}) };
        }
        const base = require('./sff_quick_add_predecessor_base').exactPredecessorBase(previous, ready, previewArchive, readSource, prepareBase, choice);
        return { ...base, ...(runBases ? { choice } : {}) };
      } : undefined;
    if (runBases && (!suggestBase || !Array.isArray(runChoices) || runChoices.length !== ids.length ||
      runChoices.some(choice => choice !== null && choice !== 'image' && (typeof choice !== 'string' || !/^\d{1,5},\d{1,5}$/.test(choice))))) {
      throw Error('Review the Base choices for the selected detected runs.');
    }
    const bySource = new Map(runBases ? ids.map((id,index) => [id,runChoices[index]]) : []);
    let draft;
    if (suggestBase) {
      try { draft = creator.compactIntakeBaseDraft(absolute).draft; } catch (_) {}
    }
    return require('./sff_quick_add_predecessor_axes').predecessorAxes({
      archive:previewArchive, existing:target.identities, sources, palette:message.palette, writerMode:capturedWriter.mode,
      configuration:creator.compactIntakeConfiguration({ ...message, offsetX:0, offsetY:0 }), separateRuns:message.separateAxisRuns === true || Boolean(message.predecessorRunAxes),
      readSource, suggestBase
    });
  }
  function compactBaseSources(message) {
    const selected = ownedSelection?.sources, ids = message.sourceIds;
    return requireWriteReview && !scratch && !managingDestinations && !target.sffVersionAmbiguous && ['2.0','2.1'].includes(target.sffVersion) &&
      !message.sourceDestinations && !Object.keys(message.destinationPalettes || {}).length && !message.previewConversion &&
      !message.layerPlan && !message.directAir && !message.gifAirAfterBuild &&
      Array.isArray(ids) && ids.length && ids.length === selected?.length && ids.every((id,index) => {
        const source = sourceMap.get(id);
        return id === selected[index].id && source?.provenance?.role === 'image';
      });
  }
  function prepareCompactExactBase(message) {
    const id = message.compactBaseId;
    if (!compactBaseSources(message) || target.sffVersion !== '2.1' || capturedWriter.mode !== 'ikemaker' ||
        !/^\d{1,5},\d{1,5}$/.test(String(id)) || message.palette !== 'target:'+id || message.reversed ||
        message.storedPaletteId || message.storeApplied || message.appliedText) {
      throw Error('Choose the exact Base again for these images and the current archive.');
    }
    const admission = admit({ ...message, palette:'image' });
    const byId = new Map(message.sourceIds.map((sourceId,index) => [sourceId,admission.admittedBuffers[index]]));
    const helper = require('./sff_quick_add_predecessor_base');
    const base = helper.exactPredecessorBase(null, message.sourceIds.map(sourceId=>({sourceId})), previewArchive, id=>byId.get(id), true, id);
    if (!base.paletteId) throw Error(base.reason || 'This Base palette needs an exact match before it can be used.');
    return helper.preparePredecessorBase(admission,message.sourceIds,base);
  }
  function reviewedAxes(message) {
    const automatic = message.predecessorAxes;
    const edits = message.predecessorRunAxes;
    if (!requireWriteReview || !automatic && !edits) return null;
    const suggested = axisSuggestion(message, message.suggestPredecessorBase === true || message.runBaseChoices !== undefined);
    if (edits) {
      const reviewed = require('./sff_quick_add_predecessor_axes').confirmRunEdits(suggested.runs, edits);
      const overrides = new Map();
      const usesRunBases = message.runBaseChoices !== undefined;
      if (usesRunBases) {
        const blocked = reviewed.find(run => !run.base || run.base.blocked);
        if (blocked) throw Error('Run '+blocked.first+': '+(blocked.base?.reason || 'choose a valid Base.'));
        const keys = reviewed.map(run => [run.key,run.base.key ?? null]);
        if (JSON.stringify(keys) !== JSON.stringify(message.runBaseKeys)) throw Error('The run Base choices changed. Review the current sources and numbering again.');
      }
      for (const run of reviewed) for (const member of run.members) {
        overrides.set(member.sourceId, {
          identity:member.identity, offsetX:run.applied.X, offsetY:run.applied.Y,
          ...(run.base?.paletteId ? { paletteId:run.base.paletteId } : {})
        });
      }
      return { runs:reviewed, byInput:message.sourceIds.map(id => overrides.get(id) || null), usesRunBases };
    }
    for (const axis of ['X','Y']) {
      if (automatic[axis] === true && message['offset'+axis] !== (suggested.offsets?.[axis] ?? 0)) {
        throw Error('An automatic axis suggestion changed. Review the current numbering and axis settings again.');
      }
    }
    return suggested.first || suggested.base ? { ...suggested, automatic } : null;
  }
  function handleLayerReview(message) {
    const reply = { type:message.action, revision:message.revision, frameRequest:message.frameRequest };
    try {
      if (message.action === 'layeredIntakeReview') {
        layeredReview = undefined;
        const stage = prepareLayerReview(message);
        layeredReview = { ...stage, revision:message.revision, viewed:new Set() };
        return { ...reply, state:stage.staged.state };
      }
      if (layeredReview?.revision !== message.revision || layeredReview?.staged.state.token !== message.token) throw Error('The PSD layer preview changed. Review all layers again.');
      const frame = layeredReview.staged.frame(message.sourceId, message.stackDirection);
      for (const key of frame.layerKeys) layeredReview.viewed.add(key);
      return { ...reply, frame };
    } catch (error) { return { ...reply, error:error.message }; }
  }
  function usesCompactAir(request) {
    return requireWriteReview && target.sffVersion==='2.1' && request.directAir===true && !request.layerPlan &&
      ownedSelection?.sources.length>0 && ownedSelection.sources.every(source=>['image','gif-frame'].includes(source.role));
  }

  async function reviewCompactAirMapping(message) {
    const answer={ type:'writeReview',request:message.writeReviewRequest };
    const pending=pendingAirMapping, revision=writeReviewRevision;
    if (!pending || pending.mapping.token!==message.mappingToken || operationPending || stageAuthority.consumed || managingDestinations) {
      return { ...answer,error:'Review the current SFF and AIR mapping again.' };
    }
    operationPending=true;
    try {
      await options.assertCurrent?.();
      if (disposed || revision!==writeReviewRevision || pending!==pendingAirMapping) throw Error('The reviewed import changed. Review it again.');
      admit(pending.request);
    } catch (error) {
      if (pending===pendingAirMapping) invalidateWriteReview();
      return { ...answer,error:error.message };
    } finally { operationPending=false; }
    try {
      const approvedAir=pending.mapping.review(message.mapping);
      pendingAirMapping=null;
      writeReview={ token:crypto.randomUUID(),intent:pending.intent,fingerprint:pending.fingerprint,approvedAir };
      return { ...answer,token:writeReview.token,plan:{ ...pending.plan,airSummary:approvedAir.summary } };
    } catch (error) {
      if (error.airMappingStale) {
        invalidateWriteReview();
        return { ...answer,error:error.message };
      }
      return { ...answer,mappingError:error.message };
    }
  }

  const handle = async message => {
    if (disposed) throw new Error('The Add Sprites owner closed. Reopen it.');
    if (compactNew && !compactNewActions.has(message.action)) throw Error('This Quick Add writes reviewed new SFF files only.');
    const reviewingWrite = requireWriteReview && message.action === 'reviewWrite';
    if (requireWriteReview && ['invalidateWriteReview', 'appliedOpacityEdited', 'chooseFiles', 'chooseSheet', 'changeWriter', 'cancel', 'reviewWrite'].includes(message.action)) invalidateWriteReview();
    if (requireWriteReview && message.action === 'invalidateWriteReview') return;
    if (requireWriteReview && message.action === 'reviewAirMapping') return reviewCompactAirMapping(message);
    if (requireWriteReview && message.action === 'axisSuggestion') {
      const response = { type:'axisSuggestion', request:message.axisRequest };
      try {
        const suggestion = managingDestinations || message.destinationPalettes?.active || message.groupedRunBases
          ? await destinationAxisSuggestion(embeddedDestinationRequest(message,false))
          : axisSuggestion(message);
        return { ...response, suggestion };
      }
      catch (error) { return { ...response, suggestion:{ reason:error.message } }; }
    }
    if (requireWriteReview && ['chooseNewSff','chooseExistingSff','removeDestination','useActiveDestination','reviewAlternate','writeAlternate'].includes(message.action)) {
      return handleEmbeddedAlternate(message);
    }
    if (requireWriteReview && ['destinationPlan','destinationWrite'].includes(message.action)) return {type:'result', ok:false, terminal:false, message:'Use the active destination controls in this Viewer.'};
    if (requireWriteReview && managingDestinations && ['reviewWrite','buildNow','stage','openAdvanced','paletteWorkshop','quickIndexWorkshop'].includes(message.action)) {
      const error = 'Use the reviewed alternate destination or switch back to the current SFF.';
      if (message.action === 'reviewWrite') return {type:'writeReview', request:message.writeReviewRequest, error};
      return {type:'result', ok:false, terminal:false, message:error};
    }
    if (message.action === 'appliedOpacityEdited') { invalidateOpacity(); return { type: 'appliedOpacityInvalidated' }; }
    if (scratch && ['stage', 'buildNow', 'openAdvanced', 'openAdvancedSheet', 'paletteWorkshop', 'reviewAir', 'baseRecommendation'].includes(message.action)) throw new Error('No SFF is open. This Quick Add writes new SFF files only.');
    if (message.action === 'batchPreview') return batchPreview.handle(message);
    if (['conversionReview','conversionFrame','conversionPage','conversionAnimation'].includes(message.action)) {
      if (operationPending || stageAuthority.consumed) throw Error('Wait for the current import or review to finish.');
      operationPending=true;
      try { return await conversionReview.handle(message); } finally { operationPending=false; }
    }
    if (['quickIndexReview','quickIndexFrame','quickIndexThumbnails','quickIndexSequence'].includes(message.action)) return quickIndex.handle(message);
    if (['layeredIntakeReview','layeredIntakeFrame'].includes(message.action)) return handleLayerReview(message);
    if(['preflightMaster','reviewMaster'].includes(message.action)){
      if(operationPending||stageAuthority.consumed)throw Error('Wait for the current review before checking the master palette.');
      if (message.action === 'preflightMaster' && typeof message.retireMasterReview === 'string') {
        if (reviewedMaster?.token && message.retireMasterReview === reviewedMaster.token) clearMasterReview();
        return { type: 'masterReviewRetired' };
      }
      const admission=admit(message),master=require('./sff_master_intake'),archive=require('./sff_reader').readSff(absolute),palette=archive.palettes.filter(item=>`${item.group},${item.number}`===admission.palette.slice(7));
      if(!admission.palette.startsWith('master:')||palette.length!==1)throw Error('Choose one exact master palette.');
      const options=masterOptions(message,admission),key=masterKey(message,options.transparency);
      if (reviewedMaster && reviewedMaster.key !== key) clearMasterReview();
      if (nearestRefusal?.key !== key) nearestRefusal = null;
      if (options.nearest && reviewedMaster?.token && message.action === 'preflightMaster') return nearestState(message);
      const host = require('./sff_base_palette_host');
      let direct;
      try {
        direct = !options.transparency && !options.nearest ? host.indexedArchiveMapping({ buffers: admission.admittedBuffers, archive, paletteIndex: palette[0].index, order: options.order }) : null;
      } catch (error) {
        if (!(error instanceof host.Slot0OpacityError)) throw error;
        return { type:'masterState', requestId:message.requestId, enabled:false, needsReview:false, reason:error.message };
      }
      if(direct)return{type:'masterState',requestId:message.requestId,enabled:true,needsReview:false,reason:'Exact index mapping from the Base Palette ('+direct.fits.join(', ')+'); every slot is kept distinct and no color is approximated.'};
      const plan=master.analyzeExactMaster(admission.admittedBuffers,require('./sff_reader').paletteRgba(archive,palette[0].index),master.nearestPolicy(archive,options));
      if (plan.unmatched.length) {
        const next = standalone
          ? 'Choose Needs Palette, then Create palette in Palette Workshop. Nothing was changed.'
          : 'Choose Use nearest colors or Palette Workshop; nothing was changed.';
        const reason = master.alphaBlockedReason(plan.unmatched) || `${plan.unmatched.length} used color(s) are not in this master. ${next}`;
        if (options.nearest) nearestRefusal = { key, reason };
        return { type: 'masterState', requestId: message.requestId, enabled: false, needsReview: false, unmatched: plan.unmatched.length, reason };
      }
      if (message.action === 'reviewMaster' || (options.nearest && !plan.ambiguities.length && !reviewedMaster)) {
        operationPending = true;
        try {
          const mapped = await master.prepareMasterAdmission(api, absolute, admission, () => {
            if (disposed) throw Error('The Add Sprites owner closed during palette review.');
            admit(message);
          }, options);
          if (mapped) {
            reviewedMaster?.admission.dispose();
            reviewedMaster = { key, admission: mapped, token: options.nearest ? crypto.randomBytes(24).toString('hex') : '' };
          }
        } finally { operationPending = false; }
      }
      const needsReview=plan.ambiguities.length>0&&reviewedMaster?.key!==key;
      const ambiguityReason = plan.ambiguities.some(row => row.nearest)
        ? 'Equally close master indexes need an explicit choice. Review master indexes before Write SFF.'
        : 'Used colors match multiple master indexes. Review master indexes before Write SFF.';
      if (options.nearest && reviewedMaster?.token) return nearestState(message);
      return { type: 'masterState', requestId: message.requestId, enabled: !needsReview, needsReview,
        reason: needsReview ? ambiguityReason : 'Exact master mapping checked; no color approximation.' };
    }
    if(['chooseNewSff','chooseExistingSff','destinationPlan','destinationWrite'].includes(message.action)){
      if(operationPending||stageAuthority.consumed)throw Error('Wait for the current review before changing destinations.');
      const writing = message.action === 'destinationWrite';
      if (writing) { operationPending = true; combinedOpacity = null; }
      const split = writing ? scopedSplit : null, newGrant = writing ? scopedNew : null;
      const opacityAtStart = opacityRevision;
      try {
        if (byteHash(absolute) !== targetSeal.hash) throw Error('The active SFF changed after Add Sprites opened. Reopen it before choosing destinations.');
        const ctx = destinationContext();
        if (writing) ctx.reviewStoredOpacity = async (entries, activeOutput) => {
          let activeReport = null, activeMessage, active;
          if (message.includeActiveWrite === true && activeOutput?.canWrite && target.sffVersion === '2.1' && message.storedPaletteId) {
            activeMessage = { ...message, sourceIds: activeOutput.sourceIds };
            assertAppliedIntent(activeMessage);
            const admitted = admit(activeMessage);
            active = await creator.stageCompactIntake(absolute, admitted.paths, { ...activeMessage, quickWrite: true,
              admittedBuffers: admitted.admittedBuffers, sourceProvenance: admitted.sourceProvenance, paletteChoice: admitted.palette,
              paletteMode: admitted.paletteMode, paletteId: admitted.paletteId, preferredWriter: capturedWriter.mode });
            activeReport = storedOpacity.inspect(active.draft, active.plan.ready);
          }
          if (activeReport?.changes.length) entries = [...entries, { id: 'active', report: activeReport }];
          if (!entries.length) return null;
          assertOpacityCurrent(opacityAtStart);
          const decision = await storedOpacity.confirm(api, entries.map(item => item.report));
          assertOpacityCurrent(opacityAtStart);
          if (decision !== 'approve') throw opacityDecision(decision, entries.map(item => item.id));
          admit({ ...message, palette: 'image' });
          if (activeReport?.changes.length) {
            if (!storedOpacity.sameReview(activeReport, storedOpacity.inspect(active.draft, active.plan.ready))) {
              throw Error('The active Stored Applied mapping changed after approval. Review it again before writing.');
            }
            combinedOpacity = { revision: opacityAtStart, report: activeReport, key: opacityKey(activeMessage) };
          }
          return opacityAtStart;
        };
        if (writing) ctx.assertStoredOpacityCurrent = assertOpacityCurrent;
        // The live owner of this Write click; the host turns the displayed, reviewed destinations into one transaction with one action per target.
        if (writing) ctx.userOwner = { isCurrent: () => !disposed, assertCurrent: async () => { if (disposed) throw Error('The Quick Add owner closed before the write could commit.'); await options.assertCurrent?.(); admit(message); } };
        if (newGrant) {
          // The armed Create New grant belongs to this owner and to the exact reviewed destination; any change refuses and revokes.
          const current = destinationHost.reviewScopedNew(message, ctx);
          if (current.hash !== newGrant.hash || path.resolve(current.path).toLowerCase() !== newGrant.path) throw Error('The scoped new destination review changed. Review and arm again.');
          ctx.assertCurrent = () => {
            if (disposed || scopedNew !== newGrant) throw Error('The scoped new-file owner closed before the write could commit.');
            admit({ ...message, palette: 'image' });
          };
        }
        if (split) {
          const current = destinationHost.reviewExistingSplit(message, ctx);
          if (split.extraWritten || !sameSplitReview(current, split)) throw Error('The scoped split destination review changed. Review and arm again.');
          ctx.assertCurrent = () => {
            if (disposed || scopedSplit !== split) throw Error('The scoped split owner closed before the write could commit.');
            admit({ ...message, palette: 'image' });
          };
        }
        const response = await destinationHost.handle(message, ctx);
        if (newGrant) {
          // One Create New attempt per grant, whatever its outcome: the grant is removed and the owner must review and arm again.
          revokeOwnedScopedV20Grant();
          return { ...response, writeAvailability: refreshWriteAvailability(), refreshDestinations: true };
        }
        if (split) {
          if (response.failed.length || response.saved.length !== 1) {
            revokeOwnedScopedV20Grant();
            return { ...response, activeCanWrite: false, writeAvailability: refreshWriteAvailability() };
          }
          split.extraWritten = true;
        }
        if (writing && (response.failed?.length || !response.activeCanWrite)) combinedOpacity = null;
        return response;
      } catch (error) {
        if (writing) combinedOpacity = null;
        if (writing && (error.opacityDeclined || error.opacityStale)) {
          return { type: 'destinationReport', requestId: message.requestId, saved: [], failed: [], activeSourceIds: [],
            activeCanWrite: false, ...(error.keepBase ? { keepBase: error.keepBase } : {}),
            ...(error.opacityStale ? { refreshDestinations: true } : {}), message: error.message };
        }
        if (newGrant) {
          revokeOwnedScopedV20Grant();
          return { type: 'result', ok: false, message: error.message, writeAvailability: refreshWriteAvailability(), refreshDestinations: true };
        }
        if (split) {
          revokeOwnedScopedV20Grant();
          return { type: 'result', ok: false, message: error.message, writeAvailability: refreshWriteAvailability(), refreshDestinations: true };
        }
        throw error;
      } finally { if (writing) operationPending = false; }
    }
    if(message.action==='baseRecommendation'){
      const reply = { type:'baseState', requestId:message.requestId };
      if (requireWriteReview) {
        try {
          if (operationPending || stageAuthority.consumed || !compactBaseSources(message)) {
            throw Error('Check Base palettes with ordinary images assigned to the current archive.');
          }
          const typedBase = message.typedBase ?? '';
          if (typeof typedBase !== 'string' || typedBase.length > 32 || message.storeApplied || message.storedPaletteId) {
            throw Error('Enter a Base palette as group,index, for example 1,1.');
          }
          const admission = admit({ ...message, palette:'image' });
          const recommendation = require('./sff_base_palette_host').quickAddBaseRecommendation({
            buffers:admission.admittedBuffers, archive:previewArchive, order:message.reversed===true?'reversed':'auto', typedBase
          });
          return { ...reply, recommendation };
        } catch (error) { return { ...reply, error:error.message }; }
      }
      if(operationPending||stageAuthority.consumed)throw Error('Wait for the current review before checking palettes.');
      const admission=admit({...message,palette:'image'}),archive=require('./sff_reader').readSff(absolute);
      try{
        const plan=require('./sff_base_palette_host').quickAddPalettePlan({buffers:admission.admittedBuffers,archive,order:message.reversed===true?'reversed':'auto',typedBase:String(message.typedBase||''),currentPalette:String(message.palette||''),appliedText:String(message.appliedText||''),storeApplied:message.storeApplied===true});
        return{type:'baseState',requestId:message.requestId,...plan};
      }catch(error){return{type:'baseState',requestId:message.requestId,error:'Palette check unavailable: '+error.message};}
    }
    if(message.action==='changeWriter'){
      if(operationPending||stageAuthority.consumed)throw new Error('Wait for the current Add Sprites review or build to finish before changing its writer.');
      if(!writerPreference.MODES.includes(message.mode))throw new Error('Choose IKEMaker, SprMake2 or Both.');
      const recheck=()=>{if(disposed)throw new Error('The Add Sprites owner closed.');const current=creator.targetFromFile(absolute);if(byteHash(absolute)!==targetSeal.hash||current.sffVersion!==targetSeal.version||current.palettes.map(item=>`${item.id}:${item.colorHash}`).join('|')!==targetSeal.palettes)throw new Error('The target SFF changed. Reopen Add Sprites before reviewing a different writer.');for(const source of sourceMap.values()){source.originalProof?.();if(byteHash(source.path)!==source.hash.toUpperCase())throw new Error('A selected source changed. Choose the source again before changing its writer.');}};
      operationPending=true;
      try{recheck();await writerPreference.handle({type:'sffWriterPreferenceChange',mode:message.mode},api);const chosen=await writerPreference.settledSnapshot();recheck();if(chosen.mode!==message.mode)throw new Error('The shared writer changed again. Review its current choice.');if(chosen.mode!==capturedWriter.mode)clearMasterReview();capturedWriter=chosen;return{type:'writer',...chosen};}finally{operationPending=false;}
    }
    if (message.action === 'openAdvancedSheet') {
      if (operationPending || stageAuthority.consumed) throw new Error('Wait for the current Add Sprites review.');
      operationPending = true;
      try {
        const selected = (message.sourceIds || []).map(id => sourceMap.get(String(id))).find(item => item?.provenance?.sheet);
        selected?.originalProof?.();
        if (byteHash(absolute) !== targetSeal.hash) throw new Error('The target SFF changed after Add Sprites opened. Reopen it before reviewing the sheet.');
        await api.commands.executeCommand('sff.openCreator', api.Uri.file(absolute), { openSheetThumbnails: true, sheetSourcePath: selected?.provenance?.sourceFile || '' });
        return { type: 'close' };
      } finally { operationPending = false; }
    }
    if (message.action === 'chooseFiles' || message.action === 'chooseSheet') {if(operationPending || stageAuthority.consumed)throw new Error('Wait for the current Add Sprites review.');operationPending=true;try{return { type: 'files', sources: await chooseFiles(message.devFixture !== undefined && devTools.panel() ? [devTools.panel().fixturePath(String(message.devFixture))] : null, message.action === 'chooseSheet') }}finally{operationPending=false;}}
    if(message.action==='reviewAir'){if(!completedQuick)throw Error('Write and verify the SFF before reviewing optional AIR.');if(operationPending)return{type:'airPending'};operationPending=true;try{const result=await require('./sff_guided_gif_air').dispatchGuidedGifAirHandoff(api,completedQuick.staged,{enabled:true,verifiedBuild:completedQuick.built,...(()=>{const assigned=require('./sff_assigned_air').airSources(absolute,{api});return assigned.assigned&&assigned.files.length===1?{assignedAirPath:assigned.files[0].filename}:{}})()});return{type:'airResult',...result};}finally{operationPending=false;}}
    if (message.action === 'cancel') {if(operationPending)return{type:'busy',message:'The current write or review is still running. Close is disabled until its outcome is known.'};if (!stageAuthority.consumed) stageAuthority.consume(); ownedSelection?.dispose();reviewedMaster?.admission.dispose();reviewedMaster=null; ownedSelection = null; return { type: 'close' }; }
    if (message.action === 'quickIndexClearWorkshop') { workshopReview = undefined; quickIndex.reset(); return { type: 'result', ok:true, message:'Preset palette order restored. Review the shared palette again.' }; }
    if (message.action === 'armScopedV20') {
      if (operationPending || stageAuthority.consumed) throw new Error('Wait for the current Add Sprites review before arming the scoped SFF 2.0 write.');
      if (message.scopedDestinationReview?.destinations?.some?.(item => item?.kind === 'new')) {
        // Create New: the reviewed new-destination plan itself is armed (no existing target is staged or touched).
        operationPending = true;
        try {
          revokeOwnedScopedV20Grant();
          if (!armRequest || armRequest.consumed !== true || armRequest.token !== message.armToken || !armRequest.panel || armRequest.panel.active !== true || currentActiveAddSpritesPanel() !== armRequest.panel) throw new Error('The arm request was invalidated (panel switched or closed). Re-arm before writing.');
          const reviewed = destinationHost.reviewScopedNew(message.scopedDestinationReview, destinationContext());
          scopedV20Grant = requireDevBridge().armReviewedNewForScopedV20({ output: reviewed.output, workspaceFolders: api.workspace?.workspaceFolders });
          scopedNew = { hash: reviewed.hash, path: path.resolve(reviewed.path).toLowerCase() };
          return { type: 'writeAvailability', writeAvailability: refreshWriteAvailability(), refreshDestinations: true };
        } catch (error) {
          revokeOwnedScopedV20Grant();
          throw error;
        } finally { operationPending = false; }
      }
      if (target.sffVersion !== '2.0') return { type: 'writeAvailability', writeAvailability: refreshWriteAvailability() };
      operationPending = true;
      let prepared = null;
      try {
        if (message.scopedDestinationReview === null) throw Error('Review the current split destination plan before arming.');
        const split = message.scopedDestinationReview ? destinationHost.reviewExistingSplit(message.scopedDestinationReview, destinationContext()) : null;
        const activeMessage = split ? { ...message, sourceIds: split.active.sourceIds } : message;
        const admission = admit(activeMessage);
        // This scoped review stages source indices as-is, including for a master
        // choice. Check the same opacity condition as other raw-index staging.
        if (admission.palette.startsWith('master:')) require('./sff_base_palette_host').assertEmbeddedSlot0Opacity({
          buffers: admission.admittedBuffers, archive: require('./sff_reader').readSff(absolute), baseId: admission.paletteId,
          storedId: String(activeMessage.storedPaletteId ?? '').replace(/\s+/g, '')
        });
        prepared = (!message.palette || message.palette === 'image') ? require('./sff_exact_image_palette').prepareImagePaletteAdmission(admission, capturedWriter.mode) : admission;
        const result = await creator.stageCompactIntake(absolute, prepared.paths, { ...activeMessage, quickWrite: true, admittedBuffers: prepared.admittedBuffers, sourceProvenance: prepared.sourceProvenance, quickIndexFinalRows: prepared.quickIndexFinalRows, paletteChoice: prepared.palette, paletteMode: prepared.paletteMode, paletteId: prepared.paletteId, preferredWriter: capturedWriter.mode });
        // The stage await is an async boundary: re-verify the command-issued request is still current and its bound
        // panel still active/alive. A view switch or dispose during the await clears armRequest; fail closed, no arm.
        if (!armRequest || armRequest.consumed !== true || armRequest.token !== message.armToken || !armRequest.panel || armRequest.panel.active !== true || currentActiveAddSpritesPanel() !== armRequest.panel) throw new Error('The arm request was invalidated (panel switched or closed). Re-arm before writing.');
        let secondary;
        if (split) {
          const current = destinationHost.reviewExistingSplit(message.scopedDestinationReview, destinationContext());
          if (!sameSplitReview(current, split)) throw Error('The scoped split destination review changed. Review and arm again.');
          const rows = result.plan.ready.map(row => [row.identity, row.axisX, row.axisY]);
          const shown = current.active.sprites.map(row => [row.id, row.axisX, row.axisY]);
          const settings = JSON.stringify(creator.compactIntakeConfiguration({ ...activeMessage, preferredWriter: capturedWriter.mode }));
          if (settings !== current.activeSettings || JSON.stringify(rows) !== JSON.stringify(shown)) throw Error('The active Write settings differ from the reviewed split rows. Review them again.');
          const draft = creator.safeDraft(current.extra.draft);
          const plan = creator.applyState(draft).plan;
          secondary = { draft, ready: plan.ready };
        }
        scopedV20Grant = requireDevBridge().armReviewedPlanForScopedV20({ draft: result.draft, ready: result.plan?.ready, workspaceFolders: api.workspace?.workspaceFolders, secondary });
        scopedSplit = split ? { hashes: split.hashes, activeSettings: split.activeSettings, extraWritten: false } : null;
        return { type: 'writeAvailability', writeAvailability: refreshWriteAvailability(), ...(split ? { refreshDestinations: true } : {}) };
      } finally { try { prepared?.dispose?.(); } finally { operationPending = false; } }
    }
    const writeReviewRequest = message.writeReviewRequest;
    if (reviewingWrite) message = { ...message, action: 'buildNow' };
    if (!['stage', 'buildNow', 'openAdvanced', 'paletteWorkshop','quickIndexWorkshop'].includes(message.action)) throw new Error('Unknown Add Sprites action. Reopen the popup.');
    if (operationPending) throw new Error('Wait for the current Add Sprites review to finish.');
    if (stageAuthority.consumed) return consumeStageAuthority(stageAuthority, async () => {});
    const checkedWrite = requireWriteReview && message.action === 'buildNow';
    const approval = checkedWrite && !reviewingWrite ? writeReview : null;
    const atWriteReview = writeReviewRevision;
    if (checkedWrite && !reviewingWrite) {
      writeReview = null;
      if (!approval || approval.token !== message.writeReviewToken || approval.intent !== writeReviewIntent(message)) {
        return { type:'result', ok:false, terminal:false, message:'Review the current import plan before writing.' };
      }
    }
    const requestIntent = checkedWrite ? writeReviewIntent(message) : '';
    const assertWriteReviewCurrent = () => {
      if (checkedWrite && (disposed || atWriteReview !== writeReviewRevision)) throw Error('The reviewed import changed. Review the current plan before writing.');
    };
    operationPending = true; let mapped = null, compactLayerDirectory;
    const atReview = opacityRevision;
    try {
      const suggestedAxis = reviewedAxes(message);
      const compactExactBase = message.compactBaseId !== undefined;
      const base = suggestedAxis?.base;
      if (message.runBaseChoices !== undefined && (!suggestedAxis?.usesRunBases || !suggestedAxis.runs.length)) {
        throw Error('Resolve the detected runs and their Base choices before continuing.');
      }
      if (message.suggestPredecessorBase === true &&
          (!base || message.predecessorBaseKey !== (base.key ?? null))) {
        throw Error('The predecessor Base suggestion changed. Review the current image palette choice again.');
      }
      if (message.action === 'buildNow' && scopedSplit && !scopedSplit.extraWritten) throw Error('Write the reviewed secondary destination before the active SFF.');
      if (checkedWrite && message.directAir===true && message.gifAirAfterBuild===true) {
        throw Error('Choose either this paired AIR mapping or the separate GIF review after Write.');
      }
      if (message.action === 'stage' || message.action === 'buildNow' || message.storedPaletteId) assertAppliedIntent(message);
      const advancedLayered = Boolean(message.advancedLayered && Array.isArray(message.layerPlan));
      const layered = (message.action === 'buildNow' || advancedLayered) && Array.isArray(message.layerPlan);
      let compactLayerConversion;
      if (layered) {
        if (capturedWriter.mode !== 'ikemaker') throw Error('Choose the IKeMaker writer to import named PSD layers.');
        message = {...message, palette:'image', separatePsdGroups:false};
      }
      if (!layered && String(message.palette).startsWith('master:')) {
        const original = admit(message), options = masterOptions(message,original), key = masterKey(message,options.transparency);
        if(options.transparency&&!message.previewConversion)throw Error('Review the exact master output with the selected transparency key before importing.');
        if (options.nearest) mapped = requireNearestReview(key, message.masterReviewToken);
        else if(reviewedMaster?.key===key){mapped=reviewedMaster.admission;if(!reviewingWrite)reviewedMaster=null;}
        else mapped = await require('./sff_master_intake').prepareMasterAdmission(api, absolute, original, () => { if (disposed) throw new Error('The Add Sprites owner closed during palette review.'); admit(message); }, {...options,interactive:message.action!=='buildNow'});
        if (!mapped) return { type:'result', ok:false, terminal:false, message:'Master index selection was cancelled. The selected batch is unchanged.' };
      }
      if (compactExactBase) mapped = prepareCompactExactBase(message);
      else if (base?.paletteId) {
        mapped = require('./sff_quick_add_predecessor_base').preparePredecessorBase(admit(message), message.sourceIds, base);
      } else if (suggestedAxis?.usesRunBases) {
        mapped = require('./sff_quick_add_predecessor_base').prepareRunBases(admit(message), message.sourceIds, suggestedAxis.runs, capturedWriter.mode);
      }
      if(!layered&&!mapped&&(!message.palette||message.palette==='image'))mapped=require('./sff_exact_image_palette').prepareImagePaletteAdmission(admit(message),capturedWriter.mode);
      if (!layered && message.previewConversion) conversionReview.assertCurrent(message,admit(message),mapped || admit(message));
      if (layered && !advancedLayered && message.previewConversion) {
        const original = admit(message);
        compactLayerDirectory = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ikemaker-compact-layer-write-'));
        compactLayerConversion = prepareCompactLayerConversion(message,original,previewArchive,compactLayerDirectory);
        conversionReview.assertCurrent(message,original,{layerConversion:compactLayerConversion});
      }
      const editingPalette = message.action === 'quickIndexWorkshop' ? quickIndex.openWorkshop(message) : null;
      if (!layered && message.palette === 'quick-index' && !editingPalette) mapped = quickIndex.materialize(message);
      if (advancedLayered) {
        const { admission, staged, review, air } = prepareLayerReview(message);
        if (message.action !== 'buildNow' && (review.airRows.length || review.bake)) throw Error('Write SFF from this reviewed batch to include per-layer AIR or silhouette review.');
        if (message.action !== 'buildNow' && creator.compactIntakeBaseDraft(absolute).draft.sources.length) throw Error('Finish the existing Creator draft before staging this reviewed PSD layer batch.');
        if (staged.state.items.some(item => item.preview && item.mode !== 'true-color' && (layeredReview?.staged.state.token !== staged.state.token || !layeredReview.viewed.has(item.layerKey)))) throw Error('Open an actual staged indexed preview for each layer that requests one.');
        mapped = layerAdmission.retainAdvancedLayerIntake(admission, staged.apply(message.layeredApproval));
        mapped.airSnapshots = air;
      }
      const importOrReview = async () => {
      const admission = mapped || editingPalette?.admission || admit(message);
      const admitted = compactLayerConversion?.admitted || (layered && !advancedLayered ? layerAdmission.resolveLayerIntake(admission,message.sourceIds,message.layerPlan) : admission);
      if (message.action === 'paletteWorkshop' || editingPalette) {
        if (!editingPalette && admitted.palette !== 'needs-palette') throw new Error('Palette Workshop handoff requires the reviewed Needs Palette choice.');
        const names = new Map(ownedSelection?.sources.map(source => [source.id, source.name]));
        const sourceIds = message.sourceIds.map(String);
        const retained = creator.retainGuidedSources(admitted.paths.map((sourcePath, index) => {
          const id = sourceIds[index], evidence = sourceMap.get(id);
          return { ...evidence, path: sourcePath, intake: { id, name: names.get(id), provenance: evidence.provenance } };
        }));
        const handoff = needsPaletteHandoff.create({ target: targetSeal, sources: retained, tilingMethod: message.tilingMethod || 'single-palette', workshopReview: editingPalette?.workshopReview,
          returnContext: { command: COMMAND, targetPath: absolute, quickIntake: { ...message, preferredWriter: capturedWriter.mode, ownerDefs: options.ownerDefs } } });
        await api.commands.executeCommand('ikemen.palette.openWorkspace', api.Uri.file(absolute), { kind: 'sff-needs-palette', handoff }); ownedSelection?.dispose(); ownedSelection = null; return { type: 'close' };
      }
      if ((message.action === 'stage' || message.action === 'buildNow') && admitted.palette === 'needs-palette') throw new Error('Continue to Palette Workshop or Advanced to resolve Needs Palette before staging or building.');
      const runSettings = {};
      const runAxes = require('./sff_quick_add_predecessor_axes').COMPACT_RUN_AXES;
      if (suggestedAxis?.byInput?.length && suggestedAxis.runs.length) runSettings[runAxes] = suggestedAxis.byInput;
      if (compactExactBase || base?.paletteId || suggestedAxis?.usesRunBases) runSettings[require('./sff_quick_add_predecessor_base').PREDECESSOR_BASE_OWNERS] = mapped.owners;
      if (base?.paletteId) {
        const members = new Map(base.members);
        runSettings[runAxes] = message.sourceIds.map(id => members.has(id)
          ? { identity:members.get(id), offsetX:message.offsetX, offsetY:message.offsetY } : null);
      }
      const result = await creator.stageCompactIntake(absolute, admitted.paths, { ...message, ...runSettings, [COMPACT_LAYER_PREPARATION]:compactLayerConversion?.palettes, quickWrite:message.action==='buildNow', admittedBuffers: admitted.admittedBuffers, sourceProvenance: admitted.sourceProvenance, quickIndexFinalRows: admitted.quickIndexFinalRows, paletteChoice: admitted.palette, paletteMode: admitted.paletteMode, paletteId: admitted.paletteId, preferredWriter: capturedWriter.mode });
      if (message.action === 'buildNow') {
        let reviewedBases;
        if (checkedWrite) {
          await options.assertCurrent?.();
          assertWriteReviewCurrent();
          const plan = embeddedWritePlan(result, targetSeal, capturedWriter, ownedSelection?.sources || [], admitted, message);
          if (base) {
            const { replacements, members, ...display } = base;
            plan.predecessorBase = display;
          }
          if (suggestedAxis?.usesRunBases) {
            const count = plan.rows.filter(row => !row.palette).length;
            const ids = require('./sff_commands').imagePaletteIds(target.palettes.map(row => row.id), result.draft.configuration.imagePaletteGroup, count);
            let next = 0;
            reviewedBases = new Map(plan.rows.map(row => {
              if (!row.palette) {
                row.palette = ids[next++];
                row.newImagePalette = true;
              }
              return [row.identity,row.palette];
            }));
            plan.runBases = suggestedAxis.runs.map(({ first, base, members }) => ({
              first, choice:base.choice, predecessor:base.predecessor, paletteId:base.paletteId, reason:base.reason,
              rows:members.map(member => ({ id:member.identity, palette:reviewedBases.get(member.identity) }))
            }));
          }
          const storedAxis = ready => {
            const crop = ready.cropMode === 'after-axis' ? require('./sff_crop_source').inspectIndexedCrop(fs.readFileSync(ready.source.path)).bounds : null;
            return { x:ready.axisX-(crop?.x || 0), y:ready.axisY-(crop?.y || 0) };
          };
          if (suggestedAxis?.runs?.length) {
            const byId = new Map(result.plan.ready.map(row => [row.identity,row]));
            plan.runAxes = suggestedAxis.runs.map(({ base, ...run }) => ({ ...run, ...storedAxis(byId.get(run.first)) }));
          } else if (suggestedAxis?.first) {
            const ready = result.plan.ready[0];
            if (ready.identity !== suggestedAxis.first) throw Error('The first resolved sprite changed. Review the current numbering again.');
            const { base:baseEvidence, ...axis } = suggestedAxis;
            plan.firstAxis = { ...axis, ...storedAxis(ready) };
          }
          const fingerprint = require('./sff_capability_report').hashCanonical(plan);
          if (reviewingWrite) {
            if (usesCompactAir(message)) {
              const mapping=require('./sff_compact_air_mapping').createMapping(api,{sffPath:absolute,ownerDefs:options.ownerDefs,ready:result.plan.ready});
              pendingAirMapping={request:message,mapping,intent:requestIntent,fingerprint,plan};
              return { type:'writeReview',request:writeReviewRequest,
                airMapping:{token:mapping.token,targets:mapping.choices,unavailable:mapping.unavailable,...mapping.timingChoices} };
            }
            writeReview = { token: crypto.randomUUID(), intent: requestIntent, fingerprint };
            return { type:'writeReview', request:writeReviewRequest, token:writeReview.token, plan };
          }
          if (fingerprint !== approval.fingerprint) throw Error('The resolved import differs from the reviewed plan. Review it again before writing.');
        }
        const opacity = storedOpacity.inspect(result.draft, result.plan.ready);
        if (opacity?.changes.length) {
          assertOpacityCurrent(atReview);
          const retained = combinedOpacity;
          combinedOpacity = null;
          if (retained) {
            assertOpacityCurrent(retained.revision);
            if (opacityKey(message) !== retained.key || !storedOpacity.sameReview(opacity, retained.report)) {
              throw Error('The active Stored Applied write differs from the reviewed split. Review it again before writing.');
            }
          } else {
            const decision = await storedOpacity.confirm(api, [opacity]);
            assertOpacityCurrent(atReview);
            if (decision !== 'approve') throw opacityDecision(decision, ['active']);
            admit(message);
            if (!storedOpacity.sameReview(opacity, storedOpacity.inspect(result.draft, result.plan.ready))) {
              throw Error('Stored Applied mapping changed after approval. Review it again before writing.');
            }
          }
        }
        if (layered) require('./sff_quick_layer_admission').assertBakeBases(previewArchive,result.plan.ready,admitted.bakeSlot);
        const directAirPlans = [];
        if (advancedLayered && admitted.airRows.length) {
          for (const layer of admitted.airRows) {
            const layerReady = result.plan.ready.filter(row => row.source.provenance.quickLayer.layerKey === layer.key);
            const byAdmittedId = new Map(layerReady.map(row => [row.source.provenance.quickLayer.sourceId, row.sourceId]));
            directAirPlans.push(planLayerAir(layer, layerReady, admitted.airSnapshots.get(layer.key), byAdmittedId));
          }
        } else if (usesCompactAir(message)) {
          if (!approval?.approvedAir) throw Error('Review the exact AIR mapping before writing.');
          approval.approvedAir.assertCurrent();
          directAirPlans.push(approval.approvedAir.plan);
        } else if (message.directAir === true) {
          const plan = await require('./sff_intake_air_review').reviewIntakeAir(api, {sffPath:absolute,ready:result.plan.ready,ownerDefs:options.ownerDefs});
          if (!plan) throw Error('AIR review cancelled. Neither SFF nor AIR was written; the selected batch is retained.');
          directAirPlans.push(plan);
        }
        const companionArtifacts = directAirPlans.length ? evidence => {
          approval?.approvedAir?.assertCurrent();
          return require('./sff_intake_air_artifacts').intakeAirArtifacts(directAirPlans,evidence,evidence.bytes,{api});
        } : undefined;
        // The explicit Write click on the active archive: a normal Windows x64 raw8 SFF 2.0 write is authorized by one action created here from the
        // freshly recomputed reviewed plan; it is revoked afterwards whatever happens. A dev scoped grant keeps its own unchanged path.
        let userWrite = null;
        const assertViewerReady = () => {
          if (options.standalone && require('./sff_viewer').sffArchivePendingEdits(absolute)) {
            throw Error('Finish or discard pending SFF Viewer edits before writing. Review the import again.');
          }
        };
        assertViewerReady();
        if (result.draft.target?.sffVersion === '2.0' && capturedWriter.mode === 'ikemaker' && !require('./sff_scoped_v20_write_authorization').isArmedFor(absolute)) {
          userWrite = require('./sff_v20_user_write_authority').beginUserWrite({ kind: 'append', owner: { isCurrent: () => !disposed }, draft: result.draft, ready: creator.applyState(result.draft).plan.ready });
        }
        let receipt;
        try { receipt = await creator.buildCompactIntakeNow(result.draft, {api,writerMode:capturedWriter.mode,companionArtifacts,
          checkStoredApplied: final => { assertOpacityCurrent(atReview); return storedOpacity.sameReview(opacity, final); },
          assertCurrent:async()=>{
            if(disposed)throw Error('The Quick Add owner closed before the write could commit.');
            await options.assertCurrent?.();
            assertWriteReviewCurrent();
            if(disposed)throw Error('The Quick Add owner closed before the write could commit.');
            if(compactExactBase||base?.paletteId||reviewedBases||approval?.approvedAir)admit(message);
            approval?.approvedAir?.assertCurrent();
            assertViewerReady();
          },
          ...(reviewedBases ? { checkReviewedBases:specification => require('./sff_quick_add_predecessor_base').assertPackagedBaseIds(specification, reviewedBases) } : {}),...(userWrite?{userWrite}:{})}); }
        finally { if (userWrite) require('./sff_v20_user_write_authority').revokeUserWrite(userWrite); }
        const built = directAirPlans.length ? {...receipt,message:receipt.message+` Updated ${directAirPlans.map(plan=>`${path.basename(plan.airPath)} Action ${plan.action}`).join(', ')} in the same reviewed transaction.`} : receipt;
        const continuationWarning=layered && built.verified ? require('./sff_quick_layer_admission').continueSavedBatches(absolute,previewArchive) : '';
        if (continuationWarning) void api.window.showWarningMessage('The SFF was saved. '+continuationWarning);
        ownedSelection?.dispose();ownedSelection=null;
        completedQuick = {staged:result, built};
        const requested = !directAirPlans.length && result.draft.configuration.gifAirAfterBuild === true;
        const airPlan = require('./sff_guided_gif_air').planGuidedGifAirHandoff({
          ...result, plan:{...result.plan, ready:built.finalReady}
        });
        const gifAirAvailable = requested && built.verified === true && airPlan.available;
        const bakeRequest = require('./sff_quick_layer_admission').bakeReceipt(built, admitted.bakeSlot);
        return {type:'written', built, bakeRequest, gifAirAvailable,
          gifAirReason: requested && !gifAirAvailable ? airPlan.reason || 'The written target proof is unavailable.' : ''};
      }
      ownedSelection?.dispose(); ownedSelection = null;
      if (message.action === 'openAdvanced') { await api.commands.executeCommand('sff.openCreator', api.Uri.file(absolute), { preferredWriter: capturedWriter.mode, refreshDraft: true, ...(options.ownerDefs?.length ? { intakeAirOwnerDefs: options.ownerDefs } : {}) }); return { type: 'close' }; }
      return { type: 'result', ok: true, message: `${result.message} Output intent: ${capturedWriter.label}.${result.limitation ? ` ${result.limitation}` : ''} The active SFF is unchanged until the reviewed build is completed.` };
      };
      return reviewingWrite ? await importOrReview() : await consumeStageAuthority(stageAuthority, importOrReview);
    } catch (error) {
      if (reviewingWrite) return { type:'writeReview', request:writeReviewRequest, error:error.message };
      const revoked = message.action === 'buildNow' && revokeOwnedScopedV20Grant();
      let unchanged = false;
      try { unchanged = byteHash(absolute) === targetSeal.hash; } catch (_) {}
      const recoverable = (message.action === 'buildNow' || message.action === 'paletteWorkshop' || message.palette === 'quick-index' || error.storedOpacityStage) && unchanged && !disposed && error.quickWrite?.targetWritten !== true;
      if (recoverable) stageAuthority = createStageAuthority();
      if (recoverable || revoked) return {
        type: 'result', ok: false, terminal: stageAuthority.consumed, message: error.message,
        ...(error.keepBase ? { keepBase: error.keepBase } : {}),
        ...(revoked ? { writeAvailability: refreshWriteAvailability() } : {})
      };
      throw error;
    } finally {
      try {
        if (mapped && (mapped !== reviewedMaster?.admission || stageAuthority.consumed)) {
          if (mapped === reviewedMaster?.admission) reviewedMaster = null;
          mapped.dispose();
        }
        if (compactLayerDirectory) fs.rmSync(compactLayerDirectory, { recursive: true, force: true });
      } finally { operationPending = false; }
    }
  };
  return Object.freeze({ model, targetHash:targetSeal.hash, handle, seedSources: chooseFiles, restoreRetained,
    canSwitchBeforeIntake() {
      return !disposed && !operationPending && !choosing && !stageAuthority.consumed && !ownedSelection && !pickedDestinations.size && targetBytesCurrent();
    },
    dispose() { disposed = true; invalidateWriteReview(); revokeOwnedScopedV20Grant(); scratch?.dispose(); cutLifetime.abort(); quickIndex.reset(); conversionReview.reset(); layeredReview = undefined; ownedSelection?.dispose();reviewedMaster?.admission.dispose();reviewedMaster=null; ownedSelection = null; }, get consumed() { return stageAuthority.consumed; },get written(){return completedQuick?.built||activeDestinationWritten||null}, refreshWriteAvailability });
}

function html(model) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
${require('./sff_quick_sheet_review').styles()}${require('./sff_quick_index_controls').styles()}${require('./sff_conversion_preview_controls').styles()}${require('./sff_layer_intake_controls').styles()}
:root{color-scheme:light dark}*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;background:var(--vscode-editor-background);color:var(--vscode-foreground);font:13px var(--vscode-font-family)}button,input,select{font:inherit;min-height:28px}.head{position:sticky;top:0;z-index:2;padding:8px 10px;background:var(--vscode-editor-background);border-bottom:1px solid var(--vscode-panel-border)}main{max-width:720px;margin:auto;padding:10px}.step{border:1px solid var(--vscode-panel-border);margin:8px 0;background:var(--vscode-sideBar-background)}.step>h2{font-size:13px;margin:0;padding:8px;border-bottom:1px solid var(--vscode-panel-border)}.body{padding:9px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.field{display:grid;gap:3px}.row{display:flex;flex-wrap:wrap;gap:7px;align-items:center}.anchor{display:grid;grid-template-columns:repeat(3,34px);gap:3px}.anchor label{display:grid;place-items:center;width:34px;height:34px;border:1px solid var(--vscode-panel-border)}.anchor input{margin:0}.muted{color:var(--vscode-descriptionForeground)}.error{color:var(--vscode-errorForeground)}.ok{color:var(--vscode-testing-iconPassed)}#files{max-height:150px;overflow:auto;padding-left:22px}.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:0;padding:5px 12px}.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}@media(max-width:520px){.grid{grid-template-columns:1fr}main{padding:6px}.actions button{flex:1 1 auto}}
</style></head><body>${launchControlsHtml('sff', { includeLayout: false })}<div class="head"><b>Add Sprites</b> <span class="muted">Short guided SFF intake</span></div><main>
<p>${model.noActive ? '<b>No SFF open</b> · new SFF files only' : `<b>Target:</b> ${model.targetName} · SFF ${model.targetVersion}`}<br><span id="writerLabel" hidden>${model.writerLabel}</span></p>
<section class="step"><h2>1 · Images</h2><div class="body"><div class="row"><button id="choose">Choose PNG / GIF / PSD…</button><button id="chooseSheet" title="Slice a PNG, PSD or PCX sheet into sprites">Sprite Sheet…</button><button id="openSheetAdvanced" title="Review sheet thumbnails in Advanced SFF Creator">Sheet thumbnails in Creator...</button><button id="clear">Clear</button><label>Output <select id="intakeWriter" aria-label="Add Sprites output writer"><option value="ikemaker">IKEMaker</option><option value="sprmake2">SprMake2</option><option value="both">Both</option></select></label><button id="intakeWriterRefresh" hidden>Review shared writer</button></div><ul id="files" aria-label="Selected sprite images"><li class="muted">No images chosen.</li></ul><p id="formatNote" class="muted" role="status" aria-live="polite">Standard intake accepts PNG sprites. GIF timing and PSD layers will appear here only after their guided follow-ups are complete.</p></div></section>
<section class="step"><h2>2 · Group and index</h2><div class="body grid"><label class="field">Group<input id="group" type="number" min="0" max="65535" value="0"></label><label class="field">First index<input id="startIndex" type="number" min="0" max="65535" value="0"></label><label><input id="detect" type="checkbox" ${model.detect ? 'checked' : ''}> Detect group/index from filenames when available</label><fieldset><legend>Numbering</legend><label><input type="radio" name="numbering" value="consecutive" checked> 1, 2, 3…</label><br><label><input type="radio" name="numbering" value="stepped"> 10, 20, 30…</label></fieldset><label class="field">If group/index already exists<select id="collisionPolicy"><option value="stop">Stop and show the conflict</option><option value="next-free">Use the next free index</option><option value="skip">Skip that image</option><option value="replace-staged">Replace only an explicitly staged entry</option></select></label></div></section>
<section class="step"><h2>3 · Axis</h2><div class="body grid"><fieldset><legend>Anchor</legend><div class="anchor">${['top-left','top-center','top-right','center-left','center','center-right','bottom-left','bottom-center','bottom-right'].map(value => `<label title="${value}"><input aria-label="${value.replace('-', ' ')} anchor" type="radio" name="anchor" value="${value}" ${value === (model.anchor || 'bottom-center') ? 'checked' : ''}></label>`).join('')}</div></fieldset><div><label class="field">X offset<input id="offsetX" type="number" min="-32768" max="32767" value="0"></label><label class="field">Y offset<input id="offsetY" type="number" min="-32768" max="32767" value="0"></label></div></div></section>
${require('./sff_guided_controls').html('guided')}${require('./sff_layer_intake_controls').html('quick')}<section class="step"><h2>4 · Palette and storage</h2><div class="body grid"><label class="field">Palette<select id="palette"><option value="image">Use image palette</option>${model.quickIndex ? '<option value="quick-index">Quick Index (shared palette)</option>' : ''}${model.palettes.map(item => `<option value="target:${item.id}">Use matching embedded ${item.id} (exact indexes)</option><option value="master:${item.id}">Map exact source colors to master ${item.id}…</option>`).join('')}${model.targetVersion === '2.1' ? '<option value="true-color">True Color</option>' : ''}<option value="needs-palette">Needs Palette</option></select></label><label class="field">Crop<select id="cropMode"><option value="none">Do not crop</option><option value="before-axis">Crop before axis</option><option value="after-axis">Crop after axis</option></select></label><label><input id="reversed" type="checkbox"> Reversed (Photoshop order)</label><label><input id="share" type="checkbox"> Share exact identical sprite data</label></div><div id="needsPaletteOptions" class="grid" role="group" aria-label="Needs Palette tiling options" hidden><label class="field">Too many colors<select id="tilingMethod"><option value="single-palette">Reduce deliberately to one 256-color palette</option><option value="automatic-tiles">Tile automatically to preserve colors</option><option value="reviewed-tiles">Choose and review tile boundaries</option></select></label><p class="muted">Tiling separates the image into palette-safe sprite pieces. Automatic tiling favors the fewest pieces; reviewed tiling lets you control boundaries and alignment.</p></div><label><input id="optimize" type="checkbox"> Try smaller-only lossless PNG8 compression (IKEMaker / Both)</label><button id="masterReview" hidden>Review master indexes…</button><div id="paletteBranch" class="muted" role="status" aria-live="polite"></div>${require('./sff_base_palette_controls').html()}</section>${devTools.panel()?devTools.panel().html():''}${require('./sff_destination_controls').html()}
${require('./sff_quick_index_controls').html('quick')}${require('./sff_conversion_preview_controls').html('quick')}<section class="step"><h2>5 · Review</h2><div class="body"><p id="review" class="muted" role="status" aria-live="polite">Choose images to review the batch.</p><div class="actions"><button id="buildNow" class="primary" disabled>Write SFF</button><button id="stage" disabled>Stage Add Sprites</button><button id="paletteWorkshop" disabled>Create palette in Palette Workshop…</button><details id="moreSffTools" open><summary>More SFF tools</summary><button id="advanced" disabled>Full SFF Creator…</button></details><label ${model.directAir===true?'':'hidden'}><input id="directAir" type="checkbox"> Also add sprites to AIR&hellip;</label><button id="reviewAir" hidden>Create/Review AIR from GIF…</button><button id="cancel">Cancel</button></div><p id="status" role="status" aria-live="polite"></p></div></section>
</main><script>const vscode=acquireVsCodeApi(),initial=${json(model)},controlAvailability=(${addSpritesControlAvailability.toString()}),quickReviewSummary=(${require('./sff_destination_controls').reviewSummary.toString()});${require('./sff_guided_controls').clientScript()}${require('./sff_layer_intake_controls').clientScript()}${require('./sff_quick_sheet_review').clientScript()}${require('./sff_intake_preview').clientScript()}${require('./sff_quick_index_controls').clientScript()}${require('./sff_conversion_preview_controls').clientScript()}let quickLayerPlan=null;let masterRequest=0,masterState={enabled:false,needsReview:false},written=false,airAvailable=false,sources=initial.sources||[],writerMode=initial.writerMode,writerStale=false,terminal=false,pending=false;const $=id=>document.getElementById(id),status=$('status'),escape=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));function setControlState(control,state){if(!control)return;control.disabled=Boolean(state.disabled);control.title=state.reason||'';if(state.reason)control.setAttribute('aria-description',state.reason);else control.removeAttribute('aria-description')}function coordinatesValid(){return[group.value,startIndex.value,offsetX.value,offsetY.value].every((value,index)=>{if(String(value).trim()==='')return false;const number=Number(value),limits=index<2?[0,65535]:[-32768,32767];return Number.isSafeInteger(number)&&number>=limits[0]&&number<=limits[1]})}const quickIndexUi=installQuickIndexControls('quick',{send:message=>vscode.postMessage({...quickIndexContext(),...message,type:message.action}),changed:render,masterChanged:preflightMaster,workshop:action=>{if(beginPending('Updating shared palette review…'))vscode.postMessage({...quickIndexContext(),...quickIndexUi.intent(),type:action})}});const conversionUi=installConversionPreview('quick',{send:message=>vscode.postMessage({...quickIndexContext(),...(quickLayerPlan?.active()?{layerPlan:quickLayerPlan.plan(),reversed:false}:{}),...message,type:message.action}),changed:render});function quickIndexContext(){return{...guidedIntakeOptions('guided'),...quickIndexUi?.masterIntent(),directAir:directAir.checked,tilingMethod:tilingMethod.value,sourceIds:sources.map(s=>s.id),group:Number(group.value),startIndex:Number(startIndex.value),numberingMode:document.querySelector('input[name=numbering]:checked').value,collisionPolicy:collisionPolicy.value,anchor:document.querySelector('input[name=anchor]:checked').value,offsetX:Number(offsetX.value),offsetY:Number(offsetY.value),cropMode:cropMode.value,palette:palette.value,shareIdentical:share.checked,reversed:palette.value==='quick-index'?false:reversed.checked,detect:detect.checked,png8Optimization:optimize.checked?'zlib9-smaller-only':'none'}}function render(){quickLayerPlan=installLayerIntakePlan('quick',sources,initial.palettes,render,{targetVersion:initial.targetVersion,layered:{settings:quickIndexContext(),writerMode,airTargets:initial.airTargets,send:message=>vscode.postMessage({...quickIndexContext(),layerPlan:quickLayerPlan.plan(),...message,type:message.action})}});installIntakePreview('quick',sources,document.querySelector('input[name=anchor]:checked').value,offsetX.value,offsetY.value,palette.value,initial.palettes,cropMode.value,Boolean(quickIndexUi?.masterIntent(palette.value.startsWith('master:')).masterTransparency));guidedIntakeRefresh('guided',sources,group.value);files.innerHTML=sources.length?sources.map(s=>'<li>'+escape(s.name)+' · '+s.width+'×'+s.height+' · '+(s.indexed?'indexed PNG8':escape(s.kind))+(s.sheetIdentity?' · reviewed '+s.sheetIdentity.group+','+s.sheetIdentity.index:'')+'</li>').join(''):'<li class="muted">No images chosen.</li>';const nonPng=sources.some(s=>s.kind!=='png'),trueColor=sources.some(s=>s.kind==='png'&&!s.indexed),choice=palette.value,is21=initial.targetVersion==='2.1';needsPaletteOptions.hidden=choice!=='needs-palette';formatNote.textContent=choice.startsWith('master:')?'Exact master mapping selected; missing colors and used-index ambiguity are checked before Write SFF.':choice==='image'&&sources.length&&sources.every(item=>(item.imagePalette?item.imagePalette.available:item.indexed))?'Use image palette preserves exact visible RGBA and alpha; new indexed artwork reserves transparent index 0 (up to 255 visible colors).':nonPng?'This format is not available in Standard intake yet.':trueColor?(is21?'Choose True Color to retain the source pixels, or Needs Palette to prepare indexed artwork.':'This SFF version requires true-color artwork to go through Needs Palette.'):'Indexed PNG8 sources are ready for exact review.';const availability=controlAvailability({sourceCount:sources.length,nonPng,trueColor,exactImageEligible:choice==='image'&&sources.every(item=>(item.imagePalette?item.imagePalette.available:item.indexed))&&!(writerMode!=='ikemaker'&&sources.some(item=>item.imagePalette?.partialAlpha)),paletteChoice:choice,targetVersion:initial.targetVersion,coordinatesValid:coordinatesValid(),guidedProblem:guidedIntakeProblem('guided',sources,group.value),appliedPaletteProblem:globalThis.baseAppliedProblem?.()||'',writerMode,writerStale,pending,terminal}),blocker=availability.stage.reason;review.textContent=blocker||quickReviewSummary({count:sources.length,activeCount:typeof activeSources==='function'?activeSources().length:sources.length,group:group.value,startIndex:startIndex.value,writer:writerLabel.textContent});if(sources.some(s=>s.sheetIdentity))review.textContent+=' Sheet group/index assignments are exact. Batch numbering and collision alternatives do not change them; an occupied ID stops the write.';if(guidedRuntimeGroupWarning(group.value))review.textContent+=' '+guidedRuntimeGroupWarning(group.value);for(const [id,state] of Object.entries({choose:availability.choose,chooseSheet:availability.choose,openSheetAdvanced:availability.choose,clear:availability.clear,stage:availability.stage,buildNow:availability.stage,advanced:availability.advanced,paletteWorkshop:availability.paletteWorkshop,cancel:availability.cancel}))setControlState($(id),state);for(const control of document.querySelectorAll('input,select'))setControlState(control,availability.reviewFields);intakeWriterRefresh.hidden=!writerStale;const output=initial.writeAvailability?.[writerMode],batchReason=choice==='image'&&sources.some(item=>item.imagePalette?.available===false)?sources.find(item=>item.imagePalette?.available===false).imagePalette.reason:choice==='true-color'&&output?.trueColor===false?'This writer cannot preserve this True Color batch. Choose IKEMaker or exact indexed image palette.':sources.some(item=>item.imagePalette?.partialAlpha)&&output?.partialAlpha===false?'This writer cannot preserve partial alpha. Choose IKEMaker; alpha was not discarded.':choice.startsWith('master:')&&!masterState.enabled?(masterState.reason||'Checking exact master mapping before Write SFF…'):'',writeReason=batchReason||(output?.enabled===false?output.reason:optimize.checked&&writerMode==='sprmake2'?'PNG8 optimization applies to IKEMaker or Both. Choose that writer or disable the option.':'');if(writeReason){buildNow.disabled=true;buildNow.title=writeReason;review.textContent+=' '+writeReason;}else if(output?.label)review.textContent+=' '+output.label;masterReview.hidden=!choice.startsWith('master:')||!masterState.needsReview;masterReview.disabled=pending||terminal;reviewAir.hidden=!written||!airAvailable;reviewAir.disabled=!written||!airAvailable||pending;paletteBranch.textContent=choice==='needs-palette'?'Next: continue to Palette Workshop with '+tilingMethod.options[tilingMethod.selectedIndex].text+'.':choice==='true-color'?'SFF 2.1 true-color intent will be retained. Writer readiness is reviewed separately; this choice will not be converted to Needs Palette.':'';if(quickLayerPlan?.active()){formatNote.textContent='Named layer mode uses each row palette choice. The batch palette and reversed-order controls do not apply.';paletteBranch.textContent='Each named layer chooses its own exact palette, master mapping or True Color above.';const advancedLayer=quickLayerPlan.advanced,advancedActive=advancedLayer?.active(),layerReason=(advancedActive&&!advancedLayer.ready()?'Review all layers, including selected indexed previews.':quickLayerPlan.problem())||(!coordinatesValid()?'Enter whole-number group, index, and axis values.':writerStale?'Review the changed writer before writing.':writerMode!=='ikemaker'?'Per-layer Quick Write uses IKEMaker. Choose IKEMaker in Output.':'');buildNow.disabled=pending||terminal||Boolean(layerReason);buildNow.title=layerReason||'Write the exact per-layer slot and palette plan.';review.textContent=layerReason||'Write '+quickLayerPlan.plan().filter(row=>typeof row.slot==='number').length+' artwork layer assignment(s). Review the palette and sprite destinations above.';stage.disabled=advanced.disabled=!advancedActive||Boolean(layerReason)||pending||terminal;paletteWorkshop.disabled=true;palette.disabled=true;reversed.disabled=true;detect.disabled=true;guidedPsdGroups.disabled=true;guidedCosmeticGroup.disabled=true;masterReview.hidden=true;}directAir.disabled=pending||terminal||quickLayerPlan?.advanced?.active();if(quickLayerPlan?.advanced?.active())directAir.checked=false;guidedGifAir.disabled=pending||terminal||directAir.checked;if(quickIndexUi){const active=choice==='quick-index'&&!quickLayerPlan?.active();quickIndexUi.update({active,master:choice.startsWith('master:')&&!quickLayerPlan?.active(),sourceRows:sources,reviewDestinations:true,destinationKey:JSON.stringify([quickIndexContext(),writerMode,writerStale])});if(active){reversed.checked=false;reversed.disabled=true;formatNote.textContent='Quick Index shares one palette across the admitted conversion images.';if(!quickIndexUi.ready('stage'))stage.disabled=advanced.disabled=true;if(!quickIndexUi.ready('buildNow'))buildNow.disabled=true;}}if(conversionUi){conversionUi.update({active:quickLayerPlan?.active()?(!quickLayerPlan.advanced?.active()&&writerMode==='ikemaker'):(choice==='image'||choice.startsWith('master:')),reviewDestinations:!quickLayerPlan?.active(),fixedDestination:quickLayerPlan?.active()?'write':undefined,required:Boolean(quickIndexUi?.masterIntent().masterTransparency),bindingKey:JSON.stringify([quickIndexContext(),writerMode,writerStale,quickLayerPlan?.active()?quickLayerPlan.plan():null])});if(!conversionUi.ready('stage'))stage.disabled=advanced.disabled=true;if(!conversionUi.ready('buildNow'))buildNow.disabled=true;}}intakeWriter.value=writerMode;intakeWriter.onchange=()=>{if(beginPending('Updating shared writer; keeping this batch…'))vscode.postMessage({type:'changeWriter',mode:intakeWriter.value})};intakeWriterRefresh.onclick=intakeWriter.onchange;function beginPending(message){if(pending||terminal)return false;pending=true;status.textContent=message;render();return true}choose.onclick=()=>{if(beginPending('Preparing selected images in temporary storage…'))vscode.postMessage({type:'chooseFiles'})};chooseSheet.onclick=()=>{if(beginPending('Preparing sprite sheet…'))vscode.postMessage({type:'chooseSheet'})};openSheetAdvanced.onclick=()=>{if(beginPending('Opening sheet thumbnails in Creator...'))vscode.postMessage({type:'openAdvancedSheet',sourceIds:sources.map(s=>s.id)})};clear.onclick=()=>{quickLayerPlan?.reset();sources=[];masterRequest++;masterState={enabled:false,needsReview:false};render()};for(const id of ['group','startIndex','offsetX','offsetY','palette','cropMode','share','detect','collisionPolicy','reversed','tilingMethod','optimize','guidedPsdGroups','guidedCosmeticGroup','guidedGifAir','guidedGifAction'])$(id).onchange=render;document.querySelectorAll('input[name=numbering],input[name=anchor]').forEach(x=>x.onchange=render);group.value=initial.group??group.value;startIndex.value=initial.startIndex??startIndex.value;reversed.checked=initial.reversed===true;
const prior=initial.restoredQuick;
if(prior){
 for(const id of ['group','startIndex','offsetX','offsetY','collisionPolicy','cropMode','tilingMethod'])if(prior[id]!==undefined)$(id).value=prior[id];
 palette.value=prior.quickIndex?'quick-index':'needs-palette';
 detect.checked=prior.detect===true;share.checked=prior.shareIdentical===true;reversed.checked=prior.reversed===true;optimize.checked=prior.png8Optimization==='zlib9-smaller-only';
 directAir.checked=prior.directAir===true;guidedPsdGroups.checked=prior.separatePsdGroups===true;guidedCosmeticGroup.value=prior.cosmeticGroup||'';
 guidedGifAir.checked=prior.gifAirAfterBuild===true&&!directAir.checked;
 if(prior.gifAirAction!==undefined){guidedGifAction.value=prior.gifAirAction;guidedGifAction.guidedOverride=true}
 for(const input of document.querySelectorAll('input[name=numbering],input[name=anchor]'))if(input.value===(input.name==='numbering'?prior.numberingMode:prior.anchor))input.checked=true;
 if(prior.quickIndex)quickIndexUi?.restoreWorkshop(prior.quickIndex,prior.previewIndexed,sources);
 status.textContent=prior.quickIndex?'Palette Workshop draft retained. Review the shared palette before importing.':'Returned from Palette Workshop with the selected sources and Quick Import choices.';
}directAir.onchange=()=>{if(directAir.checked)guidedGifAir.checked=false;render()};function stageQuick(type,armToken){if(!beginPending('Validating and staging…'))return;vscode.postMessage({...((type==='buildNow'||quickLayerPlan?.advanced?.active())&&quickLayerPlan?.active()?{layerPlan:quickLayerPlan.plan()}:{}),...guidedIntakeOptions('guided'),png8Optimization:optimize.checked?'zlib9-smaller-only':'none',tilingMethod:tilingMethod.value,storedPaletteId:globalThis.baseStoredPaletteId?.()||'',...(globalThis.baseAppliedIntent?.()||{}),type,...(armToken!==undefined?{armToken,scopedDestinationReview:globalThis.scopedDestinationReview?.()}:{}),...quickLayerPlan?.advanced?.intent(),...quickIndexUi?.intent(),...quickIndexUi?.masterIntent(),...conversionUi?.intent(),directAir:directAir.checked,sourceIds:sources.map(s=>s.id),group:Number(group.value),startIndex:Number(startIndex.value),numberingMode:document.querySelector('input[name=numbering]:checked').value,collisionPolicy:collisionPolicy.value,anchor:document.querySelector('input[name=anchor]:checked').value,offsetX:Number(offsetX.value),offsetY:Number(offsetY.value),cropMode:cropMode.value,palette:palette.value,shareIdentical:share.checked,reversed:quickLayerPlan?.active()?false:reversed.checked,detect:detect.checked})};stage.onclick=()=>stageQuick('stage');buildNow.onclick=()=>stageQuick('buildNow');paletteWorkshop.onclick=()=>{if(beginPending('Opening Palette Workshop…'))vscode.postMessage({...quickIndexContext(),...conversionUi?.intent(),type:'openPaletteWorkshop',directAir:directAir.checked,tilingMethod:tilingMethod.value})};advanced.onclick=()=>{if(!beginPending('Transferring this reviewed batch to Advanced…'))return;vscode.postMessage({...guidedIntakeOptions('guided'),png8Optimization:optimize.checked?'zlib9-smaller-only':'none',type:'openAdvanced',...(quickLayerPlan?.advanced?.active()?{layerPlan:quickLayerPlan.plan(),...quickLayerPlan.advanced.intent()}:{}),...quickIndexUi?.intent(),...quickIndexUi?.masterIntent(),...conversionUi?.intent(),directAir:directAir.checked,sourceIds:sources.map(s=>s.id),group:Number(group.value),startIndex:Number(startIndex.value),numberingMode:document.querySelector('input[name=numbering]:checked').value,collisionPolicy:collisionPolicy.value,anchor:document.querySelector('input[name=anchor]:checked').value,offsetX:Number(offsetX.value),offsetY:Number(offsetY.value),cropMode:cropMode.value,palette:palette.value,shareIdentical:share.checked,reversed:reversed.checked,detect:detect.checked,tilingMethod:tilingMethod.value})};reviewAir.onclick=()=>{if(pending)return;pending=true;status.textContent='Reviewing optional AIR; SFF already written…';render();vscode.postMessage({type:'reviewAir'})};cancel.onclick=()=>{if(!pending)vscode.postMessage({type:'cancel'})};function preflightMaster(interactive=false){if(quickLayerPlan?.active())return;masterRequest++;if(!palette.value.startsWith('master:')||!sources.length){masterState={enabled:false,needsReview:false};render();return}masterState={enabled:false,needsReview:false};if(interactive)pending=true;const requestId=++masterRequest;render();vscode.postMessage({...quickIndexContext(),...conversionUi?.intent(),type:interactive?'reviewMaster':'preflightMaster',requestId})}palette.onchange=()=>preflightMaster();masterReview.onclick=()=>preflightMaster(true);addEventListener('message',event=>{const m=event.data||{};if(conversionUi?.receive(m)||quickIndexUi?.receive(m)||quickLayerPlan?.advanced?.receive(m))return;if(m.type==='armScopedV20'){stageQuick('armScopedV20',m.token);return}if(m.type==='writeAvailability'){pending=false;initial.writeAvailability=m.writeAvailability;render();return}if(m.type==='written'){pending=false;terminal=true;written=true;airAvailable=m.gifAirAvailable===true;status.textContent=m.built.message+(m.built.warning?' '+m.built.warning:'')+(m.gifAirReason?' Optional AIR unavailable: '+m.gifAirReason:'');render()}if(m.type==='masterState'&&m.requestId===masterRequest){pending=false;masterState=m;render()}if(m.type==='airResult'){pending=false;status.textContent=m.applied?'SFF and separately reviewed AIR are updated.':'SFF is updated; optional AIR was not changed.';render()}if(m.type==='files'){pending=false;if(Array.isArray(m.sources)){sources=m.sources;masterRequest++;masterState={enabled:false,needsReview:false};}status.textContent=m.cancelled?'Image selection was cancelled. Nothing changed.':'Prepared in temporary storage; source files unchanged.';render();if(Array.isArray(m.sources)&&palette.value.startsWith('master:'))preflightMaster()}if(m.type==='sffWriterPreferenceState'&&m.mode!==writerMode){writerStale=true;intakeWriter.value=m.mode;render()}if(m.type==='writer'){pending=false;writerStale=false;writerMode=m.mode;writerLabel.textContent=m.label;intakeWriter.value=m.mode;status.textContent='Writer updated; selected images and review choices retained.';render()}if(m.type==='result'){pending=false;terminal=m.terminal===true;if(m.writeAvailability)initial.writeAvailability=m.writeAvailability;status.className=m.ok?'ok':'error';status.setAttribute('role',m.ok?'status':'alert');status.textContent=(m.message||'')+(terminal&&!m.ok?' Close this window and reopen Add Sprites to try again.':'');render()}});globalThis.ikemenIsBusy=()=>pending;globalThis.ikemenCanKeepDraft=()=>false;render();if(initial.focusImagePicker)choose.focus();${launchControlsClientScript()}${require('./viewer_close').clientScript()}</script><script>${require('./sff_base_palette_controls').clientScript()}${devTools.panel()?devTools.panel().clientScript():''}</script><script>${require('./sff_destination_controls').clientScript()}</script></body></html>`;
}

function compactPanelHtml(model) {
  const dialog = require('./sff_add_sprites_dialog');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
  :root{color-scheme:light dark}body{margin:0;background:var(--vscode-editor-background);color:var(--vscode-foreground);font:13px var(--vscode-font-family)}
  .muted{color:var(--vscode-descriptionForeground)}.error{color:var(--vscode-errorForeground)}
  button,input,select,textarea{font:inherit}
  button{color:var(--vscode-button-foreground);background:var(--vscode-button-background);border:1px solid var(--vscode-button-border,var(--vscode-panel-border));padding:3px 7px}
  button:enabled:hover{background:var(--vscode-button-hoverBackground,var(--vscode-button-background))}
  button:disabled,button[aria-disabled=true]{opacity:.62}
  input:not([type=checkbox]):not([type=radio]),select,textarea{color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border,var(--vscode-panel-border));padding:2px 4px}
  :focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:2px}
  ${dialog.styles()}</style></head><body>${dialog.html({standalone:true, newOnly:model.noActive})}<script>
  const vscode=acquireVsCodeApi();
  ${dialog.clientScript()}
  const fullQuickAdd=document.getElementById('sffAddFull');
  let intakeStarted=false;
  const fullRestriction=()=>intakeStarted ? 'Close and reopen Add Sprites to choose Full Quick Add before intake.' :
    sffAddPicked.length ? 'Remove the picked output files before opening Full Quick Add.' : '';
  function updateFullQuickAdd() {
    const reason=fullRestriction();
    fullQuickAdd.setAttribute('aria-disabled',String(Boolean(reason)));
    fullQuickAdd.setAttribute('aria-description',reason || 'Available before choosing images or output files.');
  }
  addEventListener('message',event=>{
    const message=event.data||{};
    if(message.type==='sffAddSpritesFiles' && message.sources?.length) intakeStarted=true;
    if(['sffAddSpritesFiles','sffAddSpritesDestination','sffAddSpritesDestinationPartial'].includes(message.type)) updateFullQuickAdd();
    if(message.type==='sffAddSpritesStandaloneStatus') sffAdd('sffAddStatus').textContent=message.message;
  });
  fullQuickAdd.onclick=()=>{
    const reason=fullRestriction();
    if (reason) { sffAdd('sffAddStatus').textContent=reason; return; }
    vscode.postMessage({type:'sffAddSpritesOpenFull'});
  };
  globalThis.ikemenIsBusy=()=>sffAddSubmitting||sffAddAirPending||sffAddWriterPending;
  ${require('./viewer_close').clientScript()}
  sffAddOpen(${json({ ...model, dropMessages:undefined, standalonePanel:true })});
  for (const data of ${json(model.dropMessages || [])}) dispatchEvent(new MessageEvent('message',{data}));
  </script></body></html>`;
}

const compactReplies = {
  writer:'Writer', destinationPicked:'Destination', destinationPartial:'DestinationPartial', destinationWritten:'Written',
  axisSuggestion:'AxisSuggestion', writeReview:'WriteReview', masterState:'Master', baseState:'BaseState', result:'Result'
};
function compactPanelReply(response, terminal) {
  if (response.type === 'files') return response.sources
    ? { type:'sffAddSpritesFiles', sources:response.sources }
    : { type:'sffAddSpritesStandaloneStatus', message:'Image selection was cancelled. Nothing changed.' };
  if (response.type === 'written') return {
    type:'sffAddSpritesWritten', gifAirAvailable:response.gifAirAvailable,
    message:response.built.message+(response.built.warning?' '+response.built.warning:'')+
      (response.gifAirReason?' Optional AIR unavailable: '+response.gifAirReason:'')+' Source files unchanged. Close to refresh the SFF Viewer.'
  };
  if (response.type === 'airResult') return {
    type:'sffAddSpritesAirResult', message:response.applied?'SFF and separately reviewed AIR are updated.':'SFF is updated. Optional AIR was not changed.'
  };
  if (response.type === 'airPending') return;
  const mapped = compactReplies[response.type];
  return mapped ? { ...response, type:'sffAddSprites'+mapped, terminal:response.terminal ?? terminal } : response;
}

const existingActions = new Set([
  'batchPreview','chooseFiles','chooseSheet','changeWriter','reviewAir','preflightMaster','reviewMaster','conversionReview','conversionFrame',
  'conversionPage','conversionAnimation','quickIndexReview','quickIndexFrame','quickIndexThumbnails','quickIndexSequence',
  'quickIndexWorkshop','quickIndexClearWorkshop','baseRecommendation','chooseNewSff','chooseExistingSff','destinationPlan',
  'destinationWrite','layeredIntakeReview','layeredIntakeFrame','cancel','stage','buildNow','openAdvanced','openAdvancedSheet',
  'paletteWorkshop','armScopedV20'
]);
const compactActions = new Set([...existingActions, 'invalidateWriteReview','axisSuggestion','removeDestination','useActiveDestination','reviewWrite','reviewAirMapping','reviewAlternate','writeAlternate']);

// A Browser drop may start Quick Add, or fill one that is still empty. It never replaces work in progress.
function assertDropAllowed(filename, ownerDefs = []) {
  const existing = sessions.get(keyOf(filename)), name = path.basename(filename);
  if (!existing) return null;
  const owners = list => JSON.stringify([...new Set((list || []).map(keyOf))].sort());
  if (owners(existing.intakeOwnerDefs) !== owners(ownerDefs))
    throw new Error(`Quick Add is already open for ${name} with a different character. Close it, then drop the files again. Nothing was added.`);
  if (!existing.canTakeDrop?.())
    throw new Error(`Quick Add for ${name} already has work in progress. It was kept and nothing was added. Finish or close it, then drop the files again.`);
  return existing;
}
const dropMessages = (sources, drop) => [
  { type:'sffAddSpritesFiles', sources },
  { type:'sffAddSpritesStandaloneStatus', message:(drop.privateCopy ? 'Using a private copy of the dropped images. Later edits to the originals are not noticed.' : 'Dropped images are ready to review.')+' The SFF is unchanged.' }
];

async function openAddSprites(uri, options = {}) {
  let filename = uri?.fsPath && /\.sff$/i.test(uri.fsPath) ? path.resolve(uri.fsPath) : '';
  let newOnly = options.newOnly === true;
  if (!filename && !newOnly && typeof vscode.window.showQuickPick === 'function') {
    const mode = await vscode.window.showQuickPick([{ label: 'Add to an existing SFF…', description: 'Choose the SFF that receives the sprites. Create New SFF is still available beside it.', mode: 'existing' }, { label: 'Create new SFF files only', description: 'No SFF is open. Write the images to one or more new archives; nothing existing is changed.', mode: 'new' }], { title: 'Quick Add sprites', placeHolder: 'Where should the sprites go?' });
    if (!mode) return null;
    newOnly = mode.mode === 'new';
  }
  if (!filename && !newOnly) {
    const picked = await vscode.window.showOpenDialog({ title: 'Choose the SFF that will receive sprites', canSelectFiles: true, canSelectFolders: false, canSelectMany: false, filters: { SFF: ['sff'] } });
    if (!picked?.[0]) return null; filename = path.resolve(picked[0].fsPath);
  }
  const retained = options.needsPaletteReturn;
  const key = newOnly ? 'new-only:' + (++newOnlyCounter) : keyOf(filename), existing = newOnly ? null : sessions.get(key);
  if (options.airDestination && !options.airDestination.current()) throw new Error('The originating AIR or assigned SFF changed before Quick Add opened.');
  const drop = options.drop;
  if (drop && existing) {
    await assertDropAllowed(filename, options.ownerDefs).takeDrop(drop);
    existing.reveal(undefined, false);
    return existing;
  }
  if (existing) {
    if (options.airDestination && (existing.intakeOwnerDefs?.length !== 1 ||
        keyOf(existing.intakeOwnerDefs[0]) !== keyOf(options.airDestination.ownerDef))) {
      throw new Error('Quick Add is already open for this archive with a different or unverified owner. Finish or close that draft first.');
    }
    if (retained && existing.needsPaletteHandoffHash !== retained.handoffHash) throw new Error('Another Quick Import batch is open for this SFF. Close it before restoring the Palette Workshop batch.');
    require('./first_attack_sprite_intake').bind(existing,filename,options.firstAttackAdmission);existing.reveal(undefined, false); return existing;
  }
  // Dropped images always use the compact page, because only it requires a reviewed write plan.
  let compact = Boolean(drop) || options.newOnly !== true && !retained && !options.firstAttackAdmission && !options.airDestination && !Array.isArray(options.sourcePaths) &&
    options.group === undefined && options.startIndex === undefined && !options.detect && !options.reversed && !options.anchor && !devTools.panel();
  const sessionOptions = { ...options, standalone:true, ...(newOnly ? { noActive:true } : {}),
    ...(retained ? { ownerDefs:retained.returnContext?.quickIntake?.ownerDefs } : {}), sheetPanel:()=>panel };
  let session = createEmbeddedSession(filename, vscode, { ...sessionOptions, requireWriteReview:compact });
  if (options.airDestination && !options.airDestination.current()) {
    session.dispose();
    throw new Error('The assigned SFF changed while opening Quick Add.');
  }
  const assertDropTarget = value => {
    if (session.targetHash.toLowerCase() !== String(value.fingerprint).toLowerCase()) throw new Error('The SFF changed since these files were dropped. Refresh the Browser and drop them again. Nothing was added.');
  };
  if (drop) try { assertDropTarget(drop); } catch (error) { session.dispose(); throw error; }
  const panel = trackViewerPanel(vscode.window.createWebviewPanel('ikemenSffAddSprites', 'Add Sprites · '+session.model.targetName, preferredViewerColumn(vscode.ViewColumn.Active), { enableScripts: true, retainContextWhenHidden: true }));
  panel.intakeOwnerDefs = (retained ? retained.returnContext?.quickIntake?.ownerDefs : options.ownerDefs) || [];
  let opened = false;
  panel.canTakeDrop = () => opened && compact && session.canSwitchBeforeIntake();
  panel.takeDrop = async value => {
    assertDropTarget(value);
    const sources = await session.seedSources(value.paths);
    for (const message of dropMessages(sources, value)) await panel.webview.postMessage(message);
  };
  sessions.set(key, panel); if (!newOnly) require('./first_attack_sprite_intake').bind(panel,filename,options.firstAttackAdmission);const writerAttachment = writerPreference.attach(panel);
  if (!compact) addSpritesPanels.add(panel);
  if (typeof panel.onDidChangeViewState === 'function') panel.onDidChangeViewState(() => { if (armRequest && armRequest.panel === panel && panel.active !== true) armRequest = null; });
  panel.onDidDispose(() => { session.dispose(); writerAttachment.dispose(); if (sessions.get(key) === panel) sessions.delete(key); addSpritesPanels.delete(panel); if (armRequest && armRequest.panel === panel) armRequest = null; });
  try {
    const restored = retained ? session.restoreRetained(retained) : null;
    const sources = restored?.sources || (Array.isArray(options.sourcePaths) ? await session.seedSources(options.sourcePaths) : []);
    const dropped = drop ? dropMessages(await session.seedSources(drop.paths), drop) : [];
    panel.needsPaletteHandoffHash = restored ? retained.handoffHash : null;
    const initial = { ...session.model, dropMessages:dropped, sources, restoredQuick:restored?.choices,
      group:finiteIntakeValue(options.group) ?? session.model.defaults.group, startIndex:finiteIntakeValue(options.startIndex) ?? session.model.defaults.startIndex,
      detect:options.detect === true, reversed:options.reversed === true, anchor:options.anchor || session.model.defaults.anchor };
    panel.webview.html = require('./webview_policy').protect(compact ? compactPanelHtml(initial) : html(initial), panel.webview.cspSource);
    opened = true;
  } catch (error) { panel.dispose(); throw error; }
  require('./viewer_close').support(panel, { readOnly: true });
  panel.webview.onDidReceiveMessage(message => Promise.resolve().then(async () => {
    if (message.type === 'sffAddSpritesOpenFull' && compact) {
      if (!session.canSwitchBeforeIntake()) {
        await panel.webview.postMessage({ type:'sffAddSpritesStandaloneStatus', message:'Full Quick Add can open before intake and output selection. Keep this batch, remove its output choices, or close and reopen Add Sprites.' });
        return;
      }
      const full = createEmbeddedSession(filename,vscode,{ ...sessionOptions, requireWriteReview:false });
      const document = require('./webview_policy').protect(html({
        ...full.model, group:full.model.defaults.group, startIndex:full.model.defaults.startIndex, anchor:full.model.defaults.anchor,
        focusImagePicker:true
      }),panel.webview.cspSource);
      session.dispose();
      session=full;compact=false;addSpritesPanels.add(panel);
      panel.webview.html=document;
      return;
    }
    if (message.type === 'appliedOpacityEdited') { await session.handle({ action: 'appliedOpacityEdited' }); return; }
    if (await writerPreference.handle(message, vscode)) return;
    if (!compact && message.type === 'devOpenBase' && devTools.panel()) { await vscode.commands.executeCommand('sff.openAddSprites', vscode.Uri.file(devTools.panel().basePath(String(message.base)))); return; }
    if (!compact && message.type === 'armScopedV20Request' && devTools.panel()) { await vscode.commands.executeCommand('ikemen.sff.scopedV20DevHost'); return; }
    if (!newOnly && await handleLaunchMessage(message, filename, 'sff', panel)) return;
    if (message.type === 'armScopedV20') {
      // One-shot nonce gate: only the bound active panel's reply carrying the issued token, exactly once.
      if (!armRequest || armRequest.panel !== panel || armRequest.token !== message.armToken || armRequest.consumed) return;
      armRequest.consumed = true;
    }
    if (compact && message.type !== 'sffAddSpritesDialog') return;
    const action = compact ? message.action : message.type === 'openPaletteWorkshop' ? 'paletteWorkshop' : message.type;
    if (!(compact ? compactActions : existingActions).has(action)) return;
    if (compact && ['armScopedV20','destinationPlan','destinationWrite'].includes(action)) return;
    const response = await session.handle({ ...message, action, ...(action === 'paletteWorkshop' ? {palette:'needs-palette'} : {}) });
    if (!response || response.type === 'busy') return;
    if(response.type==='written')await require('./first_attack_sprite_intake').completed(panel,filename,response.built);
    if (response.bakeRequest) {
      panel.dispose();
      try { await require('./sff_viewer').openSilhouetteBakeReview(vscode.Uri.file(filename), response.bakeRequest); }
      catch (error) { await vscode.window.showWarningMessage('The SFF was saved. Silhouette review could not open. '+error.message); }
      return;
    }
    if (response.type === 'close') {
      const written=session.written;
      panel.dispose();
      const pendingViewerEdits=written&&require('./sff_viewer').sffArchivePendingEdits(filename);
      if(pendingViewerEdits)await vscode.window.showWarningMessage('Quick Add saved the archive. The SFF Viewer is busy or has unsaved edits. Copy any edits before reopening the archive to refresh it.');
      else if(written)await vscode.commands.executeCommand('sff.openViewer',vscode.Uri.file(filename),undefined,undefined,{refresh:true});
    } else if (compact) {
      const reply=compactPanelReply(response,session.consumed);
      if (reply) await panel.webview.postMessage(reply);
    } else if (response.type === 'files') await panel.webview.postMessage({ type:'files', sources:response.sources, cancelled:response.sources === null });
    else await panel.webview.postMessage({ ...response, terminal:response.terminal ?? session.consumed });
  }).catch(error => {
    if (compact) {
      const action=message.action;
      const reply=['reviewWrite','reviewAirMapping','reviewAlternate'].includes(action) ? { type:'sffAddSpritesWriteReview', request:message.writeReviewRequest, error:error.message } :
        ['preflightMaster','reviewMaster'].includes(action) ? { type:'sffAddSpritesMaster', requestId:message.requestId, enabled:false, needsReview:true, reason:error.message } :
        action==='reviewAir' ? { type:'sffAddSpritesAirResult', message:error.message } :
        { type:'sffAddSpritesResult', ok:false, terminal:session.consumed, message:error.message };
      return panel.webview.postMessage(reply);
    }
    const pickerReply = { chooseExistingSff: 'existingSffPath', chooseNewSff: 'newSffPath' }[message.type];
    if (pickerReply) {
      return panel.webview.postMessage({ type: pickerReply, destinationId: String(message.destinationId), error: error.message });
    }
    return panel.webview.postMessage(['preflightMaster','reviewMaster'].includes(message.type)?{type:'masterState',requestId:message.requestId,enabled:false,needsReview:true,reason:error.message}:message.type==='reviewAir'?{type:'airResult',applied:false,message:error.message}:{ type:'result', ok:false, terminal:session.consumed, message:error.message });
  }));
  return panel;
}

const devTools = require('./sff_dev_tools_gate');
function requireDevBridge() {
  const bridge = devTools.bridge();
  if (!bridge) throw new Error('The scoped SFF 2.0 development arm is not available in this build.');
  return bridge;
}
function register(context) {
  // The dev panel and Arm bridge are omitted from the release package; the gate loads them only in a Development host.
  devTools.setExtensionMode(context.extensionMode);
  const bridge = devTools.bridge();
  if (bridge) bridge.setHostIdentity({ extensionMode: context.extensionMode, extensionPath: context.extensionPath });
  const developmentMode = vscode.ExtensionMode ? vscode.ExtensionMode.Development : devTools.DEVELOPMENT_MODE;
  if (bridge && context.extensionMode === developmentMode) {
    context.subscriptions.push(vscode.commands.registerCommand('ikemen.sff.scopedV20DevHost', () => {
      // Development-only arm command (no caller arguments). Binds a one-shot nonce to the single active Add Sprites
      // panel, then asks that panel for its current review; the host re-validates against the immutable policy and arms.
      bridge.selectForSession(true);
      const panel = currentActiveAddSpritesPanel();
      if (!panel) { vscode.window.showWarningMessage('Open exactly one active Add Sprites panel on the approved disposable SFF 2.0 target first.'); return; }
      armRequest = { token: crypto.randomBytes(16).toString('hex'), panel, consumed: false };
      panel.webview.postMessage({ type: 'armScopedV20', token: armRequest.token });
    }));
  }
  context.subscriptions.push(vscode.commands.registerCommand('sff.openAddSprites', openAddSprites));
}
module.exports = { COMMAND, html, assertDropAllowed, openAddSprites, register, boundedPngSource, createStageAuthority, consumeStageAuthority, selectedSpriteDefaults, createEmbeddedSession, addSpritesControlAvailability, targetGroupOccupancy, chooseGuidedBatch };
