'use strict';

const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { hash } = require('./mutation_safety');

function statOrNull(io, filename) {
  try { return io.lstatSync(filename, { bigint: true }); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

function identity(stat) {
  const exact = value => typeof value === 'bigint' || Number.isSafeInteger(value);
  if (!exact(stat?.dev) || !exact(stat?.ino) || String(stat.ino) === '0') return null;
  return String(stat.dev) + ':' + String(stat.ino);
}

function pathKey(filename) {
  return process.platform === 'win32' ? filename.toLowerCase() : filename;
}

function captureTemplateExportDestinations(io, writes) {
  if (!Array.isArray(writes) || !writes.length || writes.length > 4) throw Error('Review the exact template export files.');
  const seen = new Set();
  return writes.map(([requested, bytes]) => {
    if (!path.isAbsolute(requested) || !Buffer.isBuffer(bytes) || !bytes.length) throw Error('Template export requires prepared bytes and an absolute destination.');
    const filename = path.resolve(requested), parent = io.realpathSync(path.dirname(filename));
    const parentStat = io.statSync(parent, { bigint: true }), resolved = path.join(parent, path.basename(filename));
    if (!parentStat.isDirectory()) throw Error('Choose an existing output folder: ' + parent);
    const key = pathKey(resolved);
    if (seen.has(key)) throw Error('Two outputs use the same destination: ' + filename);
    seen.add(key);
    if (statOrNull(io, resolved)) throw Error('A template output already exists. Choose a new filename: ' + filename);
    return { filename, parent, parentIdentity: identity(parentStat), resolved, byteHash: hash(bytes), byteLength: bytes.length };
  });
}

function verifyOwnedOutput(io, record) {
  const stat = statOrNull(io, record.resolved);
  const reopenedIdentity = identity(stat);
  if (!stat?.isFile() || record.fileIdentity && reopenedIdentity && reopenedIdentity !== record.fileIdentity ||
      Number(stat.size) !== record.byteLength ||
      hash(io.readFileSync(record.resolved)) !== record.byteHash) throw Error('The reopened template export could not be verified: ' + record.filename);
}

function statStamp(stat) {
  return [stat.size, stat.mtimeNs ?? stat.mtimeMs, stat.ctimeNs ?? stat.ctimeMs].map(String).join(':');
}

function publishWithoutHardLink(io, record, bytes) {
  const fd = io.openSync(record.resolved, 'wx');
  record.installed = true;
  try {
    record.fileIdentity = identity(io.fstatSync(fd, { bigint: true }));
    io.writeFileSync(fd, bytes);
  } catch (error) {
    const stat = io.fstatSync(fd, { bigint: true });
    record.partial = statStamp(stat);
    throw error;
  } finally { io.closeSync(fd); }
}

function writeExclusiveTemplateExport(io, writes, reviewed) {
  const inspected = captureTemplateExportDestinations(io, writes);
  if (JSON.stringify(inspected) !== JSON.stringify(reviewed)) throw Error('The template output bytes or destinations changed after review.');
  const records = [];
  let published = false, failed;
  try {
    for (const [index, observed] of inspected.entries()) {
      const temporary = path.join(observed.parent, '.ikemaker-template-' + randomUUID() + '.tmp');
      const fd = io.openSync(temporary, 'wx');
      const record = { ...observed, temporary, installed: false };
      records.push(record);
      try {
        io.writeFileSync(fd, writes[index][1]);
        record.fileIdentity = identity(io.fstatSync(fd, { bigint: true }));
      } finally { io.closeSync(fd); }
    }
    for (const [index, record] of records.entries()) {
      const parent = io.realpathSync(path.dirname(record.filename));
      if (pathKey(parent) !== pathKey(record.parent) || record.parentIdentity && identity(io.statSync(parent, { bigint: true })) !== record.parentIdentity) {
        throw Error('The reviewed template output folder changed: ' + record.filename);
      }
      try {
        try {
          io.linkSync(record.temporary, record.resolved);
          record.installed = true;
        } catch (error) {
          if (!['ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'EXDEV'].includes(error.code)) throw error;
          publishWithoutHardLink(io, record, writes[index][1]);
        }
      } catch (error) {
        if (error.code === 'EEXIST') throw Error('A template output appeared during export and was kept: ' + record.filename, { cause: error });
        throw error;
      }
    }
    for (const record of records) verifyOwnedOutput(io, record);
    published = true;
  } catch (error) { failed = error; }

  const cleanupFailures = [];
  if (!published) {
    for (const record of records.slice().reverse()) {
      if (!record.installed) continue;
      try {
        const current = statOrNull(io, record.resolved);
        if (!current) continue;
        const observed = identity(current);
        if (!record.fileIdentity || !observed || observed !== record.fileIdentity) {
          cleanupFailures.push(record.resolved + ': file identity could not be proved during rollback and the file was kept.');
          continue;
        }
        const ownedPartial = record.partial && statStamp(current) === record.partial;
        const ownedExact = !record.partial && Number(current.size) === record.byteLength &&
          hash(io.readFileSync(record.resolved)) === record.byteHash;
        if (ownedPartial || ownedExact) io.unlinkSync(record.resolved);
        else cleanupFailures.push(record.resolved + ': changed after publication and was kept.');
      } catch (error) { cleanupFailures.push(record.resolved + ': ' + error.message); }
    }
  }
  for (const record of records) {
    try { io.unlinkSync(record.temporary); }
    catch (error) { if (error.code !== 'ENOENT') cleanupFailures.push(record.temporary + ': ' + error.message); }
  }
  if (cleanupFailures.length) {
    const error = Error((published ? 'The template files were published and verified. Temporary cleanup needs attention.' :
      failed.message + ' Cleanup needs attention.') + '\n' + cleanupFailures.join('\n'), { cause: failed });
    error.committed = published;
    throw error;
  }
  if (failed) throw failed;
  return inspected.map(({ filename, byteLength, byteHash }) => ({ filename, byteLength, byteHash }));
}

module.exports = { captureTemplateExportDestinations, writeExclusiveTemplateExport };
