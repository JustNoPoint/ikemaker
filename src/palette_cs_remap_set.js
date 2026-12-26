'use strict';

const { createHash } = require('node:crypto');

const MAX_PAIRS = 100;
const SCHEMA = 'ikemaker.palette-remap-set';
const VERSION = 1;
const MAX_BYTES = 16 * 1024;

function hash(body) {
  return createHash('sha256').update(JSON.stringify(body)).digest('hex');
}

function normalizedName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  if (!name || Buffer.byteLength(name) > 100 || /[\x00-\x1f\x7f]/.test(name)) {
    throw Error('Name the remap set using 1 through 100 UTF-8 bytes without control characters.');
  }
  return name;
}

function validIndex(value) {
  return Number.isInteger(value) && value > 0 && value < 256;
}

function normalizePairs(pairs, allowTransparency = false) {
  if (!Array.isArray(pairs) || pairs.length > MAX_PAIRS) throw Error('Remap sets hold at most 100 pairs.');
  const seen = new Map();
  return Array.from(pairs, (pair, slot) => {
    if (pair === null) return null;
    if (!Array.isArray(pair) || pair.length !== 2 || !validIndex(pair[0]) ||
        !(validIndex(pair[1]) || allowTransparency === true && pair[1] === 0)) {
      throw Error('Pair ' + (slot + 1) + ' needs nonzero palette indexes. Index 0 is protected as a source and requires explicit removal as a destination.');
    }
    const [oldIndex, newIndex] = pair;
    if (seen.has(oldIndex) && seen.get(oldIndex) !== newIndex) {
      throw Error('Old index ' + oldIndex + ' has more than one remap destination.');
    }
    seen.set(oldIndex, newIndex);
    return [oldIndex, newIndex];
  });
}

function parsePairsCsv(text, allowTransparency = false) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_BYTES) throw Error('Remap CSV exceeds the size limit.');
  const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/).map((value, index) => [value.trim(), index + 1])
    .filter(([value]) => value);
  if (rows.length && /^old\s*,\s*new$/i.test(rows[0][0])) rows.shift();
  const pairs = rows.map(([value, line]) => {
    const fields = value.match(/^(\d{1,3})\s*,\s*(\d{1,3})$/);
    if (!fields) throw Error('Remap CSV line ' + line + ' must contain old,new numeric indexes.');
    return fields.slice(1).map(Number);
  });
  return normalizePairs(pairs, allowTransparency);
}

function compileRemap(pairs, allowTransparency = false) {
  const slots = normalizePairs(pairs, allowTransparency);
  const mapping = Uint8Array.from({ length: 256 }, (_, index) => index);
  for (const pair of slots) if (pair) mapping[pair[0]] = pair[1];
  return mapping;
}

function remapPlane(indices, pairs, allowTransparency = false) {
  if (!(indices instanceof Uint8Array)) throw Error('Remapping requires an exact indexed pixel plane.');
  const mapping = compileRemap(pairs, allowTransparency);
  const result = Buffer.alloc(indices.length);
  const present = new Uint8Array(256);
  let changedPixels = 0, transparentPixels = 0;
  indices.forEach((index, pixel) => {
    present[index] = 1;
    result[pixel] = mapping[index];
    if (index !== mapping[index]) {
      ++changedPixels;
      if (mapping[index] === 0) ++transparentPixels;
    }
  });
  const unusedOldIndexes = [...new Set(pairs.filter(pair => pair && !present[pair[0]]).map(pair => pair[0]))].sort((a, b) => a - b);
  return { indices: result, changedPixels, transparentPixels, unusedOldIndexes };
}

function namedRemapSet({ name, sourcePaletteHash, pairs, allowTransparency = false }) {
  if (!/^[a-f0-9]{64}$/.test(sourcePaletteHash || '')) throw Error('The remap source palette needs its exact SHA-256 fingerprint.');
  if (typeof allowTransparency !== 'boolean') throw Error('The removal setting must be explicit.');
  const body = { schema: SCHEMA, version: VERSION, name: normalizedName(name), sourcePaletteHash, allowTransparency,
    pairs: normalizePairs(pairs, allowTransparency) };
  return { ...body, sidecarHash: hash(body) };
}

function parseRemapSet(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_BYTES) throw Error('Remap sidecar exceeds the size limit.');
  const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  if (!input || input.schema !== SCHEMA || input.version !== VERSION || Object.keys(input).length !== 7) {
    throw Error('Unsupported remap sidecar.');
  }
  const exact = namedRemapSet(input);
  if (input.sidecarHash !== exact.sidecarHash) throw Error('Remap sidecar failed its integrity check.');
  return exact;
}

function browserFunctions() {
  return [`const MAX_PAIRS=${MAX_PAIRS},MAX_BYTES=${MAX_BYTES};`, validIndex, normalizePairs, parsePairsCsv, compileRemap]
    .map(value => String(value)).join('\n');
}

module.exports = { MAX_PAIRS, namedRemapSet, parseRemapSet, normalizePairs, parsePairsCsv, compileRemap, remapPlane, browserFunctions };
