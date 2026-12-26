'use strict';

// Browser entry point. Keep this file self-contained: VS Code web extension
// hosts provide only the `vscode` require shim and do not expose Node modules.
const vscode = require('vscode');
let PACKAGE_VERSION = '';

// BEGIN GENERATED shared language modules (web_embed.py)
// Exact copies of the desktop modules, so both hosts use one catalog. Edit the modules, not this text.
const shared = (() => {
  const modules = {
'./basic_syntax_diagnostics'(module, exports, require) {
function uncomment(line, languageId) {
  const source = String(line), marker = languageId === 'ikemen-cns' ? ';' : '#'; let quote = '', escaped = false;
  for (let index = 0; index < source.length; index += 1) { const value = source[index]; if (quote) { if (escaped) escaped = false; else if (value === '\\') escaped = true; else if (value === quote) quote = ''; continue; } if (value === '"' || value === "'") quote = value; else if (value === marker) return source.slice(0, index); }
  return source;
}
function maskedLine(raw, languageId) {
  const source = uncomment(raw, languageId), output = source.split(''); let quote = '', escaped = false, unterminated = null;
  for (let index = 0; index < source.length; index += 1) {
    const value = source[index];
    if (quote) { output[index] = ' '; if (escaped) escaped = false; else if (value === '\\') escaped = true; else if (value === quote) quote = ''; continue; }
    if (value === '"' || value === "'") { quote = value; unterminated = index; output[index] = ' '; }
  }
  return { text: output.join(''), unterminated: quote ? unterminated : null };
}
module.exports = { uncomment, maskedLine };
},
'./controller_source_fields'(module, exports, require) {
'use strict';
function matchingBrace(masked, open) { let depth = 0; for (let at = open; at < masked.length; at += 1) { if (masked[at] === '{') depth += 1; else if (masked[at] === '}' && --depth === 0) return at; } return -1; }
function commentOffset(raw, syntax) { let quoted = false; for (let at = 0; at < raw.length; at += 1) { if (raw[at] === '"' && raw[at - 1] !== '\\') quoted = !quoted; if (!quoted && ((syntax === 'cns' && raw[at] === ';') || (syntax === 'zss' && raw[at] === '#'))) return at; } return raw.length; }
function fields(source, masked, start, end, separator, syntax) {
  const body = masked.slice(start, end), pattern = new RegExp(`(?:^|[;\\r\\n])[ \\t]*([A-Za-z_][A-Za-z0-9_.]*)[ \\t]*${separator}[ \\t]*([^\\r\\n;}]*)`, 'gim'), output = new Map(); let match;
  while ((match = pattern.exec(body))) {
    const keyAt = match[0].indexOf(match[1]), separatorAt = match[0].indexOf(separator, keyAt + match[1].length), rawStart = start + match.index + separatorAt + separator.length, rawEnd = start + match.index + match[0].length, full = source.slice(rawStart, rawEnd), visible = full.slice(0, commentOffset(full, syntax)), leading = visible.length - visible.trimStart().length, trailing = visible.length - visible.trimEnd().length;
    const item = { name: match[1], expression: source.slice(rawStart + leading, rawStart + visible.length - trailing), start: rawStart + leading, end: rawStart + visible.length - trailing };
    const key = match[1].toLowerCase(); if (!output.has(key)) output.set(key, []); output.get(key).push(item);
  }
  return output;
}
function literalString(expression) { const match = /^\s*"((?:\\.|[^"\\])*)"\s*$/.exec(String(expression || '')); return match ? match[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\') : null; }
module.exports = { matchingBrace, commentOffset, fields, literalString };
},
'./def_model'(module, exports, require) {
function uncomment(line) {
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    if (line[index] === '"' && line[index - 1] !== '\\') quoted = !quoted;
    if (line[index] === ';' && !quoted) return line.slice(0, index);
  }
  return line;
}
module.exports = { uncomment };
},
'./engine_names'(module, exports, require) {
'use strict';

// What the exact IKEMEN sources accept, read from the source of each listed build (see data/engine-names.json). For those
// builds this settles which controller parameters are offered. For any other build the ordinary rules decide.
const DATA = require('../data/engine-names.json');
const bits = new Map(DATA.builds.map((build, at) => [build.commit, 1 << at]));
const ALL = (1 << DATA.builds.length) - 1;
const key = value => String(value || '').trim().toLowerCase();
let observed = () => false;
// Help for palette effect options that the bundled 1.0 pages do not describe, from IKEMEN's own wiki page.
const HELP = {
  scroll: 'Moves the palette colors along by this many places. Nightly builds only.',
  sinscroll: 'Amplitude and period of a repeating palette scroll. Nightly builds only.',
  alpha: 'Source and destination strength from 0 to 256. It works only together with trans.',
  waveform: 'Shape of every sin effect: sine (the default), saw, triangle or square. A string expression also works. Nightly builds only.'
};
const helpFor = (controller, name) => /(?:^|\.)alpha$/.test(name) ? HELP.alpha : /param\.?p?#$/.test(name) ? 'One value for the custom shader, numbered from 0 to 15.' : /palfx|^modifybgctrl$/.test(`${controller}.${name}`) && HELP[name.split('.').pop()];

function bitOf(target) {
  return target?.channel !== 'custom' && !target?.customFork && bits.get(key(target?.commit)) || 0;
}
// Every controller takes these, so no source lists them per controller.
const COMMON = new Set(['ignorehitpause', 'persistent', 'redirectid']);
// The numbered names 0 to 15 share one row, written with # in place of the number.
const row = (controller, name) => { const names = DATA.parameters[key(controller)], id = key(name); if (!names) return undefined; if (Object.hasOwn(names, id)) return names[id];
  const number = /^(.*\D)(\d+)$/.exec(id); return number && Number(number[2]) <= 15 && Object.hasOwn(names, `${number[1]}#`) ? names[`${number[1]}#`] : undefined; };
// Gives every controller its full parameter list. Written entries keep their own help. A pattern from a documentation page,
// such as shader.paramX, and a misspelled or unknown name are left out; a later discovery keeps its own evidence.
function complete(rows) {
  return rows.map(entry => {
    const names = DATA.parameters[key(entry?.name)];
    if (!names || !Array.isArray(entry.params)) return entry;
    const have = new Set(), params = [], id = key(entry.name);
    for (const item of entry.params) {
      const own = typeof item === 'string' ? { name: item } : item, name = key(own.name), found = row(id, name);
      if (have.has(name) || pattern(id, name)) continue;
      if (!found && !COMMON.has(name) && !own.numbered && !own.upstreamDiscovered) continue;
      have.add(name);
      params.push(found && (found[0] !== ALL || own.capabilityId) ? { ...own, engineOf: id } : own);
    }
    for (const [name, [, placeholder, required]] of Object.entries(names)) if (!have.has(name)) {
      const description = helpFor(id, name), numbered = name.endsWith('#') ? { name: name.replace('#', '0'), numbered: name.slice(0, -1), first: 0 } : {};
      params.push({ name, placeholder, required: required === 1, engineOf: id, ...(description ? { description } : {}), ...numbered });
    }
    return { ...entry, params };
  });
}
// undefined: this build is not listed, or the entry is not one of these names.
function available(entry, snapshot = {}) {
  const found = entry?.engineOf && row(entry.engineOf, entry.name);
  if (!found) return undefined;
  const bit = bitOf(snapshot.target);
  if (bit) return (found[0] & bit) !== 0;
  if (entry.capabilityId) return undefined;
  return found[0] === ALL || observed(entry.engineOf, key(entry.name), snapshot.target) === true;
}
// The rows for a host that has only the bundled 1.0 catalogs. An exact build gets every name it accepts; any other build
// gets the names that all listed builds share.
function portable(controllers, triggers, snapshot) {
  const bit = bitOf(snapshot?.target), has = (names, entry) => { const mask = names[key(String(entry.name).replace(/\(.*$/, ''))]; return bit ? (mask & bit) !== 0 : mask === ALL; };
  const plain = ({ capabilityId, capabilityAugmentations, ...entry }) => entry;
  const rows = [...controllers, ...extra().controllers].filter(entry => has(DATA.controllers, entry)).map(plain);
  return { exact: bit !== 0,
    controllers: complete(rows.map(entry => ({ ...entry, params: (entry.params || []).filter(item => typeof item === 'string' || !item.capabilityId) }))).map(entry => ({ ...entry, params: entry.params.filter(item => available(item, snapshot) !== false) })),
    triggers: [...triggers, ...extra().triggers].filter(entry => has(DATA.triggers, entry)).map(plain) };
}
// Names that IKEMEN's pages mention or that look alike, but that no checked build compiles.
const ABSENT = {
  'controller:guard': 'There is no Guard state controller. For guard values use GuardPointsAdd, GuardPointsSet or GuardBreakSet, and on Nightly GuardDef.',
  'trigger:indialogue': 'The wiki describes InDialogue, but the engine does not compile it. On Nightly 691cddf or later, DialogueVar reports the running dialogue.',
  'trigger:isclsnproxy': 'IsClsnProxy is not a trigger. Use HelperVar(clsnproxy) inside a helper.'
};
const KIND = { controller: 'controllers', trigger: 'triggers', syntax: 'syntax', lua: 'lua' };
// How a documentation page writes a family of numbered names, and the real names behind it.
function pattern(controller, name) {
  const id = key(name), names = DATA.parameters[key(controller)] || {}, own = list => list.filter(item => row(controller, item));
  if (Object.hasOwn(names, id)) return null;
  const made = (real, says) => own(real).length ? { real: own(real), says } : null;
  if (/(?:^|\.)paramx$/.test(id)) { const base = id.slice(0, -1); return made([`${base}0`], `${base}0 to ${base}15`); }
  if (/shaderparam\.px$/.test(id)) { const base = id.slice(0, -1); return made([`${base}0`], `${base}0 to ${base}15`); }
  if (/tex(?:ture)?x\./.test(id)) { const real = ['1', '2'].map(number => id.replace(/x\.(?=[a-z]+$)/, `${number}.`)); return made(real, real.join(' and ')); }
  if (id === 'flagn') return made(['flag', 'flag8'], 'flag, and flag2 to flag8');
  if (key(controller) === 'dialogue' && id === 'speakerx') return { real: [], bits: 12, says: 'speaker1, speaker2 and so on' };
  return null;
}
const STATE_TIME = { name: 'StateTime', signature: 'StateTime', description: "Another name for Time: the number of ticks elapsed in the player's current state.", arguments: 'none', returnType: 'int', kind: 'trigger', status: 'new', source: 'Read from the IKEMEN source', url: 'https://github.com/ikemen-engine/Ikemen-GO/blob/9097056ff36da9019ab7820e0e19892372ca1078/src/compiler.go#L4357' };
const ALIAS = { 'trigger:statetime': 'Another name for Time. Both compile to the same value.' };
const MISSPELLED = { 'parameter:explod:ownppal': 'A spelling mistake on the documentation page. The parameter is ownpal.' };
// What the checked builds say about one log entry: { kind, builds: [{ label, has }], none, note }. kind is name, alias,
// pattern, common, misspelled or absent.
function evidence({ kind, name, parent } = {}) {
  const names = kind === 'parameter' ? DATA.parameters[key(parent)] : DATA[KIND[kind]]; if (!names) return null;
  const id = [kind, ...kind === 'parameter' ? [key(parent)] : [], key(name)].join(':'), family = kind === 'parameter' ? pattern(parent, name) : null;
  const own = kind === 'parameter' ? row(parent, name) : Object.hasOwn(names, key(name)) ? names[key(name)] : 0;
  let mask = Array.isArray(own) ? own[0] : own || 0, type = mask ? 'name' : 'absent', note = ABSENT[id] || '';
  if (ALIAS[id]) { type = 'alias'; note = ALIAS[id]; }
  else if (family) { type = 'pattern'; mask = family.bits || family.real.reduce((bits, item) => bits | row(parent, item)[0], 0); note = `The page writes a pattern, not a name. The real names are ${family.says}.`; }
  else if (!mask && kind === 'parameter' && COMMON.has(key(name))) { type = 'common'; mask = ALL; note = 'Every state controller accepts it.'; }
  else if (MISSPELLED[id]) { type = 'misspelled'; note = MISSPELLED[id]; }
  return { kind: type, builds: DATA.builds.map((build, at) => ({ label: build.label, has: (mask & 1 << at) !== 0 })), none: mask === 0, note };
}
// Whether IKEMaker itself offers it. A pattern counts through its real names, an alias as itself.
const covers = record => { const found = evidence(record); return Boolean(found && !found.none && ['parameter', 'trigger', 'controller'].includes(record.kind)); };
// Problems for parameters that a listed build has, but not this one, and for the names above. CNS code still loads there and
// the engine ignores the parameter; ZSS code does not load.
function issues(text, languageId, snapshot = {}) {
  const bit = bitOf(snapshot.target); if (!bit) return [];
  const zss = languageId === 'zss', lines = String(text).split(/\r?\n/), found = [], { maskedLine } = require('./basic_syntax_diagnostics');
  const label = DATA.builds[Math.log2(bit)].label, since = mask => { const build = DATA.builds.find((_, at) => mask & 1 << at); return /^Nightly/.test(build.label) ? `It needs ${build.label} or later.` : `${build.label} has it, but later builds removed it.`; };
  const add = (line, start, length, severity, message) => found.push({ line, start, length, severity, code: 'unsupported-engine-parameter', message });
  let type = '', section = false; const open = [];
  const parameter = (line, start, name, controller) => {
    const names = DATA.parameters[key(controller)], found = names && row(controller, name); if (!found || found[0] & bit) return;
    add(line, start, name.length, zss ? 'error' : 'warning', `${controller}.${name} is not in ${label}. ${since(found[0])}${zss ? '' : ' This build ignores it.'}`);
  };
  lines.forEach((raw, line) => {
    const code = maskedLine(raw, languageId).text;
    if (zss) {
      // Braces keep the open controller; a name with a colon at the start of a statement is a parameter.
      for (const token of code.matchAll(/([A-Za-z_]\w*)?\s*\{|\}|;|(?<=^\s*|[{;]\s*)([A-Za-z_][\w.]*)\s*:/g)) {
        if (token[0].endsWith('{')) open.push(token[1] || ''); else if (token[0] === '}') open.pop();
        else if (token[2] && open.at(-1)) parameter(line, token.index, token[2], open.at(-1));
      }
      const guard = /^\s*(?:if|else\s+if|while)\b/i.test(code) || /\blet\b/i.test(code); if (guard) for (const token of code.matchAll(/\b(indialogue|isclsnproxy)\b/gi)) add(line, token.index, token[0].length, 'error', ABSENT[`trigger:${key(token[0])}`]);
      return;
    }
    const head = /^\s*\[\s*([^\]]+)\]/.exec(code);
    if (head) { section = /^state\s/i.test(head[1]); type = ''; for (let at = line + 1; section && at < lines.length && !/^\s*\[/.test(lines[at]); at += 1) { const row = /^\s*type\s*=\s*([A-Za-z_]\w*)/i.exec(maskedLine(lines[at], languageId).text); if (row) { type = row[1]; break; } } return; }
    if (!section) return;
    const field = /^\s*([A-Za-z_][\w.]*)\s*=/.exec(code); if (!field) return;
    if (/^trigger(?:all|\d+)$/i.test(field[1])) { for (const token of code.matchAll(/\b(indialogue|isclsnproxy)\b/gi)) add(line, token.index, token[0].length, 'error', ABSENT[`trigger:${key(token[0])}`]); return; }
    if (type) parameter(line, code.indexOf(field[1]), field[1], type);
  });
  return found.slice(0, 200);
}
// One report per place: another check may already have named the same word.
function addIssues(all, own) { for (const issue of own) if (!all.some(item => item.line === issue.line && item.start === issue.start)) all.push(issue); }
// StateTime is not in the bundled pages, but every checked build compiles it.
const extra = () => ({ controllers: DATA.extra.controllers.map(entry => ({ ...entry, params: [] })), triggers: DATA.extra.triggers });
module.exports = { STATE_TIME, addIssues, extra, complete, available, portable, evidence, covers, issues, observe: check => { observed = check; } };
},
'./engine_registry_model'(module, exports, require) {
const TARGET_SCHEMA = 1;
const CHANNELS = ['stable', 'patch', 'nightly', 'custom'];
const STABLE_BUILD_ID = 'ikemen-go-1.0.0-windows-x64';
const STABLE_TARGET = Object.freeze({
  schemaVersion: TARGET_SCHEMA,
  buildId: STABLE_BUILD_ID,
  engine: 'IKEMEN GO', channel: 'stable', version: '1.0.0',
  commit: '81c6da71d689625e20db79586815b695da00dd6d',
  platform: 'windows-x64', customFork: null
});
function clean(value) { return String(value == null ? '' : value).trim(); }
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function validSha(value) { const text = clean(value).toLowerCase(); return /^[a-f0-9]{64}$/.test(text) ? text : null; }
function normalizeTarget(raw) {
  if (!raw || typeof raw !== 'object' || !clean(raw.buildId)) return clone(STABLE_TARGET);
  const channel = clean(raw.channel).toLowerCase();
  const target = {
    schemaVersion: TARGET_SCHEMA, buildId: clean(raw.buildId).toLowerCase(),
    engine: clean(raw.engine) || 'IKEMEN GO', channel: CHANNELS.includes(channel) ? channel : 'custom',
    version: clean(raw.version), commit: clean(raw.commit).toLowerCase(),
    platform: clean(raw.platform) || 'unknown', customFork: null,
    installationId: clean(raw.installationId), executableSha256: validSha(raw.executableSha256),
    artifactSha256: validSha(raw.artifactSha256), identityStatus: clean(raw.identityStatus).toLowerCase() || 'unbound'
  };
  if (target.channel === 'custom') target.customFork = {
    baseBuildId: clean(raw.customFork?.baseBuildId).toLowerCase(),
    patches: Array.isArray(raw.customFork?.patches) ? raw.customFork.patches.map(clean).filter(Boolean) : []
  };
  return target;
}
module.exports = { clean, clone, validSha, normalizeTarget };
},
'./lua_trigger_delta'(module, exports, require) {
'use strict';
// Lua character trigger contracts that differ between IKEMEN GO 1.0.0
// (script.go at 81c6da71d689) and Nightly db0a5645e60b (caa5f22d583c carries a
// byte-identical script.go). Registered by triggerFunctions, not as system
// functions, and unrelated to CNS trigger syntax. They read the current
// redirected character, so they need a live player context. Source-verified only.

const STABLE_COMMIT = '81c6da71d689625e20db79586815b695da00dd6d';
const CATEGORY = 'Character triggers';

// Registered in both builds with a different internal body, where script.go
// shows no argument or return change. Formatting or values produced by helpers
// outside script.go are not verified. No entry is offered for these.
const IMPLEMENTATION_ONLY = Object.freeze(['angle', 'clsnVar', 'hitDefVar', 'moveType', 'p2MoveType', 'p2StateType',
  'physics', 'prevMoveType', 'prevStateType', 'stateType', 'teamMode', 'xAngle', 'yAngle']);

// Changed public contracts. newKeys are selector strings only Nightly accepts.
const keyed = (name, signature, parameters, returns, what, newKeys, example) =>
  ({ name, newKeys, both: { signature, parameters, returns, description: what, example } });
const BY_ID = '1: id: int.; 2: index: int: Which match of that id.; 3: name: string: Property name.';
const CHANGED = Object.freeze([
  { name: 'map',
    stable: { signature: 'map(name)', parameters: '1: name: string: Map name (not case sensitive).',
      returns: 'number', description: 'Read a map value.', example: "map('combo')" },
    nightly: { signature: 'map(name, index)', parameters: '1: name: string: Map name (not case sensitive).; 2: index: int: Optional. 0 reads the base name, a positive number reads that bracket index of the name, and a negative number is invalid.',
      returns: 'number|string: the stored type.', description: 'Read a map value.', example: "map('combo', 2)" } },
  { name: 'const',
    stable: { signature: 'const(name)', parameters: '1: name: string: Constant name.', returns: 'number',
      description: 'Read a character constant.', example: "const('data.life')" },
    nightly: { signature: 'const(name)', parameters: '1: name: string: Constant name.', returns: 'number|string: text constants are returned as strings.',
      description: 'Read a character constant.', example: "const('data.life')" } },
  { name: 'stageConst',
    stable: { signature: 'stageConst(name)', parameters: '1: name: string: Stage constant name.', returns: 'number',
      description: 'Read a stage constant.', example: "stageConst('name')" },
    nightly: { signature: 'stageConst(name)', parameters: '1: name: string: Stage constant name.', returns: 'number|string: text constants are returned as strings.',
      description: 'Read a stage constant.', example: "stageConst('name')" } },
  { name: 'hitDefAttr',
    stable: { signature: 'hitDefAttr()', parameters: '', returns: 'string: empty unless the move type is A.',
      description: 'Read the HitDef attribute.', example: 'hitDefAttr()' },
    nightly: { signature: 'hitDefAttr()', parameters: '', returns: 'string: reported in any move type.',
      description: 'Read the HitDef attribute.', example: 'hitDefAttr()' } },
  { name: 'reversalDefAttr',
    stable: { signature: 'reversalDefAttr()', parameters: '', returns: 'string: empty unless the move type is A.',
      description: 'Read the ReversalDef attribute.', example: 'reversalDefAttr()' },
    nightly: { signature: 'reversalDefAttr()', parameters: '', returns: 'string: reported in any move type.',
      description: 'Read the ReversalDef attribute.', example: 'reversalDefAttr()' } },
  keyed('bgmVar', 'bgmVar(name)', '1: name: string: Music property.', 'value of the property',
    'Read a music property.', ['samplerate'], "bgmVar('position')"),
  keyed('soundVar', 'soundVar(id, name)', '1: id: int.; 2: name: string: Sound property.', 'value of the property',
    'Read a property of a playing sound.', ['samplerate'], "soundVar(0, 'priority')"),
  keyed('explodVar', 'explodVar(id, index, name)', BY_ID, 'value of the property',
    'Read an explod property.', ['animprefix', 'shader'], "explodVar(100, 0, 'animelem')"),
  keyed('projVar', 'projVar(id, index, name)', BY_ID, 'value of the property',
    'Read a projectile property.', ['animprefix', 'shader'], "projVar(100, 0, 'animelem')"),
  keyed('getHitVar', 'getHitVar(name)', '1: name: string: GetHitVar field.', 'value of the field',
    'Read a get-hit variable.', ['hit', 'reversed', 'sparkx', 'sparky'], "getHitVar('hitcount')"),
  keyed('moveHitVar', 'moveHitVar(name)', '1: name: string: MoveHitVar field.', 'value of the field',
    'Read a move-hit variable.', ['cornerpush.velmul'], "moveHitVar('cornerpush.veloff')"),
  keyed('palFxVar', 'palFxVar(name)', '1: name: string: PalFX field; bg. and all. prefixes select those effects.', 'value of the field',
    'Read a palette effect value.', ['scroll', 'bg.scroll', 'all.scroll'], "palFxVar('hue')"),
  keyed('stageBgVar', 'stageBgVar(id, index, name)', BY_ID, 'value of the property',
    'Read a stage background element property. The animation element numbers are returned as stored.',
    ['animelem', 'animelemtime', 'animloopcount', 'animtime'], "stageBgVar(0, 0, 'actionno')"),
  { ...keyed('stageVar', 'stageVar(name)', '1: name: string: Stage setting.', 'value of the setting, or "" when unknown',
    'Read a stage setting.', ['camera.zboundtop', 'camera.zboundbot', 'camera.ztension', 'camera.ztensionvel',
      'camera.zautocenter', 'bound.zscreentop', 'bound.zscreenbottom', 'shadow.shader', 'reflection.shader'],
    "stageVar('camera.boundlow')"),
    note: { stable: 'On 1.0.0, scaling.botscale returns the top scale.', nightly: 'scaling.botscale now returns the bottom scale.' } }
]);

const simple = (name, signature, returns, description, parameters = '') =>
  Object.freeze({ name, signature, parameters, returns, description, example: signature });
// Registered only by Nightly.
const ADDED = Object.freeze([
  Object.freeze({ ...simple('analog', 'analog(axis)', 'number', 'Read an analog input axis. Any other axis name raises an error.',
    '1: axis: string: leftx, lefty, rightx, righty, lefttrigger or righttrigger.'), example: "analog('leftx')" }),
  simple('animLoopCount', 'animLoopCount()', 'number', 'Loop count of the current animation, or 0 without one.'),
  simple('animPrefix', 'animPrefix()', 'string', 'Effect prefix of the current animation; "s" for the character\'s own.'),
  simple('bindID', 'bindID()', 'number', 'ID reported by the current binding.'),
  simple('customBoundLeft', 'customBoundLeft()', 'number', 'Left custom bound.'),
  simple('customBoundRight', 'customBoundRight()', 'number', 'Right custom bound.'),
  simple('customBoundZTop', 'customBoundZTop()', 'number', 'Top custom depth bound.'),
  simple('customBoundZBottom', 'customBoundZBottom()', 'number', 'Bottom custom depth bound.'),
  simple('groundAngle', 'groundAngle()', 'number', 'Current ground angle.'),
  simple('inRunState', 'inRunState()', 'boolean', 'Whether the character is in a run state.'),
  simple('spritePlayerNo', 'spritePlayerNo()', 'number', 'One-based player number whose sprites are in use.')
]);
// Registered from one Nightly commit on.
const LATER = Object.freeze([
  Object.freeze({ ...simple('dialogueVar', 'dialogueVar(name)', 'string for cue; boolean for skipped; number for line, side and playerid. Any other name raises an error.',
    'Read the text being typed by Dialogue or VictoryQuote. A cue is returned for one frame; a skipped cue is not returned.',
    '1: name: string: cue, line, side, playerid or skipped (not case sensitive).'), example: "dialogueVar('cue') == 'voice1'",
    commits: Object.freeze(['691cddf58f170934fa058f0ee5d9dc6b5fdc5789', '9097056ff36da9019ab7820e0e19892372ca1078']) })
]);

// Catalog entries for one build: 'stable' or 'nightly'.
function triggerEntries(build, commit) {
  const nightly = build === 'nightly';
  const revision = nightly ? commit : STABLE_COMMIT;
  const short = revision.slice(0, 12);
  const label = `Source-verified ${nightly ? 'Nightly' : 'Stable'} ${short}`;
  const entry = (name, value, extra = '') => ({
    name, signature: value.signature, parameters: value.parameters, returns: value.returns,
    description: [value.description, extra, `Needs a live player context. Example: ${value.example}`].filter(Boolean).join(' '),
    kind: 'function', category: CATEGORY, source: `Source-verified ${short}`, documentationLabel: label,
    url: `https://github.com/ikemen-engine/Ikemen-GO/blob/${revision}/src/script.go`
  });
  const changed = CHANGED.map(item => {
    if (!item.newKeys) return entry(item.name, item[build]);
    const keys = `${nightly ? 'Added since 1.0.0' : 'Not on this build'}: ${item.newKeys.join(', ')}.`;
    return entry(item.name, item.both, [keys, item.note?.[build]].filter(Boolean).join(' '));
  });
  return nightly ? [...changed, ...[...ADDED, ...LATER.filter(item => item.commits.includes(commit))].map(item => entry(item.name, item))] : changed;
}

module.exports = { STABLE_COMMIT, CATEGORY, IMPLEMENTATION_ONLY, CHANGED, ADDED, LATER, triggerEntries };
},
'./motif_presentation_catalog'(module, exports, require) {
'use strict';

// Screenpack keys added by Nightly 691cddf58f17: rectangle borders, cursor alpha, team victory quotes and the talking
// winner's portrait. Sections, value counts and defaults are read from motif.go and defaultMotif.ini at that commit.
// Names and values only; drawing them is not covered here. Nothing here changes authored text.
const { generation } = require('./speech_text_assistance');
const { uncomment } = require('./def_model');
const URL = 'https://github.com/ikemen-engine/Ikemen-GO/blob/691cddf58f170934fa058f0ee5d9dc6b5fdc5789/src/resources/defaultMotif.ini';

const MENUS = ['title_info', 'option_info', 'replay_info', 'attract_mode', /pause.*menu$/];
// Where each rectangle exists in motif.go.
const RECTANGLES = Object.freeze([
  ['menu.boxbg', 'boxbg', MENUS], ['menu.boxcursor', 'boxcursor', MENUS],
  ['overlay', 'overlay', ['infobox', 'continue_screen', 'victory_screen', 'win_screen', 'challenger_info', 'hiscore_info', 'warning_info', /.results.*screen$/, /pause.*menu$/]],
  ['footer.overlay', 'overlay', ['title_info']], ['connecting.overlay', 'overlay', ['title_info']],
  ['textinput.overlay', 'overlay', ['title_info', 'option_info']], ['movelist.overlay', 'overlay', [/pause.*menu$/]]
]);
const BYTE = { min: 0, max: 255 };
const borderKeys = (prefix, kind) => [
  { key: `${prefix}.border.width`, count: 4, fallback: '0, 0, 0, 0', value: '0, 0, 0, 2', min: 0, text: 'Border thickness inside the rectangle: left, top, right, bottom, in local coordinates. 0, 0, 0, 2 gives an underline.' },
  { key: `${prefix}.border.col`, count: 3, fallback: '255, 255, 255', ...BYTE, text: 'Border color: red, green, blue.' },
  { key: `${prefix}.border.alpha`, count: 2, fallback: '255, 0', ...BYTE, text: 'Border blending: source, destination. 255, 0 is opaque.' + (kind === 'boxcursor' ? ' Used while border.pulse has no amplitude or period.' : '') },
  ...(kind === 'boxcursor' ? [
    { key: `${prefix}.border.pulse`, count: 3, fallback: '0, 0, 0', value: '191, 64, 32', text: 'Border alpha pulse: midpoint, amplitude, period in frames. Separate from the cursor\'s own pulse. Only boxcursor has it.' },
    { key: `${prefix}.alpha`, count: 2, fallback: '255, 0', ...BYTE, text: 'Cursor fill blending: source, destination. Used when boxcursor.pulse is 0, 0, 0. 0, 255 leaves only the border.' }] : [])
];
const matches = (rule, section) => typeof rule === 'string' ? rule === section : rule.test(section);
const VICTORY = Object.freeze([
  { key: 'winquote.switchtime', count: 1, fallback: '30', text: 'Ticks a fully typed quote stays before the next teammate\'s quote.' },
  { key: 'winquote.team.enabled', count: 1, fallback: '0', choices: ['0', '1'], text: '1 also shows the quotes of winning teammates who ran VictoryQuote, after the leader\'s. Only teammates shown by p1.num count. VictoryQuote\'s team parameter overrides it.' },
  ...[1, 3, 5, 7, 2, 4, 6, 8].flatMap(player => ['', '.face2'].flatMap(face => [
    { key: `p${player}${face}.active.spr`, count: 2, fallback: '-1, 0', value: '9000, 2', player, text: 'Portrait sprite shown while this winner\'s quote is typed: group, number. Position and other settings come from the standard portrait.' },
    { key: `p${player}${face}.active.anim`, count: 1, fallback: '-1', value: '9000', player, text: 'Portrait animation shown while this winner\'s quote is typed. -1 uses the standard portrait.' }]))
]);
const sectionId = name => String(name || '').trim().toLowerCase().replace(/^[a-z]{2}\./, '').replace(/\s+/g, '_');
function rowsFor(section) {
  return [...RECTANGLES.filter(([, , rules]) => rules.some(rule => matches(rule, section))).flatMap(([prefix, kind]) => borderKeys(prefix, kind)), ...(section === 'victory_screen' ? VICTORY : [])];
}
const NEW_KEY = /(?:^|\.)(?:overlay|boxbg|boxcursor)\.border\.\w+$|(?:^|\.)boxcursor\.alpha$/;
const supported = snapshot => generation(snapshot) === 'colon';

function motifIssues(text, snapshot) {
  const kind = generation(snapshot); if (!kind || !/border\.|boxcursor\.alpha|winquote\.(?:switchtime|team)|\.active\.(?:spr|anim)/i.test(text)) return [];
  const output = []; let section = '';
  String(text).replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, line) => {
    const code = uncomment(raw), head = /^\s*\[([^\]]+)\]/.exec(code); if (head) { section = sectionId(head[1]); return; }
    const entry = /^(\s*)([A-Za-z0-9_.]+)(\s*=\s*)(.*?)\s*$/.exec(code); if (!entry) return;
    const key = entry[2].toLowerCase(), at = entry[1].length, valueAt = at + entry[2].length + entry[3].length, value = entry[4], rows = rowsFor(section), known = rows.find(row => row.key === key);
    const push = (start, length, severity, code, message) => output.push({ line, start, length: Math.max(1, length), severity, code, message });
    if (!known) {
      // Only names this module knows about; every other key is left alone.
      if (!NEW_KEY.test(key) || !rows.length) return;
      if (kind === 'colon') push(at, key.length, 'warning', 'motif-key-not-read', /\.pulse$/.test(key) && rows.some(row => row.key === key.replace(/pulse$/, 'width')) ? 'Only boxcursor supports border.pulse.' : `${entry[2]} is not read in this section.`);
      return;
    }
    if (kind !== 'colon') { push(at, key.length, 'information', 'motif-key-newer', `${entry[2]} needs Nightly 691cddf (25 December 2026) or later. This project target ignores it.`); return; }
    if (!value) return;
    const parts = value.split(',').map(part => part.trim());
    if (known.choices) { if (!/^(?:[01]|true|false)$/i.test(value)) push(valueAt, value.length, 'warning', 'motif-value', `${entry[2]} is 0 or 1.`); return; }
    if (parts.length !== known.count || !parts.every(part => /^[+-]?\d+$/.test(part))) { push(valueAt, value.length, 'warning', 'motif-value', `${entry[2]} takes ${known.count} whole number${known.count === 1 ? '' : 's'}. Default ${known.fallback}.`); return; }
    if (parts.some(part => known.min !== undefined && Number(part) < known.min || known.max !== undefined && Number(part) > known.max)) push(valueAt, value.length, 'warning', 'motif-value', `${entry[2]} values ${known.max === undefined ? 'cannot be negative' : `go from ${known.min} to ${known.max}`}.`);
  });
  return output;
}
function cursor(text, line, character) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/), current = lines[line]; if (current === undefined) return null;
  let head = line - 1; while (head >= 0 && !/^\s*\[[^\]]+\]/.test(uncomment(lines[head]))) head -= 1;
  return head < 0 ? null : { lines, head, current, section: sectionId(/\[([^\]]+)\]/.exec(lines[head])[1]), prefix: current.slice(0, character) };
}
function motifCompletions(text, line, character, snapshot) {
  const at = supported(snapshot) && cursor(text, line, character), typed = at && /^(\s*)([A-Za-z0-9_.]*)$/.exec(at.prefix); if (!typed) return [];
  const written = new Set(); for (let row = at.head + 1; row < at.lines.length && !/^\s*\[/.test(at.lines[row]); row += 1) { const key = row !== line && /^\s*([\w.]+)\s*=/.exec(at.lines[row]); if (key) written.add(key[1].toLowerCase()); }
  const rest = at.current.slice(character), tail = /^[\w.]*/.exec(rest)[0].length, assigned = /^\s*=/.test(rest.slice(tail));
  // Winners normally use the odd slots; the others stay valid but are not offered.
  return rowsFor(at.section).filter(row => !(row.player % 2 === 0) && !written.has(row.key) && row.key.startsWith(typed[2].toLowerCase()))
    .map(row => ({ row, start: typed[1].length, end: character + tail, insert: assigned ? row.key : `${row.key} = ${row.value || row.fallback}` }));
}
function motifHover(text, line, character, snapshot) {
  const kind = generation(snapshot), at = kind && cursor(text, line, character), entry = at && /^(\s*)([\w.]+)\s*=/.exec(at.current); if (!entry) return null;
  const start = entry[1].length, end = start + entry[2].length; if (character < start || character > end) return null;
  const row = rowsFor(at.section).find(item => item.key === entry[2].toLowerCase()); if (!row) return null;
  return { title: row.key, start, end, url: URL, summary: `${row.text} Default ${row.fallback}.${kind === 'colon' ? '' : ' Needs Nightly 691cddf (25 December 2026) or later. This project target ignores it.'}` };
}
function completionItems(vscode, rows, line) {
  return rows.map(({ row, start, end, insert }, index) => {
    const item = new vscode.CompletionItem(row.key, vscode.CompletionItemKind.Property);
    item.insertText = insert; item.detail = `Screenpack · ${row.count === 1 ? 'one value' : `${row.count} values`}, default ${row.fallback}`; item.documentation = row.text;
    item.range = new vscode.Range(line, start, line, end); item.sortText = `0-${String(index).padStart(3, '0')}`; return item;
  });
}
// VS Code shortens the selected name to make room for the detail beside it, and these names differ at their end. The
// detail moves to the first line of the description, so the whole name stays visible.
const nativeItems = items => { for (const item of items) { item.documentation = `${item.detail}\n\n${item.documentation || ''}`.trim(); item.detail = undefined; } return items; };
const isDef = document => /\.def$/i.test(document?.fileName || document?.uri?.fsPath || '');
// Native .def editors. Viewer editors get the same rows through the shared language provider.
function register(vscode, context, getCapabilities) {
  context.subscriptions.push(vscode.languages.registerCompletionItemProvider({ language: 'ikemen-def', scheme: 'file' }, {
    provideCompletionItems: (document, position, token) => token?.isCancellationRequested ? [] : nativeItems(completionItems(vscode, motifCompletions(document.getText(), position.line, position.character, getCapabilities(document.uri)), position.line))
  }, '.'));
}

module.exports = { rowsFor, sectionId, motifIssues, motifCompletions, motifHover, completionItems, nativeItems, isDef, register };
},
'./project_context_model'(module, exports, require) {
'use strict';

const path = require('path');

function slash(value) { return path.resolve(String(value || '.')).replace(/\\/g, '/'); }
function within(filename, root) { const file = `${slash(filename).toLowerCase()}/`, base = `${slash(root).toLowerCase().replace(/\/$/, '')}/`; return file.startsWith(base); }
function relativeTo(filename, root) { return within(filename, root) ? slash(filename).slice(slash(root).length).replace(/^\//, '') : ''; }

function matchedProject(filename, workspaceRoot, registry) {
  const candidates = [];
  for (const project of registry.projects || []) for (const root of project.roots || []) {
    const absolute = path.isAbsolute(root) ? root : path.resolve(registry.__root || workspaceRoot, root);
    if (within(filename, absolute)) candidates.push({ project, root: absolute, length: slash(absolute).length });
  }
  candidates.sort((a, b) => b.length - a.length);
  return candidates[0] || null;
}

function inferredProject(filename) {
  const normalized = slash(filename).toLowerCase();
  if (normalized.includes('/sf6template/') || normalized.includes('/sf6-test-project/')) return { id: 'sf6', name: 'SF6' };
  if (normalized.includes('/dstemplate/')) return { id: 'dsvssf', name: 'DS vs. SF' };
  if (normalized.includes('/ds4template/')) return { id: 'ds4', name: 'DS4' };
  if (normalized.includes('/hdbz') || normalized.includes('/templatez2/')) return { id: 'hdbz', name: 'HDBZ' };
  return { id: 'universal', name: 'Universal Template' };
}

function inferCharacter(filename, workspaceRoot, registry, projectId) {
  const normalized = slash(filename).toLowerCase();
  const configured = (registry.characters || []).find((item) => {
    const def = item.def && (path.isAbsolute(item.def) ? item.def : path.resolve(registry.__root || workspaceRoot, item.def));
    return def && within(filename, path.dirname(def));
  });
  if (configured) return { id: configured.id, name: configured.name, projectId: configured.projectId, source: 'registry' };
  const marker = '/chars/', index = normalized.lastIndexOf(marker);
  if (index >= 0) { const rest = slash(filename).slice(index + marker.length), name = rest.split('/')[0]; if (name && name.toLowerCase() !== 'template') return { id: name.toLowerCase(), name, source: 'path' }; }
  return null;
}

function configuredValue(filename, workspaceRoot, rules) {
  if (!rules || typeof rules !== 'object' || Array.isArray(rules)) return '';
  const relative = relativeTo(filename, workspaceRoot).toLowerCase(), candidates = Object.entries(rules).map(([prefix, ownership]) => ({ prefix: String(prefix).replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase(), ownership: String(ownership) })).filter((item) => relative === item.prefix || relative.startsWith(`${item.prefix.replace(/\/$/, '')}/`)).sort((a, b) => b.prefix.length - a.prefix.length);
  return candidates[0]?.ownership || '';
}
function configuredOwnership(filename, workspaceRoot, registry) { return configuredValue(filename, registry?.__root || workspaceRoot, registry?.assets?.ownership); }
function configuredProject(filename, workspaceRoot, registry) { const id = configuredValue(filename, registry?.__root || workspaceRoot, registry?.assets?.projects).toLowerCase(); return (registry?.projects || []).find((item) => item.id === id) || null; }
function ownershipFor(filename, workspaceRoot, project, character, registry) {
  const configured = configuredOwnership(filename, workspaceRoot, registry); if (configured) return configured;
  const normalized = slash(filename).toLowerCase(), relative = relativeTo(filename, workspaceRoot).toLowerCase();
  if (normalized.includes('/.ikemen-tools/') || normalized.includes('/development/') || normalized.includes('/tools/') || normalized.includes('/outputs/') || /(^|\/)generated(\/|$)/.test(relative)) return 'tooling-generated';
  if (character) return 'character';
  if (project && project.id !== 'universal') return 'game';
  return 'universal';
}

function assetType(filename) {
  const ext = path.extname(filename).toLowerCase();
  return ({ '.sff': 'Sprites', '.air': 'Animations', '.snd': 'Sound', '.act': 'Palette', '.zss': 'Code', '.cns': 'Constants', '.inp': 'Commands', '.cmd': 'Legacy Commands', '.jnp': 'Commands', '.def': 'Definition', '.lua': 'Lua', '.md': 'Documentation', '.json': 'Metadata' })[ext] || (ext ? ext.slice(1).toUpperCase() : 'Folder');
}

function contextFor(filename, workspaceRoot, registry) {
  const match = matchedProject(filename, workspaceRoot, registry), inferred = inferredProject(filename);
  // The default registry owns "." as Universal so shared template files have a
  // safe fallback. That broad root must not hide a more specific game identity
  // that is evident from the path when a game has not created its registry yet.
  let project = configuredProject(filename, workspaceRoot, registry)
    || (match && match.project.id !== 'universal' ? match.project : null)
    || (inferred.id !== 'universal' ? inferred : null)
    || (match ? match.project : inferred);
  const character = inferCharacter(filename, workspaceRoot, registry, project.id);
  if (character?.projectId) project = (registry.projects || []).find((item) => item.id === character.projectId) || project;
  return { project, character, engineTarget: require('./engine_registry_model').normalizeTarget(project?.engineTarget), ownership: ownershipFor(filename, workspaceRoot, project, character, registry), assetType: assetType(filename), filename: path.basename(filename), relativePath: relativeTo(filename, workspaceRoot) || filename };
}

function label(context) { return [context.project?.name || 'Unknown project', context.character?.name || 'Shared', context.assetType, context.filename].filter(Boolean).join(' › '); }

module.exports = { within, relativeTo, matchedProject, inferredProject, inferCharacter, configuredOwnership, configuredProject, ownershipFor, assetType, contextFor, label };
},
'./released_string_catalog'(module, exports, require) {
'use strict';

/**
 * released_string_catalog.js
 *
 * Pure catalog/augmentation helpers for the released-string feature set
 * (Int/String triggers, numeric Float, string-capable Map/MapAdd,
 * string-capable Text/clipboard/console controllers).
 * No parser logic lives here; this module only describes and decorates
 * existing documentation entries.
 */

const ELIGIBLE_COMMITS = new Set([
  'e5004a8f6ff10bb0ec0abb6e024763ad537e1f60',
  'e07ab11c54df987d9e64c25a2735a862a0447289',
  'caa5f22d583c094c55c57c766c6dd360ee9fa5e2',
  'db0a5645e60bd1badcb26ebb6e752da1a642070e',
  'f0e4b7f98c719aab155ba845447fae6147fcc831',
  '691cddf58f170934fa058f0ee5d9dc6b5fdc5789',
  '9097056ff36da9019ab7820e0e19892372ca1078'
]);

const SOURCE = 'Triggers-(new).md';
const URL = 'https://github.com/ikemen-engine/Ikemen-GO/blob/e07ab11c54df987d9e64c25a2735a862a0447289/docs/pages/Triggers-(new).md';

/**
 * True only for official IKEMEN GO nightly builds at one of the
 * pinned commits, and never for custom forks.
 */
function eligible(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  const target = snapshot.target;
  if (!target || target.engine !== 'IKEMEN GO') return false;
  return target.channel === 'nightly' && !target.customFork && ELIGIBLE_COMMITS.has(target.commit);
}

function buildTriggers() {
  return [
    {
      name: 'Int',
      signature: 'Int(exp)',
      description:
        'Truncates toward zero. Int(-2.9) returns -2 and Int("12") returns 12. A nonnumeric string gives Undefined and a warning.',
      arguments: 'exp - numeric expression to truncate toward zero',
      returnType: 'int',
      kind: 'trigger',
      status: 'new',
      source: SOURCE,
      url: URL,
      releasedStrings: true
    },
    {
      name: 'String',
      signature: 'String(exp)',
      formattedSignature: 'String(exp, format)',
      formattedArgument: { position: 1, name: 'format', type: 'string', optional: true, meaning: 'One format specifier, for example "%.2f".' },
      description:
        'Converts a value to a string with an optional single format specifier. String(2.5, "%.2f") returns "2.50". ' +
        'Use + to concatenate strings. A number plus a string gives Undefined and a warning. Convert the number explicitly.',
      arguments:
        'exp - expression to convert to a string; ' +
        'format - optional format string with a single format specifier (e.g. "%.2f")',
      returnType: 'string',
      kind: 'trigger',
      status: 'new',
      source: SOURCE,
      url: URL,
      releasedStrings: true
    }
  ];
}

const FLOAT_DESCRIPTION =
  'Returns the numeric value of exp. Accepts ints, floats and numeric strings; ' +
  'numeric strings are converted to numbers. Non-numeric strings yield Undefined ' +
  'with a warning.';

const MAP_ARGUMENTS = 'name, optional index';
const MAP_DESCRIPTION =
  'Read an integer, float or string by name or string expression. Defaults come from the owning DEF [Map]. ' +
  'Omitting the index is equivalent to index 0.';
const MAPADD_STRING_APPEND =
  ' Appending a string to a string concatenates them. An unset map takes the incoming string. ' +
  'Mixing a number and a string leaves the map unchanged and warns.';

const VALUE_PLACEHOLDER = 'int, float or string expression';
const VALUE_DESCRIPTION =
  'Value to add to the map element. Accepts int, float or string expressions; ' +
  'string values are stored as strings.';

const TEXT_CONTROLLER_NAME = /^(?:Text|DisplayToClipboard|AppendToClipboard|PrintToConsole)$/i;
const TEXT_LOGGER_NAME = /^(?:DisplayToClipboard|AppendToClipboard|PrintToConsole)$/i;

/**
 * Guidance for the text/params slots of the text controllers, per channel.
 * Eligible Nightly: quoted format or runtime string expression, %s string
 * params and numeric formats, at most 100 expressions. Stock stable:
 * quoted literal with numeric params only, no dynamic text or string claim.
 */
const TEXT_ACTION = {
  text: 'Displays text on screen.',
  displaytoclipboard: 'Replaces the debug clipboard message.',
  appendtoclipboard: 'Appends a new line to the debug clipboard.',
  printtoconsole: 'Prints a debug message to the console.'
};

function stockStable(snapshot) {
  const t = snapshot?.target;
  return t?.engine === 'IKEMEN GO' && t.channel === 'stable' && !t.customFork;
}

function augmentTextController(entry, channel) {
  const nightly = channel === 'nightly';
  const format = nightly
    ? 'Use a quoted format or a runtime string expression. Match %s to a string, %d to an integer and %f to a float.'
    : 'Use a quoted literal format with numeric params such as %d or %.2f.';
  const fields = new Map(entry.params.map(p => [p?.name?.toLowerCase(), p]));
  const text = {...fields.get('text'), name:'text', required:TEXT_LOGGER_NAME.test(entry.name),
    placeholder:'"format string"', description:format};
  const params = {...fields.get('params'), name:'params', required:false,
    placeholder:'life', description:'Up to 100 expressions in format order. ' + format};
  return {...entry, description:TEXT_ACTION[entry.name.toLowerCase()] + ' ' + format,
    params:[text, params, ...entry.params.filter(p => !/^(text|params)$/i.test(p?.name))]};
}

/**
 * Immutably augments a documentation entry when the snapshot is eligible.
 * Float and Map triggers (kind 'trigger'), the MapAdd controller and the
 * Text/DisplayToClipboard/AppendToClipboard/PrintToConsole controllers
 * (identified by their params array) are touched; everything else is
 * returned as the same object reference.
 */
function augment(entry, snapshot) {
  if (!entry || typeof entry !== 'object') return entry;
  if (entry.kind === 'trigger' && entry.name === 'Map' && snapshot?.target?.channel === 'stable') {
    const { indexedSignature, indexedArgument, ...plain } = entry;
    return { ...plain, signature: 'Map(name)', arguments: 'name', returnType: 'float',
      description: 'Reads a numeric map by name. Unset entries read as 0.',
      argumentSlots: [{ position: 0, name: 'name', type: 'map name', meaning: 'Bare map key.' }] };
  }
  if (Array.isArray(entry.params) && TEXT_CONTROLLER_NAME.test(entry.name)) {
    if (eligible(snapshot)) return augmentTextController(entry, 'nightly');
    if (stockStable(snapshot)) return augmentTextController(entry, 'stable');
    return entry;
  }

  if (!eligible(snapshot)) return entry;

  if (entry.kind === 'trigger') {
    if (entry.name === 'Float') {
      return Object.assign({}, entry, { description: FLOAT_DESCRIPTION });
    }
    if (entry.name === 'Map') {
      return Object.assign({}, entry, {
        signature: 'Map(name)',
        arguments: MAP_ARGUMENTS,
        returnType: 'int, float or string',
        description: MAP_DESCRIPTION
      });
    }
    return entry;
  }

  if (/^(?:Parent|Root|Team)?MapAdd$/i.test(entry.name) && Array.isArray(entry.params)) {
    const params = entry.params.map(function (param) {
      if (param && param.name === 'value') {
        return Object.assign({}, param, {
          placeholder: VALUE_PLACEHOLDER,
          description: VALUE_DESCRIPTION
        });
      }
      return param;
    });
    return Object.assign({}, entry, {
      params: params,
      description: String(entry.description || '').replace(MAPADD_STRING_APPEND, '') + MAPADD_STRING_APPEND
    });
  }

  return entry;
}

module.exports = {
  eligible: eligible,
  get triggers() {
    return buildTriggers();
  },
  augment: augment
};
},
'./speech_text_assistance'(module, exports, require) {
'use strict';

// Dialogue and VictoryQuote text help: tokens inside the text, numbered textX/speakerX parameters and DialogueVar.
// Source-verified against Nightly 691cddf58f17 (compiler_functions.go, compiler.go, motif.go); the older token set
// against Stable 81c6da71d689 and Nightly f0e4b7f98c71. Nothing here changes authored code.
const { maskSource } = require('./state_transfer_model');
const { matchingBrace, fields } = require('./controller_source_fields');

const COLON_COMMITS = new Set(['691cddf58f170934fa058f0ee5d9dc6b5fdc5789', '9097056ff36da9019ab7820e0e19892372ca1078']);
const STABLE_COMMIT = '81c6da71d689625e20db79586815b695da00dd6d';
const DOCS = 'https://github.com/ikemen-engine/Ikemen-GO/blob/691cddf58f170934fa058f0ee5d9dc6b5fdc5789/docs/pages/';
const FIRST_BUILD = 'Nightly 691cddf (25 December 2026)';

// 'colon': <name:value> tokens, speakerX and DialogueVar. 'equals': the 1.0 tokens. null: build not checked.
function generation(snapshot) {
  const target = snapshot?.target;
  if (!target || target.engine !== 'IKEMEN GO' || target.customFork) return null;
  if (target.channel === 'stable') return target.commit === STABLE_COMMIT ? 'equals' : null;
  if (!require('./released_string_catalog').eligible(snapshot)) return null;
  return COLON_COMMITS.has(target.commit) ? 'colon' : 'equals';
}

const token = (label, insert, screens, detail, extra) => Object.freeze({ label, insert, screens, detail, ...extra });
const BOTH = ['dialogue', 'victoryquote'], TALK = ['dialogue'];
const COLON_TOKENS = Object.freeze([
  token('<speaker:X>', '<speaker:${1:1}>', TALK, 'The text is said by the player set with speakerX. Goes at the start of the text, once.', { head: true, key: 'speaker' }),
  token('<side:X>', '<side:${1:2}>', TALK, 'Shows the text on side 1 or 2 instead of the speaker\'s team side. Goes at the start of the text, once.', { head: true, key: 'side' }),
  token('<cue:name>', '<cue:${1:name}>', BOTH, 'Nothing on screen. DialogueVar(cue) returns the name for one frame. A skipped cue is not returned. Right after <wait>, it is returned before the pause; put a letter between them to delay it.', { key: 'cue' }),
  token('<wait:ticks>', '<wait:${1:30}>', BOTH, 'Pauses the typing for this many ticks.', { key: 'wait' }),
  token('<clear>', '<clear>', BOTH, 'Clears the text typed so far.', { key: 'clear' }),
  ...[1, 2].flatMap(side => [
    token(`<p${side}.name:text>`, `<p${side}.name:\${1:name}>`, TALK, `Changes the name shown on side ${side}. Defaults to the speaker's display name.`, { key: `p${side}.name` }),
    token(`<p${side}.face.spr:group,sprite>`, `<p${side}.face.spr:\${1:9000},\${2:0}>`, TALK, `Changes the side ${side} face, from the sprites of that side's speaker.`, { key: `p${side}.face.spr` }),
    token(`<p${side}.face.anim:anim>`, `<p${side}.face.anim:\${1:9000}>`, TALK, `Changes the side ${side} face to an animation of that side's speaker. -1 hides the face.`, { key: `p${side}.face.anim` }),
    token(`<p${side}.face.active.spr:group,sprite>`, `<p${side}.face.active.spr:\${1:9000},\${2:0}>`, TALK, `Changes the face shown while side ${side} is talking.`, { key: `p${side}.face.active.spr` }),
    token(`<p${side}.face.active.anim:anim>`, `<p${side}.face.active.anim:\${1:9000}>`, TALK, `Changes the animated face shown while side ${side} is talking. -1 hides it, so the normal face is shown.`, { key: `p${side}.face.active.anim` })
  ]),
  token('<winname:text>', '<winname:${1:name}>', ['victoryquote'], 'Changes the winner name shown on the victory screen.', { key: 'winname' })
]);
const WHO = 'self, playerno(X), enemy(X), partner(X), enemyname(name) or partnername(name)';
const EQUALS_TOKENS = Object.freeze([
  ...[1, 2].flatMap(side => [
    token(`<p${side}>`, `<p${side}>`, TALK, `Shows the text in the side ${side} dialogue box. Side 1 is the default.`, { key: `p${side}` }),
    token(`<p${side}name=name>`, `<p${side}name=\${1:self}>`, TALK, `Changes the side ${side} name to this text, or to the display name of ${WHO}.`, { key: `p${side}name` }),
    token(`<p${side}face=player,group,sprite>`, `<p${side}face=\${1:self},\${2:9000},\${3:0}>`, TALK, `Changes the side ${side} face. A single number is an animation; -1 hides the face. Player: ${WHO}.`, { key: `p${side}face` })
  ]),
  token('<wait=ticks>', '<wait=${1:30}>', TALK, 'Pauses the typing for this many ticks.', { key: 'wait' }),
  token('<displayname=player>', '<displayname=${1:enemy}>', TALK, `Inserts a player's display name. Player: ${WHO}.`, { key: 'displayname' }),
  token('<name=player>', '<name=${1:enemy}>', TALK, `Inserts a player's name. Player: ${WHO}.`, { key: 'name' }),
  token('<sound=player,group,sound>', '<sound=${1:self},${2:9000},${3:0}>', TALK, `Plays a sound. A fourth number sets the volume scale, 100 by default. Player: ${WHO}.`, { key: 'sound' }),
  token('<anim=player,anim>', '<anim=${1:self},${2:0}>', TALK, `Changes a player's animation. Player: ${WHO}.`, { key: 'anim' }),
  token('<state=player,state>', '<state=${1:self},${2:0}>', TALK, `Changes a player's state. Player: ${WHO}.`, { key: 'state' }),
  token('<map=player,map,value,type>', '<map=${1:self},${2:map},${3:1},${4:set}>', TALK, `Changes a player's map. Type is set or add. Player: ${WHO}.`, { key: 'map' })
]);
const VAR_ARGUMENTS = Object.freeze([
  ['cue', 'string', 'Name of the <cue:name> token the typing just reached, for one frame. Otherwise "". Cues reached together come on consecutive frames; do not rely on their order. Skipped cues are not returned.'],
  ['line', 'int', 'Number of the text being shown, from 1. 0 when no text is shown. On the victory screen the texts of all speaking teammates are counted on.'],
  ['side', 'int', 'Dialogue side that is speaking, 1 or 2. 0 on the victory screen or when no text is shown.'],
  ['playerid', 'int', 'PlayerID of the speaker. -1 when no text is shown.'],
  ['skipped', 'boolean int', '1 for one frame after the player skipped the rest of a text. Its cues are not returned, so catch up here.']
].map(([name, type, text]) => Object.freeze({ name, type, text })));

// ---- Catalog rows ------------------------------------------------------------------------------------------------
function catalogTriggers() {
  return [{
    name: 'DialogueVar', signature: 'DialogueVar(param_name)', kind: 'trigger', status: 'new', releasedExtras: 'speech',
    returnType: 'string for cue; int for line, side and playerid; boolean int for skipped', arguments: 'param_name',
    description: 'Reads the text being typed by Dialogue, or by VictoryQuote on the victory screen. param_name is cue, line, side, playerid or skipped, without quotes. ' +
      'Example: DialogueVar(cue) = "voice1".',
    argumentSlots: [{ position: 0, name: 'param_name', type: 'parameter name', meaning: 'What to read, without quotes.',
      choices: VAR_ARGUMENTS.map(row => ({ value: row.name, meaning: `${row.type}. ${row.text}` })) }],
    source: 'Triggers-(new).md', url: DOCS + 'Triggers-(new).md#new_dialoguevar'
  }];
}
const parameter = (name, placeholder, description, extra) => ({ name, placeholder, required: false, description, ...extra });
const REDIRECT = parameter('redirectid', 'player_id', 'PlayerID of the player who runs the controller instead.');
function projectController(entry, snapshot) {
  const which = String(entry?.name || '').toLowerCase(), kind = generation(snapshot);
  if (!kind || !Array.isArray(entry?.params) || !BOTH.includes(which)) return entry;
  const colon = kind === 'colon';
  if (which === 'victoryquote') return { ...entry, url: colon ? DOCS + 'State-controllers-(changed).md#changed_victoryquote' : entry.url,
    description: colon ? 'Sets this player\'s quote for the next victory screen. text is used first; without it, value picks a quote from [Quotes]. Each call replaces the previous one.'
      : 'Selects a victory quote from [Quotes] to show on the next victory screen.',
    params: [parameter('value', 'quote_index', `Index of the quote in [Quotes].${colon ? ' Ignored when text is set.' : ''} Without a valid index the engine picks a random one.`),
      ...(colon ? [parameter('text', '"quote text"', 'The quote itself, as a string expression. It takes priority over value. Text tokens: <wait:ticks>, <clear>, <cue:name>, <winname:text>.'),
        parameter('team', '1', '1 also shows the quotes of winning teammates who ran VictoryQuote, if the screenpack shows them (p1.num). 0 shows only the leader\'s. Left out, the leader\'s setting applies, then the screenpack\'s winquote.team.enabled.')] : []), REDIRECT] };
  return { ...entry, url: colon ? DOCS + 'State-controllers-(new).md#new_dialogue' : entry.url,
    description: 'Sets up a dialogue shown before the fight in round 1 or after the final round. ' + (colon
      ? 'Set players with speakerX and start a text with <speaker:X>. Read the typing with DialogueVar.' : 'Tokens in the text choose the side, faces, sounds and timing.'),
    params: [parameter('text1', '"dialogue text"', colon ? 'One text of the dialogue, as a string expression. Texts are shown in number order. It can contain <name:value> tokens.'
      : 'One text of the dialogue. Texts are shown in number order. It can contain <name=value> tokens. This build needs a quoted text.', { required: true, numbered: 'text' }),
      ...(colon ? [parameter('speaker1', 'enemy,ID', 'PlayerID of a player who takes part. A text starting with <speaker:1> is said by them.', { numbered: 'speaker' })] : []),
      parameter('hidebars', '1', 'Nonzero hides the lifebars as soon as the controller runs.'),
      parameter('force', '1', 'Nonzero starts the dialogue right away.'), REDIRECT] };
}

// ---- Source reading ----------------------------------------------------------------------------------------------
const syntaxOf = languageId => languageId === 'zss' ? 'zss' : languageId === 'ikemen-cns' ? 'cns' : null;
function blocks(text, syntax) {
  const masked = maskSource(text, syntax), rows = []; let match;
  if (syntax === 'zss') {
    const pattern = /\b(dialogue|victoryquote)\s*\{/gi;
    while ((match = pattern.exec(masked))) {
      const open = match.index + match[0].length - 1, end = matchingBrace(masked, open);
      if (end < 0) break;
      rows.push({ screen: match[1].toLowerCase(), nameAt: match.index, start: open + 1, end, map: fields(text, masked, open + 1, end, ':', syntax) });
    }
    return { masked, rows };
  }
  const heads = [...masked.matchAll(/^[ \t]*\[[^\]\r\n]*\]/gm)];
  heads.forEach((head, at) => {
    if (!/^\s*\[\s*State\b/i.test(head[0])) return;
    const start = head.index + head[0].length, end = heads[at + 1]?.index ?? text.length, map = fields(text, masked, start, end, '=', syntax), type = map.get('type')?.[0];
    const screen = String(type?.expression || '').toLowerCase();
    if (BOTH.includes(screen)) rows.push({ screen, nameAt: type.start, start, end, map });
  });
  return { masked, rows };
}
const QUOTES = /^(?:[a-z]{2}\.)?quotes$/i;
const isText = (screen, name) => screen === 'dialogue' ? /^text\d+$/i.test(name) : /^text$/i.test(name);
// The quotes in a constants file: victory0 to victory99 in [Quotes] or its language variants. The engine ends every line
// at the first semicolon, also inside quotes. It takes the text as written: nothing is joined or calculated here.
function quoteRows(text) {
  const rows = []; let inside = false, at = 0;
  for (const raw of String(text).split('\n')) {
    const code = raw.split(';')[0].replace(/\r$/, ''), head = /^\[\s*([^\]]*)\]/.exec(code);
    if (head) inside = QUOTES.test(head[1].trim());
    const entry = inside && !head && /^(\s*victory(?:\d|[1-9]\d)[ \t]*=[ \t]*)(.*?)\s*$/i.exec(code);
    if (entry && entry[2]) {
      const quoted = /^"([^]*)"$/.exec(entry[2]);
      rows.push({ name: entry[1].split('=')[0].trim(), value: quoted ? quoted[1] : entry[2], start: at + entry[1].length + (quoted ? 1 : 0) });
    }
    at += raw.length + 1;
  }
  return rows;
}
// A constant number cannot stand for a text. Only plain numbers with operators count: a trigger such as Life, or a
// comparison with one, is accepted by the compiler, and any quoted part makes the result a text.
const isNumber = expression => /\d/.test(expression) && /^(?:[-+*\/%()&|^~!<>=\s]|\d+(?:\.\d*)?|\.\d+)+$/.test(expression.replace(/\babs(?=\s*\()/gi, ''));
// Quoted parts of one expression, with absolute offsets of their contents.
function literals(expression, at) {
  return [...expression.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(match => ({ value: match[1], start: at + match.index + 1 }));
}
const tags = value => [...value.matchAll(/<([^>]+)>/g)].map(match => ({ content: match[1], start: match.index, length: match[0].length }));

// ---- The engine's own token rules (motif.go) ----------------------------------------------------------------------
const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/;
function numbers(value, count) {
  const parts = value === null ? [] : value.split(',').map(part => part.trim());
  return parts.length === count && parts.every(part => NUMBER.test(part)) ? parts.map(Number) : null;
}
function splitTag(content) {
  const source = content.trim(), at = source.indexOf(':');
  let key = (at < 0 ? source : source.slice(0, at)).trim().toLowerCase(), side = -1;
  const value = at < 0 ? null : source.slice(at + 1).trim(), prefix = /^p(\d+)(?:\.(.+))?$/.exec(key);
  if (prefix) { side = Number(prefix[1]); key = prefix[2] || ''; }
  return { key, side, value };
}
// Whether a tag takes effect while the text is typed. speaker and side are read before, by readHead.
function validTag(content, screen) {
  const { key, side, value } = splitTag(content);
  if (key === 'clear') return side === -1 && value === null;
  if (key === 'wait') return side === -1 && Boolean(numbers(value, 1));
  if (key === 'cue') return side === -1 && Boolean(value);
  if (screen === 'victoryquote') return side === -1 && key === 'winname' && value !== null;
  if (side !== 1 && side !== 2) return false;
  if (key === 'name') return value !== null;
  if (key === 'face.anim' || key === 'face.active.anim') return Boolean(numbers(value, 1));
  return (key === 'face.spr' || key === 'face.active.spr') && Boolean(numbers(value, 2));
}
function readHead(text) {
  let speaker = 0, side = 0, at = 0, inHead = true, speakerTag = null; const misplaced = [], used = new Set();
  for (const tag of tags(text)) {
    const parsed = splitTag(tag.content);
    if (parsed.key !== 'speaker' && parsed.key !== 'side') { inHead = false; continue; }
    used.add(tag.start);
    const value = numbers(parsed.value, 1), number = value ? Math.trunc(value[0]) : 0;
    inHead = inHead && parsed.side === -1 && Boolean(value) && !text.slice(at, tag.start).trim();
    if (inHead && parsed.key === 'speaker' && !speaker && number >= 1) { speaker = number; speakerTag = tag; }
    else if (inHead && parsed.key === 'side' && !side && (number === 1 || number === 2)) side = number;
    else { inHead = false; misplaced.push(tag); continue; }
    at = tag.start + tag.length;
  }
  return { speaker, side, speakerTag, misplaced, used };
}

// A 1.0 token and what replaces it. null when the tag is not one.
function legacyAdvice(content) {
  const source = content.trim(), side = /^p(\d+)$/i.exec(source);
  if (side) return `Use <side:${side[1]}> at the start of the text. Without it, the side follows the speaker's team.`;
  const match = /^([A-Za-z]+)(\d*)([A-Za-z]*)\s*=\s*(.*)$/.exec(source); if (!match) return null;
  const name = (match[1] + match[2] + match[3]).toLowerCase(), value = match[4].trim(), parts = value.split(',').map(part => part.trim());
  const redirected = /^(?:self|(?:playerno|enemy|partner)(?:\(.*\))?|(?:enemyname|partnername)\(.*\))$/i, sided = /^p(\d+)(name|face|faceactive)$/.exec(name);
  if (sided?.[2] === 'name') return redirected.test(value) ? 'Set speakerX to that player and start the text with <speaker:X>. A side shows its speaker\'s name.' : `Use <p${sided[1]}.name:${value}>.`;
  if (sided) {
    const rest = redirected.test(parts[0]) ? parts.slice(1) : parts, key = `p${sided[1]}.face${sided[2] === 'faceactive' ? '.active' : ''}`;
    return (rest.length > 1 ? `Use <${key}.spr:${rest.slice(0, 2).join(',')}>` : `Use <${key}.anim:${rest[0] || 'anim'}>`) + '. The face comes from that side\'s speaker, set with speakerX.';
  }
  if (name === 'wait') return `Use <wait:${value}>.`;
  if (name === 'displayname' || name === 'name') return `Join the name into the text: "..." + (${/^self$/i.test(value) ? '' : (value || 'enemy') + ','}${name === 'name' ? 'Name' : 'DisplayName'}) + "...".`;
  const controller = { sound: 'PlaySnd', anim: 'ChangeAnim', state: 'ChangeState or SelfState', map: 'MapSet or MapAdd' }[name];
  return controller ? `Use <cue:name> here and run ${controller} when DialogueVar(cue) = "name".` : null;
}
// Of the 1.0 Dialogue tokens, only the pause and the ones replaced by a cue have a counterpart in a victory quote.
const screenAdvice = (content, screen) => screen === 'dialogue' || /^\s*(?:wait|sound|anim|state|map)\s*=/i.test(content) ? legacyAdvice(content) : null;
const equalsToken = content => { const name = content.split('=')[0].trim().toLowerCase(); return EQUALS_TOKENS.some(entry => entry.key === name && (content.includes('=') || /^p\d$/.test(name))); };
const COLON_TAG = /^\s*(?:clear|(?:speaker|side|wait|cue|winname|p\d+\.[a-z.]+)\s*:.*)$/i;

// ---- Problems ----------------------------------------------------------------------------------------------------
function speechIssues(text, languageId, snapshot) {
  const syntax = syntaxOf(languageId), kind = generation(snapshot);
  if (!syntax || !kind || !/dialogue|victoryquote|quotes\s*\]/i.test(text)) return [];
  const starts = [0]; for (let at = 0; at < text.length; at += 1) if (text[at] === '\n') starts.push(at + 1);
  const output = [], colon = kind === 'colon', stable = snapshot.target.channel === 'stable';
  const push = (offset, length, severity, code, message, help) => {
    let low = 0, high = starts.length - 1; while (low < high) { const middle = (low + high + 1) >> 1; if (starts[middle] <= offset) low = middle; else high = middle - 1; }
    output.push({ line: low, start: offset - starts[low], length: Math.max(1, length), severity, code, message, help });
  };
  const { masked, rows } = blocks(text, syntax);
  const review = 'Review the exact engine target in Project & Team Manager. IKEMaker will not rewrite the code or switch engines automatically.';
  const checkTags = (part, screen, used) => {
    for (const tag of tags(part.value)) {
      if (used.has(tag.start) || validTag(tag.content, screen)) continue;
      const advice = screenAdvice(tag.content, screen);
      if (advice) push(part.start + tag.start, tag.length, 'warning', 'legacy-speech-token', `<${tag.content}> is a 1.0${screen === 'dialogue' ? '' : ' Dialogue'} token. This project target drops it. ${advice}`, 'This is a suggestion only. IKEMaker will not rewrite the text.');
      else push(part.start + tag.start, tag.length, 'warning', 'invalid-speech-token', `<${tag.content}> is not a valid ${screen === 'dialogue' ? 'Dialogue' : 'VictoryQuote'} token. The engine drops it from the text.`,
        `Valid tokens: ${COLON_TOKENS.filter(entry => entry.screens.includes(screen) && !/^<p2/.test(entry.label)).map(entry => entry.label).join(' ')}`);
    }
  };
  if (syntax === 'cns') for (const quote of quoteRows(text)) {
    if (colon) checkTags(quote, 'victoryquote', new Set());
    // Older builds have no tokens here and draw the quote as it is written.
    else for (const tag of tags(quote.value)) {
      if (COLON_TAG.test(tag.content)) push(quote.start + tag.start, tag.length, 'warning', 'newer-speech-token', `<${tag.content}> needs ${FIRST_BUILD} or later. This project target shows it as part of the quote.`, review);
      else if (equalsToken(tag.content)) push(quote.start + tag.start, tag.length, 'warning', 'quote-token-unsupported', `<${tag.content}> works in Dialogue only. This project target shows it as part of the quote.`);
    }
  }
  for (const row of rows) {
    const speakers = new Set([...row.map.keys()].map(name => /^speaker(\d+)$/.exec(name)?.[1]).filter(Boolean).map(Number));
    for (const [name, entries] of row.map) {
      const first = entries[0], newer = row.screen === 'dialogue' ? /^speaker\d+$/.test(name) : /^(?:text|team)$/.test(name);
      if (newer && !colon) {
        const at = masked.toLowerCase().lastIndexOf(name, first.start - 1);
        push(at, name.length, syntax === 'zss' ? 'error' : 'warning', 'unsupported-speech-parameter',
          `${row.screen === 'dialogue' ? 'Dialogue' : 'VictoryQuote'} ${first.name} needs ${FIRST_BUILD} or later. This project target ${syntax === 'zss' ? 'rejects the file' : 'ignores it'}.`, review);
        continue;
      }
      if (!isText(row.screen, name)) continue;
      for (const field of entries) {
        const parts = literals(field.expression, field.start), after = /\S/.exec(masked.slice(field.end, row.end))?.[0];
        const whole = parts.length === 1 && /^"[^"]*"$/.test(field.expression) && (syntax === 'cns' || !after || after === ';');
        // Everything up to the end of the value; ZSS values can go on over several lines.
        const stop = syntax === 'zss' ? masked.slice(field.start, row.end).search(/;/) : field.end - field.start, last = stop < 0 ? row.end : field.start + stop;
        if ((colon || !stable) && !text.slice(field.start, last).includes('"') && isNumber(masked.slice(field.start, last))) {
          push(field.start, field.expression.length, 'error', 'speech-text-number', `${field.name} is a number here, and the engine needs a text. Write it in quotes: "${field.expression}".`);
          continue;
        }
        // 1.0.0 reads the text as one quoted literal.
        if (!colon && stable && row.screen === 'dialogue' && !/^"[^]*"$/.test(field.expression)) push(field.start, field.expression.length, 'error', 'unsupported-expanded-string-expression',
          `${field.name} must be one quoted text on this project target.`, review);
        parts.forEach((part, index) => {
          if (!colon) {
            for (const tag of tags(part.value)) if (COLON_TAG.test(tag.content)) push(part.start + tag.start, tag.length, 'warning', 'newer-speech-token',
              `<${tag.content}> needs ${FIRST_BUILD} or later. This project target drops it from the text.`, `Use the tokens offered for this target. ${review}`);
            return;
          }
          const opens = index === 0 && field.expression.trimStart().startsWith('"');
          const head = row.screen === 'dialogue' ? readHead(part.value) : { misplaced: [], used: new Set() };
          for (const tag of head.misplaced) push(part.start + tag.start, tag.length, whole ? 'error' : 'warning', 'speech-token-position',
            `<${tag.content}> is not valid here. speaker and side go at the start of the text, once each, and side is 1 or 2.`);
          if (opens && head.speaker && !speakers.has(head.speaker)) push(part.start + head.speakerTag.start, head.speakerTag.length, whole ? 'error' : 'warning', 'speech-speaker-missing',
            `speaker${head.speaker} is not set in this Dialogue.`, `Add speaker${head.speaker} with a PlayerID, for example enemy,ID.`);
          checkTags(part, row.screen, head.used);
        });
      }
    }
  }
  for (const match of masked.matchAll(/\bDialogueVar\b/gi)) {
    const lineStart = masked.lastIndexOf('\n', match.index - 1) + 1, before = masked.slice(lineStart, match.index), after = masked.slice(match.index + match[0].length);
    if (/[$.]$|\b(?:call|let|Function)\s*$/i.test(before) || /^\s*\[/.test(before) || syntax === 'cns' && !before.includes('=')) continue;
    const call = /^\s*\(([^()\r\n]*)\)/.exec(after);
    if (!colon) {
      push(match.index, match[0].length, 'error', 'unsupported-engine-capability', `DialogueVar needs ${FIRST_BUILD} or later. This project target rejects the file.`, review);
      continue;
    }
    if (!/^\s*\(/.test(after)) { push(match.index, match[0].length, 'error', 'invalid-dialoguevar-argument', 'DialogueVar needs an argument: cue, line, side, playerid or skipped.'); continue; }
    if (!call) continue;
    const open = match.index + match[0].length + after.indexOf('(') + 1, raw = text.slice(open, open + call[1].length), word = raw.trim().toLowerCase();
    if (VAR_ARGUMENTS.some(row => row.name === word)) continue;
    push(open + raw.length - raw.trimStart().length, Math.max(1, raw.trim().length), 'error', 'invalid-dialoguevar-argument',
      /^["']/.test(word) ? 'Write the DialogueVar argument without quotes.' : `${raw.trim() || 'An empty argument'} is not a DialogueVar argument. Use cue, line, side, playerid or skipped.`);
  }
  return output.sort((a, b) => a.line - b.line || a.start - b.start);
}

// ---- Cursor context ----------------------------------------------------------------------------------------------
// The quoted text the cursor is in, on this line: its owner, field and contents up to the cursor.
function openString(line, character, syntax) {
  let start = -1;
  for (let at = 0; at < character; at += 1) {
    if (start >= 0) { if (line[at] === '\\') at += 1; else if (line[at] === '"') start = -1; }
    else if (line[at] === '"') start = at + 1;
    else if (line[at] === (syntax === 'zss' ? '#' : ';')) return null;
  }
  return start < 0 || start > character ? null : start;
}
function textContext(text, line, character, languageId) {
  const syntax = syntaxOf(languageId); if (!syntax) return null;
  const lines = String(text).split('\n'), current = (lines[line] || '').replace(/\r$/, ''), start = openString(current, character, syntax);
  if (start === null) return null;
  const before = maskSource(current.slice(0, start - 1), syntax), result = { start, prefix: current.slice(start, character), current, syntax };
  const close = /^(?:[^"\\]|\\.)*/.exec(current.slice(start))[0]; result.value = close;
  const field = (syntax === 'zss' ? /(?:^|[{;])\s*([A-Za-z_]\w*)\s*:(?!=)([^;{}]*)$/ : /^\s*([A-Za-z_]\w*)\s*=([^=]*)$/).exec(before);
  if (field) {
    const above = lines.slice(0, line).join('\n') + '\n', masked = maskSource(above, syntax) + before;
    let screen = '', from = 0, to = text.length;
    if (syntax === 'zss') {
      let depth = 0, at = masked.length - 1; for (; at >= 0; at -= 1) { if (masked[at] === '}') depth += 1; else if (masked[at] === '{' && depth-- === 0) break; }
      if (at >= 0) { screen = /([A-Za-z_]\w*)\s*$/.exec(masked.slice(0, at))?.[1].toLowerCase() || ''; from = at + 1; const end = text.slice(above.length + character).search(/^\s*[}]/m); to = end < 0 ? text.length : above.length + character + end; }
    } else {
      let head = line; while (head >= 0 && !/^\s*\[/.test(lines[head])) head -= 1; 
      const section = head < 0 ? null : /^\s*\[\s*([^\]]*)\]/.exec(lines[head]);
      if (section && QUOTES.test(section[1].trim())) return /^victory(?:\d|[1-9]\d)$/i.test(field[1]) && !field[2].trim() && !result.prefix.includes(';')
        ? { ...result, value: result.value.split(';')[0], screen: 'victoryquote', field: field[1], opens: true, body: '', listed: true } : null;
      if (!section || !/^State\b/i.test(section[1].trim())) return result;
      let end = line + 1; while (end < lines.length && !/^\s*\[/.test(lines[end])) end += 1;
      screen = /^\s*type\s*=\s*(\w+)/im.exec(lines.slice(head, end).join('\n'))?.[1].toLowerCase() || '';
      from = lines.slice(0, head).join('\n').length; to = lines.slice(0, end).join('\n').length;
    }
    if (BOTH.includes(screen) && isText(screen, field[1])) Object.assign(result, { screen, field: field[1], opens: !field[2].trim(), body: text.slice(from, to) });
  }
  // A cue name compared with DialogueVar(cue), or a case of a switch on it.
  if (/\bDialogueVar\s*\(\s*cue\s*\)\s*(?:!=|==|=)\s*$/i.test(before)) result.cueValue = true;
  else if (syntax === 'zss' && /^\s*case\s+(?:\s*,\s*)*$/i.test(before)) {
    for (let at = line - 1; at >= 0; at -= 1) { const head = /\bswitch\b(.*)/i.exec(maskSource(lines[at], syntax)); if (head) { result.cueValue = /\bDialogueVar\s*\(\s*cue\s*\)/i.test(head[1]); break; } }
  }
  return result.screen || result.cueValue ? result : null;
}
// Cue names written in Dialogue and VictoryQuote texts.
function cueNames(sources) {
  const names = new Map();
  for (const { text, languageId, label } of sources) {
    const syntax = syntaxOf(languageId); if (!syntax || !/<\s*cue\s*:/i.test(text)) continue;
    const add = part => {
      for (const tag of tags(part.value)) {
        const parsed = splitTag(tag.content); if (parsed.key !== 'cue' || parsed.side !== -1 || !parsed.value) continue;
        const at = { line: text.slice(0, part.start + tag.start).split('\n').length, label };
        if (names.has(parsed.value)) names.get(parsed.value).push(at); else names.set(parsed.value, [at]);
      }
    };
    for (const row of blocks(text, syntax).rows) for (const [name, entries] of row.map) if (isText(row.screen, name)) for (const field of entries)
      literals(field.expression, field.start).forEach(add);
    if (syntax === 'cns') quoteRows(text).forEach(add);
  }
  return names;
}
const languageOf = filename => /\.zss$/i.test(filename) ? 'zss' : 'ikemen-cns';

// Rows for the cursor, or null when this module has nothing to say there. `sources` adds other project files.
function speechCompletions({ text, line, character, languageId, snapshot, sources = [], triggerCharacter }) {
  const syntax = syntaxOf(languageId), kind = generation(snapshot); if (!syntax || !kind) return null;
  const current = (String(text).split('\n')[line] || '').replace(/\r$/, ''), prefix = current.slice(0, character);
  const row = (label, insert, start, end, detail, documentation, plain) => ({ label, insert, start, end, detail, documentation, plain: Boolean(plain) });
  const context = textContext(text, line, character, languageId);
  if (!context) {
    const call = kind === 'colon' && openString(current, character, syntax) === null && /\bDialogueVar\s*\(\s*([A-Za-z]*)$/i.exec(maskSource(prefix, syntax));
    if (!call) return null;
    const end = character + /^[A-Za-z]*/.exec(current.slice(character))[0].length;
    return VAR_ARGUMENTS.filter(entry => entry.name.startsWith(call[1].toLowerCase())).map(entry => row(entry.name, entry.name, character - call[1].length, end, `DialogueVar argument · ${entry.type}`, entry.text, true));
  }
  const cues = () => cueNames([{ text, languageId, label: '' }, ...sources]);
  const cueRows = (typed, start, end) => [...cues()].filter(([name]) => name.toLowerCase().startsWith(typed.toLowerCase())).sort(([a], [b]) => a < b ? -1 : 1).slice(0, 200)
    .map(([name, at]) => row(name, name, start, end, `Cue · ${at.length} place${at.length === 1 ? '' : 's'}`, at.slice(0, 5).map(item => `${item.label || 'This file'}, line ${item.line}`).join('\n'), true));
  if (context.cueValue && !context.screen) return kind === 'colon' ? cueRows(context.prefix, context.start, context.start + context.value.length) : null;
  const open = context.prefix.lastIndexOf('<'), inTag = open > context.prefix.lastIndexOf('>'), typed = inTag ? context.prefix.slice(open) : '';
  // Typing ordinary text must not open a list.
  if (!inTag && triggerCharacter) return [];
  const start = character - typed.length, rest = current.slice(character), closing = inTag ? /^[^<>"]*>/.exec(rest)?.[0].length || 0 : 0;
  if (kind === 'colon') {
    const value = /^<\s*(speaker|cue|side)\s*:\s*([^>]*)$/i.exec(typed);
    if (value) {
      const from = character - value[2].length, to = character + /^[^<>"]*/.exec(rest)[0].length, finish = rest[to - character] === '>' ? '' : '>', which = value[1].toLowerCase();
      if (which === 'cue') return cueRows(value[2], from, to).map(item => ({ ...item, insert: item.insert + finish }));
      if (which === 'side') return ['1', '2'].map(side => row(side, side + finish, from, to, `Dialogue side ${side}`, '', true));
      const masked = maskSource(context.body, syntax), found = fields(context.body, masked, 0, context.body.length, syntax === 'zss' ? ':' : '=', syntax);
      return [...found].map(([name, entries]) => [/^speaker(\d+)$/.exec(name)?.[1], entries[0].expression]).filter(([number]) => number).sort((a, b) => a[0] - b[0])
        .map(([number, who]) => row(number, number + finish, from, to, `speaker${number}: ${who}`, 'Declared in this Dialogue.', true));
    }
  }
  const ahead = context.prefix.slice(0, inTag ? open : undefined), head = context.opens && !ahead.replace(/<\s*(?:speaker|side)\s*:[^>]*>/gi, '').trim();
  const used = key => new RegExp(`<\\s*${key}\\s*:`, 'i').test(ahead);
  const wanted = typed.slice(1).trim().toLowerCase();
  return (kind === 'colon' ? COLON_TOKENS : EQUALS_TOKENS).filter(entry => entry.screens.includes(context.screen) && (!entry.head || head && !used(entry.key)) && entry.key.startsWith(wanted))
    .map(entry => row(entry.label, entry.insert, start, character + closing, `${context.listed ? '[Quotes]' : context.screen === 'dialogue' ? 'Dialogue' : 'VictoryQuote'} text token`, entry.detail));
}

function speechHover({ text, line, character, languageId, snapshot, sources = [] }) {
  const syntax = syntaxOf(languageId), kind = generation(snapshot); if (!syntax || !kind) return null;
  const current = (String(text).split('\n')[line] || '').replace(/\r$/, ''), context = textContext(text, line, character, languageId);
  const places = at => at.slice(0, 5).map(item => `${item.label || 'this file'} line ${item.line}`).join(', ') + (at.length > 5 ? ', …' : '');
  const known = name => cueNames([{ text, languageId, label: '' }, ...sources]).get(name);
  if (context?.screen) {
    const tag = tags(context.value).find(item => context.start + item.start <= character && character <= context.start + item.start + item.length); if (!tag) return null;
    const range = { start: context.start + tag.start, end: context.start + tag.start + tag.length }, parsed = splitTag(tag.content), key = (parsed.side > 0 ? `p${parsed.side}.` : '') + parsed.key;
    if (kind === 'equals') {
      const name = tag.content.split('=')[0].trim().toLowerCase(), entry = EQUALS_TOKENS.find(item => item.key === name && item.screens.includes(context.screen) && (tag.content.includes('=') || /^p\d$/.test(name)));
      return entry ? { title: entry.label, summary: entry.detail, ...range } : COLON_TAG.test(tag.content) ? { title: `<${tag.content}>`, summary: `Needs ${FIRST_BUILD} or later. This project target ${context.listed ? 'shows it as part of the quote' : 'drops it from the text'}.`, ...range } : null;
    }
    const entry = COLON_TOKENS.find(item => item.key === key && item.screens.includes(context.screen));
    if (!entry) { const advice = screenAdvice(tag.content, context.screen); return advice ? { title: `<${tag.content}>`, summary: `1.0${context.listed ? ' Dialogue' : ''} token. This project target drops it. ${advice}`, ...range } : null; }
    let extra = '';
    if (parsed.key === 'speaker') { const found = fields(context.body, maskSource(context.body, syntax), 0, context.body.length, syntax === 'zss' ? ':' : '=', syntax).get(`speaker${Number(parsed.value)}`); extra = found ? ` Here: speaker${Number(parsed.value)} is ${found[0].expression}.` : ''; }
    if (parsed.key === 'cue' && parsed.value) extra = ` Check it with DialogueVar(cue) = "${parsed.value}".${context.listed ? ' It is returned only when this quote is chosen and typed up to here.' : ''}`;
    return { title: entry.label, summary: entry.detail + extra, url: DOCS + 'State-controllers-(new).md#new_dialogue_tokens', ...range };
  }
  if (kind !== 'colon') return null;
  if (context?.cueValue && context.value) {
    const at = known(context.value);
    return { title: `Cue "${context.value}"`, summary: at ? `Written in ${places(at)}. Returned for one frame when the typing reaches it; not when the text is skipped.` : 'No text with this cue was found in the files read.', start: context.start, end: context.start + context.value.length };
  }
  for (const match of maskSource(current, syntax).matchAll(/\bDialogueVar\s*\(\s*([A-Za-z]+)/gi)) {
    const end = match.index + match[0].length, start = end - match[1].length, entry = VAR_ARGUMENTS.find(item => item.name === match[1].toLowerCase());
    if (entry && start <= character && character <= end) return { title: `DialogueVar(${entry.name})`, summary: `Returns ${entry.type}. ${entry.text}`, url: DOCS + 'Triggers-(new).md#new_dialoguevar', start, end };
  }
  return null;
}

// A complete worked example, offered where a controller can be written.
function speechExamples(languageId, linePrefix, snapshot) {
  if (generation(snapshot) !== 'colon') return [];
  const detail = 'IKEMEN example · Dialogue with a speaker and a cue', documentation = 'speaker1 says the second text. The cue plays a sound when the typing reaches it.';
  if (languageId === 'zss' && /^\s*[A-Za-z0-9_]*$/.test(linePrefix)) return [{ kind: 'controller', label: 'dialogue (speaker and cue)', filterText: 'dialogue', detail, documentation,
    insertText: 'dialogue{\n\tspeaker1: ${1:enemy,ID};\n\ttext1: "<cue:${2:voice1}>${3:First text.}<wait:30>";\n\ttext2: "<speaker:1>${4:Second text.}";\n}\nif DialogueVar(cue) = "${2:voice1}" {\n\tplaySnd{value: ${5:9100,0}}\n}' }];
  if (languageId === 'ikemen-cns' && /^\s*type\s*=\s*[A-Za-z0-9_]*$/i.test(linePrefix)) return [{ kind: 'controller', label: 'Dialogue (speaker and cue)', filterText: 'Dialogue', detail, documentation,
    insertText: 'Dialogue\ntrigger1 = ${1:condition}\nspeaker1 = ${2:enemy,ID}\ntext1 = "<cue:${3:voice1}>${4:First text.}<wait:30>"\ntext2 = "<speaker:1>${5:Second text.}"\n\n[State ${6:0}, Voice]\ntype = PlaySnd\ntrigger1 = DialogueVar(cue) = "${3:voice1}"\nvalue = ${7:9100,0}' }];
  return [];
}

// ---- The shared provider ------------------------------------------------------------------------------------------
const other = (entries, document) => (entries || []).filter(entry => typeof entry.text === 'string' && String(entry.uri?.fsPath || '').toLowerCase() !== String(document.fileName || '').toLowerCase())
  .map(entry => ({ text: entry.text, languageId: entry.grammar || languageOf(entry.uri?.fsPath || ''), label: require('path').basename(entry.uri?.fsPath || '') }));
const wantsCues = context => Boolean(context && (context.cueValue || /<\s*cue\s*:[^>]*$/i.test(context.prefix)));
function completionItems(vscode, rows, line) {
  return rows.map((entry, index) => {
    const item = new vscode.CompletionItem(entry.label, entry.plain ? vscode.CompletionItemKind.EnumMember : vscode.CompletionItemKind.Keyword);
    item.detail = entry.detail; item.documentation = entry.documentation;
    item.insertText = entry.plain ? entry.insert : new vscode.SnippetString(entry.insert);
    item.filterText = entry.label; item.sortText = `0-${String(index).padStart(3, '0')}`;
    item.range = new vscode.Range(line, entry.start, line, entry.end);
    return item;
  });
}

// Problems another check already reports at the same place are left out.
function addSpeechIssues(issues, added) {
  const key = item => `${item.line}:${item.start}:${item.code}`, seen = new Set(issues.map(key));
  issues.push(...added.filter(item => !seen.has(key(item))));
}

module.exports = { addSpeechIssues, COLON_COMMITS, COLON_TOKENS, EQUALS_TOKENS, VAR_ARGUMENTS, generation, catalogTriggers, projectController, speechIssues, blocks, textContext, speechCompletions, speechHover, speechExamples, completionItems, wantsCues, otherSources: other };
},
'./state_transfer_model'(module, exports, require) {
function maskSource(text, grammar) {
  const source = String(text || ''), output = source.split('');
  let quote = '', escaped = false, comment = false;
  for (let index = 0; index < source.length; index += 1) {
    const value = source[index];
    if (comment) {
      if (value === '\n' || value === '\r') comment = false;
      else output[index] = ' ';
      continue;
    }
    if (quote) {
      if (value !== '\n' && value !== '\r') output[index] = ' ';
      if (escaped) escaped = false;
      else if (value === '\\') escaped = true;
      else if (value === quote) quote = '';
      continue;
    }
    if (value === '"' || value === "'") { quote = value; output[index] = ' '; continue; }
    if ((grammar === 'zss' && value === '#') || (grammar === 'cns' && value === ';')) { comment = true; output[index] = ' '; }
  }
  return output.join('');
}
module.exports = { maskSource };
},
'./zss_condition_choices'(module, exports, require) {
'use strict';

// What can follow a finished ZSS condition: the block it runs, or && and || to continue it.
// One set of rows for VS Code, the Text Editor Viewer and the browser version. Pure functions.
const CHOICES = Object.freeze([
  Object.freeze({ kind: 'block', label: '{ … }', insertText: '{\n\t$0\n}', detail: 'Run these when the condition is true',
    documentation: 'Adds the opening and closing brace, with the cursor between them.' }),
  Object.freeze({ kind: 'operator', label: '&&', insertText: '&& ', detail: 'And: both must be true',
    documentation: 'Adds another condition. The block runs only when both sides are true.' }),
  Object.freeze({ kind: 'operator', label: '||', insertText: '|| ', detail: 'Or: either can be true',
    documentation: 'Adds another condition. The block runs when at least one side is true.' })
]);
const HEADER = /^[ \t]*\[\s*(?:statedef|function)/gim;
const START = /^(?:(?:persistent\s*\(\s*\d*\s*\)|ignorehitpause)\s*)*(?:else\s+)?(?:if|while)\b/i;
const TOKEN = /\s+|\$?[A-Za-z_][\w.]*|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|:=|&&|\|\||\^\^|\*\*|!=|<=|>=|[-+*/%&|^=<>!~()[\],]|"/y;
// These read one part of a value, so the name alone is not finished: vel x, p2dist y.
const PARTED = new Set(['vel', 'pos', 'p2dist', 'p2bodydist', 'parentdist', 'rootdist', 'hitvel', 'screenpos', 'camerapos', 'offset', 'scale', 'localcoord', 'axis', 'alpha']);
// These need two values: timemod = 4, 1.
const PAIRED = new Set(['timemod', 'hitdefattr', 'reversaldefattr']);
// These choose another player and are always followed by a comma and a trigger.
const REDIRECT = new Set(['parent', 'root', 'helper', 'target', 'partner', 'enemy', 'enemynear', 'playerid', 'player', 'p2', 'stateowner', 'helperindex', 'playerindex']);
const COMPARE = new Set(['=', '!=', '<', '>', '<=', '>=', ':=']);
const BINARY = new Set([...COMPARE, '&&', '||', '^^', '&', '|', '^', '+', '-', '*', '/', '%', '**']);

// Comments become spaces. Quoted text keeps its quotes and length, and its content becomes spaces.
function mask(text) {
  let out = '', quoted = false, comment = false;
  for (const ch of text) {
    if (ch === '\n') { quoted = comment = false; out += ch; continue; }
    if (comment) { out += ' '.repeat(ch.length); continue; }
    if (ch === '"') { quoted = !quoted; out += ch; continue; }
    if (quoted) { out += ' '.repeat(ch.length); continue; }
    if (ch === '#') { comment = true; out += ' '; continue; }
    out += ch.length === 1 ? ch : '?'.repeat(ch.length);
  }
  return { text: out, open: quoted || comment };
}
function needs(triggers) {
  const call = new Set(), compared = new Set();
  for (const row of triggers || []) {
    const name = String(row.name || '').toLowerCase(), signature = String(row.signature || '');
    if (/^[\w.]+\s*\(\s*[^)[\s]/.test(signature)) call.add(name);
    if (/^[\w.]+\s+\[oper\]/i.test(signature)) compared.add(name);
  }
  return { call, compared };
}
// Whether the text is one whole condition. Anything not understood counts as unfinished.
function complete(source, triggers) {
  const { call, compared } = needs(triggers), stack = [];
  const top = () => ({ paired: false, commas: 0, compare: false, name: '' });
  let level = top(), operand = false, last = '', at = 0, parted = false;
  while (at < source.length) {
    TOKEN.lastIndex = at;
    const token = TOKEN.exec(source)?.[0];
    if (!token) return false;
    at += token.length;
    if (!token.trim()) continue;
    if (token === '"') {
      const end = source.indexOf('"', at);
      if (operand || end < 0) return false;
      at = end + 1; operand = true; last = '"'; continue;
    }
    if (/^[\w$.]/.test(token)) {
      const word = token.toLowerCase();
      if (operand) {
        if (!parted || !/^[a-z]/.test(word)) return false;
        parted = false; last = '#part'; continue;
      }
      operand = true; last = word; parted = PARTED.has(word) && !COMPARE.has(level.after);
      if (/^[a-z]/.test(word) && !COMPARE.has(level.after)) { level.name = word; level.commas = 0; level.paired = PAIRED.has(word); level.compare = compared.has(word); }
      level.after = '';
      continue;
    }
    if (token === '(' || token === '[') {
      if (operand && (token === '[' || !/^[a-z$]/.test(last))) return false;
      stack.push({ level, call: operand, name: operand ? last : '' });
      level = top(); operand = false; last = token; parted = false; continue;
    }
    if (token === ')' || token === ']') {
      const opened = stack.pop();
      if (!opened || (!operand && !(opened.call && last === '(')) || parted) return false;
      level = opened.level; operand = true; last = opened.call ? opened.name + '()' : ')'; continue;
    }
    if (parted) return false;
    if (token === ',') {
      if (!operand) return false;
      const base = last.replace('()', '');
      if (REDIRECT.has(base) && level.name === base) { level.name = ''; level.commas = 0; }
      else level.commas += 1;
      operand = false; last = ','; level.after = level.commas ? '=' : ''; continue;
    }
    if (operand) {
      if (!BINARY.has(token)) return false;
      if (REDIRECT.has(last.replace('()', ''))) return false;
      if (call.has(last)) return false;
      if (COMPARE.has(token)) level.compare = false;
      else if (['&&', '||', '^^'].includes(token)) {
        if (level.compare || (level.paired && !level.commas)) return false;
        level.name = ''; level.paired = false; level.commas = 0;
      }
      level.after = token; operand = false; last = token; continue;
    }
    // Before a value: a sign, or the comparison in "animelem = 3, >= 0".
    if (['-', '+', '!', '~'].includes(token) || (last === ',' && COMPARE.has(token))) { last = token; continue; }
    return false;
  }
  if (!operand || stack.length || parted || level.compare || (level.paired && !level.commas)) return false;
  if (REDIRECT.has(last.replace('()', '')) && !COMPARE.has(level.after)) return false;
  return !call.has(last);
}
// The choices at a place in the text: all three after a finished condition and a space, none elsewhere.
function conditionChoices({ text, line, character, languageId, triggers = [] }) {
  if (languageId !== 'zss') return [];
  const lines = String(text).split(/\r\n?|\n/), current = lines[line];
  if (current === undefined || !/\S[ \t]+$/.test(current.slice(0, character))) return [];
  const rest = current.slice(character).trim();
  if (rest && !rest.startsWith('{') && !rest.startsWith('#')) return [];
  let source = [...lines.slice(Math.max(0, line - 2000), line), current.slice(0, character)].join('\n');
  const masked = mask(source);
  if (masked.open) return [];
  source = masked.text;
  let header = -1;
  for (const match of source.matchAll(HEADER)) header = match.index;
  if (header >= 0) {
    const close = source.indexOf(']', header);
    if (close < 0) return [];
    source = source.slice(close + 1);
  }
  source = source.slice(Math.max(source.lastIndexOf('{'), source.lastIndexOf('}'), source.lastIndexOf(';')) + 1).trimStart();
  // A statement above that is still missing its semicolon does not hide the one being typed.
  const rows = source.split('\n'), own = rows.map(row => START.test(row.trimStart())).lastIndexOf(true);
  if (own > 0) source = rows.slice(own).join('\n').trimStart();
  const start = START.exec(source);
  if (!start || !complete(source.slice(start[0].length), triggers)) return [];
  const next = rest || lines.slice(line + 1).find(value => value.trim() && !value.trim().startsWith('#'))?.trim() || '';
  return next.startsWith('{') ? CHOICES.slice(1) : [...CHOICES];
}
function completionItems(vscode, rows) {
  return rows.map((row, index) => {
    const item = new vscode.CompletionItem(row.label, row.kind === 'block' ? vscode.CompletionItemKind.Snippet : vscode.CompletionItemKind.Operator);
    item.detail = row.detail; item.documentation = row.documentation;
    item.insertText = row.kind === 'block' ? new vscode.SnippetString(row.insertText) : row.insertText;
    item.sortText = `0-${index}`; item.preselect = index === 0;
    return item;
  });
}

module.exports = { conditionChoices, completionItems, complete };
},
  };
  // The few path functions the modules use, for workspace paths with forward slashes.
  const path = { isAbsolute: value => /^(?:[\\/]|[a-z]:)/i.test(value),
    resolve: (...values) => { let result = ''; for (const value of values) { const next = String(value).replace(/\\/g, '/'); result = path.isAbsolute(next) ? next : `${result}/${next}`; }
      const parts = []; for (const item of result.replace(/^\/(?=[a-z]:)/i, '').split('/')) { if (item === '..') parts.pop(); else if (item && item !== '.') parts.push(item); } return `/${parts.join('/')}`; },
    basename: value => String(value).split(/[\\/]/).pop(), dirname: value => String(value).replace(/[\\/][^\\/]*$/, '') || '/', extname: value => /[^.]?(\.[^.\\/]*)?$/.exec(path.basename(value))[1] || '' };
  const loaded = {};
  const data = {};
  return Object.assign(function load(name) {
    if (name === 'path') return path;
    if (name.startsWith('../data/')) { if (!data[name]) throw new Error(`${name} is not loaded.`); return data[name]; }
    if (!loaded[name]) { const module = loaded[name] = { exports: {} }; modules[name](module, module.exports, load); }
    return loaded[name].exports;
  }, { data });
})();
// END GENERATED shared language modules

const FALLBACK_COMMANDS = [
  'ikemen.palette.reviewUnusedPalettes', 'ikemen.quickTransfer', 'sff.quickTransfer', 'air.quickTransfer', 'snd.quickTransfer', 'ikemen.assets.open', 'ikemen.viewer.toggleBrowser',
  'snd.selectPreviousVisible', 'snd.selectNextVisible', 'ikemen.stage.openCode',
  'ikemen.scaleReview.run', 'ikemen.scaleReview.toggleMonitoring', 'ikemen.scaleReview.configureConventions', 'ikemen.scaleReview.exportConventions', 'ikemen.scaleReview.importConventions',
  'ikemen.palette.createTemplate', 'ikemen.palette.resumeImageSession', 'ikemen.palette.openCompanion', 'ikemen.visualBrowser.open',
  'ikemen.lua.insertApi', 'ikemen.lua.goToFunction', 'ikemen.lua.openApiDocs',
  'ikemen.authoring.saveScenario', 'ikemen.authoring.recordScenarioResult', 'ikemen.authoring.launchScenario', 'ikemen.authoring.setConditionValues',
  'sff.browseLists', 'snd.browseLists', 'air.browseLists', 'snd.openBatchIntake',
  'ikemen.extensionUpdates.restoreBackup', 'ikemen.updates.checkAll', 'ikemen.updates.configureFrequency', 'ikemen.updates.openCenter',
  'ikemen.trajectory.openAssist', 'ikemen.palette.createScratch', 'ikemen.palette.resumeScratch', 'ikemen.shader.openWorkshop', 'ikemen.fontLab.open', 'ikemen.links.show','ikemen.links.selection','ikemen.comments.assist', 'ikemen.triggers.browseInsert', 'ikemen.triggers.editArguments', 'ikemen.functions.browseInsert', 'ikemen.statedef.create', 'ikemen.authoring.explainCurrentBlock', 'zssControllers.reviewChange', 'zssControllers.clearChangeGroup', 'ikemen.authoring.openCurrentSymbol', 'ikemen.authoring.browseVariables', 'ikemen.authoring.browseLocals', 'ikemen.authoring.browseRedirects', 'ikemen.authoring.browseControllerUses', 'ikemen.authoring.browseTriggerUses', 'ikemen.authoring.browseConstants', 'ikemen.authoring.browseCommands', 'ikemen.authoring.browseStates', 'ikemen.authoring.browseHelpers', 'ikemen.authoring.browseResources', 'air.focusActionsBrowser', 'air.closeSourceAndReturn', 'ikemen.codeStructure.focusCurrent', 'ikemen.quickLaunch.openSetup', 'ikemen.reviewRetryLoadOnError', 'ikemen.air.openSelectedAnimationReference',
  'air.assignClsn2HitReactionRegion', 'air.batchApplyClsn2', 'air.createNew', 'air.deleteSelectedFromViewer', 'air.generateGuardProximityHelper', 'air.openActionLog', 'air.refreshActionLog', 'air.openAnimationPreview', 'air.openDockingWorkspaceExperimental', 'air.toggleBrowser',
  'ikemen.authoringBridge.install', 'ikemen.animationStandards.open', 'ikemen.authoringBridge.openGuide',
  'cns.scaleSelectedSizebox', 'cns.createNew', 'inp.createNew', 'cmd.createNew', 'ikemen.character.createNew', 'ikemen.character.open', 'ikemen.character.close', 'ikemen.stage.close', 'ikemen.context.closeCurrent', 'ikemen.characterDependencies.open', 'ikemen.characterHealth.open', 'ikemen.cnsConverter.open', 'ikemen.cnsConverter.character', 'ikemen.relatedWork.open', 'ikemen.navigation.openDefinition', 'ikemen.viewer.openReference', 'ikemen.viewer.back', 'ikemen.viewer.forward', 'ikemen.launchGame', 'ikemen.launchMirrorCurrent', 'ikemen.launchTrainingConfigured', 'ikemen.launchTrainingCurrent', 'ikemen.restartRunning', 'ikemen.mutations.openHistory', 'ikemen.openControls',
  'ikemen.context.show', 'ikemen.context.openRegistry', 'ikemen.context.migrateRegistry', 'ikemen.context.indexMetadata', 'ikemen.projectProfile.create', 'ikemen.projectManager.open', 'ikemen.engineRegistry.open', 'ikemen.engineMigration.review', 'ikemen.engineMigration.installRetained', 'ikemen.chooseOpeningSidebar',
  'ikemen.workspacePreset.save', 'ikemen.workspacePreset.restore', 'ikemen.workspacePreset.delete',
  'ikemen.dockingPrototype.open', 'ikemen.dockingPrototype.openEditor',
  'ikemen.impact.preview',
  'ikemen.maps.openBrowser', 'ikemen.maps.insert', 'ikemen.maps.configureTextGrammar',
  'ikemen.authoring.openRecipes', 'ikemen.authoring.openSymbols', 'ikemen.authoring.browseFunctions', 'ikemen.authoring.openExamples', 'ikemen.authoring.openFavorites',
  'ikemen.ownership.auditDef',
  'ikemen.stage.openStart','ikemen.ui.openStart','ikemen.storyboard.openStart','ikemen.stage.openWorkspace', 'ikemen.stage.createNew', 'ikemen.stage.createFromPngLayers', 'ikemen.stage.launchRig',
  'ikemen.def.createNew', 'ikemen.def.openVisualWorkspace', 'ikemen.file.createNew', 'ikemen.lua.createNew', 'ikemen.text.createNew',
  'ikemen.stage.createInteraction',
  'ikemen.ui.openWorkspace', 'ikemen.ui.createNew',
  'ikemen.ui.openLuaModule',
  'ikemen.ui.generateCharacterBridge', 'ikemen.ui.createPreviewProfile',
  'ikemen.commandMovelist.openEditor',
  'ikemen.selectDef.openWorkspace',
  'ikemen.selectDef.openLayoutBuilder',
  'ikemen.menuModes.openPlayer', 'ikemen.menuModes.openCreator',
  'ikemen.storyDialogue.openPlayer', 'ikemen.storyDialogue.openCreator',
  'ikemen.storyboard.create', 'ikemen.storyboard.createOpening', 'ikemen.storyboard.createEnding', 'ikemen.storyboard.open',
  'ikemen.paletteOrganizer.open', 'ikemen.palette.openWorkspace', 'ikemen.palettePlayer.open', 'ikemen.palettePlayer.organize', 'ikemen.palettePlayer.finishStaged',
  'ikemen.moveConstants.open', 'ikemen.moveLab.open', 'ikemen.moveLab.commandTriggerRecipes', 'ikemen.character.firstPlayableAttack', 'ikemen.hitDef.openEditor', 'ikemen.throwCreator.open', 'ikemen.throwCreator.openGuide', 'ikemen.explodComposer.open', 'ikemen.positionCamera.open', 'ikemen.helperLab.open', 'ikemen.paletteImport.open', 'ikemen.artistIntake.open',
  'ikemen.engineTarget.choose', 'ikemen.openHome', 'ikemen.switchToIkeMiner', 'ikemen.switchSuite', 'ikemen.openIKeMeter', 'ikemen.importIKeMeterTelemetry', 'ikemen.importIKeMeterWatchLog', 'ikemen.importIKeMeterFindings', 'ikemen.reopenIKeMeterFindings', 'ikemen.configureIKeMeter', 'ikemen.closeIKeMeter', 'ikemen.workspaceSetup.change', 'ikemen.workspaceSetup.pin', 'ikemen.makeBackup', 'ikemen.toggleAutoSave',
  'ikemen.productionWorkflow.open', 'ikemen.productionWorkflow.editProfile', 'ikemen.productionWorkflow.openGuide',
  'ikemen.testSessions.open',
  'ikemen.release.captureDefaults', 'ikemen.release.openProfile', 'ikemen.release.audit', 'ikemen.release.complete',
  'ikemen.codeStructure.openWorkspace', 'ikemen.docs.updateOffline',
  'ikemen.openPaletteFolder', 'ikemen.setDefaultTrainingCharacter', 'ikemen.setDefaultTrainingStage',
  'ikemen.workbench.addCurrentFile', 'ikemen.workbench.create', 'ikemen.workbench.open', 'ikemen.workbench.openAllCode',
  'ikemen.workbench.refresh', 'ikemen.workbench.remove', 'sff.addCharacterRequirement', 'sff.auditCharacterRequirements',
  'sff.applyProjectIndexing', 'sff.buildApprovedManifest', 'sff.compareSprMake2WithBuiltIn', 'sff.cropArchive', 'sff.suggestAxes', 'sff.chooseImageEditor', 'sff.createMissingAxisCopies', 'sff.createNew', 'sff.createProjectBuildProfile', 'sff.generateBuildFiles', 'sff.openGroupLog', 'sff.refreshGroupLog',
  'sff.deleteSelectedFromViewer', 'sff.importLayerFolder', 'sff.openAliasRegistry', 'sff.openAssembly', 'sff.openBrowser', 'sff.toggleBrowser', 'sff.openAddSprites', 'sff.openCreator', 'sff.openProjectBuildProfile', 'sff.openRequirementsProfile', 'sff.openSprMakerText', 'sff.openViewer',
  'sff.reviewDismissedLayerWarnings', 'sff.reviewLayerParts', 'sff.reviewRedundantLayers', 'sff.reviewUnassignedSprites',
  'snd.splitVoiceWav', 'ikemen.media.saveSession', 'ikemen.media.loadSession', 'ikemen.video.openConversion',
  'snd.chooseAudioEditor', 'snd.createNew', 'snd.deleteSelectedFromViewer', 'snd.openMakerText', 'snd.openViewer', 'zss.audit.currentFile', 'zss.audit.workspace', 'zss.openControllers',
  'zss.contextualRecommendations', 'zss.createNew', 'zss.openPalFxEditor', 'zss.openProjectData', 'zss.updates.checkDefNow', 'zss.updates.checkNow',
  'zss.updates.showLastReport', 'zss.wrap.ignoreHitPause', 'zss.wrap.ignoreHitPausePersistent', 'zss.wrap.persistent',
  'zssStructures.browse', 'zssStructures.insert', 'zss.wrap.if', 'zss.wrap.ifElse', 'zss.wrap.for', 'zss.wrap.targetGuard',
  'zssControllers.clearFilter', 'zssControllers.insert', 'zssControllers.openDocs', 'zssControllers.search',
  'zssNavigator.refresh', 'zssNavigator.reveal', 'zssRegistry.refresh'
];

function userAgent() { try { return String(globalThis.navigator && globalThis.navigator.userAgent || ''); } catch (_) { return ''; } }
function mobileHost() { const value = userAgent().toLowerCase(); return /iphone|ipad|ipod/.test(value) ? 'iPhone/iPad browser host' : /android/.test(value) ? 'Android browser host' : 'VS Code browser host'; }
function unavailable(feature) { return vscode.window.showInformationMessage(`${feature} is not available in the ${mobileHost()}. Portable browser support is being enabled feature-by-feature; no native executable will be represented as working here.`); }

async function openBundled(context, name) {
  const uri = vscode.Uri.joinPath(context.extensionUri, 'data', name);
  const document = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(document, { preview: false });
}

async function showCapabilities() {
  const active = vscode.window.activeTextEditor?.document, target = active ? targetName(await snapshotFor(active.uri)) : 'open a project file to see it';
  const text = [
    '# IKEMaker — Browser Host', '', `Host: ${mobileHost()}`, '',
    '## Available now', '- Language grammars and snippets', '- Normal VS Code text editing', '- Portable state-controller catalog and reviewed insertion', '- Portable ZSS/CNS/Lua structure outline', '- Lightweight current-file ZSS review',
    `- Dialogue, VictoryQuote, [Quotes] and screenpack key help and Problems for the project's engine target (this file: ${target})`, '- This platform report and mobile compatibility documentation', '',
    '## Not yet implemented in this browser build', '- AIR visual editing', '- SFF archive parsing/workspace', '- SND archive parsing/workspace', '- complete desktop project audits and generated metadata', '- changing the engine target; set it in the desktop app',
    '- Nightly-only entries other than those above; the catalogs list IKEMEN 1.0', '- cue names from other folders; only files next to the open one are read', '',
    '## Unavailable by design', '- Native SprMaker2/SndMaker execution', '- desktop image/audio editors', '- IKEMEN process launch', '',
    'Unavailable commands display an explanation rather than attempting a desktop executable.'
  ].join('\n');
  const document = await vscode.workspace.openTextDocument({ language: 'markdown', content: text });
  await vscode.window.showTextDocument(document, { preview: false });
}

async function showVersion() {
  const action = await vscode.window.showInformationMessage(`IKEMaker ${PACKAGE_VERSION} is installed.`, 'Open IKEMaker', 'Copy Version');
  if (action === 'Open IKEMaker') await vscode.commands.executeCommand('ikemen.openTools');
  if (action === 'Copy Version') await vscode.env.clipboard.writeText(PACKAGE_VERSION);
}

async function configureExperience() {
  const domains = ['zss', 'lua', 'cns', 'assets', 'stageUi'];
  const picked = await vscode.window.showQuickPick([
    { label: 'CNS Veteran / Learning ZSS and Lua', values: ['learning', 'learning', 'advanced', 'advanced', 'learning'] },
    { label: 'Learning All Areas', values: domains.map(() => 'learning') },
    { label: 'Advanced All Areas', values: domains.map(() => 'advanced') },
    { label: 'Customize Each Area…', custom: true }
  ], { title: 'Configure IKEMEN authoring experience' });
  if (!picked) return;
  if (picked.custom) {
    picked.values = [];
    for (const domain of domains) {
      const choice = await vscode.window.showQuickPick([
        { label: 'Learning', value: 'learning', description: 'Expanded explanations and teaching.' },
        { label: 'Advanced', value: 'advanced', description: 'Compact presentation with help retained.' }
      ], { title: `${domain} experience` });
      if (!choice) return;
      picked.values.push(choice.value);
    }
  }
  const config = vscode.workspace.getConfiguration('ikemenZss');
  for (let index = 0; index < domains.length; index += 1) await config.update(`experience.${domains[index]}`, picked.values[index], vscode.ConfigurationTarget.Workspace);
  vscode.window.showInformationMessage(`IKEMEN experience updated: ${picked.label}`);
}

// The web worker has no module loader beyond the vscode shim. Keep this
// conservative policy self-contained; all capability-tagged variants require
// desktop exact-build evidence and are omitted from portable 1.0 assistance.
function baselineEntry(entry) {
  if (!entry || typeof entry !== 'object' || entry.capabilityId) return null;
  const result = { ...entry }; delete result.capabilityAugmentations;
  for (const name of ['params','argumentSlots','choices']) if (Array.isArray(entry[name])) result[name] = entry[name].map(value => typeof value === 'string' ? value : baselineEntry(value)).filter(Boolean);
  return result;
}
function baselineCatalog(entries, triggers = false) {
  return (Array.isArray(entries) ? entries : []).map(entry => {
    if (!triggers || String(entry?.name || '').toLowerCase() !== 'hitdefvar') return baselineEntry(entry);
    // Correct the documented tuple spelling at ingestion only. Stable 1.0
    // implements the base trigger; newer return/comparison variants stay gated.
    const fix = value => typeof value === 'string' ? value.replace(/\bfall\.velocity\.([xyz])\b/gi, (_match, axis) => `fall.${axis.toLowerCase()}velocity`) : Array.isArray(value) ? value.map(fix) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key,item]) => [key,fix(item)])) : value;
    const corrected = fix(entry); if (corrected.capabilityId === 'combat.hitdef-var-trigger') delete corrected.capabilityId;
    return baselineEntry(corrected);
  }).filter(Boolean);
}

// ---- Text, screenpack and trigger help for the project's engine target -------------------------------------------
// The rules and names come from the generated modules above. This part only connects them to the browser host.
const speech = shared('./speech_text_assistance'), motif = shared('./motif_presentation_catalog');
const REGISTRY = ['.ikemen', 'project-registry.json'];
const targetCache = new Map();
const parentUri = uri => uri.with({ path: uri.path.replace(/\/[^/]*\/?$/, '') || '/' });
async function readText(uri) { return decode(await vscode.workspace.fs.readFile(uri)); }
// The nearest project registry at or above the file, inside its workspace folder. Without one the target is Stable
// 1.0.0, as on desktop. The browser never writes a registry and never picks a newer build by itself.
async function snapshotFor(uri) {
  const folder = vscode.workspace.getWorkspaceFolder?.(uri)?.uri; let registry = null, root = folder || parentUri(uri);
  if (folder) for (let at = parentUri(uri); at.path.length >= folder.path.length; at = parentUri(at)) {
    const key = at.toString();
    if (!targetCache.has(key)) targetCache.set(key, readText(vscode.Uri.joinPath(at, ...REGISTRY)).then(text => JSON.parse(text.replace(/^\uFEFF/, ''))).catch(() => null));
    const found = await targetCache.get(key);
    if (found && Array.isArray(found.projects)) { registry = found; root = at; break; }
    if (at.path === '/' || at.path === folder.path) break;
  }
  try { return { target: shared('./project_context_model').contextFor(uri.path, root.path, { ...(registry || { projects: [] }), __root: root.path }).engineTarget }; }
  catch (_) { return { target: shared('./engine_registry_model').normalizeTarget(null) }; }
}
function targetName({ target }) {
  if (speech.generation({ target }) && target.channel === 'stable') return `IKEMEN GO ${target.version}`;
  if (target.channel === 'nightly' && target.commit) return `IKEMEN GO Nightly (${target.commit.slice(0, 7)})`;
  return `${target.engine} ${target.version || target.buildId}`;
}
const newest = snapshot => speech.generation(snapshot) === 'colon';
// The 1.0 catalogs plus what the shared modules know about this target.
function catalogsFor(snapshot, original) {
  const portable = original.names?.portable(original.raw.controllers, original.raw.triggers, snapshot), checkedHere = portable?.exact ? { checked: `Checked for ${targetName(snapshot)}.` } : {};
  const row = entry => { const old = original.byName.get(entry.name); return snapshot.target.channel === 'stable' || !portable.exact ? entry : { ...entry, ...(old ? {} : checkedHere) }; };
  const base = portable ? { ...original, controllers: portable.controllers.map(row), triggers: portable.triggers.filter(entry => entry.name.toLowerCase() !== 'dialoguevar').map(row) } : original;
  if (!speech.generation(snapshot)) return base;
  const source = `Checked for ${targetName(snapshot)}.`;
  const later = newest(snapshot) ? shared('./lua_trigger_delta').LATER.filter(entry => entry.commits.includes(snapshot.target.commit)) : [];
  return {
    controllers: base.controllers.map(entry => { const changed = speech.projectController(entry, snapshot); return changed === entry ? entry : { ...changed, checked: source }; }),
    triggers: newest(snapshot) ? [...base.triggers, ...speech.catalogTriggers(snapshot).map(entry => ({ ...entry, checked: source }))] : base.triggers,
    lua: [...base.lua, ...later.map(entry => ({ ...entry, kind: 'function', checked: source }))]
  };
}
const entryLabel = (entry, kind) => entry.checked ? `${entry.checked.replace(/^Checked for |\.$/g, '')} ${kind}` : `IKEMEN 1.0 ${kind}`;
// Text of the state files next to this one, for cue names. Open documents win over saved files.
async function neighbours(document) {
  const folder = parentUri(document.uri), entries = [];
  let names = []; try { names = await vscode.workspace.fs.readDirectory(folder); } catch (_) {}
  for (const [name] of names.filter(([name, type]) => type === 1 && /\.(?:zss|cns)$/i.test(name)).slice(0, 40)) {
    const uri = vscode.Uri.joinPath(folder, name); if (uri.toString() === document.uri.toString()) continue;
    const open = vscode.workspace.textDocuments.find(item => item.uri.toString() === uri.toString());
    try { entries.push({ text: open ? open.getText() : await readText(uri), languageId: /\.zss$/i.test(name) ? 'zss' : 'ikemen-cns', label: name }); } catch (_) {}
  }
  return entries;
}
// Parameters of the Dialogue or VictoryQuote the cursor is in.
function speechParameters(document, position, controllers) {
  const text = document.getText(), zss = document.languageId === 'zss', before = document.lineAt(position.line).text.slice(0, position.character);
  const typed = /^\s*([A-Za-z0-9_]*)$/.exec(before); if (!typed) return null;
  const at = document.offsetAt(position), row = speech.blocks(text, zss ? 'zss' : 'cns').rows.find(item => item.start <= at && at <= item.end); if (!row) return null;
  const entry = controllers.find(item => item.checked && item.name.toLowerCase() === row.screen); if (!entry) return null;
  const items = [];
  for (const parameter of entry.params) {
    const last = parameter.numbered ? Math.max(0, ...[...row.map.keys()].map(name => new RegExp(`^${parameter.numbered}(\\d+)$`).exec(name)?.[1]).filter(Boolean).map(Number)) : 0;
    const name = parameter.numbered ? `${parameter.numbered}${last + 1}` : parameter.name; if (row.map.has(name)) continue;
    const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Property);
    item.detail = `${entry.name} parameter · ${entry.checked.replace(/^Checked for |\.$/g, '')}`; item.documentation = parameter.description;
    item.insertText = new vscode.SnippetString(zss ? `${name}: \${1:${snippetValue(parameter.placeholder)}};` : `${name} = \${1:${snippetValue(parameter.placeholder)}}`);
    item.sortText = `0-${String(items.length).padStart(3, '0')}`; items.push(item);
  }
  return items;
}
// Parameters of the state controller the cursor is in: the ZSS block that is still open, or the CNS section with its type.
function controllerParameters(document, position, controllers, snapshot) {
  const before = document.lineAt(position.line).text.slice(0, position.character), zss = document.languageId === 'zss';
  const word = zss ? /(?:^|[{;])\s*([A-Za-z0-9_.]*)$/.exec(before) : /^\s*([A-Za-z0-9_.]*)$/.exec(before); if (!word) return null;
  let name = '', used = [], start = position.character - word[1].length;
  if (zss) {
    const text = document.getText().slice(Math.max(0, document.offsetAt(position) - 20000), document.offsetAt(position)).replace(/"[^"\r\n]*"?|#[^\r\n]*/g, all => ' '.repeat(all.length));
    let depth = 0, at = text.length - 1; for (; at >= 0; at -= 1) { if (text[at] === '}') depth += 1; else if (text[at] === '{' && depth-- === 0) break; }
    if (at < 0) return null;
    name = /(?:^|[;{}\s])([A-Za-z]\w*)\s*$/.exec(text.slice(0, at))?.[1] || ''; used = [...text.slice(at).matchAll(/(?:^\{|;)\s*([\w.]+)\s*:/g)].map(found => found[1].toLowerCase());
  } else {
    let from = position.line, to = position.line; while (from >= 0 && !/^\s*\[/.test(document.lineAt(from).text)) from -= 1;
    if (from < 0 || !/^\s*\[\s*state\s/i.test(document.lineAt(from).text)) return null;
    while (to + 1 < document.lineCount && !/^\s*\[/.test(document.lineAt(to + 1).text)) to += 1;
    for (let line = from + 1; line <= to; line += 1) { const row = /^\s*([\w.]+)\s*=\s*([^;]*)/.exec(document.lineAt(line).text); if (!row || line === position.line) continue; if (row[1].toLowerCase() === 'type') name = row[2].trim(); else used.push(row[1].toLowerCase()); }
  }
  const entry = controllers.find(item => item.name.toLowerCase() === name.toLowerCase()); if (!entry?.params?.length) return null;
  const range = new vscode.Range(position.line, start, position.line, position.character);
  // A numbered shader value is offered with its first free number.
  const free = item => { if (item.first !== 0) return item; let next = 0; while (used.includes(`${item.numbered}${next}`)) next += 1; return next > 15 ? null : { ...item, name: `${item.numbered}${next}` }; };
  return entry.params.map(free).filter(item => item && !used.includes(item.name.toLowerCase())).map((parameter, index) => {
    const item = new vscode.CompletionItem(parameter.name, vscode.CompletionItemKind.Property), value = `\${1:${snippetValue(parameter.placeholder)}}`;
    item.detail = `${entry.name} ${parameter.required ? 'required ' : ''}parameter · ${snapshot.target.channel === 'stable' ? 'IKEMEN 1.0' : targetName(snapshot)}`; item.documentation = parameter.description || parameter.placeholder;
    item.insertText = new vscode.SnippetString(zss ? `${parameter.name}: ${value};` : `${parameter.name} = ${value}`); item.range = range;
    item.sortText = `${parameter.required ? 0 : 1}-${String(index).padStart(4, '0')}`; return item;
  });
}
async function targetCompletions(document, position, snapshot, triggerCharacter) {
  if (motif.isDef({ fileName: document.uri.path })) return motif.nativeItems(motif.completionItems(vscode, motif.motifCompletions(document.getText(), position.line, position.character, snapshot), position.line));
  const query = { text: document.getText(), line: position.line, character: position.character, languageId: document.languageId, snapshot, triggerCharacter };
  let rows = speech.speechCompletions(query);
  if (rows && speech.wantsCues(speech.textContext(query.text, query.line, query.character, query.languageId))) rows = speech.speechCompletions({ ...query, sources: await neighbours(document) });
  return rows && speech.completionItems(vscode, rows, position.line);
}
async function targetHover(document, position, snapshot) {
  const query = { text: document.getText(), line: position.line, character: position.character, languageId: document.languageId, snapshot };
  let model = motif.isDef({ fileName: document.uri.path }) ? motif.motifHover(query.text, query.line, query.character, snapshot) : speech.speechHover(query);
  if (model && /^Cue /.test(model.title)) model = speech.speechHover({ ...query, sources: await neighbours(document) });
  if (!model) return undefined;
  const value = new vscode.MarkdownString(undefined, true); value.isTrusted = false;
  // Written as code, or <cue:name> would be read as HTML and disappear.
  const visible = source => String(source).replace(/(?<!`)<[a-z][\w.=]*(?::[^<>\n`]*|=[^<>\n`]*)?>/gi, '`$&`');
  value.appendMarkdown(`### ${visible(model.title)}\n\n${visible(model.summary)}\n\nProject target: ${targetName(snapshot)}.`);
  return new vscode.Hover(value, new vscode.Range(position.line, model.start, position.line, model.end));
}
function registerTargetHelp(context) {
  const problems = vscode.languages.createDiagnosticCollection('ikemen-web'), timers = new Map();
  const severity = { error: vscode.DiagnosticSeverity.Error, warning: vscode.DiagnosticSeverity.Warning, information: vscode.DiagnosticSeverity.Information };
  const check = async document => {
    if (!['zss', 'ikemen-cns', 'ikemen-def'].includes(document.languageId)) return;
    const version = document.version, snapshot = await snapshotFor(document.uri); if (document.isClosed || document.version !== version) return;
    const text = document.getText(), issues = document.languageId === 'ikemen-def' ? motif.motifIssues(text, snapshot) : speech.speechIssues(text, document.languageId, snapshot);
    if (document.languageId !== 'ikemen-def' && shared.data['../data/engine-names.json']) shared('./engine_names').addIssues(issues, shared('./engine_names').issues(text, document.languageId, snapshot));
    problems.set(document.uri, issues.map(issue => { const item = new vscode.Diagnostic(new vscode.Range(issue.line, issue.start, issue.line, issue.start + issue.length), issue.help ? `${issue.message}\n${issue.help}` : issue.message, severity[issue.severity]); item.source = 'IKEMaker'; item.code = issue.code; return item; }));
  };
  const soon = document => { const key = document.uri.toString(); clearTimeout(timers.get(key)); timers.set(key, setTimeout(() => { timers.delete(key); check(document); }, 250)); };
  const all = () => { targetCache.clear(); vscode.workspace.textDocuments.forEach(soon); };
  const watcher = vscode.workspace.createFileSystemWatcher(`**/${REGISTRY.join('/')}`);
  context.subscriptions.push(problems, watcher, watcher.onDidChange(all), watcher.onDidCreate(all), watcher.onDidDelete(all),
    vscode.workspace.onDidOpenTextDocument(soon), vscode.workspace.onDidChangeTextDocument(event => soon(event.document)),
    vscode.workspace.onDidSaveTextDocument(document => { if (document.uri.path.endsWith(`/${REGISTRY.join('/')}`)) all(); }),
    vscode.workspace.onDidCloseTextDocument(document => { const key = document.uri.toString(); clearTimeout(timers.get(key)); timers.delete(key); problems.delete(document.uri); }),
    { dispose: () => timers.forEach(clearTimeout) });
  vscode.workspace.textDocuments.forEach(soon);
}
function decode(bytes) { return new TextDecoder('utf-8').decode(bytes); }
async function readCatalog(context, name = 'sctrl.json') {
  try { const entries=JSON.parse(decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(context.extensionUri, 'data', name)))); return baselineCatalog(entries,name==='triggers.json'); }
  catch (_) { return []; }
}
function controllerName(value) { const name = String(value || '').replace(/BG/g, 'Bg').replace(/FX/g, 'Fx').replace(/ID/g, 'Id'); return name.charAt(0).toLowerCase() + name.slice(1); }
function cleanValue(value) { return String(value == null ? '' : value).replace(/[\r\n]+/g, ' ').trim().replace(/;+\s*$/, ''); }
function snippetValue(value) { return String(value || 'value').replace(/[\\$}]/g, '\\$&').replace(/[\r\n]+/g, ' '); }
function controllerSnippet(controller, learning = true) {
  const required = (controller.params || []).filter((item) => item.required), lines = [`${controllerName(controller.name)}{`];
  required.forEach((item, index) => lines.push(`\t${item.name}: \${${index + 1}:${snippetValue(item.placeholder)}};`));
  if (learning && required.length) lines.push('\t# Add optional options with editor completion or the controller wizard.');
  lines.push('}'); return lines.join('\n');
}
function signatureSnippet(entry) {
  const signature = String(entry.signature || entry.name || ''), open = signature.indexOf('('), close = signature.lastIndexOf(')');
  if (open < 0 || close < open) return entry.name;
  const args = signature.slice(open + 1, close).split(',').map((item) => item.trim()).filter(Boolean);
  return `${entry.name}(${args.map((item, index) => `\${${index + 1}:${snippetValue(item.replace(/\*$/, ''))}}`).join(', ')})`;
}
function catalogHover(entry, kind, note = '') {
  const value = new vscode.MarkdownString(undefined, true); value.isTrusted = false;
  value.appendMarkdown(`### ${entry.signature || entry.name}\n\n${entry.description || `IKEMEN 1.0 ${kind}.`}\n\n${entry.checked || 'Bundled IKEMEN 1.0 documentation.'}${note ? `\n\n${note}` : ''}`);
  return value;
}
async function chooseController(catalog, title = 'Choose IKEMEN 1.0 state controller') {
  const picked = await vscode.window.showQuickPick(catalog.map((controller) => ({ label: controller.name, description: controller.description, controller })), { title });
  return picked && picked.controller;
}
async function insertController(catalog, supplied) {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'zss') return vscode.window.showWarningMessage('Open a ZSS file before inserting a state controller.');
  const allowed = baselineCatalog(catalog), chosen = supplied && supplied.name ? supplied : await chooseController(allowed);
  if (!chosen) return;
  const controller = allowed.find(entry => entry.name.toLowerCase() === String(chosen.name || '').toLowerCase());
  if (!controller) return vscode.window.showWarningMessage('This controller is unavailable in the browser’s conservative IKEMEN 1.0 baseline.');
  const version=editor.document.version, source=editor.document.getText?.(), position={line:editor.selection.active.line,character:editor.selection.active.character};
  const required = (controller.params || []).filter((item) => item.required), optional = (controller.params || []).filter((item) => !item.required);
  const selected = optional.length ? await vscode.window.showQuickPick(optional.map((parameter) => ({ label: parameter.name, description: `Optional · ${parameter.placeholder || 'value'}`, parameter })), { title: `${controller.name} options`, placeHolder: `Required: ${required.map((item) => item.name).join(', ') || 'none'}`, canPickMany: true }) : [];
  if (selected === undefined) return;
  const selectedNames=selected.map(item=>String(item?.parameter?.name||''));
  if(selectedNames.some(name=>!optional.some(parameter=>parameter.name===name)))return vscode.window.showWarningMessage('The reviewed parameter is unavailable in the IKEMEN 1.0 baseline. Nothing was inserted.');
  const parameters = [...required, ...optional.filter(parameter=>selectedNames.includes(parameter.name))], values = {};
  for (const parameter of parameters) {
    const value = await vscode.window.showInputBox({ title: `${controller.name}.${parameter.name}`, placeHolder: parameter.placeholder || 'value', validateInput: (text) => text.trim() ? undefined : 'Enter a reviewed value.' });
    if (value === undefined) return;
    values[parameter.name] = cleanValue(value);
  }
  const experience = vscode.workspace.getConfiguration('ikemenZss', editor.document.uri).get('experience.zss', 'learning');
  const lines = [];
  if (experience === 'learning') lines.push(`# ${controller.name} — ${String(controller.description || 'IKEMEN 1.0 state controller').replace(/[\r\n]+/g, ' ')}`);
  lines.push(`${controllerName(controller.name)}{`);
  for (const parameter of parameters) lines.push(`\t${parameter.name}: ${values[parameter.name]};`);
  lines.push('}');
  if(vscode.window.activeTextEditor!==editor || editor.document.version!==version || editor.document.getText?.()!==source || editor.selection.active.line!==position.line || editor.selection.active.character!==position.character)return vscode.window.showWarningMessage('The source or insertion point changed while reviewing this baseline controller. Nothing was inserted.');
  await editor.edit((builder) => builder.insert(editor.selection.active, `${lines.join('\n')}\n`));
}

class WebControllerProvider {
  constructor(catalog) { this.catalog = catalog; this.filter = ''; this.emitter = new vscode.EventEmitter(); this.onDidChangeTreeData = this.emitter.event; }
  getTreeItem(item) { return item; }
  getChildren() {
    const query = this.filter.toLowerCase();
    return this.catalog.filter((item) => !query || `${item.name} ${item.description} ${(item.params || []).map((p) => p.name).join(' ')}`.toLowerCase().includes(query)).map((controller) => {
      const item = new WebItem(controller.name, 'zssControllers.insert', `${(controller.params || []).filter((p) => p.required).length} required · ${(controller.params || []).length} total`);
      item.command.arguments = [controller]; item.tooltip = controller.description; item.iconPath = new vscode.ThemeIcon('symbol-method'); return item;
    });
  }
  setFilter(value) { this.filter = String(value || ''); this.emitter.fire(undefined); }
}

function portableStructure(document) {
  const lines = document.getText().split(/\r?\n/), rows = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index], zss = /^\s*\[\s*(StateDef|Function)\s+([^;\]]+)/i.exec(line), cns = /^\s*\[\s*(StateDef|State)\s+([^\]]+)/i.exec(line), lua = /^\s*(?:local\s+)?function\s+([\w.:]+)/.exec(line), controller = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*\{/.exec(line);
    if (zss) rows.push([index + 1, zss[1], zss[2].trim()]);
    else if (cns) rows.push([index + 1, cns[1], cns[2].trim()]);
    else if (lua) rows.push([index + 1, 'function', lua[1]]);
    else if (controller && !/^(?:if|else|for|while|switch)$/i.test(controller[1])) rows.push([index + 1, 'controller', controller[1]]);
  }
  return [`# ${document.fileName.split(/[\\/]/).pop()} — Portable Structure`, '', 'Browser-safe text outline. Open the source file to edit; this report does not modify it.', '', ...rows.map(([line, kind, name]) => `- Line ${line} · ${kind}: ${name}`), ...(rows.length ? [] : ['- No supported structure blocks were recognized.'])].join('\n');
}
async function openPortableStructure() {
  const source = vscode.window.activeTextEditor && vscode.window.activeTextEditor.document;
  if (!source) return vscode.window.showWarningMessage('Open a ZSS, CNS, or Lua file first.');
  const document = await vscode.workspace.openTextDocument({ language: 'markdown', content: portableStructure(source) });
  await vscode.window.showTextDocument(document, { preview: false, viewColumn: vscode.ViewColumn.Beside });
}
function portableCode(line) {
  let quote = false, result = '';
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && line[index - 1] !== '\\') { quote = !quote; result += ' '; continue; }
    if (character === '#' && !quote) return result;
    result += quote ? ' ' : character;
  }
  return result;
}
function portableAudit(document, options = {}) {
  const text = document.getText(), findings = [], braces = (text.match(/\{/g) || []).length - (text.match(/\}/g) || []).length;
  if (braces) findings.push(`Brace balance differs by ${braces}.`);
  text.split(/\r?\n/).forEach((line, index) => {
    const code = portableCode(line);
    if (/\btime\s*=\s*0\b/i.test(code)) findings.push(`Line ${index + 1}: review time = 0 ownership, especially in negative StateDefs.`);
    if (options.authorName && options.opponentAvailability !== 'off' && /\bp2\s*,/i.test(code)) findings.push(`Line ${index + 1}: author-rule heuristic — review this P2 redirect's persistent selected-opponent contract; it is not simply enemyNear or inherently wrong in Simul.`);
  });
  return [`# Portable ZSS Review`, '', 'This browser-safe review is deliberately smaller than the desktop analyzer. It does not modify the file.', '', ...(findings.length ? findings.map((item) => `- ${item}`) : ['- No portable-review findings. Use the desktop analyzer for the complete safety audit.'])].join('\n');
}
async function auditCurrentFile() {
  const source = vscode.window.activeTextEditor && vscode.window.activeTextEditor.document;
  if (!source || source.languageId !== 'zss') return vscode.window.showWarningMessage('Open a ZSS file first.');
  const config = vscode.workspace.getConfiguration('ikemenZss', source.uri), authorName = String(config.get('authorName', '') || '').trim();
  const opponentAvailability = authorName ? config.get('authorRules.opponentAvailability', 'off') : 'off';
  const document = await vscode.workspace.openTextDocument({ language: 'markdown', content: portableAudit(source, { opponentAvailability, authorName }) });
  await vscode.window.showTextDocument(document, { preview: false, viewColumn: vscode.ViewColumn.Beside });
}

class WebItem extends vscode.TreeItem {
  constructor(label, command, description = '') { super(label, vscode.TreeItemCollapsibleState.None); this.description = description; if (command) this.command = { command, title: label }; }
}
class WebToolsProvider {
  getTreeItem(item) { return item; }
  getChildren() { return [
    new WebItem('Configure Expanded / Compact Explanations', 'ikemen.experience.configure'),
    new WebItem('Platform Capabilities', 'ikemen.showPlatformCapabilities'),
    new WebItem('Bundled Build Toolchain', 'ikemen.showBundledToolchain'),
    new WebItem('Recommended Lua Authoring Support', 'ikemen.luaSupport.status'),
    new WebItem('Help & Learning Center', 'ikemen.help.open'),
    new WebItem('Offline Documentation Library', 'ikemen.docs.openOffline'),
    new WebItem('Android / iPhone Print Sheet', 'ikemen.openMobileFeatureMatrix'),
    new WebItem('Coder SFF Standard', 'sff.showNamingStandard'),
    new WebItem('Artist Handoff Guide', 'sff.showArtistHandoffGuide')
  ]; }
}
class PendingProvider {
  constructor(label) { this.label = label; }
  getTreeItem(item) { return item; }
  getChildren() { return [new WebItem(this.label, 'ikemen.showPlatformCapabilities', 'browser foundation')]; }
}

function placeholderHtml(kind) {
  return `<!doctype html><html><body style="font-family:system-ui;padding:24px"><h2>${kind} mobile workspace</h2><p>The archive was not modified.</p><p>The browser-safe parser and writer adapter for this workspace is still being migrated. Native desktop tools are intentionally not invoked or emulated.</p><p>Use <b>IKEMEN: Show Platform Capabilities</b> for the verified platform contract.</p></body></html>`;
}

function registerPlaceholderEditor(context, viewType, kind) {
  context.subscriptions.push(vscode.window.registerCustomEditorProvider(viewType, {
    async openCustomDocument(uri) { return { uri, dispose() {} }; },
    async resolveCustomEditor(_document, panel) { panel.webview.options = { enableScripts: false }; panel.webview.html = placeholderHtml(kind); }
  }, { webviewOptions: { retainContextWhenHidden: true }, supportsMultipleEditorsPerDocument: false }));
}

// Portable selected-line trigger edits mirror the desktop source-only behavior.
function parseControllers(lines) {
  const controllers = [];
  let controller;
  for (let line=0;line<lines.length;line++) {
    const raw=lines[line], section=/^\s*\[\s*([^\]]+)\]/.exec(raw);
    if (section) {
      controller=/^state(?:\s|,|$)/i.test(section[1]) ? {header:{line,start:raw.indexOf('['),length:section[0].trimStart().length},groups:new Map(),triggerRows:[],rows:[],typed:false} : null;
      if (controller) controllers.push(controller);
      continue;
    }
    if (!controller) continue;
    if (/^\s*type\s*=\s*[a-z_]/i.test(raw)) controller.typed=true;
    const match=/^(\s*)(trigger(all|\d+))\s*=/i.exec(raw);
    if (!match) continue;
    const row={line,start:match[1].length,length:match[2].length};
    if (match[3].toLowerCase()==='all') {
      controller.shared ||= row;
      controller.triggerRows.push(row);
      continue;
    }
    row.number=Number(match[3]);
    if (row.number<1 || row.number>65536) continue;
    controller.rows.push(row);
    controller.triggerRows.push(row);
    if (!controller.groups.has(row.number)) controller.groups.set(row.number,row);
  }
  return controllers;
}

function renumberChanges({groups, triggerRows}, lines) {
  const numbers = [...groups.keys()].sort((a, b) => a - b);
  const mapping = new Map(numbers.map((number, index) => [number, index + 1]));
  // Stable sorting appends late shared guards after existing ones and keeps AND conditions in source order.
  const ordered = [...triggerRows].sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  const edits = [];
  for (const [index, source] of ordered.entries()) {
    const target = triggerRows[index];
    const raw = lines[source.line];
    const renumber = source.number !== undefined && mapping.get(source.number) !== source.number;
    const digits = source.start + 7;
    if (source === target) {
      if (renumber) edits.push({line: target.line, start: digits, length: source.length - 7, text: String(mapping.get(source.number))});
      continue;
    }
    const text = renumber ? raw.slice(0, digits) + mapping.get(source.number) + raw.slice(source.start + source.length) : raw;
    edits.push({line: target.line, start: 0, length: lines[target.line].length, text});
  }
  return edits;
}

function selectionIncludesLine({start, end}, line) {
  return line >= start.line && (line < end.line || (line === end.line && end.character > 0));
}

async function applyTriggerChanges(vscode, editor, changes) {
  const applied = await editor.edit(builder => {
    for (const change of changes) {
      builder.replace(new vscode.Range(change.line, change.start, change.line, change.start + change.length), change.text);
    }
  });
  if (!applied) return vscode.window.showInformationMessage('The source changed. Select the trigger lines and try again.');
}

// BEGIN GENERATED cns_trigger_fill_plan.js
function planTriggerFillDown(controllers, selections) {
  const byLine = new Map();
  const selected = (selections || []).filter(selection => !selection.isEmpty);
  const includes = (selection, line) => line >= selection.start.line &&
    (line < selection.end.line || line === selection.end.line && selection.end.character > 0);
  for (const selection of selected) {
    for (const {rows} of controllers) {
      let group = 1;
      for (const row of rows) {
        if (!includes(selection, row.line)) continue;
        if (row.number !== 1) {
          group = row.number;
        } else if (group !== 1) {
          const change = {line:row.line,start:row.start+7,length:row.length-7,text:String(group)};
          const prior = byLine.get(row.line);
          if (prior && prior.text !== change.text) return {changes:[],conflict:true};
          byLine.set(row.line, change);
        }
      }
    }
  }
  return {changes:[...byLine.values()],conflict:false};
}
// END GENERATED cns_trigger_fill_plan.js

function registerPortableTriggerFixes(context) {
  context.subscriptions.push(vscode.commands.registerCommand('ikemen.cns.fillTriggerNumbersDown', () => {
    const editor = vscode.window.activeTextEditor;
    const doc = editor?.document;
    if (!doc || (doc.languageId !== 'ikemen-cns')) {
      return vscode.window.showInformationMessage('Open a CNS state source to fill trigger numbers down.');
    }
    const {changes,conflict} = planTriggerFillDown(parseControllers(doc.getText().split(/\r?\n/)),editor.selections);
    if (conflict) return vscode.window.showInformationMessage('Overlapping selections give this trigger different numbers. Select one complete range and try again.');
    if (!changes.length) return vscode.window.showInformationMessage('Select a numbered trigger and the trigger1 lines below it to fill down.');
    return applyTriggerChanges(vscode, editor, changes);
  }));
  context.subscriptions.push(vscode.commands.registerCommand('ikemen.cns.renumberSelectedTriggers', async () => {
    const editor = vscode.window.activeTextEditor;
    const doc = editor?.document;
    if (!doc || (doc.languageId !== 'ikemen-cns')) {
      return vscode.window.showInformationMessage('Open a CNS state source to renumber its triggers.');
    }
    const selections = editor.selections.filter(selection => !selection.isEmpty);
    const includesLine = line => selections.some(selection => selectionIncludesLine(selection, line));
    const changes = [];
    let found = false;
    const lines = doc.getText().split(/\r?\n/);
    for (const controller of parseControllers(lines)) {
      if (!controller.rows.some(row => includesLine(row.line))) continue;
      found = true;
      const edits = renumberChanges(controller, lines);
      if (!edits.length) continue;
      if (!controller.rows.every(row => includesLine(row.line))) {
        return vscode.window.showInformationMessage('Select all numbered trigger lines in the controller, including repeated groups.');
      }
      if (edits.some(edit => !includesLine(edit.line))) {
        return vscode.window.showInformationMessage('Include the misplaced triggerall lines in your selection to move them above the numbered triggers.');
      }
      changes.push(...edits);
    }
    if (!changes.length) return vscode.window.showInformationMessage(found
      ? 'The selected trigger groups are already consecutive.'
      : 'Select the numbered trigger lines in a CNS controller.');
    return applyTriggerChanges(vscode, editor, changes);
  }));
}

async function activate(context) {
  PACKAGE_VERSION = String(context.extension?.packageJSON?.version || 'version unknown');
  registerPortableTriggerFixes(context);
  registerTargetHelp(context);
  context.subscriptions.push(
    vscode.commands.registerCommand('ikemen.code.chooseLanguage',()=>vscode.commands.executeCommand('workbench.action.editor.changeLanguageMode')),
    vscode.commands.registerCommand('ikemen.viewer.actionsSearch',()=>vscode.commands.executeCommand('ikemen.textActions.open')),
    vscode.commands.registerCommand('ikemen.viewer.focus',()=>vscode.commands.executeCommand('workbench.action.focusActiveEditorGroup')),
    vscode.commands.registerCommand('ikemen.viewer.keyboardShortcuts',async()=>{const doc=await vscode.workspace.openTextDocument({language:'markdown',content:'# Browser keyboard shortcuts\n\nUse normal VS Code editor shortcuts for navigation, saving, and comments.\n\nIKEMaker: Action Search opens portable Text Editor Actions. Focus Viewer returns to the active editor group. Viewer/browser switching and visual asset shortcuts require the desktop build.'});return vscode.window.showTextDocument(doc,{preview:false});})
  );
  const controllerCatalog = await readCatalog(context), triggerCatalog = await readCatalog(context, 'triggers.json'), luaCatalog = await readCatalog(context, 'lua-api.json'), controllers = new WebControllerProvider(controllerCatalog);
  if (typeof vscode.window.createStatusBarItem === 'function') {
    const alignment = vscode.StatusBarAlignment ? vscode.StatusBarAlignment.Left : undefined;
    const status = vscode.window.createStatusBarItem(alignment, 100);
    status.name = 'IKEMaker Version'; status.text = `$(tools) IKEMaker ${PACKAGE_VERSION}`; status.tooltip = 'Installed IKEMaker version'; status.command = 'ikemen.showVersion'; status.show();
    context.subscriptions.push(status);
  }
  for (const [key, value] of Object.entries({ web: true, android: /android/i.test(userAgent()), ios: /iphone|ipad|ipod/i.test(userAgent()), nativeBuilders: false, externalEditors: false, ikemenLaunch: false })) vscode.commands.executeCommand('setContext', `ikemen.capability.${key}`, value);
  context.subscriptions.push(
    vscode.commands.registerCommand('ikemen.openTools', () => vscode.commands.executeCommand('workbench.view.extension.ikemen')),
    vscode.commands.registerCommand('ikemen.showVersion', showVersion),
    vscode.commands.registerCommand('ikemen.windowsFileAssociations.configure', () => vscode.window.showInformationMessage('Windows file-opening integration is available in the Windows desktop build of IKEMaker.')),
    vscode.commands.registerCommand('ikemen.openLauncherSettings', () => vscode.commands.executeCommand('workbench.action.openSettings', '@ext:justnopoint.ikemen-zss-tools training')),
    vscode.commands.registerCommand('ikemen.openExtensionSettings', () => vscode.commands.executeCommand('workbench.action.openSettings', '@ext:justnopoint.ikemen-zss-tools')),
    vscode.commands.registerCommand('ikemen.extensionUpdates.check', () => vscode.window.showInformationMessage('IKEMaker package updates are installed through the desktop build. Browser-hosted VS Code cannot install the Windows tester VSIX.')),
    vscode.commands.registerCommand('ikemen.extensionUpdates.settings', () => vscode.commands.executeCommand('workbench.action.openSettings', 'ikemenZss.extensionUpdates')),
    vscode.commands.registerCommand('ikemen.experience.configure', configureExperience),
    vscode.commands.registerCommand('ikemen.showPlatformCapabilities', showCapabilities),
    ...['ikemen.viewerCode.open', 'ikemen.viewerCode.new'].map(id => vscode.commands.registerCommand(id, () => vscode.window.showInformationMessage('The Text Editor Viewer needs desktop VS Code. In the browser, open or create the ZSS or CNS file in the normal editor; suggestions and Problems work there.'))),
    ...['sff.toggleOrganizer', 'sff.toggleLeftPanel', 'sff.toggleRightPanel', 'sff.saveProject', 'sff.saveCopy', 'air.focusSourceViewer', 'ikemen.projectBible.open', 'ikemen.workbench.openTextOnly'].map(id => vscode.commands.registerCommand(id, () => vscode.window.showInformationMessage('This command needs desktop VS Code. It is not available in the browser version of IKEMaker. Nothing was changed.'))),
    vscode.commands.registerCommand('ikemen.showBundledToolchain', () => vscode.window.showInformationMessage('SprMaker2 and SndMaker are included in the Windows desktop package. Browser and mobile VS Code cannot execute Windows native builders.')),
    vscode.commands.registerCommand('ikemen.luaSupport.status', () => vscode.window.showInformationMessage('Lua Language Server by sumneko is the recommended general Lua editor. IKEMEN API completion and offline documentation remain available in this browser build.')),
    vscode.commands.registerCommand('ikemen.luaSupport.installDefinitions', () => vscode.window.showInformationMessage('Project LuaLS definition installation requires the desktop extension and a local project folder.')),
    vscode.commands.registerCommand('ikemen.openMobileFeatureMatrix', () => openBundled(context, 'mobile-platform-feature-matrix.md')),
    vscode.commands.registerCommand('ikemen.openStageScreenpackSpec', () => openBundled(context, 'stage-screenpack-workspace-spec.md')),
    vscode.commands.registerCommand('ikemen.animationStandards.open', () => openBundled(context, 'animation-standards.json')),
    vscode.commands.registerCommand('ikemen.authoringBridge.openGuide', () => openBundled(context, 'authoring-bridge/README.md')),
    vscode.commands.registerCommand('ikemen.help.credits', () => vscode.commands.executeCommand('markdown.showPreview', vscode.Uri.joinPath(context.extensionUri, 'data', 'CREDITS.md'))),
    vscode.commands.registerCommand('ikemen.help.open', () => openBundled(context, 'offline-docs/README.md')),
    vscode.commands.registerCommand('ikemen.zssLearning.open', () => openBundled(context, 'zss-learning-criteria.md')),
    vscode.commands.registerCommand('ikemen.docs.openOffline', () => openBundled(context, 'offline-docs/README.md')),
    vscode.commands.registerCommand('sff.showNamingStandard', () => openBundled(context, 'sff-standard.md')),
    vscode.commands.registerCommand('sff.showArtistHandoffGuide', () => openBundled(context, 'sff-artist-guide.md')),
    vscode.commands.registerCommand('zss.goToLine', async () => { const editor = vscode.window.activeTextEditor; if (!editor) return; const value = await vscode.window.showInputBox({ title: 'Go to line', validateInput: (text) => /^\d+$/.test(text) ? undefined : 'Enter a line number.' }); if (!value) return; const line = Math.max(0, Math.min(editor.document.lineCount - 1, Number(value) - 1)); editor.selection = new vscode.Selection(line, 0, line, 0); editor.revealRange(new vscode.Range(line, 0, line, 0)); }),
    vscode.commands.registerCommand('zss.toggleLineComment', () => vscode.commands.executeCommand('editor.action.commentLine')),
    vscode.commands.registerCommand('ikemen.textActions.open', async () => {
      const picked = await vscode.window.showQuickPick([
        { label: 'Go to Line…', command: 'zss.goToLine' },
        { label: 'Comment / Uncomment Selected Lines', command: 'zss.toggleLineComment' },
        { label: 'Code Structure', command: 'ikemen.codeStructure.openWorkspace' },
        { label: 'Browse State Controllers', command: 'zss.openControllers' },
        { label: 'Audit Current File', command: 'zss.audit.currentFile' }
      ], { title: 'IKEMaker Text Editor Actions', placeHolder: 'Portable actions available in this browser editor' });
      if (picked) return vscode.commands.executeCommand(picked.command);
    }),
    vscode.commands.registerCommand('ikemen.textToolbar.openPrimary', () => vscode.commands.executeCommand('ikemen.textActions.open')),
    vscode.commands.registerCommand('ikemen.textViewers.open', async () => {
      const picked = await vscode.window.showQuickPick([
        { label: 'Open Connected SFF Viewer', command: 'sff.openViewer' },
        { label: 'Open AIR Animation Viewer', command: 'air.openAnimationPreview' },
        { label: 'Open Connected SND Viewer', command: 'snd.openViewer' }
      ], { title: 'IKEMaker — Open Connected Viewer', placeHolder: 'Choose an existing character viewer (desktop/local support required)' });
      if (picked) return vscode.commands.executeCommand(picked.command, vscode.window.activeTextEditor?.document?.uri);
    }),
    vscode.commands.registerCommand('ikemen.textToolbar.toggleCompanion', () => vscode.window.showInformationMessage('The docked Text Toolbar Companion is available in the desktop build. Use IKEMaker: Text Editor Actions in this browser.')),
    vscode.commands.registerCommand('ikemen.textToolbar.restoreNativeLayout', () => vscode.window.showInformationMessage('Browser-hosted VS Code already keeps its native editor tabs and scrollbars enabled.')),
    vscode.commands.registerCommand('ikemen.textToolbar.disableNativeLayout', () => vscode.window.showInformationMessage('Header-Only Text Layout is desktop-only. Browser-hosted VS Code keeps its native editor tabs and scrollbars as the permanent escape path.')),
    vscode.commands.registerCommand('ikemen.textToolbar.toggleGroupedFiles', () => vscode.window.showInformationMessage('Grouped files is available in the desktop build. Browser-hosted VS Code keeps its native editor layout.')),
    vscode.commands.registerCommand('ikemen.textToolbar.toggleHeaderOnlyLayout', () => vscode.window.showInformationMessage('Header-Only Text Layout is available in the desktop build. Browser-hosted VS Code keeps its native editor layout.')),
    vscode.commands.registerCommand('ikemen.entity.previous', () => vscode.window.showInformationMessage('Synchronized entity switching is available in the desktop build.')),
    vscode.commands.registerCommand('ikemen.authoringWorkspace.open', async () => {
      const document = vscode.window.activeTextEditor?.document;
      if (!document) return vscode.window.showInformationMessage('Open a supported IKEMEN text file first.');
      await vscode.window.showTextDocument(document, { preview: false });
      return vscode.window.showInformationMessage('The integrated Coding Viewer is available in the desktop build. This browser keeps the file in the native text editor.');
    }),
    vscode.commands.registerCommand('ikemen.authoringWorkspace.choosePresentation', () => vscode.window.showInformationMessage('Coding Viewer presentation preferences are available in the desktop build. Browser-hosted VS Code continues to use its native text editor.')),
    vscode.commands.registerCommand('ikemen.authoringBrowser.open', () => vscode.window.showInformationMessage('The manual Authoring Browser is available in the desktop build. Browser-hosted VS Code keeps its portable code navigation in the side bar.')),
    vscode.commands.registerCommand('ikemen.codeStructure.openWorkspace', openPortableStructure),
    vscode.commands.registerCommand('zss.audit.currentFile', auditCurrentFile),
    vscode.commands.registerCommand('zss.openControllers', () => vscode.commands.executeCommand('zssStateControllers.focus')),
    vscode.commands.registerCommand('zssControllers.insert', (controller) => insertController(controllerCatalog, controller)),
    vscode.commands.registerCommand('zssControllers.search', async () => { const value = await vscode.window.showInputBox({ title: 'Filter IKEMEN 1.0 controllers', value: controllers.filter }); if (value !== undefined) controllers.setFilter(value); }),
    vscode.commands.registerCommand('zssControllers.clearFilter', () => controllers.setFilter('')),
    vscode.commands.registerCommand('zssControllers.openDocs', async (controller) => {
      const chosen = controller && controller.name ? controller : await chooseController(controllerCatalog, 'Open bundled controller reference');
      if (!chosen) return;
      const selected = controllerCatalog.find(entry=>entry.name.toLowerCase()===String(chosen.name||'').toLowerCase());
      if (!selected) return vscode.window.showWarningMessage('This controller is unavailable in the browser’s conservative IKEMEN 1.0 baseline.');
      const content = [`# ${selected.name}`, '', selected.description || 'IKEMEN 1.0 state controller.', '', '## Options', '', ...(selected.params || []).map((item) => `- ${item.name} — ${item.required ? 'required' : 'optional'} — ${item.placeholder || 'value'}`)].join('\n');
      const document = await vscode.workspace.openTextDocument({ language: 'markdown', content }); await vscode.window.showTextDocument(document, { preview: false });
    }),
    vscode.window.registerTreeDataProvider('ikemen.tools', new WebToolsProvider()),
    vscode.window.registerTreeDataProvider('ikemen.characterWorkbenches', new PendingProvider('Character workbench migration pending')),
    vscode.window.registerTreeDataProvider('zssNavigator', new PendingProvider('Portable code navigator migration pending')),
    vscode.window.registerTreeDataProvider('zssRegistry', new PendingProvider('Portable project registry migration pending')),
    vscode.window.registerTreeDataProvider('zssStateControllers', controllers)
  );
  const baseCatalogs = { controllers: controllerCatalog, triggers: triggerCatalog, lua: luaCatalog };
  try {
    const read = async name => JSON.parse(decode(await vscode.workspace.fs.readFile(vscode.Uri.joinPath(context.extensionUri, 'data', name))));
    shared.data['../data/engine-names.json'] = await read('engine-names.json');
    Object.assign(baseCatalogs, { names: shared('./engine_names'), raw: { controllers: await read('sctrl.json'), triggers: (await read('triggers.json')).map(entry => triggerCatalog.find(item => item.name === entry.name) || entry) },
      byName: new Map([...controllerCatalog, ...triggerCatalog].map(entry => [entry.name, entry])) });
  } catch (_) { /* The bundled 1.0 catalogs still work without the list of names. */ }
  context.subscriptions.push(vscode.languages.registerCompletionItemProvider([{ language: 'zss' }, { language: 'ikemen-cns' }, { language: 'lua' }, { language: 'ikemen-def' }], {
    async provideCompletionItems(document, position, token, invocation) {
      const snapshot = await snapshotFor(document.uri), typedCharacter = invocation?.triggerCharacter; if (token?.isCancellationRequested) return [];
      const { controllers: controllerCatalog, triggers: triggerCatalog, lua: luaCatalog } = catalogsFor(snapshot, baseCatalogs);
      if (document.languageId !== 'lua') {
        const rows = typedCharacter === ' ' ? null : await targetCompletions(document, position, snapshot, typedCharacter);
        if (rows || document.languageId === 'ikemen-def') return rows || [];
        const parameters = typedCharacter === ' ' ? null : speechParameters(document, position, controllerCatalog) || controllerParameters(document, position, controllerCatalog, snapshot); if (parameters) return parameters;
      }
      const conditions = shared('./zss_condition_choices');
      const choices = document.languageId === 'zss' ? conditions.conditionChoices({ text: document.getText(), line: position.line, character: position.character, languageId: 'zss', triggers: triggerCatalog }) : [];
      if (choices.length) return conditions.completionItems(vscode, choices);
      if (typedCharacter === '<' || typedCharacter === '"' || typedCharacter === ' ') return [];
      const prefix = document.lineAt(position.line).text.slice(0, position.character);
      if (document.languageId === 'lua') {
        if (!/(?:^|[=,(]|\breturn\s+|\bthen\s+|\band\s+|\bor\s+|\bnot\s+|\.)\s*[A-Za-z0-9_.]*$/i.test(prefix)) return [];
        return luaCatalog.filter((entry) => entry.kind !== 'hook').map((entry, index) => { const item = new vscode.CompletionItem(entry.name, vscode.CompletionItemKind.Function); item.detail = `${entryLabel(entry, 'Lua')} · ${entry.category || 'triggers'}`; item.documentation = entry.description; item.insertText = new vscode.SnippetString(signatureSnippet(entry)); item.sortText = `2-${String(index).padStart(4, '0')}`; return item; });
      }
      if (document.languageId === 'ikemen-cns') {
        if (!/^\s*type\s*=\s*[A-Za-z0-9_]*$/i.test(prefix)) return [];
        return controllerCatalog.map((controller, index) => { const item = new vscode.CompletionItem(controller.name, vscode.CompletionItemKind.Class); item.detail = `${entryLabel(controller, 'state controller')} · portable`; item.documentation = controller.description; item.insertText = controller.name; item.sortText = `1-${String(index).padStart(4, '0')}`; return item; });
      }
      const expression = /(?:\b(?:if|else\s+if)\s+|[=:(,]|&&|\|\|)\s*[A-Za-z0-9_.]*$/i.test(prefix);
      if (expression) return triggerCatalog.map((entry, index) => { const item = new vscode.CompletionItem(entry.name, vscode.CompletionItemKind.Function); item.detail = `${entryLabel(entry, entry.kind || 'trigger')} · portable`; item.documentation = entry.description; item.insertText = new vscode.SnippetString(signatureSnippet(entry)); item.sortText = `2-${String(index).padStart(4, '0')}`; return item; });
      if (!/^\s*[A-Za-z0-9_]*$/.test(prefix)) return [];
      const learning = vscode.workspace.getConfiguration('ikemenZss', document.uri).get('experience.zss', 'learning') !== 'advanced';
      return controllerCatalog.map((controller, index) => { const item = new vscode.CompletionItem(controllerName(controller.name), vscode.CompletionItemKind.Class); item.detail = `${entryLabel(controller, 'state controller')} · portable`; item.documentation = controller.description; item.insertText = new vscode.SnippetString(controllerSnippet(controller, learning)); item.sortText = `1-${String(index).padStart(4, '0')}`; return item; });
    }
  }, ':', '=', '(', ',', '"', '<', '.', ' '));
  context.subscriptions.push(vscode.languages.registerHoverProvider([{ language: 'zss' }, { language: 'ikemen-cns' }, { language: 'lua' }, { language: 'ikemen-def' }], {
    async provideHover(document, position) {
      const snapshot = await snapshotFor(document.uri), { controllers: controllerCatalog, triggers: triggerCatalog, lua: luaCatalog } = catalogsFor(snapshot, baseCatalogs);
      if (document.languageId !== 'lua') { const found = await targetHover(document, position, snapshot); if (found || document.languageId === 'ikemen-def') return found; }
      const range = document.getWordRangeAtPosition(position, /[A-Za-z_][A-Za-z0-9_.]*/); if (!range) return undefined;
      const word = document.getText(range).toLowerCase();
      const catalog = document.languageId === 'lua' ? luaCatalog : [...controllerCatalog, ...triggerCatalog];
      const entry = catalog.find((item) => String(item.name || '').toLowerCase() === word || controllerName(item.name).toLowerCase() === word);
      return entry ? new vscode.Hover(catalogHover(entry, document.languageId === 'lua' ? 'Lua API' : 'native symbol', entry.checked || snapshot.target.channel === 'stable' ? '' : `This project targets ${targetName(snapshot)}. This entry was not checked for that build here.`), range) : undefined;
    }
  }));
  const registered = new Set(['ikemen.openTools', 'ikemen.showVersion', 'ikemen.windowsFileAssociations.configure', 'ikemen.openLauncherSettings', 'ikemen.openExtensionSettings', 'ikemen.extensionUpdates.check', 'ikemen.extensionUpdates.settings', 'ikemen.experience.configure', 'ikemen.showPlatformCapabilities', 'ikemen.showBundledToolchain', 'ikemen.luaSupport.status', 'ikemen.luaSupport.installDefinitions', 'ikemen.openMobileFeatureMatrix', 'ikemen.openStageScreenpackSpec', 'ikemen.animationStandards.open', 'ikemen.authoringBridge.openGuide', 'ikemen.help.open', 'ikemen.help.credits', 'ikemen.docs.openOffline', 'sff.showNamingStandard', 'sff.showArtistHandoffGuide', 'zss.goToLine', 'zss.toggleLineComment', 'ikemen.textToolbar.openPrimary', 'ikemen.codeStructure.openWorkspace', 'ikemen.authoringWorkspace.open', 'ikemen.authoringWorkspace.choosePresentation', 'ikemen.authoringBrowser.open', 'zss.audit.currentFile', 'zss.openControllers', 'zssControllers.insert', 'zssControllers.search', 'zssControllers.clearFilter', 'zssControllers.openDocs']);
  for (const command of FALLBACK_COMMANDS) if (!registered.has(command)) context.subscriptions.push(vscode.commands.registerCommand(command, () => unavailable(command)));
  registerPlaceholderEditor(context, 'ikemen.sffWorkspace', 'SFF');
  registerPlaceholderEditor(context, 'ikemen.sndWorkspace', 'SND');
}

function deactivate() {}
module.exports = { snapshotFor, targetName, parseControllers,renumberChanges,planTriggerFillDown,registerPortableTriggerFixes,baselineEntry, baselineCatalog, insertController, activate, deactivate, controllerName, controllerSnippet, signatureSnippet, portableStructure, portableAudit };
