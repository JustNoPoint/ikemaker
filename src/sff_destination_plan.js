'use strict';

// One intake, multiple destinations. Every admitted image is assigned to a destination (default: the active SFF);
// each destination becomes its own reviewed output. IDs, palettes and conflicts are checked against that
// destination, never against the active archive. Nothing here writes; writers are injected.
const path = require('path'), fs = require('fs'), crypto = require('crypto');

const ACTIVE = 'active';
const isTrueColorPng = source => { const colorType = Number(source?.colorType); return colorType === 2 || colorType === 6; };

function fileKey(file) {
  if (!file) return '';
  let resolved = path.resolve(file);
  try { resolved = fs.realpathSync.native(resolved); }
  catch {
    // A new archive has no realpath yet, but its parent may be an alias.
    try { resolved = path.join(fs.realpathSync.native(path.dirname(resolved)), path.basename(resolved)); }
    catch { /* the parent may not exist yet */ }
  }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function proposalHash(proposal) {
  const canonical = JSON.stringify(proposal, (_key, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

function normalizeDestinations(destinations, activePath) {
  const rows = [], seen = new Set(), files = new Map();
  for (const item of destinations || []) {
    const id = String(item.id || '');
    if (!id || seen.has(id)) throw Error('Every destination needs a unique id.');
    seen.add(id);
    if (item.kind === 'new') {
      const version = String(item.version || '');
      if (!['2.0', '2.1'].includes(version)) throw Error('Choose SFF 2.0 or 2.1 for each new SFF before the first write.');
      rows.push({ id, kind: 'new', version, path: item.path ? path.resolve(item.path) : '', label: item.label || (item.path ? path.basename(item.path) : 'New SFF'), configuration: item.configuration || {}, palette: item.palette || null });
    } else rows.push({ id, kind: 'existing', path: path.resolve(item.path), active: path.resolve(item.path) === path.resolve(activePath || ''), label: item.label || path.basename(item.path), expectedFingerprint: item.expectedFingerprint ? String(item.expectedFingerprint).toLowerCase() : '', configuration: item.configuration || {}, palette: item.palette || null });
  }
  for (const row of rows) {
    const key = fileKey(row.path); if (!key) continue;
    if (files.has(key)) throw Error(`${files.get(key).label} and ${row.label} resolve to the same file (${path.basename(row.path)}). Each output needs its own SFF; merge the destinations or choose another file.`);
    files.set(key, row);
  }
  return rows;
}

// Per-destination Base/Applied/Store choice. It is resolved only against this destination's own archive catalog, so the
// same group,index in two archives stays two different palettes. Returns { refusal } or the effective choice.
function resolvePaletteChoice(destination, images, activePalette, previewMode) {
  if (destination.active && destination.palette) return { refusal: 'The active SFF uses the Base Palette row above, not a per-destination choice.' };
  const choice = destination.active ? activePalette : destination.palette;
  if (!choice) return null;
  if (destination.kind !== 'existing') return { refusal: `${destination.label} is a new SFF with no palette catalog; it uses its own image palette.` };
  if (choice.invalid) return { refusal: `The palette text for ${destination.label} is too long or not text. Enter a palette as group,index, for example 1,2.` };
  const text = { base: String(choice.base || '').trim(), applied: String(choice.applied || '').trim(), store: choice.store === true };
  if (!text.base) return { refusal: `Choose a Base Palette for ${destination.label} before choosing an Applied Palette or Store.` };
  try {
    const palettePlan = require('./sff_base_palette_host').quickAddPalettePlan({ buffers: images.map(item => item.buffer || fs.readFileSync(item.path)), archive: require('./sff_reader').readSff(destination.path), typedBase: text.base, currentPalette: '', appliedText: text.applied, storeApplied: text.store, order: choice.order, previewMode });
    const found = palettePlan.recommendation;
    if (found.status === 'invalid-id') return { refusal: `${destination.label}: ${found.reason}` };
    if (found.status !== 'typed-fits') return { refusal: `Base Palette ${text.base} does not fit the images for ${destination.label}: ${found.reason || 'review needed'}` };
    if (!found.typed.sprites.every(row => row.fit === 'exact')) return { refusal: destination.active
      ? `Base Palette ${found.typed.id} needs index mapping. Review it as a master palette before writing.`
      : `Base Palette ${found.typed.id} needs index mapping for ${destination.label}; the mapping route is available only for the active SFF. Choose a Base Palette that matches exactly.` };
    const applied = palettePlan.applied;
    if (!applied?.ok) return { refusal: `${destination.label}: ${applied?.reason || 'Choose a Base Palette first.'}` };
    if (applied.invalid && (!destination.active || choice.perOutput || text.store)) return { refusal: `${destination.label}: ${applied.invalid}` };
    const stored = !applied.same && text.store === true;
    const storedId = stored ? applied.appliedId : '';
    if (destination.active && !choice.perOutput && choice.storedId !== storedId) return { refusal: 'The stored palette pointer does not match the active Applied Palette choice. Review the active palette again.' };
    return { baseId: palettePlan.baseId, appliedId: applied.appliedId, same: applied.same === true, stored, storedId,
      preview:palettePlan.preview, warnings:applied.warnings,
      text: `Base ${palettePlan.baseId} · Applied ${applied.same ? 'same as Base' : applied.appliedId} · ${stored ? `stored as default (${applied.appliedId})` : applied.same ? 'stores Base' : `preview only, stores Base ${palettePlan.baseId}`}` };
  } catch (error) { return { refusal: `${destination.label}: palette check unavailable (${error.message}).` }; }
}

function writeAvailability(destination, { creator, target, truecolor, writerMode = 'ikemaker', quickWriteAvailability }) {
  if (destination.kind === 'new') {
    if (destination.path && fs.existsSync(destination.path)) return { enabled: false, reason: `${path.basename(destination.path)} already exists. Create New SFF never replaces a file.` };
    const { newSffAvailability } = require('./sff_new_sff_write');
    return newSffAvailability(destination.version, truecolor ? { specification: { target: { sffVersion: destination.version }, sprites: [{ format: 'png32', colorDepth: 32 }], palettes: [] } } : undefined, { path: destination.path });
  }
  // A non-active existing SFF is written from this panel only through the same reviewed Quick Write route.
  // SFF 2.0 follows the active archive's rule: only the Windows x64 raw8 route with its own reviewed Write action; no route is substituted.
  if (!target) return { enabled: false, reason: `${destination.label} could not be read as an SFF, so it cannot be written.` };
  const availability = quickWriteAvailability(target, writerMode);
  return { enabled: availability.enabled === true, reason: availability.reason || '' };
}

// Builds one reviewed output per destination that has at least one assigned image.
function planOutputs({ creator, sources, destinations, assignments = {}, activePath, configuration = {}, activeConfiguration = {}, activePalette = null, palettePreview = false, runAxesByDestination, runBaseDestinations, writerMode = 'ikemaker', quickWriteAvailability = require('./sff_quick_write_availability').quickWriteAvailability }) {
  const list = normalizeDestinations(destinations, activePath);
  const byId = new Map(list.map(item => [item.id, item]));
  const defaultId = (list.find(item => item.active) || list[0])?.id;
  const groups = new Map(list.map(item => [item.id, []]));
  for (const source of sources) {
    const wanted = String(assignments[source.id] || defaultId);
    if (!byId.has(wanted)) throw Error(`Image ${source.name || source.id} is assigned to an unknown destination.`);
    groups.get(wanted).push(source);
  }
  const outputs = [];
  for (const destination of list) {
    const images = groups.get(destination.id);
    if (!images.length) continue;
    const target = destination.kind === 'existing' ? creator.targetFromFile(destination.path) : null;
    const version = destination.kind === 'new' ? destination.version : target.sffVersion;
    const creatorSources = images.map(item => item.creatorSource || creator.sourceFromFile(item.path, version === '2.0' ? { provenance: item.provenance } : {}, item.buffer));
    const trueColor = creatorSources.filter(isTrueColorPng), indexed = creatorSources.length - trueColor.length;
    const draft = creator.defaultDraft();
    draft.sources = creatorSources;
    Object.assign(draft.configuration, { paletteMode: 'image', ...configuration, ...(destination.active ? activeConfiguration : {}), ...destination.configuration, ...(destination.kind === 'new' ? { newArchiveVersion: version } : {}) });
    if (target) { draft.target = target; draft.existingIdentities = target.identities; }
    let refusal = '';
    const choice = resolvePaletteChoice(destination, images, activePalette, palettePreview ? 'thumbnail' : 'none');
    if (choice && !choice.refusal) {
      // Same fields the active route sets for 'target:<id>' plus an optional stored default.
      draft.configuration.paletteMode = 'target'; draft.addedSpritePaletteId = choice.baseId; draft.storedSpritePaletteId = choice.storedId;
    }
    if (choice?.refusal) refusal = choice.refusal;
    else if (target && destination.expectedFingerprint && destination.expectedFingerprint !== target.fingerprint) refusal = `${destination.label} changed after it was reviewed. Review it again before writing.`;
    else if (target?.sffVersionAmbiguous) refusal = target.sffVersionReason || 'The SFF version could not be classified. Quick Write will not guess.';
    else if (trueColor.length && indexed) refusal = `${destination.label} would mix ${trueColor.length} true-color and ${indexed} indexed image(s). Assign them to separate outputs.`;
    else if (trueColor.length && version !== '2.1') refusal = `SFF ${version} cannot store true-color sprites. Use reviewed indexing (Needs Palette or Quick Index) for ${trueColor.length} image(s); alpha is never dropped and the archive is never switched to 2.1 silently.`;
    const runAxes = runAxesByDestination?.get(destination.id);
    if (runAxes) images.forEach((image,index) => {
      const axes = runAxes.get(image.id);
      if (!axes) return;
      const id = creatorSources[index].id;
      draft.configuration.overrides[id] = { ...draft.configuration.overrides[id], offsetX:axes.offsetX, offsetY:axes.offsetY, ...(axes.paletteId ? { paletteId:axes.paletteId, indexingPaletteId:axes.paletteId } : {}) };
    });
    let state = { enabled: false, reason: refusal, plan: { rows: [], ready: [], conflicts: [], skipped: [] } };
    let effectiveConfiguration = draft.configuration;
    if (!refusal) {
      const reviewed = trueColor.length ? creator.configureTrueColorIntake(draft, writerMode) : draft;
      if (destination.kind === 'new' && destination.path && fs.existsSync(destination.path)) refusal = `${path.basename(destination.path)} already exists. Create New SFF never replaces a file.`;
      else {
        const safe = creator.safeDraft(reviewed);
        effectiveConfiguration = safe.configuration;
        state = creator.applyState(safe);
        if (!state.plan) state = { ...state, plan: creator.draftToPlan(safe) };
      }
      if (refusal) state = { ...state, reason: refusal };
      Object.assign(draft, reviewed);
    }
    const write = writeAvailability(destination, { creator, target, truecolor: trueColor.length > 0, writerMode, quickWriteAvailability });
    const plan = state.plan || { ready: [], conflicts: [], skipped: [], rows: [] };
    let storedRunAxes;
    if (runAxes) {
      const actual = new Map((plan.ready || []).map(row => [row.sourceId,row]));
      storedRunAxes = images.flatMap((image,index) => {
        const wanted = runAxes.get(image.id), observed = actual.get(creatorSources[index].id);
        if (observed?.identity !== wanted?.identity) throw Error('The resolved runs in '+destination.label+' changed before write review.');
        if (wanted?.paletteId && (observed?.paletteId !== wanted.paletteId || observed?.indexingPaletteId !== wanted.paletteId)) throw Error('The resolved Base assignment in '+destination.label+' changed before write review.');
        if (!observed) return [];
        const crop = observed.cropMode === 'after-axis' ? observed.source.cropBounds : null;
        return [{ id:observed.identity, x:observed.axisX-(crop?.x || 0), y:observed.axisY-(crop?.y || 0) }];
      });
    }
    const sprites = (plan.ready || []).map(row => ({ id: row.identity, sourceId: row.sourceId, axisX: row.axisX, axisY: row.axisY, paletteId: row.paletteId || (row.paletteChoice === 'true-color' ? 'true-color' : 'image palette') }));
    let reviewedBaseIds;
    if (runBaseDestinations?.has(destination.id) && state.enabled) {
      const unassigned = sprites.filter(row => row.paletteId === 'image palette');
      const ids = require('./sff_commands').imagePaletteIds(target.palettes.map(row => row.id), effectiveConfiguration.imagePaletteGroup, unassigned.length);
      reviewedBaseIds = new Map(sprites.map(row => [row.id,row.paletteId]));
      unassigned.forEach((row,index) => reviewedBaseIds.set(row.id,ids[index]));
    }
    // Bind to the assigned, ordered inputs and actual reviewed rows, excluding transient Creator owner IDs.
    const proposal = proposalHash({
      destination: { id: destination.id, kind: destination.kind, file: fileKey(destination.path), version, fingerprint: target?.fingerprint },
      writerMode, configuration: effectiveConfiguration, sprites, ...(reviewedBaseIds ? { reviewedBaseIds:[...reviewedBaseIds] } : {}),
      ...(choice ? { palette: choice.refusal ? { refused: choice.refusal } : { base: choice.baseId, applied: choice.appliedId, stored: choice.storedId } } : {}),
      sources: images.map((item, index) => {
        const source = creatorSources[index];
        return { id: item.id, file: fileKey(item.path), byteHash: source.byteHash, provenance: item.provenance ?? source.provenance };
      })
    });
    outputs.push({
      destinationId: destination.id, kind: destination.kind, active: destination.kind === 'existing' && destination.active === true, label: destination.label, path: destination.path, version, versionSource: destination.kind === 'new' ? 'chosen' : 'detected',
      images: images.map(item => item.name || path.basename(item.path)), sourceIds: images.map(item => item.id),
      sprites, proposalHash: proposal, ...(storedRunAxes ? { storedRunAxes } : {}), ...(reviewedBaseIds ? { reviewedBaseIds } : {}),
      notes: destination.kind === 'new' ? ['Imported palette names are not written for a new SFF; only the sprites and their palettes are.'] : [],
      fingerprint: target ? target.fingerprint : null, existing: target ? { spriteCount: target.spriteCount, paletteCount: target.paletteCount, paletteIds: target.palettes.map(item => item.id) } : { spriteCount: 0, paletteCount: 0, paletteIds: [] },
      palette: trueColor.length ? 'true-color (RGB/RGBA kept, alpha preserved)'
        : choice && !choice.refusal ? choice.text
        : choice && destination.active ? 'Base / Applied selection needs review'
        : destination.kind === 'existing' ? 'image palette added to this SFF' : 'image palette',
      paletteChoice: choice && !choice.refusal ? { base: choice.baseId, applied: choice.appliedId, same: choice.same, stored: choice.stored } : null,
      ...(palettePreview && choice && !choice.refusal ? { palettePreview:choice.preview, paletteWarnings:choice.warnings } : {}),
      conflicts: (plan.conflicts || []).map(row => ({ id: row.identity, sourceId: row.sourceId, reason: row.reason || 'ID already used in this destination' })),
      reviewReady: state.enabled === true && !(plan.conflicts || []).length && !(plan.skipped || []).length,
      reason: state.enabled ? ((plan.conflicts || []).length ? `${plan.conflicts.length} ID conflict(s) in ${destination.label}.` : '') : state.reason,
      write, canWrite: state.enabled === true && write.enabled === true && !(plan.conflicts || []).length && !(plan.skipped || []).length,
      draft: Object.freeze(draft)
    });
  }
  return outputs;
}

// Runs the writers one output at a time. A failure never hides an earlier success; unsaved assignments are kept.
async function executeOutputs(outputs, writers) {
  const saved = [], failed = [];
  for (const output of outputs) {
    if (!output.canWrite) { failed.push({ destinationId: output.destinationId, label: output.label, error: output.write.enabled ? (output.reason || 'Resolve the review items first.') : output.write.reason }); continue; }
    try {
      const writer = output.kind === 'new' ? writers.new : writers.existing;
      const result = await writer(output);
      saved.push({ destinationId: output.destinationId, label: output.label, path: output.path || result?.path || '', sourceIds: output.sourceIds, result });
    } catch (error) { failed.push({ destinationId: output.destinationId, label: output.label, error: error.message }); }
  }
  const savedLabels = saved.map(item => item.label), unsaved = failed.map(item => item.destinationId);
  const message = !failed.length ? `Saved ${savedLabels.join(', ')}.` : `${saved.length ? `Saved ${savedLabels.join(', ')}. ` : 'Nothing was saved. '}Not saved: ${failed.map(item => `${item.label} (${item.error})`).join('; ')}. Their image assignments are kept for retry.`;
  return { saved, failed, unsaved, retainedSourceIds: outputs.filter(output => unsaved.includes(output.destinationId)).flatMap(output => output.sourceIds), message };
}

// Seals a package for one new output and writes it through the certified Create New SFF route.
async function writeNewOutput(creator, output, { root, packageParent = '', assertCurrent, userWrite } = {}) {
  if (output.kind !== 'new' || !output.path) throw Error('This output is not a new SFF.');
  // SFF 2.0 is reachable only with an action from the reviewed Write (or a dev scoped grant); it carries the reviewed output and package root to the writer.
  const scoped = output.version === '2.0';
  const packaged = await creator.createReviewedPackage(root, output.draft, false, output.path, packageParent, scoped ? { scopedV20: true } : undefined);
  if (!packaged.resolved) throw Error('The reviewed package was not created.');
  return require('./sff_new_sff_write').executeNewSffWrite({ build: packaged.build, reviewedVersion: output.version, ...(typeof assertCurrent === 'function' ? { assertCurrent } : {}), ...(scoped ? { scopedNew: { output }, packageRoot: packaged.packageRoot, ...(userWrite ? { userWrite } : {}) } : {}) });
}

module.exports = { writeNewOutput, ACTIVE, planOutputs, executeOutputs, normalizeDestinations, isTrueColorPng };
