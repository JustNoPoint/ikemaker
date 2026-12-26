'use strict';

const { MAX_OFFSET_SPLIT_TICKS } = require('./air_tick_offset_split');

// Read-only explanation of one finite tick: authored element values next to the values the preview
// sampler draws, and why they differ. It never writes source.

// Self-contained factory so clientScript() can serialize it into the viewer page. It receives the
// shared visual runtime, so the inspector and the canvas use one sampler.
function createTickInspectTools(visual, offsetSplitLimit = MAX_OFFSET_SPLIT_TICKS) {
  const CHANNELS = ['offset', 'flip', 'scale', 'angle', 'blend'];
  const NAMES = { offset: 'Offset', scale: 'Scale', angle: 'Angle', blend: 'Blend' };

  function number(value) {
    const rounded = Math.round(Number(value) * 1000) / 1000;
    return Object.is(rounded, -0) ? '0' : String(rounded);
  }

  function successorIndex(action, index) {
    const count = action.frames.length;
    return index + 1 < count ? index + 1 : Math.max(0, Math.min(count - 1, action.loopStart || 0));
  }

  function interpolationEdges(action, index) {
    const { frames } = action, next = successorIndex(action, index);
    const own = frames[index].interpolate || [], outgoing = frames[next]?.interpolate || [];
    const incoming = own.length ? [index - 1, frames.length - 1].filter(predecessor =>
      predecessor >= 0 && predecessor !== index && successorIndex(action, predecessor) === index) : [];
    return { next, own, outgoing, incoming };
  }

  function hasDormantFirstIncoming(action, index, own, outgoing) {
    return index === 0 && action.frames[0].rawTime > 1 && action.loopStart > 0 && own.length > 0 && !outgoing.length;
  }

  function blendText(state) {
    if (state.mode === 'none') return 'normal';
    return state.mode + ' ' + number(state.src) + '/' + number(state.dst);
  }

  function inspectTick(action, location) {
    const frames = action && action.frames;
    if (!Array.isArray(frames) || !location) return { status: 'Select one finite tick to inspect it.' };
    const index = location.frameIndex, frame = frames[index], offset = location.offset;
    if (!frame || !(frame.rawTime > 0) || !Number.isSafeInteger(offset) || offset < 0 || offset >= frame.rawTime) {
      return { status: 'Zero-length and held elements have no finite tick to inspect.' };
    }
    const sampled = visual.sample(action, index, offset);
    const nextIndex = successorIndex(action, index), next = frames[nextIndex];
    const enabled = next.interpolate || [];
    const wraps = nextIndex !== index + 1;
    const toward = 'element ' + (nextIndex + 1) + (wraps ? ' (loop)' : '');
    const share = offset + '/' + frame.rawTime;
    const reason = channel => enabled.includes(channel)
      ? 'Interpolating toward ' + toward + ', ' + share + ' of the way (Interpolate ' + NAMES[channel] + ' on element ' + (nextIndex + 1) + ').'
      : 'Authored value.';
    const ownBlend = visual.parseBlend(frame.blend), sampledBlend = sampled.blendState || ownBlend;
    const mirrorsOffset = enabled.includes('offset') && ['H', 'V'].some(flag =>
      (frame.flags || '').includes(flag) !== (next.flags || '').includes(flag));
    const channels = [
      { channel: 'offset', authored: frame.x + ', ' + frame.y, sampled: number(sampled.x) + ', ' + number(sampled.y),
        interpolated: enabled.includes('offset'), reason: reason('offset') },
      { channel: 'flip', authored: frame.flags || 'none', sampled: frame.flags || 'none', interpolated: false,
        reason: mirrorsOffset
          ? 'Not interpolated. This element and ' + toward + ' flip differently, so the offset target is mirrored.' : 'Not interpolated.' },
      { channel: 'scale', authored: (frame.scaleX ?? 1) + ', ' + (frame.scaleY ?? 1),
        sampled: number(sampled.scaleX ?? 1) + ', ' + number(sampled.scaleY ?? 1), interpolated: enabled.includes('scale'), reason: reason('scale') },
      { channel: 'angle', authored: String(frame.angle ?? 0), sampled: number(sampled.angle ?? 0),
        interpolated: enabled.includes('angle'), reason: reason('angle') },
      { channel: 'blend', authored: frame.blend || 'none', sampled: blendText(sampledBlend),
        interpolated: Boolean(sampled.blendState),
        reason: sampled.blendState ? reason('blend')
          : enabled.includes('blend') ? 'Interpolate Blend on element ' + (nextIndex + 1) + ' has no effect because this element draws normally.'
          : ownBlend.mode !== 'none' && (String(frame.blend || '').match(/\d+/g) || []).some(value => Number(value) > 255)
            ? 'Authored value. The preview caps alpha at 255.' : 'Authored value.' }
    ];
    return { element: index + 1, offset, duration: frame.rawTime, successor: nextIndex + 1, wraps, channels };
  }

  // Predict, without a draft, whether a single-tick edit here would be refused by the planner's
  // split guard or dependency rule, and which whole elements a range edit would need instead.
  function predictTickEdits(action, tickIndex, location) {
    const frames = action && action.frames;
    if (!Array.isArray(frames) || !tickIndex || !location || !frames[location.frameIndex]) return null;
    const count = frames.length, element = location.frameIndex, frame = frames[element];
    const flags = index => frames[index].interpolate || [];
    const segmentOf = index => tickIndex.segments.find(segment => segment.frameIndex === index);
    const successor = index => successorIndex(action, index);
    const predecessors = index => frames.map((_, other) => other).filter(other => successor(other) === index);
    const spans = indices => {
      const intervals = indices.map(segmentOf).filter(Boolean).map(segment => [segment.start, segment.endExclusive - 1]).sort((a, b) => a[0] - b[0]);
      const merged = [];
      for (const [start, end] of intervals) {
        const last = merged[merged.length - 1];
        if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
        else merged.push([start, end]);
      }
      return merged;
    };
    const ticksText = intervals => intervals.map(([start, end]) => start === end ? String(start) : start + '–' + end).join(', ');
    const destination = element + 1 < count ? element + 1 : (action.loopStart ?? 0);
    const boundary = [element, destination].filter(index => frames[index] && flags(index).length);
    const splitBlocked = frame.rawTime > 1 && boundary.length > 0;
    const splitReason = splitBlocked
      ? 'Editing one tick would split element ' + (element + 1) + ', and ' +
        boundary.map(index => 'element ' + (index + 1) + ' has Interpolate ' + flags(index).map(name => NAMES[name]).join(', ')).join(' and ') +
        '. Splitting would change the interpolation timing.'
      : '';
    const own = spans([element]);
    const sprite = splitBlocked
      ? { allowed: false, reason: splitReason, select: own, selectText: ticksText(own) }
      : { allowed: true };
    const channels = {};
    for (const channel of ['offset', 'scale', 'angle', 'blend']) {
      // Elements whose whole span a range edit must cover: the element itself, then every finite
      // predecessor that is sampled toward a covered element through this channel.
      const required = [element], queue = [element];
      const blockers = [];
      while (queue.length) {
        const target = queue.shift();
        if (!flags(target).includes(channel)) continue;
        for (const source of predecessors(target)) {
          if (!segmentOf(source)) continue;
          if (target === element && source !== element) blockers.push(source);
          if (!required.includes(source)) { required.push(source); queue.push(source); }
        }
      }
      const dependencyBlocked = blockers.length > 0;
      const select = spans(required);
      if (!splitBlocked && !dependencyBlocked) { channels[channel] = { allowed: true }; continue; }
      const reason = splitBlocked ? splitReason
        : blockers.map(source => 'Element ' + (source + 1) + ' is sampled toward this element’s ' + channel +
            ' (Interpolate ' + NAMES[channel] + ' on element ' + (element + 1) + '), so its ticks must be edited too.').join(' ');
      channels[channel] = { allowed: false, reason, select, selectText: ticksText(select) };
    }
    return { element: element + 1, splitBlocked, sprite, channels };
  }

  // A model-only hint. The host checks lexical ownership and both numerical paths against the exact AIR source.
  function canReviewInterpolationSplit(action, tickIndex, location) {
    const frames = action?.frames, index = location?.frameIndex;
    const frame = frames?.[index];
    if (!frame || action.readOnly || frame.rawTime < 2 || frame.rawTime > offsetSplitLimit) return false;
    const next = successorIndex(action, index);
    return Boolean(frames[next]?.interpolate?.length) &&
      Boolean(tickIndex?.segments.some(segment => segment.frameIndex === next));
  }

  function canReviewSpriteBoxSplit(action, tickIndex, location) {
    if (canReviewInterpolationSplit(action, tickIndex, location)) return true;
    const index = location?.frameIndex, offset = location?.offset, frame = action?.frames[index];
    if (!frame || action.readOnly || frame.rawTime < 2 || frame.rawTime > offsetSplitLimit ||
        !Number.isSafeInteger(offset) || offset < 0 || offset >= frame.rawTime) return false;
    const { own, outgoing, incoming } = interpolationEdges(action, index);
    const finite = element => tickIndex?.segments.some(segment => segment.frameIndex === element);
    return !outgoing.length && finite(index) &&
      (hasDormantFirstIncoming(action, index, own, outgoing) || (incoming.length > 0 && incoming.every(finite)));
  }

  function interpolationFlipReview(action, tickIndex, location) {
    const frames = action?.frames, index = location?.frameIndex, offset = location?.offset, frame = frames?.[index];
    if (!frame || !Number.isSafeInteger(offset) || offset < 0 || offset >= frame.rawTime) return null;
    const { next, own, outgoing, incoming } = interpolationEdges(action, index);
    if (!outgoing.length && !incoming.length) return null;
    // On an already isolated tick, Flip can use the ordinary property review when there is
    // no Offset relationship and either sign of its authored coordinates is native-safe.
    const offsetAffected = outgoing.includes('offset') || (incoming.length && own.includes('offset'));
    if (frame.rawTime === 1 && !offsetAffected && [frame.x, frame.y].every(value =>
      Number.isInteger(value) && Math.abs(value) <= 2147483647)) return null;
    const finite = element => tickIndex?.segments.some(segment => segment.frameIndex === element);
    const reason = action.readOnly ? 'Open the authoritative Action to review Flip.' :
      !/^(?:H|V|HV|VH)?$/i.test(frame.flags || '') ? 'Review the unsupported authored Flip token in AIR Source.' :
      !finite(index) || (outgoing.length && !finite(next)) || incoming.some(element => !finite(element)) ?
        'An affected zero-length or held element has no finite interpolation span to review.' :
        frame.rawTime > offsetSplitLimit ? 'Exact Flip review is limited to ' + offsetSplitLimit + ' ticks in the selected element.' : '';
    return { available: !reason, reason };
  }

  function interpolationBlendModeReview(action, tickIndex, location) {
    const index = location?.frameIndex, offset = location?.offset, frame = action?.frames[index];
    if (!frame || !Number.isSafeInteger(offset) || offset < 0 || offset >= frame.rawTime) return null;
    const { next, own, outgoing, incoming } = interpolationEdges(action, index);
    if (!outgoing.length && !incoming.length) return null;
    // A one-tick authored change cannot move another channel's boundary. Keep the ordinary
    // review in that case unless Blend has an incoming or outgoing relationship.
    if (frame.rawTime === 1 && !outgoing.includes('blend') && !(incoming.length && own.includes('blend'))) return null;
    const finite = element => tickIndex?.segments.some(segment => segment.frameIndex === element);
    const reason = action.readOnly ? 'Open the authoritative Action to review Blend mode.' :
      !finite(index) || (outgoing.length && !finite(next)) || incoming.some(element => !finite(element)) ?
        'An affected zero-length or held element has no finite interpolation span to review.' :
        frame.rawTime > offsetSplitLimit ? 'Exact Blend mode review is limited to ' + offsetSplitLimit + ' ticks in the selected element.' : '';
    const sampled = reason ? null : visual.sample(action, index, offset);
    return { available: !reason, reason, sampled: sampled && (sampled.blendState || visual.parseBlend(sampled.blend)) };
  }

  function sampledForEdit(action, tickIndex, location, channel) {
    const index = location?.frameIndex, offset = location?.offset;
    const frames = action?.frames, frame = frames?.[index];
    if (!frame || action.readOnly || !Number.isSafeInteger(offset) || offset < 0 || offset >= frame.rawTime ||
        frame.rawTime > offsetSplitLimit) return null;
    const { next, own, outgoing, incoming } = interpolationEdges(action, index);
    const finite = element => tickIndex?.segments.some(segment => segment.frameIndex === element);
    const receivesOnly = frame.rawTime > 1 && !outgoing.length && incoming.length > 0 &&
      (offset > 0 || !own.includes(channel));
    if (receivesOnly || hasDormantFirstIncoming(action, index, own, outgoing)) {
      if (!finite(index) || incoming.some(element => !finite(element))) return null;
    } else if (offset > 0) {
      if (!canReviewInterpolationSplit(action, tickIndex, location)) return null;
    } else {
      if (!finite(index) || (outgoing.length && !finite(next)) || incoming.some(element => !finite(element)) ||
          (!outgoing.length && !(incoming.length && own.includes(channel)))) return null;
    }
    const { x, y, scaleX, scaleY, angle, blend, blendState } = visual.sample(action, index, offset);
    if (channel === 'scale') return [scaleX, scaleY].every(Number.isFinite) ? { scaleX, scaleY } : null;
    if (channel === 'angle') return Number.isFinite(angle) ? { angle } : null;
    if (channel === 'blend') {
      const { mode, src, dst } = blendState || visual.parseBlend(blend);
      return mode !== 'none' && [src, dst].every(lane => Number.isFinite(lane) && lane >= 0 && lane <= 255) ? { mode, src, dst } : null;
    }
    return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  }

  function sampledOffsetForEdit(action, tickIndex, location) {
    return sampledForEdit(action, tickIndex, location, 'offset');
  }

  function sampledScaleForEdit(action, tickIndex, location) {
    return sampledForEdit(action, tickIndex, location, 'scale');
  }

  function sampledAngleForEdit(action, tickIndex, location) {
    return sampledForEdit(action, tickIndex, location, 'angle');
  }

  function sampledBlendForEdit(action, tickIndex, location) {
    return sampledForEdit(action, tickIndex, location, 'blend');
  }

  return { CHANNELS, inspectTick, successorIndex, predictTickEdits, canReviewInterpolationSplit, canReviewSpriteBoxSplit,
    interpolationFlipReview, interpolationBlendModeReview, sampledOffsetForEdit, sampledScaleForEdit, sampledAngleForEdit, sampledBlendForEdit };
}

function clientScript(visualExpression) {
  return '(' + createTickInspectTools.toString() + ')(' + visualExpression + ',' + MAX_OFFSET_SPLIT_TICKS + ')';
}

module.exports = { createTickInspectTools, clientScript };
