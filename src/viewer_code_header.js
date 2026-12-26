'use strict';

const fs = require('node:fs');
const path = require('node:path');
const chrome = require('./air_character_shell');
const strip = require('./air_destination_strip');
const toolbar = require('./viewer_toolbar');
const header = require('./shared_workspace_header');
const presentation = require('./viewer_presentation');
const entity = require('./entity_header');
const roster = require('./viewer_roster');
const { MESSAGE_TYPE } = require('./universal_toolbar_webview');
const { adapt } = require('./universal_toolbar_adapter');

const SURFACE = 'viewer_code';
const runOptions = require('./viewer_run_options');
const { randomBytes, createHash } = require('node:crypto');
const { gameRoot } = require('./character_context');
const { issueCodeNavigation, readSource, MAX_DEF_BYTES } = require('./viewer_code_host');
const { parseDef, kind } = require('./def_model');
const PROJECT = 'ikemen.projectManager.open';
const PALETTE = 'ikemen.palette.openWorkspace';
const STAGE = 'ikemen.stage.openWorkspace';
const NAVIGATOR = 'ikemen.codeStructure.openWorkspace';
const BROWSER = require('./viewer_browser_route').CODING_ROUTE.command;
const assetSlots = Object.freeze({ sprites: 'sff', animations: 'air', sounds: 'snd' });
const assetDestinations = Object.values(assetSlots);
const mediaRequestType = require('./viewer_code_files').mediaRequestType;
const launchSlots = Object.freeze(['run', 'versus', 'training', 'restart']);
const missingArchive = 'The selected Character DEF has no available assigned SFF.';
const noGame = 'No local IKEMEN game root was verified for the selected Character DEF.';
const noOwner = 'This text file has no verified Character DEF, so Character tools are unavailable.';
const noLaunch = 'This launch command takes its target from the active IDE or running engine. Use the exact project’s Match setup.';
const standardCommands = [
  ...require('./view_utility_routes').COMMANDS,
  'ikemen.openExtensionSettings', 'ikemen.help.open', 'ikemen.help.credits', 'ikemen.docs.openOffline',
  'ikemen.viewer.keyboardShortcuts', 'ikemen.showPlatformCapabilities'
];
// Tools of the shared menu that open their own page. They get the linked code file, or its DEF, as every other viewer gives them.
const CONVERT = 'ikemen.cnsConverter.open';
const fileTools = Object.freeze({ [CONVERT]: 'file', 'ikemen.links.show': 'file', 'zss.openControllers': 'file', 'ikemen.maps.openBrowser': 'file', 'zss.openProjectData': 'file',
  'ikemen.hitDef.openEditor': 'file', 'ikemen.moveLab.open': 'file', 'ikemen.helperLab.open': 'file', 'ikemen.throwCreator.open': 'file', 'ikemen.explodComposer.open': 'file',
  'ikemen.positionCamera.open': 'file', 'ikemen.trajectory.openAssist': 'file', 'ikemen.def.openVisualWorkspace': 'owner', 'ikemen.engineRegistry.open': 'file', 'ikemen.workbench.open': 'file' });
const menuRoutes = Object.freeze({
  ...Object.fromEntries(Object.keys(fileTools).map(command => ['command.' + command, 'tool:' + command])),
  'viewer_code.open': 'open', 'viewer_code.def': 'def', 'viewer_code.code': 'code',
  'shared.edit.open-text-editor': 'native', 'shared.related': 'resources',
  'shared.sff': 'sprites', 'shared.air': 'animations', 'shared.snd': 'sounds',
  'shared.game': 'run', 'shared.training': 'training', 'shared.versus': 'versus',
  'command.ikemen.restartRunning': 'restart',
  [`command.${PROJECT}`]: 'project', [`command.${PALETTE}`]: 'palettes',
  [`command.${STAGE}`]: 'stage', [`command.${NAVIGATOR}`]: 'navigator',
  [`command.${BROWSER}`]: 'viewer-browser', 'command.ikemen.selectDef.openWorkspace': 'roster',
  'command.ikemen.commandMovelist.openEditor': 'commands',
  'command.ikemen.quickLaunch.openSetup': 'setup',
  'command.ikemen.launchTrainingConfigured': 'trainingSetup',
  ...Object.fromEntries(standardCommands.map(command => ['command.' + command, command]))
});

function menuGroups() {
  const local = (id, label) => ({ id: 'viewer_code.' + id, label, routeKind: 'command', availability: 'command-owned' });
  return toolbar.menuDefinitions(SURFACE).map(group => {
    // The two pane rows are in-page checked rows over the Outline / Files and Reference toggles; the page dispatches them itself.
    const items = group.items.filter(item => Object.hasOwn(menuRoutes, item.id) || item.id === 'code.view.leftPanel' || item.id === 'code.view.rightPanel');
    if (group.label === 'Project') items.unshift(local('open','Open connected Text Editor Viewer…'));
    if (group.label === 'View') items.unshift(local('def','Open Character DEF'),local('code','Connected code files…'));
    return { label: group.label, items };
  }).filter(group => group.items.length);
}

function available(filename) {
  if (typeof filename !== 'string' || !filename) return false;
  try { return fs.statSync(filename, { throwIfNoEntry: false })?.isFile() === true; }
  catch (_) { return false; }
}

function state(binding) {
  const { commands, code, sff } = binding.assignments;
  const assets = assetDestinations.filter(key => available(binding.assignments[key]));
  const hasPalette = available(sff) && /\.sff$/i.test(sff);
  const reasons = Object.fromEntries(launchSlots.filter(slot => slot !== 'run').map(slot => [slot, noLaunch]));
  if (!available(commands)) reasons.commands = 'The selected Character DEF has no available assigned CMD.';
  if (!hasPalette) reasons.palettes = missingArchive;
  if (!binding.defPath || !gameRoot(binding.defPath)) reasons.stage = noGame;
  for (const [slot, kind] of Object.entries(assetSlots)) {
    if (!assets.includes(kind)) reasons[slot] = 'The selected Character DEF has no available assigned ' + kind.toUpperCase() + '.';
  }
  const slots = [...strip.DESTINATIONS.map(item => item.slot).filter(Boolean), ...launchSlots.slice(1)];
  // Ownerless text: no character is inferred, so every owner-bound slot says why it is unavailable.
  if (!binding.defPath) for (const slot of slots) reasons[slot] = noOwner;
  return {
    destinations: strip.DESTINATIONS.map(item => item.id),
    slots,
    reasons, code: [...new Set(code)].filter(filename => /\.(zss|cns)$/i.test(filename) && available(filename)), assets
  };
}

function html(binding) {
  const model = state(binding);
  const capabilities = Object.fromEntries(model.slots.map(slot => [slot, model.reasons[slot]
    ? { enabled: false, reason: model.reasons[slot] } : { enabled: true, dispatch: 'internal:' + slot }]));
  return header.html(SURFACE, adapt('code.viewer', capabilities, {explicitRestart:true}), {
    history:true, menuGroups: menuGroups(), visibleSlots: model.slots, includeSpecialistIcons: false,
    // This surface is the Code destination. The shared strip marks only its own slot destinations, not action ones
    // such as Code, so the same marker is added here; the button and its connected-file action are otherwise as built.
    toolbarExtra: strip.html(SURFACE, '', { destinations: model.destinations, primaryOnly: true })
      .replace('data-destination="code"', 'data-destination="code" aria-current="page"')
  });
}

const style = chrome.HEADER_STYLE + `
body[data-viewer-code] .air-header-recovery :is(button,select) {
  font:inherit;color:var(--vscode-input-foreground,var(--vscode-foreground));
  background:var(--vscode-input-background,var(--vscode-editor-background));
  border:1px solid var(--vscode-input-border,var(--vscode-panel-border));
}
body[data-viewer-code] .air-header-options { font-size:12px; }
body[data-viewer-code][data-air-header-size="expanded"] .air-header-recovery { padding-block:8px; }
body[data-viewer-code] .air-header-entities .ikemaker-entity-strip { min-width:0; }
body[data-viewer-code] .air-header-entities .ikemaker-entity-tabs { min-width:0; }
body[data-viewer-code] .air-entity-tab-item { min-width:0; }
body[data-viewer-code] .air-entity-tab-item button:first-child { overflow:hidden;text-overflow:ellipsis; }
body[data-viewer-code] .air-header-tools .viewer-dropdown-toolbar { background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background)); }
body[data-viewer-code] [data-air-menu-bar]>details>summary[data-ikm-action-icon]::before { content:none!important; }
body[data-viewer-code] [data-air-menu-bar]>details>summary [data-ikm-action-label] { display:inline!important; }
body[data-viewer-code] .air-header-tools .ikm-toolbar-bar { position:static; }
body[data-viewer-code] .viewer-toolbar-context { display:none; }
@media(max-width:620px) {
  body[data-viewer-code] .air-header-options { flex:1 1 auto; }
}
@media(forced-colors:active) {
  body[data-viewer-code] .air-header-recovery :is(button,select,summary) {
    background:Canvas;color:CanvasText;border-color:ButtonText;
  }
}
`;

function mountScript() {
  return `document.body.dataset.viewerCode='';
const codeHeader=(${chrome.mountHeader.toString()})(document,${JSON.stringify(chrome.HEADER_SIZES)},
  vscode.getState()?.headerSize||'compact',{toolbar:'.shared-workspace-header>.launch-controls',scope:'Text Editor Viewer'});
const codeLaunch=document.querySelector('.shared-workspace-header .launch-controls');
const codeMenu=codeLaunch.querySelector('.viewer-dropdown-toolbar');
codeMenu.dataset.airMenuBar='';
codeLaunch.prepend(codeMenu);
const codeDestinations=codeLaunch.querySelector('[data-destination-strip]');
codeMenu.after(codeDestinations);
for(const node of codeLaunch.querySelectorAll('[data-universal-slot]'))node.dataset.destinationMirrored='true';
codeHeader.select.addEventListener('change',()=>{const headerSize=codeHeader.select.value;codeHeader.applySize(headerSize);vscode.setState({...vscode.getState(),headerSize});});
`;
}

function afterHeaderScript() {
  return `(${chrome.mountCompactFileActions.toString()})(document,{scope:'Text Editor Viewer',createId:null,singleEntity:true});
addEventListener('message',({data})=>{
  if(data?.type!=='viewerCodeDestinations')return;
  globalThis.ikemakerAirDefRoute=data.def;
  globalThis.ikemakerAirCodeRoute=data.code;
  globalThis.ikemakerAirNavigatorRoute=data.navigator;
  globalThis.ikemakerAirResourcesRoute=data.resources;
  globalThis.ikemakerViewerRunOptions=data.run;
  document.dispatchEvent(new CustomEvent('ikemaker-air-def-route'));
});
${strip.clientScript()}`;
}

const exact = (message, type, ...fields) => message?.type === type &&
  Object.keys(message).length === fields.length + 1 && fields.every(field => Object.hasOwn(message, field));

function createHandler({ vscode, panel, binding, live, openEntity, openText, projectCurrent, historyPoint }) {
  const model = state(binding);
  const owner = binding.defPath;
  const ownerUri = owner ? vscode.Uri.file(owner) : null;
  const identity = 'viewer-code-owner';
  const post = data => panel.webview.postMessage(data);
  const current = () => { try { live(); return true; } catch (_) { return false; } };
  const menus = menuGroups();
  const actions = new Map(menus.flatMap(group => group.items).map(item => [item.id, menuRoutes[item.id]]));
  const viewerCodeReceipt = owner && issueCodeNavigation(binding,live);
  const runBinding = randomBytes(20).toString('hex');
  const runContext = () => ({ binding:runBinding, filename:owner, active:current() });
  // These options accept an exact local seed. Global runtime, settings writes and
  // companion launch commands keep their existing owner in the originating workspace.
  const permittedRun = new Set(['installations','setup','trainingSetup','controls','launcherSettings']);
  const runReasons = {
    defaultCharacter:'The default character command updates workspace settings after its picker. Set it from the project’s Run menu.',
    defaultStage:'The default stage command updates workspace settings after its picker. Set it from the project’s Run menu.',
    retryLoad:'Use the game’s Run menu to review and edit its runtime configuration.',
    meter:'Open IKeMeter from its own installed workspace.',
    miner:'Open IKeMiner from its own installed workspace.'
  };
  const runServices = {findGameRoot:gameRoot};
  const runState = () => {
    const value = runOptions.state(runContext(),vscode,runServices);
    return { ...value, reasons:{ ...value.reasons,...runReasons } };
  };
  const viewerAction = {
    async project() { return vscode.commands.executeCommand(PROJECT, ownerUri); },
    async def() { return openText(owner, 0); },
    async native() { return openText(binding.filename,binding.line); },
    async code() { return chooseResource(false); },
    async resources() { return chooseResource(true); },
    async navigator() { return vscode.commands.executeCommand(NAVIGATOR,vscode.Uri.file(binding.filename),{ viewerCodeReceipt,line:binding.line,focus:true }); },
    async 'viewer-browser'() { return vscode.commands.executeCommand(BROWSER,vscode.Uri.file(binding.filename),{ viewerCodeReceipt,line:binding.line }); },
    async palettes() { return vscode.commands.executeCommand(PALETTE,ownerUri,{ exactCharacterSourceGuard:current }); },
    async commands() { return vscode.commands.executeCommand('ikemen.commandMovelist.openEditor',ownerUri,{ suppressSourceSelection:true,exactOwnerGuard:current }); },
    async roster() { return roster.handle(vscode,{type:roster.MESSAGE},owner,'code',panel,{current}); },
    stage: chooseStage,
    async run() { return vscode.commands.executeCommand('ikemen.launchGame',ownerUri); },
    open: openEntity
  };
  function denial(route) {
    if (!current()) return 'Reopen the exact source before navigating.';
    if (!owner && route !== 'open' && route !== 'native' && !standardCommands.includes(route)) return noOwner;
    return model.reasons[route] || (permittedRun.has(route) ? runState().reasons[route] : '') || '';
  }
  async function dispatch(route) {
    live();
    const reason = denial(route);
    if (reason) throw Error(reason);
    // A View utility route whose host precondition is not met (Watch without a debug session) says why and runs nothing.
    if (standardCommands.includes(route)) {
      const gate = require('./view_utility_routes').guard(route, vscode);
      if (!gate.enabled) { void Promise.resolve(vscode.window?.showInformationMessage?.(gate.reason)).catch(() => {}); return; }
    }
    if (Object.hasOwn(assetSlots,route)) return openAsset(assetSlots[route]);
    if (permittedRun.has(route)) return runOptions.handle({type:runOptions.MESSAGE,action:route,binding:runBinding},runContext(),vscode,runServices);
    if (standardCommands.includes(route)) return vscode.commands.executeCommand(route);
    if (route.startsWith('tool:')) {
      const command = route.slice(5);
      if (command === CONVERT && /\.cns$/i.test(binding.filename)) return post({ type: 'viewerCnsOpen' });
      const uri = fileTools[command] === 'owner' ? ownerUri : vscode.Uri.file(binding.filename);
      return ['ikemen.hitDef.openEditor','ikemen.moveLab.open'].includes(command) ? vscode.commands.executeCommand(command,uri,{ ownerDef:owner }) : vscode.commands.executeCommand(command,uri);
    }
    if (Object.hasOwn(viewerAction,route)) return viewerAction[route]();
  }
  let stagePicker = false;
  async function chooseStage() {
    if (stagePicker) return;
    const root = gameRoot(owner);
    if (!root) throw Error(noGame);
    stagePicker = true;
    try {
      const directory = path.join(root,'stages');
      const picked = await vscode.window.showOpenDialog({ title:'Choose a Stage DEF in this game',
        defaultUri:vscode.Uri.file(fs.existsSync(directory)?directory:root), canSelectFiles:true,
        canSelectFolders:false,canSelectMany:false,filters:{'IKEMEN Stage DEF':['def']} });
      if (!picked?.[0]) return;
      live();
      if (gameRoot(owner)!==root || picked[0].scheme!=='file') throw Error('The verified game or selected Stage DEF changed.');
      const filename = fs.realpathSync(picked[0].fsPath), relative = path.relative(fs.realpathSync(root),filename);
      if (path.isAbsolute(relative) || relative==='..' || relative.startsWith('..'+path.sep) || !/\.def$/i.test(filename) ||
          kind(parseDef(readSource(filename,MAX_DEF_BYTES,'The Stage DEF').text,filename))!=='stage') {
        throw Error('Choose a valid Stage DEF inside the selected character’s verified game.');
      }
      return vscode.commands.executeCommand(STAGE,vscode.Uri.file(filename),{keepTextHeader:true});
    } finally { stagePicker = false; }
  }

  async function openAsset(kind, choice) {
    live();
    binding.assertOwnerCurrent();
    if (!model.assets.includes(kind) || !available(binding.assignments[kind])) throw Error('The assigned archive is no longer available.');
    let exactProjectAsset;
    if (choice) {
      choice.verify();
      const sourceGuard = () => { try { choice.verify(); return true; } catch (_) { return false; } };
      const cancelOpen = () => vscode.window.showInformationMessage('The assigned media file or Character DEF changed, or its viewer has pending edits. Reopen the exact Project explorer and retry.');
      exactProjectAsset = {filename:choice.row.filename,sourceGuard,cancelOpen};
      if (kind === 'sff') {
        const digest = createHash('sha256');
        for await (const chunk of fs.createReadStream(choice.row.filename)) digest.update(chunk);
        exactProjectAsset.sourceFingerprint = digest.digest('hex');
      }
      live();
      choice.verify();
    }
    const origin=historyPoint?.(true);
    return require('./viewer_navigation').openConnected(binding.filename, kind, undefined, undefined, undefined,
      { def: owner }, { origin: 'text', ...(origin?{editorOrigin:origin}:{}), ...(exactProjectAsset ? {exactProjectAsset} : {}) });
  }
  let choosing = false;
  async function chooseResource(all) {
    if (choosing) return;
    live();
    choosing = true;
    try {
      const files = model.code.map(filename => ({ filename, kind: 'code' }));
      if (all) files.unshift({ filename: owner, kind: 'DEF' }, ...model.assets.map(kind => ({ filename: binding.assignments[kind], kind })));
      const choices = files.filter(({ filename }) => available(filename)).map(record =>
        ({ ...record, label: path.basename(record.filename), description: record.filename, detail: record.kind.toUpperCase() }));
      const picked = await vscode.window.showQuickPick(choices, { title: all ? 'Choose connected resource' : 'Choose connected code file', matchOnDescription: true });
      if (!choices.includes(picked)) return;
      live();
      if (!available(picked.filename)) throw Error('The chosen connected file is no longer available.');
      return model.assets.includes(picked.kind) ? openAsset(picked.kind) : openText(picked.filename,
        picked.filename === binding.filename ? binding.line : 0);
    } finally { choosing = false; }
  }

  async function publish() {
    const route = { available:Boolean(owner) && current(), label:path.basename(owner || binding.filename) };
    await post({ type: entity.STATE_MESSAGE, ...entity.normalizeHeaderProjection(owner ? {
      revision: 1, activeIdentity: identity, canOpen: true,
      entities: [{ identity, label: route.label, detail: owner, kind: 'character', available: route.available }]
    } : { revision: 1, canOpen: false, entities: [] }) });
    await post({ type:'viewerCodeDestinations', def:route,code:route,navigator:{...route,label:path.basename(binding.filename)},resources:route,run:runState() });
  }

  async function receive(message) {
    if (projectCurrent && binding.projectMedia && exact(message,mediaRequestType,'binding','id') && message.binding===binding.projectMediaBinding) {
      live();
      const project = require('./viewer_project_explorer');
      const choice = project.choose(message,binding.projectMedia,()=>{
        projectCurrent();
        return {available:true,defPath:owner,defHash:binding.projectMedia.defHash};
      },project.fileStamp);
      if (!assetDestinations.includes(choice.row.kind)) throw Error('Choose an assigned media Viewer from the Project explorer.');
      await openAsset(choice.row.kind,choice);
      return true;
    }
    if (message?.type==='viewerHistory') {
      const navigation=require('./viewer_navigation');
      if(message.direction==='ready')navigation.registerEditorHistory(panel,historyPoint);
      else if(message.direction!=='edit')
        return require('./viewer_history_controls').handle(message,panel,()=>navigation.editorHistoryPoint(panel,true));
      return true;
    }
    if (presentation.isMessage(message)) return presentation.handle(message, panel);
    if (owner && await require('./engine_selector').handle(message, owner, panel)) return true;
    if (message?.type === 'ikemakerToolbarPreference') return require('./toolbar_access').save(message);
    if (message?.surface === SURFACE && (exact(message, 'viewerToolbarReady', 'surface', 'mode') ||
        exact(message, 'viewerToolbarActivityReady', 'surface') ||
        exact(message, 'viewerToolbarActivitySave', 'surface', 'activity') ||
        exact(message, 'viewerToolbarSave', 'surface', 'preferences'))) {
      if(message.type==='viewerToolbarReady')require('./viewer_navigation').registerEditorHistory(panel,historyPoint);
      return toolbar.handle(message,panel,{ menuGroups:menus, actionAvailability: item => {
        const reason=denial(actions.get(item.id));
        return { enabled:!reason,reason };
      } });
    }
    if (exact(message,'viewerToolbarAction','actionId') && actions.has(message.actionId)) {
      await dispatch(actions.get(message.actionId));
      return true;
    }
    if (exact(message,'ikemenBrowserShortcut')) {
      await dispatch('viewer-browser');
      return true;
    }
    if (exact(message,MESSAGE_TYPE,'slotId') && model.slots.includes(message.slotId)) {
      await dispatch(message.slotId);
      return true;
    }
    if (exact(message,runOptions.MESSAGE,'action','binding') && message.binding===runBinding && permittedRun.has(message.action)) {
      await dispatch(message.action);
      return true;
    }
    for (const [type,route] of [[strip.OPEN_DEF_MESSAGE,'def'],[strip.OPEN_CODE_MESSAGE,'code'],[strip.OPEN_NAVIGATOR_MESSAGE,'navigator'],
      [strip.OPEN_RESOURCES_MESSAGE,'resources'],[roster.MESSAGE,'roster']]) {
      if (exact(message,type)) { await dispatch(route); return true; }
    }
    if (exact(message, entity.SWITCH_MESSAGE, 'identity', 'revision') && message.identity === identity && message.revision === 1) {
      try { live(); } catch (error) {
        await publish();
        throw error;
      }
      panel.reveal?.(panel.viewColumn, false);
      return true;
    }
    if (exact(message, entity.CLOSE_MESSAGE, 'identity', 'revision') && message.identity === identity && message.revision === 1) {
      if (await require('./viewer_close').prepare([panel], vscode) && panel.active) panel.dispose();
      return true;
    }
    return false;
  }
  return { publish, receive };
}

module.exports = { html, style, mountScript, afterHeaderScript, createHandler };

