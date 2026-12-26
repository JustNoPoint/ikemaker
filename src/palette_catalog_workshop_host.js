'use strict';
/* Workshop host for Palette catalog traffic. Reads tolerate drafts; every mutation is serialized on
   controller.locked, revalidated against the exact archive bytes + Character DEF, and never writes raw. */
const fs = require('node:fs');
const { hash } = require('./mutation_safety');
const { characterPanelOwners } = require('./character_view_policy');
const { readOwner } = require('./viewer_character_owner_choice');
const { fileStamp } = require('./sff_workspace_destinations');
const { isClosingFile, isClosingOwner } = require('./authoring_context_registry');
const { paletteWorkspaceService } = require('./palette_workspace_service');
const assetWorkspace = require('./asset_workspace');
const { dispatch } = require('./sff_catalog_bridge');

const SELECTIONS = new Set(['selectPalette', 'associatedSpriteSelect', 'paletteSpriteMode']);
const CHANGED = 'The Workshop palette or archive changed. Refresh Palette Browser and select the palette again.';
const DEF = 'Choose the exact Character DEF for this Workshop.';
const DRAFT = 'Finish or set aside the current paint, Bank B, or Workshop draft before changing palettes.';
const BUSY = 'Palette Workspace is already completing another operation for this target.';

async function dispatchWorkshop(controller, state, message, { vscode, hasPaletteTaskDraft }) {
  const { filename, ownerPanel } = state, key = filename.toLowerCase();
  const snap = { ...message, request: message.request && typeof message.request === 'object' ? { ...message.request } : message.request };
  const service = paletteWorkspaceService();
  const defs = characterPanelOwners(ownerPanel), [def] = defs, defKey = JSON.stringify(defs);
  const ownerKey = JSON.stringify([filename, defKey]);
  const archiveStamp = fileStamp(filename), defStamp = def && fileStamp(def);
  
  const post = body => state.post({ type: 'sffCatalogReply', bindingGeneration: snap.bindingGeneration,
    sourceFingerprint: snap.sourceFingerprint, requestId: snap.requestId, ownerKey, ...body });
  const reply = text => post({ error: String(text || CHANGED) });

  function assertCurrent(requireFocus=true) {                                  // own lock sets state.busy: never reject on it
    const current = service.snapshot(filename);
    if (vscode.workspace.isTrusted !== true || controller.targets.get(key) !== state ||
        controller.targetPanels.get(key) !== ownerPanel || state.inlineSource || !ownerPanel ||
        (requireFocus && (ownerPanel.active !== true || ownerPanel.visible === false)) || isClosingFile(filename) ||
        state.paletteOwnerEpoch !== snap.bindingGeneration || current.stale || !archiveStamp ||
        fileStamp(filename) !== archiveStamp || current.target?.byteHash !== snap.sourceFingerprint ||
        hash(fs.readFileSync(filename)) !== snap.sourceFingerprint) throw Error(CHANGED);
    if (defs.length > 1 || (!def && state.layerExportOwnerRequired) ||
        JSON.stringify(characterPanelOwners(ownerPanel)) !== defKey) throw Error(DEF);
    const session = current;
    if (!def) return session;
    const owner = readOwner(filename, 'sff', def, { openDocuments: vscode.workspace.textDocuments });
    if (!owner || !defStamp || isClosingOwner(def) || fileStamp(def) !== defStamp)
      throw Error('The Character DEF or its SFF assignment changed.');
    if (owner.dirty) throw Error('Save or revert the exact Character DEF before using Table tools.');
    return session;
  }
  async function draftActive() {
    const current=service.snapshot(filename);
    if(hasPaletteTaskDraft(filename,current,{...state,busy:false})||current.interaction?.checkpoints?.length)return true;
    let bankDirty = false;
    const clean = await assetWorkspace.capture(ownerPanel, s => { bankDirty = s.state?.bankBWorkingDraft?.dirty === true; }, 'palette-workshop-task');
    return !clean || bankDirty;
  }
  const focus = async (file, opts) => { if(!await controller.focusTargetTool(vscode.Uri.file(file), opts))throw Error('Workshop could not focus the selected tool.'); };
  const checkReview = async () => { assertCurrent(); if (await draftActive()) throw Error(DRAFT); return assertCurrent(); };
  const bridge = () => dispatch(snap, { filename, ownerKey, assertCurrent, post: state.post });

  if (snap.request === null || snap.request === undefined) {
    try { assertCurrent(); return await bridge(); } catch (e) { return reply(e && e.message); }
  }
  if (state.busy) return reply(BUSY);                          // structured reject, never queues or hangs
  return controller.locked(state, async () => {
    let session;
    try {
      session = assertCurrent();
      if (snap.request?.type!=='focusTool' && await draftActive()) throw Error(DRAFT);
      session = assertCurrent();                               // recheck the snapshot after the await
    } catch (e) { return reply(e && e.message); }
    if (snap.request?.type==='floatCatalog'){
      try{
        const note=await require('./palette_catalog_link')({vscode,filename,panel:ownerPanel,message:snap,assertBound:()=>assertCurrent(false)});
        assertCurrent(false);
        return post({note,catalog:require('./palette_workshop_browser').modelFor(filename)});
      }catch(error){return reply(error.message)}
    }
    if (SELECTIONS.has(snap.request?.type)) return bridge();
    const revision = snap.request?.revision;
    const assertDelete = () => {                               // delete may only proceed on the reviewed revision
      const fresh = assertCurrent();
      if(fresh.revision!==revision||snap.request.expectedHash!==snap.sourceFingerprint)throw Error(CHANGED);

      return fresh;
    };
    let outcome;
    try {
      outcome = snap.request.type === 'deleteUnusedPalettes'
        ? await require('./palette_table_cleanup').run({ vscode, filename, tool: 'unused',
            archive: require('./sff_reader').readSff(filename), defs, verifyWorkshop: checkReview, assertCurrent: assertDelete })
        : await require('./palette_catalog_actions').runCatalogAction(filename, snap.request, { assertCurrent, checkReview, focus });
    } catch (e) { return reply(e && e.message); }
    if(!outcome?.saved){
      try{
        assertCurrent();
        return post({note:typeof outcome==='string'?outcome:'No palettes deleted.',catalog:require('./palette_workshop_browser').modelFor(filename)});
      } catch(error){return reply(error.message)}
    }
    try { controller.publish(state);
    await require('./sff_viewer').refreshRestoredSprites(filename);
    await require('./sff_browser').refresh(filename);
    } catch(error){return reply('Cleanup saved. Reopen the archive to refresh: '+error.message)}
    return post({ note: String(outcome.message || 'Palette table updated.'), archiveChanged: true,
      archiveFingerprint: hash(outcome.buffer) });
  });
}
module.exports = { dispatchWorkshop };
