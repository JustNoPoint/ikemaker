'use strict';

const fs = require('node:fs');
const path = require('node:path');
const strip = require('./air_destination_strip');
const projectExplorer = require('./viewer_project_explorer');
const owners = require('./viewer_character_owner_choice');
const code = require('./air_code_destination');
const resources = require('./air_resources_destination');
const cmd = require('./air_cmd_destination');
const snd = require('./air_snd_destination');
const run = require('./viewer_run_options');
const { readBoundedStableFile, MAX_EXPORT_BYTES } = require('./air_action_sequence_export');
const { attachedPalette } = require('./palette_workspace_route');
const { hash } = require('./mutation_safety');

const MESSAGE = 'ikemaker.sff.destination';
const SOURCE_READY = 'ikemaker.sff.sourceBandReady';
const SOURCE_STATE = 'ikemaker.sff.sourceBandState';
const OWNERS = new Map([
  [strip.OPEN_DEF_MESSAGE, strip.openOwnerDef], [strip.OPEN_CODE_MESSAGE, code.openOwnerCode],
  ...Object.keys(strip.NAVIGATOR_PLACEMENT).map(type => [type, code.openOwnerNavigator]),
  [strip.OPEN_RESOURCES_MESSAGE, resources.openOwnerResources]
]);
const PALETTE_PLACEMENT = Object.freeze({
  paletteWorkshop: 'here', paletteBeside: 'beside', paletteTab: 'tab', paletteWindow: 'window'
});
const PALETTE = Object.freeze({
  spritePalette: 'editing', paletteWorkshop: 'editing', paletteBeside: 'editing', paletteTab: 'editing', paletteWindow: 'editing', paletteLayout: 'layout',
  paletteSeparation: 'cs', paletteArtwork: 'create'
});
const STAGE = Object.freeze({
  stageViewer: ['ikemen.stage.openStart'],
  stageOpen: ['ikemen.stage.openWorkspace', undefined, { forcePicker: true }],
  stageCreate: ['ikemen.stage.createNew']
});
const LAUNCH = Object.freeze({
  run: 'ikemen.launchGame', versus: 'ikemen.launchMirrorCurrent',
  training: 'ikemen.launchTrainingCurrent', restart: 'ikemen.restartRunning'
});
// Primary viewer routes and their explicit placements. Ordinary clicks replace this tab.
const ANIMATION_PLACEMENT = Object.freeze({ animationViewer: 'here', animationBeside: 'beside', animationTab: 'tab', animationWindow: 'window' });
const ATTACHED = [...Object.keys(ANIMATION_PLACEMENT), 'animationText', 'animationActions', ...snd.options, ...cmd.options];
const ARCHIVE = ['quickAddSprites', 'advancedSffCreator', 'spriteBrowser', 'floating', ...Object.keys(PALETTE)];
const WAIT = 'Finish or discard pending SFF edits before opening this destination.';
const STALE = 'The SFF Viewer, archive, or selected character changed. Reopen this destination.';

const { fileStamp } = projectExplorer;

const BROWSER = ['spriteBrowser', 'floating'];
// An archive that no Character DEF assigns can still be browsed. It never borrows a DEF.
const unassigned = session => !session.activeOwner && !session.transferPinned && !session.unresolvedOwner && !(session.candidateCount > 0);

function ownerRoute(session, api, closing) {
  const no = reason => ({ available: false, reason });
  const defPath = session.activeOwner?.defPath;
  if (!defPath || !session.activeOwner.defHash || session.transferPinned) {
    if (session.candidateCount > 1) return no('Several character DEFs assign this SFF. Choose the Character DEF to use.');
    if (session.unresolvedOwner) return no('The Character DEF assignment could not be verified. Choose the Character DEF again.');
    return no('Choose the exact Character DEF for this SFF first.');
  }
  const fresh = owners.readOwner(session.sffPath, 'sff', defPath, { openDocuments: api.workspace.textDocuments });
  if (!fresh || fresh.defHash !== session.activeOwner.defHash || closing(defPath)) {
    return no('The selected DEF no longer matches this archive. Verify it in Character DEF again.');
  }
  return { ...fresh, available: true, reason: '', label: path.basename(fresh.defPath) };
}

function deps(session, api, closing, current) {
  return {
    api, workspace: api.workspace, identity: owners.identity, assetKind: 'sff',
    ownerRoute: () => current() ? ownerRoute(session, api, closing) : { available: false, reason: STALE },
    column: (_, filename) => api.window.visibleTextEditors?.find(editor =>
      owners.identity(editor.document?.fileName) === owners.identity(filename))?.viewColumn || api.ViewColumn.Beside
  };
}

function airTarget(session, route) {
  if (!route.available) return { reason: route.reason };
  if (route.dirty) return { reason: 'Save or revert the selected character DEF before opening its AIR.' };
  const filename = route.airPath;
  if (!filename || owners.identity(filename) === owners.identity(session.sffPath) ||
      owners.identity(filename) === owners.identity(route.defPath)) return { reason: 'The selected Character DEF has no available assigned AIR.' };
  const stamp = fileStamp(filename);
  if (stamp) {
    let fd;
    try {
      fd = fs.openSync(filename, 'r');
      const bytes = Buffer.alloc(4096), read = fs.readSync(fd, bytes, 0, bytes.length, 0);
      if (!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(bytes.subarray(0, read).toString('latin1')) && stamp === fileStamp(filename)) {
        return { filename, stamp };
      }
    } catch (_) { /* An unreadable assignment is unavailable. */ }
    finally { if (fd !== undefined) fs.closeSync(fd); }
  }
  return { reason: 'The assigned AIR cannot be read.' };
}

function sourceBandState(session, api, closing) {
  const owner = ownerRoute(session, api, closing);
  const air = airTarget(session, owner);
  return {
    airLabel: air.filename ? path.basename(air.filename) : '',
    airReason: air.reason || '',
    floatReason: unassigned(session) ? '' : owner.available ? owner.dirty ? 'Save or revert the selected character DEF first.' : '' : owner.reason
  };
}

function projection(session, api, closing) {
  const services = deps(session, api, closing, () => true), owner = ownerRoute(session, api, closing);
  const def = strip.ownerDefState(session, services), connected = code.ownerCodeProjection(session, services);
  const source = sourceBandState(session, api, closing);
  const sound = snd.state(session, services);
  const reasons = { ...cmd.state(session, services), animationText: source.airReason, animationActions: source.airReason };
  for (const option of snd.options) reasons[option] = sound;
  for (const option of Object.keys(ANIMATION_PLACEMENT)) reasons[option] = source.airReason;
  const archive = owner.available ? source.floatReason : owner.reason;
  for (const option of ARCHIVE) reasons[option] = BROWSER.includes(option) ? source.floatReason : unassigned(session) ? '' : archive;
  if (path.extname(session.sffPath).toLowerCase() !== '.sff') {
    for (const option of ['quickAddSprites', 'advancedSffCreator', ...Object.keys(PALETTE)]) reasons[option] ||= 'This tool requires an archive with a .sff filename.';
  }
  if (unassigned(session)) reasons.paletteTab = reasons.paletteWindow = owner.reason;
  const runState = run.state(session.runContext, api);
  // Run starts a saved installation or opens its setup, so it needs nothing from this archive.
  for (const option of Object.keys(LAUNCH)) reasons[option] = option === 'run' ? '' : runState.reasons.trainingSetup ||
    (option === 'versus' || option === 'training' ? archive : '');
  return { binding: session.binding, def, ...connected, resources: resources.ownerResourcesState(def), reasons, run: runState, source };
}

function client(model, bridge, messageType) {
  if (!model) return;
  globalThis.ikemakerAirDefRoute = model.def;
  globalThis.ikemakerAirCodeRoute = model.code;
  globalThis.ikemakerAirNavigatorRoute = model.navigator;
  globalThis.ikemakerAirResourcesRoute = model.resources;
  globalThis.ikemakerViewerRunOptions = model.run;
  const request = option => {
    if(option==='floating' && globalThis.ikmFloatVisibleCatalog?.())return;
    return bridge.postMessage({ type: messageType, binding: model.binding, option });
  };
  const focus = () => document.getElementById('canvas')?.focus();
  const route = option => ({ reason: model.reasons[option] || '', run: () => request(option) });
  const option = (action, destination) => {
    if (action === 'right') return { reason: globalThis.ikemenToggleSffInspector ? '' : 'The Right Sidebar control is unavailable.',
      run: () => globalThis.ikemenToggleSffInspector?.() };
    if (action === 'sprite') return { reason: '', run: focus };
    if (destination === 'air') return route({ focus: 'animationViewer', animationBeside: 'animationBeside', animationTab: 'animationTab',
      animationWindow: 'animationWindow', text: 'animationText', actions: 'animationActions' }[action]);
    return route(action);
  };
  const primary = destination => {
    switch (destination) {
      case 'sff': return { reason: '', run: focus };
      case 'cmd': return route('command');
      case 'air': return route('animationViewer');
      case 'snd': return route('soundViewer');
      case 'palettes': return route('paletteWorkshop');
      case 'stage': return route('stageViewer');
      case 'browser': return option('right', 'browser');
      case 'run': return route('run');
      default: return null;
    }
  };
  globalThis.ikemakerSffDestination = { primary, option, request };
}

function clientScript(model) {
  const json = JSON.stringify(model || null).replace(/</g, '\\u003c');
  return '(' + client.toString() + ')(' + json + ',vscode,' + JSON.stringify(MESSAGE) + ');';
}

async function handle(message, session, api, context) {
  const isRun = message.type === run.MESSAGE;
  let option = message.option;
  const isProject = message.type === projectExplorer.MESSAGE;
  if (!isRun && !isProject && (Object.keys(message).sort().join('|') !== 'binding|option|type' ||
    !OWNERS.has(option) && !ATTACHED.includes(option) && !ARCHIVE.includes(option) && !Object.hasOwn(STAGE, option) &&
      !Object.hasOwn(LAUNCH, option))) return false;
  if (message.binding !== session.binding || !context.current()) return false;
  const { sffPath, archive } = session;
  const diskStamp = fileStamp(sffPath);
  if (archive.buffer !== session.boundBytes) {
    const fresh = readBoundedStableFile(fs, sffPath, archive.buffer.length, 'SFF');
    if (!fresh.equals(archive.buffer) || diskStamp !== fileStamp(sffPath)) throw Error(STALE);
    session.boundBytes = archive.buffer;
    session.archiveStamp = diskStamp;
  }
  const bytes = session.boundBytes;
  const current = () => context.current() && archive.buffer === bytes &&
    Boolean(diskStamp) && diskStamp === session.archiveStamp && diskStamp === fileStamp(sffPath);
  if (!current()) throw Error(STALE);
  await context.capture();
  if (!current()) throw Error(STALE);
  if (isRun) return run.handle(message, { ...session.runContext, active: session.panel.active }, api);
  const services = deps(session, api, context.closing, current);
  const command = (...args) => api.commands.executeCommand(...args);
  const owner = () => services.ownerRoute(session);
  const initial = owner();
  let projectChoice = null;
  if (isProject) {
    projectChoice = projectExplorer.choose(message, session.projectExplorer, owner, fileStamp);
    if (['text','config'].includes(projectChoice.row.kind)) return projectExplorer.openText(api, session.projectExplorer, projectChoice);
    if (projectChoice.row.kind === 'sff') return 'project-focus-current';
    option = projectChoice.row.kind === 'air' ? 'animationViewer' : 'soundViewer';
  }
  const cleanOwner = () => {
    if (projectChoice) { try { projectChoice.verify(); } catch (_) { return false; } }
    const fresh = owner();
    return initial.available && fresh.available && fresh.defHash === initial.defHash && !fresh.dirty;
  };
  const openAir = (filename, defPath, verify) => command('air.openAnimationPreview', api.Uri.file(filename), {
    ownerDef: defPath, ownerDefs: [defPath], keepTextHeader: true, sourceReturnGuard: verify
  });
  if (option === 'run') return command(LAUNCH.run, api.Uri.file(session.sffPath));
  if (Object.hasOwn(LAUNCH, option)) {
    const reason = run.state({ ...session.runContext, active: session.panel.active }, api).reasons.trainingSetup;
    if (reason) throw Error(reason);
    const character = option === 'training' || option === 'versus';
    if (character && !cleanOwner()) throw Error(initial.reason || 'Save or revert the selected Character DEF first.');
    return command(LAUNCH[option], api.Uri.file(character ? initial.defPath : session.sffPath));
  }
  if (OWNERS.has(option)) {
    const openResourceAir = (targetId, defPath, filename, verify, definitionPath) => {
      if (!definitionPath) return openAir(filename, defPath, () => !verify());
      if (!initial.airPath) throw Error('The exact character has no primary AIR for this shared assignment.');
      return command('air.openAnimationPreview', api.Uri.file(filename), {
        ownerDefs: [defPath], keepTextHeader: true, sourceReturnGuard: () => !verify(),
        connectedAirRequest: true, connectedAirBinding: {
          schema: 'ikemaker.connected-air-binding', version: 1, ownerDef: defPath,
          originAirPath: initial.airPath, targetId
        }
      });
    };
    return OWNERS.get(option)(session, { type: option }, services, openResourceAir);
  }
  if (Object.hasOwn(STAGE, option)) {
    if (session.activeOwner && !initial.available) throw Error(initial.reason);
    return command(...STAGE[option]);
  }
  if (ARCHIVE.includes(option) && unassigned(session)) {
    const selection = context.selection(), match = archive.sprites[selection?.physicalIndex];
    const selected = match && match.group === selection.group && match.number === selection.number ? selection : null;
    if (!archive.buffer.equals(readBoundedStableFile(fs, sffPath, MAX_EXPORT_BYTES, 'SFF')) || !current()) throw Error(STALE);
    if (path.extname(sffPath).toLowerCase() !== '.sff') throw Error('This tool requires an archive with a .sff filename.');
    const uri = api.Uri.file(sffPath);
    if (option === 'quickAddSprites') return command('sff.openAddSprites', uri, { ownerDefs: [], selectedPhysicalIndex: selected?.physicalIndex });
    if (option === 'advancedSffCreator') return command('sff.openCreator', uri, { intakeAirOwnerDefs: [] });
    if (option === 'paletteTab' || option === 'paletteWindow') throw Error('Choose an exact Character DEF first.');
    if (Object.hasOwn(PALETTE, option)) return command('ikemen.palette.openWorkspace', uri, { unassignedArchive: true, keepTextHeader: true,
      section: 'live-edit', origin: { surface: 'sff-viewer' }, workshopTask: PALETTE[option],
      ...(selected ? { selection: { sprite: selected, palette: attachedPalette(archive, selected) } } : {}) });
    if (option === 'spriteBrowser' && await require('./sff_browser_dock').show(session.panel)) return;
    return require('./sff_browser').open(uri, { ownerDefs: [], autoFloat: option === 'floating',
      retainedState: selected ? { selected, group: selected.group, tab: 'groupsSprites' } : undefined });
  }
  if (!initial.available) throw Error(initial.reason);
  if (initial.dirty) throw Error('Save or revert the selected character DEF before opening its tools.');
  if (cmd.options.includes(option)) return cmd.open(session, option, services, cleanOwner);
  if (snd.options.includes(option)) {
    const header = !isProject && option !== 'soundBrowser';
    return snd.open(session, option, services, header ? () => current() && cleanOwner() : cleanOwner, header);
  }
  if (ATTACHED.includes(option)) {
    const target = airTarget(session, initial);
    if (target.reason) throw Error(target.reason);
    const fresh = () => {
      const next = airTarget(session, owner());
      return cleanOwner() && next.filename === target.filename && next.stamp === target.stamp;
    };
    const uri = api.Uri.file(target.filename);
    if (!fresh()) throw Error(STALE);
    if (Object.hasOwn(ANIMATION_PLACEMENT, option)) {
      if (isProject) return openAir(target.filename, initial.defPath, fresh);
      const origin = session.panel.viewColumn, mode = ANIMATION_PLACEMENT[option];
      if (!Number.isInteger(origin) || origin < 1 || !session.panel.active || session.panel.visible === false) throw Error(STALE);
      return require('./viewer_navigation').switchAsset(session.panel,mode,()=>command('air.openAnimationPreview', uri, {
        ownerDef: initial.defPath, ownerDefs: [initial.defPath], keepTextHeader: true,
        sourceReturnGuard: () => session.panel.viewColumn === origin && current() && fresh(),
        headerPlacement: {origin, beside: mode === 'beside'}, assetOpenMode: 'new', preserveFocus:false
      }));
    }
    if (option === 'animationActions') return require('./air_docking_workspace').open(uri, {
      view: 'actions', ownerDef: initial.defPath, sffPath: session.sffPath, assetSourceGuard: fresh
    });
    const document = await api.workspace.openTextDocument(uri);
    if (!fresh() || document.isClosed || owners.identity(document.fileName) !== owners.identity(target.filename) ||
        document.getText().slice(0, 8192).includes('\0')) throw Error(STALE);
    return api.window.showTextDocument(document, { viewColumn: services.column(session, target.filename), preview: false });
  }
  const selection = context.selection();
  const match = archive.sprites[selection?.physicalIndex];
  const sprite = match && match.group === selection.group && match.number === selection.number ? selection : null;
  const sameArchive = () => {
    if (!cleanOwner() || JSON.stringify(context.selection()) !== JSON.stringify(selection)) return false;
    try { return archive.buffer.equals(readBoundedStableFile(fs, sffPath, MAX_EXPORT_BYTES, 'SFF')); }
    catch (_) { return false; }
  };
  if (!sameArchive()) throw Error(STALE);
  const ownerDefs = [initial.defPath], uri = api.Uri.file(sffPath);
  const airDestination = { ownerDef: initial.defPath, archiveHash: hash(archive.buffer), current: sameArchive };
  if (option === 'floating' || option === 'spriteBrowser') {
    if (option === 'spriteBrowser' && await require('./sff_browser_dock').show(session.panel)) return;
    return require('./sff_browser').open(uri, { airDestination, ownerDefs, autoFloat: option === 'floating',
      retainedState: sprite ? { selected: sprite, group: sprite.group, tab: 'groupsSprites' } : undefined });
  }
  if (path.extname(sffPath).toLowerCase() !== '.sff') throw Error('This tool requires an archive with a .sff filename.');
  if (option === 'quickAddSprites') return command('sff.openAddSprites', uri, { airDestination, ownerDefs, selectedPhysicalIndex: sprite?.physicalIndex });
  if (option === 'advancedSffCreator') return command('sff.openCreator', uri, { airDestination, intakeAirOwnerDefs: ownerDefs });
  const origin = session.panel.viewColumn;
  const workshopDestination = option === 'spritePalette' ? airDestination : {
    ...airDestination, fromSffViewer: true, headerPlacement:{origin,beside:option==='paletteBeside'},
    current:()=>current() && session.panel.viewColumn===origin && sameArchive()
  };
  const openWorkshop = prepareNavigation => command('ikemen.palette.openWorkspace', uri, { prepareNavigation, airDestination: workshopDestination, ownerDef: initial.defPath,
    keepTextHeader: true, section: 'live-edit', origin: { surface: 'sff-viewer' }, workshopTask: PALETTE[option],
    ...(sprite ? { selection: { sprite, palette: attachedPalette(archive, sprite) } } : {}) });
  return PALETTE_PLACEMENT[option]
    ? require('./viewer_navigation').switchAsset(session.panel, PALETTE_PLACEMENT[option], openWorkshop)
    : openWorkshop();
}

module.exports = { MESSAGE, SOURCE_READY, SOURCE_STATE, runMessage: run.MESSAGE, WAIT, fileStamp, sourceBandState, ownerRoute, unassigned, projection, clientScript, handle };
