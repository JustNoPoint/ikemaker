'use strict';

const { createHash } = require('node:crypto');
const { planSpriteIntake, proposedAxis } = require('./sff_creator_model');
const { inspectIndexedCrop } = require('./sff_crop_source');
const { exactImagePalette } = require('./sff_exact_image_palette');

const COMPACT_RUN_AXES = Symbol('validated compact run axes');
const position = (group, number) => group * 65536 + number;
const signedAxis = value => Number.isInteger(value) && value >= -32768 && value <= 32767;
const archiveIndexes = new WeakMap();

function originalAxisIndex(archive) {
  if (archiveIndexes.has(archive)) return archiveIndexes.get(archive);
  const byId = new Map();
  for (const sprite of archive.sprites) {
    const id = position(sprite.group, sprite.number), previous = byId.get(id);
    if (!previous) byId.set(id, { id, identity:sprite.group+','+sprite.number, X:sprite.axisX, Y:sprite.axisY, sprite, ambiguousPalette:false });
    else {
      if (previous.sprite.paletteIndex !== sprite.paletteIndex || previous.sprite.colorDepth !== sprite.colorDepth) previous.ambiguousPalette = true;
      if (previous.X !== sprite.axisX) previous.X = null;
      if (previous.Y !== sprite.axisY) previous.Y = null;
    }
  }
  const sorted = [...byId.values()].sort((left, right) => left.id - right.id);
  archiveIndexes.set(archive, sorted);
  return sorted;
}

function before(index, limit) {
  let low = 0, high = index.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (index[mid].id < limit) low = mid + 1;
    else high = mid;
  }
  return index[low - 1];
}

function suggest(first, originalIndex, { configuration, palette, writerMode, readSource, normalizeImagePalette = true }) {
  const previous = before(originalIndex, position(first.group, first.number));
  if (!previous) return { first:first.identity, reason:'There is no earlier existing sprite in this archive.' };

  const { source } = first, { anchor, cropMode } = configuration;
  let { width, height } = source;
  let cropX = 0, cropY = 0;
  if (cropMode === 'before-axis' || cropMode === 'after-axis') {
    const original = readSource(first.sourceId);
    const bytes = normalizeImagePalette && palette === 'image' ? exactImagePalette(original, { writerMode }).buffer : original;
    const { bounds } = inspectIndexedCrop(bytes);
    if (bounds.empty) return { first:first.identity, reason:'This sprite has no visible crop bounds to place the axis.' };
    if (cropMode === 'before-axis') ({ width, height } = bounds);
    else { cropX = bounds.x; cropY = bounds.y; }
  }

  // Centre the temporary offsets to obtain anchor contributions even for large images.
  const centeredX = -Math.ceil(width / 2), centeredY = -Math.ceil(height / 2);
  const origin = proposedAxis(width, height, anchor, centeredX, centeredY);
  const offsets = {}, unavailable = [];
  for (const [axis, delta, contribution] of [
    ['X', cropX, origin.axisX - centeredX],
    ['Y', cropY, origin.axisY - centeredY]
  ]) {
    if (previous[axis] === null) { unavailable.push('duplicate sprites disagree on '+axis); continue; }
    const stored = previous[axis], offset = stored + delta - contribution;
    if (signedAxis(offset) && signedAxis(stored + delta)) offsets[axis] = offset;
    else unavailable.push(axis+' is outside the supported axis range for this anchor and crop');
  }
  return { first:first.identity, predecessor:previous.identity, offsets, unavailable };
}

function predecessorAxes({ archive, sources, existing, configuration, separateRuns = false, suggestBase, ...options }) {
  // Actual numbering and collision policy determine IDs; geometry is handled afterward.
  const plan = planSpriteIntake(sources, { ...configuration, cropMode:'none', anchor:'top-left', offsetX:0, offsetY:0 }, existing);
  const detected = configuration.numberingMode === 'detected';
  const showRuns = detected || separateRuns;
  if (plan.conflicts.length || !plan.ready.length) {
    return { reason:'Resolve the numbering to find the first sprite to add.',
      ...(suggestBase && !showRuns ? { base:{ reason:'Resolve the numbering to find a predecessor.' } } : {}), ...(showRuns ? { runs:[], skippedSourceIds:plan.skipped.map(row => row.sourceId) } : {}) };
  }
  const index = originalAxisIndex(archive);
  const settings = { configuration, suggestBase, ...options };
  if (!showRuns) {
    const first = plan.ready[0];
    const base = suggestBase?.(before(index, position(first.group, first.number)), plan.ready);
    const geometry = suggest(first, index, base?.paletteId ? { ...settings, palette:'target:'+base.paletteId } : settings);
    return { ...geometry, ...(base ? { base } : {}) };
  }
  return { runs:resolvedPredecessorRuns(plan.ready, archive, settings), skippedSourceIds:plan.skipped.map(row => row.sourceId) };
}

function resolvedPredecessorRuns(ready, archive, settings) {
  if (!ready.length) return [];
  const detected = settings.configuration.numberingMode === 'detected';
  const scope = settings.scope || 'active';
  const originalIndex = archive ? originalAxisIndex(archive) : [];
  const ordered = detected ? [...ready].sort((left, right) => position(left.group, left.number) - position(right.group, right.number)) : ready;
  const runs = [];
  for (const row of ordered) {
    const run = runs.at(-1), last = run?.at(-1);
    if (last && (!detected || last.group === row.group && last.number + 1 === row.number)) run.push(row);
    else runs.push([row]);
  }
  return runs.map(run => {
    const members = run.map(row => ({ sourceId:row.sourceId, identity:row.identity }));
    const key = createHash('sha256').update(JSON.stringify([scope, members.map(row => row.sourceId).sort()])).digest('hex');
    const first = run[0];
    const base = settings.suggestBase?.(before(originalIndex, position(first.group, first.number)), run);
    const geometry = archive ? suggest(first, originalIndex, base?.paletteId ? { ...settings, palette:'target:'+base.paletteId } : settings)
      : { first:first.identity, reason:'New SFF. These offsets start from the selected anchor.' };
    return { key, scope, members, ...geometry, ...(base ? { base } : {}),
      ...(settings.destination ? { destination:settings.destination, destinationLabel:settings.destinationLabel } : {}) };
  });
}

function confirmRunEdits(runs, edits) {
  if (!Array.isArray(edits) || !runs || edits.length !== runs.length || runs.some((run,index) => edits[index]?.key !== run.key)) {
    throw Error('The numbered runs changed. Review the current run axes again.');
  }
  return runs.map((run,index) => {
    const values = edits[index], applied = {};
    for (const axis of ['X','Y']) {
      const value = values[axis];
      if (value !== null && !signedAxis(value)) throw Error('Enter whole-number '+axis+' offsets for run '+run.first+'.');
      applied[axis] = value ?? run.offsets?.[axis] ?? 0;
    }
    return { ...run, applied, automatic:{ X:values.X===null, Y:values.Y===null } };
  });
}

module.exports = { COMPACT_RUN_AXES, predecessorAxes, resolvedPredecessorRuns, confirmRunEdits };
