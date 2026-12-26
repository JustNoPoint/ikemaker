'use strict';
// e97e1c1: same src tree as f39d863 (647eed0ba931cc69c1f5f7b0d3b36189617411c3).
// c09503b: same Go sources as e97e1c1, but different defaultMotif.ini comments and Lua; not the same tree or runtime.
// DEF source pins: exact-match gate for reviewed DEF palette/portrait editing support.
// No runtime consumer verification, no new permissions or writers.
const DEF_SOURCE_COMMIT = 'e97e1c158301cb4871148f0012156a1c4e86ce96';
const DEF_SOURCE_PINS = Object.freeze([DEF_SOURCE_COMMIT, 'c09503b3868e50570acddf590ba8d94ec4664011']);

function extraDefSourcePin(target) {
  if (!target) return null;
  if (target.engine !== 'IKEMEN GO') return null;
  if (target.channel !== 'nightly') return null;
  if (!DEF_SOURCE_PINS.includes(target.commit)) return null;
  if (target.customFork) return null;
  return target.commit;
}

module.exports = { DEF_SOURCE_COMMIT, DEF_SOURCE_PINS, extraDefSourcePin };
