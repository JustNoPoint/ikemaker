'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { ownerDefRoute } = require('./air_destination_strip');
const { parseDef, sections, unquote, value } = require('./def_model');
const { assignedPath } = require('./character_dependency_model');
const { parseMovelistAssignments } = require('./command_movelist_model');
const { hash } = require('./mutation_safety');

const PLACEMENT = Object.freeze({ command: 'here', commandBeside: 'beside', commandTab: 'tab', commandWindow: 'window' });
const options = Object.freeze([...Object.keys(PLACEMENT), 'commandText']);
const NO_COMMAND = 'This character DEF has no readable assigned CMD file.';
const DIRTY_DEF = 'Save or revert the selected character DEF before opening its commands.';
const TEXT_PROBE_BYTES = 4096;
const NON_TEXT_CONTROL = /[\x00-\x08\x0b\x0e-\x1f\x7f]/;

const fileId = stat => stat.ino ? `${stat.dev}:${stat.ino}` : '';
const stampOf = stat => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');

function readablePrefix(handle) {
  const buffer = Buffer.alloc(TEXT_PROBE_BYTES);
  const bytes = buffer.subarray(0, fs.readSync(handle, buffer, 0, buffer.length, 0));
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return !NON_TEXT_CONTROL.test(bytes.subarray(2, bytes.length & ~1).toString('utf16le'));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return !NON_TEXT_CONTROL.test(bytes.subarray(2, bytes.length & ~1).swap16().toString('utf16le'));
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return false;
  return !NON_TEXT_CONTROL.test(bytes.toString('latin1'));
}

function assignedFile(filename, excluded, identity) {
  if (!filename) return null;
  let handle;
  try {
    const canonical = fs.realpathSync(filename), stat = fs.statSync(canonical, { bigint: true });
    if (!stat.isFile() || identity(filename) !== identity(canonical) ||
        excluded.paths.has(identity(canonical)) || excluded.fileIds.has(fileId(stat))) return null;
    const stamp = stampOf(stat);
    handle = fs.openSync(canonical, 'r');
    if (stampOf(fs.fstatSync(handle, { bigint: true })) !== stamp ||
        !readablePrefix(handle) || stampOf(fs.fstatSync(handle, { bigint: true })) !== stamp) return null;
    return { filename: canonical, stamp };
  } catch (_) { return null; }
  finally { if (handle !== undefined) fs.closeSync(handle); }
}

function inspect(session, deps) {
  const off = reason => ({ commandReason: reason, textReason: reason });
  const owner = ownerDefRoute(session, deps);
  if (!owner.available) return off(owner.reason);
  if (owner.dirty) return off(DIRTY_DEF);
  const ownedFiles = [session.airPath, session.sffPath, owner.defPath].filter(Boolean);
  const excluded = { paths: new Set(ownedFiles.map(file => deps.identity(file))), fileIds: new Set() };
  for (const file of ownedFiles) {
    try {
      const id = fileId(fs.statSync(file, { bigint: true }));
      if (id) excluded.fileIds.add(id);
    } catch (_) { /* The exact lexical path is still excluded if the file has gone away. */ }
  }
  try {
    const bytes = fs.readFileSync(owner.defPath);
    if (hash(bytes) !== owner.defHash) return off('The selected character DEF changed. Reopen its AIR Viewer.');
    const text = bytes.toString('utf8'), files = sections(parseDef(text, owner.defPath), 'files');
    const assigned = new Map();
    let commandAssignments = 0;
    for (const section of files) for (const entry of section.entries || []) {
      if (entry.normalized !== 'cmd') continue;
      commandAssignments++;
      const filename = assignedPath(owner.defPath, entry.value, 'cmd');
      const file = assignedFile(filename, excluded, deps.identity);
      if (file) assigned.set(deps.identity(file.filename), file);
    }
    const raw = unquote(String(value(files[0], 'cmd', '') || '').trim());
    const workspaceCmd = raw && assigned.has(deps.identity(path.resolve(path.dirname(owner.defPath), raw)));
    const movelist = parseMovelistAssignments(text, owner.defPath).some(item => assignedFile(item.resolved, excluded, deps.identity));
    return {
      owner, files: [...assigned.values()], textReason: assigned.size ? '' : NO_COMMAND,
      headerCmd: workspaceCmd && commandAssignments === 1 && path.extname(raw).toLowerCase() === '.cmd',
      commandReason: (raw ? workspaceCmd : movelist) ? '' : 'This character DEF has no CMD or movelist that the Commands workspace can open.'
    };
  } catch (_) { return off('The selected character DEF and its command assignments could not be read.'); }
}

function state(session, deps) {
  const { commandReason, textReason, headerCmd } = inspect(session, deps);
  const placement = commandReason || (headerCmd ? '' : 'Choose a single assigned CMD to use this placement.');
  return { command: commandReason, commandText: textReason,
    commandBeside: placement, commandTab: placement, commandWindow: placement };
}

async function open(session, option, deps, isCurrent) {
  const nativeText = option === 'commandText';
  const tool = option === 'commandTool';
  if (!tool && !options.includes(option)) return false;
  const key = nativeText ? 'textReason' : 'commandReason';
  const first = inspect(session, deps), api = deps.api;
  if (first[key]) throw new Error(first[key]);
  const current = () => {
    if (!isCurrent()) return null;
    const route = inspect(session, deps);
    return !route[key] && route.owner.defHash === first.owner.defHash &&
      deps.identity(route.owner.defPath) === deps.identity(first.owner.defPath) ? route : null;
  };
  if (!current()) throw new Error('The AIR or character DEF changed before opening its commands.');
  if (!nativeText) {
    const mode = PLACEMENT[option];
    const source = session.panel, origin = source?.viewColumn;
    const place = !tool && first.headerCmd && source?.webview && Number.isInteger(origin) && origin > 0;
    if (!tool && mode !== 'here' && !place) throw Error('Open a single assigned CMD through its exact character viewer first.');
    const openEditor = () => api.commands.executeCommand('ikemen.commandMovelist.openEditor', api.Uri.file(first.owner.defPath), {
      suppressSourceSelection: true, headerNavigation: true,
      ...(place ? { headerColumn: mode === 'beside' ? api.ViewColumn.Beside : origin } : {}),
      exactOwnerGuard: () => {
        const route = current();
        return Boolean(route && (!place || (source.active && source.visible !== false && source.viewColumn === origin)) &&
          first.files.length === route.files.length && first.files.every((file,index) =>
          file.stamp === route.files[index].stamp && deps.identity(file.filename) === deps.identity(route.files[index].filename)));
      }
    });
    if (!place) return openEditor();
    return require('./viewer_navigation').switchAsset(source, mode, openEditor, false, true);
  }
  const entries = first.files.map(file => ({ ...file, label: path.basename(file.filename),
    description: path.relative(path.dirname(first.owner.defPath), file.filename) }));
  const chosen = entries.length === 1 ? entries[0] : await api.window.showQuickPick(entries, {
    title: path.basename(first.owner.defPath) + ' — Open assigned CMD as text', matchOnDescription: true
  });
  if (!chosen) return false;
  const unchanged = () => entries.includes(chosen) && current()?.files.some(file =>
    deps.identity(file.filename) === deps.identity(chosen.filename) && file.stamp === chosen.stamp);
  if (!unchanged()) throw new Error('The selected CMD assignment changed while choosing. Nothing was opened.');
  const document = await api.workspace.openTextDocument(api.Uri.file(chosen.filename));
  if (!document || document.isClosed || deps.identity(document.fileName) !== deps.identity(chosen.filename) || !unchanged()) {
    throw new Error('The selected CMD file or its owner changed while opening. Nothing was shown.');
  }
  if (NON_TEXT_CONTROL.test(document.getText().slice(0, TEXT_PROBE_BYTES))) throw new Error('The assigned CMD is not a readable text file.');
  await api.window.showTextDocument(document, {
    viewColumn: deps.column(session, chosen.filename), preserveFocus: false, preview: false
  });
  return true;
}

module.exports = { options, state, open };
