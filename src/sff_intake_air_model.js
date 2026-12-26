'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { actionSourceRanges, parseAir, applyActionPatches } = require('./air_preview_model');
const { MAX_FRAMES, cumulativeTiming, resampleTiming } = require('./gif_air_model');

const fingerprint = value => crypto.createHash('sha256').update(value).digest('hex');
const MIN_INT = -2147483648;
const MAX_INT = 2147483647;
const parseSource = text => parseAir(text.replace(/^\uFEFF/, ' ').replace(/\r(?!\n)/g, '\n'));

function integer(value, label, min = MIN_INT, max = MAX_INT) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${label} must be a whole number from ${min} through ${max}.`);
  }
  return value;
}

function exactPath(value, label, extension = null) {
  if (typeof value !== 'string' || !path.isAbsolute(value) || (extension && path.extname(value).toLowerCase() !== extension)) {
    throw new Error(`Choose one exact ${label} file.`);
  }
  return path.resolve(value);
}

function pathKey(value) {
  return process.platform === 'win32' ? value.toLowerCase() : value;
}

function gifProvenance(source) {
  let proof = source?.provenance;
  while (proof?.kind === 'reviewed-palette-decisions') proof = proof.original;
  return proof?.role === 'gif-frame' || proof?.kind === 'animated-gif-frame' ? proof : null;
}

function admittedRows(ready) {
  if (!Array.isArray(ready) || ready.length < 1 || ready.length > MAX_FRAMES) {
    throw new Error(`AIR needs between 1 and ${MAX_FRAMES} admitted sprite rows.`);
  }
  const spriteIds = new Set(), sourceIds = new Set();
  return ready.map((row, ordinal) => {
    const group = integer(row?.group, 'Sprite group', 0, 65535);
    const index = integer(row?.number, 'Sprite index', 0, 65535);
    const sourceId = row.sourceId ?? row.source?.id;
    if (typeof sourceId !== 'string' || !sourceId.trim() || sourceIds.has(sourceId)) {
      throw new Error('AIR needs one distinct reviewed source identity per admitted sprite.');
    }
    const spriteId = `${group},${index}`;
    if (spriteIds.has(spriteId)) throw new Error(`Sprite ${spriteId} appears more than once in the AIR intake mapping.`);
    sourceIds.add(sourceId);
    spriteIds.add(spriteId);
    const gif = gifProvenance(row.source);
    return { sourceId, ordinal, group, index, label: String(row.source?.name ?? sourceId), gif: gif && {
      sourceFile: gif.sourceFile, sourceHash: gif.sourceByteHash, sourceOrdinal: gif.sourceOrdinal,
      delayMs: gif.timingAvailable !== false ? gif.delayMs ?? null : null
    } };
  });
}

function sourceMapping(rows) {
  return rows.map(({ sourceId, group, index, gif }) => ({ sourceId, group, index, gif }));
}

function planFrames(rows, { duration = 1, x = 0, y = 0, timing = 'uniform', frameOverrides = {} }) {
  integer(duration, 'Frame duration', 1);
  integer(x, 'X offset');
  integer(y, 'Y offset');
  if (!frameOverrides || typeof frameOverrides !== 'object' || Array.isArray(frameOverrides)) throw new Error('Choose AIR frame edits by source identity.');
  const sources = new Set(rows.map(row => row.sourceId));
  const overrides = new Map(Object.entries(frameOverrides));
  for (const [sourceId, override] of overrides) {
    if (!sources.has(sourceId)) throw new Error('An edited AIR frame is no longer admitted. Review the new mapping.');
    if (!override || typeof override !== 'object' || Array.isArray(override) || Object.keys(override).some(key => !['duration', 'x', 'y'].includes(key))) {
      throw new Error('AIR frame edits support duration and X/Y offsets.');
    }
  }
  let sequence;
  if (timing === 'uniform') {
    sequence = rows.map((_, sourceIndex) => ({ sourceIndex, ticks: duration }));
  } else {
    if (timing !== 'gif' && timing !== 'gif-resample') throw new Error('Choose uniform or GIF timing.');
    const first = rows[0].gif;
    if (!first?.sourceFile || !/^[a-f\d]{64}$/i.test(first.sourceHash || '') || rows.some(({ gif }) =>
      !gif || gif.sourceFile !== first.sourceFile || gif.sourceHash !== first.sourceHash)) {
      throw new Error('GIF timing needs rows from a single unchanged GIF. Choose uniform duration for mixed sources.');
    }
    sequence = (timing === 'gif' ? cumulativeTiming : resampleTiming)(rows.map(({ gif }) => gif.delayMs));
  }
  if (timing === 'gif-resample' && overrides.size) {
    const sampled = new Set(sequence.map(({ sourceIndex }) => rows[sourceIndex].sourceId));
    if ([...overrides.keys()].some(sourceId => !sampled.has(sourceId))) {
      throw new Error('An edited source frame was omitted by GIF resampling. Use GIF delay preservation or remove its override.');
    }
  }
  return sequence.map(({ sourceIndex, ticks, delayMs }) => {
    const { gif, ...row } = rows[sourceIndex];
    const override = overrides.get(row.sourceId) || {};
    return { ...row, x: integer(override.x ?? x, 'Frame X offset'), y: integer(override.y ?? y, 'Frame Y offset'),
      duration: integer(override.duration ?? ticks, 'Frame duration', 1), delayMs: delayMs ?? null };
  });
}

function intakeAirTimingChoices(ready) {
  const admitted=admittedRows(ready), hasGif=admitted.some(row=>row.gif);
  const timings={uniform:admitted.map(()=>1)};
  let unavailable='';
  if (hasGif) {
    try {
      const preserve=planFrames(admitted,{timing:'gif'});
      const resample=planFrames(admitted,{timing:'gif-resample'});
      timings.gif=preserve.map(frame=>frame.duration);
      timings['gif-resample']=admitted.map(()=>null);
      for (const frame of resample) timings['gif-resample'][frame.ordinal]=frame.duration;
    } catch (error) { unavailable=error.message; }
  }
  const rows=admitted.map(row=>({
    label:row.gif?.sourceFile&&Number.isInteger(row.gif.sourceOrdinal)
      ? path.basename(row.gif.sourceFile)+' · frame '+(row.gif.sourceOrdinal+1) : row.label,
    identity:row.group+','+row.index,
    ...(row.gif?{delayMs:row.gif.delayMs}: {})
  }));
  return {rows,timings,hasGif,timingUnavailable:unavailable};
}

function assertGeneratedResult(result, action, existingCount, frames, loopAt) {
  const found = parseSource(result).filter(item => item.number === action);
  const actual = found[0]?.frames.slice(existingCount);
  if (found.length !== 1 || actual.length !== frames.length || actual.some((item, i) =>
    ['group', 'index', 'x', 'y'].some(key => item[key] !== frames[i][key]) || item.rawTime !== frames[i].duration)) {
    throw new Error('The generated AIR failed exact frame validation.');
  }
  if (loopAt !== null && found[0].loopStart !== existingCount + loopAt) throw new Error('The generated AIR did not retain the reviewed loop point.');
}

function planIntakeAir(options) {
  const { airText, airByteHash = null, ownerDef = null, ready, mode = 'new', name = '', loopAt = null, holdLast = false } = options;
  if (typeof airText !== 'string') throw new Error('Read the exact AIR source before reviewing intake.');
  const airPath = exactPath(options.airPath, 'AIR'), sffPath = exactPath(options.sffPath, 'SFF', '.sff');
  const action = integer(options.action, 'AIR action');
  if (!['new', 'append'].includes(mode)) throw new Error('Choose a new AIR action or append to an existing action.');
  if (typeof name !== 'string' || name.length > 200 || /[\r\n\0]/.test(name)) {
    throw new Error('Use a single-line action name of up to 200 characters.');
  }
  if (mode === 'append' && name.trim()) throw new Error('An action name can be set when creating a new AIR action.');
  if (!Array.isArray(ready)) throw new Error('Review the admitted sprite rows before planning AIR.');
  if (options.sourceIds !== undefined && (!Array.isArray(options.sourceIds) || new Set(options.sourceIds).size !== options.sourceIds.length)) {
    throw new Error('Choose distinct admitted source identities for the AIR action.');
  }
  const scope = options.sourceIds === undefined ? null : new Set(options.sourceIds);
  const mapping = admittedRows(scope ? ready.filter(row => scope.has(row.sourceId ?? row.source?.id)) : ready);
  if (scope && mapping.length !== scope.size) throw new Error('The reviewed AIR source selection changed.');
  const frames = planFrames(mapping, options);
  if (loopAt !== null) integer(loopAt, 'Loop frame', 0, frames.length - 1);
  if (holdLast && loopAt !== null) throw new Error('Choose a loop point or hold the last frame.');
  if (holdLast) frames[frames.length - 1].duration = -1;
  const normalized = airText.replace(/^\uFEFF/, ' ');
  const ranges = actionSourceRanges(normalized).filter(range => range.number === action);
  if (ranges.length > 1) throw new Error(`Action ${action} has duplicate declarations. Resolve them in AIR Source first.`);
  if (mode === 'new' && ranges.length) throw new Error(`Action ${action} already exists. Choose Append or another action number.`);
  if (mode === 'append' && !ranges.length) throw new Error(`Action ${action} no longer exists.`);
  const existing = mode === 'append' ? parseSource(airText).find(item => item.number === action) : null;
  if (mode === 'append' && (!existing || existing.readOnly || existing.copyAction !== undefined)) {
    throw new Error('Append to an authored AIR action with its own frames.');
  }
  if (existing?.frames.some(frame => frame.rawTime === -1)) throw new Error('The existing action contains a hold. Change it in AIR Source to play newly appended frames.');
  if (existing?.loopMarkers.length && loopAt !== null) throw new Error('The existing action already has a LoopStart. Keep its loop point or edit it in AIR Source.');
  const eol = /\r\n|\r|\n/.exec(airText)?.[0] ?? '\n';
  const lines = frames.flatMap((frame, i) => {
    const suffix = frame.delayMs === null ? '' : ` ; GIF reference ${frame.delayMs} ms`;
    const line = `${frame.group}, ${frame.index}, ${frame.x}, ${frame.y}, ${frame.duration}${suffix}`;
    return i === loopAt ? ['LoopStart', line] : [line];
  });
  let patch;
  if (mode === 'new') {
    const heading = `[Begin Action ${action}]${name.trim() ? ' ; ' + name.trim() : ''}`;
    const prefix = airText.length && airText !== '\uFEFF' ? (/[\r\n]$/.test(airText) ? eol : eol + eol) : '';
    patch = { start: airText.length, end: airText.length, text: prefix + [heading, ...lines, ''].join(eol) };
  } else {
    const lastFrameLine = existing.frames.at(-1)?.line ?? existing.line;
    const start = ranges[0].end;
    const trail = ranges[0].text.split(/\r\n|\r|\n/).slice(lastFrameLine - ranges[0].lineIndex);
    if (trail.some(line => line.split(';', 1)[0].trim())) {
      throw new Error('The action ends with AIR directives that could affect appended frames. Review the action in AIR Source.');
    }
    const prefix = /[\r\n]$/.test(airText.slice(0, start)) ? '' : eol;
    patch = { start, end: start, text: prefix + lines.join(eol) + eol };
  }
  const result = applyActionPatches(airText, [patch]);
  const existingCount = existing?.frames.length ?? 0;
  assertGeneratedResult(result, action, existingCount, frames, loopAt);
  const used = new Set(frames.map(frame => frame.sourceId));
  return Object.freeze({ airPath, sffPath, ownerDef: ownerDef ? exactPath(ownerDef, 'character owner') : null, sourceIds: scope ? Object.freeze([...scope]) : null, sourceHash: fingerprint(airText), airByteHash, mode, action, existingCount,
    existingLoopStart: existing?.loopMarkers.length && !holdLast ? existing.loopStart : null,
    patch: Object.freeze(patch), mappingHash: fingerprint(JSON.stringify(sourceMapping(mapping))),
    frames: Object.freeze(frames.map(Object.freeze)), omitted: Object.freeze(mapping.filter(row =>
      !used.has(row.sourceId)).map(row => row.sourceId)) });
}

function applyIntakeAir(plan, currentText) {
  if (typeof currentText !== 'string' || fingerprint(currentText) !== plan.sourceHash) {
    throw new Error('The AIR file changed after review. Refresh the AIR intake mapping.');
  }
  return applyActionPatches(currentText, [plan.patch]);
}

function verifyIntakeAirCandidate(plan, built, bytes) {
  if (!built || pathKey(exactPath(built.targetPath, 'SFF', '.sff')) !== pathKey(plan.sffPath) ||
    !/^[a-f\d]{64}$/i.test(built.byteHash || '')) {
    throw new Error('AIR requires the verified build receipt for the reviewed SFF.');
  }
  const scope = plan.sourceIds && new Set(plan.sourceIds);
  const finalReady = built.finalReady;
  if (!Array.isArray(finalReady)) throw new Error('The final admitted sprite mapping is unavailable. Refresh the batch.');
  const selected = scope ? finalReady.filter(row => scope.has(row.sourceId ?? row.source?.id)) : finalReady;
  if (!selected.length || (scope && selected.length !== scope.size)) {
    throw new Error('The final admitted sprite mapping differs from the AIR review. Refresh the batch before changing AIR.');
  }
  const finalRows = admittedRows(selected);
  if (fingerprint(JSON.stringify(sourceMapping(finalRows))) !== plan.mappingHash) {
    throw new Error('The final admitted sprite mapping differs from the AIR review. Refresh the batch before changing AIR.');
  }
  if (!Buffer.isBuffer(bytes) || fingerprint(bytes) !== built.byteHash.toLowerCase()) throw new Error('The verified SFF changed before the AIR write.');
  const { sprites } = require('./sff_reader').parseSffBuffer(bytes, plan.sffPath);
  const counts = new Map();
  for (const sprite of sprites) {
    const id = `${sprite.group},${sprite.number}`;
    counts.set(id, (counts.get(id) || 0) + 1);
  }
  for (const row of finalRows) {
    const id = `${row.group},${row.index}`;
    if (counts.get(id) !== 1) throw new Error(`The written SFF needs one exact sprite ${id} for this AIR mapping.`);
  }
  return true;
}

function verifyIntakeAirAdmission(plan, built, readFile = fs.readFileSync) {
  if (built?.written !== true || built.verified !== true || built.cancelled) {
    throw new Error('AIR requires the verified build receipt for the reviewed SFF.');
  }
  return verifyIntakeAirCandidate(plan, built, readFile(plan.sffPath));
}

module.exports = { intakeAirTimingChoices, planIntakeAir, applyIntakeAir, verifyIntakeAirCandidate, verifyIntakeAirAdmission };
