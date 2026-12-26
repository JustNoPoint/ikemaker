'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { hash } = require('./mutation_safety');
const { applyIntakeAir, verifyIntakeAirCandidate } = require('./sff_intake_air_model');
const { applyActionPatches, parseAir } = require('./air_preview_model');

function samePath(a, b) {
  const key = filename => process.platform === 'win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename);
  return key(a) === key(b);
}

function readAirTarget(filename, api, fsImpl = fs) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename)) throw new Error('Choose one exact connected AIR file.');
  const document = api?.workspace?.textDocuments?.find(item => !item.isClosed && item.fileName && samePath(item.fileName, filename));
  if (document?.isDirty) throw new Error('Save or revert the AIR buffer before reviewing or writing the intake batch.');
  const stat = fsImpl.lstatSync(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || !samePath(fsImpl.realpathSync(filename), filename)) {
    throw new Error('AIR intake requires a direct, regular AIR file.');
  }
  const bytes = fsImpl.readFileSync(filename);
  const utf8 = bytes.toString('utf8');
  const encoding = Buffer.from(utf8, 'utf8').equals(bytes) ? 'utf8' : 'latin1';
  if (bytes.includes(0)) throw new Error('Save the AIR file as UTF-8 text before applying intake.');
  const text = encoding === 'utf8' ? utf8 : bytes.toString('latin1');
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r(?!\n)/g, '\n');
  // The host supplies the connected AIR role. A connected file containing only
  // comments or whitespace is a valid destination for its first action.
  if (normalized.replace(/;[^\r\n]*/g, '').trim() && !parseAir(normalized).length) {
    throw new Error('The connected AIR file has no valid Begin Action header. Check its source before applying intake.');
  }
  return { text, encoding,
    snapshot: { filename, exists: true, hash: hash(bytes) } };
}

function intakeAirArtifacts(plans, build, candidateBytes, { api, fsImpl = fs } = {}) {
  if (!Array.isArray(plans)) throw new Error('AIR intake requires the reviewed action plans.');
  const targets = new Map();
  for (const plan of plans) {
    if (plan.ownerDef) {
      const assigned = require('./sff_assigned_air').airSources(plan.sffPath, { api, ownerDefs: [plan.ownerDef] });
      if (!assigned.files.some(file => file.assigned && samePath(file.filename, plan.airPath))) {
        throw new Error('The reviewed character no longer assigns this AIR to the target SFF. Review the connected files again.');
      }
    }
    verifyIntakeAirCandidate(plan, build, candidateBytes);
    const key = [...targets.keys()].find(filename => samePath(filename, plan.airPath)) ?? plan.airPath;
    const changes = targets.get(key) ?? [];
    if (changes.some(change => change.action === plan.action)) {
      throw new Error(`More than one intake layer targets Action ${plan.action} in the same AIR file. Choose distinct actions or one shared scope.`);
    }
    changes.push(plan);
    targets.set(key, changes);
  }
  return [...targets].map(([filename, changes]) => {
    const current = readAirTarget(filename, api, fsImpl), atOffset = new Map();
    for (const plan of changes) {
      if (plan.airByteHash && plan.airByteHash !== current.snapshot.hash) {
        throw new Error('The AIR file changed after review. Refresh the AIR intake mapping.');
      }
      if (current.encoding === 'latin1' && /[^\x00-\x7f]/.test(plan.patch.text)) {
        throw new Error('Use an ASCII action name for this legacy AIR file, or save it as UTF-8 before applying intake.');
      }
      applyIntakeAir(plan, current.text);
      const prior = atOffset.get(plan.patch.start);
      if (prior) {
        if (plan.mode === 'append') prior.text = plan.patch.text + prior.text;
        else prior.text += plan.patch.text;
      } else atOffset.set(plan.patch.start, { ...plan.patch });
    }
    const content = Buffer.from(applyActionPatches(current.text, [...atOffset.values()]), current.encoding);
    return { snapshot: current.snapshot, content };
  });
}

module.exports = { readAirTarget, intakeAirArtifacts };
