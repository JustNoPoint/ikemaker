'use strict';

const { createHash } = require('node:crypto');

const LIMITS = Object.freeze({
  sourceBytes: 32 * 1024 * 1024, width: 1920, height: 1080, sourceFrames: 600,
  sourcePixels: 24_000_000, outputPixels: 320_000_000, previewPixels:64_000_000, durationMs: 60_000, outputBytes: 128 * 1024 * 1024
});

function inspectGifBytes(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 14 || bytes.length > LIMITS.sourceBytes ||
      !/^GIF8[79]a$/.test(bytes.toString('ascii',0,6))) throw Error('Choose a valid GIF no larger than 32 MiB.');
  const width = bytes.readUInt16LE(6), height = bytes.readUInt16LE(8);
  if (!width || !height || width > LIMITS.width || height > LIMITS.height) throw Error('GIF canvas must fit 1920 × 1080 pixels.');
  let offset = 13, loopCount = null, control = null;
  const frames = [];
  const take = count => {
    if (count > bytes.length - offset) throw Error('GIF ended before its declared blocks or trailer.');
    const start = offset;
    offset += count;
    return start;
  };
  const byte = () => bytes[take(1)];
  const skipTable = packed => { if (packed & 128) take(3 * (2 << (packed & 7))); };
  const blocks = () => { for (let size = byte(); size; size = byte()) take(size); };
  const globalColorTable = Boolean(bytes[10] & 128);
  skipTable(bytes[10]);
  for (;;) {
    const marker = byte();
    if (marker === 0x3b) break;
    if (marker === 0x21) {
      const label = byte();
      if (label === 0xf9) {
        if (control || byte() !== 4) throw Error('GIF graphic control block is invalid or repeated.');
        const start = take(4), packed = bytes[start], disposal = (packed >> 2) & 7;
        if (disposal > 3 || byte() !== 0) throw Error('GIF uses an unsupported disposal or invalid graphic control block.');
        control = { delayCs:bytes.readUInt16LE(start + 1), disposal, transparentIndex:packed & 1 ? bytes[start + 3] : null };
      } else if (label === 0xff) {
        const length = byte(), start = take(length);
        const recognized = length === 11 && ['NETSCAPE2.0','ANIMEXTS1.0'].includes(bytes.toString('ascii',start,start+length));
        if (recognized) {
          for (let size = byte(); size; size = byte()) {
            const payload = take(size);
            if (bytes[payload] !== 1) continue;
            if (size !== 3) throw Error('GIF loop extension is malformed.');
            const count = bytes.readUInt16LE(payload+1);
            if (loopCount !== null && loopCount !== count) throw Error('GIF has conflicting loop metadata.');
            loopCount = count;
          }
        } else if (length) blocks();
      } else if (label === 0x01) throw Error('GIF plain-text graphics are not supported by the conversion preview.');
      else blocks();
      continue;
    }
    if (marker !== 0x2c) throw Error('GIF contains an unexpected block marker.');
    const position = take(9), packed = bytes[position + 8];
    const [x,y,w,h] = [0,2,4,6].map(delta => bytes.readUInt16LE(position+delta));
    if (!w || !h || x + w > width || y + h > height || (!globalColorTable && !(packed & 128))) {
      throw Error('GIF frame exceeds its reviewed canvas or has no color table.');
    }
    skipTable(packed);
    const codeSize = byte();
    if (codeSize < 2 || codeSize > 8) throw Error('GIF frame uses an invalid LZW code size.');
    blocks();
    frames.push(Object.freeze({ index:frames.length, ...(control || { delayCs:null, disposal:0, transparentIndex:null }),
      rect:Object.freeze({ x,y,width:w,height:h }), interlaced:Boolean(packed & 64) }));
    control = null;
    if (frames.length > LIMITS.sourceFrames || width * height * frames.length > LIMITS.sourcePixels) {
      throw Error('GIF exceeds the authored frame or decoded-pixel budget.');
    }
  }
  if (!frames.length || control || bytes.subarray(offset).some(value => value !== 0)) throw Error('GIF has no complete timeline or contains data after its trailer.');
  return Object.freeze({ width,height,globalColorTable,loopCount,frames:Object.freeze(frames),
    byteHash:createHash('sha256').update(bytes).digest('hex') });
}

module.exports = { LIMITS, inspectGifBytes };
