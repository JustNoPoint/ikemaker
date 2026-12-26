'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { paletteRgba, resolvedPalette } = require('./sff_reader');
const { readIndexedPng8 } = require('./sff_png8_source');
const { encodeIndexedPng } = require('./palette_indexed_png');

const PREDECESSOR_BASE_OWNERS = Symbol('validated predecessor Base source owners');

function exactPredecessorBase(previous, ready, archive, readSource, prepare, choice = null) {
  const first = ready[0].identity, predecessor = choice ? undefined : previous?.identity;
  const unavailable = reason => ({ first, predecessor, reason, ...(choice ? { blocked:true } : {}) });
  if (choice === 'image') return { first, reason:'Using the image palette as chosen.' };
  if (!choice && !previous) return unavailable('There is no earlier existing sprite in this archive.');
  if (!choice && previous.ambiguousPalette) return unavailable('Duplicate sprites with that ID disagree on their palette.');
  if (!choice && previous.sprite.colorDepth !== 8) return unavailable('That sprite does not use an indexed palette.');
  const palette = choice ? archive.palettes.find(row => row.group+','+row.number === choice) : archive.palettes[previous.sprite.paletteIndex];
  if (!palette) return unavailable(choice ? 'Palette '+choice+' is not available in this SFF.' : 'That sprite has no readable embedded palette.');
  const paletteId = palette.group+','+palette.number;
  if (archive.palettes.filter(row => row.group === palette.group && row.number === palette.number).length !== 1) {
    return unavailable('Palette '+paletteId+' occurs more than once.');
  }
  const owner = resolvedPalette(archive, palette.index);
  if (!owner) return unavailable('The embedded palette has no readable color table.');
  const entries = Math.min(256, owner.colors, Math.floor(owner.dataSize / 4));
  const colors = paletteRgba(archive, palette.index);
  const replacements = prepare ? new Map() : null;
  for (const row of ready) {
    const buffer = readSource(row.sourceId);
    const image = readIndexedPng8(buffer);
    for (const slot of new Set(image.indices)) {
      if (slot >= entries || !image.colors[slot].every((channel,at) => channel === colors[slot][at])) {
        return unavailable('Palette '+paletteId+' is not an exact RGBA match at used slot '+slot+'.');
      }
    }
    // Creator verifies the complete table. Normalize only the admitted copy and
    // retain the original index plane after proving all used RGBA entries agree.
    if (replacements && !image.colors.every((color,at) => color.every((channel,c) => channel === colors[at][c]))) {
      replacements.set(row.sourceId, encodeIndexedPng(image, image.indices, colors));
    }
  }
  const members = ready.map(row => [row.sourceId,row.identity]);
  const key = crypto.createHash('sha256').update(JSON.stringify([first, predecessor, paletteId, members])).digest('hex');
  return { first, predecessor, paletteId, key, ...(replacements ? { replacements, members } : {}) };
}

function preparePredecessorBase(admission, ids, base) {
  const admittedBuffers = admission.admittedBuffers.slice(), paths = admission.paths.slice();
  let directory;
  const dispose = () => { if (directory) fs.rmSync(directory, { recursive:true, force:true }); };
  try {
    for (let i = 0; i < ids.length; i++) {
      const bytes = base.replacements.get(ids[i]);
      if (!bytes) continue;
      directory ||= fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-predecessor-base-'));
      paths[i] = path.join(directory, 'base_'+i+'.png');
      fs.writeFileSync(paths[i], bytes, { flag:'wx' });
      admittedBuffers[i] = bytes;
    }
    // The reviewed package manifest must be identical when a refused import
    // retries with the same admitted originals and prepared bytes.
    const owners = admission.sourceProvenance.map((row,i) => crypto.createHash('sha256')
      .update(JSON.stringify([row.sourceFile,row.sourceByteHash]))
      .update(admittedBuffers[i]).digest('hex'));
    return { ...admission, paths, admittedBuffers, owners, palette:base.paletteId ? 'target:'+base.paletteId : 'image',
      paletteMode:base.paletteId ? 'target' : 'image', paletteId:base.paletteId || '', dispose };
  } catch (error) { dispose(); throw error; }
}

function prepareRunBases(admission, ids, runs, writerMode) {
  const sourceBytes = new Map(ids.map((id,index) => [id,admission.admittedBuffers[index]]));
  const replacements = new Map();
  for (const run of runs) {
    if (run.base.paletteId) {
      for (const [id, buffer] of run.base.replacements) replacements.set(id,buffer);
    } else {
      for (const member of run.members) {
        const image = require('./sff_exact_image_palette').exactImagePalette(sourceBytes.get(member.sourceId), { writerMode });
        replacements.set(member.sourceId,image.buffer);
      }
    }
  }
  return preparePredecessorBase(admission, ids, { replacements });
}

function assertPackagedBaseIds(specification, expected) {
  const palettes = new Map(specification.palettes.map(row => [row.entryId,row.group+','+row.number]));
  const identities = new Set(palettes.values());
  const actual = new Map(specification.sprites.map(row => [
    row.group+','+row.number, palettes.get(row.paletteId) || (identities.has(row.paletteId) ? row.paletteId : null)
  ]));
  const changed = [...expected].find(([id,palette]) => actual.get(id) !== palette);
  if (changed) throw Error('The packaged palette for '+changed[0]+' differs from reviewed '+changed[1]+' ('+(actual.get(changed[0]) || 'none')+'). Review the effective Base choices again.');
}

module.exports = { PREDECESSOR_BASE_OWNERS, exactPredecessorBase, preparePredecessorBase, prepareRunBases, assertPackagedBaseIds };
