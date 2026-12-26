'use strict';
const CATALOG = require('../data/stage-def-catalog.json');
const { openStageReference } = require('./stage_reference_picker');
const CATEGORIES = ['Trigger', 'State controller', 'Lua'];
exports.openReference = function ({ vscode, panel, tree, key, assertOwner }) {
  if (!panel || !panel.active) throw new Error('Return to the Text Editor before opening a Stage reference.');
  assertOwner();
  const node = tree.resolve(key);
  if (!(node instanceof vscode.TreeItem) || (node.nodeType !== 'stageAuthoringEntry' && node.nodeType !== 'stageAttachedReference')) throw new Error('Row is not a trusted stage reference TreeItem.');
  const cmd = node.command;
  if (!cmd || cmd.command !== 'ikemen.stage.openReference' || !Array.isArray(cmd.arguments) || cmd.arguments.length !== 1) throw new Error('Row lacks the trusted ikemen.stage.openReference command with exactly one argument.');
  const selection = cmd.arguments[0];
  if (node.nodeType === 'stageAuthoringEntry') {
    const catalog = selection && selection.catalog, index = selection && selection.index;
    if ((catalog !== 'types' && catalog !== 'entries') || !Number.isInteger(index) || index < 0 || (CATALOG[catalog] || [])[index] !== node.entry) throw new Error('Authoring selection does not match the stage definition catalog entry.');
  } else if (!CATEGORIES.includes(node.category) || selection?.category !== node.category || Object.keys(selection).length !== 1) throw new Error('Attached reference category must be exactly Trigger, State controller, or Lua.');
  const validOwner = () => { try { assertOwner(); return true; } catch (err) { return false; } };
  const current = () => {
    try {
      if (!panel.active || !validOwner()) return false;
      const resolved = tree.resolve(key);
      return resolved === node;
    } catch (err) { return false; }
  };
  return openStageReference(vscode, current, { originPanel: panel, isReturnOwnerCurrent: validOwner, returnToText: true }, selection);
};
