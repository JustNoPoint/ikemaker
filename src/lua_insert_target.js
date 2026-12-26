'use strict';
// The Lua Authoring tree and insert command, bound to the active document and
// its engine target, using the same catalog as the language providers.
const { luaCatalogFor } = require('./lua_target_catalog');
const { luaAuthoringInsert } = require('./language_intelligence');
const { capabilityFingerprint } = require('./capability_fingerprint');

const STALE_DOCS = 'The project or engine target changed. No documentation was opened; choose the entry again.';
const STALE = 'The Lua file, selection or engine target changed. Nothing was inserted; choose the entry again.';

function createLuaInsert(vscode, getCapabilities = () => ({})) {
  const issued = new WeakSet();
  // Counts editor switches, so leaving a file and coming back is still a change.
  let generation = 0;
  const activeEditor = () => vscode.window.activeTextEditor;
  const identity = document => document ? document.uri.toString() : '';
  const selectionKey = editor => JSON.stringify((editor.selections || [editor.selection])
    .map(item => [item.anchor?.line, item.anchor?.character, item.active?.line, item.active?.character]));
  function resolve() {
    const document = activeEditor()?.document;
    const capabilities = getCapabilities(document?.uri) || {};
    return { fingerprint: capabilityFingerprint(capabilities), catalog: luaCatalogFor(capabilities) };
  }
  // What the tree shows now, with the ticket its items carry.
  function view() {
    let now;
    // An unresolved target lists the baseline, and its ticket cannot insert.
    try { now = resolve(); } catch (_) { now = { fingerprint: '', catalog: luaCatalogFor({}) }; }
    const ticket = Object.freeze({ uri: identity(activeEditor()?.document), fingerprint: now.fingerprint, generation });
    issued.add(ticket);
    return { catalog: now.catalog, ticket };
  }
  const refuse = message => { vscode.window.showWarningMessage(message); return false; };

  async function insert(argument, ticket) {
    // A menu on a tree item passes the item itself.
    if (argument?.nodeType === 'luaApi') [argument, ticket] = argument.command?.arguments || [];
    const editor = activeEditor();
    if (!editor || editor.document.languageId !== 'lua') return refuse('Open a Lua file before inserting an IKEMEN Lua function or hook.');
    let now;
    try { now = resolve(); } catch (_) { return refuse('The engine target for this Lua file could not be read. Nothing was inserted.'); }
    if (ticket !== undefined && !(issued.has(ticket) && ticket.generation === generation &&
        ticket.uri === identity(editor.document) && ticket.fingerprint === now.fingerprint)) return refuse(STALE);
    // Only the name is taken from the caller; the entry is looked up again.
    let name = argument?.name;
    if (!name) {
      const held = { generation, uri: identity(editor.document), version: editor.document.version, selection: selectionKey(editor) };
      const picked = await vscode.window.showQuickPick(now.catalog.map(candidate => ({ label: candidate.signature || candidate.name,
        description: candidate.description || candidate.category || 'IKEMEN Lua API', entry: candidate })), {
        title: 'Insert IKEMEN Lua API',
        placeHolder: 'Choose the exact function or hook to insert.'
      });
      if (!picked) return false;
      let after;
      try { after = resolve(); } catch (_) { return refuse(STALE); }
      if (activeEditor() !== editor || generation !== held.generation || editor.document.isClosed ||
          editor.document.languageId !== 'lua' || identity(editor.document) !== held.uri ||
          editor.document.version !== held.version || selectionKey(editor) !== held.selection ||
          after.fingerprint !== now.fingerprint) return refuse(STALE);
      now = after;
      name = picked.entry.name;
    }
    const entry = now.catalog.find(item => item.name === name);
    if (!entry) return refuse(`${String(name).slice(0, 80)} is not available for this file's engine target. Nothing was inserted.`);
    const value = luaAuthoringInsert(entry);
    if (!value) return false;
    return await editor.insertSnippet(new vscode.SnippetString(value), editor.selection.active) !== false;
  }
  // Opens the canonical page for a name; a caller's own url is never used.
  async function openDocs(argument, ticket) {
    if (argument?.nodeType === 'luaApi') [argument, ticket] = argument.command?.arguments || [];
    const held = { generation, editor: activeEditor() };
    held.uri = identity(held.editor?.document);
    let now;
    try { now = resolve(); } catch (_) { return refuse('The engine target could not be read. No documentation was opened.'); }
    if (ticket !== undefined && !(issued.has(ticket) && ticket.generation === generation &&
        ticket.uri === held.uri && ticket.fingerprint === now.fingerprint)) return refuse(STALE_DOCS);
    let name = argument?.name || argument?.entry?.name;
    if (!name) {
      const picked = await vscode.window.showQuickPick(now.catalog.filter(candidate => candidate.url).map(candidate => ({
        label: candidate.signature || candidate.name, description: candidate.description || candidate.category || 'IKEMEN Lua API',
        entry: candidate })), { title: 'Open IKEMEN Lua API Documentation', placeHolder: 'Choose the exact function or hook documentation to open.' });
      if (!picked) return false;
      let after;
      try { after = resolve(); } catch (_) { return refuse(STALE_DOCS); }
      if (activeEditor() !== held.editor || generation !== held.generation || identity(activeEditor()?.document) !== held.uri ||
          after.fingerprint !== now.fingerprint) return refuse(STALE_DOCS);
      now = after;
      name = picked.entry.name;
    }
    const url = now.catalog.find(item => item.name === name)?.url;
    if (!url) return refuse(`No documentation for ${String(name).slice(0, 80)} on this engine target.`);
    await vscode.env.openExternal(vscode.Uri.parse(url));
    return true;
  }
  function watch() {
    return vscode.window.onDidChangeActiveTextEditor(() => { generation++; });
  }
  return { view, insert, openDocs, watch };
}

module.exports = { createLuaInsert };
