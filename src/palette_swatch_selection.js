'use strict';

// Palette identities stay separate even when two slots have identical RGBA.
function invertSwatchIndexes(indexes) {
  const selected = new Set(indexes);
  return Array.from({length:255}, (_, n) => n + 1).filter(index => !selected.has(index));
}
function visibleSwatchIndexes(indices, rgba, indexMap) {
  if (rgba.length !== indices.length * 4 || indexMap.length !== 256) throw Error('The visible sprite is not ready for exact palette selection.');
  const used = new Set();
  for (let pixel = 0; pixel < indices.length; pixel++) {
    if (rgba[pixel * 4 + 3] === 0) continue;
    const stored = indices[pixel];
    if (!Number.isInteger(stored) || stored < 0 || stored > 255) throw Error('Some visible layer colors have no exact palette index. Resolve the layer blend before selecting its swatches.');
    const index = indexMap[stored];
    if (!Number.isInteger(index) || index < 0 || index > 255) throw Error('The preview palette mapping is unavailable.');
    if (index !== 0) used.add(index);
  }
  return [...used].sort((a,b) => a-b);
}
function mappedLockedSwatchIndexes(lockedIndexes, indexMap) {
  const locked = new Set([0]);
  for (const index of lockedIndexes) {
    if (!Number.isInteger(index) || index < 0 || index > 255) continue;
    locked.add(indexMap[index]);
  }
  return locked;
}
function fillSwatchRgb(colors, indexes, color, lockedIndexes = []) {
  if (!Array.isArray(colors) || colors.length !== 256 || !Array.isArray(color) || color.length < 3 || color.slice(0,3).some(v => !Number.isInteger(v) || v < 0 || v > 255)) throw Error('Choose a valid working color.');
  const locked = new Set([0, ...lockedIndexes]), output = colors.map(row => row.slice());
  const changed = [];
  for (const index of new Set(indexes)) {
    if (!Number.isInteger(index) || index < 0 || index > 255) throw Error('The swatch selection is invalid.');
    if (locked.has(index)) continue;
    if (output[index].slice(0,3).some((value, channel) => value !== color[channel])) changed.push(index);
    output[index] = [...color.slice(0,3), output[index][3]];
  }
  return {colors:output, changed};
}
module.exports = {invertSwatchIndexes, visibleSwatchIndexes, fillSwatchRgb, mappedLockedSwatchIndexes};
