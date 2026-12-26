'use strict';

// Preserve tRNS transparency for 8-bit RGB (colour type 2) True Color sources.
//
// An RGB24 PNG may carry a tRNS chunk naming one exact RGB key that is fully
// transparent. decodePng honours it (alpha 0), but the True Color routes pick
// png24 / colorDepth 24 from the IHDR colour type alone. The v2.1 writer then
// keeps only RGB, so the keyed pixels become visible.
//
// These helpers decide, from the decoded pixels, whether a source needs RGBA
// storage. When it does, they derive a lossless RGBA PNG (colour type 6) for
// the reviewed build snapshot. The original file is never changed. Indexed,
// RGBA and RGB-without-keyed-pixels sources pass through untouched, so existing
// hashes, slots and certification evidence stay identical.

const crypto = require('crypto');
const { decodePng } = require('./palette_index_organizer_model');
const { rgbaPng } = require('./sff_reader');

const SIGNATURE = '89504e470d0a1a0a';
const KIND = 'lossless-rgb24-trns-to-rgba32';
const DEFAULT_LIMITS = Object.freeze({ maximumDimension: 65535, maximumPixels: 100000000 });
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

// Bounded chunk walk: IHDR fields and the raw tRNS payload only.
function pngHeader(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33 || buffer.subarray(0, 8).toString('hex') !== SIGNATURE || buffer.toString('ascii', 12, 16) !== 'IHDR') {
    throw Error('True Color transparency review requires a valid PNG.');
  }
  const header = { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), bitDepth: buffer[24], colorType: buffer[25], trns: null };
  for (let offset = 8; offset + 12 <= buffer.length;) {
    const length = buffer.readUInt32BE(offset), type = buffer.toString('ascii', offset + 4, offset + 8), end = offset + 12 + length;
    if (end > buffer.length) throw Error('PNG chunk exceeds the image bounds.');
    if (type === 'tRNS') header.trns = Buffer.from(buffer.subarray(offset + 8, offset + 8 + length));
    if (type === 'IDAT' || type === 'IEND') break; // tRNS must precede IDAT
    offset = end;
  }
  return header;
}

function rgbBytes(rgba) {
  const rgb = Buffer.alloc(rgba.length / 4 * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4) { rgb[j++] = rgba[i]; rgb[j++] = rgba[i + 1]; rgb[j++] = rgba[i + 2]; }
  return rgb;
}

// Pure inspection. For RGB24 it returns the storage the source actually needs:
// - no tRNS, or a tRNS key that matches no pixel → png24 with the legacy RGB decodedHash;
// - one or more keyed pixels → png32 with the RGBA decodedHash.
// Other colour types report applicable:false and must keep their existing route.
function inspectTruecolorTransparency(buffer, limits = DEFAULT_LIMITS) {
  const header = pngHeader(buffer);
  if (header.colorType !== 2) return Object.freeze({ applicable: false, colorType: header.colorType, bitDepth: header.bitDepth, reason: 'Only 8-bit RGB (colour type 2) sources use RGB24 True Color storage.' });
  if (header.bitDepth !== 8) return Object.freeze({ applicable: false, colorType: 2, bitDepth: header.bitDepth, reason: 'True Color intake accepts 8-bit RGB sources only.' });
  const decoded = decodePng(buffer, limits);
  if (decoded.width !== header.width || decoded.height !== header.height || decoded.rgba.length !== header.width * header.height * 4) throw Error('Decoded RGB PNG does not match its header.');
  let keyedPixels = 0;
  for (let at = 3; at < decoded.rgba.length; at += 4) if (decoded.rgba[at] === 0) keyedPixels++;
  const key = header.trns && header.trns.length >= 6 ? [header.trns.readUInt16BE(0), header.trns.readUInt16BE(2), header.trns.readUInt16BE(4)] : null;
  const preserve = keyedPixels > 0;
  return Object.freeze({
    applicable: true, colorType: 2, bitDepth: 8, width: header.width, height: header.height,
    hasTrns: Boolean(header.trns), key: key && Object.freeze(key), keyedPixels, preserve,
    colorDepth: preserve ? 32 : 24, format: preserve ? 'png32' : 'png24',
    decodedHash: sha256(preserve ? decoded.rgba : rgbBytes(decoded.rgba)),
    decoded
  });
}

// For the media-interchange plane path: the colour depth the decoded RGBA plane
// must keep for this source (24 only when no pixel is keyed transparent).
function truecolorColorDepth(buffer, limits = DEFAULT_LIMITS) {
  const header = pngHeader(buffer);
  if ([4, 6].includes(header.colorType)) return 32;
  const inspected = inspectTruecolorTransparency(buffer, limits);
  if (!inspected.applicable) throw Error(inspected.reason);
  return inspected.colorDepth;
}

// Snapshot normalization, same shape as normalizeSprMake2IndexedPng:
// { bytes, normalized, compatible, ... }. When normalized, `bytes` is a derived
// colour-type-6 PNG whose decoded RGBA exactly equals the source decode (keyed
// pixels alpha 0 with their RGB kept). The original bytes are returned untouched
// otherwise.
function normalizeTruecolorTransparency(buffer, limits = DEFAULT_LIMITS) {
  const inspected = inspectTruecolorTransparency(buffer, limits);
  const originalByteHash = sha256(buffer);
  if (!inspected.applicable || !inspected.preserve) {
    return Object.freeze({ bytes: buffer, normalized: false, compatible: true, applicable: inspected.applicable, originalByteHash,
      keyedPixels: inspected.keyedPixels || 0, hasTrns: Boolean(inspected.hasTrns), decodedHash: inspected.decodedHash || null,
      colorDepth: inspected.colorDepth || null, format: inspected.format || null });
  }
  const bytes = rgbaPng(inspected.width, inspected.height, inspected.decoded.rgba);
  const check = decodePng(bytes, limits);
  if (check.colorType !== 6 || check.bitDepth !== 8 || !check.rgba.equals(inspected.decoded.rgba)) throw Error('The RGBA snapshot did not reproduce the RGB source and its tRNS transparency exactly. Nothing was changed.');
  return Object.freeze({
    bytes, normalized: true, compatible: true, applicable: true, kind: KIND,
    originalByteHash, outputByteHash: sha256(bytes), decodedHash: inspected.decodedHash,
    keyedPixels: inspected.keyedPixels, key: inspected.key, colorDepth: 32, format: 'png32'
  });
}

module.exports = { KIND, inspectTruecolorTransparency, truecolorColorDepth, normalizeTruecolorTransparency };
