'use strict';
const { frameElementRanges, applyActionPatches, parseAir } = require('./air_preview_model');

function rewriteElementTime(value, ticks) {
  return value.replace(/(^[ \t]*-?\d+[ \t]*,[^,\r\n]*,[^,\r\n]*,[^,\r\n]*,[ \t]*)-?\d+/m, (_, prefix) => prefix + ticks);
}

// Structural splits share the same authored block and interpolation guards.
function segmentElementBlock(ownership, index, durations, eol, childText) {
  const block = ownership.blocks[index], frame = ownership.action.frames[index];
  if (!block || durations.length < 2 || durations.some(ticks => !Number.isSafeInteger(ticks) || ticks < 1) ||
      durations.reduce((total, ticks) => total + ticks, 0) !== frame.rawTime) throw Error('The split duration could not be verified.');
  const destination = index + 1 < ownership.blocks.length ? index + 1 : ownership.action.loopStart ?? 0;
  if (block.interpolation.length || ownership.blocks[destination]?.interpolation.length) throw Error('Splitting an interpolation boundary changes its timing curve. Remove or edit that interpolation in AIR Source first.');
  return durations.map((ticks, child) => {
    const original = childText ? childText(child) : block.text;
    const text = rewriteElementTime(child ? original.replace(/^[ \t]*LoopStart[^\r\n]*(?:\r\n|\n|$)/gim, '') : original, ticks);
    return child < durations.length - 1 && !/[\r\n]$/.test(text) ? text + eol : text;
  });
}

// A split repeats the exact authored drawing and explicit boxes, while keeping
// the original total duration and the original LoopStart on the first half.
function splitElementPatch(text, options) {
  const source = String(text), ownership = frameElementRanges(source, options.action), index = options.frameIndex;
  if (!Number.isSafeInteger(index) || !ownership.blocks[index]) throw Error('Choose an exact AIR element to split.');
  const frame = ownership.action.frames[index], block = ownership.blocks[index], first = options.firstTicks;
  if (!Number.isSafeInteger(frame.rawTime) || frame.rawTime < 2) throw Error('Split requires an element lasting at least two finite ticks.');
  if (!Number.isSafeInteger(first) || first < 1 || first >= frame.rawTime) throw Error('Choose a split tick between 1 and ' + (frame.rawTime - 1) + '.');
  const textParts = segmentElementBlock(ownership, index, [first, frame.rawTime - first], source.includes('\r\n') ? '\r\n' : '\n');
  const patch = { start: block.start, end: block.end, text: textParts.join(''), action: ownership.action.number, frameIndex: index };
  const next = parseAir(applyActionPatches(source, [patch])).find(item => item.number === ownership.action.number);
  if (next.frames.length !== ownership.action.frames.length + 1 || next.frames[index].rawTime + next.frames[index + 1].rawTime !== frame.rawTime) throw Error('The split duration could not be verified.');
  for (const child of next.frames.slice(index, index + 2)) {
    for (const key of ['group', 'index', 'x', 'y', 'flags', 'blend', 'scaleX', 'scaleY', 'angle', 'clsn1', 'clsn2']) {
      if (JSON.stringify(child[key]) !== JSON.stringify(frame[key])) throw Error('The split would change ' + key + '. Nothing was written.');
    }
  }
  return patch;
}
module.exports = { rewriteElementTime, segmentElementBlock, splitElementPatch };
