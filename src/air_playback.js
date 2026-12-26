'use strict';

// Keep this factory self-contained: the same timing rules run in both webviews.
function runtime() {
  const PREVIEW_RATES = Object.freeze([0.25, 0.5, 1, 2]);
  function duration(frame, index, count) {
    const value = Number(frame.rawTime ?? frame.time);
    if (value === -1 && index === count - 1) return Infinity;
    return Number.isFinite(value) ? Math.max(0, value) : 0;
  }
  function loopStart(action) {
    return Math.max(0, Math.min(action.frames.length - 1, Math.floor(Number(action.loopStart) || 0)));
  }
  function step(action, index) {
    const count = action.frames.length;
    if (!count) return { index: -1, duration: Infinity, nextIndex: -1 };
    let current = Math.max(0, Math.min(count - 1, Math.floor(Number(index) || 0)));
    const visited = new Set();
    while (!visited.has(current)) {
      visited.add(current);
      const ticks = duration(action.frames[current], current, count);
      const nextIndex = current + 1 < count ? current + 1 : loopStart(action);
      if (ticks > 0) return { index: current, duration: ticks, nextIndex };
      current = nextIndex;
    }
    // An action/loop with no displayed duration must not create a timer spin.
    return { index: count - 1, duration: Infinity, nextIndex: count - 1 };
  }
  function locate(action, tick) {
    const count = action.frames.length;
    if (!count) return { index: -1, elapsed: 0 };
    const value = Number(tick);
    let remaining = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
    const durations = action.frames.map((frame, index) => duration(frame, index, count));
    for (let index = 0; index < count; index++) {
      if (remaining < durations[index]) return { index, elapsed: remaining };
      remaining -= durations[index];
    }
    const start = loopStart(action), total = durations.slice(start).reduce((sum, ticks) => sum + ticks, 0);
    if (!total) return { index: count - 1, elapsed: 0 };
    remaining %= total;
    for (let index = start; index < count; index++) {
      if (remaining < durations[index]) return { index, elapsed: remaining };
      remaining -= durations[index];
    }
    return { index: count - 1, elapsed: 0 };
  }
  // Relative comparisons follow the playback traversal; a pin always counts
  // from the first displayed tick of the action (tick 1 in the UI).
  function onionTick(action, index, elapsed, mode, pinnedTick, wrapped = false) {
    const frames = action?.frames;
    if (!frames?.length || !Number.isInteger(index) || !frames[index]) return null;
    if (mode === 'pinned') {
      if (!Number.isSafeInteger(pinnedTick) || pinnedTick < 1) return null;
      const pose = locate(action, pinnedTick - 1);
      return duration(frames[pose.index], pose.index, frames.length) > 0 ? pose : null;
    }
    if (mode !== 'next' && mode !== 'previous') return null;
    const count = frames.length;
    const ticks = duration(frames[index], index, count);
    const current = Math.min(Math.max(0, ticks - 1), Math.max(0, Math.floor(elapsed) || 0));
    if (mode === 'next') {
      if (current + 1 < ticks) return { index, elapsed: current + 1 };
      const next = step(action, index + 1 < count ? index + 1 : loopStart(action));
      return duration(frames[next.index], next.index, count) > 0 ? { index: next.index, elapsed: 0 } : null;
    }
    if (current > 0) return { index, elapsed: current - 1 };
    const start = wrapped ? loopStart(action) : 0;
    let cursor = index;
    for (let visited = 0; visited < count; visited++) {
      if (cursor <= start && !wrapped) return null;
      cursor = cursor <= start ? count - 1 : cursor - 1;
      const length = duration(frames[cursor], cursor, count);
      if (length > 0) return { index: cursor, elapsed: Number.isFinite(length) ? length - 1 : 0 };
    }
    return null;
  }
  function frameAt(action, tick) { return locate(action, tick).index; }

  // Move from a displayed index using the clock's fractional local elapsed.
  // After the initial tail, reduce complete repeat cycles without visiting each one.
  function advance(action, index, elapsed) {
    const frames = action?.frames;
    if (!frames?.length || !Number.isSafeInteger(index) || !frames[index] ||
        typeof elapsed !== 'number' || !Number.isFinite(elapsed) || elapsed < 0) return null;
    const count = frames.length;
    for (let at = index; at < count; at++) {
      const length = duration(frames[at], at, count);
      if (length === Infinity) return { index: at, elapsed: 0, duration: length };
      if (elapsed < length) return { index: at, elapsed, duration: length };
      elapsed -= length;
    }
    const start = loopStart(action);
    let repeatLength = 0;
    for (let at = start; at < count; at++) repeatLength += duration(frames[at], at, count);
    if (repeatLength > 0) {
      elapsed %= repeatLength;
      for (let at = start; at < count; at++) {
        const length = duration(frames[at], at, count);
        if (elapsed < length) return { index: at, elapsed, duration: length };
        elapsed -= length;
      }
    }
    return { index: count - 1, elapsed: 0, duration: Infinity };
  }

  // Preview coordinates are independent of the finite authored edit selection.
  // A virtual hold advances preview time without adding any editable Action ticks.
  function buildPreviewPlan(action, { mode = 'authored', range = null, holdTicks = null } = {}) {
    const frames = action?.frames;
    if (!Array.isArray(frames) || !frames.length) throw new Error('Choose an Action with elements to preview.');
    if (!['authored', 'once', 'repeat'].includes(mode)) throw new Error('Choose Authored, Once, or Repeat playback.');
    if (range !== null && mode === 'authored') throw new Error('A preview range uses Once or Repeat playback.');
    const rows = [], segments = [];
    let finite = 0, finiteEditEnd = null, holdIndex = null;
    for (let index = 0; index < frames.length; index++) {
      const frame = frames[index], length = duration(frame, index, frames.length);
      const authored = Number(frame.rawTime ?? frame.time);
      if (authored === -1 && finiteEditEnd === null) finiteEditEnd = finite;
      if (range !== null && finiteEditEnd === null && (!Number.isSafeInteger(authored) || authored < 0)) {
        throw new Error('The finite Action tick prefix contains an invalid duration.');
      }
      if (length === Infinity) holdIndex = index;
      else if (!Number.isSafeInteger(length) || !Number.isSafeInteger(finite + length)) {
        throw new Error('The Action preview duration exceeds the exact tick limit.');
      }
      const end = length === Infinity ? Infinity : finite + length;
      const row = Object.freeze({ index, start: finite, end });
      rows.push(row);
      if (length > 0 && length !== Infinity) segments.push(row);
      if (length !== Infinity) finite = end;
    }
    let start = 0, endExclusive = finite, lastHold = holdIndex;
    if (range !== null) {
      const { start: first, end: last } = range;
      if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 0 ||
          last < first || last >= (finiteEditEnd ?? finite)) {
        throw new Error('Enter a valid inclusive range within the finite Action ticks.');
      }
      start = first;
      endExclusive = last + 1;
      lastHold = null;
    }
    if (holdTicks !== null &&
        (lastHold === null || !Number.isSafeInteger(holdTicks) || holdTicks <= 0 ||
         !Number.isSafeInteger(finite + holdTicks))) {
      throw new Error('Use a positive whole hold limit within the exact tick limit on a full Action with a terminal hold.');
    }
    if (lastHold !== null) endExclusive = holdTicks === null ? Infinity : finite + holdTicks;
    const loop = mode === 'repeat' ? start :
      mode === 'authored' && lastHold === null ? rows[loopStart(action)].start : null;
    const repeatStart = Number.isFinite(endExclusive) && loop !== null && loop < endExclusive ? loop : null;
    return Object.freeze({ mode, start, endExclusive, repeatStart, holdIndex: lastHold, holdStart: finite,
      rows: Object.freeze(rows), segments: Object.freeze(segments),
      staticTail: !endExclusive || mode === 'authored' && loop === endExclusive });
  }

  function previewOrigin(plan, frameIndex, offset) {
    if (!Number.isSafeInteger(frameIndex) || !Number.isFinite(offset) || offset < 0) return plan.start;
    const row = plan.rows[frameIndex];
    if (frameIndex === plan.holdIndex) return plan.holdStart;
    if (!row || offset >= row.end - row.start) return plan.start;
    const point = row.start + offset;
    return point >= plan.start && point < plan.endExclusive ? point : plan.start;
  }

  function previewRow(segments, point) {
    let low = 0, high = segments.length;
    while (low < high) {
      const middle = low + Math.floor((high - low) / 2);
      if (segments[middle].end <= point) low = middle + 1;
      else high = middle;
    }
    return segments[low];
  }

  function previewPosition(plan, origin, elapsedTicks) {
    if (!plan || !Number.isFinite(origin) || origin < plan.start ||
        origin >= plan.endExclusive && !(plan.staticTail && !plan.endExclusive && origin === 0) ||
        !Number.isFinite(elapsedTicks) || elapsedTicks < 0) return null;
    const firstLength = plan.endExclusive - origin;
    let previewElapsed = elapsedTicks, repeatOrdinal = 0, from = origin, elapsed = elapsedTicks, ended = false;
    if (elapsedTicks >= firstLength) {
      if (plan.repeatStart !== null) {
        const repeatLength = plan.endExclusive - plan.repeatStart;
        const rest = elapsedTicks - firstLength;
        repeatOrdinal = 1 + Math.floor(rest / repeatLength);
        from = plan.repeatStart;
        elapsed = rest % repeatLength;
      } else {
        previewElapsed = firstLength;
        ended = !plan.staticTail || plan.mode === 'once';
        elapsed = firstLength;
      }
    }
    const result = { phase: repeatOrdinal ? 'repeat' : 'initial', repeatOrdinal, previewElapsed, ended };
    if (plan.holdIndex !== null && elapsed >= plan.holdStart - from) {
      return { ...result, index: plan.holdIndex, offset: 0, actionTick: null,
        holdElapsed: elapsed - (plan.holdStart - from),
        remaining: ended ? Infinity : plan.endExclusive - from - elapsed };
    }
    if (plan.staticTail && previewElapsed === firstLength) {
      return { ...result, index: plan.rows.length - 1, offset: 0,
        actionTick: null, holdElapsed: null, remaining: Infinity };
    }
    const point = ended ? plan.endExclusive - 1 : from + elapsed;
    const row = previewRow(plan.segments, point);
    return row ? { ...result, index: row.index, offset: point - row.start, actionTick: Math.floor(point),
      holdElapsed: null, remaining: ended ? Infinity : Math.min(row.end, plan.endExclusive) - point } : null;
  }

  function createClock(now = () => performance.now()) {
    let action, index = -1, ticks = 0, running = false, started = now();
    let rate = 1, preview = null;
    const elapsedAt = time => ticks + (running ? Math.max(0, time - started) * 60 * rate / 1000 : 0);
    function anchor(nextAction, nextIndex, offset, nextRunning, time) {
      action = nextAction; index = nextIndex; ticks = offset; running = nextRunning; started = time;
    }
    function displayedPreview(time) {
      if (!preview) return null;
      const point = previewPosition(preview.plan, preview.origin, elapsedAt(time));
      // A pending boundary belongs to the scheduler. The canvas and claims
      // continue referring to the last real frame until it is presented.
      return point && point.index === index && (!point.ended || preview.point.ended) ? point : preview.point;
    }
    return {
      sync(nextAction, nextIndex, nextRunning, reset = false) {
        const time = now();
        const changed = reset || action !== nextAction || index !== nextIndex;
        if (changed) preview = null;
        const offset = changed ? 0 : elapsedAt(time);
        anchor(nextAction, nextIndex, offset, nextRunning, time);
      },
      rate() { return rate; },
      setRate(nextRate) {
        if (!PREVIEW_RATES.includes(nextRate)) return false;
        if (nextRate !== rate) {
          const time = now();
          ticks = elapsedAt(time);
          started = time;
          rate = nextRate;
        }
        return true;
      },
      rebase(nextAction, nextIndex, offset, nextRunning) {
        const frames = nextAction?.frames;
        if (!Number.isSafeInteger(nextIndex) || !frames?.[nextIndex] || !Number.isFinite(offset) ||
            offset < 0 || typeof nextRunning !== 'boolean') return false;
        const length = duration(frames[nextIndex], nextIndex, frames.length);
        if (offset >= length || length === Infinity && offset !== 0) return false;
        preview = null;
        anchor(nextAction, nextIndex, offset, nextRunning, now());
        return true;
      },
      playPreview(nextAction, nextIndex, plan) {
        const time = now(), current = displayedPreview(time);
        if (action === nextAction && index === nextIndex && preview?.plan === plan && !current.ended) {
          anchor(action, index, elapsedAt(time), true, time);
          return current;
        }
        const restarting = preview?.plan === plan && current?.ended;
        const offset = action === nextAction && index === nextIndex ? current?.offset ?? elapsedAt(time) : 0;
        const origin = restarting ? plan.start : previewOrigin(plan, nextIndex, offset);
        const point = previewPosition(plan, origin, 0);
        if (!point) return null;
        preview = { plan, origin, point };
        anchor(nextAction, point.index, 0, true, time);
        return point;
      },
      clearPreview() {
        if (!preview) return;
        const time = now(), offset = displayedPreview(time).offset;
        preview = null;
        anchor(action, index, offset, running, time);
      },
      previewProgress() { return preview ? displayedPreview(now()) : null; },
      settle(keepRunning = true) {
        if (!running) return null;
        const time = now();
        const elapsed = elapsedAt(time);
        if (preview) {
          const point = previewPosition(preview.plan, preview.origin, elapsed);
          if (point) {
            preview.point = point;
            anchor(action, point.index, point.previewElapsed, keepRunning && !point.ended, time);
          }
          return point;
        }
        const position = advance(action, index, elapsed);
        if (position && (!keepRunning || position.index !== index || position.elapsed !== elapsed)) {
          anchor(action, position.index, position.elapsed, keepRunning, time);
        }
        return position;
      },
      seek(nextAction, nextIndex, offset, snapPreview = false) {
        const duration = nextAction?.frames?.[nextIndex]?.rawTime;
        if (!Number.isSafeInteger(nextIndex) || nextIndex < 0 || !Number.isSafeInteger(duration) ||
            !Number.isSafeInteger(offset) || offset < 0 || offset >= duration) return false;
        const time = now();
        if (snapPreview && preview && action === nextAction && index === nextIndex && !running) {
          const point = displayedPreview(time);
          if (!point.ended && Math.floor(point.offset) === offset) {
            const snappedElapsed = ticks - (point.offset - offset);
            const elapsed = Math.max(0, snappedElapsed);
            const origin = preview.origin + Math.min(0, snappedElapsed);
            const snapped = previewPosition(preview.plan, origin, elapsed);
            if (snapped?.index === nextIndex && snapped.actionTick === point.actionTick) {
              preview.origin = origin;
              preview.point = snapped;
              anchor(nextAction, nextIndex, elapsed, false, time);
              return true;
            }
          }
        }
        preview = null;
        anchor(nextAction, nextIndex, offset, false, time);
        return true;
      },
      elapsed() {
        const time = now();
        return preview ? displayedPreview(time).offset : elapsedAt(time);
      }
    };
  }
  return { duration, step, locate, onionTick, frameAt, advance, buildPreviewPlan, previewOrigin, previewPosition, createClock, PREVIEW_RATES };
}

module.exports = { runtime, ...runtime() };
