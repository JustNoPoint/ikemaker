'use strict';

// Host side of Quick Add destinations: choose a new SFF path, review every output, write the new outputs.
// The active SFF keeps its existing reviewed Write SFF route; this module never edits a character DEF.
const path = require('path'), fs = require('fs');
const plan = require('./sff_destination_plan');

function inspectStoredOpacity(creator, output) {
  const draft = creator.safeDraft(output.draft);
  return require('./sff_stored_applied_opacity').inspect(draft, creator.applyState(draft).plan.ready);
}
function publicOutput(output, ctx) {
  const { draft, ...rest } = output;
  const names = new Map(output.draft.sources.map((source, index) => [source.id, output.images[index]]));
  const sprites = output.sprites.map(row => ({ ...row, source: names.get(row.sourceId) || '' }));
  const opacityChanges = ctx?.includePalettePreview && output.canWrite && output.version === '2.1' && draft.storedSpritePaletteId
    ? inspectStoredOpacity(ctx.creator, output)?.changes || [] : [];
  return { ...rest, sprites, ...(opacityChanges.length ? { opacityChanges } : {}),
    spriteCount: output.sprites.length, ids: output.sprites.map(row => row.id) };
}
// Same file by path, or by physical identity (hardlinks and other aliases that realpath does not resolve).
function sameFile(a, b) {
  if (!a || !b) return false;
  const key = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
  if (key(a) === key(b)) return true;
  try { const left = fs.statSync(a, { bigint: true }), right = fs.statSync(b, { bigint: true }); return left.ino !== 0n && left.dev === right.dev && left.ino === right.ino; } catch { return false; }
}
function configurationFrom(value) {
  return value && typeof value === 'object' ? Object.fromEntries(['group', 'startIndex', 'step'].filter(key => value[key] !== '' && value[key] !== null && value[key] !== undefined && Number.isFinite(Number(value[key]))).map(key => [key, Number(value[key])])) : {};
}
// One destination's Base/Applied/Store text. Absent when empty; anything else is passed on so the plan can refuse it.
function paletteFrom(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  // Never truncate or coerce selector text: over-limit or non-text input is flagged so the plan refuses it.
  const text = field => field === undefined || field === null ? '' : typeof field === 'string' ? field : null;
  const base = text(value.base), applied = text(value.applied);
  if (base === null || applied === null || base.length > 32 || applied.length > 32) return { base: '', applied: '', store: value.store === true, invalid: true };
  const choice = { base, applied, store: value.store === true };
  return choice.base.trim() || choice.applied.trim() && !/^same as base$/i.test(choice.applied.trim()) || choice.store ? choice : null;
}
function destinationsFrom(message, activePath, noActive = false) {
  const rows = noActive ? [] : [{ id: plan.ACTIVE, kind: 'existing', path: activePath }];
  for (const item of Array.isArray(message.destinations) ? message.destinations : []) {
    if (item?.kind === 'new') {
      rows.push({ id: String(item.id), kind: 'new', version: String(item.version || ''), path: item.path ? String(item.path) : '', label: item.path ? path.basename(String(item.path)) : 'New SFF (choose a file)', configuration: configurationFrom(item.configuration), palette: paletteFrom(item.palette) });
    } else if (item?.kind === 'existing' && item.path && !noActive) {
      const resolved = path.resolve(String(item.path));
      // The active archive already has its own row; do not normalize it twice.
      if (sameFile(resolved, activePath) || rows.some(row => row.kind === 'existing' && sameFile(row.path, resolved))) continue;
      rows.push({ id: String(item.id), kind: 'existing', path: resolved, label: String(item.label || path.basename(resolved)), expectedFingerprint: item.expectedFingerprint ? String(item.expectedFingerprint).toLowerCase() : '', configuration: configurationFrom(item.configuration), palette: paletteFrom(item.palette) });
    }
  }
  return rows;
}
function sourcesFrom(message, admission, ctx) {
  return (message.sourceIds || []).map((id, index) => {
    const source = {
      id: String(id), name:ctx.sourceNames.get(String(id)) || path.basename(admission.paths[index]),
      path:admission.paths[index], buffer:admission.admittedBuffers?.[index], provenance:admission.sourceProvenance?.[index]
    };
    // Creator includes the source owner ID in the sealed manifest. Keep it stable across retries of this admitted batch.
    if (ctx.alternateConfiguration) {
      const prepared = ctx.runBaseFiles?.get(source.id);
      source.creatorSource = ctx.creator.sourceFromFile(prepared?.path || source.path, {
        ownerId:source.id, label:source.name, provenance:source.provenance, sourceIdentity:ctx.runBaseFiles ? source.path : undefined
      }, prepared?.buffer || source.buffer);
    }
    return source;
  });
}
function settingsFrom(message) {
  const pick = value => Number.isFinite(Number(value)) ? Number(value) : undefined;
  const base = { group: pick(message.group), startIndex: pick(message.startIndex), step: pick(message.step) };
  return Object.fromEntries(Object.entries(base).filter(([, value]) => value !== undefined));
}

async function chooseNewSff(message, ctx) {
  const version = String(message.version || '');
  if (!['2.0', '2.1'].includes(version)) throw Error('Choose SFF 2.0 or 2.1 for the new SFF first.');
  const picked = await ctx.showSaveDialog({ title: `Create the new SFF ${version} archive`, defaultUri: ctx.fileUri(path.join(ctx.defaultDirectory || path.dirname(ctx.activePath), 'new-character.sff')), filters: { 'IKEMEN SFF archive': ['sff'] }, saveLabel: 'Use This New SFF' });
  if (!picked) return { type: 'newSffPath', destinationId: String(message.destinationId), cancelled: true };
  const chosen = path.resolve(picked.fsPath);
  if (!/\.sff$/i.test(chosen)) return { type: 'newSffPath', destinationId: String(message.destinationId), error: 'A new archive must use the .sff extension.' };
  if (fs.existsSync(chosen)) return { type: 'newSffPath', destinationId: String(message.destinationId), error: `${path.basename(chosen)} already exists. Create New SFF never replaces a file; choose another name.` };
  if (!ctx.noActive && path.resolve(chosen).toLowerCase() === path.resolve(ctx.activePath).toLowerCase()) return { type: 'newSffPath', destinationId: String(message.destinationId), error: 'That is the active SFF. Choose a new file name.' };
  return { type: 'newSffPath', destinationId: String(message.destinationId), path: chosen };
}

async function chooseExistingSff(message, ctx) {
  if (ctx.noActive) throw Error('Create New SFF is the destination when no SFF is open.');
  const picked = await ctx.showOpenDialog({ title: 'Choose an existing SFF to add these sprites to', openLabel: 'Use This SFF', canSelectFiles: true, canSelectFolders: false, canSelectMany: false, filters: { 'IKEMEN SFF archive': ['sff'] } });
  if (!picked?.[0]) return { type: 'existingSffPath', destinationId: String(message.destinationId), cancelled: true };
  const chosen = path.resolve(picked[0].fsPath);
  if (!/\.sff$/i.test(chosen)) return { type: 'existingSffPath', destinationId: String(message.destinationId), error: 'An existing destination must use the .sff extension.' };
  if (!fs.existsSync(chosen)) return { type: 'existingSffPath', destinationId: String(message.destinationId), error: 'Choose an existing SFF file.' };
  if (sameFile(chosen, ctx.activePath)) return { type: 'existingSffPath', destinationId: String(message.destinationId), error: 'That is the active SFF. Assign images to the active SFF instead.' };
  if (ctx.otherDestinations?.some(destination => sameFile(chosen, destination.path))) return { type:'existingSffPath', destinationId:String(message.destinationId), error:'That file is already a destination in this batch.' };
  return { type: 'existingSffPath', destinationId: String(message.destinationId), path: chosen };
}

function review(message, ctx) {
  const admission = ctx.admit({ ...message, palette: 'image' });
  const activeConfiguration = ctx.embeddedSplit ? ctx.alternateConfiguration : ctx.activeSffVersion === '2.0' && message.palette === 'image'
    ? ctx.creator.compactIntakeConfiguration({ ...message, preferredWriter: ctx.writerMode }) : {};
  const selectedBase = ctx.activeSffVersion === '2.1' && /^target:(\d+,\d+)$/.exec(String(message.palette || ''));
  const embeddedPalette = id => {
    const choice = paletteFrom(ctx.embeddedPalettes.get(id));
    return choice && { ...choice, perOutput:true, order:message.reversed === true ? 'reversed' : 'auto' };
  };
  const activePalette = ctx.embeddedPalettes ? embeddedPalette(plan.ACTIVE) : selectedBase ? {
    base: selectedBase[1], applied: message.appliedText, store: message.storeApplied === true,
    order: message.reversed === true ? 'reversed' : 'auto',
    storedId: String(message.storedPaletteId || '').replace(/\s+/g, '')
  } : null;
  const destinations = destinationsFrom(message, ctx.activePath, ctx.noActive === true);
  if (ctx.alternateConfiguration) {
    for (const alternate of destinations.filter(row => row.id !== plan.ACTIVE)) {
      alternate.configuration = { ...alternate.configuration, ...ctx.alternateConfiguration };
      if (ctx.embeddedPalettes) alternate.palette = embeddedPalette(alternate.id);
    }
  }
  const outputs = plan.planOutputs({ creator: ctx.creator, sources: sourcesFrom(message, admission, ctx), destinations, assignments: message.assignments && typeof message.assignments === 'object' ? message.assignments : {}, activePath: ctx.activePath, configuration: settingsFrom(message), activeConfiguration, activePalette, palettePreview:ctx.includePalettePreview, runAxesByDestination:ctx.runAxesByDestination, runBaseDestinations:ctx.runBaseDestinations, writerMode: ctx.writerMode });
  return { admission, outputs };
}

function matchesDisplayedReview(outputs, reviewedProposals) {
  if (!reviewedProposals || typeof reviewedProposals !== 'object' || Array.isArray(reviewedProposals)) return false;
  return Object.keys(reviewedProposals).length === outputs.length && outputs.every(output =>
    Object.hasOwn(reviewedProposals, output.destinationId) && reviewedProposals[output.destinationId] === output.proposalHash);
}

function reviewExistingSplit(message, ctx) {
  const { outputs } = review(message, ctx);
  const active = outputs.find(output => output.active);
  const extra = outputs.find(output => !output.active);
  const destinations = Array.isArray(message.destinations) ? message.destinations : [];
  const reviewedExtra = destinations.find(item => String(item?.id) === extra?.destinationId);
  if (outputs.length !== 2 || !active || !extra || outputs.some(output => output.kind !== 'existing' || output.version !== '2.0' || !output.reviewReady)
      || !reviewedExtra?.expectedFingerprint || !matchesDisplayedReview(outputs, message.reviewedProposals)) {
    throw Error('Review the exact two existing SFF 2.0 assignments again before arming or writing.');
  }
  if (message.palette !== 'image' || ctx.writerMode !== 'ikemaker') throw Error('The scoped SFF 2.0 split uses reviewed indexed images and the IKEMaker writer.');
  const activeSettings = JSON.stringify(ctx.creator.compactIntakeConfiguration({ ...message, preferredWriter: ctx.writerMode }));
  return { active, extra, hashes: outputs.map(output => output.proposalHash), activeSettings };
}

// Host-owned review of the one exact new SFF 2.0 destination a scoped grant may cover. The output keeps its draft (never sent to the page).
function reviewScopedNew(message, ctx) {
  const { outputs } = review(message, ctx);
  const output = outputs[0];
  if (outputs.length !== 1 || output.kind !== 'new' || output.version !== '2.0' || !output.path || !output.reviewReady || !output.sprites.length || !matchesDisplayedReview(outputs, message.reviewedProposals)) {
    throw Error('Review the exact new SFF 2.0 destination again before arming or writing.');
  }
  if (message.palette !== 'image' || ctx.writerMode !== 'ikemaker') throw Error('The scoped new SFF 2.0 write uses reviewed indexed images and the IKEMaker writer.');
  return { output, hash: output.proposalHash, path: output.path };
}

async function handle(message, ctx) {
  if (message.action === 'chooseNewSff') return chooseNewSff(message, ctx);
  if (message.action === 'chooseExistingSff') return chooseExistingSff(message, ctx);
  if (message.action === 'destinationPlan') {
    const { outputs } = review(message, ctx);
    return { type: 'destinationState', requestId: message.requestId, outputs: outputs.map(output => publicOutput(output, ctx)),
      ...(ctx.describeRunAxes ? { axisPlan:ctx.describeRunAxes(outputs) } : {}) };
  }
  if (message.action === 'destinationWrite') {
    const { outputs } = review(message, ctx);
    const activeOutput = outputs.find(output => output.kind === 'existing' && output.active === true);
    // Standalone keeps its own active Write. In the embedded batch, write that archive last so its owner binding stays valid for the alternate.
    // Keep the reviewed archive fingerprint guard as well as the binding to the displayed batch.
    const reviewed = new Set((Array.isArray(message.destinations) ? message.destinations : []).filter(item => item?.kind === 'existing' && /^[a-f0-9]{64}$/i.test(String(item.expectedFingerprint || ''))).map(item => String(item.id)));
    const displayed = matchesDisplayedReview(outputs, message.reviewedProposals);
    const alternates = outputs.filter(output => !output.active);
    const ordered = ctx.embeddedSplit && activeOutput ? [...alternates, activeOutput] : alternates;
    const fresh = ordered.map(output => {
        if (!output.canWrite) return output;
        if (output.kind === 'existing' && !output.active && !reviewed.has(output.destinationId)) {
          return { ...output, canWrite: false, reason: `${output.label} has no reviewed fingerprint. Review it again before writing.` };
        }
        if (!displayed) {
          return { ...output, canWrite: false, reason: `The destination plan changed or has not been reviewed. Review it again before writing ${output.label}.` };
        }
        return output;
      });
    // Confirm every changed Stored Applied choice before the first destination
    // writes. The active archive's follow-up uses the same host-held approval.
    const storedOpacity = require('./sff_stored_applied_opacity');
    const readOpacity = output => inspectStoredOpacity(ctx.creator, output);
    const opacityEntries = fresh.filter(output => output.canWrite && output.version === '2.1' && output.draft.storedSpritePaletteId)
      .map(output => ({ id: output.destinationId, output, report: readOpacity(output) }))
      .filter(item => item.report?.changes.length);
    if (opacityEntries.length && !ctx.reviewStoredOpacity) throw Error('Review the exact Stored Applied opacity changes before writing.');
    const opacityRevision = displayed ? await ctx.reviewStoredOpacity?.(opacityEntries, activeOutput) : null;
    for (const item of opacityEntries) {
      if (!storedOpacity.sameReview(item.report, readOpacity(item.output))) throw Error('An approved Stored Applied destination changed. Review it again before writing.');
    }
    const opacityByDestination = new Map(opacityEntries.map(item => [item.id, item.report]));
    // Normal Windows x64 raw8 SFF 2.0 writes: this click handler is the only place that creates authority. One displayed review transaction
    // approves exactly the destinations shown as writable; each gets its own single-use action, revoked afterwards. A dev scoped grant, when
    // armed for the exact destination, keeps its own unchanged path.
    const userAuthority = require('./sff_v20_user_write_authority'), devGrants = require('./sff_scoped_v20_write_authorization');
    const owner = ctx.userOwner || null, targetOf = output => (output.kind === 'new' ? output.path : output.draft?.target?.path);
    const devArmed = output => (output.kind === 'new' ? devGrants.isArmedForNew(output.path) : devGrants.isArmedFor(targetOf(output)));
    const approved = owner ? fresh.filter(output => output.canWrite && output.version === '2.0' && targetOf(output) && !devArmed(output)).map(output => ({ kind: output.kind === 'new' ? 'new' : 'append', path: targetOf(output) })) : [];
    const transaction = approved.length ? userAuthority.beginTransaction({ owner, approved }) : null;
    const withAction = async (output, run) => {
      if (output.version !== '2.0' || !transaction || devArmed(output)) return run(undefined);
      const kind = output.kind === 'new' ? 'new' : 'append';
      const action = userAuthority.beginUserWrite({ kind, owner, transaction, ...(kind === 'new' ? { output } : (() => { const draft = ctx.creator.safeDraft(output.draft); return { draft, ready: ctx.creator.applyState(draft).plan.ready }; })()) });
      try { return await run(action); } finally { userAuthority.revokeUserWrite(action); }
    };
    // Every guard that already applies stays: a 2.0 output written by an owner-created action also runs the live owner guard (which composes the upstream caller's guard); a dev-armed output keeps exactly its own.
    const guardFor = output => {
      const base = ctx.assertCurrent, own = output.version === '2.0' && owner && !devArmed(output) ? owner.assertCurrent : undefined;
      if (Number.isInteger(opacityRevision)) return async () => {
        await base?.();
        await own?.();
        ctx.assertStoredOpacityCurrent?.(opacityRevision);
      };
      if (!base || !own) return base || own;
      return async () => { await base(); await own(); };
    };
    let savedAlternates = 0;
    const write = async (output, run) => {
      if (ctx.embeddedSplit && output.active && savedAlternates !== alternates.length) {
        throw Error('The current SFF was left unchanged because another destination could not be verified.');
      }
      const result = await withAction(output, run);
      if (!output.active) savedAlternates++;
      return result;
    };
    const run = await plan.executeOutputs(fresh, {
      new: output => write(output, action => plan.writeNewOutput(ctx.creator, output, { root: ctx.privateDirectory, packageParent: ctx.privateDirectory, ...(guardFor(output) ? { assertCurrent: guardFor(output) } : {}), ...(action ? { userWrite: action } : {}) })),
      existing: output => write(output, action => ctx.creator.buildCompactIntakeNow(output.draft, {
        writerMode: ctx.writerMode,
        ...(guardFor(output) ? { assertCurrent: guardFor(output) } : {}),
        ...(action ? { userWrite: action } : {}),
        ...(output.reviewedBaseIds ? { checkReviewedBases:specification => require('./sff_quick_add_predecessor_base').assertPackagedBaseIds(specification, output.reviewedBaseIds) } : {}),
        checkStoredApplied: final => {
          ctx.assertStoredOpacityCurrent?.(opacityRevision);
          return storedOpacity.sameReview(opacityByDestination.get(output.destinationId), final);
        }
      }))
    });
    return { type: 'destinationReport', requestId: message.requestId, saved: run.saved.map(item => ({ destinationId: item.destinationId, label: item.label, path: item.path, sourceIds: item.sourceIds, byteHash: item.result?.byteHash })), failed: run.failed, retainedSourceIds: run.retainedSourceIds, activeSourceIds: activeOutput ? activeOutput.sourceIds : [], activeCanWrite: displayed && activeOutput?.canWrite === true, activeReason: !displayed ? 'Review the current destination plan again before writing.' : activeOutput && !activeOutput.canWrite ? (activeOutput.write.enabled ? activeOutput.reason : activeOutput.write.reason) : '', message: run.message };
  }
  throw Error('Unknown destination action.');
}

module.exports = { handle, publicOutput, destinationsFrom, reviewExistingSplit, reviewScopedNew };
