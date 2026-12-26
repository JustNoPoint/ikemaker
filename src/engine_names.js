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
function checkedBuild(evidence, target) {
  const bit = bitOf(target);
  return bit ? evidence.builds[Math.log2(bit)] : undefined;
}
module.exports = { STATE_TIME, checkedBuild, addIssues, extra, complete, available, portable, evidence, covers, issues, observe: check => { observed = check; } };
