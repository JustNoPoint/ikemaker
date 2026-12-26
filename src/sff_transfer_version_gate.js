'use strict';

// Which SFF destinations a sprite Transfer may write. Every Transfer route asks this before it offers a
// confirmation and again before the built candidate is adopted. It reads only; nothing is converted or skipped.
const { resolvedSprite } = require('./sff_reader');
const { classifySffVersion } = require('./sff_version_profile');

const V1_DESTINATION = 'Choose an SFF v2 destination for sprite imports. SFF v1 is supported as a source.';
const V20_INDEXED_ONLY = 'SFF 2.0 only supports indexed sprites. Choose an SFF 2.1 destination or an indexed sprite.';
const UNCLEAR = 'This SFF does not state one clear version, so it cannot be written. Choose an SFF 2.1 destination.';

// Judged by the pixels that would be copied, so a linked sprite is judged by its payload. Unreadable is not indexed.
function indexed(archive, physicalIndex) {
  try {
    const payload = resolvedSprite(archive, archive.sprites[physicalIndex]);
    if (payload.format === 11 || payload.format === 12) return false;
    return payload.format === 10 || payload.colorDepth === 5 || payload.colorDepth === 8;
  } catch (_) { return false; }
}

// `items` are selections or resolved decisions. Returns why nothing may be written, or ''.
// `quickV20` is given only by Quick Transfer, whose 2.0 branch appends through the existing 2.0 writer.
function transferRefusal(sourceArchive, destinationArchive, items, { quickV20 = false } = {}) {
  const { header } = destinationArchive;
  if (header.legacy || header.version[0] === 1) return V1_DESTINATION;
  const major = header.version[0], minor = header.version[2], profile = classifySffVersion(destinationArchive);
  // Only a destination whose header states one clear version is written. A rebuild would otherwise replace
  // contradictory version bytes with 2.1 without saying so.
  if (profile.version === '2.1' && !profile.ambiguous) return '';
  if (profile.version !== '2.0' && !(major === 2 && minor === 0)) {
    return profile.ambiguous ? UNCLEAR : 'Apply needs an SFF 2.1 destination; this one is ' + major + '.' + minor + '.';
  }
  const truecolor = items.some(item => item.action !== 'skip' &&
    (item.paletteAction === 'convert-truecolor' || !indexed(sourceArchive, item.sourcePhysicalIndex ?? item.physicalIndex)));
  if (truecolor) return V20_INDEXED_ONLY;
  // Every other route (Transfer staging, Advanced Assembly) stays closed for 2.0.
  return quickV20 && profile.version === '2.0' && !profile.ambiguous ? '' : 'Apply needs an SFF 2.1 destination; this one is 2.0.';
}

function assertTransferAllowed(sourceArchive, destinationArchive, items, options) {
  const reason = transferRefusal(sourceArchive, destinationArchive, items, options);
  if (reason) throw Object.assign(new Error(reason), { transferRefusal: true });
}

// The same question of the two files as they are on disk now.
function assertTransferFiles(sourceFile, destinationFile, items, options) {
  const { readSff } = require('./sff_reader');
  assertTransferAllowed(readSff(sourceFile), readSff(destinationFile), items, options);
}

module.exports = { V1_DESTINATION, V20_INDEXED_ONLY, UNCLEAR, transferRefusal, assertTransferAllowed, assertTransferFiles };
