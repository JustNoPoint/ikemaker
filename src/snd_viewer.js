'use strict';

const vscode = require('vscode');
const { configurationTarget } = require('./configuration_target');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { invertSelection } = require('./snd_list_operations');
const { readSnd, parseSndBuffer, soundBuffer, soundDataUri, soundPeaks, soundAnalysis, soundDuplicates, slicePcmWav } = require('./snd_reader');
const { hash } = require('./mutation_safety');
const sndWaveformActions = require('./snd_waveform_actions');
const sndWaveformReview = require('./snd_waveform_review');
const { connectedAssetInventory } = require('./connected_asset_inventory');
const { exactStateSources } = require('./exact_state_sources');
const { resolveAssigned } = require('./related_work');
const { MAX_SND_BYTES:MAX_EXACT_SND_BYTES } = require('./projectile_resource_authority');
const { proveExactController, proveControllerResourceReference } = require('./exact_controller_resource_authority');
const { MAX_SND_ENTRIES,validStatePlaySoundOriginEnvelope,validateStatePlaySoundOriginSource } = require('./state_play_sound_authority');
const soundProfile = require('./sound_profile');
const soundBuild = require('./sound_build');
const { moveManifestRowsPatch } = require('./snd_manifest_move');
const { detectCapabilities, missingCapabilityMessage } = require('./platform_capabilities');
const { soundCategory } = require('./organizer');
const { soundSnippet } = require('./asset_controller_bridge');
const { transactionalWrite, transactionalWriteSet, optionsFromConfig, policyFromConfig } = require('./mutation_safety');
const { mode } = require('./experience');
const { workspaceExperience } = require('./experience_model');
const { workflowFor, workflowHtml, advancedActionBarHtml, taskRecipesHtml, workflowClientScript } = require('./guided_workflows');
const { launchControlsHtml, launchControlsClientScript, handleLaunchMessage } = require('./launch_controls');
const { preferredViewerColumn, trackViewerPanel } = require('./viewer_group');
const { chooseFileOrFolder } = require('./open_target_picker');
const { characterLabel, reusableViewColumn, registerCharacterPanel, rebindCharacterPanel, addCharacterPanelOwner, characterPanelOwners } = require('./character_view_policy');
const { isClosingFile, isClosingOwner } = require('./authoring_context_registry');
const { createPanelBindingRegistry } = require('./panel_binding_registry');
const sndBatchScope = require('./snd_batch_scope');
const headerDestinations = require('./snd_header_destinations');
const { AssetWorkSets } = require('./asset_work_sets');
let activeSndPanel = null;
let assetWorkSets = null;
let soundEffectStorage;
const sndPanels = new Set();
const {pathKey: panelKey} = require('./snd_voice_destination');
const sndPanelsByFile = createPanelBindingRegistry({key:panelKey});
const sndPanelOwners = new WeakMap();
const sndPanelMessageHandlers = new WeakMap();
const SND_TRANSFER_COMMANDS = Object.freeze(new Set([
  'snd.quickTransfer',
  'snd.transfer.copySelected',
  'snd.transfer.swapSides',
  'snd.transfer.changeSource',
  'snd.transfer.changeDestination',
  'snd.transfer.openBrowser',
  'snd.transfer.exit'
]));
function isSndTransferCommand(command) { return SND_TRANSFER_COMMANDS.has(String(command || '')); }
const SND_TRANSFER_SOURCE_READONLY_MESSAGES = new Set(['viewerNavigationReady','sound','sndRetainedState','command','openConnectedSnd','viewerToolbarReady','viewerToolbarActivityReady','viewerToolbarActivitySave','viewerToolbarSave','assetWorkspaceReady']);
function sndTransferSourceMessageAllowed(message){return SND_TRANSFER_SOURCE_READONLY_MESSAGES.has(message?.type)||(message?.type==='viewerToolbarAction'&&['snd.transfer.copy','snd.transfer.swap','snd.transfer.change-source','snd.transfer.change-destination','snd.transfer.exit'].includes(message.actionId));}


const MAX_EXACT_DEF_BYTES=1024*1024,MAX_EXACT_SOURCE_BYTES=4*1024*1024;
const boundedString=(value,max)=>typeof value==='string'&&value.length>0&&value.length<=max;
const boundedInteger=value=>Number.isSafeInteger(value)&&value>=0;
const digest=value=>boundedString(value,128)&&/^[0-9a-f]{64}$/i.test(value);
function exactSndOriginKind(origin){
 if(!origin||typeof origin!=='object')return'';
 if(origin.schema==='ikemaker.state-play-sound-authority')return validStatePlaySoundOriginEnvelope(origin)?'state-play-sound':'';
 if(origin.schema==='ikemaker.related-source-authority'){const common=origin.version===1&&origin.resourceField===true&&['projectile','hitdef'].includes(origin.controllerKind)&&boundedString(origin.identity,4096)&&boundedString(origin.filename,32768)&&digest(origin.sourceHash)&&digest(origin.rangeHash)&&['cns','zss'].includes(origin.syntax)&&['hitsound','guardsound'].includes(origin.field)&&boundedString(origin.expression,512);if(!common)return'';if(origin.controllerKind==='projectile'&&(!boundedInteger(origin.startLine)||!boundedInteger(origin.endLine)||origin.endLine<origin.startLine))return'';if(origin.controllerKind==='hitdef'&&(!boundedInteger(origin.startOffset)||!boundedInteger(origin.endOffset)||origin.endOffset<origin.startOffset))return'';return'related-source';}
 return'';
}
function validateExactSndAuthority(filename,expected){
 if(!expected)return{available:true};
 try{
  if(expected.schema!=='ikemaker.snd-sound-authority'||expected.version!==1||panelKey(expected.filename)!==panelKey(filename)||!Number.isSafeInteger(expected.group)||expected.group<0||!Number.isSafeInteger(expected.index)||expected.index<0||!Number.isSafeInteger(expected.archiveIndex)||expected.archiveIndex<0)return{available:false,reason:'The exact SND sound authority is invalid.'};
  const origin=expected.origin,originKind=exactSndOriginKind(origin);if(!originKind)return{available:false,reason:'The exact related-source authority is invalid.'};
  const defPath=path.resolve(expected.defPath||''),defDocument=(vscode.workspace.textDocuments||[]).find(item=>!item.isClosed&&panelKey(item.fileName)===panelKey(defPath));if(defDocument?.isDirty)return{available:false,reason:'Save or revert the character DEF before exact SND navigation.'};if(!defDocument&&(!fs.existsSync(defPath)||fs.statSync(defPath).size>MAX_EXACT_DEF_BYTES))return{available:false,reason:'The character DEF is unavailable or exceeds the assignment limit.'};
  const defText=defDocument?defDocument.getText():fs.readFileSync(defPath,'utf8');if(Buffer.byteLength(defText,'utf8')>MAX_EXACT_DEF_BYTES||hash(defText)!==expected.defHash)return{available:false,reason:'The character DEF assignment changed before exact SND navigation.'};const assigned=resolveAssigned(defPath,defText);if(!assigned.snd||panelKey(assigned.snd)!==panelKey(filename))return{available:false,reason:'This SND is no longer the character DEF’s exact sound assignment.'};
  const sourcePath=path.resolve(origin.filename),assignedSources=exactStateSources(defPath,defText);if(!assignedSources.some(item=>panelKey(item)===panelKey(sourcePath)))return{available:false,reason:'The related source is no longer an assigned state source.'};const sourceDocument=(vscode.workspace.textDocuments||[]).find(item=>!item.isClosed&&panelKey(item.fileName)===panelKey(sourcePath));if(sourceDocument?.isDirty)return{available:false,reason:'The related state source has unsaved changes.'};if(!sourceDocument&&(!fs.existsSync(sourcePath)||fs.statSync(sourcePath).size>MAX_EXACT_SOURCE_BYTES))return{available:false,reason:'The exact related source is unavailable or exceeds the inspection limit.'};const sourceText=sourceDocument?sourceDocument.getText():fs.readFileSync(sourcePath,'utf8');if(Buffer.byteLength(sourceText,'utf8')>MAX_EXACT_SOURCE_BYTES||hash(sourceText)!==origin.sourceHash)return{available:false,reason:'The related source changed before exact SND navigation.'};if(originKind==='state-play-sound'){if(origin.group!==expected.group||origin.index!==expected.index||!validateStatePlaySoundOriginSource(origin,{defPath,sourceText}))return{available:false,reason:'The exact authored PlaySnd changed, is ambiguous, or does not match this sound.'};}else{const evidence={kind:origin.controllerKind,defPath,sourcePath,sourceHash:origin.sourceHash,rangeHash:origin.rangeHash,syntax:origin.syntax,identity:origin.identity,startLine:origin.startLine,endLine:origin.endLine,startOffset:origin.startOffset,endOffset:origin.endOffset,signature:origin.signature,occurrence:origin.occurrence},proven=proveExactController(evidence,{defPath,sourcePath,sourceText,sourceDocument,assignedSources});if(!proven)return{available:false,reason:'The related source is not one uniquely proven exact controller.'};const parsed=proveControllerResourceReference(proven,origin,sourceText);if(!parsed||parsed.kind!=='snd'||parsed.group!==expected.group||parsed.index!==expected.index)return{available:false,reason:'The exact controller sound property changed, is ambiguous, or does not match this sound.'};}
  if(!fs.existsSync(filename)||fs.statSync(filename).size>MAX_EXACT_SND_BYTES)return{available:false,reason:'The assigned SND is unavailable or exceeds the exact-navigation limit.'};const buffer=fs.readFileSync(filename);if(buffer.length>MAX_EXACT_SND_BYTES)return{available:false,reason:'The assigned SND grew beyond the exact-navigation limit while it was being read.'};if(hash(buffer)!==expected.sourceHash)return{available:false,reason:'The SND changed before exact sound navigation.'};if(buffer.length<24||buffer.readUInt32LE(16)>MAX_SND_ENTRIES)return{available:false,reason:'The assigned SND exceeds the bounded sound-entry index or has an incomplete header.'};const archive=parseSndBuffer(buffer,filename);if(archive.entries.length>MAX_SND_ENTRIES)return{available:false,reason:'The assigned SND exceeds the bounded sound-entry index.'};const matches=archive.entries.filter(item=>item.group===expected.group&&item.index===expected.index),entry=matches[0];if(matches.length!==1||entry.archiveIndex!==expected.archiveIndex||hash(JSON.stringify({group:entry.group,index:entry.index,archiveIndex:entry.archiveIndex,subheaderOffset:entry.subheaderOffset,dataOffset:entry.dataOffset,dataSize:entry.dataSize}))!==expected.identityHash)return{available:false,reason:'The exact SND sound changed or is ambiguous.'};return{available:true,group:expected.group,index:expected.index};
 }catch(_){return{available:false,reason:'The exact SND sound could not be verified.'};}
}
function rejectStaleExactSnd(filename,expected){const result=validateExactSndAuthority(filename,expected);if(!result.available)vscode.window.showWarningMessage(`${result.reason} Nothing stale was opened or selected.`);return!result.available;}

function nonce() { return [...Array(32)].map(() => Math.floor(Math.random() * 36).toString(36)).join(''); }
function hostCapabilities() { return detectCapabilities({ uiKind: vscode.env.uiKind === vscode.UIKind.Web ? 'web' : 'desktop', platform: process.platform, environment: process.env }); }
function escapeHtml(value) { return String(value || '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char])); }
function profileFor(filename) { const found = soundProfile.locate(filename); if (!found) return null; try { return soundProfile.read(found); } catch (error) { return { filename: found, root: path.dirname(found), profile: null, errors: [error.message], warnings: [] }; } }
function eventName(profile, entry) { const found = profile && soundProfile.eventMap(profile).get(entry.identity); return found ? found.name || found.id || entry.identity : '' ; }
function archiveDefinition(profileRecord, filename) { if (!profileRecord || !profileRecord.profile) return null; return (profileRecord.profile.archives || []).map((entry) => soundProfile.resolveArchive(profileRecord.root, entry)).find((entry) => path.resolve(entry.sndPath).toLowerCase() === path.resolve(filename).toLowerCase()) || null; }
function profileArchives(profileRecord, filename) {
  const current = path.resolve(filename).toLowerCase();
  const catalog = (resolved, item, isCurrent) => {
    if (!fs.existsSync(resolved.sndPath)) return [];
    try { const names=require('./snd_names');let labels=names.empty();try{labels=names.read(resolved.sndPath)}catch{}return readSnd(resolved.sndPath).entries.map(entry => ({ archiveIndex: entry.archiveIndex, group: entry.group, index: entry.index, identity: entry.identity, ...names.labels(labels,entry,eventName(profileRecord?.profile, entry)), durationSeconds: entry.wav?.durationSeconds || 0, sourceArchiveId: String(item.id), sourceBasename: path.basename(resolved.sndPath), sourceCurrent: isCurrent })); }
    catch (_) { return []; }
  };
  if (!profileRecord?.profile) { const item = { id: path.basename(filename) }, resolved = { sndPath: filename }; return [{ id: item.id, role: 'single', language: '', prefix: '', snd: path.basename(filename), exists: true, current: true, sounds: catalog(resolved, item, true) }]; }
  return (profileRecord.profile.archives || []).map((item) => {
    const resolved = soundProfile.resolveArchive(profileRecord.root, item);
    const isCurrent = path.resolve(resolved.sndPath).toLowerCase() === current;
    return { id: String(item.id), role: String(item.role || 'legacy'), language: String(item.language || ''), prefix: String(item.prefix || ''), snd: String(item.snd || ''), basename: path.basename(resolved.sndPath), default: !!item.default, exists: fs.existsSync(resolved.sndPath), current: isCurrent, sounds: catalog(resolved, item, isCurrent) };
  });
}
function manifestFor(definition) { if (!definition) throw new Error('Assign this SND to an archive in its sound profile first.'); if (!definition.buildManifestPath) throw new Error(`Archive ${definition.id} has no buildManifest path. Add one to the sound profile.`); if (!fs.existsSync(definition.buildManifestPath)) throw new Error(`Build manifest does not exist: ${definition.buildManifestPath}`); return definition.buildManifestPath; }
function characterRoot(filename) { let current = path.dirname(path.resolve(filename)); while (true) { try { if (fs.readdirSync(current).some((name) => /\.def$/i.test(name))) return current; } catch (_) {} const parent = path.dirname(current); if (parent === current) return path.dirname(filename); current = parent; } }
async function renameSndLabel(filename,archive,message,entry,current,trackWrite){
      const archiveHash=hash(archive.buffer);
      const names=require('./snd_names'),target=names.filenameFor(filename),{bytes:before,document}=names.readSnapshot(filename);
      const groupId=message.type==='renameSoundGroup'?Number(message.group):entry?.group;
      if(!archive.entries.some(item=>item.group===groupId)||message.type==='renameSoundIndex'&&!entry)throw new Error('Choose an existing sound group or index.');
      const groupOnly=message.type==='renameSoundGroup',old=groupOnly?document.groups[String(groupId)]?.name:document.sounds[entry.identity]?.name;
      const value=await vscode.window.showInputBox({title:groupOnly?`Name sound group ${groupId}`:`Name sound index ${entry.identity}`,value:old||'',prompt:'Archive-specific display name. Empty clears the custom name. Group and index names are stored separately from shared profile events.',validateInput:text=>text.length<=160&&!/[\r\n\u0000-\u001f]/.test(text)?undefined:'Use one line of at most 160 characters.'});
      if(value===undefined||!current())return false;
      if(hash(readSnd(filename).buffer)!==archiveHash)throw new Error('The SND changed while its name was being edited. Refresh and try again.');
      const updated=groupOnly?names.setGroup(document,groupId,value):names.setSound(document,entry.group,entry.index,value);
      if(JSON.stringify(updated)===JSON.stringify(document))return;
      fs.mkdirSync(path.dirname(target),{recursive:true});
      const viewer=resolveSndHistoryOwner(filename);
      const write=trackWrite||viewer?.writeName||((file,content,options)=>transactionalWrite(fs,file,content,options));
      write(target,names.encode(updated),mutationOptions(target,'snd-display-name',{expectedHash:hash(before)}));
      resolveSndHistoryOwner(filename)?.refreshNames?.();
      require('./snd_browser').refresh(filename);
      return true;
}
function mutationOptions(filename, label, overrides = {}) { return optionsFromConfig(vscode, filename, label, { journalRoot: characterRoot(filename), backup: false, ...overrides }); }
function hashBuffer(value) { return crypto.createHash('sha256').update(value).digest('hex').toUpperCase(); }

function sndViewerControlAvailability(state = {}) {
  const entryCount = Math.max(0, Number(state.entryCount) || 0), selected = state.selected === true, selectedPosition = Number.isSafeInteger(Number(state.selectedPosition)) ? Number(state.selectedPosition) : -1, markedCount = Math.max(0, Number(state.markedCount) || 0), visibleCount = Math.max(0, Number(state.visibleCount) || 0), rangeValid = state.rangeValid === true, rangeAny = state.rangeAny === true;
  const noSoundReason = entryCount ? 'Select a sound before using this action.' : 'This SND has no sounds. Add WAV sources to the reviewed build plan first.';
  const noMarkedReason = entryCount ? 'Mark one or more sounds before using this batch action.' : noSoundReason;
  const controls = {};
  for (const id of ['sndReplace','sndExport','sndPlay','sndLoopPlay','sndPause','sndStop','stop','mark','nameEvent','export','openEditor','copyCall','replace','sndSeekBack','sndPlayPause','sndSeekForward','sndSeek','sndRangeA','sndRangeB','sndWaveFit','sndWaveZoomOut','sndWaveZoomIn','sndWavePanLeft','sndWavePanRight','sndWaveAmplitudeDown','sndWaveAmplitudeUp']) controls[id] = { disabled: !selected, reason: noSoundReason };
  if (selected && state.clipReady === false) {
    for (const id of ['sndPlay','sndLoopPlay','sndPlayPause','sndSeek','sndSeekBack','sndSeekForward','sndRangeA','sndRangeB'])
      controls[id] = { disabled: true, reason: 'Audio preview is unavailable or still loading for the active sound.' };
  }
  for (const id of ['soundGroupJump','soundIndexJump','soundExactJump']) controls[id] = { disabled: entryCount === 0, reason: noSoundReason };
  controls.sndPrevious = { disabled: state.currentFile === false || !selected || !visibleCount || selectedPosition === 0, reason: state.currentFile === false ? 'Choose the current archive in the file filter to step through sounds.' : !selected ? noSoundReason : !visibleCount ? 'No sounds match the current filters.' : 'The selected sound is already the first sound shown by the current filters.' };
  controls.sndNext = { disabled: state.currentFile === false || !selected || !visibleCount || selectedPosition >= visibleCount - 1, reason: state.currentFile === false ? 'Choose the current archive in the file filter to step through sounds.' : !selected ? noSoundReason : !visibleCount ? 'No sounds match the current filters.' : 'The selected sound is already the last sound shown by the current filters.' };
  controls.sndDelete = controls.delete = { disabled: !selected && !markedCount, reason: noMarkedReason };
  controls.exportMarked = controls.copyMarkedSoundIds = controls.clearSoundMarks = { disabled: !markedCount, reason: noMarkedReason };
  controls.markAllStereo = { disabled: state.currentFile === false || !entryCount || state.stereoCount === 0, reason: state.currentFile === false ? 'Choose the current archive before selecting its stereo sounds.' : 'This archive has no stereo sounds.' };
  controls.duplicateSounds = controls.processAudio = {disabled: state.transferSource === true || state.currentFile === false || (!selected && !markedCount), reason: state.transferSource === true ? 'Exit Transfer before processing audio.' : state.currentFile === false ? 'Choose the current archive before processing audio.' : noMarkedReason };
  controls.convertStereoSounds = { disabled: state.transferSource === true || state.currentFile === false || !markedCount, reason: state.transferSource === true ? 'The SND Transfer source is read-only.' : state.currentFile === false ? 'Choose the current archive before converting marked sounds.' : noMarkedReason };
  controls.markVisibleSounds = controls.invertVisibleSounds = { disabled: !visibleCount, reason: entryCount ? 'No sounds match the current filters.' : noSoundReason };
  controls.sndRangeClear = { disabled: !selected || !rangeAny, reason: !selected ? noSoundReason : 'Set an A or B range marker before clearing the range.' };
  controls.sndRangeLoop = { disabled: !selected || !rangeValid, reason: !selected ? noSoundReason : 'Set a valid A–B range before enabling range looping.' };
  controls.sndWaveFitSelection = controls.sndExportRange = { disabled: !selected || !rangeValid, reason: !selected ? noSoundReason : 'Set a valid A–B range first.' };
  if (state.buildContextKnown === true) {
    const profileAvailable = state.profileAvailable === true, assigned = state.assigned === true, manifestAvailable = state.manifestAvailable === true, duplicateIdentity = state.duplicateIdentity === true;
    const profileReason = 'Create or open a sound profile before using this action.', assignmentReason = 'Assign the loaded SND to a sound-profile archive first.', manifestReason = 'Create or open a reviewed SndMaker build manifest first.';
    for (const id of ['generateAllFx','auditContract','scanReferences']) controls[id] = { disabled: !profileAvailable, reason: profileReason };
    for (const id of ['generateFx','copyDefLine']) controls[id] = { disabled: !assigned, reason: assignmentReason };
    controls.add = controls.sndAdd = {
      disabled:state.currentFile===false || (!manifestAvailable && duplicateIdentity),
      reason:state.currentFile===false ? 'Choose the current archive first.' : 'Resolve repeated group,index identities before adding WAVs.'
    };
    controls.createBuild = { disabled: !assigned || duplicateIdentity, reason: !assigned ? assignmentReason : 'Resolve duplicate group,index identities before creating a build workspace.' };
    for (const id of ['openManifest','sortManifest','rebuild']) controls[id] = { disabled: !manifestAvailable, reason: manifestReason };
    for (const id of ['sndManifestMoveStart','sndManifestMoveEnd','sndManifestMoveAt','sndManifestMovePosition']) controls[id] = { disabled: state.currentFile === false || !manifestAvailable || (!selected && !markedCount), reason: state.currentFile === false ? 'Choose the current archive in the file filter before moving its build rows.' : !manifestAvailable ? manifestReason : noMarkedReason };
    controls.replace = { disabled: !manifestAvailable || !selected, reason: !manifestAvailable ? manifestReason : noSoundReason };
    controls.delete = controls.sndDelete = { disabled: !manifestAvailable || (!selected && !markedCount), reason: !manifestAvailable ? manifestReason : noMarkedReason };
  }
  return controls;
}
function sndViewerAvailabilityStatus(state = {}) {
  const entryCount = Math.max(0, Number(state.entryCount) || 0), selected = state.selected === true, markedCount = Math.max(0, Number(state.markedCount) || 0), profileAvailable = state.profileAvailable === true, assigned = state.assigned === true, manifestAvailable = state.manifestAvailable === true, duplicateIdentity = state.duplicateIdentity === true;
  if (manifestAvailable) {
    if (!entryCount) return 'This SND has no sounds. Use Add WAV Source to add sounds to the reviewed build manifest.';
    if (!selected) return 'Select a sound to enable playback, WAV export, and sound-specific actions. Exact group and index navigation remains available.';
    return markedCount ? `${markedCount} marked sound${markedCount === 1 ? '' : 's'} · playback, WAV export, manifest editing, and batch actions are ready.` : 'Playback, WAV export, and manifest editing are ready. Mark sounds to enable batch actions.';
  }
  let recovery;
  if (!profileAvailable) recovery = 'Choose Open or Create Profile, then Assign Loaded SND to Profile and Create Build Workspace before editing WAV sources.';
  else if (!assigned) recovery = 'Choose Assign Loaded SND to Profile, then Create Build Workspace before editing WAV sources.';
  else if (duplicateIdentity) recovery = 'Resolve duplicate group,index identities, then choose Create Build Workspace before editing WAV sources.';
  else recovery = 'Choose Create Build Workspace to create a reviewed manifest before adding, replacing, removing, or rebuilding WAV sources.';
  if (!duplicateIdentity) recovery = 'Add sounds can stage a new build workspace for review. Create or open a build manifest before replacing, removing or rebuilding WAV sources.';
  if (!entryCount) return `This SND has no sounds. ${recovery}`;
  if (!selected) return `Select a sound to enable playback and WAV export. ${recovery}`;
  return `Playback and WAV export are ready. ${recovery}`;
}
function restoreSndSoundFocus(documentLike, archiveIndex, expectedActiveElement = documentLike?.activeElement) {
  if (!documentLike || !Number.isSafeInteger(Number(archiveIndex))) return false;
  if (documentLike.activeElement !== expectedActiveElement) return false;
  const target = documentLike.querySelector?.(`[data-sound-archive-index="${Number(archiveIndex)}"]`);
  if (!target || typeof target.focus !== 'function') return false;
  target.focus(); return true;
}
function sndGroupNavigationTarget(groups, currentGroup, key) {
  const values = Array.isArray(groups) ? groups.map(item => Number(item?.group)).filter(Number.isSafeInteger) : [], at = values.indexOf(Number(currentGroup));
  if (!values.length || !['ArrowDown','ArrowUp','Home','End'].includes(String(key))) return null;
  const next = key === 'Home' ? 0 : key === 'End' ? values.length - 1 : Math.max(0, Math.min(values.length - 1, (at < 0 ? 0 : at) + (key === 'ArrowUp' ? -1 : 1)));
  return values[next];
}
function restoreSndGroupFocus(documentLike, group, expectedActiveElement = documentLike?.activeElement) {
  if (!documentLike || !Number.isSafeInteger(Number(group)) || documentLike.activeElement !== expectedActiveElement) return false;
  const target = documentLike.querySelector?.(`[data-sound-group="${Number(group)}"]`);
  if (!target || typeof target.focus !== 'function') return false;
  target.focus(); return true;
}
function sndConnectedArchiveAvailability(items, selectedId, pending = false, reason = '') {
  const archives = Array.isArray(items) ? items : [], current = archives.find(item => item?.current), selected = archives.find(item => String(item?.id) === String(selectedId));
  const canSwitch = archives.length > 1;
  const switchReason = pending ? 'Wait for the connected SND to finish opening.' : (reason || 'Connect another SND to this character before switching files.');
  const openDisabled = pending || !canSwitch || !selected || selected === current;
  const openReason = pending ? switchReason : !canSwitch ? switchReason : !selected ? 'Choose a connected SND first.' : 'The selected connected SND is already open.';
  return {
    select: { disabled: pending || !canSwitch, reason: switchReason },
    previous: { disabled: pending || !canSwitch, reason: switchReason },
    next: { disabled: pending || !canSwitch, reason: switchReason },
    open: { disabled: openDisabled, reason: openReason },
    status: pending ? 'Opening connected SND…' : selected && selected !== current ? `Selected ${selected.label || selected.id} · choose Open` : current ? (reason || `${archives.indexOf(current) + 1} / ${archives.length}`) : 'No connected SND'
  };
}

function referenceReport(root, profile) {
  const prefixes = (profile.archives || []).map((item) => soundProfile.cleanId(item.prefix)).filter(Boolean), findings = [], extensions = new Set(['.zss', '.cns', '.inp', '.cmd', '.jnp', '.def']);
  const visit = (directory) => { for (const entry of fs.readdirSync(directory, { withFileTypes: true })) { if (entry.name.startsWith('.') || /^(?:backup|backups)$/i.test(entry.name)) continue; const full = path.join(directory, entry.name); if (entry.isDirectory()) visit(full); else if (extensions.has(path.extname(entry.name).toLowerCase())) { const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/); lines.forEach((line, index) => { if (!/(?:playSnd|hitSound|guardSound)/i.test(line)) return; const prefix = prefixes.find((item) => new RegExp(`\\b${item}\\s*-?\\d`, 'i').test(line)) || (/\bS\s*-?\d/i.test(line) ? 'S' : 'unprefixed'); findings.push({ file: full, line: index + 1, prefix, text: line.trim() }); }); } } };
  visit(root); return findings;
}

function clientModel(archive, profileRecord, experience = workspaceExperience('snd', 'learning'), session = {}) {
  const definition = archiveDefinition(profileRecord, archive.filename), groups = new Map(), duplicates = soundDuplicates(archive);
  let channelReview;try{channelReview=require('./snd_channel_conversion').inspectStereoSelection(archive,archive.entries.map(entry=>entry.archiveIndex))}catch(error){channelReview={ineligible:archive.entries.map(entry=>({archiveIndex:entry.archiveIndex,reason:error.message}))}}
  const conversionIssues=new Map(channelReview.ineligible.map(item=>[item.archiveIndex,item.reason]));
  const duplicateMembers=require('./snd_reader').duplicateMembers(archive,duplicates);
  const entries = archive.entries.map((entry) => { const duplicateAudio = duplicates.get(entry.archiveIndex) || {}; const item = { duplicateMember:duplicateMembers.has(entry.archiveIndex), conversionIssue:conversionIssues.get(entry.archiveIndex)||'', archiveIndex: entry.archiveIndex, group: entry.group, index: entry.index, identity: entry.identity, duplicateOf: entry.duplicateOf, exactAudioDuplicateOf: duplicateAudio.exactOf ?? null, pcmDuplicateOf: duplicateAudio.pcmOf ?? null, storedSize: entry.dataSize, dataSize: entry.dataSize, name: eventName(profileRecord && profileRecord.profile, entry), category: soundCategory(entry), qa: soundAnalysis(archive, entry), ...entry.wav,encodingLabel:require('./wav_sample_formats').label(entry.wav),auditionNote:(entry.wav.format===65534||entry.wav.effectiveFormat===3||entry.wav.bitsPerSample===32)?'PCM16 audition copy; stored encoding unchanged':'' }; if (!groups.has(entry.group)) groups.set(entry.group, 0); groups.set(entry.group, groups.get(entry.group) + 1); return item; });
  try { const names=require('./snd_names').read(archive.filename); for(const entry of entries)Object.assign(entry,require('./snd_names').labels(names,entry,entry.name)); } catch(error) { archive={...archive,issues:[...archive.issues,'Names metadata: '+error.message]}; }
  // The Browser categorizes by resolved name. Keep organizer activation on its original row.
  const events=profileRecord?.profile ? soundProfile.eventMap(profileRecord.profile) : new Map();
  for(const row of entries){
    const role=String(events.get(row.identity)?.role||'').trim();
    const category=soundCategory(row);
    if(role || category!==row.category)row.browserInfo={role,category};
  }
  return { filename: archive.filename,resourceSource:String(session.resourceSource||''), headerDestinations:session.headerDestinations || null,stageReturnAvailable:require('./stage_attached_sound').available(session,archive.filename), archiveFingerprint: sndBatchScope.archiveFingerprint(archive), sourceFingerprint:String(session.sourceFingerprint||''), generation:Number.isSafeInteger(session.generation)?session.generation:0, retainedState:session.retainedState||null, transfer:session.transferPinned?{sessionId:String(session.transferSessionId||''),role:String(session.transferRole||'endpoint')}:null, sessionOwnerDefs: session.ownerDefs || [], sessionOwnershipVersion: 1, connectedSnds: session.connectedSndNavigation?.items ?? connectedSndItems(connectedAssetInventory(archive.filename, session.ownerDefs || [], 'snd')), connectedSndBinding:session.connectedSndNavigation?.binding || '', connectedSndReason:session.connectedSndNavigation?.reason || '', basename: path.basename(archive.filename), version: archive.version.join('.'), declaredCount: archive.declaredCount, entries, groups: [...groups].map(([group, count]) => ({ group, count })), issues: archive.issues, capabilities: hostCapabilities(), mutation: policyFromConfig(vscode, archive.filename), experience, profile: profileRecord && profileRecord.profile ? { filename: profileRecord.filename, displayFilename: path.basename(profileRecord.filename), characterId: profileRecord.profile.characterId, definition: definition ? { ...definition, buildManifestExists: Boolean(definition.buildManifestPath && fs.existsSync(definition.buildManifestPath)) } : null, archives: profileArchives(profileRecord, archive.filename), validation: { errors: profileRecord.errors || [], warnings: profileRecord.warnings || [] } } : { filename: profileRecord && profileRecord.filename || null, archives: profileArchives(profileRecord, archive.filename), validation: { errors: profileRecord && profileRecord.errors || [], warnings: [] } } };
}

function soundArchiveSwitcherHtml(model) {
  const archives = Array.isArray(model.connectedSnds) && model.connectedSnds.length ? model.connectedSnds : [{ id: '', label: `Current · ${model.basename}`, current: true }], current = archives.find(item => item.current) || archives[0];
  const options = archives.map(item => `<option value="${escapeHtml(item.id)}"${item.current ? ' selected' : ''}>${escapeHtml(item.label)}</option>`).join('');
  return `<section class="snd-archive-switcher" aria-label="Connected SND files"><b>Connected SND</b><div class="snd-archive-row"><button id="sndArchivePrevious" title="Previous connected SND" aria-label="Previous SND" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous SND</span></button><select id="sndArchiveSelect" aria-label="Connected SND file" title="Choose a connected SND, then select Open">${options}</select><button id="sndArchiveNext" title="Next connected SND" aria-label="Next SND" data-ikm-action-icon="▶"><span data-ikm-action-label>Next SND</span></button></div><div class="snd-archive-actions" role="toolbar" aria-label="Sound file actions"><button id="sndArchiveOpen" title="Open the selected connected SND in this viewer group" aria-label="Open SND" data-ikm-action-icon="↗"><span data-ikm-action-label>Open SND</span></button><button id="addProfileArchive" title="Add a shared, character FX, language voice, custom voice, or legacy SND to the portable profile" aria-label="Add SND" data-ikm-action-icon="＋"><span data-ikm-action-label>Add SND</span></button></div><div id="sndArchiveStatus" class="muted" role="status" aria-live="polite">${escapeHtml(current.label)} · ${archives.indexOf(current)+1} / ${archives.length}</div></section>`;
}

function soundFileFilterHtml(model) {
  const archives = Array.isArray(model.profile?.archives) ? model.profile.archives.filter(item => item.exists) : [], current = archives.find(item => item.current), currentName = current?.basename || model.basename;
  const options = archives.map(item => `<option value="archive:${escapeHtml(item.id)}">${escapeHtml((item.basename || item.snd || item.id) + ' · ' + item.role + (item.language ? ' · ' + item.language : ''))}</option>`).join('');
  return `<label class="muted">Sound file<select id="soundFileFilter" style="display:block;width:100%;margin:4px 0 7px" title="Show the current archive, every sound from all connected profile archives, or one configured file"><option value="current">Current file · ${escapeHtml(currentName)}</option><option value="all">All connected files</option>${options}</select></label>`;
}

async function chooseSndBatchScope(archive, request = {}, title = 'Choose SND sound scope') {
  const scopeSnapshot = sndBatchScope.snapshot(archive, archive.filename);
  const marked = Array.isArray(request.marked) ? request.marked : [];
  const visible = Array.isArray(request.visibleIndices) ? request.visibleIndices : [];
  while (true) {
    const workSets = assetWorkSets?.read('snd-sound', archive.filename) || [];
    const currentWorkSets = workSets.filter(item => item.fingerprint === scopeSnapshot.fingerprint);
    const staleWorkSets = workSets.length - currentWorkSets.length;
    const current = archive.entries[Number(request.index)];
    const choices = [
      ...(current ? [{ label: `Current sound (${current.identity})`, mode: 'current' }] : []),
      ...(marked.length ? [{ label: `Marked sounds (${marked.length})`, description: 'The current green-marked selection.', mode: 'marked' }] : []),
      ...(visible.length ? [{ label: `Visible / filtered sounds (${visible.length})`, description: 'Exactly the sound rows visible when this action was opened.', mode: 'visible' }] : []),
      ...(Number.isInteger(Number(request.group)) ? [{ label: `Current group (${request.group})`, mode: 'group' }] : []),
      { label: 'Numeric archive range…', description: 'Choose inclusive physical positions after reviewing the bounds.', mode: 'range' },
      ...(currentWorkSets.length ? [{ label: `Saved work set… (${currentWorkSets.length})`, description: staleWorkSets ? `${staleWorkSets} older set(s) are blocked until recreated.` : 'Reusable named selection for this exact SND version.', mode: 'work-set' }] : []),
      ...(marked.length || visible.length ? [{ label: '$(save) Save selection as work set…', description: 'Saved for this project and this exact archive version.', mode: 'save-work-set' }] : []),
      { label: `All sounds (${archive.entries.length})`, mode: 'all' }
    ];
    const picked = await vscode.window.showQuickPick(choices, { title, placeHolder: 'The host resolves this scope again before changing the reviewed build manifest.' });
    if (!picked) return null;
    if (picked.mode === 'save-work-set') {
      const source = await vscode.window.showQuickPick([
        ...(marked.length ? [{ label: `Marked sounds (${marked.length})`, indices: marked }] : []),
        ...(visible.length ? [{ label: `Visible / filtered sounds (${visible.length})`, indices: visible }] : [])
      ], { title: 'Save which selection as a work set?' });
      if (!source) continue;
      const name = await vscode.window.showInputBox({ title: 'Name this SND work set', prompt: 'Use a short purpose such as Voice lines or Hit sounds.', validateInput: value => String(value).trim() ? undefined : 'Enter a name.' });
      if (name === undefined) continue;
      const item = sndBatchScope.createWorkSet(scopeSnapshot, name, source.indices);
      await assetWorkSets.upsert('snd-sound', archive.filename, item);
      vscode.window.showInformationMessage(`Saved SND work set “${item.name}” for this exact archive version.`);
      continue;
    }
    const scopeRequest = { mode: picked.mode, fingerprint: scopeSnapshot.fingerprint, currentIndex: Number(request.index), markedIndices: marked, visibleIndices: visible, group: Number(request.group) };
    if (picked.mode === 'range') {
      const currentIndex = Number.isInteger(Number(request.index)) ? Number(request.index) : 0;
      const value = await vscode.window.showInputBox({ title: 'Inclusive archive position range', prompt: `Enter first-last within 0-${archive.entries.length - 1}.`, value: `${currentIndex}-${currentIndex}`, validateInput: input => /^\s*\d+\s*-\s*\d+\s*$/.test(input) ? undefined : 'Use first-last, for example 20-35.' });
      if (value === undefined) continue;
      const match = /^\s*(\d+)\s*-\s*(\d+)\s*$/.exec(value); scopeRequest.first = Number(match[1]); scopeRequest.last = Number(match[2]);
    }
    if (picked.mode === 'work-set') {
      const item = await vscode.window.showQuickPick(currentWorkSets.map(value => ({ label: value.name, description: `${value.entryIds.length} sound(s)`, id: value.id })), { title: 'Choose a saved SND work set' });
      if (!item) continue; scopeRequest.workSetId = item.id;
    }
    try { return sndBatchScope.resolveScope(scopeSnapshot, scopeRequest, workSets); }
    catch (error) { await vscode.window.showErrorMessage(`SND scope is not safe to apply: ${error.message}`); }
  }
}

const SND_PREVIOUS_BUTTON = '<button id="previous" data-ikm-action-icon="◀" aria-label="Previous sound" title="Previous sound">';

function viewerHtml(model) {
  const resourceSources=String(model.resourceSource||"'self'").trim().split(/\s+/),mediaSource=resourceSources.every(source=>source==="'self'"||/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/[^\s;\"'<>]+$/.test(source))?' '+resourceSources.join(' '):'';
  model = { ...model, experience: model.experience || workspaceExperience('snd', 'learning') };
  const token = nonce(), initial = JSON.stringify(model).replace(/</g, '\\u003c'), mutation = model.mutation || { backups: true, history: true };
  const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; media-src data:${mediaSource}; style-src 'nonce-${token}'; style-src-attr 'unsafe-inline'; script-src 'nonce-${token}';"><style nonce="${token}">
  *{box-sizing:border-box}body{margin:0;height:100vh;overflow:hidden;background:var(--vscode-editor-background);color:var(--vscode-foreground);font-family:var(--vscode-font-family)}button,input,select{background:var(--vscode-input-background);color:var(--vscode-input-foreground);border:1px solid var(--vscode-input-border);padding:6px}button{cursor:pointer}.header{height:64px;border-bottom:1px solid var(--vscode-panel-border);display:flex;align-items:center;gap:7px;padding:8px 12px}.spacer{flex:1}.muted{color:var(--vscode-descriptionForeground);font-size:12px}.workspace{height:calc(100vh - 64px);display:grid;grid-template-columns:220px 300px minmax(420px,1fr) 340px;overflow:auto}.rail{overflow:auto;padding:10px}.rail+.rail,.center,.right{border-left:1px solid var(--vscode-panel-border)}.center{padding:14px;overflow:auto}.group,.entry{display:block;width:100%;border:0;background:transparent;color:inherit;text-align:left;padding:7px}.group:hover,.entry:hover{background:var(--vscode-list-hoverBackground)}.selected{background:var(--vscode-list-activeSelectionBackground)!important;color:var(--vscode-list-activeSelectionForeground)!important}.marked{box-shadow:inset 3px 0 var(--vscode-charts-green)}input.search{width:100%;margin-bottom:8px}.toolbar{display:flex;gap:6px;flex-wrap:wrap;align-items:center}.wave{width:100%;height:180px;background:#202020;border:1px solid var(--vscode-panel-border);margin:14px 0}.details{display:grid;grid-template-columns:max-content 1fr;gap:6px 14px}.details dt{font-weight:700}.details dd{margin:0}.panel{border-top:1px solid var(--vscode-panel-border);padding-top:10px;margin-top:12px}.issue{padding:6px;border-left:3px solid var(--vscode-editorWarning-foreground);margin:5px 0}.error{border-left-color:var(--vscode-errorForeground)}audio{width:100%;margin:8px 0}.right{overflow:auto;padding:10px}.action{display:block;width:100%;margin:5px 0;text-align:left}.badge{border:1px solid currentColor;border-radius:10px;padding:2px 7px;font-size:11px}@media(max-width:1100px){.workspace{grid-template-columns:180px 230px minmax(360px,1fr) 300px}.header{overflow:auto}}
body{display:flex;flex-direction:column}.header{height:auto;min-height:64px;flex:none;flex-wrap:wrap}.workspace{height:auto;flex:1;min-height:0;grid-template-columns:minmax(140px,220px) minmax(170px,300px) minmax(260px,1fr) minmax(240px,340px)}.rail,.center{min-width:0}.details{grid-template-columns:minmax(0,1fr) minmax(0,2fr)}.details dd{overflow-wrap:anywhere}.rail input,.rail select,.rail button{max-width:100%;min-width:0;white-space:normal;overflow-wrap:anywhere}
.compact-section-nav{display:none}
@media(max-width:1000px){.workspace{grid-template-columns:minmax(140px,1fr) minmax(170px,2fr);grid-template-rows:250px auto auto;align-content:start}.center{grid-column:1 / -1;grid-row:2;overflow:visible}.right{grid-column:1 / -1;grid-row:3;overflow:visible}}
@media(max-width:650px){.workspace{display:block;overflow:auto;scroll-behavior:smooth}.compact-section-nav{display:flex;position:sticky;top:0;z-index:8;gap:4px;padding:6px;background:var(--vscode-editor-background);border-bottom:1px solid var(--vscode-panel-border);overflow-x:auto}.compact-section-nav button{flex:0 0 auto}.workspace>.rail{height:min(42vh,280px);min-height:150px;overflow:auto;border-left:0;border-bottom:1px solid var(--vscode-panel-border)}.workspace>.center,.workspace>.right{min-height:55vh;overflow:visible;border-left:0;border-bottom:1px solid var(--vscode-panel-border)}.details{grid-template-columns:minmax(0,1fr)}.header{padding:7px}.header>.spacer{display:none}.header>label{max-width:100%}}
  ${require('./viewer_appearance_preferences').css(require('./viewer_appearance_preferences').read(vscode,'snd',model.filename))}</style></head><body>
  <div class="header"><div><b>${escapeHtml(model.basename)}</b><div class="muted">SND ${escapeHtml(model.version)} · ${model.entries.length} sounds · manifest/profile direct save · backups ${mutation.backups ? 'on' : 'off'} · history ${mutation.history ? 'on' : 'off'}</div></div><span class="badge" title="Change this with IKEMEN: Configure Expanded / Compact Explanations">${escapeHtml(model.experience.label)}</span><button id="sndReturnToStage" title="Return to the exact retained Stage" ${model.stageReturnAvailable?'': 'hidden'} aria-label="Return to Stage" data-ikm-action-icon="↩"><span data-ikm-action-label>Return to Stage</span></button><button id="saveSndAs" title="Save a copy of the focused SND file under a new name">Save SND As</button><span class="spacer"></span><button id="previous" data-ikm-action-icon="◀" aria-label="Previous sound" title="Previous sound"><span data-ikm-action-label>◀ Previous</span></button><button id="next" data-ikm-action-icon="▶" aria-label="Next sound" title="Next sound"><span data-ikm-action-label>Next ▶</span></button><button id="stop" data-ikm-action-icon="■" aria-label="Stop playback" title="Stop playback"><span data-ikm-action-label>Stop</span></button><label><input id="loop" type="checkbox"> Loop</label><label>Volume <input id="volume" type="range" min="0" max="100" value="80"></label></div>
  <div class="workspace"><aside class="rail"><b>Groups</b><input id="groupSearch" class="search" placeholder="Filter groups" aria-label="Filter sound groups"><div id="groups" role="listbox" aria-label="Sound groups"></div></aside><aside class="rail"><b>Sounds</b><input id="soundSearch" class="search" placeholder="Group,index or name" aria-label="Filter sounds by group, index, or name"><div class="toolbar"><button id="markVisibleSounds" title="Mark every sound currently shown by the filters">Mark Visible</button><button id="clearSoundMarks" title="Clear the sound batch selection">Clear</button></div><div id="soundSelectionStatus" class="muted">0 sounds marked</div><label class="muted"><input id="markedOnly" type="checkbox"> Marked only</label><div id="entries" role="listbox" aria-label="Sounds" data-vscode-context='{"webviewSection":"sndEntries"}'></div></aside><main class="center"><details ${model.experience.guidanceOpen ? 'open' : ''}><summary><b>What am I editing?</b></summary><p class="muted"><b>${escapeHtml(model.experience.title)}.</b> ${escapeHtml(model.experience.guidance)}</p></details><h2 id="title">Choose a sound</h2><canvas id="wave" class="wave"></canvas><audio id="audio" controls preload="metadata" aria-label="Selected sound audio preview"></audio><dl id="details" class="details" aria-label="Selected sound details"></dl><div class="toolbar"><button id="mark">Mark</button><button id="nameEvent">Name Event…</button><button id="export">Export WAV…</button><button id="exportMarked">Export Marked…</button><button id="openEditor">Open Audio Editor</button><button id="copyCall">Copy PlaySnd Call</button></div><section class="panel" aria-label="Archive diagnostics"><b>Archive diagnostics</b><div id="issues" role="status" aria-live="polite"></div></section></main><aside class="right"><h3>Sound profile</h3><div id="profile" role="status" aria-live="polite"></div><button id="openProfile" class="action">Open or Create Profile…</button><button id="assignArchive" class="action">Assign Loaded SND to Profile…</button><button id="generateFx" class="action">Generate This CommonFX DEF…</button><button id="generateAllFx" class="action">Generate All CommonFX DEFs…</button><button id="copyDefLine" class="action">Copy Character DEF fx Line</button><button id="auditContract" class="action">Audit Split Archive Contract</button><h3>Build and editing</h3><button id="createBuild" class="action">Create Build Workspace from SND…</button><button id="openManifest" class="action">Open Build Manifest…</button><button id="rebuild" class="action">Rebuild with SndMaker…</button><button id="replace" class="action">Replace Selected Source…</button><button id="add" class="action">Add WAV Source…</button><button id="delete" class="action">Remove from Build Manifest…</button><h3>Tools</h3><button id="chooseEditor" class="action">Choose Audio Editor…</button><button id="scanReferences" class="action">Scan Character Sound References</button><p class="muted" data-ikm-help="Manifest workflow help">Structural changes update a reviewed SndMaker manifest; the loaded SND is not rewritten in place. A combined fallback archive is not generated.</p></aside></div>
  <script nonce="${token}">const vscode=acquireVsCodeApi(),model=${initial},stored=vscode.getState()||{},saved=stored.filename===model.filename?stored:(model.retainedState||{});let group=Number.isInteger(saved.group)?saved.group:(model.groups[0]||{}).group,selected=null,marked=new Set(saved.marked||[]),peaks=[],sndAuditionAllowed=true,soundRequestId=0,loadedSoundRequest=0,highlightedSound=null,pendingOrganizerWaveFocus=0;document.getElementById('sndReturnToStage').onclick=()=>{sndAuditionAllowed=false;const player=document.getElementById('audio');player.pause();player.currentTime=0;vscode.postMessage({type:'sndReturnToStage'})};window.addEventListener('message',event=>{if(event.data?.type==='stageSndReturnState')document.getElementById('sndReturnToStage').hidden=!event.data.available});const audio=document.getElementById('audio'),canvas=document.getElementById('wave'),ctx=canvas.getContext('2d');function save(){const state={filename:model.filename,archiveFingerprint:model.archiveFingerprint,group,selected:selected&&selected.archiveIndex,marked:[...marked],groupSearch:document.getElementById('groupSearch').value,soundSearch:document.getElementById('soundSearch').value,markedOnly:document.getElementById('markedOnly').checked,volume:Number(document.getElementById('volume').value),loop:document.getElementById('loop').checked,sessionOwnerDefs:model.sessionOwnerDefs||[],sessionOwnershipVersion:1};vscode.setState(state);vscode.postMessage({type:'sndRetainedState',generation:model.generation,sourceFingerprint:model.sourceFingerprint,state})}function renderGroups(){const root=document.getElementById('groups'),q=document.getElementById('groupSearch').value.trim().toLowerCase();root.textContent='';for(const item of model.groups){if(q&&!String(item.group).includes(q))continue;const b=document.createElement('button');b.className='group'+(item.group===group?' selected':'');b.textContent=item.group+' · '+item.count;b.onclick=()=>{group=item.group;selected=null;renderGroups();renderEntries();save()};root.append(b)}}function matches(e,q){return !q||(e.identity+' '+(e.name||'')).toLowerCase().includes(q)}function renderEntries(){const root=document.getElementById('entries'),q=document.getElementById('soundSearch').value.trim().toLowerCase(),only=document.getElementById('markedOnly').checked;root.textContent='';for(const e of model.entries){if(e.group!==group||!matches(e,q)||(only&&!marked.has(e.archiveIndex)))continue;const b=document.createElement('button');b.className='entry'+(selected&&selected.archiveIndex===e.archiveIndex?' selected':'')+(marked.has(e.archiveIndex)?' marked':'');b.textContent=(marked.has(e.archiveIndex)?'✓ ':'')+e.identity+(e.name?' · '+e.name:'');b.onclick=()=>select(e);root.append(b)}}function beginSoundAudition(e){
    sndAuditionAllowed=true;
    soundRequestId++;
    pendingOrganizerWaveFocus=0;
    loadedSoundRequest=0;
    highlightedSound=e.archiveIndex;
    audio.pause();
    audio.currentTime=0;
    if(audio.hasAttribute('src')){audio.removeAttribute('src');audio.load()}
    peaks=[];
  }
  function soundReady(){return !!selected&&soundRequestId!==0&&loadedSoundRequest===soundRequestId&&!!audio.getAttribute('src')}
  function playCurrentSound(){if(soundReady())audio.play().catch(()=>{})}
  function fmt(n,d=2){return Number.isFinite(Number(n))?Number(n).toFixed(d):'—'}function renderSoundHeading(e){document.getElementById('title').textContent=e.identity+(e.name?' · '+e.name:'')}function select(e){beginSoundAudition(e);selected=e;renderSoundHeading(e);document.getElementById('details').innerHTML='<dt>Archive position</dt><dd>'+e.archiveIndex+'</dd><dt>Duration</dt><dd>'+fmt(e.durationSeconds,3)+' sec</dd><dt>Format</dt><dd>'+(e.valid?(e.sampleRate+' Hz · '+e.channels+' channel(s) · '+e.bitsPerSample+'-bit · '+(e.encodingLabel||('format '+e.format))+(e.auditionNote?' · '+e.auditionNote:'')):'Unreadable WAV')+'</dd><dt>Stored size</dt><dd>'+e.dataSize+' bytes</dd><dt>Duplicate</dt><dd>'+(e.duplicateOf===null?'No':'Archive position '+e.duplicateOf)+'</dd>';renderEntries();vscode.postMessage({type:'sound',index:e.archiveIndex,requestId:soundRequestId,generation:model.generation,sourceFingerprint:model.sourceFingerprint});save()}function draw(){const ratio=devicePixelRatio||1,w=canvas.clientWidth,h=canvas.clientHeight;canvas.width=Math.max(1,Math.round(w*ratio));canvas.height=Math.max(1,Math.round(h*ratio));ctx.setTransform(ratio,0,0,ratio,0,0);ctx.clearRect(0,0,w,h);ctx.strokeStyle='#50c8ff';ctx.beginPath();const mid=h/2;if(!peaks.length){ctx.moveTo(0,mid);ctx.lineTo(w,mid)}else peaks.forEach((p,i)=>{const x=i*w/Math.max(1,peaks.length-1),amp=p*(h*.46);ctx.moveTo(x,mid-amp);ctx.lineTo(x,mid+amp)});ctx.stroke()}function move(amount){if(!selected)return;const list=model.entries.filter(e=>e.group===group),at=list.findIndex(e=>e.archiveIndex===selected.archiveIndex),next=list[at+amount];if(next)select(next)}function renderProfile(){const p=model.profile,root=document.getElementById('profile');if(!p||!p.filename){root.innerHTML='<p class="muted">No profile found. The SND remains viewable; create a profile to enable split-archive validation and native CommonFX generation.</p>';return}if(!p.characterId){root.innerHTML='<p class="issue error">Profile could not be read.</p><p class="muted">'+(p.validation.errors||[]).join('<br>')+'</p>';return}const d=p.definition;root.innerHTML='<p><span class="badge">'+p.characterId+'</span></p><p><b>Archive:</b> '+(d?d.id+' · '+d.role:'Not assigned in profile')+'</p><p><b>Prefix:</b> '+(d&&d.prefix||'—')+'</p><p><b>Profile:</b><br><span class="muted">'+p.displayFilename+'</span></p>'+[...(p.validation.errors||[]),...(p.validation.warnings||[])].map(x=>'<div class="issue">'+x+'</div>').join('')}window.addEventListener('message',event=>{const m=event.data;if(m.type==='soundData'&&m.generation===model.generation&&m.sourceFingerprint===model.sourceFingerprint&&selected&&m.index===selected.archiveIndex&&m.requestId===soundRequestId&&loadedSoundRequest!==soundRequestId){loadedSoundRequest=soundRequestId;if(m.dataUri)audio.src=m.dataUri;audio.playbackRate=audio.defaultPlaybackRate;audio.volume=Number(document.getElementById('volume').value)/100;audio.loop=document.getElementById('loop').checked;peaks=m.peaks||[];draw();if(sndAuditionAllowed)playCurrentSound()}if(m.type==='modelUpdate')location.reload()});document.getElementById('groupSearch').value=String(saved.groupSearch||'');document.getElementById('soundSearch').value=String(saved.soundSearch||'');document.getElementById('markedOnly').checked=!!saved.markedOnly;document.getElementById('groupSearch').oninput=()=>{renderGroups();save()};document.getElementById('soundSearch').oninput=()=>{renderEntries();save()};document.getElementById('markedOnly').onchange=()=>{renderEntries();save()};document.getElementById('previous').onclick=()=>move(-1);document.getElementById('next').onclick=()=>move(1);document.getElementById('stop').onclick=()=>{sndAuditionAllowed=false;audio.pause();audio.currentTime=0};document.getElementById('loop').checked=!!saved.loop;document.getElementById('loop').onchange=e=>{audio.loop=e.target.checked;save()};document.getElementById('volume').value=Number.isFinite(saved.volume)?saved.volume:80;document.getElementById('volume').oninput=e=>{audio.volume=Number(e.target.value)/100;save()};document.getElementById('mark').onclick=()=>{if(!selected)return;if(marked.has(selected.archiveIndex))marked.delete(selected.archiveIndex);else marked.add(selected.archiveIndex);renderEntries();save()};for(const id of ['nameEvent','export','exportMarked','openEditor','copyCall','openProfile','assignArchive','generateFx','generateAllFx','copyDefLine','auditContract','createBuild','openManifest','rebuild','replace','add','delete','chooseEditor','scanReferences'])document.getElementById(id).onclick=()=>vscode.postMessage({type:id,index:selected&&selected.archiveIndex,marked:[...marked],...(id==='add'?{generation:model.generation,sourceFingerprint:model.sourceFingerprint}:{})});new ResizeObserver(draw).observe(canvas);renderGroups();renderEntries();renderProfile();document.getElementById('issues').innerHTML=model.issues.length?model.issues.map(x=>'<div class="issue">'+x+'</div>').join(''):'<p class="muted">No structural SND issues detected.</p>';const restored=model.entries.find(e=>e.archiveIndex===saved.selected);if(restored){group=restored.group;select(restored)}draw();window.addEventListener('message',event=>{if(event.data.type==='navigateReference'){const ref=event.data.reference;const item=model.entries.find(s=>s.group===ref.group&&s.index===ref.number);if(item){group=item.group;renderGroups();select(item)}}});vscode.postMessage({type:'viewerNavigationReady'});</script></body></html>`;
  return page
    .replace("window.addEventListener('message',event=>{const m=event.data;if(m.type==='soundData'", "document.getElementById('saveSndAs').onclick=()=>vscode.postMessage(model.transfer?{type:'saveSndAs'}:{type:'saveSndAs',generation:model.generation,sourceFingerprint:model.sourceFingerprint,binding:connectedSndBinding});window.addEventListener('message',event=>{const m=event.data;if(m.type==='ikemenFileSaveAs')document.getElementById('saveSndAs').click();if(m.type==='soundData'")
    .replace('<div class="workspace"><aside class="rail">', '<div class="workspace"><nav class="compact-section-nav" aria-label="SND workspace sections"><button data-compact-section="organizePane">Organize</button><button data-compact-section="soundsPane">Sounds</button><button data-compact-section="previewPane">Preview</button><button data-compact-section="toolsPane">Tools</button></nav><aside id="organizePane" class="rail">')
    .replace('</div></aside><aside class="rail"><b>Sounds</b>', '</div></aside><aside id="soundsPane" class="rail"><b>Sounds</b>')
    .replace('</label><div id="entries" role="listbox" aria-label="Sounds" data-vscode-context=\'{"webviewSection":"sndEntries"}\'></div></aside><main class="center">', '</label><div id="entries" role="listbox" aria-label="Sounds" data-vscode-context=\'{"webviewSection":"sndEntries"}\'></div></aside><main id="previewPane" class="center">')
    .replace('<aside id="soundsPane" class="rail"><b>Sounds</b><input id="soundSearch"', `<aside id="soundsPane" class="rail"><b>Sounds</b>${soundFileFilterHtml(model)}<input id="soundSearch"`)
    .replace('</section></main><aside class="right">', '</section></main><aside id="toolsPane" class="right">')
    .replace('</p></details><h2 id="title">', `</p>${workflowHtml(workflowFor('snd', { entries: model.entries.length, profile: model.profile }))}</details>${taskRecipesHtml('snd', model.experience)}${advancedActionBarHtml('snd', model.experience)}<h2 id="title">`)
    .replace('<span class="spacer"></span>'+SND_PREVIOUS_BUTTON, `${launchControlsHtml('snd', { roster: false, sndWorkspaces: !model.transfer, sndWaveformMenu: !model.transfer, sndGroupMenu: !model.transfer, sndFileCopy: !model.transfer })}<span class="spacer"></span>${SND_PREVIOUS_BUTTON}`)
    .replace("window.addEventListener('message',event=>{if(event.data.type==='navigateReference'){const ref=event.data.reference;const item=model.entries.find(s=>s.group===ref.group&&s.index===ref.number);if(item){group=item.group;renderGroups();select(item)}}})", "window.addEventListener('message',event=>{if(event.data.type==='navigateReference'){const ref=event.data.reference,matches=model.entries.filter(item=>item.group===ref.group&&item.index===ref.number),item=Number.isInteger(ref.archiveIndex)?matches.find(item=>item.archiveIndex===ref.archiveIndex):(selected&&matches.some(item=>item.archiveIndex===selected.archiveIndex)?selected:(matches.length===1?matches[0]:null));if(item){group=item.group;renderGroups();select(item)}else if(event.data.origin!=='assetWorkspaceResume')document.getElementById('title').textContent=matches.length>1?'That sound identity occurs '+matches.length+' times. Choose the exact archive entry.':'That sound reference is stale.'}})")
    .replace('</script></body>', `const originReturn=document.getElementById('sndReturnToStage'),originHost=document.getElementById('organizePane');if(originReturn?.parentElement?.classList.contains('header')&&originHost)originHost.prepend(originReturn);for(const button of document.querySelectorAll('[data-compact-section]'))button.onclick=()=>document.getElementById(button.dataset.compactSection)?.scrollIntoView({block:'start'});globalThis.ikemenCanLeaveAsset=()=>true;globalThis.ikemenCanRestoreNavigation=ref=>{const matches=model.entries.filter(item=>item.group===ref.group&&item.index===ref.number);return Number.isInteger(ref.archiveIndex)?matches.some(item=>item.archiveIndex===ref.archiveIndex):(matches.length===1||(selected&&matches.some(item=>item.archiveIndex===selected.archiveIndex)))};globalThis.ikemenNavigationSelection=()=>selected?({archiveIndex:selected.archiveIndex,group:selected.group,number:selected.index}):undefined;${launchControlsClientScript()}${workflowClientScript()}save();${require('./asset_workspace').clientScript()}</script></body>`)
    .replace(/<style(?![^>]*\bnonce\s*=)(?=[\s>])/gi, `<style nonce="${token}"`);
}

function organizedViewerHtml(model) {
  const transfer=model.transfer;
  const header = transfer ? null : require('./snd_header');
  const utilityStrip = transfer ? null : require('./utility_strip');
  const statusRow = transfer ? null : require('./snd_viewer_status');
  const soundTools = transfer ? null : require('./snd_sound_tools');
  const waveformCenter = transfer ? null : require('./snd_waveform_center');
  const sampleSelection = transfer ? null : require('./snd_waveform_selection');
  const waveNavigation = transfer ? null : require('./snd_waveform_navigation');
  const waveMenu = transfer ? null : require('./snd_waveform_menu');
  const leftSound = transfer ? null : require('./snd_left_sound');
  const leftFolds = transfer ? null : require('./snd_left_folds');
  const bottomList = transfer ? null : require('./snd_bottom_list');
  const bodyStyle = transfer ? '' : require('./snd_viewer_body_style').STYLE + require('./snd_import_prompt').styles();
  const projectExplorer = !transfer && model.headerDestinations?.projectExplorer ? require('./viewer_project_explorer') : null;
  return viewerHtml(model)
    .replace('</style></head>', () => (header?.STYLE || '') + '</style></head>')
    .replace('</style></head>', () => (soundTools?.STYLE || '') + (soundTools?require('./snd_pane_binding').styles:'') + (waveformCenter?.STYLE || '') + (sampleSelection?.STYLE || '') + (waveNavigation?.STYLE || '') + (waveMenu?.STYLE || '') + (leftSound?.STYLE || '') + (leftFolds?.STYLE || '') + (bottomList?.STYLE || '') + '</style></head>')
    .replace('</style></head>', () => bodyStyle + (utilityStrip?.styles() || '') + (statusRow?.styles() || '') + (projectExplorer?.style() || '') + '</style></head>')
    .replace(/<script nonce=/, statusRow ? statusRow.html() + '<script nonce=' : '<script nonce=')
    .replace('<body>', soundTools ? '<body data-snd-docked-tools data-snd-waveform-center>' : '<body>')
    .replace('vscode.setState(state);', soundTools ? 'vscode.setState({...vscode.getState(),...state});document.dispatchEvent(new Event("ikemakerSndSelectionChanged"));' : 'vscode.setState(state);')
    .replace("globalThis.ikemenCanLeaveAsset=()=>true;", (original) => original + (header?.clientScript(model.headerDestinations) || ''))
    .replace('<div class="header"><div><b>', `<div class="header"><div><b>${transfer?`<span id="sndTransferRole">TRANSFER ${escapeHtml(transfer.role.toUpperCase())}</span> · `:''}`)
    .replace('<span class="spacer"></span>'+SND_PREVIOUS_BUTTON, `${transfer?`<section class="toolbar" aria-label="SND Transfer"><button data-transfer-command="snd.quickTransfer">Quick Transfer…</button><button data-transfer-command="snd.transfer.swapSides">Swap Sides</button><button data-transfer-command="snd.transfer.changeSource">Change Source</button><button data-transfer-command="snd.transfer.changeDestination">Change Destination</button><button data-transfer-command="snd.transfer.openBrowser">Open Browser</button><button data-transfer-source-only data-transfer-command="snd.transfer.copySelected"${transfer.role==='source'?'':' hidden'}>Copy Selected</button><button data-transfer-command="snd.transfer.exit">Exit Transfer</button></section>`:'<button data-transfer-command="snd.quickTransfer">Quick Transfer…</button><button data-transfer-command="snd.openTransferMode">Transfer…</button>'}<span class="spacer"></span>${SND_PREVIOUS_BUTTON}`)
    .replace('</style></head>', '.snd-quick-nav{border:1px solid var(--vscode-panel-border);padding:8px;margin:8px 0 10px}.snd-position-row{display:flex;align-items:center;gap:5px}.snd-position-row input[type=range]{flex:1;min-width:0;padding:0}.snd-quick-nav input[type=range]{width:100%;padding:0}.snd-quick-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}.snd-quick-grid label{font-size:11px;color:var(--vscode-descriptionForeground)}.snd-quick-grid input{display:block;width:100%;margin-top:3px}.snd-quick-status{display:flex;justify-content:space-between;gap:6px;font-size:11px;color:var(--vscode-descriptionForeground);margin-bottom:4px}.snd-primary-actions,.snd-transport{border:1px solid var(--vscode-panel-border);padding:8px;margin:8px 0}.snd-primary-actions{display:flex;align-items:center;gap:4px;flex-wrap:wrap}html[data-ikm-action-labels="icons"] :is(.snd-primary-actions,.snd-archive-row,.snd-archive-actions) button{box-sizing:border-box;width:28px!important;height:28px!important;min-width:28px!important;max-width:28px!important;padding:0!important;display:inline-grid;place-items:center;line-height:1}.snd-primary-actions .snd-create{border-color:var(--vscode-charts-green)}.snd-primary-actions .snd-remove{border-color:var(--vscode-charts-red)}.snd-primary-actions .snd-change{border-color:var(--vscode-charts-yellow)}.snd-primary-actions .snd-export{border-color:var(--vscode-charts-blue)}.snd-primary-actions .snd-playback{border-color:var(--vscode-charts-purple)}.snd-transport-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.snd-transport input[type=range]{flex:1;min-width:150px;padding:0}.snd-transport-readout{font-variant-numeric:tabular-nums;min-width:118px}.snd-range-readout{color:var(--vscode-descriptionForeground);font-size:11px}.snd-transport-options{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.wave{height:clamp(180px,30vh,300px)}.wave:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}audio{display:none}#previous,#next,#stop{display:none!important}#toolsPane>button.action:not(#copySoundBridge),#toolsPane>h3:not(#sndProfileHeading):not(#sndBridgeHeading){display:none!important}.snd-help-dialog{width:min(820px,92vw);max-height:82vh}.snd-help-dialog>.viewer-toolbar-dialog-actions{position:sticky;bottom:0;background:var(--vscode-editor-background);padding-top:8px}html{height:auto;min-height:100%}body{display:block;height:auto!important;min-height:100vh;overflow-x:hidden!important;overflow-y:auto!important}.workspace{height:auto!important;min-height:0!important;overflow:visible!important;align-items:start}.workspace>.rail,.workspace>.center,.workspace>.right{height:auto!important;max-height:none!important;overflow:visible!important}.compact-section-nav{position:sticky;top:0;z-index:8}@media(max-width:650px){.workspace>.rail,.workspace>.center,.workspace>.right{height:auto!important;min-height:0!important;overflow:visible!important}}</style></head>')
    .replace('</style></head>', '.snd-wave-tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding-bottom:7px;margin-bottom:7px;border-bottom:1px solid var(--vscode-panel-border)}.snd-wave-tools button{min-width:36px}.snd-archive-switcher{border:1px solid var(--vscode-panel-border);padding:8px;margin:8px 0}.snd-archive-row{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:4px;margin:6px 0;align-items:center}.snd-archive-row select{min-width:0}.snd-archive-actions{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px}.snd-primary-actions{display:flex;align-items:center;gap:4px;flex-wrap:wrap;border:1px solid var(--vscode-panel-border);padding:8px;margin:8px 0}.workspace{grid-template-columns:minmax(240px,310px) minmax(420px,1fr) minmax(280px,360px)!important;grid-template-rows:auto!important}.workspace>#organizePane{grid-column:1!important;grid-row:1!important}.workspace>#previewPane{grid-column:2!important;grid-row:1!important}.workspace>#toolsPane{grid-column:3!important;grid-row:1!important}#toolsPane>#soundsPane{border-left:0;border-top:1px solid var(--vscode-panel-border);padding:12px 0 0;margin-top:14px}@media(max-width:900px){.workspace{display:block!important}.workspace>#organizePane,.workspace>#previewPane,.workspace>#toolsPane{display:block;grid-column:auto!important;grid-row:auto!important;border-left:0;border-bottom:1px solid var(--vscode-panel-border)}}</style></head>')
    .replace('</style>', '.workspace:has(#organizePane #soundsPane){grid-template-columns:minmax(190px,285px) minmax(260px,1fr) minmax(240px,340px)}#organizePane #soundsPane{padding:3px 0 9px;border:0;min-width:0;height:auto;overflow:visible}.snd-organizer-extra{margin:5px 0}.snd-organizer-extra summary{cursor:pointer}#entries .entry[aria-selected="true"]{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}#entries .entry[aria-selected="true"]:not(.selected){background:var(--vscode-list-hoverBackground)}#sndActivateSound{margin:4px 0}</style>')
    .replace('<h3>Sound profile</h3>', '<h3 id="sndProfileHeading" title="A portable map of archive roles, prefixes, named events, generated CommonFX files, and the reviewed SndMaker manifest">Sound profile</h3>')
    .replace('<canvas id="wave" class="wave"></canvas><audio id="audio" controls preload="metadata" aria-label="Selected sound audio preview"></audio>', '<section class="snd-transport" aria-label="Sound transport and waveform tools"><div class="snd-wave-tools" role="toolbar" aria-label="Waveform view"><button id="sndWaveFit" title="Fit the complete sound in the waveform" aria-label="Fit waveform" data-ikm-action-icon="↔"><span data-ikm-action-label>Fit waveform</span></button><button id="sndWaveZoomOut" title="Show more time in the waveform" aria-label="Zoom waveform out" data-ikm-action-icon="−"><span data-ikm-action-label>Zoom waveform out</span></button><button id="sndWaveZoomIn" title="Magnify the waveform horizontally" aria-label="Zoom waveform in" data-ikm-action-icon="+"><span data-ikm-action-label>Zoom waveform in</span></button><button id="sndWavePanLeft" title="Pan the magnified waveform earlier" aria-label="Pan waveform left" data-ikm-action-icon="←"><span data-ikm-action-label>Pan waveform left</span></button><button id="sndWavePanRight" title="Pan the magnified waveform later" aria-label="Pan waveform right" data-ikm-action-icon="→"><span data-ikm-action-label>Pan waveform right</span></button><button id="sndWaveAmplitudeDown" title="Reduce waveform height without changing audio volume" aria-label="Decrease waveform height" data-ikm-action-icon="↕−"><span data-ikm-action-label>Decrease waveform height</span></button><button id="sndWaveAmplitudeUp" title="Increase waveform height without changing audio volume" aria-label="Increase waveform height" data-ikm-action-icon="↕+"><span data-ikm-action-label>Increase waveform height</span></button><button id="sndWaveFitSelection" title="Magnify the current A–B selection">Fit A–B</button>'+(transfer?'':sndWaveformActions.html())+'</div><div class="snd-transport-row"><button id="sndSeekBack" title="Seek back one second · J" aria-label="Back 1 second" data-ikm-action-icon="−1s"><span data-ikm-action-label>Back 1 second</span></button><button id="sndPlayPause" title="Play or pause the selected sound · Space or K" aria-label="Play / Pause" data-ikm-action-icon="▶/Ⅱ"><span data-ikm-action-label>Play / Pause</span></button><label title="When enabled, selecting or scrolling to another sound starts it automatically"><input id="sndAutoPlay" type="checkbox" checked> Auto-play selection</label><button id="sndSeekForward" title="Seek forward one second · L" aria-label="Forward 1 second" data-ikm-action-icon="+1s"><span data-ikm-action-label>Forward 1 second</span></button><input id="sndSeek" type="range" min="0" max="1000" value="0" aria-label="Sound playback position"><span id="sndTimeReadout" class="snd-transport-readout">0:00.000 / 0:00.000</span></div><div id="sndTransportOptions" class="snd-transport-options"></div><div class="snd-transport-row"><button id="sndRangeA" title="Set range start at the playhead · A">Set A</button><button id="sndRangeB" title="Set range end at the playhead · B">Set B</button><button id="sndRangeClear" title="Clear the A–B audition selection">Clear Range</button><button id="sndExportRange" title="Save only the selected waveform range as a new WAV file" disabled>Save A–B WAV…</button><label title="Repeat only the selected A–B range"><input id="sndRangeLoop" type="checkbox"> Loop A–B</label><span id="sndRangeReadout" class="snd-range-readout">No audition range</span></div></section><canvas id="wave" class="wave" tabindex="0" aria-label="Sound waveform. Click to seek; drag to select an A–B audition range."></canvas><audio id="audio" controls preload="metadata" aria-label="Selected sound audio preview"></audio>')
    .replace('<h2 id="title">Choose a sound</h2>', () => {
      const title = '<h2 id="title">Choose a sound</h2><div id="soundFormatStatus" class="muted" role="status" aria-live="polite">No sound format selected</div>';
      return transfer ? title : '<div class="snd-clip-band">' + title + '</div>';
    })
    .replace('<div id="soundSelectionStatus" class="muted">', '<div id="soundSelectionStatus" class="muted" role="status" aria-live="polite">')
    .replace('<main id="previewPane" class="center"><details ', '<main id="previewPane" class="center"><button id="sndHelp" hidden title="Open the SND viewer guide and workflow explanation">SND Help</button><details id="sndWhatEditing" ')
    .replace('<input id="soundPosition" type="range"', '<div class="snd-position-row"><button id="sndPrevious" title="Select the previous sound in the current ordering" aria-label="Previous sound" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous sound</span></button><input id="soundPosition" type="range"')
    .replace('aria-label="Sound archive position"><div class="snd-quick-grid">', 'aria-label="Sound archive position"><button id="sndNext" title="Select the next sound in the current ordering" aria-label="Next sound" data-ikm-action-icon="▶"><span data-ikm-action-label>Next sound</span></button></div><div class="snd-quick-grid">')
    .replace('<button id="openProfile" class="action">', '<button id="openProfile" class="action" title="Create or open the portable profile that records archive roles, native prefixes, named events, and build-manifest links">')
    .replace('<button id="assignArchive" class="action">', '<button id="assignArchive" class="action" title="Assign this SND a role such as voice or character FX and a native prefix used by generated PlaySnd references">')
    .replace('<button id="generateFx" class="action">', '<button id="generateFx" class="action" title="Generate the CommonFX DEF for this profile archive after its role and prefix are assigned">')
    .replace('<button id="generateAllFx" class="action">', '<button id="generateAllFx" class="action" title="Generate CommonFX DEF files for every archive declared in the portable sound profile">')
    .replace('<button id="copyDefLine" class="action">', '<button id="copyDefLine" class="action" title="Copy the character DEF fx assignment that loads this archive\'s generated CommonFX file">')
    .replace('<button id="auditContract" class="action">', '<button id="auditContract" class="action" title="Check archive paths, roles, prefixes, generated FX files, and duplicate assignments without changing sound data">')
    .replace('<button id="createBuild" class="action">', '<button id="createBuild" class="action" title="Export editable WAV sources and create a reviewed SndMaker manifest without rewriting the loaded SND">')
    .replace('<button id="openManifest" class="action">', '<button id="openManifest" class="action" title="Open the SndMaker build manifest associated with this profile archive">')
    .replace('<button id="rebuild" class="action">', '<button id="rebuild" class="action" title="Build a candidate SND from the reviewed manifest; the loaded archive is not silently overwritten">')
    .replace('<button id="replace" class="action">', '<button id="replace" class="action" title="Replace the selected entry\'s source WAV in the reviewed build plan">')
    .replace('<button id="add" class="action">', '<button id="add" class="action" title="Add one or more WAV sources to the reviewed build plan">')
    .replace("else peaks.forEach((p,i)=>{const x=i*w/Math.max(1,peaks.length-1),amp=p*(h*.46);ctx.moveTo(x,mid-amp);ctx.lineTo(x,mid+amp)});ctx.stroke()}", "else{const span=1/waveZoom,start=Math.min(1-span,Math.max(0,waveStart)),from=Math.floor(start*Math.max(0,peaks.length-1)),to=Math.max(from+1,Math.ceil((start+span)*Math.max(0,peaks.length-1)));peaks.slice(from,to+1).forEach((p,i)=>{const x=(sndWaveNavigation?((from+i)/Math.max(1,peaks.length-1)-start)*waveZoom:i/Math.max(1,to-from))*w,amp=p*(h*.46)*waveGain;ctx.moveTo(x,mid-amp);ctx.lineTo(x,mid+amp)})}ctx.stroke()}")
    .replace("ctx.stroke()}", "ctx.stroke();const duration=Number.isFinite(audio.duration)?audio.duration:0,viewStart=waveStart,viewSpan=1/waveZoom,mapTime=time=>((time/duration-viewStart)/viewSpan)*w;if(duration&&sndRangeStart!==null&&sndRangeEnd!==null&&sndRangeEnd>sndRangeStart){ctx.fillStyle='rgba(80,200,255,.18)';ctx.fillRect(mapTime(sndRangeStart),0,mapTime(sndRangeEnd)-mapTime(sndRangeStart),h)}if(duration){const playhead=mapTime(Math.min(duration,Math.max(0,audio.currentTime||0)));ctx.strokeStyle='#ffcc44';ctx.beginPath();ctx.moveTo(playhead,0);ctx.lineTo(playhead,h);ctx.stroke()}sndWaveNavigation?.sync()}")
    .replace('<div id="entries"></div>', '<div id="entries" role="listbox" aria-label="Sounds" data-vscode-context=\'{"webviewSection":"sndEntries"}\'></div>')
    .replace('<button id="delete" class="action">Remove from Build Manifest…</button>', '<button id="delete" class="action" hidden title="Remove the selected or marked sounds from the reviewed build manifest after scope review">Delete Selected from Build Manifest…</button>')
    .replace('<b>Groups</b><input id="groupSearch"', `<b>Organize</b><section class="snd-quick-nav" aria-label="Quick sound navigation"><div class="snd-quick-status"><span id="soundPositionReadout">No sound selected</span><span>${model.entries.length} total</span></div><input id="soundPosition" type="range" min="0" max="${Math.max(0, model.entries.length - 1)}" value="0" ${model.entries.length ? '' : 'disabled'} aria-label="Sound archive position"><div class="snd-quick-grid"><label>Group<input id="soundGroupJump" type="number" step="1"></label><label>Index<input id="soundIndexJump" type="number" step="1"></label></div><button id="soundExactJump" style="width:100%;margin-top:6px" ${model.entries.length ? '' : 'disabled'}>Go to Group, Index</button></section><select id="soundSort" aria-label="Sort sound list" style="width:100%;margin:7px 0"><option value="organizer">Organizer · group, index</option><option value="number">Numerical groups</option><option value="category">Functional categories</option><option value="name">All sounds by name</option><option value="source">Original archive order</option></select><label class="muted">Quality review<select id="soundQaFilter" style="display:block;width:100%;margin:4px 0 7px"><option value="all">All sounds</option><option value="issue">Anything needing review</option><option value="clipping">Clipping / near clipping</option><option value="silence">Leading / trailing silence</option><option value="dc">DC offset</option><option value="format">Format outliers</option><option value="identityDuplicate">Duplicate group/index identities</option><option value="audioDuplicate">Repeated WAV / PCM audio</option><option value="duration">Unusual duration</option></select></label><input id="groupSearch"`)
    .replace('<b>Organize</b><section class="snd-quick-nav"', `<b>Organize</b>${soundArchiveSwitcherHtml(model)}<section id="sndPrimaryActions" class="snd-primary-actions" role="toolbar" aria-label="Primary sound actions"><button id="sndAdd" title="Add one or more WAV sources to the reviewed SndMaker build plan" aria-label="Add sounds" data-ikm-action-icon="✳"><span data-ikm-action-label>Add sounds</span></button><button id="sndDelete" title="Remove the selected or marked sounds from the reviewed build manifest after scope review" aria-label="Delete sounds" data-ikm-action-icon="✕"><span data-ikm-action-label>Delete sounds</span></button><button id="sndReplace" title="Replace the selected sound source in the reviewed build plan" aria-label="Replace sound" data-ikm-action-icon="⇄"><span data-ikm-action-label>Replace sound</span></button><button id="sndExport" title="Save the selected archive sound as a WAV file" aria-label="Save WAV" data-ikm-action-icon="▣"><span data-ikm-action-label>Save WAV</span></button><button id="sndPlay" title="Play the selected sound once from the current playhead" aria-label="Play" data-ikm-action-icon="▶"><span data-ikm-action-label>Play</span></button><button id="sndLoopPlay" title="Enable whole-sound looping and play" aria-label="Loop and play" data-ikm-action-icon="▶▶"><span data-ikm-action-label>Loop and play</span></button><button id="sndPause" title="Pause playback at the current playhead" aria-label="Pause" data-ikm-action-icon="Ⅱ"><span data-ikm-action-label>Pause</span></button><button id="sndStop" title="Stop playback and return to the start" aria-label="Stop" data-ikm-action-icon="■"><span data-ikm-action-label>Stop</span></button></section><div id="sndAvailabilityStatus" class="muted" role="status" aria-live="polite">Select a sound to enable sound-specific actions.</div><section class="snd-quick-nav"`)
    .replace('<input id="soundPosition" type="range"', '<div class="snd-position-row"><button id="sndPrevious" title="Select the previous sound shown by the current filters" aria-label="Previous sound" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous sound</span></button><input id="soundPosition" type="range"')
    .replace('aria-label="Sound archive position"><div class="snd-quick-grid">', 'aria-label="Sound archive position"><button id="sndNext" title="Select the next sound shown by the current filters" aria-label="Next sound" data-ikm-action-icon="▶"><span data-ikm-action-label>Next sound</span></button></div><div class="snd-quick-grid">')
    .replace('<button id="openManifest" class="action" title="Open the SndMaker build manifest associated with this profile archive">Open Build Manifest…</button>', '<button id="openManifest" class="action" title="Open the SndMaker build manifest associated with this profile archive">Open Build Manifest…</button><button id="openRawMakerText" class="action" title="Choose and open an existing SndMaker text manifest">Open Any SndMaker Text…</button><button id="sortManifest" class="action" title="Review and sort the build manifest by group and index without changing sound identities">Sort Build Manifest Numerically…</button><div class="snd-manifest-move" role="group" aria-label="Move marked sounds in SndMaker build order"><b>Build order only · SND archive unchanged until rebuild</b><button id="sndManifestMoveStart">Move Marked to Start…</button><button id="sndManifestMoveEnd">Move Marked to End…</button><label>Position <input id="sndManifestMovePosition" type="number" min="1" step="1" value="1" aria-label="Position in full SndMaker manifest"></label><button id="sndManifestMoveAt">Move Marked to Position…</button></div>')
    .replace('</style>', '.snd-manifest-move{display:flex;flex-wrap:wrap;gap:5px;align-items:center;margin:8px 0}.snd-manifest-move b{flex-basis:100%;font-size:11px}.snd-manifest-move input{width:5em}</style>')
    .replace('Remove from Build Manifest…', 'Delete Selected from Build Manifest…')
    .replace('<button id="copyCall">Copy PlaySnd Call</button>', '<button id="copyCall">Copy PlaySnd Call</button><label>FreqMul audition <select id="freqAudition"><option value="0.5">0.50×</option><option value="0.75">0.75×</option><option value="1" selected>1.00×</option><option value="1.25">1.25×</option><option value="1.5">1.50×</option><option value="2">2.00×</option></select></label>')
    .replace('<h3>Tools</h3>', '<h3 id="sndBridgeHeading">Native sound controller bridge</h3><label class="muted">Controller<select id="soundBridgeKind" style="display:block;width:100%"><option value="playsnd">PlaySnd</option><option value="modifysnd">ModifySnd</option><option value="sndpan">SndPan</option><option value="stopsnd">StopSnd</option><option value="playbgm">PlayBgm</option><option value="modifybgm">ModifyBgm</option><option value="bgmvar">BGMVar associations</option></select></label><label class="muted">Channel<input id="soundBridgeChannel" type="number" value="1" style="width:100%"></label><label class="muted">FreqMul<input id="soundBridgeFreq" type="number" value="1" step="0.05" style="width:100%"></label><label class="muted">Volume scale<input id="soundBridgeVolume" type="number" value="100" style="width:100%"></label><label class="muted">Pan<input id="soundBridgePan" type="number" value="0" step="0.05" style="width:100%"></label><button id="copySoundBridge" class="action" title="Copy a reviewed native ZSS sound-controller example using the current profile and selected sound">Copy Native ZSS Example</button><p class="muted" data-ikm-help="Sound controller help">PlaySnd uses the selected archive entry and its CommonFX prefix. ModifySnd, SndPan, and StopSnd target the chosen channel. Music examples are independent of the selected SND entry.</p><h3>Tools</h3>')
    .replace("'openManifest','rebuild'", "'openManifest','openRawMakerText','sortManifest','sndManifestMoveStart','sndManifestMoveEnd','sndManifestMoveAt','sndManifestMovePosition','rebuild'")
    .replace("'replace','add','delete','chooseEditor'", "'replace','add','chooseEditor'")
    .replace("let group=Number.isInteger(saved.group)?saved.group:(model.groups[0]||{}).group,selected=null,marked=new Set(saved.marked||[])", "const sameArchive=saved.archiveFingerprint===model.archiveFingerprint;let group=sameArchive&&Number.isInteger(saved.group)?saved.group:(model.groups[0]||{}).group,bucket=sameArchive?(saved.bucket||null):null,selected=null,soundAnchor=null,marked=new Set(sameArchive?(saved.marked||[]):[]),waveZoom=1,waveStart=0,waveGain=1")
    .replace("document.getElementById('sndReturnToStage').onclick=()=>{sndAuditionAllowed=false;const player=document.getElementById('audio');player.pause();player.currentTime=0;vscode.postMessage({type:'sndReturnToStage'})};window.addEventListener('message',event=>{if(event.data?.type==='stageSndReturnState')document.getElementById('sndReturnToStage').hidden=!event.data.available});const audio=document.getElementById('audio'),canvas=document.getElementById('wave'),ctx=canvas.getContext('2d');", "document.getElementById('sndReturnToStage').onclick=()=>{sndAuditionAllowed=false;const player=document.getElementById('audio');player.pause();player.currentTime=0;vscode.postMessage({type:'sndReturnToStage'})};window.addEventListener('message',event=>{if(event.data?.type==='stageSndReturnState')document.getElementById('sndReturnToStage').hidden=!event.data.available});const audio=document.getElementById('audio'),canvas=document.getElementById('wave'),ctx=canvas.getContext('2d'),soundSort=document.getElementById('soundSort'),soundQaFilter=document.getElementById('soundQaFilter');soundSort.value=saved.soundSort||(model.transfer?'number':'organizer');soundQaFilter.value=saved.soundQaFilter||'all';soundSort.onchange=()=>{bucket=null;selected=null;renderGroups();renderEntries();soundSelectionStatus();save()};soundQaFilter.onchange=()=>{renderEntries();soundSelectionStatus();save()};")
    .replace("function select(e){beginSoundAudition(e);selected=e;", "function soundQaSummary(e){const q=e.qa;if(!q||!q.supported)return q&&q.reason||'Analysis unavailable';const notes=['Peak '+(q.peak*100).toFixed(1)+'%'];if(q.clippedSamples)notes.push(q.clippedSamples+' clipped analyzed sample'+(q.clippedSamples===1?'':'s'));else if(q.nearClippedSamples)notes.push(q.nearClippedSamples+' near-clipping analyzed sample'+(q.nearClippedSamples===1?'':'s'));else notes.push('no clipping detected');if(Math.abs(q.dcOffset)>=.01)notes.push('DC offset '+q.dcOffset.toFixed(3));if(q.leadingSilenceSeconds>=.02)notes.push('leading silence '+q.leadingSilenceSeconds.toFixed(3)+' s');if(q.trailingSilenceSeconds>=.02)notes.push('trailing silence '+q.trailingSilenceSeconds.toFixed(3)+' s');if(e.exactAudioDuplicateOf!==null)notes.push('exact WAV duplicate of archive position '+e.exactAudioDuplicateOf);else if(e.pcmDuplicateOf!==null)notes.push('same PCM payload as archive position '+e.pcmDuplicateOf);if(q.sampled)notes.push('bounded sample scan');return notes.join(' · ')}function select(e){beginSoundAudition(e);selected=e;sndRangeStart=sndRangeEnd=null;waveformDrag=null;sndWaveMenu?.dismiss();sndWaveNavigation?.reset();suppressPausedRangeRestart=false;updateSoundTransport();syncQuickNav();document.getElementById('soundFormatStatus').textContent=e.valid?fmt(e.durationSeconds,3)+' sec · '+e.sampleRate+' Hz · '+e.channels+' ch · '+e.bitsPerSample+'-bit':'Unreadable WAV';")
    .replace("+'</dd>';renderEntries();vscode.postMessage", "+'</dd><dt>Exact WAV duplicate</dt><dd>'+(e.exactAudioDuplicateOf===null?'No':'Archive position '+e.exactAudioDuplicateOf)+'</dd><dt>PCM payload duplicate</dt><dd>'+(e.pcmDuplicateOf===null?'No':'Archive position '+e.pcmDuplicateOf)+'</dd><dt>Audio QA</dt><dd>'+soundQaSummary(e)+'</dd>';renderEntries();soundSelectionStatus();vscode.postMessage")
    .replace("const state={filename:model.filename,archiveFingerprint:model.archiveFingerprint,group,selected:", "const state={filename:model.filename,archiveFingerprint:model.archiveFingerprint,sndHeaderSize:vscode.getState()?.sndHeaderSize,group,bucket,soundSort:soundSort.value,soundSortDirection:document.getElementById('sndSortDirection')?.value||saved.soundSortDirection||'asc',soundQaFilter:soundQaFilter.value,soundChannelFilter:document.getElementById('soundChannelFilter')?.value||'all',autoPlay:document.getElementById('sndAutoPlay')?.dataset.ready==='1'?document.getElementById('sndAutoPlay').checked:saved.autoPlay!==false,selected:")
    .replace("function renderGroups(){const root=document.getElementById('groups'),q=document.getElementById('groupSearch').value.trim().toLowerCase();root.textContent='';for(const item of model.groups){if(q&&!String(item.group).includes(q))continue;const b=document.createElement('button');b.className='group'+(item.group===group?' selected':'');b.textContent=item.group+' · '+item.count;b.onclick=()=>{group=item.group;selected=null;renderGroups();renderEntries();save()};root.append(b)}}", "function renderGroups(){const root=document.getElementById('groups'),q=document.getElementById('groupSearch').value.trim().toLowerCase(),mode=soundSort.value;root.textContent='';if(mode==='organizer'||mode==='name'||mode==='source'){bucket='all';const b=document.createElement('button');b.className='group selected';b.textContent=(mode==='organizer'?'All sounds · group, index':mode==='name'?'All sounds · A–Z':'Original archive order')+' · '+model.entries.length;root.append(b);return}const choices=mode==='category'?[...new Set(model.entries.map(e=>e.category))].map(category=>({category,count:model.entries.filter(e=>e.category===category).length})):model.groups;if(mode==='category'&&!bucket&&choices.length)bucket=choices[0].category;for(const item of choices){const value=mode==='category'?item.category:item.group,label=String(value);if(q&&!label.toLowerCase().includes(q))continue;const active=mode==='category'?value===bucket:value===group,b=document.createElement('button');b.className='group'+(active?' selected':'');b.textContent=label+' · '+item.count;b.onclick=()=>{if(mode==='category')bucket=value;else group=value;if(model.transfer)selected=null;renderGroups();renderEntries();save()};root.append(b)}}")
    .replace("function matches(e,q){return !q||(e.identity+' '+(e.name||'')).toLowerCase().includes(q)}function renderEntries(){const root=document.getElementById('entries'),q=document.getElementById('soundSearch').value.trim().toLowerCase(),only=document.getElementById('markedOnly').checked;root.textContent='';for(const e of model.entries){if(e.group!==group||!matches(e,q)||(only&&!marked.has(e.archiveIndex)))continue;", "function matches(e,q){return !q||(e.identity+' '+(e.name||'')+' '+e.category).toLowerCase().includes(q)}function visibleEntries(){const mode=soundSort.value,list=model.entries.filter(e=>mode==='number'?e.group===group:mode==='category'?e.category===bucket:true);if(mode==='name')list.sort((a,b)=>(a.name||a.identity).localeCompare(b.name||b.identity,undefined,{numeric:true,sensitivity:'base'}));else if(mode==='source')list.sort((a,b)=>a.archiveIndex-b.archiveIndex);else list.sort((a,b)=>a.group-b.group||a.index-b.index);return list}function renderEntries(){const root=document.getElementById('entries'),q=document.getElementById('soundSearch').value.trim().toLowerCase(),only=document.getElementById('markedOnly').checked;root.textContent='';for(const e of visibleEntries()){if(!matches(e,q)||(only&&!marked.has(e.archiveIndex)))continue;")
    .replace("function matches(e,q){return !q||", "function soundQaMatch(e){const mode=soundQaFilter.value,q=e.qa||{},clipping=q.supported&&(q.clippedSamples||q.nearClippedSamples),silence=q.supported&&(q.leadingSilenceSeconds>=.02||q.trailingSilenceSeconds>=.02),dc=q.supported&&Math.abs(q.dcOffset)>=.01,format=!e.valid||e.format!==1||![11025,22050,44100,48000].includes(e.sampleRate)||![1,2].includes(e.channels)||![8,16].includes(e.bitsPerSample),identityDuplicate=e.duplicateOf!==null,audioDuplicate=e.exactAudioDuplicateOf!==null||e.pcmDuplicateOf!==null,duration=e.durationSeconds<.02||e.durationSeconds>10;if(mode==='all')return true;if(mode==='clipping')return !!clipping;if(mode==='silence')return !!silence;if(mode==='dc')return !!dc;if(mode==='format')return format;if(mode==='identityDuplicate')return identityDuplicate;if(mode==='audioDuplicate')return audioDuplicate;if(mode==='duration')return duration;return !q.supported||clipping||silence||dc||format||identityDuplicate||audioDuplicate||duration}function matches(e,q){return !q||")
    .replace("if(!matches(e,q)||(only&&!marked.has(e.archiveIndex)))continue;", "if(!matches(e,q)||!soundQaMatch(e)||(only&&!marked.has(e.archiveIndex)))continue;")
    .replace("root.textContent='';for(const e of visibleEntries()){", "root.textContent='';const fileScope=document.getElementById('soundFileFilter')?.value||'current';if(fileScope!=='current'){renderConnectedSoundCatalog(root,fileScope,q);return}for(const e of visibleEntries()){")
    .replace("b.textContent=label+' · '+item.count", "b.textContent=(mode==='category'?label:model.basename+' · '+label)+' · '+item.count")
    .replace("b.onclick=()=>select(e);root.append(b)", "b.title=model.transfer?'Click selects · Ctrl selects individually · Shift selects a range':'Click highlights · M or Space marks · Enter opens and focuses waveform · Double-click opens · Ctrl/Shift mark';b.onclick=event=>{if(!model.transfer&&!event.ctrlKey&&!event.metaKey&&!event.shiftKey){highlightSound(e);return}const list=visibleFilteredEntries();if(event.shiftKey&&soundAnchor!==null){const from=list.findIndex(item=>item.archiveIndex===soundAnchor),to=list.findIndex(item=>item.archiveIndex===e.archiveIndex);if(from>=0&&to>=0)for(let at=Math.min(from,to);at<=Math.max(from,to);at++)marked.add(list[at].archiveIndex)}else if(event.ctrlKey||event.metaKey){if(marked.has(e.archiveIndex))marked.delete(e.archiveIndex);else marked.add(e.archiveIndex);soundAnchor=e.archiveIndex}else{marked.clear();marked.add(e.archiveIndex);soundAnchor=e.archiveIndex}if(model.transfer)select(e);else{highlightedSound=e.archiveIndex;renderEntries();soundSelectionStatus();save();root.querySelector('[data-sound-archive-index='+JSON.stringify(String(e.archiveIndex))+']')?.focus()}};if(!model.transfer)b.ondblclick=()=>activateOrganizerSound(e);root.append(b)")
    .replace("b.textContent=(marked.has(e.archiveIndex)?'✓ ':'')+e.identity", "b.dataset.soundArchiveIndex=String(e.archiveIndex);b.setAttribute('role','option');b.setAttribute('aria-selected',String(model.transfer?selected?.archiveIndex===e.archiveIndex:highlightedSound===e.archiveIndex));b.textContent=(marked.has(e.archiveIndex)?'✓ ':'')+e.identity")
    .replace("b.textContent=(marked.has(e.archiveIndex)?'✓ ':'')+e.identity", "b.textContent=(marked.has(e.archiveIndex)?'✓ ':'')+((model.transfer||soundSort.value!=='organizer')?model.basename+' · ':'')+e.identity")
    .replace("const list=model.entries.filter(e=>e.group===group)", "const list=visibleEntries()")
    .replace("renderEntries();save()};for(const id", "renderEntries();soundSelectionStatus();save()};for(const id")
    .replace("new ResizeObserver(draw).observe(canvas)", "audio.preservesPitch=false;document.getElementById('freqAudition').onchange=e=>{audio.defaultPlaybackRate=audio.playbackRate=Number(e.target.value)||1};document.getElementById('copySoundBridge').onclick=()=>vscode.postMessage({type:'copySoundBridge',index:selected&&selected.archiveIndex,kind:document.getElementById('soundBridgeKind').value,channel:Number(document.getElementById('soundBridgeChannel').value),freqmul:Number(document.getElementById('soundBridgeFreq').value),volume:Number(document.getElementById('soundBridgeVolume').value),pan:Number(document.getElementById('soundBridgePan').value)});function soundSelectionStatus(){document.getElementById('soundSelectionStatus').textContent=marked.size+' sound'+(marked.size===1?'':'s')+' marked · '+visibleFilteredEntries().length+' shown'}function visibleFilteredEntries(){const q=document.getElementById('soundSearch').value.trim().toLowerCase(),only=document.getElementById('markedOnly').checked;return visibleEntries().filter(e=>matches(e,q)&&soundQaMatch(e)&&(!only||marked.has(e.archiveIndex)))}function soundScopePayload(){return {index:selected&&selected.archiveIndex,group:selected?selected.group:group,marked:[...marked],visibleIndices:visibleFilteredEntries().map(item=>item.archiveIndex),archiveFingerprint:model.archiveFingerprint}}document.getElementById('markVisibleSounds').onclick=()=>{for(const e of visibleFilteredEntries())marked.add(e.archiveIndex);renderEntries();soundSelectionStatus();save()};document.getElementById('clearSoundMarks').onclick=()=>{marked.clear();soundAnchor=null;renderEntries();soundSelectionStatus();save()};soundSelectionStatus();function requestSoundDeletion(){if(!marked.size&&selected)marked.add(selected.archiveIndex);if(!marked.size)return;vscode.postMessage({type:'delete',...soundScopePayload()})}document.addEventListener('keydown',event=>{if(event.key==='Delete'&&!event.target.matches('input,textarea')){event.preventDefault();requestSoundDeletion()}});window.addEventListener('message',event=>{if(event.data.type==='requestDelete')requestSoundDeletion()});new ResizeObserver(draw).observe(canvas)")
    .replace("function soundSelectionStatus(){document.getElementById('soundSelectionStatus')", "function soundSelectionStatus(){if((document.getElementById('soundFileFilter')?.value||'current')!=='current')return;document.getElementById('soundSelectionStatus')")
    .replace("soundSelectionStatus();function requestSoundDeletion", "soundSelectionStatus();const soundEntries=document.getElementById('entries');soundEntries.addEventListener('keydown',event=>{const list=visibleFilteredEntries(),at=list.findIndex(item=>String(item.archiveIndex)===event.target.dataset.soundArchiveIndex);if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='a'){event.preventDefault();for(const item of list)marked.add(item.archiveIndex);renderEntries();soundSelectionStatus();save();requestAnimationFrame(()=>soundEntries.querySelector('[data-sound-archive-index=\"'+(selected?.archiveIndex??'')+'\"]')?.focus({preventScroll:true}));return}if(at<0)return;if(!model.transfer&&handleOrganizerSoundKey(event,list,at))return;if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?list.length-1:Math.max(0,Math.min(list.length-1,at+(event.key==='ArrowUp'?-1:1))),item=list[next];if(!item)return;if(!model.transfer){highlightSound(item);soundEntries.querySelector('[data-sound-archive-index='+JSON.stringify(String(item.archiveIndex))+']')?.focus();return}group=item.group;bucket=item.category;select(item);requestAnimationFrame(()=>{revealSoundEntry(item.archiveIndex);soundEntries.querySelector('[data-sound-archive-index=\"'+item.archiveIndex+'\"]')?.focus({preventScroll:true})})});function requestSoundDeletion")
    .replace("window.addEventListener('message',event=>{if(event.data.type==='requestDelete')requestSoundDeletion()});new ResizeObserver", "window.addEventListener('message',event=>{if(event.data.type==='requestDelete')requestSoundDeletion()});const soundPosition=document.getElementById('soundPosition'),soundPositionReadout=document.getElementById('soundPositionReadout'),soundGroupJump=document.getElementById('soundGroupJump'),soundIndexJump=document.getElementById('soundIndexJump');function syncQuickNav(){if(!selected){soundPositionReadout.textContent='No sound selected';return}const at=model.entries.findIndex(item=>item.archiveIndex===selected.archiveIndex);soundPosition.value=String(Math.max(0,at));soundPositionReadout.textContent=(at+1)+' / '+model.entries.length+' · '+selected.identity;soundGroupJump.value=String(selected.group);soundIndexJump.value=String(selected.index)}soundPosition.oninput=()=>{const item=model.entries[Number(soundPosition.value)];if(item){group=item.group;bucket=item.category;renderGroups();select(item)}};function exactSoundJump(){const target=model.entries.find(item=>item.group===Number(soundGroupJump.value)&&item.index===Number(soundIndexJump.value));if(target){group=target.group;bucket=target.category;renderGroups();select(target)}else{soundPositionReadout.textContent='Group, index not found';soundGroupJump.focus()}}document.getElementById('soundExactJump').onclick=exactSoundJump;soundGroupJump.onkeydown=soundIndexJump.onkeydown=event=>{if(event.key==='Enter')exactSoundJump()};const sndSeek=document.getElementById('sndSeek'),sndTimeReadout=document.getElementById('sndTimeReadout'),sndRangeReadout=document.getElementById('sndRangeReadout'),sndRangeLoop=document.getElementById('sndRangeLoop'),sndExportRange=document.getElementById('sndExportRange');let sndRangeStart=null,sndRangeEnd=null,waveformDrag=null,sndSampleControls=null,sndWaveNavigation=null,sndWaveMenu=null,sndSoundAccordion=null,suppressPausedRangeRestart=false;const soundDuration=()=>soundReady()&&Number.isFinite(audio.duration)?audio.duration:0,formatSoundTime=value=>{const safe=Math.max(0,Number(value)||0),minutes=Math.floor(safe/60),seconds=(safe-minutes*60).toFixed(3).padStart(6,'0');return minutes+':'+seconds},waveformTime=event=>{const bounds=canvas.getBoundingClientRect();return soundDuration()*Math.max(0,Math.min(1,(event.clientX-bounds.left)/Math.max(1,bounds.width)))},updateSoundTransport=(allowLoop=true)=>{const duration=soundDuration(),current=Math.min(duration,Math.max(0,audio.currentTime||0));sndSeek.value=duration?String(Math.round(current/duration*1000)):'0';sndTimeReadout.textContent=formatSoundTime(current)+' / '+formatSoundTime(duration);const valid=sndRangeStart!==null&&sndRangeEnd!==null&&sndRangeEnd>sndRangeStart;sndExportRange.disabled=!valid||!selected;sndRangeReadout.textContent=valid?'Range '+formatSoundTime(sndRangeStart)+' – '+formatSoundTime(sndRangeEnd)+' · '+formatSoundTime(sndRangeEnd-sndRangeStart):sndRangeStart!==null?'A '+formatSoundTime(sndRangeStart)+' · set B':'No audition range';if(allowLoop!==false&&valid&&sndRangeLoop.checked&&current>=sndRangeEnd&&(!suppressPausedRangeRestart||!audio.paused)){audio.currentTime=sndRangeStart;if(audio.paused)playCurrentSound()}draw();sndSampleControls?.sync()};const seekSound=(seconds,allowLoop=true)=>{if(!soundDuration())return;audio.currentTime=Math.min(soundDuration(),Math.max(0,seconds));updateSoundTransport(allowLoop)};sndSeek.oninput=()=>seekSound(soundDuration()*Number(sndSeek.value)/1000);document.getElementById('sndSeekBack').onclick=()=>seekSound((audio.currentTime||0)-1);document.getElementById('sndSeekForward').onclick=()=>seekSound((audio.currentTime||0)+1);document.getElementById('sndPlayPause').onclick=()=>audio.paused?playCurrentSound():audio.pause();document.getElementById('sndRangeA').onclick=()=>{sndRangeStart=audio.currentTime||0;if(sndRangeEnd!==null&&sndRangeEnd<=sndRangeStart)sndRangeEnd=null;updateSoundTransport()};document.getElementById('sndRangeB').onclick=()=>{suppressPausedRangeRestart=audio.paused;const value=audio.currentTime||0;if(sndRangeStart===null||value<=sndRangeStart)sndRangeStart=null;sndRangeEnd=value;updateSoundTransport()};document.getElementById('sndRangeClear').onclick=()=>{sndRangeStart=sndRangeEnd=null;sndRangeLoop.checked=false;updateSoundTransport()};sndExportRange.onclick=()=>{if(selected&&sndRangeStart!==null&&sndRangeEnd!==null&&sndRangeEnd>sndRangeStart)vscode.postMessage({type:'exportRange',index:selected.archiveIndex,start:sndRangeStart,end:sndRangeEnd})};audio.addEventListener('loadedmetadata',()=>{sndRangeStart=sndRangeEnd=null;updateSoundTransport()});audio.addEventListener('timeupdate',updateSoundTransport);audio.addEventListener('play',()=>{suppressPausedRangeRestart=false});canvas.addEventListener('pointerdown',event=>{if(sndWaveNavigation)return;const time=waveformTime(event);waveformDrag={pointerId:event.pointerId,x:event.clientX,time,oldStart:sndRangeStart,oldEnd:sndRangeEnd};canvas.setPointerCapture?.(event.pointerId);seekSound(time);canvas.focus()});canvas.addEventListener('pointermove',event=>{if(!waveformDrag||event.pointerId!==waveformDrag.pointerId||Math.abs(event.clientX-waveformDrag.x)<4)return;const time=waveformTime(event);sndRangeStart=Math.min(waveformDrag.time,time);sndRangeEnd=Math.max(waveformDrag.time,time);seekSound(time)});const finishWaveformDrag=event=>{if(!waveformDrag||event.pointerId!==waveformDrag.pointerId)return;const dragged=Math.abs(event.clientX-waveformDrag.x)>=4,time=waveformTime(event);if(dragged){sndRangeStart=Math.min(waveformDrag.time,time);sndRangeEnd=Math.max(waveformDrag.time,time)}else{sndRangeStart=waveformDrag.oldStart;sndRangeEnd=waveformDrag.oldEnd;seekSound(time)}waveformDrag=null;updateSoundTransport()};canvas.addEventListener('pointerup',finishWaveformDrag);canvas.addEventListener('pointercancel',finishWaveformDrag);document.addEventListener('keydown',event=>{if(event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey||event.target.matches('input,textarea,select,button,summary')||event.target.closest('#sndVoiceDrawer'))return;const key=event.key.toLowerCase();if(event.code==='Space'||key==='k'){event.preventDefault();document.getElementById('sndPlayPause').click()}else if(key==='j'){event.preventDefault();document.getElementById('sndSeekBack').click()}else if(key==='l'){event.preventDefault();document.getElementById('sndSeekForward').click()}else if(key==='a'){event.preventDefault();document.getElementById('sndRangeA').click()}else if(key==='b'){event.preventDefault();document.getElementById('sndRangeB').click()}else if(event.key==='ArrowLeft'){event.preventDefault();seekSound((audio.currentTime||0)-.05)}else if(event.key==='ArrowRight'){event.preventDefault();seekSound((audio.currentTime||0)+.05)}else if(event.key==='Home'){event.preventDefault();seekSound(0)}else if(event.key==='End'){event.preventDefault();seekSound(soundDuration())}});updateSoundTransport();new ResizeObserver")
    .replace("return soundDuration()*Math.max(0,Math.min(1,(event.clientX-bounds.left)/Math.max(1,bounds.width)))", "return soundDuration()*(waveStart+Math.max(0,Math.min(1,(event.clientX-bounds.left)/Math.max(1,bounds.width)))/waveZoom)")
    .replace("canvas.addEventListener('pointercancel',finishWaveformDrag)", "const cancelWaveformDrag=event=>{if(!waveformDrag||event.pointerId!==waveformDrag.pointerId)return;sndRangeStart=waveformDrag.oldStart;sndRangeEnd=waveformDrag.oldEnd;waveformDrag=null;updateSoundTransport()};canvas.addEventListener('pointercancel',cancelWaveformDrag)")
    .replace('<button id="clearSoundMarks" title="Clear the sound batch selection">Clear</button>', '<button id="clearSoundMarks" title="Clear the sound batch selection">Clear</button><button id="invertVisibleSounds" title="Invert selection among sounds shown by the current filters; hidden marks stay unchanged.">Invert Selection</button><button id="copyMarkedSoundIds" title="Copy marked group,index identities in current archive order">Copy IDs</button>')
    .replace("soundSelectionStatus();const soundEntries", "soundSelectionStatus();document.getElementById('invertVisibleSounds').onclick=()=>{marked=new Set(("+invertSelection.toString()+")([...marked],visibleFilteredEntries().map(e=>e.archiveIndex)));renderEntries();soundSelectionStatus();save()};document.getElementById('copyMarkedSoundIds').onclick=()=>vscode.postMessage({type:'copyMarkedIds',marked:[...marked]});const soundEntries")
    .replace("const restored=model.entries.find(e=>e.archiveIndex===saved.selected)", "const restored=sameArchive?model.entries.find(e=>e.archiveIndex===saved.selected):null")
    .replace("group=restored.group;select(restored)", "group=restored.group;bucket=restored.category;select(restored)")
    .replace("if(restored){group=restored.group;bucket=restored.category;select(restored)}draw();", "const initialSound=restored||model.entries.find(e=>e.group===group)||model.entries[0];if(initialSound){group=initialSound.group;bucket=initialSound.category;select(initialSound)}draw();")
    .replace("peaks=m.peaks||[];draw();if(sndAuditionAllowed)playCurrentSound()", "peaks=m.peaks||[];draw();if(sndAuditionAllowed&&document.getElementById('sndAutoPlay').checked)playCurrentSound();updateSoundTransport();if(typeof refreshSndControlAvailability==='function')refreshSndControlAvailability();if(m.dataUri)focusOrganizerWaveAfterLoad(m.requestId)")
    .replace("loop:document.getElementById('loop').checked})", "loop:document.getElementById('loop').checked,autoPlay:document.getElementById('sndAutoPlay').checked,sessionOwnerDefs:model.sessionOwnerDefs||[],sessionOwnershipVersion:1})")
    .replace('</script></body>', `
      for(const button of document.querySelectorAll('[data-transfer-command]'))button.onclick=()=>vscode.postMessage({type:'command',command:button.dataset.transferCommand});addEventListener('message',event=>{if(event.data?.type!=='transferRoleChanged')return;const role=String(event.data.role||'endpoint'),label=document.getElementById('sndTransferRole');if(label)label.textContent='TRANSFER '+role.toUpperCase();for(const button of document.querySelectorAll('[data-transfer-source-only]'))button.hidden=role!=='source'});
      const sndAutoPlay=document.getElementById('sndAutoPlay');sndAutoPlay.checked=saved.autoPlay!==false;sndAutoPlay.dataset.ready='1';sndAutoPlay.onchange=save;
      function localDroppedWavs(transfer){const paths=[...transfer.files].map(file=>file.path).filter(Boolean),uris=String(transfer.getData('text/uri-list')||'').split(/[\\r\\n]+/).map(value=>value.trim()).filter(value=>value.startsWith('file:///')).map(value=>{try{const decoded=decodeURIComponent(value.slice(8));return /^[A-Za-z]:\\//.test(decoded)?decoded.replace(/\\//g,'\\\\'):''}catch{return''}}).filter(Boolean);return [...new Set([...paths,...uris])]}
      const readVoiceDragPayload=(${require('./snd_voice_drop_client').readVoicePayload.toString()});const stageReturnControl=document.getElementById('sndReturnToStage');document.getElementById('sndPrimaryActions')?.prepend(stageReturnControl);const readExplorerFiles=${require('./explorer_file_drop').clientScript('snd')};const sndDropZone=document.createElement('div');sndDropZone.id='sndDropZone';sndDropZone.tabIndex=0;sndDropZone.setAttribute('role','button');sndDropZone.setAttribute('aria-label','Drop voice cuts or WAV files to review them');sndDropZone.style.cssText='margin:7px 0;padding:12px 10px;border:2px dashed;border-radius:3px;text-align:center;cursor:pointer';sndDropZone.textContent='⤓ Drop voice cuts or WAVs here · review first';sndDropZone.title='If the drag crosses VS Code tabs or side bars, hold Shift until the pointer is over this page.';sndDropZone.onclick=()=>document.getElementById('sndAdd').click();sndDropZone.onkeydown=event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();document.getElementById('sndAdd').click()}};const sndFileDrop=${require('./explorer_file_drop').fileDropTarget.toString()};
      const dropWavs=async(event,say)=>{const drop={type:'addDroppedWavs',paths:localDroppedWavs(event.dataTransfer),index:selected?.archiveIndex,generation:model.generation,sourceFingerprint:model.sourceFingerprint};say('Reading the dropped files…');if(!drop.paths.length){try{drop.files=await readExplorerFiles(event.dataTransfer)}catch(error){say(error.message);return}}vscode.postMessage(drop);say('Checking the dropped files…')};
      const sndDropInvite=sndDropZone.textContent,sndDropLook=sndFileDrop(sndDropZone,{drop:event=>dropWavs(event,text=>{sndDropZone.textContent=text||sndDropInvite})});
      if(!model.transfer)globalThis.ikmSndFiles={add:()=>document.getElementById('sndAdd').click(),attach:(zone,say)=>{(${require('./snd_voice_drop_client').installVoiceDrop.toString()})({root:zone,post:message=>{say('Voice cuts received · opening their review…');vscode.postMessage(message)},model,selected:()=>selected,readPayload:readVoiceDragPayload});return sndFileDrop(zone,{drop:event=>dropWavs(event,say)})}};
      ${model.transfer?'':require('./snd_import_prompt').clientScript()}
      sndDropZone.ondragover=event=>{event.preventDefault();event.dataTransfer.dropEffect='copy';sndDropZone.style.borderStyle='solid';sndDropZone.style.backgroundColor='color-mix(in srgb,#1f8bff 28%,transparent)'};sndDropZone.addEventListener('dragleave',event=>{if(!sndDropZone.contains(event.relatedTarget)){sndDropZone.style.backgroundColor='';sndDropLook.idle()}});sndDropZone.ondrop=async event=>{event.preventDefault();sndDropZone.style.backgroundColor='';sndDropLook.idle();const voiceTicket=readVoiceDragPayload(event.dataTransfer);if(voiceTicket){if(event.voiceCutHandled)return;event.voiceCutHandled=true;event.stopPropagation();sndDropZone.textContent='Reviewed voice drop received · opening destination review…';vscode.postMessage({type:'dropVoiceCuts',payload:voiceTicket,index:selected?.archiveIndex,generation:model.generation,sourceFingerprint:model.sourceFingerprint})}};document.getElementById('sndPrimaryActions').insertAdjacentElement('afterend',sndDropZone);addEventListener('message',event=>{if(event.data?.type==='sndImportView')sndDropZone.textContent=sndDropInvite;if(event.data?.type==='sndImportStatus'){for(const place of [document.getElementById('sndGestureStatus'),sndDropZone])if(place)place.textContent=event.data.message||(place===sndDropZone?sndDropInvite:'')}});
      window.addEventListener('message',event=>{const m=event.data;if((Object.prototype.hasOwnProperty.call(m,'generation')||Object.prototype.hasOwnProperty.call(m,'sourceFingerprint'))&&(m.generation!==model.generation||m.sourceFingerprint!==model.sourceFingerprint))return;if(m.type==='forwardedDesktopDrop'&&Array.isArray(m.paths)){vscode.postMessage({type:'addDroppedWavs',paths:m.paths,dropToken:m.dropToken,index:selected?.archiveIndex,generation:model.generation,sourceFingerprint:model.sourceFingerprint})}if(m.type==='sessionOwners'){model.sessionOwnerDefs=Array.isArray(m.ownerDefs)?m.ownerDefs:[];save()}if(m.type==='connectedSndInventory'&&Array.isArray(m.items)){if(m.revision<connectedSndRevision)return;connectedSndRevision=m.revision;connectedSndBinding=m.binding;connectedSndReason=m.reason;connectedSnds=m.items;connectedSndPending='';renderConnectedSnds()}if(m.type==='connectedSndOpenResult'&&m.requestId===connectedSndPending&&m.binding===connectedSndBinding){connectedSndPending='';renderConnectedSnds()}});
      function revealSoundEntry(index){const row=document.getElementById('entries').querySelector('[data-sound-archive-index="'+index+'"]');if(!row)return;for(let container=row.parentElement;container&&container!==document.body;container=container.parentElement){const overflow=getComputedStyle(container).overflowY;if(!/^(auto|scroll)$/.test(overflow)||container.scrollHeight<=container.clientHeight)continue;const outer=container.getBoundingClientRect(),inner=row.getBoundingClientRect();if(inner.top<outer.top)container.scrollTop+=inner.top-outer.top;else if(inner.bottom>outer.bottom)container.scrollTop+=inner.bottom-outer.bottom;return}}
      const stepSound=delta=>{if((soundFileFilter?.value||'current')!=='current'){soundPositionReadout.textContent='Choose the current archive in the file filter to step through sounds.';return}const list=visibleFilteredEntries(),at=list.findIndex(item=>item.archiveIndex===selected?.archiveIndex),next=list[at<0?(delta<0?list.length-1:0):Math.max(0,Math.min(list.length-1,at+delta))];if(!next||next.archiveIndex===selected?.archiveIndex)return;group=next.group;bucket=next.category;select(next);revealSoundEntry(next.archiveIndex)};
      window.addEventListener('message',event=>{if(event.data?.type==='sndStepVisibleSound'&&(event.data.delta===-1||event.data.delta===1))stepSound(event.data.delta)});
      document.getElementById('sndPrevious').onclick=()=>stepSound(-1);document.getElementById('sndNext').onclick=()=>stepSound(1);
      const sndSortFocus=document.createElement('button');sndSortFocus.id='sndSortFocus';sndSortFocus.hidden=true;document.body.append(sndSortFocus);sndSortFocus.onclick=()=>{const disclosure=soundSort.closest('details');if(disclosure)disclosure.open=true;soundSort.scrollIntoView({block:'nearest'});soundSort.focus({preventScroll:true})};
      const sndManifestMoveFocus=document.createElement('button');sndManifestMoveFocus.id='sndManifestMoveFocus';sndManifestMoveFocus.hidden=true;document.body.append(sndManifestMoveFocus);sndManifestMoveFocus.onclick=()=>{const control=document.getElementById('sndManifestMovePosition');control.scrollIntoView({block:'nearest'});control.focus({preventScroll:true})};
      const requestManifestMove=position=>{const indices=marked.size?[...marked]:selected?[selected.archiveIndex]:[];if(!indices.length)return;vscode.postMessage({type:'moveManifestRows',indices,position,generation:model.generation,sourceFingerprint:model.sourceFingerprint})};document.getElementById('sndManifestMoveStart').onclick=()=>requestManifestMove(1);document.getElementById('sndManifestMoveEnd').onclick=()=>requestManifestMove('end');document.getElementById('sndManifestMoveAt').onclick=()=>requestManifestMove(Number(document.getElementById('sndManifestMovePosition').value));document.getElementById('sndManifestMovePosition').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();document.getElementById('sndManifestMoveAt').click()}};
      const sndTransportOptions=document.getElementById('sndTransportOptions');for(const id of ['loop','volume']){const control=document.getElementById(id),label=control?.closest('label');if(label)sndTransportOptions.append(label)}
      document.getElementById('delete').onclick=requestSoundDeletion;document.getElementById('sndAdd').onclick=()=>document.getElementById('add').click();document.getElementById('sndDelete').onclick=requestSoundDeletion;document.getElementById('sndReplace').onclick=()=>document.getElementById('replace').click();document.getElementById('sndExport').onclick=()=>document.getElementById('export').click();document.getElementById('sndPlay').onclick=playCurrentSound;document.getElementById('sndLoopPlay').onclick=()=>{if(!soundReady())return;const loop=document.getElementById('loop');loop.checked=true;loop.dispatchEvent(new Event('change',{bubbles:true}));playCurrentSound()};document.getElementById('sndPause').onclick=()=>audio.pause();document.getElementById('sndStop').onclick=()=>document.getElementById('stop').click();
      const sndArchiveSelect=document.getElementById('sndArchiveSelect'),sndArchiveOpen=document.getElementById('sndArchiveOpen'),connectedArchiveAvailability=(${sndConnectedArchiveAvailability.toString()});let connectedSnds=Array.isArray(model.connectedSnds)?model.connectedSnds:[],connectedSndPending='',connectedSndBinding=model.connectedSndBinding,connectedSndReason=model.connectedSndReason,connectedSndRevision=model.headerDestinations?.revision||0,connectedSndRequest=0;function syncConnectedSndControls(){const state=connectedArchiveAvailability(connectedSnds,sndArchiveSelect.value,Boolean(connectedSndPending),connectedSndReason),controls=[[sndArchiveSelect,state.select],[document.getElementById('sndArchivePrevious'),state.previous],[document.getElementById('sndArchiveNext'),state.next],[sndArchiveOpen,state.open]];for(const [control,record] of controls){if(!control.dataset.enabledTitle)control.dataset.enabledTitle=control.title||'';control.disabled=record.disabled;control.title=record.disabled?record.reason:control.dataset.enabledTitle;control.setAttribute('aria-disabled',String(record.disabled));if(record.disabled)control.setAttribute('aria-description',record.reason);else control.removeAttribute('aria-description')}document.getElementById('sndArchiveStatus').textContent=state.status}function renderConnectedSnds(){sndArchiveSelect.textContent='';const current=connectedSnds.find(item=>item.current);for(const item of connectedSnds){const option=document.createElement('option');option.value=item.id;option.textContent=item.label;sndArchiveSelect.append(option)}if(current)sndArchiveSelect.value=current.id;syncConnectedSndControls()}function openConnectedSndAt(index,wrap=true){if(!wrap&&index<0)return;const current=connectedSnds.findIndex(item=>item.current);if(connectedSndPending||current<0||connectedSnds.length<2)return;const target=connectedSnds[(index+connectedSnds.length)%connectedSnds.length];if(!target||target.current)return;connectedSndPending='snd-'+(++connectedSndRequest);sndArchiveSelect.value=target.id;syncConnectedSndControls();vscode.postMessage({type:'openConnectedSnd',id:target.id,requestId:connectedSndPending,binding:connectedSndBinding,generation:model.generation,sourceFingerprint:model.sourceFingerprint})}document.getElementById('sndArchivePrevious').onclick=()=>openConnectedSndAt(connectedSnds.findIndex(item=>item.current)-1);document.getElementById('sndArchiveNext').onclick=()=>openConnectedSndAt(connectedSnds.findIndex(item=>item.current)+1);sndArchiveOpen.onclick=()=>openConnectedSndAt(connectedSnds.findIndex(item=>String(item.id)===String(sndArchiveSelect.value)),false);sndArchiveSelect.onchange=syncConnectedSndControls;renderConnectedSnds();
      document.getElementById('addProfileArchive').onclick=()=>vscode.postMessage({type:'addProfileArchive'});
      const soundsPane=document.getElementById('soundsPane');
      if(model.transfer)document.getElementById('toolsPane').append(soundsPane);
      else{
        const organizer=document.getElementById('organizePane'),list=document.getElementById('entries');
        const filters=document.createElement('details'),summary=document.createElement('summary');
        filters.className='snd-organizer-extra';summary.textContent='Filters & groups';filters.append(summary);
        for(let node=soundSort;node;){const next=node.nextElementSibling;filters.append(node);node=next}
        const marks=document.getElementById('markVisibleSounds').closest('.toolbar');
        const markedOnly=document.getElementById('markedOnly').closest('label');
        const fileFilter=document.getElementById('soundFileFilter')?.closest('label');
        for(const control of [fileFilter,marks,markedOnly])if(control)filters.append(control);
        soundsPane.querySelector('b').textContent='Sound Organizer';
        list.before(filters);
        const action=document.createElement('button');action.id='sndActivateSound';action.type='button';action.textContent='Open highlighted sound';
        list.before(action);
        action.title='Enter on a highlighted row opens it and focuses the waveform. M or Space toggles its mark.';
        action.onclick=()=>{
          if((document.getElementById('soundFileFilter')?.value||'current')!=='current')return;
          activateOrganizerSound(visibleFilteredEntries().find(entry=>entry.archiveIndex===highlightedSound))
        };
        organizer.prepend(soundsPane);
      }
      function highlightSound(e){highlightedSound=e.archiveIndex;syncOrganizerHighlight()}
      function activateOrganizerSound(e){
        if(!e||e.archiveIndex===selected?.archiveIndex)return;
        group=e.group;bucket=e.category;renderGroups();select(e);revealSoundEntry(e.archiveIndex)
      }
      function handleOrganizerSoundKey(event,list,at){
        if(event.defaultPrevented||event.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||
           event.target.parentElement!==soundEntries)return false;
        const key=event.key.toLowerCase();
        if(![' ','m','enter'].includes(key))return false;
        event.preventDefault();
        if(event.repeat)return true;
        const item=list[at],index=item.archiveIndex;
        const findRow=id=>soundEntries.querySelector('[data-sound-archive-index="'+id+'"]');
        highlightSound(item);
        if(key==='enter'){
          activateOrganizerSound(item);
          if(soundReady())canvas.focus();
          else{
            findRow(index)?.focus({preventScroll:true});
            pendingOrganizerWaveFocus=soundRequestId;
          }
          return true;
        }
        if(marked.has(index))marked.delete(index);
        else marked.add(index);
        soundAnchor=index;
        renderEntries();soundSelectionStatus();save();
        const remaining=visibleFilteredEntries();
        const next=remaining.find(entry=>entry.archiveIndex===index)||remaining[Math.min(at,remaining.length-1)];
        if(next){
          highlightSound(next);
          findRow(next.archiveIndex)?.focus();
        }else{
          soundEntries.tabIndex=-1;
          soundEntries.focus();
        }
        return true;
      }
      function focusOrganizerWaveAfterLoad(requestId){
        if(requestId!==pendingOrganizerWaveFocus)return;
        pendingOrganizerWaveFocus=0;
        const focused=document.activeElement;
        if(focused?.parentElement===soundEntries&&Number(focused.dataset.soundArchiveIndex)===selected?.archiveIndex)canvas.focus();
      }
      function syncOrganizerHighlight(){
        const action=document.getElementById('sndActivateSound');if(!action)return;
        const list=document.getElementById('entries'),rows=[...list.querySelectorAll('[data-sound-archive-index]')];
        for(const row of rows){
          const index=Number(row.dataset.soundArchiveIndex);
          row.setAttribute('aria-selected',String(index===highlightedSound));
          row.setAttribute('aria-current',String(index===selected?.archiveIndex));
          row.setAttribute('aria-keyshortcuts','M Space Enter');
        }
        action.disabled=!rows.some(row=>Number(row.dataset.soundArchiveIndex)===highlightedSound)
      }
      function renderConnectedSoundCatalog(root,scope,query){const archives=(model.profile.archives||[]).filter(item=>item.exists&&(scope==='all'||scope==='archive:'+item.id)),sounds=archives.flatMap(item=>(item.sounds||[]).map(sound=>({...sound,sourceRole:item.role,sourceLanguage:item.language||''}))).filter(sound=>!query||(sound.sourceBasename+' '+sound.identity+' '+(sound.name||'')+' '+(sound.groupName||'')).toLowerCase().includes(query));for(const sound of sounds){const button=document.createElement('button');button.className='entry';button.textContent=sound.sourceBasename+' · '+sound.identity+(sound.name?' · '+sound.name:'')+(sound.groupName?' · Group: '+sound.groupName:'');button.title=(sound.sourceRole||'archive')+(sound.sourceLanguage?' · '+sound.sourceLanguage:'')+' · '+Number(sound.durationSeconds||0).toFixed(3)+' sec · Open its owning SND to edit';button.onclick=()=>{if(sound.sourceCurrent){const item=model.entries.find(entry=>entry.archiveIndex===sound.archiveIndex);if(item){group=item.group;renderGroups();select(item)}}else vscode.postMessage({type:'openProfileArchive',archiveId:sound.sourceArchiveId})};root.append(button)}document.getElementById('soundSelectionStatus').textContent=sounds.length+' sound'+(sounds.length===1?'':'s')+' shown · '+archives.length+' file'+(archives.length===1?'':'s')}
       const soundFileFilter=document.getElementById('soundFileFilter');soundFileFilter.onchange=()=>{renderEntries();soundSelectionStatus();refreshSndControlAvailability()};
      const sndWaveHeaderActions=['sndWaveFit','sndWaveZoomOut','sndWaveZoomIn','sndWaveFitSelection','sndWavePanLeft','sndWavePanRight'];let sndWaveHeaderAvailability='';
      const clampWaveStart=value=>Math.max(0,Math.min(1-1/waveZoom,value));const setWaveZoom=value=>{const center=waveStart+1/(waveZoom*2);waveZoom=Math.max(1,Math.min(32,value));waveStart=clampWaveStart(center-1/(waveZoom*2));draw()};document.getElementById('sndWaveFit').onclick=()=>{waveZoom=waveGain=1;waveStart=0;draw()};document.getElementById('sndWaveZoomOut').onclick=()=>setWaveZoom(waveZoom/1.6);document.getElementById('sndWaveZoomIn').onclick=()=>setWaveZoom(waveZoom*1.6);document.getElementById('sndWavePanLeft').onclick=()=>{waveStart=clampWaveStart(waveStart-1/waveZoom*.25);draw()};document.getElementById('sndWavePanRight').onclick=()=>{waveStart=clampWaveStart(waveStart+1/waveZoom*.25);draw()};document.getElementById('sndWaveAmplitudeDown').onclick=()=>{waveGain=Math.max(.25,waveGain/1.25);draw()};document.getElementById('sndWaveAmplitudeUp').onclick=()=>{waveGain=Math.min(8,waveGain*1.25);draw()};document.getElementById('sndWaveFitSelection').onclick=()=>{const duration=soundDuration();if(!duration||sndRangeStart===null||sndRangeEnd===null||sndRangeEnd<=sndRangeStart)return;waveZoom=Math.max(1,Math.min(32,duration/(sndRangeEnd-sndRangeStart)));waveStart=clampWaveStart(sndRangeStart/duration);draw()};
      if(!model.transfer)for(const id of sndWaveHeaderActions){const control=document.getElementById(id);control.ikemakerToolbarRun=()=>{if(!control.disabled)control.onclick();};}
      const sndHelpDialog=document.createElement('dialog');sndHelpDialog.className='viewer-toolbar-dialog snd-help-dialog';sndHelpDialog.setAttribute('aria-labelledby','sndHelpHeading');const sndHelpHeading=document.createElement('h2');sndHelpHeading.id='sndHelpHeading';sndHelpHeading.textContent='SND Viewer Help';sndHelpDialog.append(sndHelpHeading);for(const section of [document.getElementById('sndWhatEditing'),document.querySelector('.task-recipes')])if(section){section.open=true;sndHelpDialog.append(section)}const sndHelpActions=document.createElement('div');sndHelpActions.className='viewer-toolbar-dialog-actions';const sndHelpClose=document.createElement('button');sndHelpClose.textContent='Close';sndHelpClose.title='Close SND Viewer Help · Escape also closes this window';sndHelpClose.onclick=()=>sndHelpDialog.close();sndHelpActions.append(sndHelpClose);sndHelpDialog.append(sndHelpActions);document.body.append(sndHelpDialog);const sndHelp=document.getElementById('sndHelp');let sndHelpReturnFocus=null;sndHelp.onclick=()=>{sndHelpReturnFocus=document.activeElement;sndHelpDialog.showModal();sndHelpClose.focus()};sndHelpDialog.addEventListener('close',()=>{if(sndHelpReturnFocus?.isConnected)sndHelpReturnFocus.focus();sndHelpReturnFocus=null});
    </script></body>`)
    .replace("function syncQuickNav(){if(!selected){soundPositionReadout.textContent='No sound selected';return}const at=model.entries.findIndex(item=>item.archiveIndex===selected.archiveIndex);soundPosition.value=String(Math.max(0,at));soundPositionReadout.textContent=(at+1)+' / '+model.entries.length+' · '+selected.identity;soundGroupJump.value=String(selected.group);soundIndexJump.value=String(selected.index)}soundPosition.oninput=()=>{const item=model.entries[Number(soundPosition.value)];if(item){group=item.group;bucket=item.category;renderGroups();select(item)}};function exactSoundJump(){const target=model.entries.find(item=>item.group===Number(soundGroupJump.value)&&item.index===Number(soundIndexJump.value));if(target){group=target.group;bucket=target.category;renderGroups();select(target)}else{soundPositionReadout.textContent='Group, index not found';soundGroupJump.focus()}}", "function showSoundPosition(value){const at=Math.max(0,Math.min(model.entries.length-1,Math.round(Number(value)||0))),item=model.entries[at];soundPosition.value=String(at);soundPosition.setAttribute('aria-valuetext',(at+1)+' of '+model.entries.length);soundPositionReadout.textContent=item?(at+1)+' / '+model.entries.length+' · '+item.identity:'No sound selected'}function syncQuickNav(){if(!selected){soundPositionReadout.textContent='No sound selected';return}const at=model.entries.findIndex(item=>item.archiveIndex===selected.archiveIndex);showSoundPosition(at);soundGroupJump.value=String(selected.group);soundIndexJump.value=String(selected.index)}soundPosition.oninput=()=>showSoundPosition(soundPosition.value);soundPosition.onchange=()=>{const item=model.entries[Number(soundPosition.value)];if(item&&item.archiveIndex!==selected?.archiveIndex){group=item.group;bucket=item.category;renderGroups();select(item)}};function exactSoundJump(){const matches=model.entries.filter(item=>item.group===Number(soundGroupJump.value)&&item.index===Number(soundIndexJump.value)),target=selected&&matches.some(item=>item.archiveIndex===selected.archiveIndex)?selected:(matches.length===1?matches[0]:null);if(target){group=target.group;bucket=target.category;renderGroups();select(target)}else{soundPositionReadout.textContent=matches.length>1?'That group, index occurs '+matches.length+' times. Use the archive-position slider to choose the exact sound.':'Group, index not found';soundGroupJump.focus()}}")
    .replace('</script></body>', `
      ${require('./media_input').clientScript()}
      const soundChannelLabel=document.createElement('label');soundChannelLabel.className='muted';soundChannelLabel.textContent='Channels';const soundChannelFilter=document.createElement('select');soundChannelFilter.id='soundChannelFilter';soundChannelFilter.setAttribute('aria-label','Filter sounds by channel count');soundChannelFilter.style.cssText='display:block;width:100%;margin:4px 0 7px';for(const [value,label] of [['all','All channel counts'],['1','Mono (1 channel)'],['2','Stereo (2 channels)'],['other','Other / unknown']]){const option=document.createElement('option');option.value=value;option.textContent=label;soundChannelFilter.append(option)}soundChannelFilter.value=['1','2','other'].includes(saved.soundChannelFilter)?saved.soundChannelFilter:'all';soundChannelLabel.append(soundChannelFilter);soundQaFilter.parentElement.after(soundChannelLabel);const soundQaMatchBeforeChannels=soundQaMatch;soundQaMatch=e=>soundQaMatchBeforeChannels(e)&&(soundChannelFilter.value==='all'||(soundChannelFilter.value==='other'?![1,2].includes(e.channels):e.channels===Number(soundChannelFilter.value)));soundChannelFilter.onchange=()=>{renderEntries();soundSelectionStatus();save()};
      const markAllStereo=document.createElement('button');markAllStereo.id='markAllStereo';markAllStereo.textContent='Select All Stereo ('+model.entries.filter(e=>e.channels===2).length+')';markAllStereo.title='Replace all marks with every stereo sound in this archive, across all groups and filters.';markAllStereo.style.cssText='width:100%;margin:0 0 7px';soundChannelLabel.after(markAllStereo);markAllStereo.onclick=()=>{marked=new Set(model.entries.filter(e=>e.channels===2).map(e=>e.archiveIndex));renderEntries();soundSelectionStatus();save()};
      for(const [id,label] of [['exportMediaManifest','Export All With Manifest…'],['importMediaManifest','Import All From Manifest…']]) {
        const button=document.createElement('button');
        button.id=id;button.textContent=label;
        document.getElementById('exportMarked').after(button);
        button.onclick=()=>vscode.postMessage({type:id});
      }
      const duplicateSounds=document.createElement('button');duplicateSounds.id='duplicateSounds';duplicateSounds.textContent='Duplicate Sounds…';duplicateSounds.title='Duplicate current or marked sounds into free IDs after review; choose SND binary or existing build manifest.';document.getElementById('exportMarked').after(duplicateSounds);duplicateSounds.onclick=()=>vscode.postMessage({type:'duplicateSounds',...soundScopePayload()});
      const voiceSplit=document.createElement('button');voiceSplit.id='splitVoiceWav';voiceSplit.textContent='Voice Cut Drawer…';voiceSplit.title='Detect and name cuts from a WAV, then drag selected cuts onto this sound list to review their group and index.';document.getElementById('exportMarked').after(voiceSplit);voiceSplit.onclick=event=>vscode.postMessage({type:'splitVoiceWav',returnToBottomVoice:event.isTrusted&&Boolean(voiceSplit.closest('.snd-sound-bottom'))});${require('./snd_voice_drawer_client').clientScript()}
      const processAudio=document.createElement('button');processAudio.id='processAudio';processAudio.textContent='Process Audio…';processAudio.title='Preview and apply derived WAV operations to the current or marked sounds.';document.getElementById('exportMarked').after(processAudio);const openProcessAudio=workspaceShortcut=>vscode.postMessage({type:'processAudio',...soundScopePayload(),index:selected&&selected.archiveIndex,range:{start:sndRangeStart,end:sndRangeEnd},...(workspaceShortcut?{workspaceShortcut:true}:{})});processAudio.onclick=()=>openProcessAudio(false);processAudio.ikemakerOpenReview=()=>openProcessAudio(true);
      const convertStereoSounds=document.createElement('button');convertStereoSounds.id='convertStereoSounds';convertStereoSounds.textContent='Convert Marked Stereo to Mono…';convertStereoSounds.title='Review exactly the marked sounds, including hidden marks. Select All Stereo replaces marks across every group. Supports standard stereo PCM WAV, 8 or 16 bit.';document.getElementById('exportMarked').after(convertStereoSounds);convertStereoSounds.onclick=()=>vscode.postMessage({type:'convertStereoSounds',...soundScopePayload()});
      const renderEntriesBeforeChannelBadges=renderEntries;renderEntries=()=>{const result=renderEntriesBeforeChannelBadges();for(const button of document.querySelectorAll('#entries button')){const entry=model.entries.find(e=>String(e.archiveIndex)===button.dataset.soundArchiveIndex);if(entry){button.textContent+=' · '+(Number.isInteger(entry.channels)?entry.channels+'ch':'?ch');if(entry.channels===2&&entry.conversionIssue)button.title='Stereo · not convertible: '+entry.conversionIssue}}return result};
      const selectBeforeChannelEligibility=select;select=e=>{const result=selectBeforeChannelEligibility(e);if(e?.channels===2&&e.conversionIssue)document.getElementById('soundFormatStatus').textContent+=' · Stereo not convertible: '+e.conversionIssue;return result};
      const soundSelectionStatusBeforeChannels=soundSelectionStatus;soundSelectionStatus=()=>{const result=soundSelectionStatusBeforeChannels(),visible=new Set(visibleFilteredEntries().map(e=>e.archiveIndex)),hidden=[...marked].filter(index=>!visible.has(index)).length;document.getElementById('soundSelectionStatus').textContent+=' · '+model.entries.filter(e=>e.channels===2).length+' stereo in all groups'+(hidden?' · '+hidden+' marked hidden':'');return result};
      const metadataSorts=${JSON.stringify(require('./snd_sort').metadataSorts)},compareSoundMetadata=(${require('./snd_sort').compareSoundMetadata.toString()});
       for(const [value,label] of Object.entries(metadataSorts)){const option=document.createElement('option');option.value=value;option.textContent=label;soundSort.append(option)}
       const sndSortDirectionLabel=document.createElement('label');sndSortDirectionLabel.textContent='Metadata order ';const sndSortDirection=document.createElement('select');sndSortDirection.id='sndSortDirection';sndSortDirection.setAttribute('aria-label','Metadata sort direction');for(const [value,label] of [['asc','Ascending'],['desc','Descending']]){const option=document.createElement('option');option.value=value;option.textContent=label;sndSortDirection.append(option)}sndSortDirection.value=saved.soundSortDirection==='desc'?'desc':'asc';sndSortDirectionLabel.append(sndSortDirection);soundSort.after(sndSortDirectionLabel);const syncSndSortDirection=()=>{sndSortDirectionLabel.hidden=!Object.hasOwn(metadataSorts,soundSort.value)};sndSortDirection.onchange=()=>{renderGroups();renderEntries();soundSelectionStatus();save()};syncSndSortDirection();
      if(Object.hasOwn(metadataSorts,saved.soundSort))soundSort.value=saved.soundSort;syncSndSortDirection();
       const visibleEntriesBeforeMetadata=visibleEntries;visibleEntries=()=>Object.hasOwn(metadataSorts,soundSort.value)?visibleEntriesBeforeMetadata().sort((a,b)=>compareSoundMetadata(a,b,soundSort.value,sndSortDirection.value)):visibleEntriesBeforeMetadata();
       const renderGroupsBeforeMetadata=renderGroups;renderGroups=()=>{if(!Object.hasOwn(metadataSorts,soundSort.value))return renderGroupsBeforeMetadata();const root=document.getElementById('groups');root.textContent='';const label=document.createElement('p');label.className='muted';label.textContent='All sounds · '+metadataSorts[soundSort.value]+' '+sndSortDirection.value+' · '+model.entries.length+' · display order only';root.append(label)};
       soundSort.onchange=()=>{bucket=null;syncSndSortDirection();renderGroups();renderEntries();soundSelectionStatus();save()};
      const waveformActions=${JSON.stringify(sndWaveformActions.actions)}, waveformRangeValid=(${sndWaveformActions.rangeValid.toString()});
      const waveformDisclosure=document.querySelector('.snd-waveform-actions');
      const waveformRange=()=>({start:sndRangeStart,end:sndRangeEnd});
      let waveformAvailability='';
      let waveformDraftState={save:'Checking Process Audio…',discard:'Checking Process Audio…'};
      const waveformReason=action=>{
        if((document.getElementById('soundFileFilter')?.value||'current')!=='current') return 'Choose the current archive in the sound file filter.';
        if(action.draft)return waveformDraftState[action.draft];
        if(!selected || !soundReady() || !Number.isFinite(audio.duration) || audio.duration<=0 ||
            !Number.isFinite(selected.durationSeconds) || selected.durationSeconds<=0) return 'Wait for a current sound waveform.';
        if(action.id==='sndWaveDeselect' && sndRangeStart===null && sndRangeEnd===null) return 'Set an A or B marker first.';
        if(action.range && !waveformRangeValid(waveformRange(),selected.durationSeconds)) return 'Set a valid, nonempty A–B range on the current waveform first.';
        return '';
      };
      function refreshWaveformAvailability(){
        if(!waveformDisclosure)return;
        const reasons=waveformActions.map(waveformReason), next=JSON.stringify(reasons);
        if(next===waveformAvailability)return;
        waveformAvailability=next;
        waveformActions.forEach((action,index)=>{
          const reason=reasons[index];
          setSndControlAvailability(document.getElementById(action.id),{disabled:Boolean(reason),reason});
        });
        document.dispatchEvent(new Event('ikemaker-toolbar-state-changed'));
      }
      waveformDisclosure?.addEventListener('keydown',event=>{
        if(event.key==='Escape' && waveformDisclosure.open){event.preventDefault();event.stopPropagation();waveformDisclosure.open=false;waveformDisclosure.querySelector('summary').focus();}
      });
      if(waveformDisclosure){
        const requestWaveformDraft=()=>vscode.postMessage({type:'sndWaveformDraftReady'});
        requestWaveformDraft();
        window.addEventListener('message',({data})=>{
          if(data?.generation!==model.generation || data.sourceFingerprint!==model.sourceFingerprint)return;
          if(data.type==='connectedSndInventory'){
            waveformDraftState={save:'Checking Process Audio…',discard:'Checking Process Audio…'};
            refreshWaveformAvailability();
            requestWaveformDraft();
          }else if(data.type==='sndWaveformDraftState' && data.binding===connectedSndBinding){
            waveformDraftState=data.state;
            refreshWaveformAvailability();
          }
        });
      }
      for(const action of waveformActions){
        const button=document.getElementById(action.id);
        if(!button)continue;
        button.onclick=()=>{
          if(waveformReason(action))return;
          if(waveformDisclosure.open){waveformDisclosure.open=false;waveformDisclosure.querySelector('summary').focus();}
          if(action.draft){
            vscode.postMessage({type:'sndWaveformDraftAction',action:action.draft,binding:connectedSndBinding,
              generation:model.generation,sourceFingerprint:model.sourceFingerprint});
          }else if(action.id==='sndSelectAllSamples'){
            sndRangeStart=0;sndRangeEnd=selected.durationSeconds;
            updateSoundTransport(false);
            refreshSndControlAvailability();
          }else if(action.id==='sndWaveDeselect'){
            document.getElementById('sndRangeClear').click();
          }else vscode.postMessage({type:'processAudio',...soundScopePayload(),range:action.range?waveformRange():undefined,
            waveform:{operation:action.operation,binding:connectedSndBinding,generation:model.generation,sourceFingerprint:model.sourceFingerprint}});
        };
      }
      const sndAvailabilityFor=(${sndViewerControlAvailability.toString()});
      const sndAvailabilityText=(${sndViewerAvailabilityStatus.toString()});
      const restoreSndEntryFocus=(${restoreSndSoundFocus.toString()});
      function setSndControlAvailability(control,record){if(!control||!record)return;if(!control.dataset.sndEnabledTitle)control.dataset.sndEnabledTitle=control.title||'';control.disabled=Boolean(record.disabled);control.title=record.disabled?record.reason:control.dataset.sndEnabledTitle;control.setAttribute('aria-disabled',String(Boolean(record.disabled)));if(record.disabled){control.setAttribute('aria-describedby','sndAvailabilityStatus');control.setAttribute('aria-description',record.reason)}else{control.removeAttribute('aria-describedby');control.removeAttribute('aria-description')}}
       function refreshSndControlAvailability(){const visible=typeof visibleFilteredEntries==='function'?visibleFilteredEntries():[],rangeValid=sndRangeStart!==null&&sndRangeEnd!==null&&sndRangeEnd>sndRangeStart,selectedPosition=selected?visible.findIndex(item=>item.archiveIndex===selected.archiveIndex):-1,availabilityState={stereoCount:model.entries.filter(e=>e.channels===2).length,transferSource:model.transfer?.role==='source',entryCount:model.entries.length,selected:Boolean(selected),clipReady:soundReady(),selectedPosition,currentFile:(document.getElementById('soundFileFilter')?.value||'current')==='current',markedCount:marked.size,visibleCount:visible.length,rangeValid,rangeAny:sndRangeStart!==null||sndRangeEnd!==null,buildContextKnown:true,profileAvailable:Boolean(model.profile?.characterId),assigned:Boolean(model.profile?.definition),manifestAvailable:Boolean(model.profile?.definition?.buildManifestExists),duplicateIdentity:model.entries.some(item=>item.duplicateOf!==null)},records=sndAvailabilityFor(availabilityState);for(const [id,record] of Object.entries(records))setSndControlAvailability(document.getElementById(id),record);refreshWaveformAvailability();sndSoundAccordion?.sync();document.getElementById('sndAvailabilityStatus').textContent=sndAvailabilityText(availabilityState);if(!model.transfer){const next=JSON.stringify(sndWaveHeaderActions.map(id=>records[id]));if(next!==sndWaveHeaderAvailability){sndWaveHeaderAvailability=next;document.dispatchEvent(new Event('ikemaker-toolbar-state-changed'));}}}
       const selectBeforeSndAccessibility=select;select=e=>{const focusedIndex=document.activeElement?.dataset?.soundArchiveIndex,listRoot=document.getElementById('entries'),oldScroll=listRoot.scrollTop,result=selectBeforeSndAccessibility(e),displacedFocus=document.activeElement;listRoot.scrollTop=oldScroll;refreshSndControlAvailability();if(String(focusedIndex)===String(e?.archiveIndex))requestAnimationFrame(()=>restoreSndEntryFocus(document,e.archiveIndex,displacedFocus));return result};
      const soundSelectionStatusBeforeAccessibility=soundSelectionStatus;soundSelectionStatus=()=>{const result=soundSelectionStatusBeforeAccessibility();refreshSndControlAvailability();return result};
      const scheduleSndAvailability=()=>queueMicrotask(refreshSndControlAvailability);for(const id of ['sndRangeA','sndRangeB','sndRangeClear'])document.getElementById(id)?.addEventListener('click',scheduleSndAvailability);canvas.addEventListener('pointerup',scheduleSndAvailability);canvas.addEventListener('pointercancel',scheduleSndAvailability);audio.addEventListener('loadedmetadata',scheduleSndAvailability);
      const sndGroupTarget=(${sndGroupNavigationTarget.toString()}),restoreSndGroup=(${restoreSndGroupFocus.toString()}),renderGroupsBeforeSndAccessibility=renderGroups;renderGroups=()=>{const result=renderGroupsBeforeSndAccessibility(),root=document.getElementById('groups'),buttons=[...root.querySelectorAll('button')];for(const [index,button] of buttons.entries()){button.dataset.soundGroup=String(index);button.setAttribute('role','option');button.setAttribute('aria-selected',String(button.classList.contains('selected')))}if(!buttons.length){const empty=document.createElement('p');empty.className='muted';empty.textContent=model.groups.length?'No sound groups match this filter. Clear or change the group filter.':'This SND has no sound groups. Add WAV sources to the reviewed build plan first.';root.append(empty)}return result};document.getElementById('groups').addEventListener('keydown',event=>{const buttons=[...event.currentTarget.querySelectorAll('button')],at=buttons.indexOf(event.target),next=sndGroupTarget(buttons.map((_,index)=>({group:index})),at,event.key);if(next===null)return;event.preventDefault();const target=buttons[next];if(!target)return;target.click();const displaced=document.activeElement;requestAnimationFrame(()=>restoreSndGroup(document,next,displaced))});const renderEntriesBeforeSndAccessibility=renderEntries;renderEntries=()=>{const result=renderEntriesBeforeSndAccessibility(),root=document.getElementById('entries');if(!root.querySelector('button')){const empty=document.createElement('p');empty.className='muted';empty.textContent=model.entries.length?'No sounds match the current file, quality, mark, or text filters.':'This SND has no sounds. Add WAV sources to the reviewed build plan first.';root.append(empty)}syncOrganizerHighlight();return result};renderGroups();renderEntries();soundSelectionStatus();
       const sndNavigationButtons=new Set(['sndPlay','sndLoopPlay','sndPause','sndStop','sndPlayPause','sndPrevious','sndNext']);document.addEventListener('keydown',event=>{if(event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||!sndNavigationButtons.has(event.target?.id)||document.querySelector('dialog[open]'))return;if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();stepSound(event.key==='ArrowDown'?1:-1)}});
       for(const id of ['sndPlay','sndLoopPlay','sndPause','sndStop']){const button=document.getElementById(id);let pointerActivation=false;button.addEventListener('pointerdown',()=>{pointerActivation=true});button.addEventListener('click',()=>{if(!pointerActivation)return;pointerActivation=false;requestAnimationFrame(()=>{if(document.querySelector('dialog[open]')||!selected)return;const row=document.getElementById('entries').querySelector('[data-sound-archive-index="'+selected.archiveIndex+'"]');row?.focus({preventScroll:true})})});button.addEventListener('pointercancel',()=>{pointerActivation=false})}
      ${require('./list_drag_client').clientScript()}
      (${require('./snd_voice_drop_client').installVoiceDrop.toString()})({root:document.getElementById('entries'),post:message=>vscode.postMessage(message),model,selected:()=>selected,readPayload:readVoiceDragPayload});
      installListDrag({root:document.getElementById('entries'),selector:'[data-sound-archive-index]',edgeVelocity:listEdgeVelocity,allowed:()=>soundSort.value==='source'&&!document.getElementById('sndManifestMoveAt').disabled,drop:(source,target,after)=>{const sourceIndex=Number(source.dataset.soundArchiveIndex),targetIndex=Number(target.dataset.soundArchiveIndex);if(sourceIndex===targetIndex)return;const indices=marked.has(sourceIndex)?[...marked]:[sourceIndex];if(indices.includes(targetIndex))return;vscode.postMessage({type:'moveManifestRows',indices,targetIndex,after,generation:model.generation,sourceFingerprint:model.sourceFingerprint})}});
      document.getElementById('entries').title='Drag in Original archive order to review a SndMaker build-order move. The displayed binary archive order updates after Save and Rebuild.';
      refreshSndControlAvailability();
    </script></body>`)
    .replace("if(!buttons.length){const empty=document.createElement('p');empty.className='muted';empty.textContent=model.groups.length?", "if(!buttons.length&&!root.querySelector('p')){const empty=document.createElement('p');empty.className='muted';empty.textContent=model.groups.length?")
    .replace('</script></body>', `${require('./snd_names_search_client').viewerScript()}${soundTools?.clientScript() || ''}${waveformCenter?.script() || ''}${sampleSelection?.script() || ''}${waveNavigation?.script() || ''}${waveMenu?.script() || ''}${leftSound?.script() || ''}${leftFolds?.script() || ''}${bottomList?.script() || ''}${projectExplorer?.clientScript(model.headerDestinations.projectExplorer, {
      rail:'#organizePane', required:'', guard:'snd', label:'Sound sidebar view', canvas:'wave',
      message:headerDestinations.PROJECT_MESSAGE, focusMessage:'sndProjectExplorerFocus', projectionEvent:'ikemaker-snd-project-change'
    }) || ''}${header ? require('./snd_workspace_shortcuts').clientScript() : ''}${utilityStrip ? `\n;document.getElementById('previewPane').insertAdjacentHTML('beforeend',${JSON.stringify(utilityStrip.html())});\n${utilityStrip.clientScript()}\n` : ''}${statusRow?.script() || ''}${soundTools?require('./snd_pane_binding').script():''}</script></body>`)
    ;
}

async function chooseAudioEditor(resource) {
  const capabilities = hostCapabilities(); if (!capabilities.externalEditors) { vscode.window.showInformationMessage(missingCapabilityMessage('External audio editor selection', capabilities)); return ''; }
  const config = vscode.workspace.getConfiguration('ikemenZss', resource), current = config.get('audioEditorPath', '');
  const picked = await vscode.window.showOpenDialog({ title: 'Choose Audacity or another audio editor', canSelectMany: false, filters: { Applications: ['exe'] } });
  if (!picked || !picked[0]) return current;
  const target = configurationTarget(vscode, resource);
  await config.update('audioEditorPath', picked[0].fsPath, target);
  return picked[0].fsPath;
}

async function openProfile(filename) {
  let profilePath = soundProfile.locate(filename);
  if (!profilePath) {
    const root = characterRoot(filename), id = path.basename(root) || 'CHAR'; profilePath = path.join(root, soundProfile.PROFILE_FILENAME);
    const answer = await vscode.window.showInformationMessage(`Create a portable sound profile for ${id}?`, { modal: true, detail: 'This records split archives, native CommonFX prefixes, build manifests, and named sound events. It does not change the SND.' }, 'Create Profile');
    if (answer !== 'Create Profile') return;
    transactionalWrite(fs, profilePath, `${JSON.stringify(soundProfile.template(id), null, 2)}\n`, mutationOptions(profilePath, 'create-sound-profile', { allowExisting: false }));
  }
  await vscode.window.showTextDocument(vscode.Uri.file(profilePath), { preview: false });
}

function connectedSndItems(rows, archiveFirst = false) {
  return rows.map(({id,label,current,filename})=>{
    if (!archiveFirst) return {id,label,current};
    const basename = path.basename(filename);
    const sameName = rows.some(row=>row.filename!==filename && path.basename(row.filename).toLowerCase()===basename.toLowerCase());
    const scope = label.split(' · ')[0];
    return { id, current, label:sameName ? filename : scope==='Current' ? basename : basename+' · '+scope };
  });
}

function sndFileStamp(filename) {
  try {
    const value = fs.statSync(filename, { bigint:true });
    return value.isFile() ? [value.dev,value.ino,value.size,value.mtimeNs,value.ctimeNs].join(':') : '';
  } catch (_) { return ''; }
}

function bindConnectedSndNavigation(owner, api) {
  const bound = owner.headerDestinations, filename = owner.filename;
  const owners = [...new Set((owner.session.ownerDefs || []).map(file=>path.resolve(file)))];
  const [def] = owners;
  const standalone = connectedAssetInventory(filename, [], 'snd');
  const base = { binding:bound.binding, revision:bound.projection.revision, items:connectedSndItems(standalone,true), reason:'' };
  const refuse = reason=>({ ...base, reason });
  const dirty = file=>file && ((api.workspace.textDocuments || []).some(doc=>doc.isDirty && panelKey(doc.fileName)===panelKey(file)) || isClosingOwner(file));
  if (owners.length > 1) return refuse('Several DEFs use this SND. Open the exact character entity to switch connected files.');
  if (!def) return base;
  if (!bound.matchesBinding()) return refuse('The current SND changed. Reopen the exact viewer before switching files.');
  if (dirty(def)) return refuse('Save or revert the exact character DEF before switching SND files.');
  const profile = soundProfile.locate(def);
  if (dirty(profile)) return refuse('Save or revert the sound profile before switching SND files.');
  const inventory = ()=>connectedAssetInventory(filename, [def], 'snd');
  // A shared archive can be the current file, but a standalone or ambiguous file cannot prove an owner.
  const rows = inventory(), origin = rows.find(row=>row.current);
  if (!origin || origin.bindingKind==='current' || !origin.available || !sndFileStamp(def)) {
    return refuse('This SND has no verified character assignment for file switching.');
  }
  if (dirty(origin.definitionPath)) return refuse('Save or revert the assigning DEF before switching SND files.');
  const targets = rows.filter(row=>row.available && !dirty(row.definitionPath));
  const stampsFor = target=>[filename,def,origin.definitionPath,profile,target.filename,target.definitionPath].filter(Boolean).map(sndFileStamp).join('|');
  const signature = row=>JSON.stringify([row.id,row.ownerDef,row.bindingKind,row.definitionPath,row.declaredSffPath,row.available]);
  const checks = new Map(targets.filter(row=>!row.current).map(target=>{
    // Check both assignment identity and files again after the destination's asynchronous open checks.
    const stamp = stampsFor(target);
    return [target.id, { target, current:()=>{
      if (owner.headerDestinations!==bound || !bound.matchesBinding() || !sndFileStamp(target.filename) ||
          dirty(def) || dirty(origin.definitionPath) || dirty(target.definitionPath) || dirty(profile) ||
          soundProfile.locate(def)!==profile || stampsFor(target)!==stamp) return false;
      const fresh = inventory();
      return fresh.some(row=>signature(row)===signature(origin)) && fresh.some(row=>signature(row)===signature(target));
    }}];
  }));
  const reason = targets.length===1 && rows.length>1 ? 'Other connected SND assignments need review before switching files.' : '';
  return { ...base, items:connectedSndItems(targets,true), reason, checks };
}

async function openConnectedSnd(message, filename, ownerDefs, panel, api = vscode, closing = isClosingOwner) {
  const target = connectedAssetInventory(filename, ownerDefs || [], 'snd').find(item => item.id === message?.id);
  if (!target) { api.window.showWarningMessage('That connected SND is no longer available. Refresh the viewer and try again.'); return false; }
  if ((ownerDefs || []).some(closing)) { api.window.showWarningMessage('This character workbench is closing, so another SND was not opened.'); return false; }
  const opened = await api.commands.executeCommand('snd.openViewer', api.Uri.file(target.filename), panel.viewColumn, undefined, undefined, { ownerDefs });
  if (!opened) { api.window.showWarningMessage(`Could not focus ${path.basename(target.filename)}. The current SND viewer was left unchanged.`); return false; }
  return true;
}

function safeSndRetainedState(value,archive){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const entries=Array.isArray(archive?.entries)?archive.entries:[],valid=new Set(entries.map(item=>item.archiveIndex)),marked=Array.isArray(value.marked)?[...new Set(value.marked.filter(item=>Number.isSafeInteger(item)&&valid.has(item)).slice(0,4096))]:[];
  const selected=Number.isSafeInteger(value.selected)&&valid.has(value.selected)?value.selected:null,group=Number.isSafeInteger(value.group)?value.group:(selected!==null?entries.find(item=>item.archiveIndex===selected)?.group:null);
  const allowedSorts = new Set(['organizer','number','category','name','groupName','indexName','source',...Object.keys(require('./snd_sort').metadataSorts)]), allowedQa = new Set(['all','issue','clipping','silence','dc','format','identityDuplicate','audioDuplicate','duration']);
  return Object.freeze({filename:String(archive?.filename||value.filename||''),archiveFingerprint:archive?sndBatchScope.archiveFingerprint(archive):String(value.archiveFingerprint||'').slice(0,128),group:Number.isSafeInteger(group)?group:null,selected,marked,groupSearch:String(value.groupSearch||'').slice(0,256),soundSearch:String(value.soundSearch||'').slice(0,256),markedOnly:value.markedOnly===true,bucket:typeof value.bucket==='string'?value.bucket.slice(0,128):null,soundSort:allowedSorts.has(value.soundSort)?value.soundSort:undefined,soundSortDirection:value.soundSortDirection==='desc'?'desc':'asc',soundQaFilter:allowedQa.has(value.soundQaFilter)?value.soundQaFilter:'all',soundRichFilter:['named','unnamed','mono','stereo','pcm','unreadable','duplicate','clipping','silence','dc'].includes(value.soundRichFilter)?value.soundRichFilter:'all',soundChannelFilter:['1','2','other'].includes(value.soundChannelFilter)?value.soundChannelFilter:'all',autoPlay:value.autoPlay!==false,volume:Math.max(0,Math.min(100,Number.isFinite(Number(value.volume))?Number(value.volume):80)),loop:value.loop===true});
}

function sndRetainedState(owner){
  if(owner?.unavailable)return Object.freeze({unavailable:true,entityIdentity:String(owner.entityIdentity||'')});
  return owner?.retainedState||Object.freeze({filename:String(owner?.filename||''),group:null,selected:null,marked:[],groupSearch:'',soundSearch:'',markedOnly:false,bucket:null,soundSort:owner?.transferPinned?'number':'organizer',soundSortDirection:'asc',soundQaFilter:'all',soundChannelFilter:'all',autoPlay:true,volume:80,loop:false});
}
function publishSndHistoryUnavailable(filename,reason='Open the exact SND Viewer to use its edit history.',services={}){if(!filename)return false;try{return(services.updateHistoryState||require('./snd_browser').updateHistoryState)(filename,{available:false,undo:false,redo:false,reason})}catch(_){return false}}
function publishSndHistoryOwnerUnavailable(owner,filename,reason,services={}){if(!owner||owner.transferPinned)return false;return publishSndHistoryUnavailable(filename,reason,services)}
function publishSndHistoryState(owner,filename,history,services={}){if(!owner||owner.transferPinned||owner.disposed||owner.unavailable||!filename)return false;try{return(services.updateHistoryState||require('./snd_browser').updateHistoryState)(filename,{available:true,undo:Boolean(history?.undo?.length),redo:Boolean(history?.redo?.length),reason:''})}catch(_){return false}}

function suspendSndPanel(owner,descriptor,reason,services={}){
  require('./asset_workspace').suspend(owner.panel);
  publishSndHistoryOwnerUnavailable(owner,owner.filename,'The exact SND Viewer is unavailable. Reopen it to use edit history.',services);
  if(owner.filename&&owner.retainedState)owner.retainedStates.set(panelKey(owner.filename),owner.retainedState);
  owner.generation++;owner.unavailable=true;owner.entityIdentity=String(descriptor?.identity||descriptor?.id||'');owner.panel.viewerReady=false;
  sndPanelMessageHandlers.get(owner.panel)?.dispose?.();sndPanelMessageHandlers.delete(owner.panel);sndPanelsByFile.release(owner.panel);
  const ownerFile=typeof descriptor?.ownerFile==='string'?path.resolve(descriptor.ownerFile):'',kind=String(descriptor?.kind||descriptor?.type||'workspace'),registry=services.contextRegistry||require('./authoring_context_registry');
  rebindCharacterPanel(owner.panel,ownerFile||owner.filename,kind==='character'&&ownerFile?[ownerFile]:[]);owner.filename=ownerFile||owner.filename;
  registry.registerAuthoringPanel(owner.panel,{type:kind,key:ownerFile||owner.entityIdentity||kind,label:String(descriptor?.label||kind),root:ownerFile?path.dirname(ownerFile):'',ownerDef:kind==='character'?ownerFile:'',files:ownerFile?[ownerFile]:[]});
  owner.panel.title=`SND · ${String(descriptor?.label||'Unavailable')}`;owner.panel.webview.html=(services.unavailableHtml||require('./entity_unavailable_view').entityUnavailableHtml)({surface:'snd.viewer',label:String(descriptor?.label||'Selected entity'),reason});return owner;
}

function createSndRetargetAdapter(panel,services={}){
  const owner=sndPanelOwners.get(panel);if(!owner)throw new Error('SND retargeting requires a populated SND viewer panel.');
  const resolver=services.resolveTargets||require('./entity_target_resolver').resolveEntityTargets,stillCurrent=services.targetsStillCurrent||require('./entity_target_resolver').targetsStillCurrent,repopulate=services.populate||populate,fileSystem=services.fs||fs;
  const fingerprint=filename=>hash(fileSystem.readFileSync(filename));
  return{
    id:owner.transferPinned?`snd.viewer.transfer.${owner.transferRole||'endpoint'}`:'snd.viewer',surfaceId:'snd.viewer',transferPinned:owner.transferPinned===true,
    async supports(){return !owner.disposed&&!owner.transferPinned;},
    async prepare(transaction){
      if(owner.disposed)return{ok:false,reason:'The SND viewer closed during switching.'};
      if(owner.busy)return{ok:false,reason:'Wait for the current SND viewer operation to finish.'};
      const retainedState=sndRetainedState(owner),capture=owner.unavailable?{unavailable:true,descriptor:transaction.from}:{unavailable:false,filename:owner.filename,ownerDefs:[...(owner.session?.ownerDefs||[])],retainedState,sourceFingerprint:owner.sourceFingerprint,archive:owner.archive};
      if(transaction.to.kind!=='character')return{ok:true,capture,target:null,retainedState,ownerGeneration:owner.generation};
      let targets;try{targets=resolver(transaction.to,services);}catch(error){return{ok:true,capture,target:null,targetReason:error.message,retainedState,ownerGeneration:owner.generation};}
      if(!targets.snd?.available)return{ok:true,capture,target:null,targetReason:targets.snd?.reason||'No SND applies to this character.',retainedState,ownerGeneration:owner.generation};
      const filename=path.resolve(targets.snd.filename),sourceFingerprint=fingerprint(filename),archive=readSnd(filename),destinationState=transaction.toState?.adapterRetainedState?.['snd.viewer']||owner.retainedStates.get(panelKey(filename))||null;
      return{ok:true,capture,target:{filename,sourceFingerprint,archive,targets,ownerDefs:[path.resolve(transaction.to.ownerFile)],retainedState:safeSndRetainedState(destinationState,archive)},retainedState,ownerGeneration:owner.generation};
    },
    async validate(_transaction,prepared){
      if(owner.disposed||owner.busy||owner.generation!==prepared.ownerGeneration)return{ok:false,reason:'The SND viewer changed while switching.'};
      if(!prepared.target)return true;
      try{return fingerprint(prepared.target.filename)===prepared.target.sourceFingerprint&&stillCurrent(prepared.target.targets,services)||{ok:false,reason:'The destination SND or its exact DEF assignment changed while switching.'};}catch(_){return{ok:false,reason:'The destination SND became unavailable while switching.'};}
    },
    async commit(transaction,prepared){
      if(owner.disposed||owner.busy||owner.generation!==prepared.ownerGeneration)throw new Error('The SND viewer changed before switching.');
      if(!prepared.target){suspendSndPanel(owner,transaction.to,prepared.targetReason||'This entity has no applicable SND resource.',services);prepared.committed=true;return;}
      const rebound=await repopulate(panel,prepared.target.filename,{ownerDefs:prepared.target.ownerDefs,archive:prepared.target.archive,sourceFingerprint:prepared.target.sourceFingerprint,retainedState:prepared.target.retainedState});
      if(!rebound||path.resolve(rebound.filename)!==prepared.target.filename)throw new Error('The SND viewer could not adopt the destination sound archive.');prepared.committed=true;
    },
    async rollback(transaction,prepared){
      if(!prepared?.committed||prepared.rolledBack)return;
      if(prepared.capture?.unavailable)suspendSndPanel(owner,transaction.from,'This entity has no applicable SND resource.',services);
      else if(prepared.capture?.filename){
        const currentFingerprint=fingerprint(prepared.capture.filename),same=currentFingerprint===prepared.capture.sourceFingerprint,rebound=await repopulate(panel,prepared.capture.filename,{ownerDefs:prepared.capture.ownerDefs,...(same?{archive:prepared.capture.archive}:{sourceFingerprint:currentFingerprint}),retainedState:prepared.capture.retainedState});
        if(!rebound||path.resolve(rebound.filename)!==path.resolve(prepared.capture.filename))throw new Error('The SND viewer could not restore its prior exact sound archive.');
      }
      prepared.rolledBack=true;prepared.committed=false;
    }
  };
}

async function populate(panel, filename, session = {}) {
  filename=path.resolve(filename);
  const ownerDefs=[...new Set([...(session.ownerDefs||[]),session.ownerDef].filter(value=>typeof value==='string'&&path.isAbsolute(value)).map(value=>path.resolve(value)))];
  if(ownerDefs.some(isClosingOwner)||isClosingFile(filename)){panel.dispose();return false;}
  session.ownerDefs=ownerDefs;
  const prior=sndPanelOwners.get(panel),transferPinned=session.transferPinned===true||(prior?.transferPinned===true&&session.transferPinned!==false),transferRole=String(session.transferRole||prior?.transferRole||(transferPinned?'endpoint':'')),transferSessionId=String(session.transferSessionId||prior?.transferSessionId||''),transferCallbacks=session.transferCallbacks||prior?.transferCallbacks||null;
  if(transferPinned)require('./asset_workspace').pinTransfer(panel,transferSessionId);
  const priorFilename=prior?.filename||'',switchingFile=Boolean(priorFilename&&panelKey(priorFilename)!==panelKey(filename));
  if(prior?.transferPinned&&switchingFile)throw new Error('A pinned SND Transfer endpoint can only change through its explicit local Transfer action.');
  // Read and fingerprint the destination before changing the ordinary-panel
  // binding. A failed retarget must leave the original viewer and its browser
  // history live rather than announcing a switch that never committed.
  const preparedArchive=session.archive||readSnd(filename),preparedProfileRecord=session.profileRecord||profileFor(filename),preparedSourceFingerprint=String(session.sourceFingerprint||hash(fs.readFileSync(filename)));
  const binding=transferPinned?{ok:true}:sndPanelsByFile.claim(panel,filename,{multiple:session.assetOpenMode==='new'||(prior?.session?.assetOpenMode==='new'&&!switchingFile)});if(!binding.ok)return false;
  if(switchingFile)publishSndHistoryOwnerUnavailable(prior,priorFilename,'That SND Viewer switched to another file. Reopen this exact SND to use its edit history.');
  activeSndPanel = panel;
  sndPanels.add(panel);
  let owner=sndPanelOwners.get(panel);
  if(!owner){
    owner={panel,filename,session,generation:0,busy:0,disposed:false,unavailable:false,retainedState:null,retainedStates:new Map(),assetHistories:new Map(),transferPinned,transferRole,transferSessionId,transferCallbacks,transferHandleId:''};sndPanelOwners.set(panel,owner);
    registerCharacterPanel(panel,filename,'snd',undefined,{ownerDefs,standalone:session.standalone===true&&!ownerDefs.length,onOwnersChanged:changed=>{
      owner.session.ownerDefs=changed;
      const binding = { generation: owner.generation, sourceFingerprint: owner.sourceFingerprint };
      const previous = owner.headerDestinations;
      // Retargeting rebuilds the page. Same-archive owner changes update only its shortcuts.
      if (previous?.session.bindingGeneration === owner.generation && previous.session.sndPath === owner.filename && !owner.transferPinned) {
        owner.headerDestinations = headerDestinations.bind(owner, vscode, previous);
        panel.webview.postMessage({ type:headerDestinations.STATE, ...binding, projection:owner.headerDestinations.projection });
      }
      panel.webview.postMessage({type:'sessionOwners',ownerDefs:changed,...binding});
      owner.connectedSndNavigation = owner.headerDestinations ? bindConnectedSndNavigation(owner,vscode) : null;
      const navigation = owner.connectedSndNavigation;
      panel.webview.postMessage({type:'connectedSndInventory',...binding,items:navigation?.items ?? connectedSndItems(connectedAssetInventory(owner.filename,changed,'snd')),
        binding:navigation?.binding,revision:navigation?.revision,reason:navigation?.reason});
    }});
    panel.onDidChangeViewState(event=>{if(!event.webviewPanel.active)return;activeSndPanel=event.webviewPanel;if(owner.transferPinned)Promise.resolve(handleLaunchMessage({type:'viewerToolbarReady',surface:'snd'},owner.filename,'snd',panel)).catch(()=>{});});
    panel.onDidDispose(()=>{require('./stage_attached_move_lab').disposeStageReturn(owner.session.stageReturn?.reference);publishSndHistoryOwnerUnavailable(owner,owner.filename,'The exact SND Viewer closed. Reopen it to use edit history.');owner.disposed=true;owner.sndImport?.close('');owner.generation++;require('./snd_gesture_service').disposed(panel);owner.stopWatchingWaveformDraft?.();sndPanelMessageHandlers.get(panel)?.dispose?.();sndPanelMessageHandlers.delete(panel);sndPanels.delete(panel);if(!owner.transferPinned)sndPanelsByFile.release(panel);try{owner.transferCallbacks?.closed?.(owner.transferHandleId||'')}catch(_){}sndPanelOwners.delete(panel);if(activeSndPanel===panel)activeSndPanel=null;});
  }else{
    if(owner.filename&&owner.retainedState)owner.retainedStates.set(panelKey(owner.filename),owner.retainedState);
    owner.generation++;owner.filename=filename;owner.session={...owner.session,...session,ownerDefs};owner.unavailable=false;rebindCharacterPanel(panel,filename,ownerDefs);
  }
  owner.filename=filename;owner.session={...owner.session,...session,ownerDefs,transferPinned,transferRole,transferSessionId};owner.transferPinned=transferPinned;owner.transferRole=transferRole;owner.transferSessionId=transferSessionId;owner.transferCallbacks=transferCallbacks;owner.unavailable=false;owner.retainedState=session.retainedState||owner.retainedStates.get(panelKey(filename))||null;owner.sndImport?.close('');owner.generation++;panel.viewerReady=false;
  let archive=preparedArchive,profileRecord=preparedProfileRecord;const resource = vscode.Uri.file(filename),historyKey=panelKey(filename);if(!owner.assetHistories.has(historyKey))owner.assetHistories.set(historyKey,{undo:[],redo:[]});const assetHistory=owner.assetHistories.get(historyKey);
  owner.sourceFingerprint=preparedSourceFingerprint;owner.archive=archive;owner.profileRecord=profileRecord;
  const publishHistory=()=>{if(owner.filename===filename&&!owner.disposed)require('./edit_history_controls').publish(panel,assetHistory);return publishSndHistoryState(owner,filename,assetHistory);};
  const notifyViewer = (message, severity = 'info') => {
    // Actionless notices must not hold the serialized Viewer queue.
    void Promise.resolve().then(() => severity==='warning' ?
      vscode.window.showWarningMessage(message) : vscode.window.showInformationMessage(message)).catch(() => {});
  };
  const trackWrite=(target,content,options)=>{const resolved=path.resolve(target),before=fs.existsSync(resolved)?fs.readFileSync(resolved):null,result=transactionalWrite(fs,resolved,content,options),after=fs.readFileSync(resolved);if(before){assetHistory.undo.push({files:[{target:resolved,before,after}]});if(assetHistory.undo.length>100)assetHistory.undo.shift();assetHistory.redo.length=0;publishHistory()}return result};
  const trackWriteSet=(writes,options)=>{const records=writes.map(([target])=>{const resolved=path.resolve(target);return{target:resolved,before:fs.existsSync(resolved)?fs.readFileSync(resolved):null}}),result=transactionalWriteSet(fs,writes,options);for(const record of records)record.after=fs.existsSync(record.target)?fs.readFileSync(record.target):null;if(records.every(record=>record.before&&record.after)){assetHistory.undo.push({files:records});if(assetHistory.undo.length>100)assetHistory.undo.shift();assetHistory.redo.length=0;publishHistory()}return result};
  // Sound edits commit in the extension host. A restored, hidden webview may stop
  // answering after the destination gains focus; its acknowledged playback state is sufficient.
  const captureWhenHidden = () => {
    if (owner.disposed || owner.unavailable || owner.transferPinned || owner.busy || owner.filename !== filename ||
        owner.generation !== generation || !owner.retainedState || panel.visible !== false) return null;
    if (owner.retainedState.archiveFingerprint !== sndBatchScope.archiveFingerprint(archive)) return null;
    return { state: { ...owner.retainedState, sessionOwnerDefs: ownerDefs, sessionOwnershipVersion: 1 } };
  };
  const refresh = (reloadArchive = false) => { if(owner.disposed||owner.filename!==filename)return false;if (reloadArchive){archive = readSnd(filename);owner.sourceFingerprint=hash(fs.readFileSync(filename));} profileRecord = profileFor(filename);owner.archive=archive;owner.profileRecord=profileRecord;owner.headerDestinations=owner.transferPinned?null:headerDestinations.bind(owner,vscode);owner.connectedSndNavigation=owner.headerDestinations?bindConnectedSndNavigation(owner,vscode):null;const modelSession={...owner.session,connectedSndNavigation:owner.connectedSndNavigation,headerDestinations:owner.headerDestinations?.projection,resourceSource:panel.webview.cspSource,generation:owner.generation,sourceFingerprint:owner.sourceFingerprint,retainedState:owner.retainedState}; panel.webview.html = require('./asset_workspace').decorate(panel,filename,'snd',(transferPinned?String:require('./snd_gesture_client').inject)(organizedViewerHtml(clientModel(archive, profileRecord, workspaceExperience('snd', mode('assets', resource)),modelSession))),false,captureWhenHidden);return true; };
  owner.writeName=trackWrite;owner.refreshNames=()=>refresh(true);
  owner.historyAction=async direction=>{direction=direction==='redo'?'redo':'undo';const source=assetHistory[direction],target=assetHistory[direction==='undo'?'redo':'undo'],entry=source[source.length-1];if(!entry){publishHistory();notifyViewer(`There is no SND viewer change to ${direction}.`);return false;}for(const file of entry.files){const expected=direction==='undo'?file.after:file.before,current=fs.readFileSync(file.target);if(hash(current)!==hash(expected))throw new Error(`${path.basename(file.target)} changed outside this viewer. Reopen it before using ${direction}.`)}const writes=entry.files.map(file=>[file.target,direction==='undo'?file.before:file.after]);transactionalWriteSet(fs,writes,mutationOptions(filename,`snd-viewer-${direction}`,{expectedHashes:Object.fromEntries(entry.files.map(file=>[path.resolve(file.target),hash(direction==='undo'?file.after:file.before)])),aggregateJournal:true}));source.pop();target.push(entry);refresh(true);require('./snd_browser').refresh(filename);publishHistory();notifyViewer(`${direction==='undo'?'Undid':'Redid'} the latest SND viewer change.`);return true;};
  const resolveBatchManifest = async () => {
    const definition = archiveDefinition(profileRecord, filename);
    try { return {manifestPath:manifestFor(definition)}; } catch (_) {}
    if (archive.entries.some(item => item.duplicateOf !== null)) { await vscode.window.showErrorMessage('Resolve duplicate group/index entries before adding sounds. The current SND contains repeated group/index identities that cannot be represented safely.'); return null; }
    const ownerRoot = profileRecord?.root || path.dirname(filename);
    const workspaceId = definition?.id || path.basename(filename, path.extname(filename)).normalize('NFC').replace(/[^A-Za-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '') || 'sounds';
    if (!workspaceId || /^\.{1,2}$|[\\/:]/.test(workspaceId)) throw Error('Choose a valid sound build workspace ID.');
    const buildRoot = path.join(ownerRoot, '.ikemen-tools', 'sound-build', workspaceId);
    const manifestPath = path.join(buildRoot, 'build.txt');
    if (fs.existsSync(manifestPath)) return {manifestPath};
    // Prepare the first build entirely in memory. Even the profile stays unchanged on Cancel.
    const entries = [], writes = [], expectedHashes = {};
    for (const item of archive.entries) {
      const source = 'wav/'+item.group+'_'+item.index+'.wav';
      writes.push([path.join(buildRoot, source), soundBuffer(archive, item)]);
      entries.push({source, group:item.group, index:item.index});
    }
    const output = path.relative(buildRoot, filename).replace(/\\/g, '/');
    const manifestBytes = Buffer.from(soundBuild.stringify({output,entries}));
    if (definition && profileRecord?.profile) {
      const file = profileRecord.filename, profile = JSON.parse(JSON.stringify(profileRecord.profile));
      const row = profile.archives.find(item=>String(item.id)===String(definition.id));
      if (!row) throw Error('Refresh the current sound profile before adding WAV files.');
      row.buildManifest = path.relative(profileRecord.root, manifestPath).replace(/\\/g, '/');
      expectedHashes[path.resolve(file)] = hash(fs.readFileSync(file));
      writes.push([file,JSON.stringify(profile,null,2)+'\n']);
    }
    return {manifestPath, seed:{manifestBytes,writes,expectedHashes,profilePath:profileRecord?.filename}};
  };
  async function addReviewedWavs(message, entry, paths, dropped) {
    const fingerprint=owner.sourceFingerprint, profile=profileRecord;
    if (message.generation!==generation || message.sourceFingerprint!==fingerprint)
      throw Error('The sound destination changed. Start Add sounds again.');
    const ownerDefs=JSON.stringify(owner.session.ownerDefs||[]);
    const dirty = f => f && vscode.workspace.textDocuments.some(d=>d.isDirty && d.uri?.fsPath && panelKeyForBatch(d.uri.fsPath)===panelKeyForBatch(f));
    const assertCurrent=()=>{
      const current=profileFor(filename);
      if (vscode.workspace.isTrusted!==true || owner.disposed || owner.unavailable || owner.transferPinned ||
          JSON.stringify(owner.session.ownerDefs||[])!==ownerDefs || dirty(profile?.filename) || dirty(filename) ||
          owner.generation!==generation || owner.filename!==filename || owner.sourceFingerprint!==fingerprint ||
          hash(fs.readFileSync(filename))!==fingerprint || hash(archive.buffer)!==fingerprint ||
          current?.filename!==profile?.filename || JSON.stringify(current?.profile)!==JSON.stringify(profile?.profile))
        throw Error('The SND or its sound profile changed. Reopen the intended sound and review again.');
    };
    const say=message=>panel.webview.postMessage({type:'sndImportStatus',generation,sourceFingerprint:fingerprint,message});
    try {
    assertCurrent();
    if (owner.sndImport?.open) { await owner.sndImport.show(); throw Error('Finish or cancel the sounds that are open here first.'); }
    const batch=await resolveBatchManifest();
    if (!batch) return await say('');
    if (!dropped && !paths) {
      const picked=await vscode.window.showOpenDialog({title:'Add WAV files to '+path.basename(filename),canSelectMany:true,filters:{WAV:['wav']}});
      paths=(picked||[]).map(item=>item.fsPath);
      if (!paths.length) return await say('');
    }
    let staged=null, handed=false;
    const labels=new Map(), workspace=require('./snd_intake_workspace'), formats=new Map();
    try {
    if (dropped) {
      assertCurrent();
      staged=require('./explorer_file_drop').stageDroppedWavs(dropped);
      staged.paths.forEach((file,index)=>labels.set(file,dropped[index].name+' (dropped file)'));
      paths=staged.paths;
    }
    const state=await workspace.prepareBatch({manifestPath:batch.manifestPath,seed:batch.seed,paths,hint:{kind:'append'},formats});
    if (!state) return await say('Stopped. Nothing was added.');
    if (!state.candidate) throw Error('None of these files is an 8- or 16-bit PCM mono or stereo WAV. Nothing was added.');
    assertCurrent();
    const options={
      async reviewBatch(state,operations) {
        assertCurrent();
        const output=path.resolve(path.dirname(state.manifestPath),state.manifest.output);
        if (panelKeyForBatch(output)!==panelKeyForBatch(filename))
          throw Error('This manifest builds a different SND. Correct the sound profile before adding WAV files.');
        const lines=operations.map(op=>op.action+' '+op.group+','+op.index+' — '+(labels.get(op.sourcePath)||op.sourcePath));
        const detail=[filename,state.manifestPath,...(batch.seed?['Create the build manifest and retain existing WAVs.',...Object.keys(batch.seed.expectedHashes).map(f=>'Update profile: '+f)]:[]),...lines].join('\n');
        const choice=await vscode.window.showWarningMessage('Apply WAV intake and build this SND?',
          {modal:true,detail},'Apply and Build');
        if(choice!=='Apply and Build')return false;
        assertCurrent();
        return true;
      },
      assertCurrent(){
        assertCurrent();
        if(dirty(batch.manifestPath)) throw Error('Save or revert the edited sound manifest first.');
      }
    };
    const sourceBytes=(group,index)=>{const row=archive.entries.find(item=>item.group===group&&item.index===index);return row&&soundBuffer(archive,row)};
    const current=owner.sndImport=require('./snd_import_prompt').createImport({state, rejected:state.admission.rejected, formats, target:filename, existing:sourceBytes, current:options.assertCurrent,
      nameOf:file=>path.basename(file), defaults:{group:entry?.group ?? 0,index:entry ? Math.min(65535,entry.index+1) : 0},
      post:message=>panel.webview.postMessage({...message,generation,sourceFingerprint:fingerprint}),
      closed:()=>{if(owner.sndImport===current)owner.sndImport=null;staged?.dispose()},
      finish:async draft=>{
        const result=await workspace.finishBatch(state,draft,options);
        if(!result)return null;
        // The page is rebuilt for the new archive, so the prompt closes before that.
        if(result.build?.built){await current.close('');refresh(true);return 'Added.'}
        profileRecord=profileFor(filename);return 'The WAV files were kept, but the SND was not updated.';
      }});
    handed=true;
    await say('');
    await current.show();
    } finally { if(!handed)staged?.dispose(); }
    } catch (error) { await say(error.message); throw error; }
    function panelKeyForBatch(f){return process.platform==='win32'?path.resolve(f).toLowerCase():path.resolve(f)}
  }
  panel.title = `${transferPinned?`Transfer ${transferRole} · `:''}${characterLabel(filename)} · SND: ${path.basename(filename)}`; panel.webview.options = { enableScripts: true };
  sndPanelMessageHandlers.get(panel)?.dispose?.();sndPanelMessageHandlers.delete(panel);const generation=owner.generation;
  owner.stopWatchingWaveformDraft?.();
  const waveformOrigin = () => {
    const bound=owner.headerDestinations;
    return {panel,binding:bound?.binding,current:()=>{
      if (!bound || owner.headerDestinations!==bound || !bound.matchesBinding() || isClosingFile(filename) || vscode.workspace.isTrusted===false) return false;
      if (!owner.session.ownerDefs?.length) return true;
      const route=bound.ownerRoute();
      return route.available && !route.dirty;
    }};
  };
  const publishWaveformDraft = () => {
    if(owner.disposed || owner.unavailable || owner.generation!==generation || owner.transferPinned)return;
    const origin=waveformOrigin();
    void Promise.resolve(panel.webview.postMessage({type:'sndWaveformDraftState',generation,binding:origin.binding,
      sourceFingerprint:owner.sourceFingerprint,state:sndWaveformReview.state(filename,origin)})).catch(()=>{});
  };
  owner.stopWatchingWaveformDraft=owner.transferPinned?null:sndWaveformReview.watch(filename,publishWaveformDraft);
  const receive=async (message) => { if(owner.disposed||owner.generation!==generation||owner.filename!==filename)return;try {
    if(message.type==='sndWaveformDraftReady'){publishWaveformDraft();return;}
    if(message.type==='sndWaveformDraftAction'){
      const origin=waveformOrigin();
      if(!['save','discard'].includes(message.action) || message.binding!==origin.binding || message.generation!==generation ||
          message.sourceFingerprint!==owner.sourceFingerprint || panel.active!==true || panel.visible===false || !origin.current()){
        throw Error('The exact SND Viewer changed. Reopen it before acting on a waveform draft.');
      }
      await sndWaveformReview.act(vscode,filename,origin,message.action);
      return;
    }
    if(['sndRenameGroupNumber','sndRenumberIndex','sndDeleteGroup','sndExportGroup','sndImportProjectGroup'].includes(message.type)){
      const renumberIndex=message.type==='sndRenumberIndex';
      const deleting=message.type==='sndDeleteGroup';
      const exporting=message.type==='sndExportGroup';
      const importing=message.type==='sndImportProjectGroup';
      const operation=renumberIndex?'renumbering this sound index':importing?'importing a group':exporting?'exporting a group':deleting?'deleting a group':'renumbering';
      const origin=waveformOrigin(), sourceHash=hash(archive.buffer);
      const verifyContext=()=>{
        if(owner.transferPinned || panel.active!==true || panel.visible===false || !origin.current() ||
            message.binding!==origin.binding || message.generation!==generation ||
            message.sourceFingerprint!==owner.sourceFingerprint || hash(fs.readFileSync(filename))!==sourceHash) {
          throw Error('The owning SND Viewer, archive, or character assignment changed. Reopen it before '+operation+'.');
        }
        if(exporting)return;
        if(sndWaveformReview.hasOpen(filename)) throw Error('Finish or close Process Audio for this SND before '+operation+'.');
        const recovery=require('./media_recovery_snapshots');
        if (recovery.enabled(vscode,filename)) {
          const snapshot=recovery.current().read(filename,'snd-audio',sourceHash);
          if (snapshot && !snapshot.stale) throw Error('Open Process Audio and resolve the retained audio draft before '+operation+'.');
        }
      };
      verifyContext();
      if (renumberIndex) {
        const {archiveIndex,group,number}=message;
        const row=Number.isSafeInteger(archiveIndex) && archive.entries[archiveIndex];
        if (!row || row.group!==group || row.index!==number) throw Error('Open the exact physical sound before renumbering its index.');
        const occupied = index=>archive.entries.some(other=>other.archiveIndex!==archiveIndex && other.group===group && other.index===index);
        if (occupied(number)) throw Error('This group and index identify more than one physical sound. Renumbering requires a unique current ID.');
        const verifySelection=async()=>{
          let selection;
          const captured=await require('./asset_workspace').capture(panel,snapshot=>{selection=snapshot.reference;},'snd-renumber-index');
          verifyContext();
          if(!captured || selection?.archiveIndex!==archiveIndex || selection.group!==group || selection.number!==number) {
            throw Error('The active sound changed. Open the exact sound and review its new index again.');
          }
        };
        const validateInput=value=>{
          if(typeof value!=='string' || !/^\d+$/.test(value) || Number(value)>2147483647) return 'Enter a whole sound index from 0 through 2147483647.';
          if(Number(value)===number) return 'Enter a different index.';
          if(occupied(Number(value))) return 'That group and index are already occupied. Choose a free index in this group.';
          return undefined;
        };
        await verifySelection();
        const value=await vscode.window.showInputBox({
          title:'Renumber index for '+row.identity,
          prompt:'Choose an unused index in group '+group+' for this physical sound.',
          value:String(number),validateInput
        });
        if (value===undefined) return;
        const invalid=validateInput(value);
        if (invalid) throw Error(invalid);
        await verifySelection();
        const to=Number(value), updated=group+','+to;
        const bytes=require('./snd_direct_edit').renumberSoundsInSnd(archive,[archiveIndex],undefined,new Map([[archiveIndex,to]]));
        const detail=[filename,row.identity+' → '+updated+' (physical row '+(archiveIndex+1)+')',
          'Only this index changes. Group, physical order and all WAV bytes are preserved. Marks and filters do not change the scope.',
          'PlaySnd/ZSS references, profile events and display labels stay at their existing IDs. A build from the old SndMaker manifest can restore the old index.'].join('\n');
        const answer=await vscode.window.showWarningMessage('Renumber sound '+row.identity+' to '+updated+'?',{modal:true,detail},'Renumber Index');
        if(answer!=='Renumber Index') return;
        await verifySelection();
        trackWrite(filename,bytes,mutationOptions(filename,'snd-renumber-index',{expectedHash:sourceHash}));
        refresh(true);
        require('./snd_browser').refresh(filename);
        notifyViewer('Renumbered '+row.identity+' to '+updated+'. SND Undo is available.');
        return;
      }
      const from=message.group, rows=Number.isSafeInteger(from)?archive.entries.filter(row=>row.group===from):[];
      if(!rows.length) throw Error('Choose an existing numeric sound group.');
      if(exporting) return await require('./snd_group_export').exportGroup(vscode,archive,from,rows,verifyContext);
      if(importing){
        const transfer=require('./snd_transfer_host').currentSndTransferHost();
        if(!transfer) throw Error('SND Transfer is unavailable in this host.');
        return await transfer.importProjectGroup({destination:filename,destinationGroup:from,destinationArchive:archive,
          ownerDefs:owner.session.ownerDefs || [],assertDestination:verifyContext});
      }
      const directEdit=require('./snd_direct_edit'), indices=rows.map(row=>row.archiveIndex);
      const extra=rows.length>40?['… and '+(rows.length-40)+' more members.']:[];
      if(deleting){
        const bytes=directEdit.deleteSoundsFromPackedSnd(archive,indices);
        const remaining=archive.entries.length-rows.length;
        const detail=[filename,'Delete all '+rows.length+' physical sound entries and their WAVs from group '+from+
          ', including hidden, unmarked and duplicate rows.',
          ...rows.slice(0,40).map(row=>row.identity+' (row '+(row.archiveIndex+1)+')'),...extra,
          remaining ? remaining+' other sound entries keep their IDs, order and WAV bytes.' : 'This leaves an empty SND archive.',
          'PlaySnd/ZSS and other code references, SndMaker rows, profile events and custom names remain in their files. Existing calls to this group may no longer play. Rebuilding from the old manifest can restore the deleted group.'].join('\n');
        const answer=await vscode.window.showWarningMessage('Delete sound group '+from+'?',{modal:true,detail},'Delete Group');
        if(answer!=='Delete Group')return;
        verifyContext();
        trackWrite(filename,bytes,mutationOptions(filename,'snd-delete-group',{expectedHash:sourceHash}));
        refresh(true);
        require('./snd_browser').refresh(filename);
        notifyViewer('Deleted sound group '+from+'. SND Undo is available.');
        return;
      }
      const validateInput=value=>{
        if(typeof value!=='string' || !value.length || /\D/.test(value) || Number(value)>2147483647) return 'Enter a whole group number from 0 through 2147483647.';
        if(Number(value)===from) return 'Enter a different group number.';
        if(archive.entries.some(row=>row.group===Number(value))) return 'That group is occupied. Choose a group number that is unused in this SND.';
        return undefined;
      };
      const value=await vscode.window.showInputBox({title:'Rename group number '+from, prompt:'Choose a new, unused numeric group for every member of this group.',
        value:String(from),validateInput});
      if(value===undefined)return;
      verifyContext();
      const invalid=validateInput(value);
      if(invalid) throw Error(invalid);
      const to=Number(value), ids=rows.slice(0,40).map(row=>row.identity+' → '+to+','+row.index+' (row '+(row.archiveIndex+1)+')');
      const detail=[filename,'All '+rows.length+' group members change only their group number. This includes hidden and unmarked sounds.',
        ...ids,...extra,
        'WAV bytes, indexes and archive row order are preserved.',
        'PlaySnd/ZSS and other code references, SndMaker rows, profile events and custom names keep their old IDs. Update those separately where needed. Rebuilding from the old manifest can restore the old group number.'].join('\n');
      const answer=await vscode.window.showWarningMessage('Rename sound group '+from+' to '+to+'?',{modal:true,detail},'Rename Group Number');
      if(answer!=='Rename Group Number')return;
      verifyContext();
      const bytes=directEdit.renumberSoundsInSnd(archive,indices,to);
      trackWrite(filename,bytes,mutationOptions(filename,'snd-renumber-group',{expectedHash:sourceHash}));
      refresh(true);
      require('./snd_browser').refresh(filename);
      notifyViewer('Renamed sound group '+from+' to '+to+'. SND Undo is available.');
      return;
    }
    if(message.type==='sndReturnToStage'){
      if(Object.keys(message).length!==1||owner.transferPinned)return false;
      const result=await require('./stage_attached_sound').returnFromSound(owner.session,filename);if(!result){await panel.webview.postMessage({type:'stageSndReturnState',available:false});Promise.resolve(vscode.window.showInformationMessage('The retained Stage or linked sound owner changed. Open that exact Stage to establish its sound route again.')).catch(()=>{});}return result;
    }
    if(message.type==='command'){
      const command=String(message.command||'');
      if(owner.transferPinned&&!isSndTransferCommand(command)){Promise.resolve(vscode.window.showWarningMessage('That command is unavailable from a pinned SND Transfer endpoint.')).catch(()=>{});return;}
      return vscode.commands.executeCommand(command,vscode.Uri.file(filename));
    }
    if(message.type==='sndRetainedState'){
      if(message.generation!==generation||message.sourceFingerprint!==owner.sourceFingerprint)return;
      owner.retainedState=safeSndRetainedState(message.state,archive);if(!owner.transferPinned){const sound=archive.entries.find(item=>item.archiveIndex===owner.retainedState?.selected);if(sound)require('./home_recent').note(owner.filename,'snd',{group:sound.group,number:sound.index})}if(owner.transferPinned){const selected=owner.retainedState.marked.length?owner.retainedState.marked:(owner.retainedState.selected===null?[]:[owner.retainedState.selected]),items=selected.length?require('./snd_transfer_model').sndTransferSelectionItems(archive,selected):[];owner.transferCallbacks?.selectionChanged?.(items,{selected:owner.retainedState.selected,marked:selected});}return;
    }
    if(owner.transferPinned&&owner.transferRole==='source'&&!sndTransferSourceMessageAllowed(message)){Promise.resolve(vscode.window.showWarningMessage('The SND Transfer source is read-only. Copy selected sounds to the Destination or exit Transfer before editing it.')).catch(()=>{});return;}
    if (message.type === headerDestinations.MESSAGE || message.type === headerDestinations.runMessage || message.type === headerDestinations.PROJECT_MESSAGE) {
      try { await headerDestinations.handle(message, owner.headerDestinations, owner, vscode); }
      catch (error) {
        // A passive notification can stay open indefinitely. Do not hold the SND action queue.
        void Promise.resolve(vscode.window.showWarningMessage(error.message)).catch(() => {});
      }
      return;
    }
    if (!owner.transferPinned && (message.type==='ikemenToggleAutoSave' ||
        message.type===require('./universal_toolbar_webview').MESSAGE_TYPE && ['save','auto-save'].includes(message.slotId))) {
      notifyViewer('SND edits are saved through their own review. Use Save SND Copy for a copy of the saved archive.');
      return;
    }
    if (await handleLaunchMessage(message, filename, 'snd', panel, {
      roster: !owner.transferPinned,
      sndWorkspaces: !owner.transferPinned,
      rosterContext: { owners: () => owner.session.ownerDefs || [], closing: isClosingOwner,
        current: () => !owner.disposed && owner.generation === generation && owner.filename === filename }
    })) return;
    if(message.type==='viewerAssetHistory')return owner.historyAction(message.direction);
    if(message.type==='viewerNavigationReady'){panel.viewerReady=true;if(owner.sndImport?.open)await owner.sndImport.show();if(panel.pendingReference)panel.webview.postMessage({type:'navigateReference',generation,sourceFingerprint:owner.sourceFingerprint,reference:panel.pendingReference});panel.pendingReference=null;if(panel.pendingDesktopDrop?.length){const paths=panel.pendingDesktopDrop;panel.pendingDesktopDrop=null;await panel.webview.postMessage({type:'forwardedDesktopDrop',generation,sourceFingerprint:owner.sourceFingerprint,paths})}if(panel.pendingDesktopFiles){const drop=panel.pendingDesktopFiles;panel.pendingDesktopFiles=null;await panel.webview.postMessage({...drop,generation,sourceFingerprint:owner.sourceFingerprint})}return;}
    if (message.type==='sndDockWaveformPeaks') {
      const bound = owner.headerDestinations;
      if (owner.transferPinned || !bound || bound.binding!==message.binding || !bound.matchesBinding() ||
          message.generation!==generation || message.sourceFingerprint!==owner.sourceFingerprint ||
          !Number.isSafeInteger(message.requestId) || message.requestId<1 ||
          !Array.isArray(message.indices) || message.indices.length>8) return;
      const items = [];
      for (const index of new Set(message.indices)) {
        const clip = Number.isSafeInteger(index) && archive.entries[index];
        if (clip?.wav?.valid) items.push({archiveIndex:clip.archiveIndex,values:soundPeaks(archive,clip,72,4096)});
      }
      return panel.webview.postMessage({type:'sndDockWaveformPeaksResult',generation,binding:bound.binding,
        sourceFingerprint:owner.sourceFingerprint,requestId:message.requestId,items});
    }
    if (message.type === 'openConnectedSnd') {
      let ok = false;
      try {
        if (owner.transferPinned) ok = await openConnectedSnd(message,filename,owner.session.ownerDefs || [],panel);
        else {
          const navigation = owner.connectedSndNavigation, selection = navigation?.checks?.get(message.id);
          if (!selection || navigation.binding!==message.binding || message.generation!==generation ||
              message.sourceFingerprint!==owner.sourceFingerprint || panel.active!==true || panel.visible===false ||
              vscode.workspace.isTrusted===false || !selection.current()) {
            throw Error('The connected SND or its owner changed. Reopen the exact viewer before switching files.');
          }
          const opened = await vscode.commands.executeCommand('snd.openViewer',vscode.Uri.file(selection.target.filename),panel.viewColumn,
            undefined,undefined,{ ownerDefs:[selection.target.ownerDef], assetOpenMode:'new', reuseOpenAsset:true, airDestination:{current:selection.current} });
          if (!opened) throw Error('The connected SND could not be opened. The current sound archive was left unchanged.');
          ok = true;
        }
      } catch (error) {
        void vscode.window.showWarningMessage(error.message);
      } finally {
        if (!owner.disposed && owner.generation===generation) await panel.webview.postMessage({type:'connectedSndOpenResult',
          generation,sourceFingerprint:owner.sourceFingerprint,requestId:String(message.requestId || ''),binding:message.binding,ok});
      }
      return;
    }
    if (message.type==='saveSndAs') {
      const bound=owner.headerDestinations, ordinary=!owner.transferPinned, leaf=path.basename(filename);
      const sourceStamp=sndFileStamp(filename);
      const current=()=>!owner.disposed && !owner.unavailable && owner.generation===generation &&
        owner.filename===filename && Boolean(sourceStamp) && sndFileStamp(filename)===sourceStamp &&
        (!ordinary || (bound && owner.headerDestinations===bound && bound.matchesBinding() &&
          message.binding===bound.binding && message.generation===generation &&
          message.sourceFingerprint===owner.sourceFingerprint && panel.active===true &&
          panel.visible!==false && !isClosingFile(filename) && !(owner.session.ownerDefs || []).some(isClosingOwner)));
      const stale=()=>vscode.window.showWarningMessage(`The focused SND ${leaf} or its Viewer context changed. Nothing was copied. Reopen the archive and try again.`);
      if (!current()) return stale();
      const source=fs.readFileSync(filename), sourceHash=hash(source);
      if (ordinary && sourceHash!==owner.sourceFingerprint) return stale();
      const target=await vscode.window.showSaveDialog({
        title:ordinary ? `Copy saved archive: ${filename}` : `Save ${leaf} As`,
        saveLabel:'Save SND Copy',
        defaultUri:vscode.Uri.file(path.join(path.dirname(filename),path.basename(filename,'.snd')+' copy.snd')),
        filters:{'IKEMEN/MUGEN sound archives':['snd']}
      });
      if (!target) return;
      if (!current() || hash(fs.readFileSync(filename))!==sourceHash || !current()) return stale();
      if (target.scheme!=='file' || !path.isAbsolute(target.fsPath)) {
        return vscode.window.showWarningMessage('Choose a local filename for the SND copy.');
      }
      if (fs.existsSync(target.fsPath)) return vscode.window.showWarningMessage('Choose a new filename. SND Save As does not replace an existing archive.');
      fs.writeFileSync(target.fsPath,source,{flag:'wx'});
      notifyViewer(`Saved SND copy of ${leaf}: ${target.fsPath}`);
      return;
    }
    if (message.type === 'openProfileArchive') {
      if (!profileRecord?.profile) return vscode.window.showInformationMessage('Create a sound profile to switch among shared, character FX, and language voice archives.');
      const item = (profileRecord.profile.archives || []).find(entry => String(entry.id) === String(message.archiveId));
      if (!item) return vscode.window.showWarningMessage('That sound archive is no longer present in the profile. Refresh the viewer and choose again.');
      const target = soundProfile.resolveArchive(profileRecord.root, item).sndPath;
      if (!fs.existsSync(target)) return vscode.window.showWarningMessage(`Configured sound archive is missing: ${target}`);
      if (panelKey(target) === panelKey(filename)) return vscode.window.showInformationMessage(`${path.basename(target)} is already open.`);
      return openSndViewer(vscode.Uri.file(target), panel.viewColumn);
    }
    if (message.type === 'addProfileArchive') {
      if (!profileRecord?.profile) { await openProfile(filename); return vscode.window.showInformationMessage('Create the sound profile first, then use Add sound file again.'); }
      const roleChoice = await vscode.window.showQuickPick([
        { label: 'Shared sounds / game FX', description: 'Reusable sounds shared across characters.', role: 'sharedFx' },
        { label: 'Character-specific FX', description: 'Impacts, movement, and effects owned by this character.', role: 'characterFx' },
        { label: 'Language voice', description: 'A language-selectable voice archive with contract matching.', role: 'voice' },
        { label: 'Custom voice pack', description: 'An optional replacement voice archive.', role: 'customVoice' },
        { label: 'Legacy / combined archive', description: 'A conventional single archive without split-role assumptions.', role: 'legacy' }
      ], { title: 'What kind of SND file are you adding?' });
      if (!roleChoice) return;
      const picked = await vscode.window.showOpenDialog({ title: `Choose ${roleChoice.label} SND`, canSelectMany: false, filters: { 'IKEMEN/MUGEN sounds': ['snd'] } });
      if (!picked?.[0]) return;
      const language = ['voice', 'customVoice'].includes(roleChoice.role) ? await vscode.window.showInputBox({ title: 'Voice language or variant tag', prompt: 'Examples: en, ja, es-MX, custom-cv', value: roleChoice.role === 'voice' ? 'en' : 'custom', validateInput: value => String(value || '').trim() ? undefined : 'Enter a language or variant tag.' }) : '';
      if (language === undefined) return;
      const stem = path.basename(picked[0].fsPath, path.extname(picked[0].fsPath)), suggestedId = roleChoice.role === 'voice' ? String(language).toLowerCase() : roleChoice.role === 'customVoice' ? `custom_${String(language).toLowerCase()}` : roleChoice.role === 'characterFx' ? 'fx' : roleChoice.role === 'sharedFx' ? 'shared' : stem;
      const id = await vscode.window.showInputBox({ title: 'Sound archive ID', value: suggestedId, validateInput: value => { const clean = String(value || '').trim(); if (!clean) return 'Enter an archive ID.'; if ((profileRecord.profile.archives || []).some(item => String(item.id).toLowerCase() === clean.toLowerCase())) return 'That archive ID already exists.'; return undefined; } });
      if (id === undefined) return;
      const characterId = soundProfile.cleanId(profileRecord.profile.characterId) || 'CHAR', suffix = roleChoice.role === 'sharedFx' ? 'SHAREDFX' : roleChoice.role === 'characterFx' ? 'FX' : soundProfile.cleanId(language || id), suggestedPrefix = roleChoice.role === 'sharedFx' ? suffix : `${characterId}${suffix}`;
      const prefix = await vscode.window.showInputBox({ title: 'Native CommonFX prefix', prompt: 'This must be globally unique unless every profile intentionally references the same shared CommonFX file.', value: suggestedPrefix, validateInput: value => { const clean = soundProfile.cleanId(value); if (!clean) return 'Enter an alphanumeric prefix.'; if (soundProfile.RESERVED_PREFIXES.has(clean)) return `${clean} is reserved.`; if ((profileRecord.profile.archives || []).some(item => soundProfile.cleanId(item.prefix) === clean)) return 'That prefix is already used in this profile.'; return undefined; } });
      if (prefix === undefined) return;
      const relative = path.relative(profileRecord.root, picked[0].fsPath).replace(/\\/g, '/'), fxDef = relative.replace(/\.snd$/i, '.def');
      const archiveEntry = { id: String(id).trim(), role: roleChoice.role, ...(language ? { language: String(language).trim() } : {}), ...((roleChoice.role === 'voice' && !(profileRecord.profile.archives || []).some(item => item.role === 'voice' && item.default)) ? { default: true } : {}), prefix: soundProfile.cleanId(prefix), snd: relative, fxDef, buildManifest: '' };
      const candidate = { ...profileRecord.profile, archives: [...(profileRecord.profile.archives || []), archiveEntry] }, validation = soundProfile.validate(candidate);
      if (validation.errors.length) return vscode.window.showErrorMessage(`Sound archive was not added: ${validation.errors.join(' ')}`);
      trackWrite(profileRecord.filename, `${JSON.stringify(candidate, null, 2)}\n`, mutationOptions(profileRecord.filename, 'sound-profile-add-archive'));
      refresh();
      return vscode.window.showInformationMessage(`Added ${archiveEntry.id} as ${roleChoice.label}. Use the Sound files switcher to open it.`);
    }
    const entry = Number.isInteger(message.index) ? archive.entries[message.index] : null;
    if(message.type==='dropVoiceCuts'){
      const dropGeneration=owner.generation,dropFilename=filename,dropEntity=require('./snd_voice_destination').entityId(owner);
      const assertDestination=()=>{if(owner.disposed||owner.unavailable||owner.transferPinned||owner.generation!==dropGeneration||owner.filename!==dropFilename||message.generation!==dropGeneration||message.sourceFingerprint!==String(owner.sourceFingerprint||'')||require('./snd_voice_destination').entityId(owner)!==dropEntity)throw Error('The destination SND changed. Drop the clips again in its current viewer.');};
      assertDestination();
      return await require('./snd_voice_drop_workspace').importDrop({vscode,archive:require('./snd_reader').readSnd(filename),payload:message.payload,entityId:require('./snd_voice_destination').entityId(owner),defaultGroup:entry?.group??0,defaultIndex:entry?.index??0,assertDestination,apply:async result=>{assertDestination();trackWriteSet([[filename,result.bytes],...result.writes],mutationOptions(filename,'snd-voice-drop-import',{expectedHashes:{...result.expectedHashes,[path.resolve(filename)]:result.sourceHash},aggregateJournal:true}));refresh(true);require('./snd_browser').refresh(filename);}});
    }
    if(message.type==='splitVoiceWav'){
      if(owner.transferPinned)throw Error('Exit Transfer before reviewing voice clips for this SND.');
      const drawerHost=require('./snd_voice_drawer_host');
      const origin=waveformOrigin();
      const current=()=>panel.active===true && panel.visible!==false && origin.current();
      if(!current())throw Error('The exact SND Viewer changed. Reopen it before reviewing voice cuts.');
      if(drawerHost.hasDrawer(panel))return;
      const voiceGeneration=owner.generation,voiceEntity=require('./snd_voice_destination').entityId(owner);
      return require('./snd_voice_split_workspace').open({vscode,destinationPath:filename,destinationEntityId:voiceEntity,services:{createPanel:sourcePath=>{
        if(!current() || drawerHost.hasDrawer(panel))throw Error('The SND Viewer changed while choosing the recording. Open Voice Split again.');
        return drawerHost.createDrawer(panel,vscode,sourcePath,{
          returnToBottomVoice:message.returnToBottomVoice===true,isCurrent:current
        });
      }},importClips:async materialized=>{
        const assertDestination=()=>{if(owner.disposed||owner.unavailable||owner.transferPinned||owner.generation!==voiceGeneration||owner.filename!==filename||require('./snd_voice_destination').entityId(owner)!==voiceEntity)throw Error('The SND viewer changed. Reopen voice review from its destination SND.');};
        assertDestination();return require('./snd_voice_drop_workspace').importClips({vscode,archive:require('./snd_reader').readSnd(filename),materialized,entityId:require('./snd_voice_destination').entityId(owner),assertDestination,apply:async result=>{assertDestination();trackWriteSet([[filename,result.bytes],...result.writes],mutationOptions(filename,'snd-voice-cuts-import',{expectedHashes:{...result.expectedHashes,[path.resolve(filename)]:result.sourceHash},aggregateJournal:true}));refresh(true);require('./snd_browser').refresh(filename);}});
      },importPackage:async (manifestPath,expectedPackage,voiceImport)=>{
        if(owner.disposed||owner.unavailable||owner.transferPinned||owner.generation!==voiceGeneration||owner.filename!==filename)throw Error('The SND viewer changed. Reopen the voice review from its destination SND.');
        const current=require('./snd_reader').readSnd(filename);
        return require('./snd_media_manifest_workspace').importAll({archive:current,manifestPath,expectedPackage,voiceImport,entityId:voiceEntity,assertDestination:()=>{if(owner.disposed||owner.unavailable||owner.transferPinned||owner.generation!==voiceGeneration||owner.filename!==filename||require('./snd_voice_destination').entityId(owner)!==voiceEntity)throw Error('The SND viewer changed during import. Nothing was written.');},apply:async result=>{
          if(owner.disposed||owner.unavailable||owner.transferPinned||owner.generation!==voiceGeneration||owner.filename!==filename)throw Error('The SND viewer changed during import. Nothing was written.');
          trackWriteSet([[filename,result.bytes],...(result.writes||[])],mutationOptions(filename,'snd-voice-package-import',{expectedHashes:{...(result.expectedHashes||{}),[path.resolve(filename)]:result.sourceHash},aggregateJournal:true}));refresh(true);require('./snd_browser').refresh(filename);
        }});
      }});
    }
    if(message.type==='exportMediaManifest') return require('./snd_media_manifest_workspace').exportAll(archive);
    if(message.type==='importMediaManifest') {
      if(owner.transferPinned)throw Error('Exit Transfer before importing sounds.');
      return require('./snd_media_manifest_workspace').importAll({archive,apply:async result=>{
        trackWrite(filename,result.bytes,mutationOptions(filename,'snd-manifest-import',{expectedHash:result.sourceHash}));
        refresh(true);require('./snd_browser').refresh(filename);
      }});
    }
    if(message.type==='duplicateSounds') {
      if(owner.transferPinned)throw Error('Exit Transfer before duplicating sounds.');
      if(message.archiveFingerprint!==sndBatchScope.archiveFingerprint(archive))throw Error('The SND changed. Refresh and select the sounds again.');
      const requested=Array.isArray(message.marked)&&message.marked.length?message.marked:(entry?[entry.archiveIndex]:[]);
      const scope=sndBatchScope.resolveScope(sndBatchScope.snapshot(archive),{mode:'marked',markedIndices:requested,fingerprint:message.archiveFingerprint});
      const definition=archiveDefinition(profileRecord,filename),manifestPath=definition?.buildManifestPath,hasManifest=Boolean(manifestPath&&fs.existsSync(manifestPath));
      const route=hasManifest?await vscode.window.showQuickPick([{label:'Duplicate in the SND binary',mode:'binary',description:'The unchanged manifest will restore its original entries on rebuild.'},{label:'Duplicate in the build manifest',mode:'manifest',description:'Add rows using the same WAV sources; save and rebuild later.'}],{title:'Where should the duplicate sounds go?'}):{mode:'binary'};if(!route)return;
      const document=route.mode==='manifest'?await vscode.workspace.openTextDocument(manifestPath):null,baseline=document?{text:document.getText(),version:document.version}:null,extra=baseline?soundBuild.parse(baseline.text).entries:[];
      const start=archive.entries[scope.indices[0]],destination=await vscode.window.showInputBox({title:'Duplicate sound destination',prompt:'Group, starting index. Existing IDs are skipped; every duplicate receives a free ID.',value:start.group+','+(Math.min(2147483647,start.index+1)),validateInput:value=>/^\d+,\d+$/.test(value)&&value.split(',').every(x=>Number(x)<=2147483647)?undefined:'Enter group,index from 0 through 2147483647.'});if(destination===undefined)return;
      const [group,index]=destination.split(',').map(Number),operations=require('./snd_list_operations'),mappings=operations.planDuplicates(archive,scope.indices,group,index,extra),detail=mappings.map(x=>x.from+' → '+x.identity).join('\n'),answer=await vscode.window.showWarningMessage('Duplicate '+mappings.length+' sound(s)?',{modal:true,detail:(baseline?'Build manifest rows only; save and rebuild to update the SND.':'SND binary only; existing WAV payloads stay byte-identical.')+'\n\n'+detail},'Duplicate Sounds');if(answer!=='Duplicate Sounds')return;
      const current=readSnd(filename);if(sndBatchScope.archiveFingerprint(current)!==message.archiveFingerprint)throw Error('The source SND changed during review. Nothing was duplicated.');
      if(document){if(document.version!==baseline.version||document.getText()!==baseline.text)throw Error('The open manifest changed during review. Nothing was duplicated.');const updated=operations.duplicateManifestText(baseline.text,mappings),edit=new vscode.WorkspaceEdit();edit.insert(document.uri,document.positionAt(baseline.text.length),updated.slice(baseline.text.length));if(!await vscode.workspace.applyEdit(edit))throw Error('The manifest edit was rejected.');await vscode.window.showTextDocument(document,{preview:false});return;}
      const bytes=operations.duplicateArchive(current,mappings);trackWrite(filename,bytes,mutationOptions(filename,'snd-duplicate-sounds',{expectedHash:hash(current.buffer)}));refresh(true);require('./snd_browser').refresh(filename);return;
    }
    if(message.type==='processAudio') {
      if(owner.transferPinned)throw Error('Exit Transfer before processing audio.');
      if(message.archiveFingerprint!==sndBatchScope.snapshot(archive).fingerprint)throw Error('The archive changed. Refresh before processing.');
      const markedScope=Array.isArray(message.marked)&&message.marked.length>0;
      const indices=markedScope?message.marked:(entry?[entry.archiveIndex]:[]);
      if(!indices.length)throw Error('Choose or mark sounds to process.');
      const origin=waveformOrigin();
      const workspaceShortcut=message.workspaceShortcut===true;
      if (workspaceShortcut && (panel.active!==true || panel.visible===false || !origin.current()))
        throw Error('The exact SND Viewer changed. Reopen it before processing audio.');
      if (workspaceShortcut && require('./snd_voice_drawer_host').hasDrawer(panel))
        throw Error('Finish or close the Voice Cuts drawer first.');
      let preselection, waveformCurrent;
      if (message.waveform) {
        const bound=owner.headerDestinations, request=message.waveform;
        const intent=sndWaveformActions.actions.find(action=>action.operation && action.operation===request.operation);
        waveformCurrent=origin.current;
        if (!intent || !entry || request.binding!==bound?.binding || request.generation!==generation ||
            request.sourceFingerprint!==owner.sourceFingerprint || panel.active!==true || panel.visible===false ||
            vscode.workspace.isTrusted===false || !waveformCurrent()) {
          throw Error('The exact SND Viewer or waveform changed. Reopen this waveform before processing.');
        }
        if (intent.range && !sndWaveformActions.rangeValid(message.range,entry.wav.durationSeconds)) {
          throw Error('Set a valid, nonempty A–B range on the current waveform first.');
        }
        preselection={operation:intent.operation,range:intent.range===true};
      }
      const existing=(workspaceShortcut || waveformCurrent) && owner.processAudioPanels &&
        [...owner.processAudioPanels].find(([,scope])=>scope.filename===filename);
      if (existing) {
        const [review,scope]=existing;
        if (scope.binding===origin.binding) review.reveal(review.viewColumn,false);
        // This notice has no action. Its lifetime must not hold the Viewer queue.
        void Promise.resolve().then(() => vscode.window.showInformationMessage(
          'Finish or cancel the existing Process Audio review before opening another.')).catch(() => {});
        return;
      }
      const review=require('./snd_audio_processing_workspace').open({archive,indices,activeIndex:entry?.archiveIndex,
        range:message.range,markedScope,preselection,origin,storage:soundEffectStorage,apply:async result=>{
        if (waveformCurrent && !waveformCurrent()) throw Error('The owning SND Viewer changed after review. Reopen Process Audio.');
        trackWrite(filename,result.bytes,mutationOptions(filename,'snd-derived-audio',{expectedHash:result.sourceHash}));
        refresh(true);require('./snd_browser').refresh(filename);
      }});
      owner.processAudioPanels ||= new Map();
      owner.processAudioPanels.set(review,{filename,binding:owner.headerDestinations?.binding});
      review.onDidDispose(()=>owner.processAudioPanels.delete(review));
      return review;
    }
    if (message.type === 'sndImport') return await owner.sndImport?.handle(message);
    if (message.type === 'addDroppedWavs') {
      const paths = Array.isArray(message.paths) ? message.paths.filter(value => typeof value === 'string').slice(0, 513) : [];
      let files = Array.isArray(message.files) ? message.files : [];
      if (message.dropToken) {
        const held = panel.heldDesktopDrop; panel.heldDesktopDrop = null;
        if (!held || held.token !== message.dropToken || panelKey(held.filename) !== panelKey(filename) || held.fingerprint !== owner.sourceFingerprint) throw new Error('The sound destination changed. Drop the files again.');
        files = held.files;
      }
      if (!paths.length && files.length) {
        let admitted;
        try { admitted = require('./explorer_file_drop').admitDroppedFiles('snd', files); }
        catch (error) { void panel.webview.postMessage({ type: 'sndImportStatus', generation, sourceFingerprint: owner.sourceFingerprint, message: error.message }); throw error; }
        return await addReviewedWavs(message, entry, null, admitted);
      }
      if (!paths.length) throw new Error('No dropped WAV files were received. Use Add Sounds instead.');
      return await addReviewedWavs(message, entry, paths);
    }
    if (message.type === 'sound' && entry) {if(!Number.isSafeInteger(message.requestId)||message.requestId<1||message.generation!==generation||message.sourceFingerprint!==owner.sourceFingerprint)return;const dataUri=soundDataUri(archive,entry),peaks=soundPeaks(archive,entry);if(owner.disposed||owner.generation!==generation||owner.sourceFingerprint!==message.sourceFingerprint)return;return panel.webview.postMessage({ type: 'soundData', generation, sourceFingerprint:owner.sourceFingerprint, index: entry.archiveIndex, requestId:message.requestId, dataUri, peaks });}
    if (message.type === 'export' && entry) { const target = await vscode.window.showSaveDialog({ title: `Export ${entry.identity}`, defaultUri: vscode.Uri.file(path.join(path.dirname(filename), `${path.basename(filename, '.snd')}_${entry.group}_${entry.index}.wav`)), filters: { WAV: ['wav'] } }); if (target) fs.writeFileSync(target.fsPath, soundBuffer(archive, entry)); return; }
    if (message.type === 'exportRange' && entry) { const start = Number(message.start), end = Number(message.end), clipped = slicePcmWav(soundBuffer(archive, entry), start, end), startMs = Math.max(0, Math.round(start * 1000)), endMs = Math.max(startMs, Math.round(end * 1000)), target = await vscode.window.showSaveDialog({ title: `Export ${entry.identity} audition range`, defaultUri: vscode.Uri.file(path.join(path.dirname(filename), `${path.basename(filename, '.snd')}_${entry.group}_${entry.index}_${startMs}-${endMs}ms.wav`)), filters: { WAV: ['wav'] } }); if (target) { fs.writeFileSync(target.fsPath, clipped); vscode.window.showInformationMessage(`Exported a new ${Math.max(0, end - start).toFixed(3)} second WAV. The SND and manifest were not changed.`); } return; }
    if (message.type === 'exportMarked') { const selectedEntries = archive.entries.filter((item) => (message.marked || []).includes(item.archiveIndex)); if (!selectedEntries.length) return vscode.window.showWarningMessage('Mark one or more sounds first.'); const picked = await vscode.window.showOpenDialog({ title: `Export ${selectedEntries.length} marked sounds to folder`, canSelectFolders: true, canSelectFiles: false, canSelectMany: false }); if (!picked || !picked[0]) return; for (const item of selectedEntries) fs.writeFileSync(path.join(picked[0].fsPath, `${path.basename(filename, '.snd')}_${item.group}_${item.index}.wav`), soundBuffer(archive, item)); return vscode.window.showInformationMessage(`Exported ${selectedEntries.length} WAV files.`); }
    if (message.type === 'copyMarkedIds') {
      const selectedEntries = archive.entries.filter(item => (message.marked || []).includes(item.archiveIndex));
      if (!selectedEntries.length) {
        notifyViewer('Mark one or more sounds first.', 'warning');
        return;
      }
      await vscode.env.clipboard.writeText(selectedEntries.map(item => item.identity).join('\n'));
      notifyViewer(`Copied ${selectedEntries.length} sound ${selectedEntries.length === 1 ? 'identity' : 'identities'} in archive order.`);
      return;
    }
    if (message.type === 'openEditor' && entry) { const capabilities = hostCapabilities(); if (!capabilities.externalEditors) return vscode.window.showInformationMessage(missingCapabilityMessage('External audio editor launch', capabilities)); let editor = vscode.workspace.getConfiguration('ikemenZss', resource).get('audioEditorPath', ''); if (!editor) editor = await chooseAudioEditor(resource); if (!editor) return; const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ikemen-snd-')), wav = path.join(folder, `${entry.group}_${entry.index}.wav`); fs.writeFileSync(wav, soundBuffer(archive, entry)); spawn(editor, [wav], { detached: true, windowsHide: false }).unref(); return; }
    if (message.type === 'copyCall' && entry) { const definition = archiveDefinition(profileRecord, filename), value = definition ? soundProfile.prefixedValue(definition.prefix, entry.group, entry.index) : `S${entry.group}, ${entry.index}`; await vscode.env.clipboard.writeText(`playSnd{value: ${value}}`); return vscode.window.showInformationMessage('Copied native PlaySnd call.'); }
    if (message.type === 'copySoundBridge') { const kind = String(message.kind || 'playsnd'); if (kind === 'playsnd' && !entry) return vscode.window.showWarningMessage('Select a sound before generating PlaySnd.'); const definition = archiveDefinition(profileRecord, filename), text = soundSnippet(kind, { sound: entry ? [entry.group, entry.index] : [0, 0], prefix: definition ? definition.prefix : 'S', channel: message.channel, freqmul: message.freqmul, volume: message.volume, pan: message.pan }); await vscode.env.clipboard.writeText(text); return vscode.window.showInformationMessage(`Copied ${kind} native ZSS example. Review its trigger, channel ownership, and music path before use.`); }
    if (message.type === 'openProfile') return openProfile(filename);
    if (message.type === 'assignArchive') { if (!profileRecord || !profileRecord.profile) { await openProfile(filename); return vscode.window.showInformationMessage('Profile created. Use Assign Loaded SND again after saving any profile edits.'); } const slots = (profileRecord.profile.archives || []).map((item) => ({ label: item.id, description: `${item.role} · ${item.prefix}`, item })); const picked = await vscode.window.showQuickPick(slots, { title: `Assign ${path.basename(filename)} to sound profile` }); if (!picked) return; const relative = path.relative(profileRecord.root, filename).replace(/\\/g, '/'); if (relative.startsWith('../')) return vscode.window.showErrorMessage('For portable profiles, place the SND inside the character/profile folder first.'); picked.item.snd = relative; if (!picked.item.fxDef) picked.item.fxDef = `${path.basename(filename, path.extname(filename))}.def`; trackWrite(profileRecord.filename, `${JSON.stringify(profileRecord.profile, null, 2)}\n`, mutationOptions(profileRecord.filename, 'sound-archive-assignment')); refresh(); return vscode.window.showInformationMessage(`Assigned ${relative} to ${picked.item.id}.`); }
    if (['renameSoundGroup','renameSoundIndex'].includes(message.type)) {
      if(owner.transferPinned)throw new Error('Exit Transfer before renaming sounds.');
      await renameSndLabel(filename,archive,message,entry,()=>owner.generation===generation&&!owner.disposed,trackWrite);
      return;
    }
    if (message.type === 'nameEvent' && entry) { if (!profileRecord || !profileRecord.profile) return openProfile(filename); const name = await vscode.window.showInputBox({ title: `Name sound ${entry.identity}`, value: eventName(profileRecord.profile, entry), prompt: 'Use a stable function-oriented name that voice packs can share.' }); if (name === undefined) return; soundProfile.setEvent(profileRecord.profile, entry.group, entry.index, { name: name.trim(), role: archiveDefinition(profileRecord, filename) && archiveDefinition(profileRecord, filename).role === 'characterFx' ? 'fx' : 'voice' }); trackWrite(profileRecord.filename, `${JSON.stringify(profileRecord.profile, null, 2)}\n`, mutationOptions(profileRecord.filename, 'sound-event-name')); refresh(); return vscode.window.showInformationMessage(`Named ${entry.identity}.`); }
    if (message.type === 'chooseEditor') return chooseAudioEditor(resource);
    if (message.type === 'generateFx') { const definition = archiveDefinition(profileRecord, filename); if (!definition) return vscode.window.showWarningMessage('Assign this SND to an archive in its sound profile first.'); const text = soundProfile.fxDefText(definition), target = definition.fxDefPath, answer = await vscode.window.showWarningMessage(`Write ${path.basename(target)} for prefix ${definition.prefix}?`, { modal: true, detail: text }, 'Write CommonFX DEF'); if (answer === 'Write CommonFX DEF') { trackWrite(target, text, mutationOptions(target, 'commonfx')); vscode.window.showInformationMessage(`Wrote ${target}`); } return; }
    if (message.type === 'generateAllFx') { if (!profileRecord || !profileRecord.profile) return vscode.window.showWarningMessage('Create a sound profile first.'); const definitions = (profileRecord.profile.archives || []).map((item) => soundProfile.resolveArchive(profileRecord.root, item)); const answer = await vscode.window.showWarningMessage(`Generate ${definitions.length} native CommonFX DEF files?`, { modal: true, detail: 'Existing files will be backed up when sound backups are enabled.' }, 'Generate All'); if (answer !== 'Generate All') return; trackWriteSet(definitions.map((definition) => [definition.fxDefPath, soundProfile.fxDefText(definition)]), mutationOptions(profileRecord.filename, 'commonfx-all')); return vscode.window.showInformationMessage(`Generated ${definitions.length} CommonFX DEF files.`); }
    if (message.type === 'copyDefLine') { const definition = archiveDefinition(profileRecord, filename); if (!definition) return vscode.window.showWarningMessage('Assign this SND to a profile archive first.'); const relative = path.relative(profileRecord.root, definition.fxDefPath).replace(/\\/g, '/'); await vscode.env.clipboard.writeText(`fx = ${relative}`); return vscode.window.showInformationMessage('Copied character DEF fx line.'); }
    if (message.type === 'auditContract') {
      if (!profileRecord || !profileRecord.profile) return vscode.window.showWarningMessage('Create a sound profile before auditing split archives.');
      const loaded = [];
      for (const item of profileRecord.profile.archives || []) { const definition = soundProfile.resolveArchive(profileRecord.root, item); if (fs.existsSync(definition.sndPath)) loaded.push({ definition, archive: readSnd(definition.sndPath) }); }
      const issues = soundProfile.contractAudit(profileRecord.profile, loaded), lines = ['# Split Sound Archive Audit', '', `Profile: ${profileRecord.filename}`, `Archives loaded: ${loaded.length} / ${(profileRecord.profile.archives || []).length}`, '', issues.length ? '## Review items' : 'No contract mismatches were found.', ...issues.map((item) => `- ${item}`)];
      const document = await vscode.workspace.openTextDocument({ language: 'markdown', content: lines.join('\n') }); await vscode.window.showTextDocument(document, { preview: false }); return;
    }
    if (message.type === 'createBuild') { const definition = archiveDefinition(profileRecord, filename); if (!definition) return vscode.window.showWarningMessage('Assign this SND to a sound-profile archive first.'); if (archive.entries.some((item) => item.duplicateOf !== null)) return vscode.window.showErrorMessage('Resolve duplicate group/index entries before creating an authoritative build workspace.'); const buildRoot = path.join(profileRecord.root, '.ikemen-tools', 'sound-build', definition.id), wavRoot = path.join(buildRoot, 'wav'), manifestPath = path.join(buildRoot, 'build.txt'); const answer = await vscode.window.showWarningMessage(`Create an editable build workspace for ${definition.id}?`, { modal: true, detail: `Exports ${archive.entries.length} WAV files and writes ${manifestPath}. Existing files are backed up when enabled.` }, 'Create Build Workspace'); if (answer !== 'Create Build Workspace') return; const entries = [], writes = []; for (const item of archive.entries) { const wavName = `${item.group}_${item.index}.wav`, wavPath = path.join(wavRoot, wavName); writes.push([wavPath, soundBuffer(archive, item)]); entries.push({ source: `wav/${wavName}`, group: item.group, index: item.index }); } writes.push([manifestPath, soundBuild.stringify({ output: path.relative(buildRoot, definition.sndPath).replace(/\\/g, '/'), entries })]); const rawDefinition = (profileRecord.profile.archives || []).find((item) => String(item.id) === String(definition.id)); rawDefinition.buildManifest = path.relative(profileRecord.root, manifestPath).replace(/\\/g, '/'); writes.push([profileRecord.filename, `${JSON.stringify(profileRecord.profile, null, 2)}\n`]); transactionalWriteSet(fs, writes, mutationOptions(profileRecord.filename, 'create-sound-build-workspace', { aggregateJournal: true })); refresh(); await vscode.window.showTextDocument(vscode.Uri.file(manifestPath), { preview: false }); return vscode.window.showInformationMessage(`Created build workspace with ${entries.length} WAV sources.`); }
    if (message.type === 'openManifest') { const definition = archiveDefinition(profileRecord, filename); try { return vscode.window.showTextDocument(vscode.Uri.file(manifestFor(definition)), { preview: false }); } catch (error) { vscode.window.showWarningMessage(error.message); return openProfile(filename); } }
    if (message.type === 'openRawMakerText') return vscode.commands.executeCommand('snd.openMakerText');
    if (message.type === 'moveManifestRows') {
      if (message.generation !== generation || message.sourceFingerprint !== owner.sourceFingerprint) throw new Error('The SND selection changed. Reopen the current build manifest before moving rows.');
      if (!Array.isArray(message.indices) || !message.indices.length || message.indices.length > 512 || message.indices.some(index => !Number.isSafeInteger(index) || index < 0 || index >= archive.entries.length) || new Set(message.indices).size !== message.indices.length) throw new Error('Choose distinct current sound occurrences to move.');
      const identities = message.indices.map(index => { const entry = archive.entries[index]; return `${entry.group},${entry.index}`; });
      const definition = archiveDefinition(profileRecord, filename), manifestPath = manifestFor(definition), document = await vscode.workspace.openTextDocument(manifestPath), baseline = { version: document.version, text: document.getText() };
      const manifestEntries = soundBuild.parse(baseline.text).entries, count = manifestEntries.length;
      let position = message.position === 'end' ? count - identities.length + 1 : message.position;
      if (message.targetIndex !== undefined) {
        if (!Number.isSafeInteger(message.targetIndex) || !archive.entries[message.targetIndex] || message.indices.includes(message.targetIndex)) throw Error('Choose a distinct current target sound.');
        const target = archive.entries[message.targetIndex], targetIdentity = `${target.group},${target.index}`, remaining = manifestEntries.filter(entry => !identities.includes(`${entry.group},${entry.index}`)), targets = remaining.map((entry,index) => `${entry.group},${entry.index}` === targetIdentity ? index : -1).filter(index => index >= 0);
        if (targets.length !== 1) throw Error('The target sound must occur exactly once in the SndMaker manifest.');
        position = targets[0] + 1 + (message.after === true ? 1 : 0);
      }
      const plan = moveManifestRowsPatch(baseline.text, identities, position), before = plan.before.join(' · '), after = plan.after.join(' · ');
      const answer = await vscode.window.showWarningMessage(`Move ${plan.count} SndMaker build row${plan.count === 1 ? '' : 's'} to position ${plan.startPosition}?`, { modal: true, detail: `This edits only the exact open SndMaker text. Sound group,index identities and WAV paths stay unchanged. The loaded SND binary is unchanged until you save and rebuild.\n\nBefore: ${before.slice(0, 700)}\nAfter: ${after.slice(0, 700)}\n\nOne document edit supports VS Code Undo.` }, 'Move Build Rows');
      if (answer !== 'Move Build Rows') return;
      const current = await vscode.workspace.openTextDocument(manifestPath);
      if (current.version !== baseline.version || current.getText() !== baseline.text) throw new Error('The SndMaker text changed during review. Nothing was moved.');
      const exact = moveManifestRowsPatch(current.getText(), identities, position), edit = new vscode.WorkspaceEdit();
      edit.replace(current.uri, new vscode.Range(current.positionAt(exact.start), current.positionAt(exact.end)), exact.text);
      if (!await vscode.workspace.applyEdit(edit)) throw new Error('VS Code rejected the SndMaker order edit. Nothing was moved.');
      return vscode.window.showInformationMessage(`Moved ${plan.count} build row${plan.count === 1 ? '' : 's'} in the open SndMaker text. Save it, then rebuild the SND when ready. VS Code Undo is available.`);
    }
    if (message.type === 'sortManifest') {
      const manifestPath = manifestFor(archiveDefinition(profileRecord, filename));
      const document = await vscode.workspace.openTextDocument(manifestPath);
      const version = document.version, original = document.getText();
      const diskHash = hash(fs.readFileSync(manifestPath));
      const plan = require('./snd_manifest_move').sortManifestText(original);
      if (plan.text === original) return vscode.window.showInformationMessage('The build manifest is already sorted.');
      const detail = 'Sound IDs stay the same. Comments move with their entries.\n\nBefore: ' +
        plan.before.join(', ').slice(0, 700) + '\nAfter: ' + plan.after.join(', ').slice(0, 700);
      const answer = await vscode.window.showWarningMessage('Sort ' + plan.after.length + ' build entries numerically?', { modal: true, detail }, 'Sort Manifest');
      if (answer !== 'Sort Manifest') return;
      if (document.isClosed || version !== document.version || original !== document.getText() || hash(fs.readFileSync(manifestPath)) !== diskHash)
        throw Error('The manifest changed during review. Review the sort again.');
      if (!document.isDirty) {
        const disk = fs.readFileSync(manifestPath, 'utf8');
        if (disk.replace(/^\uFEFF/, '') !== original) throw Error('The open manifest and file differ. Reopen it before sorting.');
        trackWrite(manifestPath, (disk.startsWith('\uFEFF') ? '\uFEFF' : '') + plan.text, mutationOptions(manifestPath, 'sound-manifest-sort', { expectedHash: diskHash }));
        return vscode.window.showInformationMessage('Sorted the reviewed SndMaker manifest. Rebuild when ready.');
      }
      const edit = new vscode.WorkspaceEdit();
      edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(original.length)), plan.text);
      if (!await vscode.workspace.applyEdit(edit)) throw Error('VS Code rejected the manifest sort.');
      await vscode.window.showTextDocument(document, { preview: false });
      return vscode.window.showInformationMessage('Sorted the open build manifest. Save it before rebuilding.');
    }
    if (message.type === 'rebuild') {
      const definition = archiveDefinition(profileRecord, filename), manifestPath = manifestFor(definition);
      return require('./snd_builder').buildSndManifest(manifestPath, {
        api: vscode,
        mutationOptions,
        refresh: () => refresh(true)
      });
    }
    if (message.type === 'add') {
      return await addReviewedWavs(message, entry);
    }
    if (message.type === 'convertStereoSounds') {
      if(message.archiveFingerprint!==sndBatchScope.archiveFingerprint(archive))throw new Error('The SND changed. Refresh and mark the stereo sounds again.');
      const conversion=require('./snd_channel_conversion'),requested=sndBatchScope.resolveScope(sndBatchScope.snapshot(archive),{mode:'marked',markedIndices:message.marked,fingerprint:message.archiveFingerprint});
      const eligibility=conversion.inspectStereoSelection(archive,requested.indices);let indices=[...requested.indices];
      if(eligibility.ineligible.length){
        const detail=eligibility.ineligible.map(item=>item.identity+': '+item.reason).join('\n');
        if(!eligibility.eligible.length)return vscode.window.showWarningMessage('No marked sounds can be converted to mono.',{modal:true,detail});
        const choice=`Convert only ${eligibility.eligible.length} eligible stereo sounds`;
        if(await vscode.window.showWarningMessage(`${eligibility.ineligible.length} marked sounds cannot be converted.`,{modal:true,detail:detail+'\n\nNothing has been written. The next review names the eligible sounds.'},choice)!==choice)return;
        indices=eligibility.eligible;
      }
      const identities=indices.map(index=>archive.entries[index].identity),bytes=conversion.convertStereoSoundsToMono(archive,indices),definition=archiveDefinition(profileRecord,filename),manifestPath=definition?.buildManifestPath,hasManifest=Boolean(manifestPath&&fs.existsSync(manifestPath)),applyLabel=hasManifest?'Apply Binary Only':'Apply Stereo to Mono';
      const hidden=indices.filter(index=>!(message.visibleIndices||[]).includes(index)).length;
      const answer=await vscode.window.showWarningMessage(`Convert ${indices.length} marked stereo sounds to mono in ${path.basename(filename)}?`,{modal:true,detail:`Source: ${filename}\nTarget: the same SND archive, after Apply.\nSounds: ${identities.join(', ')}${hidden?`\n${hidden} selected sounds are hidden by the current filters.`:''}\n\nStereo PCM WAV (8 or 16 bit) becomes mono by averaging left and right channels. Sample rate, duration, identities, and unmarked WAV payloads are preserved.${hasManifest?'\n\nBUILD MANIFEST: '+manifestPath+'\nThe build manifest still lists the original stereo sources; rebuilding restores them. Apply Binary Only deliberately changes this SND without changing WAV sources or the manifest.':''}\nUse Make Backup first if you want a separate source copy.`},applyLabel);
      if(answer!==applyLabel)return;
      if(owner.disposed||owner.generation!==generation||owner.filename!==filename)throw new Error('The SND viewer changed while conversion was reviewed. Nothing was converted.');
      const current=readSnd(filename);if(sndBatchScope.archiveFingerprint(current)!==requested.sourceFingerprint)throw new Error('The SND changed while conversion was reviewed. Nothing was converted.');
      conversion.validateConversionFidelity(current,bytes,indices);
      trackWrite(filename,bytes,mutationOptions(filename,'snd-stereo-to-mono',{expectedHash:hash(current.buffer)}));conversion.validateConversionFidelity(current,fs.readFileSync(filename),indices);refresh(true);require('./snd_browser').refresh(filename);return vscode.window.showInformationMessage(`Converted exactly ${indices.length} marked stereo sounds to mono in ${path.basename(filename)}.${hasManifest?' Binary only: rebuilding the unchanged manifest restores its original sources.':''}`);
    }
    if (message.type === 'delete') {
      const scope=await chooseSndBatchScope(archive,message,'Delete which sounds from this SND?');if(!scope)return;const identities=[...scope.identities],answer=await vscode.window.showWarningMessage(`Delete ${scope.resolvedCount} complete sound ${scope.resolvedCount===1?'entry':'entries'} from ${path.basename(filename)}?`,{modal:true,detail:`Sounds: ${identities.slice(0,40).join(', ')}${identities.length>40?`\n…and ${identities.length-40} more.`:''}\n\nThe WAV payloads are removed from the current SND. Use Make Backup first if you want a separate backup copy.`},scope.resolvedCount===1?'Delete Sound':'Delete Sounds');if(!answer)return;const current=readSnd(filename);if(sndBatchScope.archiveFingerprint(current)!==scope.sourceFingerprint)throw new Error('The SND changed after the deletion was reviewed. Refresh and select the sounds again.');const selected=current.entries.filter(item=>scope.indices.includes(item.archiveIndex)),bytes=require('./snd_direct_edit').deleteSoundsFromSnd(current,selected.map(item=>item.archiveIndex));trackWrite(filename,bytes,mutationOptions(filename,'snd-delete-sounds',{expectedHash:hash(current.buffer)}));refresh(true);require('./snd_browser').refresh(filename);return vscode.window.showInformationMessage(`Deleted ${selected.length} complete sound ${selected.length===1?'entry':'entries'} from ${path.basename(filename)}.`);
    }
    if (message.type === 'replace') {
      const definition = archiveDefinition(profileRecord, filename), manifestPath = manifestFor(definition), manifest = soundBuild.read(manifestPath);
      let group = entry && entry.group, index = entry && entry.index;
      if (!Number.isInteger(group) || !Number.isInteger(index)) throw new Error('Select a sound first.'); const picked = await vscode.window.showOpenDialog({ title: `Replace ${group},${index} WAV source`, canSelectMany: false, filters: { WAV: ['wav'] } }); if (!picked || !picked[0]) return; soundBuild.setEntry(manifest, group, index, path.relative(path.dirname(manifestPath), picked[0].fsPath));
      trackWrite(manifestPath, soundBuild.stringify(manifest), mutationOptions(manifestPath, `sound-${message.type}`)); vscode.window.showInformationMessage(`Updated ${path.basename(manifestPath)}. Rebuild when ready.`); return;
    }
    if (message.type === 'scanReferences') { if (!profileRecord || !profileRecord.profile) return vscode.window.showWarningMessage('Create a sound profile before scanning prefixed references.'); const findings = referenceReport(profileRecord.root, profileRecord.profile), lines = ['# Character Sound Reference Scan', '', `Profile: ${profileRecord.filename}`, `References: ${findings.length}`, '', '| Prefix | File | Line | Source |', '|---|---|---:|---|', ...findings.map((item) => `| ${item.prefix} | ${path.relative(profileRecord.root, item.file).replace(/\\/g, '/')} | ${item.line} | ${item.text.replace(/\|/g, '\\|')} |`)]; const document = await vscode.workspace.openTextDocument({ language: 'markdown', content: lines.join('\n') }); await vscode.window.showTextDocument(document, { preview: false }); return; }
  } catch (error) { if(!owner.disposed&&owner.generation===generation)vscode.window.showErrorMessage(`SND workspace: ${error.message}`); } };
  const handler=panel.webview.onDidReceiveMessage(message=>{
    if(require('./entity_header').isEntityHeaderIntent(message))return;
    if(['assetWorkspaceCaptured','assetWorkspaceReady','viewerHistoryRestored'].includes(message?.type))return receive(message);
    // A drag between Viewers reads only, so it neither waits in this queue nor marks the Viewer busy.
    if(message?.type==='sndGesture'){if(!owner.disposed&&owner.generation===generation&&!owner.transferPinned)return require('./snd_gesture_service').handle(panel,message.event);return;}
    owner.busy++;
    const operation=async()=>{try{if(!owner.disposed&&owner.generation===generation)return await receive(message);}finally{owner.busy=Math.max(0,owner.busy-1);}};owner.queue=(owner.queue||Promise.resolve()).then(operation,operation);return owner.queue;});sndPanelMessageHandlers.set(panel,handler);
  refresh();
  publishHistory();
  require('./entity_switch_runtime').attachEntitySurface(panel,{surfaceId:'snd.viewer',createAdapter:()=>createSndRetargetAdapter(panel)});
  return owner;
}

function normalizeSndReference(reference) {
  if (!reference || typeof reference !== 'object') return null;
  const group = Number(reference.group), index = Number(reference.index ?? reference.number);
  if (!Number.isSafeInteger(group) || !Number.isSafeInteger(index)) return null;
  return { ...reference, group, index, number: index };
}

async function openSndViewer(uri, column, reference, exactAuthority, session = {}) {
  const { airDestination, headerPlacement, ...openOptions } = session;
  session = openOptions;
  const assertAirCurrent = () => {
    if (airDestination && !airDestination.current()) throw Error(require('./air_snd_destination').changed);
  };
  assertAirCurrent();
  let filename = uri && uri.fsPath;
  if (!filename) filename = await chooseFileOrFolder({ title: 'Open SND Archive', filters: { 'IKEMEN/MUGEN sounds': ['snd'] }, extensions: ['snd'], emptyMessage: 'No SND archives were found in that folder.' });
  if (!filename) return;
  const keepFocus = require('./viewer_open_focus').preserveFocus(vscode,filename,session);
  const restoreFocus = require('./viewer_open_focus').capture(vscode,keepFocus);
  if(keepFocus&&!session.assetOpenMode)session={...session,assetOpenMode:'new'};
  const ownerDefs=[...new Set([...(session.ownerDefs||[]),session.ownerDef].filter(value=>typeof value==='string'&&path.isAbsolute(value)).map(value=>path.resolve(value)))];
  if(ownerDefs.some(value=>typeof isClosingOwner==='function'&&isClosingOwner(value)))return;
  const suspendedTextHeader=!session.keepTextHeader&&vscode.commands?await vscode.commands.executeCommand('ikemen.textToolbar.suspendForVisualViewer'):false;
  assertAirCurrent();
  if(suspendedTextHeader)column=vscode.window.tabGroups?.activeTabGroup?.viewColumn||vscode.ViewColumn.One;
  filename=path.resolve(filename);reference=normalizeSndReference(reference);if(exactAuthority&&(!reference||reference.group!==exactAuthority.group||reference.index!==exactAuthority.index))return vscode.window.showWarningMessage('The requested SND sound does not match its exact host authority. Nothing stale was opened or selected.');if(rejectStaleExactSnd(filename,exactAuthority))return;
  if(!await require('./asset_workspace').beforeOpen(filename,session.transferPinned?{transferSessionId:session.transferSessionId}:session))return;
  assertAirCurrent();
  if(rejectStaleExactSnd(filename,exactAuthority))return;
  let headerPlan, headerArchive;
  if (headerPlacement) {
    if (!airDestination || ownerDefs.length !== 1 || session.transferPinned || exactAuthority || reference)
      throw Error('Choose a single assigned Sound Viewer before navigating.');
    if (sndWaveformReview.hasOpen(filename)) throw Error('Finish or close Process Audio before switching Sound Viewers.');
    headerArchive = readSnd(filename);
    const fingerprint = hash(headerArchive.buffer);
    headerPlan = await require('./snd_header_placement').planSoundHeader(headerPlacement,{
      current:()=>airDestination.current() && !sndWaveformReview.hasOpen(filename) && !isClosingFile(filename) && !isClosingOwner(ownerDefs[0]),
      all:()=>[...sndPanels].map(p=>sndPanelOwners.get(p)).filter(o=>o && panelKey(o.filename)===panelKey(filename)),
      matches:o=>o.session.ownerDefs?.length===1 && o.session.ownerDefs[0]===ownerDefs[0] && o.sourceFingerprint===fingerprint,
      reviewing:o=>Boolean(sndWaveformReview.hasOpen(filename) || require('./snd_voice_drawer_host').hasDrawer(o.panel)),
      capture:p=>require('./asset_workspace').capture(p),besideColumn:vscode.ViewColumn.Beside
    });
    headerPlan.verify();
    column=headerPlan.column;
  }
  const target = column || preferredViewerColumn(reusableViewColumn(sndPanels, vscode.ViewColumn.Beside)), existing = headerPlan ? headerPlan.existing : session.transferPinned===true||session.assetOpenMode==='new'&&!session.reuseOpenAsset?null:sndPanelsByFile.get(panelKey(filename));
  if (existing) { if(rejectStaleExactSnd(filename,exactAuthority))return;if(session.stageReturn){const retained=sndPanelOwners.get(existing);if(retained){require('./stage_attached_move_lab').disposeStageReturn(retained.session.stageReturn?.reference);retained.session.stageReturn=session.stageReturn;retained.session.ownerDefs=[...new Set([...(retained.session.ownerDefs||[]),...ownerDefs])];existing.webview.postMessage({type:'stageSndReturnState',available:require('./stage_attached_sound').available({...retained.session,ownerDefs:[...new Set([...(retained.session.ownerDefs||[]),...ownerDefs])]},filename)});}}for(const ownerDef of ownerDefs)addCharacterPanelOwner(existing,ownerDef);existing.reveal(Number.isInteger(column) && column > 0 ? column : (existing.viewColumn || target), keepFocus); trackViewerPanel(existing); activeSndPanel = existing; if(reference){if(rejectStaleExactSnd(filename,exactAuthority))return;existing.webview.postMessage({type:'navigateReference',reference});} await restoreFocus(existing); return existing; }
  if (airDestination) {
    const archive = headerArchive || readSnd(filename);
    assertAirCurrent();
    session = { ...session, archive, sourceFingerprint: hash(archive.buffer) };
  }
  const panel = trackViewerPanel(vscode.window.createWebviewPanel('ikemenSndViewer', `${characterLabel(filename)} · SND: ${path.basename(filename)}`, require('./viewer_open_focus').placement(target,keepFocus), { enableScripts: true, retainContextWhenHidden: true })); panel.pendingReference=exactAuthority?null:reference; require('./asset_workspace').setOpenDisposition(panel,session); try { if(await populate(panel, filename, {...session,ownerDefs,standalone:session.standalone===true||!ownerDefs.length})===false){panel.dispose();return;}if(rejectStaleExactSnd(filename,exactAuthority)){panel.dispose();return;}if(reference)panel.webview.postMessage({type:'navigateReference',reference});if(!keepFocus)panel.reveal(panel.viewColumn || target,false); await restoreFocus(panel); return panel; } catch(error) { panel.dispose(); vscode.window.showErrorMessage(`Could not open SND: ${error.message}`); return undefined; }
}

// What an ordinary Viewer shows, for dragging a sound to another one.
function sndGesturePanels(){return [...sndPanels].filter(panel=>{const owner=sndPanelOwners.get(panel);return Boolean(owner)&&!owner.disposed&&!owner.unavailable&&!owner.transferPinned;});}
function sndGestureOwner(panel){
  if(!sndGesturePanels().includes(panel))return null;
  const owner=sndPanelOwners.get(panel),ownerDefs=[...(owner.session.ownerDefs||[])];
  owner.gestureInstance||=require('crypto').randomUUID();
  return {instanceId:owner.gestureInstance,generation:owner.generation,filename:owner.filename,sourceFingerprint:owner.sourceFingerprint,ownerDefs,
    busy:owner.busy>0,closing:isClosingFile(owner.filename)||ownerDefs.some(isClosingOwner)};
}
// A confirmed copy from another Viewer runs in this Viewer's own queue, so its other actions wait for it.
function holdSndViewer(panel,operation){
  const owner=sndPanelOwners.get(panel);
  if(!owner||owner.disposed||owner.unavailable||owner.transferPinned)return Promise.reject(new Error('That SND Viewer is no longer available.'));
  if(owner.busy)return Promise.reject(new Error('The destination SND Viewer is still saving or working. Try again in a moment.'));
  owner.busy++;
  const run=async()=>{try{return await operation();}finally{owner.busy=Math.max(0,owner.busy-1);}};
  owner.queue=(owner.queue||Promise.resolve()).then(run,run);return owner.queue;
}
// Shows the written file in every ordinary Viewer of it.
function refreshSndViewersOf(filename){
  for(const panel of sndGesturePanels()){const owner=sndPanelOwners.get(panel);if(panelKey(owner.filename)===panelKey(filename))owner.refreshNames();}
}
// Adds the write to this Viewer's own Undo history and returns the function that undoes exactly it.
function recordSndCopy(panel,files){
  const owner=sndPanelOwners.get(panel),filename=owner.filename,history=owner.assetHistories.get(panelKey(filename)),entry={files};
  history.undo.push(entry);if(history.undo.length>100)history.undo.shift();history.redo.length=0;publishSndHistoryState(owner,filename,history);
  return async()=>{
    if(owner.disposed||owner.filename!==filename)throw new Error('The destination Viewer was closed or switched. Its Undo history is gone.');
    if(history.undo[history.undo.length-1]!==entry)throw new Error('The destination Viewer has a newer change or already undid this one.');
    await holdSndViewer(panel,async()=>{await owner.historyAction('undo');});
    refreshSndViewersOf(filename);
  };
}
function bindSndTransferHandle(panel,handleId){const owner=sndPanelOwners.get(panel);if(!owner?.transferPinned)throw new Error('Only a pinned SND Transfer endpoint can receive a Transfer handle.');owner.transferHandleId=String(handleId||'').slice(0,512);return owner.transferHandleId;}
function updateSndTransferRole(panel,role,sessionId){const owner=sndPanelOwners.get(panel),next=String(role||'');if(!owner?.transferPinned||!['source','destination'].includes(next)||owner.transferSessionId!==String(sessionId||''))throw new Error('The pinned SND Transfer endpoint authority no longer matches.');owner.transferRole=next;owner.session.transferRole=next;panel.title=`Transfer ${next} · ${characterLabel(owner.filename)} · SND: ${path.basename(owner.filename)}`;panel.webview.postMessage({type:'transferRoleChanged',role:next,sessionId:owner.transferSessionId});return true;}
function focusSndTransferEndpoint(panel){const owner=sndPanelOwners.get(panel);if(!owner?.transferPinned)return false;panel.reveal(panel.viewColumn||preferredViewerColumn(vscode.ViewColumn.Beside),false);return true;}

async function forwardDesktopDrop(filename, paths, files = [], sourceBytes) {
  const safePaths = Array.isArray(paths) ? paths.filter(value => typeof value === 'string').slice(0, 513) : [];
  if (!safePaths.length && !files.length) return openSndViewer(vscode.Uri.file(filename));
  const panel = await openSndViewer(vscode.Uri.file(filename));
  if (!panel) return null;
  if (!safePaths.length) {
    // Keep the bytes in the host; the page returns only this one-use token with its own binding.
    const drop = { type: 'forwardedDesktopDrop', paths: [], dropToken: require('crypto').randomUUID() };
    panel.heldDesktopDrop = { token: drop.dropToken, filename, files, fingerprint: hash(sourceBytes) };
    if (panel.viewerReady) await panel.webview.postMessage(drop);
    else panel.pendingDesktopFiles = drop;
    return panel;
  }
  if (panel.viewerReady) await panel.webview.postMessage({ type: 'forwardedDesktopDrop', paths: safePaths });
  else panel.pendingDesktopDrop = [...(panel.pendingDesktopDrop || []), ...safePaths].slice(0, 513);
  return panel;
}

function selectSndSound(filename, reference) {
  if (!filename || !reference) return false;
  const panel = sndPanelsByFile.get(panelKey(path.resolve(filename)));
  if (!panel) return false;
  panel.webview.postMessage({ type: 'navigateReference', reference });
  panel.reveal(panel.viewColumn, false);
  trackViewerPanel(panel);
  activeSndPanel = panel;
  return true;
}

function resolveSndHistoryOwner(filename,services={}){if(!filename)return null;const panel=(services.panelFor||((key)=>sndPanelsByFile.get(key)))(panelKey(path.resolve(filename))),owner=panel&&(services.ownerFor||((value)=>sndPanelOwners.get(value)))(panel);return!owner||owner.disposed||owner.unavailable||owner.transferPinned||panelKey(owner.filename)!==panelKey(path.resolve(filename))?null:owner}
function sndViewerHistoryState(filename,services={}) {
  const owner=resolveSndHistoryOwner(filename,services);
  if(!owner)return{available:false,undo:false,redo:false,reason:'Open the exact SND Viewer to use its edit history.'};
  const history=owner.assetHistories.get(panelKey(owner.filename))||{undo:[],redo:[]};
  return{available:true,undo:history.undo.length>0,redo:history.redo.length>0,reason:''};
}

async function requestSndViewerHistory(filename,direction,services={}) {
  const owner=resolveSndHistoryOwner(filename,services);
  if(!owner||typeof owner.historyAction!=='function'){await (services.showInformationMessage||vscode.window.showInformationMessage)('Open the exact SND Viewer to use its edit history.');return false;}
  return owner.historyAction(direction);
}

async function deserializeSndPanel(panel, state) {
  const filename = state && state.filename;
  if (!filename || !fs.existsSync(filename)) { panel.dispose(); return; }
  const modern=state?.sessionOwnershipVersion===1,ownerDefs=modern&&Array.isArray(state.sessionOwnerDefs)?state.sessionOwnerDefs.filter(value=>typeof value==='string'&&path.isAbsolute(value)).map(value=>path.resolve(value)):[];
  if(isClosingFile(filename)||ownerDefs.some(isClosingOwner)){panel.dispose();return;}
  try { trackViewerPanel(panel);await populate(panel, filename, {assetOpenMode:state.assetOpenMode==='new'?'new':undefined,ownerDefs,standalone:modern&&!ownerDefs.length}); } catch (error) { panel.dispose(); vscode.window.showErrorMessage(`Could not restore SND workspace: ${error.message}`); }
}

function registerSndViewer(context) {
  context.subscriptions.push(vscode.commands.registerCommand('snd.splitVoiceWav', uri =>
    require('./snd_voice_split_workspace').open({vscode,sourcePath:/\.wav$/i.test(uri?.fsPath || '') ? uri.fsPath : undefined})));
  soundEffectStorage = context.globalState;
  assetWorkSets = new AssetWorkSets(context.workspaceState, vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath || process.cwd());
  context.subscriptions.push(vscode.commands.registerCommand('snd.openViewer', openSndViewer),vscode.commands.registerCommand('snd.openExactSoundPreview',(uri,reference,exactAuthority)=>openSndViewer(uri,undefined,reference,exactAuthority)), vscode.commands.registerCommand('snd.chooseAudioEditor', (uri) => chooseAudioEditor(uri)), vscode.commands.registerCommand('snd.deleteSelectedFromViewer', () => { if (activeSndPanel) activeSndPanel.webview.postMessage({ type: 'requestDelete' }); }), vscode.window.registerCustomEditorProvider('ikemen.sndWorkspace', { async openCustomDocument(uri) { return { uri, dispose() {} }; }, async resolveCustomEditor(document, panel) { try { const target = preferredViewerColumn(vscode.ViewColumn.Beside), existing = sndPanelsByFile.get(panelKey(document.uri.fsPath)); if (existing && existing !== panel) { panel.dispose(); existing.reveal(existing.viewColumn || target, false); trackViewerPanel(existing); activeSndPanel = existing; return; } trackViewerPanel(panel); await populate(panel, document.uri.fsPath); } catch (error) { vscode.window.showErrorMessage(`Could not open SND workspace: ${error.message}`); } } }, { webviewOptions: { retainContextWhenHidden: true }, supportsMultipleEditorsPerDocument: false }), vscode.window.registerWebviewPanelSerializer('ikemenSndViewer', { deserializeWebviewPanel: deserializeSndPanel }));
  for (const [command, delta] of [['snd.selectPreviousVisible', -1], ['snd.selectNextVisible', 1]]) {
    context.subscriptions.push(vscode.commands.registerCommand(command, () => {
      if (!activeSndPanel?.active) return;
      activeSndPanel.webview.postMessage({ type: 'sndStepVisibleSound', delta });
    }));
  }
}

module.exports = { holdSndViewer, refreshSndViewersOf, recordSndCopy, sndGestureOwner, sndGesturePanels, renameSndLabel, MAX_EXACT_SND_BYTES,validateExactSndAuthority,isSndTransferCommand,sndTransferSourceMessageAllowed,sndViewerControlAvailability,sndViewerAvailabilityStatus,restoreSndSoundFocus,sndGroupNavigationTarget,restoreSndGroupFocus,sndConnectedArchiveAvailability,clientModel, viewerHtml, organizedViewerHtml, chooseSndBatchScope, registerSndViewer, openSndViewer, openConnectedSnd, selectSndSound, resolveSndHistoryOwner, sndViewerHistoryState, requestSndViewerHistory, publishSndHistoryUnavailable, publishSndHistoryOwnerUnavailable, publishSndHistoryState, forwardDesktopDrop, safeSndRetainedState, sndRetainedState, suspendSndPanel, createSndRetargetAdapter, populate, bindSndTransferHandle, updateSndTransferRole, focusSndTransferEndpoint };
