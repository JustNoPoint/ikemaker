'use strict';

// "Open side by side" and "Open in new window" move the active editor, so they exist only for
// commands that open a viewer or document. The capability is this list, never a label or a title.
const VALUES = Object.freeze(['beside', 'window']);

// Universal and destination slots that open something of their own.
const SLOTS = Object.freeze([
  'open', 'text-source', 'connected-resources', 'project', 'stage', 'sprites', 'animations',
  'commands', 'states', 'sounds', 'palettes', 'code-structure', 'viewer-browser', 'help'
]);
// Menu actions that navigate to another viewer.
const ACTIONS = Object.freeze(['source', 'sff', 'air', 'snd', 'related', 'pinned', 'used-by', 'compare']);
// Menu commands that open a viewer, workspace or document.
const COMMANDS = Object.freeze([
  'air.browseLists', 'air.openActionLog', 'air.openAnimationPreview',
  'ikemen.air.openSelectedAnimationReference', 'ikemen.animationStandards.open', 'ikemen.artistIntake.open', 'ikemen.assets.open',
  'ikemen.authoringBridge.openGuide', 'ikemen.authoringBrowser.open', 'ikemen.authoringWorkspace.open', 'ikemen.character.open',
  'ikemen.characterDependencies.open', 'ikemen.characterHealth.open', 'ikemen.cnsConverter.open', 'ikemen.codeStructure.openWorkspace',
  'ikemen.commandMovelist.openEditor', 'ikemen.context.openRegistry', 'ikemen.def.openVisualWorkspace', 'ikemen.docs.openOffline',
  'ikemen.engineRegistry.open', 'ikemen.explodComposer.open', 'ikemen.fontLab.open', 'ikemen.help.credits', 'ikemen.help.open',
  'ikemen.helperLab.open', 'ikemen.hitDef.openEditor', 'ikemen.maps.openBrowser', 'ikemen.menuModes.openCreator',
  'ikemen.menuModes.openPlayer', 'ikemen.moveConstants.open', 'ikemen.moveLab.open', 'ikemen.mutations.openHistory',
  'ikemen.navigation.openDefinition', 'ikemen.openHome', 'ikemen.openMobileFeatureMatrix', 'ikemen.palette.openWorkspace',
  'ikemen.paletteImport.open', 'ikemen.paletteOrganizer.open', 'ikemen.palettePlayer.open', 'ikemen.positionCamera.open',
  'ikemen.productionWorkflow.open', 'ikemen.productionWorkflow.openGuide', 'ikemen.projectBible.open', 'ikemen.projectManager.open',
  'ikemen.relatedWork.open', 'ikemen.selectDef.openLayoutBuilder', 'ikemen.selectDef.openWorkspace', 'ikemen.shader.openWorkshop',
  'ikemen.stage.openCode', 'ikemen.stage.openWorkspace', 'ikemen.storyDialogue.openCreator', 'ikemen.storyDialogue.openPlayer',
  'ikemen.storyboard.open', 'ikemen.testSessions.open', 'ikemen.throwCreator.openGuide', 'ikemen.trajectory.openAssist',
  'ikemen.ui.openWorkspace', 'ikemen.video.openConversion', 'ikemen.viewerCode.open', 'ikemen.visualBrowser.open',
  'ikemen.workbench.open', 'ikemen.zssLearning.open',
  'sff.browseLists', 'sff.openAssembly', 'sff.openBrowser', 'sff.openCreator', 'sff.openSprMakerText', 'sff.openViewer',
  'snd.browseLists', 'snd.openMakerText', 'snd.openViewer',
  'zss.openControllers', 'zss.openPalFxEditor', 'zss.openProjectData'
]);

// The editor types each target creates. A move needs one of these exact types; anything else stays put.
const VIEWERS = Object.freeze({
  ikemenSffViewer: ['sprites', 'sff', 'sff.openViewer'],
  ikemenSffBrowser: ['sff.openBrowser', 'sff.browseLists', 'viewer-browser'],
  ikemenSffCreator: ['sff.openCreator'], ikemenSffAssembly: ['sff.openAssembly'],
  ikemenAirWorkspace: ['animations', 'air', 'air.openAnimationPreview', 'ikemen.air.openSelectedAnimationReference'],
  ikemenAirDockingExperimental: ['air.browseLists', 'viewer-browser'],
  ikemenSndViewer: ['sounds', 'snd', 'snd.openViewer'],
  ikemenSndBrowser: ['snd.browseLists', 'viewer-browser'],
  ikemenPaletteWorkspace: ['palettes', 'ikemen.palette.openWorkspace'], ikemenPaletteCompanion: ['viewer-browser'],
  ikemenProjectManager: ['project', 'ikemen.projectManager.open', 'ikemen.engineRegistry.open'],
  ikemenStageWorkspace: ['stage', 'ikemen.stage.openWorkspace'],
  ikemenUiWorkspace: ['ikemen.ui.openWorkspace'],
  ikemenCommandMovelist: ['commands', 'ikemen.commandMovelist.openEditor'],
  'ikemen.codeStructure': ['code-structure', 'ikemen.codeStructure.openWorkspace'],
  'ikemen.help': ['help', 'ikemen.help.open', 'ikemen.help.credits'],
  ikemenCharacterDependencies: ['connected-resources', 'ikemen.characterDependencies.open'],
  ikemenCharacterHealth: ['ikemen.characterHealth.open'], ikemenFontLab: ['ikemen.fontLab.open'],
  ikemenPinnedSources: ['pinned'], ikemenUsedBy: ['used-by'], ikemenComparison: ['compare'],
  ikemenArtistIntake: ['ikemen.artistIntake.open'],
  ikemenAuthoringBrowser: ['ikemen.authoringBrowser.open'], ikemenAuthoringWorkspace: ['ikemen.authoringWorkspace.open'],
  ikemenCnsConverter: ['ikemen.cnsConverter.open'], ikemenSpatialComposer: ['ikemen.explodComposer.open'],
  ikemenHelperLab: ['ikemen.helperLab.open'], ikemenHitDefEditor: ['ikemen.hitDef.openEditor'],
  ikemenMapRegistry: ['ikemen.maps.openBrowser'],
  ikemenMenuModesWorkspace: ['ikemen.menuModes.openCreator', 'ikemen.menuModes.openPlayer'],
  ikemenMoveConstants: ['ikemen.moveConstants.open'], ikemenMoveLab: ['ikemen.moveLab.open'],
  ikemenMutationRecovery: ['ikemen.mutations.openHistory'], ikemenHome: ['ikemen.openHome'],
  ikemenProductionWorkflow: ['ikemen.productionWorkflow.open', 'ikemen.productionWorkflow.openGuide'],
  ikemenProjectBible: ['ikemen.projectBible.open'],
  ikemenSelectDefWorkspace: ['ikemen.selectDef.openWorkspace', 'ikemen.selectDef.openLayoutBuilder'],
  ikemenShaderWorkshop: ['ikemen.shader.openWorkshop'],
  ikemenStoryDialogueWorkspace: ['ikemen.storyDialogue.openCreator', 'ikemen.storyDialogue.openPlayer'],
  ikemenStoryboardWorkspace: ['ikemen.storyboard.open'], ikemenTestSessions: ['ikemen.testSessions.open'],
  ikemenThrowCreator: ['ikemen.throwCreator.openGuide'], ikemenTrajectoryAssist: ['ikemen.trajectory.openAssist'],
  'ikemen.videoConversion': ['ikemen.video.openConversion'],
  ikemenViewerCode: ['ikemen.viewerCode.open'], 'ikemen.viewerCode.editor': ['ikemen.viewerCode.open'],
  ikemenVisualAuthoringBrowser: ['ikemen.visualBrowser.open'],
  ikemenPalFxEditor: ['zss.openPalFxEditor']
});
const UNPROVEN = 'IKEMaker could not confirm which editor this command opened, so nothing was moved.';
const REUSED = 'This view was already open, so it was shown in its tab. No existing tab was moved to a new window.';

function valid(value) { return VALUES.includes(value); }
function placeableSlot(slot) { return SLOTS.includes(slot) && provable(slot); }
function placeableItem(item) {
  if (!item || item.separator || item.targetSurface) return false;
  if (item.placeable === true) return true;
  return item.command ? COMMANDS.includes(item.command) && provable(item.command) : ACTIONS.includes(item.action) && provable(item.action);
}
// Placement needs a target that can be confirmed: a known editor type, or the Text Editor route, which checks
// its own editor. Anything else could never be moved, so it offers no placement.
const provable = key => key === 'source' || Object.values(VIEWERS).some(keys => keys.includes(key));
const keyOf = item => item.command || item.action || '';

// Moves the active editor. Callers must already know it is the one the person asked to open.
async function apply(vscode, disposition) {
  if (!valid(disposition)) return false;
  await vscode.commands.executeCommand(disposition === 'beside'
    ? 'workbench.action.moveEditorToRightGroup' : 'workbench.action.moveEditorToNewWindow');
  return true;
}

// Runs an opening command, then moves only an editor shown to be that command's own: its exact type, and
// either new or the single editor of that type. Novelty alone proves nothing: something else can open meanwhile.
let placements = 0;
async function around(vscode, disposition, key, run, { wait = 1500 } = {}) {
  if (!valid(disposition)) return undefined;
  const groups = vscode.window.tabGroups;
  const active = () => groups?.activeTabGroup?.activeTab;
  const views = Object.keys(VIEWERS).filter(view => VIEWERS[view].includes(key));
  const isTarget = tab => {
    const type = String(tab?.input?.viewType || '');
    return views.some(view => type === view || type === 'mainThreadWebview-' + view);
  };
  const tabs = () => (groups?.all || []).flatMap(group => group.tabs || []);
  const before = active(), known = new Set(tabs());
  let result;
  placements++;
  try { result = await run(); } finally { placements--; }
  if (!groups || result === false) return result;
  // A new window takes only a tab this command created: a tab that was open before is never moved into one.
  // Side by side keeps its existing rule (the single editor of that type may move).
  const proven = tab => tab !== before && isTarget(tab) && (!known.has(tab) || (disposition !== 'window' && tabs().filter(isTarget).length === 1));
  for (let waited = 0; views.length && !proven(active()) && waited < wait; waited += 100) await new Promise(done => setTimeout(done, 100));
  if (proven(active())) await apply(vscode, disposition);
  else if (disposition === 'window' && isTarget(active()) && known.has(active())) void vscode.window.showInformationMessage?.(REUSED);
  // Not awaited: the message stays up until the person dismisses it.
  else if (active() && active() !== before) void vscode.window.showInformationMessage?.(UNPROVEN);
  return result;
}

module.exports = { placing: () => placements > 0, VALUES, SLOTS: Object.freeze(SLOTS.filter(provable)), DECLARED_SLOTS: SLOTS, ACTIONS, COMMANDS, VIEWERS, UNPROVEN, REUSED, valid, placeableSlot, placeableItem, keyOf, apply, around };
