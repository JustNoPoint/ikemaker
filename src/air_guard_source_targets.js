'use strict';

// AIR and guard/bounds readers only. f39d863 and e97e1c1 use src tree 647eed0ba931cc69c1f5f7b0d3b36189617411c3.
// c09503b shares e97e1c1's Go sources but differs in defaultMotif.ini comments and Lua; not the same tree or runtime.
const NIGHTLY_SHAS = [
  'f39d863d725229e803cf52daa84a8250d4ac3700',
  'e97e1c158301cb4871148f0012156a1c4e86ce96',
  'c09503b3868e50570acddf590ba8d94ec4664011',
];
const STABLE_SHA = '81c6da71d689625e20db79586815b695da00dd6d';

function previewChannel(target) {
  if (!target || typeof target !== 'object') return null;
  if (target.engine !== 'IKEMEN GO') return null;
  if (target.customFork) return null;
  if (target.channel === 'nightly') {
    for (let i = 0; i < NIGHTLY_SHAS.length; i++) {
      if (target.commit === NIGHTLY_SHAS[i]) return 'nightly';
    }
    return null;
  }
  if (target.channel === 'stable') {
    return target.commit === STABLE_SHA ? 'stable' : null;
  }
  return null;
}

module.exports = { previewChannel };
