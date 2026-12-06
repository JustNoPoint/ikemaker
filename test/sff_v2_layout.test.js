'use strict';

// SFF v2 top-level layout audit and repair (src/sff_v2_layout.js).
// Expected values use an independent literal 512-byte standard header rather
// than the production HEADER_SIZE constant. Archives are small synthetic
// structural fixtures; they do not prove MUGEN or IKEMEN runtime behavior.

const assert = require('assert');
const crypto = require('crypto');
const zlib = require('zlib');
const { sffV2LayoutIssues, canonicalSffV2Layout, layoutRepairNotice } = require('../src/sff_v2_layout');
const { crc32, assertSffV21Png8 } = require('../src/sff_v21_strict_validator');

const STANDARD_HEADER = 512, COMPACT_HEADER = 64, SHIFT = STANDARD_HEADER - COMPACT_HEADER;
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');

function chunk(type, data) {
  const name = Buffer.from(type, 'ascii'), result = Buffer.alloc(data.length + 12);
  result.writeUInt32BE(data.length, 0); name.copy(result, 4); data.copy(result, 8);
  result.writeUInt32BE(crc32(Buffer.concat([name, data])), data.length + 8);
  return result;
}

function indexedPng(width, height, pixels) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 3;
  const plte = Buffer.alloc(768); for (let index = 0; index < 256; index += 1) { plte[index * 3] = index; plte[index * 3 + 1] = 255 - index; plte[index * 3 + 2] = index ^ 0x55; }
  const raw = Buffer.alloc(height * (width + 1));
  for (let y = 0; y < height; y += 1) pixels.copy(raw, y * (width + 1) + 1, y * width, (y + 1) * width);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('PLTE', plte), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// A standard-layout SFF v2.1 archive: one stored palette, one stored PNG8
// sprite and one sprite linked to it. Tables start right after the header.
function standardArchive() {
  const width = 3, height = 2, pixels = Buffer.from([0, 1, 2, 3, 4, 5]), png = indexedPng(width, height, pixels);
  const payload = Buffer.alloc(4 + png.length); payload.writeUInt32LE(width * height, 0); png.copy(payload, 4);
  const colors = Buffer.alloc(1024); for (let index = 0; index < 256; index += 1) colors.set([index, 255 - index, index ^ 0x55, index ? 255 : 0], index * 4);
  const paletteTable = STANDARD_HEADER, spriteTable = paletteTable + 16, literal = spriteTable + 56, literalData = Buffer.concat([colors, payload]);
  const buffer = Buffer.alloc(literal + literalData.length);
  Buffer.from('ElecbyteSpr\0', 'latin1').copy(buffer, 0); Buffer.from([0, 1, 0, 2]).copy(buffer, 12); Buffer.from([0, 1, 0, 2]).copy(buffer, 24);
  buffer.writeUInt32LE(spriteTable, 36); buffer.writeUInt32LE(2, 40); buffer.writeUInt32LE(paletteTable, 44); buffer.writeUInt32LE(1, 48);
  buffer.writeUInt32LE(literal, 52); buffer.writeUInt32LE(literalData.length, 56); buffer.writeUInt32LE(buffer.length, 60);
  buffer.writeUInt16LE(1, paletteTable); buffer.writeUInt16LE(1, paletteTable + 2); buffer.writeUInt16LE(256, paletteTable + 4); buffer.writeUInt32LE(0, paletteTable + 8); buffer.writeUInt32LE(1024, paletteTable + 12);
  const sprite = (at, number, axisX, axisY, link, dataOffset, dataSize) => {
    buffer.writeUInt16LE(10, at); buffer.writeUInt16LE(number, at + 2); buffer.writeUInt16LE(width, at + 4); buffer.writeUInt16LE(height, at + 6);
    buffer.writeInt16LE(axisX, at + 8); buffer.writeInt16LE(axisY, at + 10); buffer.writeUInt16LE(link, at + 12); buffer[at + 14] = 10; buffer[at + 15] = 8;
    buffer.writeUInt32LE(dataOffset, at + 16); buffer.writeUInt32LE(dataSize, at + 20); buffer.writeUInt16LE(0, at + 24); buffer.writeUInt16LE(0, at + 26);
  };
  sprite(spriteTable, 0, -2, 7, 0, 1024, payload.length);
  sprite(spriteTable + 28, 1, 1, -3, 0, 0, 0);
  literalData.copy(buffer, literal);
  return buffer;
}

// The historical compact layout: the same archive with bytes 64..511 removed
// and the four absolute offsets moved down by 448 (the palette table at 64).
function compactFrom(standard) {
  const compact = Buffer.concat([standard.subarray(0, COMPACT_HEADER), standard.subarray(STANDARD_HEADER)]);
  for (const offset of [36, 44, 52, 60]) compact.writeUInt32LE(standard.readUInt32LE(offset) - SHIFT, offset);
  return compact;
}

const withoutLocations = rows => rows.map(row => Object.fromEntries(Object.entries(row).filter(([key]) => !/offset|range|position/i.test(key))));
const codes = buffer => sffV2LayoutIssues(buffer).map(issue => issue.code).sort();

// 1. A standard layout is sound and returned untouched.
const standard = assertSffV21Png8(standardArchive()) && standardArchive();
assert.deepStrictEqual(codes(standard), [], 'a standard 512-byte layout has no layout issues');
const untouched = canonicalSffV2Layout(standard, 'standard.sff');
assert.strictEqual(untouched.buffer, standard, 'a sound archive is returned as the same buffer object');
assert.strictEqual(untouched.repaired, false);
assert.strictEqual(layoutRepairNotice(untouched), '', 'no repair notice is shown for a sound archive');

// 2. Existing behavior: the layout audit does not police comment-area bytes 76..511.
const commented = Buffer.from(standard); Buffer.from('reviewed comment', 'latin1').copy(commented, 100);
assert.deepStrictEqual(codes(commented), [], 'comment-area text is accepted by the layout audit (existing behavior)');
assert.strictEqual(canonicalSffV2Layout(commented).buffer, commented);

// 3. The historical compact layout is detected and repaired without changing values.
const compact = compactFrom(standard);
assert.strictEqual(compact.readUInt32LE(44), COMPACT_HEADER, 'the compact fixture places the palette table at byte 64');
assert.strictEqual(compact.readUInt32LE(64), 0x00010001, 'byte 64 of the compact layout is the first palette identity 1,1, which a standard reader takes as the TDATA length');
assert.deepStrictEqual(codes(compact), ['literal-data-in-header', 'palette-table-in-header', 'sprite-table-in-header', 'translated-data-out-of-range'], 'compact layout reports every table inside the header and the misread TDATA length');
const repaired = canonicalSffV2Layout(compact, 'compact.sff');
assert.strictEqual(repaired.repaired, true);
assert.deepStrictEqual(codes(repaired.buffer), [], 'the repaired archive has no remaining layout issues');
assert.strictEqual(repaired.buffer.length, compact.length + SHIFT, 'repair restores exactly the 448 missing header bytes');
assert.deepStrictEqual([44, 36, 52].map(offset => repaired.buffer.readUInt32LE(offset)), [STANDARD_HEADER, STANDARD_HEADER + 16, STANDARD_HEADER + 16 + 56], 'repaired tables and literal data follow the 512-byte header');
assert.strictEqual(repaired.buffer.readUInt32LE(64), 0, 'repaired translated-data length at byte 64 is zero');
const before = assertSffV21Png8(standard), after = assertSffV21Png8(repaired.buffer);
assert.deepStrictEqual(withoutLocations(after.sprites), withoutLocations(before.sprites), 'repair preserves every sprite identity, axis, link, palette and decoded pixel');
assert.deepStrictEqual(withoutLocations(after.palettes), withoutLocations(before.palettes), 'repair preserves every palette identity and color');
assert.strictEqual(sha256(repaired.buffer.subarray(repaired.buffer.readUInt32LE(52))), sha256(compact.subarray(compact.readUInt32LE(52))), 'literal-data payload bytes are unchanged');
assert.match(layoutRepairNotice(repaired), /standard 512-byte header\. No palette, sprite or image values changed\./);
assert.match(layoutRepairNotice(repaired), /palette-table-in-header/);
assert.deepStrictEqual(repaired.buffer, standard, 'repairing the compact projection reproduces the standard archive byte for byte');

// 4. A truncated empty compact archive becomes the canonical empty header.
const emptyCompact = Buffer.alloc(COMPACT_HEADER); Buffer.from('ElecbyteSpr\0', 'latin1').copy(emptyCompact, 0); Buffer.from([0, 1, 0, 2]).copy(emptyCompact, 12); Buffer.from([0, 1, 0, 2]).copy(emptyCompact, 24);
for (const offset of [36, 44, 52, 60]) emptyCompact.writeUInt32LE(COMPACT_HEADER, offset);
assert.deepStrictEqual(codes(emptyCompact), ['header-truncated']);
const emptyRepaired = canonicalSffV2Layout(emptyCompact);
assert.strictEqual(emptyRepaired.repaired, true);
assert.strictEqual(emptyRepaired.buffer.length, STANDARD_HEADER);
assert.deepStrictEqual([...emptyRepaired.buffer.subarray(12, 16)], [0, 1, 0, 2]); assert.deepStrictEqual([...emptyRepaired.buffer.subarray(24, 28)], [0, 1, 0, 2]);
assert.deepStrictEqual([36, 44, 52, 60].map(offset => emptyRepaired.buffer.readUInt32LE(offset)), [512, 512, 512, 512]);
assert.deepStrictEqual([40, 48, 56, 64].map(offset => emptyRepaired.buffer.readUInt32LE(offset)), [0, 0, 0, 0]);
assert.deepStrictEqual(codes(emptyRepaired.buffer), []);
const emptyV20 = Buffer.from(emptyCompact); Buffer.from([0, 0, 0, 2]).copy(emptyV20, 12);
assert.deepStrictEqual([...canonicalSffV2Layout(emptyV20).buffer.subarray(12, 16)], [0, 0, 0, 2], 'an empty v2.0 header keeps its v2.0 version');

// 5. The historical mislabeled 2.1 version bytes are reported and corrected on repair.
const mislabeled = Buffer.from(compact); Buffer.from([0, 0, 1, 2]).copy(mislabeled, 12); Buffer.from([0, 0, 1, 2]).copy(mislabeled, 24);
assert(codes(mislabeled).includes('version-mislabeled'));
const relabeled = canonicalSffV2Layout(mislabeled).buffer;
assert.deepStrictEqual([...relabeled.subarray(12, 16)], [0, 1, 0, 2]); assert.deepStrictEqual([...relabeled.subarray(24, 28)], [0, 1, 0, 2]);
assert.deepStrictEqual(codes(relabeled), []);

// 6. A compact archive that claims translated sprite data is refused, not guessed.
const translatedCompact = Buffer.from(compact); translatedCompact.writeUInt16LE(1, translatedCompact.readUInt32LE(36) + 26);
assert.throws(() => canonicalSffV2Layout(translatedCompact), /compact-header archive declares translated sprite data, so its TDATA length cannot be trusted/);

// 7. Translated-data ranges that do not fit the file are reported.
const translatedOverrun = Buffer.from(standard); translatedOverrun.writeUInt32LE(1, 64);
assert.deepStrictEqual(codes(translatedOverrun), ['translated-data-out-of-range'], 'a TDATA length past the end of the file is reported');

// 8. Non-v2 input is outside this audit.
assert.deepStrictEqual(sffV2LayoutIssues(Buffer.from('not an sff')), []);
const v1 = Buffer.from(standard); v1[15] = 1;
assert.deepStrictEqual(sffV2LayoutIssues(v1), [], 'SFF v1 headers are not audited by the v2 layout check');

console.log('SFF v2 layout audit detects compact, truncated, mislabeled and translated-data problems and repairs compact layouts without changing values');
