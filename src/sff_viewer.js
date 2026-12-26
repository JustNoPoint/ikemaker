'use strict';
const { paletteIdentityDisplay } = require('./palette_identity_display');

const vscode = require('vscode');
const fs = require('fs');
const activeDefChoice = require('./viewer_character_owner_choice');
const workspaceDestinations = require('./sff_workspace_destinations');
const projectExplorer = require('./viewer_project_explorer');
const { PAINT_LAYER_ROUTES,PAINT_REPLACEMENT,paintFocusSupported,samePaintSprite } = require('./sff_paint_layer_routes');
let sffOwnerChoiceStorage;
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');
const { readSff, parseSffBuffer, friendlyVersion, paletteRgba, paletteAct, actRgba, spritePng, spriteDataUri } = require('./sff_reader');
const { canonicalSffV2Layout } = require('./sff_v2_layout');
const { parseCsv, stringifyCsv } = require('./sff');
const { systemName, spriteSystemName } = require('./sff_names');
const { createMasterSnapshot, compareMasterSnapshot, masterLocation, writeMasterSnapshot, readMasterSnapshot } = require('./palette_master');
const { paletteRole, comparePaletteColors, reversePaletteRgb, paletteAco, paletteGpl, palettePackReadme, paletteSwatchPng, bufferWithPaletteReplacement, bufferWithPaletteAssignments, paletteScopedSprites, auditPaletteSetup } = require('./palette_editor');
const { INDEX_ORDER, REVERSED_ORDER, normalizeOrder, readAct, writeAct, orderLabel } = require('./act_palette_order');
const { paletteLibraryFiles, safePaletteSource, paletteSourceLabel, retainedPaletteActOrder, pngPaletteRgba } = require('./palette_library');
const { characterPaletteContext, libraryRoot: userPaletteRoot, listUserPalettes, userPaletteWrites, safeUserPalette } = require('./user_palette_library');
const { parseDef, sections, setSectionEntry } = require('./def_model');
const { configurationTarget } = require('./configuration_target');
const { readPalettePlan, stagePalette, stagePaletteAlias, stagePaletteInsertion, paletteInsertionPreview, batchPalettePreflight, stagePaletteBatch, stagedPaletteColorInventory, applyPaletteShifts, removeStagedPalette, stagePaletteDeletion, removeStagedPaletteDeletion, paletteId } = require('./palette_plan');
const { readLifecycleRegistry } = require('./sff_placeholder_lifecycle');
const { detectCapabilities, missingCapabilityMessage } = require('./platform_capabilities');
const { animationCategory, paletteCategory } = require('./organizer');
const { preferredViewerColumn, trackViewerPanel } = require('./viewer_group');
const { spriteSnippet } = require('./asset_controller_bridge');
const { previewPreferences, savePreviewPreference, clearGroupPreviewPreference, clearScreenPreviewPreference } = require('./palette_preview');
const { hash, transactionalWrite, transactionalWriteSet, optionsFromConfig, policyFromConfig } = require('./mutation_safety');
const { mode } = require('./experience');
const { chooseFileOrFolder } = require('./open_target_picker');
const { auditPaletteReferences, referenceFiles } = require('./palette_reference_audit');
const { reorderPaletteOptions } = require('./palette_batch_ui');
const recentFolders = require('./recent_folders');
const floatingPanelDrag = require('./floating_panel_drag');
const PALETTE_REFERENCE_FOLDER = 'paletteReferenceSources';
const PALETTE_INJECTION_FOLDER = 'paletteInjectionSources';

function spriteUsesDirectColor(sprite) {
  return sprite.colorDepth === 24 || sprite.colorDepth === 32;
}

function shaderSffCommandOptions(filename, archive, selectedIndex, override) {
  const sprite = archive?.sprites?.[Number(selectedIndex)];
  if (!sprite || sprite.index !== Number(selectedIndex)) throw new Error('Select an exact sprite before opening Shader Workshop.');
  const palette = spriteUsesDirectColor(sprite) ? null : archive.palettes?.[sprite.paletteIndex];
  const valid = !spriteUsesDirectColor(sprite) && ((Number.isInteger(override) && archive.palettes?.[override]) ||
    (Array.isArray(override) && override.length <= 256 && override.length > 0 && override.every(c => Array.isArray(c) && c.length === 4 && c.every(v => Number.isInteger(v) && v >= 0 && v <= 255))));
  return Object.freeze({ kind: 'sff', ...(valid ? {paletteOverride:override} : {}), sffPath: path.resolve(filename), selection: Object.freeze({ physicalIndex: sprite.index, group: sprite.group, number: sprite.number, palettePhysicalIndex: palette?.index ?? null }) });
}

async function chooseActOrder(resource, title, api = vscode) {
  const config = api.workspace.getConfiguration('ikemenZss', resource), remembered = normalizeOrder(config.get('actPaletteOrder', INDEX_ORDER)), other = remembered === INDEX_ORDER ? REVERSED_ORDER : INDEX_ORDER;
  const selected = await api.window.showQuickPick([
    { label: orderLabel(remembered), description: 'Remembered setting', value: remembered },
    { label: orderLabel(other), description: 'Override for this operation', value: other }
  ], { title, placeHolder: 'ACT files do not identify which program wrote their table order.' });
  if (!selected) return null;
  if (selected.value === remembered) return selected.value;
  const retention = await api.window.showQuickPick([
    { label: 'Use once', description: 'Keep the current remembered setting', remember: false },
    { label: 'Use and remember', description: 'Save as the global default for later ACT operations', remember: true }
  ], { title: `${orderLabel(selected.value)} — preference` });
  if (!retention) return null;
  if (retention.remember) {
    await config.update('actPaletteOrder', selected.value, api.ConfigurationTarget.Global);
    if (normalizeOrder(config.get('actPaletteOrder', INDEX_ORDER)) !== selected.value) api.window.showInformationMessage('The ACT order was used once, but a more specific VS Code setting overrides the global preference. No workspace or project setting was changed.');
  }
  return selected.value;
}
const { characterLabel, reusableViewColumn, registerCharacterPanel, addCharacterPanelOwner, rebindCharacterPanel, hasCharacterPanel } = require('./character_view_policy');
const { isClosingOwner } = require('./authoring_context_registry');
const { workspaceExperience } = require('./experience_model');
const { workflowFor, workflowHtml, advancedActionBarHtml, taskRecipesHtml, workflowClientScript } = require('./guided_workflows');
const { launchControlsHtml, launchControlsClientScript, handleLaunchMessage } = require('./launch_controls');
const { parseIndexMacro, applyIndexMacro, trayHtml: paletteReferenceTrayHtml, trayClientScript: paletteReferenceTrayClientScript } = require('./palette_reference_tray');
const { selectionHtml: paletteSelectionHtml, selectionClientScript: paletteSelectionClientScript } = require('./palette_selection_operations');
const { styles: paletteWorkshopStyles, mainClientScript: paletteWorkshopBaseClientScript } = require('./palette_workshop_layout');
const { clientScript: sffQuickControlsClientScript } = require('./sff_quick_controls');
const sffAddSpritesWorkspace = require('./sff_add_sprites_workspace');
const sffAddSpritesDialog = require('./sff_add_sprites_dialog');
const { chooseSffBatchScope } = require('./sff_commands');
const { parseAirSources, reviewFrameUses } = require('./sff_air_frame_uses');
const { configurePaletteWorkspaceService, paletteWorkspaceService, planEvidence, sameEvidence } = require('./palette_workspace_service');
const { configurePaletteWorkspaceController } = require('./palette_workspace_controller');
const characterPaletteSync = require('./character_palette_sync');
const sffViewOrganization = require('./sff_view_organization');
const sffBatchScope = require('./sff_batch_scope');
const { selectByEvidence } = require('./sff_selection_evidence');
const { scanExactRenderedDuplicates, exactDuplicateIndices } = require('./sff_exact_duplicate_scan');
const selectionRequests = new WeakMap();
const { planSpritePngExports, executeSpritePngExport } = require('./sff_export_plan');
const { analyzeGroupRename } = require('./sff_group_rename');
const { planSequentialAddition, requireUnusedIdentity, planIdentityInsertion } = require('./sff_manifest_operations');
const paletteWorkshopClientScript = retainInspector => `globalThis.ikemenSffSelectSprite=selectSprite;const ikemenLegacyLeft1=document.getElementById('left1');if(ikemenLegacyLeft1){const retained=document.createElement('div');retained.id='sffLegacyLeft1';retained.hidden=true;while(ikemenLegacyLeft1.firstChild)retained.append(ikemenLegacyLeft1.firstChild);ikemenLegacyLeft1.parentElement.append(retained)}${paletteWorkshopBaseClientScript(retainInspector,retainInspector)}${sffQuickControlsClientScript()}(${require('./sff_preview_palette').exposeSffPaletteReset.toString()})(document);(${require('./sff_preview_palette').exposeSffPaletteFollow.toString()})(document,followSpritePalette,changeFollowSpritePalette);${sffAddSpritesDialog.clientScript()}for(const action of ['createPaletteFromSelected','stagePaletteDeletion']){let button=document.getElementById(action);if(!button){button=document.createElement('button');button.id=action;button.hidden=true;document.body.append(button)}button.onclick=()=>window.ikemenStageEmbeddedPalette(action,false)}
  window.ikemenEmbeddedPaletteStageReason = action => {
    const value = document.getElementById('paletteSelect')?.value;
    const palette = value !== '' && value !== undefined ? model.palettes[Number(value)] : null;
    if (model.transfer || !['2.0','2.1'].includes(model.version)) return 'Staged palette changes require an ordinary SFF 2.0 or 2.1 Viewer.';
    if (document.body.inert || !globalThis.ikemenSffBindingCanChange(false)) return 'Finish the current action and save or revert pending sprite edits first.';
    if (!inspectorPaletteReady || !palette || !displayedPaletteColors) return 'Wait for the exact embedded palette to load.';
    if (inspectorPaletteEditing || importedPaletteColors !== null) return 'Save or reset pending color edits and cancel any imported/compared preview first.';
    if (paletteWorkspaceSession?.preview?.dirty || paletteWorkspaceSession?.candidate?.active) return 'Save or reset the pending Palette Workshop preview before staging.';
    if (['choosing','reviewed','running','adopted-cleanup-required'].includes(paletteWorkspaceSession?.buildAttempt?.status)) return 'Finish the pending Palette Workshop build or recovery first.';
    if (model.palettes.filter(p => p.group === palette.group && p.number === palette.number).length !== 1) return 'This palette ID is ambiguous. Resolve its duplicate archive entries before staging.';
    if (action === 'createPaletteFromSelected' && (displayedPaletteCount !== 256 || displayedPaletteColors.some((c,i) => c[3] !== (i === 0 ? 0 : 255)))) return 'A generated ACT needs 256 colors with slot 0 transparent and all other slots opaque.';
    return '';
  };
  window.ikemenStageEmbeddedPalette = (action, inspector = false) => {
    const reason = window.ikemenEmbeddedPaletteStageReason(action);
    if (reason) {
      inspectorPalette?.reportExchange(reason);
      document.getElementById('paletteStatus').textContent = reason;
      return;
    }
    const palette = model.palettes[Number(document.getElementById('paletteSelect').value)];
    vscode.postMessage({type:action,paletteIndex:palette.index,paletteGroup:palette.group,paletteNumber:palette.number,bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint,inspectorPalette:inspector});
  };
  let paletteSyncFlow=document.getElementById('paletteSync');if(!paletteSyncFlow){paletteSyncFlow=document.createElement('button');paletteSyncFlow.id='paletteSync';paletteSyncFlow.hidden=true;document.body.append(paletteSyncFlow)}paletteSyncFlow.onclick=()=>vscode.postMessage({type:'sffAction',action:'paletteSync'})`;
let activeSffPanel = null;
// The one panel Ctrl+Alt+O may drive: the active, visible, non-transfer SFF Viewer or SFF Workspace editor.
const ORGANIZER_SHORTCUT_VIEWS=new Set(['ikemenSffViewer','ikemen.sffWorkspace']);
function organizerShortcutTarget(){const found=[...sffPanels].filter(panel=>{const owner=sffPanelOwners.get(panel);return ORGANIZER_SHORTCUT_VIEWS.has(panel.viewType)&&panel.active&&panel.visible&&owner&&!owner.disposed&&!owner.transferPinned;});return found.length===1?found[0]:null;}
// Ctrl+Alt+L / Ctrl+Alt+R drive the panes of the same two views as Ctrl+Alt+O: the SFF Viewer and the SFF Workspace editor (what Ctrl+P opens). Both render the one SFF Viewer page; transfer viewers and every other viewer stay out.
const PANEL_SHORTCUT_VIEWS=ORGANIZER_SHORTCUT_VIEWS;
function panelShortcutTarget(){const found=[...sffPanels].filter(panel=>{const owner=sffPanelOwners.get(panel);return PANEL_SHORTCUT_VIEWS.has(panel.viewType)&&panel.active&&panel.visible&&owner&&!owner.disposed&&!owner.transferPinned;});return found.length===1?found[0]:null;}
function syncOrganizerShortcut(){void vscode.commands.executeCommand('setContext','ikemen.sffOrganizerShortcut',Boolean(organizerShortcutTarget()));void vscode.commands.executeCommand('setContext','ikemen.sffPanelShortcut',Boolean(panelShortcutTarget()));}
const sffPanels = new Set();
const sffPanelsByFile = new (require('./multi_viewer_registry').MultiViewerRegistry)();
const sffPanelOwners = new WeakMap();
const sffPanelLifecycle = new WeakSet();
let sffPanelSequence = 0;
const sffPaletteSyncByFile = new Map();
let sffExtensionContext = null;
let viewOrganizationStore = null;
const closedSffViewStates=require('./sff_view_state_store').createSffViewStateStore();
const CHARACTER_SYNC_FOLDERS_KEY = 'ikemaker.characterPaletteSyncFolders.v1';

function characterSyncFolderKey(filename, ownerDef) { return path.resolve(ownerDef ? path.dirname(ownerDef) : path.dirname(filename)).toLowerCase(); }
async function characterSyncOwner(filename, ownerDefs) { const choices=[...new Set((ownerDefs||[]).filter(value=>typeof value==='string'&&path.isAbsolute(value)).map(value=>path.resolve(value)))];if(choices.length<2)return choices[0]||'';const picked=await vscode.window.showQuickPick(choices.map(value=>({label:path.basename(path.dirname(value)),description:value,value})),{title:'Choose the character whose palette-image folder will be synchronized',placeHolder:'Shared SFFs keep a separate folder choice for each character.'});return picked?.value||null; }
async function paletteSyncFolder(filename, ownerDef, change=false) { const storage=sffExtensionContext?.workspaceState,key=characterSyncFolderKey(filename,ownerDef),folders=storage?.get(CHARACTER_SYNC_FOLDERS_KEY,{})||{};let folder=folders[key];if(change||!folder||!fs.existsSync(folder)){const picked=await vscode.window.showOpenDialog({title:`Choose palette-image folder for ${path.basename(path.dirname(ownerDef||filename))}`,openLabel:'Use for This Character',defaultUri:folder?vscode.Uri.file(folder):vscode.Uri.file(path.dirname(ownerDef||filename)),canSelectFiles:false,canSelectFolders:true,canSelectMany:false});if(!picked?.[0])return null;folder=path.resolve(picked[0].fsPath);await storage?.update(CHARACTER_SYNC_FOLDERS_KEY,{...folders,[key]:folder});}return folder; }
async function resolvePaletteSyncConflicts(review) { const conflicts=review.rows.filter(row=>row.status==='conflict'),resolutions={};if(!conflicts.length)return resolutions;const choices=[{label:'Review each conflict…',description:'Choose Images or SFF separately for every conflicting palette.',value:'each'},...(!conflicts.some(row=>row.canImport===false)?[{label:'Use Images for all conflicts',description:'Import the image color tables into matching SFF palettes.',value:'import'}]:[]),{label:'Use SFF for all conflicts',description:'Export the SFF color tables into matching images.',value:'export'}],choice=await vscode.window.showQuickPick(choices,{title:`Resolve ${conflicts.length} two-way palette conflict${conflicts.length===1?'':'s'}`,placeHolder:'IKEMaker will not guess which colors should win. Linked destinations can only export until detached or rebuilt.'});if(!choice)return null;if(choice.value!=='each'){for(const row of conflicts)resolutions[row.id]=choice.value;return resolutions;}for(const row of conflicts){const selected=await vscode.window.showQuickPick([...(row.canImport===false?[]:[{label:'Use Image Colors',description:path.basename(row.image.filename),value:'import'}]),{label:'Use SFF Colors',description:`Palette ${row.id}${row.canImport===false?' · '+(row.importBlockedReason||'linked destination; import unavailable'):''}`,value:'export'}],{title:`Palette ${row.id} changed on both sides`});if(!selected)return null;resolutions[row.id]=selected.value;}return resolutions; }
async function mapPaletteSyncFolders(fresh, folder, direction) {
  let review = characterPaletteSync.inspect(fresh, folder, direction, fs), mappings = {...review.folderGroups}, groupNames = {...review.groupNames}, exportFolders = {...review.exportFolders};
  const unresolved = [...new Set(review.blockers.filter(item => item.code === 'unmapped-folder').map(item => item.folder))];
  if (!unresolved.length) return review;
  const groups = [...new Map((fresh.palettes || []).map(item => [Number(item.group), true])).keys()].sort((left, right) => left - right), counts = new Map();
  for (const palette of fresh.palettes || []) counts.set(Number(palette.group), (counts.get(Number(palette.group)) || 0) + 1);
  for (const namedFolder of unresolved) {
    const choice = await vscode.window.showQuickPick(groups.map(group => ({ label: `Palette group ${group}`, description: `${counts.get(group)} embedded palette${counts.get(group) === 1 ? '' : 's'} · ${namedFolder}\\001… becomes ${group},1…`, group })), { title: `Map palette folder “${namedFolder}”`, placeHolder: 'Choose the exact palette group. Folder order is never guessed.' });
    if (!choice) return null;
    mappings[namedFolder] = choice.group;
    const basename = namedFolder.replace(/\\/g, '/').split('/').filter(Boolean).pop();
    const naming = await vscode.window.showQuickPick([
      { label: `Use “${basename}” as the Group ${choice.group} Name`, description: 'Save it as IKEMaker metadata and bind this exact folder for named-folder exports.', value: 'name' },
      { label: 'Map Folder Without Naming the Group', description: 'Use this folder for sync only. No group name or export folder is inferred.', value: 'map' }
    ], { title: `Name palette group ${choice.group}?`, placeHolder: 'Folder mapping and IKEMaker group naming are separate choices.' });
    if (!naming) return null;
    if (naming.value === 'name') { groupNames[choice.group] = basename; exportFolders[choice.group] = namedFolder; }
  }
  review = characterPaletteSync.inspect(fresh, folder, direction, fs, { folderGroups: mappings, groupNames, exportFolders });
  return review;
}
async function managePaletteSyncMetadata(fresh, folder) {
  let review = await mapPaletteSyncFolders(fresh, folder, 'both'); if (!review) return null;
  if (review.blockers.length) throw new Error(review.blockers.map(item => item.message).slice(0, 12).join('\n'));
  const groups = [...new Set((fresh.palettes || []).map(item => Number(item.group)))].sort((a,b)=>a-b), counts = new Map();for(const item of fresh.palettes||[])counts.set(Number(item.group),(counts.get(Number(item.group))||0)+1);
  const picked = await vscode.window.showQuickPick(groups.map(group=>({label:`Palette group ${group}${review.groupNames[group]?` · ${review.groupNames[group]}`:''}`,description:`${counts.get(group)} embedded palette${counts.get(group)===1?'':'s'}${review.exportFolders[group]?` · named export folder: ${review.exportFolders[group]}`:''}`,group})),{title:'Manage IKEMaker Palette Group Names & Folders',placeHolder:'Choose a real palette group in the current SFF.'});if(!picked)return null;
  const mapped = Object.entries(review.folderGroups).filter(([,group])=>Number(group)===picked.group).map(([name])=>name);
  const operation = await vscode.window.showQuickPick([
    ...(mapped.length?[{label:'Use a Mapped Folder Name',description:'Adopt one exact folder basename as the IKEMaker group name and named-export binding.',value:'folder-name'}]:[]),
    {label:'Set IKEMaker Group Name…',description:'Names the group in IKEMaker metadata only; the SFF format is unchanged.',value:'name'},
    {label:'Set Named Export Folder…',description:'Choose an exact relative folder binding; no existing folder is renamed.',value:'export-folder'},
    {label:'Choose Default Export Layout…',description:'Choose flat group-index files or one named folder per palette group.',value:'layout'},
    {label:'Clear Group Name and Export Folder',description:'Keep sync mappings, but remove this group’s optional name and export binding.',value:'clear'}
  ],{title:`Palette group ${picked.group}`,placeHolder:'Metadata changes are reviewed and saved separately from palette colors.'});if(!operation)return null;
  const groupNames={...review.groupNames},exportFolders={...review.exportFolders};
  if(operation.value==='folder-name'){
    const selected=await vscode.window.showQuickPick(mapped.map(folderName=>({label:folderName,description:'Exact reviewed relative folder',folderName})),{title:`Use which folder for palette group ${picked.group}?`});if(!selected)return null;groupNames[picked.group]=selected.folderName.split('/').pop();exportFolders[picked.group]=selected.folderName;
  }else if(operation.value==='name'){
    const value=await vscode.window.showInputBox({title:`IKEMaker name for palette group ${picked.group}`,value:groupNames[picked.group]||'',prompt:'This is IKEMaker metadata. It does not rename an existing folder or change the SFF.',validateInput:value=>{try{characterPaletteSync.normalizeGroupNames({...groupNames,[picked.group]:value});return null}catch(error){return error.message}}});if(value===undefined)return null;groupNames[picked.group]=value;
  }else if(operation.value==='export-folder'){
    const value=await vscode.window.showInputBox({title:`Named export folder for palette group ${picked.group}`,value:exportFolders[picked.group]||groupNames[picked.group]||'',prompt:'Enter an exact safe relative folder. Existing folders are not renamed.',validateInput:value=>{try{characterPaletteSync.normalizeExportFolders({...exportFolders,[picked.group]:value});return null}catch(error){return error.message}}});if(value===undefined)return null;exportFolders[picked.group]=value;
  }else if(operation.value==='layout'){
    const selected=await vscode.window.showQuickPick([{label:'Named Group Folders',description:'Group 1 stays at the root; every other group uses its explicit named folder.',value:'named-folders'},{label:'Flat Group-Index Files',description:'Save every palette as group-index.png in one folder.',value:'group-index'}],{title:'Default layout for new palette-image exports'});if(!selected)return null;review.exportLayout=selected.value;
  }else{delete groupNames[picked.group];delete exportFolders[picked.group];}
  return characterPaletteSync.inspect(fresh,folder,'both',fs,{folderGroups:review.folderGroups,groupNames,exportFolders,exportLayout:review.exportLayout});
}
async function runNewPaletteFolderExport(filename, fresh, review) {
  const layout=await vscode.window.showQuickPick([{label:'Named Group Folders',description:'Group 1 at root; explicitly named groups in their own folders.',value:'named-folders'},{label:'Flat Group-Index Files',description:'All palettes in one folder as group-index.png.',value:'group-index'}],{title:'Save Palette Images As…',placeHolder:'The destination must be empty; no current palette folder will be reorganized.'});if(!layout)return;
  const picked=await vscode.window.showOpenDialog({title:'Choose a new empty folder for the palette-image export',openLabel:'Use Empty Folder',canSelectFiles:false,canSelectFolders:true,canSelectMany:false});if(!picked?.[0])return;const destination=path.resolve(picked[0].fsPath),plan=characterPaletteSync.planNewExport(fresh,review,destination,layout.value);
  const groupLines=[...new Set([...review.palettes.values()].map(item=>Number(item.coordinate.group)))].sort((a,b)=>a-b).map(group=>`Group ${group}${review.groupNames[group]?` · ${review.groupNames[group]}`:''}${layout.value==='named-folders'&&group!==1?` → ${review.exportFolders[group]||'(missing folder binding)'}`:''}`);
  const confirmed=await vscode.window.showWarningMessage(`Create ${plan.count} palette images in this empty folder?`,{modal:true,detail:[`Destination: ${destination}`,`Layout: ${layout.label}`,`Template/index plane: ${review.templateImage} (palette 1,0)`,...groupLines,`${plan.totalBytes.toLocaleString()} encoded bytes plus folders`,`No existing files will be replaced or merged.`].join('\n')},'Create Reviewed Export');if(confirmed!=='Create Reviewed Export')return;
  const current=readSff(filename),revalidated=characterPaletteSync.inspect(current,review.folder,review.direction,fs,{folderGroups:review.folderGroups,groupNames:review.groupNames,exportFolders:review.exportFolders,exportLayout:review.exportLayout});if(revalidated.blockers.length||revalidated.reviewEvidenceHash!==review.reviewEvidenceHash)throw new Error('The SFF, source palette images, template, mappings, or metadata changed after review. Nothing was exported.');const currentPlan=characterPaletteSync.planNewExport(current,revalidated,destination,layout.value);if(currentPlan.reviewEvidenceHash!==plan.reviewEvidenceHash)throw new Error('The reviewed export paths or encoded palette images changed. Nothing was exported.');
  transactionalWriteSet(fs,currentPlan.writes,sffMutationOptions(filename,`palette-images-export-${layout.value}`,{allowExisting:false,aggregateJournal:true}));vscode.window.showInformationMessage(`Created ${currentPlan.count} palette images using ${layout.label}. Folder: ${destination}`);
}
async function runCharacterPaletteSync(filename, ownerDefs, archive, panel) {
  const ownerDef = await characterSyncOwner(filename, ownerDefs); if (ownerDef === null) return;
  const action = await vscode.window.showQuickPick([
    { label: 'Import Images → SFF Palettes', description: 'Read matching palette-image colors into the SFF.', value: 'images-to-project' },
    { label: 'Export SFF Palettes → Images', description: 'Write matching SFF palette colors into the images.', value: 'project-to-images' },
    { label: 'Two-Way Sync', description: 'Use retained evidence to detect which side changed; conflicts are never guessed.', value: 'both' },
    { label: 'Manage Palette Group Names & Folders…', description: 'Name real SFF palette groups and set explicit named-export folder bindings.', value: 'metadata' },
    { label: 'Change This Character’s Palette Folder…', description: 'Choose the root containing group 1 images and optional named group subfolders.', value: 'folder' }
  ], { title: `Palette Image Sync · ${path.basename(path.dirname(ownerDef || filename))}`, placeHolder: 'Choose Import, Export, or Two-Way Sync. No scan starts until you choose.' });
  if (!action) return;
  let folder = await paletteSyncFolder(filename, ownerDef, action.value === 'folder'); if (!folder) return;
  if (action.value === 'folder') return runCharacterPaletteSync(filename, ownerDefs, archive, panel);
  const fresh = readSff(filename), review = action.value==='metadata'?await managePaletteSyncMetadata(fresh,folder):await mapPaletteSyncFolders(fresh, folder, action.value); if (!review) return;
  if (review.blockers.length) throw new Error(review.blockers.map(item => item.message).slice(0, 12).join('\n'));
  if(action.value==='project-to-images'){
    const destination=await vscode.window.showQuickPick([{label:'Update Current Palette Images',description:'Preserve the existing folder layout and every image’s exact index plane.',value:'current'},{label:'Save All as a New Layout…',description:'Create either flat group-index files or explicitly named group folders in a new empty destination.',value:'new'}],{title:'Export SFF Palettes → Images'});if(!destination)return;if(destination.value==='new')return runNewPaletteFolderExport(filename,fresh,review);
  }
  const resolutions = action.value==='metadata'?{}:await resolvePaletteSyncConflicts(review); if (resolutions === null) return;
  const effectiveImports = action.value==='metadata'?0:review.summary.imports + Object.values(resolutions).filter(value => value === 'import').length, effectiveExports = action.value==='metadata'?0:review.summary.exports + Object.values(resolutions).filter(value => value === 'export').length;
  if (!effectiveImports && !effectiveExports && !review.summary.mappingChanges) { await vscode.window.showInformationMessage(`Palette colors are already synchronized. ${review.summary.matched} matching numbered image${review.summary.matched === 1 ? '' : 's'} checked.`, 'Change Folder…').then(answer => answer === 'Change Folder…' ? paletteSyncFolder(filename, ownerDef, true) : undefined); return; }
  const mappings = Object.entries(review.folderGroups).map(([name, group]) => `${name} → group ${group}`), names=Object.entries(review.groupNames).map(([group,name])=>`group ${group} → “${name}”${review.exportFolders[group]?` → folder ${review.exportFolders[group]}`:''}`), metadataOnly = action.value==='metadata'||(!effectiveImports && !effectiveExports && review.summary.mappingChanges), detail = [`Character folder: ${folder}`, 'Root numbered images → palette group 1', review.templateImage ? `Template/master image: ${review.templateImage} → palette 1,0` : 'Template/master image: no root 000 image found', ...(mappings.length ? ['Sync folder mappings:', ...mappings.map(item => `  ${item}`)] : []), ...(names.length?['IKEMaker group metadata:',...names.map(item=>`  ${item}`)]:[]), `Import into SFF: ${effectiveImports}`, `Export into images: ${effectiveExports}`, `Images without matching SFF palettes: ${review.summary.missingPalettes}`, `SFF palettes without matching images: ${review.summary.missingImages}`, 'Group names are IKEMaker metadata; they do not alter the SFF. This action never renames existing folders.', 'Only RGB palette tables change. Sprite pixels, indexes, axes, IDs, and image index planes remain unchanged.'].join('\n');
  const prompt = metadataOnly ? 'Save this reviewed palette-folder mapping?' : 'Apply this reviewed palette sync?', applyLabel = metadataOnly ? 'Save Mapping' : 'Apply Reviewed Sync', confirmed = await vscode.window.showWarningMessage(prompt, { modal: true, detail }, applyLabel); if (confirmed !== applyLabel) return;
  const current = readSff(filename), revalidated = characterPaletteSync.inspect(current, folder, review.direction, fs, { folderGroups: review.folderGroups, groupNames:review.groupNames, exportFolders:review.exportFolders, exportLayout:review.exportLayout });
  if (revalidated.blockers.length || revalidated.reviewEvidenceHash !== review.reviewEvidenceHash) throw new Error('The SFF, palette inventory, sync manifest, folder mapping, or palette-image files changed after review. Nothing was written; run sync again.');
  const built = characterPaletteSync.buildWrites(current, revalidated, resolutions, {metadataOnly:action.value==='metadata'}), writes = [...(built.sffChanged ? [[filename, built.sff]] : []), ...built.writes], expectedHashes = { [path.resolve(filename)]: hash(current.buffer) };
  for (const row of review.rows) if (row.image && !row.image.error) expectedHashes[path.resolve(row.image.filename)] = row.image.imageHash;
  const manifestPath = path.join(revalidated.folder, characterPaletteSync.MANIFEST); expectedHashes[path.resolve(manifestPath)] = fs.existsSync(manifestPath) ? hash(fs.readFileSync(manifestPath)) : hash(Buffer.alloc(0));
  transactionalWriteSet(fs, writes, sffMutationOptions(filename, 'character-palette-color-sync', { expectedHashes, aggregateJournal: true }));
  if (built.sffChanged) adoptWrittenBuffer(archive, built.sff); paletteSessions.discardPreview(filename); paletteSessions.refresh(filename, { acceptTarget: true, facts: { embedded: built.sffChanged ? 'saved' : 'unchanged' } });
  for (const row of revalidated.rows) if ((row.action === 'import' || resolutions[row.id] === 'import') && row.palette) panel.webview.postMessage({ type: 'paletteReplaced', name: 'character palette-image sync', paletteIndex: row.palette.sourcePhysicalIndex, paletteId: row.id, changedCount: 256 });
  vscode.window.showInformationMessage(`Palette sync complete: ${built.counts.imports} imported, ${built.counts.exports} exported${built.counts.mappingChanges ? ', named folder mappings saved' : ''}. Folder: ${folder}`);
}

function panelKey(filename) { return path.resolve(filename).toLowerCase(); }
const SFF_RETAINED_MARK_LIMIT = 512;
const SFF_RETAINED_TEXT_LIMIT = 256;
function boundedSffText(value, limit = SFF_RETAINED_TEXT_LIMIT) { return typeof value === 'string' ? value.slice(0, limit) : ''; }
function exactSpriteIdentity(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const physicalIndex=Number(value.physicalIndex),group=Number(value.group),number=Number(value.number);
  return Number.isSafeInteger(physicalIndex)&&physicalIndex>=0&&Number.isSafeInteger(group)&&Number.isSafeInteger(number)?Object.freeze({physicalIndex,group,number}):null;
}
function normalizeSffRetainedState(value = {}) {
  const selected=exactSpriteIdentity(value.selected),anchor=exactSpriteIdentity(value.anchor),marked=[];
  for(const item of Array.isArray(value.marked)?value.marked:[]){const exact=exactSpriteIdentity(item);if(exact&&!marked.some(existing=>existing.physicalIndex===exact.physicalIndex&&existing.group===exact.group&&existing.number===exact.number))marked.push(exact);if(marked.length>=SFF_RETAINED_MARK_LIMIT)break;}
  const organizeModes=new Set(['source','index','number','category','name','custom']),paletteSorts=new Set(['number','category','name','source']),reviewFilters=new Set(['all','unresolved','favorite','approved','axis','classification','layer','archive','unreviewed']),proofModes=new Set(['checker','index0','black','white','gray','blue','ff-blue','custom','configured']);
  const visibility={},widths={};for(const key of ['left1','left2','right1','right2']){if(value.visibility&&typeof value.visibility[key]==='boolean')visibility[key]=value.visibility[key];const width=Number(value.widths?.[key]);if(Number.isFinite(width))widths[key]=Math.max(key==='right1'?40:170,Math.min(420,Math.round(width)));}
  const imported=Array.isArray(value.importedPaletteColors)&&value.importedPaletteColors.length===256?value.importedPaletteColors.map((color,index)=>[0,1,2,3].map(channel=>{const number=Number(color?.[channel]);return Number.isFinite(number)?Math.max(0,Math.min(255,Math.round(number))):(channel===3&&index!==0?255:0);})):null;
  const proofColor=/^#[0-9a-f]{6}$/i.test(String(value.proofColor||''))?String(value.proofColor).toLowerCase():'#7040a0';
  return Object.freeze({
    selected,selectedIndex:Number.isSafeInteger(Number(value.selectedIndex))&&Number(value.selectedIndex)>=0?Number(value.selectedIndex):null,marked:Object.freeze(marked),anchor,group:Number.isSafeInteger(Number(value.group))?Number(value.group):null,
    organizerBucket:boundedSffText(value.organizerBucket,128),organizeMode:organizeModes.has(value.organizeMode)?value.organizeMode:'source',viewOrganizationId:boundedSffText(value.viewOrganizationId,128),paletteSort:paletteSorts.has(value.paletteSort)?value.paletteSort:'number',
    groupSearch:boundedSffText(value.groupSearch),spriteSearch:boundedSffText(value.spriteSearch),reviewFilter:reviewFilters.has(value.reviewFilter)?value.reviewFilter:'all',
    followSpritePalette:value.followSpritePalette!==false,previewPaletteIndex:require('./sff_preview_palette').normalizePreviewPalette(value.previewPaletteIndex),importedPaletteColors:imported,
    onionIndex:Math.max(0,Number(value.onionIndex)||0),viewOffsetX:Math.round(Number(value.viewOffsetX)||0),viewOffsetY:Math.round(Number(value.viewOffsetY)||0),zoomScale:Math.max(value.autoFitView===false?.001:.25,Math.min(8,Number(value.zoomScale)||1)),
    autoFitView:typeof value.autoFitView==='boolean'?value.autoFitView:![value.zoomScale,value.viewOffsetX,value.viewOffsetY].some(Number.isFinite),
    inspectorSection:require('./sff_inspector_chrome').inspectorSections.includes(value.inspectorSection)?value.inspectorSection:null,inspectorHeaderPinned:value.inspectorHeaderPinned!==false,
    paneLayout:require('./sff_pane_state').normalizeSffPaneLayout(value.paneLayout,require('./viewer_pane_model').createPaneModel),
    visibility:Object.freeze(visibility),widths:Object.freeze(widths),drawer:require('./viewer_drawer_fit').fitDrawer(value.drawer,{}).preference,showThumbnails:value.showThumbnails===true,thumbnailStripVisible:value.thumbnailStripVisible!==false,thumbnailSize:Math.max(32,Math.min(128,Math.round(Number(value.thumbnailSize)||64))),proofBackground:proofModes.has(value.proofBackground)?value.proofBackground:undefined,proofColor,
    canvasAppearance:value.canvasAppearance ? require('./viewer_canvas_preferences').normalizeAppearance(value.canvasAppearance) : undefined,
    dirty:value.dirty===true
  });
}
function sffRetainedState(owner) { return normalizeSffRetainedState(owner?.retainedState||{}); }
// Whether any open Viewer of this SFF, pinned transfer panels included, is busy or holds unsaved edits.
function sffArchivePendingEdits(filename, services = {}) {
  const key = panelKey(path.resolve(filename));
  for (const panel of services.panels || sffPanels) {
    const owner = (services.ownerFor || (value => sffPanelOwners.get(value)))(panel);
    if (owner && !owner.disposed && panelKey(owner.filename) === key && (owner.busy || owner.draftPending || sffRetainedState(owner).dirty)) return true;
  }
  return false;
}
function retainedStateForArchive(archive, value = {}) {
  const state=normalizeSffRetainedState(value),byIdentity=identity=>identity&&archive.sprites.find(sprite=>sprite.index===identity.physicalIndex&&sprite.group===identity.group&&sprite.number===identity.number),selected=byIdentity(state.selected)||(Number.isInteger(state.selectedIndex)?archive.sprites[state.selectedIndex]:null)||archive.sprites[0]||null,marked=state.marked.map(byIdentity).filter(Boolean),anchor=byIdentity(state.anchor);
  return normalizeSffRetainedState({...state,selected:selected?{physicalIndex:selected.index,group:selected.group,number:selected.number}:null,selectedIndex:selected?.index??null,marked:marked.map(sprite=>({physicalIndex:sprite.index,group:sprite.group,number:sprite.number})),anchor:anchor?{physicalIndex:anchor.index,group:anchor.group,number:anchor.number}:null,group:selected?.group??state.group,previewPaletteIndex:state.previewPaletteIndex==='sprite'||Number.isInteger(state.previewPaletteIndex)&&archive.palettes[state.previewPaletteIndex]?state.previewPaletteIndex:null,dirty:false});
}
function sffStatusContext(owner) {
  const ownerPath = owner.defPath;
  const ownerLabel = path.basename(ownerPath) + (owner.dirty ? ' (saved DEF)' : '');
  const label = [ownerLabel], title = ['Owner: ' + ownerPath + (owner.dirty ? ' (editor has unsaved changes; saved DEF)' : '')];
  // Only expose a configured project and target. The engine runtime's default
  // Stable target is useful for execution but is not proof of project selection.
  try {
    const root = vscode.workspace.getWorkspaceFolder?.(vscode.Uri.file(ownerPath))?.uri.fsPath ||
      require('./character_context').gameRoot(ownerPath);
    if (root) {
      const binding = require('./engine_runtime').targetFor(root, ownerPath);
      const raw = binding.loaded.raw?.projects?.find(project => project.id === binding.project?.id);
      if (raw && !binding.loaded.issues?.some(issue => issue.level === 'error')) {
        label.push(binding.project.name);
        title.push('Project: ' + binding.project.name);
        if (raw.engineTarget?.buildId) {
          const target = binding.target;
          const engine = [target.engine, target.version || target.channel].filter(Boolean).join(' ');
          label.push(engine);
          title.push('Target: ' + engine + ' (' + target.buildId + ')');
        }
      }
    }
  } catch (_) { /* Owner remains exact even when project metadata cannot be read. */ }
  return { label: label.join(' · '), title: title.join(' · ') };
}

function connectedSffInventory(filename, ownerDefs = []) {
  const current=path.resolve(filename),currentKey=panelKey(current),seen=new Set(),items=[];
  const add=(candidate,label)=>{if(typeof candidate!=='string'||!candidate||!fs.existsSync(candidate)||path.extname(candidate).toLowerCase()!=='.sff')return;const resolved=path.resolve(candidate),key=panelKey(resolved);if(seen.has(key))return;seen.add(key);items.push({filename:resolved,label});};
  const owners=[...new Set(ownerDefs.filter(value=>typeof value==='string'&&path.isAbsolute(value)).map(value=>path.resolve(value)))].sort((a,b)=>a.localeCompare(b));
  if(!owners.length)add(current,path.basename(current));
  for(const ownerDef of owners){
    const assigned=require('./related_work').resolveAssigned(ownerDef).sff;
    add(assigned,`Character · ${path.basename(assigned||current)}`);
    const records=require('./viewer_navigation').archiveRegistry(ownerDef).candidates;
    for(const record of records)add(record.sff,`${record.displayPrefix||String(record.prefix||'FX').toUpperCase()} · ${path.basename(record.sff||current)}`);
  }
  add(current,`Current · ${path.basename(current)}`);
  return items.map(item=>({id:`sff-${hash(`ikemaker-connected-sff-v1\0${panelKey(item.filename)}`).slice(0,24)}`,label:item.label,filename:item.filename,current:panelKey(item.filename)===currentKey}));
}
async function openConnectedSffArchive(message, filename, ownerDefs, panel, api=vscode, closing=isClosingOwner) {
  const target=connectedSffInventory(filename,ownerDefs).find(item=>item.id===message?.id);
  if(!target){api.window.showWarningMessage('That connected SFF is no longer available. Refresh the viewer and try again.');return false;}
  if(ownerDefs.some(closing)){api.window.showWarningMessage('This character workbench is closing, so another SFF was not opened.');return false;}
  const opened=await api.commands.executeCommand('sff.openViewer',api.Uri.file(target.filename),panel.viewColumn||preferredViewerColumn(api.ViewColumn.Beside),undefined,{ownerDefs});
  if(!opened){api.window.showWarningMessage(`Could not focus ${path.basename(target.filename)}. The current SFF viewer was left unchanged.`);return false;}
  return true;
}
function resolveArchiveSprite(archive, message) {
  const sprites=archive?.sprites||[],physical=Number.isInteger(message?.physicalIndex)?message.physicalIndex:Number.isInteger(message?.index)?message.index:null,logical=Number.isInteger(message?.group)&&Number.isInteger(message?.number);
  if(physical!==null){const matches=sprites.filter(item=>item.index===physical);if(matches.length>1)return null;if(matches.length===1)return !logical||matches[0].group===message.group&&matches[0].number===message.number?matches[0]:null;}
  if(!logical)return null;const matches=sprites.filter(item=>item.group===message.group&&item.number===message.number);return matches.length===1?matches[0]:null;
}

function nonce() { return [...Array(32)].map(() => Math.floor(Math.random() * 36).toString(36)).join(''); }
function escapeHtml(value) { return String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function backupsEnabled(filename) { return policyFromConfig(vscode, filename).backups; }
function hostCapabilities() { return detectCapabilities({ uiKind: vscode.env.uiKind === vscode.UIKind.Web ? 'web' : 'desktop', platform: process.platform, environment: process.env }); }

function sffMutationOptions(filename, label, overrides = {}) {
  const resource = vscode.Uri.file(filename), config = vscode.workspace.getConfiguration('ikemenZss', resource);
  return optionsFromConfig(vscode, filename, label, {
    journalRoot: reviewStoreLocation(filename).root,
    backup: false,
    ...overrides
  });
}

function viewerSession(owner,extra={}){return{activeOwnerDef:owner?.activeOwner?.defPath,ownerDefs:owner?.ownerDefs||[],standalone:owner?.standalone!==false,transferPinned:owner?.transferPinned===true,transferRole:owner?.transferRole,transferSessionId:owner?.transferSessionId,transferCallbacks:owner?.transferCallbacks,entityIdentity:owner?.entityIdentity,retainedState:owner?.retainedState,assetHistory:owner?.assetHistory,...extra}}
async function openSffAirUses(filename,selected,options={}){
  const ownerDefs=options.ownerDefs||[],current=readSff(filename),currentHash=hash(current.buffer);
  if(options.expectedHash&&options.expectedHash!==currentHash)throw new Error('The SFF changed. Refresh the viewer before inspecting AIR uses.');
  const context=require('./sff_assigned_air').airSources(filename,{ownerDefs}),{uses,coverage}=require('./sff_air_frame_uses').reviewFrameUses(context,selected);
  const unsaved=context.files.some(source=>source.dirty);
  if(!uses.length){vscode.window.showInformationMessage(coverage==='assigned'?(unsaved?'No matching frames were found in the assigned AIR editor buffer (unsaved).':'No matching frames were found in the assigned AIR.'):'AIR uses are unknown or coverage is incomplete. '+(context.reason||''));return false;}
  const picked=await vscode.window.showQuickPick(uses.map(use=>({label:`Action ${use.action} · frame ${use.frameIndex+1}`,description:`${path.basename(use.filename)}:${use.frameLine} · ${use.group},${use.number}${use.ownerDef?' · assigned AIR':' · nearby suggestion'}`,use})),{title:coverage==='assigned'?'AIR uses of selected sprite IDs':'Confirmed AIR matches · partial coverage',placeHolder:unsaved?'Matches include unsaved AIR editor text. Open one exact frame.':'Open one exact frame; this leaves the SFF unchanged'});
  if(!picked||options.isCurrent?.()===false)return false;
  options.assertOwnerFresh?.();
  const fresh=readSff(filename),freshContext=require('./sff_assigned_air').airSources(filename,{ownerDefs}),source=freshContext.files.find(item=>path.resolve(item.filename)===path.resolve(picked.use.filename)),freshUses=require('./sff_air_frame_uses').frameUses(source?[source]:[],selected),actionCount=source?require('./air_preview_model').parseAir(source.text).filter(action=>action.number===picked.use.action).length:0;
  if(hash(fresh.buffer)!==currentHash||!source||actionCount!==1||freshUses.filter(use=>use.action===picked.use.action&&use.actionLine===picked.use.actionLine&&use.frameIndex===picked.use.frameIndex&&use.frameLine===picked.use.frameLine&&use.group===picked.use.group&&use.number===picked.use.number).length!==1)throw new Error('The SFF or selected AIR frame changed during selection. Refresh and review its uses again.');
  await vscode.commands.executeCommand('air.openAnimationPreview',vscode.Uri.file(source.filename),{ownerDefs:source.ownerDef?[source.ownerDef]:[],action:picked.use.action,frameIndex:picked.use.frameIndex,preserveFocus:false});
  return true;
}
function sffAirNavigationOwner(filename) {
  const key = panelKey(filename), panel = sffPanelsByFile.get(key), owner = panel && sffPanelOwners.get(panel);
  if (!owner?.activeOwner || owner.unresolvedOwner || owner.disposed || owner.unavailable) return null;
  const selected = owner.activeOwner, generation = owner.generation, sourceFingerprint = owner.sourceFingerprint;
  return { defPath:selected.defPath, isCurrent() {
    if (sffPanelsByFile.get(key)!==panel||owner.disposed||owner.unavailable||owner.generation!==generation||owner.activeOwner!==selected) return false;
    const fresh=activeDefChoice.readOwner(filename,'sff',selected.defPath,{openDocuments:vscode.workspace.textDocuments||[]});
    try { return fresh?.defHash===selected.defHash && hash(fs.readFileSync(filename))===sourceFingerprint; }
    catch { return false; }
  }};
}

function sffDeleteOwnerContext(filename, fallbackOwners = []) {
  const key = panelKey(filename), panel = sffPanelsByFile.get(key), owner = panel && sffPanelOwners.get(panel), generation = owner?.generation;
  const ownerDefs = owner?.activeOwner ? [owner.activeOwner.defPath] : [...fallbackOwners];
  if (owner?.unresolvedOwner) throw Error('Choose a verified character DEF in the SFF viewer before deleting.');
  const exact = owner?.activeOwner || (ownerDefs.length === 1 ? activeDefChoice.readOwner(filename,'sff',ownerDefs[0],{openDocuments:vscode.workspace.textDocuments||[]}) : null);
  const assertOwnerFresh = () => {
    if (owner && (sffPanelsByFile.get(key) !== panel || owner.disposed || owner.generation !== generation)) throw Error('The SFF viewer owner changed. Review the deletion again.');
    if (!exact) return;
    const fresh = activeDefChoice.readOwner(filename,'sff',exact.defPath,{openDocuments:vscode.workspace.textDocuments||[]});
    if (!fresh || fresh.defHash !== exact.defHash || fresh.dirty) throw Error('The character DEF changed. Save or revert it and review the deletion again.');
  };
  return { ownerDefs, assertOwnerFresh };
}

async function deleteSffSprites(filename,physicalIndices,options={}){
  options.assertOwnerFresh?.();
  filename=path.resolve(filename);const current=readSff(filename),currentHash=hash(current.buffer);if(options.expectedHash&&options.expectedHash!==currentHash)throw new Error('The SFF changed after the sprite selection was made. Refresh and select the sprites again.');
  const unique=[...new Set((physicalIndices||[]).map(Number).filter(Number.isInteger))].sort((a,b)=>a-b),selected=unique.map(index=>current.sprites[index]);if(!unique.length||selected.some(sprite=>!sprite))throw new Error('The selected physical sprites changed. Refresh and select them again.');
  const expectedSprites=Array.isArray(options.expectedSprites)?options.expectedSprites:[];if(expectedSprites.length){if(expectedSprites.length!==unique.length)throw new Error('The exact sprite selection changed. Refresh and select the sprites again.');for(const identity of expectedSprites){const physicalIndex=Number(identity?.physicalIndex),sprite=current.sprites[physicalIndex];if(!sprite||sprite.group!==Number(identity.group)||sprite.number!==Number(identity.number)||!unique.includes(physicalIndex))throw new Error('The exact sprite selection changed. Refresh and select the sprites again.')}}
  const detail=selected.length<=12?selected.map(sprite=>`${sprite.group},${sprite.number} · physical ${sprite.index}`).join('\n'):`${selected.slice(0,10).map(sprite=>`${sprite.group},${sprite.number} · physical ${sprite.index}`).join('\n')}\n…plus ${selected.length-10} more.`;
  const airContext=require('./sff_assigned_air').airSources(filename,{ownerDefs:options.ownerDefs||[]}),review=require('./sff_air_frame_uses').deleteReviewAirUses(airContext,selected,current.sprites),airEvidence=context=>JSON.stringify({assigned:context.assigned,reason:context.reason,unreadableNearby:context.unreadableNearby||[],files:context.files.map(source=>[source.filename,hash(source.text)])});
  const hidden=new Set(Array.isArray(options.visibleIndices)?options.visibleIndices:[]),hiddenCount=Array.isArray(options.visibleIndices)?unique.filter(index=>!hidden.has(index)).length:0;
  const hiddenDetail=hiddenCount?`${hiddenCount} of these are hidden by the current filters.\n\n`:'';
  const deleteLabel=selected.length===1?'Delete Sprite':'Delete Sprites',answer=await vscode.window.showWarningMessage(`Delete ${selected.length} complete sprite ${selected.length===1?'entry':'entries'} from ${path.basename(filename)}?`,{modal:true,detail:`The embedded image data unique to these entries will be removed. Shared image data still used by surviving sprites is retained.\n\n${hiddenDetail}${detail}\n\n${review.detail}\n\nUse Make Backup first if you want a separate backup copy.`},...(review.uses.length?['View AIR uses…']:[]),deleteLabel);if(answer==='View AIR uses…'){await openSffAirUses(filename,selected,{ownerDefs:options.ownerDefs||[],expectedHash:currentHash});return false}if(answer!==deleteLabel)return false;
  options.assertOwnerFresh?.();
  const freshAir=require('./sff_assigned_air').airSources(filename,{ownerDefs:options.ownerDefs||[]});if(airEvidence(airContext)!==airEvidence(freshAir))throw new Error('The AIR use inventory changed during Delete review. Refresh and review the affected frames again.');
  const result=require('./sff_direct_delete').deleteSpritesFromSff(current,unique);transactionalWrite(fs,filename,result.buffer,sffMutationOptions(filename,'sff-delete-sprites',{expectedHash:currentHash}));
  const nearestOld=Math.min(unique[0],current.sprites.length-1),survivorOld=[...result.oldToNew.keys()].sort((a,b)=>Math.abs(a-nearestOld)-Math.abs(b-nearestOld)||a-b)[0],nextIndex=result.oldToNew.get(survivorOld),next=result.archive.sprites[nextIndex],reference=next?{physicalIndex:next.index,group:next.group,number:next.number}:null;
  const panel=sffPanelsByFile.get(panelKey(filename)),owner=panel&&sffPanelOwners.get(panel),assetHistory=owner?.assetHistory||{undo:[],redo:[]};assetHistory.undo.push({kind:'archive',before:current.buffer,after:result.buffer,beforeSelection:{physicalIndex:selected[0].index,group:selected[0].group,number:selected[0].number},afterSelection:reference});while(assetHistory.undo.length>20)assetHistory.undo.shift();assetHistory.redo.length=0;
  if(panel&&owner)await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:{...owner.retainedState,selectedIndex:reference?.physicalIndex||0}}));
  await require('./sff_browser').refresh(filename,reference);vscode.window.showInformationMessage(`Deleted ${selected.length} complete sprite ${selected.length===1?'entry':'entries'} from ${path.basename(filename)}.`);return true;
}
async function duplicateSffSprite(filename,physicalIndex,options={}){
  filename=path.resolve(filename);
  const current=readSff(filename),currentHash=hash(current.buffer);
  if(options.expectedHash&&options.expectedHash!==currentHash)throw Error('The SFF changed after the sprite was selected. Refresh and select it again.');
  const source=current.sprites[Number(physicalIndex)];
  if(!source)throw Error('The selected physical sprite changed. Refresh and select it again.');
  const used=new Set(current.sprites.filter(sprite=>sprite.group===source.group).map(sprite=>sprite.number));
  let number=source.number+1;
  while(number<=65535&&used.has(number))number++;
  if(number>65535)throw Error('Group '+source.group+' has no open index after '+source.number+'. Renumber the group or use Add Sprites.');
  if(options.review){
    const label='Duplicate Sprite';
    const answer=await vscode.window.showWarningMessage('Duplicate a sprite in '+path.basename(filename)+'?',{
      modal:true,
      detail:'Archive: '+filename+'\nSource: '+source.group+','+source.number+' (physical index '+source.index+', row '+(source.index+1)+').\nNew sprite: '+source.group+','+number+'.'
    },label);
    if(answer!==label)return false;
    await options.review.lock();
  }
  const result=require('./sff_direct_delete').duplicateSpriteInSff(current,source.index,source.group,number);
  options.review?.assertCurrent();
  transactionalWrite(fs,filename,result.buffer,sffMutationOptions(filename,'sff-duplicate-sprite',{expectedHash:currentHash,recheckOnInstall:Boolean(options.review)}));
  const duplicate=result.archive.sprites[result.duplicateIndex],reference={physicalIndex:duplicate.index,group:duplicate.group,number:duplicate.number},beforeSelection={physicalIndex:source.index,group:source.group,number:source.number},panel=options.review?.panel||sffPanelsByFile.get(panelKey(filename)),owner=panel&&sffPanelOwners.get(panel),assetHistory=owner?.assetHistory||{undo:[],redo:[]};
  assetHistory.undo.push({kind:'archive',before:current.buffer,after:result.buffer,beforeSelection,afterSelection:reference});
  while(assetHistory.undo.length>20)assetHistory.undo.shift();
  assetHistory.redo.length=0;
  if(panel&&owner)await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:{...owner.retainedState,selected:reference,selectedIndex:reference.physicalIndex,marked:[]}}));
  await require('./sff_browser').refresh(filename,reference);
  vscode.window.showInformationMessage('Duplicated sprite '+source.group+','+source.number+' as '+duplicate.group+','+duplicate.number+'.');
  return true;
}


function reviewStoreLocation(sffPath) {
  let current = path.dirname(sffPath);
  while (true) {
    if (fs.existsSync(path.join(current, 'Ikemen_GO.exe')) || fs.existsSync(path.join(current, 'external', 'script', 'main.lua'))) return { root: current, file: path.join(current, '.ikemen-tools', 'sff-review.json') };
    const parent = path.dirname(current); if (parent === current) break; current = parent;
  }
  const folder = (vscode.workspace.getWorkspaceFolder(vscode.Uri.file(sffPath)) || {}).uri;
  const root = folder ? folder.fsPath : path.dirname(sffPath);
  return { root, file: path.join(root, '.ikemen-tools', 'sff-review.json') };
}

function readReviewData(sffPath) {
  const location = reviewStoreLocation(sffPath), archiveKey = path.relative(location.root, sffPath).replace(/\\/g, '/');
  let store = { version: 1, archives: {} };
  if (fs.existsSync(location.file)) { try { store = JSON.parse(fs.readFileSync(location.file, 'utf8')); } catch (_) {} }
  if (!store.archives || typeof store.archives !== 'object') store.archives = {};
  const archive = store.archives[archiveKey] || { sprites: {} }; if (!archive.sprites) archive.sprites = {};
  return { location, archiveKey, store, archive };
}

function writeReviewRecord(sffPath, key, record, { nameOnly = false, reviewOnly = false, expectedName } = {}) {
  const data = readReviewData(sffPath);
  if (!data.store.archives[data.archiveKey]) data.store.archives[data.archiveKey] = { sprites: {} };
  const sprites = data.store.archives[data.archiveKey].sprites || (data.store.archives[data.archiveKey].sprites = {});
  if (nameOnly) {
    if(expectedName!==(sprites[key]?.customName||''))
      throw Error('The stored sprite name changed. Reopen this Viewer before saving.');
    record = { ...(sprites[key] || {}), customName: record.customName };
  }
  if (reviewOnly) record = { ...record, customName: sprites[key]?.customName || '' };
  if ((!record.flags || !record.flags.length) && !String(record.note || '').trim() && !String(record.customName || '').trim()) delete sprites[key];
  else sprites[key] = { flags: [...new Set(record.flags || [])], note: String(record.note || '').trim(), customName: String(record.customName || '').trim(), updated: new Date().toISOString() };
  transactionalWrite(fs, data.location.file, `${JSON.stringify(data.store, null, 2)}\n`, sffMutationOptions(sffPath, 'sff-review-record'));
  return { record: sprites[key] || { flags: [], note: '' }, file: data.location.file };
}

function nearbyAirReferences(sffPath, options = {}, context = require('./sff_assigned_air').airSources(sffPath, options)) {
  const parsed = parseAirSources(context.files);
  const references = new Map();
  for (const { source, actions } of parsed) {
    for (const action of actions) {
      const label = `${source.label}: Action ${action.number}`;
      for (const frame of action.frames) {
        if (frame.group < 0 || frame.index < 0) continue;
        const key = `${frame.group},${frame.index}`;
        if (!references.has(key)) references.set(key, []);
        if (!references.get(key).includes(label)) references.get(key).push(label);
      }
    }
  }
  references.context = context;
  references.parsed = parsed;
  return references;
}

function nearbyAirAnimations(sffPath, options = {}, context = require('./sff_assigned_air').airSources(sffPath, options),
  parsed = parseAirSources(context.files)) {
  return parsed.flatMap(({ source, actions }) => actions.filter(action => action.frames.length).map(action => ({
    id: `${source.label}:${action.number}`, file: source.label, number: action.number, loopStart: action.loopStart,
    frames: action.frames.map(frame => ({
      blank: frame.group < 0 || frame.index < 0, group: frame.group, index: frame.index,
      x: frame.x, y: frame.y, time: frame.rawTime, flags: frame.flags
    }))
  })));
}

function viewerHtml(webview, archive, references, animations = [], reviewData = {}) {
  const selectablePalette = require('./selectable_palette'), paletteControls = require('./palette_assignment_controls');
  const token = nonce();
  const configuration = configurationForAsset(archive.filename);
  const namingProfile = configuration.get('sffNamingProfile', 'none');
  const mutation = policyFromConfig(vscode, archive.filename), directBackups = mutation.backups;
  const organizationRows=Array.isArray(reviewData.viewOrganizationRows)?reviewData.viewOrganizationRows:[];
  const sprites = archive.sprites.map((sprite) => ({
    index: sprite.index, group: sprite.group, number: sprite.number, width: sprite.width, height: sprite.height,
    axisX: sprite.axisX, axisY: sprite.axisY, link: sprite.dataSize === 0 ? sprite.link : null,
    format: sprite.format, colorDepth: sprite.colorDepth, paletteIndex: sprite.paletteIndex,
    rowId:organizationRows[sprite.index]?.rowId||'',references: references.get(`${sprite.group},${sprite.number}`) || [], category: animationCategory(sprite.group), ...spriteSystemName(sprite.group, sprite.number)
  }));
  const paletteUsage = new Map(); for (const sprite of archive.sprites) if ([5,8].includes(Number(sprite.colorDepth))) paletteUsage.set(sprite.paletteIndex, (paletteUsage.get(sprite.paletteIndex) || 0) + 1);
  let lifecycleRecords = [], paletteLifecycleWarning = '';
  try {
    const registry = readLifecycleRegistry(archive.filename), currentHash = archive.buffer ? hash(archive.buffer) : '', registryStale = Boolean(registry.sourceSffHash && currentHash && String(registry.sourceSffHash).toLowerCase() !== currentHash.toLowerCase());
    lifecycleRecords = registry.records.map(record => ({ lifecycleId: record.lifecycleId, paletteId: record.paletteId, ownerCount: record.ownerSpriteIds.length, note: record.note || '', stale: registryStale }));
    if (registryStale) paletteLifecycleWarning = 'Temporary-palette lifecycle metadata targets older SFF bytes. Refresh it through a reviewed Creator build before relying on ownership or deletion.';
  } catch (error) { paletteLifecycleWarning = `Temporary-palette lifecycle metadata could not be read: ${error.message}`; }
  const lifecycleByPalette = new Map(lifecycleRecords.map(record => [record.paletteId, record]));
  const palettes = archive.palettes.map((palette) => { const item = { ...paletteIdentityDisplay(archive,palette), index: palette.index, group: palette.group, number: palette.number, colors: palette.colors, link: palette.dataSize === 0 ? palette.link : null, dataSize: palette.dataSize, role: paletteRole(palette), spriteCount: paletteUsage.get(palette.index) || 0, temporaryLifecycle: lifecycleByPalette.get(`${palette.group},${palette.number}`) || null }; return { ...item, category: paletteCategory(item) }; });
  const palettePreview = previewPreferences(archive, archive.filename, 'sff');
  const { uses: airUses, coverage: airUseCoverage, unresolvedActions } = reviewFrameUses(references.context || {}, archive.sprites, references.parsed);
  const airUsesIncludeUnsaved = references.context?.files?.some(source=>source.dirty)===true;
  let airCoverageIssue = '';
  if (references.context?.unresolvedOwner) airCoverageIssue = references.context.reason;
  else if (airUseCoverage === 'unknown') airCoverageIssue = 'No readable AIR source is available.';
  else if (unresolvedActions) airCoverageIssue = `Partial AIR coverage. ${unresolvedActions} Copy Action reference(s) could not be resolved.`;
  else if (airUseCoverage === 'partial') airCoverageIssue = 'No matching AIR action was found in the scanned files (partial coverage).';
  const paintLayerButtons=reviewData.transfer?'':'<div hidden>'+[...Object.keys(PAINT_LAYER_ROUTES),PAINT_REPLACEMENT].map(action=>'<button type="button" data-sff-paint-route="'+action+'"></button>').join('')+'</div>';
  const paletteProfileVersion = require('./sff_version_profile').classifySffVersion(archive).version;
  const initial = JSON.stringify({ sharedLayout:reviewData.sharedLayout, previewLayers:require('./preview_layers_model').normalizePreviewLayers(reviewData.previewLayers), sprites, animations, airUses, airUseCoverage, airUsesIncludeUnsaved, airCoverageIssue, reviews: reviewData.sprites || {}, viewOrganizations:reviewData.viewOrganizations||{generation:0,items:[]}, retainedState:reviewData.retainedState||null, bindingGeneration:Number(reviewData.bindingGeneration)||0, sourceFingerprint:String(reviewData.sourceFingerprint||''), transfer:reviewData.transfer||null, organizerShortcut:reviewData.organizerShortcut===true, panelShortcuts:reviewData.panelShortcuts===true, experience: reviewData.experience || workspaceExperience('sff', 'learning'), filename: path.basename(archive.filename), fullPath: archive.filename, connectedSffs: (reviewData.connectedSffs||[]).map(({id,label,current})=>({id,label,current})), sessionActiveOwnerDef:reviewData.sessionActiveOwnerDef||'', sessionOwnerDefs: reviewData.sessionOwnerDefs || [], sessionOwnershipVersion: reviewData.sessionOwnershipVersion || 1, restoredUnowned: reviewData.restoredUnowned === true, version: friendlyVersion(archive.header.version), remapVersion:reviewData.transfer?null:paletteProfileVersion, alphaVersion:paletteProfileVersion, headerVersion:archive.header.version.join('.'), statusContext:reviewData.statusContext||null, palettes, paletteLifecycleWarning, palettePreview, autoSave: configuration.get('autoSave', false), createBackups: directBackups, mutation, namingProfile, numberingWarnings: configuration.get('sffNumberingWarnings', false), capabilities: hostCapabilities() }).replace(/</g, '\\u003c');
  const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'nonce-${token}'; style-src-attr 'unsafe-inline'; script-src 'nonce-${token}';">
  <style nonce="${token}">
    :root{color-scheme:light dark}*{box-sizing:border-box}.sr-only{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}body{margin:0;font-family:var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background);overflow:hidden}
    header{height:62px;padding:8px 14px;border-bottom:1px solid var(--vscode-panel-border);display:flex;align-items:center;gap:18px}.title{font-weight:700}.muted{color:var(--vscode-descriptionForeground);font-size:12px}.sff-v1-notice{padding:8px 12px;border-bottom:1px solid var(--vscode-charts-yellow);background:color-mix(in srgb,var(--vscode-charts-yellow) 12%,var(--vscode-editor-background));line-height:1.4}.sff-v1-notice strong{color:var(--vscode-charts-yellow)}
    main{--left1:230px;--left2:270px;--right1:300px;--right2:250px;display:grid;grid-template-columns:var(--left1) var(--left2) minmax(420px,1fr) var(--right1) var(--right2);height:calc(100vh - 62px)}.rail{overflow:auto;padding:10px;min-width:0}.left-rail{border-right:1px solid var(--vscode-panel-border)}.right-rail{border-left:1px solid var(--vscode-panel-border)}.left1{grid-column:1}.left2{grid-column:2}.preview{grid-column:3;overflow:auto;padding:12px;min-width:0}.right1{grid-column:4}.right2{grid-column:5}.rail.hidden{display:none}
    input{width:100%;padding:7px;border:1px solid var(--vscode-input-border);background:var(--vscode-input-background);color:var(--vscode-input-foreground);margin-bottom:9px}input[type="checkbox"],input[type="radio"]{width:auto;padding:0;margin:0}.group,.sprite{display:flex;width:100%;border:0;text-align:left;padding:6px 8px;background:transparent;color:inherit;cursor:pointer;align-items:center;gap:8px}.group:hover,.sprite:hover,.selected{background:var(--vscode-list-hoverBackground)}.group.selected,.sprite.selected{background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}.group.marked{box-shadow:inset 3px 0 var(--vscode-charts-green)}.sprite.marked{box-shadow:inset 3px 0 var(--vscode-charts-green);font-weight:600}.sprite.drop-before{box-shadow:inset 0 3px var(--vscode-focusBorder)}.sprite.drop-after{box-shadow:inset 0 -3px var(--vscode-focusBorder)}.sprite-thumb{object-fit:contain;image-rendering:pixelated;background:#292929;flex:none}.sprite-label{overflow:hidden;text-overflow:ellipsis}.view-order-handle{flex:none;border:1px solid var(--vscode-panel-border);padding:2px 5px;cursor:grab;touch-action:none}.view-order-handle.dragging{outline:2px solid var(--vscode-focusBorder);cursor:grabbing}.view-order-handle.disabled{opacity:.45;cursor:not-allowed}.strip{display:flex;gap:7px;overflow:auto;padding:7px 0}.strip-frame{min-width:86px;border:1px solid var(--vscode-panel-border);background:var(--vscode-editor-background);color:inherit;padding:5px;cursor:pointer;text-align:center}.strip-frame:hover{border-color:var(--vscode-focusBorder)}.strip-frame img{display:block;width:72px;height:72px;object-fit:contain;image-rendering:pixelated;margin:auto;background:#292929}.strip-frame.uses-current{box-shadow:inset 0 -3px var(--vscode-charts-green)}
    .toolbar,.tabs,.inspector-tablist,.pane-buttons,.pane-title{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.toolbar{margin-bottom:8px}.tool,.tab,.action,.size-tool{border:1px solid var(--vscode-button-border,transparent);background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground);padding:5px 9px;cursor:pointer}.tool:hover,.tab:hover,.action:hover,.size-tool:hover{background:var(--vscode-button-secondaryHoverBackground)}.tab.active,.tool.active{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}.spacer{flex:1}.zoom{width:115px;margin:0}.readout{min-width:46px;text-align:right;font-variant-numeric:tabular-nums}.pane-title{font-weight:700;margin:0 0 9px}.pane-title .spacer{min-width:4px}.size-tool{padding:1px 7px;font-weight:700}.action{display:block;width:100%;text-align:left;margin:0 0 6px}.status-list{font-size:12px;line-height:1.45}.layout-label{font-size:11px;color:var(--vscode-descriptionForeground);margin-right:2px}
    .stage{position:relative;width:100%;height:calc(100vh - 132px);min-height:420px;border:1px solid var(--vscode-panel-border);overflow:hidden;background-color:#303030}.stage.checker{background-image:linear-gradient(45deg,#3c3c3c 25%,transparent 25%),linear-gradient(-45deg,#3c3c3c 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#3c3c3c 75%),linear-gradient(-45deg,transparent 75%,#3c3c3c 75%);background-size:20px 20px;background-position:0 0,0 10px,10px -10px,-10px 0}.stage.proof-solid{background-image:none}.stage canvas{display:block;width:100%;height:100%;cursor:grab;touch-action:none}.stage canvas.panning{cursor:grabbing}
    .panel{display:none;padding-top:12px}.panel.active{display:block}.details{display:grid;grid-template-columns:max-content 1fr;gap:5px 14px}.details dt{font-weight:700}.details dd{margin:0}.refs{margin-top:16px}.options{display:grid;grid-template-columns:max-content 1fr;align-items:center;gap:9px 12px}.options input{margin:0;width:auto}.axis-pad{display:grid;grid-template-columns:repeat(3,27px);grid-template-rows:repeat(3,27px);gap:2px;width:max-content}.axis-pad .size-tool{width:27px;height:27px;padding:0}.axis-pad .up{grid-column:2;grid-row:1}.axis-pad .left{grid-column:1;grid-row:2}.axis-pad .right{grid-column:3;grid-row:2}.axis-pad .down{grid-column:2;grid-row:3}.axis-values{font-variant-numeric:tabular-nums}.error{color:var(--vscode-errorForeground);white-space:pre-wrap}.empty{padding:8px;color:var(--vscode-descriptionForeground)}.palette-grid{display:grid;grid-template-columns:repeat(16,minmax(12px,1fr));gap:2px;margin:10px 0}.palette-swatch{aspect-ratio:1;border:1px solid rgba(127,127,127,.35);min-width:0}.palette-swatch.transparent{background-image:linear-gradient(45deg,#888 25%,transparent 25%),linear-gradient(-45deg,#888 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#888 75%),linear-gradient(-45deg,transparent 75%,#888 75%);background-size:8px 8px;background-position:0 0,0 4px,4px -4px,-4px 0}.palette-toolbar{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
    .palette-swatch{cursor:pointer}.palette-swatch.selected{outline:2px solid var(--vscode-focusBorder);outline-offset:1px}.palette-swatch.batch-selected{box-shadow:inset 0 0 0 3px var(--vscode-charts-yellow)}.palette-color-editor{display:grid;grid-template-columns:max-content minmax(60px,1fr) max-content minmax(60px,1fr);gap:6px 8px;align-items:center}.palette-color-editor input[type=number]{min-width:0}.palette-color-editor input[type=color]{height:30px;padding:1px}
    @media(max-width:1700px){main{--left1:190px;--left2:220px;--right1:260px;--right2:220px}}@media(max-width:1250px){main{grid-template-columns:190px 220px minmax(360px,1fr) 260px}.right2{display:none}}@media(max-width:950px){main{grid-template-columns:180px minmax(340px,1fr) 240px}.left2{display:none}.right2{display:none}}
  
/* Keep every enabled pane reachable when the editor group is narrow. */
body{height:100vh;display:flex;flex-direction:column}header{height:auto;min-height:62px;flex:none;flex-wrap:wrap}header>div:first-child{min-width:0;flex:1 1 280px}main{height:auto;flex:1;min-height:0;overflow:auto;grid-template-columns:minmax(0,var(--left1)) minmax(0,var(--left2)) minmax(240px,1fr) minmax(0,var(--right1)) minmax(0,var(--right2))}.left2,.right2{display:block}.rail.hidden{display:none}.details,.options{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.details dd,.options>*{min-width:0;overflow-wrap:anywhere}.rail input,.rail select,.rail textarea{max-width:100%;min-width:0}.rail button{max-width:100%;white-space:normal;overflow-wrap:anywhere}.stage{height:55vh;min-height:300px}.palette-color-editor{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
@media(max-width:1600px){main{display:grid;grid-template-columns:276px minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto auto;grid-template-areas:"left-controls preview" "inspector inspector" "tools tools";overflow:hidden}.left1{grid-area:left-controls;display:block;width:276px;height:100%;max-height:none;overflow-x:hidden;overflow-y:auto}.left1>.compact-icon-bar{width:100%;justify-content:flex-start;overflow:hidden}.left1 .options{grid-template-columns:82px minmax(0,1fr)}.left1 .options>*{min-width:0;max-width:100%}.left2{display:none!important}.preview{grid-area:preview;display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden}.right1{grid-area:inspector}.right2{grid-area:tools}.rail.hidden{display:none}.stage{flex:1 1 auto;height:auto;min-height:240px}}
@media(max-width:620px){main{display:flex;flex-direction:column}.left1{order:0;flex:none;max-height:none}.preview{order:1;flex:none}.right1{order:2}.right2{order:3}}
@media(max-width:620px){
  #workspace:not(.transfer-workspace){container-type:size;overflow:auto}
  #workspace:not(.transfer-workspace)>.preview{order:-1;height:auto;padding:6px;overflow:visible}
  /* Leave space for the canvas title, thumbnails and start of the sprite tools. */
  #workspace:not(.transfer-workspace)>.preview #stage{height:clamp(110px,calc(100cqh - 158px),220px);min-height:0}
  #workspace:not(.transfer-workspace)>#left1{width:100%;height:auto;overflow:visible;border-right:0;border-top:1px solid var(--vscode-panel-border)}
  #workspace:not(.transfer-workspace)>#left1 [data-resize]{display:none}
}
#workspace:not(.transfer-workspace)>#right1{min-height:0;min-width:0;overflow:auto}
#workspace:not(.transfer-workspace)>#right1 .pane-title{border-bottom:1px solid var(--vscode-panel-border);padding-bottom:6px}
#workspace:not(.transfer-workspace)>#right1 .inspector-tablist{min-width:0}
@media(min-width:960px) and (max-width:1600px){
  /* The center is a separate scroller when its preview and strips need more room than the docked rails. */
  #workspace:not(.transfer-workspace)>.preview{overflow-x:hidden;overflow-y:auto}
  /* Preview layers already keeps a 140px canvas track minimum; do not clip its child stage to a larger intrinsic minimum. */
  #workspace:not(.transfer-workspace)>.preview #stage{min-height:0}
  #workspace:not(.transfer-workspace):has(>#right1:not(.hidden)){
    grid-template-columns:276px minmax(0,1fr) minmax(0,var(--right1));
    grid-template-areas:"left-controls preview inspector" "tools tools tools";
  }
}
/* View > Left panel: the hidden left rail must not keep its 276px track. The preview takes it (Inspector shown or not); stacked and flex layouts already have no left track. */
@media(min-width:621px) and (max-width:1600px){
  #workspace:not(.transfer-workspace):has(>#left1.hidden){grid-template-columns:minmax(0,1fr);grid-template-areas:"preview" "inspector" "tools"}
}
@media(min-width:960px) and (max-width:1600px){
  #workspace:not(.transfer-workspace):has(>#left1.hidden):has(>#right1:not(.hidden)){grid-template-columns:minmax(0,1fr) minmax(0,var(--right1));grid-template-areas:"preview inspector" "tools tools"}
}
@media(max-width:959px){
  #workspace:not(.transfer-workspace):has(>#right1:not(.hidden)){overflow:auto;grid-template-rows:minmax(240px,1fr) auto auto}
  /* The grid used to give the inspector whatever the preview left, which could be less than its pinned header. It now keeps a usable height and the workspace scrolls. */
  #workspace:not(.transfer-workspace)>#right1{flex:none;max-height:48vh;min-height:min(230px,70vh);border-left:0;border-top:1px solid var(--vscode-panel-border)}
  #workspace:not(.transfer-workspace)>#right1 [data-resize]{display:none}
}
/* Stacked layout (621-959px): the preview track keeps room for its controls and a usable stage (open or closed Inspector), the Inspector keeps its own minimum, and the page scrolls for the rest. */
@media(min-width:621px) and (max-width:959px){
  #workspace:not(.transfer-workspace),#workspace:not(.transfer-workspace):has(>#right1:not(.hidden)){grid-template-rows:minmax(400px,1fr) auto auto;overflow-y:auto}
  #workspace:not(.transfer-workspace)>.preview #stage{min-height:170px}
}
${reviewData.transfer?'':require('./sff_inspector_drawer').styles()+require('./sff_pane_binding').styles()}${sffAddSpritesDialog.styles()}${reviewData.transfer?'':require('./sff_sprite_strip').styles()+require('./utility_strip').styles()+require('./viewer_status_row').styles()+require('./preview_guides').styles()+require('./sff_canvas_actions').styles()+require('./sff_sprite_context').styles()+require('./sff_inspector_chrome').styles()+require('./palette_catalog_tab_style').tabStyle()+require('./sff_inspector_navigation').styles()+require('./sff_browser_dock').styles()+require('./sff_organizer').style()+require('./sff_archive_actions').inspectorStyles()+require('./sff_inspector_palette').styles()+require('./sff_action_icons').styles()}.transfer-bar{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:6px 12px;border-bottom:1px solid var(--vscode-panel-border);background:var(--vscode-sideBar-background)}@media(max-width:760px){
 #workspace.transfer-workspace{display:flex;flex-direction:column;overflow:auto;min-height:100px}
 #workspace.transfer-workspace>.preview{order:-1;flex:none;width:100%;height:auto;overflow:visible}
 #workspace.transfer-workspace .stage{order:-1;flex:none;height:clamp(135px,32vh,300px);min-height:0}
 #workspace.transfer-workspace>.rail{flex:none;width:100%;height:auto;max-height:none;overflow:visible}
}
.transfer-bar strong{letter-spacing:.06em}.sff-recovery-strip{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:6px 0;padding:6px 8px;border:1px solid var(--vscode-inputValidation-errorBorder,#be1100);background:var(--vscode-inputValidation-errorBackground,#5a1d1d);color:var(--vscode-errorForeground,#f48771)}.sff-recovery-strip[hidden]{display:none}.transfer-bar .muted{margin-right:auto}${require('./viewer_appearance_preferences').css(require('./viewer_appearance_preferences').read(vscode,'sff',archive.filename))}</style></head><body>${sffAddSpritesDialog.html()}<header><div><div class="title">${escapeHtml(path.basename(archive.filename))}</div><div class="muted">SFF v${escapeHtml(friendlyVersion(archive.header.version))} · ${sprites.length} sprites · ${archive.palettes.length} palettes · direct archive / manifest save · backups ${directBackups ? 'on' : 'off'} · history ${mutation.history ? 'on' : 'off'} · SprMaker2 rebuild separate</div></div><span class="tool" title="Change this with IKEMEN: Configure Expanded / Compact Explanations">${escapeHtml((reviewData.experience || workspaceExperience('sff', 'learning')).label)}</span>${launchControlsHtml('sff',{sffSpritesMenu:!reviewData.transfer})}<span class="spacer"></span><div class="pane-buttons" aria-label="Workspace layout controls"><span class="layout-label">WORKSPACE</span><button class="tool pane-toggle" data-pane="left1" title="Show or hide sprite groups">Groups</button><button class="tool pane-toggle" data-pane="left2" title="Show or hide sprite list">Sprites</button><button class="tool pane-toggle" data-pane="right1" title="Show or hide inspector">Inspector</button><button class="tool pane-toggle" data-pane="right2" title="Show or hide SFF tools">Tools</button><button id="resetLayout" class="tool" title="Restore all panes and default widths">Restore All</button></div></header>${archive.header.legacy?'<section class="sff-v1-notice" role="note" aria-label="SFF v1 compatibility limitation"><strong>SFF v1 compatibility mode.</strong> You can preview, export, and transfer sprites from this archive. Only sprite-axis changes can directly modify an SFF v1 file in this release; all other SFF v1 editing is unavailable. Expanded SFF v1 editing is planned for a future update.</section>':''}${reviewData.transfer?`<section class="transfer-bar" aria-label="SFF Transfer mode"><strong id="transferRole">TRANSFER ${escapeHtml(String(reviewData.transfer.role||'endpoint').toUpperCase())}</strong><span class="muted">Pinned exact endpoint · Copy keeps the source unchanged.</span><button class="tool" data-transfer-source-only data-transfer-command="sff.transfer.copySelected"${reviewData.transfer.role==='source'?'':' hidden'}>Copy Selected</button><button class="tool" data-transfer-command="sff.quickTransfer">Quick Transfer…</button><button class="tool" data-transfer-command="sff.transfer.openBrowser">Open Lists</button><button class="tool" data-transfer-command="sff.transfer.changeSource">Change Source…</button><button class="tool" data-transfer-command="sff.transfer.changeDestination">Change Destination…</button><button class="tool" data-transfer-command="sff.transfer.swapSides">Swap Sides</button><button class="tool" data-transfer-command="sff.transfer.exit">Exit Transfer</button><button class="tool" data-transfer-source-only data-transfer-command="sff.transfer.continueAssembly"${reviewData.transfer.role==='source'?'':' hidden'}>Continue in Advanced Assembly…</button></section>`:'<div data-sff-transfer-actions role="group" aria-label="SFF Transfer actions" hidden><button type="button" class="tool" data-transfer-command="sff.quickTransfer" data-ikm-action-icon="⇥" aria-label="Quick Transfer…" title="Review a Quick Transfer into this SFF from another source archive"><span data-ikm-action-label>Quick Transfer…</span></button><button type="button" class="tool" data-transfer-command="sff.openTransferMode" data-ikm-action-icon="⇄" aria-label="Transfer…" title="Open two pinned SFF endpoints for reviewed sprite copy"><span data-ikm-action-label>Transfer…</span></button></div><div hidden><input type="checkbox" id="previewGuidesToggle" title="Show or hide horizontal and vertical guides"><button type="button" id="previewGuidePositionsAction" title="Adjust guide positions or reset to origin"></button><button id="sffRulersToggle" type="button" title="Show or hide the pixel rulers"></button><button id="sffZoomOut" type="button" title="Zoom out around the center of the sprite preview"></button><button id="sffZoomIn" type="button" title="Zoom in around the center of the sprite preview"></button><button type="button" data-sff-viewer-menu-action="focus"></button><button type="button" data-sff-viewer-menu-action="creator"></button><button type="button" data-sff-viewer-menu-action="lists"></button><button type="button" data-sff-viewer-menu-action="explorer"></button></div>'+paintLayerButtons}
  <main id="workspace" class="${reviewData.transfer?'transfer-workspace':''}"><aside id="left1" class="rail left-rail left1"><h3 class="pane-title">Groups<span class="spacer"></span><button class="size-tool" data-resize="left1" data-delta="-20" title="Narrow groups pane">−</button><button class="size-tool" data-resize="left1" data-delta="20" title="Widen groups pane">+</button></h3><label class="sr-only" for="groupSearch">Filter sprite groups</label><input id="groupSearch" aria-label="Filter sprite groups" placeholder="Filter groups"><div class="toolbar"><button id="markVisibleGroups" class="tool" title="Mark every sprite in the groups or categories currently shown by this filter">Mark Visible</button><button id="clearMarks" class="tool" title="Clear the current sprite batch selection">Clear</button></div><div class="batch-selection-controls"><button id="showMarkedSprites" aria-pressed="false">Show marked</button><button id="clearHiddenSprites">Clear hidden</button><button id="invertVisibleSprites">Invert visible</button></div><div id="selectionStatus" class="muted" role="status" aria-live="polite">0 groups · 0 sprites marked</div><div id="groups" role="listbox" aria-label="SFF sprite groups" aria-multiselectable="true"></div></aside><section id="left2" class="rail left-rail left2"><h3 class="pane-title">Sprites<span class="spacer"></span><button class="size-tool" data-resize="left2" data-delta="-20" title="Narrow sprites pane">−</button><button class="size-tool" data-resize="left2" data-delta="20" title="Widen sprites pane">+</button></h3><label class="sr-only" for="spriteSearch">Filter sprites by group or index</label><input id="spriteSearch" aria-label="Filter sprites by group or index" placeholder="Filter group,index"><select id="reviewFilter" aria-label="Filter sprites by review status" title="Filter sprites by review status" style="width:100%;margin-bottom:7px"><option value="all">All review statuses</option><option value="unresolved">Any unresolved flag</option><option value="favorite">Favorites</option><option value="approved">Approved</option><option value="axis">Needs axis review</option><option value="classification">Needs classification</option><option value="layer">Layer incomplete</option><option value="archive">Archive candidate</option><option value="unreviewed">No review metadata</option></select><div class="toolbar"><label title="Load image thumbnails only for the active group"><input id="showThumbnails" type="checkbox" style="width:auto;margin:0"> Thumbnails</label><label class="sr-only" for="thumbnailSize">Sprite thumbnail size</label><input id="thumbnailSize" aria-label="Sprite thumbnail size" type="range" min="32" max="128" step="16" value="64" title="Thumbnail size" style="width:90px;margin:0"><button id="markVisibleSprites" class="tool" title="Mark the sprites currently shown by the sprite filters">Mark Visible</button><button id="nextUnresolved" class="tool" title="Jump to the next sprite carrying an unresolved review flag">Next ⚑</button></div><div id="sprites" tabindex="0" role="listbox" aria-label="SFF sprites" aria-multiselectable="true" data-vscode-context='{"webviewSection":"sffSprites"}'></div></section><section class="preview">
    <span id="spritePositionOwner" hidden><input id="spritePosition" type="range" min="0" max="${Math.max(0, sprites.length - 1)}" value="0" title="Sprite position"><span id="spritePositionReadout">1 / ${sprites.length}</span></span>
  <div class="toolbar"><button id="saveSff" class="tool" title="Save pending SFF changes">Save SFF</button><button id="saveSffAs" class="tool" title="Save a copy of this SFF">Save As…</button><button id="previous" class="tool" title="Previous sprite" aria-label="Previous sprite" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous sprite</span></button><button id="next" class="tool" title="Next sprite" aria-label="Next sprite" data-ikm-action-icon="▶"><span data-ikm-action-label>Next sprite</span></button><button id="fit" class="tool" title="Fit the sprite and center the view">Fit</button><button id="actual" class="tool" title="Show at 100% without changing the view position">100%</button><button id="panLeft" class="tool" title="Move the preview camera left">View ←</button><button id="panUp" class="tool" title="Move the preview camera up">View ↑</button><button id="panDown" class="tool" title="Move the preview camera down">View ↓</button><button id="panRight" class="tool" title="Move the preview camera right">View →</button><button id="resetView" class="tool" title="Center the sprite axis in the preview" data-ikm-action-icon="⊙" aria-label="Center view"><span data-ikm-action-label>Center View</span></button><button id="axisToggle" class="tool active" title="Toggle display axis">＋ Axis</button><button id="axisLayerToggle" class="tool" title="Toggle whether the axis is drawn in front of or behind the sprite">Axis: Front</button><span id="activeMoveTargetChip" class="tool" title="The exact physical sprite whose SFF axis changes when you drag it">Move: Base</span><label title="Proof sprites against common backgrounds without changing any image"><span class="muted">Proof</span> <select id="proofBackground" aria-label="Preview background" title="Background only; index 0 color does not reveal hidden pixels or remove palette/RGBA alpha."><option value="checker">Checker</option><option value="index0">Index 0 color</option><option value="black">Black</option><option value="white">White</option><option value="gray">Gray</option><option value="blue">Blue</option><option value="custom">Custom</option></select></label><input id="proofColor" type="color" value="#7040a0" title="Custom proof background" style="width:32px;height:28px;padding:1px;margin:0"><span class="spacer"></span><input id="zoom" class="zoom" type="range" min="25" max="800" value="100" step="25"><span id="zoomValue" class="readout">100%</span></div><details class="legacy-sff-editing-actions"><summary><b>Sprite editing</b></summary><div class="toolbar"><button class="tool sff-action" data-action="addSprites" title="Open the shared Creator for one sprite, a batch, a folder, GIF frames, or PSD-derived images; SprMake2 can build the reviewed result">＋ Add Sprites…</button><button hidden class="sff-action" data-action="addSpritesManifest" title="Add PNG rows directly to a chosen legacy SprMaker2 CSV manifest"></button><button hidden class="sff-action" data-action="deleteSpriteManifest"></button><button hidden class="sff-action" data-action="duplicateSpriteManifest"></button><button class="tool sff-action" data-action="deleteSprite" title="Delete the selected complete sprite entries from this SFF">✕ Delete Selected…</button><button class="tool sff-action" data-action="duplicateSprite" title="${reviewData.transfer?'Duplicate the current sprite in the reviewed build plan':'Review duplicating the selected sprite in this SFF'}">${reviewData.transfer?'▣ Duplicate in Plan':'Duplicate Sprite\u2026'}</button><button class="tool sff-action" data-action="deleteGroup" title="Delete every complete sprite entry in a numeric group from this SFF">Delete Group…</button><button class="tool sff-action" data-action="renameGroup" title="Renumber a group directly in this SFF">Renumber Group…</button><button class="tool sff-action" data-action="changeImage" title="Replace the current sprite source image in the reviewed build plan">Replace Plan Image</button><button class="tool sff-action" data-action="exportSprites" title="Save one or more original sprite images without changing the SFF">Export Images</button><button id="exportPreviewPng" class="tool" title="Export the visible proof preview as a PNG without changing the source sprite or SFF">Export Preview PNG</button><button class="tool sff-action" data-action="openImageEditor" title="Open current sprite in the configured image editor">Image Editor</button><button class="tool action" data-command="sff.chooseImageEditor" title="Choose Photoshop or another image editor executable">Editor App…</button></div></details>
    <div class="palette-toolbar"><button class="tool" id="chooseCharacterOwner">Character DEF: ${escapeHtml(reviewData.activeOwnerLabel||'Choose')}</button></div><div id="sffSaveRecovery" class="sff-recovery-strip" role="alert" hidden><span id="sffRecoveryMessage"></span><button id="retrySffSave" class="tool">Retry Save</button><button id="reloadDiscardSff" class="tool">Reload / Discard Pending</button></div>${reviewData.transfer?'':require('./sff_canvas_actions').html()}<div id="stage" class="stage checker"><canvas id="canvas" width="760" height="560" tabindex="0" aria-label="SFF sprite preview. Press Shift+F10 for ${reviewData.transfer?'move and layer options':'sprite actions'}."></canvas></div>${reviewData.transfer?'':require('./sff_sprite_strip').html()+require('./utility_strip').html()}<div id="error" class="error" role="status" aria-live="assertive"></div>
  </section><aside id="right1" class="rail right-rail right1" aria-label="SFF Inspector"><div class="pane-title"><div class="tabs"><button class="tab active" data-panel="spritePanel">Sprite</button>${reviewData.transfer?'':'<button class="tab" data-panel="spriteExplorerPanel">Sprite explorer</button><button class="tab" data-panel="organizerPanel">Organizer</button><button class="tab" data-panel="inspectorGroupsPanel">Groups</button><button class="tab" data-panel="archiveBatchPanel">Archive &amp; batch</button>'}<button class="tab" data-panel="palettePanel">Palettes</button><button class="tab" data-panel="reviewPanel">Review</button><button class="tab" data-panel="displayPanel">Display</button><button class="tab" data-panel="layersPanel">Layer Preview</button><button class="tab" data-panel="referencesPanel">Animations</button></div><span class="spacer"></span><button class="size-tool" data-resize="right1" data-delta="-20" title="Narrow inspector">−</button><button class="size-tool" data-resize="right1" data-delta="20" title="Widen inspector">+</button>${reviewData.transfer?'':'<button id="closeSffInspector" class="tool" type="button">Close inspector</button>'}</div>
    ${reviewData.transfer?'':'<section id="spriteExplorerPanel" class="panel sff-inspector-navigation"><div id="sffInspectorSpriteOrder"></div><details data-sff-inspector-filters><summary>Display, filters &amp; marks</summary></details><div id="sffInspectorSelectionNotice" role="status"></div></section><section id="organizerPanel" class="panel sff-organizer"></section><section id="inspectorGroupsPanel" class="panel sff-inspector-navigation"><details data-sff-inspector-filters><summary>Group marks</summary></details></section>'}
    ${reviewData.transfer?'':require('./sff_archive_actions').inspectorHtml()}
    ${reviewData.transfer?'':'<section id="spriteBrowserPanel" class="panel" hidden></section><section id="paletteCatalogPanel" class="panel" hidden><div role="status" id="sffCatalogNotice"></div>'+require('./palette_catalog_tab').tabHtml()+'</section>'}
    <section id="spritePanel" class="panel active"><dl id="details" class="details"></dl><div data-sff-original-sprite-fields><hr><label for="customSpriteName"><b>Custom sprite name</b></label><input id="customSpriteName" type="text" placeholder="Optional character-specific or production name" style="margin:7px 0"><button id="saveSpriteName" class="tool">Save Custom Name</button></div><p class="muted" data-ikm-help="Numbering profile help">The optional profile name comes from the selected project numbering profile. Custom names are independent and stored in external project metadata.</p><div data-sff-original-sprite-fields><hr><b>Current sprite axis</b><div class="options"><label for="axisXInput">X axis</label><input id="axisXInput" type="number"><label for="axisYInput">Y axis</label><input id="axisYInput" type="number"><span>Move by 1</span><span class="axis-pad" role="group" aria-label="Move sprite axis by one pixel"><button id="axisUp" class="size-tool up" title="Move axis up and save automatically" aria-label="Move axis up">↑</button><button id="axisLeft" class="size-tool left" title="Move axis left and save automatically" aria-label="Move axis left">←</button><button id="axisRight" class="size-tool right" title="Move axis right and save automatically" aria-label="Move axis right">→</button><button id="axisDown" class="size-tool down" title="Move axis down and save automatically" aria-label="Move axis down">↓</button></span><span id="applyAxis" style="display:none" aria-hidden="true"></span></div></div><button id="sffTransformSprites" class="tool">Transform Selected Sprites…</button><button id="sffIniExport" class="tool sff-action" data-action="exportMediaIni">Export Sprites + Palettes INI…</button><button id="sffIniImport" class="tool sff-action" data-action="importMediaIni">Import Sprites + Palettes INI…</button><button id="sffSprmakerCopy" class="tool" title="Save a reviewed SprMaker 2.01 compatible indexed RAW8 copy; active source unchanged">Save SprMaker-Compatible Copy…</button><button id="sffArchiveStorage" class="tool sff-action" data-action="archiveStorage">Archive Sort / Link / Unlink…</button><p id="axisSaveStatus" class="muted" aria-live="polite">Axis changes save automatically. Typed values save on Enter or when the field loses focus. Backups and history follow your SFF safety settings.</p></section>
    <section id="palettePanel" class="panel"><label for="paletteSelect"><b>Embedded SFF palette</b></label><select id="paletteSelect" style="width:100%;margin:7px 0"></select><div id="paletteInfo" class="muted"></div><div id="paletteGrid" class="palette-grid" role="listbox" aria-label="Palette indexes 0 to 255. Arrow keys move; Enter selects; F2 edits."></div><div class="palette-color-editor"><label for="paletteColorIndex">Index</label><input id="paletteColorIndex" type="number" min="0" max="255" value="0"><label for="paletteColorPicker">Color</label><input id="paletteColorPicker" type="color" value="#000000"><label for="paletteRed">Red</label><input id="paletteRed" type="number" min="0" max="255" value="0"><label for="paletteGreen">Green</label><input id="paletteGreen" type="number" min="0" max="255" value="0"><label for="paletteBlue">Blue</label><input id="paletteBlue" type="number" min="0" max="255" value="0"><span>RGBA</span><span id="paletteColorReadout" class="axis-values">0, 0, 0, 0</span></div><div class="palette-toolbar"><button id="resetPaletteEdits" class="tool" title="Discard color edits and reload the selected embedded palette">Reset Color Edits</button><button id="savePaletteEdits" class="tool" title="Save the previewed RGB edits over the selected stored palette after confirmation">Save Color Edits…</button></div><div class="palette-toolbar"><button id="applyPalettePreview" class="tool" title="Preview the selected embedded palette without editing the SFF">Apply to Preview</button><button id="useSpritePalette" class="tool" title="Return to the palette assigned by the current sprite header">Use Sprite Palette</button><button id="importAct" class="tool" title="Load an ACT palette for temporary preview">Import ACT…</button><button id="compareAct" class="tool" title="Compare an ACT file with the selected embedded palette before deciding whether to replace it">Compare ACT…</button><button id="replacePalette" class="tool" title="Replace only the selected stored SFF palette RGB table after validation and confirmation">Replace from ACT…</button><button id="previewReversedPalette" class="tool" title="Preview flipping the complete 256-color table between Photoshop order and reverse-table order; transparency remains attached to its index">Preview Table Flip</button><button id="saveReversedPalette" class="tool" title="Flip the selected stored 256-color RGB table after confirmation; transparency remains attached to its index">Save Table Flip…</button><button id="exportAct" class="tool" title="Export the displayed palette as an ACT file">Export ACT…</button></div><p id="paletteStatus" class="muted">Palette preview is non-destructive.</p><hr><b>Palette Setup Audit</b><div class="palette-toolbar"><button id="auditPalettes" class="tool" title="Check palette IDs, links, sprite assignments, and optional JNP master-template conventions">Audit Palette Setup</button></div><div id="paletteAudit" class="status-list muted">Not audited yet.</div><hr><b>Master Index Protection</b><div class="palette-toolbar"><button id="protectMaster" class="tool" title="Create an immutable project-side snapshot of the selected palette and indexed sprite fingerprints">Protect Selected as Master…</button><button id="compareMaster" class="tool" title="Compare the current SFF with its protected master snapshot">Compare to Master</button><button id="previewMaster" class="tool" title="Apply protected master colors to the non-destructive preview">Preview Master</button><button id="openMaster" class="tool" title="Open the protected master JSON file">Open Master Record</button></div><p id="masterStatus" class="muted">Checking for a protected master…</p><p class="muted">Direct color edits, ACT replacement, and table flipping affect only the selected stored palette. Alpha remains attached to each SFF index. Protected JNP palette 1,0 cannot be replaced here.</p><p class="muted">The original master record is never overwritten. Later palette revisions will be stored separately.</p></section>
    <section id="reviewPanel" class="panel"><p class="muted" data-ikm-help="Review metadata storage" data-ikm-help-mode="popover">Review metadata is stored outside the SFF and is safe to share with the project.</p><div class="options"><label><input id="reviewFavorite" type="checkbox"> Favorite</label><span>Quick bookmark</span><label><input id="reviewApproved" type="checkbox"> Approved</label><span>Review complete</span><label><input id="reviewAxis" type="checkbox"> Axis review</label><span>Axis needs attention</span><label><input id="reviewClassification" type="checkbox"> Classification</label><span>Group/index unresolved</span><label><input id="reviewLayer" type="checkbox"> Layer incomplete</label><span>Layer needs attention</span><label><input id="reviewArchive" type="checkbox"> Archive candidate</label><span>Possibly unused</span></div><label for="reviewNote"><b>Review note</b></label><textarea id="reviewNote" rows="6" style="width:100%;margin:7px 0;resize:vertical" placeholder="What needs to be checked?"></textarea><button id="saveReview" class="tool">Save Review Metadata</button><button id="clearReview" class="tool">Clear</button><p id="reviewStatus" class="muted" role="status" aria-live="polite"></p></section>
    <section id="displayPanel" class="panel"><div class="options"><label for="namingProfile">Naming profile</label><select id="namingProfile"><option value="jnp">JNP Shared Fighter Standard</option><option value="none">Disabled / custom names only</option></select><label for="numberingWarnings">Profile warnings</label><input id="numberingWarnings" type="checkbox"><label for="viewOffsetX">View X offset</label><input id="viewOffsetX" type="number" step="1"><label for="viewOffsetY">View Y offset</label><input id="viewOffsetY" type="number" step="1"><span>Preview camera</span><button id="resetViewDisplay" class="tool" title="Return the axis to the center of the preview" data-ikm-action-icon="⊙" aria-label="Center view"><span data-ikm-action-label>Center View</span></button><label for="showAxis">Display axis</label><input id="showAxis" type="checkbox" checked><label for="axisLayer">Axis layer</label><select id="axisLayer"><option value="front">In front of sprite</option><option value="behind">Behind sprite</option></select><label for="showGrid">Display grid</label><input id="showGrid" type="checkbox" checked><label for="showTransparency">Use index 0 as background</label><input id="showTransparency" type="checkbox" title="Use palette index 0 as the preview background; sprite transparency is unchanged."><label for="onionSkin">Onion skin</label><input id="onionSkin" type="checkbox"><label for="onionMode">Onion reference</label><select id="onionMode"><option value="previous">Follow previous sprite</option><option value="pinned">Pinned sprite</option></select><label>Choose onion sprite</label><span><button id="onionPrevious" class="size-tool" title="Previous onion sprite">◀</button> <button id="pinCurrent" class="tool" title="Use the currently displayed sprite as the fixed onion reference">Pin Current</button> <button id="alignWithOnionSkin" class="tool">Align With Onion Skin…</button> <button id="onionNext" class="size-tool" title="Next onion sprite">▶</button></span><label for="onionSprite">Onion sprite scroll</label><input id="onionSprite" type="range" min="0" max="${Math.max(0, sprites.length - 1)}" value="0"><span>Onion sprite</span><span id="onionReadout" class="axis-values">—</span><label for="onionOpacity">Onion opacity</label><input id="onionOpacity" type="range" min="10" max="90" value="35"><span>Current axis</span><span id="axisValues" class="axis-values">—</span></div><p class="muted" data-ikm-help="Preview navigation help">Drag anywhere in the preview to pan. View offsets move only the preview camera; they never change sprite axes or SFF data.</p><p class="muted" data-ikm-help="JNP numbering guidance" data-ikm-help-mode="popover">The JNP profile is optional project guidance. Turning it off never disables custom names or native SFF/AIR checks.</p></section>
    <section id="layersPanel" class="panel"><p class="muted" data-ikm-help="Layer banks and draw order" data-ikm-help-mode="popover">Layer banks default to base group + 10000 × bank. Draw order below zero is behind the base; above zero is in front.</p><div class="options"><label for="axisMoveTarget"><b>Move target</b></label><span><button id="previousMoveTarget" class="size-tool" title="Select the previous visible sprite layer" aria-label="Previous layer" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous layer</span></button> <select id="axisMoveTarget" title="Choose which visible sprite has its SFF axis changed when dragged"><option value="base">Base sprite</option><option value="onion">Onion sprite</option><option value="layer1">Layer 1</option><option value="layer2">Layer 2</option><option value="layer3">Layer 3</option><option value="layer4">Layer 4</option></select> <button id="nextMoveTarget" class="size-tool" title="Select the next visible sprite layer" aria-label="Next layer" data-ikm-action-icon="▶"><span data-ikm-action-label>Next layer</span></button></span><label for="moveTargetAxisX">Target X axis</label><input id="moveTargetAxisX" type="number" min="-32768" max="32767" step="1"><label for="moveTargetAxisY">Target Y axis</label><input id="moveTargetAxisY" type="number" min="-32768" max="32767" step="1"><b>Layer</b><b>Visible · Bank · Draw order</b><label>Layer 1</label><span><input id="layerEnabled1" type="checkbox"> <input id="layerBank1" type="number" min="0" max="6" value="1" title="Layer bank multiplier"> <input id="layerOrder1" type="number" min="-9" max="9" value="1" title="Negative draws behind; positive draws in front"></span><label>Layer 2</label><span><input id="layerEnabled2" type="checkbox"> <input id="layerBank2" type="number" min="0" max="6" value="2"> <input id="layerOrder2" type="number" min="-9" max="9" value="2"></span><label>Layer 3</label><span><input id="layerEnabled3" type="checkbox"> <input id="layerBank3" type="number" min="0" max="6" value="3"> <input id="layerOrder3" type="number" min="-9" max="9" value="3"></span><label>Layer 4</label><span><input id="layerEnabled4" type="checkbox"> <input id="layerBank4" type="number" min="0" max="6" value="4"> <input id="layerOrder4" type="number" min="-9" max="9" value="4"></span></div><p id="moveTargetStatus" class="muted" role="status">Drag the selected target to change that sprite's saved SFF axis. Hold Space to pan the preview.</p><p id="layerStatus" class="muted">Enable layers to preview matching group/index frames.</p><button id="refreshLayers" class="tool">Refresh Layer Preview</button></section>
    <section id="referencesPanel" class="panel">${reviewData.transfer ? '' : '<button id="switchFrameSprite" class="tool" type="button" title="Select the current frame sprite from the assigned AIR Viewer">Switch to frame sprite</button>'}<button id="viewSpriteUses" class="tool">View uses in AIR…</button><button id="makeAirFromMarked" class="tool">Create / append AIR from marked sprites…</button><div id="spriteReferenceStatus" class="muted" role="status">No sprite selected.</div><div id="refs" class="refs"></div><hr><label for="animationSelect"><b>Animation strip</b></label><select id="animationSelect" style="width:100%;margin:7px 0"></select><div id="animationStrip" class="strip"></div><p id="animationStatus" class="muted">Select a sprite to see AIR actions that use it.</p></section>
  </aside><aside id="right2" class="rail right-rail right2"><h3 class="pane-title">SFF Workspace<span class="spacer"></span><button class="size-tool" data-resize="right2" data-delta="-20" title="Narrow tools pane">−</button><button class="size-tool" data-resize="right2" data-delta="20" title="Widen tools pane">+</button></h3><details open><summary><b>Sprite actions</b></summary><button class="action sff-action" data-action="axisOffset">Offset axes for multiple sprites…</button><button class="action" data-command="sff.generateBuildFiles">Rebuild through SprMaker2…</button><button class="action" data-command="sff.openSprMakerText">Open SprMaker2 text…</button></details><details open><summary><b>Advanced sprite operations</b></summary><button class="action sff-action" data-action="importFromSff">Import sprites from another SFF…</button><button class="action sff-action" data-action="importProject">Import sprite project…</button><button class="action sff-action" data-action="exportProject">Export sprite project…</button><button class="action sff-action" data-action="saveAligned">Save image(s), aligned…</button><button class="action sff-action" data-action="resizeImages">Resize image(s)…</button><button class="action sff-action" data-action="cropImages">Crop image(s)…</button><button class="action sff-action" data-action="alignmentTool">Alignment tool…</button><button class="action sff-action" data-action="splitChannels">Split channels…</button><button class="action sff-action" data-action="layers">Layers…</button><button class="action sff-action" data-action="imageOptions">Image options…</button><button class="action sff-action" data-action="selectSprites">Select sprites…</button><button class="action sff-action" data-action="selectSpritesBy">Select by evidence…</button><button class="action sff-action" data-action="rotateImages">Rotation…</button></details><details><summary><b>Validation and project tools</b></summary><button class="action" data-command="sff.applyProjectIndexing">Apply project get-hit indexing</button><button class="action" data-command="sff.openProjectBuildProfile">Open project build/animation profile</button><button class="action" data-command="sff.auditCharacterRequirements">Audit required sprites/animations</button><button class="action" data-command="sff.reviewUnassignedSprites">Review unassigned sprites</button><button class="action" data-command="sff.createMissingAxisCopies">Create missing axis copies</button><button class="action" data-command="sff.openRequirementsProfile">Open requirements profile</button><button class="action" data-command="sff.openAliasRegistry">Open alias registry</button></details><div class="status-list"><p><b>Workspace layout</b></p><p data-ikm-help="Pane layout help">Use the permanent header controls to restore hidden panes. Use each pane's −/+ buttons to adjust width. Layout settings are remembered for this SFF.</p></div></aside></main>${reviewData.transfer?'':require('./viewer_status_row').html({guides:true})+require('./preview_guides').html()}
  <script nonce="${token}">const vscode=acquireVsCodeApi();const model=${initial};let group=null;let selected=null;const byGroup=new Map(),byKey=new Map();for(const s of model.sprites){if(!byGroup.has(s.group))byGroup.set(s.group,[]);byGroup.get(s.group).push(s);byKey.set(s.group+','+s.number,s)}
  const palfxButton=document.createElement('button');palfxButton.className='action';palfxButton.textContent='Open PalFX editor…';palfxButton.onclick=()=>vscode.postMessage({type:'command',command:'zss.openPalFxEditor'});document.querySelector('#right2 details').prepend(palfxButton);
  const exportActButton=document.getElementById('exportAct'),exportAcoButton=document.createElement('button'),exportSwatchButton=document.createElement('button'),exportArtistPackButton=document.createElement('button'),organizePaletteButton=document.createElement('button');exportAcoButton.id='exportAco';exportAcoButton.className='tool';exportAcoButton.textContent='Export Photoshop ACO…';exportAcoButton.title="Save the displayed colors for Photoshop's Swatches panel";exportSwatchButton.id='exportSwatchPng';exportSwatchButton.className='tool';exportSwatchButton.textContent='Export Swatch PNG…';exportSwatchButton.title='Save a visual 16 by 16 grid containing all 256 palette indices';exportArtistPackButton.id='exportArtistPack';exportArtistPackButton.className='tool';exportArtistPackButton.textContent='Export Artist Palette Pack…';exportArtistPackButton.title='Export ACT and ACO for Photoshop, ordered RGBA GPL for Aseprite, a PNG swatch grid, and usage notes';organizePaletteButton.id='organizePalette';organizePaletteButton.className='tool';organizePaletteButton.textContent='Organize Indexes…';organizePaletteButton.title='Build a semantic CS/index contract from this SFF palette or PNG artwork';exportActButton.insertAdjacentElement('afterend',exportSwatchButton);exportActButton.insertAdjacentElement('afterend',exportAcoButton);exportActButton.insertAdjacentElement('afterend',exportArtistPackButton);exportActButton.insertAdjacentElement('afterend',organizePaletteButton);exportAcoButton.onclick=()=>vscode.postMessage({type:'exportAco',paletteIndex:Number(document.getElementById('paletteSelect').value),colors:importedPaletteColors||displayedPaletteColors});exportSwatchButton.onclick=()=>vscode.postMessage({type:'exportSwatchPng',paletteIndex:Number(document.getElementById('paletteSelect').value),colors:importedPaletteColors||displayedPaletteColors});exportArtistPackButton.onclick=()=>vscode.postMessage({type:'exportArtistPack',paletteIndex:Number(document.getElementById('paletteSelect').value),colors:importedPaletteColors||displayedPaletteColors});organizePaletteButton.onclick=()=>vscode.postMessage({type:'openPaletteOrganizer'});
  const spriteBridge=document.createElement('details');spriteBridge.open=true;spriteBridge.innerHTML='<summary><b>Native sprite controller bridge</b></summary><select id="spriteBridgeKind" style="width:100%;margin:7px 0"><option value="offset">Offset — draw away from axis</option><option value="remappal">RemapPal — palette identity</option><option value="remapsprite">RemapSprite — sprite identity</option><option value="remapspritepreset">RemapSprite — named preset</option><option value="changeanim">ChangeAnim — AIR association</option><option value="explod">Explod — animation visual</option></select><div class="options"><label>X / source item</label><input id="spriteBridgeA" type="number" value="0"><label>Y / destination item</label><input id="spriteBridgeB" type="number" value="0"></div><button id="copySpriteBridge" class="action" title="Copy reviewed native ZSS using the selected SFF sprite">Copy Native ZSS Example</button><p class="muted">The selected sprite supplies group,index. RemapSprite uses the two fields as destination group,index; Offset uses them as x,y. RemapPal uses palette 1,1 → 1,2 by default. ChangeAnim and Explod use the selected group as a suggested AIR action and require review.</p>';document.querySelector('#right2').insertBefore(spriteBridge,document.querySelector('#right2 .status-list'));document.getElementById('copySpriteBridge').onclick=()=>{if(!selected)return;vscode.postMessage({type:'copySpriteBridge',kind:document.getElementById('spriteBridgeKind').value,index:selected.index,a:Number(document.getElementById('spriteBridgeA').value),b:Number(document.getElementById('spriteBridgeB').value)})};
  const presetLabel=document.createElement('label'),presetInput=document.createElement('input'),formLabel=document.createElement('label'),formTools=document.createElement('span'),formSlot=document.createElement('select'),formDestination=document.createElement('button');presetLabel.textContent='Preset name';presetInput.id='spriteBridgePreset';presetInput.value='Form1';presetInput.title='IKEMEN RemapPreset name, such as Form1, SSB, or SSBE';formLabel.textContent='Transformation slot';formSlot.id='spriteFormSlot';formSlot.innerHTML='<option value="1">Form 1 · item +10000</option><option value="2">Form 2 · item +20000</option><option value="3">Form 3 · item +30000</option><option value="4">Form 4 · item +40000</option>';formDestination.id='setFormDestination';formDestination.className='tool';formDestination.textContent='Use Slot';formDestination.title='Set the direct RemapSprite destination from the selected sprite\\'s base item and this form slot';formTools.append(formSlot,formDestination);spriteBridge.querySelector('.options').append(presetLabel,presetInput,formLabel,formTools);const formHelp=document.createElement('details');formHelp.id='transformationBankHelp';formHelp.innerHTML='<summary><b>Transformation / RemapSprite banks</b></summary><p class="muted">The JNP convention supports four forms. Groups stay unchanged; sprite items use Base 0–9999, Form 1 +10000, Form 2 +20000, Form 3 +30000, and Form 4 +40000. Layer banks still use group +10000 through +40000, so a form and a layer can coexist. Store only sprites that visually change, omit unchanged mappings, and use <code>reset: 1</code> when applying a complete named preset. Semantic names such as SSB are labels for an explicitly assigned Form slot—names never silently choose numbering. Animation timing or collision changes require separate AIR actions.</p>';spriteBridge.append(formHelp);formDestination.onclick=()=>{if(!selected)return;const slot=Number(formSlot.value),base=Number.isInteger(selected.baseItem)?selected.baseItem:selected.number%10000;document.getElementById('spriteBridgeA').value=selected.group;document.getElementById('spriteBridgeB').value=base+slot*10000;presetInput.value='Form'+slot};document.getElementById('copySpriteBridge').onclick=()=>{if(!selected)return;vscode.postMessage({type:'copySpriteBridge',kind:document.getElementById('spriteBridgeKind').value,index:selected.index,a:Number(document.getElementById('spriteBridgeA').value),b:Number(document.getElementById('spriteBridgeB').value),preset:presetInput.value})};
  const organizeMode=document.createElement('select');organizeMode.id='organizeMode';organizeMode.style.cssText='width:100%;margin:0 0 8px';organizeMode.innerHTML='<option value="source">Original archive order</option><option value="number">Numerical groups</option><option value="category">Functional categories</option><option value="name">All sprites by name</option><option value="custom">Saved view organization</option>';document.getElementById('groupSearch').before(organizeMode);if(!model.transfer)organizeMode.add(new Option('All sprites by group and index','index'),1);
  const organizationTools=document.createElement('section');organizationTools.id='viewOrganizationTools';organizationTools.hidden=true;organizationTools.innerHTML='<label for="viewOrganizationSelect"><b>View organization</b></label><select id="viewOrganizationSelect" style="width:100%;margin:5px 0"></select><input id="viewOrganizationName" maxlength="128" placeholder="Organization name" aria-label="View organization name"><div class="toolbar"><button id="applyViewOrder" class="tool">Apply View Order…</button><button id="resetViewOrder" class="tool">Reset Draft</button><button id="deleteViewOrder" class="tool">Delete Saved…</button></div><div class="toolbar" role="group" aria-label="Move marked sprites in draft view order"><button id="viewMoveStart" class="tool">Move to Start</button><button id="viewMoveEnd" class="tool">Move to End</button><label>Position <input id="viewMovePosition" type="number" min="1" step="1" value="1" style="width:5em" aria-label="Destination position in draft view order"></label><button id="viewMoveAt" class="tool">Move to Position</button><button id="viewUndoMove" class="tool" disabled>Undo Last Move</button></div><p id="viewOrganizationStatus" class="muted" aria-live="polite">Viewer metadata only. The SFF physical order never changes.</p>';organizeMode.after(organizationTools);
  const paletteSort=document.createElement('select');paletteSort.id='paletteSort';paletteSort.style.cssText='width:100%;margin:0 0 5px';paletteSort.innerHTML='<option value="number">Palettes by ID</option><option value="category">Palettes by category</option><option value="name">Palettes by role/name</option><option value="source">Embedded archive order</option>';document.getElementById('paletteSelect').before(paletteSort);
  organizeMode.onchange=()=>{organizerBucket=null;if(organizeMode.value==='category')organizerBucket=(model.sprites[0]||{}).category||null;organizationTools.hidden=organizeMode.value!=='custom';if(organizeMode.value==='custom'&&!viewOrderDirty)loadViewOrganization(document.getElementById('viewOrganizationSelect').value);saveViewState();renderGroups();renderSprites()};paletteSort.onchange=()=>{saveViewState();renderPaletteChoices()};
  const actionHelp={axisOffset:'Apply the same X/Y axis offset to one sprite, a group, a range, or the full archive.',importFromSff:'Choose a reviewed scope from another SFF, extract it, and add rows to a SprMaker2 manifest.',importProject:'Open an exported sprite-project manifest and optionally generate SprMaker2 build files.',exportProject:'Export a reviewed sprite scope plus group, index, axis, source, and scope evidence as a reusable project.',saveAligned:'Export selected sprites to equal-sized transparent canvases aligned by their axes.',resizeImages:'Create nearest-neighbor resized PNG copies without changing the SFF.',cropImages:'Create cropped PNG copies using a width, height, X, and Y rectangle.',alignmentTool:'Open the multi-sprite axis-offset workflow.',splitChannels:'Export separate red, green, blue, and alpha images.',layers:'Import a numbered layer folder into the manifest workflow.',imageOptions:'Inspect image format, dimensions, palette, linking, and AIR-use metadata for selected sprites.',selectSprites:'Choose multiple sprites. Multi-sprite tools will offer this selection as a scope.',selectSpritesBy:'Find sprites by palette, dimensions, format, AIR references, or exact rendered duplicates, then review every match before replacing marks.',rotateImages:'Create rotated PNG copies without changing the SFF.'};for(const [action,help] of Object.entries(actionHelp)){const button=document.querySelector('[data-action="'+action+'"]');if(button)button.title=help}
  const groupsEl=document.getElementById('groups'),spritesEl=document.getElementById('sprites'),details=document.getElementById('details'),refs=document.getElementById('refs'),error=document.getElementById('error'),canvas=document.getElementById('canvas'),ctx=canvas.getContext('2d'),stage=document.getElementById('stage'),workspace=document.getElementById('workspace'),persisted=vscode.getState()||{},saved=(${require('./sff_view_state_store').sffViewStateForModel.toString()})(persisted,model);for(const button of document.querySelectorAll('[data-transfer-command]'))button.onclick=()=>vscode.postMessage({type:'command',command:button.dataset.transferCommand});addEventListener('message',event=>{if(!model.transfer||event.data?.type!=='transferRoleChanged')return;const role=String(event.data.role||'endpoint');document.getElementById('transferRole').textContent='TRANSFER '+role.toUpperCase();for(const button of document.querySelectorAll('[data-transfer-source-only]'))button.hidden=role!=='source'});let image=null,onionImage=null,onionSprite=null,zoomScale=1,autoFitView=typeof saved.autoFitView==='boolean'?saved.autoFitView:![saved.zoomScale,saved.viewOffsetX,saved.viewOffsetY].some(Number.isFinite),viewOffsetX=Number(saved.viewOffsetX)||0,viewOffsetY=Number(saved.viewOffsetY)||0,followSpritePalette=saved.followSpritePalette!==false,previewPaletteIndex=followSpritePalette?null:(${require('./sff_preview_palette').normalizePreviewPalette.toString()})(saved.previewPaletteIndex),importedPaletteColors=null,displayedPaletteColors=null,displayedPaletteCount=256,selectedColorIndex=0,spriteAnchor=null,showOnlyMarkedSprites=false;const layerImages=new Map(),layerSprites=new Map(),dirtyAxes=new Map(),pendingSpriteNames=new Map(),thumbnailCache=new Map(),animationImageCache=new Map(),retainedMarks=Array.isArray(model.retainedState?.marked)?model.retainedState.marked:[],selectedIndices=new Set(retainedMarks.map(identity=>model.sprites.find(sprite=>sprite.index===Number(identity.physicalIndex)&&sprite.group===Number(identity.group)&&sprite.number===Number(identity.number))?.index).filter(Number.isInteger)),THUMBNAIL_CACHE_LIMIT=512,THUMBNAIL_BATCH_LIMIT=48;let thumbnailGeneration=0,animationThumbnailGeneration=0,thumbnailRequestSequence=0,thumbnailObserver=null,animationThumbnailObserver=null;const thumbnailQueued=new Map(),animationThumbnailQueued=new Map(),thumbnailInFlight=new Map(),animationThumbnailInFlight=new Map(),thumbnailRequests=new Map(),animationThumbnailRequests=new Map();let onionIndex=Math.max(0,Math.min(model.sprites.length-1,Number(saved.onionIndex)||0));const visibility=Object.assign({"left1":true,"left2":true,"right1":true,"right2":true},saved.visibility||{});let inspectorNavigation=null,openInspectorExplorer=null,inspectorSection=saved.inspectorSection||(!model.transfer&&model.palettes.length&&model.sprites.some(sprite=>[5,8].includes(Number(sprite.colorDepth)))?'palettePanel':'spritePanel'),inspectorHeaderPinned=saved.inspectorHeaderPinned!==false;const widthDefaults={left1:230,left2:270,right1:300,right2:250};const widths=Object.assign({},widthDefaults,saved.widths||{});for(const name of Object.keys(widths))widths[name]=Math.max(name==='right1'?40:170,Math.min(420,Number(widths[name])||widthDefaults[name]));let paneBinding=null,drawInspector=null;const drawerPreference=(${require('./viewer_drawer_fit').fitDrawer.toString()})(saved.drawer,{}).preference;function saveViewState(extra){const retainedPreview=typeof previewPaletteIndex==='undefined'?null:previewPaletteIndex,retainedImported=typeof importedPaletteColors==='undefined'?null:importedPaletteColors;const next=Object.assign({},vscode.getState()||{},{filename:model.fullPath,sourceFingerprint:model.sourceFingerprint,sessionActiveOwnerDef:model.sessionActiveOwnerDef,sessionOwnerDefs:model.sessionOwnerDefs||[],visibility,widths,drawer:drawerPreference,paneLayout:paneBinding?.save(),onionIndex,viewOffsetX,viewOffsetY,zoomScale,...(model.transfer?{}:{autoFitView,inspectorSection,inspectorHeaderPinned,rulersVisible,previewGuides:previewGuides?.state()}),selectedIndex:selected&&selected.index,group,organizerBucket,organizeMode:organizeMode.value,viewOrganizationId:activeViewOrganization,paletteSort:paletteSort.value,selectedIndices:[...selectedIndices],groupSearch:document.getElementById('groupSearch').value,spriteSearch:document.getElementById('spriteSearch').value,reviewFilter:document.getElementById('reviewFilter').value,showThumbnails:document.getElementById('showThumbnails').checked,thumbnailSize:Number(document.getElementById('thumbnailSize').value),proofBackground:document.getElementById('proofBackground').value,proofColor:document.getElementById('proofColor').value,followSpritePalette,previewPaletteIndex:retainedPreview,importedPaletteColors:retainedImported},extra||{});vscode.setState(next);if(typeof vscode.postMessage!=='function')return;const physical=item=>item?({physicalIndex:item.index,group:item.group,number:item.number}):null;vscode.postMessage({type:'sffRetainedState',bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint,state:{selected:physical(selected),marked:[...selectedIndices].map(index=>physical(model.sprites[index])).filter(Boolean),anchor:physical(model.sprites[spriteAnchor]),group,organizerBucket,organizeMode:organizeMode.value,viewOrganizationId:activeViewOrganization,paletteSort:paletteSort.value,groupSearch:next.groupSearch,spriteSearch:next.spriteSearch,reviewFilter:next.reviewFilter,followSpritePalette,previewPaletteIndex:retainedPreview,importedPaletteColors:retainedImported,onionIndex,viewOffsetX,viewOffsetY,zoomScale,...(model.transfer?{}:{autoFitView,inspectorSection,inspectorHeaderPinned,rulersVisible,previewGuides:previewGuides?.state()}),visibility,widths,drawer:drawerPreference,paneLayout:paneBinding?.save(),showThumbnails:next.showThumbnails,thumbnailSize:next.thumbnailSize,proofBackground:next.proofBackground,proofColor:next.proofColor,canvasAppearance:next.canvasAppearance,dirty:(typeof dirtyAxes!=='undefined'&&dirtyAxes.size>0)||(typeof pendingSpriteNames!=='undefined'&&pendingSpriteNames.size>0)}})}
  visibility.left1=true;visibility.left2=false;visibility.right1=!model.transfer&&saved.drawer!=null&&saved.visibility?.right1===true;visibility.right2=!model.transfer&&saved.paneLayout?.viewer==="sff"&&saved.visibility?.right2===true;let organizerBucket=saved.organizerBucket||null,viewOrganizations=model.viewOrganizations||{generation:0,items:[]},customOrder=model.sprites.map(sprite=>sprite.rowId),activeViewOrganization='',viewOrderDirty=false,pendingViewApply=null;organizeMode.value=saved.organizeMode||'source';paletteSort.value=saved.paletteSort||'number';
  function button(text,cls,fn){const b=document.createElement('button');b.className=cls;b.textContent=text;b.onclick=fn;return b}
  function proofColor(){const mode=document.getElementById('proofBackground').value;if(mode==='index0'){const c=displayedPaletteColors&&displayedPaletteColors[0];return c?'rgb('+c[0]+','+c[1]+','+c[2]+')':'#00f5ba'}return ({black:'#000000',white:'#ffffff',gray:'#777777',blue:'#365f91',custom:document.getElementById('proofColor').value})[mode]||'#303030'}
  function applyProofBackground(save=true){const mode=document.getElementById('proofBackground').value;
    if(mode!=='index0')previousProof=mode;
    stage.classList.toggle('checker',mode==='checker');stage.classList.toggle('proof-solid',mode!=='checker');stage.style.backgroundColor=mode==='checker'?'#303030':proofColor();document.getElementById('proofColor').style.display=mode==='custom'?'block':'none';document.getElementById('showTransparency').checked=mode==='index0';if(model.transfer)document.getElementById('showGrid').checked=mode==='checker';if(save){saveViewState();redraw()}}
  function exportPreview(){const out=document.createElement('canvas');out.width=canvas.width;out.height=canvas.height;const c=out.getContext('2d');if(document.getElementById('proofBackground').value==='checker'){const size=20;c.fillStyle='#303030';c.fillRect(0,0,out.width,out.height);c.fillStyle='#3c3c3c';for(let y=0;y<out.height;y+=size)for(let x=0;x<out.width;x+=size)if(((x/size)+(y/size))%2===0)c.fillRect(x,y,size,size)}else{c.fillStyle=proofColor();c.fillRect(0,0,out.width,out.height)}const redrawForExport=studioOn()||!rulersVisible||previewGuides?.visible()||paletteRemap?.image();try{if(redrawForExport){studioExport=true;redraw()}c.drawImage(canvas,0,0)}finally{if(redrawForExport){studioExport=false;redraw()}}vscode.postMessage({type:'exportPreviewPng',dataUri:out.toDataURL('image/png'),identity:selected?(selected.group+'_'+selected.number):'preview'})}
  function spriteLabel(s){const custom=reviewFor(s).customName||'';return custom||displayedSystemName(s)||s.name||('Sprite '+s.group+','+s.number)}
  function clearPreparedViewOrder(){pendingViewApply=null;const button=document.getElementById('applyViewOrder');if(button)button.textContent='Apply View Order…'}function organizationById(id){return(viewOrganizations.items||[]).find(item=>item.id===id)}function refreshViewOrganizationChoices(selectedId=''){const select=document.getElementById('viewOrganizationSelect'),wanted=selectedId||activeViewOrganization;select.textContent='';const fresh=document.createElement('option');fresh.value='';fresh.textContent='New view order';select.append(fresh);for(const item of viewOrganizations.items||[]){const option=document.createElement('option');option.value=item.id;option.textContent=item.name+(item.exact?'':' · '+item.unplacedRowIds.length+' new/unplaced · '+item.unresolvedCount+' stale');select.append(option)}select.value=[...select.options].some(option=>option.value===wanted)?wanted:'';loadViewOrganization(select.value)}function loadViewOrganization(id){clearPreparedViewOrder();activeViewOrganization=id||'';const item=organizationById(activeViewOrganization),physical=model.sprites.map(sprite=>sprite.rowId);customOrder=item?[...item.orderedRowIds,...item.unplacedRowIds]:physical;const available=new Set(physical);customOrder=customOrder.filter((id,index,array)=>available.has(id)&&array.indexOf(id)===index);for(const id of physical)if(!customOrder.includes(id))customOrder.push(id);viewOrderDirty=false;document.getElementById('viewOrganizationName').value=item?.name||'';document.getElementById('deleteViewOrder').disabled=!item;viewOrganizationStatus(item)}function viewOrganizationStatus(item=organizationById(activeViewOrganization)){const status=document.getElementById('viewOrganizationStatus');if(!status)return;const unplaced=item?.unplacedRowIds?.length||0,stale=item?.unresolvedCount||0;status.textContent=(viewOrderDirty?'Draft view order · apply to save. ':item?'Saved view order. ':'New unsaved view order. ')+(unplaced?unplaced+' new/unplaced sprite(s). ':'')+(stale?stale+' stale saved row(s) need review. ':'')+'Viewer metadata only; physical SFF order is unchanged.'}function markedViewRows(rowId){const dragged=model.sprites.find(sprite=>sprite.rowId===rowId);if(!dragged||!selectedIndices.has(dragged.index))return[rowId];const rows=new Set(model.sprites.filter(sprite=>selectedIndices.has(sprite.index)).map(sprite=>sprite.rowId));return customOrder.filter(id=>rows.has(id))}function moveViewBlock(rowId,targetRowId,position){const moving=new Set(markedViewRows(rowId));if(moving.has(targetRowId))return false;const block=customOrder.filter(id=>moving.has(id)),remaining=customOrder.filter(id=>!moving.has(id)),target=remaining.indexOf(targetRowId);if(!block.length||target<0)return false;remaining.splice(target+(position==='after'?1:0),0,...block);if(remaining.every((id,index)=>id===customOrder[index]))return false;clearPreparedViewOrder();customOrder=remaining;viewOrderDirty=true;viewOrganizationStatus();return true}function customMove(rowId,delta){if(organizeMode.value!=='custom'||document.getElementById('groupSearch').value||document.getElementById('spriteSearch').value||document.getElementById('reviewFilter').value!=='all')return;const moving=new Set(markedViewRows(rowId)),positions=customOrder.map((id,index)=>moving.has(id)?index:-1).filter(index=>index>=0);if(!positions.length)return;const edge=delta<0?Math.min(...positions):Math.max(...positions),target=customOrder[edge+delta];if(!target||moving.has(target)||!moveViewBlock(rowId,target,delta<0?'before':'after'))return;viewOrganizationStatus();renderSprites()}
  function spriteList(){const mode=organizeMode.value;let list;if(mode==='number')list=group===null?[]:(byGroup.get(group)||[]);else if(mode==='category')list=model.sprites.filter(s=>s.category===organizerBucket);else if(mode==='custom'){const byRow=new Map(model.sprites.map(sprite=>[sprite.rowId,sprite]));list=customOrder.map(id=>byRow.get(id)).filter(Boolean)}else list=model.sprites.slice();if(mode==='name')list.sort((a,b)=>spriteLabel(a).localeCompare(spriteLabel(b),undefined,{numeric:true,sensitivity:'base'})||a.group-b.group||a.number-b.number);else if(mode==='source')list.sort((a,b)=>a.index-b.index);else if(mode!=='custom')list.sort((a,b)=>a.group-b.group||a.number-b.number||a.index-b.index);return list}
  function selectionStatus(){const visible=new Set(visibleSpriteList().map(sprite=>sprite.index)),hidden=[...selectedIndices].filter(index=>!visible.has(index)).length;
    document.getElementById('selectionStatus').textContent=selectedIndices.size+' marked, '+hidden+' hidden';
    const show=document.getElementById('showMarkedSprites');show.setAttribute('aria-pressed',String(showOnlyMarkedSprites));
    show.textContent=showOnlyMarkedSprites?'Show filtered':'Show marked';show.disabled=!showOnlyMarkedSprites&&!selectedIndices.size;
    document.getElementById('clearHiddenSprites').disabled=!hidden;document.getElementById('invertVisibleSprites').disabled=!visible.size;
    globalThis.ikemenSyncSffQuickAvailability?.();
    globalThis.ikemenSyncSffInspector?.();
  }
  function visibleGroupSprites(){const q=document.getElementById('groupSearch').value.trim().toLowerCase(),mode=inspectorNavigation?.showing('inspectorGroupsPanel')?'number':organizeMode.value;if(mode==='category')return model.sprites.filter(s=>!q||s.category.toLowerCase().includes(q));if(mode==='name'||mode==='source'||mode==='custom'||mode==='index')return model.sprites.slice();return [...byGroup].filter(([g,items])=>{const label='Group '+g+' · '+(items[0]&&items[0].category||'Other');return !q||label.toLowerCase().includes(q)}).flatMap(([,items])=>items)}
  function toggleItems(items,force){const all=items.length&&items.every(s=>selectedIndices.has(s.index)),mark=force===undefined?!all:force;for(const s of items){if(mark)selectedIndices.add(s.index);else selectedIndices.delete(s.index)}saveViewState();renderGroups();renderSprites();selectionStatus()}
  function renderGroups(){const q=document.getElementById('groupSearch').value.trim().toLowerCase(),mode=inspectorNavigation?.showing('inspectorGroupsPanel')?'number':organizeMode.value;groupsEl.textContent='';if(mode==='category'){const categories=[...new Set(model.sprites.map(s=>s.category))];for(const category of categories){const items=model.sprites.filter(s=>s.category===category);if(q&&!category.toLowerCase().includes(q))continue;const marked=items.length&&items.every(s=>selectedIndices.has(s.index)),b=button((marked?'☑ ':'□ ')+category+'  ('+items.length+')','group '+(category===organizerBucket?'selected ':'')+(marked?'marked':''),event=>{if(event.ctrlKey||event.metaKey)return toggleItems(items);organizerBucket=category;selected=null;saveViewState({organizerBucket,organizeMode:mode});renderGroups();renderSprites()});b.title='Click opens category · Ctrl+click marks or clears the entire category';groupsEl.append(b)}if(!organizerBucket&&categories.length)organizerBucket=categories[0];selectionStatus();return}if(mode==='name'||mode==='source'||mode==='custom'||mode==='index'){const label=mode==='name'?'All sprites · A–Z':mode==='custom'?'Custom view order':mode==='index'?'All sprites by group and index':'Original archive order',marked=model.sprites.length&&model.sprites.every(s=>selectedIndices.has(s.index));organizerBucket='all';const b=button((marked?'☑ ':'□ ')+label+'  ('+model.sprites.length+')','group selected '+(marked?'marked':''),()=>toggleItems(model.sprites));b.title='Mark or clear all sprites';groupsEl.append(b);selectionStatus();return}for(const [g,items] of [...byGroup].sort((a,b)=>a[0]-b[0])){const label='Group '+g+' · '+(items[0]&&items[0].category||'Other');if(q&&!label.toLowerCase().includes(q))continue;const marked=items.length&&items.every(s=>selectedIndices.has(s.index)),b=button((marked?'☑ ':'□ ')+label+'  ('+items.length+')','group '+(g===group?'selected ':'')+(marked?'marked':''),event=>{if(event.ctrlKey||event.metaKey)return toggleItems(items);if(inspectorNavigation?.showing('inspectorGroupsPanel')){group=g;organizeMode.value='number';organizeMode.onchange();openInspectorExplorer();return}group=g;selected=null;saveViewState({organizeMode:mode});renderGroups();renderSprites()});b.title='Click opens group · Ctrl+click marks or clears the entire group';groupsEl.append(b)}selectionStatus()}
  const unresolvedFlags=['axis','classification','layer','archive'];function profileEnabled(){return document.getElementById('namingProfile').value==='jnp'}function displayedSystemName(s){return profileEnabled()?s.name:''}function reviewKey(s){return s.group+','+s.number}function reviewFor(s){const key=reviewKey(s),record=model.reviews[key]||{flags:[],note:'',customName:''};return pendingSpriteNames.has(key)?{...record,customName:pendingSpriteNames.get(key)}:record}function reviewMatches(s,filter){const r=reviewFor(s),flags=r.flags||[];if(filter==='all')return true;if(filter==='unresolved')return unresolvedFlags.some(flag=>flags.includes(flag));if(filter==='unreviewed')return !flags.length&&!r.note&&!r.customName;return flags.includes(filter)}function reviewBadges(s){const flags=reviewFor(s).flags||[];return (flags.includes('favorite')?'★':'')+(flags.includes('approved')?'✓':'')+(unresolvedFlags.some(flag=>flags.includes(flag))?'⚑':'')}
  let inspectorPalette=null,inspectorPaletteEditing=false,inspectorPaletteReady=false,paletteRemap=null,suppressRemapRender=false;
  function postPaletteReview(message){
    const fromInspector=inspectorPalette&&visibility.right1&&inspectorSection==='palettePanel';
    vscode.postMessage(fromInspector?{...message,inspectorPalette:true,bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint}:message);
  }
  function renderPaletteChoices(){const select=document.getElementById('paletteSelect'),before=select.value,mode=paletteSort.value;select.textContent='';const items=model.palettes.slice(),identityCounts=new Map();
    if(!model.transfer){
      for(const palette of items){
        const id=palette.group+','+palette.number;
        identityCounts.set(id,(identityCounts.get(id)||0)+1);
      }
    }
    if(mode==='number')items.sort((a,b)=>a.group-b.group||a.number-b.number);else if(mode==='name')items.sort((a,b)=>(a.role||'').localeCompare(b.role||'',undefined,{numeric:true,sensitivity:'base'})||a.group-b.group||a.number-b.number);else if(mode==='category')items.sort((a,b)=>a.category.localeCompare(b.category)||a.group-b.group||a.number-b.number);else items.sort((a,b)=>a.index-b.index);let last='';for(const palette of items){if(mode==='category'&&palette.category!==last){const heading=document.createElement('option');heading.disabled=true;heading.textContent='── '+palette.category+' ──';select.append(heading);last=palette.category}const option=document.createElement('option'),temporary=palette.temporaryLifecycle?' · Temporary '+palette.temporaryLifecycle.lifecycleId+' · '+palette.temporaryLifecycle.ownerCount+' owner(s)'+(palette.temporaryLifecycle.stale?' · STALE':''):'';option.value=palette.index;option.title=palette.identityDetail||'';const id=palette.group+','+palette.number,slot=identityCounts.get(id)>1?' · archive slot '+palette.index:'';option.textContent=(palette.identityLabel||id)+slot+' · '+palette.role+' · '+palette.spriteCount+' sprite(s)'+(palette.link!==null?' · linked to '+palette.link:'')+temporary;select.append(option)}if([...select.options].some(x=>x.value===before))select.value=before;if(!model.palettes.length){const option=document.createElement('option');option.textContent='No embedded palettes';select.append(option);select.disabled=true;for(const id of ['applyPalettePreview','compareAct','replacePalette','previewReversedPalette','saveReversedPalette','exportAct'])document.getElementById(id).disabled=true}document.getElementById('previewReversedPalette').onclick=()=>vscode.postMessage({type:'previewReversedPalette',paletteIndex:Number(select.value)});document.getElementById('saveReversedPalette').onclick=()=>postPaletteReview({type:'saveReversedPalette',paletteIndex:Number(select.value)});inspectorPalette?.sync()}
  // Retain the actual loaded embedded alpha baseline independently of working previews.
  let embeddedPaletteBase=null;
  function paletteAlphaEditReason(palette,indices){
    if(model.alphaVersion!=='2.1')return 'Alpha editing requires SFF 2.1; RGB only is available here.';
    if(!palette||palette.link!==null||palette.colors<1||palette.dataSize<palette.colors*4||embeddedPaletteBase?.slot!==palette.index)return 'Choose a loaded, stored SFF 2.1 palette; linked or unavailable tables cannot change alpha here.';
    if(!indices.some(index=>index!==0))return 'Index 0 alpha stays locked. Select a nonzero index to change alpha.';
    if(model.namingProfile==='jnp'){
      const ownerOf=entry=>{const seen=new Set();while(entry&&entry.link!==null&&!seen.has(entry.index)){seen.add(entry.index);entry=model.palettes[entry.link]}return entry?.link===null?entry.index:null};
      if(model.palettes.some(entry=>entry.group===1&&entry.number===0&&ownerOf(entry)===palette.index))return 'Protected full-CS master alpha cannot be edited.';
    }
    return '';
  }
  function paletteDraftHasAlphaChanges(){return model.alphaVersion==='2.1'&&inspectorPaletteEditing&&embeddedPaletteBase?.slot===Number(document.getElementById('paletteSelect').value)&&displayedPaletteColors?.some((color,index)=>color[3]!==embeddedPaletteBase.colors[index][3])}
  function syncPaletteDraftSave(){const control=document.getElementById('savePaletteEdits');if(!control||model.transfer)return;const rgba=paletteDraftHasAlphaChanges();control.textContent=rgba?'Save Reviewed RGBA Colors…':'Save RGB Color Edits…';control.title=rgba?'Review RGB and changed opacity values for the exact stored palette before saving.':'Save RGB only; existing alpha values stay unchanged.';control.setAttribute('aria-label',control.title);}
  function postSelectedPaletteRgbaReview(){
    const value=document.getElementById('paletteSelect').value,palette=value!==''?model.palettes[Number(value)]:null;
    const reason=paletteAlphaEditReason(palette,[1]);
    if(reason||!inspectorPaletteReady||document.body.inert||!globalThis.ikemenSffBindingCanChange(false)){inspectorPalette?.reportExchange(reason||'Finish pending sprite edits and wait for the palette to load.');return;}
    vscode.postMessage({type:'savePaletteRgbaEdits',paletteIndex:palette.index,paletteGroup:palette.group,paletteNumber:palette.number,colors:displayedPaletteColors.map(color=>color.slice()),inspectorPalette:true,bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint});
  }
  // Working colour edits only (never the saved archive): one bounded history per exact palette slot and working base.
  const colorHistory=(()=>{const LIMIT=100;let slot=null,base=null,baseImported=null,undo=[],redo=[],gesture=null;
    const copy=colors=>colors.map(color=>color.slice());
    const rgbEqual=(a,b)=>a[0]===b[0]&&a[1]===b[1]&&a[2]===b[2];
    const same=(a,b)=>a.length===b.length&&a.every((color,index)=>color[0]===b[index][0]&&color[1]===b[index][1]&&color[2]===b[index][2]&&color[3]===b[index][3]);
    const key=()=>document.getElementById('paletteSelect').value;
    const clear=()=>{slot=null;base=null;baseImported=null;undo=[];redo=[];gesture=null};
    // A picker drag is one gesture: it ends on the picker's change or blur, on another edit, a selection change, Undo/Redo or a clear.
    const endGesture=()=>{gesture=null};
    const usable=()=>Boolean(base&&slot===key()&&displayedPaletteColors&&inspectorPaletteReady!==false&&displayedPaletteColors.length===base.length);
    function record(index,before,after,source){
      if(rgbEqual(before,after))return;
      if(!base||slot!==key()){clear();slot=key();base=copy(displayedPaletteColors);baseImported=importedPaletteColors?copy(importedPaletteColors):null}
      redo=[];
      if(source==='picker'&&gesture&&gesture.index===index&&undo[undo.length-1]===gesture.entry)gesture.entry.after=after.slice(0,3);
      else{const entry={index,before:before.slice(0,3),after:after.slice(0,3)};undo.push(entry);if(undo.length>LIMIT)undo.shift();gesture=source==='picker'?{index,entry}:null}}
    function recordBatch(indices,colors,label,includeAlpha=false){
      const channels=includeAlpha?4:3;
      const changes=indices.map(index=>({index,before:displayedPaletteColors[index].slice(0,channels),after:colors[index].slice(0,channels)})).filter(change=>change.before.some((value,channel)=>value!==change.after[channel]));
      if(!changes.length)return false;
      if(!base||slot!==key()){clear();slot=key();base=copy(displayedPaletteColors);baseImported=importedPaletteColors?copy(importedPaletteColors):null}
      endGesture();redo=[];undo.push({changes,label});if(undo.length>LIMIT)undo.shift();return true;
    }
    // After any edit: if the colours are back at the loaded base, the working copy is clean again (an imported base stays imported).
    function afterEdit(){if(base&&slot===key()&&displayedPaletteColors&&same(displayedPaletteColors,base)){inspectorPaletteEditing=false;importedPaletteColors=baseImported?copy(baseImported):null}}
    function state(){const ok=usable(),u=undo[undo.length-1],r=redo[redo.length-1];return{canUndo:ok&&Boolean(u),canRedo:ok&&Boolean(r),undoText:u?(u.label||'index '+u.index+' back to '+colorHex(u.before)):'',redoText:r?(r.label||'index '+r.index+' to '+colorHex(r.after)):'',count:undo.length}}
    function step(direction){
      if(document.body.inert)return 'Wait for the current SFF action to finish.';
      if(!usable()){clear();return 'The palette changed, so there is nothing to undo or redo.'}
      const from=direction<0?undo:redo,entry=from[from.length-1];
      if(!entry)return direction<0?'Nothing to undo.':'Nothing to redo.';
      const changes=entry.changes||[entry];
      if(changes.some(change=>!displayedPaletteColors[change.index]||(direction<0?change.after:change.before).some((value,channel)=>value!==displayedPaletteColors[change.index][channel]))){clear();return 'The palette colors changed outside Undo, so the history was cleared.'}
      gesture=null;from.pop();(direction<0?redo:undo).push(entry);
      for(const change of changes){const target=direction<0?change.before:change.after,current=displayedPaletteColors[change.index];displayedPaletteColors[change.index]=target.length===4?target.slice():[target[0],target[1],target[2],current[3]]}
      const atBase=same(displayedPaletteColors,base);
      if(atBase){inspectorPaletteEditing=false;importedPaletteColors=baseImported?copy(baseImported):null}else{inspectorPaletteEditing=true;importedPaletteColors=copy(displayedPaletteColors)}
      pendingPaletteData=null;
      vscode.postMessage({type:'paletteDraft',colors:copy(displayedPaletteColors),label:'Retained color-edit preview'});
      renderPaletteGrid();selectPaletteColor(selectedColorIndex);requestCurrentSprite();requestLayers();requestOnion();
      document.getElementById('paletteStatus').textContent=(atBase?'Back to the palette as loaded':'Color edits')+' · preview only; SFF unchanged.';
      inspectorPalette?.sync();syncPaletteDraftSave();
      return (direction<0?'Undid':'Redid')+' '+(entry.label||'index '+entry.index+': '+colorHex(direction<0?entry.before:entry.after))+(atBase?' (back to the loaded palette).':'.')}
    return{record,recordBatch,clear:()=>{clear();inspectorPalette?.sync()},endGesture,afterEdit,state,undo:()=>step(-1),redo:()=>step(1)}})();
  function byteValue(value){return Math.max(0,Math.min(255,Math.round(Number(value)||0)))}
  function colorHex(color){return '#'+color.slice(0,3).map(value=>byteValue(value).toString(16).padStart(2,'0')).join('')}
  const paletteHtmlLabel=document.createElement('label'),paletteHtmlInput=document.createElement('input');paletteHtmlLabel.htmlFor='paletteHtmlColor';paletteHtmlLabel.textContent='HTML / Hex';paletteHtmlInput.id='paletteHtmlColor';paletteHtmlInput.type='text';paletteHtmlInput.placeholder='#RRGGBB';paletteHtmlInput.maxLength=7;paletteHtmlInput.title='Paste or type a six-digit HTML color such as #ff00ff to update this palette index RGB at once';document.querySelector('.palette-color-editor').append(paletteHtmlLabel,paletteHtmlInput);
  function selectPaletteColor(index){selectedColorIndex=Math.max(0,Math.min(displayedPaletteCount-1,Math.trunc(Number(index)||0)));document.getElementById('paletteColorIndex').value=selectedColorIndex;const color=(displayedPaletteColors&&displayedPaletteColors[selectedColorIndex])||[0,0,0,0];document.getElementById('paletteRed').value=color[0];document.getElementById('paletteGreen').value=color[1];document.getElementById('paletteBlue').value=color[2];document.getElementById('paletteColorPicker').value=colorHex(color);paletteHtmlInput.value=colorHex(color);paletteHtmlInput.setCustomValidity('');document.getElementById('paletteColorReadout').textContent=color.join(', ');const referenceTarget=document.getElementById('referenceTargetIndex');if(referenceTarget)referenceTarget.textContent=selectedColorIndex;for(const swatch of document.querySelectorAll('#paletteGrid .palette-swatch')){const on=Number(swatch.dataset.index)===selectedColorIndex;swatch.classList.toggle('selected',on);swatch.setAttribute('aria-selected',String(on));swatch.tabIndex=on?0:-1;if(on&&(!inspectorPalette||swatch.parentElement.contains(document.activeElement)))swatch.scrollIntoView({block:'nearest',inline:'nearest'})}if(!document.querySelector('#paletteGrid .palette-swatch.selected')){const first=document.querySelector('#paletteGrid .palette-swatch');if(first)first.tabIndex=0}{const gridNote=document.getElementById('paletteGridNote');if(gridNote&&typeof gridView!=='undefined'){const text=gridView.note();if(gridNote.textContent!==text)gridNote.textContent=text}}inspectorPalette?.readColor(color,selectedColorIndex)}
  // Display-only grid size (FFS "Switch color count (32-256)"): shows the first 32 colours or every colour. It never changes the colours,
  // displayedPaletteCount, the selection, the preview, the history, a sprite, the archive or any saved preference.
  const gridView=(()=>{let full=true;
    const total=()=>displayedPaletteColors&&inspectorPaletteReady!==false?displayedPaletteCount:0;
    const limited=()=>total()>32&&!full;
    const visible=()=>limited()?32:total();
    function state(){const count=total(),shown=visible(),available=count>32;
      return{available,limited:limited(),total:count,visible:shown,hidden:count>shown&&selectedColorIndex>=shown,
        reason:count?(available?'':'This palette has only '+count+' colors, so every color is already shown.'):'No indexed palette is shown, so there is no color grid to switch.'}}
    function note(){const s=state();if(!s.total)return s.reason;if(!s.available)return s.reason;
      return s.limited?'Showing the first 32 of '+s.total+' colors. Display only: nothing is removed from the palette, preview or save.'+(s.hidden?' Selected index '+selectedColorIndex+' is not in this view.':''):''}
    function toggle(){const s=state();if(!s.available)return s.reason;full=!full;renderPaletteGrid();inspectorPalette?.sync();return note()||'Showing all '+s.total+' colors.'}
    function reveal(index){const value=Number(index);if(limited()&&Number.isInteger(value)&&value>=32&&value<total()){full=true;renderPaletteGrid();inspectorPalette?.sync()}}
    return{state,note,toggle,reveal,visible}})();
  function renderPaletteGrid(){const grid=document.getElementById('paletteGrid');grid.textContent='';document.getElementById('paletteColorIndex').max=displayedPaletteCount-1;const shown=gridView.visible(),rows=Math.max(1,Math.ceil(shown/16));grid.style.gridTemplateRows='repeat('+rows+',minmax(0,1fr))';grid.style.aspectRatio='16 / '+rows;grid.setAttribute('aria-label','Palette indexes 0 to '+(shown-1)+(shown<displayedPaletteCount?' of '+displayedPaletteCount+' (display limited to the first 32)':'')+'. Arrow keys move; Enter selects; F2 edits.');for(let index=0;index<shown;index++){const color=displayedPaletteColors[index]||[0,0,0,0],swatch=document.createElement('div');swatch.dataset.index=index;swatch.tabIndex=0;swatch.className='palette-swatch'+(color[3]===0?' transparent':'')+(index===selectedColorIndex?' selected':'');swatch.style.backgroundColor='rgba('+color[0]+','+color[1]+','+color[2]+','+(color[3]/255)+')';swatch.title='Index '+index+' · RGBA '+color.join(', ')+' · double-click to edit HTML/Hex';swatch.onclick=()=>selectPaletteColor(index);swatch.ondblclick=()=>{selectPaletteColor(index);inspectorPalette?.openEditor();paletteHtmlInput.focus();paletteHtmlInput.select()};swatch.setAttribute('role','option');swatch.onkeydown=e=>{const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-16,ArrowDown:16,Home:-256,End:256}[e.key];if(step!==undefined){e.preventDefault();const next=Math.max(0,Math.min(shown-1,index+step));selectPaletteColor(next);grid.querySelector('[data-index="'+next+'"]')?.focus();return}if(e.key==='Enter'||e.key===' '){e.preventDefault();selectPaletteColor(index)}if(e.key==='F2'){e.preventDefault();selectPaletteColor(index);inspectorPalette?.openEditor();paletteHtmlInput.focus();paletteHtmlInput.select()}};grid.append(swatch)}selectPaletteColor(selectedColorIndex);const gridNote=document.getElementById('paletteGridNote');if(gridNote)gridNote.textContent=gridView.note()}
  function showPalette(colors,label,count=256){colorHistory.clear();inspectorPaletteReady=true;displayedPaletteCount=Math.max(1,Math.min(256,Number(count)||256));displayedPaletteColors=colors.map(color=>color.slice());renderPaletteGrid();inspectorPalette?.sync();if(document.getElementById('proofBackground').value==='index0')applyProofBackground(false);document.getElementById('paletteStatus').textContent=label+' · preview only; SFF unchanged.'}
  function previewPaletteColor(rgb,source){if(!displayedPaletteColors||inspectorPalette&&!inspectorPaletteReady)return;const current=displayedPaletteColors[selectedColorIndex],wanted=[byteValue(rgb[0]),byteValue(rgb[1]),byteValue(rgb[2]),current[3]];if(wanted[0]===current[0]&&wanted[1]===current[1]&&wanted[2]===current[2]){if(source!=='picker')selectPaletteColor(selectedColorIndex);return}colorHistory.record(selectedColorIndex,current,wanted,source);inspectorPaletteEditing=true;displayedPaletteColors[selectedColorIndex]=[byteValue(rgb[0]),byteValue(rgb[1]),byteValue(rgb[2]),current[3]];importedPaletteColors=displayedPaletteColors.map(color=>color.slice());pendingPaletteData=null;vscode.postMessage({type:'paletteDraft',colors:importedPaletteColors,label:'Retained color-edit preview'});colorHistory.afterEdit();renderPaletteGrid();requestCurrentSprite();requestLayers();requestOnion();document.getElementById('paletteStatus').textContent='Color edits are preview-only until Save Color Edits is confirmed.';inspectorPalette?.sync()}
  function previewPaletteRgbBatch(colors,indices,operation,includeAlpha=false){
    const exchange=operation==='exchange',scope=indices.length<=12?'indexes '+indices.join(', '):indices.length+' selected indexes';
    if(includeAlpha){const palette=model.palettes[Number(document.getElementById('paletteSelect').value)],reason=paletteAlphaEditReason(palette,indices);if(reason)throw Error(reason);if(colors[0][3]!==displayedPaletteColors[0][3])throw Error('Index 0 alpha stays locked.');}
    const alphaChanged=includeAlpha&&indices.some(index=>index!==0&&colors[index][3]!==displayedPaletteColors[index][3]);
    const kind=alphaChanged?'RGBA':'RGB',label=(exchange?'exchange':'set')+' '+kind+' at '+scope;
    if(!colorHistory.recordBatch(indices,colors,label,alphaChanged))return exchange?'The two selected RGB colors are already identical.':'Selected colors already match the chosen values.';
    for(const index of indices){const original=displayedPaletteColors[index];displayedPaletteColors[index]=[...colors[index].slice(0,3),alphaChanged&&index!==0?colors[index][3]:original[3]]}
    inspectorPaletteEditing=true;importedPaletteColors=displayedPaletteColors.map(color=>color.slice());pendingPaletteData=null;
    vscode.postMessage({type:'paletteDraft',colors:importedPaletteColors,label:exchange?'Exchanged selected RGB values':'Set selected '+kind+' values'});
    colorHistory.afterEdit();renderPaletteGrid();selectPaletteColor(selectedColorIndex);requestCurrentSprite();requestLayers();requestOnion();
    const message=(exchange?'Exchanged':'Set')+' '+kind+' at '+scope+(alphaChanged?'; opacity changed; index 0 alpha and pixel indexes unchanged.':'; alpha and pixel indexes unchanged.');
    document.getElementById('paletteStatus').textContent=message+' · preview only; SFF unchanged.';
    inspectorPalette?.sync();syncPaletteDraftSave();return message;
  }
  document.getElementById('paletteColorIndex').onchange=e=>{gridView.reveal(e.target.value);selectPaletteColor(e.target.value)};document.getElementById('paletteColorIndex').oninput=e=>{const value=e.target.value;if(value!==''&&Number.isInteger(Number(value))&&Number(value)>=0&&Number(value)<=255){gridView.reveal(value);selectPaletteColor(value)}};
  for(const id of ['paletteRed','paletteGreen','paletteBlue'])document.getElementById(id).onchange=()=>previewPaletteColor(['paletteRed','paletteGreen','paletteBlue'].map(name=>document.getElementById(name).value));
  document.getElementById('paletteColorPicker').addEventListener('change',()=>colorHistory.endGesture());document.getElementById('paletteColorPicker').addEventListener('blur',()=>colorHistory.endGesture());document.getElementById('paletteColorPicker').oninput=e=>{const hex=e.target.value;previewPaletteColor([parseInt(hex.slice(1,3),16),parseInt(hex.slice(3,5),16),parseInt(hex.slice(5,7),16)],'picker')};
  function applyHtmlColor(){const match=/^#?([0-9a-f]{6})$/i.exec(paletteHtmlInput.value.trim());if(!match){paletteHtmlInput.setCustomValidity('Enter six hexadecimal digits, such as #ff00ff.');paletteHtmlInput.reportValidity();return}paletteHtmlInput.setCustomValidity('');const hex=match[1];previewPaletteColor([parseInt(hex.slice(0,2),16),parseInt(hex.slice(2,4),16),parseInt(hex.slice(4,6),16)])}paletteHtmlInput.onchange=applyHtmlColor;paletteHtmlInput.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();applyHtmlColor()}};
  document.getElementById('resetPaletteEdits').onclick=()=>{if(!model.transfer)vscode.postMessage({type:'paletteDraftReset',bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint});colorHistory.clear();inspectorPaletteEditing=false;inspectorPalette?.clearNotice();importedPaletteColors=null;previewPaletteIndex=Number(document.getElementById('paletteSelect').value);requestPaletteData(previewPaletteIndex);requestCurrentSprite();requestLayers();requestOnion();saveViewState()};
  document.getElementById('savePaletteEdits').onclick=()=>{if(!model.transfer&&paletteDraftHasAlphaChanges()){postSelectedPaletteRgbaReview();return}if(displayedPaletteColors)postPaletteReview({type:'savePaletteEdits',paletteIndex:Number(document.getElementById('paletteSelect').value),colors:displayedPaletteColors})};
  const assignPaletteButton=document.createElement('button');assignPaletteButton.id='assignPalette';assignPaletteButton.className='tool';assignPaletteButton.textContent='Assign to Matching Sprites…';assignPaletteButton.title='Header-only: assign the selected embedded palette within a chosen scope, but only to sprites already using the same index layout';assignPaletteButton.onclick=()=>vscode.postMessage({type:'assignPalette',paletteIndex:Number(document.getElementById('paletteSelect').value),sourcePaletteIndex:selected&&selected.paletteIndex,selectedIndex:selected&&selected.index,selectedIndices:[...selectedIndices],group:selected&&selected.group});document.getElementById('savePaletteEdits').parentElement.append(assignPaletteButton);
  const adaptPaletteButton=document.createElement('button');adaptPaletteButton.id='adaptPalette';adaptPaletteButton.className='tool';adaptPaletteButton.textContent='Adapt Other Indexed Sprites…';adaptPaletteButton.title='Pixel/index rewrite: review nearest-color mappings in Advanced SFF Creator and build a candidate without changing the active SFF';adaptPaletteButton.onclick=()=>vscode.postMessage({type:'adaptPalette',paletteIndex:Number(document.getElementById('paletteSelect').value),selectedIndex:selected&&selected.index,selectedIndices:[...selectedIndices],group:selected&&selected.group});assignPaletteButton.insertAdjacentElement('afterend',adaptPaletteButton);
  const paletteLibrary=document.createElement('div');paletteLibrary.innerHTML='<hr><b>Project Palette Library</b><details id="paletteFolderHelp"><summary><b>How palette folders work</b></summary><div class="muted"><p><b>Source folders are complete working sets.</b> Keep one folder for Base and one for each form, such as SSB and SSBE. Use the same palette number in every applicable folder so <code>001</code> remains the same community color across forms.</p><p><b>Yes, put a duplicate indexed PNG in a form folder when that form does not change the color.</b> This keeps the source set complete and compatible with image-based Fighter Factory importing. During the SFF build, an identical form palette is preserved at its required RemapPal coordinate as a linked palette instead of wasting duplicate color data.</p><p>A changed form image owns its own colors. A missing form image means unavailable or unresolved—it must not be silently treated as the base palette. Layers and the shared projectile/FX template use the same numbered-set rule only when those domains exist.</p><p>Child palette variants may expand inside their relevant source set without a fixed limit. The extension records their parent explicitly; it does not guess a variant relationship from a filename.</p></div></details><p id="paletteLibraryPath" class="muted">No folder selected.</p><select id="paletteLibrarySelect" style="width:100%;margin:7px 0"><option>No ACT or indexed PNG palettes found</option></select><div class="palette-toolbar"><button id="choosePaletteLibrary" class="tool" title="Choose and remember a project folder containing ACT or indexed PNG palettes">Choose Folder…</button><button id="choosePaletteFiles" class="tool" title="Choose one or more ACT or indexed PNG files without changing the project palette-library folder">Choose Palette Files…</button><button id="previewLibraryPalette" class="tool" title="Preview the selected library palette without changing the SFF">Preview Palette</button><button id="compareLibraryPalette" class="tool" title="Compare the selected library palette with the selected embedded SFF palette">Compare with Embedded</button><button id="stageLibraryPalette" class="tool" title="Stage this library palette under a new explicit SFF palette ID for the next SprMaker2 rebuild">Stage as New Palette…</button><button id="stagePaletteVariant" class="tool" title="Stage the selected library palette as an expandable child variant of the selected embedded palette">Stage as Child Variant…</button><button id="stagePaletteAlias" class="tool" title="Create a required palette coordinate that links to the selected embedded palette without owning duplicate colors">Stage Linked Alias…</button><button id="fillTransformAliases" class="tool" title="Fill missing transformation slots in this palette bank with linked aliases to the selected base palette">Fill Transform Slots</button><button id="reviewStagedPalettes" class="tool" title="Review or remove palettes staged for the next SprMaker2 rebuild">Review Staged…</button></div><div id="stagedPaletteStatus" class="status-list muted">No palettes staged for the next build.</div><p class="muted">Folders may contain any number of child variants. Linked aliases keep required RemapPal destinations such as 2,1 valid. The next palette-preserving SprMaker2 rebuild writes every declared coordinate and links identical color data.</p>';document.getElementById('palettePanel').append(paletteLibrary);document.getElementById('choosePaletteLibrary').onclick=()=>vscode.postMessage({type:'choosePaletteLibrary'});document.getElementById('choosePaletteFiles').onclick=()=>vscode.postMessage({type:'choosePaletteFiles'});document.getElementById('previewLibraryPalette').onclick=()=>vscode.postMessage({type:'previewLibraryPalette',file:document.getElementById('paletteLibrarySelect').value});document.getElementById('compareLibraryPalette').onclick=()=>vscode.postMessage({type:'compareLibraryPalette',file:document.getElementById('paletteLibrarySelect').value,paletteIndex:Number(document.getElementById('paletteSelect').value)});document.getElementById('stageLibraryPalette').onclick=()=>vscode.postMessage({type:'stageLibraryPalette',file:document.getElementById('paletteLibrarySelect').value});document.getElementById('stagePaletteVariant').onclick=()=>vscode.postMessage({type:'stagePaletteVariant',file:document.getElementById('paletteLibrarySelect').value,paletteIndex:Number(document.getElementById('paletteSelect').value)});document.getElementById('stagePaletteAlias').onclick=()=>vscode.postMessage({type:'stagePaletteAlias',paletteIndex:Number(document.getElementById('paletteSelect').value)});document.getElementById('fillTransformAliases').onclick=()=>vscode.postMessage({type:'fillTransformAliases',paletteIndex:Number(document.getElementById('paletteSelect').value)});document.getElementById('reviewStagedPalettes').onclick=()=>vscode.postMessage({type:'reviewStagedPalettes'});vscode.postMessage({type:'paletteLibrary'});
  const removePaletteSourcesButton=document.createElement('button');removePaletteSourcesButton.id='removePaletteSources';removePaletteSourcesButton.className='tool';removePaletteSourcesButton.textContent='Remove Selected from List';removePaletteSourcesButton.title='Remove selected palette sources from this working list without deleting files';document.getElementById('choosePaletteFiles').after(removePaletteSourcesButton);removePaletteSourcesButton.onclick=()=>vscode.postMessage({type:'removePaletteSources',files:[...document.getElementById('paletteLibrarySelect').selectedOptions].map(option=>option.value).filter(Boolean)});document.getElementById('paletteLibrarySelect').addEventListener('keydown',event=>{if(event.key!=='Delete')return;event.preventDefault();removePaletteSourcesButton.click()});
  const insertPaletteButton=document.createElement('button');insertPaletteButton.id='insertPaletteShift';insertPaletteButton.className='tool';insertPaletteButton.textContent='Insert + Shift Later…';insertPaletteButton.title='Insert the selected library palette at an occupied or empty coordinate and shift later numbers in that group after an impact preview';document.getElementById('stagePaletteVariant').before(insertPaletteButton);insertPaletteButton.onclick=()=>vscode.postMessage({type:'insertPaletteShift',file:document.getElementById('paletteLibrarySelect').value,paletteIndex:Number(document.getElementById('paletteSelect').value)});window.addEventListener('message',event=>{if(event.data.type==='paletteLibraryList'){insertPaletteButton.disabled=!(event.data.items||[]).length;removePaletteSourcesButton.disabled=!(event.data.items||[]).length;setTimeout(()=>{if((event.data.shifts||[]).length)document.getElementById('stagedPaletteStatus').textContent+=' | Pending shifts: '+event.data.shifts.map(shift=>shift.group+','+shift.start+' and later → +'+shift.amount).join(' · ')},0)}});
  const userLibrary=document.createElement('div');userLibrary.innerHTML='<hr><b>User-Created Palettes</b><details><summary><b>How user saves work</b></summary><div class="muted"><p>User-created colors are mutable player data, not project source palettes. Named saves live under <code>save/palettes/&lt;character&gt;/&lt;palette&gt;/</code>, so game updates do not overwrite them.</p><p>Each save contains <code>palette.act</code> plus <code>palette.json</code> recording its character, parent palette, fingerprint, and runtime bridge. Advanced characters can later add form, layer, and projectile/FX components to the same manifest.</p><p>IKEMEN still needs a palette path declared in the character DEF. Deploy copies the selected named save into that explicitly configured runtime slot. The extension never silently reserves <code>pal7</code> or another number.</p></div></details><p id="userPaletteContext" class="muted">Looking for the character DEF and runtime palette slot…</p><select id="userPaletteSelect" style="width:100%;margin:7px 0"><option>No user palettes saved</option></select><div class="palette-toolbar"><button id="saveUserPalette" class="tool" title="Save the currently displayed colors as a named, user-owned palette without changing project source palettes">Save Current As…</button><button id="previewUserPalette" class="tool" title="Preview the selected user palette without changing the SFF or runtime slot">Preview</button><button id="deployUserPalette" class="tool" title="Copy the selected named save into the character DEF runtime palette slot">Deploy to Game</button><button id="importRuntimePalette" class="tool" title="Preserve the current custom/user ACT runtime slot as a named user palette">Import Runtime Slot</button><button id="configureUserSlot" class="tool" title="Explicitly choose an unused DEF palette number and runtime ACT path; no number is reserved automatically">Configure Runtime Slot…</button><button id="openUserPaletteFolder" class="tool" title="Open this character user-palette save folder">Open Save Folder</button></div><div id="userPaletteStatus" class="status-list muted">No user palette operation has run.</div>';document.getElementById('palettePanel').append(userLibrary);document.getElementById('saveUserPalette').onclick=()=>vscode.postMessage({type:'saveUserPalette',paletteIndex:Number(document.getElementById('paletteSelect').value),colors:importedPaletteColors||displayedPaletteColors});document.getElementById('previewUserPalette').onclick=()=>vscode.postMessage({type:'previewUserPalette',id:document.getElementById('userPaletteSelect').value});document.getElementById('deployUserPalette').onclick=()=>vscode.postMessage({type:'deployUserPalette',id:document.getElementById('userPaletteSelect').value});document.getElementById('importRuntimePalette').onclick=()=>vscode.postMessage({type:'importRuntimePalette'});document.getElementById('configureUserSlot').onclick=()=>vscode.postMessage({type:'configureUserSlot',paletteIndex:Number(document.getElementById('paletteSelect').value),colors:importedPaletteColors||displayedPaletteColors});document.getElementById('openUserPaletteFolder').onclick=()=>vscode.postMessage({type:'openUserPaletteFolder'});vscode.postMessage({type:'userPaletteLibrary'});
  window.addEventListener('message',e=>{const m=e.data;if(m.type!=='userPaletteList')return;const select=document.getElementById('userPaletteSelect');select.textContent='';for(const item of m.items||[]){const option=document.createElement('option');option.value=item.id;option.textContent=item.name+(item.parent?' · child of '+item.parent:'');select.append(option)}if(!(m.items||[]).length){const option=document.createElement('option');option.value='';option.textContent='No user palettes saved';select.append(option)}const available=(m.items||[]).length>0;document.getElementById('previewUserPalette').disabled=!available;document.getElementById('deployUserPalette').disabled=!available;document.getElementById('userPaletteContext').textContent=(m.context.displayName||m.context.characterId)+' · '+(m.context.defPath?'DEF found':'DEF not found')+' · '+((m.context.runtimeSlots||[]).length?(m.context.runtimeSlots||[]).map(s=>'pal'+s.number+' → '+s.raw).join(' | '):'runtime slot not configured');document.getElementById('userPaletteStatus').textContent=m.root+' · '+(m.items||[]).length+' named save(s).'});
  document.getElementById('paletteFolderHelp').innerHTML='<summary><b>How palette folders work</b></summary><div class="muted"><p><b>Recommended palette-source layout:</b> Base contains every authored color. Each form folder, such as SSB or SSBE, contains only the numbered palettes whose colors actually change in that form. Keep the same palette number across forms so <code>001</code> remains the same community color.</p><p>An unchanged form does <b>not</b> need a duplicate PNG. Give its required SFF coordinate a reviewed linked alias, such as <code>2,1 → 1,1</code>. A changed form image owns independent colors. This keeps the source folders smaller while every gameplay RemapPal destination remains addressable without duplicate SFF color data.</p><p>A missing form image alone is unresolved—the extension will not guess whether it means unchanged or forgotten. Use <b>Fill Transform Slots</b> or stage an individual alias after confirming the color is unchanged. Missing-palette debug messages are not accepted as a completed IKEMEN setup.</p><p>Older HDBZ folders show the former image-import workflow and may omit matching form numbers because that project later tolerated debug messages. They explain the lineage, but they are not the new warning-free standard.</p><p>Layers and the shared projectile/FX template follow the same rule when those domains exist. Child variants may expand without a fixed limit, and their parent relationship is recorded explicitly rather than guessed from filenames.</p></div>';
  const previewPrefs=document.createElement('div');previewPrefs.innerHTML='<hr><b>Non-destructive Preview Palette</b><p id="previewPaletteStatus" class="muted"></p><div class="palette-toolbar"><button id="saveScreenPalette" class="tool" title="Use the selected palette by default throughout this SFF screen">Set for SFF Screen</button><button id="saveGroupPalette" class="tool" title="Use the selected palette whenever the current sprite group is displayed in SFF and AIR previews">Set for Current Group</button><button id="clearGroupPalette" class="tool" title="Remove the current group override; use a saved screen override or each sprite’s assigned palette">Clear Group Override</button><button id="clearScreenPalette" class="tool" title="Remove the saved SFF screen override and return to each sprite’s assigned palette (group overrides remain)">Clear SFF Screen Override</button></div><p class="muted">Each indexed sprite uses its assigned palette unless you preview another palette. Saved screen and group overrides are intentional previews; they never rewrite sprite palette assignments. Truecolor sprites keep their original colors.</p>';document.getElementById('palettePanel').append(previewPrefs);function previewStatus(){const assigned=model.palettePreview.assignedDefault,p=model.palettePreview.screenPaletteExplicit&&model.palettes[model.palettePreview.screenPaletteIndex],g=selected&&model.palettePreview.explicitGroupPaletteIndices?.[String(selected.group)],gp=model.palettes[g];document.getElementById('previewPaletteStatus').textContent='DEF default: '+assigned.group+','+assigned.number+' · SFF screen: '+(p?p.group+','+p.number:'sprite assignments')+(selected?' · Group '+selected.group+': '+(gp?gp.group+','+gp.number:(p?'inherits screen override':'sprite assignment')):'')}document.getElementById('clearScreenPalette').onclick=()=>vscode.postMessage({type:'clearScreenPreviewPalette'});document.getElementById('saveScreenPalette').onclick=()=>vscode.postMessage({type:'setPreviewPalette',scope:'screen',paletteIndex:Number(document.getElementById('paletteSelect').value)});document.getElementById('saveGroupPalette').onclick=()=>{if(selected)vscode.postMessage({type:'setPreviewPalette',scope:'group',group:selected.group,paletteIndex:Number(document.getElementById('paletteSelect').value)})};document.getElementById('clearGroupPalette').onclick=()=>{if(selected)vscode.postMessage({type:'clearGroupPreviewPalette',group:selected.group})};
  function showMasterStatus(status){const target=document.getElementById('masterStatus');if(!status.exists){target.textContent='No protected master is set. Choose an embedded palette above, then select “Protect Selected as Master…”.';return}const c=status.comparison;if(!c){target.textContent='Protected master found: '+status.file;return}if(c.exact)target.textContent='MASTER MATCH · palette and '+status.indexedCount+' protected indexed sprites match.';else target.textContent='MASTER DIFFERENCE · '+(c.paletteMissing?'palette missing; ':'')+(c.paletteChanged?'palette colors changed; ':'')+c.changedIndexData.length+' index-data change(s); '+c.changedPaletteAssignments.length+' palette-assignment change(s); '+c.missingSprites.length+' missing protected sprite(s); '+c.addedSprites.length+' new indexed sprite(s).'}
  function showPaletteAudit(audit){const target=document.getElementById('paletteAudit');target.textContent='';const heading=document.createElement('div');heading.textContent=(audit.exact?'PASS':'REVIEW')+' · '+audit.paletteCount+' palette(s) · '+audit.indexedSpriteCount+' indexed sprite(s)';target.append(heading);if(!audit.issues.length){const row=document.createElement('div');row.textContent='No palette setup problems found.';target.append(row);return}for(const issue of audit.issues){const row=document.createElement('div');row.textContent=issue.severity.toUpperCase()+' · '+issue.message;target.append(row)}}
  const paletteReplyMatches=(${require('./sff_preview_palette').paletteReplyMatches.toString()}),paletteRequestNonce=globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);let paletteDataRequestSequence=0,pendingPaletteData=null;function requestPaletteData(index,purpose='inspect'){if(index===null||index===undefined||index===''||!Number.isInteger(Number(index)))return;pendingPaletteData={id:paletteRequestNonce+'-'+(++paletteDataRequestSequence),paletteIndex:Number(index),spriteIndex:selected?.index??null};vscode.postMessage({type:'palette',paletteIndex:Number(index),paletteRequestId:pendingPaletteData.id,palettePurpose:purpose});inspectorPaletteReady=false;inspectorPalette?.sync()}
  const resolvePreviewPalette=(${require('./sff_preview_palette').effectivePreviewPalette.toString()});function effectivePalette(sprite){return resolvePreviewPalette(sprite,previewPaletteIndex,model.palettePreview,followSpritePalette)}function changeFollowSpritePalette(enabled){if(inspectorPalette&&!inspectorPalette.maySwitch()){inspectorPalette.sync();return}const current=effectivePalette(selected);followSpritePalette=enabled===true;previewPaletteIndex=followSpritePalette?null:(Number.isInteger(current)?current:null);if(followSpritePalette)importedPaletteColors=null;pendingPaletteData=null;if(!importedPaletteColors){displayedPaletteColors=null;document.getElementById('paletteGrid')?.replaceChildren();}thumbnailCache.clear();animationImageCache.clear();renderSprites();renderAnimationStrip();const palette=effectivePalette(selected);if(!importedPaletteColors&&Number.isInteger(palette)){document.getElementById('paletteSelect').value=palette;requestPaletteData(palette,'sprite')}requestCurrentSprite();requestLayers();requestOnion();saveViewState();inspectorPalette?.sync()}const spriteImageAuthority=(${require('./sff_sprite_request_authority').createSffSpriteRequestAuthority.toString()})();let currentSpriteRequest=0;function requestSpriteImage(sprite,extra={},paletteSource=sprite,usePreview=true){if(!sprite)return;const message=usePreview&&importedPaletteColors&&[5,8].includes(Number(paletteSource?.colorDepth))&&[5,8].includes(Number(sprite.colorDepth))?{type:'spritePaletteColors',index:sprite.index,group:sprite.group,number:sprite.number,colors:importedPaletteColors}:{type:'sprite',index:sprite.index,group:sprite.group,number:sprite.number,paletteIndex:usePreview?effectivePalette(paletteSource):null};vscode.postMessage(spriteImageAuthority.issue(Object.assign(message,extra,{imageBindingGeneration:model.bindingGeneration})))}
  function thumbnailKey(index,paletteIndex){return String(index)+':'+String(Number.isInteger(paletteIndex)?paletteIndex:'native')}function retainThumbnail(cache,key,value){if(cache.has(key))cache.delete(key);cache.set(key,value);while(cache.size>THUMBNAIL_CACHE_LIMIT)cache.delete(cache.keys().next().value)}function thumbnailChannel(animation){return animation?{type:'animationImages',cache:animationImageCache,queued:animationThumbnailQueued,inFlight:animationThumbnailInFlight,requests:animationThumbnailRequests,generation:animationThumbnailGeneration}:{type:'thumbnails',cache:thumbnailCache,queued:thumbnailQueued,inFlight:thumbnailInFlight,requests:thumbnailRequests,generation:thumbnailGeneration}}function beginThumbnailRender(animation){if(animation){animationThumbnailGeneration++;animationThumbnailObserver?.disconnect();animationThumbnailObserver=null;animationThumbnailQueued.clear();animationThumbnailInFlight.clear();animationThumbnailRequests.clear()}else{thumbnailGeneration++;thumbnailObserver?.disconnect();thumbnailObserver=null;thumbnailQueued.clear();thumbnailInFlight.clear();thumbnailRequests.clear()}}function showThumbnailResult(animation,key,value){const selector=animation?'[data-animation-thumbnail-key]':'[data-thumbnail-key]';for(const img of document.querySelectorAll(selector)){const actual=animation?img.dataset.animationThumbnailKey:img.dataset.thumbnailKey;if(actual!==key)continue;if(value){img.src=value;img.removeAttribute('data-thumbnail-error')}else{img.removeAttribute('src');img.dataset.thumbnailError='true';img.alt='Thumbnail unavailable';img.title='This sprite thumbnail could not be decoded.'}}}function flushThumbnailQueue(animation){const channel=thumbnailChannel(animation),items=[];for(const [key,item] of channel.queued){channel.queued.delete(key);if(channel.cache.has(key)||channel.inFlight.has(key))continue;items.push(item);if(items.length>=THUMBNAIL_BATCH_LIMIT)break}if(!items.length)return;const requestId=channel.type+'-'+(++thumbnailRequestSequence),keys=items.map(item=>thumbnailKey(item.index,item.paletteIndex));channel.requests.set(requestId,{generation:channel.generation,keys});for(const key of keys)channel.inFlight.set(key,requestId);vscode.postMessage({type:channel.type,requestId,generation:channel.generation,items});if(channel.queued.size)queueMicrotask(()=>flushThumbnailQueue(animation))}function queueThumbnail(animation,item){const channel=thumbnailChannel(animation),key=thumbnailKey(item.index,item.paletteIndex);if(channel.cache.has(key)){showThumbnailResult(animation,key,channel.cache.get(key));return}if(channel.inFlight.has(key))return;channel.queued.set(key,item);queueMicrotask(()=>flushThumbnailQueue(animation))}function observeThumbnail(animation,img,item){const key=thumbnailKey(item.index,item.paletteIndex),channel=thumbnailChannel(animation);if(animation)img.dataset.animationThumbnailKey=key;else img.dataset.thumbnailKey=key;if(channel.cache.has(key)){showThumbnailResult(animation,key,channel.cache.get(key));return}const callback=entries=>{for(const entry of entries)if(entry.isIntersecting){(animation?animationThumbnailObserver:thumbnailObserver)?.unobserve(entry.target);queueThumbnail(animation,{index:Number(entry.target.dataset.thumbnailIndex),paletteIndex:/^\\d+$/.test(entry.target.dataset.thumbnailPalette)?Number(entry.target.dataset.thumbnailPalette):null})}};let observer=animation?animationThumbnailObserver:thumbnailObserver;if(!observer&&typeof IntersectionObserver==='function'){observer=new IntersectionObserver(callback,{root:animation?document.getElementById('animationStrip'):spritesEl,rootMargin:'160px'});if(animation)animationThumbnailObserver=observer;else thumbnailObserver=observer}img.dataset.thumbnailIndex=String(item.index);img.dataset.thumbnailPalette=String(item.paletteIndex);if(observer)observer.observe(img);else queueThumbnail(animation,item)}function receiveThumbnailResponse(animation,message){const channel=thumbnailChannel(animation),request=channel.requests.get(message.requestId);if(!request||request.generation!==message.generation||request.generation!==channel.generation)return;channel.requests.delete(message.requestId);const returned=new Map((message.items||[]).map(item=>[thumbnailKey(item.index,item.paletteIndex),item]));for(const key of request.keys){if(channel.inFlight.get(key)===message.requestId)channel.inFlight.delete(key);const item=returned.get(key),value=item&&!item.error?item.dataUri:null;retainThumbnail(channel.cache,key,value);showThumbnailResult(animation,key,value)}}
  function currentBasePreviewImage(){return (!studioExport&&!suppressRemapRender&&paletteRemap?.image())||image}
  function requestCurrentSprite(){spriteImageAuthority.invalidate('onion');requestSpriteImage(selected,{baseRequestId:++currentSpriteRequest});paletteRemap?.refresh()}
  function visibleSpriteList(){if(showOnlyMarkedSprites)return model.sprites.filter(sprite=>selectedIndices.has(sprite.index));const q=document.getElementById('spriteSearch').value.trim().toLowerCase(),filter=document.getElementById('reviewFilter').value;return spriteList().filter(s=>{const identity=s.group+','+s.number,custom=reviewFor(s).customName||'',system=displayedSystemName(s),profileSearch=profileEnabled()?(s.name+' '+s.family+' '+s.aliases.join(' ')+' '+s.category):'';return(!q||(identity+' '+profileSearch+' '+custom).toLowerCase().includes(q))&&reviewMatches(s,filter)})}
  function viewOrderDragAllowed(){return organizeMode.value==='custom'&&!document.getElementById('groupSearch').value&&!document.getElementById('spriteSearch').value&&document.getElementById('reviewFilter').value==='all'}function clearViewDropMarkers(){for(const item of spritesEl.querySelectorAll('.drop-before,.drop-after'))item.classList.remove('drop-before','drop-after')}function installViewOrderHandle(card,s){const handle=document.createElement('span');handle.className='view-order-handle'+(viewOrderDragAllowed()?'':' disabled');handle.textContent='↕';handle.tabIndex=0;handle.setAttribute('role','button');handle.setAttribute('aria-label','Move '+s.group+','+s.number+' in the draft view order');handle.title=viewOrderDragAllowed()?'Drag at least 8 pixels, or use Up/Down while focused. This changes only the draft view order.':'Clear filters and use Saved view organization to arrange sprites.';let pointer=null,startX=0,startY=0,armed=false;const cancel=()=>{pointer=null;armed=false;handle.classList.remove('dragging');clearViewDropMarkers()};handle.onpointerdown=event=>{event.stopPropagation();if(!viewOrderDragAllowed())return;pointer=event.pointerId;startX=event.clientX;startY=event.clientY;armed=false;handle.setPointerCapture?.(event.pointerId)};handle.onpointermove=event=>{if(event.pointerId!==pointer)return;if(!armed&&Math.hypot(event.clientX-startX,event.clientY-startY)>=8){armed=true;handle.classList.add('dragging')}if(!armed)return;const bounds=spritesEl.getBoundingClientRect();if(event.clientY<bounds.top+32)spritesEl.scrollBy({top:-24});else if(event.clientY>bounds.bottom-32)spritesEl.scrollBy({top:24});const target=document.elementFromPoint(event.clientX,event.clientY)?.closest?.('.sprite[data-row-id]');clearViewDropMarkers();if(target&&!markedViewRows(s.rowId).includes(target.dataset.rowId)){const before=event.clientY<target.getBoundingClientRect().top+target.getBoundingClientRect().height/2;target.classList.add(before?'drop-before':'drop-after')}};handle.onpointerup=event=>{event.stopPropagation();if(event.pointerId!==pointer)return;const wasArmed=armed,target=document.elementFromPoint(event.clientX,event.clientY)?.closest?.('.sprite[data-row-id]'),position=target&&event.clientY<target.getBoundingClientRect().top+target.getBoundingClientRect().height/2?'before':'after';cancel();if(!wasArmed||!target||!moveViewBlock(s.rowId,target.dataset.rowId,position))return;viewOrderDirty=true;viewOrganizationStatus();renderSprites()};handle.onpointercancel=cancel;handle.onkeydown=event=>{if(event.key==='Escape'){cancel();return}if(event.key==='ArrowUp'||event.key==='ArrowDown'){event.preventDefault();event.stopPropagation();customMove(s.rowId,event.key==='ArrowUp'?-1:1)}};card.prepend(handle)}var spriteThumbnailStrip;
  function inspectorSpriteSelectionAllowed(target){
    if(!inspectorNavigation?.showing('spriteExplorerPanel'))return true;
    const notice=document.getElementById('sffInspectorSelectionNotice');
    if((!target||target.index!==selected?.index)&&(document.body.inert||!globalThis.ikemenSffBindingCanChange(false)||globalThis.ikemenCanLeaveAsset?.()===false)){
      notice.textContent='Save or revert pending edits before choosing another sprite.';
      return false;
    }
    notice.textContent='';
    return true;
  }
  function markSpriteRow(sprite,event,list){
    if(event.shiftKey&&spriteAnchor!==null){
      const from=list.findIndex(item=>item.index===spriteAnchor),to=list.findIndex(item=>item.index===sprite.index);
      if(from>=0&&to>=0)for(let at=Math.min(from,to);at<=Math.max(from,to);at++)selectedIndices.add(list[at].index);
    }else if(event.ctrlKey||event.metaKey){
      if(selectedIndices.has(sprite.index))selectedIndices.delete(sprite.index);
      else selectedIndices.add(sprite.index);
      spriteAnchor=sprite.index;
    }else{
      selectedIndices.clear();selectedIndices.add(sprite.index);spriteAnchor=sprite.index;
    }
  }
  function activateSpriteRow(sprite,event={},list=visibleSpriteList()){
    if(!inspectorSpriteSelectionAllowed(sprite))return;
    markSpriteRow(sprite,event,list);
    const refocus=inspectorNavigation?.showing('spriteExplorerPanel')&&document.activeElement===event.currentTarget;
    selectSprite(sprite);
    if(refocus)spritesEl.querySelector('[data-sprite-physical="'+sprite.index+'"]')?.focus();
  }
  function renderSprites(){globalThis.ikemenSffCanvasTitle?.();globalThis.ikemenSffOrganizerSync?.();beginThumbnailRender(false);spriteThumbnailStrip?.refresh();const show=document.getElementById('showThumbnails').checked,size=Number(document.getElementById('thumbnailSize').value),list=visibleSpriteList();spritesEl.textContent='';selectionStatus();if(!list.length){spritesEl.innerHTML='<div class="empty">No sprites match this view.</div>';inspectorNavigation?.updateSpriteRows(list);return}for(const s of list){const identity=s.group+','+s.number,custom=reviewFor(s).customName||'',system=displayedSystemName(s);
    const b=button('','sprite '+(selected&&selected.index===s.index?'selected ':'')+(selectedIndices.has(s.index)?'marked':''),event=>{
      if(!inspectorNavigation?.textList()){activateSpriteRow(s,event,list);return}
      inspectorNavigation.highlightSprite(s);
      if(event.shiftKey||event.ctrlKey||event.metaKey){
        markSpriteRow(s,event,list);saveViewState();renderSprites();
        spritesEl.querySelector('[data-sprite-physical="'+s.index+'"]')?.focus();
      }else if(event.detail===0)activateSpriteRow(s,event,list);
    });
    if(inspectorNavigation?.textList())b.ondblclick=event=>{
      if(!event.shiftKey&&!event.ctrlKey&&!event.metaKey)activateSpriteRow(s,event,list);
    };
    b.dataset.rowId=s.rowId;b.dataset.spritePhysical=String(s.index);
    b.title=inspectorNavigation?.textList()?'Click to highlight · Enter or double-click to open · Ctrl/Shift to mark':'Click selects · Ctrl selects individually · Shift selects a range';if(show){const img=document.createElement('img'),paletteIndex=effectivePalette(s),key=thumbnailKey(s.index,paletteIndex);img.className='sprite-thumb';img.width=size;img.height=size;img.alt='Sprite '+identity+' thumbnail';if(thumbnailCache.has(key))showThumbnailResult(false,key,thumbnailCache.get(key));b.append(img);observeThumbnail(false,img,{index:s.index,paletteIndex})}const span=document.createElement('span');span.className='sprite-label';span.textContent=(selectedIndices.has(s.index)?'✓ ':'')+reviewBadges(s)+' '+identity+(custom?' · '+custom:'')+(system?' — '+system:'')+(organizeMode.value==='category'?' · '+s.family:'');b.append(span);if(inspectorNavigation?.showing('spriteExplorerPanel')){b.setAttribute('aria-label',span.textContent.trim()+' · Archive index '+s.index);if(inspectorNavigation.duplicate(identity))span.textContent+=' · Archive '+s.index}if(organizeMode.value==='custom')installViewOrderHandle(b,s);spritesEl.append(b)}inspectorNavigation?.updateSpriteRows(list)}
  const configuredCanvasBackground=${JSON.stringify(require('./viewer_canvas_background').read(vscode,'sff',archive.filename)).replace(/</g,'\\u003c')},canvasBackgroundImage=new Image();canvasBackgroundImage.onload=()=>redraw();if(configuredCanvasBackground.image)canvasBackgroundImage.src=configuredCanvasBackground.image;const backgroundChoice=document.createElement('option');backgroundChoice.value='configured';backgroundChoice.textContent=configuredCanvasBackground.error?'Configured background unavailable':'Configured background';backgroundChoice.title=configuredCanvasBackground.error||'';document.getElementById('proofBackground').append(backgroundChoice);function paintConfiguredBackground(){(${require('./viewer_canvas_background').paint.toString()})(ctx,canvas.width,canvas.height,zoomScale,viewOffsetX,viewOffsetY,configuredCanvasBackground,canvasBackgroundImage)}
  const appearanceTools=(${require('./viewer_canvas_preferences').appearanceRuntime.toString()})(${require('./viewer_canvas_preferences').normalizeAppearance.toString()});
  const configuredOrigin=${JSON.stringify(require('./viewer_canvas_preferences').read(vscode,archive.filename,reviewData.transfer ? undefined : 'studio'))};
  const canvasGrid=document.getElementById('showGrid');
  const previewGuides=model.transfer?null:(${require('./preview_guides').mount.toString()})({canvas,ctx,initial:saved.previewGuides,camera:()=>({x:viewOffsetX,y:viewOffsetY,zoom:zoomScale}),rulers:()=>rulersVisible,repaint:()=>redraw(),persist:()=>saveViewState()});
  let rulersVisible=model.transfer||saved.rulersVisible!==false;
  if(!model.transfer){
    const toggle=document.getElementById('sffRulersToggle');
    toggle.ikemakerToolbarSync=()=>toggle.setAttribute('aria-pressed',String(rulersVisible));
    toggle.ikemakerToolbarRun=()=>{rulersVisible=!rulersVisible;toggle.ikemakerToolbarSync();saveViewState();redraw()};
    toggle.ikemakerToolbarSync();
  }
  const proofBackground=document.getElementById('proofBackground');
  const defaultProof=configuredCanvasBackground.mode!=='default'?'configured':model.transfer?'checker':'ff-blue';
  let previousProof=defaultProof;
  if(!model.transfer){
    proofBackground.add(new Option('AIR muted blue','ff-blue'));
    proofBackground.querySelector('[value="checker"]').textContent='SFF checkerboard';
    canvasGrid.checked=saved.canvasAppearance?.grid ?? (!saved.proofBackground && configuredCanvasBackground.mode==='default');
  }
  const canvasAppearance=model.transfer?null:appearanceTools.mount({
    background:proofBackground,initial:saved.canvasAppearance,origin:configuredOrigin,boundsDefault:()=>saved.showTargetBounds!==false,
    grid:canvasGrid,axis:document.getElementById('axisToggle'),redraw:()=>redraw(),
    save:canvasAppearance=>saveViewState({canvasAppearance:{...canvasAppearance,grid:canvasGrid.checked}}),
    sheetColor:()=>appearanceTools.sheetColor(proofBackground.value==='configured'?configuredCanvasBackground.color:proofColor())
  });
  let coverage=null;
  function spritePlacement(img,sprite,scale){
    return {image:img,matrix:new DOMMatrix([scale,0,0,scale,canvas.width/2+viewOffsetX,canvas.height/2+viewOffsetY]),x:-sprite.axisX,y:-sprite.axisY};
  }
  var studioExport=false;
  function studioOn(){return !studioExport&&!model.transfer&&proofBackground.value==='ff-blue'&&appearanceTools.studioTheme()}
  appearanceTools.watchStudio(()=>redraw());
  function paintSffBackdrop(){
    if(proofBackground.value==='configured')paintConfiguredBackground();
    const studio=studioOn();
    if(studio)appearanceTools.paintStudioBackdrop(ctx,canvas.height/2+viewOffsetY);
    else if(proofBackground.value==='ff-blue')appearanceTools.paintPreset(ctx,'ff-blue');
    if(model.transfer||!canvasGrid.checked)return;
    const step=32*zoomScale;
    if(!Number.isFinite(step)||step<4)return;
    if(studio){appearanceTools.paintStudioGrid(ctx,canvas.width/2+viewOffsetX,canvas.height/2+viewOffsetY,step);return;}
    ctx.save();
    ctx.strokeStyle=proofBackground.value==='ff-blue'?'rgba(168,209,247,.52)':'rgba(166,197,227,.38)';
    ctx.lineWidth=1;
    ctx.beginPath();
    for(let x=(canvas.width/2+viewOffsetX)%step;x<canvas.width;x+=step){ctx.moveTo(x,0);ctx.lineTo(x,canvas.height);}
    for(let y=(canvas.height/2+viewOffsetY)%step;y<canvas.height;y+=step){ctx.moveTo(0,y);ctx.lineTo(canvas.width,y);}
    ctx.stroke();
    ctx.restore();
  }
  function drawAxis(){if(!document.getElementById('showAxis').checked)return;(${require('./viewer_canvas_preferences').drawCrosshair.toString()})(ctx,canvas.width,canvas.height,canvas.width/2+viewOffsetX,canvas.height/2+viewOffsetY,canvasAppearance?.origin()||configuredOrigin,'#ff496c')}
  addEventListener('message',event=>{const message=event.data;if(message.type!=='sffSyncedSelection'||message.generation!==model.bindingGeneration||message.sourceFingerprint!==model.sourceFingerprint||dirtyAxes.size||pendingSpriteNames.size||globalThis.ikemenCanLeaveAsset?.()===false)return;const ref=message.selected,sprite=model.sprites.find(item=>item.index===ref.physicalIndex&&item.group===ref.group&&item.number===ref.number);if(sprite&&selected?.index!==sprite.index)selectSprite(sprite,undefined,false);});
  function drawSpriteImage(img,sprite,scale){if(coverage&&ctx.globalAlpha>0)coverage.push(spritePlacement(img,sprite,scale));spriteScrollbars.point(-sprite.axisX*scale,-sprite.axisY*scale);spriteScrollbars.point((img.width-sprite.axisX)*scale,(img.height-sprite.axisY)*scale);ctx.imageSmoothingEnabled=false;ctx.drawImage(img,canvas.width/2+viewOffsetX-sprite.axisX*scale,canvas.height/2+viewOffsetY-sprite.axisY*scale,img.width*scale,img.height*scale)}function drawPixelRulers(){if(!rulersVisible&&!studioExport)return;const width=canvas.width,height=canvas.height,ox=width/2+viewOffsetX,oy=height/2+viewOffsetY,majorChoices=[1,2,5,10,25,50,100,200,500,1000],major=majorChoices.find(value=>value*zoomScale>=48)||1000,minor=major/5,top=22,left=38;const studio=studioOn();ctx.save();ctx.fillStyle=studio?'#555555':'rgba(37,37,37,.94)';ctx.fillRect(0,0,width,top);ctx.fillRect(0,0,left,height);ctx.strokeStyle=studio?'#aaaaaa':'#8a8a8a';ctx.fillStyle=studio?'#eeeeee':'#d0d0d0';ctx.font='10px '+getComputedStyle(document.body).fontFamily;ctx.textAlign='center';ctx.textBaseline='top';const firstX=Math.floor(((0-ox)/zoomScale)/minor)*minor,lastX=(width-ox)/zoomScale;for(let value=firstX;value<=lastX;value+=minor){const x=ox+value*zoomScale,isMajor=Math.abs(value/major-Math.round(value/major))<.001;ctx.beginPath();ctx.moveTo(x,top);ctx.lineTo(x,top-(isMajor?8:4));ctx.stroke();if(isMajor&&x>left+14&&x<width-14)ctx.fillText(String(Math.round(value*100)/100),x,2)}ctx.textAlign='right';ctx.textBaseline='middle';const firstY=Math.floor(((0-oy)/zoomScale)/minor)*minor,lastY=(height-oy)/zoomScale;for(let value=firstY;value<=lastY;value+=minor){const y=oy+value*zoomScale,isMajor=Math.abs(value/major-Math.round(value/major))<.001;ctx.beginPath();ctx.moveTo(left,y);ctx.lineTo(left-(isMajor?8:4),y);ctx.stroke();if(isMajor&&y>top+7&&y<height-7)ctx.fillText(String(Math.round(value*100)/100),left-10,y)}ctx.strokeStyle=studio?'#aaaaaa':'#b0b0b0';ctx.beginPath();ctx.moveTo(left,top);ctx.lineTo(width,top);ctx.moveTo(left,top);ctx.lineTo(left,height);ctx.stroke();ctx.restore()}var spriteScrollbars;function resetSpriteScrollbars(){spriteScrollbars ||= (${require('./canvas_scrollbars').createCanvasScrollbars.toString()})(canvas,(horizontal,value)=>{
    // During decode, layout scroll events can still describe the previous canvas.
    if(model.transfer||image)setViewOffset(horizontal?value:viewOffsetX,horizontal?viewOffsetY:value);
  },{resyncOnResize:!model.transfer});spriteScrollbars.reset()}function redraw(){resetSpriteScrollbars();ctx.clearRect(0,0,canvas.width,canvas.height);paintSffBackdrop();coverage=canvasAppearance?.pads()?[]:null;if(!selected){drawAxis();if(!studioExport)previewGuides?.paint();drawPixelRulers();spriteScrollbars.update(viewOffsetX,viewOffsetY);return}const scale=zoomScale;if(document.getElementById('axisLayer').value==='behind')drawAxis();if(onionImage&&onionSprite&&document.getElementById('onionSkin').checked){ctx.globalAlpha=Number(document.getElementById('onionOpacity').value)/100;drawSpriteImage(onionImage,onionSprite,scale);ctx.globalAlpha=1}const draws=[];if(image)draws.push({order:0,image:currentBasePreviewImage(),sprite:selected});for(let slot=1;slot<=4;slot++){const img=layerImages.get(slot),sprite=layerSprites.get(slot);if(img&&sprite)draws.push({order:Number(document.getElementById('layerOrder'+slot).value)||0,image:img,sprite})}draws.sort((a,b)=>a.order-b.order);for(const draw of draws)drawSpriteImage(draw.image,draw.sprite,scale);if(coverage&&image)canvasAppearance.paintPadding(ctx,spritePlacement(image,selected,scale),coverage);coverage=null;globalThis.ikemenDrawSavedSffBounds?.();if(document.getElementById('axisLayer').value==='front')drawAxis();if(!studioExport)previewGuides?.paint();drawPixelRulers();spriteScrollbars.update(viewOffsetX,viewOffsetY)}
  const fitSprite=${require('./viewer_navigation').fitSprite.toString()};
  function sizeCanvas(){
    if(stage.closest('[data-pane-closed]'))return;
    const rect=stage.getBoundingClientRect(),width=Math.max(1,Math.round(rect.width)),height=Math.max(1,Math.round(rect.height));
    if(canvas.width===width&&canvas.height===height)return;
    canvas.width=width;canvas.height=height;
    if(model.transfer&&selected){
      const frame=fitSprite(selected,width,height);setViewOffset(frame.x,frame.y,false);setZoom(frame.scale);
    }else if(selected&&autoFitView)fitSelectedSprite();
    else redraw();
  }
  function setZoom(value,manual=true){
    if(manual&&!model.transfer)autoFitView=false;
    zoomScale=Math.max(.001,Math.min(8,Number.isFinite(value)?value:1));
    document.getElementById('zoom').value=Math.round(zoomScale*100);
    document.getElementById('zoomValue').textContent=Math.round(zoomScale*100)+'%';
    redraw();saveViewState();
  }
  function updateSpriteCamera(sprite,restoredZoom,selectionChanged){
    const restore=Number.isFinite(restoredZoom)&&restoredZoom>0;
    if(model.transfer){
      if(selectionChanged){
        const frame=fitSprite(sprite,canvas.width,canvas.height);
        setViewOffset(frame.x,frame.y,false);setZoom(frame.scale);
      }else if(restore)setZoom(restoredZoom);
    }else if(autoFitView)fitSelectedSprite();
    else if(restore)setZoom(restoredZoom,false);
    else redraw();
  }
  function fitSelectedSprite(){
    const camera=fitSprite(selected,canvas.width,canvas.height);
    autoFitView=true;
    updateOffsets(camera.x,camera.y);
    setZoom(camera.scale,false);
  }
  function zoomAt(value,clientX,clientY){const next=Math.max(.25,Math.min(8,value));if(next===zoomScale)return;const rect=canvas.getBoundingClientRect(),mouseX=(clientX-rect.left)*canvas.width/rect.width,mouseY=(clientY-rect.top)*canvas.height/rect.height,worldX=(mouseX-(canvas.width/2+viewOffsetX))/zoomScale,worldY=(mouseY-(canvas.height/2+viewOffsetY))/zoomScale;viewOffsetX=Math.round(mouseX-canvas.width/2-worldX*next);viewOffsetY=Math.round(mouseY-canvas.height/2-worldY*next);setZoom(next);document.getElementById('viewOffsetX').value=viewOffsetX;document.getElementById('viewOffsetY').value=viewOffsetY;saveViewState()}
  function updateOffsets(x,y){
    viewOffsetX=Math.round(Number(x)||0);viewOffsetY=Math.round(Number(y)||0);
    document.getElementById('viewOffsetX').value=viewOffsetX;document.getElementById('viewOffsetY').value=viewOffsetY;
  }
  function setViewOffset(x,y,save=true){
    if(!model.transfer)autoFitView=false;
    updateOffsets(x,y);redraw();if(save)saveViewState();
  }
  function panView(dx,dy){setViewOffset(viewOffsetX+dx,viewOffsetY+dy)}
  function centerView(){setViewOffset(0,0)}
  ${require('./media_input').clientScript()}
  canvas.addEventListener('wheel',e=>{e.preventDefault();zoomAt(zoomScale*mediaWheelFactor(e),e.clientX,e.clientY)},{passive:false});
  function zoomCentered(direction){const rect=canvas.getBoundingClientRect();zoomAt(zoomScale*(direction>0?1.2:1/1.2),rect.left+rect.width/2,rect.top+rect.height/2)}
  canvas.addEventListener('keydown',event=>{if(event.target!==canvas)return;const direction=mediaZoomKey(event);if(!direction)return;event.preventDefault();zoomCentered(direction)});
  if(!model.transfer){
    document.getElementById('sffZoomOut').ikemakerToolbarRun=()=>zoomCentered(-1);
    document.getElementById('sffZoomIn').ikemakerToolbarRun=()=>zoomCentered(1);
    const axis=document.getElementById('axisToggle'), showAxis=document.getElementById('showAxis');
    axis.ikemakerToolbarSync=()=>axis.setAttribute('aria-pressed',String(showAxis.checked));
    axis.ikemakerToolbarSync();
  }
  function updateOnionReadout(){const s=model.sprites[onionIndex];document.getElementById('onionSprite').value=onionIndex;document.getElementById('onionReadout').textContent=s?s.group+','+s.number+' · archive '+s.index:'—';saveViewState()}function requestOnion(){spriteImageAuthority.invalidate('onion');onionImage=null;onionSprite=null;if(!selected||!document.getElementById('onionSkin').checked){redraw();return}const mode=document.getElementById('onionMode').value;const target=mode==='previous'?model.sprites[selected.index-1]:model.sprites[onionIndex];if(!target){redraw();return}onionSprite=target;if(mode==='previous'){document.getElementById('onionReadout').textContent=target.group+','+target.number+' · following previous'}else updateOnionReadout();requestSpriteImage(target,{onionFor:selected.index})}
  function requestLayers(){spriteImageAuthority.invalidate('layer');layerImages.clear();layerSprites.clear();if(!selected){redraw();return}let found=0,ambiguous=0;const resolved=[];for(let slot=1;slot<=4;slot++){if(!document.getElementById('layerEnabled'+slot).checked)continue;const bank=Number(document.getElementById('layerBank'+slot).value)||0,matches=model.sprites.filter(item=>item.group===selected.group+bank*10000&&item.number===selected.number);if(matches.length!==1){if(matches.length>1)ambiguous++;continue}const target=matches[0];found++;layerSprites.set(slot,target);resolved.push('Layer '+slot+': '+target.group+','+target.number+' · physical #'+target.index+' · axis '+target.axisX+','+target.axisY+(target.link===null?'':' · linked pixels'));requestSpriteImage(target,{layerSlot:slot,layerFor:selected.index})}document.getElementById('layerStatus').textContent=found+' matching layer sprite(s) found for '+selected.group+','+selected.number+(resolved.length?' · '+resolved.join(' · '):'')+(ambiguous?' · '+ambiguous+' ambiguous duplicate layer identity'+(ambiguous===1?'':'ies')+' not loaded':'');redraw()}
  function renderAnimationChoices(){const select=document.getElementById('animationSelect'),matches=model.animations.filter(a=>a.frames.some(f=>selected&&f.group===selected.group&&f.index===selected.number));select.textContent='';if(!matches.length){const option=document.createElement('option');option.textContent=model.airCoverageIssue||'No AIR action uses this sprite';select.append(option);document.getElementById('animationStrip').textContent='';document.getElementById('animationStatus').textContent=model.airCoverageIssue||'No matches in the assigned AIR.';return}for(const action of matches){const option=document.createElement('option');option.value=action.id;option.textContent=action.file+' · Action '+action.number+' · '+action.frames.length+' frames';select.append(option)}select.value=matches[0].id;renderAnimationStrip()}
  function renderAnimationStrip(){beginThumbnailRender(true);const action=model.animations.find(a=>a.id===document.getElementById('animationSelect').value),strip=document.getElementById('animationStrip');strip.textContent='';if(!action)return;action.frames.forEach((frame,position)=>{const sprite=byKey.get(frame.group+','+frame.index),b=document.createElement('button');b.className='strip-frame '+(selected&&frame.group===selected.group&&frame.index===selected.number?'uses-current':'');b.title='Frame '+(position+1)+' · '+frame.time+' tick(s) · offset '+frame.x+','+frame.y+(frame.flags?' · '+frame.flags:'');if(sprite){const img=document.createElement('img'),paletteIndex=effectivePalette(sprite),key=thumbnailKey(sprite.index,paletteIndex);img.alt='Animation frame '+(position+1)+' sprite '+frame.group+','+frame.index;if(animationImageCache.has(key)){const value=animationImageCache.get(key);if(value)img.src=value;else img.alt='Animation thumbnail unavailable'}else observeThumbnail(true,img,{index:sprite.index,paletteIndex});b.append(img);b.onclick=()=>selectSprite(sprite)}else{const blank=document.createElement('div');blank.style.height='72px';blank.textContent='Missing';b.append(blank)}const label=document.createElement('div');label.textContent=(position+1)+': '+frame.group+','+frame.index;b.append(label);strip.append(b)});document.getElementById('animationStatus').textContent=action.file+' · Action '+action.number+' · LoopStart frame '+(action.loopStart+1)}
  function loadReview(){if(!selected)return;const r=reviewFor(selected),flags=r.flags||[];for(const flag of ['Favorite','Approved','Axis','Classification','Layer','Archive'])document.getElementById('review'+flag).checked=flags.includes(flag.toLowerCase());document.getElementById('reviewNote').value=r.note||'';document.getElementById('customSpriteName').value=r.customName||'';document.getElementById('reviewStatus').textContent=flags.length?flags.join(', '):'No review flags for this sprite.'}
  function saveReview(){if(!selected)return;const flags=[];for(const flag of ['Favorite','Approved','Axis','Classification','Layer','Archive'])if(document.getElementById('review'+flag).checked)flags.push(flag.toLowerCase());vscode.postMessage({type:'reviewUpdate',key:reviewKey(selected),bindingGeneration:model.bindingGeneration,...(!model.transfer?{reviewOnly:true}:{}),record:{flags,note:document.getElementById('reviewNote').value,...(model.transfer?{customName:document.getElementById('customSpriteName').value}:{})}})}
  const savingSpriteNames = new Map();
  function sendSpriteName(key, customName, projectSave=false) {
    if (savingSpriteNames.has(key)) return;
    savingSpriteNames.set(key, customName);
    vscode.postMessage({ type:'reviewUpdate', key, nameOnly:true, record:{customName}, bindingGeneration:model.bindingGeneration, expectedName:model.reviews[key]?.customName||'', ...(projectSave?{projectSave:true}:{}) });
  }
  function stageSpriteName(event) {
    if (!selected) return;
    const key = reviewKey(selected);
    const typed = document.getElementById('customSpriteName').value;
    const value = model.transfer ? typed : typed.trim();
    const saved = savingSpriteNames.get(key) ?? (model.reviews[key]?.customName || '');
    if (value === saved) pendingSpriteNames.delete(key);
    else pendingSpriteNames.set(key, value);
    renderSprites();
    if (event === false || !model.autoSave || !pendingSpriteNames.has(key)) return;
    if (model.transfer) vscode.postMessage({ type:'reviewUpdate', key, record:{...reviewFor(selected),customName:value} });
    else sendSpriteName(key,value);
  }
  function receiveSpriteName(message) {
    if (!message.nameOnly||!savingSpriteNames.has(message.key)) return false;
    const submitted=savingSpriteNames.get(message.key);
    savingSpriteNames.delete(message.key);
    const input=document.getElementById('customSpriteName');
    const current=selected&&message.key===reviewKey(selected);
    if (message.type==='reviewSaveFailed') {
      if (!pendingSpriteNames.has(message.key)) pendingSpriteNames.set(message.key,submitted);
      if (current) globalThis.ikemenSffInspectorStatus?.('Custom name remains pending. '+message.message);
      return true;
    }
    const saved=message.record?.customName||'', next=pendingSpriteNames.get(message.key);
    if (next===saved) pendingSpriteNames.delete(message.key);
    if (message.record) model.reviews[message.key]=message.record;
    if (current) {
      if (!pendingSpriteNames.has(message.key)&&input.value.trim()===submitted) input.value=saved;
      const detail=document.querySelector('[data-sff-current-name]');
      if (detail) detail.textContent=reviewFor(selected).customName||'—';
      globalThis.ikemenSffInspectorStatus?.(pendingSpriteNames.has(message.key)||input.value.trim()!==saved?
        'An earlier custom name was saved. The newer edit remains pending.':'Custom name saved.');
    }
    renderSprites();
    if (model.autoSave&&pendingSpriteNames.has(message.key)) sendSpriteName(message.key,pendingSpriteNames.get(message.key));
    return true;
  }
  function selectSprite(s,restoredZoom){selected=s;group=s.group;saveViewState();image=null;onionImage=null;error.textContent='';renderGroups();renderSprites();loadReview();const custom=reviewFor(s).customName||'—',system=displayedSystemName(s)||'Disabled',family=profileEnabled()?(s.family||'—'):'Disabled',aliases=profileEnabled()?(s.aliases.length?s.aliases.join(', '):'—'):'Disabled';document.getElementById('axisValues').textContent='X '+s.axisX+' · Y '+s.axisY;document.getElementById('axisXInput').value=s.axisX;document.getElementById('axisYInput').value=s.axisY;details.innerHTML='<dt>Sprite</dt><dd>'+s.group+','+s.number+'</dd><dt>Transformation</dt><dd>'+(s.form?'Form '+s.form+' · base item '+s.baseItem:(s.transformationReserved?'Reserved item range':'Base'))+'</dd><dt>Profile name</dt><dd>'+system+'</dd><dt>Custom name</dt><dd data-sff-current-name>'+custom+'</dd><dt>Family</dt><dd>'+family+'</dd><dt>Known aliases</dt><dd>'+aliases+'</dd><dt>Archive index</dt><dd>'+s.index+' / '+(model.sprites.length-1)+'</dd><dt>Size</dt><dd>'+s.width+' × '+s.height+'</dd><dt>Axis</dt><dd>X '+s.axisX+' · Y '+s.axisY+'</dd><dt>Format</dt><dd>'+s.format+' / '+s.colorDepth+'-bit</dd><dt>Transparency</dt><dd>'+([5,8].includes(Number(s.colorDepth))?'Indexed: palette alpha, including index 0':Number(s.colorDepth)===32?'RGBA: per-pixel alpha':'RGB: no stored alpha')+'</dd><dt>Sprite palette</dt><dd>'+([5,8].includes(Number(s.colorDepth))?(model.palettes[s.paletteIndex]?.identityDetail||('Slot '+s.paletteIndex)):'Direct color')+'</dd><dt>Preview palette</dt><dd>'+([5,8].includes(Number(s.colorDepth))?(importedPaletteColors?'External or modified preview table':model.palettes[effectivePalette(s)]?.identityLabel||'Sprite palette'):'Direct color')+'</dd><dt>Linked image</dt><dd>'+(s.link===null?'No':'Sprite index '+s.link)+'</dd>';refs.textContent='';const title=document.createElement('b');title.textContent='AIR references';refs.append(title);const list=document.createElement('div');for(const value of (s.references.length?s.references:[model.airCoverageIssue||'No matches in the assigned AIR.'])){const row=document.createElement('div');row.textContent=value;list.append(row)}refs.append(list);renderAnimationChoices();updateSpriteCamera(s,restoredZoom,true);if(!importedPaletteColors){const effective=effectivePalette(s);if(model.palettes[effective]){document.getElementById('paletteSelect').value=effective;requestPaletteData(effective,'sprite')}}previewStatus();inspectorPalette?.sync();requestCurrentSprite();requestLayers();const physical=item=>item?({physicalIndex:item.index,group:item.group,number:item.number}):null,marked=[...selectedIndices].map(index=>model.sprites[index]).filter(Boolean).map(physical),anchorSprite=model.sprites[spriteAnchor];vscode.postMessage({type:'sffSelection',selected:physical(s),marked,anchor:physical(anchorSprite)})}
  let paletteWorkspaceSession=null;window.addEventListener('message',e=>{const m=e.data;if(['masterPalette','actImported','actCompared','paletteReversedPreview'].includes(m.type)&&m.palettePreviewSpriteIndex!==(selected?.index??null))return;if(m.type==='paletteWorkspaceSession'){paletteWorkspaceSession=m.session;inspectorPalette?.sync();const choice=m.session.selection?.sprite,restored=model.sprites.find(item=>item.index===choice?.physicalIndex&&item.group===choice.group&&item.number===choice.number);if(restored&&selected?.index!==restored.index)selectSprite(restored);for(const id of['savePaletteEdits','replacePalette','saveReversedPalette','stageLibraryPalette','insertPaletteShift']){const button=document.getElementById(id);if(button)button.disabled=!m.session.applyAllowed}if(m.session.preview?.dirty&&Array.isArray(m.session.preview.colors)){document.getElementById('paletteStatus').textContent='Palette draft retained in Palette Workshop. Sprite browsing uses the current sprite palette.'}if(m.session.stale){document.getElementById('paletteStatus').textContent='Draft retained but Apply is blocked: '+m.session.staleReasons.join(', ')+' changed. Preview and review again.'}return}if(m.type==='masterStatus')showMasterStatus(m);else if(m.type==='paletteAudit')showPaletteAudit(m.audit);else if(m.type==='masterPalette'){pendingPaletteData=null;importedPaletteColors=m.colors;previewPaletteIndex=null;showPalette(m.colors,'Protected master palette');requestCurrentSprite();requestLayers();requestOnion()}else if(m.type==='paletteData'){if(!paletteReplyMatches(m,pendingPaletteData,selected))return;const palette=model.palettes[m.paletteIndex];embeddedPaletteBase={slot:m.paletteIndex,colors:m.colors.map(color=>color.slice())};showPalette(m.colors,palette?.legacyIdentity?palette.identityLabel:'Embedded palette '+(palette?.identityLabel||m.paletteIndex),palette?.colors);syncPaletteDraftSave();document.getElementById('paletteInfo').textContent=palette?palette.role+' · '+palette.spriteCount+' indexed sprite(s) · '+palette.colors+' declared colors'+(palette.link!==null?' · linked to palette '+palette.link:' · stored data '+palette.dataSize+' bytes'):''}else if(m.type==='actImported'){pendingPaletteData=null;importedPaletteColors=m.colors;previewPaletteIndex=null;showPalette(m.colors,'Imported ACT: '+m.name);requestCurrentSprite();requestLayers();requestOnion()}else if(m.type==='paletteReversedPreview'){pendingPaletteData=null;importedPaletteColors=m.colors;previewPaletteIndex=null;showPalette(m.colors,'Table-flip preview: '+m.paletteId);document.getElementById('paletteStatus').textContent='Previewing the flipped 256-color RGB table for '+m.paletteId+'. Transparency remains attached to its index; no SFF data changed.';requestCurrentSprite();requestLayers();requestOnion()}else if(m.type==='actCompared'){pendingPaletteData=null;importedPaletteColors=m.colors;previewPaletteIndex=null;showPalette(m.colors,'Compared ACT: '+m.name);document.getElementById('paletteStatus').textContent=m.changedCount?m.changedCount+' RGB index value(s) differ from '+m.paletteId+'. No SFF data changed.':'Exact RGB match with '+m.paletteId+'. No SFF data changed.';requestCurrentSprite();requestLayers();requestOnion()}else if(m.type==='paletteReplaced'){colorHistory.clear();inspectorPaletteEditing=false;inspectorPalette?.clearNotice();importedPaletteColors=null;previewPaletteIndex=m.paletteIndex;document.getElementById('paletteStatus').textContent='Replaced '+m.paletteId+' from '+m.name+' · '+m.changedCount+' RGB index value(s) changed.';requestPaletteData(m.paletteIndex);requestCurrentSprite();requestLayers();requestOnion();vscode.postMessage({type:'masterStatus'});vscode.postMessage({type:'auditPalettes'})}else if(m.type==='reviewSaved'){if(receiveSpriteName(m))return;const pending=pendingSpriteNames.get(m.key);if(pending===m.record?.customName)pendingSpriteNames.delete(m.key);if(m.record&&((m.record.flags||[]).length||m.record.note||m.record.customName))model.reviews[m.key]=m.record;else delete model.reviews[m.key];if(selected)selectSprite(selected)}else if(m.type==='thumbnails')receiveThumbnailResponse(false,m);else if(m.type==='animationImages')receiveThumbnailResponse(true,m);else if(m.type==='selection'){selectedIndices.clear();for(const index of m.indices||[])selectedIndices.add(index);saveViewState();renderSprites();selectionStatus()}else if(m.type==='image'&&selected){if(!spriteImageAuthority.accepts(m))return;const img=new Image();img.onload=()=>{if(!spriteImageAuthority.accepts(m))return;globalThis.ikemenRecordSffLayerImage?.(img,m.paletteEvidence);if(m.layerSlot&&m.layerFor===selected.index){layerImages.set(m.layerSlot,img);redraw()}else if(m.onionFor===selected.index){onionImage=img;redraw()}else if(m.index===selected.index){image=img;redraw();requestOnion()}};img.onerror=()=>{if(spriteImageAuthority.accepts(m))error.textContent='Could not display decoded PNG.'};img.src=m.dataUri}else if(m.type==='axesApplied'&&m.bindingGeneration===model.bindingGeneration){for(const item of m.sprites||[]){const sprite=model.sprites[item.index];if(sprite){sprite.axisX=item.axisX;sprite.axisY=item.axisY;dirtyAxes.delete(item.index)}}document.getElementById('saveSff').textContent=dirtyAxes.size?'Save SFF ('+dirtyAxes.size+')':'Save SFF';if(selected)selectSprite(selected)}else if(m.type==='axisApplied'&&m.bindingGeneration===model.bindingGeneration){dirtyAxes.delete(m.index);document.getElementById('saveSff').textContent=dirtyAxes.size?'Save SFF ('+dirtyAxes.size+')':'Save SFF'}else if(m.type==='saveComplete'){dirtyAxes.clear();document.getElementById('saveSff').textContent='Save SFF'}else if(m.type==='error')error.textContent=m.message});
  window.addEventListener('message',e=>{const m=e.data;if(m.type==='paletteAssignmentsChanged'){for(const index of m.indices||[])if(model.sprites[index])model.sprites[index].paletteIndex=m.paletteIndex;if(selected){const keep=selected;selectSprite(keep)}vscode.postMessage({type:'auditPalettes'});return}if(m.type==='paletteLibraryList'){const select=document.getElementById('paletteLibrarySelect');select.textContent='';const manual=Number(m.manualCount)||0,selectedPaths=new Set((m.selected||[]).map(item=>String(item).toLowerCase()));document.getElementById('paletteLibraryPath').textContent=(m.root||'No folder selected.')+(manual?' · '+manual+' manually selected file'+(manual===1?'':'s'):'');for(const item of m.items||[]){const option=document.createElement('option');option.value=item.path;option.textContent=item.label;option.selected=selectedPaths.has(String(item.path).toLowerCase());select.append(option)}if(!(m.items||[]).length){const option=document.createElement('option');option.textContent='No ACT or indexed PNG palettes found';option.value='';select.append(option)}for(const id of ['previewLibraryPalette','compareLibraryPalette','stageLibraryPalette','stagePaletteVariant'])document.getElementById(id).disabled=!(m.items||[]).length;const staged=document.getElementById('stagedPaletteStatus');staged.textContent=(m.staged||[]).length?(m.staged||[]).map(item=>item.group+','+item.number+' · '+(item.kind==='alias'?'alias of '+item.targetGroup+','+item.targetNumber:item.name)+(item.variantOf?' · child of '+item.variantOf.group+','+item.variantOf.number:'')).join(' | '):'No palettes staged for the next build.';document.getElementById('reviewStagedPalettes').disabled=!(m.staged||[]).length}});
  window.addEventListener('message',e=>{const m=e.data;if(m.type!=='palettePreviewChanged')return;model.palettePreview=m.preferences;previewPaletteIndex=null;importedPaletteColors=null;thumbnailCache.clear();animationImageCache.clear();previewStatus();renderSprites();if(selected)selectSprite(selected)});
  window.addEventListener('message',e=>{const m=e.data;if(m.type!=='paletteData')return;const palette=model.palettes[m.paletteIndex],temporary=palette?.temporaryLifecycle,info=document.getElementById('paletteInfo');if(!palette||!info)return;if(temporary)info.textContent+=' · Temporary lifecycle '+temporary.lifecycleId+' · '+temporary.ownerCount+' owner(s)'+(temporary.note?' · '+temporary.note:'')+(temporary.stale?' · OWNERSHIP METADATA STALE':'');if(model.paletteLifecycleWarning)info.textContent+=' · '+model.paletteLifecycleWarning});
  // Match the decoded base sprite to the selection request that produced it.
  // SFF archive indexes are identities, not guaranteed array positions, so the
  // legacy index-only branch above cannot safely accept every navigation result.
  window.addEventListener('message',e=>{const m=e.data;if(m.type!=='image'||!selected||m.layerSlot||!Number.isInteger(m.baseRequestId)||!spriteImageAuthority.accepts(m))return;if(m.baseRequestId!==currentSpriteRequest||m.physicalIndex!==selected.index||m.group!==selected.group||m.number!==selected.number)return;const img=new Image();img.onload=()=>{if(!spriteImageAuthority.accepts(m)||!selected||m.baseRequestId!==currentSpriteRequest||m.physicalIndex!==selected.index||m.group!==selected.group||m.number!==selected.number)return;globalThis.ikemenRecordSffLayerImage?.(img,m.paletteEvidence);image=img;redraw();requestOnion()};img.onerror=()=>{if(spriteImageAuthority.accepts(m))error.textContent='Could not display decoded PNG.'};img.src=m.dataUri});
  function moveSelection(amount){if(!selected)return;const list=visibleSpriteList(),at=list.findIndex(item=>item.index===selected.index),target=list[at+amount];if(target){if(organizeMode.value==='number')group=target.group;renderGroups();renderSprites();selectSprite(target)}}
  function saveLayout(){saveViewState();if(!paneBinding?.save())globalThis.ikemenSpriteLayoutChanged?.()}function applyLayout(){drawInspector?.();visibility.left2=false;inspectorNavigation?.show(visibility.right1?inspectorSection:'');for(const name of Object.keys(visibility)){const pane=document.getElementById(name);pane.classList.toggle('hidden',!visibility[name]);workspace.style.setProperty('--'+name,visibility[name]?widths[name]+'px':'0px');const toggle=document.querySelector('[data-pane="'+name+'"]');if(toggle)toggle.classList.toggle('active',visibility[name])}window.paletteSelectionApi?.syncExchange();saveLayout()}
  let autoSaveTimer;addEventListener('message',event=>{if(event.data.type==='ikemenSavePolicy'){model.autoSave=event.data.enabled;clearTimeout(autoSaveTimer);}});function previewAxis(){if(!selected)return;selected.axisX=Number(document.getElementById('axisXInput').value)||0;selected.axisY=Number(document.getElementById('axisYInput').value)||0;dirtyAxes.set(selected.index,{index:selected.index,x:selected.axisX,y:selected.axisY});document.getElementById('axisValues').textContent='X '+selected.axisX+' · Y '+selected.axisY;document.getElementById('saveSff').textContent='Save SFF ('+dirtyAxes.size+')';redraw()}function scheduleAxisSave(){clearTimeout(autoSaveTimer);autoSaveTimer=setTimeout(()=>vscode.postMessage({type:'saveAxes',changes:[...dirtyAxes.values()]}),450)}function nudgeAxis(dx,dy){if(!selected)return;document.getElementById('axisXInput').value=(Number(document.getElementById('axisXInput').value)||0)+dx;document.getElementById('axisYInput').value=(Number(document.getElementById('axisYInput').value)||0)+dy;previewAxis();scheduleAxisSave()}
  document.getElementById('saveSff').onclick=()=>globalThis.ikemenFlushAxisSave?.();document.getElementById('sffSprmakerCopy').onclick=()=>vscode.postMessage({type:'saveSprmakerCopy',changes:[...dirtyAxes.values()]});document.getElementById('saveSffAs').onclick=()=>vscode.postMessage({type:'saveAs',changes:[...dirtyAxes.values()]});document.getElementById('previous').onclick=()=>moveSelection(-1);document.getElementById('next').onclick=()=>moveSelection(1);document.getElementById('fit').onclick=()=>{
    if(!selected)return;
    if(!model.transfer)fitSelectedSprite();
    else {const fitted=fitSprite(selected,canvas.width,canvas.height);setZoom(fitted.scale);setViewOffset(fitted.x,fitted.y);}
  };
  for(const button of document.querySelectorAll('[data-sff-paint-route]'))button.onclick=()=>vscode.postMessage({
    type:'sffPaintLayerTool',operation:button.dataset.sffPaintRoute,bindingGeneration:model.bindingGeneration,
    sourceFingerprint:model.sourceFingerprint,reference:selected?{physicalIndex:selected.index,group:selected.group,number:selected.number}:null
  });
  for(const button of document.querySelectorAll('[data-sff-viewer-menu-action]')){
    const action=button.dataset.sffViewerMenuAction;
    if(action==='focus')button.onclick=()=>canvas.focus({preventScroll:true});
    else if(action==='explorer')button.onclick=()=>{
      if(!openInspectorExplorer||model.transfer)return;
      visibility.right1=true;
      applyLayout();
      openInspectorExplorer();
    };
    else{
      button.ikemakerToolbarOpen=disposition=>vscode.postMessage({type:'sffViewerMenuOpen',action,disposition,
        bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint});
      button.onclick=()=>button.ikemakerToolbarOpen();
    }
  }
  document.getElementById('actual').onclick=()=>setZoom(1);document.getElementById('panLeft').onclick=()=>panView(-32,0);document.getElementById('panRight').onclick=()=>panView(32,0);document.getElementById('panUp').onclick=()=>panView(0,-32);document.getElementById('panDown').onclick=()=>panView(0,32);document.getElementById('resetView').onclick=centerView;document.getElementById('resetViewDisplay').onclick=centerView;document.getElementById('viewOffsetX').value=viewOffsetX;document.getElementById('viewOffsetY').value=viewOffsetY;document.getElementById('viewOffsetX').oninput=e=>setViewOffset(e.target.value,viewOffsetY);document.getElementById('viewOffsetY').oninput=e=>setViewOffset(viewOffsetX,e.target.value);document.getElementById('zoom').oninput=e=>setZoom(Number(e.target.value)/100);document.getElementById('showAxis').onchange=e=>{document.getElementById('axisToggle').classList.toggle('active',e.target.checked);redraw()};document.getElementById('axisToggle').onclick=()=>{const box=document.getElementById('showAxis');box.checked=!box.checked;document.getElementById('axisToggle').classList.toggle('active',box.checked);redraw()};document.getElementById('axisLayer').onchange=e=>{document.getElementById('axisLayerToggle').textContent=e.target.value==='front'?'Axis: Front':'Axis: Behind';redraw()};document.getElementById('axisLayerToggle').onclick=()=>{const select=document.getElementById('axisLayer');select.value=select.value==='front'?'behind':'front';document.getElementById('axisLayerToggle').textContent=select.value==='front'?'Axis: Front':'Axis: Behind';redraw()};document.getElementById('axisXInput').oninput=previewAxis;document.getElementById('axisYInput').oninput=previewAxis;document.getElementById('axisLeft').onclick=()=>nudgeAxis(-1,0);document.getElementById('axisRight').onclick=()=>nudgeAxis(1,0);document.getElementById('axisUp').onclick=()=>nudgeAxis(0,-1);document.getElementById('axisDown').onclick=()=>nudgeAxis(0,1);document.getElementById('applyAxis').onclick=()=>{if(selected)vscode.postMessage({type:'setAxis',index:selected.index,x:selected.axisX,y:selected.axisY})};canvasGrid.onchange=e=>{if(model.transfer){proofBackground.value=e.target.checked?'checker':'gray';applyProofBackground()}else{saveViewState({canvasAppearance:{...vscode.getState()?.canvasAppearance,grid:canvasGrid.checked}});redraw()}};document.getElementById('showTransparency').onchange=e=>{document.getElementById('proofBackground').value=e.target.checked?'index0':model.transfer?'checker':previousProof;applyProofBackground()};document.getElementById('proofBackground').onchange=()=>applyProofBackground();document.getElementById('proofColor').oninput=()=>applyProofBackground();document.getElementById('exportPreviewPng').onclick=exportPreview;document.getElementById('onionSkin').onchange=requestOnion;document.getElementById('onionMode').onchange=requestOnion;document.getElementById('onionOpacity').oninput=redraw;const onionSpriteControl=document.getElementById('onionSprite');onionSpriteControl.oninput=e=>{onionIndex=Number(e.target.value);updateOnionReadout()};onionSpriteControl.onchange=e=>{onionIndex=Number(e.target.value);document.getElementById('onionMode').value='pinned';updateOnionReadout();requestOnion()};document.getElementById('onionPrevious').onclick=()=>{onionIndex=Math.max(0,onionIndex-1);document.getElementById('onionMode').value='pinned';updateOnionReadout();requestOnion()};document.getElementById('onionNext').onclick=()=>{onionIndex=Math.min(model.sprites.length-1,onionIndex+1);document.getElementById('onionMode').value='pinned';updateOnionReadout();requestOnion()};document.getElementById('pinCurrent').onclick=()=>{if(!selected)return;onionIndex=selected.index;document.getElementById('onionMode').value='pinned';updateOnionReadout();requestOnion()};let panPointer=null,panStartX=0,panStartY=0,panOriginX=0,panOriginY=0;canvas.onpointerdown=e=>{panPointer=e.pointerId;panStartX=e.clientX;panStartY=e.clientY;panOriginX=viewOffsetX;panOriginY=viewOffsetY;canvas.setPointerCapture(e.pointerId);canvas.classList.add('panning')};canvas.onpointermove=e=>{if(e.pointerId!==panPointer)return;setViewOffset(panOriginX+e.clientX-panStartX,panOriginY+e.clientY-panStartY,false)};const endPan=e=>{if(e.pointerId!==panPointer)return;panPointer=null;canvas.classList.remove('panning');saveViewState()};canvas.onpointerup=endPan;canvas.onpointercancel=endPan;globalThis.ikemenCanReplaceSprite=()=>{if(dirtyAxes.size){if(model.autoSave)globalThis.ikemenFlushAxisSave?.();error.textContent='Save the pending sprite axes before replacing the image, then try Replace again.';return false}return true};canvas.ondblclick=event=>{const rect=canvas.getBoundingClientRect(),x=(event.clientX-rect.left)*canvas.width/rect.width,y=(event.clientY-rect.top)*canvas.height/rect.height,left=selected?canvas.width/2+viewOffsetX-selected.axisX*zoomScale:0,top=selected?canvas.height/2+viewOffsetY-selected.axisY*zoomScale:0;if(selected&&image&&!event.shiftKey&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&x>=left&&y>=top&&x<left+image.width*zoomScale&&y<top+image.height*zoomScale){event.preventDefault();if(!globalThis.ikemenCanReplaceSprite())return;vscode.postMessage({type:'sffAction',action:'changeImage',selectedIndex:selected.index,selectedIndices:[selected.index],group:selected.group})}else centerView()};for(const tab of document.querySelectorAll('.tab'))tab.onclick=()=>{for(const item of document.querySelectorAll('.tab,.panel'))item.classList.remove('active');tab.classList.add('active');document.getElementById(tab.dataset.panel).classList.add('active')};let inspectorSectionControl=null;const inspectorTabs=[...document.querySelectorAll('.tabs .tab')];if(inspectorTabs.length){const semanticTabList=document.createElement('div');semanticTabList.className='inspector-tablist';semanticTabList.setAttribute('role','tablist');semanticTabList.setAttribute('aria-label','SFF inspector sections');inspectorTabs[0].before(semanticTabList);const showPaletteCatalog=${reviewData.transfer?'null':require('./sff_catalog_bridge').clientScript()+'(vscode,model,'+require('./palette_catalog_tab').tabClient()+')'};
    const activateInspectorTab=(tab,moveFocus=false,remember=true)=>{for(const item of inspectorTabs){const panel=document.getElementById(item.dataset.panel),active=item===tab;item.classList.toggle('active',active);item.setAttribute('aria-selected',String(active));item.tabIndex=active?0:-1;if(panel){panel.classList.toggle('active',active);panel.hidden=!active}}showPaletteCatalog?.(tab.dataset.panel==='paletteCatalogPanel');if(inspectorSectionControl){inspectorSection=tab.dataset.panel;inspectorSectionControl.value=inspectorSection;inspectorNavigation?.show(visibility.right1?inspectorSection:'');if(remember)saveViewState();window.paletteSelectionApi?.syncExchange()}if(moveFocus)tab.focus()};for(const tab of inspectorTabs){const panel=document.getElementById(tab.dataset.panel);tab.id=tab.id||tab.dataset.panel+'Tab';tab.setAttribute('role','tab');tab.setAttribute('aria-controls',tab.dataset.panel);semanticTabList.append(tab);if(panel){panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tab.id)}tab.onclick=()=>activateInspectorTab(tab);tab.onkeydown=event=>{const current=inspectorTabs.indexOf(tab),key=event.key;if(!['ArrowLeft','ArrowRight','Home','End'].includes(key))return;event.preventDefault();const target=key==='Home'?inspectorTabs[0]:key==='End'?inspectorTabs.at(-1):inspectorTabs[(current+(key==='ArrowLeft'?-1:1)+inspectorTabs.length)%inspectorTabs.length];activateInspectorTab(target,true)}}if(!model.transfer){inspectorNavigation=(${require('./sff_inspector_navigation').mountInspectorNavigation.toString()})(()=>{renderGroups();renderSprites()},model.sprites,inspectorSpriteSelectionAllowed,()=>vscode.postMessage({type:'sffRenameGroupFromGroups',bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint}),panel=>activateInspectorTab(inspectorTabs.find(tab=>tab.dataset.panel===panel)),activateSpriteRow);openInspectorExplorer=()=>{activateInspectorTab(inspectorTabs.find(tab=>tab.dataset.panel==='spriteExplorerPanel'));document.getElementById('spriteSearch').focus()};inspectorSectionControl=(${require('./sff_inspector_chrome').mountInspectorChrome.toString()})(document.querySelector('#right1 > .pane-title'),inspectorTabs,inspectorHeaderPinned,activateInspectorTab,pinned=>{inspectorHeaderPinned=pinned;saveViewState()});const spriteBrowserDock=${require('./sff_browser_dock').clientScript()},showInspectorSection=inspectorNavigation.show;inspectorNavigation.show=panel=>{showInspectorSection(panel);spriteBrowserDock.show(panel==='spriteBrowserPanel')};globalThis.ikemenSffOrganizerSync=(${require('./sff_organizer').mount.toString()})(document,{sprites:model.sprites,viewOrder:()=>globalThis.ikemenViewOrder,palettes:model.palettes,palette:()=>inspectorPalette,attached:()=>Boolean(selected&&[5,8].includes(Number(selected.colorDepth))&&model.palettes[selected.paletteIndex]),previewing:()=>(previewPaletteIndex!==null&&previewPaletteIndex!==selected?.paletteIndex)||Boolean(importedPaletteColors),shortcut:model.organizerShortcut===true,marked:selectedIndices,selected:()=>selected,section:()=>inspectorSection,sidebarOpen:()=>visibility.right1,toggleSidebar:()=>toggleInspector(),activate:panel=>activateInspectorTab(inspectorTabs.find(tab=>tab.dataset.panel===panel)),open:sprite=>{if(sprite!==selected){if(document.body.inert||globalThis.ikemenSffSpriteDraftPending()||globalThis.ikemenCanLeaveAsset?.()===false)return 'Save or revert pending edits before choosing another sprite.';selectSprite(sprite)}return ''}},${require('./sff_organizer').ROW});for(const button of document.querySelectorAll('[data-sff-archive-action]')){
    button.onclick=()=>vscode.postMessage({type:'sffInspectorArchiveAction',action:button.dataset.sffArchiveAction,reportOutsideInspector:!visibility.right1||inspectorSection!=='archiveBatchPanel',bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint,scope:{reference:selected?{physicalIndex:selected.index,group:selected.group,number:selected.number}:null,state:{selectedIndices:[...selectedIndices]}}});
  }addEventListener('message',({data})=>{if(data?.type==='sffInspectorArchiveStatus')document.getElementById('sffInspectorArchiveStatus').textContent=data.issue||''});}activateInspectorTab((inspectorSectionControl&&inspectorTabs.find(tab=>tab.dataset.panel===inspectorSection))||inspectorTabs.find(tab=>tab.classList.contains('active'))||inspectorTabs[0],false,false)};
  document.getElementById('namingProfile').value=model.namingProfile;document.getElementById('numberingWarnings').checked=Boolean(model.numberingWarnings);document.getElementById('namingProfile').onchange=()=>{vscode.postMessage({type:'namingSettings',profile:document.getElementById('namingProfile').value,warnings:document.getElementById('numberingWarnings').checked});vscode.postMessage({type:'auditPalettes'});renderLists();if(selected)selectSprite(selected)};document.getElementById('numberingWarnings').onchange=()=>vscode.postMessage({type:'namingSettings',profile:document.getElementById('namingProfile').value,warnings:document.getElementById('numberingWarnings').checked});renderPaletteChoices();document.getElementById('paletteSelect').onchange=e=>requestPaletteData(e.target.value);document.getElementById('applyPalettePreview').onclick=()=>{importedPaletteColors=null;previewPaletteIndex=Number(document.getElementById('paletteSelect').value);thumbnailCache.clear();animationImageCache.clear();requestPaletteData(previewPaletteIndex);renderSprites();renderAnimationStrip();requestCurrentSprite();requestLayers();requestOnion();saveViewState()};document.getElementById('useSpritePalette').onclick=()=>resetSpritePalettePreview();function resetSpritePalettePreview(forceAttached=false){if(!model.transfer)vscode.postMessage({type:'paletteDraftReset',bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint});colorHistory.clear();inspectorPaletteEditing=false;importedPaletteColors=null;previewPaletteIndex=forceAttached&&model.palettes[selected?.paletteIndex]?selected.paletteIndex:null;thumbnailCache.clear();animationImageCache.clear();if(selected&&model.palettes[effectivePalette(selected)]){document.getElementById('paletteSelect').value=effectivePalette(selected);requestPaletteData(effectivePalette(selected),'sprite')}renderSprites();renderAnimationStrip();requestCurrentSprite();requestLayers();requestOnion();saveViewState();inspectorPalette?.sync()}document.getElementById('importAct').onclick=()=>vscode.postMessage({type:'importAct'});document.getElementById('compareAct').onclick=()=>vscode.postMessage({type:'compareAct',paletteIndex:Number(document.getElementById('paletteSelect').value)});document.getElementById('replacePalette').onclick=()=>postPaletteReview({type:'replacePalette',paletteIndex:Number(document.getElementById('paletteSelect').value)});document.getElementById('exportAct').onclick=()=>vscode.postMessage({type:'exportAct',paletteIndex:Number(document.getElementById('paletteSelect').value),colors:importedPaletteColors||displayedPaletteColors});document.getElementById('auditPalettes').onclick=()=>vscode.postMessage({type:'auditPalettes'});document.getElementById('protectMaster').onclick=()=>postPaletteReview({type:'protectMaster',paletteIndex:Number(document.getElementById('paletteSelect').value)});document.getElementById('compareMaster').onclick=()=>vscode.postMessage({type:'masterStatus'});document.getElementById('previewMaster').onclick=()=>vscode.postMessage({type:'previewMaster'});document.getElementById('openMaster').onclick=()=>vscode.postMessage({type:'openMaster'});vscode.postMessage({type:'masterStatus'});vscode.postMessage({type:'auditPalettes'});document.getElementById('refreshLayers').onclick=requestLayers;document.getElementById('customSpriteName').onblur=stageSpriteName;for(let slot=1;slot<=4;slot++){document.getElementById('layerEnabled'+slot).onchange=requestLayers;document.getElementById('layerBank'+slot).onchange=requestLayers;document.getElementById('layerOrder'+slot).oninput=redraw}
  const switchFrameSprite = document.getElementById('switchFrameSprite');
  if (switchFrameSprite) switchFrameSprite.onclick = () => vscode.postMessage({type:'switchFrameSprite',
    bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint});
  document.getElementById('viewSpriteUses').onclick=()=>{if(selected)vscode.postMessage({type:'viewSpriteUses',bindingGeneration:model.bindingGeneration,sprite:{physicalIndex:selected.index,group:selected.group,number:selected.number},sourceFingerprint:model.sourceFingerprint})};
  document.getElementById('makeAirFromMarked').onclick=()=>{const ordered=[...selectedIndices].map(index=>model.sprites[index]).filter(Boolean);if(!ordered.length&&selected)ordered.push(selected);vscode.postMessage({type:'makeAirFromMarked',bindingGeneration:model.bindingGeneration,selections:ordered.map(sprite=>({physicalIndex:sprite.index,group:sprite.group,number:sprite.number})),sourceFingerprint:model.sourceFingerprint})};
  const sffOwnerButton = document.getElementById('chooseCharacterOwner');
  const sffOwnerStatus = document.querySelector('[data-sff-owner-status]');
  const sffOwnerRevert = document.querySelector('[data-sff-owner-revert]');
  const sffDraftNotice = 'Save or discard pending SFF edits before changing the Character DEF.';
  function sffReviewDraftPending() {
    if (!selected) return false;
    const review = reviewFor(selected);
    const flags = ['Favorite','Approved','Axis','Classification','Layer','Archive'].filter(flag => document.getElementById('review'+flag).checked)
      .map(flag => flag.toLowerCase()).sort();
    return document.getElementById('reviewNote').value !== (review.note || '') ||
      JSON.stringify(flags) !== JSON.stringify([...(review.flags || [])].sort());
  }
  function sffHasBindingDraft() {
    return viewOrderDirty || sffHasSpriteDraft();
  }
  // Choosing another sprite keeps an unapplied view order, so the Organizer asks only about the sprite's own drafts.
  function sffHasSpriteDraft() {
    if (dirtyAxes.size || pendingSpriteNames.size || savingSpriteNames.size) return true;
    if (!selected) return false;
    return document.getElementById('axisXInput').value !== String(selected.axisX) || document.getElementById('axisYInput').value !== String(selected.axisY) ||
      document.getElementById('customSpriteName').value !== (reviewFor(selected).customName || '') || sffReviewDraftPending();
  }
  let sffBindingLocked = false;
  globalThis.ikemenSffBindingDraftPending = sffHasBindingDraft;
  globalThis.ikemenSffSpriteDraftPending = () => sffBindingLocked || sffHasSpriteDraft();
  globalThis.ikemenSffBindingCanChange = lock => {
    if (sffBindingLocked || sffHasBindingDraft()) return false;
    if (lock) {
      if (document.body.inert) return false;
      sffBindingLocked = document.body.inert = true;
    }
    return true;
  };
  function showSffOwnerStatus(message) {
    if (sffOwnerStatus) sffOwnerStatus.textContent = message;
    if (sffOwnerRevert) sffOwnerRevert.hidden = !message || !sffHasBindingDraft();
  }
  window.addEventListener('message', ({ data }) => {
    if (data?.type === 'sffBindingUnlock' && sffBindingLocked) sffBindingLocked = document.body.inert = false;
    if (data?.type === 'sffOwnerPickerStatus') showSffOwnerStatus(data.message || '');
  });
  sffOwnerButton.onclick = () => {
    if (!globalThis.ikemenSffBindingCanChange(false)) return showSffOwnerStatus(sffDraftNotice);
    showSffOwnerStatus('');
    vscode.postMessage({ type: 'chooseCharacterOwner' });
  };
  if (sffOwnerRevert) sffOwnerRevert.onclick = () => document.getElementById('reloadDiscardSff').click();
  globalThis.ikemenRequestSffDuplicate=()=>{
    const reference=globalThis.ikemenNavigationSelection?.();
    if(reference)vscode.postMessage({type:'sffAction',action:'duplicateSprite',selected:reference,
      bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint});
  };
  function requestSpriteDeletion(exact){
    if(!exact){
      for(const index of [...selectedIndices])if(!model.sprites[index])selectedIndices.delete(index);
      if(!selectedIndices.size&&selected)selectedIndices.add(selected.index);
    }
    const indices=exact?[exact.index]:[...selectedIndices];
    if(!indices.length){error.textContent='Select one or more sprites first.';return;}
    vscode.postMessage({type:'sffAction',action:'deleteSprite',selectedIndex:exact?.index??selected?.index,
      selectedIndices:indices,visibleIndices:visibleSpriteList().map(sprite=>sprite.index),
      selectedSprites:indices.map(index=>{const sprite=model.sprites[index];return{physicalIndex:sprite.index,group:sprite.group,number:sprite.number}}),
      group:exact?.group??selected?.group});
  }
  globalThis.ikemenRequestSffDeletion=requestSpriteDeletion;document.addEventListener('pointerdown',event=>{if(event.button===0&&event.target.matches('#canvas'))event.target.focus({preventScroll:true})},true);
  document.addEventListener('keydown',event=>{const target=event.target;if(event.key!=='Delete'||event.defaultPrevented||event.repeat||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey||!target?.closest||target.isContentEditable||target.closest('input,textarea,select,[contenteditable],dialog,[role=dialog],button:not([role=option]),a[href]')||document.querySelector('dialog[open]'))return;
    const inSpriteList=target===spritesEl||(spritesEl.contains(target)&&target.closest('[role=option]'));
    if(!target.matches('#canvas')&&!inSpriteList)return;
    event.preventDefault();requestSpriteDeletion()
  },true);window.addEventListener('message',event=>{if(event.data.type==='requestDelete')requestSpriteDeletion()});new ResizeObserver(sizeCanvas).observe(stage);function togglePane(name){visibility[name]=!visibility[name];applyLayout()}
  const inspector = document.getElementById('right1');
  const closeInspector = document.getElementById('closeSffInspector');
  const sourceInspectorToggle = () => document.querySelector('[data-sff-source-right]');
  if (!model.transfer) {
    const narrowWorkspace = matchMedia('(max-width:620px)');
    const preview = workspace.querySelector(':scope > .preview');
    const leftRail = document.getElementById('left1');
    function arrangeCompactPreview() {
      // Match keyboard reading order to the visual stack without rebuilding any controls.
      const before = narrowWorkspace.matches ? leftRail : inspector;
      if (preview.nextElementSibling === before) return;
      if (workspace.moveBefore) workspace.moveBefore(preview, before);
      else {
        const focused = document.activeElement;
        workspace.insertBefore(preview, before);
        if (preview.contains(focused)) focused.focus({ preventScroll: true });
      }
    }
    narrowWorkspace.addEventListener('change', arrangeCompactPreview);
    arrangeCompactPreview();
  }
  let inspectorReturnScroll = 0;
  function toggleInspector() {
    const returnFocus = inspector.contains(document.activeElement);
    if (!visibility.right1) inspectorReturnScroll = workspace.scrollTop;
    togglePane('right1');
    if (visibility.right1 && closeInspector) {
      queueMicrotask(() => {
        if (!visibility.right1) return;
        inspector.scrollTop = 0;
        if (matchMedia('(max-width:959px)').matches) {
          workspace.scrollTop += inspector.getBoundingClientRect().top - workspace.getBoundingClientRect().top;
        }
        (inspectorSectionControl || inspector.querySelector('[role="tab"][aria-selected="true"]'))?.focus({ preventScroll: true });
      });
    } else if (closeInspector) {
      workspace.scrollTop = inspectorReturnScroll;
      if (returnFocus) sourceInspectorToggle()?.focus({ preventScroll: true });
    }
  }
  if (!model.transfer) paneBinding=(${require('./sff_pane_binding').bindSffPanes.toString()})(workspace,saved.paneLayout,visibility,widths,drawerPreference,applyLayout,
    (${require('./viewer_pane_model').createPaneModel.toString()}),(${require('./viewer_pane_move').installPaneMove.toString()}),(${require('./viewer_pane_grid').paneGrid.toString()}),(${require('./viewer_pane_recovery').installPaneRecovery.toString()}),(${require('./viewer_pane_divider').installPaneDivider.toString()}),()=>drawInspector?.(),(${require('./viewer_strip_dock').installStripDock.toString()}),(${require('./viewer_pane_drawer_fit').resolvePaneDrawerFit.toString()}));
  if (!model.transfer) drawInspector=(${require('./sff_inspector_drawer').mountInspectorDrawer.toString()})({
    paneBinding, workspace, inspector, visibility, widths, preference:drawerPreference, applyLayout, saved, vscode, model,
    fitDrawer:(${require('./viewer_drawer_fit').fitDrawer.toString()}),drawerGrid:(${require('./viewer_drawer_grid').drawerGrid.toString()}),
    mountDrawerGrip:(${require('./viewer_drawer_grip').mountDrawerGrip.toString()})
  });
  if (closeInspector) closeInspector.onclick = () => {
    if (visibility.right1) toggleInspector();
  };
for(const toggle of document.querySelectorAll('.pane-toggle'))toggle.onclick=()=>toggle.dataset.pane==='right1'&&closeInspector?toggleInspector():togglePane(toggle.dataset.pane);globalThis.ikemenToggleSffInspector=toggleInspector;if(!model.transfer)(${require('./sff_panel_states').mount.toString()})(document,{left:()=>visibility.left1,right:()=>visibility.right1,toggleLeft:()=>togglePane('left1'),toggleRight:()=>toggleInspector(),shortcuts:model.panelShortcuts===true});for(const control of document.querySelectorAll('.size-tool[data-resize]'))control.onclick=()=>{const name=control.dataset.resize;const delta=Number(control.dataset.delta);widths[name]=Math.max(name==='right1'?40:170,Math.min(420,widths[name]+delta));applyLayout()};document.getElementById('resetLayout').onclick=()=>{paneBinding?.reset();drawerPreference.zone='right';drawerPreference.height=240;Object.assign(widths,widthDefaults);for(const name of Object.keys(visibility))visibility[name]=true;applyLayout()};for(const action of document.querySelectorAll('.sff-action,.action[data-command]'))action.onclick=()=>{if(action.dataset.action==='deleteSprite')requestSpriteDeletion();else if(action.dataset.action==='duplicateSprite'&&!model.transfer)globalThis.ikemenRequestSffDuplicate();else if(action.dataset.action){if(['exportMediaIni','importMediaIni','archiveStorage'].includes(action.dataset.action)&&(dirtyAxes.size||pendingSpriteNames.size)){error.textContent='Save pending sprite axes and names before opening manifest interchange.';return;}if(action.dataset.action==='changeImage'&&!globalThis.ikemenCanReplaceSprite())return;vscode.postMessage({type:'sffAction',action:action.dataset.action,selectedIndex:selected&&selected.index,selectedIndices:[...selectedIndices],group:selected&&selected.group})}else if(action.dataset.command)vscode.postMessage({type:'command',command:action.dataset.command})};
  document.getElementById('viewOrganizationSelect').onchange=event=>{loadViewOrganization(event.target.value);renderGroups();renderSprites()};document.getElementById('resetViewOrder').onclick=()=>{loadViewOrganization(activeViewOrganization);renderSprites()};document.getElementById('applyViewOrder').onclick=()=>{const name=document.getElementById('viewOrganizationName').value.trim();if(!name){viewOrganizationStatus();document.getElementById('viewOrganizationStatus').textContent='Enter a name before applying this view order.';return}vscode.postMessage({type:'prepareViewOrganization',name,rowIds:customOrder.slice(),sourceOrganizationId:activeViewOrganization})};document.getElementById('deleteViewOrder').onclick=()=>{if(activeViewOrganization)vscode.postMessage({type:'deleteViewOrganization',id:activeViewOrganization})};refreshViewOrganizationChoices(saved.viewOrganizationId||'');organizationTools.hidden=organizeMode.value!=='custom';document.getElementById('groupSearch').value=saved.groupSearch||'';document.getElementById('spriteSearch').value=saved.spriteSearch||'';document.getElementById('reviewFilter').value=[...document.getElementById('reviewFilter').options].some(option=>option.value===saved.reviewFilter)?saved.reviewFilter:'all';document.getElementById('groupSearch').oninput=()=>{saveViewState();renderGroups();renderSprites()};document.getElementById('spriteSearch').oninput=()=>{saveViewState();renderSprites()};document.getElementById('reviewFilter').onchange=()=>{saveViewState();renderSprites()};document.getElementById('showMarkedSprites').onclick=()=>{showOnlyMarkedSprites=!showOnlyMarkedSprites;renderSprites()};
  document.getElementById('clearHiddenSprites').onclick=()=>{const visible=new Set(visibleSpriteList().map(sprite=>sprite.index));toggleItems(model.sprites.filter(sprite=>!visible.has(sprite.index)),false)};
  document.getElementById('invertVisibleSprites').onclick=()=>{for(const sprite of visibleSpriteList()){if(selectedIndices.has(sprite.index))selectedIndices.delete(sprite.index);else selectedIndices.add(sprite.index)}saveViewState();renderGroups();renderSprites()};
  document.getElementById('markVisibleGroups').onclick=()=>toggleItems(visibleGroupSprites(),true);document.getElementById('clearMarks').onclick=()=>toggleItems(model.sprites,false);document.getElementById('markVisibleSprites').onclick=()=>toggleItems(visibleSpriteList(),true);document.getElementById('showThumbnails').checked=Boolean(saved.showThumbnails);document.getElementById('thumbnailSize').value=Number(saved.thumbnailSize)||64;document.getElementById('showThumbnails').onchange=()=>{saveViewState();renderSprites()};document.getElementById('thumbnailSize').oninput=()=>{saveViewState();renderSprites()};document.getElementById('animationSelect').onchange=renderAnimationStrip;document.getElementById('saveReview').onclick=saveReview;document.getElementById('clearReview').onclick=()=>{for(const flag of ['Favorite','Approved','Axis','Classification','Layer','Archive'])document.getElementById('review'+flag).checked=false;document.getElementById('reviewNote').value='';saveReview()};document.getElementById('nextUnresolved').onclick=()=>{if(!model.sprites.length)return;const start=selected?selected.index:-1;for(let offset=1;offset<=model.sprites.length;offset++){const target=model.sprites[(start+offset)%model.sprites.length];if(reviewMatches(target,'unresolved')){if(inspectorSpriteSelectionAllowed(target))selectSprite(target);return}}document.getElementById('reviewStatus').textContent='No unresolved review flags.'};document.getElementById('proofBackground').value=saved.proofBackground||defaultProof;document.getElementById('proofColor').value=saved.proofColor||'#7040a0';applyProofBackground(false);updateOnionReadout();applyLayout();if(!model.transfer)sizeCanvas();redraw();renderGroups();previewStatus();if(model.sprites.length){const identity=saved.selected,restored=identity&&model.sprites.find(s=>s.index===Number(identity.physicalIndex)&&s.group===Number(identity.group)&&s.number===Number(identity.number))||model.sprites.find(s=>s.index===Number(saved.selectedIndex));const first=restored||byGroup.get(byGroup.has(Number(saved.group))?Number(saved.group):[...byGroup.keys()].sort((a,b)=>a-b)[0])[0];selectSprite(first,restored&&saved.filename===model.fullPath?saved.zoomScale:undefined)}window.addEventListener('message',event=>{if(event.data.type==='viewOrganizations'){viewOrganizations=event.data.value||{generation:0,items:[]};refreshViewOrganizationChoices(event.data.selectedId||'');organizeMode.value='custom';organizationTools.hidden=false;saveViewState({viewOrganizationId:event.data.selectedId||''});renderGroups();renderSprites();return}if(event.data.type==='browserPaletteSync'){vscode.postMessage({type:'paletteLibrary'});vscode.postMessage({type:'userPaletteLibrary'});vscode.postMessage({type:'masterStatus'});vscode.postMessage({type:'auditPalettes'});sendReferencePalettes?.();return}if(event.data.type==='browserControl'){const c=event.data.control||{};if(c.kind==='invoke'&&c.id==='assignPalette'){vscode.postMessage({type:'assignPalette',requestedScope:c.requestedScope,paletteIndex:Number(c.paletteIndex),sourcePaletteIndex:Number(c.sourcePaletteIndex),selectedIndex:Number(c.selectedIndex),selectedIndices:Array.isArray(c.selectedIndices)?c.selectedIndices.map(Number):[],group:Number(c.group)});return}const el=document.getElementById(c.id);if(!el)return;if(c.kind==='click'){el.click();return}if(el.type==='checkbox')el.checked=Boolean(c.value);else el.value=c.value;el.dispatchEvent(new Event(c.kind==='input'?'input':'change',{bubbles:true}));return}if(event.data.type==='navigateReference'){const message=event.data;if(message.origin==='airFrameSprite'&&(message.bindingGeneration!==model.bindingGeneration||message.sourceFingerprint!==model.sourceFingerprint||!globalThis.ikemenSffBindingCanChange(false))){error.textContent='Finish or revert your pending SFF edits before switching to the AIR frame sprite.';return;}if(message.origin==='paletteWorkshop'&&(message.bindingGeneration!==model.bindingGeneration||message.sourceFingerprint!==model.sourceFingerprint||!globalThis.ikemenSffBindingCanChange(false))){error.textContent='Finish or revert your pending SFF edits before selecting the Workshop sprite.';return;}const ref=message.reference||{},matches=model.sprites.filter(s=>s.group===ref.group&&s.number===ref.number),item=Number.isInteger(ref.physicalIndex)?matches.find(s=>s.index===ref.physicalIndex):(selected&&selected.group===ref.group&&selected.number===ref.number?selected:(matches.length===1?matches[0]:null));if(Array.isArray(message.marked)){selectedIndices.clear();for(const identity of message.marked){const markedSprite=identity&&typeof identity==='object'&&Number.isInteger(identity.physicalIndex)?model.sprites.find(s=>s.index===identity.physicalIndex&&s.group===identity.group&&s.number===identity.number):model.sprites.find(s=>s.group+','+s.number===identity);if(markedSprite)selectedIndices.add(markedSprite.index)}}if(message.anchor){const identity=message.anchor,anchorSprite=identity&&typeof identity==='object'&&Number.isInteger(identity.physicalIndex)?model.sprites.find(s=>s.index===identity.physicalIndex&&s.group===identity.group&&s.number===identity.number):model.sprites.find(s=>s.group+','+s.number===identity);if(anchorSprite)spriteAnchor=anchorSprite.index}if(item)selectSprite(item);else if(matches.length>1)error.textContent='This group,index occurs '+matches.length+' times. Choose the exact physical sprite in the list.'});vscode.postMessage({type:'viewerNavigationReady'});</script></body></html>`;
  const organizationClientPatch = `(()=>{
    const nameInput=document.getElementById('viewOrganizationName'),applyButton=document.getElementById('applyViewOrder');
    if(nameInput)nameInput.addEventListener('input',clearPreparedViewOrder);
    if(applyButton)applyButton.onclick=()=>{
      if(pendingViewApply){
        const prepared=pendingViewApply;
        clearPreparedViewOrder();
        vscode.postMessage({type:'commitViewOrganization',token:prepared.token,draftHash:prepared.draftHash});
        return;
      }
      const name=nameInput?.value.trim()||'';
      if(!name){viewOrganizationStatus();document.getElementById('viewOrganizationStatus').textContent='Enter a name before reviewing this view order.';return;}
      vscode.postMessage({type:'prepareViewOrganization',name,rowIds:customOrder.slice(),sourceOrganizationId:activeViewOrganization});
    };
    addEventListener('message',event=>{
      if(event.data.type!=='viewOrganizationPrepared')return;
      if(Array.isArray(event.data.rows))for(const row of event.data.rows){const sprite=model.sprites[row.physicalIndex];if(sprite)sprite.rowId=row.rowId;}
      if(Array.isArray(event.data.order))customOrder=event.data.order.slice();
      pendingViewApply={token:event.data.token,draftHash:event.data.draftHash};
      viewOrderDirty=true;
      renderGroups();renderSprites();
      if(applyButton)applyButton.textContent='Apply Reviewed View Order';
      document.getElementById('viewOrganizationStatus').textContent='Reviewed '+event.data.count+' sprite positions for “'+event.data.name+'”. '+(event.data.changedRows?event.data.changedRows+' changed row(s) keep their positions. ':'')+(event.data.retiredStaleRows?event.data.retiredStaleRows+' unmatched stale row(s) will be retired after confirmation. ':'')+'Apply once more to save viewer metadata only.';
    });
  })();`;
  const viewListMovementClientPatch = `(()=>{
    const moveRows=(${require('./view_list_move').moveSelectedRows.toString()});
    const status=document.getElementById('viewOrganizationStatus'),positionInput=document.getElementById('viewMovePosition'),undoButton=document.getElementById('viewUndoMove');
    const focusMove=document.createElement('button');focusMove.id='viewMoveFocus';focusMove.hidden=true;document.body.append(focusMove);focusMove.onclick=()=>{if(organizeMode.value!=='custom'){organizeMode.value='custom';organizeMode.dispatchEvent(new Event('change',{bubbles:true}))}document.getElementById('viewOrganizationTools').scrollIntoView({block:'nearest'});(positionInput.disabled?organizeMode:positionInput).focus();if(positionInput.disabled)status.textContent='Mark sprites and clear list filters to move the draft view order.'};
    let lastMove=null;
    function markedRows(){const marks=new Set(model.sprites.filter(sprite=>selectedIndices.has(sprite.index)).map(sprite=>sprite.rowId));if(!marks.size&&selected)marks.add(selected.rowId);return customOrder.filter(id=>marks.has(id))}
    function syncMoveControls(){const allowed=viewOrderDragAllowed(),count=markedRows().length,available=allowed&&count>0;positionInput.max=String(Math.max(1,customOrder.length-count+1));for(const id of ['viewMoveStart','viewMoveEnd','viewMovePosition','viewMoveAt']){const control=document.getElementById(id);control.disabled=!available;control.title=available?'Move marked sprites in the draft view order. SFF archive order and sprite IDs stay unchanged.':'Choose Saved view organization, select sprites, and clear list filters to move them.'}undoButton.disabled=!lastMove||activeViewOrganization!==lastMove.organizationId||customOrder.length!==lastMove.after.length||customOrder.some((id,index)=>id!==lastMove.after[index])}
    function moveTo(position,moving=markedRows()){if(!viewOrderDragAllowed()){status.textContent='Clear list filters and choose Saved view organization before moving draft rows.';return}try{const before=customOrder.slice(),wasDirty=viewOrderDirty,result=moveRows(before,moving,position);if(!result.changed){status.textContent='Marked sprites are already at that position in the draft view order.';return}clearPreparedViewOrder();customOrder=result.order;viewOrderDirty=true;lastMove={order:before,after:result.order.slice(),dirty:wasDirty,organizationId:activeViewOrganization};renderSprites();status.textContent='Moved '+result.count+' sprite'+(result.count===1?'':'s')+' to draft position '+result.start+'. Physical SFF order and sprite IDs are unchanged.'}catch(error){status.textContent=error.message}syncMoveControls()}
    ${require('./sff_organizer').client()}
    document.getElementById('viewMoveStart').onclick=()=>moveTo(1);
    document.getElementById('viewMoveEnd').onclick=()=>moveTo(customOrder.length-markedRows().length+1);
    document.getElementById('viewMoveAt').onclick=()=>moveTo(Number(positionInput.value));
    positionInput.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();moveTo(Number(positionInput.value))}};
    undoButton.onclick=()=>{if(undoButton.disabled||!lastMove)return;customOrder=lastMove.order.slice();viewOrderDirty=lastMove.dirty;lastMove=null;clearPreparedViewOrder();renderSprites();status.textContent='Undid the last draft view-order move. Physical SFF order is unchanged.';syncMoveControls()};
    const renderBeforeMovement=renderSprites;renderSprites=()=>{const result=renderBeforeMovement();syncMoveControls();return result};
    for(const id of ['organizeMode','groupSearch','spriteSearch','reviewFilter'])document.getElementById(id)?.addEventListener('change',syncMoveControls);
    document.getElementById('spriteSearch')?.addEventListener('input',syncMoveControls);
    syncMoveControls();
  })();`;
  const axisAutoSaveClientPatch = `(()=>{
    let axisSaveRequest=0,axisSaveInFlight=null,queuedAxisSave=null,fieldHistoryRequest=0,pendingFieldHistory=0,fieldRevision=0,requestedRevision=0;
    ${require('./sff_axis_recovery_client').clientScript()}
    const axisStatus=document.getElementById('axisSaveStatus');
    const recovery=document.getElementById('sffSaveRecovery');
    const recoveryMessage=document.getElementById('sffRecoveryMessage');
    const xInput=document.getElementById('axisXInput'),yInput=document.getElementById('axisYInput');
    const showRecovery=message=>{axisStatus.textContent=message;document.getElementById('sffRecoveryMessage').textContent=message;recovery.hidden=false};
    const clearRecovery=()=>{if(!dirtyAxes.size&&!pendingSpriteNames.size)recovery.hidden=true};
    const validAxis=value=>Number.isInteger(value)&&value>=-32768&&value<=32767;
    const nameInput=document.getElementById('customSpriteName');
    const axisInputs=[xInput,yInput], editedFields=new Set();
    const readyForFileAction=()=>!document.body.inert&&!document.querySelector('dialog[open]')&&
      (!selected||axisInputs.every(input=>input.value!==''&&validAxis(Number(input.value))))&&
      !globalThis.ikemenSffIsDraggingAxis?.(selected?.index);
    let reportedPending=false;
    const syncFilePending=()=>{
      if(model.transfer)return;
      if(!sffBindingLocked&&!sffHasBindingDraft()&&sffOwnerStatus?.textContent===sffDraftNotice)showSffOwnerStatus('');
      const changed=!!selected&&[xInput.value!==String(selected.axisX),yInput.value!==String(selected.axisY),
        nameInput.value.trim()!==(reviewFor(selected).customName||'')].some(Boolean);
      const pending=Boolean(changed||dirtyAxes.size||pendingSpriteNames.size||savingSpriteNames.size);
      document.dispatchEvent(new CustomEvent('ikemakerSffPendingFileEdits',{detail:pending}));
      const draftPending=pending||sffReviewDraftPending();
      if(draftPending!==reportedPending){
        reportedPending=draftPending;
        vscode.postMessage({type:'sffDraftState',bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint,pending:draftPending});
      }
    };
    const reviewDraftInputs=new Set(['reviewNote','reviewFavorite','reviewApproved','reviewAxis','reviewClassification','reviewLayer','reviewArchive']);
    document.addEventListener('input',event=>{if(reviewDraftInputs.has(event.target?.id))syncFilePending();});
    const fileNotice=message=>{
      axisStatus.textContent=message;
      globalThis.ikemenSffInspectorAxisStatus?.(message);
    };
    if(!model.transfer){
      document.getElementById('saveSff').hidden=true;
      globalThis.ikemenSffFieldInProgress=field=>editedFields.has(field);
      globalThis.ikemenSffUnfinishedFields=()=>[...editedFields].map(field=>[field,field.value]);
      globalThis.ikemenSffWarnUnfinishedFields=()=>fileNotice('Finish the current sprite fields before choosing another sprite.');
      document.addEventListener('ikemakerSffFileAction',event=>{
        vscode.postMessage({type:'sffFileAction',action:event.detail,bindingGeneration:model.bindingGeneration});
      });
      globalThis.ikemenSffCopySnapshot=()=>{
        if(!readyForFileAction()||editedFields.size||axisSaveInFlight||globalThis.ikemenOnionAlignmentGuard)return null;
        return {changes:[...dirtyAxes.values()].map(change=>({...change}))};
      };
    }
    // The render starts from archive data. Recovery and preview edits mutate the
    // displayed records, so only the host's confirmed changes update this copy.
    const confirmedAxes=model.transfer?null:new Map(model.sprites.map(sprite=>[
      sprite.index,{group:sprite.group,number:sprite.number,x:sprite.axisX,y:sprite.axisY}
    ]));
    const confirmedFor=sprite=>{
      const axes=confirmedAxes?.get(sprite?.index);
      return axes&&axes.group===sprite.group&&axes.number===sprite.number?axes:null;
    };
    const rememberAxes=(index,x,y)=>{
      const axes=confirmedFor(model.sprites[index]);
      if(axes&&validAxis(x)&&validAxis(y))Object.assign(axes,{x,y});
    };
    const flushPendingSpriteNames=(projectSave=false)=>{
      for(const [key,customName] of pendingSpriteNames) {
        if (!model.transfer) { sendSpriteName(key,customName,projectSave===true);continue; }
        const record=model.reviews[key]||{flags:[],note:'',customName:''};
        vscode.postMessage({type:'reviewUpdate',key,record:{...record,customName}});
      }
    };
    previewAxis=()=>{
      if(!selected)return;
      const xValue=document.getElementById('axisXInput').value,yValue=document.getElementById('axisYInput').value;
      if(!model.transfer&&(xValue===''||yValue==='')){axisStatus.textContent='Enter both X and Y axis values.';return;}
      const x=Number(xValue),y=Number(yValue);
      if(!validAxis(x)||!validAxis(y)){axisStatus.textContent='Enter whole-number axis values from -32768 through 32767.';return;}
      const confirmed=confirmedFor(selected);
      if(confirmed?.x===x&&confirmed?.y===y&&!dirtyAxes.has(selected.index)&&
        !axisSaveInFlight?.changes.some(change=>change.index===selected.index))return;
      selected.axisX=x;selected.axisY=y;dirtyAxes.set(selected.index,{index:selected.index,x,y});
      document.getElementById('axisValues').textContent='X '+x+' · Y '+y;
      axisStatus.textContent=model.autoSave?'Axis change pending Auto Save…':'Axis change pending. Use Save when ready.';redraw();
    };
    const sendAxisSave=(changes,onionAlignmentGuard,projectSave=false)=>{
      const requestId='axis-'+model.bindingGeneration+'-'+(++axisSaveRequest);
      axisSaveInFlight={requestId,changes};
      axisStatus.textContent='Saving '+changes.length+' axis change'+(changes.length===1?'':'s')+'…';
      vscode.postMessage({type:'saveAxes',requestId,changes,onionAlignmentGuard,...(!model.transfer?{bindingGeneration:model.bindingGeneration}:{}),...(projectSave?{projectSave:true}:{})});
    };
    const flushAxisSave=(projectSave=false)=>{
      clearTimeout(autoSaveTimer);if(!dirtyAxes.size||(!model.transfer&&(!readyForFileAction()||axisInputs.some(field=>editedFields.has(field)))))return;
      const changes=[...dirtyAxes.values()].map(change=>({...change}));
      const onionAlignmentGuard=globalThis.ikemenOnionAlignmentGuard;
      if(axisSaveInFlight){
        if(!model.autoSave)queuedAxisSave={changes,onionAlignmentGuard,projectSave:projectSave===true};
        return;
      }
      sendAxisSave(changes,onionAlignmentGuard,projectSave===true);
    };
    scheduleAxisSave=()=>{clearTimeout(autoSaveTimer);if(model.autoSave)autoSaveTimer=setTimeout(flushAxisSave,180)};
    function recordFieldEdit(edit){
      fieldRevision++;
      vscode.postMessage({type:'sffRecordFieldEdit',bindingGeneration:model.bindingGeneration,edit});
    }
    function completeAxis(auto){
      if(!selected)return true;
      if(!axisInputs.every(field=>field.value!==''&&validAxis(Number(field.value)))){
        fileNotice('Enter both X and Y as whole numbers from -32768 through 32767.');
        for(const field of axisInputs)field.setAttribute('aria-invalid',String(field.value===''||!validAxis(Number(field.value))));
        return false;
      }
      const [x,y]=axisInputs.map(field=>Number(field.value));
      xInput.value=String(x);yInput.value=String(y);
      const completed=axisInputs.some(field=>editedFields.has(field))||x!==selected.axisX||y!==selected.axisY;
      for(const field of axisInputs){editedFields.delete(field);field.removeAttribute('aria-invalid');}
      if(completed){
        if(x!==selected.axisX||y!==selected.axisY){
          const {index,group,number,axisX,axisY}=selected;
          recordFieldEdit({kind:'axis',index,group,number,before:{x:axisX,y:axisY},after:{x,y}});
          previewAxis();
        }
        const confirmed=confirmedFor(selected);
        if(confirmed?.x===x&&confirmed?.y===y&&
            !axisSaveInFlight?.changes.some(change=>change.index===selected.index)&&
            !queuedAxisSave?.changes.some(change=>change.index===selected.index))dirtyAxes.delete(selected.index);
        if(!dirtyAxes.size){clearTimeout(autoSaveTimer);axisStatus.textContent='';clearRecovery();}
        if(auto&&model.autoSave){
          flushPendingSpriteNames();
          if(dirtyAxes.size)scheduleAxisSave();
        }
        saveViewState();
      }
      syncFilePending();
      return true;
    }
    function completeName(auto){
      if(!selected)return;
      nameInput.value=nameInput.value.trim();
      editedFields.delete(nameInput);
      const before=reviewFor(selected).customName||'';
      if(nameInput.value===before){syncFilePending();return;}
      recordFieldEdit({kind:'name',key:reviewKey(selected),before,after:nameInput.value});
      stageSpriteName(false);
      if(auto&&model.autoSave&&readyForFileAction()&&!axisInputs.some(field=>editedFields.has(field)))flushPendingSpriteNames();
      saveViewState();
      syncFilePending();
    }
    function restoreUnfinished(fields){
      if(!selected)return;
      for(const field of fields){
        field.value=field===nameInput?(reviewFor(selected).customName||''):String(field===xInput?selected.axisX:selected.axisY);
        editedFields.delete(field);
        field.removeAttribute('aria-invalid');
      }
      fileNotice('');
      syncFilePending();
    }
    nudgeAxis=(dx,dy)=>{
      if(!selected)return;
      xInput.value=(Number(xInput.value)||0)+dx;
      yInput.value=(Number(yInput.value)||0)+dy;
      if(model.transfer){previewAxis();scheduleAxisSave();}
      else completeAxis(true);
    };
    if(model.transfer){
      for(const input of axisInputs){
        input.oninput=()=>{previewAxis();scheduleAxisSave()};
        input.onchange=()=>{previewAxis();if(model.autoSave)flushAxisSave()};
        input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();previewAxis();if(model.autoSave)flushAxisSave();input.blur()}};
      }
    }else{
      for(const field of [...axisInputs,nameInput]){
        const complete=()=>{
          if(document.body.inert)return false;
          if(field!==nameInput)return completeAxis(true);
          completeName(true);
          return true;
        };
        field.oninput=()=>{
          fieldRevision++;
          editedFields.add(field);
          field.removeAttribute('aria-invalid');
          syncFilePending();
        };
        field.onchange=null;
        field.onblur=complete;
        field.onkeydown=event=>{
          if(event.isComposing)return;
          if(event.key==='Enter'){
            event.preventDefault();
            if(complete())field.blur();
          }else if(event.key==='Escape'&&editedFields.has(field)){
            event.preventDefault();
            event.stopPropagation();
            restoreUnfinished(field===nameInput?[field]:axisInputs);
          }
        };
      }
    }
    addEventListener('message',event=>{
      const message=event.data;
      if(message.type==='axesAutoSaved'){
        if(!axisSaveInFlight||message.requestId!==axisSaveInFlight.requestId)return;
        globalThis.ikemenOnionAlignmentGuard=null;
        const queuedByIndex=new Map((queuedAxisSave?.changes||[]).map(change=>[change.index,change]));
        for(const saved of message.changes||[]){
          rememberAxes(saved.index,saved.x,saved.y);
          const pending=dirtyAxes.get(saved.index),queued=queuedByIndex.get(saved.index);
          if(queued&&(queued.x!==saved.x||queued.y!==saved.y))continue;
          if(pending&&pending.x===saved.x&&pending.y===saved.y)dirtyAxes.delete(saved.index);
        }
        axisSaveInFlight=null;
        if (message.changes?.some(change=>change.index===selected?.index)) globalThis.ikemenSffInspectorAxisStatus?.(dirtyAxes.has(selected.index)?'An earlier axis edit was saved. The newer edit remains pending.':'Selected sprite axes saved.');
        axisStatus.textContent=dirtyAxes.size?(model.autoSave?'A newer axis change is waiting to save…':'Newer axis changes are pending. Use Save when ready.'):'Axis saved.';
        clearRecovery();
        if(queuedAxisSave){
          const queued=queuedAxisSave;queuedAxisSave=null;
          const acknowledged=new Map((message.changes||[]).map(change=>[change.index,change]));
          const remaining=queued.changes.filter(change=>{
            const saved=acknowledged.get(change.index);
            return !saved||saved.x!==change.x||saved.y!==change.y;
          });
          if(remaining.length){sendAxisSave(remaining,queued.onionAlignmentGuard,queued.projectSave);return;}
        }
        if(dirtyAxes.size)scheduleAxisSave();
      }else if(message.type==='axisAutoSaveFailed'){
        if(!axisSaveInFlight||message.requestId!==axisSaveInFlight.requestId)return;
        axisSaveInFlight=null;queuedAxisSave=null;
        globalThis.ikemenSffInspectorAxisStatus?.('Axis save failed. The edit remains pending.');
        showRecovery('SFF save failed: '+message.message+' The pending change is retained. Retry, or reload and discard it.');
      }else if(message.type==='reviewSaveFailed'){
        receiveSpriteName(message);
        showRecovery('SFF name/comment save failed: '+message.message+' The pending change is retained. Retry, or reload and discard it.');
      }else if(message.type==='reviewSaved'){
        queueMicrotask(clearRecovery);
      }else if(message.type==='axesApplied'&&message.bindingGeneration===model.bindingGeneration){
        for(const item of message.sprites||[])rememberAxes(item.index,item.axisX,item.axisY);
      }else if(message.type==='axisApplied'&&message.bindingGeneration===model.bindingGeneration){
        rememberAxes(message.index,message.x,message.y);
      }else if(message.type==='sffRequestFieldHistory'){
        if(message.bindingGeneration===model.bindingGeneration)requestHistory(message.direction);
      }else if(message.type==='sffFieldHistoryResult'){
        if(message.bindingGeneration!==model.bindingGeneration||message.requestId!==pendingFieldHistory)return;
        pendingFieldHistory=0;
        if(message.edit)applyFieldHistory(message);
        else if(message.message)fileNotice(message.message);
      }else if(message.type==='assetHistoryApplied'){
        if(message.bindingGeneration!==model.bindingGeneration)return;
        for(const changed of message.changes||[]){rememberAxes(changed.index,changed.x,changed.y);const sprite=model.sprites[changed.index];if(sprite){sprite.axisX=changed.x;sprite.axisY=changed.y}dirtyAxes.delete(changed.index)}
        if(selected){document.getElementById('axisXInput').value=selected.axisX;document.getElementById('axisYInput').value=selected.axisY;document.getElementById('axisValues').textContent='X '+selected.axisX+' · Y '+selected.axisY}
        axisStatus.textContent=(message.direction==='redo'?'Redid':'Undid')+' the saved SFF viewer change.';redraw();
      }else if(message.type==='assetHistoryUnavailable'){
        axisStatus.textContent=message.message||'There is no saved SFF viewer change to '+message.direction+'.';
      }else if(message.type==='ikemenSavePolicy'){
        model.autoSave=message.enabled===true;clearTimeout(autoSaveTimer);
        if(model.autoSave){if(model.transfer||readyForFileAction())flushPendingSpriteNames();if(dirtyAxes.size){axisStatus.textContent='Auto Save is on. Saving pending SFF changes…';scheduleAxisSave()}}
        else if(!model.autoSave&&dirtyAxes.size)axisStatus.textContent='Auto Save is off. Use Save when ready.';
      }else if(message.type==='ikemenFileSave'){
        if(model.transfer){if(!model.autoSave){flushPendingSpriteNames();flushAxisSave()}}
        else if(!readyForFileAction())fileNotice('Complete the current fields or close the active review before saving this SFF.');
        else {
          completeAxis(false);
          completeName(false);
          if(!pendingSpriteNames.size&&!savingSpriteNames.size&&!dirtyAxes.size)fileNotice('No pending sprite axes or names to save.');
          else{flushPendingSpriteNames(true);flushAxisSave(true)}
        }
      }else if(message.type==='ikemenFileSaveAs'){
        if(model.transfer)document.getElementById('saveSffAs').click();
        else if(!readyForFileAction())fileNotice('Complete the current fields or close the active review before saving a copy.');
        else { completeAxis(false);completeName(false);document.getElementById('saveSffAs').click(); }
      }else if(message.type==='sffFileActionStatus'){
        fileNotice(message.text);
      }
      if(message.type==='restoreAxisRecovery'&&!model.transfer)for(const field of axisInputs)editedFields.delete(field);
      if(['restoreAxisRecovery','axesAutoSaved','axisAutoSaveFailed','axesApplied','axisApplied','assetHistoryApplied','reviewSaved','reviewSaveFailed','ikemenFileSave'].includes(message.type))syncFilePending();
    });
    document.getElementById('retrySffSave').onclick=()=>{
      if(!model.transfer&&!readyForFileAction()){fileNotice('Complete the current sprite fields before retrying the save.');return;}
      if(!model.transfer){completeAxis(false);completeName(false);}
      recovery.hidden=true;flushPendingSpriteNames();flushAxisSave();
    };
    document.getElementById('reloadDiscardSff').onclick=()=>vscode.postMessage({type:'reloadDiscardPendingSff'});
    const historyReady=()=>readyForFileAction()&&!editedFields.size&&!axisSaveInFlight&&!savingSpriteNames.size&&
      !globalThis.ikemenOnionAlignmentGuard;
    const requestHistory=direction=>{
      if(!historyReady()||pendingFieldHistory){fileNotice('Finish the current sprite fields, save, or review before using Undo or Redo.');return false;}
      pendingFieldHistory=++fieldHistoryRequest;
      requestedRevision=fieldRevision;
      vscode.postMessage({type:'viewerAssetHistory',direction,bindingGeneration:model.bindingGeneration,
        requestId:pendingFieldHistory,clean:!dirtyAxes.size&&!pendingSpriteNames.size});
      return true;
    };
    function applyFieldHistory({edit,direction,requestId,savedName}){
      const {kind}=edit,undo=direction==='undo',from=undo?edit.after:edit.before,to=undo?edit.before:edit.after;
      const sprite=kind==='axis'?model.sprites[edit.index]:null;
      const currentName=kind==='name'?(pendingSpriteNames.get(edit.key)??(model.reviews[edit.key]?.customName||'')):null;
      const matches=kind==='axis'?sprite&&sprite.group===edit.group&&sprite.number===edit.number&&
        sprite.axisX===from.x&&sprite.axisY===from.y:
        currentName===from&&(model.reviews[edit.key]?.customName||'')===savedName;
      const applied=Boolean(historyReady()&&requestedRevision===fieldRevision&&matches);
      vscode.postMessage({type:'sffFinishFieldHistory',bindingGeneration:model.bindingGeneration,requestId,applied});
      if(!applied){fileNotice('The sprite edit changed. Finish the current draft and retry Undo or Redo.');return;}
      if(kind==='axis'){
        sprite.axisX=to.x;sprite.axisY=to.y;
        const saved=confirmedFor(sprite);
        if(saved?.x===to.x&&saved?.y===to.y)dirtyAxes.delete(sprite.index);
        else dirtyAxes.set(sprite.index,{index:sprite.index,...to});
        if(sprite===selected){xInput.value=to.x;yInput.value=to.y;document.getElementById('axisValues').textContent='X '+to.x+' · Y '+to.y;}
        redraw();
      }else{
        if(to===(model.reviews[edit.key]?.customName||''))pendingSpriteNames.delete(edit.key);
        else pendingSpriteNames.set(edit.key,to);
        if(selected&&reviewKey(selected)===edit.key){
          nameInput.value=to;
          const detail=document.querySelector('[data-sff-current-name]');
          if(detail)detail.textContent=to||'—';
        }
        renderSprites();
      }
      fileNotice((undo?'Undid':'Redid')+' the sprite '+(kind==='axis'?'axis edit.':'name edit.'));
      if(model.autoSave){if(kind==='axis')scheduleAxisSave();else flushPendingSpriteNames();}
      clearRecovery();saveViewState();syncFilePending();
    }
    if(!model.transfer){
      globalThis.ikemenSffRequestHistory=requestHistory;
      document.addEventListener('keydown',event=>{
        if(event.defaultPrevented||event.isComposing||!event.target?.closest||event.altKey||event.ctrlKey===event.metaKey)return;
        if(event.target.isContentEditable||event.target.closest('input,textarea,select,[contenteditable],dialog,[role=dialog]'))return;
        const key=event.key.toLowerCase();
        const direction=key==='z'?(event.shiftKey?'redo':'undo'):key==='y'&&event.ctrlKey&&!event.shiftKey?'redo':null;
        if(!direction)return;
        event.preventDefault();
        event.stopPropagation();
        if(!event.repeat)requestHistory(direction);
      },true);
    }
    globalThis.ikemenFlushAxisSave=flushAxisSave;
    queueMicrotask(()=>{const canLeave=globalThis.ikemenCanLeaveAsset;globalThis.ikemenCanLeaveAsset=()=>{if(!model.transfer&&editedFields.size)return false;if(dirtyAxes.size){if(model.autoSave)flushAxisSave();return false;}return canLeave?canLeave():true;};});
  })();`;
  const axisDragClientPatch = `(()=>{
    const targetSelect=document.getElementById('axisMoveTarget'),targetStatus=document.getElementById('moveTargetStatus'),targetChip=document.getElementById('activeMoveTargetChip'),targetX=document.getElementById('moveTargetAxisX'),targetY=document.getElementById('moveTargetAxisY');
    let moveTarget=String(saved.axisMoveTarget||'base'),moveTargets=new Set(Array.isArray(saved.axisMoveTargets)&&saved.axisMoveTargets.length?saved.axisMoveTargets.map(String):[moveTarget]),drag=null,spaceHeld=false,xHeld=false,showTargetBounds=saved.showTargetBounds!==false,menu=null;
    globalThis.ikemenSffIsDraggingAxis=index=>drag?.kind==='axis'&&drag.targets.some(item=>item.target.sprite.index===index);
    const targetRecord=key=>{
      if(key==='base')return selected&&image?{key,label:'Base sprite',sprite:selected,image}:null;
      if(key==='onion')return onionSprite&&onionImage&&document.getElementById('onionSkin').checked?{key,label:'Onion sprite',sprite:onionSprite,image:onionImage}:null;
      const match=/^layer([1-4])$/.exec(key),slot=match?Number(match[1]):0,sprite=layerSprites.get(slot),layerImage=layerImages.get(slot);
      return sprite&&layerImage?{key,label:'Layer '+slot,sprite,image:layerImage,slot}:null;
    };
    const availableTargets=()=>{const seen=new Set();return['base','onion','layer1','layer2','layer3','layer4'].map(targetRecord).filter(item=>item&&!seen.has(item.sprite.index)&&seen.add(item.sprite.index))};
    const selectedTargets=()=>{const seen=new Set();return[...moveTargets].map(targetRecord).filter(item=>item&&!seen.has(item.sprite.index)&&seen.add(item.sprite.index))};
    const syncStatus=()=>{
      if (!model.transfer&&globalThis.ikemenSffPreviewMode===true) return null;
      let target=targetRecord(moveTarget);
      if(!target){moveTarget='base';target=targetRecord(moveTarget);}if(target)moveTargets.add(moveTarget);
      for(const key of [...moveTargets])if(!targetRecord(key))moveTargets.delete(key);
      if(!moveTargets.size&&target)moveTargets.add(target.key);
      targetSelect.value=moveTarget;
      if (!model.transfer) {
        const available = new Set(availableTargets().map(item => item.key));
        targetSelect.disabled = !target;
        for (const option of targetSelect.options) option.disabled = !available.has(option.value);
        for (const id of ['previousMoveTarget','nextMoveTarget']) document.getElementById(id).disabled = available.size < 2;
      }
      const identity=target?target.sprite.group+','+target.sprite.number+' · physical #'+target.sprite.index+(target.sprite.link===null?'':' · linked pixels'):'';
      const group=selectedTargets(),groupLabel=group.map(item=>item.label+' '+item.sprite.group+','+item.sprite.number).join(' + ');
      targetStatus.textContent=target?'Selected '+groupLabel+'. Primary: '+target.label+' '+identity+'. Hold X and drag a selected image to change all selected SFF axes together. Drag normally to pan.':model.transfer?'Load a sprite before choosing a move target.':selected?'Waiting for the current sprite image to choose a saved-axis target.':'Select a sprite to choose a saved-axis target.';
      targetChip.textContent=target?'Move: '+(group.length>1?group.length+' selected · primary ':'')+target.label+' · '+identity:'Move: unavailable';
      targetX.value=target?target.sprite.axisX:'';targetY.value=target?target.sprite.axisY:'';targetX.disabled=!target;targetY.disabled=!target;
      saveViewState({axisMoveTarget:moveTarget,axisMoveTargets:[...moveTargets],showTargetBounds});
      return target;
    };
    const chooseTarget=(key,announce=true,exclusive=true)=>{moveTarget=key;if(exclusive)moveTargets=new Set([key]);else moveTargets.add(key);const target=syncStatus();if(announce&&target)targetStatus.textContent='Selected '+selectedTargets().length+' move target'+(selectedTargets().length===1?'':'s')+'. Primary: '+target.label+' '+target.sprite.group+','+target.sprite.number+'.';redraw();return target;};
    const cycleTarget=direction=>{const items=availableTargets();if(!items.length)return;const current=Math.max(0,items.findIndex(item=>item.key===moveTarget)),next=items[(current+direction+items.length)%items.length];chooseTarget(next.key)};
    const canvasPoint=event=>{const rect=canvas.getBoundingClientRect();return{x:(event.clientX-rect.left)*canvas.width/Math.max(1,rect.width),y:(event.clientY-rect.top)*canvas.height/Math.max(1,rect.height)}};
    const bounds=target=>({left:canvas.width/2+viewOffsetX-target.sprite.axisX*zoomScale,top:canvas.height/2+viewOffsetY-target.sprite.axisY*zoomScale,width:target.image.width*zoomScale,height:target.image.height*zoomScale});
    const contains=(target,point)=>{const box=bounds(target);return point.x>=box.left&&point.x<=box.left+box.width&&point.y>=box.top&&point.y<=box.top+box.height};
    const originalRedraw=redraw;
    if(canvasAppearance)globalThis.ikemenDrawSavedSffBounds=()=>{
      if(!canvasAppearance.bounds(showTargetBounds))return;
      const targets=selectedTargets(),base=targetRecord('base');
      const primary=targets.find(target=>target.key===moveTarget)||base;
      // The current sprite belongs to the canvas even when the user moves an
      // onion or layer. Drawing it does not add it to the movement targets.
      const outlined=base?[base,...targets.filter(target=>target.sprite.index!==base.sprite.index)]:targets;
      for(const target of outlined){
        const {left,top,width,height}=bounds(target);
        // Center the one-pixel inner stroke on display pixels in this
        // axis-aligned view. Keep the exact image and hit-test bounds.
        const x=Math.round(left),y=Math.round(top);
        const matrix=new DOMMatrix([
          (Math.round(left+width)-x)/target.image.width,0,0,
          (Math.round(top+height)-y)/target.image.height,x+.5,y+.5
        ]);
        appearanceTools.drawBounds(ctx,{image:target.image,matrix,x:0,y:0},canvasAppearance.outline(),target.key===primary?.key);
      }
    };
    redraw=()=>{originalRedraw();const targets=selectedTargets();if(model.transfer&&showTargetBounds&&targets.length){ctx.save();ctx.lineWidth=2;for(const target of targets){const box=bounds(target);ctx.strokeStyle=target.key===moveTarget?'#f0c94d':'#42a5f5';ctx.setLineDash(target.key===moveTarget?[6,4]:[3,3]);ctx.strokeRect(Math.round(box.left)+.5,Math.round(box.top)+.5,Math.round(box.width),Math.round(box.height))}ctx.restore()}syncStatus()};
    const stageAxis=(target,x,y,commit=false)=>{
      x=Math.max(-32768,Math.min(32767,Math.round(x)));y=Math.max(-32768,Math.min(32767,Math.round(y)));
      target.sprite.axisX=x;target.sprite.axisY=y;
      targetX.value=x;targetY.value=y;
      if(target.key==='base'){document.getElementById('axisXInput').value=x;document.getElementById('axisYInput').value=y;document.getElementById('axisValues').textContent='X '+x+' · Y '+y;}
      if(commit){dirtyAxes.set(target.sprite.index,{index:target.sprite.index,x,y});scheduleAxisSave();}
      redraw();
      if(commit)targetStatus.textContent=target.label+' '+target.sprite.group+','+target.sprite.number+' axis: '+x+', '+y+(model.autoSave?' · Auto Save pending':' · use Save');
    };
    let menuReturnFocus=null;
    const closeMenu=(restoreFocus=true)=>{if(!menu)return;menu.remove();menu=null;const target=menuReturnFocus;menuReturnFocus=null;if(restoreFocus&&target?.isConnected&&typeof target.focus==='function')target.focus()};
    const showMenu=event=>{
      closeMenu(false);menuReturnFocus=canvas;menu=document.createElement('div');menu.id='sffMoveMenu';menu.setAttribute('role','dialog');menu.setAttribute('aria-modal','false');menu.setAttribute('aria-labelledby','sffMoveMenuHeading');menu.setAttribute('aria-description','Drag the header to move this panel.');menu.tabIndex=-1;menu.style.cssText='position:fixed;z-index:10000;min-width:min(250px,calc(100vw - 8px));max-width:min(360px,calc(100vw - 8px));max-height:calc(100vh - 8px);overflow:auto;padding:8px;background:var(--vscode-menu-background,var(--vscode-editorWidget-background));color:var(--vscode-menu-foreground,var(--vscode-foreground));border:1px solid var(--vscode-menu-border,var(--vscode-panel-border));box-shadow:0 4px 18px rgba(0,0,0,.45)';
      const heading=document.createElement('div');heading.style.cssText='display:flex;align-items:center;gap:8px;cursor:grab;user-select:none;touch-action:none';heading.title='Drag this header to move the panel';heading.setAttribute('aria-label','Move sprite and layer panel header; drag to move');const headingTitle=document.createElement('b');headingTitle.id='sffMoveMenuHeading';headingTitle.textContent='Move sprite / layer';const dragHint=document.createElement('span');dragHint.className='muted';dragHint.style.marginLeft='auto';dragHint.textContent='Drag panel';heading.append(headingTitle,dragHint);menu.append(heading);${floatingPanelDrag.clientScript({ panel: 'menu', handle: 'heading', margin: 4 })}
      for(const item of availableTargets()){const row=document.createElement('label');row.style.cssText='display:flex;gap:7px;align-items:center;width:100%;margin-top:6px';const box=document.createElement('input');box.type='checkbox';box.checked=moveTargets.has(item.key);box.onchange=()=>{if(box.checked){moveTargets.add(item.key);moveTarget=item.key}else{moveTargets.delete(item.key);if(moveTarget===item.key)moveTarget=[...moveTargets][0]||'base'}syncStatus();redraw()};const text=document.createElement('span');text.textContent=item.label+' · '+item.sprite.group+','+item.sprite.number+' · physical #'+item.sprite.index;row.append(box,text);menu.append(row)}
      const selectionTools=document.createElement('div');selectionTools.style.cssText='display:flex;gap:5px;margin-top:8px';const all=document.createElement('button'),base=document.createElement('button');all.textContent='Select all visible';base.textContent='Base only';all.onclick=()=>{moveTargets=new Set(availableTargets().map(item=>item.key));if(!moveTargets.has(moveTarget))moveTarget=[...moveTargets][0]||'base';syncStatus();redraw();closeMenu()};base.onclick=()=>{chooseTarget('base');closeMenu()};selectionTools.append(all,base);menu.append(selectionTools);
      const outlineRow=document.createElement('label'),outlineToggle=document.createElement('input');outlineRow.style.cssText='display:flex;gap:7px;align-items:center;width:100%;margin-top:8px';outlineToggle.type='checkbox';outlineToggle.checked=canvasAppearance?.bounds(showTargetBounds)??showTargetBounds;outlineToggle.onchange=()=>{showTargetBounds=outlineToggle.checked;if(canvasAppearance)canvasAppearance.setBounds(showTargetBounds);else{saveViewState({showTargetBounds});redraw()}};outlineRow.append(outlineToggle,document.createTextNode('Show sprite/layer edge outlines'));menu.append(outlineRow);
      const layerActions=document.createElement('div');layerActions.style.cssText='display:flex;gap:5px;margin-top:8px';const addLayer=document.createElement('button'),removeLayer=document.createElement('button');addLayer.textContent='Add layer…';removeLayer.textContent='Remove layer…';addLayer.title='Open the SFF browser Layer Preview and focus the next available layer slot';removeLayer.title='Open the SFF browser Layer Preview and focus the selected or first visible layer';addLayer.onclick=()=>{vscode.postMessage({type:'openLayerBrowser',intent:'add',moveTarget});closeMenu()};removeLayer.onclick=()=>{vscode.postMessage({type:'openLayerBrowser',intent:'remove',moveTarget});closeMenu()};layerActions.append(addLayer,removeLayer);menu.append(layerActions);
      const layers=document.createElement('button');layers.style.cssText='display:block;width:100%;margin-top:8px;text-align:left';layers.textContent='Show Layer Preview controls';layers.onclick=()=>{vscode.postMessage({type:'openLayerBrowser',intent:'manage',moveTarget});closeMenu()};menu.append(layers);
      const similar=document.createElement('button');similar.textContent='Find Similar Sprites…';similar.style.cssText='display:block;width:100%;margin-top:8px';similar.onclick=()=>{closeMenu();globalThis.ikemenFindSimilarSprites?.()};menu.append(similar);
      const help=document.createElement('div');help.className='muted';help.style.marginTop='8px';help.textContent='Check multiple layers and/or the onion sprite to move them together. '+(model.transfer?'Gold is primary; blue targets move with it.':'The primary outline is solid, and the others are dashed. Only checked targets move.')+' Hold X + drag: move selected image axes · Drag normally: pan canvas · [ / ]: select target · Arrow: nudge · Escape: cancel drag';menu.append(help);
      menu.onkeydown=event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeMenu();return}if(event.key!=='Tab')return;const focusable=[...menu.querySelectorAll('button:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])')];if(!focusable.length){event.preventDefault();menu.focus();return}const first=focusable[0],last=focusable.at(-1);if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}};
      document.body.append(menu);const width=menu.offsetWidth,height=menu.offsetHeight,x=Number.isFinite(event.clientX)?event.clientX:innerWidth/2,y=Number.isFinite(event.clientY)?event.clientY:innerHeight/2;menu.style.left=Math.max(4,Math.min(innerWidth-width-4,x))+'px';menu.style.top=Math.max(4,Math.min(innerHeight-height-4,y))+'px';menu.ikemenClampDrag?.();(menu.querySelector('input,button,select')||menu).focus();
    };
    targetSelect.onchange=()=>chooseTarget(targetSelect.value);
    document.getElementById('previousMoveTarget').onclick=()=>cycleTarget(-1);document.getElementById('nextMoveTarget').onclick=()=>cycleTarget(1);
    const commitTypedAxis=()=>{if(!model.transfer&&globalThis.ikemenSffPreviewMode===true)return;const target=targetRecord(moveTarget),x=Number(targetX.value),y=Number(targetY.value);if(!target||(!model.transfer&&(targetX.value===''||targetY.value===''))||!Number.isInteger(x)||!Number.isInteger(y)||x< -32768||x>32767||y< -32768||y>32767){targetStatus.textContent='Enter whole-number target axes from -32768 through 32767.';return}stageAxis(target,x,y,true)};
    targetX.onchange=commitTypedAxis;targetY.onchange=commitTypedAxis;targetX.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();commitTypedAxis();targetX.blur()}};targetY.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();commitTypedAxis();targetY.blur()}};
    canvas.oncontextmenu=event=>{event.preventDefault();showMenu(event)};canvas.addEventListener('keydown',event=>{if(globalThis.ikemenSffPreviewMode!==false)return;if(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10')){event.preventDefault();const rect=canvas.getBoundingClientRect();showMenu({clientX:rect.left+Math.min(rect.width/2,180),clientY:rect.top+Math.min(rect.height/2,120)})}});
    addEventListener('pointerdown',event=>{if(menu&&!menu.contains(event.target))closeMenu(false)},true);
    addEventListener('resize',()=>{if(menu)menu.ikemenClampDrag?.()});
    addEventListener('keydown',event=>{if(globalThis.ikemenSffPreviewMode!==false)return;if(event.key==='Escape'&&menu){event.preventDefault();closeMenu();return}if(event.key==='Escape'&&previewGuides?.active()){event.preventDefault();previewGuides.cancel();return}if(event.target.matches(model.transfer?'input,textarea,select,[contenteditable="true"]':'button,input,textarea,select,summary,a,[contenteditable="true"]')||(!model.transfer&&document.querySelector('dialog[open]')))return;if(event.code==='Space'){spaceHeld=true;canvas.style.cursor='grab';event.preventDefault();return}if(event.key.toLowerCase()==='x'){xHeld=true;const point=lastPointerPoint,target=targetRecord(moveTarget);canvas.style.cursor=point&&target&&contains(target,point)?'grab':'crosshair';return}if(event.key==='Escape'&&drag?.kind==='axis'){event.preventDefault();for(const item of drag.targets)stageAxis(item.target,item.axisX,item.axisY,false);drag=null;canvas.style.cursor=xHeld?'grab':'move';targetStatus.textContent='Axis drag cancelled for every selected target.';return}if(event.key==='['){event.preventDefault();cycleTarget(-1);return}if(event.key===']'){event.preventDefault();cycleTarget(1);return}const arrows={ArrowLeft:[1,0],ArrowRight:[-1,0],ArrowUp:[0,1],ArrowDown:[0,-1]},delta=arrows[event.key],targets=selectedTargets();if(delta&&targets.length){event.preventDefault();const amount=event.shiftKey?10:1;for(const target of targets)stageAxis(target,target.sprite.axisX+delta[0]*amount,target.sprite.axisY+delta[1]*amount,true)}});
    addEventListener('keyup',event=>{if(event.code==='Space')spaceHeld=false;if(event.key.toLowerCase()==='x')xHeld=false;if(event.code==='Space'||event.key.toLowerCase()==='x')canvas.style.cursor='move'});
    if(previewGuides)window.addEventListener('blur',()=>{spaceHeld=false;xHeld=false;});
    let lastPointerPoint=null;
    canvas.onpointerdown=event=>{
      if(event.button!==0||previewGuides?.active())return;closeMenu();const point=canvasPoint(event),moveAxis=xHeld&&!spaceHeld;if(!drag&&!spaceHeld&&!xHeld&&previewGuides?.begin(event))return;
      let target=targetRecord(moveTarget);
      if(moveAxis&&(!target||!contains(target,point))){const hit=availableTargets().sort((a,b)=>{const order=item=>item.key==='onion'?-1000:item.key==='base'?0:Number(document.getElementById('layerOrder'+item.slot)?.value)||0;return order(b)-order(a)}).find(item=>contains(item,point));if(hit)target=chooseTarget(hit.key,false,!moveTargets.has(hit.key));}
      if(moveAxis&&target&&contains(target,point))drag={kind:'axis',pointer:event.pointerId,startX:event.clientX,startY:event.clientY,targets:selectedTargets().map(item=>({target:item,axisX:item.sprite.axisX,axisY:item.sprite.axisY}))};
      else drag={kind:'pan',pointer:event.pointerId,startX:event.clientX,startY:event.clientY,viewX:viewOffsetX,viewY:viewOffsetY};
      canvas.setPointerCapture(event.pointerId);canvas.style.cursor=drag.kind==='axis'?'grabbing':'move';
    };
    canvas.onpointermove=event=>{
      lastPointerPoint=canvasPoint(event);if(previewGuides?.active()){previewGuides.move(event);return}if(!drag){const target=targetRecord(moveTarget),guide=!xHeld&&!spaceHeld&&previewGuides?.hit(event);canvas.style.cursor=guide==='x'?'ew-resize':guide==='y'?'ns-resize':xHeld&&target&&contains(target,lastPointerPoint)?'grab':xHeld?'crosshair':spaceHeld?'grab':'move';return}
      if(event.pointerId!==drag.pointer)return;
      if(drag.kind==='pan')setViewOffset(drag.viewX+event.clientX-drag.startX,drag.viewY+event.clientY-drag.startY,false);
      else for(const item of drag.targets)stageAxis(item.target,item.axisX-(event.clientX-drag.startX)/zoomScale,item.axisY-(event.clientY-drag.startY)/zoomScale,false);
    };
    const endDrag=event=>{if(!drag||event.pointerId!==drag.pointer)return;const current=drag,wasAxis=current.kind==='axis';drag=null;if(wasAxis)for(const item of current.targets)stageAxis(item.target,item.target.sprite.axisX,item.target.sprite.axisY,true);canvas.style.cursor=xHeld?'grab':'move';saveViewState({axisMoveTarget:moveTarget,axisMoveTargets:[...moveTargets],showTargetBounds});};
    canvas.onpointerup=event=>{if(!previewGuides?.end(event))endDrag(event)};canvas.onpointercancel=event=>{if(!previewGuides?.end(event,true))endDrag(event)};if(previewGuides){const doubleClick=canvas.ondblclick;canvas.ondblclick=event=>{if(!spaceHeld&&!xHeld&&previewGuides.hit(event)){event.preventDefault();return}doubleClick(event)}};
    addEventListener('message',event=>{const message=event.data;if(message.type==='browserControl'&&message.control?.id==='axisMoveTarget')queueMicrotask(()=>chooseTarget(String(message.control.value||'base'),true,false));if(message.type==='browserControl'&&message.control?.id==='axisMoveTargets')queueMicrotask(()=>{const values=Array.isArray(message.control.value)?message.control.value.map(String):[];moveTargets=new Set(values);if(!moveTargets.has(moveTarget))moveTarget=values[0]||'base';syncStatus();redraw()});if(message.type==='image'||message.type==='axesApplied'||message.type==='axesAutoSaved')queueMicrotask(syncStatus)});
    syncStatus();
  })();`;
  const sffEditorAccessibilityClientPatch = `(()=>{
    const sffEditorAccessibilityReason=()=>model.sprites.length?'Select a sprite before using this control.':'This SFF contains no sprites yet. Add a sprite first.';
    const setEditorAvailability=(control,available,enabledTitle='',disabledReason='')=>{if(!control)return;if(control.dataset.enabledTitle===undefined)control.dataset.enabledTitle=enabledTitle||control.title||'';control.disabled=!available;control.title=available?control.dataset.enabledTitle:(disabledReason||sffEditorAccessibilityReason());control.setAttribute('aria-disabled',String(!available))};
    function decorateSffList(root,selector){const items=[...root.querySelectorAll(selector)];for(const item of items){item.setAttribute('role','option');item.setAttribute('aria-current',item.classList.contains('selected')?'true':'false');item.setAttribute('aria-selected',String(item.classList.contains('marked')))}return items}
    function showSffListEmpty(root,message){let empty=root.querySelector('.empty');if(!empty){empty=document.createElement('div');empty.className='empty';root.append(empty)}empty.setAttribute('role','status');empty.textContent=message}
    const priorRenderGroupsAccessibility=renderGroups;renderGroups=()=>{priorRenderGroupsAccessibility();const items=decorateSffList(groupsEl,'button.group');if(!items.length)showSffListEmpty(groupsEl,document.getElementById('groupSearch').value.trim()?'No sprite groups match the current filter. Clear or change the group filter.':'This SFF contains no sprite groups yet. Use Add Sprites to begin.')};
    spritesEl.addEventListener('keydown',event=>{
      const card=event.target.closest?.('button.sprite[data-sprite-physical]');
      if(!card||event.defaultPrevented||event.isComposing||event.altKey)return;
      const list=visibleSpriteList(),at=list.findIndex(item=>item.index===Number(card.dataset.spritePhysical));
      if(at<0)return;
      const key=event.key, direction=key==='ArrowDown'||key==='ArrowRight'?1:key==='ArrowUp'||key==='ArrowLeft'?-1:0;
      const next=key==='Home'?0:key==='End'?list.length-1:Math.max(0,Math.min(list.length-1,at+direction));
      if(key!==' '&&(!direction&&key!=='Home'&&key!=='End'||event.ctrlKey||event.metaKey))return;
      event.preventDefault();event.stopPropagation();
      const target=key===' '?list[at]:list[next];
      const textList=inspectorNavigation?.textList();
      if(!textList&&!inspectorSpriteSelectionAllowed(target))return;
      if(key===' '){if(selectedIndices.has(target.index))selectedIndices.delete(target.index);else selectedIndices.add(target.index);spriteAnchor=target.index}
      else if(event.shiftKey){
        let anchor=list.findIndex(item=>item.index===spriteAnchor);if(anchor<0){anchor=at;spriteAnchor=list[at].index}
        for(let index=Math.min(anchor,next);index<=Math.max(anchor,next);index++)selectedIndices.add(list[index].index)
      }else if(!textList)spriteAnchor=target.index;
      if(textList){
        inspectorNavigation.highlightSprite(target);
        if(key===' '||event.shiftKey){saveViewState();renderSprites()}
      }else selectSprite(target);
      spritesEl.querySelector('[data-sprite-physical="'+target.index+'"]')?.focus();
    });
    const priorRenderSpritesAccessibility=renderSprites;renderSprites=()=>{priorRenderSpritesAccessibility();const items=decorateSffList(spritesEl,'button.sprite');
      if(!model.transfer&&inspectorNavigation?.showing('spriteExplorerPanel'))for(const item of items){
        item.setAttribute('aria-haspopup','menu');item.setAttribute('aria-keyshortcuts',inspectorNavigation.textList()?'Enter Shift+F10 ContextMenu':'Shift+F10 ContextMenu');
      }
      if(!items.length){const hasSprites=model.sprites.length>0,hasFilter=document.getElementById('spriteSearch').value.trim()||document.getElementById('reviewFilter').value!=='all';showSffListEmpty(spritesEl,!hasSprites?'This SFF contains no sprites yet. Use Add Sprites to begin.':hasFilter?'No sprites match the current search and review filters. Clear or change the filters.':'Choose a sprite group or category to list its sprites.')}syncSffEditorSelectionAvailability()};
    function syncSffEditorSelectionAvailability(){const hasSelection=Boolean(selected),list=hasSelection?visibleSpriteList():[],position=hasSelection?list.findIndex(item=>item.index===selected.index):-1,hiddenReason=hasSelection&&position<0?'The selected sprite is hidden by the current filters. Clear or change the filters.':'';setEditorAvailability(document.getElementById('previous'),hasSelection&&position>0,'Select the previous visible sprite',hiddenReason||(hasSelection?'Already at the first visible sprite.':''));setEditorAvailability(document.getElementById('next'),hasSelection&&position>=0&&position<list.length-1,'Select the next visible sprite',hiddenReason||(hasSelection?'Already at the last visible sprite.':''));for(const id of ['fit','customSpriteName','axisXInput','axisYInput','axisLeft','axisRight','axisUp','axisDown','reviewFavorite','reviewApproved','reviewAxis','reviewClassification','reviewLayer','reviewArchive','reviewNote','saveReview','clearReview','pinCurrent'])setEditorAvailability(document.getElementById(id),hasSelection);}
    const priorSelectSpriteAccessibility=selectSprite;selectSprite=(...args)=>{const result=priorSelectSpriteAccessibility(...args);syncSffEditorSelectionAvailability();return result};
    for(const id of ['activeMoveTargetChip','axisSaveStatus','paletteInfo','paletteStatus','paletteAudit','masterStatus','moveTargetStatus','layerStatus','spriteReferenceStatus','animationStatus','paletteWorkflowStatus','viewOrganizationStatus','userPaletteStatus','previewPaletteStatus','stagedPaletteStatus','axisValues','onionReadout','zoomValue']){const region=document.getElementById(id);if(!region)continue;region.setAttribute('role','status');region.setAttribute('aria-live','polite')}
    const zoomControl=document.getElementById('zoom');if(zoomControl){zoomControl.setAttribute('aria-label','Sprite preview zoom');zoomControl.setAttribute('aria-describedby','zoomValue')}
    document.getElementById('details')?.setAttribute('aria-label','Selected sprite details');document.getElementById('refs')?.setAttribute('aria-label','AIR references using the selected sprite');
    renderGroups();renderSprites();syncSffEditorSelectionAvailability();
  })();`;
  const spriteStripClientPatch=reviewData.transfer?'':`
    const spriteContextRoutes={
      current:()=>selected,
      present(action,sprite){
        if(action==='mark')return {checked:Boolean(sprite&&selectedIndices.has(sprite.index))};
        if(action==='movement')return {label:globalThis.ikemenSffPreviewMode===false?'Move sprite / layer\u2026':'Preview layers / Find Similar\u2026'};
      },
      reason(action,sprite){
        if(document.body.inert)return 'Wait for the current SFF action to finish.';
        if(action==='movement'&&sprite?.index===selected?.index)return '';
        if((action==='visible'||action==='invert')&&!visibleSpriteList().length)return 'There are no visible sprites to mark.';
        if(action==='air'&&!selectedIndices.size)return 'Mark one or more sprites before opening AIR creation.';
        if(!['add','visible','invert','air'].includes(action)&&!sprite)return 'Select an exact physical sprite first.';
        if(['mark','visible','invert'].includes(action))return '';
        if(!globalThis.ikemenSffBindingCanChange(false)||globalThis.ikemenCanLeaveAsset?.()===false)
          return 'Save or revert pending SFF Viewer edits before opening this sprite action.';
        return '';
      },
      prepare(action,sprite){
        if(!sprite||selected?.index===sprite.index||['delete','air','mark','visible','invert'].includes(action))return '';
        const target=model.sprites[sprite.index];
        if(!target||target.group!==sprite.group||target.number!==sprite.number)return 'The physical sprite changed. Reopen Sprite actions.';
        if(!inspectorSpriteSelectionAllowed(target))return 'Save or revert pending edits before choosing another sprite.';
        selectSprite(target);
        return selected?.index===target.index?'':'The selected sprite changed. Reopen Sprite actions.';
      },
      activate(action,context,restoreFocus){
        if(action==='delete')return requestSpriteDeletion(context.sprite);
        if(action==='mark'){toggleItems([context.sprite]);restoreFocus();return;}
        if(action==='movement')return canvas.oncontextmenu?.({clientX:context.x,clientY:context.y,preventDefault(){}});
        const element={uses:'viewSpriteUses',air:'makeAirFromMarked',visible:'markVisibleSprites',invert:'invertVisibleSprites'}[action];
        if(element){
          document.getElementById(element).click();
          if(action==='visible'||action==='invert')restoreFocus();
          return;
        }
        const quick={add:'addSprites',replace:'changeImage',duplicate:'duplicateSprite',editor:'openImageEditor',shader:'shaderPreview'}[action];
        document.querySelector('[data-sff-quick-action="'+quick+'"]')?.click();
      },
      report:message=>{error.textContent=message;}
    };
    globalThis.ikemenOpenSffSpriteContext=${require('./sff_sprite_context').clientScript()};
    canvas.setAttribute('aria-keyshortcuts','Shift+F10 ContextMenu');
    canvas.title='Right-click for Sprite actions. Shift+right-click for movement and layers.';
    canvas.addEventListener('contextmenu',event=>{
      if(event.shiftKey)return;
      event.preventDefault();
      event.stopImmediatePropagation();
      globalThis.ikemenOpenSffSpriteContext(canvas,event);
    },true);
    canvas.addEventListener('keydown',event=>{
      if(event.key!=='ContextMenu'&&!(event.shiftKey&&event.key==='F10'))return;
      event.preventDefault();
      event.stopImmediatePropagation();
      globalThis.ikemenOpenSffSpriteContext(canvas);
    },true);
    globalThis.ikemenSffCanvasTitle=${require('./sff_canvas_actions').clientScript()};
    ${reviewData.transfer?'':require('./utility_strip').clientScript()}
    ${reviewData.transfer?'':`
  const viewerStatus=(${require('./viewer_status_row').install.toString()})(canvas,()=>({
    camera:{x:viewOffsetX,y:viewOffsetY,zoom:zoomScale},
    version:'SFF '+model.version,
    versionTitle:'SFF header version '+model.headerVersion,
    identity:selected?'Sprite '+selected.group+','+selected.number+' · #'+selected.index:'No sprite',
    context:model.statusContext?.label||'',
    contextTitle:model.statusContext?.title||'',guides:previewGuides?.state()
  }),${require('./viewer_status_row').worldPosition.toString()});
  addEventListener('message',event=>{
    const message=event.data;
    if(message.type==='sffStatusContext'&&message.bindingGeneration===model.bindingGeneration&&message.sourceFingerprint===model.sourceFingerprint){
      model.statusContext=message.context;viewerStatus?.update();
    }
  });
  const statusRedraw=redraw;
  redraw=()=>{statusRedraw();viewerStatus?.update()};
`}
    ${require('./sff_sprite_strip').clientScript()}
    spriteThumbnailStrip=installSffSpriteStrip({
      rowsFor:sprite=>byGroup.get(sprite?.group)||[],
      selectedSprite:()=>selected,
      shown:model.retainedState?.thumbnailStripVisible!==false,
      select(sprite){
        if(document.body.inert||!globalThis.ikemenSffBindingCanChange(false)||globalThis.ikemenCanLeaveAsset?.()===false)
          return 'Save or revert pending edits before choosing another sprite from the strip.';
        if(selected?.group!==sprite.group||!byGroup.get(sprite.group)?.includes(sprite))
          return 'This sprite is no longer in the current group.';
        selectedIndices.clear();selectedIndices.add(sprite.index);spriteAnchor=sprite.index;selectSprite(sprite);
        return '';
      },
      loadThumbnail(img,sprite){
        const paletteIndex=effectivePalette(sprite),key=thumbnailKey(sprite.index,paletteIndex);
        img.dataset.thumbnailKey=key;
        if(thumbnailCache.has(key))showThumbnailResult(false,key,thumbnailCache.get(key));
        else queueThumbnail(false,{index:sprite.index,paletteIndex});
      },
      setShown(shown){vscode.postMessage({type:'sffThumbnailStripChanged',shown,bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint});}
    });
    const installRowContext=(list,selector,indexOf,active,fallback)=>{
      const open=(event,keyboard)=>{
        if(!active())return;
        const anchor=event.target.closest(selector);
        if(!anchor||!list.contains(anchor)||(keyboard&&event.target!==anchor))return;
        const index=indexOf(anchor),sprite=model.sprites[index];
        if(!sprite||sprite.index!==index)return;
        event.preventDefault();
        event.stopPropagation();
        globalThis.ikemenOpenSffSpriteContext(anchor,keyboard?undefined:event,{
          sprite,fallback,
          findAnchor:()=>active()?[...list.querySelectorAll(selector)].find(node=>indexOf(node)===index):null
        });
      };
      list.addEventListener('contextmenu',event=>open(event,false));
      list.addEventListener('keydown',event=>{
        if(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10'))open(event,true);
      });
    };
    const stripList=document.getElementById('sffStripList');
    installRowContext(stripList,'button[data-physical]',node=>Number(node.dataset.physical),()=>!stripList.hidden,
      ()=>document.getElementById('sffStripToggle'));
    installRowContext(spritesEl,'button[data-sprite-physical]',node=>Number(node.dataset.spritePhysical),
      ()=>inspectorNavigation?.showing('spriteExplorerPanel')===true,
      ()=>visibility.right1?document.getElementById('sffInspectorSection'):canvas);
    window.addEventListener('message',({data})=>{
      if(data?.type==='sffThumbnailStripVisibility'&&typeof data.shown==='boolean'&&
          data.bindingGeneration===model.bindingGeneration&&data.sourceFingerprint===model.sourceFingerprint)spriteThumbnailStrip?.apply(data.shown);
    });
  `;
  const experience = reviewData.experience || workspaceExperience('sff', 'learning');
  return (reviewData.transfer ? page : require('./sff_header').install(page, token, reviewData.workspaceDestinations))
    .replace('<button id="saveSpriteName" class="tool">Save Custom Name</button>','')
    .replace('The optional profile name comes from the selected project numbering profile. Custom names are independent and stored in external project metadata.','Leave this field to use Auto Save, or use the header Save when Auto Save is off. The optional profile name comes from the selected project numbering profile. Custom names are independent and stored in external project metadata.')
    .replace("const removePaletteSourcesButton", "paletteLibrary.id='paletteBuildSources';const removePaletteSourcesButton")
    .replace("window.addEventListener('message',e=>{const m=e.data;if(m.type!=='userPaletteList')return;", "userLibrary.id='paletteUserSaves';window.addEventListener('message',e=>{const m=e.data;if(m.type!=='userPaletteList')return;")
    .replace("function previewStatus(){", "previewPrefs.id='palettePreviewDefaults';function previewStatus(){")
    .replace('<button class="tool pane-toggle" data-pane="left1" title="Show or hide sprite groups">Groups</button>', '<button class="tool pane-toggle" data-pane="left1" title="Show or hide compact sprite controls">Sprite Controls</button>')
    .replace('<button class="tool pane-toggle" data-pane="left2" title="Show or hide sprite list">Sprites</button>', '')
    .replace('<button class="tab" data-panel="referencesPanel">Animations</button>', tab => tab + (reviewData.transfer ? '' : '<button class="tab" data-panel="spriteBrowserPanel">Sprite Browser</button>'))
    .replace('<button class="tab" data-panel="palettePanel">Palettes</button>', (reviewData.transfer?'':'<button class="tab" data-panel="palettePanel">Palettes</button><button class="tab" data-panel="paletteCatalogPanel">Palette Browser</button>')+'<button id="openPaletteWorkshop" class="tool" type="button" data-ikemen-destination="palette" title="Open the canonical Palette Workshop">Palette Workshop…</button>')
    .replace("for(const tab of document.querySelectorAll('.tab'))tab.onclick=", "document.getElementById('openPaletteWorkshop').onclick=()=>{if(globalThis.ikemakerSffDestination)globalThis.ikemakerSffDestination.request('paletteWorkshop');else vscode.postMessage({type:'command',command:'ikemen.palette.openWorkspace'});};for(const tab of document.querySelectorAll('.tab'))tab.onclick=")
    .replace("if(item)selectSprite(item);else if(matches.length>1)error.textContent='This group,index occurs '+matches.length+' times. Choose the exact physical sprite in the list.'});vscode.postMessage", "if(item)selectSprite(item);else if(matches.length>1)error.textContent='This group,index occurs '+matches.length+' times. Choose the exact physical sprite in the list.'}});vscode.postMessage")
    .replace("function selectSprite(s,restoredZoom){selected=s;", "function selectSprite(s,restoredZoom,publishSelection=true){const selectionChanged=!selected||selected.index!==s.index;const unfinished=globalThis.ikemenSffUnfinishedFields?.()||[];if(selected&&selectionChanged){if(unfinished.length){globalThis.ikemenSffWarnUnfinishedFields();return false}if(model.transfer)stageSpriteName();if(model.autoSave&&dirtyAxes.size)globalThis.ikemenFlushAxisSave?.();}if(selectionChanged){if(followSpritePalette){colorHistory.clear();previewPaletteIndex=null;importedPaletteColors=null;inspectorPaletteEditing=false;}pendingPaletteData=null;inspectorPaletteReady=Boolean(importedPaletteColors);if(!importedPaletteColors){displayedPaletteColors=null;document.getElementById('paletteGrid')?.replaceChildren();}document.getElementById('paletteInfo').textContent=[5,8].includes(Number(s.colorDepth))?'Loading the sprite palette…':'Direct-color sprite; no indexed palette.';thumbnailCache.clear();animationImageCache.clear();}selected=s;")
    .replace("document.getElementById('axisYInput').value=s.axisY;details.innerHTML=", "document.getElementById('axisYInput').value=s.axisY;for(const [field,value] of unfinished)field.value=value;details.innerHTML=")
    .replace("vscode.postMessage({type:'sffSelection',selected:physical(s),marked,anchor:physical(anchorSprite)})}", "if(publishSelection)vscode.postMessage({type:'sffSelection',selected:physical(s),marked,anchor:physical(anchorSprite)})}")
    .replace("if(item)selectSprite(item);else if(matches.length>1)error.textContent=", "if(item)selectSprite(item,undefined,!['sffBrowser','paletteWorkshop'].includes(message.origin));else if(matches.length>1)error.textContent=")
    .replace("saveViewState();image=null;onionImage=null;error.textContent='';", "saveViewState();if(selectionChanged){image=null;onionImage=null;}error.textContent='';")
    .replace("updateSpriteCamera(s,restoredZoom,true);", "updateSpriteCamera(s,restoredZoom,selectionChanged);")
    .replace("if(restored&&selected?.index!==restored.index)selectSprite(restored);", "")
    .replace("else if(m.type==='image'&&selected){", "else if(m.type==='image'&&selected&&(m.layerSlot||(m.onionFor!==null&&m.onionFor!==undefined))){")
    .replace("item.name+(item.exact?'':' · '+item.unplacedRowIds.length+' new/unplaced · '+item.unresolvedCount+' stale')", "item.name+(item.exact?'':' · '+(item.changedCount||0)+' changed · '+item.unplacedRowIds.length+' new/unplaced · '+item.unresolvedCount+' stale')")
    .replace("if(event.data.type==='viewOrganizations'){viewOrganizations=", "if(event.data.type==='viewOrganizations'){if(Array.isArray(event.data.value?.rows))for(const row of event.data.value.rows){const sprite=model.sprites[row.physicalIndex];if(sprite)sprite.rowId=row.rowId;}viewOrganizations=")
    .replace("const unplaced=item?.unplacedRowIds?.length||0,stale=item?.unresolvedCount||0;status.textContent=", "const unplaced=item?.unplacedRowIds?.length||0,stale=item?.unresolvedCount||0,changed=item?.changedCount||0;status.textContent=")
    .replace("+(unplaced?unplaced+' new/unplaced sprite(s). ':'')+(stale?stale+' stale saved row(s) need review. ':'')+'Viewer metadata only", "+(changed?changed+' changed sprite(s) kept their saved positions. ':'')+(unplaced?unplaced+' new/unplaced sprite(s). ':'')+(stale?stale+' stale saved row(s) need review. ':'')+'Viewer metadata only")
    .replace("handle.tabIndex=0;handle.setAttribute('role','button');handle.setAttribute('aria-label','Move '+s.group+','+s.number+' in the draft view order');", "handle.tabIndex=-1;handle.setAttribute('aria-hidden','true');card.setAttribute('aria-label','Sprite '+s.group+','+s.number+'. Alt plus Up or Down moves it in the draft view order.');")
    .replace("handle.onkeydown=event=>{if(event.key==='Escape'){cancel();return}if(event.key==='ArrowUp'||event.key==='ArrowDown'){event.preventDefault();event.stopPropagation();customMove(s.rowId,event.key==='ArrowUp'?-1:1)}};card.prepend(handle)", "card.onkeydown=event=>{if(event.key==='Escape'){cancel();return}if(event.altKey&&(event.key==='ArrowUp'||event.key==='ArrowDown')){event.preventDefault();event.stopPropagation();customMove(s.rowId,event.key==='ArrowUp'?-1:1)}};card.prepend(handle)")
    .replace("if(!target||moving.has(target)||!moveViewBlock(rowId,target,delta<0?'before':'after'))return;viewOrganizationStatus();renderSprites()}", "if(!target||moving.has(target)||!moveViewBlock(rowId,target,delta<0?'before':'after'))return;viewOrganizationStatus();renderSprites();{const moved=[...document.querySelectorAll('.sprite[data-row-id]')].find(item=>item.dataset.rowId===rowId);moved?.focus();const position=customOrder.indexOf(rowId)+1;document.getElementById('viewOrganizationStatus').textContent='Moved sprite to position '+position+' of '+customOrder.length+'. Draft only; physical SFF order is unchanged.'}}")
    .replace("viewOrderDirty=true;viewOrganizationStatus();renderSprites()};handle.onpointercancel", "viewOrderDirty=true;viewOrganizationStatus();renderSprites();{const moved=[...document.querySelectorAll('.sprite[data-row-id]')].find(item=>item.dataset.rowId===s.rowId);moved?.focus();const position=customOrder.indexOf(s.rowId)+1;document.getElementById('viewOrganizationStatus').textContent='Moved sprite to position '+position+' of '+customOrder.length+'. Draft only; physical SFF order is unchanged.'}};handle.onpointercancel")
    .replace("'Drag at least 8 pixels, or use Up/Down while focused. This changes only the draft view order.'", "'Drag at least 8 pixels. Focus the sprite row and use Alt+Up or Alt+Down for keyboard movement. This changes only the draft view order.'")
    .replace("let pointer=null,startX=0,startY=0,armed=false;const cancel=()=>{pointer=null;armed=false;handle.classList.remove('dragging');clearViewDropMarkers()}", `let pointer=null,startX=0,startY=0,armed=false,edgeScrollFrame=0,edgeScrollStep=0,edgeScrollContainer=spritesEl;const edgeVelocity=(${require('./view_list_move').edgeScrollVelocity.toString()});const viewOrderScrollContainer=()=>{for(let node=spritesEl;node&&node!==document.body;node=node.parentElement){const overflow=getComputedStyle(node).overflowY;if(/^(auto|scroll)$/.test(overflow)&&node.scrollHeight>node.clientHeight)return node}return spritesEl};const edgeScrollTick=()=>{edgeScrollFrame=0;if(pointer===null||!armed||!edgeScrollStep)return;edgeScrollContainer.scrollBy({top:edgeScrollStep});edgeScrollFrame=requestAnimationFrame(edgeScrollTick)};const cancel=()=>{pointer=null;armed=false;edgeScrollStep=0;if(edgeScrollFrame)cancelAnimationFrame(edgeScrollFrame);edgeScrollFrame=0;handle.classList.remove('dragging');clearViewDropMarkers()}`)
    .replace("const bounds=spritesEl.getBoundingClientRect();if(event.clientY<bounds.top+32)spritesEl.scrollBy({top:-24});else if(event.clientY>bounds.bottom-32)spritesEl.scrollBy({top:24});const target=", "edgeScrollContainer=viewOrderScrollContainer();const bounds=edgeScrollContainer.getBoundingClientRect();edgeScrollStep=edgeVelocity(event.clientY,bounds.top,bounds.bottom);if(edgeScrollStep&&!edgeScrollFrame)edgeScrollFrame=requestAnimationFrame(edgeScrollTick);const target=")
    .replace("vscode.postMessage({type:'viewerNavigationReady'});</script>", organizationClientPatch+viewListMovementClientPatch+axisAutoSaveClientPatch+axisDragClientPatch+require('./sff_onion_alignment').clientScript()+require('./sff_sprite_matching_client').clientScript()+require('./sff_sprite_transforms_client').clientScript()+require('./sff_preview_layers').clientScript()+sffEditorAccessibilityClientPatch+spriteStripClientPatch+"vscode.postMessage({type:'viewerNavigationReady'});</script>")
    .replace("if(m.layerSlot&&m.layerFor===selected.index){layerImages.set", "if(m.layerSlot&&m.layerFor===selected.index&&layerSprites.get(m.layerSlot)?.index===m.physicalIndex){layerImages.set")
    .replace("else if(m.onionFor===selected.index){onionImage=img", "else if(m.onionFor===selected.index&&onionSprite?.index===m.physicalIndex){onionImage=img")
    .replace('<button id="saveSff" class="tool"', '<button class="tool action" data-command="zss.openPalFxEditor">Open PalFX Editor</button><button id="saveSff" class="tool"')
    .replace('<button class="tab" data-panel="reviewPanel">', '<button class="tab" data-ikemen-destination="review" data-panel="reviewPanel">')
    .replace('<button class="tab" data-panel="displayPanel">', '<button class="tab" data-ikemen-destination="display" data-panel="displayPanel">')
    .replace('<button class="tab" data-panel="layersPanel">', '<button class="tab" data-ikemen-destination="layers" data-panel="layersPanel">')
    .replace('<button class="tab" data-panel="referencesPanel">', '<button class="tab" data-ikemen-destination="air" data-panel="referencesPanel">')
    .replace("refs.textContent='';const title=document.createElement('b');", "const useCount=model.airUses.filter(use=>use.group===s.group&&use.number===s.number).length,usesAssigned=model.airUseCoverage==='assigned';document.getElementById('spriteReferenceStatus').textContent=(usesAssigned?useCount+' exact AIR frame use(s)':useCount?useCount+' observed AIR frame use(s) · partial coverage':model.airUseCoverage==='partial'?'AIR uses unknown · partial coverage':'AIR uses unknown')+(model.airUseCoverage==='unknown'&&model.airCoverageIssue?' · '+model.airCoverageIssue:'')+(model.airUsesIncludeUnsaved?' · includes unsaved AIR editor text':'');refs.textContent='';const title=document.createElement('b');")
    .replace('<b>Project Palette Library</b>', '<b>Add Palette(s) from Project Library</b>')
    .replace('id="paletteLibrarySelect" style=', 'id="paletteLibrarySelect" multiple size="6" title="Select one or more palettes. Ctrl-click selects individual files; Shift-click selects a range." style=')
    .replace('Stage as New Palette…', 'Add / Insert Palettes…')
    .replace("document.getElementById('stageLibraryPalette').onclick=()=>vscode.postMessage({type:'stageLibraryPalette',file:document.getElementById('paletteLibrarySelect').value});", "document.getElementById('stageLibraryPalette').onclick=()=>vscode.postMessage({type:'stagePaletteBatch',files:[...document.getElementById('paletteLibrarySelect').selectedOptions].map(option=>option.value).filter(Boolean),paletteIndex:Number(document.getElementById('paletteSelect').value)});")
    .replace("vscode.postMessage({type:'paletteLibrary'});", "const paletteOrderTools=document.createElement('div');paletteOrderTools.className='palette-toolbar';paletteOrderTools.innerHTML='<button id=\"paletteMoveUp\" class=\"tool\">Move Selected Up</button><button id=\"paletteMoveDown\" class=\"tool\">Move Selected Down</button><span class=\"muted\">List order becomes injection order.</span>';document.getElementById('paletteLibrarySelect').after(paletteOrderTools);function movePaletteOptions(direction){const select=document.getElementById('paletteLibrarySelect'),items=[...select.options],ordered=direction<0?items:items.reverse();for(const option of ordered){if(!option.selected)continue;const sibling=direction<0?option.previousElementSibling:option.nextElementSibling;if(sibling&&!sibling.selected)select.insertBefore(option,direction<0?sibling:sibling.nextElementSibling)}}document.getElementById('paletteMoveUp').onclick=()=>movePaletteOptions(-1);document.getElementById('paletteMoveDown').onclick=()=>movePaletteOptions(1);vscode.postMessage({type:'paletteLibrary'});")
    .replace('function movePaletteOptions(direction){const select=document.getElementById(\'paletteLibrarySelect\'),items=[...select.options],ordered=direction<0?items:items.reverse();for(const option of ordered){if(!option.selected)continue;const sibling=direction<0?option.previousElementSibling:option.nextElementSibling;if(sibling&&!sibling.selected)select.insertBefore(option,direction<0?sibling:sibling.nextElementSibling)}}', `function movePaletteOptions(direction){return (${reorderPaletteOptions.toString()})(document.getElementById('paletteLibrarySelect'),direction)}`)
    .replace("vscode.postMessage({type:'userPaletteLibrary'});", "const paletteWorkflowStatus=document.createElement('div');paletteWorkflowStatus.id='paletteWorkflowStatus';paletteWorkflowStatus.className='status-list muted';const finishPaletteBuild=document.createElement('button');finishPaletteBuild.className='action sff-action';finishPaletteBuild.textContent='Finish Reviewed Build…';finishPaletteBuild.title='Build the staged palette plan through the reviewed SprMaker2 workflow. The active SFF is not silently replaced.';finishPaletteBuild.onclick=()=>vscode.postMessage({type:'command',command:'ikemen.palettePlayer.finishStaged'});const palettePanel=document.getElementById('palettePanel');palettePanel.prepend(finishPaletteBuild);palettePanel.prepend(paletteWorkflowStatus);addEventListener('message',event=>{const m=event.data;if(m.type!=='paletteLibraryList')return;const count=(m.staged||[]).length;paletteWorkflowStatus.textContent='Active target: '+model.fullPath+' · Embedded/saved palettes: '+model.palettes.length+' · Staged plan: '+count+(count?' · Build required; active SFF unchanged':' · No build pending');finishPaletteBuild.disabled=!count});vscode.postMessage({type:'userPaletteLibrary'});")
    .replace('Folders may contain any number of child variants.', '<b>Add or insert:</b> select one or more palettes, then choose Append or Insert Before. The complete batch is reviewed and staged atomically; Replace remains a separate operation. Use Review Staged before the rebuild. Folders may contain any number of child variants.')
    .replace('title="Open the shared Creator for one sprite, a batch, a folder, GIF frames, or PSD-derived images; SprMake2 can build the reviewed result">＋ Add Sprites…', 'title="Choose sprites to add to this SFF">＋ Add Sprites…')
    .replace('title="Duplicate the current sprite in the reviewed build plan">▣ Duplicate in Plan', 'title="Duplicate the current sprite directly in this SFF">▣ Duplicate')
    .replace('title="Replace the current sprite source image in the reviewed build plan">Replace Plan Image', 'title="Choose a replacement image for the current sprite">Replace Image…')
    .replace("globalThis.ikemenCanLeaveAsset=()=>{if(dirtyAxes.size)return false;", "globalThis.ikemenCanLeaveAsset=()=>{if(dirtyAxes.size){if(model.autoSave)globalThis.ikemenFlushAxisSave?.();return false;}")
    .replace("vscode.postMessage({type:'viewerNavigationReady'});", "addEventListener('message',event=>{const destination=event.data?.reference?.destination;if(destination){document.querySelector('[data-ikemen-destination=\"'+destination+'\"]')?.click();if(destination==='palette'&&!document.getElementById('paletteWorkspaceHeading')){const heading=document.createElement('div');heading.id='paletteWorkspaceHeading';heading.innerHTML='<h2>Palette Workspace</h2><p class=\"muted\">Preview, add or insert, replace, edit colors, export, and manage libraries without leaving this workspace.</p>';document.getElementById('palettePanel').prepend(heading)}}});vscode.postMessage({type:'viewerNavigationReady'});")
    .replace('class="action sff-action" data-action="axisOffset"', 'class="action sff-action" id="axisOffset" data-action="axisOffset"').replace(
    '<button class="action" data-command="sff.generateBuildFiles">Rebuild through SprMaker2…</button>',
    '<button class="action sff-action" data-action="cropArchive" title="Crop transparent borders for the current sprite, current group, or every sprite through the authoritative SprMaker2 workflow">Crop SFF…</button><button class="action" data-command="sff.generateBuildFiles">Rebuild through SprMaker2…</button>'
  ).replace('<button class="action sff-action" data-action="alignmentTool">Alignment tool…</button>', '<button class="action sff-action" data-action="alignmentTool">Alignment tool…</button><button hidden class="sff-action" data-action="autoAxis" title="Open the automatic-axis suggestion workflow"></button>').replace('<button class="tool sff-action" data-action="deleteGroup" title="Delete a group of sprites through the reviewed legacy manifest plan">Delete Group</button>', '<button class="tool sff-action" data-action="deleteGroup" title="Delete every sprite in the current group directly from this SFF">Delete Group</button><button hidden class="sff-action" data-action="deleteGroupManifest" title="Delete a group through the explicitly selected legacy SprMaker2 manifest"></button>').replaceAll("selectedIndices:[...selectedIndices],group:selected&&selected.group", "selectedIndices:[...selectedIndices],visibleIndices:visibleSpriteList().map(s=>s.index),group:selected&&selected.group").replace("const from=list.findIndex(item=>item.index===spriteAnchor),to=list.findIndex(item=>item.index===s.index);if(from>=0&&to>=0)for(let at=Math.min(from,to);at<=Math.max(from,to);at++)selectedIndices.add(list[at].index)", "const visible=visibleSpriteList(),from=visible.findIndex(item=>item.index===spriteAnchor),to=visible.findIndex(item=>item.index===s.index);if(from>=0&&to>=0)for(let at=Math.min(from,to);at<=Math.max(from,to);at++)selectedIndices.add(visible[at].index)").replace('<details open><summary><b>Advanced sprite operations</b></summary>', '<details open><summary><b>Advanced sprite operations</b></summary><button class="action" data-command="ikemen.artistIntake.open">Artist intake / temporary SFF…</button><button class="action" data-command="sff.openAssembly">Assemble or replace between two SFFs…</button>').replace(
    '<h3 class="pane-title">SFF Workspace',
    `<details ${experience.guidanceOpen ? 'open' : ''}><summary><b>What am I editing?</b></summary><p class="muted"><b>${escapeHtml(experience.title)}.</b> ${escapeHtml(experience.guidance)}</p>${workflowHtml(workflowFor('sff', { sprites: sprites.length, palettes: palettes.length, unresolved: sprites.filter((sprite) => { const flags = ((reviewData.sprites || {})[sprite.group + ',' + sprite.number] || {}).flags || []; return ['axis', 'classification', 'layer', 'archive'].some((flag) => flags.includes(flag)); }).length }))}</details>${taskRecipesHtml('sff', experience)}${advancedActionBarHtml('sff', experience)}<h3 class="pane-title">SFF Workspace`
  ).replace('<button class="action" data-command="sff.openProjectBuildProfile">Open project build/animation profile</button>', '<button class="action" data-command="sff.openProjectBuildProfile">Open project build/animation profile</button><button class="action" data-command="sff.createProjectBuildProfile">Create custom build/animation profile</button><button class="action" data-command="sff.openGroupLog">Open SFF group log</button>').replace('<hr><b>Palette Setup Audit</b>', `${paletteSelectionHtml()}${paletteReferenceTrayHtml()}<hr><b>Palette Setup Audit</b>`).replace('</style>', `${paletteWorkshopStyles()}.sff-follow-palette{display:flex;align-items:center;gap:6px;margin:6px 0}.sff-follow-palette>input{width:auto!important;flex:0 0 auto;margin:0}${!reviewData.transfer?require('./sff_sprite_inspector').style()+projectExplorer.style():''}</style>`).replace('</script></body>', `${paletteSelectionClientScript(!reviewData.transfer)}${paletteReferenceTrayClientScript()}addEventListener('message',event=>{if(event.data.type!=='browserMultiControl')return;const c=event.data.control||{},el=document.getElementById(c.id);if(!el||!el.multiple)return;const values=new Set((c.values||[]).map(String));for(const option of el.options)option.selected=values.has(option.value);el.dispatchEvent(new Event('change',{bubbles:true}))});globalThis.ikemenCanLeaveAsset=()=>{if(dirtyAxes.size||pendingSpriteNames.size)return false;if(selected){const review=reviewFor(selected),flags=['Favorite','Approved','Axis','Classification','Layer','Archive'].filter(flag=>document.getElementById('review'+flag).checked).map(flag=>flag.toLowerCase()).sort();if(document.getElementById('reviewNote').value!==(review.note||'')||document.getElementById('customSpriteName').value!==(review.customName||'')||JSON.stringify(flags)!==JSON.stringify([...(review.flags||[])].sort()))return false;}saveViewState({previewPaletteIndex,importedPaletteColors});return true;};globalThis.ikemenCanRestoreNavigation=ref=>model.sprites.some(item=>item.index===ref.physicalIndex&&item.group===ref.group&&item.number===ref.number);globalThis.ikemenNavigationSelection=()=>selected?({physicalIndex:selected.index,group:selected.group,number:selected.number}):undefined;globalThis.ikemenComparisonCapture=()=>{if(!selected||!image)return;const mapped=paletteRemap?.image();try{if(mapped){suppressRemapRender=true;redraw()}return {physicalIndex:selected.index,group:selected.group,number:selected.number,media:canvas.toDataURL('image/png')}}finally{if(mapped){suppressRemapRender=false;redraw()}}};globalThis.ikemenSpriteLayout={hasLocalLayout:()=>!!paneBinding?.save(),read:()=>({panes:Object.fromEntries(Object.keys(visibility).map(id=>[id,{visible:visibility[id],width:widths[id]}]))}),apply:(layout,reset=false)=>{
    if(reset&&paneBinding){
      paneBinding.reset();
      drawerPreference.zone='right';
      drawerPreference.height=240;
      document.querySelector('#sffStripToggle[aria-expanded="false"]')?.click();
    }
    for(const id of Object.keys(visibility)){if(!layout.panes?.[id])continue;visibility[id]=layout.panes[id].visible!==false;widths[id]=Math.max(id==='right1'?40:170,Math.min(420,Number(layout.panes[id].width)||widthDefaults[id]));}applyLayout();}};${launchControlsClientScript()}${workflowClientScript()}${require('./asset_workspace').clientScript()}${paletteWorkshopClientScript(!reviewData.transfer)}${!reviewData.transfer?`;inspectorPalette=(${require('./sff_inspector_palette').mountPaletteInspector.toString()})(model.palettes,()=>({follow:followSpritePalette,editing:inspectorPaletteEditing,imported:importedPaletteColors!==null,ready:inspectorPaletteReady,attached:Boolean(selected&&[5,8].includes(Number(selected.colorDepth))&&model.palettes[selected.paletteIndex])}),changeFollowSpritePalette,()=>resetSpritePalettePreview(true),()=>!document.body.inert&&globalThis.ikemenSffBindingCanChange(false),${JSON.stringify(require('./sff_action_icons').paletteTools)},colorHistory,gridView,syncPaletteDraftSave);if(inspectorPaletteReady&&displayedPaletteColors)selectPaletteColor(selectedColorIndex);paletteRemap=(${require('./sff_palette_remap_preview').mountPaletteRemap.toString()})({model,button:document.getElementById('paletteRemap'),stage,currentSprite:()=>selected,conflict:()=>importedPaletteColors||inspectorPaletteEditing?'Save or reset the color draft first.':!followSpritePalette||selected&&effectivePalette(selected)!==selected.paletteIndex?'Use the selected sprite’s attached palette first.':'',request:entry=>vscode.postMessage({type:'paletteRemapPreview',sequence:entry.sequence,index:entry.sprite.index,group:entry.sprite.group,number:entry.sprite.number,source:entry.source,destination:entry.destination,bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint}),redraw});`+require('./sff_sprite_inspector').clientScript()+projectExplorer.clientScript(reviewData.projectExplorer || {rows:[],reason:'Choose the exact Character DEF first.'}):''}
${reviewData.transfer ? '' : `document.getElementById('palettePanel').insertAdjacentHTML('afterbegin',${JSON.stringify(selectablePalette.markup())});
${selectablePalette.client('model.bindingGeneration')};
document.getElementById('selectablePalette').insertAdjacentHTML('beforeend',${JSON.stringify(paletteControls.markup({}, { embedded: true }))});
${paletteControls.client('model.bindingGeneration')}`}</script>${reviewData.transfer ? '' : `<style>${paletteControls.style()}</style>`}</body>`).replace(/<style(?![^>]*\bnonce\s*=)(?=[\s>])/gi, `<style nonce="${token}"`);
}

async function applyAxisOffset(filename, archive, message) {
  const destination = await vscode.window.showQuickPick([
    { label: 'Directly update this SFF', description: 'Creates a timestamped backup before changing sprite headers.', mode: 'direct' },
    { label: 'Update a source manifest for SprMaker2', description: 'Changes manifest axes; rebuild the SFF afterward.', mode: 'manifest' }
  ], { title: 'Where should the axis offset be applied?' });
  if (!destination) return;
  const scope = await chooseSffBatchScope(archive, message, 'Apply the same axis offset to which sprites?', { allowDuplicateIdentities: destination.mode === 'direct' });
  if (!scope) return;
  const linkMode = await vscode.window.showQuickPick([
    { label: 'Only sprites in the reviewed scope', mode: 'scope' },
    { label: 'Include matching enabled layer banks', description: 'Apply one identical axis delta to each exact group + bank × 10000, same-index partner.', mode: 'linked' }
  ], { title: 'Should matching preview layers move with these sprites?' });
  if (!linkMode) return;
  const linked = linkMode.mode === 'linked' ? require('./linked_layer_axis').linkedAxisTargets(
    archive.sprites, scope.indices,
    require('./preview_layers_model').normalizePreviewLayers(require('./preview_layers_store').loadPreviewLayers(filename, 'sff', reviewStoreLocation(filename).root))
  ) : null;
  if (linked?.ambiguous.length) throw new Error(`Matching layer sprites are ambiguous: ${linked.ambiguous.slice(0, 5).join('; ')}. Resolve duplicate group/index identities before applying linked axes.`);
  const targetIndices = linked?.indices || scope.indices;
  const xText = await vscode.window.showInputBox({ title: 'Horizontal axis offset', prompt: 'Positive moves the axis right; negative moves it left.', value: '0', validateInput: (v) => /^-?\d+$/.test(v) ? undefined : 'Enter a whole number.' });
  if (xText === undefined) return;
  const yText = await vscode.window.showInputBox({ title: 'Vertical axis offset', prompt: 'Positive moves the axis down; negative moves it up.', value: '0', validateInput: (v) => /^-?\d+$/.test(v) ? undefined : 'Enter a whole number.' });
  if (yText === undefined) return;
  const dx = Number(xText), dy = Number(yText);
  const targets = targetIndices.map(index => archive.sprites[index]);
  const linkedDetail = linked ? ` ${linked.added} linked sprite(s) from opted-in layer(s) ${linked.layers.join(', ') || 'none'}; ${linked.missing.length} missing partner(s) skipped. ${linked.resolved.slice(0,20).map(item=>`${item.layer}: ${item.from} → ${item.to}${item.manual?' (mapped)':''}`).join('; ')}${linked.resolved.length>20?'; …':''}. The same delta preserves each partner’s existing relative axis alignment.` : '';
  const confirmation = await vscode.window.showWarningMessage(`Apply X ${dx >= 0 ? '+' : ''}${dx}, Y ${dy >= 0 ? '+' : ''}${dy} to ${targets.length} sprite(s)?`, { modal: true, detail: (destination.mode === 'direct' ? 'The SFF will be backed up before its sprite headers are updated.' : 'The chosen CSV manifest will be backed up before its AxisX and AxisY values are updated.') + linkedDetail }, 'Apply Offset');
  if (confirmation !== 'Apply Offset') return;
  const currentArchive = readSff(filename);
  if (sffBatchScope.archiveFingerprint(currentArchive) !== scope.sourceFingerprint) throw new Error('The SFF changed after the axis-offset scope was reviewed. Reopen the action; nothing was changed.');
  if (destination.mode === 'direct') {
    const buffer = Buffer.from(currentArchive.buffer), currentTargets = targetIndices.map(index => currentArchive.sprites[index]);
    for (const sprite of currentTargets) {
      const at = sprite.headerOffset;
      const x = sprite.axisX + dx, y = sprite.axisY + dy;
      if (x < -32768 || x > 32767 || y < -32768 || y > 32767) throw new Error(`Axis offset would exceed the SFF v2 signed 16-bit range at ${sprite.group},${sprite.number}.`);
      buffer.writeInt16LE(x, at + 8); buffer.writeInt16LE(y, at + 10);
    }
    const written = canonicalInPlaceBuffer(currentArchive, buffer), result = transactionalWrite(fs, filename, written, sffMutationOptions(filename, `sff-axis-offset-${scope.mode}-${scope.resolutionHash.slice(0, 12)}`, { expectedHash: hash(currentArchive.buffer) }));
    adoptWrittenBuffer(archive, written); for (const sprite of targets) { sprite.axisX += dx; sprite.axisY += dy; }
    vscode.window.showInformationMessage(`Updated ${targets.length} SFF sprite axis values from the reviewed ${scope.mode} scope.${result.backup ? ` Backup: ${path.basename(result.backup)}` : ''}`);
    return targets.map(({ index, axisX, axisY }) => ({ index, axisX, axisY }));
  }
  const picks = await vscode.window.showOpenDialog({ title: 'Choose the SprMaker2 source manifest', canSelectMany: false, filters: { 'CSV manifest': ['csv'] } });
  if (!picks || !picks[0]) return;
  const manifest = picks[0].fsPath, manifestText = fs.readFileSync(manifest, 'utf8'); const rows = parseCsv(manifestText); const keys = new Set(targets.map((s) => `${s.group},${s.number}`)); let changed = 0;
  for (const row of rows) { const key = `${Number(row.Group ?? row.BaseGroup)},${Number(row.Index ?? row.ImageIndex)}`; if (!keys.has(key)) continue; row.AxisX = String(Number(row.AxisX || 0) + dx); row.AxisY = String(Number(row.AxisY || 0) + dy); changed += 1; }
  if (!changed) return vscode.window.showWarningMessage('No matching group/index rows were found in that manifest. Nothing changed.');
  if (sffBatchScope.archiveFingerprint(readSff(filename)) !== scope.sourceFingerprint) throw new Error('The SFF changed while the manifest offset was being reviewed. Reopen the action; the manifest was not changed.');
  transactionalWrite(fs, manifest, stringifyCsv(rows), sffMutationOptions(manifest, `manifest-axis-offset-${scope.mode}-${scope.resolutionHash.slice(0, 12)}`, { expectedHash: hash(manifestText) }));
  vscode.window.showInformationMessage(`Updated ${changed} manifest axis values from the reviewed ${scope.mode} scope. Rebuild through SprMaker2 when ready.`);
}

async function exportSprites(archive, message, assertCurrent) {
  const scope = await chooseSffBatchScope(archive, message, 'Export which sprites as PNG images?', { allowDuplicateIdentities: true });
  if (!scope) return;
  assertCurrent?.();
  const folders = await vscode.window.showOpenDialog({ title: 'Choose the exported-sprite folder', canSelectFiles: false, canSelectFolders: true, canSelectMany: false });
  if (!folders || !folders[0]) return;
  assertCurrent?.();
  const currentArchive = readSff(archive.filename);
  if (sffBatchScope.archiveFingerprint(currentArchive) !== scope.sourceFingerprint) throw new Error('The SFF changed after the export scope was reviewed. Reopen the action.');
  const { plan } = executeSpritePngExport(fs, currentArchive, scope.indices, folders[0].fsPath, { label: `export-sff-png-${scope.mode}-${scope.resolutionHash.slice(0, 12)}`, renderSprite: spritePng });
  const repeated = plan.filter(item => item.repeatedIdentity).length;
  vscode.window.showInformationMessage(`Exported ${plan.length} sprite image(s) atomically.${repeated ? ` ${repeated} repeated-identity occurrence(s) include a physical-index suffix.` : ''}`);
}

async function openSpriteImage(archive, message) {
  const capabilities = hostCapabilities(); if (!capabilities.externalEditors) return vscode.window.showInformationMessage(missingCapabilityMessage('External image editor launch', capabilities));
  const sprite = archive.sprites[message.selectedIndex];
  if (!sprite) return;
  const folder = path.join(os.tmpdir(), 'ikemen-zss-tools', 'sprite-editor'); fs.mkdirSync(folder, { recursive: true });
  const filename = path.join(folder, `${path.basename(archive.filename, path.extname(archive.filename))}_g${sprite.group}_i${sprite.number}_p${sprite.index}.png`);
  fs.writeFileSync(filename, spritePng(archive, sprite));
  const sharedConfiguration = vscode.workspace.getConfiguration('ikemenZss');
  let editor = sharedConfiguration.get('imageEditorPath', '').trim();
  if (!editor) {
    const legacyEditor = configurationForAsset(archive.filename).get('imageEditorPath', '').trim();
    if (legacyEditor) { editor = legacyEditor; await sharedConfiguration.update('imageEditorPath', legacyEditor, vscode.ConfigurationTarget.Global); }
  }
  if (editor) {
    if (!fs.existsSync(editor)) throw new Error(`Configured image editor was not found: ${editor}`);
    const child = spawn(editor, [filename], { detached: true, stdio: 'ignore', windowsHide: false }); child.unref();
  } else await vscode.env.openExternal(vscode.Uri.file(filename));
  vscode.window.showInformationMessage('Opened an exported copy. Use Change Image to bring an edited file back into the source workflow.');
}

function assetResource(value) {
  if (value && typeof value === 'object' && (value.fsPath || value.path)) return value;
  return value ? vscode.Uri.file(String(value)) : undefined;
}

function configurationForAsset(value) {
  return vscode.workspace.getConfiguration('ikemenZss', assetResource(value));
}

async function chooseImageEditor(uri) {
  const capabilities = hostCapabilities(); if (!capabilities.externalEditors) return vscode.window.showInformationMessage(missingCapabilityMessage('External image editor selection', capabilities));
  const configuration = vscode.workspace.getConfiguration('ikemenZss'), current = configuration.get('imageEditorPath', '') || configurationForAsset(uri).get('imageEditorPath', '');
  const choice = await vscode.window.showQuickPick([
    { label: 'Choose an application…', description: current || 'Select Photoshop.exe or another editor.', mode: 'choose' },
    { label: 'Use the Windows default image application', description: 'Clear the extension-specific editor.', mode: 'default' }
  ], { title: 'SFF image editor' });
  if (!choice) return;
  if (choice.mode === 'default') { await configuration.update('imageEditorPath', '', vscode.ConfigurationTarget.Global); return; }
  const picked = await vscode.window.showOpenDialog({ title: 'Choose Photoshop or another image editor', canSelectMany: false, filters: { Applications: ['exe'] } });
  if (!picked || !picked[0]) return;
  await configuration.update('imageEditorPath', picked[0].fsPath, vscode.ConfigurationTarget.Global);
  vscode.window.showInformationMessage(`SFF image editor set to ${picked[0].fsPath}`);
}

const pendingGroupRenames = new Set();

async function reviewGroupRename(filename, archive, context, currentGroup) {
  const key = panelKey(filename);
  if (pendingGroupRenames.has(key)) throw Error('Close the existing group rename review before opening another.');
  pendingGroupRenames.add(key);
  try {
    await context.checkDraft();
    const counts = new Map();
    for (const sprite of archive.sprites) counts.set(sprite.group, (counts.get(sprite.group) || 0) + 1);
    if (!counts.size) throw Error('This archive has no sprite groups to rename.');
    let group = currentGroup;
    if (group === undefined) {
      const groups = [...counts].sort(([a], [b]) => a - b).map(([number, count]) => ({
        label: `Group ${number}`, description: `${count} sprite${count === 1 ? '' : 's'}`, group: number
      }));
      const picked = await vscode.window.showQuickPick(groups, { title: `Choose a group in ${path.basename(filename)} to rename` });
      if (!picked) return;
      if (!groups.includes(picked)) throw Error('Choose one of the exact groups in this archive.');
      group = picked.group;
      await context.checkDraft();
    }
    if (!Number.isSafeInteger(group) || !counts.has(group)) throw Error('That group no longer exists in the bound archive.');
    await renameSpriteGroup(filename, archive, { group }, context);
  } finally {
    pendingGroupRenames.delete(key);
  }
}

async function renameSpriteGroup(filename, archive, message, context) {
  context?.assertCurrent();
  const text = await vscode.window.showInputBox({ title: `Renumber sprite group ${message.group}`, prompt: 'Enter the new numeric group ID.', value: String(message.group), validateInput: (v) => /^\d+$/.test(v) && Number(v) <= 65535 ? undefined : 'SFF v2 group numbers must be 0-65535.' });
  if (text === undefined || Number(text) === message.group) return;
  if (context) {
    if (!/^\d+$/.test(text) || Number(text) > 65535) throw Error('Enter a group number from 0 to 65535.');
    await context.checkDraft();
  }
  const newGroup = Number(text);
  const preflight = await vscode.window.showWarningMessage(`Renaming group ${message.group} can affect AIR and code references. Review the cross-file impact before applying it.`, { modal: true }, 'Preview References First', 'Continue Rename');
  if (preflight && context) await context.checkDraft();
  if (preflight === 'Preview References First') { await vscode.commands.executeCommand('ikemen.impact.preview', `${message.group},`, `${newGroup},`); return; }
  if (preflight !== 'Continue Rename') return;
  const destination = await vscode.window.showQuickPick([
    { label: 'Directly update this SFF', description: 'Uses the configured SFF mutation safety and journal policy.', mode: 'direct' },
    { label: 'Update a source manifest for SprMaker2', mode: 'manifest' }
  ], { title: `Rename group ${message.group} to ${newGroup}` });
  if (!destination) return;
  if (context) await context.checkDraft();
  if (destination.mode === 'direct') {
    const reviewed = analyzeGroupRename(archive.sprites.map((sprite, physicalIndex) => ({ physicalIndex, group: sprite.group, number: sprite.number })), message.group, newGroup);
    if (!reviewed.affected.length) return vscode.window.showWarningMessage(`Group ${message.group} no longer contains any sprites. Nothing changed.`);
    if (reviewed.collisions.length) return vscode.window.showErrorMessage(`Rename blocked: group ${newGroup} already contains ${reviewed.collisions.length} conflicting index${reviewed.collisions.length === 1 ? '' : 'es'} (${reviewed.collisions.slice(0, 12).map(item => item.number).join(', ')}${reviewed.collisions.length > 12 ? ', …' : ''}). Renumber those sprites in a reviewed plan first; no repeated identities were created.`);
    if (reviewed.destination.length) { const answer = await vscode.window.showWarningMessage(`Merge group ${message.group} into existing group ${newGroup}?`, { modal: true, detail: `${reviewed.affected.length} sprite(s) will move. The groups have no overlapping indexes.` }, 'Merge Disjoint Groups'); if (answer !== 'Merge Disjoint Groups') return;if(context)await context.checkDraft(); }
    const current = readSff(filename);
    if (sffBatchScope.archiveFingerprint(current) !== sffBatchScope.archiveFingerprint(archive)) throw new Error('The SFF changed after the group rename was reviewed. Reopen the action; nothing was changed.');
    const finalPlan = analyzeGroupRename(current.sprites.map((sprite, physicalIndex) => ({ physicalIndex, group: sprite.group, number: sprite.number })), message.group, newGroup);
    if (finalPlan.affected.length !== reviewed.affected.length || finalPlan.collisions.length) throw new Error('The group rename result changed after review. Reopen the action; nothing was changed.');
    const buffer = Buffer.from(current.buffer); let count = 0;
    for (const sprite of current.sprites) if (sprite.group === message.group) { buffer.writeUInt16LE(newGroup, sprite.headerOffset + (sprite.legacy ? 12 : 0)); count += 1; }
    const written = canonicalInPlaceBuffer(current, buffer); context?.assertCurrent(); transactionalWrite(fs, filename, written, sffMutationOptions(filename, 'sff-group-rename', { expectedHash: hash(current.buffer) }));
    const nextArchive=readSff(filename),reference=nextArchive.sprites.find(sprite=>sprite.group===newGroup),selection=reference?{physicalIndex:reference.index,group:reference.group,number:reference.number}:null,panel=context?context.owner?.panel:sffPanelsByFile.get(panelKey(filename)),owner=context?context.owner:panel&&sffPanelOwners.get(panel),assetHistory=owner?.assetHistory||{undo:[],redo:[]};assetHistory.undo.push({kind:'archive',before:current.buffer,after:written,beforeSelection:{physicalIndex:reviewed.affected[0]?.physicalIndex||0,group:message.group,number:reviewed.affected[0]?.number||0},afterSelection:selection});while(assetHistory.undo.length>20)assetHistory.undo.shift();assetHistory.redo.length=0;
    if(panel&&owner)await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:{...owner.retainedState,selectedIndex:selection?.physicalIndex||0}}));await require('./sff_browser').refresh(filename,selection);
    vscode.window.showInformationMessage(`Renamed ${count} SFF sprite headers and refreshed the current viewer.`); return;
  }
  const picks = await vscode.window.showOpenDialog({ title: 'Choose the SprMaker2 source manifest', canSelectMany: false, filters: { 'CSV manifest': ['csv'] } }); if (!picks || !picks[0]) return;
  if (context) await context.checkDraft();
  const manifest = picks[0].fsPath, manifestText = fs.readFileSync(manifest, 'utf8'), rows = parseCsv(manifestText), manifestPlan = analyzeGroupRename(rows.map((row, physicalIndex) => ({ physicalIndex, group: Number(row.ComputedGroup ?? row.Group ?? row.BaseGroup), number: Number(row.ImageIndex ?? row.Index) })), message.group, newGroup); let count = 0;
  if (!manifestPlan.affected.length) return vscode.window.showWarningMessage('No matching manifest rows were found. Nothing changed.');
  if (manifestPlan.collisions.length) return vscode.window.showErrorMessage(`Manifest rename blocked: destination group ${newGroup} overlaps ${manifestPlan.collisions.length} index${manifestPlan.collisions.length === 1 ? '' : 'es'} (${manifestPlan.collisions.slice(0, 12).map(item => item.number).join(', ')}${manifestPlan.collisions.length > 12 ? ', …' : ''}). SprMake2 cannot safely rebuild repeated identities.`);
  if (manifestPlan.destination.length) { const answer = await vscode.window.showWarningMessage(`Merge manifest group ${message.group} into existing group ${newGroup}?`, { modal: true, detail: `${manifestPlan.affected.length} row(s) will move. The groups have no overlapping indexes.` }, 'Merge Disjoint Groups'); if (answer !== 'Merge Disjoint Groups') return;if(context)await context.checkDraft(); }
  for (const row of rows) { const computed = Number(row.ComputedGroup ?? row.Group ?? row.BaseGroup); if (computed !== message.group) continue; if ('ComputedGroup' in row) row.ComputedGroup = String(newGroup); if ('Group' in row) row.Group = String(newGroup); if ('BaseGroup' in row && Number(row.LayerNumber || 0) === 0) row.BaseGroup = String(newGroup); count += 1; }
  if (sffBatchScope.archiveFingerprint(readSff(filename)) !== sffBatchScope.archiveFingerprint(archive)) throw new Error('The SFF changed while the manifest group rename was reviewed. Reopen the action; the manifest was not changed.');
  context?.assertCurrent();
  transactionalWrite(fs, manifest, stringifyCsv(rows), sffMutationOptions(manifest, 'manifest-group-rename', { expectedHash: hash(manifestText) })); vscode.window.showInformationMessage(`Renamed ${count} manifest rows. Rebuild through SprMaker2 when ready.`);
}

function planLegacyManifestDeletion(archive, rows, physicalIndices, fallbackIndex) {
  const requestedRows = Array.isArray(physicalIndices) && physicalIndices.length ? physicalIndices : [fallbackIndex];
  const requested = requestedRows.map(Number);
  if (!requested.length || requested.some(index => !Number.isSafeInteger(index) || index < 0 || index >= archive.sprites.length)) throw new Error('One or more selected physical sprites no longer exist. Refresh the SFF viewer before editing the manifest.');
  if (new Set(requested).size !== requested.length) throw new Error('The manifest deletion request contains a duplicate physical sprite selection. Refresh and review the batch again.');
  const identityOf = sprite => `${sprite.group},${sprite.number}`, archiveCounts = new Map();
  for (const sprite of archive.sprites) { const identity = identityOf(sprite); archiveCounts.set(identity, (archiveCounts.get(identity) || 0) + 1); }
  const identities = requested.map(index => identityOf(archive.sprites[index]));
  const ambiguous = identities.find(identity => archiveCounts.get(identity) !== 1);
  if (ambiguous) throw new Error(`Sprite ${ambiguous} occurs more than once physically in the active SFF. The identity-only SprMake2 manifest cannot delete that selection unambiguously.`);
  const rowKey = row => `${Number(row.ComputedGroup ?? row.Group ?? row.BaseGroup)},${Number(row.ImageIndex ?? row.Index)}`;
  const manifestCounts = new Map();
  for (const row of rows) { const identity = rowKey(row); manifestCounts.set(identity, (manifestCounts.get(identity) || 0) + 1); }
  const missing = identities.find(identity => !manifestCounts.has(identity));
  if (missing) throw new Error(`Selected sprite ${missing} is absent from the SprMake2 manifest. No smaller deletion was staged.`);
  const duplicate = identities.find(identity => manifestCounts.get(identity) !== 1);
  if (duplicate) throw new Error(`Sprite ${duplicate} occurs ${manifestCounts.get(duplicate)} times in the SprMake2 manifest. The deletion is ambiguous and no rows were changed.`);
  return { requested, identities, selected: new Set(identities), found: rows.filter(row => identities.includes(rowKey(row))) };
}

async function editSpriteManifest(action, archive, message) {
  const picks = await vscode.window.showOpenDialog({ title: 'Choose the SprMaker2 source manifest', canSelectMany: false, filters: { 'CSV manifest': ['csv'] } }); if (!picks || !picks[0]) return;
  const manifest = picks[0].fsPath, manifestText = fs.readFileSync(manifest, 'utf8'), rows = parseCsv(manifestText);
  const rowKey = (row) => `${Number(row.ComputedGroup ?? row.Group ?? row.BaseGroup)},${Number(row.ImageIndex ?? row.Index)}`;
  const sprite = archive.sprites[message.selectedIndex]; const key = sprite && `${sprite.group},${sprite.number}`; const matches = rows.filter((row) => rowKey(row) === key); let output = rows;
  if (action === 'deleteSprite') {
    let reviewed; try { reviewed = planLegacyManifestDeletion(archive, rows, message.selectedIndices, message.selectedIndex); } catch (error) { return vscode.window.showErrorMessage(error.message); }
    const { selected, found, identities } = reviewed;
    const answer = await vscode.window.showWarningMessage(`Remove ${found.length} selected sprite row${found.length === 1 ? '' : 's'} from the build manifest?`, { modal: true, detail: `Sprites: ${identities.slice(0, 40).join(', ')}${identities.length > 40 ? `\n…and ${identities.length - 40} more.` : ''}\nThe current SFF is unchanged until SprMaker2 rebuilds it.` }, 'Preview First Reference', 'Remove Selected');
    if (answer === 'Preview First Reference') { await vscode.commands.executeCommand('ikemen.impact.preview', identities[0], ''); return; }
    if (answer !== 'Remove Selected') return;
    output = rows.filter((row) => !selected.has(rowKey(row)));
  }
  else if (action === 'deleteGroup') { if (!Number.isSafeInteger(Number(message.group)) || Number(message.group) < 0 || Number(message.group) > 65535 || !archive.sprites.some(sprite => sprite.group === Number(message.group))) return vscode.window.showErrorMessage('The selected SFF group no longer exists. Refresh the viewer before editing the manifest.'); const count = rows.filter((row) => Number(row.ComputedGroup ?? row.Group ?? row.BaseGroup) === message.group).length; if (!count) return vscode.window.showWarningMessage(`Group ${message.group} was not found in the manifest.`); const answer = await vscode.window.showWarningMessage(`Remove ${count} manifest row(s) in group ${message.group}?`, { modal: true }, 'Preview References First', 'Remove Group'); if (answer === 'Preview References First') { await vscode.commands.executeCommand('ikemen.impact.preview', `${message.group},`, ''); return; } if (answer !== 'Remove Group') return; output = rows.filter((row) => Number(row.ComputedGroup ?? row.Group ?? row.BaseGroup) !== message.group); }
  else if (action === 'duplicateSprite') {
    if (!matches.length) return vscode.window.showWarningMessage(`Sprite ${key} was not found in the manifest.`);
    if (archive.sprites.filter(item => `${item.group},${item.number}` === key).length !== 1) return vscode.window.showErrorMessage(`Sprite ${key} occurs more than once physically in the active SFF. The identity-only manifest duplicate is ambiguous.`);
    if (matches.length !== 1) return vscode.window.showErrorMessage(`Sprite ${key} occurs ${matches.length} times in the manifest. Duplicate is ambiguous; edit the text manifest or make the identities unique first.`);
    const value = await vscode.window.showInputBox({ title: 'Duplicate sprite destination', prompt: 'Enter group,index', value: `${sprite.group},${sprite.number + 1}`, validateInput: (v) => { const match = /^(\d+)\s*,\s*(\d+)$/.exec(v); return match && Number(match[1]) <= 65535 && Number(match[2]) <= 65535 ? undefined : 'Enter group,index within 0-65535.'; } }); if (!value) return; const [group, index] = value.split(',').map(Number);
    try { requireUnusedIdentity(rows.map(rowKey), group, index); } catch (error) { return vscode.window.showErrorMessage(error.message); }
    const copies = matches.map((row) => { const copy = { ...row }; if ('ComputedGroup' in copy) copy.ComputedGroup = String(group); if ('Group' in copy) copy.Group = String(group); if ('BaseGroup' in copy && Number(copy.LayerNumber || 0) === 0) copy.BaseGroup = String(group); if ('ImageIndex' in copy) copy.ImageIndex = String(index); if ('Index' in copy) copy.Index = String(index); copy.ReviewStatus = 'REVIEW'; copy.ReviewReason = `Duplicated from ${key}; review destination and axes.`; return copy; }); output = [...rows, ...copies];
  } else if (action === 'changeImage') {
    if (!matches.length) return vscode.window.showWarningMessage(`Sprite ${key} was not found in the manifest.`); if (archive.sprites.filter(item => `${item.group},${item.number}` === key).length !== 1) return vscode.window.showErrorMessage(`Sprite ${key} occurs more than once physically in the active SFF. The identity-only manifest replacement is ambiguous.`); if (matches.length !== 1) return vscode.window.showErrorMessage(`Sprite ${key} occurs ${matches.length} times in the manifest. Image replacement is ambiguous; make the identities unique first.`); const images = await vscode.window.showOpenDialog({ title: `Choose replacement image for ${key}`, canSelectMany: false, filters: { 'PNG images': ['png'] } }); if (!images || !images[0]) return; const relative = path.relative(path.dirname(manifest), images[0].fsPath);
    for (const row of matches) { if ('OriginalRelativePath' in row) row.OriginalRelativePath = relative; if ('Source' in row) row.Source = relative; row.SourceSHA256 = ''; row.ReviewStatus = 'REVIEW'; row.ReviewReason = `Replacement image selected for ${key}; validate before build.`; }
  } else if (action === 'addSprites') {
    const images = await vscode.window.showOpenDialog({ title: 'Choose one or more PNG sprites', canSelectMany: true, filters: { 'PNG images': ['png'] } }); if (!images || !images.length) return; const proposedGroup = sprite?.group ?? (Number.isInteger(message.group) ? message.group : 7000), proposedIndex = sprite ? Math.min(65535, sprite.number + 1) : 0; const value = await vscode.window.showInputBox({ title: 'First sprite destination', prompt: 'Enter group,starting index. Additional images increment the index.', value: `${proposedGroup},${proposedIndex}`, validateInput: (v) => { const m = /^(\d+)\s*,\s*(\d+)$/.exec(v); return m && Number(m[1]) <= 65535 && Number(m[2]) <= 65535 ? undefined : 'Enter group,index within 0-65535.'; } }); if (!value) return; const [group, start] = value.split(',').map(Number); const template = rows[0] ? Object.fromEntries(Object.keys(rows[0]).map((name) => [name, ''])) : {};
    let intake; try { intake = planSequentialAddition(rows.map(rowKey), group, start, images.length); } catch (error) { return vscode.window.showErrorMessage(error.message); }
    if (intake.collisions.length) return vscode.window.showErrorMessage(`Legacy manifest add overlaps ${intake.collisions.length} existing sprite identity/identities (${intake.collisions.slice(0, 12).join(', ')}${intake.collisions.length > 12 ? ', …' : ''}). Use an unused range or the shared SFF Creator for reviewed collision handling.`);
    const added = images.map((uri, offset) => { const row = { ...template }; const index = start + offset, relative = path.relative(path.dirname(manifest), uri.fsPath); if ('OriginalRelativePath' in row) row.OriginalRelativePath = relative; if ('Source' in row) row.Source = relative; if ('BaseGroup' in row) row.BaseGroup = String(group); if ('ComputedGroup' in row) row.ComputedGroup = String(group); if ('Group' in row) row.Group = String(group); if ('ImageIndex' in row) row.ImageIndex = String(index); if ('Index' in row) row.Index = String(index); row.AxisX = String(sprite?.axisX ?? 0); row.AxisY = String(sprite?.axisY ?? 0); row.ReviewStatus = 'REVIEW'; row.ReviewReason = 'New sprite added from SFF workspace; destination and inherited axes remain editable before build.'; return row; }); output = [...rows, ...added];
  }
  if (sffBatchScope.archiveFingerprint(readSff(archive.filename)) !== sffBatchScope.archiveFingerprint(archive)) throw new Error('The SFF changed while the manifest operation was being reviewed. Reopen the action; the manifest was not changed.');
  transactionalWrite(fs, manifest, stringifyCsv(output), sffMutationOptions(manifest, `manifest-${action}`, { expectedHash: hash(manifestText) })); vscode.window.showInformationMessage(`Manifest updated for ${action}. Review it, then rebuild through SprMaker2.`);
}

function setCurrentSpriteAxis(filename, archive, message) {
  const sprite = archive.sprites[message.index]; if (!sprite) throw new Error('Selected sprite no longer exists.');
  const x = Number(message.x), y = Number(message.y); if (!Number.isInteger(x) || !Number.isInteger(y) || x < -32768 || x > 32767 || y < -32768 || y > 32767) throw new Error('Axis values must be whole numbers from -32768 to 32767.');
  const buffer = Buffer.from(archive.buffer), at = sprite.headerOffset;
  buffer.writeInt16LE(x, at + 8); buffer.writeInt16LE(y, at + 10); const written = canonicalInPlaceBuffer(archive, buffer); transactionalWrite(fs, filename, written, sffMutationOptions(filename, 'sff-axis', { expectedHash: hash(archive.buffer) })); sprite.axisX = x; sprite.axisY = y; adoptWrittenBuffer(archive, written);
  vscode.window.showInformationMessage(`Applied axis X ${x}, Y ${y} to ${sprite.group},${sprite.number}.`);
}

// In-place edits keep the file's existing layout. A compact 64-byte-header SFF
// (written by older IKEMaker builds) would stay unreadable to MUGEN, so repair
// that layout losslessly as part of the same save.
function canonicalInPlaceBuffer(archive, buffer) {
  return archive?.header?.legacy ? buffer : canonicalSffV2Layout(buffer, archive?.filename).buffer;
}

// After a write, keep cached header offsets in step with the bytes on disk.
function adoptWrittenBuffer(archive, buffer) {
  const moved = !archive.header?.legacy && (buffer.length !== archive.buffer.length || buffer.readUInt32LE(36) !== archive.header.firstSpriteHeaderOffset || buffer.readUInt32LE(44) !== archive.header.firstPaletteHeaderOffset || buffer.readUInt32LE(52) !== archive.header.literalDataOffset);
  if (moved) Object.assign(archive, parseSffBuffer(buffer, archive.filename)); else archive.buffer = buffer;
}

function bufferWithAxisChanges(archive, changes) {
  const buffer = Buffer.from(archive.buffer);
  for (const change of changes || []) { const sprite = archive.sprites[change.index], x = Number(change.x), y = Number(change.y); if (!sprite || !Number.isInteger(x) || !Number.isInteger(y) || x < -32768 || x > 32767 || y < -32768 || y > 32767) throw new Error('One or more pending axis changes are invalid.'); const at = sprite.headerOffset; buffer.writeInt16LE(x, at + 8); buffer.writeInt16LE(y, at + 10); }
  return canonicalInPlaceBuffer(archive, buffer);
}

async function savePendingSff(filename, archive, changes, panel, requestId, assetHistory, fieldAxes) {
  if (!changes || !changes.length) return;
  const normalized=changes.map(change=>({index:Number(change.index),x:Number(change.x),y:Number(change.y)})),before=normalized.map(change=>{const sprite=archive.sprites[change.index];return{index:change.index,x:sprite.axisX,y:sprite.axisY}}),buffer = bufferWithAxisChanges(archive, normalized); transactionalWrite(fs, filename, buffer, sffMutationOptions(filename, 'sff-axis-batch', { expectedHash: hash(archive.buffer) })); adoptWrittenBuffer(archive, buffer); for (const change of normalized) { archive.sprites[change.index].axisX = change.x; archive.sprites[change.index].axisY = change.y; } if(assetHistory){
    const legacy=[];
    for(const [position,change] of normalized.entries()){
      const field=fieldAxes?.get(change.index);
      if(field?.x===change.x&&field?.y===change.y)continue;
      fieldAxes?.delete(change.index);
      legacy.push(position);
    }
    if(legacy.length){
      assetHistory.undo.push({before:legacy.map(position=>before[position]),after:legacy.map(position=>normalized[position])});
      if(assetHistory.undo.length>100)assetHistory.undo.shift();
      assetHistory.redo.length=0;
    }
  }
  panel.webview.postMessage({ type: 'axesAutoSaved', requestId, changes:normalized });
}

async function saveSffAs(filename, archive, changes, revalidate) {
  const sourceStamp=revalidate?workspaceDestinations.fileStamp(filename):'',sourceHash=hash(archive.buffer);if(hash(fs.readFileSync(filename))!==sourceHash)throw new Error(`The focused SFF ${path.basename(filename)} changed outside this viewer. Reopen it before saving a copy.`);
  const target = await vscode.window.showSaveDialog({ title: `Save ${path.basename(filename)} As`,saveLabel:'Save SFF Copy', defaultUri: vscode.Uri.file(path.join(path.dirname(filename), `${path.basename(filename, '.sff')}_copy.sff`)), filters: { 'SFF sprite archives': ['sff'] } }); if (!target) return;
  if(revalidate){
    if((target.scheme&&target.scheme!=='file')||!/[.]sff$/i.test(target.fsPath||''))throw new Error('Choose a local .sff copy destination.');
    await revalidate();
  }
  if(path.resolve(target.fsPath).toLowerCase()===path.resolve(filename).toLowerCase())throw new Error('Save As creates a clone. Choose a different filename.');if(fs.existsSync(target.fsPath))throw new Error('Choose a new filename. SFF Save As does not replace an existing archive.');if(sourceStamp&&sourceStamp!==workspaceDestinations.fileStamp(filename)||hash(fs.readFileSync(filename))!==sourceHash)throw new Error(`The focused SFF ${path.basename(filename)} changed while Save As was open. Nothing was copied.`);
  transactionalWrite(fs, target.fsPath, bufferWithAxisChanges(archive, changes), sffMutationOptions(target.fsPath, 'sff-save-as',{allowExisting:false})); vscode.window.showInformationMessage(`Saved SFF copy of ${path.basename(filename)}: ${path.basename(target.fsPath)}`);
}

async function importFromSff() {
  const sourcePick = await vscode.window.showOpenDialog({ title: 'Choose the source SFF', canSelectMany: false, filters: { 'SFF sprite archives': ['sff'] } }); if (!sourcePick || !sourcePick[0]) return;
  const source = readSff(sourcePick[0].fsPath); if (!source.sprites.length) return vscode.window.showWarningMessage('The source SFF contains no sprites to import.');
  const first = source.sprites[0], scope = await chooseSffBatchScope(source, { selectedIndex: 0, group: first.group }, 'Import which sprites from the source SFF?'); if (!scope) return;
  const folderPick = await vscode.window.showOpenDialog({ title: 'Choose a source-image folder for extracted PNGs', canSelectFiles: false, canSelectFolders: true, canSelectMany: false }); if (!folderPick || !folderPick[0]) return;
  const manifestPick = await vscode.window.showOpenDialog({ title: 'Choose the destination SprMaker2 manifest', canSelectMany: false, filters: { 'CSV manifest': ['csv'] } }); if (!manifestPick || !manifestPick[0]) return;
  const currentSource = readSff(source.filename);
  if (sffBatchScope.archiveFingerprint(currentSource) !== scope.sourceFingerprint) throw new Error('The source SFF changed after the import scope was reviewed. Reopen the action; no output or manifest change was started.');
  const targets = scope.indices.map(index => currentSource.sprites[index]);
  const folder = folderPick[0].fsPath, manifest = manifestPick[0].fsPath, manifestText = fs.readFileSync(manifest, 'utf8'), rows = parseCsv(manifestText), template = rows[0] ? Object.fromEntries(Object.keys(rows[0]).map((name) => [name, ''])) : {};
  const importPlan = planIdentityInsertion(rows.map(row => `${Number(row.ComputedGroup ?? row.Group ?? row.BaseGroup)},${Number(row.ImageIndex ?? row.Index)}`), targets.map(sprite => `${sprite.group},${sprite.number}`));
  if (importPlan.duplicates.length) return vscode.window.showErrorMessage(`Import blocked: the reviewed source scope contains repeated sprite identities (${importPlan.duplicates.slice(0, 12).join(', ')}${importPlan.duplicates.length > 12 ? ', …' : ''}). SprMake2 manifests require unique identities.`);
  if (importPlan.collisions.length) return vscode.window.showErrorMessage(`Import blocked: ${importPlan.collisions.length} sprite identity/identities already exist in the destination manifest (${importPlan.collisions.slice(0, 12).join(', ')}${importPlan.collisions.length > 12 ? ', …' : ''}). Choose a reviewed renumbering plan; nothing was written.`);
  const added = [], writes = [];
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Preparing ${targets.length} SFF sprite(s)` }, async () => { for (const sprite of targets) { const name = `g${String(sprite.group).padStart(5, '0')}_i${String(sprite.number).padStart(5, '0')}.png`, output = path.join(folder, name); if (fs.existsSync(output)) throw new Error(`An extracted sprite already exists and was not replaced: ${output}`); writes.push([output, spritePng(currentSource, sprite)]); const row = { ...template }; if ('OriginalRelativePath' in row) row.OriginalRelativePath = path.relative(path.dirname(manifest), output); if ('Source' in row) row.Source = path.relative(path.dirname(manifest), output); if ('BaseGroup' in row) row.BaseGroup = String(sprite.group); if ('ComputedGroup' in row) row.ComputedGroup = String(sprite.group); if ('Group' in row) row.Group = String(sprite.group); if ('ImageIndex' in row) row.ImageIndex = String(sprite.number); if ('Index' in row) row.Index = String(sprite.number); row.AxisX = String(sprite.axisX); row.AxisY = String(sprite.axisY); row.ReviewStatus = 'REVIEW'; row.ReviewReason = `Imported from ${path.basename(source.filename)} using reviewed ${scope.mode} scope ${scope.resolutionHash.slice(0, 12)}; review collision and classification before build.`; added.push(row); } });
  writes.push([manifest, stringifyCsv([...rows, ...added])]); transactionalWriteSet(fs, writes, sffMutationOptions(manifest, `manifest-import-sff-${scope.mode}-${scope.resolutionHash.slice(0, 12)}`, { expectedHashes: { [path.resolve(manifest)]: hash(manifestText) }, allowExisting: target => path.resolve(target).toLowerCase() === path.resolve(manifest).toLowerCase(), aggregateJournal: true })); vscode.window.showInformationMessage(`Imported ${added.length} reviewed ${scope.mode} sprite(s) into the source workflow. Review the manifest, then rebuild through SprMaker2.`);
}

async function exportSpriteProject(archive, message) {
  const selection = await chooseSpriteScope(archive, message, 'Export which sprites as a reusable SFF project?'); if (!selection) return;
  const picks = await vscode.window.showOpenDialog({ title: 'Choose the exported project folder', canSelectFiles: false, canSelectFolders: true, canSelectMany: false }); if (!picks || !picks[0]) return;
  const validated = revalidatedSpriteScope(archive, selection), current = validated.archive, scope = validated.scope, root = picks[0].fsPath, images = path.join(root, 'sprites'), manifest = path.join(root, 'sff_project_manifest.csv'), rows = [], writes = [];
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Preparing ${validated.targets.length} project sprite(s)` }, async () => { for (const sprite of validated.targets) { const file = `g${String(sprite.group).padStart(5, '0')}_i${String(sprite.number).padStart(5, '0')}.png`, output = path.join(images, file); writes.push([output, spritePng(current, sprite)]); rows.push({ Group: sprite.group, Index: sprite.number, AxisX: sprite.axisX, AxisY: sprite.axisY, Source: `sprites/${file}`, ScopeMode: scope.mode, ScopeResolutionHash: scope.resolutionHash, SourceArchiveFingerprint: scope.sourceFingerprint }); } });
  writes.push([manifest, stringifyCsv(rows)]);
  transactionalWriteSet(fs, writes, { label: `export-sff-project-${scope.mode}-${scope.resolutionHash.slice(0, 12)}`, allowExisting: false, backup: false, journal: false });
  vscode.window.showInformationMessage(`Exported ${rows.length} reviewed ${scope.mode} sprite(s) and a reusable project manifest.`);
}

async function importSpriteProject() {
  const picks = await vscode.window.showOpenDialog({ title: 'Choose an exported SFF project manifest', canSelectMany: false, filters: { 'CSV manifest': ['csv'] } }); if (!picks || !picks[0]) return; await vscode.window.showTextDocument(picks[0]); const build = await vscode.window.showInformationMessage('Project manifest opened. Generate a SprMaker2 build package from it now?', 'Generate Build Files'); if (build === 'Generate Build Files') await vscode.commands.executeCommand('sff.generateBuildFiles');
}

async function chooseSpriteScope(archive, message, title, options = {}) {
  const scope = await chooseSffBatchScope(archive, message, title, options);
  return scope ? { scope, targets: scope.indices.map(index => archive.sprites[index]) } : null;
}

function requestedPaletteSpriteScope(archive, message) {
  const requested = String(message.requestedScope || '');
  if (!['current', 'marked', 'master'].includes(requested)) return null;
  const snapshot = sffBatchScope.snapshot(archive, archive.filename);
  const currentIndex = Number(message.selectedIndex), markedIndices = Array.isArray(message.selectedIndices) ? message.selectedIndices.map(Number).filter(Number.isInteger) : [];
  if (requested === 'marked' && !markedIndices.length) throw new Error('Mark one or more sprites first. Shift-click selects a contiguous range in the browser.');
  const mode = requested === 'master' ? 'all' : requested;
  const scope = sffBatchScope.resolveScope(snapshot, { mode, fingerprint: snapshot.fingerprint, currentIndex, markedIndices, group: Number(message.group) }, [], { allowDuplicateIdentities: true });
  return { scope, targets: scope.indices.map(index => archive.sprites[index]) };
}

function revalidatedSpriteScope(archive, selection) {
  const current = readSff(archive.filename);
  if (sffBatchScope.archiveFingerprint(current) !== selection.scope.sourceFingerprint) throw new Error('The SFF changed after the sprite scope was reviewed. Reopen the action; no output or mutation was started.');
  return { archive: current, targets: selection.scope.indices.map(index => current.sprites[index]), scope: selection.scope };
}


function paletteAssignmentImpact(archive, changed, palette, sourcePalette, targets) {
  const spriteLabel=row=>row.group+','+row.number+' · physical sprite row '+(row.index+1);
  const paletteLabel=row=>row ? row.group+','+row.number+' (palette row '+(row.index+1)+')' : 'unavailable palette';
  const dependents=new Map();
  for(const sprite of archive.sprites) {
    if(sprite.dataSize!==0)continue;
    const rows=dependents.get(sprite.link)||[];
    rows.push(sprite);
    dependents.set(sprite.link,rows);
  }
  const reviewed=new Set(), queue=changed.slice(), linked=[];
  for(let next=0;next<queue.length;next++){
    for(const sprite of dependents.get(queue[next].index)||[]){
      if(reviewed.has(sprite.index))continue;
      reviewed.add(sprite.index);
      queue.push(sprite);
      linked.push(spriteLabel(sprite)+' · linked to '+spriteLabel(archive.sprites[sprite.link])+
        ' · keeps '+paletteLabel(archive.palettes[sprite.paletteIndex]));
    }
  }
  for(const sprite of targets) {
    if(sprite.dataSize!==0||reviewed.has(sprite.index))continue;
    linked.push(spriteLabel(sprite)+' · linked destination skipped · keeps '+paletteLabel(archive.palettes[sprite.paletteIndex]));
  }
  return [
    path.resolve(archive.filename),
    'From '+paletteLabel(sourcePalette)+' to '+paletteLabel(palette),
    'Sprite headers to change:',
    ...changed.map(spriteLabel),
    ...(linked.length?['','Linked sprites (assignments stay as authored):',...linked]:[])
  ].join('\n');
}

async function assignPaletteInArchive(archive, message, options={}) {
  const filename=archive.filename,resource=vscode.Uri.file(filename);
  const paletteIndex = Number(message.paletteIndex), palette = archive.palettes[paletteIndex];
  if (!palette) throw new Error('Select an embedded palette first.');
  const selection = message.requestedScope ? requestedPaletteSpriteScope(archive, message) : await chooseSpriteScope(archive, message, `Assign palette ${palette.group},${palette.number} (archive slot ${paletteIndex}) — choose sprite scope`, { allowDuplicateIdentities: true, assertCurrent: options.assertCurrent });
  if (!selection) return null;
  options.assertCurrent?.();
  const validated = revalidatedSpriteScope(archive, selection), current = validated.archive;
  let targets = validated.targets.filter((sprite) => sprite.colorDepth === 8);
  const sourcePaletteIndex = Number(message.sourcePaletteIndex);
  if (!Number.isInteger(sourcePaletteIndex) || !current.palettes[sourcePaletteIndex]) throw new Error('Select an active sprite whose current palette can be used as the safe source filter.');
  const scopedTargets = paletteScopedSprites(targets, sourcePaletteIndex);
  const paletteMismatchSkipped = scopedTargets.skippedOtherPalettes;
  const linkedDestinationSkipped = scopedTargets.skippedLinkedDestinations;
  targets = scopedTargets.matching;
  const profile = vscode.workspace.getConfiguration('ikemenZss', resource).get('sffNamingProfile', 'none');
  let protectedSkipped = 0;
  if (profile === 'jnp') {
    const isMaster = palette.group === 1 && palette.number === 0;
    if (isMaster && targets.some((sprite) => sprite.group !== 59000)) throw new Error('JNP palette 1,0 is reserved for protected palette-template sprites and cannot be assigned to gameplay sprites.');
    if (!isMaster) { protectedSkipped = targets.filter((sprite) => sprite.group === 59000).length; targets = targets.filter((sprite) => sprite.group !== 59000); }
  }
  const changed = targets.filter((sprite) => sprite.paletteIndex !== paletteIndex);
  if (!changed.length) { await vscode.window.showInformationMessage(`No assignments changed. ${paletteMismatchSkipped} sprite(s) using other palettes and ${linkedDestinationSkipped} linked destination sprite(s) were safely skipped.${protectedSkipped ? ` ${protectedSkipped} protected palette-template sprite(s) were also skipped.` : ''}`); return null; }
  const sourcePalette = current.palettes[sourcePaletteIndex];
  const prepared = options.exactImpact ? bufferWithPaletteAssignments(current, changed.map(sprite=>sprite.index), paletteIndex) : null;
  const impact = options.exactImpact ? paletteAssignmentImpact(current, changed, palette, sourcePalette, validated.targets) + '\n\n' : '';
  const answer = await vscode.window.showWarningMessage(`Assign palette ${palette.group},${palette.number} (archive slot ${paletteIndex}) to ${changed.length} matching indexed source sprite(s)?`, { modal: true, detail: `${impact}Only physical source sprites currently using ${sourcePalette.group},${sourcePalette.number} (archive slot ${sourcePaletteIndex}) are eligible. ${paletteMismatchSkipped} sprite(s) using other character, projectile, or FX palettes and ${linkedDestinationSkipped} linked destination sprite(s) will be skipped. A source remains editable when other sprites link to it.${protectedSkipped ? ` ${protectedSkipped} protected template sprite(s) will also be skipped.` : ''} ${backupsEnabled(filename) ? 'IKeMaker will retain the previous SFF version after saving.' : 'SFF backups are disabled.'} Every eligible sprite will reference the same selected palette; pixel/index data will not change.` }, 'Assign Matching Sprites');
  if (answer !== 'Assign Matching Sprites') return null;
  if (options.beforeWrite) await options.beforeWrite();
  options.assertCurrent?.();
  if(options.exactImpact && vscode.workspace.getConfiguration('ikemenZss',resource).get('sffNamingProfile','none')!==profile)throw Error('The SFF naming profile changed. Review the palette assignment again.');
  const finalArchive = readSff(filename);
  if (sffBatchScope.archiveFingerprint(finalArchive) !== selection.scope.sourceFingerprint) throw new Error('The SFF changed after the palette assignment was reviewed. Reopen the action; no file was changed.');
  const finalScope = paletteScopedSprites(selection.scope.indices.map(index => finalArchive.sprites[index]), sourcePaletteIndex);
  const finalTargets = finalScope.matching;
  const safeTargets = profile === 'jnp' && !(palette.group === 1 && palette.number === 0) ? finalTargets.filter((sprite) => sprite.group !== 59000) : finalTargets;
  const finalChanged = safeTargets.filter((sprite) => sprite.paletteIndex !== paletteIndex);
  if (finalScope.skippedLinkedDestinations !== linkedDestinationSkipped || finalScope.skippedOtherPalettes !== paletteMismatchSkipped || finalChanged.length !== changed.length || finalChanged.some((sprite, index) => sprite.index !== changed[index].index)) throw new Error('The eligible palette-assignment set or link topology changed after review. Reopen the action; no file was changed.');
  const assignment = prepared || bufferWithPaletteAssignments(finalArchive, finalChanged.map((sprite) => sprite.index), paletteIndex), buffer = assignment.buffer;
  const result = transactionalWrite(fs, filename, buffer, sffMutationOptions(filename, `sff-palette-assignment-${selection.scope.mode}-${selection.scope.resolutionHash.slice(0, 12)}`, { expectedHash: hash(finalArchive.buffer) }));
  vscode.window.showInformationMessage(`Assigned one shared palette ${palette.group},${palette.number} to ${changed.length} matching source sprite(s). Skipped ${paletteMismatchSkipped} sprite(s) using other palettes and ${linkedDestinationSkipped} linked destination sprite(s).${protectedSkipped ? ` Skipped ${protectedSkipped} protected template sprite(s).` : ''}${result.backup ? ` Backup: ${path.basename(result.backup)}` : ''}`);
  return {buffer,indices:changed.map(sprite=>sprite.index),paletteIndex};
}

async function runWorkshopPaletteAssignment({archive,palette,defs,verifyWorkshop,assertCurrent}) {
  const filename=archive.filename;
  if(archive.header.legacy)throw Error('SFF v1 palettes are stored inside PCX sprites and cannot be assigned by this route.');
  if(!palette.dataSize)throw Error('Select the stored owner palette before assigning colors. The selected palette is a link.');
  await verifyWorkshop();
  const binding=await prepareBrowserArchiveAction(filename,{
    ownerDef:defs[0],ownerDefs:defs,sourceFingerprint:hash(archive.buffer)
  },assertCurrent);
  const assertBound=()=>{
    binding.assertCurrent();
    if(!quickTransferDestinationClean(filename))throw Error('Finish or revert pending SFF Viewer edits before assigning a palette.');
  };
  const candidates=archive.sprites.filter(sprite=>sprite.colorDepth===8&&sprite.dataSize!==0&&archive.palettes[sprite.paletteIndex])
    .map(sprite=>{
      const source=archive.palettes[sprite.paletteIndex];
      return {label:sprite.group+','+sprite.number,description:'physical sprite row '+(sprite.index+1)+' · palette '+source.group+','+source.number+' (row '+(source.index+1)+')',sprite};
    });
  if(!candidates.length)throw Error('No physical indexed sprite with a stored source palette is available.');
  const picked=await vscode.window.showQuickPick(candidates,{
    title:'Apply stored palette '+palette.group+','+palette.number+' · choose the source sprite',
    placeHolder:'Its current physical palette is the filter for every reviewed sprite.',
    matchOnDescription:true
  });
  if(!picked)return null;
  assertBound();
  if(!candidates.includes(picked))throw Error('The chosen source sprite does not belong to this SFF.');
  const source=picked.sprite;
  if(!paletteRgba(archive,source.paletteIndex)||!paletteRgba(archive,palette.index))throw Error('The source or selected stored palette is unavailable.');
  if(source.paletteIndex===palette.index)throw Error('The chosen source already uses the selected stored palette. Choose a sprite with a different palette.');
  const result=await assignPaletteInArchive(archive,{
    paletteIndex:palette.index,sourcePaletteIndex:source.paletteIndex,selectedIndex:source.index,group:source.group
  },{
    exactImpact:true,
    assertCurrent:assertBound,
    beforeWrite:async()=>{
      await verifyWorkshop();
      await binding.checkDraft();
      assertBound();
    }
  });
  if(!result)return null;
  return {changed:result.indices.length};
}

async function selectSprites(archive, message, panel) {
  const prior = new Set(message.selectedIndices || []);
  const items = archive.sprites.map((sprite) => ({
    label: `${sprite.group},${sprite.number}`,
    description: `${sprite.width}×${sprite.height} · axis ${sprite.axisX},${sprite.axisY} · archive ${sprite.index}`,
    index: sprite.index,
    picked: prior.has(sprite.index)
  }));
  const picked = await vscode.window.showQuickPick(items, { title: 'Select sprites for multi-sprite operations', placeHolder: 'Type to filter; check any number of sprites.', canPickMany: true, matchOnDescription: true });
  if (!picked) return;
  panel.webview.postMessage({ type: 'selection', indices: picked.map((item) => item.index) });
  vscode.window.showInformationMessage(`${picked.length} sprite(s) marked. Multi-sprite tools now offer “Marked sprites” as a scope.`);
}

async function selectSpritesBy(archive, message, panel, references, ownsBinding, canRecheckAssignedAir, readAirEvidence) {
  const request = {};
  selectionRequests.set(panel, request);
  const isCurrent = () => selectionRequests.get(panel) === request && ownsBinding();
  const current = archive.sprites[Number(message.selectedIndex)] || archive.sprites[0];
  if (!current) return vscode.window.showWarningMessage('This SFF contains no sprites to select.');
  const airCoverage = reviewFrameUses(references.context || {}, [], references.parsed).coverage;
  const chooseCriterion = (coverage, offerRecheck, placeHolder) => vscode.window.showQuickPick([
    { label: `Same palette as ${current.group},${current.number}`, description: `Physical palette index ${current.paletteIndex}`, mode: 'palette' },
    { label: `Same dimensions as ${current.group},${current.number}`, description: `${current.width}×${current.height}`, mode: 'dimensions' },
    { label: `Same image format as ${current.group},${current.number}`, description: `${current.format} / ${current.colorDepth}-bit`, mode: 'format' },
    ...(!references.context?.unresolvedOwner ? [{ label: 'Referenced by nearby AIR', description: 'Sprites with at least one exact group,index reference.', mode: 'referenced' }] : []),
    ...(coverage === 'assigned' ? [{ label: 'No matches in assigned AIR', description: 'Only the scanned character AIR is covered.', mode: 'unreferenced' }] : []),
    ...(offerRecheck ? [{ label: 'Recheck assigned AIR coverage…', description: 'Check the current assigned AIR for this picker.', mode: 'recheck-air' }] : []),
    { label: `Exact rendered duplicates of ${current.group},${current.number}`, description: 'Same dimensions and exact visible RGBA after palette and transparency decoding.', mode: 'duplicate-current' },
    { label: 'All exact rendered duplicate sets', description: 'Every sprite belonging to a repeated rendered-image hash.', mode: 'duplicate-all' }
  ], { title: 'Select SFF sprites by reviewed evidence', placeHolder });
  let criterion = await chooseCriterion(airCoverage, canRecheckAssignedAir && airCoverage !== 'assigned');
  if (!criterion || !isCurrent()) return;
  if (criterion.mode === 'recheck-air') {
    const { context } = readAirEvidence();
    const coverage = reviewFrameUses(context, []).coverage;
    if (!isCurrent()) return;
    let hint = 'The assigned AIR is unavailable. Restore it or choose another rule.';
    if (coverage === 'assigned') hint = 'Assigned AIR coverage verified. Choose a selection rule.';
    if (coverage === 'partial') hint = 'Assigned AIR coverage is still incomplete. Review known matches or choose another rule.';
    criterion = await chooseCriterion(coverage, false, hint);
    if (!criterion || !isCurrent()) return;
  }
  const sourceFingerprint = sffBatchScope.archiveFingerprint(archive);
  let targets, airEvidence, coverage = '';
  if (criterion.mode === 'referenced' || criterion.mode === 'unreferenced') {
    airEvidence = readAirEvidence();
    const freshReferences = nearbyAirReferences(archive.filename, {}, airEvidence.context);
    const coverageNow = reviewFrameUses(airEvidence.context, [], freshReferences.parsed).coverage;
    if (criterion.mode === 'unreferenced' && coverageNow !== 'assigned')
      throw Error('Complete assigned AIR coverage is unavailable. Verify the exact source and try again. Existing marks were kept.');
    if (coverageNow === 'unknown')
      throw Error('AIR reference coverage is unavailable. Verify the current source and try again. Existing marks were kept.');
    if (coverageNow === 'partial') coverage = 'Partial AIR coverage';
    targets = selectByEvidence(archive, criterion.mode, current, freshReferences);
  } else if (criterion.mode.startsWith('duplicate')) {
    const scan = await vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification, title: 'Comparing exact rendered sprite pixels', cancellable: true
    }, async (progress, token) => {
      let reported = 0;
      return scanExactRenderedDuplicates(archive, {
        cancelled: () => token.isCancellationRequested || !isCurrent(),
        onProgress: state => {
          const increment = state.total ? (state.processed - reported) * 100 / state.total : 0;
          reported = state.processed;
          progress.report({increment, message: `${state.processed}/${state.total} sprites · ${state.skipped} skipped`});
        }
      });
    });
    if (!isCurrent()) return;
    if (scan.cancelled) return vscode.window.showInformationMessage('Exact duplicate scan cancelled. Existing marks were kept.');
    if (scan.sourceFingerprint !== sourceFingerprint) throw new Error('The SFF changed during the duplicate scan. Existing marks were kept.');
    targets = exactDuplicateIndices(scan, criterion.mode, current.index).map(index => archive.sprites[index]).filter(Boolean);
    if (!scan.complete) {
      const reasons = {unresolvedLink:'unresolved links',undecodable:'undecodable',perSpritePixels:'per-sprite pixel limit',aggregatePixels:'scan pixel limit',rows:'row limit'};
      const detail = Object.entries(scan.skippedByReason).filter(([,count])=>count).map(([reason,count])=>`${count} ${reasons[reason]}`).join(', ');
      coverage = `Partial scan · ${scan.scanned}/${scan.total} compared · ${detail}`;
    }
  } else targets = selectByEvidence(archive, criterion.mode, current, references);
  const reread = readSff(archive.filename);
  if (sffBatchScope.archiveFingerprint(reread) !== sourceFingerprint) throw new Error('The SFF changed while selection evidence was being calculated. Reopen Select by; no marks were changed.');
  if (!targets.length) return vscode.window.showInformationMessage(coverage ? `${coverage}. No confirmed matches in the examined sprites. Existing marks were kept.` : 'No sprites match that selection rule. Existing marks were unchanged.');
  const items = targets.map(sprite => ({ label: `${sprite.group},${sprite.number}`, description: `${sprite.width}×${sprite.height} · ${sprite.format}/${sprite.colorDepth}-bit · ${spriteUsesDirectColor(sprite) ? 'direct color' : 'palette '+sprite.paletteIndex} · archive ${sprite.index}`, index: sprite.index, picked: true }));
  const reviewed = await vscode.window.showQuickPick(items, { title: coverage || `${criterion.label} — review ${items.length} match(es)`, placeHolder: coverage ? 'Only confirmed matches are listed. Skipped sprites remain unknown.' : 'Every result is checked initially. Uncheck exceptions before replacing the marked selection.', canPickMany: true, matchOnDescription: true });
  if (!reviewed || !isCurrent()) return;
  const finalArchive = readSff(archive.filename);
  if (sffBatchScope.archiveFingerprint(finalArchive) !== sourceFingerprint) throw new Error('The SFF changed after the selection was reviewed. Reopen Select by; no marks were changed.');
  if (airEvidence && readAirEvidence().fingerprint !== airEvidence.fingerprint)
    throw Error('The AIR evidence changed during review. Reopen Select by to review fresh matches. Existing marks were kept.');
  panel.webview.postMessage({ type: 'selection', indices: reviewed.map(item => item.index) });
  vscode.window.showInformationMessage(`Marked ${reviewed.length} reviewed sprite(s) using “${criterion.label}”.`);
}

async function showImageOptions(archive, message, readAirOwner) {
  const selection = await chooseSpriteScope(archive, message, 'Image metadata — choose sprite scope', { allowDuplicateIdentities: true });
  if (!selection) return;
  const { archive: current, targets } = revalidatedSpriteScope(archive, selection);
  const { owner, reason } = readAirOwner();
  const references = owner ? nearbyAirReferences(current.filename, { ownerDef: owner.defPath }) : null;
  const sources = references?.context.files || [];
  const [source] = sources;
  const assigned = references?.context.assigned && sources.length === 1 &&
    activeDefChoice.identity(source.filename) === activeDefChoice.identity(owner.airPath);
  const reviewed = assigned ? reviewFrameUses(references.context, [], references.parsed) : null;
  const partial = reviewed?.coverage === 'partial';
  let countExplanation = 'Counts are distinct Actions by group/index.';
  if (partial) {
    countExplanation = 'Partial coverage. Only observed Actions are counted.';
    if (reviewed.unresolvedActions)
      countExplanation += ` ${reviewed.unresolvedActions} Copy Action reference(s) could not be resolved.`;
  }
  const coverage = assigned
    ? `${source.label} from ${path.basename(owner.defPath)}${source.dirty ? ' (unsaved AIR editor buffer)' : ''}. ${countExplanation}`
    : `unavailable. ${reason || (!sources.length && references?.context.reason) || 'The assigned AIR could not be verified.'}`;
  const occurrences = new Map();
  for (const sprite of current.sprites) {
    const id = `${sprite.group},${sprite.number}`;
    occurrences.set(id, (occurrences.get(id) || 0) + 1);
  }
  const lines = [
    '# SFF image metadata', '', `Archive: ${current.filename}`, `Sprites: ${targets.length}`, `Assigned AIR: ${coverage}`, '',
    '| Group,Index | Size | Axis | Format | Depth | Palette | Link | Physical row (1-based) | Assigned AIR Actions by ID |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|'
  ];
  for (const sprite of targets) {
    const id = `${sprite.group},${sprite.number}`;
    const count = references?.get(id)?.length || 0;
    const observed = count ? `${count} observed` : 'Unknown';
    const countLabel = partial ? `${observed} (partial coverage)` : String(count);
    const uses = !assigned ? 'Unavailable' : occurrences.get(id) > 1 ? `${countLabel} by ID (duplicate physical rows)` : countLabel;
    lines.push(`| ${id} | ${sprite.width}×${sprite.height} | ${sprite.axisX},${sprite.axisY} | ${sprite.format} | ${sprite.colorDepth}-bit | ${spriteUsesDirectColor(sprite) ? 'Direct color' : sprite.paletteIndex} | ${sprite.dataSize === 0 ? sprite.link : '—'} | ${sprite.index + 1} | ${uses} |`);
  }
  lines.push('', '> Pixel transforms remain non-destructive exports. Use Change Image or the SprMaker2 source workflow to commit replacement pixels.');
  const document = await vscode.workspace.openTextDocument({ language: 'markdown', content: lines.join('\n') });
  await vscode.window.showTextDocument(document, { preview: false });
}

function runFfmpeg(args) {
  const executable = vscode.workspace.getConfiguration('ikemenZss').get('ffmpegPath', 'ffmpeg');
  const result = spawnSync(executable, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true, encoding: 'utf8' });
  if (result.error) throw new Error(`FFmpeg could not start: ${result.error.message}`);
  if (result.status !== 0) throw new Error(result.stderr || `FFmpeg exited with code ${result.status}.`);
}

async function processSpriteImages(archive, message, action, assertCurrent) {
  const selection = await chooseSpriteScope(archive, message, `${action} — choose sprite scope`, { allowDuplicateIdentities: true }); if (!selection) return;
  assertCurrent?.();
  const destination = await vscode.window.showOpenDialog({ title: 'Choose an output folder', canSelectFiles: false, canSelectFolders: true, canSelectMany: false }); if (!destination || !destination[0]) return;
  assertCurrent?.();
  let filter = '', suffix = action;
  if (action === 'resize') { const value = await vscode.window.showInputBox({ title: 'Resize percentage', prompt: 'Enter a percentage such as 200 or 50.', value: '200', validateInput: (v) => /^\d+(?:\.\d+)?$/.test(v) && Number(v) > 0 ? undefined : 'Enter a positive percentage.' }); if (!value) return; filter = `scale=iw*${Number(value) / 100}:ih*${Number(value) / 100}:flags=neighbor`; suffix = `resize_${value}pct`; }
  if (action === 'crop') { const value = await vscode.window.showInputBox({ title: 'Crop rectangle', prompt: 'Enter width,height,x,y.', value: '64,64,0,0', validateInput: (v) => /^\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*\d+$/.test(v) ? undefined : 'Enter width,height,x,y.' }); if (!value) return; const [w, h, x, y] = value.split(',').map(Number); filter = `crop=${w}:${h}:${x}:${y}`; }
  if (action === 'rotate') { const value = await vscode.window.showQuickPick([{ label: '90° clockwise', filter: 'transpose=1', suffix: 'rotate_cw' }, { label: '90° counter-clockwise', filter: 'transpose=2', suffix: 'rotate_ccw' }, { label: '180°', filter: 'hflip,vflip', suffix: 'rotate_180' }], { title: 'Rotation' }); if (!value) return; filter = value.filter; suffix = value.suffix; }
  assertCurrent?.();
  const { archive: current } = revalidatedSpriteScope(archive, selection), plan = planSpritePngExports(current, selection.scope.indices), temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemen-sff-process-')), writes = [];
  try {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `${action}: processing ${plan.length} sprite(s)` }, async () => { for (const item of plan) { const base = path.parse(item.filename).name, input = path.join(temp, `${base}.png`), staged = path.join(temp, `${base}_${suffix}.png`); fs.writeFileSync(input, spritePng(current, item.sprite)); runFfmpeg(['-i', input, '-vf', filter, staged]); writes.push([path.join(destination[0].fsPath, path.basename(staged)), fs.readFileSync(staged)]); } });
    assertCurrent?.();
    transactionalWriteSet(fs, writes, { label: `export-sff-${action}-${selection.scope.mode}-${selection.scope.resolutionHash.slice(0, 12)}`, allowExisting: false, backup: false, journal: false });
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  vscode.window.showInformationMessage(`${action} created ${plan.length} non-destructive PNG output(s) atomically from the reviewed ${selection.scope.mode} scope.`);
}

async function saveAlignedImages(archive, message, assertCurrent) {
  const selection = await chooseSpriteScope(archive, message, 'Aligned export — choose sprite scope', { allowDuplicateIdentities: true }); if (!selection) return;
  assertCurrent?.();
  const destination = await vscode.window.showOpenDialog({ title: 'Choose the aligned-image folder', canSelectFiles: false, canSelectFolders: true, canSelectMany: false }); if (!destination || !destination[0]) return;
  assertCurrent?.();
  const { archive: current } = revalidatedSpriteScope(archive, selection), plan = planSpritePngExports(current, selection.scope.indices), targets = plan.map(item => item.sprite);
  const left = Math.max(...targets.map((s) => s.axisX)), top = Math.max(...targets.map((s) => s.axisY)), right = Math.max(...targets.map((s) => s.width - s.axisX)), bottom = Math.max(...targets.map((s) => s.height - s.axisY)), width = left + right, height = top + bottom, temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemen-sff-aligned-')), writes = [];
  try {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Aligning ${targets.length} sprite(s)` }, async () => { for (const item of plan) { const sprite = item.sprite, base = path.parse(item.filename).name, input = path.join(temp, `${base}.png`), staged = path.join(temp, `${base}_aligned.png`); fs.writeFileSync(input, spritePng(current, sprite)); runFfmpeg(['-i', input, '-vf', `pad=${width}:${height}:${left - sprite.axisX}:${top - sprite.axisY}:color=0x00000000`, staged]); writes.push([path.join(destination[0].fsPath, path.basename(staged)), fs.readFileSync(staged)]); } });
    assertCurrent?.();
    transactionalWriteSet(fs, writes, { label: `export-sff-aligned-${selection.scope.mode}-${selection.scope.resolutionHash.slice(0, 12)}`, allowExisting: false, backup: false, journal: false });
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  vscode.window.showInformationMessage(`Exported ${targets.length} images atomically, aligned to a shared ${width}×${height} canvas from the reviewed ${selection.scope.mode} scope.`);
}

function runSffSpriteImageExport(archive, action, message, assertCurrent) {
  if (action === 'exportSprites') return exportSprites(archive, message, assertCurrent);
  if (action === 'saveAligned') return saveAlignedImages(archive, message, assertCurrent);
  if (action === 'cropImages') return processSpriteImages(archive, message, 'crop', assertCurrent);
  throw new Error('Unsupported sprite image export.');
}

async function splitSpriteChannels(archive, message) {
  const selection = await chooseSpriteScope(archive, message, 'Split channels — choose sprite scope', { allowDuplicateIdentities: true }); if (!selection) return; const destination = await vscode.window.showOpenDialog({ title: 'Choose the channel-output folder', canSelectFiles: false, canSelectFolders: true, canSelectMany: false }); if (!destination || !destination[0]) return; const { archive: current } = revalidatedSpriteScope(archive, selection), plan = planSpritePngExports(current, selection.scope.indices), temp = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemen-sff-channels-')), writes = [];
  try {
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Splitting ${plan.length} sprite(s) into RGBA channels` }, async () => { for (const item of plan) { const base = path.parse(item.filename).name, input = path.join(temp, `${base}.png`); fs.writeFileSync(input, spritePng(current, item.sprite)); for (const channel of ['r', 'g', 'b', 'a']) { const staged = path.join(temp, `${base}_${channel}.png`); runFfmpeg(['-i', input, '-vf', `extractplanes=${channel}`, staged]); writes.push([path.join(destination[0].fsPath, path.basename(staged)), fs.readFileSync(staged)]); } } });
    transactionalWriteSet(fs, writes, { label: `export-sff-channels-${selection.scope.mode}-${selection.scope.resolutionHash.slice(0, 12)}`, allowExisting: false, backup: false, journal: false });
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  vscode.window.showInformationMessage(`Created channel images atomically for ${plan.length} sprite(s) from the reviewed ${selection.scope.mode} scope.`);
}

// This viewer and its selected sprite, as the place Back returns to.
function viewerHistoryPoint(panel, filename, owner) {
  const navigation = require('./viewer_navigation'), selected = sffRetainedState(owner).selected, sprite = selected && owner.archive.sprites[selected.physicalIndex];
  const navigationSelection = sprite ? { physicalIndex: selected.physicalIndex, group: sprite.group, number: sprite.number } : undefined;
  return navigation.currentPoint(filename, 'sff', { navigationSelection }, panel);
}

function openCreatorFromViewer(panel, filename, owner, open) {
  return require('./viewer_navigation').openAdvancedCreator(viewerHistoryPoint(panel, filename, owner), open);
}

// Every message of this page that opens or focuses the separate Sprite Browser. The inline sprite sidebar sends none of them.
const BROWSER_COMMANDS = new Set(['sff.browseLists', 'sff.openBrowser', 'sff.toggleBrowser']);
function opensSpriteBrowser(message) {
  switch (message?.type) {
    case workspaceDestinations.MESSAGE: return ['spriteBrowser', 'floating'].includes(message.option);
    case 'sffViewerMenuOpen': return message.action === 'lists';
    case 'ikemenBrowserShortcut': case 'openLayerBrowser': return true;
    case 'viewerToolbarAction': return BROWSER_COMMANDS.has(String(message.actionId).replace(/^command\./, ''));
    case 'viewerToolbarCommand': case 'command': return BROWSER_COMMANDS.has(message.command);
    case require('./universal_toolbar_webview').MESSAGE_TYPE: return message.slotId === 'viewer-browser';
    default: return false;
  }
}

async function populateSffPanel(panel, filename, session = {}, transitionServices = {}) {
  filename=path.resolve(filename);
  let ownerDefs=[...new Set((session.ownerDefs||[session.ownerDef]).filter(value=>typeof value==='string'&&path.isAbsolute(value)).map(value=>path.resolve(value)))];
  if(ownerDefs.some(isClosingOwner)){
    if(session.validateBindingChange)throw Error('A character owner is closing. The current SFF Viewer was kept.');
    panel.dispose();return false;
  }
  const ownerFor=transitionServices.ownerFor||((value)=>sffPanelOwners.get(value)),panelFor=transitionServices.panelFor||((value)=>sffPanelsByFile.get(value)),publishOwnerUnavailable=transitionServices.publishOwnerUnavailable||publishSffHistoryOwnerUnavailable;
  const key = panelKey(filename),previousOwner=ownerFor(panel),transferPinned=session.transferPinned===true||(previousOwner?.transferPinned===true&&session.transferPinned!==false),transferRole=boundedSffText(session.transferRole||previousOwner?.transferRole||(transferPinned?'endpoint':''),32),transferSessionId=boundedSffText(session.transferSessionId||previousOwner?.transferSessionId||'',128),transferCallbacks=session.transferCallbacks||previousOwner?.transferCallbacks||null;
  const retainedOwner=(!previousOwner||panelKey(previousOwner.filename)===key)?(session.activeOwnerDef||previousOwner?.activeOwner?.defPath):'';
  const choice=transferPinned||session.skipOwnerSelection===true?{owner:null,candidates:[]}:await activeDefChoice.chooseOwner(vscode,filename,'sff',ownerDefs,{
    explicit:session.ownerDef||retainedOwner,storage:sffOwnerChoiceStorage,prompt:!previousOwner
  });
  if(choice.stale)throw Error('The character DEF changed while picking an owner. Review it again.');
  const activeOwner=choice.owner,unresolvedOwner=!activeOwner&&(choice.explicit||choice.unreadable?.length||choice.candidates.length>1);
  const semanticOwners=activeOwner?[activeOwner.defPath]:[];
  const previousFilename=previousOwner?.filename||'',switchingFile=Boolean(previousFilename&&panelKey(previousFilename)!==key);
  if(previousOwner?.transferPinned&&switchingFile)throw new Error('A pinned SFF Transfer endpoint can only change through its explicit local Transfer action.');
  const occupied=!transferPinned?panelFor(key):null;if(occupied&&occupied!==panel&&session.assetOpenMode!=='new'&&!(previousOwner&&!switchingFile&&sffPanelsByFile.hasValue(key,panel)))throw new Error('The destination SFF already has another ordinary viewer open.');
  const archive = session.archive||await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Reading ${path.basename(filename)}` }, () => Promise.resolve(readSff(filename)));
  if (session.sourceGuard && (session.sourceGuard() !== true || session.sourceFingerprint !== hash(archive.buffer))) {
    if (!previousOwner) panel.dispose();
    session.cancelSourceNavigation?.();
    return false;
  }
  const mediaRecovery=require('./media_recovery_snapshots'),axisRecoveryEnabled=mediaRecovery.enabled(vscode,filename),axisRecoveryStore=mediaRecovery.current();
  let axisRecoveryHash=null,axisRecoveryOffered=false,axisRecoveryPaused=false;
  const clearAxisRecovery=()=>{if(axisRecoveryEnabled&&axisRecoveryHash)axisRecoveryStore.clear(filename,'sff-axes',axisRecoveryHash);axisRecoveryHash=null;};
  const sourceFingerprint=hash(archive.buffer);if(session.sourceFingerprint&&session.sourceFingerprint!==sourceFingerprint)throw new Error('The destination SFF changed after switch validation.');
  if (session.validateBindingChange) await session.validateBindingChange(activeOwner, archive);
  previousOwner?.cleanup?.();
  if(previousOwner)require('./sff_gesture_service').disposed(panel);
  if(previousOwner&&!previousOwner.transferPinned)sffPanelsByFile.release(panelKey(previousOwner.filename),panel);
  const changedLayoutOwner=previousOwner&&(switchingFile ||
    (previousOwner.activeOwner?.defPath||'')!==(activeOwner?.defPath||''));
  const owner=previousOwner||{panel,instanceId:++sffPanelSequence,disposed:false,generation:0,retainedState:normalizeSffRetainedState({})};
  Object.assign(owner,{duplicateTab:session.assetOpenMode==='new'||previousOwner?.duplicateTab===true,filename,archive,sourceFingerprint,ownerDefs,activeOwner,unresolvedOwner,transferPinned,transferRole,transferSessionId,transferCallbacks,unavailable:false,draftPending:false,entityIdentity:String(session.entityIdentity||''),generation:owner.generation+1,busy:0});
  if(transferPinned)require('./asset_workspace').pinTransfer(panel,transferSessionId);
  // Direct opens discover the local assignments before session ownerDefs is populated.
  // Use that verified set only for geometry. Keep the original session key for edits and selection.
  owner.geometryDefs = session.pickerGeometryDefs || (ownerDefs.length ? null : choice.candidates.map(row => row.defPath));
  const reopenedState=!previousOwner&&!session.retainedState&&!panel.pendingReference?closedSffViewStates.restore(owner):null;
  const retainedInput=session.retainedState||reopenedState||owner.retainedState;
  // A change of ordinary owner must not carry the previous DEF's layout.
  // Transfer has its own presentation and retains its existing sizing rules.
  // Restore only the destination DEF's validated geometry, never its selection or draft.
  const targetGeometry = changedLayoutOwner && !switchingFile && !transferPinned && !unresolvedOwner && activeOwner
    ? closedSffViewStates.restoreGeometry(owner) : null;
  const retainedView=transferPinned||unresolvedOwner ? {...retainedInput,paneLayout:undefined}
    : changedLayoutOwner ? {...retainedInput,paneLayout:undefined,visibility:undefined,widths:undefined,drawer:undefined,...targetGeometry}
    : retainedInput;
  owner.retainedState=retainedStateForArchive(archive,retainedView);sffPanelOwners.set(panel,owner);
  const bindingGeneration=owner.generation,isCurrent=()=>!owner.disposed&&sffPanelOwners.get(panel)===owner&&owner.generation===bindingGeneration&&owner.filename===filename&&owner.sourceFingerprint===sourceFingerprint,ownsBinding=()=>isCurrent()&&(transferPinned||sffPanelsByFile.hasValue(key,panel));
  let detachPaletteSession = () => {};
  let embeddedAddSpritesSession = null;
  activeSffPanel = panel;
  sffPanels.add(panel);
  const writerPreference = require('./sff_writer_preference');
  const detachWriterPreference = writerPreference.attach(panel);
  if(!transferPinned)sffPanelsByFile.set(key, panel);
  if(switchingFile){
    publishOwnerUnavailable(previousOwner,previousFilename,'That SFF Viewer switched to another file. Reopen this exact SFF to use its saved edit history.');
    if(!transferPinned)require('./sff_browser').refreshThumbnailStrip?.(previousFilename);
  }
  const onOwnersChanged=changed=>{const currentOwner=sffPanelOwners.get(panel);if(!currentOwner||currentOwner.disposed)return;const priorDefs=currentOwner.ownerDefs;currentOwner.ownerDefs=[...new Set((changed||[]).filter(value=>typeof value==='string'&&path.isAbsolute(value)).map(value=>path.resolve(value)))];
    if (priorDefs.length !== currentOwner.ownerDefs.length || priorDefs.some(def=>!currentOwner.ownerDefs.includes(def))) currentOwner.geometryDefs=null;
    panel.webview.postMessage({type:'sessionOwners',ownerDefs:currentOwner.ownerDefs});const items=connectedSffInventory(currentOwner.filename,currentOwner.ownerDefs).map(({id,label,current})=>({id,label,current}));panel.webview.postMessage({type:'connectedSffInventory',items});if(!currentOwner.transferPinned)require('./sff_browser').refreshThumbnailStrip?.(currentOwner.filename);};
  panel.title = `${transferPinned?`Transfer ${transferRole||'Endpoint'} · `:''}${characterLabel(filename)} · SFF: ${path.basename(filename)}`;
  // The active assignment can be verified even when a direct archive open did not supply ownerDefs.
  const authoringOwnerDef=transferPinned?'':activeOwner?.defPath||'';
  if(hasCharacterPanel(panel))rebindCharacterPanel(panel,filename,ownerDefs,authoringOwnerDef);
  else registerCharacterPanel(panel, filename, 'sff', undefined, { ownerDefs, authoringOwnerDef, verifiedOwnerNavigation:session.verifiedOwnerNavigation, standalone: session.standalone === true, restoredUnowned: session.restoredUnowned === true, onOwnersChanged });
  if(!sffPanelLifecycle.has(panel)){sffPanelLifecycle.add(panel);panel.onDidChangeViewState((event) => { if (event.webviewPanel.active) { activeSffPanel = event.webviewPanel; void sffPanelOwners.get(panel)?.refreshSourceBand?.(); } if (event.webviewPanel.visible) {void sffPanelOwners.get(panel)?.restoreDestinationControls?.();void publishSffThumbnailStripToViewer(sffPanelOwners.get(panel));} syncOrganizerShortcut(); });panel.onDidDispose(()=>{const current=sffPanelOwners.get(panel);if(current){publishSffHistoryOwnerUnavailable(current,current.filename,'The exact SFF Viewer closed. Reopen it to use saved edit history.');current.disposed=true;current.generation++;current.cleanup?.();try{current.transferCallbacks?.closed?.(current.transferHandleId||'');}catch(_){}if(!current.transferPinned){sffPanelsByFile.release(panelKey(current.filename),panel);require('./sff_browser').refreshThumbnailStrip?.(current.filename);}sffPaletteSyncByFile.delete(panel);sffPanelOwners.delete(panel);require('./sff_gesture_service').disposed(panel);}sffPanels.delete(panel);if(activeSffPanel===panel)activeSffPanel=null;syncOrganizerShortcut();});}
  syncOrganizerShortcut();
  if(!transferPinned)require('./sff_browser_dock').bind(panel,filename,()=>{const route=workspaceDestinations.ownerRoute(destinationSession,vscode,isClosingOwner),selected=sffRetainedState(owner)?.selected||owner.retainedState?.selected;return workspaceDestinations.unassigned(destinationSession)?{ownerDefs:[],selected}:route.available?{ownerDefs:[route.defPath],selected}:{reason:route.reason||'Choose the exact Character DEF first.'}});
  require('./entity_switch_runtime').attachEntitySurface(panel,{surfaceId:'sff.viewer',transferPinned,createAdapter:()=>createSffRetargetAdapter(panel)});
  const assetHistory=session.assetHistory||{undo:[],redo:[]};owner.assetHistory=assetHistory;
  const publishHistory=()=>{if(sffPanelOwners.get(panel)===owner)require('./edit_history_controls').publish(panel,assetHistory);return publishSffHistoryState(owner,filename,assetHistory);};
  const fieldAxes=new Map();
  let pendingHistory=null;
  const applyLegacyHistory=async direction=>{direction=direction==='redo'?'redo':'undo';const source=assetHistory[direction],target=assetHistory[direction==='undo'?'redo':'undo'],entry=source[source.length-1];if(!entry){panel.webview.postMessage({type:'assetHistoryUnavailable',direction,message:`There is no saved SFF viewer change to ${direction}.`});publishHistory();return false}try{if(entry.kind==='archive'){const buffer=direction==='undo'?entry.before:entry.after,selection=direction==='undo'?entry.beforeSelection:entry.afterSelection;transactionalWrite(fs,filename,buffer,sffMutationOptions(filename,`sff-viewer-${direction}-archive`,{expectedHash:hash(archive.buffer)}));source.pop();target.push(entry);await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:{...owner.retainedState,selected:selection||null,selectedIndex:selection?.physicalIndex||0}}));await require('./sff_browser').refresh(filename,selection);return true}const changes=direction==='undo'?entry.before:entry.after,buffer=bufferWithAxisChanges(archive,changes);transactionalWrite(fs,filename,buffer,sffMutationOptions(filename,`sff-viewer-${direction}`,{expectedHash:hash(archive.buffer)}));adoptWrittenBuffer(archive,buffer);for(const change of changes){archive.sprites[change.index].axisX=change.x;archive.sprites[change.index].axisY=change.y}source.pop();target.push(entry);panel.webview.postMessage({type:'assetHistoryApplied',bindingGeneration,direction,changes});publishHistory();return true}catch(error){panel.webview.postMessage({type:'assetHistoryUnavailable',direction,message:`Could not ${direction} the SFF viewer change: ${error.message}`});vscode.window.showErrorMessage(`Could not ${direction} the SFF viewer change: ${error.message}`);return false}};
  owner.historyAction=async direction=>{
    if(transferPinned)return applyLegacyHistory(direction);
    if(panel.visible!==false&&ownsBinding())
      return panel.webview.postMessage({type:'sffRequestFieldHistory',bindingGeneration,direction});
    const entry=assetHistory[direction==='redo'?'redo':'undo'].at(-1);
    try{
      assertHistoryScope();
      if(entry&&entry.kind!=='field-axis'&&entry.kind!=='field-name'&&!sffRetainedState(owner).dirty)
        return applyLegacyHistory(direction);
    }catch(error){
      await vscode.window.showInformationMessage(error.message);
      return false;
    }
    await vscode.window.showInformationMessage('Reveal the exact SFF Viewer before using Undo or Redo.');
    return false;
  };
  let organizationScope=sffViewOrganization.snapshot(archive),organizationBucket=viewOrganizationStore?.read(filename)||{generation:0,records:[]};
  const organizationPayload=()=>({generation:organizationBucket.generation,rows:organizationScope.rows.map(row=>({physicalIndex:row.physicalIndex,rowId:row.rowId})),items:organizationBucket.records.map(record=>sffViewOrganization.reconcile(record,organizationScope))});
  let pendingViewOrganization=null,pendingDeleteOrganization=null,panelLive=true;
  const paletteSessions = paletteWorkspaceService();
  paletteSessions.open(filename, { mode: 'workspace', origin: { surface: 'sff-viewer' } });
  detachPaletteSession = paletteSessions.attach(filename, `sff-viewer:${key}:${owner.instanceId}`, session => {if(isCurrent())panel.webview.postMessage({ type: 'paletteWorkspaceSession', session });});
  const references = unresolvedOwner ? new Map() : nearbyAirReferences(filename, {ownerDefs:semanticOwners});
  if (unresolvedOwner) {
    references.context = { files: [], assigned: false, unresolvedOwner: true,
      reason: 'Choose the exact Character DEF before using AIR references.' };
  }
  const animations = nearbyAirAnimations(filename, {ownerDefs:semanticOwners}, references.context, references.parsed);
  let connectedSffs=connectedSffInventory(filename,ownerDefs);
  let reviewData = { ...readReviewData(filename).archive, previewLayers:require('./preview_layers_store').loadPreviewLayers(filename,'sff',reviewStoreLocation(filename).root), viewOrganizationRows:organizationScope.rows,viewOrganizations:organizationPayload(), retainedState:owner.retainedState,bindingGeneration,sourceFingerprint, organizerShortcut:ORGANIZER_SHORTCUT_VIEWS.has(panel.viewType)&&!transferPinned, panelShortcuts:PANEL_SHORTCUT_VIEWS.has(panel.viewType)&&!transferPinned, transfer:transferPinned?{sessionId:transferSessionId,role:transferRole}:null, experience: workspaceExperience('sff', mode('assets', vscode.Uri.file(filename))), connectedSffs, sessionActiveOwnerDef:activeOwner?.defPath||'',sessionOwnerDefs: ownerDefs, sessionOwnershipVersion: 1, restoredUnowned: session.restoredUnowned === true };
  reviewData.activeOwnerLabel=activeOwner?path.basename(activeOwner.defPath)+(activeOwner.dirty?' (saved DEF; editor has unsaved changes)':''):unresolvedOwner?'Choose again · owner unresolved':'Choose';
  if(!transferPinned && activeOwner) reviewData.statusContext=sffStatusContext(activeOwner);
  const destinationBinding = require('node:crypto').randomUUID();
  const destinationSession = { sffPath: filename, airPath: activeOwner?.airPath, archive, boundBytes: archive.buffer, activeOwner,
    candidateCount: choice.candidates.length, unresolvedOwner, transferPinned, panel,
    bindingGeneration, binding: destinationBinding, archiveStamp: workspaceDestinations.fileStamp(filename),
    runContext: { filename, binding: destinationBinding, transferPinned } };
  const inspectorOwnerStamp=activeOwner&&workspaceDestinations.fileStamp(activeOwner.defPath);
  const inspectorOwnerPaths=JSON.stringify(owner.ownerDefs.map(panelKey).sort());
  if (!transferPinned) {
    reviewData.workspaceDestinations = workspaceDestinations.projection(destinationSession, vscode, isClosingOwner);
    destinationSession.projectExplorer = projectExplorer.snapshot(workspaceDestinations.ownerRoute(destinationSession, vscode, isClosingOwner), workspaceDestinations.fileStamp);
    reviewData.projectExplorer = projectExplorer.projection(destinationSession.projectExplorer, destinationBinding);
  }
  const refreshStatusContext = async () => {
    if (transferPinned || !ownsBinding() || panel.visible === false) return;
    reviewData.statusContext=activeOwner?sffStatusContext(activeOwner):null;
    try { await panel.webview.postMessage({type:'sffStatusContext',bindingGeneration,sourceFingerprint,context:reviewData.statusContext}); } catch (_) { /* Refreshed when this binding becomes visible. */ }
  };
  owner.refreshSourceBand = async (issue = '') => {
    if (transferPinned || !ownsBinding() || panel.visible === false) return;
    void refreshStatusContext();
    const state = workspaceDestinations.sourceBandState(destinationSession, vscode, isClosingOwner);
    try { await panel.webview.postMessage({ type: workspaceDestinations.SOURCE_STATE, binding: destinationBinding, state, issue }); }
    catch (_) { /* A hidden or disposed panel can request a fresh display when shown again. */ }
  };
  let destinationUnlockPending = false;
  owner.restoreDestinationControls = async () => {
    if (!destinationUnlockPending || !ownsBinding() || panel.visible === false) return;
    try { if (await panel.webview.postMessage({ type: 'sffBindingUnlock' })) destinationUnlockPending = false; }
    catch (_) { /* Retry when the owning webview becomes visible again. */ }
  };
  const renderPanel=()=>{panel.webview.html=require('./asset_workspace').decorate(panel,filename,'sff',viewerHtml(panel.webview,archive,references,animations,reviewData));if(!transferPinned)panel.webview.html=require('./sff_gesture_client').inject(panel.webview.html);};
  const resource = vscode.Uri.file(filename);
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(resource);
  const masterFiles = masterLocation(filename, workspaceFolder ? workspaceFolder.uri.fsPath : path.dirname(filename));
  reviewData.sharedLayout=require('./shared_character_layers').bind(panel,filename,reviewData.previewLayers);
  const paletteGameRoot = reviewStoreLocation(filename).root;
  let userContext = characterPaletteContext(filename, paletteGameRoot);
  const referencePalettes = new Map(), referencePaths = new Map(), manualPaletteFiles = new Map(), hiddenPaletteFiles = new Set();
  let referenceSequence = 0;
  const postPaletteState = (message) => { if(!isCurrent())return false;panel.webview.postMessage(message); require('./sff_browser').update(filename, message);return true; };
  const sendReferencePalettes = (focusedId = null) => postPaletteState({
    type: 'referencePaletteList', focusedId,
    items: [...referencePalettes.values()].map((item) => ({ id: item.id, name: item.name, kind: item.kind, colors: item.colors }))
  });
  const sendMasterStatus = () => {
    const snapshot = readMasterSnapshot(masterFiles);
    if (!snapshot) { postPaletteState({ type: 'masterStatus', exists: false }); return; }
    postPaletteState({ type: 'masterStatus', exists: true, file: masterFiles.json, indexedCount: (snapshot.indexedSprites || []).length, comparison: compareMasterSnapshot(archive, snapshot) });
  };
  const sendPaletteLibrary = (selected = []) => {
    const root = vscode.workspace.getConfiguration('ikemenZss', resource).get('paletteLibraryPath', '');
    const libraryFiles = paletteLibraryFiles(root).filter((item) => !hiddenPaletteFiles.has(path.resolve(item).toLowerCase())), libraryKeys = new Set(libraryFiles.map((item) => path.resolve(item).toLowerCase()));
    const items = [...libraryFiles.map((source) => ({ path: source, label: path.relative(root, source).replace(/\\/g, '/'), source: 'folder' })), ...[...manualPaletteFiles.values()].filter((source) => !hiddenPaletteFiles.has(path.resolve(source).toLowerCase()) && !libraryKeys.has(path.resolve(source).toLowerCase())).map((source) => ({ path: source, label: `Selected file — ${path.basename(source)} — ${path.dirname(source)}`, source: 'files' }))];
    const plan = readPalettePlan(filename), staged = [...plan.palettes, ...plan.deletions.map((entry) => ({ ...entry, kind: 'deletion', name: entry.lifecycleId ? `Delete temporary palette · ${entry.lifecycleId}` : 'Delete embedded palette' }))];
    const status = staged.length ? 'reviewed-plan' : 'none';
    if (panel.pendingWorkshopSelection) {
      const prior = paletteSessions.snapshot(filename), observed = planEvidence(filename);
      // Opening the target reads the shared plan before its deferred sprite handoff.
      // Keep real plan changes visible without advancing the source on a no-op read.
      if (!sameEvidence(prior.plan, observed) || prior.plan.modifiedTimeMs !== observed.modifiedTimeMs || prior.facts.staged !== status)
        paletteSessions.update(filename, prior.revision, { plan: observed, facts: { staged: status } });
    } else paletteSessions.refreshFacts(filename, { staged: status });
    postPaletteState({ type: 'paletteLibraryList', root, manualCount: manualPaletteFiles.size, selected: selected.map((item) => path.resolve(item)), items, staged, shifts: plan.shifts });
  };
  const sendUserPaletteLibrary = () => {
    userContext = characterPaletteContext(filename, paletteGameRoot);
    const items = listUserPalettes(paletteGameRoot, userContext.characterId).map((item) => ({ id: item.id, name: item.name, parent: item.parent, modified: item.modified, warning: item.warning || '' }));
    postPaletteState({ type: 'userPaletteList', root: userPaletteRoot(paletteGameRoot, userContext.characterId), context: userContext, items });
  };
  sffPaletteSyncByFile.set(panel, () => { sendReferencePalettes(); sendMasterStatus(); sendPaletteLibrary(); sendUserPaletteLibrary(); const profile = vscode.workspace.getConfiguration('ikemenZss', resource).get('sffNamingProfile', 'none'); postPaletteState({ type: 'paletteAudit', audit: auditPaletteSetup(archive, profile) }); });


  panel.webview.options = { enableScripts: true };
  owner.reviewArchiveStorage=async(message, context)=>{
    const current=()=>{
      if(!ownsBinding()||(context&&transferPinned))return false;
      context?.assertCurrent();
      return true;
    };
    if(owner.archiveReviewActive||owner.browserTransformHandoff)
      throw Error('Close the current sprite review before opening Archive Order and Storage.');
    owner.archiveReviewActive=true;
    try{
      return await require('./sff_archive_storage_ui').run(vscode,filename,archive,message,{
        isCurrent:current,
        apply:async plan=>{
          if(context)await context.checkDraft();
          if(!current())throw Error('The archive changed before the reviewed storage changes could be saved.');
          transactionalWrite(fs,filename,plan.buffer,sffMutationOptions(filename,'sff-'+plan.operation,{expectedHash:plan.sourceHash}));
          const oldIndex=Number.isInteger(message.selectedIndex)?message.selectedIndex:0,newIndex=plan.order.indexOf(oldIndex),before=archive.sprites[oldIndex],after=plan.archive.sprites[newIndex];
          const beforeSelection=before?{physicalIndex:oldIndex,group:before.group,number:before.number}:null,afterSelection=after?{physicalIndex:newIndex,group:after.group,number:after.number}:null;
          assetHistory.undo.push({kind:'archive',before:archive.buffer,after:plan.buffer,beforeSelection,afterSelection});
          while(assetHistory.undo.length>20)assetHistory.undo.shift();assetHistory.redo.length=0;
          await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:{...owner.retainedState,selected:afterSelection,selectedIndex:newIndex,marked:[]}}));
          await require('./sff_browser').refresh(filename,afterSelection);
        }
      });
    }finally{owner.archiveReviewActive=false;}
  };
  owner.reviewMediaIni=async(action,context)=>{
    const current=()=>{
      if(!ownsBinding()||(context&&transferPinned))return false;
      context?.assertCurrent();
      return true;
    };
    if(owner.archiveReviewActive||owner.browserTransformHandoff)
      throw Error('Close the current sprite review before opening an INI manifest.');
    owner.archiveReviewActive=true;
    try{
      return await require('./sff_media_interchange_ui').run(vscode,filename,archive,action,{
        isCurrent:current,beforeCommit:context?.checkDraft,
        writeSet:writes=>transactionalWriteSet(fs,writes,sffMutationOptions(filename,'sff-export-media-ini',{allowExisting:false,aggregateJournal:true})),
        apply:async plan=>{
          transactionalWrite(fs,filename,plan.buffer,sffMutationOptions(filename,'sff-import-media-ini',{expectedHash:plan.sourceHash}));
          assetHistory.undo.push({kind:'archive',before:archive.buffer,after:plan.buffer});
          while(assetHistory.undo.length>20)assetHistory.undo.shift();assetHistory.redo.length=0;
          await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory}));
          await require('./sff_browser').refresh(filename);
        }
      });
    }finally{owner.archiveReviewActive=false;}
  };
  owner.reviewSprmakerCopy=async context=>{
    const validate=()=>{
      if(!isCurrent()||(context&&(!ownsBinding()||transferPinned)))
        throw Error('The originating SFF viewer changed or closed.');
      context?.assertCurrent();
    };
    if(owner.archiveReviewActive||owner.browserTransformHandoff)
      throw Error('Close the current sprite review before opening a SprMaker-compatible copy.');
    owner.archiveReviewActive=true;
    try{
      return await require('./sff_sprmaker_copy_workspace').save({
        vscode,archive,context:sffExtensionContext,validate,beforeCommit:context?.checkDraft
      });
    }finally{owner.archiveReviewActive=false;}
  };
  let duplicateReview;
  const sameDuplicateSource=(left,right)=>left?.physicalIndex===right?.physicalIndex&&left?.group===right?.group&&left?.number===right?.number;
  const assertOwnerFresh=(write=false)=>{
    if(!activeOwner){if(unresolvedOwner)throw Error('Choose a verified character DEF before continuing.');return;}
    const fresh=activeDefChoice.readOwner(filename,'sff',activeOwner.defPath,{openDocuments:vscode.workspace.textDocuments||[]});
    if(!fresh||fresh.defHash!==activeOwner.defHash)throw Error('The selected character DEF changed. Choose its current owner again.');
    if(write&&fresh.dirty)throw Error('Save or revert the selected character DEF before writing.');
    return fresh;
  };
  const assertProjectFileScope=focused=>{
    if(transferPinned||!ownsBinding()||(focused&&(panel.active!==true||panel.visible===false)))
      throw Error('Focus the exact ordinary SFF Viewer before using its File actions.');
    if(vscode.workspace.isTrusted===false)throw Error('The active workspace does not allow SFF saves.');
    if((owner.ownerDefs.length&&!activeOwner)||
        (activeOwner&&(!inspectorOwnerStamp||workspaceDestinations.fileStamp(activeOwner.defPath)!==inspectorOwnerStamp)))
      throw Error('Choose the exact current Character DEF before using File actions.');
    assertOwnerFresh(true);
    if(hash(fs.readFileSync(filename))!==hash(archive.buffer))
      throw Error('The bound SFF changed. Reopen this Viewer before saving.');
  };
  const fileStatus=text=>ownsBinding()&&panel.webview.postMessage({type:'sffFileActionStatus',text});
  owner.requestProjectFileAction=async action=>{
    try{
      assertProjectFileScope(true);
      if(owner.fileCopyPending||owner.archiveReviewActive||owner.inspectorArchiveReview||owner.spriteTransformReview)
        throw Error('Finish the current SFF file action or review before saving.');
      if(action==='autoSave')await require('./save_controls').toggle(filename);
      else if(action==='save'||action==='copy')await panel.webview.postMessage({type:action==='save'?'ikemenFileSave':'ikemenFileSaveAs'});
    }catch(error){await fileStatus(error.message);}
  };
  const captureCopyAxes=async()=>{
    let snapshot;
    const captured=await require('./asset_workspace').capture(panel,value=>{snapshot=value;},'sff-copy-snapshot');
    if(!captured||!Array.isArray(snapshot?.changes)||snapshot.changes.length>archive.sprites.length)
      throw Error('Finish the current field or SFF review before saving a copy.');
    const indices=new Set();
    return snapshot.changes.map(change=>{
      if(!Number.isSafeInteger(change?.index)||!archive.sprites[change.index]||indices.has(change.index)||
          ![change.x,change.y].every(value=>Number.isInteger(value)&&value>=-32768&&value<=32767))
        throw Error('The pending sprite axes could not be verified. Review this SFF before saving a copy.');
      indices.add(change.index);
      return {index:change.index,x:change.x,y:change.y};
    }).sort((a,b)=>a.index-b.index);
  };
  const assertHistoryScope=()=>{
    assertProjectFileScope(false);
    if(pendingHistory||owner.fileCopyPending||owner.archiveReviewActive||owner.inspectorArchiveReview||owner.spriteTransformReview)
      throw Error('Finish the current SFF action before using Undo or Redo.');
  };
  const historyResult=(requestId,data)=>panel.webview.postMessage({type:'sffFieldHistoryResult',bindingGeneration,requestId,...data});
  const validHistoryAxis=value=>value&&[value.x,value.y].every(number=>Number.isInteger(number)&&number>=-32768&&number<=32767);
  const recordFieldEdit=edit=>{
    if(edit?.kind==='axis'){
      const sprite=archive.sprites[edit.index];
      if(!sprite||sprite.group!==edit.group||sprite.number!==edit.number||
          !validHistoryAxis(edit.before)||!validHistoryAxis(edit.after)||
          (edit.before.x===edit.after.x&&edit.before.y===edit.after.y))return;
      fieldAxes.set(edit.index,edit.after);
    }else if(edit?.kind==='name'){
      if(!archive.sprites.some(sprite=>sprite.group+','+sprite.number===edit.key)||
          typeof edit.before!=='string'||typeof edit.after!=='string'||edit.before===edit.after)return;
    }else return;
    assetHistory.undo.push({...edit,kind:edit.kind==='axis'?'field-axis':'field-name'});
    if(assetHistory.undo.length>100)assetHistory.undo.shift();
    assetHistory.redo.length=0;
    publishHistory();
  };
  let localPaletteDraftRevision = null, lastEmbeddedPaletteSelection = null;
  const receive=async (message) => {
    if(message?.type==='sffFileAction'){
      if(message.bindingGeneration===bindingGeneration)return owner.requestProjectFileAction(message.action);
      return;
    }
    if (!message||!isCurrent()) return;
    // Keep the provisional first sprite from feeding back to the originating Workshop.
    if (message.type === 'sffSelection' && panel.pendingWorkshopSelection) return;
    if (message.type === workspaceDestinations.MESSAGE || message.type === workspaceDestinations.runMessage || message.type === projectExplorer.MESSAGE) {
      const current = () => !transferPinned && ownsBinding();
      const clean = () => current() && !sffRetainedState(owner).dirty;
      if (!current() || panel.active !== true || panel.visible === false || owner.busy !== 1 || message.binding !== destinationBinding) return;
      let locked = false, selected = null, warning, result;
      try {
        result = await workspaceDestinations.handle(message, destinationSession, vscode, {
          current: clean, closing: isClosingOwner,
          capture: async () => {
            locked = true;
            const captured = await require('./asset_workspace').capture(panel, snapshot => {
              selected = normalizeSffRetainedState({ selected: snapshot.reference }).selected;
            }, 'sff-binding-commit');
            if (!captured || !clean()) throw Error(workspaceDestinations.WAIT);
          },
          selection: () => selected
        });
        if (current() && !clean()) warning = workspaceDestinations.WAIT;
      } catch (error) {
        if (current()) {
          if (['animationViewer', 'floating'].includes(message.option)) await owner.refreshSourceBand(error.message);
          warning = error.message;
        }
      }
      finally {
        if (locked && ownsBinding()) {
          destinationUnlockPending = true;
          await owner.restoreDestinationControls();
        }
      }
      if (result === 'project-focus-current' && !warning && clean()) {
        await panel.webview.postMessage({type:'sffProjectExplorerFocus', binding:destinationBinding});
      }
      // The destination and its lock are finished before showing an actionless warning.
      if (warning && current()) {
        void Promise.resolve().then(() => vscode.window.showWarningMessage(warning)).catch(() => {});
      }
      return;
    }
    if (message.type === 'sffViewerAddImages') {
      const say = text => { if (ownsBinding()) void panel.webview.postMessage({ type: 'sffGestureStatus', text }); };
      const current = () => !transferPinned && ownsBinding() && !sffRetainedState(owner).dirty;
      try {
        if (transferPinned || !ownsBinding() || Number(message.bindingGeneration) !== bindingGeneration || message.sourceFingerprint !== sourceFingerprint)
          throw Error('This SFF Viewer changed. Reopen it and add the images again. Nothing was added.');
        if (sffRetainedState(owner).dirty) throw Error('Save or discard pending SFF edits before adding images. Nothing was added.');
        if (unresolvedOwner) throw Error('Choose the Character DEF for this SFF before adding images. Nothing was added.');
        await require('./sff_browser').addViewerImages({ uri: vscode.Uri.file(filename), message, ownerDefs: activeOwner ? [activeOwner.defPath] : owner.ownerDefs,
          selected: sffRetainedState(owner).selected, sourceFingerprint, isCurrent: current, say });
      } catch (error) { say(error.message); vscode.window.showErrorMessage(error.message); }
      return;
    }
    const palettePreviewSpriteIndex=owner.retainedState?.selected?.physicalIndex??null;
    if (message.type === 'importPsdCostumeBank') {
      if (transferPinned || Number(message.bindingGeneration) !== bindingGeneration || !ownsBinding()) return;
      try {
        if (owner.retainedState?.dirty) throw Error('Save pending sprite edits before importing a PSD layer.');
        const composition = require('./preview_layers_model').normalizePreviewLayers(require('./sff_sprite_request_authority').validateSffPreviewLayerSources(message.value));
        const result = await require('./psd_costume_bank_workspace').openPsdCostumeBank({sffPath:filename,
          expectedHash:hash(archive.buffer), isCurrent:() => ownsBinding() && !owner.retainedState?.dirty});
        if (!result || !ownsBinding()) return;
        const slot = composition.layers.find(item => item.enabled && item.source.kind === 'bank' && item.source.bank === result.bank && item.id !== 'base') ||
          composition.layers.find(item => item.id !== 'base' && !item.enabled);
        if (slot) {
          Object.assign(slot, {enabled:true, visible:true, label:result.label || 'PSD layer', source:{...slot.source, kind:'bank', bank:result.bank}});
          composition.primary = slot.id;
          composition.selected = [slot.id];
          require('./preview_layers_store').savePreviewLayers(filename,'sff',composition,reviewStoreLocation(filename).root);
        } else {
          vscode.window.showInformationMessage('All four preview layers are occupied. Choose Follow base (group +' + result.bank * 10000 + ') on a layer to preview the imported sprites.');
        }
        await populateSffPanel(panel, filename, viewerSession(owner));
        panel.reveal(panel.viewColumn);
        await require('./sff_browser').refresh(filename);
        if(result.bakeRequest){
          try { await openSilhouetteBakeReview(vscode.Uri.file(filename),result.bakeRequest); }
          catch(error){ await vscode.window.showWarningMessage('The PSD layer bank was saved. Silhouette review could not open. '+error.message); }
        }
      } catch (error) { vscode.window.showErrorMessage(error.message); }
      return;
    }
    const assertInspectorArchiveBinding=task=>{
      if(!ownsBinding()||message.bindingGeneration!==bindingGeneration||message.sourceFingerprint!==sourceFingerprint||
          !destinationSession.archiveStamp||workspaceDestinations.fileStamp(filename)!==destinationSession.archiveStamp)
        throw Error(`The bound SFF changed. Refresh the Viewer before ${task}.`);
      if(JSON.stringify(owner.ownerDefs.map(panelKey).sort())!==inspectorOwnerPaths||
          (owner.ownerDefs.length&&!activeOwner)||
          (activeOwner&&(!inspectorOwnerStamp||workspaceDestinations.fileStamp(activeOwner.defPath)!==inspectorOwnerStamp)))
        throw Error(`Choose the exact current Character DEF before ${task}.`);
      assertOwnerFresh(true);
      if(sffRetainedState(owner).dirty)throw Error(`Save or revert pending SFF Viewer edits before ${task}.`);
    };
    const checkInspectorPaletteReview=async()=>{
      assertInspectorArchiveBinding('using this palette action');
      if(transferPinned||owner.busy!==1||!await require('./asset_workspace').capture(panel,undefined,'sff-binding-check'))
        throw Error('Save or revert pending SFF Viewer edits before continuing this palette action.');
      assertInspectorArchiveBinding('using this palette action');
      if(owner.busy!==1)throw Error('The SFF Viewer is busy. Reopen the palette review.');
    };
    if(message.type==='sffCatalogRequest'){
      if(transferPinned||!ownsBinding())return;
      if(message.request?.type==='floatCatalog'){
        const reply={type:'sffCatalogReply',bindingGeneration,sourceFingerprint,requestId:message.requestId};
        try{
          assertProjectFileScope(true);
          if(!activeOwner||owner.busy!==1)throw Error('Focus the current SFF Viewer and choose its Character DEF.');
          const assertBound=()=>{
            assertInspectorArchiveBinding('floating the Palette Browser');
            if(owner.draftPending||vscode.workspace.isTrusted!==true)throw Error('The SFF binding is unavailable.');
          };
          reply.note=await require('./palette_catalog_link')({vscode,filename,panel,message,assertBound});
          assertBound();
          reply.catalog=require('./palette_workshop_browser').modelFor(filename);
        }catch(error){reply.error=error.message;}
        return ownsBinding()&&panel.webview.postMessage(reply);
      }
      const cleanup=message.request?.type==='deleteUnusedPalettes';
      const assertCurrent=()=>{
        assertInspectorArchiveBinding('using the Palette Browser');
        if(cleanup && (resolveSffHistoryOwner(filename)!==owner || owner.unresolvedOwner))
          throw Error('Choose the current SFF owner before reviewing unused palettes.');
        if(message.request===null && owner.busy!==1 && !owner.draftPending)throw Error('The SFF Viewer is busy. Reopen the Palette Browser.');
        if(owner.busy!==(cleanup?0:1)||owner.draftPending)throw Error('Finish the pending SFF edit before using the Palette Browser.');
      };
      return require('./sff_catalog_bridge').dispatch(message,{
        filename,ownerKey:JSON.stringify([panelKey(filename),activeOwner?panelKey(activeOwner.defPath):null]),
        extra:request=>cleanup?require('./sff_catalog_cleanup').reviewUnused({
          vscode,filename,archive,request,
          defs:activeOwner?[activeOwner.defPath,...owner.ownerDefs.filter(f=>panelKey(f)!==panelKey(activeOwner.defPath))]:owner.ownerDefs,
          assertBinding:()=>{assertCurrent();return true;},
          adopt:async({before,after,message:notice})=>{
            assetHistory.undo.push({kind:'archive',before,after});
            while(assetHistory.undo.length>20)assetHistory.undo.shift();
            assetHistory.redo.length=0;
            await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:owner.retainedState}));
            await require('./sff_browser').refresh(filename);
            vscode.window.showInformationMessage(notice);
          }
        }):require('./palette_catalog_actions').runCatalogAction(filename,request,{
          assertCurrent,checkReview:checkInspectorPaletteReview,
          focus:(file,options)=>vscode.commands.executeCommand('ikemen.palette.focusWorkshopTool',vscode.Uri.file(file),options)
        }),
        assertCurrent,post:reply=>ownsBinding()&&panel.webview.postMessage(reply)
      });
    }
    if(message.type==='sffRenameGroupFromGroups'){
      if(transferPinned||!ownsBinding()||panel.active!==true||panel.visible===false)return;
      const assertCurrent=()=>assertInspectorArchiveBinding('renaming a group');
      const checkDraft=async()=>{
        assertCurrent();
        if(owner.busy!==1||!await require('./asset_workspace').capture(panel,undefined,'sff-binding-check'))
          throw Error('Save or revert pending SFF Viewer edits before renaming a group.');
        assertCurrent();
        if(owner.busy!==1)throw Error('The SFF Viewer is busy. Reopen the group rename review.');
      };
      try{await reviewGroupRename(filename,archive,{owner,assertCurrent,checkDraft});}
      catch(error){vscode.window.showWarningMessage(error.message);}
      return;
    }
    if(message.type==='sffPaintLayerTool'){
      if(transferPinned||!ownsBinding()||panel.active!==true||panel.visible===false||!paintFocusSupported(message.operation))return;
      const task=message.operation===PAINT_REPLACEMENT?'opening sprite replacement review':'opening the paint layer tool';
      const assertCurrent=()=>{
        assertInspectorArchiveBinding(task);
        if(!activeOwner||unresolvedOwner)throw Error('Choose the exact Character DEF before opening paint layers.');
        if(panel.active!==true||panel.visible===false||owner.busy!==1||
            !samePaintSprite(message.reference,sffRetainedState(owner).selected)){
          throw Error('The selected physical sprite or SFF Viewer changed. Choose the paint layer tool again.');
        }
      };
      try{
        assertCurrent();
        let captured;
        if(!await require('./asset_workspace').capture(panel,snapshot=>{captured=snapshot.reference},'sff-binding-check')){
          throw Error('Save or revert pending SFF Viewer edits before opening paint layers.');
        }
        assertCurrent();
        if(!samePaintSprite(message.reference,captured))throw Error('The live physical sprite changed. Choose the paint layer tool again.');
        await require('./palette_workspace_controller').paletteWorkspaceController().openSffPaintTool({
          filename,ownerDef:activeOwner.defPath,archiveHash:sourceFingerprint,sprite:captured,operation:message.operation,assertCurrent
        });
      } catch(error){
        // A completed refusal releases the operation while its warning is open.
        void Promise.resolve().then(() => vscode.window.showWarningMessage(error.message)).catch(() => {});
      }
      return;
    }
    if(message.type==='sffViewerMenuOpen'){
      if(transferPinned||!ownsBinding()||panel.active!==true||panel.visible===false)return;
      const command=message.action==='creator'?'sff.openCreator':message.action==='lists'?'sff.browseLists':'';
      const disposition=message.disposition;
      if(!command||(disposition!==undefined&&!['beside','window'].includes(disposition)))return;
      const assertCurrent=()=>assertInspectorArchiveBinding('opening this SFF tool');
      try{
        assertCurrent();
        if(owner.busy!==1||!await require('./asset_workspace').capture(panel,undefined,'sff-binding-check'))
          throw Error('Save or revert pending SFF Viewer edits before opening this SFF tool.');
        assertCurrent();
        if(owner.busy!==1)throw Error('The SFF Viewer is busy. Open this SFF tool again.');
        const run=()=>message.action==='creator'?openCreatorFromViewer(panel,filename,owner,()=>vscode.commands.executeCommand(command,resource,{
          preferredWriter:writerPreference.snapshot().mode,
          intakeAirOwnerDefs:activeOwner?[activeOwner.defPath]:[]
        })):vscode.commands.executeCommand(command,resource);
        if(disposition)await require('./toolbar_open_disposition').around(vscode,disposition,command,run);
        else await run();
      }catch(error){if(ownsBinding())vscode.window.showWarningMessage(error.message);}
      return;
    }
    if(message.type==='sffInspectorArchiveAction'){
      if(transferPinned||!ownsBinding()||panel.active!==true||panel.visible===false)return;
      const {archiveActionGroups,inspectorArchiveScope}=require('./sff_archive_actions');
      const group=archiveActionGroups.find(([,actions])=>actions.some(([,id])=>id===message.action));
      if(!group)return;
      const [, , type, wholeArchive]=group, action=message.action;
      const status=issue=>{
        if(issue&&message.reportOutsideInspector===true)vscode.window.showWarningMessage(issue);
        return panel.webview.postMessage({type:'sffInspectorArchiveStatus',issue});
      };
      if(owner.inspectorArchiveReview||owner.archiveReviewActive||owner.browserTransformHandoff||owner.spriteTransformReview)
        return status('Close the current SFF review before opening another archive action.');
      let scope;
      const changed=()=>Error('The Viewer sprite selection or marks changed. Select the physical rows and review again.');
      const assertCurrent=()=>{
        assertInspectorArchiveBinding('using this archive action');
        if(!scope)return;
        const {selected,marked}=sffRetainedState(owner);
        if(selected?.physicalIndex!==scope.selectedIndex||selected.group!==scope.group||
            selected.number!==archive.sprites[scope.selectedIndex].number||
            marked.length!==Math.min(SFF_RETAINED_MARK_LIMIT,scope.selectedIndices.length)||
            marked.some((row,index)=>row.physicalIndex!==scope.selectedIndices[index]))throw changed();
      };
      const checkDraft=async()=>{
        assertCurrent();
        let snapshot;
        const assertIdle=()=>{
          if(owner.busy!==1)throw Error('The SFF Viewer is busy. Reopen the archive action when the current operation finishes.');
        };
        assertIdle();
        if(!await require('./asset_workspace').capture(panel,value=>{snapshot=value;},'sff-binding-check'))
          throw Error('The SFF Viewer could not confirm a clean edit state. Save or revert any pending SFF Viewer edits and reopen the archive action.');
        assertIdle();
        assertCurrent();
        if(wholeArchive)return;
        const captured=inspectorArchiveScope(archive,snapshot);
        if(JSON.stringify(captured)!==JSON.stringify(scope))throw changed();
      };
      owner.inspectorArchiveReview=true;
      try{
        await status('');
        if(!wholeArchive)scope=inspectorArchiveScope(archive,message.scope);
        await checkDraft();
        const context={owner,assertCurrent,checkDraft};
        if(type==='browserSpriteExport')await runSffSpriteImageExport(archive,action,scope,assertCurrent);
        else if(action==='transform'){
          const indices=scope.selectedIndices.length?scope.selectedIndices:[scope.selectedIndex];
          const selection=indices.map(index=>{
            const sprite=archive.sprites[index];
            return {index,group:sprite.group,number:sprite.number};
          });
          await openBrowserSpriteTransform({...context,checkTransformDraft:checkDraft},scope.selectedIndex,selection);
        }else if(action==='archiveStorage')await owner.reviewArchiveStorage(scope,context);
        else if(type==='browserArchiveIni')await owner.reviewMediaIni(action,context);
        else if(action==='sprmakerCopy')await owner.reviewSprmakerCopy(context);
        else if(action==='assembly')await vscode.commands.executeCommand('sff.openAssembly',resource,{
          boundBase:{sourceFingerprint,assertCurrent,checkDraft}
        });
        else{
          const commands=require('./sff_commands');
          const run=action==='cropArchive'?commands.cropSffArchive:commands.suggestSffAxes;
          await run(resource,scope,assertCurrent,checkDraft);
        }
      }catch(error){if(ownsBinding())await status(error.message);}
      finally{owner.inspectorArchiveReview=false;}
      return;
    }
    if (message.type === 'useCostumeLayer' || message.type === 'createLayerAir') {
      if (transferPinned || Number(message.bindingGeneration) !== bindingGeneration) return;
      try {
        assertOwnerFresh(true);
        if (semanticOwners.length > 1) throw new Error('Choose the exact character DEF before opening its costume layer.');
        const composition = require('./preview_layers_model').normalizePreviewLayers(require('./sff_sprite_request_authority').validateSffPreviewLayerSources(message.value));
        await require('./costume_explod_workspace').openCostumeLayer({airOnly:message.type === 'createLayerAir', ownerDefs:semanticOwners, sffPath:filename, sprites:archive.sprites, composition});
      } catch (error) { vscode.window.showErrorMessage(error.message); }
      return;
    }
    if (message.type === 'reviewExistingLayer') {
      if (transferPinned || Number(message.bindingGeneration) !== bindingGeneration || !ownsBinding()) return;
      try {
        assertOwnerFresh();
        if (semanticOwners.length > 1) throw new Error('Choose the exact character DEF before reviewing its layer.');
        await vscode.commands.executeCommand('ikemen.links.show', {fsPath:filename,ownerDef:semanticOwners[0],reviewLayer:true,loadBank:true});
      } catch (error) { vscode.window.showErrorMessage(error.message); }
      return;
    }
    if(message.type==='chooseCharacterOwner'){
      const current = () => !transferPinned && ownsBinding() && owner.busy === 1;
      const pending = 'Save or discard pending SFF edits before changing the Character DEF.';
      const stale = 'The SFF Viewer or character assignment changed. Reopen the Character DEF chooser.';
      const report = message => ownsBinding() && panel.webview.postMessage({ type: 'sffOwnerPickerStatus', message });
      if (!current()) return;
      let requestedLock = false;
      try {
        const workspace = require('./asset_workspace');
        const clean = () => current() && !sffRetainedState(owner).dirty;
        if (!clean() || !await workspace.capture(panel, undefined, 'sff-binding-check')) return report(pending);
        if (!current()) return report(stale);
        const picked = await activeDefChoice.chooseOwner(vscode, filename, 'sff', ownerDefs, { forceChoose: true });
        if (!current() || picked.stale) return report(stale);
        if (!picked.owner || activeOwner?.defHash === picked.owner.defHash && activeDefChoice.identity(activeOwner.defPath) === activeDefChoice.identity(picked.owner.defPath)) return report('');
        const validateBindingChange = async (candidate, nextArchive) => {
          const nextHash = hash(nextArchive.buffer);
          const ownerMatches = () => {
            const fresh = activeDefChoice.readOwner(filename, 'sff', picked.owner.defPath, { openDocuments: vscode.workspace.textDocuments });
            return current() && fresh?.defHash === picked.owner.defHash && candidate?.defHash === picked.owner.defHash;
          };
          if (!ownerMatches() || nextHash !== hash(archive.buffer)) throw Error(stale);
          requestedLock = true;
          if (!clean() || !await workspace.capture(panel, undefined, 'sff-binding-commit') || !clean()) throw Error(pending);
          const read = require('./air_action_sequence_export').readBoundedStableFile;
          if (!ownerMatches() || nextHash !== hash(read(fs, filename, nextArchive.buffer.length, 'SFF'))) throw Error(stale);
        };
        const exactOwners = [...new Set([...owner.ownerDefs, picked.owner.defPath])];
        if (await populateSffPanel(panel, filename, viewerSession(owner, { ownerDef: picked.owner.defPath, ownerDefs: exactOwners, pickerGeometryDefs: picked.candidates.map(row => row.defPath), validateBindingChange }))) {
          try { await activeDefChoice.rememberOwner(sffOwnerChoiceStorage, filename, 'sff', picked.owner.defPath); } catch (_) { /* keep the selected owner */ }
          await require('./sff_browser').refresh(filename);
        }
      } catch (error) {
        await report(error.message);
      } finally {
        if (requestedLock && ownsBinding()) await panel.webview.postMessage({ type: 'sffBindingUnlock' });
      }
      return;
    }
    if (message.type === 'switchFrameSprite') {
      if (transferPinned || !ownsBinding() || panel.active !== true || panel.visible === false ||
          message.bindingGeneration !== bindingGeneration || message.sourceFingerprint !== owner.sourceFingerprint) return;
      try {
        const freshOwner = () => {
          if (!activeOwner || unresolvedOwner || !inspectorOwnerStamp || isClosingOwner(activeOwner.defPath) ||
              workspaceDestinations.fileStamp(activeOwner.defPath) !== inspectorOwnerStamp)
            throw new Error('Choose the exact current Character DEF before switching to an AIR frame sprite.');
          const fresh = activeDefChoice.readOwner(filename,'sff',activeOwner.defPath,{openDocuments:vscode.workspace.textDocuments||[]});
          if (!fresh || fresh.defHash !== activeOwner.defHash || fresh.dirty)
            throw new Error('Save or revert the Character DEF, then verify the exact owner again.');
          if (!fresh.airPath) throw new Error('The selected Character DEF has no available assigned AIR.');
          return fresh;
        };
        const exact = freshOwner();
        const paths = [filename, exact.airPath, exact.defPath];
        const stamps = paths.map(workspaceDestinations.fileStamp);
        const assertCurrent = () => {
          if (!ownsBinding() || owner.activeOwner !== activeOwner || panel.active !== true || panel.visible === false ||
              owner.busy !== 1 || stamps.some((stamp,index)=>!stamp||workspaceDestinations.fileStamp(paths[index])!==stamp))
            throw new Error('The AIR, SFF or Viewer changed. Verify the assignment and choose the AIR frame again.');
          freshOwner();
          if (sffRetainedState(owner).dirty) throw new Error('Save or revert pending SFF edits before switching to the AIR frame sprite.');
        };
        assertCurrent();
        if (!await require('./asset_workspace').capture(panel, undefined, 'sff-binding-check'))
          throw new Error('Save or revert pending SFF edits before switching to the AIR frame sprite.');
        assertCurrent();
        const frame = await require('./air_viewer').captureAssignedAirFrameSprite(exact);
        assertCurrent();
        const current = readSff(filename);
        if (hash(current.buffer) !== owner.sourceFingerprint || frame.sffHash !== owner.sourceFingerprint || !frame.isCurrent())
          throw new Error('The selected AIR frame or SFF changed. Reopen the exact Viewer and select the frame again.');
        const sprites = current.sprites.filter(sprite=>sprite.group===frame.group&&sprite.number===frame.number);
        if (sprites.length !== 1) throw new Error(sprites.length
          ? 'The AIR frame sprite '+frame.group+','+frame.number+' occurs more than once. Choose the physical row in the SFF sprite list.'
          : 'The selected AIR frame references '+frame.group+','+frame.number+' which is missing from this SFF.');
        const [sprite] = sprites;
        await panel.webview.postMessage({type:'navigateReference',origin:'airFrameSprite',bindingGeneration,
          sourceFingerprint:owner.sourceFingerprint,reference:{physicalIndex:sprite.index,group:sprite.group,number:sprite.number}});
      } catch (error) {
        // An actionless notification can outlive the completed refusal.
        void Promise.resolve().then(() => vscode.window.showWarningMessage(error.message)).catch(() => {});
      }
      return;
    }
    if(message.type==='viewSpriteUses'||message.type==='makeAirFromMarked'){
      if(transferPinned||Number(message.bindingGeneration)!==bindingGeneration||!ownsBinding())return;
      try{
        const current=readSff(filename);
        if(String(message.sourceFingerprint||'')!==owner.sourceFingerprint||hash(current.buffer)!==owner.sourceFingerprint)throw new Error('The SFF changed. Refresh the viewer before using its AIR handoff.');
        assertOwnerFresh(message.type==='makeAirFromMarked');
        if(message.type==='makeAirFromMarked'){
          const context=require('./sff_assigned_air').airSources(filename,{ownerDefs:semanticOwners});
          if(!context.assigned||context.files.length!==1||!context.files[0].ownerDef)throw new Error(context.reason||'Choose one exact character owner before opening its AIR.');
          const source=context.files[0];
          const selections=message.selections;
          const explorer=require('./air_sprite_explorer'),revision=explorer.spriteSourceRevision(current);
          explorer.resolveSelectedSprites(current,selections,revision);
          if(selections.some(item=>item.physicalIndex>=explorer.MAX_PUBLIC_SPRITES))throw new Error('The AIR Sprite Explorer shows only the first 4096 physical sprites. This marked selection includes an omitted sprite. Narrow the selection or use another AIR editing route.');
          await require('./air_docking_workspace').open(vscode.Uri.file(source.filename),{view:'sprites',ownerDef:source.ownerDef,sffPath:filename,spriteHandoff:{sffPath:filename,revision,selections}});
        }else{
          const sprite=resolveArchiveSprite(current,message.sprite);
          if(!sprite||sprite.index!==Number(message.sprite?.physicalIndex))throw new Error('The selected physical sprite changed. Refresh the viewer.');
          await openSffAirUses(filename,[sprite],{ownerDefs:semanticOwners,assertOwnerFresh,expectedHash:owner.sourceFingerprint,isCurrent:ownsBinding});
        }
      }catch(error){vscode.window.showWarningMessage(error.message)}
      return;
    }
    if(message.type==='orderCharacterLayers'){
      if(transferPinned||!ownsBinding()||Number(message.bindingGeneration)!==bindingGeneration)return;
      await require('./shared_character_layers').reorder(vscode,panel,filename,message);return;
    }
    if(message.type==='savePreviewLayers'){
      if(!ownsBinding()||Number(message.bindingGeneration)!==bindingGeneration)return;
      try{
        const value=require('./preview_layers_model').normalizePreviewLayers(require('./sff_sprite_request_authority').validateSffPreviewLayerSources(message.value));
        require('./preview_layers_store').savePreviewLayers(filename,'sff',value,reviewStoreLocation(filename).root);
        if(!transferPinned)require('./shared_character_layers').saveChanges(panel,filename,value,message.bankEdits);
      }catch(error){panel.webview.postMessage({type:'previewLayersSaveFailed',message:error.message})}
      return;
    }
    if(message.type==='sffThumbnailStripChanged'){
      if(!transferPinned&&ownsBinding()&&message.bindingGeneration===bindingGeneration&&message.sourceFingerprint===sourceFingerprint)
        setSffThumbnailStripState(owner,message.shown);
      return;
    }
    // Unfinished input in the page (what File actions shows as Pending). It is not a committed draft, so it does not
    // change what may be retained or switched; it only tells readers of the saved archive that an edit is under way.
    // A newly loaded page holds no input yet.
    if(message.type==='viewerNavigationReady')owner.draftPending=false;
    if(message.type==='sffDraftState'){
      if(message.bindingGeneration===bindingGeneration&&message.sourceFingerprint===sourceFingerprint)owner.draftPending=message.pending===true;
      return;
    }
    if(message.type==='sffRetainedState'){
      if(message.bindingGeneration!==bindingGeneration||message.sourceFingerprint!==sourceFingerprint)return;
      const incoming=normalizeSffRetainedState({...message.state,thumbnailStripVisible:owner.retainedState.thumbnailStripVisible}),safe=retainedStateForArchive(archive,incoming);owner.retainedState=Object.freeze({...safe,dirty:incoming.dirty});
      if(duplicateReview&&!sameDuplicateSource(duplicateReview.source,safe.selected))duplicateReview.selectionChanged=true;
      if(duplicateReview&&incoming.dirty)duplicateReview.draftChanged=true;
      if(!transferPinned)require('./home_recent').note(filename,'sff',owner.retainedState.selected);
      closedSffViewStates.remember(owner,owner.retainedState);return;
    }
    if(!require('./sff_transfer_policy').transferMessageAllowed(owner,message)){panel.webview.postMessage({type:'transferSourceRejected',message:'The Transfer source is read-only. Copy assets to the destination or exit Transfer before editing this SFF.'});return;}
    if (await writerPreference.handle(message, vscode)) return;
    if(message.type==='prepareViewOrganization'){
      try{
        const current=readSff(filename),currentScope=sffViewOrganization.snapshot(current),submitted=sffViewOrganization.exactOrder(organizationScope,Array.isArray(message.rowIds)?message.rowIds:[]),oldById=new Map(organizationScope.rows.map(row=>[row.rowId,row])),currentBySlot=new Map(currentScope.rows.map(row=>[row.slotKey,row]));if(organizationScope.rows.length!==currentScope.rows.length||organizationScope.rows.some(row=>!currentBySlot.has(row.slotKey)))throw new Error('The physical sprite inventory changed while this order was open. Reopen the viewer before saving an organization.');
        const order=submitted.map(id=>currentBySlot.get(oldById.get(id).slotKey).rowId),name=String(message.name||'').trim(),record=sffViewOrganization.createRecord(name,currentScope,order),sourceRecord=organizationBucket.records.find(item=>item.id===String(message.sourceOrganizationId||'')),sourceStatus=sourceRecord?sffViewOrganization.reconcile(sourceRecord,currentScope):null,token=require('crypto').randomBytes(24).toString('hex'),draftHash=hash(Buffer.from(JSON.stringify({name:record.name,order,sourceFingerprint:currentScope.fingerprint,generation:organizationBucket.generation})));organizationScope=currentScope;pendingViewOrganization={token,draftHash,record,order,sourceFingerprint:currentScope.fingerprint,generation:organizationBucket.generation,retiredStaleRows:sourceStatus?.unresolvedCount||0,changedRows:sourceStatus?.changedCount||0};panel.webview.postMessage({type:'viewOrganizationPrepared',token,draftHash,name:record.name,count:order.length,order,rows:organizationScope.rows.map(row=>({physicalIndex:row.physicalIndex,rowId:row.rowId})),retiredStaleRows:pendingViewOrganization.retiredStaleRows,changedRows:pendingViewOrganization.changedRows});
      }catch(error){vscode.window.showErrorMessage(`Could not save the SFF view organization: ${error.message}`);}return;
    }
    if(message.type==='commitViewOrganization'){
      const pending=pendingViewOrganization;pendingViewOrganization=null;
      try{if(!pending||String(message.token||'')!==pending.token||String(message.draftHash||'')!==pending.draftHash)throw new Error('That reviewed view-order action expired or was already used. Review the draft again.');if(organizationBucket.generation!==pending.generation)throw new Error('Saved view organizations changed after review. Refresh and review the draft again.');
        const prior=organizationBucket.records.find(item=>item.name.toLocaleLowerCase('en-US')===pending.record.name.toLocaleLowerCase('en-US')),current=readSff(filename),currentScope=sffViewOrganization.snapshot(current);if(currentScope.fingerprint!==pending.sourceFingerprint)throw new Error('The SFF changed after review. No organization was saved.');sffViewOrganization.exactOrder(currentScope,pending.order);const byId=new Map(currentScope.rows.map(row=>[row.rowId,row])),detail=[`View organization: ${pending.record.name}`,`${pending.order.length} physical sprite occurrences`,pending.changedRows?`${pending.changedRows} saved row(s) changed in place and kept their custom positions.`:'',pending.retiredStaleRows?`${pending.retiredStaleRows} stale saved row(s) cannot be matched and will be retired by this reviewed replacement.`:'',`First rows: ${pending.order.slice(0,12).map(id=>{const row=byId.get(id);return `${row.identity} [physical ${row.physicalIndex}]`;}).join(', ')}${pending.order.length>12?', …':''}`,'This saves viewer metadata only. The SFF, images, palettes, links, group/index identities, and physical archive order will not change.'].filter(Boolean).join('\n'),answer=await vscode.window.showWarningMessage(prior?'Replace this saved view organization?':'Apply this reviewed view order?',{modal:true,detail},prior?'Replace View Order':'Apply View Order');if(!['Replace View Order','Apply View Order'].includes(answer))return;if(!ownsBinding())throw new Error('The originating SFF viewer closed during confirmation. Nothing was saved.');
        const verified=readSff(filename),verifiedScope=sffViewOrganization.snapshot(verified);if(verifiedScope.fingerprint!==currentScope.fingerprint)throw new Error('The SFF changed during confirmation. No organization was saved.');sffViewOrganization.exactOrder(verifiedScope,pending.order);const records=organizationBucket.records.filter(item=>item.name.toLocaleLowerCase('en-US')!==pending.record.name.toLocaleLowerCase('en-US'));records.push(pending.record);organizationBucket=await viewOrganizationStore.write(filename,pending.generation,records);if(!ownsBinding())throw new Error('The originating SFF viewer closed before the save could be verified. Reopen it before relying on the result.');organizationScope=verifiedScope;panel.webview.postMessage({type:'viewOrganizations',value:organizationPayload(),selectedId:pending.record.id});vscode.window.showInformationMessage(`Saved view organization “${pending.record.name}”. The SFF physical order was not changed.`);
      }catch(error){if(error?.committed===true){organizationBucket=viewOrganizationStore.read(filename);panelLive&&panel.webview.postMessage({type:'viewOrganizations',value:organizationPayload(),selectedId:''});vscode.window.showWarningMessage(`The SFF view organization may have been saved, but IKEMaker could not verify it: ${error.message} Reopen the SFF and verify the saved organization before continuing.`);}else vscode.window.showErrorMessage(`Could not apply the SFF view organization: ${error.message}`);}return;
    }
    if(message.type==='deleteViewOrganization'){
      try{const id=String(message.id||''),record=organizationBucket.records.find(item=>item.id===id);if(!record)throw new Error('That saved view organization no longer exists.');const authority={token:require('crypto').randomBytes(24).toString('hex'),id,generation:organizationBucket.generation};pendingDeleteOrganization=authority;const answer=await vscode.window.showWarningMessage(`Delete view organization “${record.name}”?`,{modal:true,detail:'Only IKEMaker viewer metadata is removed. The SFF is unchanged.'},'Delete View Organization'),pending=pendingDeleteOrganization;pendingDeleteOrganization=null;if(answer!=='Delete View Organization')return;if(!pending||pending.token!==authority.token||!panelLive||!sffPanelsByFile.hasValue(key,panel))throw new Error('The delete review expired because the originating SFF viewer changed or closed. Nothing was deleted.');organizationBucket=await viewOrganizationStore.write(filename,pending.generation,organizationBucket.records.filter(item=>item.id!==pending.id));if(!panelLive||!sffPanelsByFile.hasValue(key,panel))throw Object.assign(new Error('The viewer closed before deletion could be verified. Reopen the SFF to verify its saved organizations.'),{committed:true,verified:false});panel.webview.postMessage({type:'viewOrganizations',value:organizationPayload(),selectedId:''});}catch(error){if(error?.committed===true){organizationBucket=viewOrganizationStore.read(filename);vscode.window.showWarningMessage(`The view-organization deletion may have committed but could not be verified: ${error.message}`);}else vscode.window.showErrorMessage(`Could not delete the SFF view organization: ${error.message}`);}return;
    }
    if(message.type==='openConnectedSffArchive'){
      const ok=await openConnectedSffArchive(message,archive.filename,owner.ownerDefs,panel);try{await panel.webview.postMessage({type:'connectedSffOpenResult',requestId:String(message.requestId||''),ok});}catch(_){}return;
    }
    if(message.type==='sffSelection'){const identity=message.selected,legacy=typeof identity==='string'?String(identity).split(',').map(Number):[],group=identity&&typeof identity==='object'?Number(identity.group):legacy[0],number=identity&&typeof identity==='object'?Number(identity.number):legacy[1],physicalIndex=identity&&typeof identity==='object'?Number(identity.physicalIndex):NaN,sprite=Number.isInteger(physicalIndex)?archive.sprites.find(item=>item.index===physicalIndex&&item.group===group&&item.number===number):archive.sprites.find(item=>item.group===group&&item.number===number);if(sprite){require('./sff_selection_sync').broadcast({enabled:vscode.workspace.getConfiguration('ikemenZss',vscode.Uri.file(filename)).get('viewer.syncSpriteSelection',false),sourcePanel:panel,sourceOwner:owner,panels:sffPanels,ownerFor:value=>sffPanelOwners.get(value),selected:{physicalIndex:sprite.index,group:sprite.group,number:sprite.number}});const palette=spriteUsesDirectColor(sprite)?null:archive.palettes[sprite.paletteIndex],selected={physicalIndex:sprite.index,group:sprite.group,number:sprite.number},marked=Array.isArray(message.marked)?message.marked:[selected],anchor=message.anchor||selected;const workshopSelection={sprite:selected,...(paletteSessions.snapshot(filename).preview?.dirty?{}:{palette:palette?{physicalIndex:palette.index,group:palette.group,number:palette.number}:null})};if(!require('./palette_workspace_controller').followSffViewerPaletteSelection(filename,workshopSelection,ownsBinding))paletteSessions.select(filename,workshopSelection);if(transferPinned){const requested=marked;try{const selection=require('./sff_browser').transferSelectionItems(archive,requested);owner.transferCallbacks?.selectionChanged?.(selection,{selected,marked:requested,anchor});require('./sff_browser').selectTransfer(filename,owner.transferSessionId,owner.transferRole,selected,requested,anchor);}catch(error){panel.webview.postMessage({type:'transferSelectionRejected',message:error.message});}}else require('./sff_browser').update(filename,{type:'physicalSelection',physicalIndex:sprite.index,group:sprite.group,number:sprite.number,marked,anchor})}return;}
    if(message.type==='axisRecoverySnapshot'){
      if(axisRecoveryPaused||!axisRecoveryEnabled||!mediaRecovery.enabled(vscode,filename)||owner.transferPinned)return;
      try{const changes=message.changes;if(!Array.isArray(changes)||changes.length>archive.sprites.length)throw Error('Invalid axis recovery selection.');const seen=new Set();for(const change of changes){if(!Number.isInteger(change.index)||!archive.sprites[change.index]||seen.has(change.index)||![change.x,change.y].every(value=>Number.isInteger(value)&&value>=-32768&&value<=32767))throw Error('Invalid axis recovery values.');seen.add(change.index)}if(!changes.length){clearAxisRecovery();return;}const baseline=hash(archive.buffer);if(hash(fs.readFileSync(filename))!==baseline)throw Error('The SFF changed; pending axis recovery was not replaced.');axisRecoveryHash=axisRecoveryStore.save(filename,'sff-axes',baseline,{changes},axisRecoveryHash);}catch(error){axisRecoveryPaused=true;vscode.window.showWarningMessage('Axis recovery snapshot unavailable: '+error.message+' Automatic recovery is paused in this viewer; save edits explicitly then close and reopen the SFF viewer to review recovery.');}return;
    }
    if(message.type==='viewerNavigationReady'&&axisRecoveryEnabled&&!axisRecoveryOffered&&!owner.transferPinned){
      axisRecoveryOffered=true;
      try {
        const saved = axisRecoveryStore.read(filename, 'sff-axes', hash(archive.buffer));
        if (saved) {
          const choices = saved.stale ? ['Discard Recovery'] : ['Restore Draft', 'Discard Recovery'];
          const answer = await vscode.window.showWarningMessage(
            saved.stale ? 'An axis recovery draft belongs to an older SFF. It cannot be restored.' : 'Restore retained pending sprite axes?',
            {modal:true, detail:saved.stale ? 'Discard Recovery removes the older draft. Cancel keeps it for later.' : 'Restoring changes the viewer draft only. Review and Save explicitly; the SFF is not changed.'},
            ...choices
          );
          if (!isCurrent()) return;
          if (choices.includes(answer)) {
            const latest = axisRecoveryStore.read(filename, 'sff-axes', hash(archive.buffer));
            if (latest?.snapshotHash !== saved.snapshotHash) {
              axisRecoveryPaused = true;
              vscode.window.showWarningMessage('The recovery draft changed while this prompt was open. Reopen the SFF viewer to review the current draft.');
            } else if (answer === 'Discard Recovery') {
              axisRecoveryStore.clear(filename, 'sff-axes', saved.snapshotHash);
            } else {
              if (hash(fs.readFileSync(filename)) !== saved.sourceHash) throw Error('The SFF changed during recovery review.');
              const changes = mediaRecovery.validateAxes(archive, saved.payload?.changes);
              axisRecoveryHash = saved.snapshotHash;
              axisRecoveryPaused = false;
              panel.webview.postMessage({type:'restoreAxisRecovery', changes});
            }
          } else {
            axisRecoveryPaused = true;
            vscode.window.showWarningMessage('The retained axis draft was kept. Automatic recovery is paused in this viewer; save new edits explicitly. Close and reopen the SFF viewer to restore or discard the retained draft.');
          }
        }
      } catch (error) {
        axisRecoveryPaused = true;
        vscode.window.showWarningMessage('Could not restore axes: '+error.message);
      }
    }
    if (message.type === 'viewerNavigationReady') {
      deliverQueuedSffViewerControl(filename, panel);
      owner.browserTransformReady=true;
      if(owner.browserTransformHandoff?.pending) await deliverBrowserTransform(owner);
    }
    if (message.type === 'viewerNavigationReady') {
      const reference = panel.pendingReference, guard = panel.pendingReferenceGuard;
      const fromWorkshop = panel.pendingWorkshopSelection;
      panel.pendingReference = null;
      panel.pendingReferenceGuard = null;
      panel.pendingWorkshopSelection = false;
      const canSelect = !fromWorkshop || (ownsBinding() && panel.active && panel.visible !== false && !sffRetainedState(owner).dirty);
      if (reference && canSelect && (!guard || guard() === true)) {
        panel.webview.postMessage({ type: 'navigateReference', reference,
          ...(fromWorkshop ? { origin:'paletteWorkshop', bindingGeneration, sourceFingerprint } : {}) });
      }
      else if (reference && guard) {
        require('./character_view_policy').setVerifiedOwnerNavigation(panel, null);
        vscode.window.showWarningMessage('The source changed before the verified sprite could be selected.');
      }
      return;
    }
    if(message.type==='openLayerBrowser'){await require('./sff_browser').openLayerWorkspace(vscode.Uri.file(filename),{intent:String(message.intent||'manage'),moveTarget:String(message.moveTarget||'base')});return;}
    try { if (await handleLaunchMessage(message, filename, 'sff', panel, {
      sffSpritesMenu: !transferPinned, roster: !transferPinned,
      rosterContext: { owner: () => owner.activeOwner, owners: () => owner.ownerDefs || [],
        unresolved: () => owner.unresolvedOwner, closing: isClosingOwner, current: ownsBinding }
    })) return; }
    catch (error) { await vscode.window.showErrorMessage(`Could not open the requested IKEMaker view: ${error.message || error}`); return; }
    if(message.type==='paletteDraft'){try{const prior=paletteSessions.snapshot(filename),next=paletteSessions.preview(filename,{colors:message.colors,label:message.label});localPaletteDraftRevision=!transferPinned&&(!prior.preview.dirty||prior.revision===localPaletteDraftRevision)?next.revision:null;}catch(error){vscode.window.showErrorMessage(`Could not retain Palette Workspace draft: ${error.message}`);}return;}
    if(message.type==='paletteDraftReset'){
      if(!transferPinned&&ownsBinding()&&message.bindingGeneration===bindingGeneration&&message.sourceFingerprint===sourceFingerprint&&localPaletteDraftRevision!==null){
        const session=paletteSessions.snapshot(filename);if(session.revision===localPaletteDraftRevision&&!session.candidate?.active)paletteSessions.discardPreview(filename);
        localPaletteDraftRevision=null;
      }return;
    }
    if(['savePaletteEdits','replacePalette','saveReversedPalette','stagePaletteBatch','stageLibraryPalette','insertPaletteShift','stagePaletteVariant','stagePaletteAlias','fillTransformAliases','stagePaletteDeletion'].includes(message.type)){try{paletteSessions.assertApplicable(filename);}catch(error){vscode.window.showWarningMessage(error.message);return;}}
    if (message.type === 'command' && typeof message.command === 'string') {
      if(message.command==='ikemen.palette.openWorkspace'){
        const current=paletteSessions.snapshot(filename).selection;
        const selection={...(Number.isInteger(current.sprite?.physicalIndex)?{sprite:current.sprite}:{}),...(Number.isInteger(current.palette?.physicalIndex)?{palette:current.palette}:{})};
        const returnContext={kind:'sff',sffPath:path.resolve(filename),sffByteHash:hash(archive.buffer),sprite:selection.sprite||null,palette:selection.palette||null,browserState:{tab:'palettes'}};
        await vscode.commands.executeCommand(message.command,vscode.Uri.file(filename),{section:'live-edit',origin:{surface:'sff-viewer'},selection,returnContext});
      }else await vscode.commands.executeCommand(message.command,vscode.Uri.file(filename));
      return;
    }
    if (message.type === 'loadReferencePalettes') { try {
      const picked = await vscode.window.showOpenDialog({ title: 'Load Reference Palettes or Indexed Images', defaultUri: recentFolders.defaultUri(vscode, PALETTE_REFERENCE_FOLDER), canSelectMany: true, filters: { 'ACT palettes or indexed PNG images': ['act', 'png'] } });
      if (!picked || !picked.length) return;
      await recentFolders.rememberSelection(PALETTE_REFERENCE_FOLDER, picked);
      const actOrder = picked.some(uri => /\.act$/i.test(uri.fsPath)) ? await chooseActOrder(resource, 'Reference ACT table order') : INDEX_ORDER; if (!actOrder) return;
      let focusedId = null, loaded = 0, duplicates = 0; const failures = [];
      for (const uri of picked) {
        const sourceKey = path.resolve(uri.fsPath).toLowerCase();
        if (referencePaths.has(sourceKey)) { focusedId = referencePaths.get(sourceKey); duplicates += 1; continue; }
        if (referencePalettes.size >= 256) { failures.push(`${path.basename(uri.fsPath)}: the 256-reference session limit was reached`); continue; }
        try {
          const data = fs.readFileSync(uri.fsPath), isPng = /\.png$/i.test(uri.fsPath), colors = isPng ? pngPaletteRgba(data) : readAct(data, actOrder), id = `reference-${++referenceSequence}`;
          let name = path.basename(uri.fsPath);
          if ([...referencePalettes.values()].some((item) => item.name === name)) name = `${name} — ${path.basename(path.dirname(uri.fsPath))}`;
          referencePalettes.set(id, { id, name: isPng ? name : `${name} · ${orderLabel(actOrder)}`, kind: isPng ? 'indexed PNG' : 'ACT', colors, source: uri.fsPath, sourceKey }); referencePaths.set(sourceKey, id); focusedId = id; loaded += 1;
        } catch (error) { failures.push(`${path.basename(uri.fsPath)}: ${error.message}`); }
      }
      sendReferencePalettes(focusedId);
      if (failures.length) vscode.window.showWarningMessage(`Loaded ${loaded} reference palette(s); ${failures.length} file(s) were skipped.`, { detail: failures.slice(0, 20).join('\n') });
      else vscode.window.showInformationMessage(`Loaded ${loaded} reference palette(s).${duplicates ? ` ${duplicates} already-loaded file(s) were reused.` : ''}`);
    } catch (error) { vscode.window.showErrorMessage(`Could not load reference palettes: ${error.message}`); } return; }
    if (message.type === 'removeReferencePalettes') { try {
      const ids = Array.isArray(message.ids) ? message.ids : [];
      for (const id of ids) { const item = referencePalettes.get(id); if (item) referencePaths.delete(item.sourceKey); referencePalettes.delete(id); }
      sendReferencePalettes();
    } catch (error) { vscode.window.showErrorMessage(`Could not remove reference palettes: ${error.message}`); } return; }
    if (message.type === 'clearReferencePalettes') { referencePalettes.clear(); referencePaths.clear(); sendReferencePalettes(); return; }
    if (message.type === 'previewReferenceMacro') { try {
      const item = referencePalettes.get(message.id); if (!item) throw new Error('Choose a loaded reference palette first.');
      const flipTable = Boolean(message.flipTable), mappings = String(message.macro || '').trim() ? parseIndexMacro(message.macro) : [];
      if (!flipTable && !mappings.length) throw new Error('Enable Flip Table Order or enter at least one index mapping.');
      const base = flipTable ? reversePaletteRgb(item.colors) : item.colors, colors = mappings.length ? applyIndexMacro(base, mappings) : base;
      panel.webview.postMessage({ type: 'referenceMacroPreview', name: item.name, colors, mappingCount: mappings.length, flipped: flipTable });
    } catch (error) { vscode.window.showErrorMessage(`Could not preview palette macro: ${error.message}`); } return; }
    if (message.type === 'saveReferenceMacro') { try {
      const flipTable = Boolean(message.flipTable), mappings = String(message.macro || '').trim() ? parseIndexMacro(message.macro) : [];
      if (!flipTable && !mappings.length) throw new Error('Enable Flip Table Order or enter at least one index mapping.');
      const target = await vscode.window.showSaveDialog({ title: 'Save Palette Table Conversion', defaultUri: vscode.Uri.file(path.join(path.dirname(filename), 'palette-table-conversion.ikemaker-palette.json')), filters: { 'IKEMaker palette conversion': ['json'] } });
      if (!target) return;
      fs.writeFileSync(target.fsPath, `${JSON.stringify({ schemaVersion: 1, kind: 'ikemaker-palette-index-macro', flipTableOrder: flipTable, mappings }, null, 2)}\n`, 'utf8');
      vscode.window.showInformationMessage(`Saved palette conversion (${flipTable ? 'table flip, ' : ''}${mappings.length} index mapping(s)) to ${path.basename(target.fsPath)}.`);
    } catch (error) { vscode.window.showErrorMessage(`Could not save palette macro: ${error.message}`); } return; }
    if (message.type === 'loadReferenceMacro') { try {
      const picked = await vscode.window.showOpenDialog({ title: 'Load Palette Index Macro', canSelectMany: false, filters: { 'IKEMaker palette macro': ['json'] } }); if (!picked || !picked[0]) return;
      const record = JSON.parse(fs.readFileSync(picked[0].fsPath, 'utf8'));
      if (!record || record.kind !== 'ikemaker-palette-index-macro' || !Array.isArray(record.mappings)) throw new Error('This is not an IKEMaker palette index macro.');
      const macro = record.mappings.map((entry) => `${entry.destination}=${entry.source}`).join('\n'), mappings = parseIndexMacro(macro);
      panel.webview.postMessage({ type: 'referenceMacroLoaded', name: path.basename(picked[0].fsPath), macro, mappingCount: mappings.length, flipTable: Boolean(record.flipTableOrder) });
    } catch (error) { vscode.window.showErrorMessage(`Could not load palette macro: ${error.message}`); } return; }
    if (message.type === 'exportReferenceBatch') { try {
      const flipTable = Boolean(message.flipTable), mappings = String(message.macro || '').trim() ? parseIndexMacro(message.macro) : [], requested = new Set(Array.isArray(message.ids) ? message.ids : []), items = [...referencePalettes.values()].filter((item) => requested.has(item.id));
      if (!flipTable && !mappings.length) throw new Error('Enable Flip Table Order or enter at least one index mapping.');
      if (!items.length) throw new Error('Select at least one loaded reference palette.');
      const outputOrder = await chooseActOrder(resource, 'Converted ACT export table order'); if (!outputOrder) return;
      const destination = await vscode.window.showOpenDialog({ title: `Choose Folder for ${items.length} Adapted ACT Palette(s)`, canSelectFiles: false, canSelectFolders: true, canSelectMany: false }); if (!destination || !destination[0]) return;
      const answer = await vscode.window.showWarningMessage(`Create ${items.length} converted ACT palette file(s)?`, { modal: true, detail: `${flipTable ? 'The 256-color table order will be flipped. ' : ''}${mappings.length} index mapping(s) will be applied to each selected palette. New files receive a _converted suffix; existing files and loaded references are never overwritten.` }, 'Export Converted Copies'); if (answer !== 'Export Converted Copies') return;
      const folder = destination[0].fsPath, outputs = [];
      for (const item of items) {
        const stem = path.parse(item.source).name.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_') || 'palette'; let target = path.join(folder, `${stem}_converted.act`), suffix = 2;
        while (fs.existsSync(target)) target = path.join(folder, `${stem}_converted_${suffix++}.act`);
        const base = flipTable ? reversePaletteRgb(item.colors) : item.colors, colors = mappings.length ? applyIndexMacro(base, mappings) : base;
        fs.writeFileSync(target, writeAct(colors, outputOrder)); outputs.push(target);
      }
      panel.webview.postMessage({ type: 'referenceBatchExported', count: outputs.length, folder });
      vscode.window.showInformationMessage(`Exported ${outputs.length} adapted ACT palette(s). Originals were not changed.`);
    } catch (error) { vscode.window.showErrorMessage(`Could not batch-adapt palettes: ${error.message}`); } return; }
    if (message.type === 'setPreviewPalette') { try { const preferences = savePreviewPreference(archive, filename, 'sff', message.scope, Number(message.paletteIndex), Number(message.group)); panel.webview.postMessage({ type: 'palettePreviewChanged', preferences }); } catch (error) { vscode.window.showErrorMessage(`Could not save preview palette: ${error.message}`); } return; }
    if (message.type === 'clearScreenPreviewPalette') { try { const preferences = clearScreenPreviewPreference(archive, filename, 'sff'); panel.webview.postMessage({ type: 'palettePreviewChanged', preferences }); } catch (error) { vscode.window.showErrorMessage(`Could not clear SFF screen preview palette: ${error.message}`); } return; }
    if (message.type === 'clearGroupPreviewPalette') { try { const preferences = clearGroupPreviewPreference(archive, filename, 'sff', Number(message.group)); panel.webview.postMessage({ type: 'palettePreviewChanged', preferences }); } catch (error) { vscode.window.showErrorMessage(`Could not clear group preview palette: ${error.message}`); } return; }
    if (message.type === 'saveAxes') {
        try { if(!transferPinned){if(message.bindingGeneration!==bindingGeneration)throw Error('The sprite axes belong to an older Viewer binding.');assertProjectFileScope(message.projectSave===true);}if(message.onionAlignmentGuard)require('./sff_onion_alignment').validateReviewGuard(archive,owner.onionAlignmentReview,message.onionAlignmentGuard,message.changes);await savePendingSff(filename, archive, message.changes, panel, String(message.requestId || ''),assetHistory,message.onionAlignmentGuard?null:fieldAxes);try{clearAxisRecovery();}catch(error){vscode.window.showWarningMessage('Axes saved; recovery snapshot cleanup failed: '+error.message);}if(message.onionAlignmentGuard)owner.onionAlignmentReview=null;publishHistory(); } catch (error) { panel.webview.postMessage({ type: 'axisAutoSaveFailed', requestId: String(message.requestId || ''), message: error.message }); vscode.window.showErrorMessage(`Could not save the SFF axis: ${error.message}`); } return; }
    if(message.type==='sffRecordFieldEdit'){
      if(!transferPinned&&ownsBinding()&&message.bindingGeneration===bindingGeneration)recordFieldEdit(message.edit);
      return;
    }
    if(message.type==='viewerAssetHistory'){
      const direction=message.direction==='redo'?'redo':'undo';
      if(transferPinned)return applyLegacyHistory(direction);
      if(!ownsBinding()||message.bindingGeneration!==bindingGeneration||!Number.isSafeInteger(message.requestId))return;
      const requestId=message.requestId;
      try{
        assertHistoryScope();
        const source=assetHistory[direction],entry=source.at(-1);
        if(!entry)throw Error('There is no SFF viewer change to '+direction+'.');
        if(entry.kind==='field-axis'||entry.kind==='field-name'){
          const kind=entry.kind==='field-axis'?'axis':'name';
          pendingHistory={requestId,direction,entry};
          const delivered=await historyResult(requestId,{direction,edit:{...entry,kind},
            savedName:kind==='name'?(readReviewData(filename).archive.sprites[entry.key]?.customName||''):undefined});
          if(delivered===false&&pendingHistory?.requestId===requestId)pendingHistory=null;
        }else{
          if(message.clean!==true)throw Error('Save the pending sprite fields before using archive Undo or Redo.');
          const applied=await applyLegacyHistory(direction);
          if(ownsBinding())await historyResult(requestId,{});
          return applied;
        }
      }catch(error){
        if(pendingHistory?.requestId===requestId)pendingHistory=null;
        return historyResult(requestId,{message:error.message});
      }
      return;
    }
    if(message.type==='sffFinishFieldHistory'){
      if(transferPinned||!ownsBinding()||message.bindingGeneration!==bindingGeneration||
          !pendingHistory||message.requestId!==pendingHistory.requestId)return;
      const {direction,entry}=pendingHistory;
      pendingHistory=null;
      const source=assetHistory[direction],target=assetHistory[direction==='undo'?'redo':'undo'];
      if(message.applied!==true||source.at(-1)!==entry)return;
      source.pop();target.push(entry);
      if(entry.kind==='field-axis')fieldAxes.set(entry.index,direction==='undo'?entry.before:entry.after);
      publishHistory();
      return;
    }
    if(message.type==='reloadDiscardPendingSff'){const answer=await vscode.window.showWarningMessage(`Reload ${path.basename(filename)} and discard every pending SFF viewer edit?`,{modal:true,detail:'The file is read again from disk. Pending axis and custom-name changes in this viewer are discarded.'},'Reload and Discard');if(answer!=='Reload and Discard'||!ownsBinding())return;try{clearAxisRecovery();return await populateSffPanel(panel,filename,{ownerDefs:owner.ownerDefs,standalone:!owner.ownerDefs.length,transferPinned:owner.transferPinned,transferRole:owner.transferRole,retainedState:{...owner.retainedState,dirty:false}});}catch(error){vscode.window.showErrorMessage(`Could not reload ${path.basename(filename)}: ${error.message}`);}return;}
    if(message.type==='saveSprmakerCopy'){try{if(message.changes?.length)throw Error('Save pending sprite axes before creating a compatible copy.');return await owner.reviewSprmakerCopy();}catch(error){vscode.window.showErrorMessage('Could not save SprMaker-compatible copy: '+error.message);}return;}
    if(message.type==='saveAs'){
      if(owner.fileCopyPending)return fileStatus('A Save As destination picker is already open.');
      owner.fileCopyPending=true;
      try{
        if(transferPinned)await saveSffAs(filename,archive,message.changes);
        else{
          assertProjectFileScope(true);
          if(owner.archiveReviewActive||owner.inspectorArchiveReview||owner.spriteTransformReview)
            throw Error('Close the SFF review before saving a copy.');
          const changes=await captureCopyAxes();
          assertProjectFileScope(true);
          await saveSffAs(filename,archive,changes,async()=>{
            assertProjectFileScope(true);
            const current=await captureCopyAxes();
            assertProjectFileScope(true);
            if(JSON.stringify(changes)!==JSON.stringify(current))
              throw Error('Pending sprite axes changed while Save As was open. Review and save the copy again.');
          });
        }
      }catch(error){if(transferPinned)vscode.window.showErrorMessage('Could not save SFF copy: '+error.message);else await fileStatus(error.message);}
      finally{owner.fileCopyPending=false;}
      return;
    }
    if (message.type === 'reviewUpdate') {
      const nameOnly = message.nameOnly === true;
      const reviewOnly = !transferPinned && !nameOnly && message.reviewOnly === true;
      const key = String(message.key || '');
      const reply = nameOnly ? { nameOnly } : {};
      try {
        if (nameOnly && (!ownsBinding() || transferPinned || message.bindingGeneration!==bindingGeneration ||
          !archive.sprites.some(sprite => sprite.group + ',' + sprite.number === key))) {
          throw Error('The sprite name target is no longer available.');
        }
        if(reviewOnly&&(message.bindingGeneration!==bindingGeneration||!ownsBinding()||
            !archive.sprites.some(sprite=>sprite.group+','+sprite.number===key)))
          throw Error('The sprite review target is no longer available.');
        if(nameOnly)assertProjectFileScope(message.projectSave===true);
        const saved = writeReviewRecord(filename, message.key, message.record || {}, {nameOnly,reviewOnly,expectedName:message.expectedName});
        panel.webview.postMessage({ type: 'reviewSaved', key: message.key, record: saved.record, file: saved.file, ...reply });
      } catch (error) {
        panel.webview.postMessage({ type: 'reviewSaveFailed', key, message: error.message, ...reply });
        vscode.window.showErrorMessage(`Could not save SFF review metadata: ${error.message}`);
      }
      return;
    }
    if (message.type === 'auditPalettes') { try {
      const profile = vscode.workspace.getConfiguration('ikemenZss', resource).get('sffNamingProfile', 'none');
      postPaletteState({ type: 'paletteAudit', audit: auditPaletteSetup(archive, profile) });
    } catch (error) { vscode.window.showErrorMessage(`Could not audit SFF palettes: ${error.message}`); } return; }
    if (message.type === 'masterStatus') { try { sendMasterStatus(); } catch (error) { vscode.window.showErrorMessage(`Could not compare the master palette: ${error.message}`); } return; }
    if (message.type === 'openPaletteOrganizer') { await vscode.commands.executeCommand('ikemen.paletteOrganizer.open', vscode.Uri.file(filename)); return; }
    if (message.type === 'protectMaster') { try {
      if(message.inspectorPalette)await checkInspectorPaletteReview();
      if (fs.existsSync(masterFiles.json)) { vscode.window.showWarningMessage('A protected master already exists. It was not overwritten.'); sendMasterStatus(); return; }
      const paletteIndex = Number(message.paletteIndex);
      const palette = archive.palettes[paletteIndex];
      if (!palette) throw new Error('Select an embedded palette first.');
      const answer = await vscode.window.showWarningMessage(`Protect embedded palette ${paletteIndex} (${palette.group},${palette.number}) as the immutable master for ${path.basename(filename)}?`, { modal: true }, 'Protect Master');
      if (answer !== 'Protect Master') return;
      if(message.inspectorPalette)await checkInspectorPaletteReview();
      const label = workspaceFolder ? path.relative(workspaceFolder.uri.fsPath, filename).replace(/\\/g, '/') : path.basename(filename);
      const result = writeMasterSnapshot(masterFiles, createMasterSnapshot(archive, paletteIndex, label));
      if (!result.created) vscode.window.showWarningMessage('A protected master already exists. It was not overwritten.');
      else vscode.window.showInformationMessage(`Protected master palette created: ${masterFiles.json}`);
      sendMasterStatus();
    } catch (error) { vscode.window.showErrorMessage(`Could not protect the master palette: ${error.message}`); } return; }
    if (message.type === 'previewMaster') { try {
      const snapshot = readMasterSnapshot(masterFiles);
      if (!snapshot) return vscode.window.showWarningMessage('No protected master exists for this SFF.');
      panel.webview.postMessage({ type: 'masterPalette', palettePreviewSpriteIndex, colors: snapshot.palette.colors });
    } catch (error) { vscode.window.showErrorMessage(`Could not preview the master palette: ${error.message}`); } return; }
    if (message.type === 'openMaster') { try {
      if (!fs.existsSync(masterFiles.json)) return vscode.window.showWarningMessage('No protected master exists for this SFF.');
      await vscode.window.showTextDocument(vscode.Uri.file(masterFiles.json), { preview: false });
    } catch (error) { vscode.window.showErrorMessage(`Could not open the master palette record: ${error.message}`); } return; }
    if (message.type === 'namingSettings') { try {
      const resource = vscode.Uri.file(filename);
      const configuration = vscode.workspace.getConfiguration('ikemenZss', resource);
      const target = configurationTarget(vscode, resource);
      await configuration.update('sffNamingProfile', message.profile === 'none' ? 'none' : 'jnp', target);
      await configuration.update('sffNumberingWarnings', Boolean(message.warnings), target);
    } catch (error) { vscode.window.showErrorMessage(`Could not save SFF naming preferences: ${error.message}`); } return; }
    if (message.type === 'copySpriteBridge') { try {
      const sprite = archive.sprites[Number(message.index)]; if (!sprite) throw new Error('Select a sprite first.');
      const kind = String(message.kind || 'offset'), options = { sprite: [sprite.group, sprite.number], x: message.a, y: message.b, destination: [Number(message.a), Number(message.b)], preset: String(message.preset || 'Form1'), action: sprite.group, element: Math.max(1, sprite.number + 1), sourcePalette: [1, 1], destPalette: [1, 2] };
      const text = spriteSnippet(kind, options); await vscode.env.clipboard.writeText(text); vscode.window.showInformationMessage(`Copied ${kind} native ZSS example. Review its destination and trigger before use.`);
    } catch (error) { vscode.window.showErrorMessage(`Could not create sprite controller example: ${error.message}`); } return; }
    if (message.type === 'setAxis') { try { setCurrentSpriteAxis(filename, archive, message); const sprite=archive.sprites[message.index]; panel.webview.postMessage({ type: 'axisApplied', bindingGeneration, index: sprite.index, x: sprite.axisX, y: sprite.axisY }); } catch (error) { vscode.window.showErrorMessage(`Could not apply axis: ${error.message}`); } return; }
    if (message.type === 'exportPreviewPng') { try {
      const target = await vscode.window.showSaveDialog({ title: 'Export non-destructive SFF proof preview', defaultUri: vscode.Uri.file(path.join(path.dirname(filename), `${path.parse(filename).name}_${String(message.identity || 'preview')}_proof.png`)), filters: { PNG: ['png'] } });
      if (!target) return;
      const match = String(message.dataUri || '').match(/^data:image\/png;base64,(.+)$/); if (!match) throw new Error('The preview canvas did not provide valid PNG data.');
      fs.writeFileSync(target.fsPath, Buffer.from(match[1], 'base64')); vscode.window.showInformationMessage(`Exported proof preview. The SFF and source sprites were not changed.`);
    } catch (error) { vscode.window.showErrorMessage(`Could not export proof preview: ${error.message}`); } return; }
    if (message.type === 'quickSpritePosition') { const position = Math.max(0, Math.min(archive.sprites.length - 1, Math.round(Number(message.position) || 0))), sprite = archive.sprites[position]; if (sprite) panel.webview.postMessage({ type: 'navigateReference', reference: { physicalIndex: sprite.index, group: sprite.group, number: sprite.number } }); return; }
    if (message.type === 'sffAddSpritesDialog') { try {
      if (message.action === 'cancel') { const written=embeddedAddSpritesSession?.written,response=await embeddedAddSpritesSession?.handle({action:'cancel'});if(response?.type==='busy')return;embeddedAddSpritesSession?.dispose();embeddedAddSpritesSession = null;if(written){await populateSffPanel(panel,filename,viewerSession(owner));await require('./sff_browser').refresh(filename);}return; }
      if (!embeddedAddSpritesSession) throw new Error('Add Sprites is no longer active. Reopen the popup.');
      const response = await embeddedAddSpritesSession.handle(message);
      if (!response) return;
      if (['quickIndexReview','quickIndexFrame','quickIndexThumbnails','quickIndexSequence','layeredIntakeReview','layeredIntakeFrame','conversionReview','conversionFrame','conversionPage','conversionAnimation','batchPreview'].includes(response.type)) { await panel.webview.postMessage(response); return; }
      if(response.type==='writer'){await panel.webview.postMessage({type:'sffAddSpritesWriter',mode:response.mode,label:response.label});return;}
      if(response.type==='destinationPicked'){await panel.webview.postMessage({...response,type:'sffAddSpritesDestination'});return;}
      if(response.type==='destinationPartial'){await panel.webview.postMessage({...response,type:'sffAddSpritesDestinationPartial'});return;}
      if(response.type==='destinationWritten'){await panel.webview.postMessage({...response,type:'sffAddSpritesWritten'});return;}
      if(response.type==='axisSuggestion'){await panel.webview.postMessage({...response,type:'sffAddSpritesAxisSuggestion'});return;}
      if(response.type==='writeReview'){await panel.webview.postMessage({...response,type:'sffAddSpritesWriteReview'});return;}
      if(response.type==='baseState'){await panel.webview.postMessage({...response,type:'sffAddSpritesBaseState'});return;}
      if(response.type==='masterState'){await panel.webview.postMessage({...response,type:'sffAddSpritesMaster'});return;}
      if(response.type==='airPending')return;
      if(response.bakeRequest){
        embeddedAddSpritesSession.dispose();
        embeddedAddSpritesSession=null;
        await panel.webview.postMessage({type:'sffAddSpritesClose'});
        return {reviewImportedSilhouette:response.bakeRequest};
      }
      if(response.type==='written'){await panel.webview.postMessage({type:'sffAddSpritesWritten',gifAirAvailable:response.gifAirAvailable,message:response.built.message+(response.built.warning?' '+response.built.warning:'')+(response.gifAirReason?' Optional AIR unavailable: '+response.gifAirReason:'')+' Source files unchanged. Close to refresh the SFF viewer.'});return;}
      if(response.type==='airResult'){await panel.webview.postMessage({type:'sffAddSpritesAirResult',message:response.applied?'SFF and separately reviewed AIR are updated.':'SFF is updated; optional AIR was not changed.'});return;}
      if (response.type === 'files' && Array.isArray(response.sources)) await panel.webview.postMessage({ type: 'sffAddSpritesFiles', sources: response.sources });
      else if (response.type === 'result') { await panel.webview.postMessage({ type: 'sffAddSpritesResult', ok: response.ok, terminal: response.terminal !== false, message: response.message, keepBase: response.keepBase }); if(response.terminal !== false && !response.retainUntilClose){ embeddedAddSpritesSession?.dispose?.(); embeddedAddSpritesSession = null; } }
      else if (response.type === 'close') { await panel.webview.postMessage({ type: 'sffAddSpritesClose' }); embeddedAddSpritesSession = null; }
    } catch (error) {if(['reviewWrite','reviewAirMapping','reviewAlternate'].includes(message.action)){await panel.webview.postMessage({type:'sffAddSpritesWriteReview',request:message.writeReviewRequest,error:error.message});return;}if(['preflightMaster','reviewMaster'].includes(message.action)){await panel.webview.postMessage({type:'sffAddSpritesMaster',requestId:message.requestId,enabled:false,needsReview:true,reason:error.message});return;}if(message.action==='reviewAir'&&embeddedAddSpritesSession?.written){await panel.webview.postMessage({type:'sffAddSpritesAirResult',message:'SFF is updated; optional AIR was not changed. '+error.message});return;}const retryWriter=['changeWriter','preflightMaster','reviewMaster'].includes(message.action)&&!embeddedAddSpritesSession?.consumed;await panel.webview.postMessage({ type: 'sffAddSpritesResult', ok: false, terminal: !retryWriter, message: error.message });if(!retryWriter){embeddedAddSpritesSession?.dispose();embeddedAddSpritesSession = null;} } return; }
    if (message.type === 'sffAction') { try {
      if(message.action==='bakeLayerSilhouette'){
        if(!ownsBinding()||transferPinned||message.bindingGeneration!==bindingGeneration)return;
        if(owner.retainedState?.dirty)throw Error('Save pending sprite edits before baking a layer silhouette.');
        const ownerSnapshots=[];
        for(const ownerDef of ownerDefs){
          const document=await vscode.workspace.openTextDocument(vscode.Uri.file(ownerDef)),text=document.getText();
          const definition=parseDef(text,ownerDef),external=sections(definition,'files').flatMap(section=>section.entries).filter(entry=>/^pal\d+$/i.test(entry.key||entry.normalized||'')&&String(entry.value||'').trim()&&!String(entry.value||'').trim().startsWith(';'));
          if(external.length)throw Error('This character assigns external ACT costume palettes in '+path.basename(ownerDef)+'. Silhouette baking currently pairs embedded SFF palettes only. Convert or remove those external palette assignments in a separate reviewed change before baking.');
          ownerSnapshots.push({document,text,version:document.version});
        }
        await require('./sff_silhouette_bake_ui').run(vscode,filename,archive,message,{
          isCurrent:()=>ownsBinding()&&ownerSnapshots.every(item=>!item.document.isClosed&&item.document.version===item.version&&item.document.getText()===item.text),
          apply:async plan=>{
            const backup=path.join(require('./sff_private_storage').directory('recovery'),'silhouette-originals',path.basename(filename)+'.'+hash(archive.buffer)+'.original.sff');
            fs.mkdirSync(path.dirname(backup),{recursive:true});
            if(!fs.existsSync(backup))fs.writeFileSync(backup,archive.buffer,{flag:'wx'});
            if(hash(fs.readFileSync(backup))!==hash(archive.buffer))throw Error('Could not verify the original silhouette archive backup. Nothing was saved.');
            require('./sff_silhouette_bake_history').assertCanBake(filename,archive,plan.review.bank,plan.review.basePhysicalIndices);
            require('./sff_silhouette_bake_history').record(filename,plan.review,hash(plan.buffer),backup);
            transactionalWrite(fs,filename,plan.buffer,sffMutationOptions(filename,'sff-bake-layer-silhouette',{expectedHash:plan.sourceHash}));
            const sprite=archive.sprites[message.selectedIndex],selection=sprite?{physicalIndex:sprite.index,group:sprite.group,number:sprite.number}:null;
            assetHistory.undo.push({kind:'archive',before:archive.buffer,after:plan.buffer,beforeSelection:selection,afterSelection:selection});
            while(assetHistory.undo.length>20)assetHistory.undo.shift();assetHistory.redo.length=0;
            await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:{...owner.retainedState,selected:selection,selectedIndex:sprite?.index}}));
            await require('./sff_browser').refresh(filename,selection);
            return backup;
          },
          code:async(review,baked)=>require('./silhouette_equipment_workspace').openSilhouetteEquipment({review,bakedHash:hash(baked.buffer),ownerDefs,sffPath:filename,sprites:baked.sprites,composition:message.value},{api:vscode})
        });
      }
      else if(message.action==='indexLayerBank'){
        if(!ownsBinding()||transferPinned||message.bindingGeneration!==bindingGeneration)return;
        const tool=require('./sff_layer_bank_palette'),review=tool.reviewBank(archive,message.bank);
        if(!review.frames.size){vscode.window.showInformationMessage('No matching truecolor layer frames need conversion.');return}
        const affected=[...review.frames].filter(([,frame])=>frame.edges.length).map(([index,frame])=>archive.sprites[index].group+','+archive.sprites[index].number+' ('+frame.edges.length+' pixels)');
        const detail=affected.slice(0,12).join(' · ')+(affected.length>12?' · +'+(affected.length-12)+' more':'');
        const choices=review.partial?[{label:'Skip frames with partial opacity',description:'Keep '+affected.length+' original sprites for manual review',detail,policy:'skip'},{label:'Make affected pixels transparent',detail,policy:'transparent'},{label:'Use opaque matching colors',detail,policy:'opaque'}]:[{label:'Convert all matching frames',policy:'opaque'}];
        const reviewChoices=[...review.frames].filter(([,frame])=>frame.edges.length).map(([index,frame])=>{
          const sprite=archive.sprites[index];
          return {label:'Review sprite '+sprite.group+','+sprite.number,description:frame.edges.length+' flagged pixels · Palette Workshop',index};
        });
        const pick=await vscode.window.showQuickPick([...reviewChoices,...choices],{title:'Index '+review.frames.size+' bank sprites using master 1,0 and attach each base palette',placeHolder:review.partial?review.partial+' pixels have partial opacity absent from the master. Choose how to save.':'Exact master color matches. Save indexed sprites.'});
        if(!pick||!ownsBinding())return;
        if(Number.isInteger(pick.index)){
          const sprite=archive.sprites[pick.index],frame=review.frames.get(pick.index);
          const stamp=hash(archive.buffer);
          if(hash(fs.readFileSync(filename))!==stamp)throw Error('The archive changed. Refresh the SFF viewer and review the bank again.');
          const selection={sprite:{physicalIndex:sprite.index,group:sprite.group,number:sprite.number}};
          await vscode.commands.executeCommand('ikemen.palette.openWorkspace',vscode.Uri.file(filename),{section:'live-edit',selection,origin:{surface:'sff-layer-pixel-review',archiveHash:stamp,index:sprite.index,edges:frame.edges}});
          return;
        }
        if(pick.policy==='skip'&&affected.length===review.frames.size){
          vscode.window.showInformationMessage('Every remaining frame needs manual review. '+detail);return;
        }
        const buffer=tool.convertBank(archive,review,pick.policy);
        const backup=path.join(os.tmpdir(),path.basename(filename)+'.'+hash(archive.buffer)+'.original.sff');
        if(!fs.existsSync(backup))fs.writeFileSync(backup,archive.buffer,{flag:'wx'});
        if(hash(fs.readFileSync(backup))!==hash(archive.buffer))throw Error('Could not verify the original archive backup.');
        transactionalWrite(fs,filename,buffer,sffMutationOptions(filename,'sff-index-layer-bank',{expectedHash:hash(archive.buffer)}));
        const s=archive.sprites[message.selectedIndex],selection=s?{physicalIndex:s.index,group:s.group,number:s.number}:null;
        assetHistory.undo.push({kind:'archive',before:archive.buffer,after:buffer,beforeSelection:selection,afterSelection:selection});
        while(assetHistory.undo.length>20)assetHistory.undo.shift();assetHistory.redo.length=0;
        await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:{...owner.retainedState,selected:selection,selectedIndex:s?.index}}));
        await require('./sff_browser').refresh(filename,selection);
        vscode.window.showInformationMessage('Layer bank saved with the base sprite palettes. Original: '+backup);
      }
      else if (message.action === 'archiveStorage') await owner.reviewArchiveStorage(message);
      else if (message.action === 'exportMediaIni' || message.action === 'importMediaIni') await owner.reviewMediaIni(message.action);
      else if (message.action === 'axisOffset' || message.action === 'alignmentTool') { const sprites = await applyAxisOffset(filename, archive, message); if (sprites) panel.webview.postMessage({ type: 'axesApplied', bindingGeneration, sprites }); }
      else if (['exportSprites','saveAligned','cropImages'].includes(message.action)) await runSffSpriteImageExport(archive,message.action,message);
      else if (message.action === 'openImageEditor') await openSpriteImage(archive, message);
      else if (message.action === 'renameGroup') await renameSpriteGroup(filename, archive, message);
      else if (message.action === 'importFromSff') await importFromSff();
      else if (message.action === 'exportProject') await exportSpriteProject(archive, message);
      else if (message.action === 'importProject') await importSpriteProject();
      else if (message.action === 'resizeImages') await processSpriteImages(archive, message, 'resize');
      else if (message.action === 'cropArchive') await vscode.commands.executeCommand('sff.cropArchive', vscode.Uri.file(filename), message);
      else if (message.action === 'autoAxis') await vscode.commands.executeCommand('sff.suggestAxes', vscode.Uri.file(filename), message);
      else if (message.action === 'rotateImages') await processSpriteImages(archive, message, 'rotate');
      else if (message.action === 'splitChannels') await splitSpriteChannels(archive, message);
      else if (message.action === 'layers') await vscode.commands.executeCommand('sff.importLayerFolder');
      else if (message.action === 'selectSprites') await selectSprites(archive, message, panel);
      else if (message.action === 'selectSpritesBy') await selectSpritesBy(archive, message, panel, references, ownsBinding, Boolean(activeOwner), () => {
        const staleOwner = () => Error('The selected Character DEF changed. Verify its exact owner and retry. Existing marks were kept.');
        if (!ownsBinding() || owner.activeOwner !== activeOwner) throw staleOwner();
        if (unresolvedOwner) throw Error('Choose the exact Character DEF before selecting by AIR evidence. Existing marks were kept.');
        if (activeOwner) {
          if (isClosingOwner(activeOwner.defPath) || !inspectorOwnerStamp ||
              workspaceDestinations.fileStamp(activeOwner.defPath) !== inspectorOwnerStamp) throw staleOwner();
          let fresh;
          try { fresh = assertOwnerFresh(); } catch (_) { throw staleOwner(); }
          if (fresh.dirty) throw Error('Save or revert the selected Character DEF before selecting by AIR evidence. Existing marks were kept.');
        }
        const options = activeOwner ? {ownerDef:activeOwner.defPath} : {};
        const context = require('./sff_assigned_air').airSources(filename, options);
        if (activeOwner && workspaceDestinations.fileStamp(activeOwner.defPath) !== inspectorOwnerStamp) throw staleOwner();
        if (!activeOwner && (context.assigned || context.ambiguous))
          throw Error('Choose the exact Character DEF before selecting by assigned AIR evidence. Existing marks were kept.');
        const documents = vscode.workspace.textDocuments || [];
        const sources = context.files.map(source => {
          const identity = activeDefChoice.identity(source.filename);
          const document = documents.find(item => !item.isClosed && activeDefChoice.identity(item.fileName) === identity);
          return [source.filename, source.ownerDef || '', workspaceDestinations.fileStamp(source.filename),
            source.dirty, document?.version ?? null, hash(source.text)];
        }).sort((left, right) => left[0].localeCompare(right[0]));
        const fingerprint = JSON.stringify([context.assigned, sources, [...(context.unreadableNearby || [])].sort()]);
        return {context, fingerprint};
      });
      else if (message.action === 'imageOptions') await showImageOptions(archive, message, () => {
        if (!ownsBinding() || owner.activeOwner !== activeOwner)
          throw Error('The originating SFF Viewer changed. Reopen Image properties from the exact Viewer.');
        if (!activeOwner || unresolvedOwner)
          return { reason: 'Choose an exact Character DEF for this Viewer.' };
        if (isClosingOwner(activeOwner.defPath) || !inspectorOwnerStamp ||
            workspaceDestinations.fileStamp(activeOwner.defPath) !== inspectorOwnerStamp)
          return { reason: 'The selected Character DEF changed. Choose its current owner again.' };
        let fresh;
        try { fresh = assertOwnerFresh(); }
        catch (error) { return { reason: error.message }; }
        if (fresh.dirty) return { reason: 'Save or revert the selected Character DEF before using AIR references.' };
        if (!fresh.airPath) return { reason: 'The selected Character DEF has no available assigned AIR.' };
        return { owner: fresh };
      });
      else if (message.action === 'shaderPreview') {
        await vscode.commands.executeCommand('ikemen.shader.openWorkshop', shaderSffCommandOptions(filename, archive, message.selectedIndex, message.paletteOverride));
      }
      else if (message.action === 'addSprites') { embeddedAddSpritesSession?.dispose?.(); embeddedAddSpritesSession = sffAddSpritesWorkspace.createEmbeddedSession(filename, vscode, { requireWriteReview: true, sheetPanel: () => panel, selectedPhysicalIndex: message.selectedIndex,ownerDefs: owner.ownerDefs,assertCurrent:()=>{if(!ownsBinding())throw Error('The originating SFF viewer changed or closed before Quick Write.')} }); await panel.webview.postMessage({ type: 'sffAddSpritesOpen', model: embeddedAddSpritesSession.model }); }
      else if (message.action === 'paletteSync') { try { await runCharacterPaletteSync(filename,owner.ownerDefs,archive,panel); } catch(error) { vscode.window.showErrorMessage(`Could not sync character palette colors: ${error.message}`); } }
      else if (message.action === 'advancedSffCreator') await openCreatorFromViewer(panel, filename, owner, () => vscode.commands.executeCommand('sff.openCreator', vscode.Uri.file(filename), { preferredWriter: writerPreference.snapshot().mode }));
      else if (message.action === 'deleteSprite') {const expectedSprites=Array.isArray(message.selectedSprites)?message.selectedSprites:[],physicalIndices=expectedSprites.length?expectedSprites.map(item=>Number(item.physicalIndex)):(message.selectedIndices?.length?message.selectedIndices:[message.selectedIndex]);await deleteSffSprites(filename,physicalIndices,{expectedHash:owner.sourceFingerprint,expectedSprites,visibleIndices:message.visibleIndices,ownerDefs:semanticOwners,assertOwnerFresh:()=>assertOwnerFresh(true)});}
      else if (message.action === 'deleteGroup') {
        const groups = new Map(); for (const sprite of archive.sprites) groups.set(sprite.group, (groups.get(sprite.group) || 0) + 1);
        const value = await vscode.window.showInputBox({ title: 'Delete SFF Sprite Group', prompt: 'Enter the exact group number to delete from the current SFF.', value: Number.isSafeInteger(Number(message.group)) ? String(Number(message.group)) : '', validateInput: text => { if (!/^\d+$/.test(String(text).trim())) return 'Enter a whole group number from 0 through 65535.'; const group = Number(text); if (group > 65535) return 'Enter a whole group number from 0 through 65535.'; if (!groups.has(group)) return `Group ${group} is not present in this SFF.`; return undefined; } });
        if (value === undefined) return;
        const group = Number(value), physicalIndices = archive.sprites.map((sprite, index) => sprite.group === group ? index : -1).filter(index => index >= 0);
        if (!physicalIndices.length) vscode.window.showWarningMessage(`Group ${group} changed or no longer exists in the loaded SFF.`);
        else await deleteSffSprites(filename,physicalIndices,{expectedHash:owner.sourceFingerprint,group:Number(value),ownerDefs:semanticOwners,assertOwnerFresh:()=>assertOwnerFresh(true)});
      }
      else if (message.action === 'duplicateSprite') {
        if(transferPinned)await duplicateSffSprite(filename,message.selectedIndex,{expectedHash:owner.sourceFingerprint});
        else{
          if(duplicateReview||owner.inspectorArchiveReview||owner.archiveReviewActive||owner.browserTransformHandoff||owner.spriteTransformReview)
            throw Error('Close the current SFF review before duplicating a sprite.');
          const source=message.selected, physical=Number.isSafeInteger(source?.physicalIndex)?archive.sprites[source.physicalIndex]:null;
          if(!physical||physical.group!==source.group||physical.number!==source.number)throw Error('Select the exact physical sprite before duplicating.');
          duplicateReview={source,selectionChanged:false,draftChanged:false};
          let locked=false;
          const assertCurrent=()=>{
            assertInspectorArchiveBinding('duplicating this sprite');
            if(panel.active!==true||panel.visible===false)throw Error('Activate the reviewed SFF Viewer before duplicating.');
            if(duplicateReview.selectionChanged||!sameDuplicateSource(source,sffRetainedState(owner).selected))
              throw Error('The physical sprite selection changed. Review Duplicate Sprite again.');
            if(duplicateReview.draftChanged)throw Error('Pending SFF Viewer edits changed after review. Review Duplicate Sprite again.');
          };
          const capture=async(lock=false)=>{
            assertCurrent();
            if(owner.busy!==1)throw Error('The SFF Viewer is busy. Review Duplicate Sprite again.');
            if(lock)locked=true;
            let reference;
            const ok=await require('./asset_workspace').capture(panel,snapshot=>{reference=snapshot.reference;},lock?'sff-binding-commit':'sff-binding-check');
            if(!ok)throw Error('Save or revert pending SFF Viewer edits before duplicating.');
            assertCurrent();
            if(owner.busy!==1)throw Error('The SFF Viewer is busy. Review Duplicate Sprite again.');
            if(!sameDuplicateSource(source,reference))throw Error('The physical sprite selection changed. Review Duplicate Sprite again.');
          };
          try{
            await capture();
            await duplicateSffSprite(filename,source.physicalIndex,{expectedHash:sourceFingerprint,review:{panel,assertCurrent,lock:()=>capture(true)}});
          }finally{
            duplicateReview=undefined;
            if(locked&&ownsBinding()){destinationUnlockPending=true;await owner.restoreDestinationControls();}
          }
        }
      }
      else if (message.action === 'addSpritesManifest') await editSpriteManifest('addSprites', archive, message);
      else if (message.action === 'deleteSpriteManifest') await editSpriteManifest('deleteSprite', archive, message);
      else if (message.action === 'duplicateSpriteManifest') await editSpriteManifest('duplicateSprite', archive, message);
      else if (message.action === 'deleteGroupManifest') await editSpriteManifest('deleteGroup', archive, message);
      else if (message.action === 'changeImage') await vscode.commands.executeCommand('sff.openCreator', vscode.Uri.file(filename), { preferredWriter: writerPreference.snapshot().mode, replacePhysicalIndex: message.selectedIndex });
      else vscode.window.showWarningMessage(`Unknown SFF action “${message.action}”. Nothing was changed.`);
    } catch (error) { vscode.window.showErrorMessage(`SFF action failed: ${error.message}`); } return; }
    if (message.type === 'palette') { try {
      const paletteIndex = Number(message.paletteIndex), colors = paletteRgba(archive, paletteIndex);
      if (!colors) throw new Error(`Palette ${paletteIndex} does not exist.`);
      const palette = archive.palettes[paletteIndex]; lastEmbeddedPaletteSelection={index:palette.index}; if(message.palettePurpose!=='sprite'&&!paletteSessions.snapshot(filename).preview?.dirty)paletteSessions.select(filename, { palette: { physicalIndex: paletteIndex, group: palette.group, number: palette.number } });
      panel.webview.postMessage({ type: 'paletteData', paletteIndex, colors, paletteRequestId:typeof message.paletteRequestId==='string'&&message.paletteRequestId.length<=128?message.paletteRequestId:null });
    } catch (error) { panel.webview.postMessage({ type: 'error', message: error.message }); } return; }
    if (message.type === 'paletteLibrary') { try { sendPaletteLibrary(); } catch (error) { vscode.window.showErrorMessage(`Could not read palette library: ${error.message}`); } return; }
    if (message.type === 'userPaletteLibrary') { try { sendUserPaletteLibrary(); } catch (error) { vscode.window.showErrorMessage(`Could not read user palettes: ${error.message}`); } return; }
    if (message.type === 'saveUserPalette') { try {
      const supplied = Array.isArray(message.colors) && message.colors.length === 256 ? message.colors : null, paletteIndex = Number(message.paletteIndex), colors = supplied || paletteRgba(archive, paletteIndex);
      if (!colors) throw new Error('No palette is selected.');
      const name = await vscode.window.showInputBox({ title: `Save user-created palette for ${userContext.displayName || userContext.characterId}`, prompt: 'Give this player-owned palette a name. It will not be added to project source palettes or the SFF.', placeHolder: 'My Ryu Color', validateInput: (value) => String(value || '').trim() ? undefined : 'Enter a palette name.' });
      if (!name) return;
      const palette = archive.palettes[paletteIndex], parent = palette ? `${palette.group},${palette.number}` : null, existing = listUserPalettes(paletteGameRoot, userContext.characterId).find((item) => item.id.toLowerCase() === String(name).trim().replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase());
      if (existing) { const answer = await vscode.window.showWarningMessage(`Replace the named user palette “${existing.name}”?`, { modal: true, detail: 'The previous ACT and metadata will be backed up when mutation backups are enabled.' }, 'Replace User Palette'); if (answer !== 'Replace User Palette') return; }
      const runtime = userContext.runtimeSlots[0] ? { defPalette: userContext.runtimeSlots[0].number, path: userContext.runtimeSlots[0].raw } : null;
      const prepared = userPaletteWrites({ gameRoot: paletteGameRoot, characterId: userContext.characterId, name, colors, parent, runtime, created: existing && existing.created });
      transactionalWriteSet(fs, prepared.writes, sffMutationOptions(filename, 'save-user-palette', { journalRoot: paletteGameRoot, aggregateJournal: true }));
      vscode.window.showInformationMessage(`Saved user palette “${name}” for ${userContext.displayName || userContext.characterId}.`); sendUserPaletteLibrary();
    } catch (error) { vscode.window.showErrorMessage(`Could not save user palette: ${error.message}`); } return; }
    if (message.type === 'previewUserPalette') { try {
      const selected = safeUserPalette(paletteGameRoot, userContext.characterId, message.id), colors = actRgba(fs.readFileSync(selected.actPath));
      panel.webview.postMessage({ type: 'actImported', palettePreviewSpriteIndex, name: `User palette: ${message.id}`, colors });
    } catch (error) { vscode.window.showErrorMessage(`Could not preview user palette: ${error.message}`); } return; }
    if (message.type === 'deployUserPalette') { try {
      const selected = safeUserPalette(paletteGameRoot, userContext.characterId, message.id);
      let slot = userContext.runtimeSlots[0];
      if (userContext.runtimeSlots.length > 1) { const picked = await vscode.window.showQuickPick(userContext.runtimeSlots.map((item) => ({ label: `pal${item.number}`, description: item.raw, item })), { title: 'Choose the user-palette runtime slot' }); if (!picked) return; slot = picked.item; }
      if (!slot) return vscode.window.showWarningMessage('This character has no explicit custom/user ACT slot. Use Configure Runtime Slot first; the extension will not silently take a palette number.');
      const answer = await vscode.window.showWarningMessage(`Deploy “${message.id}” to pal${slot.number}?`, { modal: true, detail: `${selected.actPath}\n→ ${slot.path}\nThis updates the runtime bridge ACT, not the SFF or source palette library.` }, 'Deploy User Palette');
      if (answer !== 'Deploy User Palette') return;
      transactionalWrite(fs, slot.path, fs.readFileSync(selected.actPath), sffMutationOptions(filename, 'deploy-user-palette', { journalRoot: paletteGameRoot }));
      vscode.window.showInformationMessage(`Deployed “${message.id}” to pal${slot.number} (${slot.raw}).`); sendUserPaletteLibrary();
    } catch (error) { vscode.window.showErrorMessage(`Could not deploy user palette: ${error.message}`); } return; }
    if (message.type === 'importRuntimePalette') { try {
      let slot = userContext.runtimeSlots.find((item) => item.exists) || userContext.runtimeSlots[0];
      if (!slot) return vscode.window.showWarningMessage('No custom/user ACT slot was found in the character DEF. Use Configure Runtime Slot first.');
      if (userContext.runtimeSlots.filter((item) => item.exists).length > 1) { const picked = await vscode.window.showQuickPick(userContext.runtimeSlots.filter((item) => item.exists).map((item) => ({ label: `pal${item.number}`, description: item.raw, item })), { title: 'Choose the existing runtime ACT to preserve' }); if (!picked) return; slot = picked.item; }
      const colors = actRgba(fs.readFileSync(slot.path)), name = await vscode.window.showInputBox({ title: `Preserve pal${slot.number} as a named user palette`, value: 'Imported Custom', validateInput: (value) => String(value || '').trim() ? undefined : 'Enter a palette name.' }); if (!name) return;
      const prepared = userPaletteWrites({ gameRoot: paletteGameRoot, characterId: userContext.characterId, name, colors, runtime: { defPalette: slot.number, path: slot.raw } });
      transactionalWriteSet(fs, prepared.writes, sffMutationOptions(filename, 'import-runtime-user-palette', { journalRoot: paletteGameRoot, aggregateJournal: true }));
      vscode.window.showInformationMessage(`Preserved ${slot.raw} as user palette “${name}”.`); sendUserPaletteLibrary();
    } catch (error) { vscode.window.showErrorMessage(`Could not import runtime palette: ${error.message}`); } return; }
    if (message.type === 'configureUserSlot') { try {
      if (!userContext.defPath) return vscode.window.showWarningMessage('The SFF could not be matched to a nearby character DEF. Open the SFF from its character folder before configuring a runtime palette slot.');
      const used = new Set(userContext.slots.map((item) => item.number)); let suggested = 1; while (used.has(suggested) && suggested < 100) suggested += 1;
      const rawSlot = await vscode.window.showInputBox({ title: 'Choose user-palette DEF slot', prompt: 'Enter an unused pal number. Existing palette assignments are not replaced.', value: String(suggested), validateInput: (value) => { const number = Number(value); if (!Number.isInteger(number) || number < 1 || number > 65535) return 'Enter a whole palette number from 1 through 65535.'; if (used.has(number)) return `pal${number} is already assigned.`; return undefined; } }); if (!rawSlot) return;
      const relative = await vscode.window.showInputBox({ title: `Set pal${rawSlot} runtime ACT path`, prompt: 'Path is relative to the character DEF. A user/custom name allows automatic discovery.', value: 'colors/user.act', validateInput: (value) => !String(value || '').trim() || path.isAbsolute(String(value)) || String(value).includes('..') ? 'Use a non-empty relative path inside the character folder.' : undefined }); if (!relative) return;
      const document = parseDef(fs.readFileSync(userContext.defPath, 'utf8'), userContext.defPath), files = sections(document, 'Files')[0]; if (!files) throw new Error('The character DEF has no [Files] section.');
      const changedDef = setSectionEntry(document, files.line, `pal${rawSlot}`, relative.replace(/\\/g, '/')), supplied = Array.isArray(message.colors) && message.colors.length === 256 ? message.colors : paletteRgba(archive, Number(message.paletteIndex)), runtimePath = path.resolve(path.dirname(userContext.defPath), relative);
      if (!supplied) throw new Error('No palette is selected to initialize the runtime ACT.');
      const answer = await vscode.window.showWarningMessage(`Add pal${rawSlot} = ${relative.replace(/\\/g, '/')} to ${path.basename(userContext.defPath)}?`, { modal: true, detail: 'The DEF and initialized ACT are written together with backups/history. This only creates the runtime bridge; named user saves remain under save/palettes.' }, 'Configure Runtime Slot'); if (answer !== 'Configure Runtime Slot') return;
      transactionalWriteSet(fs, [[userContext.defPath, changedDef], [runtimePath, paletteAct(supplied)]], sffMutationOptions(filename, 'configure-user-palette-slot', { journalRoot: paletteGameRoot, aggregateJournal: true }));
      vscode.window.showInformationMessage(`Configured pal${rawSlot} as ${relative}.`); sendUserPaletteLibrary();
    } catch (error) { vscode.window.showErrorMessage(`Could not configure user palette slot: ${error.message}`); } return; }
    if (message.type === 'openUserPaletteFolder') { try { const root = userPaletteRoot(paletteGameRoot, userContext.characterId); fs.mkdirSync(root, { recursive: true }); await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(root)); } catch (error) { vscode.window.showErrorMessage(`Could not open user palette folder: ${error.message}`); } return; }
    if (message.type === 'choosePaletteLibrary') { try {
      const picked = await vscode.window.showOpenDialog({ title: 'Choose the project ACT / indexed PNG palette library', canSelectFiles: false, canSelectFolders: true, canSelectMany: false });
      if (!picked || !picked[0]) return;
      const configuration = vscode.workspace.getConfiguration('ikemenZss', resource), target = configurationTarget(vscode, resource);
      await configuration.update('paletteLibraryPath', picked[0].fsPath, target); sendPaletteLibrary();
    } catch (error) { vscode.window.showErrorMessage(`Could not set palette library: ${error.message}`); } return; }
    if (message.type === 'choosePaletteFiles') { try {
      const picked = await vscode.window.showOpenDialog({ title: 'Choose ACT or Indexed PNG Palettes to Add', defaultUri: recentFolders.defaultUri(vscode, PALETTE_INJECTION_FOLDER), canSelectFiles: true, canSelectFolders: false, canSelectMany: true, filters: { 'ACT palettes or indexed PNG images': ['act', 'png'] } });
      if (!picked || !picked.length) return;
      await recentFolders.rememberSelection(PALETTE_INJECTION_FOLDER, picked);
      for (const uri of picked) { const source = path.resolve(uri.fsPath), sourceKey = source.toLowerCase(); hiddenPaletteFiles.delete(sourceKey); manualPaletteFiles.set(sourceKey, source); }
      sendPaletteLibrary(picked.map((uri) => uri.fsPath));
    } catch (error) { vscode.window.showErrorMessage(`Could not select palette files: ${error.message}`); } return; }
    if (message.type === 'removePaletteSources') { const files = Array.isArray(message.files) ? message.files : []; for (const file of files) { const sourceKey = path.resolve(file).toLowerCase(); hiddenPaletteFiles.add(sourceKey); manualPaletteFiles.delete(sourceKey); } sendPaletteLibrary(); return; }
    const stageEmbeddedPaletteBinding = () => {
      assertInspectorArchiveBinding('staging embedded palette changes');
      if(transferPinned || owner.busy !== 1 || vscode.workspace.isTrusted === false) throw new Error('Finish the current SFF action in a trusted ordinary Viewer first.');
      if(!['2.0','2.1'].includes(friendlyVersion(archive.header.version))) throw new Error('Staged palette changes require SFF 2.0 or 2.1.');
      const palette = Number.isInteger(message.paletteIndex) && archive.palettes[message.paletteIndex];
      if(!palette || lastEmbeddedPaletteSelection?.index!==palette.index || palette.group !== message.paletteGroup || palette.number !== message.paletteNumber) throw new Error('Select one exact embedded palette first.');
      if(archive.palettes.filter(entry=>entry.group===palette.group&&entry.number===palette.number).length!==1) throw new Error('This palette ID is ambiguous. Resolve its duplicate archive entries before staging.');
      const session=paletteSessions.assertApplicable(filename);
      if(session.target.byteHash.toLowerCase()!==sourceFingerprint.toLowerCase())throw new Error('The bound SFF changed. Refresh the Viewer before staging.');
      if(session.preview?.dirty || session.candidate?.active)throw new Error('Save or reset pending color edits and cancel the Palette Workspace preview before staging.');
      if(['choosing','reviewed','running','adopted-cleanup-required'].includes(session.buildAttempt?.status))throw new Error('Finish the pending Palette Workspace build or recovery first.');
      return { palette, plan:planEvidence(filename), selection:lastEmbeddedPaletteSelection };
    };
    if (message.type === 'createPaletteFromSelected') { try {
      await checkInspectorPaletteReview();
      const initial=stageEmbeddedPaletteBinding(), sourcePalette=initial.palette, colors=paletteRgba(archive, sourcePalette.index);
      if(sourcePalette.colors!==256 || colors.some((color,index)=>color[3]!== (index===0?0:255))) throw new Error('A generated ACT needs 256 colors with slot 0 transparent and all other slots opaque.');
      const plan = readPalettePlan(filename), occupied = new Set([...archive.palettes.map((palette) => { const shifted = applyPaletteShifts(palette.group, palette.number, plan.shifts); return paletteId(shifted.group, shifted.number); }), ...plan.palettes.map((entry) => paletteId(entry.group, entry.number))]);
      const value = await vscode.window.showInputBox({ title: `Add palette from ${sourcePalette.group},${sourcePalette.number} (archive slot ${sourcePalette.index})`, prompt: 'Enter the new embedded group,index. Creates a generated RGB ACT and stages a plan; the active SFF is unchanged until Build & Verify.', value: `1,${Math.max(0, ...archive.palettes.filter((palette) => palette.group === 1).map((palette) => palette.number)) + 1}`, validateInput: (text) => { const match = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(text); if (!match || Number(match[1]) > 65535 || Number(match[2]) > 65535) return 'Enter group,index using whole values from 0 through 65535.'; if (occupied.has(paletteId(match[1], match[2]))) return 'That palette ID already exists or is staged.'; return undefined; } });
      if (!value) return;
      const current=stageEmbeddedPaletteBinding();if(!sameEvidence(current.plan,initial.plan)||current.selection!==initial.selection)throw new Error('The palette selection or plan changed during review. Open Add again.');
      const [group, number] = value.split(',').map(Number);
      if(!/^\s*\d+\s*,\s*\d+\s*$/.test(value)||[group,number].some(id=>id<0||id>65535)||occupied.has(paletteId(group,number)))throw new Error('Choose an unused valid palette group,index.');
      const folder = path.join(path.dirname(filename), '.ikemen-tools', 'generated-palettes'), generated = path.join(folder, `${path.basename(filename, path.extname(filename))}_${group}_${number}_${Date.now()}.act`);
      transactionalWrite(fs, generated, writeAct(colors, INDEX_ORDER), sffMutationOptions(filename, 'create-staged-palette-source', { allowExisting: false }));
      stagePalette(filename, generated, group, number, archive.palettes.map(palette=>paletteId(palette.group,palette.number)), { tableOrder: INDEX_ORDER, expectedSffHash:sourceFingerprint, variantOf: { group: sourcePalette.group, number: sourcePalette.number } }); sendPaletteLibrary();
      vscode.window.showInformationMessage(`Created and staged palette ${group},${number} from ${sourcePalette.group},${sourcePalette.number}. Edit or replace its generated ACT before the reviewed build if needed.`);
    } catch (error) { vscode.window.showErrorMessage(`Could not create palette: ${error.message}`); } return; }
    if (message.type === 'stagePaletteDeletion') { try {
      await checkInspectorPaletteReview();
      const initial=stageEmbeddedPaletteBinding(), palette=initial.palette;
      const id = paletteId(palette.group, palette.number), spriteCount = archive.sprites.filter((sprite) => [5, 8].includes(sprite.colorDepth) && sprite.paletteIndex === palette.index).length, linkCount = archive.palettes.filter((entry) => entry.dataSize === 0 && entry.link === palette.index).length;
      let lifecycle = null; try { lifecycle = readLifecycleRegistry(filename).records.find((record) => record.paletteId === id) || null; } catch (error) { throw new Error(`Temporary-palette ownership could not be verified: ${error.message}`); }
      const files=referenceFiles(path.dirname(filename)), audit = auditPaletteReferences(files), externalReferences = audit.findings.filter((finding) => finding.references.some((reference) => reference.coordinate && paletteId(reference.coordinate.group, reference.coordinate.number) === id));
      if(files.summary?.incomplete||audit.incomplete)throw new Error('The authored-reference audit is incomplete. Review all references before staging deletion.');
      const detail = [`Sprite users: ${spriteCount}`, `Linked palette dependents: ${linkCount}`, `Literal authored references: ${externalReferences.length}`, `Dynamic/unresolved references: ${audit.unresolved.length}`, lifecycle ? `Temporary lifecycle: ${lifecycle.lifecycleId} · ${lifecycle.ownerSpriteIds.length} recorded owner(s)` : 'Temporary lifecycle: none'].join('\n');
      if (spriteCount || linkCount || externalReferences.length || audit.unresolved.length || lifecycle?.ownerSpriteIds.length) throw new Error(`Palette ${id} is not safe to delete yet.\n${detail}`);
      const answer = await vscode.window.showWarningMessage(`Stage palette ${id} (archive slot ${palette.index}) for deletion?`, { modal: true, detail: `${detail}\n\nThis only updates the reviewed build plan. The active SFF remains unchanged until Build & Verify.` }, 'Stage Palette Deletion'); if (answer !== 'Stage Palette Deletion') return;
      const current=stageEmbeddedPaletteBinding();if(!sameEvidence(current.plan,initial.plan)||current.selection!==initial.selection)throw new Error('The palette selection or plan changed during review. Open Delete again.');
      const freshFiles=referenceFiles(path.dirname(filename)),freshAudit=auditPaletteReferences(freshFiles), freshReferences=freshAudit.findings.filter(finding=>finding.references.some(reference=>reference.coordinate&&paletteId(reference.coordinate.group,reference.coordinate.number)===id));
      const freshLifecycle=readLifecycleRegistry(filename).records.find(record=>record.paletteId===id)||null;
      if(freshFiles.summary?.incomplete||freshAudit.incomplete||freshReferences.length||freshAudit.unresolved.length||JSON.stringify(freshLifecycle)!==JSON.stringify(lifecycle))throw new Error('Palette references or lifecycle changed during review. Open Delete again.');
      stagePaletteDeletion(filename, palette, { spriteCount, linkCount, externalReferences:freshReferences, unresolvedReferenceCount:freshAudit.unresolved.length, lifecycleId: lifecycle?.lifecycleId, note: lifecycle?.note }); sendPaletteLibrary();
      vscode.window.showInformationMessage(`Palette ${id} is staged for deletion. Review the plan before building.`);
    } catch (error) { vscode.window.showErrorMessage(`Could not stage palette deletion: ${error.message}`); } return; }
    if (message.type === 'stagePaletteBatch') { try {
      const root = vscode.workspace.getConfiguration('ikemenZss', resource).get('paletteLibraryPath', ''), requested = Array.isArray(message.files) ? message.files : [];
      const manualSources = [...manualPaletteFiles.values()], sources = [...new Set(requested)].map((file) => safePaletteSource(root, file, manualSources));
      if (!sources.length) return vscode.window.showWarningMessage('Select one or more folder or manually chosen palettes first.');
      const actOrder = sources.some((file) => /\.act$/i.test(file)) ? await chooseActOrder(resource, 'Batch ACT table order') : INDEX_ORDER; if (!actOrder) return;
      let incoming = sources.map((source) => { const data = fs.readFileSync(source), isPng = /\.png$/i.test(source), colors = isPng ? pngPaletteRgba(data) : readAct(data, actOrder); return { source, name: paletteSourceLabel(root, source, manualSources), tableOrder: isPng ? INDEX_ORDER : actOrder, colors }; });
      const placement = await vscode.window.showQuickPick([{ label: 'Append', description: 'Place the batch after the highest occupied number in one group.', mode: 'append' }, { label: 'Insert Before', description: 'Place the batch at a chosen number and shift that group’s later palettes by the batch size.', mode: 'insert' }], { title: `Add ${incoming.length} palette${incoming.length === 1 ? '' : 's'}`, placeHolder: 'Replace is a separate operation and is never performed here.' }); if (!placement) return;
      const groupText = await vscode.window.showInputBox({ title: 'Destination palette group', value: '1', validateInput: (value) => Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 65535 ? undefined : 'Enter a whole group from 0 through 65535.' }); if (groupText === undefined) return;
      let beforeNumber; if (placement.mode === 'insert') { const selected = archive.palettes[Number(message.paletteIndex)]; const value = await vscode.window.showInputBox({ title: `Insert ${incoming.length} palette${incoming.length === 1 ? '' : 's'} before`, prompt: 'Existing palettes at this number and above in the same group shift upward by the batch size.', value: String(selected?.number ?? 1), validateInput: (text) => Number.isInteger(Number(text)) && Number(text) >= 0 && Number(text) <= 65535 ? undefined : 'Enter a whole palette number from 0 through 65535.' }); if (value === undefined) return; beforeNumber = Number(value); }
      const occupiedIds = archive.palettes.map((palette) => paletteId(palette.group, palette.number)), currentPlan = readPalettePlan(filename), embeddedColors = archive.palettes.map((palette) => { const effective = applyPaletteShifts(palette.group, palette.number, currentPlan.shifts); return { label: `Embedded ${effective.group},${effective.number}`, group: effective.group, number: effective.number, colors: paletteRgba(archive, palette.index) }; }), existingColors = stagedPaletteColorInventory(currentPlan, embeddedColors);
      let preview = batchPalettePreflight(filename, { mode: placement.mode, group: Number(groupText), beforeNumber, incoming, occupiedIds, existingColors });
      if (preview.duplicates.length) { const decision = await vscode.window.showWarningMessage(`${preview.duplicates.length} exact-color duplicate cluster${preview.duplicates.length === 1 ? '' : 's'} found in destination group ${preview.group}.`, { modal: true, detail: 'Identical RGBA palettes are allowed and will never be merged automatically. Keep all, or choose incoming files to skip and recalculate every destination and shift.' }, 'Keep Duplicates', 'Choose Incoming to Skip'); if (!decision) return; if (decision === 'Choose Incoming to Skip') { const duplicateOrders = new Set(preview.duplicates.flatMap((cluster) => cluster.filter((item) => item.incoming).map((item) => item.sourceOrder))), choices = incoming.map((item, index) => ({ label: item.name, description: duplicateOrders.has(index) ? 'Exact duplicate detected' : 'Not flagged', index })).filter((item) => duplicateOrders.has(item.index)), skipped = await vscode.window.showQuickPick(choices, { canPickMany: true, title: 'Select incoming duplicate palettes to skip', placeHolder: 'Unselected palettes remain in their current reviewed order.' }); if (skipped === undefined) return; const skip = new Set(skipped.map((item) => item.index)); incoming = incoming.filter((_item, index) => !skip.has(index)); if (!incoming.length) return vscode.window.showInformationMessage('Every incoming palette was skipped. Nothing was staged.'); preview = batchPalettePreflight(filename, { mode: placement.mode, group: Number(groupText), beforeNumber, incoming, occupiedIds, existingColors }); } }
      const mappings = preview.shifted.slice(0, 30).map((entry) => `${entry.from.group},${entry.from.number} → ${entry.to.group},${entry.to.number}`), duplicateDetail = preview.duplicates.length ? `\n\nExact-color duplicate warning: ${preview.duplicates.length} cluster(s). Identical palettes are allowed and will not be merged.` : '', referenceAudit = auditPaletteReferences(referenceFiles(path.dirname(filename)), preview.shifted), referenceRows = [...referenceAudit.affected.map((item) => `Affected: ${path.basename(item.filename)}:${item.line} — ${item.text.trim()}`), ...referenceAudit.unresolved.map((item) => `Manual review: ${path.basename(item.filename)}:${item.line} — ${item.text.trim()}`)].slice(0, 12), referenceDetail = preview.shifted.length ? `\n\nAuthored-reference inventory: ${referenceAudit.affected.length} literal use(s) affected; ${referenceAudit.unresolved.length} dynamic/ambiguous use(s) require manual review. IKEMaker will not guess or rewrite them.${referenceRows.length ? `\n${referenceRows.join('\n')}${referenceAudit.affected.length + referenceAudit.unresolved.length > referenceRows.length ? '\n…and more; use the reference audit for the complete inventory.' : ''}` : ''}` : '';
      const detail = `Incoming slots: ${preview.assigned[0].group},${preview.assigned[0].number} through ${preview.assigned.at(-1).group},${preview.assigned.at(-1).number}\nExisting slots shifted: ${preview.shifted.length}${mappings.length ? `\n${mappings.join('\n')}${preview.shifted.length > mappings.length ? `\n…and ${preview.shifted.length - mappings.length} more` : ''}` : ''}${duplicateDetail}${referenceDetail}\n\nThis stages one atomic plan. The active SFF is unchanged until a separately reviewed SprMaker2 build.`;
      const answer = await vscode.window.showWarningMessage(`Stage ${preview.amount} palette${preview.amount === 1 ? '' : 's'} using ${placement.label}?`, { modal: true, detail }, 'Stage Palette Batch'); if (answer !== 'Stage Palette Batch') return;
      stagePaletteBatch(filename, preview); sendPaletteLibrary(); vscode.window.showInformationMessage(`Staged ${preview.amount} palette${preview.amount === 1 ? '' : 's'} at group ${preview.group}, starting at ${preview.start}.`);
    } catch (error) { vscode.window.showErrorMessage(`Could not stage palette batch: ${error.message}`); } return; }
    if (message.type === 'stageLibraryPalette') { try {
      const root = vscode.workspace.getConfiguration('ikemenZss', resource).get('paletteLibraryPath', ''), source = safePaletteSource(root, message.file, manualPaletteFiles.values()), data = fs.readFileSync(source);
      if (/\.png$/i.test(source)) pngPaletteRgba(data); else actRgba(data);
      const plan = readPalettePlan(filename), used = archive.palettes.map((palette) => `${palette.group},${palette.number}`), existingPlayerNumbers = [...archive.palettes.map((palette) => applyPaletteShifts(palette.group,palette.number,plan.shifts)), ...plan.palettes].filter((palette) => palette.group === 1).map((palette) => palette.number), next = Math.max(0, ...existingPlayerNumbers) + 1;
      const value = await vscode.window.showInputBox({ title: `Stage ${path.basename(source)} as a new embedded palette`, prompt: 'Enter palette group,number. Existing or already staged IDs are rejected.', value: `1,${next}`, validateInput: (text) => { const match = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(text); if (!match || Number(match[1]) > 65535 || Number(match[2]) > 65535) return 'Enter group,number using whole values from 0 through 65535.'; if (used.includes(`${Number(match[1])},${Number(match[2])}`)) return 'That palette ID already exists or is staged.'; return undefined; } });
      if (!value) return; const [group, number] = value.split(',').map(Number), result = stagePalette(filename, source, group, number, used);
      vscode.window.showInformationMessage(`Staged ${path.basename(source)} as palette ${group},${number}. It will be added by the next palette-preserving SprMaker2 rebuild.`); sendPaletteLibrary();
    } catch (error) { vscode.window.showErrorMessage(`Could not stage palette: ${error.message}`); } return; }
    if (message.type === 'insertPaletteShift') { try {
      const root = vscode.workspace.getConfiguration('ikemenZss', resource).get('paletteLibraryPath', ''), source = safePaletteSource(root, message.file, manualPaletteFiles.values()), data = fs.readFileSync(source);
      if (/\.png$/i.test(source)) pngPaletteRgba(data); else actRgba(data);
      const selected = archive.palettes[Number(message.paletteIndex)], occupied = archive.palettes.map((palette) => paletteId(palette.group, palette.number)), initial = selected ? `${selected.group},${selected.number}` : '1,1';
      const value = await vscode.window.showInputBox({ title: `Insert ${path.basename(source)} and shift later palette numbers`, prompt: 'The new palette takes this coordinate. Existing palettes at this number and above move up by one during the next palette-preserving rebuild.', value: initial, validateInput: (text) => { const match = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(text); if (!match || Number(match[1]) > 65535 || Number(match[2]) > 65534) return 'Enter group,number using whole values; the number must be 0 through 65534 so later palettes can shift.'; try { paletteInsertionPreview(filename, match[1], match[2], occupied); } catch (error) { return error.message; } return undefined; } });
      if (!value) return; const [group, number] = value.split(',').map(Number), preview = paletteInsertionPreview(filename, group, number, occupied), mappings = preview.shifted.slice(0, 40).map((entry) => `${entry.from.group},${entry.from.number} → ${entry.to.group},${entry.to.number}`), more = preview.shifted.length > mappings.length ? `\n…and ${preview.shifted.length - mappings.length} more` : '';
      const answer = await vscode.window.showWarningMessage(`Insert palette at ${group},${number} and shift ${preview.shifted.length} later palette coordinate(s)?`, { modal: true, detail: `${mappings.join('\n') || 'No existing coordinates need to move.'}${more}\n\nSprite palette assignments are carried to their shifted coordinates. RemapPal, PalNo, pal.defaults, Lua, and other authored references are not guessed; review them with Cross-File Change Impact before rebuilding.` }, 'Stage Insert + Shift');
      if (answer !== 'Stage Insert + Shift') return;
      stagePaletteInsertion(filename, source, group, number, occupied); sendPaletteLibrary();
      vscode.window.showInformationMessage(`Staged ${path.basename(source)} at ${group},${number}. ${preview.shifted.length} later coordinate(s) will shift during the next palette-preserving SprMaker2 rebuild.`);
    } catch (error) { vscode.window.showErrorMessage(`Could not insert and shift palette: ${error.message}`); } return; }
    if (message.type === 'stagePaletteVariant') { try {
      const parent = archive.palettes[Number(message.paletteIndex)]; if (!parent) throw new Error('Select the embedded parent color first.');
      const root = vscode.workspace.getConfiguration('ikemenZss', resource).get('paletteLibraryPath', ''), source = safePaletteSource(root, message.file, manualPaletteFiles.values()), data = fs.readFileSync(source);
      if (/\.png$/i.test(source)) pngPaletteRgba(data); else actRgba(data);
      const plan = readPalettePlan(filename), occupied = archive.palettes.map((palette) => paletteId(palette.group, palette.number));
      const used = new Set([...archive.palettes.map((palette)=>{const shifted=applyPaletteShifts(palette.group,palette.number,plan.shifts);return paletteId(shifted.group,shifted.number)}), ...plan.palettes.map((entry) => paletteId(entry.group, entry.number))]);
      const effectiveParent=applyPaletteShifts(parent.group,parent.number,plan.shifts);let next = 200; while (used.has(paletteId(effectiveParent.group, next))) next += 1;
      const value = await vscode.window.showInputBox({ title: `Stage child variant of ${effectiveParent.group},${effectiveParent.number}`, prompt: 'Enter its physical SFF group,number. The parent relationship is stored separately and variants may expand as needed.', value: `${effectiveParent.group},${next}`, validateInput: (text) => { const match = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(text); if (!match || Number(match[1]) > 65535 || Number(match[2]) > 65535) return 'Enter group,number using whole values from 0 through 65535.'; if (used.has(paletteId(match[1], match[2]))) return 'That palette ID already exists or is staged.'; return undefined; } });
      if (!value) return; const [group, number] = value.split(',').map(Number);
      stagePalette(filename, source, group, number, occupied, { variantOf: { group: effectiveParent.group, number: effectiveParent.number } });
      const fill = await vscode.window.showInformationMessage(`Staged ${path.basename(source)} as child variant ${group},${number} of ${effectiveParent.group},${effectiveParent.number}.`, 'Also Fill 4 Transform Slots');
      if (fill === 'Also Fill 4 Transform Slots') for (let offset = 1; offset <= 4; offset += 1) if (!used.has(paletteId(group + offset, number))) stagePaletteAlias(filename, group + offset, number, group, number, occupied);
      sendPaletteLibrary();
    } catch (error) { vscode.window.showErrorMessage(`Could not stage child palette variant: ${error.message}`); } return; }
    if (message.type === 'stagePaletteAlias') { try {
      const source = archive.palettes[Number(message.paletteIndex)]; if (!source) throw new Error('Select the palette that should supply the colors first.');
      const plan = readPalettePlan(filename), occupied = archive.palettes.map((palette) => paletteId(palette.group, palette.number)), used = new Set([...archive.palettes.map((palette)=>{const shifted=applyPaletteShifts(palette.group,palette.number,plan.shifts);return paletteId(shifted.group,shifted.number)}), ...plan.palettes.map((entry) => paletteId(entry.group, entry.number))]);
      const effectiveSource=applyPaletteShifts(source.group,source.number,plan.shifts),value = await vscode.window.showInputBox({ title: `Create linked alias of ${effectiveSource.group},${effectiveSource.number}`, prompt: 'Enter the required RemapPal destination group,number. This coordinate will exist but reuse the source colors.', value: `${effectiveSource.group + 1},${effectiveSource.number}`, validateInput: (text) => { const match = /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(text); if (!match || Number(match[1]) > 65535 || Number(match[2]) > 65535) return 'Enter group,number using whole values from 0 through 65535.'; if (used.has(paletteId(match[1], match[2]))) return 'That palette ID already exists or is staged.'; return undefined; } });
      if (!value) return; const [group, number] = value.split(',').map(Number); stagePaletteAlias(filename, group, number, effectiveSource.group, effectiveSource.number, occupied);
      vscode.window.showInformationMessage(`Staged linked palette ${group},${number} → ${effectiveSource.group},${effectiveSource.number}. The destination will remain valid for RemapPal.`); sendPaletteLibrary();
    } catch (error) { vscode.window.showErrorMessage(`Could not stage palette alias: ${error.message}`); } return; }
    if (message.type === 'fillTransformAliases') { try {
      const source = archive.palettes[Number(message.paletteIndex)]; if (!source) throw new Error('Select the base palette first.');
      const bankBases = [1, 11, 21, 31, 41, 51]; if (!bankBases.includes(source.group)) throw new Error('Select a base palette in group 1, 11, 21, 31, 41, or 51.');
      const plan = readPalettePlan(filename), occupied = archive.palettes.map((palette) => paletteId(palette.group, palette.number)), used = new Set([...archive.palettes.map((palette)=>{const shifted=applyPaletteShifts(palette.group,palette.number,plan.shifts);return paletteId(shifted.group,shifted.number)}), ...plan.palettes.map((entry) => paletteId(entry.group, entry.number))]);
      const effectiveSource=applyPaletteShifts(source.group,source.number,plan.shifts),targets = [1, 2, 3, 4].map((offset) => ({ group: effectiveSource.group + offset, number: effectiveSource.number })).filter((entry) => !used.has(paletteId(entry.group, entry.number)));
      if (!targets.length) return vscode.window.showInformationMessage(`All four transformation coordinates already exist for color ${effectiveSource.number} in this bank.`);
      const answer = await vscode.window.showWarningMessage(`Create ${targets.length} missing linked transformation palette(s) using ${effectiveSource.group},${effectiveSource.number}?`, { modal: true, detail: targets.map((entry) => `${entry.group},${entry.number} → ${effectiveSource.group},${effectiveSource.number}`).join('\n') }, 'Stage Linked Palettes');
      if (answer !== 'Stage Linked Palettes') return;
      for (const target of targets) stagePaletteAlias(filename, target.group, target.number, effectiveSource.group, effectiveSource.number, occupied);
      vscode.window.showInformationMessage(`Staged ${targets.length} linked transformation palette(s).`); sendPaletteLibrary();
    } catch (error) { vscode.window.showErrorMessage(`Could not fill transformation palettes: ${error.message}`); } return; }
    if (message.type === 'reviewStagedPalettes') { try {
      const plan = readPalettePlan(filename), items = [...plan.palettes.map((entry) => ({ label: `${entry.group},${entry.number} · ${entry.kind === 'alias' ? `alias of ${entry.targetGroup},${entry.targetNumber}` : entry.name}`, description: entry.variantOf ? `Child variant of ${entry.variantOf.group},${entry.variantOf.number}` : entry.source, entry, kind: 'add' })), ...plan.deletions.map((entry) => ({ label: `${entry.group},${entry.number} · delete embedded palette`, description: entry.lifecycleId ? `Temporary lifecycle ${entry.lifecycleId}` : 'Reviewed deletion', entry, kind: 'delete' }))]; if (!items.length) return vscode.window.showInformationMessage('No palette changes are staged for this SFF.');
      const picked = await vscode.window.showQuickPick(items, { title: 'Choose a staged palette change to remove, or press Escape to keep all' });
      if (!picked) return; const answer = await vscode.window.showWarningMessage(`Remove staged ${picked.kind === 'delete' ? 'deletion of' : 'palette'} ${picked.entry.group},${picked.entry.number} from the plan?`, { modal: true }, 'Remove from Plan');
      if (answer !== 'Remove from Plan') return; if (picked.kind === 'delete') removeStagedPaletteDeletion(filename, picked.entry.group, picked.entry.number); else removeStagedPalette(filename, picked.entry.group, picked.entry.number); sendPaletteLibrary();
    } catch (error) { vscode.window.showErrorMessage(`Could not review staged palettes: ${error.message}`); } return; }
    if (message.type === 'previewLibraryPalette' || message.type === 'compareLibraryPalette') { try {
      const root = vscode.workspace.getConfiguration('ikemenZss', resource).get('paletteLibraryPath', ''), manualSources=[...manualPaletteFiles.values()], sourceFilename = safePaletteSource(root, message.file, manualSources), data = fs.readFileSync(sourceFilename), isPng=/\.png$/i.test(sourceFilename), order=isPng?INDEX_ORDER:await chooseActOrder(resource,'Palette source ACT table order');if(!order)return;const colors = isPng ? pngPaletteRgba(data) : readAct(data,order), retainedOrder=retainedPaletteActOrder(sourceFilename,order), name = paletteSourceLabel(root, sourceFilename, manualSources)+(isPng?'':' · '+orderLabel(order));
      if (message.type === 'previewLibraryPalette') { paletteSessions.preview(filename, { source: { filename: sourceFilename }, colors, actOrder: retainedOrder, label: name, rebase: true }); panel.webview.postMessage({ type: 'actImported', palettePreviewSpriteIndex, name, colors }); }
      else {
        const paletteIndex = Number(message.paletteIndex), palette = archive.palettes[paletteIndex]; if (!palette) throw new Error('Select an embedded palette first.');
        const comparison = comparePaletteColors(paletteRgba(archive, paletteIndex), colors);
        paletteSessions.preview(filename, { source: { filename: sourceFilename }, colors, actOrder: retainedOrder, label: name, rebase: true }); panel.webview.postMessage({ type: 'actCompared', palettePreviewSpriteIndex, name, colors, paletteIndex, paletteId: `${palette.group},${palette.number}`, changedCount: comparison.changedCount, changedIndices: comparison.changedIndices });
      }
    } catch (error) { vscode.window.showErrorMessage(`Could not use palette library file: ${error.message}`); } return; }
    if (message.type === 'adaptPalette') { try {
      const paletteIndex = Number(message.paletteIndex), palette = archive.palettes[paletteIndex];
      if (!palette) throw new Error('Select the embedded palette that should become the destination first.');
      const selection = await chooseSpriteScope(archive, message, `Adapt indexed sprites to palette ${palette.group},${palette.number} — choose sprite scope`, { allowDuplicateIdentities: true });
      if (!selection) return;
      const validated = revalidatedSpriteScope(archive, selection), current = validated.archive, initial = new Set(validated.targets.map(sprite => sprite.index));
      const ownerIndex = index => { const seen = new Set(); let sprite = current.sprites[index]; while (sprite && sprite.dataSize === 0) { if (seen.has(sprite.index)) return -1; seen.add(sprite.index); sprite = current.sprites[sprite.link]; } return sprite?.index ?? -1; };
      const clusters = new Map();
      for (const sprite of current.sprites) { const owner = ownerIndex(sprite.index); if (owner < 0) throw new Error(`Sprite ${sprite.group},${sprite.number} has a circular or missing image-data link.`); if (!clusters.has(owner)) clusters.set(owner, []); clusters.get(owner).push(sprite); }
      const shared = [...clusters.values()].filter(members => members.length > 1 && members.some(sprite => initial.has(sprite.index)));
      let adapt = new Set(initial);
      if (shared.length) {
        const choice = await vscode.window.showQuickPick([
          { label: 'No — Current Selection Only', description: 'Detach/adapt only the selected linked sprite(s). Unselected links keep their original appearance.', value: 'no' },
          { label: 'All — Replace Every Linked Sprite', description: 'Adapt every sprite sharing image data with the selection.', value: 'all' },
          { label: 'Select Linked Sprites…', description: 'Choose the exact linked sprites that should receive the adapted image.', value: 'select' }
        ], { title: `${shared.length} shared image-data group${shared.length === 1 ? '' : 's'} affected`, placeHolder: 'Choose how the reviewed rebuild should handle linked sprites.' });
        if (!choice) return;
        const affected = [...new Map(shared.flat().map(sprite => [sprite.index, sprite])).values()];
        if (choice.value === 'all') for (const sprite of affected) adapt.add(sprite.index);
        if (choice.value === 'select') {
          const picked = await vscode.window.showQuickPick(affected.map(sprite => ({ label: `${sprite.group},${sprite.number}`, description: `Physical #${sprite.index}${sprite.dataSize === 0 ? ` · linked to #${sprite.link}` : ' · stored source'}`, index: sprite.index, picked: initial.has(sprite.index) })), { title: 'Choose linked sprites to receive the adapted image', canPickMany: true, placeHolder: 'Unselected sprites retain their original appearance in the rebuilt candidate.' });
          if (!picked) return;
          adapt = new Set([...initial].filter(index => !affected.some(sprite => sprite.index === index)));
          for (const item of picked) adapt.add(item.index);
          if (!adapt.size) return vscode.window.showInformationMessage('No sprites were chosen for palette adaptation.');
        }
      }
      const preserve = new Set();
      for (const index of adapt) {
        const sprite = current.sprites[index]; if (!sprite || sprite.dataSize === 0) continue;
        for (const member of clusters.get(index) || []) if (!adapt.has(member.index)) preserve.add(member.index);
      }
      const creator = require('./sff_creator_workspace'), adaptationBinding = creator.paletteAdaptationInvocationBinding(current, [...adapt], paletteIndex, [...preserve]);
      const answer = await vscode.window.showWarningMessage(`Prepare ${adapt.size} indexed sprite${adapt.size === 1 ? '' : 's'} for palette ${palette.group},${palette.number}?`, { modal: true, detail: `This opens Advanced SFF Creator for explicit nearest-color review and creates a candidate only. The active SFF is not changed.${preserve.size ? ` ${preserve.size} unselected linked sprite${preserve.size === 1 ? '' : 's'} will be materialized with original colors so the source edit cannot change them indirectly.` : ''}` }, 'Open Reviewed Adaptation');
      if (answer !== 'Open Reviewed Adaptation') return;
      await creator.openCreator(vscode.Uri.file(filename), { adaptPhysicalIndices: [...adapt], preservePhysicalIndices: [...preserve], targetPaletteIndex: paletteIndex, adaptationBinding });
    } catch (error) { vscode.window.showErrorMessage(`Could not prepare indexed palette adaptation: ${error.message}`); } return; }
    if (message.type === 'assignPalette') { try {
      const assignment=await assignPaletteInArchive(archive,message);
      if(assignment){
        adoptWrittenBuffer(archive,assignment.buffer);
        for(const index of assignment.indices)archive.sprites[index].paletteIndex=assignment.paletteIndex;
        panel.webview.postMessage({type:'paletteAssignmentsChanged',indices:assignment.indices,paletteIndex:assignment.paletteIndex});
      }
    } catch (error) { vscode.window.showErrorMessage('Could not assign SFF palette: '+error.message); } return; }
    if (message.type === 'importAct') { try {
      const picked = await vscode.window.showOpenDialog({ title: 'Import ACT Palette for Preview', canSelectMany: false, filters: { 'Adobe color table': ['act'] } });
      if (!picked || !picked[0]) return;
      const order = await chooseActOrder(resource, 'ACT import table order'); if (!order) return;
      const colors = readAct(fs.readFileSync(picked[0].fsPath), order);
      paletteSessions.preview(filename, { source: { filename: picked[0].fsPath }, colors, actOrder: order, label: `${path.basename(picked[0].fsPath)} · ${orderLabel(order)}`, rebase: true });
      panel.webview.postMessage({ type: 'actImported', palettePreviewSpriteIndex, name: `${path.basename(picked[0].fsPath)} · ${orderLabel(order)}`, colors, order, orderLabel: orderLabel(order) });
    } catch (error) { vscode.window.showErrorMessage(`Could not import ACT palette: ${error.message}`); } return; }
    if (message.type === 'compareAct') { try {
      const paletteIndex = Number(message.paletteIndex), palette = archive.palettes[paletteIndex];
      if (!palette) throw new Error('Select an embedded palette first.');
      const picked = await vscode.window.showOpenDialog({ title: `Compare ACT with palette ${palette.group},${palette.number}`, canSelectMany: false, filters: { 'Adobe color table': ['act'] } });
      if (!picked || !picked[0]) return;
      const order = await chooseActOrder(resource, 'ACT comparison table order'); if (!order) return;
      const colors = readAct(fs.readFileSync(picked[0].fsPath), order), comparison = comparePaletteColors(paletteRgba(archive, paletteIndex), colors); paletteSessions.preview(filename, { source: { filename: picked[0].fsPath }, colors, actOrder: order, label: `${path.basename(picked[0].fsPath)} · ${orderLabel(order)}`, rebase: true });
      panel.webview.postMessage({ type: 'actCompared', palettePreviewSpriteIndex, name: `${path.basename(picked[0].fsPath)} · ${orderLabel(order)}`, colors, order, orderLabel: orderLabel(order), paletteIndex, paletteId: `${palette.group},${palette.number}`, changedCount: comparison.changedCount, changedIndices: comparison.changedIndices });
    } catch (error) { vscode.window.showErrorMessage(`Could not compare ACT palette: ${error.message}`); } return; }
    if (message.type === 'paletteSharing') { try {
      paletteSessions.assertApplicable(filename);
      const profile=vscode.workspace.getConfiguration('ikemenZss',resource).get('sffNamingProfile','none');
      return await require('./palette_link_workspace').open({ preselected: takePaletteReviewMarks(filename),archive,unlink:message.action==='unlink',protectedMaster:profile==='jnp',apply:async plan=>{
        transactionalWrite(fs,filename,plan.buffer,sffMutationOptions(filename,'sff-palette-sharing',{expectedHash:plan.sourceHash}));
        assetHistory.undo.push({kind:'archive',before:archive.buffer,after:plan.buffer});while(assetHistory.undo.length>20)assetHistory.undo.shift();assetHistory.redo.length=0;
        paletteSessions.discardPreview(filename);
        await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:owner.retainedState}));
        await require('./sff_browser').refresh(filename);
      }});
    }catch(error){vscode.window.showErrorMessage(`Could not change palette sharing: ${error.message}`);}return;}
    if (message.type === 'mergePaletteTables') { try {
      paletteSessions.assertApplicable(filename);
      const profile=vscode.workspace.getConfiguration('ikemenZss',resource).get('sffNamingProfile','none');
      return await require('./palette_merge_workspace').open({ preselected: takePaletteReviewMarks(filename),archive,mode:message.mode==='combine'?'combine':'merge',protectedMaster:profile==='jnp',apply:async plan=>{
        transactionalWrite(fs,filename,plan.buffer,sffMutationOptions(filename,'sff-palette-merge',{expectedHash:plan.sourceHash}));
        assetHistory.undo.push({kind:'archive',before:archive.buffer,after:plan.buffer});while(assetHistory.undo.length>20)assetHistory.undo.shift();assetHistory.redo.length=0;
        paletteSessions.discardPreview(filename);
        await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:owner.retainedState}));
        await require('./sff_browser').refresh(filename);
      }});
    }catch(error){vscode.window.showErrorMessage(`Could not combine or merge palettes: ${error.message}`);}return;}
    if (message.type === 'sortPaletteSlots') { try {
      paletteSessions.assertApplicable(filename);
      const paletteIndex=Number(message.paletteIndex),palette=archive.palettes[paletteIndex];
      if(!palette)throw new Error('Choose an embedded palette.');
      const profile=vscode.workspace.getConfiguration('ikemenZss',resource).get('sffNamingProfile','none');
      if(profile==='jnp'&&require('./sff_reader').usesFullCsMaster(archive,paletteIndex))throw new Error('Protected full-CS master cannot be reordered through this palette or its aliases.');
      const plan=require('./palette_sort').planPaletteSort(archive,paletteIndex,message.slots,message.criterion,message.descending===true);
      if(plan.unchanged)return vscode.window.showInformationMessage('Selected palette slots are already in that order.');
      const detail=`${plan.descending?'Descending':'Ascending'} ${plan.criterion}; slots ${plan.selected.join(', ')}. Transparent slot 0 stays locked.\n${plan.changedSprites.length} sprites use this palette owner; ${plan.changedPixels} stored pixels remapped. ${plan.materialized.length} shared images split to preserve other palette users.\nEvery sprite render verified unchanged. Palette aliases sharing this stored table are included.\n\n`+plan.selected.map(index=>`${index} → ${plan.mapping[index]}`).join('\n');
      const answer=await vscode.window.showWarningMessage(`Sort palette ${palette.group},${palette.number} with sprite remapping?`,{modal:true,detail},'Sort Palette');
      if(answer!=='Sort Palette')return;
      transactionalWrite(fs,filename,plan.buffer,sffMutationOptions(filename,'sff-palette-sort',{expectedHash:plan.sourceHash}));
      assetHistory.undo.push({kind:'archive',before:archive.buffer,after:plan.buffer});while(assetHistory.undo.length>20)assetHistory.undo.shift();assetHistory.redo.length=0;
      paletteSessions.discardPreview(filename);
      await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:owner.retainedState}));
      await require('./sff_browser').refresh(filename);
    }catch(error){vscode.window.showErrorMessage(`Could not sort palette: ${error.message}`);}return;}
    if (message.type === 'savePaletteRgbaEdits') { try {
      const alphaVersionProfile=require('./sff_version_profile').classifySffVersion(archive);
      if(alphaVersionProfile.ambiguous||alphaVersionProfile.version!=='2.1')throw new Error('Saving palette alpha requires an unambiguous SFF 2.1 archive; compatible SFF 2.0 and unknown versions cannot store alpha. Use RGB edits instead.');
      const paletteIndex=transferPinned?Number(message.paletteIndex):message.paletteIndex,palette=Number.isInteger(paletteIndex)&&archive.palettes[paletteIndex];
      if(!palette)throw new Error('Choose a stored SFF2.1 palette.');
      const sourceHash=hash(archive.buffer),beforeBuffer=archive.buffer;
      const verifyReview=async()=>{
        await checkInspectorPaletteReview();
        if(palette.group!==message.paletteGroup||palette.number!==message.paletteNumber||lastEmbeddedPaletteSelection?.index!==paletteIndex)throw new Error('The selected physical palette changed. Reopen the RGBA review.');
        const session=paletteSessions.assertApplicable(filename,{skipUnchanged:true});
        if(session.target.byteHash.toLowerCase()!==sourceHash.toLowerCase()||hash(archive.buffer)!==sourceHash)throw new Error('The SFF changed during review. Preview the colors again.');
        if(localPaletteDraftRevision!==session.revision||!session.preview?.dirty||session.candidate?.active||JSON.stringify(session.preview.colors)!==JSON.stringify(message.colors))throw new Error('The retained working palette changed. Preview the colors again.');
        return {selection:lastEmbeddedPaletteSelection,revision:session.revision};
      };
      if(!transferPinned&&(!Array.isArray(message.colors)||message.colors.length!==256||message.colors.some(color=>!Array.isArray(color)||color.length!==4||color.some(value=>!Number.isInteger(value)||value<0||value>255))))throw new Error('Review a complete exact RGBA table first.');
      const initial=transferPinned?(paletteSessions.assertApplicable(filename),null):await verifyReview();
      const profile=vscode.workspace.getConfiguration('ikemenZss',resource).get('sffNamingProfile','none');
      if(profile==='jnp'&&require('./sff_reader').usesFullCsMaster(archive,paletteIndex))throw new Error('Protected full-CS master cannot be edited.');
      const beforeColors=paletteRgba(archive,paletteIndex),result=require('./palette_editor').bufferWithPaletteRgbaReplacement(archive,paletteIndex,message.colors);
      if(result.plan.exact)return vscode.window.showInformationMessage('No RGBA changes to save.');
      const alphaRows=result.plan.alphaChangedIndices.map(index=>`Index ${index}: ${beforeColors[index][3]} → ${result.plan.colors[index][3]}`);
      const aliases=archive.palettes.filter(entry=>entry.index!==paletteIndex&&require('./sff_reader').resolvedPalette(archive,entry.index)?.index===paletteIndex);
      const detail=`SFF: ${filename}\nCharacter DEF: ${activeOwner?.defPath||'Unowned archive'}\n${result.plan.changedCount} RGBA slots change; ${alphaRows.length} alpha values change.\n${alphaRows.join('\n')||'No alpha values change.'}\nIndex 0 alpha stays locked. Sprite index planes and palette assignments stay unchanged; rendered opacity may change.\n${aliases.length} linked aliases share this stored table${aliases.length?': '+aliases.map(entry=>`${entry.group},${entry.number} (archive slot ${entry.index})`).join(', '):'.'}`;
      const answer=await vscode.window.showWarningMessage(`Save reviewed RGBA colors over ${palette.group},${palette.number} (archive slot ${paletteIndex})?`,{modal:true,detail},'Save RGBA Colors');
      if(answer!=='Save RGBA Colors')return;
      if(initial){const current=await verifyReview();if(current.selection!==initial.selection||current.revision!==initial.revision)throw new Error('Palette selection or draft changed during review. Review the colors again.');}
      if(hash(archive.buffer)!==sourceHash)throw new Error('The SFF changed during review. Preview the colors again.');
      transactionalWrite(fs,filename,result.buffer,sffMutationOptions(filename,'sff-palette-rgba-edit',{expectedHash:sourceHash}));
      assetHistory.undo.push({kind:'archive',before:beforeBuffer,after:result.buffer});while(assetHistory.undo.length>20)assetHistory.undo.shift();assetHistory.redo.length=0;
      paletteSessions.discardPreview(filename);
      await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:owner.retainedState}));
      await require('./sff_browser').refresh(filename);
    }catch(error){vscode.window.showErrorMessage(`Could not save RGBA colors: ${error.message}`);}return;}
    if (message.type === 'savePaletteEdits') { try {
      if(message.inspectorPalette)await checkInspectorPaletteReview();
      const paletteIndex = Number(message.paletteIndex), palette = archive.palettes[paletteIndex];
      if (!palette) throw new Error('Select an embedded palette first.');
      const profile = vscode.workspace.getConfiguration('ikemenZss', resource).get('sffNamingProfile', 'none');
      if (profile === 'jnp' && require('./sff_reader').usesFullCsMaster(archive,paletteIndex)) throw new Error('JNP palette 1,0 is the protected full-CS master and cannot be edited. Edit a player palette instead.');
      const colors = Array.isArray(message.colors) ? message.colors : null;
      const draft=paletteSessions.snapshot(filename).preview;
      if(!transferPinned&&localPaletteDraftRevision!==null&&draft?.dirty&&Array.isArray(draft.colors)&&friendlyVersion(archive.header.version)==='2.1'){
        const stored=paletteRgba(archive,paletteIndex);
        if(draft.colors.some((color,index)=>color[3]!==stored[index]?.[3]))throw new Error('The working palette contains alpha changes. Use the reviewed RGBA save to preserve them.');
      }
      const result = bufferWithPaletteReplacement(archive, paletteIndex, colors);
      if (result.plan.exact) return vscode.window.showInformationMessage(`Palette ${palette.group},${palette.number} has no RGB changes to save.`);
      const detail = backupsEnabled(filename) ? 'IKeMaker will retain the previous SFF version after saving. Alpha, sprite pixels, IDs, and assignments remain unchanged.' : 'SFF backups are disabled. Alpha, sprite pixels, IDs, and assignments remain unchanged.';
      const answer = await vscode.window.showWarningMessage(`Save ${result.plan.changedCount} edited RGB index value(s) over palette ${palette.group},${palette.number}?`, { modal: true, detail }, 'Save Palette Edits');
      if (answer !== 'Save Palette Edits') return;
      if(message.inspectorPalette)await checkInspectorPaletteReview();
      const write = transactionalWrite(fs, filename, result.buffer, sffMutationOptions(filename, 'sff-palette-edit', { expectedHash: hash(archive.buffer) })); adoptWrittenBuffer(archive, result.buffer); paletteSessions.discardPreview(filename); paletteSessions.refresh(filename, { acceptTarget: true, facts: { embedded: 'saved' } });
      panel.webview.postMessage({ type: 'paletteReplaced', name: 'direct color editor', paletteIndex, paletteId: `${palette.group},${palette.number}`, changedCount: result.plan.changedCount });
      vscode.window.showInformationMessage(`Saved ${result.plan.changedCount} color edit(s) to palette ${palette.group},${palette.number}.${write.backup ? ` Backup: ${path.basename(write.backup)}` : ''}`);
    } catch (error) { vscode.window.showErrorMessage(`Could not save SFF palette edits: ${error.message}`); } return; }
    if (message.type === 'previewReversedPalette') { try {
      const paletteIndex = Number(message.paletteIndex), palette = archive.palettes[paletteIndex];
      if (!palette) throw new Error('Select an embedded palette first.');
      const colors = reversePaletteRgb(paletteRgba(archive, paletteIndex));
      panel.webview.postMessage({ type: 'paletteReversedPreview', palettePreviewSpriteIndex, colors, paletteIndex, paletteId: `${palette.group},${palette.number}` });
    } catch (error) { vscode.window.showErrorMessage(`Could not preview reversed palette: ${error.message}`); } return; }
    if (message.type === 'saveReversedPalette') { try {
      if(message.inspectorPalette)await checkInspectorPaletteReview();
      const paletteIndex = Number(message.paletteIndex), palette = archive.palettes[paletteIndex];
      if (!palette) throw new Error('Select an embedded palette first.');
      const profile = vscode.workspace.getConfiguration('ikemenZss', resource).get('sffNamingProfile', 'none');
      if (profile === 'jnp' && require('./sff_reader').usesFullCsMaster(archive,paletteIndex)) throw new Error('JNP palette 1,0 is the protected full-CS master and cannot be reversed. Reverse a player palette instead.');
      const colors = reversePaletteRgb(paletteRgba(archive, paletteIndex)), result = bufferWithPaletteReplacement(archive, paletteIndex, colors);
      const detail = backupsEnabled(filename) ? 'IKeMaker will retain the previous SFF version after saving. Transparency stays attached to its current SFF index.' : 'SFF backups are disabled. Transparency stays attached to its current SFF index.';
      const answer = await vscode.window.showWarningMessage(`Flip the complete 256-color RGB table order for palette ${palette.group},${palette.number} and save over that stored palette?`, { modal: true, detail }, 'Save Table Flip');
      if (answer !== 'Save Table Flip') return;
      if(message.inspectorPalette)await checkInspectorPaletteReview();
      const write = transactionalWrite(fs, filename, result.buffer, sffMutationOptions(filename, 'sff-palette-reverse', { expectedHash: hash(archive.buffer) })); adoptWrittenBuffer(archive, result.buffer); paletteSessions.discardPreview(filename); paletteSessions.refresh(filename, { acceptTarget: true, facts: { embedded: 'saved' } });
      panel.webview.postMessage({ type: 'paletteReplaced', name: 'reversed color order', paletteIndex, paletteId: `${palette.group},${palette.number}`, changedCount: result.plan.changedCount });
      vscode.window.showInformationMessage(`Flipped the table order for palette ${palette.group},${palette.number}.${write.backup ? ` Backup: ${path.basename(write.backup)}` : ''}`);
    } catch (error) { vscode.window.showErrorMessage(`Could not save reversed SFF palette: ${error.message}`); } return; }
    if (message.type === 'replacePalette') { try {
      if(message.inspectorPalette)await checkInspectorPaletteReview();
      const paletteIndex = Number(message.paletteIndex), palette = archive.palettes[paletteIndex];
      if (!palette) throw new Error('Select an embedded palette first.');
      const profile = vscode.workspace.getConfiguration('ikemenZss', resource).get('sffNamingProfile', 'none');
      if (profile === 'jnp' && require('./sff_reader').usesFullCsMaster(archive,paletteIndex)) throw new Error('JNP palette 1,0 is the protected full-CS master and cannot be replaced. Add or replace a player palette instead.');
      const picked = await vscode.window.showOpenDialog({ title: `Replace palette ${palette.group},${palette.number} from ACT`, canSelectMany: false, filters: { 'Adobe color table': ['act'] } });
      if (!picked || !picked[0]) return;
      const order = await chooseActOrder(resource, 'ACT replacement table order'); if (!order) return;
      const colors = readAct(fs.readFileSync(picked[0].fsPath), order), result = bufferWithPaletteReplacement(archive, paletteIndex, colors);
      if (result.plan.exact) { panel.webview.postMessage({ type: 'actCompared', palettePreviewSpriteIndex, name: path.basename(picked[0].fsPath), colors, paletteIndex, paletteId: `${palette.group},${palette.number}`, changedCount: 0, changedIndices: [] }); return vscode.window.showInformationMessage(`Palette ${palette.group},${palette.number} already matches ${path.basename(picked[0].fsPath)}.`); }
      const detail = `Active ACT order: ${orderLabel(order)}. ` + (backupsEnabled(filename) ? 'IKeMaker will retain the previous SFF version after saving. Sprite pixels, palette IDs, links, and alpha values will not change.' : 'SFF backups are disabled. Sprite pixels, palette IDs, links, and alpha values will not change.');
      const answer = await vscode.window.showWarningMessage(`Replace ${result.plan.changedCount} RGB index value(s) in palette ${palette.group},${palette.number} from ${path.basename(picked[0].fsPath)}?`, { modal: true, detail }, 'Replace Palette');
      if (answer !== 'Replace Palette') return;
      if(message.inspectorPalette)await checkInspectorPaletteReview();
      const write = transactionalWrite(fs, filename, result.buffer, sffMutationOptions(filename, 'sff-palette-replace', { expectedHash: hash(archive.buffer) })); adoptWrittenBuffer(archive, result.buffer); paletteSessions.discardPreview(filename); paletteSessions.refresh(filename, { acceptTarget: true, facts: { embedded: 'saved' } });
      panel.webview.postMessage({ type: 'paletteReplaced', name: path.basename(picked[0].fsPath), paletteIndex, paletteId: `${palette.group},${palette.number}`, changedCount: result.plan.changedCount });
      vscode.window.showInformationMessage(`Replaced palette ${palette.group},${palette.number}.${write.backup ? ` Backup: ${path.basename(write.backup)}` : ''}`);
    } catch (error) { vscode.window.showErrorMessage(`Could not replace SFF palette: ${error.message}`); } return; }
    if (message.type === 'exportAct') { try {
      const supplied = Array.isArray(message.colors) && message.colors.length === 256 ? message.colors.map((color, index) => [0, 1, 2, 3].map((channel) => { const value = Number(color && color[channel]); return Number.isFinite(value) ? Math.max(0, Math.min(255, Math.round(value))) : (channel === 3 && index !== 0 ? 255 : 0); })) : null;
      const paletteIndex = Number(message.paletteIndex), colors = supplied || paletteRgba(archive, paletteIndex);
      if (!colors) throw new Error('No palette is selected.');
      const palette = archive.palettes[paletteIndex], suffix = palette ? `${palette.group}_${palette.number}` : 'preview';
      const order = await chooseActOrder(resource, 'ACT export table order'); if (!order) return;
      const target = await vscode.window.showSaveDialog({ title: `Export ACT Palette — ${orderLabel(order)}`, defaultUri: vscode.Uri.file(path.join(path.dirname(filename), `${path.basename(filename, path.extname(filename))}_palette_${suffix}.act`)), filters: { 'Adobe color table': ['act'] } });
      if (!target) return;
      fs.writeFileSync(target.fsPath, writeAct(colors, order));
      vscode.window.showInformationMessage(`Exported ACT palette using ${orderLabel(order)}: ${path.basename(target.fsPath)}`);
    } catch (error) { vscode.window.showErrorMessage(`Could not export ACT palette: ${error.message}`); } return; }
    if (message.type === 'exportAco' || message.type === 'exportSwatchPng') { try {
      const supplied = Array.isArray(message.colors) && message.colors.length === 256 ? message.colors : null, paletteIndex = Number(message.paletteIndex), colors = supplied || paletteRgba(archive, paletteIndex);
      if (!colors) throw new Error('No palette is selected.');
      const palette = archive.palettes[paletteIndex], suffix = palette ? `${palette.group}_${palette.number}` : 'preview', isAco = message.type === 'exportAco', extension = isAco ? 'aco' : 'png';
      const target = await vscode.window.showSaveDialog({ title: isAco ? 'Export Photoshop Swatches' : 'Export Visual Palette Swatch', defaultUri: vscode.Uri.file(path.join(path.dirname(filename), `${path.basename(filename, path.extname(filename))}_palette_${suffix}.${extension}`)), filters: isAco ? { 'Adobe Color Swatch': ['aco'] } : { 'PNG swatch': ['png'] } });
      if (!target) return;
      fs.writeFileSync(target.fsPath, isAco ? paletteAco(colors) : paletteSwatchPng(colors));
      vscode.window.showInformationMessage(`Exported ${isAco ? 'Photoshop ACO' : 'PNG swatch'}: ${path.basename(target.fsPath)}`);
    } catch (error) { vscode.window.showErrorMessage(`Could not export palette swatch: ${error.message}`); } return; }
    if (message.type === 'exportArtistPack') { try {
      const supplied = Array.isArray(message.colors) && message.colors.length === 256 ? message.colors : null, paletteIndex = Number(message.paletteIndex), colors = supplied || paletteRgba(archive, paletteIndex);
      if (!colors) throw new Error('No palette is selected.');
      const palette = archive.palettes[paletteIndex], suffix = palette ? `${palette.group}_${palette.number}` : 'preview', baseName = `${path.basename(filename, path.extname(filename))}_palette_${suffix}`;
      const selected = await vscode.window.showOpenDialog({ title: 'Choose Folder for Photoshop + Aseprite Palette Pack', defaultUri: vscode.Uri.file(path.dirname(filename)), canSelectFiles: false, canSelectFolders: true, canSelectMany: false });
      if (!selected?.[0]) return;
      const folder = selected[0].fsPath; fs.mkdirSync(folder, { recursive: true });
      const files = [
        [`${baseName}.act`, paletteAct(colors)],
        [`${baseName}_Photoshop.aco`, paletteAco(colors)],
        [`${baseName}_Aseprite.gpl`, paletteGpl(colors, baseName)],
        [`${baseName}_Swatch.png`, paletteSwatchPng(colors)],
        [`${baseName}_README.txt`, palettePackReadme(baseName)]
      ];
      const existing = files.filter(([name]) => fs.existsSync(path.join(folder, name))).map(([name]) => name);
      if (existing.length) { const answer = await vscode.window.showWarningMessage(`Replace ${existing.length} existing palette-pack file(s) in ${folder}?`, { modal: true }, 'Replace Pack'); if (answer !== 'Replace Pack') return; }
      for (const [name, data] of files) fs.writeFileSync(path.join(folder, name), data);
      vscode.window.showInformationMessage(`Exported Photoshop + Aseprite palette pack (${files.length} files) to ${folder}.`);
    } catch (error) { vscode.window.showErrorMessage(`Could not export artist palette pack: ${error.message}`); } return; }
    if (message.type === 'spriteTransformCancel') {
      if(owner.spriteTransformReview?.token===message.token)owner.spriteTransformReview=null;
      if(message.handoffId&&owner.browserTransformHandoff?.id===message.handoffId){
        owner.browserTransformHandoff=null;
        if(owner.spriteTransformReview?.handoffId===message.handoffId)owner.spriteTransformReview=null;
      }
      return;
    }
    if (message.type === 'spriteTransformReview') {
      try {
        const handoff=message.handoffId?owner.browserTransformHandoff:null;
        if(message.handoffId){
          if(handoff?.id!==message.handoffId||JSON.stringify(message.selection)!==JSON.stringify(handoff.selection))
            throw Error('The Browser transform selection expired. Reopen it from the exact sprite rows.');
          if(handoff.checkDraft){
            await handoff.checkDraft();
            if(owner.browserTransformHandoff!==handoff)throw Error('The transform review was closed.');
          }
          handoff.assertCurrent();
        }
        const selection=handoff?.selection||message.selection;
        if(!Array.isArray(selection)||selection.some(item=>!archive.sprites[item.index]||archive.sprites[item.index].group!==item.group||archive.sprites[item.index].number!==item.number))throw new Error('The selected physical sprite identities changed. Select and review again.');
        const plan=require('./sff_sprite_transforms').planSpriteTransforms(archive,selection.map(item=>item.index),message.operation,message.options||{});
        const token=crypto.randomUUID();owner.spriteTransformReview={...plan,token,requestId:message.requestId,handoffId:handoff?.id};
        const changes=plan.changes.map(change=>({...change,beforeUri:spriteDataUri(archive,archive.sprites[change.index]),afterUri:spriteDataUri(plan.archive,plan.archive.sprites[change.index])}));
        panel.webview.postMessage({type:'spriteTransformReview',requestId:message.requestId,token,changes,materialized:plan.materialized,relinked:plan.relinked,warning:plan.warning});
      }catch(error){panel.webview.postMessage({type:'spriteTransformError',requestId:message.requestId,message:error.message});}
      return;
    }
    if (message.type === 'spriteTransformApply') {
      try {
        const plan=owner.spriteTransformReview;
        if(!plan||plan.token!==message.token||plan.requestId!==message.requestId||plan.handoffId!==message.handoffId||hash(archive.buffer)!==plan.sourceHash)throw new Error('The reviewed SFF changed or the review expired. Review again before applying.');
        if(plan.handoffId){
          const handoff=owner.browserTransformHandoff;
          if(handoff?.id!==plan.handoffId)throw Error('The Browser transform selection expired. Reopen its review.');
          if(handoff.checkDraft){
            await handoff.checkDraft();
            if(owner.browserTransformHandoff!==handoff||owner.spriteTransformReview!==plan)throw Error('The transform review was closed.');
          }
          handoff.assertCurrent();
        }
        transactionalWrite(fs,filename,plan.buffer,sffMutationOptions(filename,'sff-reviewed-'+plan.operation,{expectedHash:plan.sourceHash}));
        const first=plan.changes[0],reference={physicalIndex:first.index,group:first.group,number:first.number};
        assetHistory.undo.push({kind:'archive',before:archive.buffer,after:plan.buffer,beforeSelection:reference,afterSelection:reference});while(assetHistory.undo.length>20)assetHistory.undo.shift();assetHistory.redo.length=0;
        owner.spriteTransformReview=null;
        if(plan.handoffId)owner.browserTransformHandoff=null;
        await populateSffPanel(panel,filename,viewerSession(owner,{assetHistory,retainedState:{...owner.retainedState,selected:reference,selectedIndex:reference.physicalIndex,marked:[]}}));
        await require('./sff_browser').refresh(filename,reference);
      }catch(error){panel.webview.postMessage({type:'spriteTransformError',requestId:message.requestId,message:error.message});}
      return;
    }
    if (message.type === 'findSimilarSprites') {
      try {
        const searchToken={},sourceBuffer=archive.buffer;owner.similaritySearch=searchToken;
        const result = await require('./sff_sprite_matching').findSimilarSprites(archive, message.sourceIndex, {threshold:message.threshold,samePalette:message.samePalette===true}, {cancelled:()=>owner.similaritySearch!==searchToken||archive.buffer!==sourceBuffer});
        panel.webview.postMessage({type:'similarSprites',requestId:message.requestId,...result});
      } catch (error) { panel.webview.postMessage({type:'similarSprites',requestId:message.requestId,error:error.message}); }
      return;
    }
    if (message.type === 'onionAlignment') {
      try {
        if (!Number.isInteger(message.referenceIndex) || !Array.isArray(message.indices) || message.indices.length > 64 || !message.indices.every(Number.isInteger)) throw new Error('Select up to 64 sprites for onion alignment.');
        const review = require('./sff_onion_alignment').proposeOnionAxes(archive, message.referenceIndex, message.indices, spritePng, {method:message.method});
        owner.onionAlignmentReview = require('./sff_onion_alignment').createReviewGuard(archive, review);
        panel.webview.postMessage({ type: 'onionAlignment', requestId: message.requestId, guard: owner.onionAlignmentReview.token, ...review });
      } catch (error) { panel.webview.postMessage({ type: 'error', message: error.message }); }
      return;
    }
    if (message.type === 'thumbnails' || message.type === 'animationImages') {
      const requestId = typeof message.requestId === 'string' && message.requestId.length <= 96 ? message.requestId : '', generation = Number.isSafeInteger(message.generation) && message.generation >= 0 ? message.generation : -1;
      if (!requestId || generation < 0) return;
      const requested = Array.isArray(message.items) ? message.items : [];
      const itemsByKey = new Map();
      for (const item of requested.slice(0, 64)) if (item && Number.isInteger(item.index)) { const paletteIndex = Number.isInteger(item.paletteIndex) ? item.paletteIndex : null, key = `${item.index}:${paletteIndex === null ? 'native' : paletteIndex}`; if (!itemsByKey.has(key)) itemsByKey.set(key, { index: item.index, paletteIndex }); }
      const items = [];
      for (const item of itemsByKey.values()) { const sprite = archive.sprites[item.index]; if (!sprite) { items.push({ ...item, error: 'stale-sprite' }); continue; } try { items.push({ ...item, dataUri: spriteDataUri(archive, sprite, item.paletteIndex) }); } catch (_) { items.push({ ...item, error: 'decode-failed' }); } }
      panel.webview.postMessage({ type: message.type, requestId, generation, items }); return;
    }
    if(message.type==='paletteRemapPreview'){
      const response={type:'paletteRemapPreviewResult',sequence:message.sequence,bindingGeneration};
      try{
        if(transferPinned||!ownsBinding()||message.bindingGeneration!==bindingGeneration||message.sourceFingerprint!==sourceFingerprint||!destinationSession.archiveStamp||workspaceDestinations.fileStamp(filename)!==destinationSession.archiveStamp)throw Error('The bound SFF changed. Reopen the Viewer.');
        if(!Number.isSafeInteger(message.sequence)||!Number.isInteger(message.index)||!Number.isInteger(message.group)||!Number.isInteger(message.number))throw Error('The requested physical sprite identity is invalid.');
        if(owner.ownerDefs.length&&!activeOwner)throw Error('Choose the exact Character DEF first.');
        if(activeOwner)assertOwnerFresh(true);
        const sprite=resolveArchiveSprite(archive,message);
        const palette=require('./sff_palette_remap_preview').resolvePaletteRemap(archive,sprite,message.source,message.destination);
        response.dataUri=spriteDataUri(archive,sprite,palette.override);
        response.paletteEvidence=require('./sff_preview_layers').paletteEvidence(archive,sprite,palette.index);
      }catch(error){response.error=String(error.message||error)}
      panel.webview.postMessage(response);return;
    }
    if (!['sprite', 'spritePaletteColors'].includes(message.type)) return;
    const sprite = resolveArchiveSprite(archive, message);
    if (!sprite) return;
    try {
      const supplied = message.type === 'spritePaletteColors' && Array.isArray(message.colors) && message.colors.length === 256 ? message.colors.map((color, index) => [0, 1, 2, 3].map((channel) => { const value = Number(color && color[channel]); return Number.isFinite(value) ? Math.max(0, Math.min(255, Math.round(value))) : (channel === 3 && index !== 0 ? 255 : 0); })) : null;
      const paletteOverride = supplied || (Number.isInteger(message.paletteIndex) ? message.paletteIndex : null);
      const onionFor = Number.isInteger(message.onionFor) ? message.onionFor : null;
      const layerSlot = Number.isInteger(message.layerSlot) ? message.layerSlot : null;
      const response = { type: 'image', index: layerSlot !== null || onionFor !== null ? null : sprite.index, physicalIndex: sprite.index, group: sprite.group, number: sprite.number, imageRequestId: Number.isSafeInteger(message.imageRequestId) ? message.imageRequestId : null, imageBindingGeneration: message.imageBindingGeneration, baseRequestId: Number.isInteger(message.baseRequestId) ? message.baseRequestId : null, onionFor, layerSlot, layerFor: Number.isInteger(message.layerFor) ? message.layerFor : null, dataUri: spriteDataUri(archive, sprite, paletteOverride), paletteEvidence: require('./sff_preview_layers').paletteEvidence(archive,sprite,paletteOverride) };
      panel.webview.postMessage(response);
    }
    catch (error) { panel.webview.postMessage({ type: 'error', index: sprite.index, message: error.message }); }
  };
  owner.silhouetteBake=async request=>{if(!isCurrent())throw Error('The SFF viewer changed. Reopen the imported archive.');if(sffRetainedState(owner).dirty)throw Error('Save pending sprite edits before reviewing imported layer silhouettes.');require('./sff_silhouette_bake_ui').validateHandoff(archive,request);owner.busy++;try{return await receive({...request,handoff:true,type:'sffAction',action:'bakeLayerSilhouette',bindingGeneration});}finally{owner.busy=Math.max(0,owner.busy-1);}};
  const selectablePalette = require('./selectable_palette'), paletteControls = require('./palette_assignment_controls');
  // Palette assignment acts only for this binding's chosen DEF and the archive bytes it was opened from.
  const paletteContext = () => {
    if (transferPinned) return { unavailable: 'Pinned SFF Transfer panels cannot assign palettes.' };
    if (!ownsBinding()) return { unavailable: 'This SFF Viewer changed. Reopen the Palettes tab.' };
    if (!activeOwner || unresolvedOwner) return { unavailable: 'Choose the exact Character DEF to assign palettes.' };
    if (isClosingOwner(activeOwner.defPath)) return { unavailable: 'The Character DEF is closing.' };
    return { filename, owner: activeOwner, expectedArchiveHash: sourceFingerprint, archiveDirty: sffArchivePendingEdits(filename) };
  };
  const paletteAssignment = paletteControls.createPaletteAssignmentHost({ vscode, getContext: paletteContext,
    getBinding: () => ownsBinding() ? bindingGeneration : null,
    post: message => isCurrent() ? panel.webview.postMessage(message) : false,
    checkDrafts: () => require('./asset_workspace').capture(panel, undefined, 'sff-binding-check') });
  owner.messageHandler=panel.webview.onDidReceiveMessage(async message=>{
    if(require('./entity_header').isEntityHeaderIntent(message))return;
    if (!isCurrent()) return;
    if (message?.type === paletteControls.MESSAGE) {
      if (!transferPinned) await paletteAssignment.handle(message);
      return;
    }
    if (message?.type === selectablePalette.MESSAGE) {
      if (!transferPinned && ownsBinding() && message.binding === bindingGeneration) {
        const current = activeOwner && !unresolvedOwner && !isClosingOwner(activeOwner.defPath) ? activeOwner : null;
        const result = selectablePalette.inspect(message, { filename, owner:current,
          documents:vscode.workspace.textDocuments, expectedArchiveHash:sourceFingerprint });
        if (result) return panel.webview.postMessage(result);
      }
      return;
    }
    if (message?.type === 'assetWorkspaceCaptured') return require('./asset_workspace').handle(message, panel);
    // The Sprites menu records recent actions before dispatching their guarded
    // requests. Serialized toolbar preference writes never edit this archive.
    if (!transferPinned && message?.type === 'viewerToolbarActivitySave' && message.surface === 'sff') return receive(message);
    if (message?.type === workspaceDestinations.SOURCE_READY) {
      if (Object.keys(message).sort().join('|') === 'binding|type' && message.binding === destinationBinding) return owner.refreshSourceBand();
      return;
    }
    // Pointer reports for a cross-Viewer sprite drag. Not an edit, so the Viewer is not marked busy for them.
    if (message?.type === 'sffBrowserDock') {
      if (!transferPinned) await require('./sff_browser_dock').receive(panel, message);
      return;
    }
    if (message?.type === 'sffGesture') {
      if (!transferPinned) await require('./sff_gesture_service').handle(panel, message.event);
      return;
    }
    // Quick Transfer stays open through its pickers, confirmation and messages, and refuses a destination whose
    // Viewer is busy. Dispatching it is not work of this Viewer, so it is not counted: from the button
    // (`command`) or from the Sprites menu (`viewerToolbarAction`).
    if (message?.type === 'command' && message.command === 'sff.quickTransfer' ||
        message?.type === 'viewerToolbarAction' && ['sff.transfer.quick', 'command.ikemen.quickTransfer'].includes(message.actionId)) return receive(message);
    // Existing table cleanup takes its own review lock and checks every viewer for busy/draft
    // state before review and commit. Counting that review as a competing edit blocks itself.
    if(message?.type==='sffCatalogRequest' && message.request?.type==='deleteUnusedPalettes')
      return receive(message);
    // The selection refresh can overlap startup messages. Drain those before
    // counting this read. Never defer a mutation or wait for a draft to clear.
    if(message?.type==='sffCatalogRequest' && message.request===null && !transferPinned){
      for(let i=0; i<12 && owner.busy>0 && !owner.draftPending && ownsBinding(); i++)
        await new Promise(resolve=>setTimeout(resolve,25));
      if(!ownsBinding())return;
    }
    // Back, Forward and Recent are not work of this Viewer. Counting the click or menu choice would make the Viewer refuse to
    // change to the Character DEF of the chosen screen. Other work still counts and still stops that change.
    if (!transferPinned && (message?.type === 'viewerHistory' ||
        message?.type === 'viewerToolbarAction' && ['shared.back', 'shared.forward'].includes(message.actionId))) return receive(message);
    const run = async () => {
      owner.busy++;
      try { return await receive(message); }
      finally { owner.busy = Math.max(0, owner.busy - 1); }
    };
    const outcome = !transferPinned && panel.active === true && isCurrent() && opensSpriteBrowser(message)
      ? await require('./viewer_navigation').openSpriteBrowser(viewerHistoryPoint(panel, filename, owner), run)
      : await run();
    if (outcome?.reviewImportedSilhouette) {
      try { await openSilhouetteBakeReview(vscode.Uri.file(filename),outcome.reviewImportedSilhouette); }
      catch (error) { await vscode.window.showWarningMessage('The SFF was saved. Silhouette review could not open. '+error.message); }
    }
  });
  const statusRegistrySubscription = !transferPinned && activeOwner ? require('./project_registry_events').onDidChangeProjectRegistry(()=>{void refreshStatusContext()}) : null;
  owner.cleanup=()=>{if(!panelLive)return;statusRegistrySubscription?.dispose();panelLive=false;pendingViewOrganization=null;pendingDeleteOrganization=null;embeddedAddSpritesSession?.dispose?.();embeddedAddSpritesSession=null;owner.messageHandler?.dispose?.();owner.messageHandler=null;detachPaletteSession();detachWriterPreference.dispose();sffPaletteSyncByFile.delete(panel);};
  renderPanel();
  if(!transferPinned)require('./sff_browser').refreshThumbnailStrip?.(filename);
  publishHistory();
  panel.webview.postMessage({ type: 'paletteWorkspaceSession', session: paletteSessions.snapshot(filename) });
  return owner;
}

function prepareSffBinding(descriptor, retainedState, services = {}) {
  const kind=String(descriptor?.kind||descriptor?.type||'').toLowerCase();
  if(kind!=='character')return{available:false,reason:'SFF sprite editing only applies to character entities.',targets:null};
  const resolveTargets=services.resolveTargets||require('./entity_target_resolver').resolveEntityTargets,targets=resolveTargets(descriptor,services);
  if(!targets.sff?.available)return{available:false,reason:targets.sff?.reason||'No SFF is assigned by this exact character DEF.',targets};
  const filename=path.resolve(targets.sff.filename),archive=(services.readSff||readSff)(filename),sourceFingerprint=hash(archive.buffer),selection=retainedStateForArchive(archive,retainedState),ownerDef=path.resolve(targets.ownerFile);
  return{available:true,targets,filename,archive,sourceFingerprint,retainedState:selection,ownerDef,ownerDefs:[ownerDef]};
}

function suspendSffPanel(owner, descriptor, reason, services = {}) {
  if(owner.transferPinned)throw new Error('A pinned SFF Transfer endpoint cannot be retargeted by the global entity switch.');
  require('./asset_workspace').suspend(owner.panel);
  publishSffHistoryOwnerUnavailable(owner,owner.filename,'The exact SFF Viewer is unavailable. Reopen it to use saved edit history.',services);
  owner.cleanup?.();sffPanelsByFile.release(panelKey(owner.filename),owner.panel);
  require('./sff_browser').refreshThumbnailStrip?.(owner.filename);
  owner.generation++;owner.unavailable=true;owner.entityIdentity=String(descriptor?.identity||descriptor?.id||'');owner.busy=0;
  const registry=services.contextRegistry||require('./authoring_context_registry'),entityKind=String(descriptor?.kind||descriptor?.type||'workspace'),ownerFile=typeof descriptor?.ownerFile==='string'?descriptor.ownerFile:'',root=ownerFile?path.dirname(ownerFile):'';
  require('./character_view_policy').setVerifiedOwnerNavigation(owner.panel,null);
  registry.registerAuthoringPanel(owner.panel,{type:entityKind,key:ownerFile||owner.entityIdentity||entityKind,label:String(descriptor?.label||entityKind),root,ownerDef:entityKind==='character'?ownerFile:'',files:ownerFile?[ownerFile]:[]});
  owner.panel.title=`SFF · ${String(descriptor?.label||'Unavailable')}`;owner.panel.webview.html=(services.unavailableHtml||require('./entity_unavailable_view').entityUnavailableHtml)({surface:'sff.viewer',label:String(descriptor?.label||'Selected entity'),reason});return owner;
}

function createSffRetargetAdapter(panel, services = {}) {
  const owner=services.owner||sffPanelOwners.get(panel);if(!owner)throw new Error('SFF retargeting requires a populated SFF viewer panel.');
  const prepareBinding=services.prepareBinding||prepareSffBinding,repopulate=services.populate||populateSffPanel,suspendPanel=services.suspendPanel||suspendSffPanel;
  const captureBinding=services.captureBinding||((lock)=>require('./asset_workspace').capture(panel,undefined,lock?'sff-binding-commit':'sff-binding-check'));
  const pendingReason='Finish or discard pending SFF edits before switching entities.';
  const verifyTarget=target=>{
    if(!target?.available)return true;
    let current;try{current=(services.readSff||readSff)(target.filename);}catch(error){return{ok:false,reason:`The destination SFF is no longer readable: ${error.message}`};}
    if(hash(current.buffer)!==target.sourceFingerprint)return{ok:false,reason:'The destination SFF changed while switching.'};
    const stillCurrent=(services.targetsStillCurrent||require('./entity_target_resolver').targetsStillCurrent)(target.targets,services);
    return stillCurrent||{ok:false,reason:'The destination character assignments changed while switching.'};
  };
  const pinned=()=>owner.transferPinned===true,adapterId=pinned()?`sff.viewer.transfer.${owner.transferRole||'endpoint'}.${owner.instanceId}`:'sff.viewer';
  return{
    id:adapterId,surfaceId:'sff.viewer',transferPinned:pinned,
    async supports(){return !owner.disposed;},
    async prepare(transaction){
      if(owner.disposed)return{ok:false,reason:'The SFF viewer closed during switching.'};
      if(pinned())return{ok:false,reason:'This SFF viewer is a pinned Transfer endpoint.'};
      if(owner.busy)return{ok:false,reason:'Wait for the current SFF viewer operation to finish.'};
      const generation=owner.generation;
      if(!owner.unavailable&&(sffRetainedState(owner).dirty||!await captureBinding(false)))return{ok:false,reason:pendingReason};
      if(owner.disposed||owner.busy||owner.generation!==generation)return{ok:false,reason:'The SFF viewer changed while preparing to switch.'};
      const retainedState=sffRetainedState(owner);if(retainedState.dirty)return{ok:false,reason:pendingReason};
      const capture={unavailable:owner.unavailable===true,descriptor:transaction.from,filename:owner.filename,sourceFingerprint:owner.sourceFingerprint,retainedState,ownerDefs:[...(owner.ownerDefs||[])]};
      const destinationState=transaction.toState?.adapterRetainedState?.['sff.viewer'];let target;
      try{target=prepareBinding(transaction.to,destinationState,services);}catch(error){return{ok:false,reason:`The destination SFF binding could not be prepared: ${error.message}`};}
      if(target.available){const occupied=typeof services.occupiedPanel==='function'?services.occupiedPanel(target.filename):sffPanelsByFile.get(panelKey(target.filename));if(occupied&&occupied!==panel)return{ok:false,reason:'The destination SFF already has another ordinary viewer open.'};}
      return{ok:true,capture,target,retainedState,ownerGeneration:owner.generation};
    },
    async validate(_transaction,prepared){
      if(owner.disposed||owner.busy||owner.generation!==prepared.ownerGeneration)return{ok:false,reason:'The SFF viewer changed while switching.'};
      return verifyTarget(prepared.target);
    },
    async commit(transaction,prepared){
      const current=()=>!owner.disposed&&!owner.busy&&owner.generation===prepared.ownerGeneration;
      const validateBindingChange=async()=>{
        if(!current())throw new Error('The SFF viewer changed before switching.');
        if(!owner.unavailable&&(sffRetainedState(owner).dirty||!await captureBinding(true)||sffRetainedState(owner).dirty))throw new Error(pendingReason);
        if(!current())throw new Error('The SFF viewer changed before switching.');
        const targetState=verifyTarget(prepared.target);
        if(targetState!==true&&targetState?.ok!==true)throw new Error(targetState?.reason||'The destination SFF assignment changed before switching.');
        prepared.commitStarted=true;
      };
      try {
        if(!prepared.target?.available){await validateBindingChange();suspendPanel(owner,transaction.to,prepared.target?.reason||'This entity has no applicable SFF resource.',services);prepared.committed=true;return;}
        const rebound=await repopulate(panel,prepared.target.filename,{ownerDefs:prepared.target.ownerDefs,archive:prepared.target.archive,sourceFingerprint:prepared.target.sourceFingerprint,retainedState:prepared.target.retainedState,entityIdentity:String(transaction.to?.identity||''),validateBindingChange});
        if(!rebound||path.resolve(rebound.filename)!==path.resolve(prepared.target.filename)||rebound.unavailable)throw new Error('The SFF viewer could not adopt the destination SFF.');prepared.committed=true;
      } finally {
        if(!owner.disposed&&!owner.unavailable&&owner.generation===prepared.ownerGeneration) await panel.webview?.postMessage?.({type:'sffBindingUnlock'});
      }
    },
    async rollback(transaction,prepared){
      if(!prepared||(!prepared.committed&&!prepared.commitStarted)||prepared.rolledBack)return;
      if(prepared.capture?.unavailable)suspendPanel(owner,transaction.from,'This entity has no applicable SFF resource.',services);
      else if(prepared.capture?.filename){const restored=prepareBinding(transaction.from,prepared.capture.retainedState,services);if(!restored.available)throw new Error('The prior exact SFF binding is no longer available for rollback.');const rebound=await repopulate(panel,restored.filename,{ownerDefs:restored.ownerDefs,archive:restored.archive,sourceFingerprint:restored.sourceFingerprint,retainedState:restored.retainedState,entityIdentity:String(transaction.from?.identity||'')});if(!rebound||path.resolve(rebound.filename)!==path.resolve(restored.filename))throw new Error('The SFF viewer could not restore its prior exact SFF.');}
      prepared.rolledBack=true;prepared.committed=false;
    }
  };
}

function sffThumbnailStripState(browser, proposed) {
  const owner=resolveSffHistoryOwner(browser?.filename);
  if (!require('./sff_sprite_strip').sameBinding(owner,browser))
    return {available:false,reason:'Use Focus SFF Viewer to connect the matching archive and exact Character DEF.'};
  const archiveStamp=browser.spriteBinding?.archiveStamp;
  if(!archiveStamp||workspaceDestinations.fileStamp(browser.filename)!==archiveStamp)
    return {available:false,reason:'The SFF changed. Refresh Sprite Browser before changing the Viewer strip.'};
  if(browser.thumbnailStripOwner){
    const proof=browser.thumbnailStripOwner;
    const fresh=activeDefChoice.readOwner(browser.filename,'sff',proof.defPath,{openDocuments:vscode.workspace.textDocuments||[]});
    if(!fresh||fresh.dirty||fresh.defHash!==proof.defHash||fresh.defHash!==owner.activeOwner.defHash||
        workspaceDestinations.fileStamp(proof.defPath)!==proof.stamp)
      return {available:false,reason:'The bound Character DEF changed. Save or revert it and reopen the matching Viewer and Browser.'};
  }
  if (typeof proposed==='boolean') setSffThumbnailStripState(owner,proposed);
  return {available:true,shown:owner.retainedState.thumbnailStripVisible!==false};
}
function publishSffThumbnailStripToViewer(owner) {
  if (!owner||owner.transferPinned||owner.disposed||owner.unavailable) return;
  return owner.panel.webview.postMessage({type:'sffThumbnailStripVisibility',shown:owner.retainedState.thumbnailStripVisible!==false,
    bindingGeneration:owner.generation,sourceFingerprint:owner.sourceFingerprint});
}
function setSffThumbnailStripState(owner,shown) {
  if(typeof shown!=='boolean') return;
  owner.retainedState=Object.freeze({...owner.retainedState,thumbnailStripVisible:shown});
  closedSffViewStates.remember(owner,owner.retainedState);
  void publishSffThumbnailStripToViewer(owner);
  require('./sff_browser').refreshThumbnailStrip?.(owner.filename);
}

function selectSffSprite(filename, selected, marked, anchor) {
  const panel = sffPanelsByFile.get(panelKey(filename));
  if (!panel || !selected) return false;
  const legacy = typeof selected === 'string' ? String(selected).split(',').map(Number) : [];
  const group = typeof selected === 'object' ? Number(selected.group) : legacy[0], number = typeof selected === 'object' ? Number(selected.number) : legacy[1];
  if (!Number.isFinite(group) || !Number.isFinite(number)) return false;
  // A passive browser selection must leave its tab shown, including when both views share a group.
  panel.webview.postMessage({ type: 'navigateReference', origin: 'sffBrowser', reference: { physicalIndex: Number.isInteger(selected.physicalIndex) ? selected.physicalIndex : undefined, group, number }, marked, anchor });
  return true;
}
// A task chosen before the viewer was open waits here until its page reports ready.
const queuedSffViewerControls = new Map();
const QUEUED_CONTROL_MS = 60000;
function queueSffViewerControl(filename, control) {
  const key = panelKey(filename);
  if (!control) return queuedSffViewerControls.delete(key);
  queuedSffViewerControls.set(key, { control, expires: Date.now() + QUEUED_CONTROL_MS });
  return true;
}
function deliverQueuedSffViewerControl(filename, panel) {
  const key = panelKey(filename), queued = queuedSffViewerControls.get(key);
  if (!queued) return false;
  queuedSffViewerControls.delete(key);
  if (Date.now() > queued.expires) return false;
  panel.webview.postMessage({ type: 'browserControl', control: queued.control });
  return true;
}
const paletteReviewMarks = new Map();
function setPaletteReviewMarks(filename, marks) { paletteReviewMarks.set(panelKey(filename), { marks: [...marks], expires: Date.now() + QUEUED_CONTROL_MS }); }
// One review consumes the marks; a later button press in the Viewer starts clean.
function takePaletteReviewMarks(filename) {
  const key = panelKey(filename), stored = paletteReviewMarks.get(key);
  paletteReviewMarks.delete(key);
  return stored && Date.now() <= stored.expires ? stored.marks : [];
}
function revealSffViewer(filename) { const panel = sffPanelsByFile.get(panelKey(filename)); panel?.reveal?.(); return Boolean(panel); }
function controlSffViewer(filename, control) {
  const panel = sffPanelsByFile.get(panelKey(filename));
  if (!panel) return false;
  if (control && control.type === 'multiControl') { panel.webview.postMessage({ type: 'browserMultiControl', control }); return true; }
  panel.webview.postMessage({ type: 'browserControl', control });
  return true;
}
function syncSffPaletteViewer(filename) { let found=false; for(const [panel,sync] of sffPaletteSyncByFile){const owner=sffPanelOwners.get(panel);if(owner&&!owner.disposed&&panelKey(owner.filename)===panelKey(filename)){sync();found=true;}}return found; }

function headerSffPlacement(filename, session) {
  const key=panelKey(filename);
  const targets=[...sffPanels].flatMap(panel=>{
    const owner=sffPanelOwners.get(panel);
    if(!owner || owner.disposed || panelKey(owner.filename)!==key)return [];
    return [{
      column:panel.viewColumn,
      ownerMatches:Boolean(!owner.unavailable && !owner.unresolvedOwner && owner.activeOwner &&
        session.ownerDef && panelKey(owner.activeOwner.defPath)===panelKey(session.ownerDef) &&
        owner.sourceFingerprint===session.sourceFingerprint && sffPanelsByFile.hasValue(key,panel)),
      dirty:Boolean(owner.draftPending || sffRetainedState(owner).dirty),
      busy:Boolean(owner.busy),transfer:Boolean(owner.transferPinned)
    }];
  });
  return require('./viewer_header_placement').decide({...session.headerPlacement,besideColumn:vscode.ViewColumn.Beside,targets});
}

// Back, Forward or Recent may show this viewer for another Character DEF. As with the Character DEF picker,
// unfinished edits stop it. Throws the reason; openSffViewer shows it and keeps the viewer as it is.
async function historyOwnerChange(panel, ownerDef) {
  const owner = sffPanelOwners.get(panel), generation = owner?.generation, visible = panel.visible !== false;
  let locked = false;
  const check = async () => {
    // The page's brief messages can overlap this step. Real work lasts longer and stops it.
    for (let i = 0; i < 12 && owner?.busy && !owner.disposed && !owner.draftPending; i++) await new Promise(resolve => setTimeout(resolve, 25));
    if (!owner || sffPanelOwners.get(panel) !== owner || owner.generation !== generation || owner.disposed || owner.transferPinned)
      throw Error('The SFF Viewer changed. Choose the screen again.');
    if (owner.draftPending || sffRetainedState(owner).dirty) throw Error('Save or discard pending SFF edits before changing the Character DEF.');
    if (owner.busy) throw Error('The SFF Viewer is busy. Choose the screen again when it finishes.');
  };
  // The DEF as saved and, if it has unsaved changes in an editor, as open there. Both must assign this SFF.
  const readOwnerProof = () => {
    const documents = vscode.workspace.textDocuments, id = activeDefChoice.identity(ownerDef), name = path.basename(ownerDef);
    const saved = activeDefChoice.readOwner(owner.filename, 'sff', ownerDef, { openDocuments: documents });
    if (!saved) throw Error(`${name} changed, or no longer uses this SFF. Choose the screen again.`);
    const open = documents.filter(document => !document.isClosed && document.isDirty && activeDefChoice.identity(document.fileName) === id)
      .map(document => activeDefChoice.readOwner(owner.filename, 'sff', ownerDef, { openDocuments: documents, readFileSync: () => document.getText() }));
    if (open.includes(null)) throw Error(`${name} has unsaved changes that no longer use this SFF. Save or revert it, then choose the screen again.`);
    return JSON.stringify([saved.defHash, open.map(row => row.defHash)]);
  };
  await check();
  const proof = readOwnerProof();
  return {
    validateBindingChange: async (candidate, nextArchive) => {
      if (activeDefChoice.identity(candidate?.defPath) !== activeDefChoice.identity(ownerDef)) throw Error('The Character DEF changed. Choose the screen again.');
      await check();
      // A hidden page may not answer. Its last reported edits were checked above.
      if (visible) {
        locked = true;
        if (!await require('./asset_workspace').capture(panel, undefined, 'sff-binding-commit')) throw Error('Save or discard pending SFF edits before changing the Character DEF.');
      }
      await check();
      // Nothing may wait after this point: the Viewer changes next.
      if (readOwnerProof() !== proof || candidate.defHash !== JSON.parse(proof)[0])
        throw Error(`${path.basename(ownerDef)} changed. Choose the screen again.`);
      const expected = hash(nextArchive.buffer);
      let current;
      try { current = hash(require('./air_action_sequence_export').readBoundedStableFile(fs, owner.filename, nextArchive.buffer.length, 'SFF')); } catch { /* reported below */ }
      if (current !== expected || owner.sourceFingerprint !== expected)
        throw Error(`${path.basename(owner.filename)} changed on disk. Reload the SFF Viewer, then choose the screen again.`);
    },
    release: async () => { if (locked && owner.generation === generation) await panel.webview.postMessage({ type: 'sffBindingUnlock' }); }
  };
}

async function openSffViewer(uri, requestedColumn, reference, session = {}) {
  if (session.sourceGuard && session.sourceGuard() !== true) return session.cancelSourceNavigation?.();
  const ownerDefs=[...new Set([...(session.ownerDefs||[]),session.ownerDef].filter(value=>typeof value==='string'&&path.isAbsolute(value)).map(value=>path.resolve(value)))];
  if(ownerDefs.some(isClosingOwner))return session.cancelSourceNavigation?.();
  const guardedSource = session.sourceFingerprint && typeof session.sourceGuard === 'function';
  const standaloneSource = guardedSource && !ownerDefs.length && session.skipOwnerSelection === true && session.assetOpenMode === 'new';
  let filename = uri && uri.fsPath;
  if (!filename) {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab && vscode.window.tabGroups.activeTabGroup.activeTab.input;
    const activeUri = input && input.uri;
    if (activeUri && /\.sff$/i.test(activeUri.fsPath)) filename = activeUri.fsPath;
  }
  if (!filename) {
    filename = await chooseFileOrFolder({ title: 'Open SFF Sprite Archive', filters: { 'SFF sprite archives': ['sff'] }, extensions: ['sff'], emptyMessage: 'No SFF sprite archives were found in that folder.' });
  }
  if (!filename) return;
  const keepFocus = require('./viewer_open_focus').preserveFocus(vscode,filename,session);
  const restoreFocus = require('./viewer_open_focus').capture(vscode,keepFocus);
  if(keepFocus&&!session.assetOpenMode)session={...session,assetOpenMode:'new'};
  const suspendedTextHeader=!session.keepTextHeader&&await vscode.commands.executeCommand('ikemen.textToolbar.suspendForVisualViewer');
  if(suspendedTextHeader)requestedColumn=vscode.window.tabGroups?.activeTabGroup?.viewColumn||vscode.ViewColumn.One;
  if(!await require('./asset_workspace').beforeOpen(filename,session.transferPinned===true?{transferSessionId:boundedSffText(session.transferSessionId||'',128)}:session))return;
  if (session.sourceGuard && session.sourceGuard() !== true) return session.cancelSourceNavigation?.();
  try {
    if(session.headerPlacement){
      if(!guardedSource || session.transferPinned || !session.ownerDef)throw Error('Choose the exact Character DEF before navigating.');
      const placement=headerSffPlacement(filename,session);
      requestedColumn=placement.column;
      session={...session,reuseOpenAsset:placement.reuse};
    }
    const target = requestedColumn || preferredViewerColumn(reusableViewColumn(sffPanels, vscode.ViewColumn.Beside));
    const key = panelKey(filename);
    const standaloneMatch = panel => {
      const owner = sffPanelOwners.get(panel);
      return owner && !owner.disposed && !owner.unavailable && !owner.transferPinned &&
        !owner.activeOwner && !owner.unresolvedOwner && !owner.ownerDefs?.length && sffPanelsByFile.hasValue(key, panel);
    };
    const existing = session.transferPinned === true ? null : standaloneSource
      ? [...sffPanels].find(standaloneMatch)
      : session.assetOpenMode === 'new' && !session.reuseOpenAsset ? null : sffPanelsByFile.get(key);
    if(session.headerPlacement && Boolean(existing)!==session.reuseOpenAsset)
      throw Error('The SFF Viewer changed. Reopen the destination from its header.');
    if (session.sourceFingerprint && existing) {
      const owner = sffPanelOwners.get(existing), generation = owner?.generation;
      const canNavigate = () => owner && sffPanelOwners.get(existing) === owner &&
        (standaloneSource ? standaloneMatch(existing) : sffPanelsByFile.get(key) === existing) && owner.generation === generation &&
        !owner.disposed && !owner.unavailable && !owner.busy && !sffRetainedState(owner).dirty &&
        owner.sourceFingerprint === session.sourceFingerprint;
      if (!canNavigate() || !await require('./asset_workspace').capture(existing) || !canNavigate() ||
          session.sourceGuard?.() !== true) return session.cancelSourceNavigation?.();
    }
    if (session.headerPlacement && existing && headerSffPlacement(filename,session).column!==requestedColumn)
      throw Error('The SFF editor group changed. Select the viewer again.');
    const verifiedNavigation = guardedSource ? session.verifiedOwnerNavigation : null;
    if (existing) {
      const navigation = {};
      existing.sffNavigation = navigation;
      existing.pendingReference = null;
      existing.pendingReferenceGuard = null;
      existing.pendingWorkshopSelection = false;
      const currentNavigation = () => existing.sffNavigation === navigation;
      const sourceGuard = guardedSource ? () => currentNavigation() && session.sourceGuard() === true : undefined;
      require('./character_view_policy').setVerifiedOwnerNavigation(existing, verifiedNavigation);
      for (const ownerDef of ownerDefs) addCharacterPanelOwner(existing, ownerDef);
      const existingOwner = sffPanelOwners.get(existing);
      const requestedOwner = session.ownerDef || (ownerDefs.length === 1 ? ownerDefs[0] : '');
      const changeOwner = requestedOwner && activeDefChoice.identity(requestedOwner) !== activeDefChoice.identity(existingOwner?.activeOwner?.defPath);
      const historyChange = changeOwner && session.historyNavigation === true ? await historyOwnerChange(existing, requestedOwner) : null;
      if (changeOwner && (!existingOwner || existingOwner.busy || existingOwner.transferPinned || sffRetainedState(existingOwner).dirty)) return session.cancelSourceNavigation?.();
      if (session.refresh === true || changeOwner) {
        const owner = existingOwner;
        if (verifiedNavigation && reference) {
          existing.pendingReference = reference;
          existing.pendingReferenceGuard = sourceGuard;
        }
        let accepted = false;
        try {
          const refreshed = await populateSffPanel(existing, filename, {
            ownerDefs: [...new Set([...(owner?.ownerDefs || []), ...ownerDefs])],
            standalone: owner?.standalone !== false, transferPinned: owner?.transferPinned === true,
            transferRole: owner?.transferRole, transferSessionId: owner?.transferSessionId,
            transferCallbacks: owner?.transferCallbacks, entityIdentity: owner?.entityIdentity,
            retainedState: owner?.retainedState, ownerDef: requestedOwner || undefined,
            ...(historyChange ? { validateBindingChange: historyChange.validateBindingChange } : {}),
            ...(guardedSource ? { sourceGuard, sourceFingerprint: session.sourceFingerprint,
              archive: session.archive, cancelSourceNavigation: session.cancelSourceNavigation } : {})
          });
          accepted = refreshed !== false && (!guardedSource || sourceGuard());
        } finally {
          if (!accepted) await historyChange?.release();
          if (verifiedNavigation && !accepted && currentNavigation()) {
            existing.pendingReference = null;
            existing.pendingReferenceGuard = null;
            require('./character_view_policy').setVerifiedOwnerNavigation(existing, null);
          }
        }
        if (!accepted || !currentNavigation()) return session.cancelSourceNavigation?.();
      }
      existing.reveal(Number.isInteger(requestedColumn) && requestedColumn > 0 ? requestedColumn : (existing.viewColumn || target), keepFocus);
      trackViewerPanel(existing);
      activeSffPanel = existing;
      if (reference) {
        if (!verifiedNavigation || (session.refresh !== true && !changeOwner)) existing.webview.postMessage({ type: 'navigateReference', reference });
        if (reference.destination === 'palette') existing.title = `${characterLabel(filename)} · Palette Workspace`;
        if (reference.paletteReturnContext) paletteWorkspaceService().setReturnContext(filename, reference.paletteReturnContext, { surface: 'air-viewer' });
      }
      await restoreFocus(existing);
      return existing;
    }
    const panel = trackViewerPanel(vscode.window.createWebviewPanel('ikemenSffViewer', `${characterLabel(filename)} · SFF: ${path.basename(filename)}`, require('./viewer_open_focus').placement(target,keepFocus), { enableScripts: true, retainContextWhenHidden: true }));
    require('./asset_workspace').setOpenDisposition(panel,session);
    panel.pendingReference=reference; panel.pendingReferenceGuard=session.sourceGuard;
    panel.pendingWorkshopSelection=Boolean(session.deferredWorkshopSelection && guardedSource && reference);
    if(await populateSffPanel(panel, filename, {sourceFingerprint:session.sourceFingerprint,sourceGuard:session.sourceGuard,cancelSourceNavigation:session.cancelSourceNavigation,archive:session.archive,verifiedOwnerNavigation:verifiedNavigation,assetOpenMode:session.assetOpenMode,ownerDef:session.ownerDef,activeOwnerDef:session.activeOwnerDef,ownerDefs,standalone:!ownerDefs.length,skipOwnerSelection:standaloneSource,transferPinned:session.transferPinned===true,transferRole:session.transferRole,transferSessionId:session.transferSessionId,transferCallbacks:session.transferCallbacks,entityIdentity:session.entityIdentity})===false)return; if(reference?.destination==='palette')panel.title=`${characterLabel(filename)} · Palette Workspace`;if(reference?.paletteReturnContext)paletteWorkspaceService().setReturnContext(filename,reference.paletteReturnContext,{surface:'air-viewer'});
    if(!keepFocus)panel.reveal(panel.viewColumn || target,false); await restoreFocus(panel); return panel;
  } catch (error) { vscode.window.showErrorMessage(`Could not open SFF: ${error.message}`); }
}

async function prepareBrowserArchiveAction(filename, binding, assertBrowser, openViewer=false) {
  const ownerIdentity=activeDefChoice.identity;
  const definitions=binding.ownerDefs.map(definition=>ownerIdentity(definition)).sort();
  const exact=ownerIdentity(binding.ownerDef);
  let owner=resolveSffHistoryOwner(filename);
  const checkOwner=()=>{
    if(resolveSffHistoryOwner(filename)!==owner)throw Error('The SFF Viewer changed. Reopen the archive action from Sprite Browser.');
    if(!owner)return;
    const actual=owner.ownerDefs.map(definition=>ownerIdentity(definition)).sort();
    const active=ownerIdentity(owner.activeOwner?.defPath);
    if(owner.sourceFingerprint!==binding.sourceFingerprint||owner.unresolvedOwner||
        (active?active!==exact:JSON.stringify(actual)!==JSON.stringify(definitions)))
      throw Error('The open SFF Viewer has a different Character DEF or archive. Use the matching Viewer and refresh Sprite Browser.');
    if(sffRetainedState(owner).dirty)throw Error('Finish or revert pending SFF Viewer edits before opening this archive action.');
  };
  const assertCurrent=()=>{assertBrowser();checkOwner();};
  const checkDraft=async()=>{
    assertCurrent();
    if(owner&&(owner.busy||!await require('./asset_workspace').capture(owner.panel,undefined,'sff-binding-check')))
      throw Error('Finish or revert pending SFF Viewer edits before continuing this archive action.');
    assertCurrent();
  };
  await checkDraft();
  if(!owner&&openViewer){
    const panel=await openSffViewer(vscode.Uri.file(filename),undefined,undefined,{
      ownerDef:binding.ownerDef,ownerDefs:binding.ownerDefs,sourceFingerprint:binding.sourceFingerprint,
      assetOpenMode:'new',keepTextHeader:true,skipOwnerSelection:!binding.ownerDefs.length,
      sourceGuard:()=>{assertBrowser();return true;}
    });
    owner=resolveSffHistoryOwner(filename);
    if(!owner||owner.panel!==panel)throw Error('Could not open the exact SFF Viewer for archive review.');
    assertCurrent();
  }
  return {owner,assertCurrent,checkDraft};
}

async function deliverBrowserTransform(owner) {
  const handoff=owner.browserTransformHandoff;
  if(!handoff?.pending)return;
  handoff.pending=false;
  try{
    handoff.assertCurrent();
    if(!await owner.panel.webview.postMessage({type:'sffBrowserTransformOpen',id:handoff.id,
        currentIndex:handoff.currentIndex,selection:handoff.selection}))
      throw Error('The exact SFF Viewer could not open the transform review.');
  }catch(error){
    if(owner.browserTransformHandoff===handoff)owner.browserTransformHandoff=null;
    vscode.window.showErrorMessage(error.message);
  }
}

async function openBrowserSpriteTransform(context, currentIndex, selection) {
  const {owner,assertCurrent,checkTransformDraft}=context;
  assertCurrent();
  if(!owner||owner.browserTransformHandoff||owner.spriteTransformReview||owner.archiveReviewActive)
    throw Error('Close the current SFF transform review before opening another.');
  owner.browserTransformHandoff={id:crypto.randomUUID(),currentIndex,selection,assertCurrent,checkDraft:checkTransformDraft,pending:true};
  owner.panel.reveal?.(owner.panel.viewColumn,false);
  if(owner.browserTransformReady)await deliverBrowserTransform(owner);
}

async function openSilhouetteBakeReview(uri,request={}) {
  const filename=typeof uri==='string'?uri:uri?.fsPath;
  if(!filename||!path.isAbsolute(filename))throw Error('Choose the exact imported SFF archive for the silhouette review.');
  require('./sff_silhouette_bake_ui').validateHandoff(readSff(filename),request);
  const existing=sffPanelsByFile.get(panelKey(filename)),existingOwner=existing&&sffPanelOwners.get(existing);
  if(existingOwner&&(existingOwner.busy||sffRetainedState(existingOwner).dirty))throw Error('Finish or save pending sprite edits before reviewing imported layer silhouettes.');
  if(existingOwner)await populateSffPanel(existing,filename,viewerSession(existingOwner,{ownerDefs:[...new Set([...(existingOwner.ownerDefs||[]),...(request.ownerDefs||[])])]}));
  const panel=await openSffViewer(vscode.Uri.file(filename),undefined,undefined,{ownerDefs:request.ownerDefs||[]});
  const owner=panel&&sffPanelOwners.get(panel);
  if(!owner?.silhouetteBake)throw Error('The imported archive viewer could not be opened for silhouette review.');
  return owner.silhouetteBake(request);
}

// What one panel shows, for the host side of a cross-Viewer pointer gesture (sff_gesture_binding.js). Read only.
function sffGestureOwner(panel, services = {}) {
  const owner=(services.ownerFor||(value=>sffPanelOwners.get(value)))(panel);if(!owner)return null;
  return{instanceId:owner.instanceId,generation:owner.generation,filename:owner.filename,sourceFingerprint:owner.sourceFingerprint,ownerDef:owner.activeOwner?.defPath||'',unresolvedOwner:Boolean(owner.unresolvedOwner),transferPinned:Boolean(owner.transferPinned),disposed:Boolean(owner.disposed),unavailable:Boolean(owner.unavailable),busy:Number(owner.busy)||0,draftPending:Boolean(owner.draftPending),dirty:sffRetainedState(owner).dirty,archive:owner.archive};
}
// Ordinary open Viewers, as destinations for a sprite sent from another one.
function sffGesturePanels() { return [...sffPanels].filter(panel => { const owner = sffPanelOwners.get(panel); return owner && !owner.disposed && !owner.transferPinned; }); }
// Stored name, note and flags for a sprite ID; they live beside the project, not in the SFF.
function sffSpriteReviewRecord(filename, key) { return readReviewData(filename).archive.sprites[key] || null; }
// Where those records are kept, and the options a save of that file uses.
function sffReviewLocation(filename) { const { location, archiveKey } = readReviewData(filename); return { location, archiveKey }; }
function sffReviewWriteOptions(filename, overrides) { return sffMutationOptions(filename, 'sff-review-record', overrides); }
// Records changed outside a Viewer: repopulate the idle, clean Viewers of that file so none saves over them.
async function refreshSffReviewViewers(filename) {
  for (const panel of sffPanels) {
    const owner = sffPanelOwners.get(panel);
    if (!owner || owner.disposed || panelKey(owner.filename) !== panelKey(filename) || owner.busy || sffRetainedState(owner).dirty) continue;
    await populateSffPanel(panel, filename, viewerSession(owner, { assetHistory: owner.assetHistory, retainedState: owner.retainedState }));
  }
}
// A whole-archive change another tool already wrote: join the given Viewer's Undo history and repopulate every
// idle, clean Viewer of that file. Busy or edited Viewers are left as they are.
async function recordSffArchiveAdoption(panel, filename, { before, after, afterSelection }) {
  for (const other of sffPanels) {
    const owner = sffPanelOwners.get(other);
    if (!owner || owner.disposed || panelKey(owner.filename) !== panelKey(filename) || owner.busy || sffRetainedState(owner).dirty) continue;
    const assetHistory = owner.assetHistory || { undo: [], redo: [] };
    let retainedState = owner.retainedState;
    if (other === panel) {
      const shown = owner.archive?.sprites[Number(retainedState?.selectedIndex) || 0];
      assetHistory.undo.push({ kind: 'archive', before, after, beforeSelection: shown ? { physicalIndex: shown.index, group: shown.group, number: shown.number } : null, afterSelection });
      while (assetHistory.undo.length > 20) assetHistory.undo.shift();
      assetHistory.redo.length = 0;
      retainedState = { ...retainedState, selected: afterSelection, selectedIndex: afterSelection.physicalIndex, marked: [] };
    }
    await populateSffPanel(other, filename, viewerSession(owner, { assetHistory, retainedState }));
  }
  await require('./sff_browser').refresh(filename, afterSelection);
}
function bindSffTransferHandle(panel, handleId) {
  const owner=sffPanelOwners.get(panel);if(!owner?.transferPinned)throw new Error('Only a pinned SFF Transfer endpoint can receive a Transfer handle.');
  owner.transferHandleId=boundedSffText(handleId,512);return owner.transferHandleId;
}
function updateSffTransferRole(panel, role, sessionId) {
  const owner=sffPanelOwners.get(panel),next=boundedSffText(role,32);if(!owner?.transferPinned||!['source','destination'].includes(next)||owner.transferSessionId!==boundedSffText(sessionId,128))throw new Error('The pinned SFF Transfer endpoint authority no longer matches.');
  owner.transferRole=next;panel.title=`Transfer ${next} · ${characterLabel(owner.filename)} · SFF: ${path.basename(owner.filename)}`;panel.webview.postMessage({type:'transferRoleChanged',role:next,sessionId:owner.transferSessionId});return true;
}
function quickTransferDestinationClean(filename) {
  const key=panelKey(filename);
  for(const panel of sffPanels){
    const owner=sffPanelOwners.get(panel);
    if(owner&&!owner.disposed&&panelKey(owner.filename)===key&&(owner.busy||sffRetainedState(owner).dirty))return false;
  }
  return true;
}
async function refreshRestoredSprites(filename,services={}) {
  const panels=services.panels||sffPanels,getOwner=services.ownerFor||((panel)=>sffPanelOwners.get(panel));
  let clean=true;
  for(const panel of panels){
    const owner=getOwner(panel);
    if(!owner||owner.disposed||panelKey(owner.filename)!==panelKey(filename))continue;
    if(owner.busy||(services.retainedState||sffRetainedState)(owner).dirty){clean=false;continue;}
    await(services.populate||populateSffPanel)(panel,filename,viewerSession(owner));
  }
  await(services.refreshBrowser||require('./sff_browser').refresh)(filename);
  return clean;
}

function focusSffTransferEndpoint(panel) { const owner=sffPanelOwners.get(panel);if(!owner?.transferPinned)return false;panel.reveal(panel.viewColumn||preferredViewerColumn(vscode.ViewColumn.Beside),false);return true; }
function publishSffHistoryUnavailable(filename,reason='Open the exact SFF Viewer to use its saved edit history.',services={}){if(!filename)return false;try{return(services.updateHistoryState||require('./sff_browser').updateHistoryState)(filename,{available:false,undo:false,redo:false,reason})}catch(_){return false}}
function publishSffHistoryOwnerUnavailable(owner,filename,reason,services={}){if(!owner||owner.transferPinned)return false;return publishSffHistoryUnavailable(filename,reason,services)}
function publishSffHistoryState(owner,filename,history,services={}){if(!owner||owner.transferPinned||owner.disposed||owner.unavailable||!filename)return false;try{return(services.updateHistoryState||require('./sff_browser').updateHistoryState)(filename,{available:true,undo:Boolean(history?.undo?.length),redo:Boolean(history?.redo?.length),reason:''})}catch(_){return false}}
function resolveSffHistoryOwner(filename,services={}){if(!filename)return null;const exact=panelKey(path.resolve(filename)),panel=(services.panelFor||((key)=>sffPanelsByFile.get(key)))(exact),owner=panel&&(services.ownerFor||((value)=>sffPanelOwners.get(value)))(panel);return!owner||owner.disposed||owner.unavailable||owner.transferPinned||panelKey(owner.filename)!==exact?null:owner}
function sffViewerHistoryState(filename,services={}){const owner=resolveSffHistoryOwner(filename,services);if(!owner)return{available:false,undo:false,redo:false,reason:'Open the exact SFF Viewer to use its saved edit history.'};const history=owner.assetHistory||{undo:[],redo:[]};return{available:true,undo:history.undo.length>0,redo:history.redo.length>0,reason:''}}
async function requestSffViewerHistory(filename,direction,services={}){const owner=resolveSffHistoryOwner(filename,services);if(!owner||typeof owner.historyAction!=='function'){await(services.showInformationMessage||vscode.window.showInformationMessage)('Open the exact SFF Viewer to use its saved edit history.');return false}return owner.historyAction(direction)}

function focusedSffFileAction(action) {
  const focused=[...sffPanels].filter(panel=>panel.active===true&&panel.visible!==false);
  if(focused.length!==1)return;
  const owner=sffPanelOwners.get(focused[0]);
  if(owner&&!owner.transferPinned&&!owner.disposed&&!owner.unavailable)return owner.requestProjectFileAction?.(action);
}
function registerSffViewer(context) {
  sffOwnerChoiceStorage=context.workspaceState;
  closedSffViewStates.configure(context.workspaceState);
  require('./media_recovery_snapshots').configure(context);
  sffExtensionContext = context;
  viewOrganizationStore = new sffViewOrganization.ViewOrganizationStore(context.workspaceState);
  recentFolders.configure(context);
  configurePaletteWorkspaceService(context.workspaceState);
  configurePaletteWorkspaceController(context);
  context.subscriptions.push(
    vscode.commands.registerCommand('sff.openViewer', openSffViewer),
    vscode.commands.registerCommand('sff.saveProject', () => focusedSffFileAction('save')),
    vscode.commands.registerCommand('sff.saveCopy', () => focusedSffFileAction('copy')),
    vscode.commands.registerCommand('sff.reviewImportedLayerSilhouette', openSilhouetteBakeReview),
    vscode.commands.registerCommand('sff.chooseImageEditor', chooseImageEditor),
    vscode.commands.registerCommand('sff.toggleOrganizer', () => { const panel = organizerShortcutTarget(); if (panel) panel.webview.postMessage({ type: 'sffToggleOrganizer' }); }),
    vscode.commands.registerCommand('sff.toggleLeftPanel', () => { const panel = panelShortcutTarget(); if (panel) panel.webview.postMessage({ type: 'sffTogglePanel', panel: 'left' }); }),
    vscode.commands.registerCommand('sff.toggleRightPanel', () => { const panel = panelShortcutTarget(); if (panel) panel.webview.postMessage({ type: 'sffTogglePanel', panel: 'right' }); }),
    vscode.commands.registerCommand('sff.deleteSelectedFromViewer', () => { if (activeSffPanel) activeSffPanel.webview.postMessage({ type: 'requestDelete' }); }),
    vscode.window.registerCustomEditorProvider('ikemen.sffWorkspace', {
      async openCustomDocument(uri) { return { uri, dispose() {} }; },
      async resolveCustomEditor(document, panel) {
        try {
          const target = preferredViewerColumn(vscode.ViewColumn.Beside), existing = sffPanelsByFile.get(panelKey(document.uri.fsPath));
          if (existing && existing !== panel) { panel.dispose(); existing.reveal(existing.viewColumn || target, false); trackViewerPanel(existing); activeSffPanel = existing; return; }
          trackViewerPanel(panel); await populateSffPanel(panel, document.uri.fsPath, {standalone:true});
        }
        catch (error) { vscode.window.showErrorMessage(`Could not open SFF workspace: ${error.message}`); }
      }
    }, { webviewOptions: { retainContextWhenHidden: true }, supportsMultipleEditorsPerDocument: false }),
    vscode.window.registerWebviewPanelSerializer('ikemenSffViewer', { async deserializeWebviewPanel(panel, state) {
      if (!state || !state.filename || !fs.existsSync(state.filename)) { panel.dispose(); return vscode.window.showWarningMessage('The restored SFF file is no longer available.'); }
      try { trackViewerPanel(panel);const modern=state.sessionOwnershipVersion===1&&!state.restoredUnowned;const ownerDefs=Array.isArray(state.sessionOwnerDefs)?state.sessionOwnerDefs:[];await populateSffPanel(panel, state.filename, {assetOpenMode:state.assetOpenMode==='new'?'new':undefined,activeOwnerDef:state.sessionOwnershipVersion===1?state.sessionActiveOwnerDef:undefined,ownerDefs,standalone:modern&&!ownerDefs.length,restoredUnowned:!modern}); } catch (error) { panel.dispose(); vscode.window.showErrorMessage(`Could not restore SFF viewer: ${error.message}`); }
    } })
  );
}

module.exports = { sffReviewLocation, sffReviewWriteOptions, refreshSffReviewViewers, sffSpriteReviewRecord, recordSffArchiveAdoption, sffGesturePanels, sffGestureOwner, runWorkshopPaletteAssignment, prepareBrowserArchiveAction, openBrowserSpriteTransform, runSffSpriteImageExport, sffThumbnailStripState, openSilhouetteBakeReview, refreshRestoredSprites, registerSffViewer, openSffViewer, populateSffPanel, nearbyAirReferences, nearbyAirAnimations, readReviewData, selectSffSprite, renameSpriteGroup, reviewGroupRename, deleteSffSprites, sffDeleteOwnerContext, sffAirNavigationOwner, controlSffViewer, queueSffViewerControl, deliverQueuedSffViewerControl, setPaletteReviewMarks, takePaletteReviewMarks, revealSffViewer, syncSffPaletteViewer, viewerHtml, connectedSffInventory, openConnectedSffArchive, chooseActOrder, chooseImageEditor, configurationForAsset, resolveArchiveSprite, planLegacyManifestDeletion, shaderSffCommandOptions, normalizeSffRetainedState, retainedStateForArchive, sffRetainedState, prepareSffBinding, suspendSffPanel, createSffRetargetAdapter, bindSffTransferHandle, updateSffTransferRole, focusSffTransferEndpoint, quickTransferDestinationClean, resolveSffHistoryOwner, sffViewerHistoryState, requestSffViewerHistory, publishSffHistoryUnavailable, publishSffHistoryOwnerUnavailable, publishSffHistoryState, sffArchivePendingEdits };
