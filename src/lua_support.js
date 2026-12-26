'use strict';

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const { transactionalWrite, optionsFromConfig } = require('./mutation_safety');

const LUA_EXTENSION_ID = 'sumneko.lua';
const {luaDefinitionsContent,targetLabel,DEFINITIONS_MARKER}=require('./lua_target_catalog');

function activeWorkspaceFolder() {
  const uri = vscode.window.activeTextEditor?.document?.uri;
  return (uri && vscode.workspace.getWorkspaceFolder(uri)) || vscode.workspace.workspaceFolders?.[0] || null;
}

function targetFor(folder) {
  return path.join(folder.uri.fsPath, '.ikemen-tools', 'luals', 'ikemen-1.0.lua');
}

// The project folder to write, and the document whose engine target describes it.
// A document outside that folder never lends it a target.
function selectedProject() {
  const folder = activeWorkspaceFolder();
  if (!folder || folder.uri.scheme !== 'file') return null;
  const active = vscode.window.activeTextEditor?.document?.uri;
  const owner = active && vscode.workspace.getWorkspaceFolder(active);
  const uri = owner && owner.uri.toString() === folder.uri.toString() ? active : folder.uri;
  return { folder, uri, key: JSON.stringify([folder.uri.toString(), uri.toString()]) };
}

// Files written by an earlier version declare functions that newer builds removed.
function needsRefresh(target) {
  try { return !fs.readFileSync(target, 'utf8').includes(DEFINITIONS_MARKER); } catch (_) { return false; }
}

async function installDefinitions(context,getCapabilities=()=>({})) {
  const selection = selectedProject();
  if (!selection) return vscode.window.showWarningMessage('Open the IKEMEN project folder before installing its Lua definitions.');
  const { folder } = selection;
  const source = vscode.Uri.joinPath(context.extensionUri, 'data', 'luals', 'ikemen-1.0.lua').fsPath;
  const capabilities=getCapabilities(selection.uri);
  const label=targetLabel(capabilities);
  const target = targetFor(folder);
  const exists = fs.existsSync(target);
  const answer = await vscode.window.showWarningMessage(
    `${exists ? 'Refresh' : 'Install'} IKEMEN Lua definitions for ${folder.name} · target ${label}?`,
    { modal: true, detail: `Writes only ${target}. LuaLS applies these globals to the whole workspace, so only declarations shared by Stable 1.0 and the current Nightly are active. Removed or differing functions are commented out, and Nightly details are inert reference comments. IKEMaker completion, hover and signatures still follow each file’s build. Definitions installed earlier are not changed until you refresh them. The file is LuaLS metadata and is never loaded by IKEMEN.` },
    exists ? 'Refresh Definitions' : 'Install Definitions'
  );
  if (!answer) return;
  const now = selectedProject();
  if (!now || now.key !== selection.key || !(vscode.workspace.workspaceFolders || []).some(item => item.uri.toString() === folder.uri.toString())) {
    return vscode.window.showWarningMessage('The selected project or document changed. Nothing was written; run the command again.');
  }
  const current=getCapabilities(selection.uri);
  if(require('./capability_fingerprint').capabilityFingerprint(current)!==require('./capability_fingerprint').capabilityFingerprint(capabilities)||targetLabel(current)!==label)return vscode.window.showWarningMessage('The project engine target changed. Refresh definitions again for the current target.');
  const content = luaDefinitionsContent(fs.readFileSync(source, 'utf8'),current);
  transactionalWrite(fs, target, content, optionsFromConfig(vscode, target, 'luals-definitions', { journalRoot: folder.uri.fsPath, backup: true }));
  const document = await vscode.workspace.openTextDocument(vscode.Uri.file(target));
  await vscode.window.showTextDocument(document, { preview: true, preserveFocus: true });
  vscode.window.showInformationMessage(`Shared IKEMEN definitions are ready for Lua Language Server. Functions that differ between builds are supplied by IKEMaker assistance for each file’s target.`);
}

async function showStatus(context,getCapabilities=()=>({})) {
  const extension = vscode.extensions.getExtension(LUA_EXTENSION_ID);
  const folder = activeWorkspaceFolder();
  const target = folder?.uri?.scheme === 'file' ? targetFor(folder) : null;
  const definitions = Boolean(target && fs.existsSync(target));
  const legacy = definitions && needsRefresh(target);
  const actions = [];
  if (!extension) actions.push('Show Lua Language Server');
  if (folder) actions.push(definitions ? 'Refresh Project Definitions' : 'Install Project Definitions');
  const selected = await vscode.window.showInformationMessage(
    `Lua authoring: Lua Language Server ${extension ? `installed (${extension.packageJSON.version})` : 'not installed'}; IKEMEN project definitions ${definitions ? 'installed' : 'not installed'}.${legacy ? ' They are from an earlier version and may declare functions newer builds removed: choose Refresh Project Definitions. Nothing changes until you do.' : ''}`,
    ...actions
  );
  if (selected === 'Show Lua Language Server') return vscode.commands.executeCommand('workbench.extensions.search', `@id:${LUA_EXTENSION_ID}`);
  if (selected && selected.includes('Project Definitions')) return installDefinitions(context,getCapabilities);
}

function registerLuaSupport(context,getCapabilities=()=>({})) {
  context.subscriptions.push(
    vscode.commands.registerCommand('ikemen.luaSupport.status', () => showStatus(context,getCapabilities)),
    vscode.commands.registerCommand('ikemen.luaSupport.installDefinitions', () => installDefinitions(context,getCapabilities))
  );
}

module.exports = { registerLuaSupport, LUA_EXTENSION_ID, targetFor };
