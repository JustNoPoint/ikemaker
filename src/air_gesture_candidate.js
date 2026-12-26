'use strict';

// Builds and checks the SFF half of a reviewed import, for review only. It uses the existing Transfer package and the
// sealed built-in SFF 2.1 writer inside a temporary folder that is removed again. No project file is written.
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { readSff, parseSffBuffer, paletteRgba } = require('./sff_reader');

const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
const slot = palette => palette.group + ',' + palette.number;

// Everything the original destination holds must still be there, in place, and each import must show the source.
function verify(bytes, plan) {
  const { source, destination, resolution } = plan;
  const { evidence, differences } = require('./air_gesture_sprites');
  const candidate = parseSffBuffer(bytes, 'prepared-candidate.sff');
  const fail = message => { throw new Error('The prepared SFF failed verification: ' + message + ' Nothing was written.'); };
  const imports = resolution.items.filter(item => item.action === 'copy');
  if (require('./air_quick_sprite_import').importTargetProblem(candidate)) fail('it is not SFF 2.1.');
  if (candidate.sprites.length !== destination.sprites.length + imports.length) fail('the sprite count is wrong.');
  destination.sprites.forEach((sprite, index) => {
    const after = candidate.sprites[index];
    if (slot(after) !== slot(sprite)) fail('original record #' + index + ' moved.');
    const changes = differences(evidence(destination, sprite), evidence(candidate, after));
    if (changes.length) fail('original record #' + index + ' (' + slot(sprite) + ') changed: ' + changes.join('; ') + '.');
    if ((sprite.dataSize === 0) !== (after.dataSize === 0) || (sprite.dataSize === 0 && sprite.link !== after.link)) fail('original record #' + index + ' link changed.');
  });
  destination.palettes.forEach((palette, index) => {
    const after = candidate.palettes[index];
    if (!after || slot(after) !== slot(palette) || JSON.stringify(paletteRgba(candidate, index)) !== JSON.stringify(paletteRgba(destination, index))) fail('original palette ' + slot(palette) + ' changed.');
  });
  const newSlots = new Set(imports.filter(item => item.paletteAction === 'import-source-palette').map(item => slot(item.destinationPaletteIndex)));
  if (candidate.palettes.length !== destination.palettes.length + newSlots.size) fail('the palette count is wrong.');
  imports.forEach((item, ordinal) => {
    const index = destination.sprites.length + ordinal, after = candidate.sprites[index], from = source.sprites[item.sourcePhysicalIndex];
    if (slot(after) !== item.destinationIdentity || candidate.sprites.filter(sprite => slot(sprite) === item.destinationIdentity).length !== 1) fail('import ' + item.destinationIdentity + ' is missing or repeated.');
    const expected = evidence(source, from), actual = evidence(candidate, after);
    // The palette ID is the reviewed one, checked below; everything else must equal the source.
    const changes = differences({ ...expected, paletteId: actual.paletteId }, actual);
    if (changes.length) fail('import ' + item.destinationIdentity + ' differs from the source: ' + changes.join('; ') + '.');
    if (expected.indexed) {
      const palette = item.paletteAction === 'import-source-palette' ? item.destinationPaletteIndex : destination.palettes[item.destinationPaletteIndex];
      if (actual.paletteId !== slot(palette)) fail('import ' + item.destinationIdentity + ' has palette ' + actual.paletteId + ' instead of the reviewed ' + slot(palette) + '.');
    }
  });
  return { originals: destination.sprites.length, originalPalettes: destination.palettes.length, imports: imports.length, newPalettes: newSlots.size };
}

// `plan` is the reviewed import plan (air_gesture_sprites). `current()` is re-checked after the only wait.
async function prepare(content, plan, current) {
  const { source, destination } = content;
  const stale = () => { if (!current()) throw new Error('A file or Viewer changed while preparing. Nothing was written. Cancel and drag again.'); };
  stale();
  if (!require('./sff_viewer').quickTransferDestinationClean(destination.sffPath)) throw new Error('Finish or discard the pending edits in the destination sprite Viewer first.');
  const sourceArchive = readSff(source.sffPath), destinationArchive = readSff(destination.sffPath);
  if (sha(sourceArchive.buffer) !== source.sffFingerprint || sha(destinationArchive.buffer) !== destination.sffFingerprint) throw new Error('An SFF changed since the review. Cancel and drag again.');
  const problem = require('./air_quick_sprite_import').importTargetProblem(destinationArchive);
  if (problem) throw new Error('Importing needs an SFF 2.1 destination; this one is ' + problem.replace(/^SFF /, '') + '. Nothing is upgraded.');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-air-candidate-'));
  try {
    const exact = { ...plan, source: sourceArchive, destination: destinationArchive };
    const prepared = await require('./sff_transfer_apply').prepareSffTransferBuild({ packageRoot: root, seed: plan.seed, analysis: plan.analysis,
      resolution: plan.resolution, sourceArchive, destinationArchive });
    stale();
    const { generated } = prepared;
    if (!require('./sff_commands').reviewedPhysicalBuiltInEligible(generated)) throw new Error('These sprites are outside what the built-in SFF 2.1 writer can preserve. Nothing was written.');
    const built = require('./sff_builtin_backend').createBuiltInReviewedPhysicalTransferCandidate(generated.specification, { executionRoot: generated.outputDirectory });
    const checked = verify(built.bytes, exact);
    stale();
    return Object.freeze({ bytes: built.bytes, sha: sha(built.bytes), ...checked });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const fileKey = filename => { const stat = fs.statSync(filename, { bigint: true }); return stat.ino ? stat.dev + ':' + stat.ino : fs.realpathSync.native(filename).toLowerCase(); };

module.exports = { prepare, verify, fileKey };
