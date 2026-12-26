'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readBoundedStableFile, MAX_EXPORT_BYTES } = require('./air_action_sequence_export');
const { attachedPalette } = require('./palette_workspace_route');
const owner = require('./viewer_character_owner_choice');
const { hash } = require('./mutation_safety');

const palettePlacement = Object.freeze({
  paletteWorkshop: 'here', paletteBeside: 'beside', paletteTab: 'tab', paletteWindow: 'window'
});
const paletteTasks = Object.freeze({
  paletteWorkshop: 'editing', paletteBeside: 'editing', paletteTab: 'editing', paletteWindow: 'editing', paletteLayout: 'layout', paletteSeparation: 'cs', paletteArtwork: 'create'
});
const options = ['quickAddSprites', 'advancedSffCreator', 'spriteBrowser', 'spriteLayerTools', 'spritePalette', ...Object.keys(paletteTasks)];

async function open(option, session, origin, current, api) {
  const { sffPath, archive, activeOwner, defPath } = session;
  if (!activeOwner?.defHash || !origin.ownerDef || owner.identity(origin.ownerDef) !== owner.identity(activeOwner.defPath) ||
      !sffPath || !origin.sffPath || owner.identity(origin.sffPath) !== owner.identity(sffPath) || !Buffer.isBuffer(archive?.buffer)) {
    throw new Error('Open the AIR through the exact character DEF and assigned sprite archive.');
  }
  if (!['spriteBrowser', 'spriteLayerTools'].includes(option) && path.extname(sffPath).toLowerCase() !== '.sff') {
    throw new Error('This destination requires an assigned archive with a .sff filename.');
  }
  const fresh = () => {
    if (!current() || !origin.current() || session.archive !== archive || session.sffPath !== sffPath ||
        session.selectedAction !== origin.action || (origin.elementIndex !== undefined && session.selectedFrame !== origin.elementIndex)) return false;
    const exactOwner = owner.readOwner(session.airPath, 'air', defPath, { openDocuments: api.workspace.textDocuments });
    if (!exactOwner || exactOwner.dirty || exactOwner.defHash !== activeOwner.defHash ||
        owner.identity(exactOwner.sffPath) !== owner.identity(sffPath)) return false;
    try { return archive.buffer.equals(readBoundedStableFile(fs, sffPath, MAX_EXPORT_BYTES, 'Assigned SFF')); }
    catch (_) { return false; }
  };
  if (!fresh()) throw new Error('The current AIR, saved character DEF, or assigned SFF changed. Reopen the viewer.');

  const action = session.lastClientModel.actions.find(item => item.number === origin.action);
  const frame = action?.frames[origin.elementIndex];
  const matches = frame ? archive.sprites.filter(sprite => sprite.group === frame.group && sprite.number === frame.index) : [];
  const sprite = matches.length === 1 ? { physicalIndex: matches[0].index, group: matches[0].group, number: matches[0].number } : null;
  if (paletteTasks[option] && frame && frame.group >= 0 && !sprite) {
    throw new Error(`Sprite ${frame.group},${frame.index} must occur exactly once in the assigned SFF. Select another AIR frame.`);
  }
  const airDestination = { ownerDef: origin.ownerDef, archiveHash: hash(archive.buffer), current: fresh };
  if (paletteTasks[option]) {
    const column = session.panel.viewColumn;
    airDestination.headerPlacement = {origin:column,beside:option==='paletteBeside'};
    airDestination.current = () => column === session.panel.viewColumn && fresh();
  }
  const uri = api.Uri.file(sffPath), ownerDefs = [origin.ownerDef];
  switch (option) {
    case 'quickAddSprites':
      return api.commands.executeCommand('sff.openAddSprites', uri, { airDestination, ownerDefs, selectedPhysicalIndex: sprite?.physicalIndex });
    case 'advancedSffCreator':
      return api.commands.executeCommand('sff.openCreator', uri, { airDestination, intakeAirOwnerDefs: ownerDefs });
    case 'spriteBrowser':
      return api.commands.executeCommand('sff.openBrowser', uri, { airDestination, ownerDefs,
        retainedState: sprite ? { selected: sprite, group: sprite.group, tab: 'groupsSprites' } : undefined });
    case 'spriteLayerTools':
      return api.commands.executeCommand('sff.openBrowser', uri, { airDestination, ownerDefs, tab: 'layers',
        retainedState: { tab: 'layers', ...(sprite ? { selected: sprite, group: sprite.group } : {}) } });
    case 'spritePalette':
    case 'paletteWorkshop':
    case 'paletteBeside':
    case 'paletteTab':
    case 'paletteWindow':
    case 'paletteLayout':
    case 'paletteSeparation':
    case 'paletteArtwork':
      const openWorkshop = prepareNavigation => api.commands.executeCommand('ikemen.palette.openWorkspace', uri, { prepareNavigation, airDestination, ownerDef: origin.ownerDef,
        keepTextHeader: true, section: 'live-edit', origin: { surface: 'air' },
        ...(paletteTasks[option] ? { workshopTask: paletteTasks[option] } : {}),
        ...(sprite ? { selection: { sprite, palette: attachedPalette(archive, sprite) } } : {}) });
      return palettePlacement[option]
        ? require('./viewer_navigation').switchAsset(session.panel, palettePlacement[option], openWorkshop)
        : openWorkshop();
    default: return false;
  }
}

module.exports = { options, open };
