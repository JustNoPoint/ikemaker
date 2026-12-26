'use strict';

// Classifies an SFF v2 archive as 2.0 or 2.1 from its own bytes.
// IKEMaker's built-in 2.0 RAW8 writer stores primary version 2.1.0.0 (bytes 12-15) like 2.1 files,
// and marks 2.0 only in the compatible-version bytes (24-27). Stock MUGEN 1.0 files carry 2.0 in both.
// The primary version alone therefore cannot decide the profile.
const PNG_FORMATS = new Set([10, 11, 12]);

function classifySffVersion(archive) {
  const version = archive?.header?.version;
  if (!Array.isArray(version) || version.length < 3) return { version: '?', ambiguous: true, evidence: [], reason: 'The SFF header has no readable version.' };
  const primaryMajor = Number(version[0]) || 0, primaryMinor = Number(version[2]) || 0;
  if (primaryMajor !== 2 || archive.header.legacy) return { version: `${primaryMajor}.${primaryMinor}`, ambiguous: false, evidence: ['primary version only'], reason: '' };
  const buffer = archive.buffer;
  if (!Buffer.isBuffer(buffer) || buffer.length < 28) return { version: '?', ambiguous: true, evidence: [], reason: 'The SFF v2 header is truncated.' };
  const compatibleMajor = buffer[27], compatibleMinor = buffer[25], compatibleRest = buffer[24] | buffer[26];
  const formats = new Set(archive.sprites.filter(sprite => sprite.dataSize !== 0).map(sprite => sprite.format));
  const hasPng = [...formats].some(format => PNG_FORMATS.has(format));
  const evidence = [`primary ${primaryMajor}.${primaryMinor}`, `compatible ${compatibleMajor}.${compatibleMinor}`, `sprite formats ${[...formats].sort((a, b) => a - b).join(',') || 'none'}`];
  const ambiguous = reason => ({ version: '?', ambiguous: true, evidence, reason: `${reason} Quick Write will not guess; use Advanced to review the archive.` });
  if (compatibleMajor !== 2 || compatibleRest !== 0 || ![0, 1].includes(compatibleMinor) || ![0, 1].includes(primaryMinor)) return ambiguous('The SFF header version bytes are not a recognized 2.0 or 2.1 combination.');
  if (primaryMinor === 0 && compatibleMinor === 1) return ambiguous('The primary version says 2.0 but the compatible version says 2.1.');
  if (hasPng && compatibleMinor === 0) return ambiguous('The header says SFF 2.0 compatible but a sprite uses a PNG encoding.');
  if (compatibleMinor === 0) return { version: '2.0', ambiguous: false, evidence, reason: '' };
  return { version: '2.1', ambiguous: false, evidence, reason: '' };
}

module.exports = { classifySffVersion };
