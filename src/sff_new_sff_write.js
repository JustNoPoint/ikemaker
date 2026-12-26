'use strict';

// Create New SFF: writes a brand-new archive from a reviewed Creator package.
// It never replaces a file (exclusive create), never edits a character DEF, and opens no write route that
// lacks its verification: SFF 2.1 uses the bundled, pinned Windows certification of the IKEMaker 2.1 writer;
// SFF 2.0 is written only on the Windows x64 raw8 candidate route, by one explicit reviewed Write action (or a dev scoped grant),
// after the candidate is validated against the reviewed installed specification. The generic bundled certificate never authorizes it.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function newSffAvailability(version, build, context = {}) {
  if (version === '2.0') {
    // Advice only: a dev scoped grant for this exact absent output, or the normal Windows x64 raw8 route (the writer still needs the reviewed Write action).
    const devArmed = Boolean(context.path) && require('./sff_scoped_v20_write_authorization').isArmedForNew(context.path);
    const user = !devArmed && context.path ? require('./sff_v20_user_write_authority').userWriteAvailability({ kind: 'new', path: context.path }) : null;
    if (user && !user.enabled) return { enabled: false, version, reason: user.reason };
    if (devArmed || (user && user.enabled)) {
      if ((build?.specification?.sprites || []).some(sprite => sprite.format === 'png32' || sprite.colorDepth === 32)) return { enabled: false, version, reason: 'SFF 2.0 cannot store true-color sprites.' };
      return { enabled: true, version, reason: '' };
    }
    const gate = require('./sff_bundled_certification').resolveBundledSffCertification('sff-v2.0', 'ikemaker-builtin-sff-v2.0');
    return { enabled: false, version, reason: gate.available ? 'SFF 2.0 creation is certified but its writer route is not enabled in this build.' : gate.reason.replace('In-place SFF 2.0 writes', 'Creating an SFF 2.0').replace('so the archive is left unchanged', 'so no file is written') };
  }
  if (version !== '2.1') return { enabled: false, version, reason: `Create New SFF supports versions 2.0 and 2.1, not ${version}.` };
  const native = require('./sff_quick_native_write');
  const availability = native.inspectQuickNativeAvailability({ draft: { target: { sffVersion: '2.1' } }, build });
  return { enabled: availability.enabled, version, reason: availability.reason };
}

// Fail-before-create validation of the prepared candidate (never from candidate bytes): the sealed specification file must equal the sealed build,
// its rows must equal the reviewed output rows, the existing strict validator must accept the candidate against the full reviewed installed
// specification, and the accepted new-archive assessment must bind the reviewed rows to the candidate bytes. Informational; not authorization.
function assertReviewedNewCandidate({ build, scopedNew, bytes, specification }) {
  const { assertSffV20Raw8 } = require('./sff_v20_strict_validator'), eligibility = require('./sff_v20_raw8_eligibility');
  const { specificationHash } = require('./sff_build_specification'), { hashCanonical } = require('./sff_capability_report');
  const sealed = JSON.parse(fs.readFileSync(build.specificationPath, 'utf8'));
  if (specificationHash(sealed) !== String(build.specification?.specificationHash || '').toLowerCase() || hashCanonical(sealed) !== hashCanonical(build.specification)) throw Error('the sealed specification changed.');
  const reviewed = scopedNew?.output?.sprites;
  if (!Array.isArray(reviewed) || !reviewed.length) throw Error('the reviewed rows are missing.');
  const rows = reviewed.map(row => { const match = /^(\d+),(\d+)$/.exec(String(row?.id)); if (!match || !Number.isInteger(row.axisX) || !Number.isInteger(row.axisY)) throw Error('a reviewed row has no exact identity and axes.'); return { group: Number(match[1]), number: Number(match[2]), axisX: row.axisX, axisY: row.axisY }; });
  const sealedRows = (sealed.sprites || []).map(row => ({ group: row.group, number: row.number, axisX: row.axisX, axisY: row.axisY }));
  if (JSON.stringify(sealedRows) !== JSON.stringify(rows)) throw Error('the sealed specification rows differ from the reviewed rows.');
  assertSffV20Raw8(bytes, specification, { compatibilityProfile: 'canonical' });
  const assessment = eligibility.assessNewArchive(bytes, rows);
  if (!assessment.eligible) throw Error(assessment.reasons.join(' '));
  eligibility.assertAssessmentBinds(assessment, { candidateBytes: bytes });
}

// Scoped SFF 2.0 creation: V20 Raw8 preparation and strict validator on an exact absent output, one exclusive create.
async function executeScopedV20NewWrite({ build, output, assertCurrent, scopedNew, packageRoot, userWrite }) {
  const scoped = require('./sff_scoped_v20_write_authorization');
  // Authority: a dev scoped grant (unchanged) OR the explicit reviewed Write action from the host click handler; availability is advice only.
  const devGrant = Boolean(scopedNew?.output) && scoped.isArmedForNew(output);
  if (!scopedNew?.output || (!devGrant && !userWrite)) throw Error('Create New SFF: a normal SFF 2.0 write needs the explicit reviewed Write action; none was supplied.');
  if (typeof assertCurrent !== 'function') throw Error('Create New SFF: the current owner guard is required for a scoped SFF 2.0 write.');
  if (!devGrant) require('./sff_v20_user_write_authority').verifyUserWrite(userWrite, { kind: 'new', path: output });
  if (!packageRoot || !fs.existsSync(build.specificationPath)) throw Error('Create New SFF: the sealed build package is missing.');
  if (typeof assertCurrent === 'function') await assertCurrent();
  if (fs.existsSync(output)) throw Error(`Create New SFF will not replace an existing file: ${output}`);
  const { assertSffV20Raw8 } = require('./sff_v20_strict_validator');
  const v20 = require('./sff_creator_test_build').prepareCreatorTestBuild({ targetId: 'sff-v2.0', packageRoot, build: { ...build, specificationArtifactByteHash: sha(fs.readFileSync(build.specificationPath)) } });
  const bytes = Buffer.from(v20.candidate), byteHash = sha(bytes), specification = v20.specification;
  if (!bytes.length || !specification.logical.sprites.length) throw Error('Create New SFF: an SFF 2.0 archive without sprites is outside the nonempty disposable phase.');
  const validation = v20.validatorReport;
  if (typeof assertCurrent === 'function') await assertCurrent();
  v20.revalidate();
  // Strict reviewed validation and new-archive assessment BEFORE the grant is consumed or the output is created.
  try { assertReviewedNewCandidate({ build, scopedNew, bytes, specification }); } catch (error) { throw Error('Create New SFF: the SFF 2.0 candidate was refused before any file was created: ' + error.message); }
  // The grant is checked and removed here, immediately before the exclusive create; a refusal or failure never leaves it reusable.
  // Spent only after every assessment above and immediately before the exclusive create.
  const consumed = devGrant ? scoped.consumeScopedV20NewCreate({ outputPath: output, output: scopedNew.output, candidateHash: byteHash })
    : require('./sff_v20_user_write_authority').consumeUserWrite(userWrite, { kind: 'new', path: output, output: scopedNew.output, candidateHash: byteHash, specificationHash: build.specification.specificationHash });
  let fd, created = null;
  try { fd = fs.openSync(output, 'wx', 0o644); created = fs.fstatSync(fd, { bigint: true }); }
  catch (error) { if (fd !== undefined) try { fs.closeSync(fd); } catch (_) {} throw Error(`Create New SFF will not replace an existing file: ${output} (${error.code || error.message})`); }
  try {
    fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    if (!devGrant) require('./sff_v20_user_write_authority').assertCreateLocation(userWrite, output);
    const written = fs.readFileSync(output);
    if (sha(written) !== byteHash) throw Error('the written file did not match the validated candidate');
    assertSffV20Raw8(written, specification, { compatibilityProfile: 'canonical' });
  } catch (error) {
    if (fd !== undefined) try { fs.closeSync(fd); } catch (_) {}
    // Delete only the very file this call created: never a replacement that appeared at the same path.
    let removed = false;
    try {
      const now = fs.lstatSync(output, { bigint: true });
      if (created.ino !== 0n && now.isFile() && !now.isSymbolicLink() && now.dev === created.dev && now.ino === created.ino) { fs.unlinkSync(output); removed = true; }
    } catch (_) {}
    throw Error(`Create New SFF failed${removed ? ' and removed its partial file' : ' (the file at the destination was not the one this write created, so it was left untouched)'}: ` + error.message);
  }
  return { written: true, version: '2.0', path: output, byteHash, byteLength: bytes.length, spriteCount: specification.logical.sprites.length, validationProfile: validation?.profile || 'canonical',
    scopedV20Authorization: { authority: devGrant ? 'dev-scoped-grant' : 'reviewed-user-write', authorizationHash: consumed.authorizationHash, kitManifestSha256: consumed.trusted.kitManifestSha256, profileSha256: consumed.trusted.profileSha256, ...(devGrant ? {} : { planHash: consumed.planHash, specificationHash: consumed.specificationHash }), candidateHash: byteHash } };
}

async function executeNewSffWrite({ build, assertCurrent, scopedNew, packageRoot, reviewedVersion, userWrite } = {}) {
  // The sealed legacy specification of a new archive records 2.1; the version the user reviewed and chose is authoritative.
  // A reviewed 2.0 never reaches the 2.1 writer, and a reviewed 2.1 is never written from a 2.0 specification.
  const spec = build?.specification, reviewed = reviewedVersion === undefined ? '' : String(reviewedVersion);
  const version = reviewed === '2.0' ? '2.0' : String(spec?.target?.sffVersion || '');
  if (reviewed && reviewed !== version) throw Error(`Create New SFF: the reviewed SFF ${reviewed} destination does not match the sealed package (${version}).`);
  const output = path.resolve(String(build?.outputSff || ''));
  if (!spec || !build.outputDirectory || !build.specificationPath) throw Error('Create New SFF: the sealed build package is missing.');
  if (!/\.sff$/i.test(output) || !path.isAbsolute(output)) throw Error('Create New SFF: choose a .sff destination.');
  const availability = newSffAvailability(version, build, { path: output });
  if (!availability.enabled) throw Error('Create New SFF: ' + availability.reason);
  if (version === '2.0') return executeScopedV20NewWrite({ build, output, assertCurrent, scopedNew, packageRoot, userWrite });
  if (typeof assertCurrent === 'function') await assertCurrent();
  if (fs.existsSync(output)) throw Error(`Create New SFF will not replace an existing file: ${output}`);
  if (!fs.existsSync(path.dirname(output))) throw Error(`Create New SFF: the folder does not exist: ${path.dirname(output)}`);
  const native = require('./sff_quick_native_write'), { createSffV21Bytes } = require('./sff_v21_writer'), { assertSffV21Mixed } = require('./sff_v21_mixed_strict_validator');
  const prepared = native.sourceSnapshots(build), bytes = createSffV21Bytes(spec, { sources: prepared.sources });
  const validation = assertSffV21Mixed(bytes, spec, { compatibilityProfile: 'canonical' }), byteHash = sha(bytes);
  if (typeof assertCurrent === 'function') await assertCurrent();
  let fd;
  try { fd = fs.openSync(output, 'wx', 0o644); }
  catch (error) { throw Error(`Create New SFF will not replace an existing file: ${output} (${error.code || error.message})`); }
  try {
    fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); fs.closeSync(fd); fd = undefined;
    const written = fs.readFileSync(output);
    if (sha(written) !== byteHash) throw Error('the written file did not match the validated candidate');
    assertSffV21Mixed(written, spec, { compatibilityProfile: 'canonical' });
  } catch (error) {
    if (fd !== undefined) try { fs.closeSync(fd); } catch (_) {}
    try { fs.unlinkSync(output); } catch (_) {} // our own exclusively created file
    throw Error('Create New SFF failed and removed its partial file: ' + error.message);
  }
  return { written: true, version, path: output, byteHash, byteLength: bytes.length, spriteCount: spec.sprites.length, validationProfile: validation.profile };
}

module.exports = { newSffAvailability, executeNewSffWrite };
