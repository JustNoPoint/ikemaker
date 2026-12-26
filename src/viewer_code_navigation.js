'use strict';

// Go to Definition and Find All References in the standalone Viewer's draft: state numbers, command names, in ZSS the
// locals and symbols the registered providers resolve, and in CNS the references of declared constants. Their lookups run over the unsaved draft and are accepted only for the
// draft's exact owner DEF.
const path = require('path');

// The host's own notion of one file: resolved on disk, case folded only where the platform folds it.
const { identity } = require('./viewer_character_owner_choice');
const { definitionsFor } = require('./zss_navigation');

// What the native reference search is known not to find. A list of these kinds is shown with its omissions.
const HELPER_OMISSION = 'Only the creating ID, NumHelper() and helper() uses are listed. IsHelper(), other controller ' +
  'parameters such as DestroyHelper, and IDs computed at run time are not.';
const OMISSIONS = {
  'ikemen-cns': {
    variable: 'Writes by VarSet, VarAdd and similar as v = or fv =, VarRandom, VarRangeSet and indexes computed at run time are not listed.',
    map: 'MapSet, MapAdd and similar controller writes (map = "name") and names computed at run time are not listed.',
    helper: HELPER_OMISSION
  },
  zss: {
    variable: 'Writes by varSet{}, varAdd{} and similar as v: or fv:, varRandom{}, varRangeSet{} and indexes computed at run time are not listed.',
    map: 'mapSet{}, mapAdd{} and similar controller writes (map: "name") and names computed at run time are not listed.',
    helper: HELPER_OMISSION
  }
};
const omissionKind = symbol => symbol.kind === 'resource' ? symbol.resourceKind : symbol.kind;

// The native search reads quoted text and redirected uses as plain uses of a constant. Returns why a result is one.
function doubtfulUse(catalog, location) {
  const entry = catalog.entries.find(item => identity(item.filename) === identity(location.uri.fsPath));
  if (!entry) return 'is outside the character’s catalog';
  const lines = entry.text.split(/\r\n|\r|\n/), { line, character } = location.range.start;
  const before = (lines[line] || '').slice(0, character);
  if ((before.match(/"/g) || []).length % 2) return 'is inside quoted text';
  // A ZSS statement can run over lines.
  const statement = /\.zss$/i.test(entry.filename) ? [...lines.slice(0, line), before].join('\n').split(/[;{}]/).pop() : before;
  if (/\b(?:root|parent|partner|p2|stateowner|enemy|enemynear|target|helper|player|playerid)\b\s*(?:\([^\n]*\))?\s*,/i.test(statement)) {
    return 'follows a redirect to another player';
  }
  return '';
}

// One doubtful match refuses the whole list; nothing is silently dropped from it.
function doubtfulRefusal(catalog, locations) {
  for (const location of locations) {
    const doubt = doubtfulUse(catalog, location);
    if (doubt) {
      return 'Not offered: a match in ' + path.basename(location.uri.fsPath) + ' line ' + (location.range.start.line + 1) + ' ' + doubt + '.';
    }
  }
  return '';
}

// CNS offers the references of declared constants, and partial ones of variables, maps and helper IDs.
function cnsRefusal({ symbol, catalog, locations }, references) {
  if (symbol.kind === 'resource' && symbol.resourceKind !== 'helper') {
    return 'References to ' + symbol.resourceKind + ' IDs are not offered in CNS: the native search is not verified for them.';
  }
  if (!references) {
    return symbol.kind === 'constant' ?
      'Go to Definition is not available for constants in CNS, as in VS Code. Shift+F12 lists the declaration and uses.' :
      'Go to Definition is not available for this symbol in CNS, as in VS Code. Shift+F12 lists partial references.';
  }
  if (!catalog?.complete) return '';
  if (symbol.kind === 'constant' && !definitionsFor(catalog.entries, symbol).length) {
    return 'Not offered: no [Constants] declaration of ' + symbol.name + ' was found, so it may be built in.';
  }
  return doubtfulRefusal(catalog, locations);
}
const toLf = text => text.replace(/\r\n?/g, '\n');
const refuse = reason => ({ ok: false, reason });
const MAX_TARGETS = 500;
const CONTEXT_LINES = 3, LINE_CHARS = 240;

// A few lines around one verified result, as plain text. Long lines are cut around the match.
function excerpt(text, at, to) {
  const lines = text.split(/\r\n|\r|\n/), first = Math.max(0, at.line - CONTEXT_LINES);
  const hit = lines[at.line] || '', cut = Math.max(0, Math.min(at.character - 60, hit.length - LINE_CHARS));
  const clip = (line, from) => (from ? '…' : '') + line.slice(from, from + LINE_CHARS) + (line.length > from + LINE_CHARS ? '…' : '');
  const from = at.character - cut + (cut ? 1 : 0), until = (to.line === at.line ? to.character : hit.length) - cut + (cut ? 1 : 0);
  return { first: first + 1, hit: at.line - first, from, to: Math.min(until, clip(hit, cut).length),
    lines: lines.slice(first, at.line + CONTEXT_LINES + 1).map((line, index) => clip(line, first + index === at.line ? cut : 0)) };
}

// A command name resolves only in the CMD that the draft's own DEF, and no other, assigns.
async function commandTargets({ reference, catalog, locations }, symbols, document, draft, references) {
  if (references) return { refused: 'Find All References is not available for command names. F12 opens the definition.' };
  if (reference.redirected) return { refused: 'Not resolved: a redirected command belongs to another player.' };
  if (catalog.owners.length !== 1 || identity(catalog.owners[0]) !== identity(draft.ownerDef)) {
    return { refused: 'Not resolved: this draft’s DEF is not the only one that supplies the command file.' };
  }
  if (!catalog.complete) return { refused: 'Not resolved: the assigned command file is missing or unreadable.' };
  // The same exact-owner rule as every other lookup, including unsaved DEF changes and files shared elsewhere.
  const owned = await symbols.catalog(document);
  if (!owned?.complete) return { catalog: null, reason: owned?.limitations?.[0], locations: [] };
  return { catalog: { owner: owned.owner, entries: catalog.sources }, locations };
}

async function lookup({ vscode, draft, sourceText, offset, mode }) {
  const language = require('./viewer_language_service');
  const navigate = language.publishedStateNavigation();
  if (!navigate) return refuse('State navigation is not available.');
  const { start } = draft.range;
  const full = sourceText.slice(0, start) + draft.text + sourceText.slice(draft.range.end);
  const languageId = draft.scope?.languageId || (/\.zss$/i.test(draft.filename) ? 'zss' : 'ikemen-cns');
  const document = language.virtualDocument(vscode, { filename: draft.filename, languageId, text: full, version: draft.version, ownerDef: draft.ownerDef });
  const position = document.positionAt(start + offset);
  const options = { references: mode === 'references', includeDeclaration: true };
  let found = await navigate(document, position, options), what, partial = '';
  if (found) what = 'state ' + found.state.value;
  const symbols = language.publishedSymbolNavigation();
  if (!found) {
    const command = symbols && symbols.command(document, position);
    if (command) {
      found = await commandTargets(command, symbols, document, draft, options.references);
      if (found.refused) return refuse(found.refused);
      what = 'command "' + command.reference.name + '"';
    }
  }
  if (!found) {
    found = symbols && await symbols.find(document, position, options);
    if (languageId !== 'zss') {
      if (!found || !['constant', 'variable', 'map', 'resource'].includes(found.symbol.kind)) {
        return refuse('Put the caret on a state number, command name, constant, variable, map or helper ID. Other symbols are supported in ZSS only.');
      }
      const reason = cnsRefusal(found, options.references);
      if (reason) return refuse(reason);
    }
    // State numbers are answered only by the state catalog above.
    if (!found || found.symbol.kind === 'state') return refuse('Put the caret on a state number or a supported symbol.');
    const { symbol } = found;
    if (['map', 'resource'].includes(symbol.kind) && symbol.literal === false ||
        symbol.kind === 'variable' && !/^\d+$/.test(symbol.index)) {
      return refuse('Not resolved: this name is computed at run time.');
    }
    what = (symbol.kind === 'resource' ? symbol.resourceKind : symbol.kind) + ' ' + symbol.name;
    // A local needs no catalog to be found, but the draft still has to have one exact owner.
    const catalog = symbol.kind === 'local' ? await symbols.catalog(document) : found.catalog;
    if (options.references) partial = OMISSIONS[languageId]?.[omissionKind(symbol)] || '';
    // CNS was checked above; a partial ZSS list gets the same check.
    if (partial && languageId === 'zss' && catalog?.complete) {
      const reason = doubtfulRefusal(catalog, found.locations);
      if (reason) return refuse(reason);
    }
    found = catalog?.complete ? { ...found, catalog } : { catalog: null, reason: catalog?.limitations?.[0], locations: [] };
  }
  const { catalog } = found;
  if (!catalog) return refuse('Not resolved: ' + (found.reason || 'the character’s catalog is incomplete.'));
  if (identity(catalog.owner || '.') !== identity(draft.ownerDef)) return refuse('Not resolved: this file resolves to a different owner DEF.');
  if (!found.locations.length) return refuse((mode === 'references' ? 'No references to' : 'No definition of') + ' ' + what + ' was found.');
  if (found.locations.length > MAX_TARGETS) return refuse('Too many results to list here. Use VS Code’s own search.');

  // Previews stay beside the targets: what may be opened is decided by the targets alone.
  const previews = [];
  const targets = found.locations.map((location, index) => {
    const filename = location.uri.fsPath, at = location.range.start, to = location.range.end;
    const label = path.basename(filename) + ':';
    if (identity(filename) !== identity(draft.filename)) {
      const entry = catalog.entries.find(item => identity(item.filename) === identity(filename));
      if (!entry) return { label: label + (at.line + 1), blocked: 'That file is not part of the character’s catalog.' };
      previews[index] = excerpt(entry.text, at, to);
      return { label: label + (at.line + 1), filename: path.resolve(filename), line: at.line, character: at.character,
        endLine: to.line, endCharacter: to.character, entryText: entry.text };
    }
    const from = document.offsetAt(at), until = document.offsetAt(to);
    // Lines are those of the file as it would read with this draft.
    const shown = label + (at.line + 1);
    if (from >= start && until <= start + draft.text.length) {
      previews[index] = excerpt(full, at, to);
      return { label: shown + ' (in this draft)', inside: true,
        start: toLf(draft.text.slice(0, from - start)).length, end: toLf(draft.text.slice(0, until - start)).length };
    }
    if (from < start + draft.text.length && until > start) return { label: shown, blocked: 'That result crosses the edge of the draft.' };
    // Outside the draft the file is unchanged, so the offset in it is exact whatever lines the draft added or removed.
    const shift = from < start ? 0 : draft.range.end - start - draft.text.length;
    const nativeStart = from + shift, nativeEnd = until + shift;
    if (sourceText.slice(nativeStart, nativeEnd) !== full.slice(from, until)) return { label: shown, blocked: 'Its position in the file could not be verified.' };
    previews[index] = excerpt(full, at, to);
    return { label: shown, filename: path.resolve(filename), nativeStart, nativeEnd, text: full.slice(from, until) };
  });
  return { ok: true, what, targets, previews, partial };
}

const signature = result => JSON.stringify(result.targets);

// Host side of the two draft messages. `current` says the draft, its version and the editor are still the same.
async function handle({ ctx, ed, draft, message, post, current, sourceOffset }) {
  const opening = message.type === 'moveLabDraftNavigateOpen';
  const version = draft.version;
  ed.navigationRequest = message.requestId;
  const latest = shown => ed.navigationRequest === message.requestId && current(shown);
  const reply = payload => {
    post({ type: opening ? 'moveLabDraftNavigationOpened' : 'moveLabDraftNavigation', draftId: message.draftId,
      requestId: message.requestId, version, ...payload });
    return payload.ok;
  };
  const stale = () => reply(refuse('Not opened: the draft, editor or target changed. Try again.'));
  const run = (offset, mode) => lookup({ vscode: ctx.vscode, draft, sourceText: ed.sources.get(draft.id), offset: sourceOffset(draft.text, offset), mode });
  if (!latest(false)) return stale();
  const held = ed.navigation;
  if (opening && (!held || held.requestId !== message.listId || held.draftId !== draft.id || held.version !== version)) return stale();
  // A peek is the same lookup; only its reply also carries the source around each result.
  const peek = !opening && message.mode.startsWith('peek');
  const offset = opening ? held.offset : message.offset;
  const mode = opening ? held.mode : peek ? message.mode.slice(4).toLowerCase() : message.mode;
  if (offset > toLf(draft.text).length) return reply(refuse('The cursor is outside the draft.'));
  let result;
  try { result = await run(offset, mode); }
  catch (error) { result = refuse('Not resolved: ' + error.message); }
  if (!latest(false)) return stale();
  if (!result.ok) return reply(result);
  if (!opening) {
    ed.navigation = { requestId: message.requestId, draftId: draft.id, version, offset, mode, signature: signature(result) };
    return reply({ ok: true, what: result.what, partial: result.partial, items: result.targets.map(({ label, inside, start, end, blocked }, index) =>
      ({ label, inside: Boolean(inside), start: start || 0, end: end || 0, blocked: blocked || '',
        ...(peek ? { preview: result.previews[index] || null } : {}) })) });
  }
  // The same lookup must still give the same list before anything is opened.
  const target = signature(result) === held.signature ? result.targets[message.index] : null;
  if (!target || target.inside) return stale();
  if (target.blocked) return reply(refuse('Not opened: ' + target.blocked));
  if (!ctx.revealTarget) return reply(refuse('This editor cannot open another location.'));
  // Opening takes time, so the host repeats the whole lookup: ownership, sources and positions must still agree.
  const recheck = async () => {
    const again = await run(offset, mode);
    if (!again.ok) return 'Not opened: ' + again.reason;
    return signature(again) === held.signature ? '' : 'Not opened: the draft, editor or target changed. Try again.';
  };
  return reply(await ctx.revealTarget(draft, target, latest, recheck));
}

function mount(area, api) {
  const host = document.getElementById('draftEditor');
  const chooser = document.createElement('div');
  chooser.id = 'draftNavChooser';
  chooser.hidden = true;
  chooser.setAttribute('role', 'dialog');
  const title = document.createElement('div');
  title.id = 'draftNavTitle';
  chooser.setAttribute('aria-labelledby', title.id);
  const list = document.createElement('div');
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-labelledby', title.id);
  // What a partial list leaves out, read with the list.
  const warning = document.createElement('p');
  warning.id = 'draftNavPartial';
  warning.setAttribute('role', 'note');
  // Read-only source around the selected result of a peek. Each row is described by it.
  const preview = document.createElement('pre');
  preview.id = 'draftNavPreview';
  preview.setAttribute('role', 'region');
  chooser.tabIndex = -1; // A click on the text keeps the list open.
  chooser.append(title, warning, list, preview);
  host.appendChild(chooser);
  let pending = null;

  // What a reply or a chosen row refers to. Any change to it makes them stale.
  const snapshot = () => ({ draftId: api.draftId(), value: area.value, start: area.selectionStart, end: area.selectionEnd });
  const same = held => api.ready() && api.draftId() === held.draftId && area.value === held.value &&
    area.selectionStart === held.start && area.selectionEnd === held.end;
  const changed = () => api.note('Nothing was opened because the draft or selection changed.');

  function close(refocus) {
    if (chooser.hidden) return;
    chooser.hidden = true;
    list.textContent = '';
    preview.textContent = '';
    if (refocus) area.focus({ preventScroll: true });
  }
  // A narrow or short view can leave a peek partly off screen; it is then placed against the window instead.
  function fit() {
    chooser.classList.remove('fixed');
    if (chooser.hidden || !chooser.classList.contains('peek')) return;
    const box = chooser.getBoundingClientRect();
    if (box.top < 0 || box.bottom > innerHeight) chooser.classList.add('fixed');
  }
  window.addEventListener('resize', fit);
  function choose(held, item, index) {
    close(true);
    if (!same(held) || held.version !== api.version()) return changed();
    if (item.blocked) return api.note('Not opened: ' + item.blocked);
    if (item.inside) { api.jump({ start: item.start, end: item.end }); return api.note('Selected ' + item.label + '.'); }
    pending = { ...held, requestId: api.nextRequest() };
    api.send('moveLabDraftNavigateOpen', { draftId: held.draftId, requestId: pending.requestId, listId: held.requestId, index });
  }
  function look(item) {
    preview.textContent = '';
    preview.setAttribute('aria-label', 'Source around ' + item.label + ', read-only');
    const source = item.preview;
    if (!source) { preview.textContent = 'No preview: ' + (item.blocked || 'the source could not be verified.'); return; }
    source.lines.forEach((line, index) => {
      const row = document.createElement('div'), number = String(source.first + index).padStart(5);
      if (index !== source.hit) row.textContent = '  ' + number + '  ' + line;
      else {
        const mark = document.createElement('mark');
        mark.textContent = line.slice(source.from, source.to);
        row.dataset.hit = '';
        row.append('> ' + number + '  ' + line.slice(0, source.from), mark, line.slice(source.to));
      }
      preview.appendChild(row);
    });
  }
  function show(held, data) {
    const peek = held.view === 'peek';
    const heading = data.partial ? 'Partial references to ' : held.mode === 'definition' ? 'Definitions of ' :
      held.view === 'find' ? 'All references to ' : 'References to ';
    title.textContent = (peek ? 'Peek: ' : '') + heading + data.what;
    chooser.classList.toggle('peek', peek);
    preview.hidden = !peek;
    warning.textContent = data.partial || '';
    warning.hidden = !data.partial;
    for (const node of [chooser, list]) {
      if (data.partial) node.setAttribute('aria-describedby', warning.id);
      else node.removeAttribute('aria-describedby');
    }
    list.textContent = '';
    data.items.forEach((item, index) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      row.tabIndex = -1;
      row.textContent = item.label;
      row.addEventListener('focus', () => {
        for (const other of list.children) other.setAttribute('aria-selected', String(other === row));
        if (peek) look(item);
      });
      if (!peek) row.addEventListener('click', () => choose(held, item, index));
      else {
        // A peek never navigates on a single click or Space: only Enter or a double click does.
        row.setAttribute('aria-describedby', preview.id);
        row.addEventListener('click', () => row.focus());
        row.addEventListener('dblclick', () => choose(held, item, index));
        row.addEventListener('keydown', event => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          if (event.key === 'Enter' && !event.repeat) choose(held, item, index);
        });
      }
      list.appendChild(row);
    });
    chooser.hidden = false;
    // The list keeps the focus; the text area is not scrolled.
    list.firstElementChild.focus({ preventScroll: true });
    fit();
  }
  // view: 'go' may open a single certain result, 'find' always lists, 'peek' lists with a preview.
  function start(mode, view = 'go') {
    if (!api.ready()) return;
    close(false);
    pending = { ...snapshot(), mode, view, requestId: api.nextRequest() };
    api.note('Searching…');
    api.send('moveLabDraftNavigate', { draftId: pending.draftId, requestId: pending.requestId,
      mode: view === 'peek' ? (mode === 'definition' ? 'peekDefinition' : 'peekReferences') : mode, offset: pending.start });
  }

  area.addEventListener('keydown', event => {
    if (event.key !== 'F12' || event.ctrlKey || event.metaKey || !api.ready()) return;
    event.preventDefault();
    // As in VS Code: F12, Shift+F12, Alt+F12 (peek definition) and Shift+Alt+F12 (find all references).
    if (event.altKey) start(event.shiftKey ? 'references' : 'definition', event.shiftKey ? 'find' : 'peek');
    else start(event.shiftKey ? 'references' : 'definition');
  });
  chooser.addEventListener('keydown', event => {
    event.stopPropagation();
    const rows = [...list.children], at = rows.indexOf(document.activeElement);
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); close(true); return; }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    rows[event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 :
      (at + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length].focus();
  });
  chooser.addEventListener('focusout', event => { if (!chooser.contains(event.relatedTarget)) close(false); });
  area.addEventListener('input', () => { close(false); if (pending) pending.stale = true; });

  window.addEventListener('message', ({ data }) => {
    if (!data || data.generation !== api.generation()) return;
    if (data.type === 'moveLabDraftState') { pending = null; close(false); return; }
    // The live text was replaced from outside: an open list no longer describes it.
    if (data.type === 'liveState' && !chooser.hidden) { close(true); return changed(); }
    if (!['moveLabDraftNavigation', 'moveLabDraftNavigationOpened'].includes(data.type) || !pending ||
        data.requestId !== pending.requestId || data.draftId !== pending.draftId || api.draftId() !== pending.draftId) return;
    const held = { ...pending, version: data.version };
    pending = null;
    if (data.type === 'moveLabDraftNavigationOpened') return api.note(data.ok ? 'Opened the location in VS Code. The draft is kept here.' : data.reason);
    if (!data.ok) return api.note(data.reason);
    // Only answer the person who is still where they asked from.
    if (held.stale || !same(held) || data.version !== api.version() || document.activeElement !== area) return changed();
    api.note('');
    // A partial list is never acted on unasked, even with one row.
    if (held.view === 'go' && data.items.length === 1 && !data.partial) return choose(held, data.items[0], 0);
    show(held, data);
  });
  return start;
}

const style = `
#draftEditor #draftNavChooser { position:absolute;z-index:75;inset-inline:12px;top:25%;max-height:55%;display:flex;flex-direction:column;
  padding:3px;color:var(--vscode-menu-foreground,var(--vscode-foreground));background:var(--vscode-menu-background,var(--vscode-editor-background));
  border:1px solid var(--vscode-focusBorder);box-shadow:0 2px 8px var(--vscode-widget-shadow,rgba(0,0,0,.36)); }
#draftEditor #draftNavChooser[hidden] { display:none; }
#draftNavTitle { flex:none;font-weight:600;padding:2px 6px; }
#draftNavPartial { flex:none;margin:0;padding:2px 6px 4px;border-bottom:1px solid var(--vscode-focusBorder); }
#draftNavPartial[hidden] { display:none; }
#draftNavChooser [role="listbox"] { overflow:auto;display:flex;flex-direction:column;min-height:0; }
#draftEditor #draftNavChooser.peek { top:8px;max-height:calc(100% - 16px); }
#draftEditor #draftNavChooser.peek.fixed { position:fixed;top:8px;max-height:calc(100vh - 16px); }
#draftNavChooser.peek [role="listbox"] { flex:0 1 auto;max-height:40%;min-height:3.2em; }
#draftNavPreview { flex:1 1 auto;min-height:3.2em;overflow:auto;margin:3px 0 0;padding:4px 6px;border-top:1px solid var(--vscode-focusBorder);
  font-family:var(--vscode-editor-font-family,monospace);white-space:pre-wrap;overflow-wrap:anywhere;user-select:text; }
#draftNavPreview[hidden] { display:none; }
#draftNavPreview [data-hit] { background:var(--vscode-editor-lineHighlightBackground,rgba(128,128,128,.2)); }
@media(forced-colors:active) { #draftNavPreview [data-hit] { outline:1px solid CanvasText; } }
#draftEditor #draftNavChooser button { flex:none;text-align:start;background:transparent;color:inherit;border:1px solid transparent;overflow-wrap:anywhere; }
#draftEditor #draftNavChooser button:focus { outline:none;border-color:var(--vscode-focusBorder);
  color:var(--vscode-menu-selectionForeground,inherit);background:var(--vscode-menu-selectionBackground,var(--vscode-list-activeSelectionBackground)); }
@media(forced-colors:active) { #draftEditor #draftNavChooser button:focus { outline:2px solid Highlight;outline-offset:-2px; } }
`;

function clientScript() {
  return '(' + mount.toString() + ')(area,{ready:()=>Boolean(draft)&&!closing&&!composing,draftId:()=>draft?.draftId,' +
    'generation:()=>generation,version:()=>ack,nextRequest:()=>++requestSequence,send,note,jump:jumpTo})';
}

module.exports = { lookup, handle, style, clientScript };
