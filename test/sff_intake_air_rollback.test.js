'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { adoptCandidateWithArtifacts, captureTarget } = require('../src/sff_build_safety');

function exercise(rollbackFault) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemaker-sff-air-rollback-'));
  try {
    const sff = path.join(root, 'fighter.sff'), firstAir = path.join(root, 'fighter.air'), secondAir = path.join(root, 'other.air');
    const files = [sff, firstAir, secondAir];
    files.forEach(filename => fs.writeFileSync(filename, 'original'));
    const candidate = Buffer.from('new SFF'), companions = [firstAir, secondAir].map(filename => ({
      snapshot: captureTarget(fs, filename), content: Buffer.from('new AIR')
    }));
    let failedInstall = false;
    const retainedSff = ['unlink-air', 'unknown-air', 'unreadable-air'].includes(rollbackFault);
    const fault = {
      ...fs,
      renameSync(from, to) {
        if (!failedInstall && from.endsWith('.tmp') && to === secondAir) {
          failedInstall = true;
          throw new Error('failed to install second AIR');
        }
        if (failedInstall && from.endsWith('.rollback') &&
          (rollbackFault === 'rename-air' && to === firstAir || rollbackFault === 'rename-sff' && to === sff)) {
          throw new Error('failed to restore original');
        }
        fs.renameSync(from, to);
      },
      readFileSync(filename, ...args) {
        if (failedInstall && rollbackFault === 'unreadable-air' && filename === firstAir) {
          const error = new Error('injected AIR read failure');
          error.code = 'EACCES';
          throw error;
        }
        return fs.readFileSync(filename, ...args);
      },
      unlinkSync(filename) {
        if (failedInstall && retainedSff && filename === firstAir) {
          if (rollbackFault === 'unknown-air') fs.writeFileSync(filename, 'unrecognized AIR');
          throw new Error('failed to unlink newly installed AIR');
        }
        fs.unlinkSync(filename);
      }
    };
    const token = 'intake-air-fault';
    const backupFor = filename => path.join(root, '.' + path.basename(filename) + '.' + token + '.rollback');
    const text = filename => fs.existsSync(filename) ? fs.readFileSync(filename, 'utf8') : null;
    assert.throws(() => adoptCandidateWithArtifacts(fault, candidate, captureTarget(fs, sff), companions, {
      token, preserveFirstOnCompanionFailure: true
    }), error => {
      assert.equal(error.name, 'MutationRecoveryError');
      assert.match(error.message, /failed to install second AIR/);
      if (retainedSff) {
        assert.ok(error.recoveryFailures.some(item => item.file === sff && item.recovery === backupFor(sff)));
      }
      return true;
    });
    assert.equal(text(secondAir), 'original');
    if (retainedSff) {
      assert.equal(text(firstAir), rollbackFault === 'unknown-air' ? 'unrecognized AIR' : 'new AIR');
      assert.equal(text(sff), 'new SFF');
      assert.equal(text(backupFor(sff)), 'original');
      assert.equal(text(backupFor(firstAir)), 'original');
    } else if (rollbackFault === 'rename-air') {
      assert.equal(text(firstAir), null);
      assert.equal(text(backupFor(firstAir)), 'original');
      assert.equal(text(sff), 'original');
    } else {
      assert.equal(text(firstAir), 'original');
      assert.equal(text(sff), null);
      assert.equal(text(backupFor(sff)), 'original');
    }
  } finally {
    fs.rmSync(root, { recursive: true });
  }
}

exercise('rename-air');
exercise('rename-sff');
exercise('unlink-air');
exercise('unknown-air');
exercise('unreadable-air');
console.log('Paired AIR rollback fault tests passed.');
