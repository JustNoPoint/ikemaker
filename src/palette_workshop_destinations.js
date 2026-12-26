'use strict';

const { randomUUID } = require('node:crypto');
const { readSff } = require('./sff_reader');
const { hash } = require('./mutation_safety');
const { readOwner, identity } = require('./viewer_character_owner_choice');
const { isClosingOwner } = require('./authoring_context_registry');
const { characterPanelOwners } = require('./character_view_policy');
const { capture } = require('./asset_workspace');
const sff = require('./sff_workspace_destinations');
const projectExplorer = require('./viewer_project_explorer');

const READY = 'paletteWorkshopDestinationsReady';
const STATE = 'paletteWorkshopDestinationState';
const PROJECT = 'paletteWorkshopProjectExplorerOpen';
const PROJECT_EVENT = 'ikemaker-palette-project-change';
const ownerUpdates = new WeakMap();
const historySnapshots = new WeakMap();
const pendingNavigation = new WeakMap();
const UNAVAILABLE = 'Open a Palette Workshop on an exact character SFF to use this shortcut.';
const STALE = 'The Palette Workshop, selected Character DEF or archive changed. Reopen this destination.';
const DRAFT = 'Finish or revert pending Workshop edits before opening this destination.';
// Only verified, clean Palette Editing may be replaced by an ordinary viewer click.
const SPRITE_PLACEMENT = Object.freeze({ sprite: 'here', spriteBeside: 'beside', spriteTab: 'tab', spriteWindow: 'window' });
// The AIR Viewer header routes, whose source check runs again after the new AIR tab takes the focus.
const ASSET_HEADER = new Set(['animationViewer', 'animationBeside', 'animationTab', 'animationWindow',
  'soundViewer', 'soundBeside', 'soundTab', 'soundWindow']);

function attach(panel, api, filename, snapshot, hasDraft, canLeave, prepareNavigation) {
  let bound, published, disposed = false, busy = false, refreshPending = false;
  const waiters = new Set();
  const finishNavigation = ok => {
    pendingNavigation.delete(panel);
    for (const finish of waiters) finish(ok);
  };
  panel.onDidDispose(() => {
    disposed = true;
    finishNavigation(false);
    ownerUpdates.delete(panel);
    historySnapshots.delete(panel);
  });
  const stillBound = () => !disposed && snapshot()?.context?.kind === 'existing-sff';
  const active = () => stillBound() && panel.active && panel.visible !== false;
  const ownerPaths = () => characterPanelOwners(panel);
  const observe = () => {
    const archiveStamp = sff.fileStamp(filename);
    const archive = readSff(filename);
    const archiveHash = hash(archive.buffer);
    if (!archiveStamp || archiveStamp !== sff.fileStamp(filename) || snapshot()?.target?.byteHash !== archiveHash)
      throw Error(STALE);
    const candidates = ownerPaths();
    const ownerPath = candidates.length === 1 ? candidates[0] : '';
    const ownerStamp = sff.fileStamp(ownerPath);
    const activeOwner = readOwner(filename, 'sff', ownerPath, { openDocuments: api.workspace.textDocuments });
    if (ownerPath && (isClosingOwner(ownerPath) || ownerStamp !== sff.fileStamp(ownerPath))) throw Error(STALE);
    const binding = randomUUID();
    const state = { sffPath: filename, archive, archiveHash, boundBytes: archive.buffer, archiveStamp, ownerStamp,
      ownerPath, activeOwner, binding, panel, runContext: { filename, binding } };
    state.projectExplorer = activeOwner ? projectExplorer.snapshot(sff.ownerRoute(state,api,isClosingOwner),sff.fileStamp,'sff') : null;
    return state;
  };
  const ownerCurrent = state => {
    const candidates = ownerPaths();
    if (!state.ownerPath) return !candidates.length;
    return candidates.length === 1 && identity(candidates[0]) === identity(state.ownerPath) &&
      !isClosingOwner(state.ownerPath) && sff.fileStamp(state.ownerPath) === state.ownerStamp;
  };
  const cleanOwner = state => {
    if (!state.activeOwner) throw Error(UNAVAILABLE);
    const fresh = readOwner(filename, 'sff', state.ownerPath, { openDocuments: api.workspace.textDocuments });
    if (!fresh || fresh.defHash !== state.activeOwner.defHash) throw Error(STALE);
    if (fresh.dirty) throw Error('Save or revert the exact Character DEF before opening this destination.');
  };
  // Capture identity and selection from the host, never a history message from the page.
  historySnapshots.set(panel, () => {
    const state = bound, session = snapshot();
    if (!state?.activeOwner || state !== published || !stillBound() || session.stale || !canLeave?.() || hasDraft() ||
        !ownerCurrent(state) || session.target?.byteHash !== state.archiveHash ||
        sff.fileStamp(filename) !== state.archiveStamp) return null;
    cleanOwner(state);
    const { sprite, palette } = session.selection || {};
    const { exactSprite, exactPalette } = require('./palette_workspace_route');
    const selected = { sprite: exactSprite(state.archive, sprite), palette: exactPalette(state.archive, palette) };
    if (!selected.sprite || !selected.palette ||
        selected.sprite.group !== sprite.group || selected.sprite.number !== sprite.number ||
        selected.palette.group !== palette.group || selected.palette.number !== palette.number) return null;
    return {
      filename, kind: 'palette', panel, ownerDef: state.ownerPath,
      reference: { selection: selected, archiveHash: state.archiveHash, defHash: state.activeOwner.defHash }
    };
  });
  // The common toolbar can announce itself before this panel has published its owner.
  // Wait only for the first exact binding, never for a draft or a different owner to become usable.
  pendingNavigation.set(panel, expectedOwner => {
    const paths = ownerPaths(), session = snapshot();
    if (disposed || !active() || session.stale || !canLeave?.() || hasDraft() ||
        paths.length !== 1 || identity(paths[0]) !== identity(expectedOwner) || isClosingOwner(paths[0])) return false;
    const owner = readOwner(filename, 'sff', paths[0], { openDocuments: api.workspace.textDocuments });
    if (!owner || owner.dirty) return false;
    const revision = session.revision, sessionId = session.sessionId, archiveHash = session.target?.byteHash;
    return new Promise(resolve => {
      const finish = ok => {
        clearTimeout(timer);
        waiters.delete(finish);
        const current = ok && !disposed && snapshot();
        resolve(Boolean(current && current.revision === revision && current.sessionId === sessionId &&
          current.target?.byteHash === archiveHash && bound?.activeOwner?.defHash === owner.defHash));
      };
      const timer = setTimeout(() => finish(false), 5000);
      waiters.add(finish);
    });
  });
  const publish = async () => {
    if (disposed) return;
    if (busy) { refreshPending = true; return; }
    if (!bound || !ownerCurrent(bound) || bound.archiveHash !== snapshot()?.target?.byteHash) bound = observe();
    const model = sff.projection(bound, api, isClosingOwner);
    const ownerReason = !model.def.available ? model.def.reason : bound.activeOwner.dirty ?
      'Save or revert the exact Character DEF before opening this destination.' : '';
    const observed = bound;
    const state = { type: STATE, model: { ...model, archiveHash: bound.archiveHash, ownerReason,
      projectExplorer: bound.projectExplorer ? projectExplorer.projection(bound.projectExplorer,bound.binding,false) : null } };
    const send = async navigationCapture => {
      const sent = await panel.webview.postMessage(navigationCapture ? { ...state, navigationCapture } : state);
      if (sent !== false && !disposed && bound === observed) published = observed;
      return sent;
    };
    if (!prepareNavigation || !observed.activeOwner) return send();
    // Only the opening route can consume this first owner publication. Never reuse a startup
    // capture on an existing Workshop, a later owner update, or another navigation.
    const prepare = prepareNavigation;
    prepareNavigation = undefined;
    const initial = snapshot();
    const revision = initial.revision, sessionId = initial.sessionId;
    const selection = JSON.stringify(initial.selection);
    const unchanged = () => {
      const session = snapshot();
      return !disposed && bound === observed && session?.revision === revision &&
        session.sessionId === sessionId && session.target?.byteHash === observed.archiveHash &&
        JSON.stringify(session.selection) === selection && ownerCurrent(observed);
    };
    const current = () => unchanged() && published === observed;
    const clean = await prepare(panel, message => {
      if (!unchanged()) return false;
      return send({ ...message, binding: observed.binding, sessionId, revision, selection: initial.selection });
    }, current);
    return Boolean(clean && clean.current() && current());
  };
  const publishOwnerChange = () => {
    finishNavigation(false);
    bound = null;
    if (busy) { refreshPending = true; return; }
    void publish().catch(error => {
      if (!disposed) {
        void panel.webview.postMessage({type:STATE,model:null});
        api.window.showWarningMessage('Palette Workshop: ' + error.message);
      }
    });
  };
  ownerUpdates.set(panel,publishOwnerChange);
  panel.webview.onDidReceiveMessage(async message => {
    const { type } = message || {};
    if (type !== READY && type !== PROJECT && type !== sff.MESSAGE && type !== sff.runMessage) return;
    try {
      if (type === READY) {
        if (Object.keys(message).length === 1) {
          try {
            const result = await publish();
            finishNavigation(Boolean(result !== false && bound && bound === published && !disposed));
          } catch (error) {
            finishNavigation(false);
            throw error;
          }
        }
        return;
      }
      const isProject = type === PROJECT;
      if (!active() || busy || !bound || message.binding !== bound.binding || (isProject && api.workspace.isTrusted === false)) return;
      const state = bound, start = snapshot()?.revision;
      const sourceCurrent = () => stillBound() && start === snapshot()?.revision && state === bound &&
        snapshot()?.target?.byteHash === state.archiveHash && state.archiveStamp &&
        sff.fileStamp(filename) === state.archiveStamp && ownerCurrent(state) && (!isProject || api.workspace.isTrusted !== false);
      const current = () => active() && sourceCurrent();
      const check = () => { if (!current()) throw Error(STALE); };
      const ownerRoute = () => sourceCurrent() ? sff.ownerRoute(state,api,isClosingOwner) : {available:false,reason:STALE};
      let choice = null;
      const browser = type === sff.MESSAGE && ['paletteBrowser', 'paletteBrowserFloat'].includes(message.option);
      const verifyProject = () => { choice?.verify(); };
      // Set once the clean capture and the full check (including the exact active Workshop) have passed.
      let authorized = false;
      const captureClean = async () => {
        let bankDirty = false;
        if (hasDraft() || !await capture(panel, value => { bankDirty = value.state?.bankBWorkingDraft?.dirty === true; }, 'palette-workshop-task') ||
            hasDraft() || (isProject && bankDirty)) throw Error(DRAFT);
        check();
        verifyProject();
        authorized = true;
      };
      // An AIR Viewer header route checks its source again after its new tab has taken the focus. For these
      // routes only, the Workshop must be the exact active origin until the capture authorizes the route; after
      // that every other part of the guard still holds: same binding, revision, archive stamp, owner, no draft.
      const assetHeader = !isProject && type === sff.MESSAGE && ASSET_HEADER.has(message.option);
      const airHeaderCurrent = () => (authorized || active()) && sourceCurrent() && !hasDraft();
      busy = true;
      try {
        check();
        if (isProject) {
          if (!state.projectExplorer) throw Error(UNAVAILABLE);
          choice = projectExplorer.choose(message,state.projectExplorer,ownerRoute,sff.fileStamp);
          if (['text','config'].includes(choice.row.kind)) {
            await captureClean();
            return await projectExplorer.openText(api,state.projectExplorer,{row:choice.row,verify:()=>{
              check();verifyProject();if (hasDraft()) throw Error(DRAFT);
            }});
          }
        }
        const viewer = (type === sff.MESSAGE && Object.hasOwn(SPRITE_PLACEMENT, message.option)) || choice?.row.kind === 'sff';
        if (browser || viewer) {
          if (!isProject && Object.keys(message).sort().join('|') !== 'binding|option|type') return;
          if (viewer) {
            const origin=panel.viewColumn;
            await captureClean();
            cleanOwner(state);
            const selected = snapshot().selection?.sprite;
            const row = state.archive.sprites[selected?.physicalIndex];
            if (Number.isInteger(selected?.physicalIndex) &&
                (!row || row.group !== selected.group || row.number !== selected.number)) throw Error(STALE);
            const sourceGuard = () => {
              if (!sourceCurrent() || hasDraft() || (!isProject && panel.viewColumn!==origin)) return false;
              try { cleanOwner(state); verifyProject(); return true; } catch { return false; }
            };
            const mode = isProject ? 'here' : SPRITE_PLACEMENT[message.option];
            const open = () => api.commands.executeCommand('sff.openViewer', api.Uri.file(filename), origin,
              row ? selected : undefined, { assetOpenMode: 'new', keepTextHeader: true, ownerDef: state.ownerPath,
                ...(!isProject ? {headerPlacement:{origin,beside:mode==='beside'},
                  cancelSourceNavigation:()=>api.window.showInformationMessage(STALE)} : {}),
                sourceFingerprint: state.archiveHash, sourceGuard, deferredWorkshopSelection: true,
                ...(isProject ? { cancelSourceNavigation: () => api.window.showInformationMessage(STALE) } : {}) });
            if (isProject) return open();
            return require('./viewer_navigation').switchAsset(panel, mode, open);
          }
          // The Workshop's own companion observes the same live palette. It
          // may be opened with a draft and never rebinds the editor.
          return api.commands.executeCommand('ikemen.palette.openCompanion', api.Uri.file(filename), {
            tab: 'palettes', autoFloat: message.option === 'paletteBrowserFloat'
          });
        }
        // Reuse the exact project-row routes for AIR and SND; once capture
        // authorizes navigation, the source guard can survive target focus.
        return await sff.handle(isProject ? {...message,type:projectExplorer.MESSAGE} : message, state, api, {
          current: isProject ? () => sourceCurrent() && !hasDraft() : assetHeader ? airHeaderCurrent : current,
          capture: captureClean, closing: isClosingOwner, selection: () => snapshot()?.selection?.sprite
        });
      } finally {
        busy = false;
        if (refreshPending) { refreshPending = false; publishOwnerChange(); }
      }
    } catch (error) {
      if (!disposed) api.window.showWarningMessage('Palette Workshop: ' + error.message);
    }
  });
}

function client(bridge, ready, stateType, dispatchType, unavailable, localRoutes, projectEvent) {
  let model;
  const request = option => {
    if(option==='paletteBrowserFloat'&&model?.binding&&globalThis.ikmFloatVisibleCatalog?.())return;
    if (model?.binding) bridge.postMessage({ type: dispatchType, binding: model.binding, option });
  };
  const route = (action, reason) => ({ reason: reason || '', run: () => request(action) });
  const workshop = action => {
    const [key, group] = localRoutes[action];
    if (typeof setPaletteRoute === 'function') {
      return { reason: '', run: () => {
        if (!globalThis.ikemenPaletteTaskCanOpen?.()) return 'Finish or revert the current Workshop tool before changing tasks.';
        setPaletteRoute(key, group);
      } };
    }
    if (action === 'paletteWorkshop') return { reason: '', run: () => document.querySelector('#name')?.focus() };
    return route(action, 'This task is not available in a standalone palette draft.');
  };
  const option = (action, destination) => {
    if (action === 'spritePalette') return workshop('paletteWorkshop');
    if (Object.hasOwn(localRoutes, action)) return workshop(action);
    if (destination === 'air' && action !== 'sprite')
      action = { focus: 'animationViewer', animationBeside: 'animationBeside', animationTab: 'animationTab', animationWindow: 'animationWindow',
        text: 'animationText', actions: 'animationActions' }[action];
    if (destination === 'browser' && action === 'open') action = 'paletteBrowser';
    if (destination === 'browser' && action === 'floating') action = 'paletteBrowserFloat';
    if (['paletteBrowser','paletteBrowserFloat'].includes(action)) return route(action, model ? '' : unavailable);
    if (['sprite','spriteBeside','spriteTab','spriteWindow'].includes(action)) return route(action, model ? model.ownerReason : unavailable);
    if (['quickAddSprites','advancedSffCreator','spriteBrowser','command','commandBeside','commandTab','commandWindow','commandText','soundViewer','soundBeside','soundTab','soundWindow','soundBrowser',
      'animationViewer','animationBeside','animationTab','animationWindow','animationText','animationActions','stageViewer','stageOpen','stageCreate','run','versus','training','restart'].includes(action))
      return route(action, model ? model.reasons[action] : unavailable);
    return route(action, unavailable);
  };
  const primary = destination => {
    const action = { cmd: 'command', sff: 'sprite', air: 'focus', snd: 'soundViewer',
      palettes: 'paletteWorkshop', stage: 'stageViewer', browser: 'paletteBrowser', run: 'run' }[destination];
    return action ? option(action, destination) : null;
  };
  globalThis.ikemakerPaletteDestination = { primary, option, request };
  addEventListener('message', ({ data }) => {
    if (data?.type === 'paletteWorkspaceSession' && model &&
        data.session?.context?.kind === 'existing-sff' && model.archiveHash !== data.session.target?.byteHash) {
      bridge.postMessage({ type: ready });
      return;
    }
    if (data?.type !== stateType) return;
    model = data.model;
    globalThis.ikemakerAirDefRoute = model?.def;
    globalThis.ikemakerAirCodeRoute = model?.code;
    globalThis.ikemakerAirNavigatorRoute = model?.navigator;
    globalThis.ikemakerAirResourcesRoute = model?.resources;
    globalThis.ikemakerViewerRunOptions = model?.run;
    document.dispatchEvent(new Event('ikemaker-air-def-route'));
    document.dispatchEvent(new CustomEvent(projectEvent,{detail:model?.projectExplorer || null}));
  });
  if (typeof setPaletteRoute === 'function') queueMicrotask(() => bridge.postMessage({ type: ready }));
}

function clientScript() {
  const spec = { paletteWorkshop: ['editing'], paletteLayout: ['layout'],
    paletteSeparation: ['cs'], paletteArtwork: ['images', 'template'] };
  return '(' + client.toString() + ')(vscode,' +
    JSON.stringify([READY, STATE, sff.MESSAGE, UNAVAILABLE, spec, PROJECT_EVENT]).slice(1, -1) + ');';
}

function ownerChanged(panel) { ownerUpdates.get(panel)?.(); }
function historySnapshot(panel) {
  try { return historySnapshots.get(panel)?.() || null; }
  catch (_) { return null; }
}
async function waitForHistory(panel, ownerDef) {
  if (!ownerDef) return null;
  const ready = () => {
    const point = historySnapshot(panel);
    return point && identity(point.ownerDef) === identity(ownerDef) ? point : null;
  };
  const current = ready();
  if (current) return current;
  try {
    const wait = pendingNavigation.get(panel);
    return wait && await wait(ownerDef) ? ready() : null;
  } catch (_) { return null; }
}
module.exports = { attach, clientScript, ownerChanged, historySnapshot, waitForHistory, PROJECT, PROJECT_EVENT };
