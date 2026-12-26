'use strict';

const baseline = require('../data/lua-api.json');
const nightly = require('./lua_nightly_system_delta');
const triggers = require('./lua_trigger_delta');
const VERIFIED_REVISION = 'fb269c975745d3effc447af4c6d74dd2988fc9ba';
const VERIFIED_BUILD = 'ikemen-go-nightly-fb269c975745-windows-x64';
const source = `https://github.com/ikemen-engine/Ikemen-GO/blob/${VERIFIED_REVISION}/src/script.go`;
// Registration and argument reads checked against this exact source revision.
// These are source-verified APIs, not a claim of runtime or whole-build coverage.
const overlay = [
  { name: 'animSetTrans', signature: 'animSetTrans(anim, trans, src, dst)', description: 'Set animation blending. trans accepts default, none, add, add1, addalpha, sub or subadd. Omit both alpha arguments to use defaults; when supplying src, also supply dst.', parameters: 'anim: Anim userdata; trans: string; src: optional integer (0–255); dst: integer required when src is supplied.', returns: 'none' },
  { name: 'textImgSetTrans', signature: 'textImgSetTrans(ts, trans, src, dst)', description: 'Set text sprite blending. default preserves the font color alpha. Omit both alpha arguments to use defaults; when supplying src, also supply dst.', parameters: 'ts: TextSprite userdata; trans: default, none, add, add1, addalpha, sub or subadd; src: optional integer (0–255); dst: integer required when src is supplied.', returns: 'none' },
  { name: 'localRandom', signature: 'localRandom(min, max)', description: 'Return instance-local randomness for visual effects. It is not synchronized across netplay or replays.', parameters: 'min: optional number; max: optional number. No arguments: [0,1); one argument: integer [1,min]; two arguments: integer [min,max].', returns: 'number' }
].map(entry => ({ ...entry, kind: 'function', category: 'Embedded functions', source: `Source-verified ${VERIFIED_REVISION.slice(0,12)}`, documentationLabel: `Source-verified Nightly ${VERIFIED_REVISION.slice(0,12)}`, url: source }));

function targetLabel(capabilities = {}) {
  const target = capabilities.target || capabilities;
  // Project metadata is untrusted: it reaches a Lua file and a consent dialog.
  const clean = value => typeof value === 'string' ? value.replace(/[^A-Za-z0-9 ._+()-]/g, '?').slice(0, 80) : '';
  return clean(target.commit).slice(0,12) || clean(target.buildId) || 'IKEMEN GO 1.0';
}
function verifiedOverlayTarget(target = {}) {
  return target.buildId === VERIFIED_BUILD && target.channel === 'nightly' && target.commit === VERIFIED_REVISION && !target.customFork;
}
// The exact engine build, for a commit whose system Lua has been checked.
function nightlyDeltaTarget(target = {}) {
  return nightly.COMMITS.includes(target.commit) && target.channel === 'nightly' && !target.customFork &&
    target.buildId === `ikemen-go-nightly-${target.commit.slice(0,12)}-windows-x64`;
}
function nightlyCatalog(target) {
  const short = target.commit.slice(0,12);
  const verified = { source: `Source-verified ${short}`, documentationLabel: `Source-verified Nightly ${short}`,
    url: `https://github.com/ikemen-engine/Ikemen-GO/blob/${target.commit}/src/script.go` };
  const kept = baseline.filter(entry => !nightly.REMOVED.includes(entry.name)).map(entry => {
    if (Object.hasOwn(nightly.CHANGED, entry.name)) return { ...entry, ...nightly.CHANGED[entry.name](entry), ...verified };
    // Only systemScriptInit registrations were checked; hooks were not.
    return { ...entry, documentationLabel: entry.category === 'Embedded functions'
      ? `IKEMEN 1.0 baseline description · registered in Nightly ${short}`
      : `IKEMEN 1.0 baseline · target ${short} (baseline APIs unverified on this build)` };
  });
  return [...kept, ...nightly.ADDED.map(entry => ({ parameters: '', returns: '', ...entry, kind: 'function', category: 'Embedded functions', ...verified }))];
}
// Trigger contracts are offered only to an exactly identified build.
function exactStableTarget(target = {}) {
  return target.commit === triggers.STABLE_COMMIT && target.channel === 'stable' && !target.customFork &&
    target.buildId === 'ikemen-go-1.0.0-windows-x64';
}
// playSnd reads 16 optional arguments, the same way in 1.0.0 and the current
// Nightly (script.go); the baseline data lists none. Completion inserts the
// first two, and signature help shows them all.
const PLAY_SND = [
  ['group', 'integer', 'Sound group; negative plays nothing. Default -1.'], ['sound', 'integer', 'Sound number. Default 0.'],
  ['volumescale', 'integer', 'Volume percent. Default 100.'], ['commonSnd', 'boolean', 'Use the common (f) sound prefix.'],
  ['channel', 'integer', 'Channel; -1 is automatic.'], ['lowpriority', 'boolean', 'May be replaced by higher priority.'],
  ['freqmul', 'number', 'Pitch multiplier.'], ['loop', 'boolean', 'Loop when loopcount is 0.'], ['pan', 'number', 'Stereo pan.'],
  ['priority', 'integer', 'Priority level.'], ['loopstart', 'integer', 'Loop start.'], ['loopend', 'integer', 'Loop end.'],
  ['startposition', 'integer', 'Start position.'], ['loopcount', 'integer', 'Loop count; negative is infinite.'],
  ['stopOnGetHit', 'boolean', 'Stop when the character is hit.'], ['stopOnChangeState', 'boolean', 'Stop on a state change.']
];
function withPlaySnd(entry) {
  if (entry.name !== 'playSnd') return entry;
  return { ...entry, signature: 'playSnd(group, sound)', fullSignature: `playSnd(${PLAY_SND.map(([name]) => name).join(', ')})`,
    parameters: PLAY_SND.map(([name, type, text], index) => `${index + 1}: ${name}: ${type}: Optional. ${text}`).join('; '), returns: '' };
}
// The bundled definition declares no parameters, so LuaLS would flag every argument.
function playSndDefinition(content) {
  const lineEnd = content.includes('\r\n') ? '\r\n' : '\n';
  return content.replace(/^function playSnd\(\) end(?=\r?$)/m, () => [
    `---Further optional arguments, in order: ${PLAY_SND.slice(2).map(([name]) => name).join(', ')}.`,
    ...PLAY_SND.slice(0, 2).map(([name, type]) => `---@param ${name}? ${type}`),
    '---@param ... any',
    'function playSnd(group, sound, ...) end'
  ].join(lineEnd));
}
function luaCatalogFor(capabilities = {}) {
  const target = capabilities.target || capabilities;
  if (nightlyDeltaTarget(target)) return [...nightlyCatalog(target).map(withPlaySnd), ...triggers.triggerEntries('nightly', target.commit)];
  const stable = !target.commit && !target.buildId || target.commit === '81c6da71d689625e20db79586815b695da00dd6d' || target.buildId === 'ikemen-go-1.0.0-windows-x64';
  const entries = baseline.map(entry => ({ ...entry, documentationLabel: `IKEMEN 1.0 baseline · target ${targetLabel(capabilities)}${stable ? '' : ' (baseline APIs unverified on this build)'}` }));
  if (exactStableTarget(target)) return [...entries.map(withPlaySnd), ...triggers.triggerEntries('stable')];
  return verifiedOverlayTarget(target) ? [...entries, ...overlay] : entries;
}
function luaApiSignatureHelp(call, capabilities = {}) {
  const entry = luaCatalogFor(capabilities).find(entry => entry.name.toLowerCase() === String(call?.name || '').toLowerCase());
  if (!entry || entry.kind === 'hook') return undefined;
  const signature = entry.fullSignature || entry.signature;
  const args = /\(([^)]*)\)/.exec(signature)?.[1].split(',').map(value => value.trim()).filter(Boolean) || [];
  return { signatures: [{ label: signature, documentation: `${entry.documentationLabel}. ${entry.description} Parameters: ${entry.parameters || 'none'}. Returns: ${entry.returns || 'none'}.`, parameters: args.map(label => ({ label, documentation: entry.parameters || 'See source documentation.' })) }], activeSignature: 0, activeParameter: Math.min(call.activeParameter || 0, Math.max(0,args.length-1)) };
}
function luaOverlayDefinitions(capabilities = {}) {
  if (!verifiedOverlayTarget(capabilities.target || capabilities)) return '';
  return `\n-- Source-verified additions for ${VERIFIED_REVISION}; ${source}\n` + overlay.map(entry => `---${entry.description}\n---${entry.parameters}\n${entry.name==='localRandom'?'---@param min? number\n---@param max? number\n---@return number':`---@param ${entry.name==='animSetTrans'?'anim':'ts'} userdata\n---@param trans string\n---@param src? integer\n---@param dst? integer`}\nfunction ${entry.signature} end\n`).join('\n');
}
// Marks a file generated with shared declarations only; older files lack it.
const DEFINITIONS_MARKER = '-- IKEMaker definitions: shared Stable and Nightly declarations v1';
// Declarations that cannot serve both Stable 1.0 and the current Nightly: the
// function was removed, or its number of parameters differs.
function unsharedDeclarations() {
  const count = signature => (/\(([^)]*)\)/.exec(signature)?.[1] || '').split(',').filter(value => value.trim()).length;
  return [...nightly.REMOVED, ...Object.keys(nightly.CHANGED).filter(name => {
    const base = baseline.find(entry => entry.name === name);
    const signature = base && nightly.CHANGED[name](base).signature;
    return signature && count(signature) !== count(base.signature);
  })];
}
// Comments out each declaration together with the annotation lines above it.
function sharedDefinitions(content) {
  const lineEnd = content.includes('\r\n') ? '\r\n' : '\n', lines = content.split(/\r?\n/);
  for (const name of unsharedDeclarations()) {
    for (let at = 0; at < lines.length; at++) {
      if (!lines[at].startsWith(`function ${name}(`)) continue;
      let from = at;
      while (from > 0 && lines[from - 1].startsWith('---') && !lines[from - 1].startsWith('---@meta')) from--;
      for (let line = from; line <= at; line++) lines[line] = `-- ${lines[line]}`;
    }
  }
  return lines.join(lineEnd);
}
// Every line of generated reference text stays inside a comment.
function inert(text) {
  return String(text).split(/\r\n|\r|\n/).map(line => `-- ${line}`).join('\n');
}
function nightlyReference(target) {
  const entries = nightlyCatalog(target).filter(entry => nightly.ADDED.some(item => item.name === entry.name) ||
    Object.hasOwn(nightly.CHANGED, entry.name));
  return [`Source-verified Nightly ${target.commit}; ${entries[0].url}`,
    `Not on this build: ${nightly.REMOVED.join(', ')}`,
    ...entries.map(entry => [`function ${entry.signature} end`, entry.description, entry.parameters, entry.returns].filter(Boolean).join('\n'))
  ].join('\n\n');
}
function luaDefinitionsContent(content, capabilities = {}) {
  // LuaLS metadata globals apply to the entire workspace, not the selected
  // source's exact engine target, so only shared declarations stay active.
  const target = capabilities.target || capabilities;
  const reference = nightlyDeltaTarget(target) ? nightlyReference(target) : luaOverlayDefinitions(capabilities);
  return [playSndDefinition(sharedDefinitions(content)), DEFINITIONS_MARKER,
    inert(`Selected project target at installation: ${targetLabel(capabilities)}.`),
    inert('Active declarations are those shared by Stable 1.0 and the current Nightly. Removed or differing ones are commented out.'),
    inert('IKEMaker completion, hover and signatures supply them for the selected build. The reference below is inert.'),
    reference ? inert(reference) : ''].join('\n') + '\n';
}
module.exports = { DEFINITIONS_MARKER, VERIFIED_REVISION, overlay, targetLabel, luaCatalogFor, luaApiSignatureHelp, luaOverlayDefinitions, luaDefinitionsContent };
