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
