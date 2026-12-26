'use strict';

// A header button is a launcher. When the viewer has no file for it, the button opens that workspace's own start page,
// or Home at the matching entry with its real New and Open. Nothing is guessed, replaced or written here.
const MESSAGE = 'ikemaker.header.landing';
const PLACES = Object.freeze({
  project: { command: 'ikemen.projectManager.open' }, run: { command: 'ikemen.launchGame' }, stage: { command: 'ikemen.stage.openStart' },
  def: { entry: 'def' }, cmd: { entry: 'commands' }, sff: { entry: 'sprites' }, air: { entry: 'animations' }, snd: { entry: 'sounds' }, code: { entry: 'code' },
  palettes: { entry: 'palettes' }, navigator: { entry: 'structure' }, resources: { entry: 'character' }, browser: {}
});
// The same places by the slot name of the shared icon row.
const SLOTS = Object.freeze({ project: 'project', stage: 'stage', sprites: 'sff', animations: 'air', commands: 'cmd', states: 'code', sounds: 'snd',
  palettes: 'palettes', 'code-structure': 'navigator', 'viewer-browser': 'browser', 'connected-resources': 'resources', run: 'run' });
const HINT = 'Click to open or create one.';

const plain = value => Boolean(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function valid(message) {
  return plain(message) && message.type === MESSAGE && Object.keys(message).sort().join('|') === 'place|reason|type' &&
    Object.hasOwn(PLACES, message.place) && typeof message.reason === 'string' && message.reason.length <= 400;
}
async function open(vscode, place, reason = '') {
  const target = PLACES[place];
  if (!target) return false;
  if (target.command) return vscode.commands.executeCommand(target.command);
  return vscode.commands.executeCommand('ikemen.openHome', { entry: target.entry || '', reason });
}
const busy = new WeakSet();
// Every viewer page passes its messages here first; only a focused page may open something.
function receive(panel, message) {
  if (!valid(message) || panel.active === false || panel.visible === false || busy.has(panel)) return;
  const vscode = require('vscode');
  busy.add(panel);
  // Run in the screenpack editor means that screenpack; when that is not possible, setup opens and nothing else is started.
  const go = message.place === 'run' && panel.viewType === 'ikemenUiWorkspace'
    ? () => vscode.commands.executeCommand('ikemen.quickLaunch.openSetup', 'installations', undefined, { notice: message.reason })
    : () => open(vscode, message.place, message.reason);
  Promise.resolve().then(go)
    .catch(error => vscode.window.showWarningMessage('That page could not be opened: ' + error.message))
    .finally(() => setTimeout(() => busy.delete(panel), 500)); // the second half of a double click
}
module.exports = { MESSAGE, PLACES, SLOTS, HINT, valid, open, receive };
