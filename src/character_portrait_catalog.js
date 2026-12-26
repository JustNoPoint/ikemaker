'use strict';

// Read-only catalog of the portrait overrides a character DEF can declare. Nothing here writes, resolves files or
// predicts what the engine draws beyond what the staged source shows. Line numbers in `sources` are the engine's own,
// for official Ikemen GO f39d863 (excerpts in evidence-N3a). 5b9adce has the same section reader, readSelectPortrait and
// iniutils; what its other code does with the values is not verified.

const crypto = require('node:crypto');
const { parseDef } = require('./def_model');

// The first pin is the one whose consumers were also checked.
const VERIFIED_NIGHTLIES = Object.freeze(['f39d863d725229e803cf52daa84a8250d4ac3700', '5b9adce5436392b9625d1c139f2473ed761fa928']);
const STABLE_1_0_0 = '81c6da71d689625e20db79586815b695da00dd6d';
const FIELDS = Object.freeze(['anim', 'spr', 'offset', 'scale']);
const READER = 'system.go:5719-5747';

const FAMILIES = Object.freeze({
  select: { sections: '[Select Screen] or its alias [Select Portraits]' },
  vs: { sections: '[VS Screen]' },
  victory: { sections: '[Victory Screen]' },
  hiscore: { sections: '[Hiscore Info]' },
  lifebar: { sections: '[Lifebar]' }
});

const LAYER = 'No character parameter: layer and draw window come from the screenpack or fight screen element.';
const SELECT_PALETTE = 'No character parameter: recolored only when the motif element sets applypal, with the chosen palette or else the character\'s portrait palette (first usable pal.defaults entry, else the first palette).';
const SELECT_FALLBACK = 'Tried in order: character animation, character sprite, motif animations, motif sprites. A declared offset or scale replaces the motif element\'s.';

function role(name, family, keyPrefix, extra) {
  return Object.freeze({ role: name, family, keyPrefix, readsAnim: true, offsetScaleFallback: null, layer: LAYER, palette: SELECT_PALETTE,
    precedence: SELECT_FALLBACK, ...extra, sources: Object.freeze([READER, 'system.go:5875-5913', ...(extra?.sources || [])]) });
}
const phase = (name, base, extra = {}) => role(name, 'select', name, { offsetScaleFallback: base,
  precedence: SELECT_FALLBACK + ' A missing offset or scale falls back to the character\'s ' + base + ' before the motif.', sources: ['start.lua:692-699', 'start.lua:751-755'], ...extra });

const PORTRAIT_ROLES = Object.freeze([
  role('face', 'select', 'face', { sources: ['start.lua:744-771', 'main.lua:680-693'] }),
  role('face2', 'select', 'face2', { sources: ['start.lua:744-771', 'main.lua:680-693'] }),
  role('portrait', 'select', 'portrait', { precedence: 'Grid cell portrait: a declared offset or scale replaces the motif\'s; scale is also multiplied by portraitscale × motif width ÷ character width.',
    palette: 'No character parameter. The motif\'s applypal (motif.go:183) governs the grid; the code that applies it is not in the staged source.', sources: ['start.lua:2504-2524'] }),
  phase('face.done', 'face', { sources: ['start.lua:692-699', 'start.lua:751-755', 'start.lua:3712-3724'] }),
  phase('face2.done', 'face2', { sources: ['start.lua:692-699', 'start.lua:751-755', 'start.lua:3613-3641'] }),
  phase('palmenu.preview', 'face', { sources: ['start.lua:692-699', 'start.lua:751-755', 'start.lua:3954-3961'] }),
  phase('palmenu.preview2', 'face2', { sources: ['start.lua:692-699', 'start.lua:751-755', 'start.lua:3967-3972'] }),
  role('vs.face', 'vs', 'face', { sources: ['start.lua:722-741', 'main.lua:680-693'] }),
  role('vs.face2', 'vs', 'face2', { sources: ['start.lua:722-741', 'main.lua:680-693'] }),
  ...['face', 'face2'].map(key => role('victory.' + key, 'victory', key, {
    precedence: 'Character animation, then character sprite, then the motif\'s animations and sprites. A declared offset or scale replaces the motif\'s; scale is multiplied by portraitscale × motif width ÷ character width.',
    palette: 'No character parameter: the motif element\'s applypal with the player\'s palette number.',
    sources: ['motif.go:6162-6163', 'motif.go:6255-6262', 'motif.go:6656-6684', 'motif.go:6714-6724'] })),
  role('hiscore.face', 'hiscore', 'face', {
    precedence: 'Character animation, then character sprite, then the motif\'s; with none found the screenpack\'s unknown portrait is used. A declared offset or scale replaces the motif\'s.',
    palette: 'No character parameter: the motif element\'s applypal with the ranked palette number, else palette 1.',
    sources: ['motif.go:5862-5930'] }),
  role('lifebar.face', 'lifebar', 'face', {
    precedence: 'In order: the declared animation when the character\'s AIR has it with frames, else the character face.spr when the SFF has it, else the fight screen face.anim, else the fight screen face.spr. The character\'s live sprite remaps then apply. A declared offset or scale replaces the fight screen\'s.',
    palette: 'No character parameter: the fight screen\'s face.palshare (default on) applies the current palette remap.',
    sources: ['fightscreen.go:1939-1950', 'fightscreen.go:1967-1999', 'fightscreen.go:2105-2122'] }),
  role('lifebar.teammate.face', 'lifebar', 'teammate.face', { readsAnim: false,
    precedence: 'Character sprite, else the fight screen\'s teammate.face.spr. A declared offset or scale replaces the fight screen\'s. Animations are not read.',
    palette: 'No character parameter: with teammate.face.palshare (default on), the selected palette applies only when the sprite shares the base palette.',
    sources: ['system.go:6918-6938', 'system.go:6939-6972'] })
]);

const familyOf = { select: 'select', vs: 'vs', victory: 'victory', hiscore: 'hiscore' };

// common.go SectionName: a header ends with ']', and the name runs to the first space, lowercased.
function sectionName(line) {
  const text = line.trim().split(';')[0].trim();
  if (text[0] !== '[' || !text.endsWith(']')) return null;
  const inner = text.slice(1, text.indexOf(']')), space = inner.indexOf(' ');
  return space < 0 ? { name: inner.toLowerCase(), sub: '' } : { name: inner.slice(0, space + 1).toLowerCase(), sub: inner.slice(space + 1) };
}

// The family a header feeds and its language prefix. With a configured language only that exact prefix is localized;
// without one, any prefix in front of a known section is a candidate.
function sectionFamily(line, wanted) {
  const header = sectionName(line);
  if (!header) return null;
  const prefix = wanted ? (header.name.startsWith(wanted + '.') ? wanted + '.' : '') : (/^[^. ]+\./.exec(header.name)?.[0] || '');
  const base = header.name.slice(prefix.length), language = prefix.slice(0, -1);
  if (base === 'info') return { family: 'info', language };
  if (base === 'lifebar') return { family: 'lifebar', language };
  const family = base.endsWith(' ') && familyOf[base.slice(0, -1)];
  if (!family) return null;
  const sub = header.sub.trim().toLowerCase();
  return sub === (family === 'hiscore' ? 'info' : 'screen') || (family === 'select' && sub === 'portraits') ? { family, language } : null;
}

// common.go IniSection.Parse: a line starting '[' ends the section, ';' always cuts, the name ends at the first '=',
// space or tab, and the text after the first '=' is the value. The first line of a name is the one that counts.
function engineEntries(document, section) {
  const entries = new Map();
  for (let index = section.line + 1; index < document.lines.length; index += 1) {
    const whole = document.lines[index].trim();
    if (whole[0] === '[') break;
    const text = whole.split(';')[0].trim(), end = text.search(/[= \t]/);
    if (end <= 0) continue;
    const name = text.slice(0, end).toLowerCase(), equals = text.indexOf('=');
    const item = { key: text.slice(0, end), raw: equals < 0 ? '' : text.slice(equals + 1).trim(), line: index + 1, noEquals: equals < 0 };
    if (entries.has(name)) entries.get(name).push(item);
    else entries.set(name, [item]);
  }
  return entries;
}

// The sections of one family that the engine would look at: the first of each language.
function pickSections(claiming, family, wanted) {
  const own = claiming.filter(item => item.match.family === family);
  const where = item => ({ name: item.section.name, line: item.section.line + 1, language: item.match.language });
  const firsts = [], ignored = [];
  for (const item of own) {
    if (firsts.some(other => other.match.language === item.match.language)) ignored.push({ ...where(item), reason: 'An earlier section already fills this slot.' });
    else firsts.push(item);
  }
  let chosen = firsts, status = firsts.length ? 'read' : 'absent';
  const localized = firsts.filter(item => item.match.language);
  if (localized.length && !wanted) status = 'language-dependent';
  else if (firsts.length) {
    const picked = localized[0] || firsts[0];
    chosen = [picked];
    for (const item of firsts) if (item !== picked) ignored.push({ ...where(item), reason: 'Replaced by the localized section.' });
  }
  return { chosen, status, section: status === 'read' ? where(chosen[0]) : null, ignored };
}

const INTEGER = /^[+-]?\d+$/;
const DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const NOT_FINITE = /^[+-]?(inf(inity)?|nan)$/i;
const HEX = /^[+-]?0x/i;
// Ikemen's Atof, behind ReadF32, misplaces the exponent sign of a signed number.
const MISREAD = /^[+-].*e-/i;
const INT64 = 2n ** 63n;

// iniutils.go setFieldValue for one float: a parse or range error drops the whole field.
function float(part) {
  if (NOT_FINITE.test(part)) return { status: 'non-finite' };
  if (HEX.test(part)) return { status: 'unknown' };
  if (!DECIMAL.test(part) || !Number.isFinite(Number(part))) return { status: 'ignored' };
  return Number.isFinite(Math.fround(Number(part))) ? { status: 'valid', value: Number(part) } : { status: 'non-finite' };
}

// One written value against what readSelectPortrait keeps.
function typed(field, raw) {
  const out = (status, value = null, reason = '', warnings = []) => ({ status, value, reason, warnings });
  if (!raw.trim()) return out('empty', null, 'An empty value is treated as absent.');
  const parts = raw.split(',').map(part => part.trim());
  if (field === 'anim' || field === 'spr') {
    // A blank list element stays 0.
    if (!parts.every(part => !part || INTEGER.test(part) && BigInt(part) >= -INT64 && BigInt(part) < INT64))
      return out('ignored', null, 'The engine cannot parse this as whole numbers, so it drops the value.');
    const numbers = parts.map(Number);
    if (numbers.some(number => number > 0x7fffffff || number < -0x80000000))
      return out('overflow', null, 'A number does not fit 32 bits; the engine would truncate it.');
    if (field === 'anim') return numbers.length === 1 && numbers[0] >= 0 ? out('valid', numbers[0]) : out('ignored', null, 'anim must be one number, 0 or higher.');
    const [group, number] = numbers;
    return numbers.length === 2 && group >= 0 && group < 0xffff && number >= 0 && number <= 0xffff
      ? out('valid', numbers) : out('ignored', null, 'spr must be group 0-65534 and number 0-65535.');
  }
  // Two-element array: when short or with a blank, start from the default (scale 1,1; offset 0,0), then apply what is written.
  const value = field === 'scale' ? [1, 1] : [0, 0];
  for (let index = 0; index < 2; index += 1) {
    if (!parts[index]) continue;
    const element = float(parts[index]);
    if (element.status === 'ignored') return out('ignored', null, 'The engine cannot parse this number, so it drops the value.');
    if (element.status !== 'valid') return out(element.status, null, element.status === 'non-finite'
      ? 'Not a finite 32-bit number; do not write it back.' : 'Hexadecimal numbers are not interpreted here.');
    value[index] = element.value;
  }
  return out('valid', value, '', parts.length > 2 ? ['extra-values'] : []);
}

const UNSAFE = ['non-finite', 'overflow', 'unknown', 'unverified', 'not-read', 'language-dependent'];
// Whether a later reviewed edit may rewrite the line without losing or misreading something.
const editSafe = (status, warnings) => !UNSAFE.includes(status) && !warnings.length;

function readField(entries, item, field, support) {
  const key = item.keyPrefix + '.' + field, found = entries.get(key);
  if (!found) return { key, raw: null, line: null, value: null, reason: '', status: 'absent', warnings: [], editSafe: support === 'nightly' && (field !== 'anim' || item.readsAnim) };
  const first = found[0];
  const result = (status, value = null, reason = '', extra = []) => {
    const warnings = [...(found.length > 1 ? ['repeated-key'] : []), ...(first.noEquals ? ['no-equals'] : []), ...extra];
    return { key, raw: first.raw, line: first.line, value, reason, status, warnings, editSafe: editSafe(status, warnings),
      ...(found.length > 1 ? { candidates: found.map(({ raw, line }) => ({ raw, line })) } : {}) };
  };
  if (support === 'stable-legacy') return result('not-read', null, 'Stable 1.0.0 has no portrait overrides.');
  if (field === 'anim' && !item.readsAnim) return result('not-read', null, 'The engine does not read an animation for this role.');
  if (support !== 'nightly') return result('unverified', null, 'Portrait overrides are not verified for this engine target.');
  const parsed = typed(field, first.raw);
  return result(parsed.status, parsed.value, parsed.reason, parsed.warnings);
}

function engineSupport(target) {
  const channel = String(target?.channel || '').toLowerCase(), commit = String(target?.commit || '').toLowerCase();
  if (channel === 'stable' && commit === STABLE_1_0_0) return { support: 'stable-legacy', pin: STABLE_1_0_0 };
  const pin = (channel === 'nightly' && /^[0-9a-f]{7,40}$/.test(commit) && VERIFIED_NIGHTLIES.find(full => full.startsWith(commit))) || require('./def_source_pin').extraDefSourcePin(target);
  return pin ? { support: 'nightly', pin } : { support: 'unverified', pin: null };
}

// The legacy resolution factor: the first portraitscale of the [Info] section the engine reads, 1 when absent.
function portraitScaleOf(document, picked, support) {
  const base = { value: null, raw: null, line: null, warnings: [], editSafe: false };
  const sections = picked.chosen.map(item => engineEntries(document, item.section).get('portraitscale'));
  if (picked.status === 'language-dependent') return sections.some(Boolean) ? { ...base, status: 'language-dependent' } : { ...base, value: 1, status: 'default', editSafe: true };
  const found = sections[0];
  if (!found) return { ...base, value: 1, status: 'default', editSafe: true };
  const warnings = found.length > 1 ? ['repeated-key'] : [], result = { ...base, raw: found[0].raw, line: found[0].line, warnings };
  if (support === 'unverified') return { ...result, status: 'unverified' };
  const parsed = float(found[0].raw);
  if (parsed.status !== 'valid') return { ...result, status: parsed.status === 'non-finite' ? 'non-finite' : 'unknown' };
  if (MISREAD.test(found[0].raw)) return { ...result, status: 'misread', warnings: [...warnings, 'signed-negative-exponent'] };
  return { ...result, value: parsed.value, status: 'declared', editSafe: !warnings.length };
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

// engineTarget is the DEF's project target (see selectable_palette.engineTargetFor); language is the engine's configured
// language, or '' when unknown.
function buildPortraitCatalog(text, { filename = '', engineTarget = null, language = '' } = {}) {
  const source = String(text || ''), document = parseDef(source, filename), { support, pin } = engineSupport(engineTarget);
  // Compared as configured: the engine lowercases the header but not its language setting.
  const wanted = String(language || '');
  const claiming = document.sections.map(section => ({ section, match: section.name && sectionFamily(document.lines[section.line], wanted) })).filter(item => item.match);
  const info = pickSections(claiming, 'info', wanted);
  const catalog = { filename, sourceHash: crypto.createHash('sha256').update(source).digest('hex'), support, consumersVerified: pin === VERIFIED_NIGHTLIES[0],
    engine: { channel: String(engineTarget?.channel || ''), commit: String(engineTarget?.commit || '') }, language: wanted,
    portraitScale: portraitScaleOf(document, info, support), info: { status: info.status, section: info.section, ignoredSections: info.ignored },
    families: [], roles: [], unrecognized: [], resources: [] };
  const roles = [];

  for (const family of Object.keys(FAMILIES)) {
    const { chosen, status, section, ignored } = pickSections(claiming, family, wanted);
    // A section is only said to be read where the engine target is known to read it.
    const shown = status !== 'read' || support === 'nightly' ? status : support === 'stable-legacy' ? 'not-read' : 'unverified';
    catalog.families.push({ family, sections: FAMILIES[family].sections, status: shown, section, ignoredSections: ignored });

    const table = PORTRAIT_ROLES.filter(item => item.family === family);
    const known = new Set(table.flatMap(item => FIELDS.map(field => item.keyPrefix + '.' + field)));
    for (const item of chosen) {
      const entries = engineEntries(document, item.section);
      for (const definition of table) {
        const fields = Object.fromEntries(FIELDS.map(field => [field, readField(entries, definition, field, support)]));
        const statuses = Object.values(fields).map(field => field.status);
        if (statuses.every(value => value === 'absent')) continue;
        // A non-finite number is still stored by the engine.
        let stored = statuses.some(value => value === 'valid' || value === 'non-finite') ? true : statuses.some(value => value === 'unknown' || value === 'overflow') ? 'unknown' : false;
        if (support === 'unverified' || status === 'language-dependent') stored = 'unknown';
        if (support === 'stable-legacy') stored = false;
        roles.push({ role: definition.role, family, section: item.section.name, sectionLine: item.section.line + 1, language: item.match.language,
          stored, offsetScaleFallback: definition.offsetScaleFallback, fields });
      }
      for (const [name, found] of entries) {
        if (known.has(name) || !/\.(anim|spr|offset|scale|facing|layerno|window|localcoord|applypal)$/.test(name)) continue;
        for (const line of found) catalog.unrecognized.push({ section: item.section.name, line: line.line, key: line.key, value: line.raw, reason: 'The portrait reader does not read this key.' });
      }
    }
  }

  catalog.unrecognized.sort((a, b) => a.line - b.line);
  const order = new Map(PORTRAIT_ROLES.map((item, index) => [item.role, index]));
  catalog.roles = roles.sort((a, b) => order.get(a.role) - order.get(b.role) || a.sectionLine - b.sectionLine);
  // Only values the engine is shown to keep, in a section it is shown to use, are offered for navigation.
  for (const entry of catalog.roles) {
    if (entry.stored !== true) continue;
    const at = { role: entry.role, section: entry.section };
    if (entry.fields.anim.status === 'valid') catalog.resources.push({ ...at, kind: 'anim', anim: entry.fields.anim.value, line: entry.fields.anim.line });
    if (entry.fields.spr.status === 'valid') catalog.resources.push({ ...at, kind: 'sprite', group: entry.fields.spr.value[0], number: entry.fields.spr.value[1], line: entry.fields.spr.line });
  }
  return freeze(catalog);
}

module.exports = { PORTRAIT_ROLES, VERIFIED_NIGHTLIES, buildPortraitCatalog, engineEntries };
