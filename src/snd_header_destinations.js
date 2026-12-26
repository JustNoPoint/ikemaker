'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { hash } = require('./mutation_safety');
const { identity, readOwner } = require('./viewer_character_owner_choice');
const { isClosingFile, isClosingOwner } = require('./authoring_context_registry');
const strip = require('./air_destination_strip');
const projectExplorer = require('./viewer_project_explorer');
const code = require('./air_code_destination');
const cmd = require('./air_cmd_destination');
const resources = require('./air_resources_destination');
const run = require('./viewer_run_options');
const { readBoundedStableFile, MAX_EXPORT_BYTES } = require('./air_action_sequence_export');

const MESSAGE = 'ikemaker.snd.destination';
const STATE = 'sndHeaderDestinationState';
const PROJECT_MESSAGE = 'sndProjectExplorerOpen';
const STALE = 'The SND Viewer, archive, or character assignment changed. Reopen the exact viewer before retrying.';
const OWNER_ROUTES = new Map([
  [strip.OPEN_DEF_MESSAGE, strip.openOwnerDef], [strip.OPEN_CODE_MESSAGE, code.openOwnerCode],
  ...Object.keys(strip.NAVIGATOR_PLACEMENT).map(type => [type, code.openOwnerNavigator]),
  [strip.OPEN_RESOURCES_MESSAGE, resources.openOwnerResources]
]);
const LAUNCH = { run: 'ikemen.launchGame', versus: 'ikemen.launchMirrorCurrent', training: 'ikemen.launchTrainingCurrent', restart: 'ikemen.restartRunning' };
const STAGE = { stageViewer: ['ikemen.stage.openWorkspace', undefined, { forcePicker: true }],
  stageOpen: ['ikemen.stage.openWorkspace', undefined, { forcePicker: true }], stageCreate: ['ikemen.stage.createNew'] };
// Primary viewer routes and their explicit placements. An ordinary click replaces this tab.
const PLACEMENT = Object.freeze({ sprite: 'here', spriteBeside: 'beside', spriteTab: 'tab', spriteWindow: 'window',
  animation: 'here', animationBeside: 'beside', animationTab: 'tab', animationWindow: 'window',
  paletteWorkshop: 'here', paletteBeside: 'beside', paletteTab: 'tab', paletteWindow: 'window' });
const ASSET = { sprite: 'sffPath', spriteBeside: 'sffPath', spriteTab: 'sffPath', spriteWindow: 'sffPath',
  animation: 'airPath', animationBeside: 'airPath', animationTab: 'airPath', animationWindow: 'airPath',
  paletteWorkshop: 'sffPath', paletteBeside: 'sffPath', paletteTab: 'sffPath', paletteWindow: 'sffPath' };
const SPRITE = ['sprite', 'spriteBeside', 'spriteTab', 'spriteWindow'];
const ANIMATION = ['animation', 'animationBeside', 'animationTab', 'animationWindow'];
const ROUTES = new Set([...OWNER_ROUTES.keys(), ...Object.keys(LAUNCH), ...Object.keys(STAGE), ...Object.keys(ASSET),
  ...cmd.options, 'soundBrowser', 'floating']);
const OPTIONS = {
  palettes: [['paletteWorkshop','Palette Workshop'], ['paletteBeside','Open Beside'],
    ['paletteTab','Open in New Tab'], ['paletteWindow','Open in New Window']],
  air: [['animation','Animation Viewer'], ['animationBeside','Open Beside'], ['animationTab','Open in New Tab'], ['animationWindow','Open in New Window']],
  sff: [['sprite', 'Sprite Viewer'], ['spriteBeside', 'Open Beside'], ['spriteTab', 'Open in New Tab'], ['spriteWindow', 'Open in New Window']],
  project: [['projectManager', 'Project Manager'], ['openEntity', 'Open Entity…'], ['restoreEntity', 'Restore Closed Entity…']],
  cmd: strip.CMD_OPTIONS,
  snd: [['soundViewer', 'Sound Viewer'], ['soundBrowser', 'Sound Browser'], ['process', 'Process Audio…'], ['voice', 'Split Voice WAV…']],
  browser: [['soundBrowser', 'Open Sound Browser'], ['floating', 'Open Floating Sound Browser']],
  stage: [['stageOpen', 'Open Stage…'], ['stageCreate', 'Create Stage…']]
};

const stamp = projectExplorer.fileStamp;

function bind(owner, api, previous = null) {
  const sndPath = owner.filename, ownerDefs = [...new Set((owner.session.ownerDefs || []).map(identityPath))];
  const defPath = ownerDefs.length === 1 ? ownerDefs[0] : '';
  const initial = defPath && readOwner(sndPath, 'snd', defPath, { openDocuments: api.workspace.textDocuments });
  const archiveStamp = previous ? previous.archiveStamp : stamp(sndPath);
  const ownerStamp = stamp(defPath), generation = owner.generation;
  const revision = owner.headerDestinationRevision = (owner.headerDestinationRevision || 0) + 1;
  const no = reason => ({ available: false, reason });
  const matchesArchive = () => !owner.disposed && !owner.unavailable && !owner.transferPinned && owner.filename === sndPath &&
    owner.generation === generation && Boolean(archiveStamp) && stamp(sndPath) === archiveStamp;
  const matchesBinding = () => matchesArchive() &&
    JSON.stringify([...new Set((owner.session.ownerDefs || []).map(identityPath))]) === JSON.stringify(ownerDefs);
  const ownerRoute = () => {
    if (!matchesBinding()) return no(STALE);
    if (!initial) return no(ownerDefs.length > 1 ? 'Several character DEFs use this SND. Open the exact character entity first.' :
      'Open this SND through its assigning character DEF to use this shortcut.');
    const fresh = readOwner(sndPath, 'snd', defPath, { openDocuments: api.workspace.textDocuments });
    if (!fresh || fresh.defHash !== initial.defHash || !ownerStamp || stamp(defPath) !== ownerStamp || isClosingOwner(defPath)) return no(STALE);
    return { ...fresh, available: true, label: path.basename(fresh.defPath) };
  };
  const panel = owner.panel;
  const binding = randomUUID();
  const session = { sndPath, panel, bindingGeneration: generation };
  const deps = { api, workspace: api.workspace, assetKind: 'snd', identity, ownerRoute,
    column: () => api.ViewColumn.Beside };
  const def = strip.ownerDefState(session, deps);
  const first = ownerRoute();
  const project = projectExplorer.snapshot(first, stamp, 'snd');
  const clean = first.available && !first.dirty;
  const ownerReason = first.reason || (first.dirty ? 'Save or revert the exact character DEF first.' : '');
  const reasons = { ...cmd.state(session, deps) };
  for (const [route, key] of Object.entries(ASSET)) reasons[route] = ownerReason ||
    (first[key] && stamp(first[key]) ? '' : 'The selected character DEF has no available assigned file for this shortcut.');
  reasons.soundBrowser = reasons.floating = ownerDefs.length ? ownerReason : '';
  const runContext = () => ({ filename: clean ? first.defPath : sndPath, binding, active: panel.active, disposed: owner.disposed });
  const runState = run.state(runContext(), api, { findGameRoot: require('./select_roster_preview').gameRoot });
  for (const route of Object.keys(LAUNCH)) reasons[route] = route === 'run' ? '' : runState.reasons.trainingSetup ||
    (['versus','training'].includes(route) ? ownerReason : '');
  return { binding, archiveStamp, matchesBinding, ownerRoute, session, deps, runContext, project,
    projection: { binding, revision, projectExplorer:projectExplorer.projection(project,binding), def, ...code.ownerCodeProjection(session, deps), resources: resources.ownerResourcesState(def), run: runState, reasons } };
}

function identityPath(filename) { return path.resolve(filename); }

async function hashFile(filename) {
  const digest = createHash('sha256');
  for await (const chunk of fs.createReadStream(filename)) digest.update(chunk);
  return digest.digest('hex');
}

async function handle(message, bound, owner, api) {
  // Run checks trust itself and opens its setup, so a window that is not trusted is not a dead end.
  if (message?.type === MESSAGE && message.option === 'run' && bound && message.binding === bound.binding && !owner.transferPinned &&
      owner.panel.active === true && api.workspace.isTrusted === false) {
    await api.commands.executeCommand(LAUNCH.run, api.Uri.file(owner.filename));
    return true;
  }
  const runOption = message?.type === run.MESSAGE, isProject = message?.type === PROJECT_MESSAGE;
  if (!runOption && !isProject && message?.type !== MESSAGE) return false;
  if (!bound || message.binding !== bound.binding || owner.transferPinned ||
      owner.panel.active !== true || owner.panel.visible === false || api.workspace.isTrusted === false) return true;
  if (!bound.matchesBinding()) throw Error(STALE);
  const launchServices = { findGameRoot: require('./select_roster_preview').gameRoot };
  const initial = bound.ownerRoute();
  const initialPath = initial.defPath;
  let projectChoice = null;
  const projectIdle = () => owner.headerDestinations === bound && bound.matchesBinding() &&
    owner.busy === 1 && !isClosingFile(owner.filename) && api.workspace.isTrusted !== false && !require('./snd_voice_drawer_host').hasDrawer(owner.panel) &&
    !require('./snd_waveform_review').hasOpen(owner.filename);
  const cleanOwner = () => {
    if (projectChoice) { try { projectChoice.verify(); if (!projectIdle()) return false; } catch (_) { return false; } }
    const fresh = bound.ownerRoute();
    return fresh.available && !fresh.dirty && identity(fresh.defPath) === identity(initialPath) && fresh.defHash === initial.defHash;
  };
  if (runOption) {
    if ((owner.session.ownerDefs || []).length && !cleanOwner()) throw Error(initial.reason || 'Save or revert the exact character DEF first.');
    await run.handle(message, bound.runContext(), api, launchServices);
    return true;
  }
  let option = message.option;
  if (isProject) {
    if (!projectIdle()) throw Error('Finish or close the current sound review or Voice Cuts before opening another project file.');
    projectChoice = projectExplorer.choose(message,bound.project,bound.ownerRoute,stamp);
    const verify = () => {
      projectChoice.verify();
      if (!projectIdle()) throw Error(STALE);
    };
    if (!await require('./asset_workspace').capture(owner.panel) || owner.panel.active !== true || owner.panel.visible === false) {
      throw Error('Finish or revert the current SND draft before opening another view.');
    }
    verify();
    if (projectChoice.row.kind === 'snd') {
      await owner.panel.webview.postMessage({type:'sndProjectExplorerFocus',binding:bound.binding});
      return true;
    }
    if (['text','config'].includes(projectChoice.row.kind)) {
      await projectExplorer.openText(api,bound.project,{row:projectChoice.row,verify:()=>{
        verify();
        if (owner.panel.active !== true || owner.panel.visible === false) throw Error(STALE);
      }});
      return true;
    }
    option = projectChoice.row.kind === 'air' ? 'animation' : 'sprite';
  } else if (Object.keys(message).sort().join('|') !== 'binding|option|type' || !ROUTES.has(option)) return true;
  const execute = (...args) => api.commands.executeCommand(...args);
  const uri = file => api.Uri.file(file);
  if (OWNER_ROUTES.has(option)) {
    await OWNER_ROUTES.get(option)(bound.session, { type: option }, bound.deps, (id, defPath, target, verify, definitionPath) => {
      const options = { ownerDef: defPath, ownerDefs: [defPath], keepTextHeader: true, assetOpenMode: 'new',
        reuseOpenAsset: true, sourceReturnGuard: () => !verify() };
      if (definitionPath) {
        if (!initial.airPath) throw Error('The exact character has no primary AIR for this shared assignment.');
        options.connectedAirRequest = true;
        options.connectedAirBinding = { schema:'ikemaker.connected-air-binding', version:1, ownerDef:defPath,
          originAirPath:initial.airPath, targetId:id };
      }
      return execute('air.openAnimationPreview', uri(target), options);
    });
  } else if (cmd.options.includes(option)) {
    await cmd.open(bound.session, option, bound.deps, cleanOwner);
  } else if (option === 'soundBrowser' || option === 'floating') {
    if ((owner.session.ownerDefs || []).length && !cleanOwner()) throw Error(initial.reason || 'Save or revert the exact character DEF first.');
    await require('./snd_browser').open(uri(owner.filename), { ownerDef: initialPath,
      autoFloat: option === 'floating', showBrowse: option!=='floating',
      airDestination: { current: () => owner.headerDestinations===bound && bound.matchesBinding() && (!initialPath || cleanOwner()) } });
  } else if (Object.hasOwn(STAGE, option)) {
    await execute(...STAGE[option]);
  } else if (option === 'run') {
    // A saved installation, or its setup; nothing from this archive is needed.
    await execute(LAUNCH.run, uri(owner.filename));
  } else if (Object.hasOwn(LAUNCH, option)) {
    const reason = run.state(bound.runContext(), api, launchServices).reasons.trainingSetup;
    if (reason) throw Error(reason);
    const ownerRequired = (owner.session.ownerDefs || []).length || ['versus','training'].includes(option);
    if (ownerRequired && !cleanOwner())
      throw Error(initial.reason || 'Save or revert the exact character DEF first.');
    await execute(LAUNCH[option], uri(initialPath || owner.filename));
  } else {
    if (!cleanOwner()) throw Error(initial.reason || 'Save or revert the exact character DEF first.');
    const key = ASSET[option], filename = initial[key], targetStamp = stamp(filename);
    if (!filename || !targetStamp || identity(filename) === identity(owner.filename)) throw Error('The assigned file is unavailable.');
    const current = () => cleanOwner() && stamp(filename) === targetStamp && bound.ownerRoute()[key] === filename;
    if (!current()) throw Error(STALE);
    const mode = PLACEMENT[option];
    if (ANIMATION.includes(option)) {
      const params = {
        ownerDef: initialPath, ownerDefs: [initialPath], keepTextHeader: true, assetOpenMode: 'new'
      };
      if (isProject) {
        params.reuseOpenAsset = true;
        params.sourceReturnGuard = current;
      } else {
        if (!projectIdle() || !current()) throw new Error(STALE);
        if (owner.panel.active !== true || owner.panel.visible === false) throw new Error(STALE);
        const origin = owner.panel.viewColumn;
        if (!Number.isInteger(origin) || origin <= 0) throw new Error(STALE);
        params.preserveFocus = false;
        params.headerPlacement = { origin, beside: mode === 'beside' };
        params.sourceReturnGuard = () => Boolean(
          !owner.disposed && current() && origin === owner.panel.viewColumn &&
          owner.headerDestinations === bound && bound && bound.matchesBinding()
        );
      }
      const open=()=>execute('air.openAnimationPreview', uri(filename), params);
      if(isProject)await open();
      else await require('./viewer_navigation').switchAsset(owner.panel,mode,open);
    }
    if (SPRITE.includes(option)) {
      let origin;
      if (!isProject) {
        origin = owner.panel.viewColumn;
        if (!Number.isInteger(origin) || origin <= 0) throw Error(STALE);
        if (!projectIdle() || !current()) throw Error(STALE);
      }
      const sourceFingerprint = await hashFile(filename);
      if (!current() || owner.panel.active !== true || owner.panel.visible === false) throw Error(STALE);
      if (!isProject) {
        if (!projectIdle() || origin !== owner.panel.viewColumn) throw Error(STALE);
      }
      const open=()=>execute('sff.openViewer', uri(filename), undefined, undefined, {
        ownerDef: initialPath, sourceFingerprint,
        sourceGuard: isProject
          ? current
          : () => !owner.disposed && current() && origin === owner.panel.viewColumn &&
              owner.headerDestinations === bound && bound?.matchesBinding() === true,
        cancelSourceNavigation: () => api.window.showInformationMessage(
          'The assigned SFF changed or its viewer has pending work. Finish or revert the pending work, then retry from the exact SND Viewer.'),
        assetOpenMode: 'new', reuseOpenAsset: true,
        ...(isProject ? {} : {
          keepTextHeader: true,
          headerPlacement: { origin, beside: mode === 'beside' }
        })
      });
      if(isProject)await open();
      else await require('./viewer_navigation').switchAsset(owner.panel,mode,open);
    }
    if (key === 'sffPath' && option.startsWith('palette')) {
      const origin = owner.panel.viewColumn;
      if (!projectIdle()) throw Error(STALE);
      if (owner.panel.active !== true) throw Error(STALE);
      if (owner.panel.visible === false) throw Error(STALE);
      if (!Number.isInteger(origin) || origin <= 0) throw Error(STALE);
      if (!current()) throw Error(STALE);
      const bytes = readBoundedStableFile(fs, filename, MAX_EXPORT_BYTES, 'SFF');
      if (!current()) throw Error(STALE);
      const open = prepareNavigation => execute('ikemen.palette.openWorkspace', uri(filename), {
        prepareNavigation,
        ownerDef: initialPath, keepTextHeader: true, assetOpenMode: 'new',
        airDestination: {
          current: () => {
            if (owner.disposed) return false;
            if (owner.headerDestinations !== bound) return false;
            if (!bound.matchesBinding()) return false;
            if (owner.panel.viewColumn !== origin) return false;
            return current();
          },
          ownerDef: initialPath,
          archiveHash: hash(bytes),
          headerPlacement: { origin, beside: option === 'paletteBeside' },
        },
        workshopTask: 'editing',
      });
      await require('./viewer_navigation').switchAsset(owner.panel, mode, open);
    }
  }
  return true;
}

function client(model, bridge, type, stateType, contextOptions, viewerModel) {
  if (!model) return;
  const publish = () => {
    globalThis.ikemakerAirDefRoute = model.def;
    globalThis.ikemakerAirCodeRoute = model.code;
    globalThis.ikemakerAirNavigatorRoute = model.navigator;
    globalThis.ikemakerAirResourcesRoute = model.resources;
    globalThis.ikemakerViewerRunOptions = model.run;
  };
  const request = (option, binding = model.binding) => bridge.postMessage({ type, option, binding });
  const route = option => {
    const { binding, reasons } = model;
    return { reason: reasons[option] || '', run: () => request(option, binding) };
  };
  const focus = () => document.getElementById('wave')?.focus();
  const primary = id => {
    if (id === 'snd') return { reason: '', run: focus };
    const action = { cmd:'command', sff:'sprite', air:'animation', palettes:'paletteWorkshop', stage:'stageViewer', browser:'soundBrowser', run:'run' }[id];
    return action ? route(action) : null;
  };
  const option = action => {
    const drawer = document.getElementById('sndVoiceDrawer');
    const drawerReason = 'Finish or close the Voice Cuts drawer first.';
    if (action === 'soundViewer') return drawer ? { reason:drawerReason } : primary('snd');
    if (action === 'process' && drawer) return { reason:drawerReason };
    if (action === 'voice' && drawer) return { reason:'',run:() => drawer.shadowRoot?.getElementById('cutFind')?.focus() };
    const control = document.getElementById({ process:'processAudio', voice:'splitVoiceWav' }[action]);
    if (['process','voice'].includes(action)) return { reason: control && !control.disabled ? '' :
      control?.getAttribute('aria-description') || 'This operation is unavailable for the current sound.', run: () => {
        if (action === 'process') control?.ikemakerOpenReview?.();
        else control?.click();
      } };
    return route(action);
  };
  globalThis.ikemakerSndDestination = { primary, option, request, contextOptions };
  publish();
  window.addEventListener('message', ({ data }) => {
    if (data?.type !== stateType || data.generation !== viewerModel.generation ||
        data.sourceFingerprint !== viewerModel.sourceFingerprint || !(data.projection?.revision > model.revision)) return;
    model = data.projection;
    publish();
    document.dispatchEvent(new CustomEvent('ikemaker-air-def-route'));
    document.dispatchEvent(new CustomEvent('ikemaker-snd-destination-change'));
    document.dispatchEvent(new CustomEvent('ikemaker-snd-project-change',{detail:model.projectExplorer}));
  });
}

function clientScript(model) {
  const json = JSON.stringify(model || null).replace(/</g, '\\u003c');
  return '(' + client.toString() + ')(' + json + ',vscode,' + JSON.stringify(MESSAGE) + ',' + JSON.stringify(STATE) + ',' + JSON.stringify(OPTIONS) + ',model);';
}

module.exports = { bind, handle, clientScript, MESSAGE, STATE, PROJECT_MESSAGE, runMessage: run.MESSAGE };
