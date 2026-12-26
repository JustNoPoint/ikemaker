'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('./mutation_safety');
const { kind, parseDef, sections, unquote } = require('./def_model');
const { identity } = require('./viewer_character_owner_choice');
const { parseSffBuffer } = require('./sff_reader');

function fileIdentity(filename) {
  const disk = fs.lstatSync(filename, { bigint: true });
  if (!disk.isFile() || disk.isSymbolicLink()) throw Error('Choose a regular DEF and SFF on disk.');
  return [disk.dev, disk.ino, disk.size, disk.mtimeNs, disk.ctimeNs].join(':');
}

function load(filename, maximumBytes) {
  const before = fileIdentity(filename);
  if (maximumBytes && fs.statSync(filename).size > maximumBytes) throw Error('The chosen character DEF is too large to verify.');
  const bytes = fs.readFileSync(filename);
  if (fileIdentity(filename) !== before) throw Error('The chosen character file changed during verification.');
  return { bytes, file: before, hash: hash(bytes) };
}

function inspect(defPath, openDocuments = []) {
  if (typeof defPath !== 'string' || !path.isAbsolute(defPath) || !/\.def$/i.test(defPath)) {
    throw Error('Choose an exact local character DEF.');
  }
  const definition = load(defPath, 2 * 1024 * 1024);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(definition.bytes);
  const document = parseDef(text, defPath);
  if (kind(document) !== 'unknown' || !require('./character_picker').isCharacterDef(defPath, document)) {
    throw Error('Choose a character DEF that assigns an SFF.');
  }
  const files = sections(document, 'Files');
  const fields = files.flatMap(section => section.entries).filter(entry => ['sprite', 'sff'].includes(entry.normalized));
  const assigned = require('./related_work').resolveAssigned(defPath, text).sff;
  const same = filename => process.platform === 'win32' ? filename.toLowerCase() : filename;
  if (!assigned || !fields.length || !/\.sff$/i.test(assigned) || fields.some(entry => {
    const reference = unquote(entry.value);
    return !reference || same(path.resolve(path.dirname(defPath), reference)) !== same(assigned);
  })) throw Error('The selected DEF must assign one unambiguous SFF in [Files].');
  const names = new Set([identity(defPath), identity(assigned)]);
  if (openDocuments.some(doc => doc?.isDirty && !doc.isClosed && names.has(identity(doc.uri?.fsPath || doc.fileName)))) {
    throw Error('Save or revert the chosen DEF or SFF before opening its Palette Workshop.');
  }
  const archive = load(assigned);
  return {
    defPath, sffPath: assigned, defKey: identity(defPath), sffKey: identity(assigned),
    defFile: definition.file, sffFile: archive.file, defHash: definition.hash, archiveHash: archive.hash,
    archive: parseSffBuffer(archive.bytes, assigned)
  };
}

function recheck(reviewed, openDocuments) {
  const next = inspect(reviewed.defPath, openDocuments);
  if (['defKey','sffKey','defFile','sffFile','defHash','archiveHash'].some(field => next[field] !== reviewed[field])) {
    throw Error('The chosen DEF or assigned SFF changed after review. Open the entity again.');
  }
  return next;
}

function isSameArchive(reviewed, filename) {
  if (identity(filename) === reviewed.sffKey) return true;
  try { return fileIdentity(filename) === reviewed.sffFile; }
  catch (_) { return false; }
}

module.exports = { inspect, recheck, isSameArchive };
