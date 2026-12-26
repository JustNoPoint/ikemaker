'use strict';

// One language-service layer for every viewer editor. The existing completion / hover / signature providers are reused
// unchanged: registerLanguageProviders is run once against a capturing `languages` shim, and each request hands those
// providers a virtual TextDocument that is the exact source with the DRAFT text spliced into its bound range. The catalog
// therefore stays in the extension host; browser code only sends (draft id, draft version, offset, kind).
const path = require('path');

function captureLanguages(vscode, captured) {
  const languages = new Proxy(vscode.languages || {}, { get(target, name) {
    if (name === 'registerCompletionItemProvider') return (selector, provider) => { captured.completion = provider; return { dispose() {} }; };
    if (name === 'registerHoverProvider') return (selector, provider) => { captured.hover = provider; return { dispose() {} }; };
    if (name === 'registerSignatureHelpProvider') return (selector, provider) => { captured.signature = provider; return { dispose() {} }; };
    return target[name];
  } });
  return new Proxy(vscode, { get: (target, name) => name === 'languages' ? languages : target[name] });
}

// The same VS Code API, except that the one draft document stands in for its source file in textDocuments. Used by
// project catalogs so they read the unsaved draft; nothing global is changed.
function overlayVscode(vscode, document) {
  const own = path.resolve(document.fileName).toLowerCase();
  const documents = [...(vscode.workspace.textDocuments || []).filter(item => !item.fileName || path.resolve(item.fileName).toLowerCase() !== own), document];
  const workspace = Object.create(vscode.workspace, { textDocuments: { value: documents } });
  return Object.create(vscode, { workspace: { value: workspace } });
}

// VS Code narrows and orders provider items by the typed characters; the draft list has to do the same before it is capped.
// The first typed character has to begin a word of the item (its start, after a separator, or a camel-case hump), so
// `2` does not offer `Atan2`; the rest only have to follow in order.
function wordMatch(text, typed) {
  const wanted = typed.toLowerCase(), target = text.toLowerCase(), separator = /[\s_.\-/\\'":<>()[\]{}$,;=]/;
  const upper = at => text[at] !== target[at];
  for (let from = 0; from < target.length; from += 1) {
    if (target[from] !== wanted[0] || !(from === 0 || separator.test(text[from - 1]) || separator.test(text[from]) || (upper(from) && !upper(from - 1)))) continue;
    let at = 0; for (let i = from; i < target.length; i += 1) if (target[i] === wanted[at]) at += 1;
    if (at < wanted.length) return null;
    return target.startsWith(wanted) ? 0 : target.includes(wanted) ? 1 : 2;
  }
  return null;
}

// Returns { item, typed }: `typed` is what an item without its own range replaces. A VS Code word stops at a dot
// (`parent.sta` types `sta`), but a dotted item (`ground.velocity`) replaces the whole dotted word, never part of it.
function rankCompletions(items, document, position) {
  const linePrefix = document.lineAt(position.line).text.slice(0, position.character);
  const dotted = /[\w.$]*$/.exec(linePrefix)[0];
  const word = /^\d*\.\d\w*$/.test(dotted) ? dotted : dotted.slice(dotted.lastIndexOf('.') + 1);
  const scored = [];
  for (const item of items) {
    const start = (item?.range?.replacing || item?.range)?.start;
    const label = typeof item.label === 'string' ? item.label : item.label?.label || '';
    const target = String(item.filterText || label);
    let typed = start && start.line === position.line ? linePrefix.slice(start.character) : word;
    if (!start && dotted !== word && target.includes('.') && wordMatch(target, dotted) !== null) typed = dotted;
    let score = 0;
    if (/^[\w.$]+$/.test(typed)) { score = wordMatch(target, typed); if (score === null) continue; }
    scored.push({ item, typed, score, order: String(item.sortText || label) });
  }
  return scored.sort((a, b) => a.score - b.score || (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
}

// The project-name and map-registry providers can name the same map; one row is kept (the language provider's).
function withoutRepeats(items, extra) {
  const key = item => String(typeof item.label === 'string' ? item.label : item.label?.label || '').toLowerCase();
  const seen = new Set(items.map(key));
  return [...items, ...extra.filter(item => !seen.has(key(item)))];
}

function virtualDocument(vscode, { filename, languageId, text, version, ownerDef }) {
  const starts = [0]; for (let i = 0; i < text.length; i += 1) if (text[i] === '\n') starts.push(i + 1);
  const lineEnd = n => n + 1 < starts.length ? starts[n + 1] - 1 : text.length;
  const lineText = n => text.slice(starts[n], lineEnd(n)).replace(/\r$/, '');
  const positionAt = offset => { let n = 0; while (n + 1 < starts.length && starts[n + 1] <= offset) n += 1; return makePosition(vscode, n, offset - starts[n]); };
  const offsetAt = position => starts[Math.min(position.line, starts.length - 1)] + position.character;
  const identity = `viewer-draft:///${path.resolve(filename).replace(/[\\]/g, '/')}`;
  const real = typeof vscode.Uri?.file === 'function' ? vscode.Uri.file(path.resolve(filename)) : null;
  const uri = real ? Object.create(real, { toString: { value: () => identity } }) : { scheme: 'file', fsPath: path.resolve(filename), path: path.resolve(filename), toString: () => identity };
  const document = { viewerDraft: { ownerDef }, uri, fileName: path.resolve(filename), languageId, version, isDirty: false, isClosed: false, lineCount: starts.length, positionAt, offsetAt,
    lineAt: line => { const n = typeof line === 'number' ? line : line.line, value = lineText(n); return { lineNumber: n, text: value, range: makeRange(vscode, n, 0, n, value.length), isEmptyOrWhitespace: !value.trim() }; },
    getText: range => range ? text.slice(offsetAt(range.start), offsetAt(range.end)) : text,
    getWordRangeAtPosition: (position, pattern = /[A-Za-z_$][\w$.]*/) => {
      const value = lineText(position.line), flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`, re = new RegExp(pattern.source, flags); let match;
      while ((match = re.exec(value))) { if (match.index <= position.character && position.character <= match.index + match[0].length && match[0]) return makeRange(vscode, position.line, match.index, position.line, match.index + match[0].length); if (!match[0]) re.lastIndex += 1; }
      return undefined;
    } };
  return document;
}
function makeRange(vscode, a, b, c, d) { return new vscode.Range(a, b, c, d); }
const makePosition = (vscode, line, character) => typeof vscode.Position === 'function' ? new vscode.Position(line, character) : { line, character };

let published = null, sharedCache = null, diagnosticsAnalyzer = null, draftDiagnostics = null, mapProviders = null, stateNavigation = null, symbolNavigation = null;
function publishSymbolNavigation(lookups) { symbolNavigation = typeof lookups?.find === 'function' ? lookups : null; }
const publishedSymbolNavigation = () => symbolNavigation;
// Called by registerNavigationProviders with the lookup its own definition and reference providers use.
function publishStateNavigation(lookup) { stateNavigation = typeof lookup === 'function' ? lookup : null; }
const publishedStateNavigation = () => stateNavigation;
// Called by the map registry with a factory that binds its real providers to one draft's exact owner.
function publishMapProviders(bind) { mapProviders = typeof bind === 'function' ? bind : null; }
// Called by the extension with analyzeDocument bound to publish:false (no Problems-collection writes).
function publishDiagnosticsAnalyzer(analyze) { diagnosticsAnalyzer = typeof analyze === 'function' ? analyze : null; }
const publishedDiagnosticsAnalyzer = () => diagnosticsAnalyzer;
// Called by the extension with the native project diagnostics bound to draft-reading catalogs.
function publishDraftDiagnostics(diagnose) { draftDiagnostics = typeof diagnose === 'function' ? diagnose : null; }
// Called by registerLanguageProviders with the very provider objects it registers natively.
function publishNativeProviders(providers) { published = providers; sharedCache = null; return { dispose() { if (published === providers) { published = null; sharedCache = null; } } }; }
// The one language service used by every viewer editor: built over the published native providers, never re-registered.
function sharedLanguageService(vscode) {
  if (!published) return null;
  if (!sharedCache || sharedCache.providers !== published) sharedCache = { providers: published, service: createViewerLanguageService({ vscode, providers: published }) };
  return sharedCache.service;
}

function createViewerLanguageService({ vscode, registerLanguageProviders, providerArguments = [], providers }) {
  const captured = providers || {};
  if (!providers) registerLanguageProviders(captureLanguages(vscode, captured), { subscriptions: [] }, ...providerArguments);
  if (!captured.completion || !captured.hover || !captured.signature) throw new Error('The language providers did not register completion, hover and signature help.');
  const latest = new Map(), running = new Map();
  const languageFor = draft => draft.scope?.languageId || (/\.zss$/i.test(draft.filename) ? 'zss' : /\.lua$/i.test(draft.filename) ? 'lua' : 'ikemen-cns');

  // request: { draft (registry draft), sourceText (current full source the draft is bound to), kind, offset (inside draft text), triggerCharacter }
  async function request({ draft, sourceText, kind, offset, triggerCharacter }) {
    if (!['completion', 'hover', 'signature'].includes(kind)) throw new Error(`Unsupported language request: ${kind}`);
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > draft.text.length) throw new Error('The cursor is outside the draft.');
    if (draft.lostOwnership) return { status: 'stale', reason: 'ownership', draftVersion: draft.version };
    const seq = (latest.get(draft.id) || 0) + 1, identity = { draftId: draft.id, draftVersion: draft.version, owner: draft.owner, engine: draft.engine, language: languageFor(draft), kind, offset };
    latest.set(draft.id, seq);
    const full = sourceText.slice(0, draft.range.start) + draft.text + sourceText.slice(draft.range.end);
    const document = virtualDocument(vscode, { filename: draft.filename, languageId: identity.language, text: full, version: draft.version, ownerDef: draft.ownerDef });
    const position = document.positionAt(draft.range.start + offset);
    const state = { cancelled: false }, token = { get isCancellationRequested() { return state.cancelled; }, onCancellationRequested() { return { dispose() {} }; } };
    const pending = kind === 'completion' ? captured.completion.provideCompletionItems(document, position, token, { triggerKind: triggerCharacter ? 2 : 1, triggerCharacter })
      : kind === 'hover' ? captured.hover.provideHover(document, position, token) : captured.signature.provideSignatureHelp(document, position, token, { triggerKind: 1, isRetrigger: false });
    let value = await pending;
    // Native VS Code merges the map registry's completion and hover with the language providers'.
    if (kind !== 'signature' && mapProviders && identity.language !== 'lua') {
      let extra;
      try {
        const maps = mapProviders(document);
        extra = maps && await (kind === 'completion' ? maps.completion.provideCompletionItems(document, position) : maps.hover.provideHover(document, position));
      } catch (_) { extra = undefined; } // An unreadable project must not take away the language results.
      if (extra && kind === 'completion') value = withoutRepeats(Array.isArray(value) ? value : value?.items || [], extra);
      else if (extra) value = value ? new vscode.Hover([value.contents, extra.contents].flat(), value.range) : extra;
    }
    // Late results never surface: a newer request, a newer draft version, or lost ownership invalidates this one.
    if (latest.get(draft.id) !== seq || draft.version !== identity.draftVersion || draft.lostOwnership) { state.cancelled = true; return { status: 'stale', reason: 'superseded', ...identity }; }
    // Provider-supplied replacement ranges are mapped from the virtual document into draft-relative offsets (or null when they fall outside the draft).
    let list = Array.isArray(value) ? value : value?.items || [];
    const ranked = kind === 'completion' ? rankCompletions(list, document, position) : [];
    if (kind === 'completion') value = list = ranked.map(row => row.item);
    const rangeOffsets = kind === 'completion' ? ranked.map(({ item, typed }) => { const r = item?.range?.replacing || item?.range; if (!r?.start || !r?.end) return offset >= typed.length ? { start: offset - typed.length, end: offset } : null; const start = document.offsetAt(r.start) - draft.range.start, end = document.offsetAt(r.end) - draft.range.start; return start >= 0 && end >= start && end <= draft.text.length ? { start, end } : null; }) : [];
    return { status: 'ok', ...identity, result: value ?? null, rangeOffsets, enclosingLine: document.lineAt(position.line).text };
  }
  // Read-only diagnostics: the extension's own analyzer (analyzeDocument, publish:false) over the same virtual document. Only findings
  // that fall inside the draft are returned, as draft-relative offsets/line/column; nothing is written to the Problems collection.
  // The base result returns at once; `more`, when present, resolves to the same list plus the project checks, or to a stale result.
  const SEVERITY = ['error', 'warning', 'info', 'hint'];
  function diagnose({ draft, sourceText }) {
    const key = `diagnostics:${draft.id}`, seq = (latest.get(key) || 0) + 1, identity = { draftId: draft.id, draftVersion: draft.version, owner: draft.owner, engine: draft.engine, language: languageFor(draft), kind: 'diagnostics' };
    latest.set(key, seq);
    if (draft.lostOwnership) return { status: 'stale', reason: 'ownership', ...identity };
    if (!diagnosticsAnalyzer) return { status: 'unavailable', ...identity };
    const full = sourceText.slice(0, draft.range.start) + draft.text + sourceText.slice(draft.range.end);
    const document = virtualDocument(vscode, { filename: draft.filename, languageId: identity.language, text: full, version: draft.version, ownerDef: draft.ownerDef });
    const analysis = diagnosticsAnalyzer(document);
    const current = () => latest.get(key) === seq && draft.version === identity.draftVersion && !draft.lostOwnership;
    const superseded = { status: 'stale', reason: 'superseded', ...identity };
    if (!current()) return superseded;
    const base = analysis?.diagnostics || [], result = { status: 'ok', ...identity, ...draftRows(document, draft, base) };
    if (!draftDiagnostics || identity.language === 'lua') return result;
    const span = { firstLine: document.positionAt(draft.range.start).line, lastLine: document.positionAt(draft.range.start + draft.text.length).line, isCurrent: current };
    // One project pass per draft at a time; a pass nobody wants any more stops before its next catalog.
    const more = (running.get(key) || Promise.resolve()).then(() => current() ? draftDiagnostics(document, span) : null)
      .catch(error => ({ diagnostics: [], notes: [`Project checks not run: ${error.message}`] }))
      .then(extra => !extra || !current() ? superseded : { status: 'ok', ...identity, ...draftRows(document, draft, [...base, ...extra.diagnostics]), notes: extra.notes.slice(0, 8) });
    running.set(key, more);
    return { ...result, more };
  }
  function draftRows(document, draft, diagnostics) {
    const rows = [];
    for (const item of diagnostics) {
      if (!item?.range?.start || !item?.range?.end) continue;
      const start = document.offsetAt(item.range.start) - draft.range.start, end = document.offsetAt(item.range.end) - draft.range.start;
      if (start < 0 || end < start || end > draft.text.length) continue;
      const before = draft.text.slice(0, start), line = before.split('\n').length - 1, character = start - (before.lastIndexOf('\n') + 1);
      rows.push({ start, end: Math.max(end, Math.min(start + 1, draft.text.length)), line, character, message: String(item.message), severity: SEVERITY[item.severity] || 'error', code: item.code === undefined ? '' : String(item.code), source: String(item.source || '') });
    }
    rows.sort((a, b) => a.start - b.start || a.end - b.end);
    return { diagnostics: rows.slice(0, 50), total: rows.length };
  }
  // The controller and trigger metadata completion would use for this draft, and the caret's line when asked.
  function catalog({ draft, sourceText, offset = 0 }) {
    if (!captured.catalogs || draft.lostOwnership) return null;
    const languageId = languageFor(draft), full = sourceText.slice(0, draft.range.start) + draft.text + sourceText.slice(draft.range.end);
    const document = virtualDocument(vscode, { filename: draft.filename, languageId, text: full, version: draft.version, ownerDef: draft.ownerDef });
    const position = document.positionAt(draft.range.start + offset);
    return { ...captured.catalogs(document), languageId, lineText: document.lineAt(position.line).text, character: position.character };
  }
  return { request, diagnose, catalog, captured, forget: id => latest.delete(id) };
}

module.exports = { createViewerLanguageService, virtualDocument, publishNativeProviders, publishDiagnosticsAnalyzer, publishedDiagnosticsAnalyzer, publishDraftDiagnostics, sharedLanguageService, publishMapProviders, overlayVscode, publishStateNavigation, publishedStateNavigation, publishSymbolNavigation, publishedSymbolNavigation };
