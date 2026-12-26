'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { decodePng } = require('./palette_index_organizer_model');

const MAX_SOURCE_BYTES = 33554432;
const MAX_OUTPUTS = 4096;
const MAX_DIMENSION = 8192;
const MAX_AGGREGATE_PIXELS = 256000000;
const MAX_ENCODED_BYTES = 268435456;
const FFPROBE_TIMEOUT_MS = 30000;
const MAGICK_TIMEOUT_MS = 60000;
const PNG_DECODE_OPTIONS = Object.freeze({
  maximumFileBytes: 33554432,
  maximumPixels: 256000000,
  maximumDimension: 8192
});
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const psdApi = require('./sff_psd_intake');
const gifApi = require('./sff_gif_intake');

function sha256(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function rowId(sourceHash, kind, ordinal) {
  return `${sourceHash}-${kind}-${ordinal}`;
}

function padOrdinal(ordinal) {
  return String(ordinal).padStart(5, '0');
}

function assertDimensions(width, height, label) {
  if (!Number.isInteger(width) || !Number.isInteger(height) ||
      width < 1 || height < 1 || width > MAX_DIMENSION || height > MAX_DIMENSION) {
    throw new Error(`${label} dimensions ${width}x${height} are outside the supported 1..${MAX_DIMENSION}px range.`);
  }
}

function pngHeaderFromBytes(bytes) {
  if (!bytes || bytes.length < 26 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) ||
      bytes.toString('ascii', 12, 16) !== 'IHDR') return null;
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
    bitDepth: bytes[24],
    colorType: bytes[25]
  };
}

function readPngHeader(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const header = Buffer.alloc(26);
    const count = fs.readSync(fd, header, 0, header.length, 0);
    return count === header.length ? pngHeaderFromBytes(header) : null;
  } finally {
    fs.closeSync(fd);
  }
}

function collectColors(rgba) {
  const counts = new Map();
  for (let at = 0; at < rgba.length; at += 4) {
    if (rgba[at + 3] === 0) continue;
    const rgb = (rgba[at] << 16) | (rgba[at + 1] << 8) | rgba[at + 2];
    counts.set(rgb, (counts.get(rgb) || 0) + 1);
  }
  return Array.from(counts, ([rgb, count]) => ({ rgb, count }))
    .sort((left, right) => right.count - left.count || left.rgb - right.rgb);
}

function decodePngBytes(bytes, label) {
  if (bytes.length > MAX_SOURCE_BYTES) throw new Error(`${label} exceeds the 32 MiB PNG limit.`);
  const image = decodePng(bytes, PNG_DECODE_OPTIONS);
  if (!image || !Number.isInteger(image.width) || !Number.isInteger(image.height) || !image.rgba) {
    throw new Error(`${label} PNG decoder returned an invalid result.`);
  }
  assertDimensions(image.width, image.height, label);
  if (image.rgba.length !== image.width * image.height * 4) {
    throw new Error(`${label} PNG decoder returned an invalid RGBA buffer.`);
  }
  return { width: image.width, height: image.height, colors: collectColors(image.rgba) };
}

function normalizePng(input, output, magick, scratch) {
  const relativeInput = path.relative(scratch, input);
  const relativeOutput = path.relative(scratch, output);
  if (!relativeInput || !relativeOutput ||
      relativeInput === '..' || relativeOutput === '..' ||
      relativeInput.startsWith(`..${path.sep}`) || relativeOutput.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativeInput) || path.isAbsolute(relativeOutput)) {
    throw new Error('PNG normalization paths must stay inside scratch.');
  }
  const inputArg = relativeInput.split(path.sep).join('/');
  const outputArg = relativeOutput.split(path.sep).join('/');
  const args = [
    '-limit', 'memory', '256MiB', '-limit', 'map', '512MiB', '-limit', 'disk', '512MiB',
    inputArg, '-strip', '-depth', '8', `PNG32:${outputArg}`
  ];
  const result = spawnSync(magick, args, {
    cwd: scratch, windowsHide: true, encoding: 'utf8',
    timeout: MAGICK_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024
  });
  if (result.error) throw new Error(`ImageMagick PNG normalization failed: ${result.error.message}`);
  if (result.status !== 0 || !fs.existsSync(output)) {
    throw new Error(String(result.stderr || '').trim() || `ImageMagick PNG normalization exited with ${result.status}.`);
  }
}

function finalizePng(rawFile, finalFile, scratch, magick, token, ordinal, normalize = false) {
  const info = fs.statSync(rawFile);
  if (!info.isFile()) throw new Error(`Decoder output is not a regular file: ${rawFile}`);
  const header = readPngHeader(rawFile);
  if (header) assertDimensions(header.width, header.height, `Derived PNG ${ordinal}`);

  let decoded = null;
  let directBytes = null;
  if (!normalize && info.size <= MAX_SOURCE_BYTES && header && header.bitDepth === 8) {
    directBytes = fs.readFileSync(rawFile);
    if (directBytes.length <= MAX_SOURCE_BYTES) {
      try {
        decoded = decodePngBytes(directBytes, `Derived PNG ${ordinal}`);
      } catch (_) {
        decoded = null;
        directBytes = null;
      }
    } else {
      directBytes = null;
    }
  }

  if (decoded) {
    if (fs.existsSync(finalFile)) throw new Error(`Derived PNG already exists: ${finalFile}`);
    fs.renameSync(rawFile, finalFile);
    return { ...decoded, encodedBytes: directBytes.length };
  }

  const tempFile = path.join(scratch, `normalize-${token}-${ordinal}.png`);
  try {
    normalizePng(rawFile, tempFile, magick, scratch);
    const bytes = fs.readFileSync(tempFile);
    if (bytes.length > MAX_SOURCE_BYTES) {
      throw new Error(`Normalized PNG ${ordinal} exceeds the 32 MiB PNG limit.`);
    }
    const normalizedHeader = pngHeaderFromBytes(bytes);
    if (!normalizedHeader) throw new Error(`ImageMagick did not produce a valid PNG for output ${ordinal}.`);
    assertDimensions(normalizedHeader.width, normalizedHeader.height, `Normalized PNG ${ordinal}`);
    if (normalizedHeader.bitDepth !== 8) {
      throw new Error(`ImageMagick did not produce an 8-bit PNG for output ${ordinal}.`);
    }
    const normalized = decodePngBytes(bytes, `Normalized PNG ${ordinal}`);
    if (fs.existsSync(finalFile)) throw new Error(`Derived PNG already exists: ${finalFile}`);
    fs.renameSync(tempFile, finalFile);
    return { ...normalized, encodedBytes: bytes.length };
  } catch (error) {
    try { if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile); } catch (_) {}
    throw error;
  }
}

function insideDirectory(directory, candidate) {
  if (typeof candidate !== 'string' || !candidate) {
    throw new Error('Decoder returned an invalid output filename.');
  }
  const base = path.resolve(directory);
  const resolved = path.isAbsolute(candidate) ? path.resolve(candidate) : path.resolve(base, candidate);
  const prefix = base.endsWith(path.sep) ? base : base + path.sep;
  if (resolved !== base && !resolved.startsWith(prefix)) {
    throw new Error('Decoder returned an output path outside its scratch directory.');
  }
  return resolved;
}

function admitOutput(totals, image, label) {
  totals.outputs += 1;
  if (totals.outputs > MAX_OUTPUTS) throw new Error(`Output count limit of ${MAX_OUTPUTS} exceeded at ${label}.`);
  assertDimensions(image.width, image.height, label);
  totals.pixels += image.width * image.height;
  if (totals.pixels > MAX_AGGREGATE_PIXELS) {
    throw new Error(`Aggregate pixel limit of ${MAX_AGGREGATE_PIXELS} exceeded at ${label}.`);
  }
  totals.encodedBytes += image.encodedBytes;
  if (totals.encodedBytes > MAX_ENCODED_BYTES) {
    throw new Error(`Aggregate encoded PNG limit of ${MAX_ENCODED_BYTES} bytes exceeded at ${label}.`);
  }
}

function addLayerWarnings(page, canvas, warnings) {
  const label = `PSD layer "${page.name}" (page ${page.index})`;
  const known = page.metadataKnown || {};
  if (!known.visibility) {
    warnings.push(`${label} has unknown visibility metadata; defaulted to visible=true and exported as a raw layer snapshot.`);
  }
  if (!known.opacity) {
    warnings.push(`${label} has unknown opacity metadata; exported as a raw layer snapshot.`);
  }
  if (!known.blend) {
    warnings.push(`${label} has unknown blend metadata; exported as a raw layer snapshot.`);
  }
  const opacity = Number(page.opacity);
  if (known.opacity && opacity !== 1) {
    warnings.push(`${label} has opacity ${page.opacity}; the raw layer snapshot does not apply opacity.`);
  }
  const compose = String(page.compose || '').toLowerCase();
  if (compose && !['over', 'normal'].includes(compose)) {
    warnings.push(`${label} uses non-normal blend mode "${page.compose}"; the raw layer snapshot does not apply blending.`);
  }
  warnings.push(
    `${label} was exported as a raw layer snapshot on the ${canvas.width}x${canvas.height} document canvas ` +
    `at offset (${page.x}, ${page.y}); layer visibility, opacity and blend settings were not applied to the pixels.`
  );
}

function decodePsd({ copyPath, scratch, rawDir, magick, sourceHash, token }) {
  const warnings = [];
  const inspection = psdApi.inspectPsd(copyPath, magick);
  const records = Array.isArray(inspection && inspection.records)
    ? inspection.records.slice().sort((left, right) => left.index - right.index)
    : [];
  if (!records.length) throw new Error('PSD inspection returned no pages.');
  if (records.length > MAX_OUTPUTS) {
    throw new Error(`PSD has ${records.length} pages, exceeding the ${MAX_OUTPUTS} output limit.`);
  }
  const composite = records.find(record => record.index === 0);
  if (!composite) throw new Error('PSD inspection did not include flattened composite page 0.');

  for (const page of records) {
    if (!page || !Number.isInteger(page.index) || page.index < 0) {
      throw new Error('PSD inspection returned an invalid page index.');
    }
    assertDimensions(page.width, page.height, `PSD page ${page.index}`);
  }

  const canvas = { width: composite.width, height: composite.height };
  const aggregatePixels = canvas.width * canvas.height * records.length;
  if (aggregatePixels > MAX_AGGREGATE_PIXELS) {
    throw new Error(`PSD exports require ${aggregatePixels} pixels, exceeding the ${MAX_AGGREGATE_PIXELS} pixel limit.`);
  }

  const planExports = records.map(page => {
    const kind = page.index === 0 ? 'composite' : 'layer';
    const ordinal = page.index;
    if (kind === 'layer') addLayerWarnings(page, canvas, warnings);
    return {
      label: page.name || (kind === 'composite' ? 'Composite' : `Layer ${ordinal}`),
      filename: `${padOrdinal(ordinal)}_${kind}.png`,
      pages: [page],
      role: kind,
      sourceOrdinal: ordinal
    };
  });

  const plan = { canvas, rawLayerSnapshots: true, exports: planExports };
  const exported = psdApi.exportPsdPlan(inspection, plan, rawDir);
  if (!Array.isArray(exported) || exported.length !== records.length) {
    throw new Error('PSD export did not return one result per page.');
  }
  const byOrdinal = new Map();
  for (const output of exported) {
    if (!output || !Number.isInteger(output.sourceOrdinal) || byOrdinal.has(output.sourceOrdinal)) {
      throw new Error('PSD export returned ambiguous page results.');
    }
    byOrdinal.set(output.sourceOrdinal, output);
  }

  const totals = { outputs: 0, pixels: 0, encodedBytes: 0 };
  const rows = [];
  for (const page of records) {
    const kind = page.index === 0 ? 'composite' : 'layer';
    const ordinal = page.index;
    const output = byOrdinal.get(ordinal);
    if (!output) throw new Error(`PSD export did not produce page ${ordinal}.`);
    const rawFile = insideDirectory(rawDir, output.filename);
    const finalFile = path.join(scratch, `${padOrdinal(ordinal)}_${kind}.png`);
    // Strip volatile ImageMagick timestamps so repeat PSD picks retain the same receipt.
    const decoded = finalizePng(rawFile, finalFile, scratch, magick, token, ordinal, true);
    admitOutput(totals, decoded, `PSD ${kind} ${ordinal}`);

    let visible = true;
    if (kind === 'layer' && page.metadataKnown && page.metadataKnown.visibility) {
      visible = page.visible !== false;
    }
    rows.push({
      id: rowId(sourceHash, kind, ordinal),
      kind,
      name: kind === 'composite' ? 'Merged image' : page.name,
      visible,
      ordinal,
      filename: finalFile,
      width: decoded.width,
      height: decoded.height,
      colors: decoded.colors,
      delayMs: 0
    });
  }
  return { rows, warnings };
}

function preflightGif(copyPath, ffmpeg) {
  const probeExecutable = gifApi.companionProbePath(ffmpeg);
  const args = [
    '-v', 'error', '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height,nb_frames:frame=pkt_duration_time,duration_time',
    '-of', 'json', copyPath
  ];
  const result = spawnSync(probeExecutable, args, {
    windowsHide: true, encoding: 'utf8',
    timeout: FFPROBE_TIMEOUT_MS, maxBuffer: 8 * 1024 * 1024
  });
  if (result.error) throw new Error(`GIF preflight failed: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(String(result.stderr || '').trim() || `GIF preflight ffprobe exited with ${result.status}.`);
  }

  let data;
  try {
    data = JSON.parse(String(result.stdout || ''));
  } catch (_) {
    throw new Error('GIF preflight returned invalid JSON from ffprobe.');
  }
  const stream = Array.isArray(data && data.streams) ? data.streams[0] : null;
  if (!stream) throw new Error('GIF preflight found no video stream.');
  const width = Number(stream.width);
  const height = Number(stream.height);
  assertDimensions(width, height, 'GIF');

  const timing = gifApi.parseProbeJson(result.stdout);
  const frameCount = Number(timing.frameCount);
  if (!Number.isInteger(frameCount) || frameCount < 1) throw new Error('GIF preflight found no frames.');
  if (frameCount > MAX_OUTPUTS) {
    throw new Error(`GIF has ${frameCount} frames, exceeding the ${MAX_OUTPUTS} output limit.`);
  }
  if (width * height * frameCount > MAX_AGGREGATE_PIXELS) {
    throw new Error(`GIF requires ${width * height * frameCount} pixels, exceeding the ${MAX_AGGREGATE_PIXELS} pixel limit.`);
  }
  return {
    width,
    height,
    frameCount,
    delaysMs: Array.isArray(timing.delaysMs) ? timing.delaysMs : []
  };
}

function decodeGif({ copyPath, scratch, rawDir, ffmpeg, magick, sourceHash, token }) {
  const warnings = [];
  const preflight = preflightGif(copyPath, ffmpeg);
  const extracted = gifApi.extractGifSequence(copyPath, rawDir, ffmpeg);
  const frames = Array.isArray(extracted && extracted.frames) ? extracted.frames : [];
  if (extracted.frameCount !== frames.length || frames.length !== preflight.frameCount) {
    throw new Error('GIF frame count changed between preflight and extraction.');
  }
  if (frames.length > MAX_OUTPUTS) {
    throw new Error(`GIF extraction returned ${frames.length} frames, exceeding the ${MAX_OUTPUTS} output limit.`);
  }
  const extractedHasTiming = Array.isArray(extracted.delaysMs) && extracted.delaysMs.length > 0;
  const totals = { outputs: 0, pixels: 0, encodedBytes: 0 };
  const rows = [];

  for (let index = 0; index < frames.length; index += 1) {
    const frame = frames[index];
    const ordinal = Number.isInteger(frame && frame.ordinal) ? frame.ordinal : index;
    const rawFile = insideDirectory(rawDir, frame && frame.filename);
    const finalFile = path.join(scratch, `${padOrdinal(ordinal)}_frame.png`);
    const decoded = finalizePng(rawFile, finalFile, scratch, magick, token, ordinal);
    admitOutput(totals, decoded, `GIF frame ${ordinal}`);

    let delay = Number(frame && frame.delayMs);
    if (!Number.isFinite(delay) || (delay === 0 && !extractedHasTiming)) {
      const fallback = Number(preflight.delaysMs[index]);
      if (Number.isFinite(fallback)) delay = fallback;
    }
    const delayMs = Number.isFinite(delay) && delay > 0 ? Math.round(delay) : 0;

    rows.push({
      id: rowId(sourceHash, 'frame', ordinal),
      kind: 'frame',
      name: `Frame ${ordinal + 1}`,
      visible: true,
      ordinal,
      filename: finalFile,
      width: decoded.width,
      height: decoded.height,
      colors: decoded.colors,
      delayMs
    });
  }
  return { rows, warnings };
}

function sourceKind(source, bytes) {
  const extension = path.extname(source).toLowerCase();
  if (extension === '.psd') {
    if (bytes.length < 4 || bytes.toString('ascii', 0, 4) !== '8BPS') {
      throw new Error('Input source is not a PSD file.');
    }
    return 'psd';
  }
  if (extension === '.gif') {
    const signature = bytes.toString('ascii', 0, 6);
    if (signature !== 'GIF87a' && signature !== 'GIF89a') {
      throw new Error('Input source is not a GIF file.');
    }
    return 'gif';
  }
  throw new Error('Only PSD and GIF input files are accepted.');
}

function assertSourceUnchanged(source, expectedHash) {
  const info = fs.lstatSync(source);
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new Error('Source changed during decoding: it is no longer a regular non-symlink file.');
  }
  if (info.size < 1 || info.size > MAX_SOURCE_BYTES) {
    throw new Error('Source changed during decoding: its size is outside the permitted range.');
  }
  const bytes = fs.readFileSync(source);
  if (bytes.length !== info.size || sha256(bytes) !== expectedHash) {
    throw new Error('Source changed during decoding; refusing derived output.');
  }
}

function decodeSource(filename, emptyDir, options = {}) {
  if (typeof filename !== 'string' || !filename) throw new Error('A PSD or GIF filename is required.');
  if (typeof emptyDir !== 'string' || !emptyDir) throw new Error('An empty scratch directory is required.');
  const settings = options || {};
  const magick = settings.magick || 'magick';
  const ffmpeg = settings.ffmpeg || 'ffmpeg';
  const source = path.resolve(filename);
  const scratch = path.resolve(emptyDir);
  const extension = path.extname(source).toLowerCase();
  if (extension !== '.psd' && extension !== '.gif') {
    throw new Error('Only regular PSD and GIF sources are accepted.');
  }

  let scratchInfo;
  try {
    scratchInfo = fs.lstatSync(scratch);
  } catch (_) {
    throw new Error(`Scratch directory is unavailable: ${scratch}`);
  }
  if (!scratchInfo.isDirectory()) throw new Error(`Scratch path is not a directory: ${scratch}`);
  if (fs.readdirSync(scratch).length) throw new Error('Scratch directory must be empty.');

  const sourceInfo = fs.lstatSync(source);
  if (sourceInfo.isSymbolicLink() || !sourceInfo.isFile()) {
    throw new Error('Input source must be a regular non-symlink file.');
  }
  if (sourceInfo.size < 1 || sourceInfo.size > MAX_SOURCE_BYTES) {
    throw new Error('Input source must be between 1 byte and 32 MiB.');
  }
  const sourceBytes = fs.readFileSync(source);
  if (sourceBytes.length !== sourceInfo.size) throw new Error('Input source changed while being read.');
  const sourceHash = sha256(sourceBytes);
  const kind = sourceKind(source, sourceBytes);

  const token = crypto.randomBytes(12).toString('hex');
  const copyPath = path.join(scratch, `source-${token}.${kind}`);
  const rawDir = path.join(scratch, `raw-${token}`);
  let copyWritten = false;
  let rawCreated = false;

  try {
    fs.writeFileSync(copyPath, sourceBytes, { flag: 'wx', mode: 0o600 });
    copyWritten = true;
    fs.mkdirSync(rawDir);
    rawCreated = true;

    const result = kind === 'psd'
      ? decodePsd({ copyPath, scratch, rawDir, magick, sourceHash, token })
      : decodeGif({ copyPath, scratch, rawDir, ffmpeg, magick, sourceHash, token });

    assertSourceUnchanged(source, sourceHash);
    return { source, sourceHash, rows: result.rows, warnings: result.warnings };
  } finally {
    if (copyWritten) {
      try { fs.unlinkSync(copyPath); } catch (_) {}
    }
    if (rawCreated) {
      try { fs.rmSync(rawDir, { recursive: true, force: true }); } catch (_) {}
    }
  }
}

module.exports = { decodeSource };
