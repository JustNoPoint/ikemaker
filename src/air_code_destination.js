'use strict';

// AIR workspace destination strip: Code (approved air-shortcuts design, A2c).
//
// Host-side authority for the strip's Code button. The webview can only send the bare request
// { type: OPEN_CODE_MESSAGE }; it can never name a file. The host:
//   1. re-verifies the bound character DEF exactly as the DEF destination does (ownerDefRoute),
//   2. derives the connected code files from that DEF's own assignments using the existing
//      character-workbench rules (readCharacterAssignments + groupedCodeFiles, which honour custom code extensions
//      and refuse non-canonical/symlinked paths) plus the DEF's exactStateSources,
//   3. lets the user choose among them (native multi-select pick; cancel opens nothing),
//   4. re-verifies owner, binding generation, DEF hash and the chosen files after the pick and again
//      after the documents load, and only then shows them as native text documents.
// It never writes, saves, reverts, or switches owners, and it never launches another editor.

const fs = require('node:fs');
const path = require('node:path');
const strip = require('./air_destination_strip');
const { exactStateSources } = require('./exact_state_sources');
const { readCharacterAssignments } = require('./character_dependency_model');

// Same code roles the workbench's Code category uses (character_workbenches.categoryFor).
const CODE_ROLE = /^(?:cmd|command|cns|constants|common|st(?:common|\d*))$/i;

function workbench(deps) { return deps.workbench || require('./character_workbenches'); }

// Connected code files of the verified DEF, canonical, de-duplicated, DEF first. Never uses client text.
function connectedCodeFiles(defPath, deps) {
  const wb = workbench(deps);
  // Only the DEF's own direct assignments are needed (same source as profileFromDef, without its project-registry lookups).
  const inventory = readCharacterAssignments(defPath), folder = path.dirname(defPath);
  const profile = { defPath, folder, name: path.basename(folder), assignments: inventory.assignments, files: inventory.files };
  const roleFiles = Object.entries(profile.assignments || {}).filter(([role]) => CODE_ROLE.test(role)).flatMap(([, files]) => files || []);
  let stateFiles = [];
  try { stateFiles = exactStateSources(defPath, fs.readFileSync(defPath, 'utf8')); } catch (_) { /* assignments above still apply */ }
  return { profile, files: wb.groupedCodeFiles(profile, [defPath, ...roleFiles, ...stateFiles]) };
}

const NO_CODE = 'This character DEF has no connected code files that exist on disk.';
const ONLY_DEF = 'This character DEF has no connected code besides the DEF itself. Use the DEF shortcut to open it.';
const DIRTY_DEF = 'The character DEF has unsaved edits, so its saved code assignments may be stale. Save or revert the DEF first (the DEF shortcut still opens it).';

// Refusal reason for a verified route + its connected files, or '' when Code is usable.
// The DEF is listed among the files but is not "code" by itself: with nothing else the Code button has nothing to offer.
function codeRefusal(route, files, deps) {
  if (route.dirty === true) return DIRTY_DEF;
  if (!files.length) return NO_CODE;
  if (!files.some(file => deps.identity(file) !== deps.identity(route.defPath))) return ONLY_DEF;
  return '';
}

// Display-only projection for the page: availability, a count and a reason. No paths, no hashes.
function ownerCodeState(session, deps) { return ownerCodeProjection(session, deps).code; }

async function openOwnerCode(session, message, deps) {
  const api = deps.api;
  const refuse = async reason => { try { await api.window.showWarningMessage('Open Connected Code: ' + reason); } catch (_) { /* nothing else to do */ } return { opened: false, reason }; };
  const plain = message && typeof message === 'object' && (Object.getPrototypeOf(message) === Object.prototype || Object.getPrototypeOf(message) === null);
  const keys = plain ? Object.keys(message) : [];
  // Spoof guard: the request is exactly { type }. Any payload (file name, path, owner, hash, selection) is refused unread.
  if (!plain || keys.length !== 1 || keys[0] !== 'type' || message.type !== strip.OPEN_CODE_MESSAGE) return { opened: false, reason: 'malformed request' };
  const generation = Number(session?.bindingGeneration) || 0;
  const same = (route, base) => route.available && (Number(session.bindingGeneration) || 0) === generation &&
    deps.identity(route.defPath) === deps.identity(base.defPath) && route.defHash === base.defHash;

  const first = strip.ownerDefRoute(session, deps);
  if (!first.available) return refuse(first.reason);
  let inventory;
  try { inventory = connectedCodeFiles(first.defPath, deps); } catch (error) { return refuse('the connected code files could not be read (' + (error?.message || 'unknown error') + ').'); }
  const firstRefusal = codeRefusal(first, inventory.files, deps);
  if (firstRefusal) return refuse(firstRefusal);

  const folder = path.dirname(first.defPath);
  const items = inventory.files.map(filename => {
    const open = (deps.workspace?.textDocuments || []).find(item => !item.isClosed && deps.identity(item.fileName) === deps.identity(filename));
    return { label: path.basename(filename), description: path.relative(folder, filename) || path.basename(filename), detail: open?.isDirty ? 'Unsaved edits stay in the editor' : undefined, filename };
  });
  let picked;
  try {
    picked = await api.window.showQuickPick(items, { title: path.basename(first.defPath) + ' — Connected character code', placeHolder: 'Choose connected code files to open as text', canPickMany: true, matchOnDescription: true });
  } catch (error) { return refuse('the file choice failed (' + (error?.message || 'unknown error') + ').'); }
  if (!Array.isArray(picked) || !picked.length) return { opened: false, cancelled: true, reason: 'cancelled' };
  const chosen = [...new Set(picked.map(item => items.includes(item) ? item.filename : ''))];
  if (chosen.some(filename => !filename)) return refuse('the choice did not match the offered character files, so nothing was opened.');

  // Full re-verification: same owner/generation/DEF hash, DEF still clean (readOwner reads disk, so a dirty DEF makes
  // the saved assignments untrustworthy), and every file in `files` still a valid connected code file of THIS DEF.
  // Returns '' when fine, else the refusal text. `phase` words the message; `shownNote` says what was withheld.
  const verify = (phase, files, note) => {
    if (session.disposed) return 'the viewer was closed ' + phase + ', ' + note;
    const route = strip.ownerDefRoute(session, deps);
    if (!same(route, first)) return 'the character DEF changed ' + phase + ', ' + note;
    if (route.dirty === true) return DIRTY_DEF.replace(/\.$/, '') + ' (it changed ' + phase + '), ' + note;
    let current;
    try { current = connectedCodeFiles(route.defPath, deps).files.map(file => deps.identity(file)); } catch (_) { current = []; }
    if (files.some(filename => !current.includes(deps.identity(filename)))) return 'a chosen file is no longer a connected code file of this character ' + phase + ', ' + note;
    return '';
  };

  // The owner may have been switched/closed or the DEF edited while the picker was open.
  const afterPick = verify('while choosing', chosen, 'so nothing was opened.');
  if (afterPick) return refuse(afterPick);

  const documents = [];
  for (const filename of chosen) {
    let document;
    try { document = await api.workspace.openTextDocument(api.Uri.file(filename)); }
    catch (error) { return refuse(path.basename(filename) + ' could not be opened (' + (error?.message || 'unknown error') + ').'); }
    if (!document || document.isClosed || deps.identity(document.fileName) !== deps.identity(filename)) return refuse('the opened document is not the chosen character file, so nothing was shown.');
    documents.push(document);
    // Owner or candidate list may change during every await: re-check the whole chosen set after each load.
    const afterOpen = verify('while the files were opening', chosen, 'so nothing was shown.');
    if (afterOpen) return refuse(afterOpen);
  }

  const viewColumn = deps.column ? deps.column(session, first.defPath) : undefined;
  for (let index = 0; index < documents.length; index++) {
    // Re-check before EVERY tab (showTextDocument awaits); files already shown stay, later ones are withheld.
    const beforeShow = verify('while the files were opening', chosen.slice(index), index ? 'so the remaining files were not shown.' : 'so nothing was shown.');
    if (beforeShow) return refuse(beforeShow);
    if (documents[index].isClosed) return refuse(path.basename(chosen[index]) + ' was closed before it could be shown; the remaining files were not shown.');
    await api.window.showTextDocument(documents[index], { viewColumn, preserveFocus: index < documents.length - 1, preview: false });
  }
  return { opened: true, files: chosen, dirty: documents.filter(document => document.isDirty === true).length };
}

// ---------------------------------------------------------------------------
// A2d: Navigator. Opens the EXISTING ikemen.codeStructure.openWorkspace with one explicit supported code file
// (ZSS/CNS/Lua) of the verified character, from the same connected-code inventory as Code. The DEF itself and
// unsupported resources are never offered; AIR and the active editor are never passed.
// ---------------------------------------------------------------------------
const NAVIGATOR_EXT = /\.(?:zss|cns|lua)$/i;
const NAVIGATOR_LANGUAGES = ['zss', 'lua', 'ikemen-cns'];
const NAVIGATOR_REGISTERED_EXTENSIONS = new Set(
  require('../package.json').contributes.languages
    .filter(language => NAVIGATOR_LANGUAGES.includes(language.id))
    .flatMap(language => language.extensions || [])
);
const NAVIGATOR_RESOURCE_EXT = /\.(?:def|air|sff|snd|act)$/i;
const NAVIGATOR_COMMAND = 'ikemen.codeStructure.openWorkspace';
const NO_NAVIGATOR = 'This character has no connected ZSS, CNS or Lua file that Code Navigator can open (the DEF and other resources are not supported).';

// Check common files.associations patterns without loading a document. VS Code resolves the actual
// language after selection, including cases where multiple associations apply.
function associationMatches(pattern, file) {
  const source = pattern.replace(/\\/g, '/');
  const text = source.includes('/') ? file.replace(/\\/g, '/') : path.basename(file);
  const expression = source.split(/(\*\*\/|\*\*|\*|\?)/).map(part => {
    if (part === '**/') return '(?:.*/)?';
    if (part === '**') return '.*';
    if (part === '*') return '[^/]*';
    if (part === '?') return '[^/]';
    return part.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return new RegExp('^' + expression + '$', process.platform === 'win32' ? 'i' : '').test(text);
}

// Use the live document language when available, and language registrations or settings for
// unopened files. The host still validates the chosen document before dispatching the command.
function navigatorLanguageSupported(file, deps) {
  const id = deps.identity(file);
  const open = (deps.workspace?.textDocuments || []).find(item => !item.isClosed && deps.identity(item.fileName) === id);
  if (open) return NAVIGATOR_LANGUAGES.includes(open.languageId);
  if (NAVIGATOR_REGISTERED_EXTENSIONS.has(path.extname(file).toLowerCase())) return true;
  let associations;
  try { associations = deps.workspace?.getConfiguration?.('files', deps.api.Uri.file(file))?.get?.('associations'); } catch (_) { associations = undefined; }
  if (!associations || typeof associations !== 'object') return false;
  return Object.entries(associations).some(([pattern, language]) => NAVIGATOR_LANGUAGES.includes(language) && associationMatches(pattern, file));
}

// Probe only the selected file. UTF-16 text can contain NUL bytes in its on-disk encoding.
function readableTextPrefix(file) {
  let handle;
  try {
    handle = fs.openSync(file, 'r');
    const buffer = Buffer.alloc(4096), read = fs.readSync(handle, buffer, 0, buffer.length, 0);
    const bytes = buffer.subarray(0, read);
    if (read >= 2 && bytes.readUInt16LE(0) === 0xfeff) return !bytes.subarray(2, read - read % 2).toString('utf16le').includes('\0');
    if (read >= 2 && bytes.readUInt16BE(0) === 0xfeff) return !bytes.subarray(2, read - read % 2).swap16().toString('utf16le').includes('\0');
    return !bytes.includes(0);
  } catch (_) { return false; } finally { if (handle !== undefined) try { fs.closeSync(handle); } catch (_) { /* nothing to do */ } }
}

// Supported, non-DEF subset of the already-read inventory.
function navigatorFiles(files, defPath, deps, airPath) {
  const defId = deps.identity(defPath);
  const airId = deps.identity(airPath);
  return files.filter(file => {
    const id = deps.identity(file);
    if (id === defId || id === airId || NAVIGATOR_RESOURCE_EXT.test(file)) return false;
    if (NAVIGATOR_EXT.test(file)) return true;
    return navigatorLanguageSupported(file, deps);
  });
}

// One inventory read feeds both display projections (Code and Navigator): no extra synchronous scan per model update.
function ownerCodeProjection(session, deps) {
  const route = strip.ownerDefRoute(session, deps);
  if (!route.available) { const off = { available: false, reason: route.reason }; return { code: off, navigator: { ...off } }; }
  try {
    const { files } = connectedCodeFiles(route.defPath, deps);
    const reason = codeRefusal(route, files, deps);
    const code = reason ? { available: false, reason } : { available: true, label: files.length + (files.length === 1 ? ' file' : ' files') };
    if (route.dirty === true) return { code, navigator: { available: false, reason: DIRTY_DEF } };
    const nav = navigatorFiles(files, route.defPath, deps, session.airPath);
    return { code, navigator: nav.length ? { available: true, label: nav.length + (nav.length === 1 ? ' file' : ' files') } : { available: false, reason: NO_NAVIGATOR } };
  } catch (_) { const off = { available: false, reason: 'The connected code files could not be read.' }; return { code: off, navigator: { ...off } }; }
}

// Only a verified header route can authorize a Navigator open. A URI by itself is
// also used by the native editor and must keep its ordinary open/switch semantics.
const navigatorRequests = new WeakMap();
function consumeNavigatorRequest(request, document) {
  const resolve = navigatorRequests.get(request);
  if (!resolve) throw Error('Reopen Code Navigator from the exact character viewer.');
  navigatorRequests.delete(request);
  return resolve(document);
}
function mintNavigatorRequest(resolve) {
  const request = Object.freeze({});
  navigatorRequests.set(request, resolve);
  return request;
}

// The Navigator files of a DEF as it is on disk now. There is no viewer here, so nothing else is trusted.
function connectedNavigatorFiles(ownerDef, api) {
  const { identity } = require('./viewer_character_owner_choice');
  const deps = { api, workspace: api.workspace, identity };
  return navigatorFiles(connectedCodeFiles(ownerDef, deps).files, ownerDef, deps, '');
}
function navigatorDescriptor(defPath, files) {
  const ownerDef = path.resolve(defPath), root = path.dirname(ownerDef);
  return { type: 'character', key: ownerDef, ownerDef, root, label: path.basename(root), files };
}

// Forward to a Navigator that is closed. The spent request is never reused: the saved DEF, code file and block
// are proven again on disk, and a new one-use request opens the exact file for that DEF.
async function reopenNavigator(point, column, originCurrent) {
  const api = require('vscode'), workspace = require('./code_structure_workspace');
  const exact = () => originCurrent() && !workspace.navigatorPanel() && workspace.headerHistoryCurrent(point);
  if (!exact()) return false;
  const document = await api.workspace.openTextDocument(api.Uri.file(point.filename)), version = document.version;
  if (document.isDirty || !exact()) return false;
  const request = mintNavigatorRequest(opened => {
    if (opened !== document || opened.isClosed || opened.isDirty || opened.version !== version || !exact())
      throw Error('The code file, its character or the current viewer changed before Code Navigator opened.');
    return navigatorDescriptor(point.ownerDef, connectedNavigatorFiles(point.ownerDef, api));
  });
  const opened = await api.commands.executeCommand(NAVIGATOR_COMMAND, api.Uri.file(point.filename),
    { ownerNavigatorRequest: request, headerColumn: column, blockReference: point.reference });
  return opened?.webview ? opened : false;
}

async function openOwnerNavigator(session, message, deps) {
  const api = deps.api;
  const refuse = async reason => { try { await api.window.showWarningMessage('Open Code Navigator: ' + reason); } catch (_) { /* nothing else to do */ } return { opened: false, reason }; };
  const plain = message && typeof message === 'object' && (Object.getPrototypeOf(message) === Object.prototype || Object.getPrototypeOf(message) === null);
  const keys = plain ? Object.keys(message) : [];
  // Spoof guard: exactly { type }. Any payload (file, path, owner, hash, selection) is refused unread.
  const mode = plain && keys.length === 1 && keys[0] === 'type' && Object.hasOwn(strip.NAVIGATOR_PLACEMENT, message.type)
    ? strip.NAVIGATOR_PLACEMENT[message.type] : '';
  if (!mode) return { opened: false, reason: 'malformed request' };
  const generation = Number(session?.bindingGeneration) || 0;
  const same = (route, base) => route.available && (Number(session.bindingGeneration) || 0) === generation &&
    deps.identity(route.defPath) === deps.identity(base.defPath) && route.defHash === base.defHash;

  const panel = session?.panel, column = panel?.viewColumn;
  const currentPanel = () => !panel || (session.panel === panel && panel.active === true &&
    panel.visible !== false && panel.viewColumn === column);
  if (!currentPanel()) return refuse('the originating viewer is no longer active.');
  const first = strip.ownerDefRoute(session, deps);
  if (!first.available) return refuse(first.reason);
  if (first.dirty === true) return refuse(DIRTY_DEF);
  let candidates;
  try { candidates = navigatorFiles(connectedCodeFiles(first.defPath, deps).files, first.defPath, deps, session.airPath); }
  catch (error) { return refuse('the connected code files could not be read (' + (error?.message || 'unknown error') + ').'); }
  if (!candidates.length) return refuse(NO_NAVIGATOR);

  // Fresh owner / generation / DEF hash / clean DEF / chosen file still a supported connected file of THIS DEF.
  const verify = (phase, filename) => {
    if (session.disposed) return 'the viewer was closed ' + phase + ', so nothing was opened.';
    if (!currentPanel()) return 'the originating viewer lost focus or moved ' + phase + ', so nothing was opened.';
    const route = strip.ownerDefRoute(session, deps);
    if (!same(route, first)) return 'the character DEF changed ' + phase + ', so nothing was opened.';
    if (route.dirty === true) return DIRTY_DEF.replace(/\.$/, '') + ' (it changed ' + phase + '), so nothing was opened.';
    let current;
    try { current = navigatorFiles(connectedCodeFiles(route.defPath, deps).files, route.defPath, deps, session.airPath).map(file => deps.identity(file)); } catch (_) { current = []; }
    if (!current.includes(deps.identity(filename))) return 'the chosen file is no longer a connected code file of this character ' + phase + ', so nothing was opened.';
    return '';
  };

  let chosen = candidates[0];
  if (candidates.length > 1) {
    const folder = path.dirname(first.defPath);
    const items = candidates.map(filename => {
      const open = (deps.workspace?.textDocuments || []).find(item => !item.isClosed && deps.identity(item.fileName) === deps.identity(filename));
      return { label: path.basename(filename), description: path.relative(folder, filename) || path.basename(filename), detail: open?.isDirty ? 'Unsaved edits stay in the editor' : undefined, filename };
    });
    let picked;
    try { picked = await api.window.showQuickPick(items, { title: path.basename(first.defPath) + ' — Code Navigator file', placeHolder: 'Choose the code file to open in Code Navigator', matchOnDescription: true }); }
    catch (error) { return refuse('the file choice failed (' + (error?.message || 'unknown error') + ').'); }
    if (picked === undefined || picked === null || (Array.isArray(picked) && !picked.length)) return { opened: false, cancelled: true, reason: 'cancelled' };
    if (Array.isArray(picked) || !items.includes(picked)) return refuse('the choice did not match the offered character files, so nothing was opened.');
    chosen = picked.filename;
  }
  const afterPick = verify('while choosing', chosen);
  if (afterPick) return refuse(afterPick);
  const unreadable = path.basename(chosen) + ' is unreadable or appears to contain binary data, so Code Navigator was not opened.';
  if (!readableTextPrefix(chosen)) return refuse(unreadable);

  let document;
  try { document = await api.workspace.openTextDocument(api.Uri.file(chosen)); }
  catch (error) { return refuse(path.basename(chosen) + ' could not be opened (' + (error?.message || 'unknown error') + ').'); }
  if (!document || document.isClosed || deps.identity(document.fileName) !== deps.identity(chosen)) return refuse('the opened document is not the chosen character file, so nothing was opened.');
  if (!(NAVIGATOR_EXT.test(document.fileName) || NAVIGATOR_LANGUAGES.includes(document.languageId))) return refuse(path.basename(chosen) + ' is not a ZSS, CNS or Lua file, so Code Navigator was not opened.');
  const afterLoad = verify('while the file was opening', chosen);
  if (afterLoad) return refuse(afterLoad);
  if (!readableTextPrefix(chosen) || document.getText().includes('\0')) return refuse(unreadable);

  // Exactly one explicit URI. Never the AIR, never the active editor. The existing command owns the rest.
  try {
    if (!panel) {
      if (mode !== 'here') return refuse('this placement needs the exact character viewer.');
      await api.commands.executeCommand(NAVIGATOR_COMMAND, api.Uri.file(chosen));
    } else {
      const version = document.version, ownerDef = path.resolve(first.defPath);
      const open = headerColumn => {
        const request = mintNavigatorRequest(opened => {
          const changed = verify('before opening Code Navigator', chosen);
          if (changed) throw Error(changed);
          if (opened !== document || opened.isClosed || opened.version !== version || deps.identity(opened.fileName) !== deps.identity(chosen))
            throw Error('The selected code document changed before opening Code Navigator.');
          return navigatorDescriptor(ownerDef, navigatorFiles(connectedCodeFiles(ownerDef, deps).files, ownerDef, deps, session.airPath));
        });
        return api.commands.executeCommand(NAVIGATOR_COMMAND, api.Uri.file(chosen),
          { ownerNavigatorRequest: request, ...(headerColumn === undefined ? {} : { headerColumn }) });
      };
      const opened = await require('./viewer_navigation').openNavigator(panel, mode, { ownerDef, document }, open);
      if (!opened?.webview) return { opened: false, reason: 'the current viewer and Code Navigator were kept as they were.' };
    }
  } catch (error) { return refuse('Code Navigator could not be opened (' + (error?.message || 'unknown error') + ').'); }
  return { opened: true, file: chosen, dirty: document.isDirty === true };
}

module.exports = { consumeNavigatorRequest, reopenNavigator, connectedNavigatorFiles, connectedCodeFiles, ownerCodeState, ownerCodeProjection, openOwnerCode, openOwnerNavigator, navigatorFiles, CODE_ROLE, NAVIGATOR_COMMAND };
