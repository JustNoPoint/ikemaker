'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { detectCapabilities } = require('./platform_capabilities');

const MESSAGE = 'ikemaker.viewer.runOption';
const routes = Object.freeze({
  // Setup is always open to look at and change; starting IKEMEN keeps its own checks.
  installations: { command: 'ikemen.quickLaunch.openSetup', mode: 'installations', screen: true },
  setup: { command: 'ikemen.quickLaunch.openSetup', mode: 'versus', screen: true },
  trainingSetup: { command: 'ikemen.launchTrainingConfigured', game: true, launch: true },
  defaultCharacter: { command: 'ikemen.setDefaultTrainingCharacter', game: true },
  defaultStage: { command: 'ikemen.setDefaultTrainingStage', game: true },
  controls: { command: 'ikemen.openControls', game: true, config: true },
  launcherSettings: { command: 'ikemen.openLauncherSettings', settings: true },
  retryLoad: { command: 'ikemen.reviewRetryLoadOnError', game: true },
  meter: { command: 'ikemen.openIKeMeter', launch: true },
  miner: { command: 'ikemen.switchToIkeMiner', extension: 'justnopoint.ikeminer' }
});

const menu = Object.freeze([
  { label: 'Launch IKEMEN', slot: 'run', shortcutCommand: 'ikemen.launchGame' },
  { label: 'Infinite Quick VS Mirror', slot: 'versus', shortcutCommand: 'ikemen.launchMirrorCurrent' },
  { label: 'Training Mirror Match', slot: 'training', shortcutCommand: 'ikemen.launchTrainingCurrent' },
  { label: 'Restart / Apply Changes', slot: 'restart' },
  { label: 'IKEMEN Installations…', action: 'installations' },
  { heading: 'Match setup' },
  { label: 'Quick VS / Training Setup…', action: 'setup' },
  { label: 'Configure & Launch Training…', action: 'trainingSetup' },
  { label: 'Set Default Training Character…', action: 'defaultCharacter' },
  { label: 'Set Default Training Stage…', action: 'defaultStage' },
  { heading: 'Settings' },
  { label: 'Game Controls…', action: 'controls' },
  { label: 'Launcher Settings…', action: 'launcherSettings' },
  { label: 'Review Retry Load on Error…', action: 'retryLoad' },
  { heading: 'Companions' },
  { label: 'Open IKeMeter', action: 'meter' },
  { label: 'Open IKeMiner', action: 'miner' }
]);

function menuItems() {
  const keybindings = require('../package.json').contributes.keybindings;
  return menu.map(({ shortcutCommand, ...item }) => {
    const key = keybindings.find(binding => binding.command === shortcutCommand)?.key;
    if (key) item.shortcut = key.split('+').map(part => /^f\d+$/.test(part) ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)).join('+');
    return item;
  });
}

function contextReason(context) {
  if (!context?.binding || context.unavailable || context.disposed || context.active === false ||
      context.transferPinned || !path.isAbsolute(context.filename || '')) return 'Focus the current available viewer to use this option.';
  return '';
}

function state(context, vscode, services = {}) {
  const unavailable = contextReason(context);
  const desktop = vscode.UIKind?.Web === undefined || vscode.env?.uiKind !== vscode.UIKind.Web;
  const local = desktop && !vscode.env?.remoteName && !(vscode.workspace.workspaceFolders || []).some(folder => folder.uri?.scheme !== 'file');
  const trusted = vscode.workspace.isTrusted === true;
  const capabilities = detectCapabilities({ uiKind: desktop ? 'desktop' : 'web', platform: services.platform || process.platform, environment: process.env });
  const fileSystem = services.fs || fs;
  let root = '';
  if (!unavailable && local && trusted) {
    try {
      const findRoot = services.findGameRoot || require('./ikemen_hub').findGameRoot;
      if (fileSystem.statSync(context.filename).isFile()) root = findRoot(context.filename);
    } catch { /* An unreadable viewer source cannot establish a game root. */ }
  }
  const statuses = Object.fromEntries(Object.entries(routes).map(([id, route]) => {
    let reason = unavailable;
    if (!reason && route.screen) reason = local && capabilities.ikemenLaunch ? '' : 'This option requires the supported local Windows host.';
    else if (!reason && !route.settings) {
      if (!local || !trusted) reason = 'This option requires a trusted local desktop workspace.';
      else if (route.launch && !capabilities.ikemenLaunch) reason = 'This option requires the supported local Windows host.';
      else if (route.game && !root) reason = 'No IKEMEN game root could be verified for this viewer’s source file.';
      else if (route.config && !fileSystem.existsSync(path.join(root, 'save', 'config.ini'))) reason = 'This game has no save/config.ini controls file.';
      else if (route.extension && !vscode.extensions?.getExtension?.(route.extension)) reason = 'IKeMiner is not installed or enabled.';
    }
    return [id, reason];
  }));
  return { binding: context?.binding || '', reasons: statuses };
}

async function handle(message, context, vscode, services = {}) {
  if (!message || typeof message !== 'object') return false;
  const prototype = Object.getPrototypeOf(message);
  if ((prototype !== Object.prototype && prototype !== null) ||
      Object.keys(message).sort().join('|') !== 'action|binding|type' || message.type !== MESSAGE ||
      typeof message.action !== 'string' || !Object.hasOwn(routes, message.action)) return false;
  if (!context?.binding || message.binding !== context.binding) return false;
  const current = state(context, vscode, services), reason = current.reasons[message.action];
  if (reason) {
    await vscode.window.showInformationMessage(reason);
    return false;
  }
  const route = routes[message.action], seed = vscode.Uri.file(context.filename);
  if (route.mode) await vscode.commands.executeCommand(route.command, route.mode, seed);
  else if (route.game || message.action === 'meter') await vscode.commands.executeCommand(route.command, seed);
  else await vscode.commands.executeCommand(route.command);
  return true;
}

module.exports = { MESSAGE, menuItems, state, handle };
