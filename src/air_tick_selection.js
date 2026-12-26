'use strict';

// Tick-domain selection helpers. Ticks are zero-based and inclusive; intervals are [start, end] pairs.
// No helper allocates one entry per tick: storage is proportional to segments and intervals.

// Self-contained factory. Everything it needs lives inside its closure so that clientScript() can
// serialize it into a browser script. It must not reference require, module, or any Node global.
function createTickSelectionTools() {
  const MESSAGE_LIMIT = 'AIR tick selection is outside the exact source prefix.';
  const TICK_ZOOM_LEVELS = Object.freeze([6, 12, 24]);
  // Authored AIR durations are loaded as signed 32-bit integers.
  const MAX_AUTHORED_DURATION = 2147483647;

  function fail(message) {
    throw new Error(message);
  }

  function buildTickIndex(action) {
    const frames = action && action.frames;
    if (!Array.isArray(frames)) fail('AIR tick index needs an action with a frames array.');
    const segments = [];
    let finiteTicks = 0;
    let heldFrameIndex = null;
    for (let frameIndex = 0; frameIndex < frames.length; frameIndex += 1) {
      const rawTime = frames[frameIndex] && frames[frameIndex].rawTime;
      if (!Number.isSafeInteger(rawTime)) fail('AIR element ' + (frameIndex + 1) + ' has a non-integer duration.');
      if (rawTime < -1) fail('AIR element ' + (frameIndex + 1) + ' has an unsupported negative duration.');
      if (rawTime === -1) {
        heldFrameIndex = frameIndex;
        break;
      }
      if (rawTime === 0) continue;
      const endExclusive = finiteTicks + rawTime;
      if (!Number.isSafeInteger(endExclusive)) fail('AIR tick count overflows safe integer range.');
      segments.push({ frameIndex, start: finiteTicks, endExclusive, duration: rawTime });
      finiteTicks = endExclusive;
    }
    return { segments, finiteTicks, heldFrameIndex };
  }

  function validIndex(index) {
    if (!index || !Array.isArray(index.segments) || !Number.isSafeInteger(index.finiteTicks)) fail('AIR tick index is missing.');
  }

  function canonicalTickIntervals(intervals, index) {
    validIndex(index);
    if (!Array.isArray(intervals)) fail('Tick intervals must be an array.');
    const copies = [];
    for (const pair of intervals) {
      if (!Array.isArray(pair) || pair.length !== 2 || !Number.isSafeInteger(pair[0]) || !Number.isSafeInteger(pair[1])) {
        fail('Tick intervals must be inclusive integer pairs.');
      }
      const start = pair[0], end = pair[1];
      if (end < start) fail('Tick intervals must not be reversed.');
      if (start < 0 || end >= index.finiteTicks) fail(MESSAGE_LIMIT);
      copies.push([start, end]);
    }
    copies.sort((left, right) => left[0] - right[0] || left[1] - right[1]);
    const merged = [];
    for (const [start, end] of copies) {
      const last = merged[merged.length - 1];
      if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
    }
    return merged;
  }

  function locateIndexedTick(index, tick) {
    validIndex(index);
    if (!Number.isSafeInteger(tick) || tick < 0 || tick >= index.finiteTicks) return null;
    const segments = index.segments;
    let low = 0, high = segments.length - 1, found = -1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      if (segments[middle].start <= tick) {
        found = middle;
        low = middle + 1;
      } else high = middle - 1;
    }
    if (found < 0) return null;
    const segment = segments[found];
    if (tick >= segment.endExclusive) return null;
    return { frameIndex: segment.frameIndex, offset: tick - segment.start, start: segment.start, duration: segment.duration };
  }

  function firstSegmentAtOrAfter(segments, frameIndex) {
    let low = 0, high = segments.length;
    while (low < high) {
      const middle = low + Math.floor((high - low) / 2);
      if (segments[middle].frameIndex < frameIndex) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  function validPlayhead(frameIndex, elapsed) {
    return Number.isSafeInteger(frameIndex) && frameIndex >= 0 && Number.isFinite(elapsed);
  }

  function sampledActionTick(segment, elapsed) {
    const offset = Math.max(0, Math.min(segment.duration - 1, Math.floor(elapsed)));
    return segment.start + offset;
  }

  function displayedActionTick(index, frameIndex, elapsed) {
    validIndex(index);
    if (!validPlayhead(frameIndex, elapsed) || !index.finiteTicks) return null;
    const segment = index.segments[firstSegmentAtOrAfter(index.segments, frameIndex)];
    return segment?.frameIndex === frameIndex ? sampledActionTick(segment, elapsed) : null;
  }

  function adjacentActionTick(index, frameIndex, elapsed, direction) {
    validIndex(index);
    if (!validPlayhead(frameIndex, elapsed) || (direction !== -1 && direction !== 1) || !index.finiteTicks ||
        (index.heldFrameIndex !== null && frameIndex > index.heldFrameIndex)) return null;

    const { segments } = index;
    const low = firstSegmentAtOrAfter(segments, frameIndex), segment = segments[low];
    if (segment?.frameIndex !== frameIndex) {
      return direction < 0 ? (low ? segments[low - 1].endExclusive - 1 : null) : (segment?.start ?? null);
    }
    const target = sampledActionTick(segment, elapsed) + direction;
    return target >= 0 && target < index.finiteTicks ? target : null;
  }

  function windowCells(index, pageStart, count, collapsed = new Set()) {
    validIndex(index);
    if (!Number.isSafeInteger(pageStart) || pageStart < 0 || pageStart > index.finiteTicks ||
        !Number.isSafeInteger(count) || count < 0 || count > TICK_ZOOM_LEVELS.at(-1)) fail('Invalid AIR tick window bounds.');
    const visibleCount = Math.min(count, index.finiteTicks - pageStart), windowEnd = pageStart + visibleCount;
    const spans = [], cells = [];
    for (let tick = pageStart; tick < windowEnd;) {
      const location = locateIndexedTick(index, tick);
      if (!location) fail('The AIR tick window does not match the exact source.');
      const { frameIndex, start, duration } = location, endExclusive = start + duration;
      const visibleEndExclusive = Math.min(windowEnd, endExclusive);
      spans.push({ frameIndex, start, endExclusive, duration, visibleStart: tick, visibleEndExclusive,
        continuedBefore: tick > start, continuedAfter: visibleEndExclusive < endExclusive });
      if (collapsed.has(frameIndex)) {
        cells.push({ kind: 'collapsed', frameIndex, tick, endExclusive: visibleEndExclusive, span: visibleEndExclusive - tick });
      } else {
        for (let at = tick; at < visibleEndExclusive; at++) {
          cells.push({ kind: 'tick', frameIndex, tick: at, offset: at - start, span: 1 });
        }
      }
      tick = visibleEndExclusive;
    }
    return { count: visibleCount, spans, cells };
  }

  function selectDurationScope(intervals, index, frameCount, whole) {
    validIndex(index);
    if (index.heldFrameIndex !== null && index.heldFrameIndex !== frameCount - 1) {
      fail(`Element ${index.heldFrameIndex + 1} has a nonterminal hold. Exact duration redistribution requires any hold to be the last element.`);
    }
    const chosen = canonicalTickIntervals(intervals, index), elements = [];
    let interval = 0, selectedTicks = 0;
    for (const segment of index.segments) {
      const { frameIndex, start, endExclusive } = segment;
      while (chosen[interval]?.[1] < start) interval++;
      while (chosen[interval]?.[0] < endExclusive) {
        const [first, last] = chosen[interval];
        if (whole && (first > start || last < endExclusive - 1)) {
          fail(`Select the whole element ${frameIndex + 1}, ticks ${start}–${endExclusive - 1} (0-based).`);
        }
        const from = Math.max(first, start), through = Math.min(last + 1, endExclusive);
        const run = whole ? segment : { frameIndex, start: from, endExclusive: through, duration: through - from };
        elements.push(run);
        selectedTicks += run.duration;
        if (last >= endExclusive - 1) break;
        interval++;
      }
    }
    if (elements.length < 2) fail(whole ? 'Select at least two whole positive-duration AIR elements.' : 'Select at least two selected tick runs across or within whole AIR elements.');
    return { intervals: chosen, elements, selectedTicks };
  }

  function selectWholeElements(intervals, index, frameCount) {
    return selectDurationScope(intervals, index, frameCount, true);
  }

  function selectTickRuns(intervals, index, frameCount) {
    return selectDurationScope(intervals, index, frameCount, false);
  }

  function balancedDurations({ elements, selectedTicks }) {
    const baseDuration = Math.floor(selectedTicks / elements.length), remainder = selectedTicks % elements.length;
    return {
      durations: elements.map((_, position) => baseDuration + Number(position < remainder)),
      allocation: { baseDuration, remainder, extraTickElements: elements.slice(0, remainder).map(item => item.frameIndex + 1) }
    };
  }

  function toggleTick(intervals, tick, index) {
    const canonical = canonicalTickIntervals(intervals, index);
    if (!Number.isSafeInteger(tick) || tick < 0 || tick >= index.finiteTicks) fail(MESSAGE_LIMIT);
    const covering = canonical.findIndex(([start, end]) => start <= tick && tick <= end);
    if (covering < 0) return canonicalTickIntervals([...canonical, [tick, tick]], index);
    const [start, end] = canonical[covering];
    const replacement = [];
    if (start <= tick - 1) replacement.push([start, tick - 1]);
    if (tick + 1 <= end) replacement.push([tick + 1, end]);
    return canonicalTickIntervals([...canonical.slice(0, covering), ...replacement, ...canonical.slice(covering + 1)], index);
  }

  return { buildTickIndex, canonicalTickIntervals, locateIndexedTick, displayedActionTick, adjacentActionTick, windowCells, selectWholeElements, selectTickRuns, balancedDurations, toggleTick, MAX_AUTHORED_DURATION, TICK_ZOOM_LEVELS };
}

const tools = createTickSelectionTools();

function clientScript() {
  return '(' + createTickSelectionTools.toString() + ')()';
}

module.exports = {
  buildTickIndex: tools.buildTickIndex,
  canonicalTickIntervals: tools.canonicalTickIntervals,
  locateIndexedTick: tools.locateIndexedTick,
  displayedActionTick: tools.displayedActionTick,
  adjacentActionTick: tools.adjacentActionTick,
  windowCells: tools.windowCells,
  selectWholeElements: tools.selectWholeElements,
  selectTickRuns: tools.selectTickRuns,
  balancedDurations: tools.balancedDurations,
  toggleTick: tools.toggleTick,
  MAX_AUTHORED_DURATION: tools.MAX_AUTHORED_DURATION,
  TICK_ZOOM_LEVELS: tools.TICK_ZOOM_LEVELS,
  createTickSelectionTools,
  clientScript,
};
