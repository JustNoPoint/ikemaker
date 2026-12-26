'use strict';

const wholeAction = /^\[\s*begin\s+action\s+(-?\d+)\s*\]$/i;
const wholeCopy = /^copy\s+action\s+(-?\d+)$/i;
const wholeInterpolation = /^interpolate\s+(offset|scale|angle|blend)$/i;
const nativeInterpolation = /^interpolate (offset|scale|angle|blend)/;
// strings.TrimSpace follows Unicode White_Space. In particular, it does not trim U+FEFF.
const goSpace = /^[\x09-\x0d\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+|[\x09-\x0d\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+$/g;
const goTrim = text => text.replace(goSpace, '');
const goLower = text => text.replace(/\u0130/g, 'I').toLowerCase();
const int32 = value => Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;

// Only the directives and boundaries that can change the split's before/after mapping are compared here.
// Stock first trims each line, then reads sections and uses literal spaces in the section keywords.
function records(source, native) {
  const actions = [];
  let action;
  for (const [index, raw] of source.split(/\r?\n/).entries()) {
    const input = native ? goTrim(raw) : raw;
    const line = native ? goLower(goTrim(input.split(';', 1)[0])) : input.replace(/;.*/, '').trim();
    if (native && input.startsWith('[')) {
      const heading = /^\[begin action ([^\]]*)\]/.exec(line);
      const number = heading && line.endsWith(']') ? Number(/^[+-]?\d+/.exec(goTrim(heading[1]))?.[0] || 0) : null;
      action = number === null ? null : { number: Math.max(-2147483648, Math.min(2147483647, number)), index, events: [] };
      if (action) actions.push(action);
      continue;
    }
    const makerHeader = !native && wholeAction.exec(line);
    if (makerHeader) {
      action = { number: Number(makerHeader[1]), index, events: [] };
      actions.push(action);
      continue;
    }
    if (!action || action.stopped) continue;
    const copy = native ? (line.startsWith('copy action ') ? goTrim(line.slice(12)) : null) : wholeCopy.exec(line)?.[1] ?? null;
    const interpolation = (native ? nativeInterpolation : wholeInterpolation).exec(line)?.[1]?.toLowerCase();
    const loop = native ? line.startsWith('loopstart') : /^loopstart$/i.test(line);
    const fields = line.split(',').slice(0, 5);
    const frame = fields.length === 5 && (native ? /^[0-9-]/.test(line) : fields.every(token => /^-?\d+$/.test(token.trim())));
    const recognized = copy !== null ? 'Copy Action' : loop ? 'LoopStart' : interpolation ? 'Interpolate ' + interpolation : frame ? 'frame row' : '';
    if (!recognized) continue;
    if (copy !== null) {
      action.copy = /^[+-]?\d+$/.test(copy) && int32(Number(copy)) && Number(copy) >= 0 ? Number(copy) : null;
      action.stopped = true;
    }
    if (frame) action.hasFrame = true;
    action.events.push({ index, recognized, ...(copy === null ? {} : { target: action.copy }) });
  }
  return actions;
}

function byNumber(actions) {
  const grouped = new Map();
  for (const action of actions) {
    const definitions = grouped.get(action.number) || [];
    definitions.push(action);
    grouped.set(action.number, definitions);
  }
  return grouped;
}

function requireComparableSplitTopology(source, authority, consumers) {
  const expected = new Set([authority, ...consumers.map(consumer => consumer.action)]);
  const maker = byNumber(records(source, false)), nativeActions = records(source, true), native = byNumber(nativeActions);
  const reverse = new Map();
  for (const [index, action] of nativeActions.entries()) {
    // Stable can fall through to the next Action when this one contains no frame and no valid copy.
    // Nightly can keep that Action empty. Check the stable edge as a possible additional consumer.
    const target = action.copy ?? (!action.hasFrame ? nativeActions[index + 1]?.number : undefined);
    if (target === undefined) continue;
    const pending = reverse.get(target) || [];
    pending.push(action.number);
    reverse.set(target, pending);
  }
  const fail = (action, reason) => {
    throw new Error('Exact interpolation split cannot verify ' + reason + ' in Action ' + action +
      ' because Maker and stock IKEMEN can read its source topology differently. Review it in AIR Source.');
  };
  for (const action of expected) {
    for (const candidate of reverse.get(action) || []) {
      if (!expected.has(candidate)) fail(candidate, 'a possible native-only Copy Action or fallthrough');
    }
    const makerDefs = maker.get(action), nativeDefs = native.get(action);
    if (makerDefs?.length !== 1 || nativeDefs?.length !== 1 || makerDefs[0].index !== nativeDefs[0].index) {
      fail(action, 'the Action header');
    }
    const { events } = makerDefs[0], stock = nativeDefs[0].events;
    for (let i = 0; i < Math.max(events.length, stock.length); i++) {
      const left = events[i], right = stock[i];
      if (left?.index !== right?.index || left?.recognized !== right?.recognized || left?.target !== right?.target) {
        const first = !right || left && left.index <= right.index ? left : right;
        fail(action, first.recognized + ' on line ' + (first.index + 1));
      }
    }
  }
}

module.exports = { requireComparableSplitTopology };
