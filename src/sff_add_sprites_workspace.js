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
const sessions = new Map();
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
  const guidedReason = String(state.guidedProblem || '');
  const coordinateReason = state.coordinatesValid === false ? 'Enter whole-number group, index, and axis values within the displayed limits.' : '';
  const writerReason = state.paletteChoice === 'true-color' && state.writerMode === 'both' ? 'Both writers comparison cannot yet validate True Color safely. Select IKEMaker or SprMake2 in Output above.' : state.writerStale ? 'The shared writer changed elsewhere. Review shared writer or choose Output above; selected images and review choices are retained.' : '';
  const trueColorReason = state.trueColor && state.paletteChoice !== 'true-color' && state.paletteChoice !== 'needs-palette' && state.paletteChoice !== 'quick-index' && !String(state.paletteChoice).startsWith('master:') && !state.exactImageEligible
    ? (state.targetVersion === '2.1' ? 'Choose True Color or Needs Palette for the selected true-color PNGs.' : `SFF ${state.targetVersion || ''} requires true-color PNGs to use Needs Palette.`)
    : state.paletteChoice === 'true-color' && state.targetVersion !== '2.1' ? `SFF ${state.targetVersion || ''} cannot store true-color sprites. Choose Needs Palette.` : '';
  const stageReason = common || sourceReason || coordinateReason || guidedReason || trueColorReason || (state.paletteChoice === 'needs-palette' ? 'Continue to Palette Workshop or Advanced SFF Creator to resolve Needs Palette.' : '') || writerReason;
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

async function chooseGuidedBatch(api, sourcePaths = null, sheet = false, reviewCuts) {
  let picked;
  if (sourcePaths) {
    picked = sourcePaths.map(fsPath => ({ fsPath }));
  } else {
    picked = await api.window.showOpenDialog({
      title: sheet ? 'Choose a sprite sheet' : 'Choose PNG, GIF or PSD sprite sources',
      canSelectFiles: true, canSelectFolders: false, canSelectMany: !sheet,
      filters: sheet ? { 'Sprite sheets': ['png', 'psd', 'pcx'] } : { 'Sprite sources': ['png', 'gif', 'psd'] }
    });
  }
  if (!picked) return null;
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
        totalBytes += admitted.bytes; totalPixels += admitted.pixels;
        if (totalBytes > MAX_TOTAL_BYTES) throw new Error('The extracted PNG batch exceeds the 256 MiB guided intake limit.');
        records.set(id, { path: row.filename, hash: admitted.hash, bytes: admitted.bytes, width: source.width, height: source.height, bitDepth: source.bitDepth, colorType: source.colorType, originalProof: batch.assertSourceOriginal || row.assertOriginal, provenance: {...row.provenance,sequenceOrdinal} });
        sources.push({ ...(sources.length < 32 ? require('./sff_intake_preview').previewData(admitted.buffer) : {}), id, name: row.label + (row.layerRole ? ` · ${row.layerRole}` : ''), width: source.width, height: source.height, kind: 'png', indexed: source.colorType === 3 && source.bitDepth === 8, role: row.role, sourceKey: `${row.provenance.sourceFile}:${row.provenance.sourceByteHash}`, sourceFrameCount: row.provenance.sourceFrameCount, sourceOrdinal: row.provenance.sourceOrdinal, layerRole: row.layerRole || null, suggestedSlot: row.suggestedSlot, sequenceOrdinal, sheetIdentity: row.provenance?.sheet?.identity || null, imagePalette: require('./sff_exact_image_palette').imagePaletteAvailability(admitted.buffer), layerMetadata: row.layerMetadata || null, delayMs: row.delayMs ?? null, timingAvailable: row.timingAvailable ?? null });
      }
    }
    if (['layers', 'raw-layers'].includes(psdChoice?.mode)) {
      const separate = sources.filter(item => item.role === 'separate-layer'), supported = item => { const layer = item.layerMetadata; return layer.metadataKnown?.visibility && layer.metadataKnown?.opacity && layer.metadataKnown?.blend && layer.visible !== false && layer.opacity === 1 && (!layer.compose || ['normal', 'over'].includes(layer.compose)); };
      const selected = await api.window.showQuickPick(separate.map(item => ({ label: item.name, description: `${item.width}×${item.height} canvas; page ${item.layerMetadata.index}; offset ${item.layerMetadata.x},${item.layerMetadata.y}; ${item.layerMetadata.metadataKnown?.visibility ? (item.layerMetadata.visible ? 'visible' : 'hidden') : 'visibility unknown'}; opacity ${item.layerMetadata.metadataKnown?.opacity ? item.layerMetadata.opacity : 'unknown'}; blend ${item.layerMetadata.compose || 'unknown'}`, picked: psdChoice.mode === 'raw-layers' || supported(item), item })), { title: `Review ${separate.length} separate pages across ${psdCount} PSDs`, canPickMany: true, placeHolder: 'Keep the body/cosmetic pages you intend; unselected and absent pages are not invented.' });
      if (!selected?.length) { for (const batch of batches) batch.dispose(); return null; }
      if (psdChoice.mode !== 'raw-layers' && selected.some(choice => !supported(choice.item))) throw new Error('A selected PSD layer has unknown or unsupported visibility, opacity or blend settings that isolated import cannot reproduce. Deselect it or choose flattened composites.');
      const keep = new Set(selected.map(choice => choice.item.id));
      for (let at = sources.length - 1; at >= 0; at--) if (sources[at].role === 'separate-layer' && !keep.has(sources[at].id)) { records.delete(sources[at].id); sources.splice(at, 1); }
    }
    return { records, sources, batches, dispose() { for (const batch of batches) batch.dispose(); } };
  } catch (error) { for (const batch of batches) batch.dispose(); throw error; }
}

function createEmbeddedSession(filename, api = vscode, options = {}) {
  const absolute = path.resolve(filename), target = creator.targetFromFile(absolute), sourceMap = new Map();
  let capturedWriter = writerPreference.snapshot();
  const targetSeal = { path: absolute, hash: target.fingerprint.toUpperCase(), bytes: fs.statSync(absolute).size, version: target.sffVersion, palettes: target.palettes.map(item => `${item.id}:${item.colorHash}`).join('|') };
  let stageAuthority = createStageAuthority(); let ownedSelection = null, disposed = false, operationPending = false, completedQuick = null, reviewedMaster = null;
  const cutLifetime = new AbortController();
  const reviewCuts = options.reviewCuts || ((api, model) => require('./sff_quick_sheet_review').reviewQuickSheetCuts(api, model, options.sheetPanel?.(), cutLifetime.signal));
  const masterKey=(message, transparency)=>JSON.stringify([message.palette,message.sourceIds,transparency,message.masterNearest===true]);
  const defaults = selectedSpriteDefaults(absolute, options.selectedPhysicalIndex);
  const writeAvailability=Object.fromEntries(writerPreference.MODES.map(mode=>[mode,require('./sff_quick_write_availability').quickWriteAvailability(target,mode)]));
  const previewArchive = require('./sff_reader').readSff(absolute);
  const airTargets = () => require('./sff_assigned_air').airSources(absolute, {api,ownerDefs:options.ownerDefs}).files;
  const model = Object.freeze({ targetName: target.name, targetPath:absolute, targetVersion: target.sffVersion, quickIndex: true, directAir: true, airTargets: (api.workspace?.textDocuments || options.ownerDefs ? airTargets() : []).map(file => ({ filename:file.filename,label:file.label||path.basename(file.filename) })), writeAvailability, palettes: target.palettes.map(item => ({ id: item.id, colors: require('./sff_reader').paletteRgba(previewArchive, item.physicalIndex) })), writerMode: capturedWriter.mode, writerLabel: capturedWriter.label, defaults, occupiedIndexesByGroup: targetGroupOccupancy(target) });
  const chooseFiles = async (paths = null, sheet = false) => {
    const batch = await chooseGuidedBatch(api, paths, sheet, reviewCuts); if (!batch) return null;
    if (disposed) { batch.dispose(); throw new Error('The Add Sprites owner closed during selection. Nothing was staged.'); }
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
      records.set(id, { ...row, path: row.filename, hash: fresh.hash, bytes: fresh.bytes, originalProof, provenance });
      sources.push({
        ...(sources.length < 32 ? require('./sff_intake_preview').previewData(fresh.buffer) : {}),
        id, name, width: row.width, height: row.height, kind: 'png', indexed: row.colorType === 3 && row.bitDepth === 8,
        role: provenance.role, layerRole: provenance.layerRole, suggestedSlot: provenance.suggestedSlot,
        sequenceOrdinal: provenance.sequenceOrdinal, sheetIdentity: provenance.sheet?.identity || null,
        sourceKey: `${provenance.sourceFile}:${provenance.sourceByteHash}`, sourceFrameCount: provenance.sourceFrameCount,
        sourceOrdinal: provenance.sourceOrdinal, layerMetadata: provenance.layerMetadata, delayMs: provenance.delayMs,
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
    const freshTarget = creator.targetFromFile(absolute);
    if (byteHash(absolute) !== targetSeal.hash || freshTarget.sffVersion !== targetSeal.version || freshTarget.palettes.map(item => `${item.id}:${item.colorHash}`).join('|') !== targetSeal.palettes) throw new Error('The target SFF changed after Add Sprites opened. Close and reopen the popup to review the current archive.');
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
    return { paths, admittedBuffers, sourceProvenance: evidence.map(item => item.provenance || null), palette, paletteMode, paletteId: paletteMode === 'target' ? palette.slice(7) : '' };
  };
  const masterOptions = (message, admission) => ({ ...transparencyOptions(message, admission), ...(message.masterNearest === true ? { nearest: true } : {}) });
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
  const handle = async message => {
    if (disposed) throw new Error('The Add Sprites owner closed. Reopen it.');
    if (['conversionReview','conversionFrame','conversionPage','conversionAnimation'].includes(message.action)) {
      if (operationPending || stageAuthority.consumed) throw Error('Wait for the current import or review to finish.');
      operationPending=true;
      try { return await conversionReview.handle(message); } finally { operationPending=false; }
    }
    if (['quickIndexReview','quickIndexFrame','quickIndexThumbnails','quickIndexSequence'].includes(message.action)) return quickIndex.handle(message);
    if (['layeredIntakeReview','layeredIntakeFrame'].includes(message.action)) return handleLayerReview(message);
    if(['preflightMaster','reviewMaster'].includes(message.action)){
      if(operationPending||stageAuthority.consumed)throw Error('Wait for the current review before checking the master palette.');
      const admission=admit(message),master=require('./sff_master_intake'),archive=require('./sff_reader').readSff(absolute),palette=archive.palettes.filter(item=>`${item.group},${item.number}`===admission.palette.slice(7));
      if(!admission.palette.startsWith('master:')||palette.length!==1)throw Error('Choose one exact master palette.');
      const options=masterOptions(message,admission),key=masterKey(message,options.transparency);
      const plan=master.analyzeExactMaster(admission.admittedBuffers,require('./sff_reader').paletteRgba(archive,palette[0].index),options);
      if(plan.unmatched.length)return{type:'masterState',requestId:message.requestId,enabled:false,needsReview:false,unmatched:plan.unmatched.length,reason:`${plan.unmatched.length} used color(s) are not in this master. Choose Use nearest colors or Palette Workshop; nothing was changed.`};
      if(message.action==='reviewMaster'){
        operationPending=true;try{const mapped=await master.prepareMasterAdmission(api,absolute,admission,()=>admit(message),options);if(mapped){reviewedMaster?.admission.dispose();reviewedMaster={key,admission:mapped};}}finally{operationPending=false;}
      }
      const needsReview=plan.ambiguities.length>0&&reviewedMaster?.key!==key;
      return{type:'masterState',requestId:message.requestId,enabled:!needsReview,needsReview,reason:needsReview?'Used colors match multiple master indexes. Review master indexes before Write SFF.':options.nearest?`${plan.rows.filter(row=>row.nearest).length} color(s) will be replaced by the nearest master color.`:'Exact master mapping checked; no color approximation.'};
    }
    if(message.action==='changeWriter'){
      if(operationPending||stageAuthority.consumed)throw new Error('Wait for the current Add Sprites review or build to finish before changing its writer.');
      if(!writerPreference.MODES.includes(message.mode))throw new Error('Choose IKEMaker, SprMake2 or Both.');
      const recheck=()=>{if(disposed)throw new Error('The Add Sprites owner closed.');const current=creator.targetFromFile(absolute);if(byteHash(absolute)!==targetSeal.hash||current.sffVersion!==targetSeal.version||current.palettes.map(item=>`${item.id}:${item.colorHash}`).join('|')!==targetSeal.palettes)throw new Error('The target SFF changed. Reopen Add Sprites before reviewing a different writer.');for(const source of sourceMap.values()){source.originalProof?.();if(byteHash(source.path)!==source.hash.toUpperCase())throw new Error('A selected source changed. Choose the source again before changing its writer.');}};
      operationPending=true;
      try{recheck();await writerPreference.handle({type:'sffWriterPreferenceChange',mode:message.mode},api);const chosen=await writerPreference.settledSnapshot();recheck();if(chosen.mode!==message.mode)throw new Error('The shared writer changed again. Review its current choice.');capturedWriter=chosen;return{type:'writer',...chosen};}finally{operationPending=false;}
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
    if (message.action === 'chooseFiles' || message.action === 'chooseSheet') {if(operationPending || stageAuthority.consumed)throw new Error('Wait for the current Add Sprites review.');operationPending=true;try{return { type: 'files', sources: await chooseFiles(null, message.action === 'chooseSheet') }}finally{operationPending=false;}}
    if(message.action==='reviewAir'){if(!completedQuick)throw Error('Write and verify the SFF before reviewing optional AIR.');if(operationPending)return{type:'airPending'};operationPending=true;try{const result=await require('./sff_guided_gif_air').dispatchGuidedGifAirHandoff(api,completedQuick.staged,{enabled:true,verifiedBuild:completedQuick.built,...(()=>{const assigned=require('./sff_assigned_air').airSources(absolute,{api});return assigned.assigned&&assigned.files.length===1?{assignedAirPath:assigned.files[0].filename}:{}})()});return{type:'airResult',...result};}finally{operationPending=false;}}
    if (message.action === 'cancel') {if(operationPending)return{type:'busy',message:'The current write or review is still running. Close is disabled until its outcome is known.'};if (!stageAuthority.consumed) stageAuthority.consume(); ownedSelection?.dispose();reviewedMaster?.admission.dispose();reviewedMaster=null; ownedSelection = null; return { type: 'close' }; }
    if (message.action === 'quickIndexClearWorkshop') { workshopReview = undefined; quickIndex.reset(); return { type: 'result', ok:true, message:'Preset palette order restored. Review the shared palette again.' }; }
    if (!['stage', 'buildNow', 'openAdvanced', 'paletteWorkshop','quickIndexWorkshop'].includes(message.action)) throw new Error('Unknown Add Sprites action. Reopen the popup.');
    if (operationPending) throw new Error('Wait for the current Add Sprites review to finish.');
    if (stageAuthority.consumed) return consumeStageAuthority(stageAuthority, async () => {});
    operationPending = true; let mapped = null, compactLayerDirectory;
    try {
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
        if(reviewedMaster?.key===key){mapped=reviewedMaster.admission;reviewedMaster=null;}
        else mapped = await require('./sff_master_intake').prepareMasterAdmission(api, absolute, original, () => { if (disposed) throw new Error('The Add Sprites owner closed during palette review.'); admit(message); }, {...options,interactive:message.action!=='buildNow'});
        if (!mapped) return { type:'result', ok:false, terminal:false, message:'Master index selection was cancelled. The selected batch is unchanged.' };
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
      return await consumeStageAuthority(stageAuthority, async () => {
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
      const result = await creator.stageCompactIntake(absolute, admitted.paths, { ...message, [COMPACT_LAYER_PREPARATION]:compactLayerConversion?.palettes, quickWrite:message.action==='buildNow', admittedBuffers: admitted.admittedBuffers, sourceProvenance: admitted.sourceProvenance, quickIndexFinalRows: admitted.quickIndexFinalRows, paletteChoice: admitted.palette, paletteMode: admitted.paletteMode, paletteId: admitted.paletteId, preferredWriter: capturedWriter.mode });
      if (message.action === 'buildNow') {
        if (layered) require('./sff_quick_layer_admission').assertBakeBases(previewArchive,result.plan.ready,admitted.bakeSlot);
        const directAirPlans = [];
        if (advancedLayered && admitted.airRows.length) {
          for (const layer of admitted.airRows) {
            const layerReady = result.plan.ready.filter(row => row.source.provenance.quickLayer.layerKey === layer.key);
            const byAdmittedId = new Map(layerReady.map(row => [row.source.provenance.quickLayer.sourceId, row.sourceId]));
            directAirPlans.push(planLayerAir(layer, layerReady, admitted.airSnapshots.get(layer.key), byAdmittedId));
          }
        } else if (message.directAir === true) {
          const plan = await require('./sff_intake_air_review').reviewIntakeAir(api, {sffPath:absolute,ready:result.plan.ready,ownerDefs:options.ownerDefs});
          if (!plan) throw Error('AIR review cancelled. Neither SFF nor AIR was written; the selected batch is retained.');
          directAirPlans.push(plan);
        }
        const companionArtifacts = directAirPlans.length ? evidence => require('./sff_intake_air_artifacts').intakeAirArtifacts(directAirPlans,evidence,evidence.bytes,{api}) : undefined;
        const receipt = await creator.buildCompactIntakeNow(result.draft, {api,writerMode:capturedWriter.mode,companionArtifacts,assertCurrent:()=>{if(disposed)throw Error('The Quick Add owner closed before the write could commit.');options.assertCurrent?.();}});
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
      });
    } catch(error){let unchanged=false;try{unchanged=byteHash(absolute)===targetSeal.hash}catch(_){}if((message.action==='buildNow'||message.action==='paletteWorkshop'||message.palette==='quick-index')&&unchanged&&!disposed&&error.quickWrite?.targetWritten!==true){stageAuthority=createStageAuthority();return{type:'result',ok:false,terminal:false,message:error.message};}throw error;}finally { try { mapped?.dispose(); if (compactLayerDirectory) fs.rmSync(compactLayerDirectory,{recursive:true,force:true}); } finally { operationPending = false; } }
  };
  return Object.freeze({ model, handle, seedSources: chooseFiles, restoreRetained, dispose() { disposed = true; cutLifetime.abort(); quickIndex.reset(); conversionReview.reset(); layeredReview = undefined; ownedSelection?.dispose();reviewedMaster?.admission.dispose();reviewedMaster=null; ownedSelection = null; }, get consumed() { return stageAuthority.consumed; },get written(){return completedQuick?.built||null} });
}

function html(model) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
${require('./sff_quick_sheet_review').styles()}${require('./sff_quick_index_controls').styles()}${require('./sff_conversion_preview_controls').styles()}${require('./sff_layer_intake_controls').styles()}
:root{color-scheme:light dark}*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0;background:var(--vscode-editor-background);color:var(--vscode-foreground);font:13px var(--vscode-font-family)}button,input,select{font:inherit;min-height:28px}.head{position:sticky;top:0;z-index:2;padding:8px 10px;background:var(--vscode-editor-background);border-bottom:1px solid var(--vscode-panel-border)}main{max-width:720px;margin:auto;padding:10px}.step{border:1px solid var(--vscode-panel-border);margin:8px 0;background:var(--vscode-sideBar-background)}.step>h2{font-size:13px;margin:0;padding:8px;border-bottom:1px solid var(--vscode-panel-border)}.body{padding:9px}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.field{display:grid;gap:3px}.row{display:flex;flex-wrap:wrap;gap:7px;align-items:center}.anchor{display:grid;grid-template-columns:repeat(3,34px);gap:3px}.anchor label{display:grid;place-items:center;width:34px;height:34px;border:1px solid var(--vscode-panel-border)}.anchor input{margin:0}.muted{color:var(--vscode-descriptionForeground)}.error{color:var(--vscode-errorForeground)}.ok{color:var(--vscode-testing-iconPassed)}#files{max-height:150px;overflow:auto;padding-left:22px}.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground);border:0;padding:5px 12px}.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}@media(max-width:520px){.grid{grid-template-columns:1fr}main{padding:6px}.actions button{flex:1 1 auto}}
</style></head><body>${launchControlsHtml('sff', { includeLayout: false })}<div class="head"><b>Add Sprites</b> <span class="muted">Short guided SFF intake</span></div><main>
<p><b>Target:</b> ${model.targetName} · SFF ${model.targetVersion}<br><span id="writerLabel" hidden>${model.writerLabel}</span></p>
<section class="step"><h2>1 · Images</h2><div class="body"><div class="row"><button id="choose">Choose PNG / GIF / PSD…</button><button id="chooseSheet" title="Slice a PNG, PSD or PCX sheet into sprites">Sprite Sheet…</button><button id="openSheetAdvanced" title="Review sheet thumbnails in Advanced SFF Creator">Sheet thumbnails in Creator...</button><button id="clear">Clear</button><label>Output <select id="intakeWriter" aria-label="Add Sprites output writer"><option value="ikemaker">IKEMaker</option><option value="sprmake2">SprMake2</option><option value="both">Both</option></select></label><button id="intakeWriterRefresh" hidden>Review shared writer</button></div><ul id="files" aria-label="Selected sprite images"><li class="muted">No images chosen.</li></ul><p id="formatNote" class="muted" role="status" aria-live="polite">Standard intake accepts PNG sprites. GIF timing and PSD layers will appear here only after their guided follow-ups are complete.</p></div></section>
<section class="step"><h2>2 · Group and index</h2><div class="body grid"><label class="field">Group<input id="group" type="number" min="0" max="65535" value="0"></label><label class="field">First index<input id="startIndex" type="number" min="0" max="65535" value="0"></label><label><input id="detect" type="checkbox" ${model.detect ? 'checked' : ''}> Detect group/index from filenames when available</label><fieldset><legend>Numbering</legend><label><input type="radio" name="numbering" value="consecutive" checked> 1, 2, 3…</label><br><label><input type="radio" name="numbering" value="stepped"> 10, 20, 30…</label></fieldset><label class="field">If group/index already exists<select id="collisionPolicy"><option value="stop">Stop and show the conflict</option><option value="next-free">Use the next free index</option><option value="skip">Skip that image</option><option value="replace-staged">Replace only an explicitly staged entry</option></select></label></div></section>
<section class="step"><h2>3 · Axis</h2><div class="body grid"><fieldset><legend>Anchor</legend><div class="anchor">${['top-left','top-center','top-right','center-left','center','center-right','bottom-left','bottom-center','bottom-right'].map(value => `<label title="${value}"><input aria-label="${value.replace('-', ' ')} anchor" type="radio" name="anchor" value="${value}" ${value === (model.anchor || 'bottom-center') ? 'checked' : ''}></label>`).join('')}</div></fieldset><div><label class="field">X offset<input id="offsetX" type="number" min="-32768" max="32767" value="0"></label><label class="field">Y offset<input id="offsetY" type="number" min="-32768" max="32767" value="0"></label></div></div></section>
${require('./sff_guided_controls').html('guided')}${require('./sff_layer_intake_controls').html('quick')}<section class="step"><h2>4 · Palette and storage</h2><div class="body grid"><label class="field">Palette<select id="palette"><option value="image">Use image palette</option>${model.quickIndex ? '<option value="quick-index">Quick Index (shared palette)</option>' : ''}${model.palettes.map(item => `<option value="target:${item.id}">Use matching embedded ${item.id} (exact indexes)</option><option value="master:${item.id}">Map exact source colors to master ${item.id}…</option>`).join('')}${model.targetVersion === '2.1' ? '<option value="true-color">True Color</option>' : ''}<option value="needs-palette">Needs Palette</option></select></label><label class="field">Crop<select id="cropMode"><option value="none">Do not crop</option><option value="before-axis">Crop before axis</option><option value="after-axis">Crop after axis</option></select></label><label><input id="reversed" type="checkbox"> Reversed (Photoshop order)</label><label><input id="share" type="checkbox"> Share exact identical sprite data</label></div><div id="needsPaletteOptions" class="grid" role="group" aria-label="Needs Palette tiling options" hidden><label class="field">Too many colors<select id="tilingMethod"><option value="single-palette">Reduce deliberately to one 256-color palette</option><option value="automatic-tiles">Tile automatically to preserve colors</option><option value="reviewed-tiles">Choose and review tile boundaries</option></select></label><p class="muted">Tiling separates the image into palette-safe sprite pieces. Automatic tiling favors the fewest pieces; reviewed tiling lets you control boundaries and alignment.</p></div><label><input id="optimize" type="checkbox"> Try smaller-only lossless PNG8 compression (IKEMaker / Both)</label><button id="masterReview" hidden>Review master indexes…</button><div id="paletteBranch" class="muted" role="status" aria-live="polite"></div></section>
${require('./sff_quick_index_controls').html('quick')}${require('./sff_conversion_preview_controls').html('quick')}<section class="step"><h2>5 · Review</h2><div class="body"><p id="review" class="muted" role="status" aria-live="polite">Choose images to review the batch.</p><div class="actions"><button id="buildNow" class="primary" disabled>Write SFF</button><button id="stage" disabled>Stage Add Sprites</button><button id="paletteWorkshop" disabled>Create palette in Palette Workshop…</button><details id="moreSffTools" ${require('./interface_mode').current()==='workspace'?'open':''}><summary>More SFF tools</summary><button id="advanced" disabled>Full SFF Creator…</button></details><label ${model.directAir===true?'':'hidden'}><input id="directAir" type="checkbox"> Also add sprites to AIR&hellip;</label><button id="reviewAir" hidden>Create/Review AIR from GIF…</button><button id="cancel">Cancel</button></div><p id="status" role="status" aria-live="polite"></p></div></section>
</main><script>const vscode=acquireVsCodeApi(),initial=${json(model)},controlAvailability=(${addSpritesControlAvailability.toString()});${require('./sff_guided_controls').clientScript()}${require('./sff_layer_intake_controls').clientScript()}${require('./sff_quick_sheet_review').clientScript()}${require('./sff_intake_preview').clientScript()}${require('./sff_quick_index_controls').clientScript()}${require('./sff_conversion_preview_controls').clientScript()}let quickLayerPlan=null;let masterRequest=0,masterState={enabled:false,needsReview:false},written=false,airAvailable=false,sources=initial.sources||[],writerMode=initial.writerMode,writerStale=false,terminal=false,pending=false;const $=id=>document.getElementById(id),status=$('status'),escape=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));function setControlState(control,state){if(!control)return;control.disabled=Boolean(state.disabled);control.title=state.reason||'';if(state.reason)control.setAttribute('aria-description',state.reason);else control.removeAttribute('aria-description')}function coordinatesValid(){return[group.value,startIndex.value,offsetX.value,offsetY.value].every((value,index)=>{if(String(value).trim()==='')return false;const number=Number(value),limits=index<2?[0,65535]:[-32768,32767];return Number.isSafeInteger(number)&&number>=limits[0]&&number<=limits[1]})}const quickIndexUi=installQuickIndexControls('quick',{send:message=>vscode.postMessage({...quickIndexContext(),...message,type:message.action}),changed:render,masterChanged:preflightMaster,workshop:action=>{if(beginPending('Updating shared palette review…'))vscode.postMessage({...quickIndexContext(),...quickIndexUi.intent(),type:action})}});const conversionUi=installConversionPreview('quick',{send:message=>vscode.postMessage({...quickIndexContext(),...(quickLayerPlan?.active()?{layerPlan:quickLayerPlan.plan(),reversed:false}:{}),...message,type:message.action}),changed:render});function quickIndexContext(){return{...guidedIntakeOptions('guided'),...quickIndexUi?.masterIntent(),directAir:directAir.checked,tilingMethod:tilingMethod.value,sourceIds:sources.map(s=>s.id),group:Number(group.value),startIndex:Number(startIndex.value),numberingMode:document.querySelector('input[name=numbering]:checked').value,collisionPolicy:collisionPolicy.value,anchor:document.querySelector('input[name=anchor]:checked').value,offsetX:Number(offsetX.value),offsetY:Number(offsetY.value),cropMode:cropMode.value,palette:palette.value,shareIdentical:share.checked,reversed:palette.value==='quick-index'?false:reversed.checked,detect:detect.checked,png8Optimization:optimize.checked?'zlib9-smaller-only':'none'}}function render(){quickLayerPlan=installLayerIntakePlan('quick',sources,initial.palettes,render,{targetVersion:initial.targetVersion,layered:{settings:quickIndexContext(),writerMode,airTargets:initial.airTargets,send:message=>vscode.postMessage({...quickIndexContext(),layerPlan:quickLayerPlan.plan(),...message,type:message.action})}});installIntakePreview('quick',sources,document.querySelector('input[name=anchor]:checked').value,offsetX.value,offsetY.value,palette.value,initial.palettes,cropMode.value,Boolean(quickIndexUi?.masterIntent(palette.value.startsWith('master:')).masterTransparency));guidedIntakeRefresh('guided',sources,group.value);files.innerHTML=sources.length?sources.map(s=>'<li>'+escape(s.name)+' · '+s.width+'×'+s.height+' · '+(s.indexed?'indexed PNG8':escape(s.kind))+(s.sheetIdentity?' · reviewed '+s.sheetIdentity.group+','+s.sheetIdentity.index:'')+'</li>').join(''):'<li class="muted">No images chosen.</li>';const nonPng=sources.some(s=>s.kind!=='png'),trueColor=sources.some(s=>s.kind==='png'&&!s.indexed),choice=palette.value,is21=initial.targetVersion==='2.1';needsPaletteOptions.hidden=choice!=='needs-palette';formatNote.textContent=choice.startsWith('master:')?'Exact master mapping selected; missing colors and used-index ambiguity are checked before Write SFF.':choice==='image'&&sources.length&&sources.every(item=>(item.imagePalette?item.imagePalette.available:item.indexed))?'Use image palette preserves exact visible RGBA and alpha; new indexed artwork reserves transparent index 0 (up to 255 visible colors).':nonPng?'This format is not available in Standard intake yet.':trueColor?(is21?'Choose True Color to retain the source pixels, or Needs Palette to prepare indexed artwork.':'This SFF version requires true-color artwork to go through Needs Palette.'):'Indexed PNG8 sources are ready for exact review.';const availability=controlAvailability({sourceCount:sources.length,nonPng,trueColor,exactImageEligible:choice==='image'&&sources.every(item=>(item.imagePalette?item.imagePalette.available:item.indexed))&&!(writerMode!=='ikemaker'&&sources.some(item=>item.imagePalette?.partialAlpha)),paletteChoice:choice,targetVersion:initial.targetVersion,coordinatesValid:coordinatesValid(),guidedProblem:guidedIntakeProblem('guided',sources,group.value),writerMode,writerStale,pending,terminal}),blocker=availability.stage.reason;review.textContent=blocker||sources.length+' image(s) will be staged at group '+group.value+', index '+startIndex.value+' using '+writerLabel.textContent+'.';if(sources.some(s=>s.sheetIdentity))review.textContent+=' Sheet group/index assignments are exact. Batch numbering and collision alternatives do not change them; an occupied ID stops the write.';if(guidedRuntimeGroupWarning(group.value))review.textContent+=' '+guidedRuntimeGroupWarning(group.value);for(const [id,state] of Object.entries({choose:availability.choose,chooseSheet:availability.choose,openSheetAdvanced:availability.choose,clear:availability.clear,stage:availability.stage,buildNow:availability.stage,advanced:availability.advanced,paletteWorkshop:availability.paletteWorkshop,cancel:availability.cancel}))setControlState($(id),state);for(const control of document.querySelectorAll('input,select'))setControlState(control,availability.reviewFields);intakeWriterRefresh.hidden=!writerStale;const output=initial.writeAvailability?.[writerMode],batchReason=choice==='image'&&sources.some(item=>item.imagePalette?.available===false)?sources.find(item=>item.imagePalette?.available===false).imagePalette.reason:choice==='true-color'&&output?.trueColor===false?'This writer cannot preserve this True Color batch. Choose IKEMaker or exact indexed image palette.':sources.some(item=>item.imagePalette?.partialAlpha)&&output?.partialAlpha===false?'This writer cannot preserve partial alpha. Choose IKEMaker; alpha was not discarded.':choice.startsWith('master:')&&!masterState.enabled?(masterState.reason||'Checking exact master mapping before Write SFF…'):'',writeReason=batchReason||(output?.enabled===false?output.reason:optimize.checked&&writerMode==='sprmake2'?'PNG8 optimization applies to IKEMaker or Both. Choose that writer or disable the option.':'');if(writeReason){buildNow.disabled=true;buildNow.title=writeReason;review.textContent+=' '+writeReason;}else if(output?.label)review.textContent+=' '+output.label;masterReview.hidden=!choice.startsWith('master:')||!masterState.needsReview;masterReview.disabled=pending||terminal;reviewAir.hidden=!written||!airAvailable;reviewAir.disabled=!written||!airAvailable||pending;paletteBranch.textContent=choice==='needs-palette'?'Next: continue to Palette Workshop with '+tilingMethod.options[tilingMethod.selectedIndex].text+'.':choice==='true-color'?'SFF 2.1 true-color intent will be retained. Writer readiness is reviewed separately; this choice will not be converted to Needs Palette.':'';if(quickLayerPlan?.active()){formatNote.textContent='Named layer mode uses each row palette choice. The batch palette and reversed-order controls do not apply.';paletteBranch.textContent='Each named layer chooses its own exact palette, master mapping or True Color above.';const advancedLayer=quickLayerPlan.advanced,advancedActive=advancedLayer?.active(),layerReason=(advancedActive&&!advancedLayer.ready()?'Review all layers, including selected indexed previews.':quickLayerPlan.problem())||(!coordinatesValid()?'Enter whole-number group, index, and axis values.':writerStale?'Review the changed writer before writing.':writerMode!=='ikemaker'?'Per-layer Quick Write uses IKEMaker. Choose IKEMaker in Output.':'');buildNow.disabled=pending||terminal||Boolean(layerReason);buildNow.title=layerReason||'Write the exact per-layer slot and palette plan.';review.textContent=layerReason||'Write '+quickLayerPlan.plan().filter(row=>typeof row.slot==='number').length+' artwork layer assignment(s). Review the palette and sprite destinations above.';stage.disabled=advanced.disabled=!advancedActive||Boolean(layerReason)||pending||terminal;paletteWorkshop.disabled=true;palette.disabled=true;reversed.disabled=true;detect.disabled=true;guidedPsdGroups.disabled=true;guidedCosmeticGroup.disabled=true;masterReview.hidden=true;}directAir.disabled=pending||terminal||quickLayerPlan?.advanced?.active();if(quickLayerPlan?.advanced?.active())directAir.checked=false;guidedGifAir.disabled=pending||terminal||directAir.checked;if(quickIndexUi){const active=choice==='quick-index'&&!quickLayerPlan?.active();quickIndexUi.update({active,master:choice.startsWith('master:')&&!quickLayerPlan?.active(),sourceRows:sources,reviewDestinations:true,destinationKey:JSON.stringify([quickIndexContext(),writerMode,writerStale])});if(active){reversed.checked=false;reversed.disabled=true;formatNote.textContent='Quick Index shares one palette across the admitted conversion images.';if(!quickIndexUi.ready('stage'))stage.disabled=advanced.disabled=true;if(!quickIndexUi.ready('buildNow'))buildNow.disabled=true;}}if(conversionUi){conversionUi.update({active:quickLayerPlan?.active()?(!quickLayerPlan.advanced?.active()&&writerMode==='ikemaker'):(choice==='image'||choice.startsWith('master:')),reviewDestinations:!quickLayerPlan?.active(),fixedDestination:quickLayerPlan?.active()?'write':undefined,required:Boolean(quickIndexUi?.masterIntent().masterTransparency),bindingKey:JSON.stringify([quickIndexContext(),writerMode,writerStale,quickLayerPlan?.active()?quickLayerPlan.plan():null])});if(!conversionUi.ready('stage'))stage.disabled=advanced.disabled=true;if(!conversionUi.ready('buildNow'))buildNow.disabled=true;}}intakeWriter.value=writerMode;intakeWriter.onchange=()=>{if(beginPending('Updating shared writer; keeping this batch…'))vscode.postMessage({type:'changeWriter',mode:intakeWriter.value})};intakeWriterRefresh.onclick=intakeWriter.onchange;function beginPending(message){if(pending||terminal)return false;pending=true;status.textContent=message;render();return true}choose.onclick=()=>{if(beginPending('Preparing selected images in temporary storage…'))vscode.postMessage({type:'chooseFiles'})};chooseSheet.onclick=()=>{if(beginPending('Preparing sprite sheet…'))vscode.postMessage({type:'chooseSheet'})};openSheetAdvanced.onclick=()=>{if(beginPending('Opening sheet thumbnails in Creator...'))vscode.postMessage({type:'openAdvancedSheet',sourceIds:sources.map(s=>s.id)})};clear.onclick=()=>{quickLayerPlan?.reset();sources=[];masterRequest++;masterState={enabled:false,needsReview:false};render()};for(const id of ['group','startIndex','offsetX','offsetY','palette','cropMode','share','detect','collisionPolicy','reversed','tilingMethod','optimize','guidedPsdGroups','guidedCosmeticGroup','guidedGifAir','guidedGifAction'])$(id).onchange=render;document.querySelectorAll('input[name=numbering],input[name=anchor]').forEach(x=>x.onchange=render);group.value=initial.group??group.value;startIndex.value=initial.startIndex??startIndex.value;reversed.checked=initial.reversed===true;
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
}directAir.onchange=()=>{if(directAir.checked)guidedGifAir.checked=false;render()};function stageQuick(type){if(!beginPending('Validating and staging…'))return;vscode.postMessage({...((type==='buildNow'||quickLayerPlan?.advanced?.active())&&quickLayerPlan?.active()?{layerPlan:quickLayerPlan.plan()}:{}),...guidedIntakeOptions('guided'),png8Optimization:optimize.checked?'zlib9-smaller-only':'none',tilingMethod:tilingMethod.value,type,...quickLayerPlan?.advanced?.intent(),...quickIndexUi?.intent(),...quickIndexUi?.masterIntent(),...conversionUi?.intent(),directAir:directAir.checked,sourceIds:sources.map(s=>s.id),group:Number(group.value),startIndex:Number(startIndex.value),numberingMode:document.querySelector('input[name=numbering]:checked').value,collisionPolicy:collisionPolicy.value,anchor:document.querySelector('input[name=anchor]:checked').value,offsetX:Number(offsetX.value),offsetY:Number(offsetY.value),cropMode:cropMode.value,palette:palette.value,shareIdentical:share.checked,reversed:quickLayerPlan?.active()?false:reversed.checked,detect:detect.checked})};stage.onclick=()=>stageQuick('stage');buildNow.onclick=()=>stageQuick('buildNow');paletteWorkshop.onclick=()=>{if(beginPending('Opening Palette Workshop…'))vscode.postMessage({...quickIndexContext(),...conversionUi?.intent(),type:'openPaletteWorkshop',directAir:directAir.checked,tilingMethod:tilingMethod.value})};advanced.onclick=()=>{if(!beginPending('Transferring this reviewed batch to Advanced…'))return;vscode.postMessage({...guidedIntakeOptions('guided'),png8Optimization:optimize.checked?'zlib9-smaller-only':'none',type:'openAdvanced',...(quickLayerPlan?.advanced?.active()?{layerPlan:quickLayerPlan.plan(),...quickLayerPlan.advanced.intent()}:{}),...quickIndexUi?.intent(),...quickIndexUi?.masterIntent(),...conversionUi?.intent(),directAir:directAir.checked,sourceIds:sources.map(s=>s.id),group:Number(group.value),startIndex:Number(startIndex.value),numberingMode:document.querySelector('input[name=numbering]:checked').value,collisionPolicy:collisionPolicy.value,anchor:document.querySelector('input[name=anchor]:checked').value,offsetX:Number(offsetX.value),offsetY:Number(offsetY.value),cropMode:cropMode.value,palette:palette.value,shareIdentical:share.checked,reversed:reversed.checked,detect:detect.checked,tilingMethod:tilingMethod.value})};reviewAir.onclick=()=>{if(pending)return;pending=true;status.textContent='Reviewing optional AIR; SFF already written…';render();vscode.postMessage({type:'reviewAir'})};cancel.onclick=()=>{if(!pending)vscode.postMessage({type:'cancel'})};function preflightMaster(interactive=false){if(quickLayerPlan?.active())return;masterRequest++;if(!palette.value.startsWith('master:')||!sources.length){masterState={enabled:false,needsReview:false};render();return}masterState={enabled:false,needsReview:false};if(interactive)pending=true;const requestId=++masterRequest;render();vscode.postMessage({...quickIndexContext(),...conversionUi?.intent(),type:interactive?'reviewMaster':'preflightMaster',requestId})}palette.onchange=()=>preflightMaster();masterReview.onclick=()=>preflightMaster(true);addEventListener('message',event=>{const m=event.data||{};if(conversionUi?.receive(m)||quickIndexUi?.receive(m)||quickLayerPlan?.advanced?.receive(m))return;if(m.type==='written'){pending=false;terminal=true;written=true;airAvailable=m.gifAirAvailable===true;status.textContent=m.built.message+(m.built.warning?' '+m.built.warning:'')+(m.gifAirReason?' Optional AIR unavailable: '+m.gifAirReason:'');render()}if(m.type==='masterState'&&m.requestId===masterRequest){pending=false;masterState=m;render()}if(m.type==='airResult'){pending=false;status.textContent=m.applied?'SFF and separately reviewed AIR are updated.':'SFF is updated; optional AIR was not changed.';render()}if(m.type==='files'){pending=false;if(Array.isArray(m.sources)){sources=m.sources;masterRequest++;masterState={enabled:false,needsReview:false};}status.textContent=m.cancelled?'Image selection was cancelled. Nothing changed.':'Prepared in temporary storage; source files unchanged.';render();if(Array.isArray(m.sources)&&palette.value.startsWith('master:'))preflightMaster()}if(m.type==='sffWriterPreferenceState'&&m.mode!==writerMode){writerStale=true;intakeWriter.value=m.mode;render()}if(m.type==='writer'){pending=false;writerStale=false;writerMode=m.mode;writerLabel.textContent=m.label;intakeWriter.value=m.mode;status.textContent='Writer updated; selected images and review choices retained.';render()}if(m.type==='result'){pending=false;terminal=m.terminal===true;status.className=m.ok?'ok':'error';status.setAttribute('role',m.ok?'status':'alert');status.textContent=(m.message||'')+(terminal&&!m.ok?' Close this window and reopen Add Sprites to try again.':'');render()}});globalThis.ikemenModeVisibilityChanged=next=>{const more=$('moreSffTools');if(more)more.open=next.mode==='workspace';};globalThis.ikemenIsBusy=()=>pending;globalThis.ikemenCanKeepDraft=()=>false;render();${launchControlsClientScript()}${require('./viewer_close').clientScript()}</script></body></html>`;
}

async function openAddSprites(uri, options = {}) {
  let filename = uri?.fsPath && /\.sff$/i.test(uri.fsPath) ? path.resolve(uri.fsPath) : '';
  if (!filename) {
    const picked = await vscode.window.showOpenDialog({ title: 'Choose the SFF that will receive sprites', canSelectFiles: true, canSelectFolders: false, canSelectMany: false, filters: { SFF: ['sff'] } });
    if (!picked?.[0]) return null; filename = path.resolve(picked[0].fsPath);
  }
  const retained = options.needsPaletteReturn;
  const key = keyOf(filename), existing = sessions.get(key);
  if (existing) {
    if (retained && existing.needsPaletteHandoffHash !== retained.handoffHash) throw new Error('Another Quick Import batch is open for this SFF. Close it before restoring the Palette Workshop batch.');
    require('./first_attack_sprite_intake').bind(existing,filename,options.firstAttackAdmission);existing.reveal(undefined, false); return existing;
  }
  const session = createEmbeddedSession(filename, vscode, { ...options, ...(retained ? { ownerDefs: retained.returnContext?.quickIntake?.ownerDefs } : {}), sheetPanel: () => panel });
  const panel = trackViewerPanel(vscode.window.createWebviewPanel('ikemenSffAddSprites', 'Add Sprites · '+session.model.targetName, preferredViewerColumn(vscode.ViewColumn.Active), { enableScripts: true, retainContextWhenHidden: true }));
  sessions.set(key, panel); require('./first_attack_sprite_intake').bind(panel,filename,options.firstAttackAdmission);const writerAttachment = writerPreference.attach(panel);
  panel.onDidDispose(() => { session.dispose(); writerAttachment.dispose(); if (sessions.get(key) === panel) sessions.delete(key); });
  try {
    const restored = retained ? session.restoreRetained(retained) : null;
    const sources = restored?.sources || (Array.isArray(options.sourcePaths) ? await session.seedSources(options.sourcePaths) : []);
    panel.needsPaletteHandoffHash = restored ? retained.handoffHash : null;
    panel.webview.html = require('./webview_policy').protect(html({ ...session.model, sources, restoredQuick: restored?.choices, group: finiteIntakeValue(options.group) ?? session.model.defaults.group, startIndex: finiteIntakeValue(options.startIndex) ?? session.model.defaults.startIndex, detect: options.detect === true, reversed: options.reversed === true, anchor: options.anchor || session.model.defaults.anchor }), panel.webview.cspSource);
  } catch (error) { panel.dispose(); throw error; }
  require('./viewer_close').support(panel, { readOnly: true });
  panel.webview.onDidReceiveMessage(message => Promise.resolve().then(async () => {
    if (await writerPreference.handle(message, vscode)) return;
    if (await handleLaunchMessage(message, filename, 'sff', panel)) return;
    const action = message.type === 'openPaletteWorkshop' ? 'paletteWorkshop' : message.type;
    if (!['chooseFiles', 'chooseSheet', 'changeWriter', 'reviewAir', 'preflightMaster', 'reviewMaster', 'conversionReview', 'conversionFrame', 'conversionPage', 'conversionAnimation', 'quickIndexReview', 'quickIndexFrame', 'quickIndexThumbnails','quickIndexSequence','quickIndexWorkshop','quickIndexClearWorkshop', 'layeredIntakeReview', 'layeredIntakeFrame', 'cancel', 'stage', 'buildNow', 'openAdvanced', 'openAdvancedSheet', 'paletteWorkshop'].includes(action)) return;
    const response = await session.handle({ ...message, action, ...(action === 'paletteWorkshop' ? {palette:'needs-palette'} : {}) });
    if(response.type==='written')await require('./first_attack_sprite_intake').completed(panel,filename,response.built);
    if (response.bakeRequest) {
      panel.dispose();
      try { await require('./sff_viewer').openSilhouetteBakeReview(vscode.Uri.file(filename), response.bakeRequest); }
      catch (error) { await vscode.window.showWarningMessage('The SFF was saved. Silhouette review could not open. '+error.message); }
      return;
    }
    if (response.type === 'files') await panel.webview.postMessage({ type:'files', sources:response.sources, cancelled:response.sources === null });
    else if (response.type === 'close') {const written=session.written;panel.dispose();if(written)await vscode.commands.executeCommand('sff.openViewer',vscode.Uri.file(filename),undefined,undefined,{refresh:true});}
    else await panel.webview.postMessage({ ...response, terminal:response.terminal ?? session.consumed });
  }).catch(error => panel.webview.postMessage(['preflightMaster','reviewMaster'].includes(message.type)?{type:'masterState',requestId:message.requestId,enabled:false,needsReview:true,reason:error.message}:message.type==='reviewAir'?{type:'airResult',applied:false,message:error.message}:{ type:'result', ok:false, terminal:session.consumed, message:error.message })));
  return panel;
}

function register(context) { context.subscriptions.push(vscode.commands.registerCommand('sff.openAddSprites', openAddSprites)); }
module.exports = { COMMAND, html, openAddSprites, register, boundedPngSource, createStageAuthority, consumeStageAuthority, selectedSpriteDefaults, createEmbeddedSession, addSpritesControlAvailability, targetGroupOccupancy, chooseGuidedBatch };
