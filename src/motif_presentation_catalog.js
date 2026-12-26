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
