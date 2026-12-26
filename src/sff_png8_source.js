'use strict';

const crypto = require('crypto');
const zlib = require('zlib');

const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
let crcTable;

function crc32(buffer) {
  if (!crcTable) crcTable = Array.from({ length: 256 }, (_, value) => {
    let crc = value;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    return crc >>> 0;
  });
  let crc = 0xffffffff;
  for (const value of buffer) crc = crcTable[(crc ^ value) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const name = Buffer.from(type, 'ascii'), result = Buffer.alloc(data.length + 12);
  result.writeUInt32BE(data.length, 0); name.copy(result, 4); data.copy(result, 8);
  result.writeUInt32BE(crc32(Buffer.concat([name, data])), data.length + 8);
  return result;
}

function paeth(a, b, c) {
  const estimate = a + b - c, da = Math.abs(estimate - a), db = Math.abs(estimate - b), dc = Math.abs(estimate - c);
  return da <= db && da <= dc ? a : db <= dc ? b : c;
}

function readIndexedPng8(buffer, options = {}) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 8 || !buffer.subarray(0, 8).equals(SIGNATURE)) throw new Error('Source sprite is not a PNG.');
  const maxPixels = Number(options.maxPixels || 100000000);
  let offset = 8, width = 0, height = 0, bitDepth = 8, palette = null, alpha = null, ended = false, sawIdat = false, sawIend = false;
  const idat = [];
  while (offset < buffer.length) {
    if (buffer.length - offset < 12) throw new Error('Source PNG has a truncated chunk header.');
    const size = buffer.readUInt32BE(offset), end = offset + size + 12;
    if (!Number.isSafeInteger(end) || end > buffer.length) throw new Error('Source PNG chunk exceeds the file.');
    const type = buffer.toString('latin1', offset + 4, offset + 8), data = buffer.subarray(offset + 8, offset + 8 + size);
    if (!/^[A-Za-z]{4}$/.test(type) || type[2] !== type[2].toUpperCase()) throw new Error('Source PNG has invalid chunk type bytes or a lowercase reserved type bit.');
    const storedCrc = buffer.readUInt32BE(offset + 8 + size), actualCrc = crc32(buffer.subarray(offset + 4, offset + 8 + size));
    if (storedCrc !== actualCrc) throw new Error(`Source PNG ${type} CRC is invalid.`);
    if (type === 'IHDR') {
      if (offset !== 8 || size !== 13 || width) throw new Error('Source PNG has an invalid IHDR.');
      width = data.readUInt32BE(0); height = data.readUInt32BE(4);
      if (!width || !height || width * height > maxPixels) throw new Error('Source PNG dimensions exceed the reviewed limit.');
      bitDepth = data[8];
      if (![1, 2, 4, 8].includes(bitDepth) || data[9] !== 3 || data[10] !== 0 || data[11] !== 0 || data[12] !== 0) throw new Error('Built-in SFF PNG8 requires noninterlaced indexed PNG input at bit depth 1, 2, 4 or 8.');
    } else if (type === 'PLTE') {
      if (!width || palette || sawIdat || size < 3 || size > 768 || size % 3) throw new Error('Source PNG must contain one PLTE of 1 to 256 colors before IDAT.');
      if (size / 3 > 2 ** bitDepth) throw new Error(`Source PNG PLTE has ${size / 3} colors, more than ${bitDepth}-bit pixels can address.`);
      palette = Buffer.from(data);
    } else if (type === 'tRNS') {
      if (!palette || sawIdat || alpha || size < 1 || size > palette.length / 3) throw new Error('Source PNG has an invalid tRNS chunk.');
      alpha = Buffer.from(data);
    } else if (type === 'IDAT') {
      if (!palette || ended) throw new Error('Source PNG IDAT chunks must be consecutive after PLTE.');
      sawIdat = true; idat.push(data);
    } else if (type === 'IEND') {
      if (!sawIdat || size !== 0) throw new Error('Source PNG has an invalid IEND.');
      sawIend = true;
      offset = end;
      if (offset !== buffer.length) throw new Error('Source PNG contains bytes after IEND.');
      break;
    } else {
      if (type[0] === type[0].toUpperCase()) throw new Error(`Source PNG contains an unsupported critical chunk: ${type}.`);
      if (sawIdat) ended = true;
    }
    offset = end;
  }
  if (!width || !palette || !sawIdat || !sawIend || offset !== buffer.length) throw new Error('Source PNG is missing required indexed chunks (IHDR, PLTE, IDAT, IEND).');
  const rowBytes = Math.ceil(width * bitDepth / 8);
  let raw;
  try { const compressed = Buffer.concat(idat), decoded = zlib.inflateSync(compressed, { info: true, maxOutputLength: height * (rowBytes + 1) + 1 }); if (decoded.engine.bytesWritten !== compressed.length) throw new Error('IDAT contains bytes after its zlib stream.'); raw = decoded.buffer; }
  catch (error) { throw new Error(`Source PNG pixel stream is invalid: ${error.message}`); }
  if (raw.length !== height * (rowBytes + 1)) throw new Error(`Source PNG decoded ${raw.length} scanline bytes; expected ${height * (rowBytes + 1)}.`);
  // PNG filters work on whole bytes (one-byte stride below 8 bits), so unfilter packed rows first, then unpack the indices exactly.
  const packed = Buffer.alloc(rowBytes * height);
  let source = 0;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[source++];
    if (filter > 4) throw new Error(`Source PNG row ${y} uses unsupported filter ${filter}.`);
    for (let x = 0; x < rowBytes; x += 1) {
      const at = y * rowBytes + x, encoded = raw[source++];
      const left = x ? packed[at - 1] : 0, up = y ? packed[at - rowBytes] : 0, upperLeft = x && y ? packed[at - rowBytes - 1] : 0;
      const predicted = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up : filter === 3 ? Math.floor((left + up) / 2) : paeth(left, up, upperLeft);
      packed[at] = (encoded + predicted) & 0xff;
    }
  }
  const indices = Buffer.alloc(width * height), mask = (1 << bitDepth) - 1, perByte = 8 / bitDepth;
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) indices[y * width + x] = (packed[y * rowBytes + Math.floor(x / perByte)] >> (8 - bitDepth - (x % perByte) * bitDepth)) & mask;
  // A short PLTE is valid. Pixel indices are never remapped; slots the file does not define are padded as opaque black
  // for callers that need 256 rows, and paletteEntries says how many slots the file really defined.
  const paletteEntries = palette.length / 3;
  for (let at = 0; at < indices.length; at += 1) if (indices[at] >= paletteEntries) throw new Error(`Source PNG pixel references palette index ${indices[at]} but its PLTE defines only ${paletteEntries} colors.`);
  const colors = Array.from({ length: 256 }, (_, index) => index < paletteEntries ? [palette[index * 3], palette[index * 3 + 1], palette[index * 3 + 2], alpha && index < alpha.length ? alpha[index] : 255] : [0, 0, 0, 255]);
  return { width, height, indices, decodedHash: crypto.createHash('sha256').update(indices).digest('hex'), colors, paletteEntries, bitDepth };
}

function repackIndexedAs8Bit(before) {
  // Lossless: same indices, same declared PLTE/tRNS, only the pixel packing changes (the SFF 2.1 PNG8 profile is 8-bit).
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(before.width, 0); ihdr.writeUInt32BE(before.height, 4); ihdr[8] = 8; ihdr[9] = 3;
  const raw = Buffer.alloc(before.height * (before.width + 1));
  for (let y = 0; y < before.height; y += 1) before.indices.copy(raw, y * (before.width + 1) + 1, y * before.width, (y + 1) * before.width);
  const alpha = before.colors.slice(0, before.paletteEntries).map(color => color[3]);
  const parts = [SIGNATURE, pngChunk('IHDR', ihdr), pngChunk('PLTE', Buffer.from(before.colors.slice(0, before.paletteEntries).flatMap(color => color.slice(0, 3))))];
  if (alpha.some(value => value !== 255)) parts.push(pngChunk('tRNS', Buffer.from(alpha)));
  parts.push(pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

function canonicalizeEmbeddedPng8(rawBuffer, options = {}) {
  const first = readIndexedPng8(rawBuffer, options), buffer = first.bitDepth === 8 ? rawBuffer : repackIndexedAs8Bit(first);
  const before = readIndexedPng8(buffer, options), chunks = [SIGNATURE];
  let offset = 8;
  while (offset < buffer.length) {
    const size = buffer.readUInt32BE(offset), end = offset + size + 12, type = buffer.toString('ascii', offset + 4, offset + 8);
    if (type === 'PLTE' && size < 768) {
      // Only the embedded 2.1 payload is padded to the strict 256-entry profile. The pixels were already checked against
      // the declared (short) palette by readIndexedPng8 above; the undefined slots are opaque black and no index uses them.
      chunks.push(pngChunk('PLTE', Buffer.concat([buffer.subarray(offset + 8, offset + 8 + size), Buffer.alloc(768 - size)])));
    } else if (type !== 'tRNS') chunks.push(buffer.subarray(offset, end));
    else {
      const alpha = buffer.subarray(offset + 8, offset + 8 + size);
      let retained = alpha.length;
      while (retained > 0 && alpha[retained - 1] === 255) retained -= 1;
      if (retained) chunks.push(pngChunk('tRNS', alpha.subarray(0, retained)));
    }
    offset = end;
  }
  const canonical = Buffer.concat(chunks), after = readIndexedPng8(canonical, options);
  if (first.decodedHash !== after.decodedHash || first.width !== after.width || first.height !== after.height || JSON.stringify(first.colors) !== JSON.stringify(after.colors) || before.width !== after.width || before.height !== after.height || before.decodedHash !== after.decodedHash || JSON.stringify(before.colors) !== JSON.stringify(after.colors)) throw new Error('Canonical PNG transparency compaction changed reviewed sprite semantics.');
  return canonical;
}

module.exports = { crc32, readIndexedPng8, canonicalizeEmbeddedPng8 };
