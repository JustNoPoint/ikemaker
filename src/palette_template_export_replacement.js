'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('./mutation_safety');
const swatchGroups = require('./palette_template_swatch_groups');
const imageSessions = require('./palette_image_session_cache');

const key = filename => process.platform === 'win32' ? filename.toLowerCase() : filename;

function real(io, filename) {
  try { return io.realpathSync(filename); } catch (_) { return path.resolve(filename); }
}

function fileOrNull(io, filename) {
  let stat;
  try { stat = io.lstatSync(filename); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (!stat.isFile()) throw Error('This output name is not an ordinary file. Choose a new filename: ' + filename);
  return io.readFileSync(filename);
}

function setupOwner(bytes) {
  try { return String(swatchGroups.parseSidecar(bytes).pngFilename || ''); } catch (_) { return ''; }
}

function isImageSession(bytes) {
  try { return JSON.parse(bytes.toString('utf8'))?.schema === imageSessions.SCHEMA; } catch (_) { return false; }
}

// A setup or checkpoint is replaced only when its own contents say that it belongs to this exact image.
function belongs(filename, bytes, image) {
  if (filename.endsWith('.image-session.ikemaker.json')) return isImageSession(bytes);
  return key(setupOwner(bytes)) === key(path.basename(image));
}

/**
 * Lists the existing files that this export would replace, with their exact bytes hashed.
 * Throws when a file belongs to something else or is one of the open sources.
 */
function inspectTemplateReplacements(writes, { protectedFiles = [], io = fs } = {}) {
  const image = path.resolve(writes[0][0]), replaced = new Map(), kept = [];
  const guarded = new Set(protectedFiles.filter(Boolean).map(filename => key(real(io, filename))));
  for (const [requested] of writes) {
    const filename = path.resolve(requested), bytes = fileOrNull(io, filename);
    if (!bytes) continue;
    if (guarded.has(key(real(io, filename)))) throw Error('This file is one of the open source images. Choose a new filename: ' + filename);
    if (filename !== image && !belongs(filename, bytes, image)) {
      throw Error('This file does not belong to ' + path.basename(image) + ' and was kept. Choose a new filename: ' + filename);
    }
    replaced.set(filename, hash(bytes));
  }
  const written = new Set(writes.map(([filename]) => key(path.resolve(filename))));
  for (const filename of [image.replace(/\.[^.]+$/, '.ikemaker.json'), image + '.image-session.ikemaker.json', image + '.palette-template.ikemaker.json']) {
    if (written.has(key(filename))) continue;
    try { const bytes = fileOrNull(io, filename); if (bytes && belongs(filename, bytes, image)) kept.push(filename); } catch (_) { /* Not part of this save. */ }
  }
  return { replaced, kept };
}

module.exports = { inspectTemplateReplacements, isImageSession };
