'use strict';

// What the built, verified 2.1 candidate will show, compared with the source, stated row by row for the last
// confirmation. It reads bytes only; it decides nothing and writes nothing.
const sff = require('./sff_reader');

const idOf = row => row.group + ',' + row.number;
const indexed = sprite => [5, 8].includes(Number(sprite.colorDepth));

// The colors as displayed: SFF 1 and 2.0 take transparency from the index, 2.1 from the stored alpha.
function shownColors(archive, paletteIndex) {
  const colors = sff.paletteRgba(archive, paletteIndex);
  if (!colors) return null;
  const byIndex = archive.header.legacy || archive.header.version?.join('.') === '2.0.0.0';
  return byIndex ? colors.map(([r, g, b], index) => [r, g, b, index === 0 ? 0 : 255]) : colors;
}

// Only the indices the sprite uses count.
function compare(sourceArchive, sprite, candidateArchive, written) {
  if (!indexed(sprite)) return { state: 'truecolor' };
  if (!indexed(written)) return { state: 'converted' };
  const pixels = sff.spriteIndexPlane(sourceArchive, sprite).indices;
  if (!Buffer.from(pixels).equals(Buffer.from(sff.spriteIndexPlane(candidateArchive, written).indices))) throw new Error('The built copy of ' + idOf(sprite) + ' does not hold the source pixels. Nothing was written.');
  const from = shownColors(sourceArchive, sprite.paletteIndex), to = shownColors(candidateArchive, written.paletteIndex);
  if (!from || !to) throw new Error('The colors of ' + idOf(sprite) + ' could not be checked. Nothing was written.');
  const used = [...new Set(pixels)].sort((a, b) => a - b);
  let color = 0, alpha = 0, example = '';
  for (const index of used) {
    const a = from[index] || [0, 0, 0, 0], b = to[index] || [0, 0, 0, 0];
    const rgb = Boolean(a[3] || b[3]) && (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2]);
    if (rgb) color += 1;
    if (a[3] !== b[3]) alpha += 1;
    if (!example && (rgb || a[3] !== b[3])) example = 'index ' + index + ': ' + a.join(',') + ' → ' + b.join(',');
  }
  return { state: color || alpha ? 'changed' : 'same', used: used.length, color, alpha, example };
}

// One entry per reviewed item, in review order.
function describeTransferRows({ resolution, sourceArchive, destinationArchive }, specification, candidateBytes) {
  if (!candidateBytes) throw new Error('The built copy was not available to check. Nothing was written.');
  const candidate = sff.parseSffBuffer(candidateBytes, 'candidate.sff');
  const palette = index => { const entry = destinationArchive.palettes[index]; return entry ? idOf(entry) : '?'; };
  return resolution.items.map(item => {
    const sprite = sourceArchive.sprites[item.sourcePhysicalIndex];
    const name = idOf(sprite) + ' (source physical #' + sprite.index + ', ' + sprite.width + '×' + sprite.height + ')';
    if (item.action !== 'copy') return { id: item.id, name, skipped: true, changed: false, text: name + ' · skipped', colors: '' };
    const planned = (specification?.sprites || []).flatMap((row, index) => row?.source?.provenance?.sourceIdentity === item.id ? [index] : []);
    const written = candidate.sprites[planned[0]];
    if (planned.length !== 1 || !written || idOf(written) !== item.destinationIdentity) throw new Error('The built copy does not hold ' + item.destinationIdentity + ' on one exact physical row. Nothing was written.');
    const result = compare(sourceArchive, sprite, candidate, written);
    const sourcePalette = sourceArchive.palettes[sprite.paletteIndex], from = sourcePalette && indexed(sprite) ? idOf(sourcePalette) : '';
    const decision = item.paletteAction === 'import-source-palette' ? 'source palette ' + from + ' imported as ' + item.destinationPaletteIndex.group + ',' + item.destinationPaletteIndex.number
      : item.paletteAction === 'map-existing-palette' ? 'source palette ' + from + ' → destination palette ' + palette(item.destinationPaletteIndex) + ', mapped by you'
      : item.paletteAction === 'reuse-compatible' ? 'source palette ' + from + ' → destination palette ' + palette(item.destinationPaletteIndex) + ' (matching colors)'
      : item.paletteAction === 'convert-truecolor' ? 'converted to true color' : 'true color, no palette';
    const where = (item.identityAction === 'replace-existing' ? 'replaces' : 'new') + ' destination physical #' + planned[0];
    const id = { 'manual-identity': 'ID entered by you', 'add-next-free': 'next free ID', 'replace-existing': 'replacing the existing ID', 'preserve-identity': 'same ID as the source' }[item.identityAction] || item.identityAction;
    const colors = result.state === 'same' ? 'used colors and alpha match the source'
      : result.state === 'changed' ? 'COLOR CHANGE: of ' + result.used + ' used colors, ' + result.color + ' differ in color and ' + result.alpha + ' in alpha (' + result.example + ')'
      : result.state === 'converted' ? 'COLOR CHECK: converted to true color, not compared' : 'true color pixels, no palette to compare';
    return { id: item.id, name, skipped: false, changed: result.state === 'changed', destinationPhysicalIndex: planned[0], arrow: idOf(sprite) + ' → ' + item.destinationIdentity + ' (source physical #' + sprite.index + ')',
      colors, text: name + ' → ' + item.destinationIdentity + ' · ' + where + '\n    ' + id + ' · axis ' + sprite.axisX + ',' + sprite.axisY + ' · ' + decision + '\n    ' + colors };
  });
}

// Stated above the rows, so that a change is seen even when rows are cut short.
function colorWarning(rows) {
  const changed = rows.filter(row => row.changed);
  if (!changed.length) return '';
  const named = changed.slice(0, 12).map(row => row.arrow).join('; ') + (changed.length > 12 ? '; … and ' + (changed.length - 12) + ' more' : '');
  return 'WARNING: ' + changed.length + ' sprite(s) will NOT keep the source colors or alpha: ' + named + '. Cancel and review again unless you chose this.';
}

module.exports = { describeTransferRows, colorWarning };
