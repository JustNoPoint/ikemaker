'use strict';

// Coding knowledge that arrived after this IKEMaker version was built. IKEMEN's Go source and the documentation are read
// as plain text; nothing downloaded is run. A name found online is offered in the editors only for an exact engine build
// whose own source has it. Until then it is listed in the Update Center as found but not confirmed.
const EVIDENCE_KEY = 'ikemenZss.codingEvidence.v1';
const STATUS_KEY = 'ikemenZss.codingStatus.v1';
const UPDATED = 'coding-knowledge-updated';
const RAW = 'https://raw.githubusercontent.com/ikemen-engine/Ikemen-GO/';
const LUA_SOURCE = { id: 'luaSource', label: 'IKEMEN source: Lua functions', url: RAW + 'develop/src/script.go' };
const LUA_WIKI = { id: 'luaWiki', label: 'IKEMEN wiki: Lua functions', url: 'https://raw.githubusercontent.com/wiki/ikemen-engine/Ikemen-GO/Lua.md' };
const LABELS = {
  sctrl: 'IKEMEN 1.0 documentation: state controllers', triggers: 'IKEMEN 1.0 documentation: triggers',
  redirections: 'IKEMEN 1.0 documentation: redirections', controllerWiki: 'IKEMEN wiki: new state controllers',
  triggerWiki: 'IKEMEN wiki: new triggers', compiler: 'IKEMEN source: controllers and triggers', luaSource: LUA_SOURCE.label, luaWiki: LUA_WIKI.label
};
const KEPT_BUILDS = 6;
// What the online sources already had when this IKEMaker version was made. Those names are not news: they keep the ordinary
// rules, and only later ones are held back until a build is known to have them. Made by R86-Opus-updates/work/baseline.cjs.
const BASELINE = require('../data/coding-baseline.json');
const KNOWN_LUA = new Set(BASELINE.lua), KNOWN_NAMES = new Set(BASELINE.names);
// The ZSS statements this IKEMaker version reads. A word beyond these is new grammar, which no data update can bring.
const KNOWN_SYNTAX = new Set('for if ignorehitpause persistent switch while case default call break continue let else'.split(' '));
const key = value => String(value || '').trim().toLowerCase();
const builds = new Map();
// For a build that is not listed in data/engine-names.json, its own source decides once it has been read.
require('./engine_names').observe((controller, name, target) => builds.get(exactCommit(target))?.controllers.get(controller)?.has(name));

function exactCommit(target) {
  const commit = key(target?.commit);
  return /^[0-9a-f]{40}$/.test(commit) && target.channel !== 'custom' ? commit : '';
}

function triggerNames(compiler) {
  const block = /var\s+triggerMap\s*=\s*map\[string\]int\s*\{([\s\S]*?)\n\}/.exec(String(compiler))?.[1] || '';
  return [...block.matchAll(/^\s*"([^"]+)"\s*:/gm)].map(match => key(match[1]));
}

// The words that start a ZSS statement, from the function that reads one. Empty when that function is not recognised.
function syntaxWords(compiler) {
  const body = /^func \(c \*\w+\) stateBlock\(([\s\S]*?)^\}/m.exec(String(compiler))?.[1] || '';
  const words = [...body.matchAll(/^\s*case ((?:"[^"\n]*"(?:,\s*)?)+):/gm)].flatMap(match => [...match[1].matchAll(/"([a-z]\w*)"/gi)].map(word => key(word[1])));
  return words.includes('if') && words.includes('while') ? [...new Set(words)] : [];
}

// The names one build accepts: controllers with the parameter names their own functions read, triggers, ZSS statements and Lua functions.
function readBuild(compiler, functions, script) {
  const block = /c\.scmap\s*=\s*map\[string\]scFunc\s*\{([\s\S]*?)\n\s*\}/.exec(String(compiler))?.[1] || '';
  const listed = [...block.matchAll(/"([A-Za-z]\w*)"\s*:\s*c\.(\w+)/g)], triggers = triggerNames(compiler);
  if (listed.length < 100 || triggers.length < 100) throw new Error('The controller and trigger lists were not recognised in this source.');
  const lua = luaNames(script);
  if (lua.length < 100) throw new Error('The Lua functions were not recognised in this source.');
  const bodies = new Map(), parts = String(functions).split(/^func \(c \*\w+\) (\w+)\(/m);
  for (let at = 1; at < parts.length; at += 2) bodies.set(parts[at], parts[at + 1]);
  if (!listed.some(match => bodies.has(match[2]))) throw new Error('The controller functions were not recognised in this source.');
  const fields = (name, seen = new Set()) => {
    if (seen.has(name) || seen.size > 12 || !bodies.has(name)) return [];
    seen.add(name);
    const body = bodies.get(name);
    return [...[...body.matchAll(/"([A-Za-z][\w.]*)"/g)].map(match => key(match[1])),
      ...[...body.matchAll(/\bc\.(\w+Sub)\(/g)].flatMap(match => fields(match[1], seen))];
  };
  return { controllers: Object.fromEntries(listed.map(match => [key(match[1]), [...new Set(fields(match[2]))]])), triggers, syntax: syntaxWords(compiler), lua };
}

function parseBuilds(saved) {
  const builds = new Map();
  for (const [commit, value] of Object.entries(saved && typeof saved === 'object' ? saved : {})) {
    if (!/^[0-9a-f]{40}$/.test(commit) || !value?.controllers || ![value.triggers, value.syntax, value.lua].every(Array.isArray)) continue;
    builds.set(commit, { controllers: new Map(Object.entries(value.controllers).map(([name, fields]) => [name, new Set(fields)])), triggers: new Set(value.triggers), syntax: new Set(value.syntax), lua: new Set(value.lua) });
  }
  return builds;
}
function loadBuilds(saved) { builds.clear(); for (const [commit, build] of parseBuilds(saved)) builds.set(commit, build); }
function mergeBuilds(saved, fresh) {
  const all = { ...saved, ...fresh };
  return Object.fromEntries(Object.entries(all).sort((a, b) => String(b[1].readAt).localeCompare(String(a[1].readAt))).slice(0, KEPT_BUILDS));
}
// The same three answers for a record of the support log, for one build that has been read.
function buildHas(build, { kind, name, parent, compilerName }) {
  const names = [key(name), key(compilerName)].filter(Boolean), found = set => names.some(item => set.has(item)) ? 'yes' : 'no';
  if (kind === 'controller') return found(build.controllers);
  if (kind === 'trigger') return found(build.triggers);
  if (kind === 'parameter') return build.controllers.get(key(parent))?.has(key(name)) ? 'yes' : 'unknown';
  if (kind === 'lua') return build.lua.has(name) ? 'yes' : 'no';
  return kind === 'syntax' && build.syntax.size ? found(build.syntax) : 'unknown';
}
// Kinds that a coding update can add to the suggestions, once there is documentation for them.
const suggestible = ({ kind, documented }) => ['controller', 'parameter'].includes(kind) || kind === 'trigger' && documented !== false;
function hasBuild(target) { return builds.has(exactCommit(target)); }

// 'yes', 'no', or 'unknown' when that build's source has not been read or cannot settle it.
function support(entry, target) {
  const build = builds.get(exactCommit(target));
  if (!build) return 'unknown';
  if (entry.discoveredIn) return build.controllers.get(key(entry.discoveredIn))?.has(key(entry.name)) ? 'yes' : 'unknown';
  const names = Array.isArray(entry.params) ? build.controllers : build.triggers;
  return names.has(key(entry.compilerName)) || names.has(key(entry.name)) ? 'yes' : 'no';
}
// undefined: not a later discovery, so the ordinary rules decide.
function available(entry, snapshot = {}) {
  return entry?.upstreamDiscovered === true ? support(entry, snapshot.target) === 'yes' : undefined;
}
// Nothing is known about this name for this build, so an editor must not call it an error either.
function undecided(entry, snapshot = {}) {
  return entry?.upstreamDiscovered === true && support(entry, snapshot.target) === 'unknown' &&
    !(entry.availability === 'nightly' && snapshot.target?.channel === 'stable');
}
function describe(entry, snapshot = {}) {
  if (entry?.upstreamDiscovered !== true || entry.discoveredIn) return entry;
  const text = String(entry.description || '').trim();
  return { ...entry, description: `${text || 'No description has been published yet.'}${/[.!?]$/.test(text) || !text ? '' : '.'} Added by a coding update: IKEMEN’s source for this build (${exactCommit(snapshot.target).slice(0, 7)}) has it, but IKEMaker has not tested it.` };
}

// Marks what the bundled catalog does not have. Rows of unknown origin are kept as they are.
function markDiscovered(rows, bundled) {
  const known = new Map(bundled.map(entry => [key(entry.name), new Set((entry.params || []).map(item => key(item.name || item)))]));
  return rows.map(row => {
    const fields = known.get(key(row.name)), old = name => KNOWN_NAMES.has(name.toLowerCase());
    if (!fields) return row.upstreamDiscovered && old(`${Array.isArray(row.params) ? 'controller' : 'trigger'}:${row.name}`) ? { ...row, upstreamDiscovered: false } : row;
    const { upstreamDiscovered, ...entry } = row;
    if (Array.isArray(entry.params)) entry.params = entry.params.map(item => fields.has(key(item.name || item)) || old(`parameter:${row.name}:${item.name || item}`) ? item
      : { ...(typeof item === 'string' ? { name: item } : item), upstreamDiscovered: true, discoveredIn: row.compilerName || row.name });
    return entry;
  });
}

// A page can load and still hold nothing usable. That counts as a failed source, so the last good data stays.
function checkedSources(sources, read) {
  return Object.fromEntries(Object.entries(sources).filter(([id]) => LABELS[id]).map(([id, source]) => {
    if (!source || source.error || typeof source.text !== 'string') return [id, { error: source?.error || 'No response.' }];
    let count = 0;
    try { count = id === 'luaSource' ? luaNames(source.text).length : id === 'luaWiki' ? luaReferences(source.text).size : id === 'compiler' ? triggerNames(source.text).length && read(id, source.text) : read(id, source.text); } catch { count = 0; }
    return [id, count ? source : { error: 'The page loaded, but no entries were recognised in it.' }];
  }));
}

function luaNames(text) { return [...new Set([...String(text).matchAll(/luaRegister\(l, "([A-Za-z_]\w*)"/g)].map(match => match[1]))]; }

// The published call of each documented Lua function: its heading, then the first code block.
function luaReferences(text) {
  const found = new Map(), parts = String(text).split(/^### `([A-Za-z_]\w*)`[ \t]*\r?$/m);
  for (let at = 1; at < parts.length; at += 2) {
    const block = /^\s*```lua\s*\n([\s\S]*?)```\s*([^\n]*)/.exec(parts[at + 1]);
    if (block) found.set(parts[at], { text: block[1].trim(), about: /^[A-Za-z]/.test(block[2]) ? block[2].trim() : '' });
  }
  return found;
}

// What a data update cannot bring: help, syntax and checks that are part of IKEMaker itself.
function softwareNeeds({ luaText, compilerText, catalog, luaApi = require('../data/lua-api.json') }) {
  const needs = [], triggerSet = new Set(catalog.triggers.map(entry => key(entry.name)));
  if (compilerText) {
    const names = triggerNames(compilerText).filter(name => !triggerSet.has(name));
    if (names.length) needs.push({ kind: 'triggers', names });
    const words = syntaxWords(compilerText).filter(word => !KNOWN_SYNTAX.has(word));
    if (words.length) needs.push({ kind: 'syntax', names: words });
  }
  if (luaText) {
    const lua = new Set(luaApi.map(entry => key(entry.name)));
    const names = luaNames(luaText).filter(name => !lua.has(key(name)) && !triggerSet.has(key(name)) && !KNOWN_LUA.has(name));
    if (names.length) needs.push({ kind: 'lua', names });
  }
  return needs;
}

// Everything one check found that is newer than this IKEMaker version, as entries for the support log.
function supportEntries({ controllers, triggers, needs, sources, features = [], references }) {
  const compiler = sources.compiler?.text, develop = compiler ? { controllers: new Set(require('./upstream_catalog_discovery').compilerControllers(compiler).map(item => key(item.compilerName))), triggers: new Set(triggerNames(compiler)) } : null;
  const known = (set, entry) => set ? set.has(key(entry.compilerName)) || set.has(key(entry.name)) : undefined;
  const entries = [];
  for (const entry of controllers) {
    const compilerName = key(entry.compilerName) === key(entry.name) ? undefined : entry.compilerName;
    if (entry.upstreamDiscovered) {
      const found = references.get('controller:' + key(entry.name)), params = (entry.params || []).map(item => `${item.name} = ${item.placeholder || 'value'}`);
      entries.push({ kind: 'controller', name: entry.name, compilerName, weak: !found, about: entry.description, url: entry.url, develop: known(develop?.controllers, entry),
        reference: found?.example ? { title: 'Example', text: found.example, from: found.from } : params.length ? { title: 'Syntax', text: [`type = ${entry.name}`, ...params].join('\n'), from: found?.from || 'IKEMEN documentation' } : null });
    } else for (const item of entry.params || []) if (item.upstreamDiscovered) entries.push({ kind: 'parameter', name: item.name, parent: entry.name, weak: !references.has('controller:' + key(entry.name)), url: entry.url,
      reference: { title: 'Syntax', text: `${item.name} = ${item.placeholder || 'value'}`, from: references.get('controller:' + key(entry.name))?.from || 'IKEMEN documentation' } });
  }
  for (const entry of triggers) if (entry.upstreamDiscovered) {
    const found = references.get('trigger:' + key(entry.name));
    entries.push({ kind: 'trigger', name: entry.name, weak: !found, about: entry.description, url: entry.url, documented: true, develop: known(develop?.triggers, entry),
      reference: found?.example ? { title: 'Example', text: found.example, from: found.from } : entry.signature ? { title: 'Syntax', text: entry.signature, from: found?.from || 'IKEMEN documentation' } : null });
  }
  const lua = sources.luaWiki?.text ? luaReferences(sources.luaWiki.text) : new Map();
  for (const need of needs) for (const name of need.names) {
    if (need.kind === 'triggers') entries.push({ kind: 'trigger', name, documented: false, develop: true, url: 'https://github.com/ikemen-engine/Ikemen-GO/blob/develop/src/compiler.go' });
    if (need.kind === 'syntax') entries.push({ kind: 'syntax', name, develop: true, url: 'https://github.com/ikemen-engine/Ikemen-GO/blob/develop/src/compiler.go' });
    if (need.kind === 'lua') entries.push({ kind: 'lua', name, develop: true, about: lua.get(name)?.about, url: lua.has(name) ? `https://github.com/ikemen-engine/Ikemen-GO/wiki/Lua#${name.toLowerCase()}` : 'https://github.com/ikemen-engine/Ikemen-GO/blob/develop/src/script.go',
      reference: lua.has(name) ? { title: 'Syntax', text: lua.get(name).text, from: LUA_WIKI.label } : null });
  }
  // A configured catalog can announce a feature, but its claims stay unverified here.
  for (const item of features) entries.push({ kind: 'feature', name: item.name || item.id, about: item.migration || item.evidence?.[0]?.note, url: item.evidence?.find(proof => proof.url)?.url });
  return entries.filter(entry => !KNOWN_NAMES.has(`${entry.kind}:${key(entry.name)}`));
}

function changedEntries(refreshed, live, currentControllers = []) {
  const before = new Map(currentControllers.map(entry => [key(entry.name), new Set((entry.params || []).map(item => key(item.name || item)))]));
  const parameters = refreshed.controllers.catalog.flatMap(entry => {
    const fields = before.get(key(entry.name));
    if (!fields || !refreshed.controllers.changed.includes(entry.name)) return [];
    const names = (entry.params || []).map(item => item.name || item).filter(name => !fields.has(key(name)));
    return names.length ? [`${entry.name}: ${names.join(', ')}`] : [];
  });
  return {
    controllers: refreshed.controllers.added.filter(name => !live.controllerByName.has(key(name))),
    triggers: refreshed.triggers.added.filter(name => !live.triggerByName.has(key(name))),
    parameters,
    updated: [...refreshed.controllers.changed.filter(name => !parameters.some(line => line.startsWith(name + ': '))), ...refreshed.triggers.changed]
  };
}
const changeCount = changes => changes ? changes.controllers.length + changes.triggers.length + changes.parameters.length + changes.updated.length : 0;

// Each source keeps its own last good date, so an old one shows as old after a newer partial check.
function noteSources(previous = {}, sources, at) {
  const result = { ...previous };
  for (const [id, source] of Object.entries(sources)) result[id] = source.error
    ? { ...result[id], error: source.error, lastAttempt: at }
    : { lastGood: at, lastAttempt: at };
  return result;
}

module.exports = { KNOWN_SYNTAX, LUA_WIKI, parseBuilds, buildHas, suggestible, luaReferences, syntaxWords, supportEntries, UPDATED, EVIDENCE_KEY, STATUS_KEY, RAW, LABELS, LUA_SOURCE, exactCommit, readBuild, loadBuilds, mergeBuilds, hasBuild, support, available, undecided, describe,
  markDiscovered, checkedSources, luaNames, softwareNeeds, changedEntries, changeCount, noteSources };
