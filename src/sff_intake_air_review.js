'use strict';

const path = require('node:path');
const { parseAir } = require('./air_preview_model');
const { planIntakeAir } = require('./sff_intake_air_model');
const { readAirTarget } = require('./sff_intake_air_artifacts');

const choice = (label, value, description) => ({ label, value, description });
const INT_MIN = -2147483648;
const INT_MAX = 2147483647;

function parsedInteger(value, min = INT_MIN, max = INT_MAX) {
  const number = /^[+-]?\d+$/.test(value.trim()) ? Number(value) : NaN;
  return Number.isSafeInteger(number) && number >= min && number <= max ? number : undefined;
}

async function inputInteger(window, title, value, min = INT_MIN, maximum = INT_MAX) {
  const answer = await window.showInputBox({
    title, value: String(value), ignoreFocusOut: true,
    validateInput: input => parsedInteger(input, min, maximum) === undefined ? `Enter a whole number from ${min} through ${maximum}.` : undefined
  });
  return answer === undefined ? undefined : parsedInteger(answer, min, maximum);
}

function frameChoice(frame, index) {
  return {
    label: `${index + 1}. ${frame.label}`,
    description: `Sprite ${frame.group},${frame.index} · ${frame.duration === -1 ? 'hold' : frame.duration + ' ticks'} · offset ${frame.x}, ${frame.y}`,
    detail: frame.delayMs === null ? undefined : `GIF source delay ${frame.delayMs} ms`,
    frame
  };
}

async function reviewFrames(window, options) {
  for (;;) {
    const plan = planIntakeAir(options);
    const accept = choice('Use this AIR mapping', 'accept', `${plan.frames.length} frames${plan.omitted.length ? ' · ' + plan.omitted.length + ' unsampled GIF rows' : ''}`);
    if (plan.existingLoopStart !== null) {
      accept.detail = `Appended frames play inside the existing loop from frame ${plan.existingLoopStart + 1}.`;
    }
    const selected = await window.showQuickPick([accept, ...plan.frames.map(frameChoice)], {
      title: `Review ${path.basename(plan.airPath)} · Action ${options.action}`,
      placeHolder: 'Select a frame to edit timing and offsets, or accept this mapping',
      matchOnDescription: true, ignoreFocusOut: true
    });
    if (!selected || selected.value === 'accept') return selected ? plan : null;
    const frame = selected.frame;
    const duration = frame.duration === -1 ? undefined : await inputInteger(window, 'Frame duration (ticks)', frame.duration, 1);
    if (frame.duration !== -1 && duration === undefined) return null;
    const x = await inputInteger(window, 'Frame X offset', frame.x);
    if (x === undefined) return null;
    const y = await inputInteger(window, 'Frame Y offset', frame.y);
    if (y === undefined) return null;
    options.frameOverrides[frame.sourceId] = { duration, x, y };
  }
}

function authoredAirActions(airText) {
  const actions=parseAir(airText.replace(/^\uFEFF/, ' ').replace(/\r(?!\n)/g, '\n'));
  const counts=new Map();
  for (const action of actions) counts.set(action.number,(counts.get(action.number)||0)+1);
  const authored=actions.filter(action=>counts.get(action.number)===1 && !action.readOnly &&
    action.copyAction===undefined && !action.frames.some(frame=>frame.rawTime===-1));
  return { counts,authored };
}

function connectedAirTargets(sffPath, api, ownerDefs) {
  const { airSources } = require('./sff_assigned_air');
  const resolved = airSources(sffPath, { api, ownerDefs });
  if (resolved.files.length || !resolved.ambiguous) return resolved;
  const candidates = resolved.owners;
  const files = [...new Set(candidates)].flatMap(ownerDef => airSources(sffPath, { api, ownerDefs: [ownerDef] }).files);
  return { ...resolved, files: files.map(file => ({ ...file, label: `${path.basename(file.ownerDef)} → ${file.label}` })) };
}

async function reviewIntakeAir(api, { sffPath, ready, ownerDefs, targets, sourceIds }) {
  const window = api.window;
  const found = targets ? { files: targets } : connectedAirTargets(sffPath, api, ownerDefs);
  if (!found.files.length) throw new Error(found.reason || 'No connected AIR file is available for this SFF.');
  const files = found.files.map(file => choice(file.label || path.basename(file.filename), file, file.assigned ? 'Assigned AIR' : undefined));
  const target = await window.showQuickPick(files, {
    title: 'AIR intake target', placeHolder: 'Choose the AIR file for these sprites', ignoreFocusOut: true
  });
  if (!target) return null;
  const { text: airText, encoding, snapshot } = readAirTarget(target.value.filename, api);
  const { counts, authored }=authoredAirActions(airText);
  const mode = await window.showQuickPick([
    choice('Create a new AIR action', 'new'),
    ...(authored.length ? [choice('Append to an existing AIR action', 'append')] : [])
  ], { title: 'AIR intake action', ignoreFocusOut: true });
  if (!mode) return null;
  const options = {
    airPath: target.value.filename, ownerDef: target.value.ownerDef, airText, airByteHash: snapshot.hash, sffPath, ready, mode: mode.value, name: '', sourceIds,
    frameOverrides: Object.create(null)
  };
  let appendAction;
  if (mode.value === 'append') {
    const selection = await window.showQuickPick(authored.map(action => choice(`Action ${action.number}`, action, `${action.frames.length} existing frames`)), {
      title: 'Append to AIR action', ignoreFocusOut: true
    });
    if (!selection) return null;
    appendAction = selection.value;
    options.action = appendAction.number;
  } else {
    let suggestion = 0;
    while (counts.has(suggestion)) suggestion += 1;
    const answer = await window.showInputBox({
      title: 'New AIR action number', value: String(suggestion), ignoreFocusOut: true,
      validateInput: value => {
        const number = parsedInteger(value);
        if (number === undefined) return 'Enter a whole AIR action number.';
        if (counts.has(number)) return `Action ${number} already exists.`;
        return undefined;
      }
    });
    if (answer === undefined) return null;
    options.action = parsedInteger(answer);
    options.name = await window.showInputBox({
      title: 'New AIR action name (optional)', ignoreFocusOut: true,
      validateInput: value => {
        if (value.length > 200 || /[\r\n\0]/.test(value)) return 'Use one line of up to 200 characters.';
        if (encoding === 'latin1' && /[^\x00-\x7f]/.test(value)) return 'Use an ASCII name, or save the AIR file as UTF-8.';
        return undefined;
      }
    });
    if (options.name === undefined) return null;
  }
  // Uniform validation runs first so append or source mapping failures are
  // surfaced clearly, independently of whether GIF timing is available.
  planIntakeAir(options);
  let useGifTiming = false;
  try { useGifTiming = planIntakeAir({ ...options, timing: 'gif' }).frames.length > 0; } catch (_) {}
  if (useGifTiming) {
    const timing = await window.showQuickPick([
      choice('Preserve GIF delays', 'gif', 'Quantize at 60 Hz and keep every admitted frame'),
      choice('Resample GIF to 60 Hz', 'gif-resample', 'May omit short frames from AIR'),
      choice('Use uniform AIR duration', 'uniform')
    ], { title: 'AIR frame timing', ignoreFocusOut: true });
    if (!timing) return null;
    options.timing = timing.value;
  }
  if (!options.timing || options.timing === 'uniform') {
    options.duration = await inputInteger(window, 'Default AIR frame duration (ticks)', 1, 1);
    if (options.duration === undefined) return null;
  }
  options.x = await inputInteger(window, 'Default AIR X offset', 0);
  if (options.x === undefined) return null;
  options.y = await inputInteger(window, 'Default AIR Y offset', 0);
  if (options.y === undefined) return null;
  const hasLoop = Boolean(appendAction?.loopMarkers.length);
  const playback = await window.showQuickPick([
    choice(hasLoop ? 'Keep the existing loop point' : 'Loop from the first action frame', 'default'),
    ...(!hasLoop ? [choice('Set a loop point among these frames', 'loop')] : []),
    choice('Hold the final frame', 'hold')
  ], { title: 'AIR playback', ignoreFocusOut: true });
  if (!playback) return null;
  if (playback.value === 'hold') options.holdLast = true;
  if (playback.value === 'loop') {
    const frames = planIntakeAir(options).frames;
    const frame = await window.showQuickPick(frames.map(frameChoice), {
      title: 'Choose the first frame in the loop', ignoreFocusOut: true
    });
    if (!frame) return null;
    options.loopAt = frames.indexOf(frame.frame);
  }
  return reviewFrames(window, options);
}

module.exports = { reviewIntakeAir, connectedAirTargets, authoredAirActions };
