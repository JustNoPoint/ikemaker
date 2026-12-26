'use strict';

const vscode = require('vscode');
const { openViewerSource, currentPoint } = require('./viewer_navigation');
const fs = require('fs');
const path = require('path');
const { parseDef, kind, setSectionEntry, sectionMap } = require('./def_model');
const { stageModel, validateStage, parallaxDimensions } = require('./stage_model');
const { analyzeParallax } = require('./parallax_assistant');
const { floorCameraRounding, floorAlignment, parallaxRowGeometry, applyFloorAlignment } = require('./stage_floor_alignment');
const { seamAlignment } = require('./stage_seam_alignment');
const { stageProjectionRuntime } = require('./stage_parallax_projection');
const { stageDepthPosition } = require('./stage_depth');
const stageFighterPreview = require('./stage_fighter_preview');
const stageFighterWorkflow = require('./stage_fighter_workflow');
const depthAuthoring = require('./stage_depth_authoring');
const { stageDiskEdit } = require('./stage_source_representation');
const { scanStageIntegration, crossReferenceStage } = require('./stage_integration');
const { readSff, spriteDataUri } = require('./sff_reader');
const { embeddedActions } = require('./def_actions');
const { scanStageAir } = require('./stage_air_source');
const {collectStageAnimations,stageAnimationSample,stageAnimationGeometry}=require('./stage_animation_preview');
const { planThumbnailAnimations, hydrateThumbnailAnimations, projectRowAnimations } = require('./visual_thumbnail_animation_model');
const { hash, transactionalWrite, optionsFromConfig, policyFromConfig } = require('./mutation_safety');
const { mode } = require('./experience');
const { workspaceExperience } = require('./experience_model');
const { workflowFor, workflowHtml, advancedActionBarHtml, taskRecipesHtml, workflowClientScript } = require('./guided_workflows');
const { launchStageRig } = require('./stage_rig');
const { chooseFileOrFolder } = require('./open_target_picker');
const viewerGroup = require('./viewer_group'), trackViewerPanel = viewerGroup.trackViewerPanel, focusedVisualWorkspaceColumn = viewerGroup.focusedVisualWorkspaceColumn || (async fallback => viewerGroup.preferredViewerColumn(fallback));
const { registerAuthoringPanel } = require('./authoring_context_registry');
const { appendStageBackground, duplicateSection, deleteSection } = require('./visual_def_authoring');
const { pickSpriteReference } = require('./visual_sprite_picker');
const { pickEmbeddedAction } = require('./visual_action_picker');
const { createVisualAuthoringBrowser } = require('./visual_authoring_browser_model');
const visualComponentModel = require('./visual_component_model');
const { createVisualComponentLibrary } = require('./visual_component_library');
const { inheritSectionEntries, batchSummary } = require('./visual_property_batch');
const { adapt } = require('./universal_toolbar_adapter');
const { SLOTS, deepFreeze } = require('./viewer_toolbar_contract');
const { MESSAGE_TYPE, universalToolbarStyle, renderUniversalToolbar, universalToolbarClientScript, createUniversalToolbarDispatcher } = require('./universal_toolbar_webview');
const { ExactSourceRegistry, unavailable } = require('./exact_source_routes');
const authoringContextRegistry = require('./authoring_context_registry');
const { FormDrafts } = require('./form_drafts');
const { createPanelBindingRegistry } = require('./panel_binding_registry');
const visualHistory = require('./visual_workspace_history');
const visualBrowserService = require('./visual_authoring_browser_service');
const stageClipboardModel = require('./stage_background_clipboard');

let cameraShotStorage,codePresentation;
let stageDrafts = new FormDrafts();
let visualComponents = null;
const panelOwners = new WeakMap();
const stageBackgroundClipboard = new stageClipboardModel.StageBackgroundClipboard();
const browserMutationAuthorities = new WeakSet();

const panelMessageHandlers = new WeakMap();

const openPanels = createPanelBindingRegistry();
function panelKey(filename, workspaceMode = '') { return path.resolve(filename).toLowerCase() + '|' + workspaceMode; }
function trackPanel(panel, filename, workspaceMode = '') {
  const key = panelKey(filename, workspaceMode), previouslyBound = openPanels.hasPanel(panel), result = openPanels.claim(panel,key);
  if (!result.ok) { if (!previouslyBound) panel.dispose(); return false; }
  if (!previouslyBound) {
    panel.onDidDispose(() => openPanels.release(panel));
    const folder = path.dirname(filename), broad = path.basename(folder).toLowerCase() === 'stages';
    registerAuthoringPanel(panel, { type: 'stage', key: filename, label: path.basename(filename, path.extname(filename)), root: broad ? '' : folder, files: [filename] });
  }
  return true;
}


function mutationOptions(filename, label, overrides = {}) {
  return optionsFromConfig(vscode, filename, label, { journalRoot: gameRoot(filename) || path.dirname(filename), ...overrides });
}

function gameRoot(filename) {
  let current = path.dirname(filename);
  for (let depth = 0; depth < 12; depth += 1) {
    // Packaged games commonly rename Ikemen_GO.exe (HDBZWin.exe, for example).
    // Prefer the nearest complete game layout so a nested game is not mistaken
    // for a parent developer installation that happens to keep Ikemen_GO.exe.
    const hasChars = fs.existsSync(path.join(current, 'chars'));
    const hasGameData = fs.existsSync(path.join(current, 'data', 'select.def'))
      || fs.existsSync(path.join(current, 'data', 'system.def'))
      || fs.existsSync(path.join(current, 'data', 'system.base.def'));
    if ((hasChars && hasGameData)
      || fs.existsSync(path.join(current, 'Ikemen_GO.exe'))
      || fs.existsSync(path.join(current, 'data', 'system.base.def'))) return current;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return null;
}

function resolveAsset(reference, filename) {
  if (!reference) return null;
  const cleaned = String(reference).replace(/\\/g, path.sep).replace(/\//g, path.sep);
  if (path.isAbsolute(cleaned) && fs.existsSync(cleaned)) return cleaned;
  const root = gameRoot(filename);
  const candidates = [path.resolve(path.dirname(filename), cleaned)];
  if (root) candidates.push(path.resolve(root, cleaned), path.resolve(root, 'data', cleaned), path.resolve(root, 'stages', cleaned));
  return candidates.find((candidate) => fs.existsSync(candidate)) || candidates[0];
}

function stagePayload(filename, experience = workspaceExperience('stage', 'learning'), sourceText) {
  const diskBytes=fs.existsSync(filename)?fs.readFileSync(filename):null;
  const text = sourceText === undefined ? (diskBytes?diskBytes.toString('utf8'):fs.readFileSync(filename,'utf8')) : String(sourceText);
  const document = parseDef(text, filename);
  if (kind(document) !== 'stage') throw new Error('This DEF does not contain the Camera, StageInfo, and BGDef structure expected of a stage.');
  const model = stageModel(document);
  model.ikemenLayerMinusOne=require('./stage_layer_stack_model').hasIkemenVersion(text);
  model.depth.runtime = require('./stage_depth').depthRuntimeContext(model.localCoord[0]);
  const animations = embeddedActions(scanStageAir(text).projection);
  const canvasAnimationPlan=collectStageAnimations(text,model.backgrounds.filter(item=>item.action!==null&&!(item.type==='normal'&&item.sprite)).map(item=>item.action));
  const animationPlan = planThumbnailAnimations(animations, model.backgrounds.map(item => item.action).filter(value => value !== null));
  let archive = null, sffError = '', sffPath = '';
  if (model.sff) {
    sffPath = resolveAsset(model.sff, filename);
    try { archive = readSff(sffPath); } catch (error) { sffError = error.message; }
  }
  const images = {},opaqueImages={},opaqueImageIssues={};let opaquePixels=0,opaqueBytes=0;const opaqueKeys=new Set(model.backgrounds.filter(item=>!(item.action!==null&&!(item.type==='normal'&&item.sprite))&&item.mask===0&&['none','default'].includes(item.trans)&&item.sprite).map(item=>item.sprite.join(',')));
  const spriteInfo = {};
  const refs = new Set();
  for (const background of model.backgrounds) {
    const reference = background.sprite || (background.action !== null && animations[background.action] && animations[background.action].sprite);
    if (reference) refs.add(reference.join(','));
  }
  for (const key of canvasAnimationPlan.spriteKeys) refs.add(key);
  for (const key of animationPlan.spriteKeys) refs.add(key);
  if (archive) for (const key of [...refs].slice(0, 2000)) {
    const reference = key.split(',').map(Number);
    const sprite = archive.sprites.find((item) => item.group === reference[0] && item.number === reference[1]);
    if (!sprite) continue;
    try {
      images[key] = spriteDataUri(archive, sprite);
      spriteInfo[key] = { width: sprite.width, height: sprite.height, axisX: sprite.axisX, axisY: sprite.axisY };
      if(opaqueKeys.has(key))try{const pixels=sprite.width*sprite.height;if(!Number.isFinite(pixels)||pixels<=0||opaquePixels+pixels>8000000)throw Error('Opaque Stage assets exceed the8-million-pixel total budget.');const uri=require('./sff_reader').spriteOpaqueDataUri(archive,sprite);if(opaqueBytes+uri.length>16*1024*1024)throw Error('Opaque Stage assets exceed16MiB encoded budget.');opaqueImages[key]=uri;opaquePixels+=pixels;opaqueBytes+=uri.length;}catch(error){opaqueImageIssues[key]=error.message;}
    } catch (_) {}
  }
  const thumbnailAnimations = hydrateThumbnailAnimations(animationPlan, images);
  const backgrounds = model.backgrounds.map((item) => {
    const reference = item.sprite || (item.action !== null && animations[item.action] && animations[item.action].sprite);
    const info = reference && spriteInfo[reference.join(',')];
    const embeddedAction = item.action !== null && animations[item.action];
    return { ...item, assetSprite: reference ? [...reference] : null, actionLine: embeddedAction ? embeddedAction.line : null, parallax: parallaxDimensions(item, info && info.width), parallaxAnalysis: analyzeParallax(model, item, info) };
  });
  const interactionScans = [];
  for (const attached of model.attachedChars) {
    const charDef = resolveAsset(attached.path, filename);
    if (!charDef || !fs.existsSync(charDef)) continue;
    try {
      const charDocument = parseDef(fs.readFileSync(charDef, 'utf8'), charDef), files = sectionMap(charDocument.sections.find((section) => section.normalized === 'files'));
      const references = Object.entries(files).filter(([key, value]) => /^(?:st\d*|cns)$/.test(key) && /\.(?:zss|cns)$/i.test(value)).map(([, value]) => resolveAsset(value.replace(/^"|"$/g, ''), charDef));
      for (const source of [...new Set(references)]) if (source && fs.existsSync(source)) interactionScans.push(scanStageIntegration(fs.readFileSync(source, 'utf8'), path.relative(path.dirname(filename), source).replace(/\\/g, '/')));
    } catch (_) {}
  }
  const integration = crossReferenceStage(model, interactionScans);
  const animationIssues = model.backgrounds
    .filter((item) => item.action !== null && !(item.type==='normal'&&item.sprite) && !animations[item.action])
    .map((item) => ({ severity: 'error', code: 'missing-animation', line: item.line, message: `${item.name} references missing Begin Action ${item.action}.` }));
  const issues = [...validateStage(model, archive), ...animationIssues, ...canvasAnimationPlan.issues.map(item=>({severity:'info',code:'air-runtime-required',line:canvasAnimationPlan.actions[item.action].line,message:'Action '+item.action+': '+item.reason})), ...integration.issues];
  const rigConfig = vscode.workspace && vscode.workspace.getConfiguration
    ? vscode.workspace.getConfiguration('ikemenZss', vscode.Uri.file(filename))
    : { get: (_key, fallback) => fallback };
  const rigSpeed = rigConfig.get('stageRigMoveSpeed', 2);
  const payload = {
    filename, fileLabel: path.basename(filename), sourceHash: hash(text), sourceDiskHash:diskBytes?hash(diskBytes):null, mutation: policyFromConfig(vscode, filename), experience, sffPath, sffError, images, opaqueImages, opaqueImageIssues, spriteInfo, animations, canvasAnimations:canvasAnimationPlan.actions, thumbnailAnimations,
    model: { ...model, floorCameraRounding:floorCameraRounding(model), source: undefined, backgrounds },
    rig: { speed: rigSpeed, fineSpeed: rigConfig.get('stageRigFineMoveSpeed', Math.max(0.05, rigSpeed / 4)), fastSpeed: rigConfig.get('stageRigFastMoveSpeed', rigSpeed * 4) },
    integration,
    issues
  };
  payload.backgroundBrowser=stageBackgroundBrowser(payload).snapshot();
  return payload;
}

function safeJson(value) { return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026'); }

function stageSpriteHandoff(payload, request) {
  const selected = payload?.model?.backgrounds?.find((item) => item.line === Number(request?.line) && item.name === request?.name);
  const reference = selected && selected.assetSprite;
  if (!selected || !reference || reference[0] !== Number(request?.group) || reference[1] !== Number(request?.number)) return null;
  return { sffPath: payload.sffPath, group: reference[0], number: reference[1], selected };
}

function backgroundReference(payload, index) {
  const item = payload?.model?.backgrounds?.[index];
  if(!item)return null;const signature=hash(JSON.stringify({name:item.name,type:item.type,sprite:item.sprite,action:item.action,id:item.id,layer:item.layer})),occurrence=payload.model.backgrounds.slice(0,index).filter(candidate=>hash(JSON.stringify({name:candidate.name,type:candidate.type,sprite:candidate.sprite,action:candidate.action,id:candidate.id,layer:candidate.layer}))===signature).length;
  return { filename: path.resolve(payload.filename), signature, occurrence, matchCount:payload.model.backgrounds.filter(candidate=>hash(JSON.stringify({name:candidate.name,type:candidate.type,sprite:candidate.sprite,action:candidate.action,id:candidate.id,layer:candidate.layer}))===signature).length };
}
function findBackground(payload, reference) {
  if (!reference || path.resolve(reference.filename || '') !== path.resolve(payload.filename)) return null;
  const matches = payload.model.backgrounds.filter(item => hash(JSON.stringify({name:item.name,type:item.type,sprite:item.sprite,action:item.action,id:item.id,layer:item.layer}))===reference.signature);
  return matches.length===reference.matchCount&&Number.isInteger(reference.occurrence)?matches[reference.occurrence]||null:null;
}
function stageBackgroundBrowser(payload) {
  return createVisualAuthoringBrowser((payload?.model?.backgrounds||[]).map((item,index)=>({
    identity:JSON.stringify(backgroundReference(payload,index)),label:item.name,kind:item.action!==null?'animation':item.type==='parallax'?'parallax':'sprite',
    description:`${item.type} · layer ${item.layer} · ${item.sprite?`sprite ${item.sprite.join(',')}`:`Action ${item.action}`}`,
    thumbnailKey:item.assetSprite?.join(',')||'',source:{reference:backgroundReference(payload,index)},
    actions:[{id:'open-source',label:'Open source block'},...(item.assetSprite?[{id:'open-sprite',label:'Open sprite in SFF'}]:[]),...(item.actionLine!==null?[{id:'open-action',label:'Open embedded action'}]:[]),{id:'copy-background',label:'Copy BG to IKEMaker clipboard'},{id:'cut-background',label:'Cut BG to IKEMaker clipboard',mutating:true},{id:'paste-before',label:'Paste BG before',mutating:true},{id:'paste-after',label:'Paste BG after',mutating:true},{id:'duplicate-background',label:'Duplicate BG',mutating:true}]
  })),{binding:`${path.resolve(payload.filename)}#${payload.sourceHash}`});
}
function exactObject(value, keys) { return value && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) && Object.keys(value).sort().join('\0') === [...keys].sort().join('\0'); }
function validHistoryReference(value) { return exactObject(value,['backgroundName','backgroundType']) && typeof value.backgroundName==='string' && value.backgroundName.length<=512 && typeof value.backgroundType==='string' && value.backgroundType.length<=64; }
function validStageMessage(message, generation) {
  if (!message || (Object.getPrototypeOf(message)!==Object.prototype && Object.getPrototypeOf(message)!==null) || message.generation!==generation || typeof message.type!=='string') return false;
  const exact=keys=>exactObject(message,['type','generation',...keys]),boundedInt=(value,max=10000000)=>Number.isInteger(value)&&value>=0&&value<=max,boundedString=(value,max=512)=>typeof value==='string'&&value.length<=max,index=()=>boundedInt(message.selected,9999),coordinate=value=>Number.isFinite(value)&&Math.abs(value)<=10000000;
  if(message.type==='stageWorkspaceReady')return exact(['selectionSerial'])&&Number.isSafeInteger(message.selectionSerial)&&message.selectionSerial>=0;
  if(message.type==='selectionChanged')return exact(['selected'])&&index();
  if(message.type==='stageReactionOperation')return require('./stage_reaction_host').validMessage(message);
  if(message.type==='stageAreaOperation')return require('./stage_area_host').validMessage(message);
  if(message.type==='stageSurfaceOperation')return require('./stage_area_surface_host').validMessage(message);
  if(message.type==='stageTransitionOperation')return require('./stage_area_transition_host').validMessage(message);
  if(message.type==='browserSelectionIntent')return exact(['selected','mode'])&&index()&&['replace','toggle','range'].includes(message.mode);
  if(message.type==='previewDepthDraft')return exact(['draft'])&&depthAuthoring.validDepthDraft(message.draft);
  if(message.type==='applyDepth')return exact(['values'])&&depthAuthoring.validDepthValues(message.values);
  if(message.type==='previewDraft')return exact(['selected','previewStarts'])&&index()&&Array.isArray(message.previewStarts)&&message.previewStarts.length<=10000&&message.previewStarts.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(coordinate));
  if(['openExactBackground','editPreferred'].includes(message.type))return exact(['selected','reference'])&&index()&&validHistoryReference(message.reference);
  if(message.type==='openSource')return exact(['line','navigationSelection'])&&boundedInt(message.line)&&validHistoryReference(message.navigationSelection)&&message.navigationSelection.backgroundName.length<=512&&message.navigationSelection.backgroundType.length<=64;
  if(message.type==='stageCameraState')return exact(['cameraState'])&&require('./stage_camera_shots').validCameraState(message.cameraState);
  if(message.type==='stageFighter')return [1,2].includes(message.player)&&boundedInt(message.requestId,2147483647)&&(message.operation==='choose'||message.operation==='clear'?exact(['player','operation','requestId']):message.operation==='restore'?exact(['player','operation','requestId','choice'])&&stageFighterPreview.validFighterChoice(message.choice):message.operation==='select'&&exact(['player','operation','requestId','actionNumber','paletteId'])&&boundedInt(message.actionNumber,2147483647)&&boundedString(message.paletteId,128));
  if(message.type==='cameraShots')return ['save','save-project'].includes(message.action)?(exact(['action','pose'])||exact(['action','pose','snapshot'])&&require('./stage_shot_assessment').validShotSnapshot(message.snapshot))&&require('./stage_camera_shots').validPose(message.pose):exact(['action'])&&['recall','compare','remove','reference','recall-project','compare-project','remove-project','reference-project'].includes(message.action);
  if(message.type==='stageAudio')return require('./stage_audio_model').validMessage(message);
  if(message.type==='stageAreasOperation')return exact(['operation'])&&['assign','remove','loop','variant'].includes(message.operation);
  if(message.type==='stageMotionOwners')return exact(['requestId'])&&boundedInt(message.requestId,2147483647)&&message.requestId>0;
  if(message.type==='stageMotionRoute')return boundedString(message.token,48)&&/^[a-f0-9]{48}$/.test(message.token)&&(message.operation==='moveLab'?exact(['token','operation','ownerDef'])&&boundedString(message.ownerDef,4096):['source','solo'].includes(message.operation)&&exact(['token','operation','rowId'])&&boundedString(message.rowId,128));
  if(message.type==='openControllerCode')return exact(['line'])&&boundedInt(message.line);
  if(message.type==='openStageSprite')return exact(['line','name','group','number'])&&boundedInt(message.line)&&boundedString(message.name)&&boundedInt(message.group,2147483647)&&boundedInt(message.number,2147483647);
  if(message.type==='visualBrowserAction')return exact(['binding','rowId','actionId'])&&[message.binding,message.rowId].every(value=>boundedString(value,128))&&boundedString(message.actionId,64);
  if(message.type==='stageLayerNumber')return exact(['line','name','value'])&&boundedInt(message.line)&&boundedString(message.name)&&[-1,0,1].includes(message.value);
  if(message.type==='stageBackgroundDrop')return exact(['binding','sourceRowIds','targetRowId','placement'])&&boundedString(message.binding,128)&&Array.isArray(message.sourceRowIds)&&message.sourceRowIds.length>0&&message.sourceRowIds.length<=512&&message.sourceRowIds.every(value=>boundedString(value,128))&&boundedString(message.targetRowId,128)&&['before','after'].includes(message.placement);
  if(message.type==='copyPatch')return exact(['text'])&&typeof message.text==='string'&&message.text.length<=4096;
  if(message.type==='launchStageRig')return (exact(['speed','fineSpeed','fastSpeed'])||exact(['speed','fineSpeed','fastSpeed','cycleLength'])&&require('./stage_cycle').isCycleLength(message.cycleLength))&&[message.speed,message.fineSpeed,message.fastSpeed].every(value=>Number.isFinite(value)&&value>0&&value<=100);
  if(['saveStageAssembly','insertStageAssembly','createStageVariant','copyStageLayerProperties','addBackground','openLayeredPsd','openGifVideo','createStageFromPngLayers','insertStageComponent','manageStageComponents','openStageCode','createStageAttachedEntity','editStageAttachedEntity'].includes(message.type))return exact([]);
  if(['duplicateBackground','removeBackground','saveStageComponent','inheritBackgroundProperties'].includes(message.type))return exact(['line','name'])&&boundedInt(message.line)&&boundedString(message.name);
  if(['stageLiveLaunch','stageLiveRestore','stageLiveStop'].includes(message.type))return exact([]);
  if(message.type==='stageRebuildStop'||message.type==='stageCaptureRefresh')return exact([]);if(message.type==='stageRebuild')return exact(['pose','hasDrafts'])&&typeof message.hasDrafts==='boolean'&&exactObject(message.pose,['x','y','zoom','tick'])&&[message.pose.x,message.pose.y].every(n=>Number.isFinite(n)&&Math.abs(n)<=1000000)&&Number.isFinite(message.pose.zoom)&&message.pose.zoom>=.1&&message.pose.zoom<=10&&boundedInt(message.pose.tick,10000000);
  if(message.type==='stageLiveApply')return exact(['startX','deltaX'])&&Number.isFinite(message.startX)&&Math.abs(message.startX)<=1000000&&Number.isFinite(message.deltaX)&&Math.abs(message.deltaX)<=100;
  if(message.type==='applySeamAlignment')return (exact(['sectionLine','name','referenceLine','referenceName','targetAnchor','referenceAnchor','camera','zoom','matchPosition','matchHorizontal','matchVertical'])||message.widthFit===true&&exact(['sectionLine','name','referenceLine','referenceName','targetAnchor','referenceAnchor','camera','zoom','matchPosition','matchHorizontal','matchVertical','widthFit','targetSecondAnchor','referenceSecondAnchor'])&&['targetSecondAnchor','referenceSecondAnchor'].every(k=>exactObject(message[k],['u','v','tile'])&&[message[k].u,message[k].v].every(coordinate)&&Number.isSafeInteger(message[k].tile)&&Math.abs(message[k].tile)<=2147483647))&&[message.sectionLine,message.referenceLine].every(n=>boundedInt(n))&&[message.name,message.referenceName].every(n=>boundedString(n,512))&&['targetAnchor','referenceAnchor'].every(k=>exactObject(message[k],['u','v','tile'])&&[message[k].u,message[k].v].every(coordinate)&&Number.isSafeInteger(message[k].tile)&&Math.abs(message[k].tile)<=2147483647)&&Array.isArray(message.camera)&&message.camera.length===2&&message.camera.every(coordinate)&&message.zoom===1&&['matchPosition','matchHorizontal','matchVertical'].every(k=>typeof message[k]==='boolean');
  if(message.type==='applyFloorAlignment')return exact(['sectionLine','name','anchor','camera','groundRow','alignVertical','zoom'])&&boundedInt(message.sectionLine)&&boundedString(message.name,512)&&exactObject(message.anchor,['u','v','tile'])&&[message.anchor.u,message.anchor.v].every(coordinate)&&Number.isSafeInteger(message.anchor.tile)&&Math.abs(message.anchor.tile)<=2147483647&&Array.isArray(message.camera)&&message.camera.length===2&&message.camera.every(coordinate)&&coordinate(message.groundRow)&&typeof message.alignVertical==='boolean'&&message.zoom===1;
  if(message.type==='applyStart')return exact(['sectionLine','value','name'])&&boundedInt(message.sectionLine)&&boundedString(message.value,128)&&boundedString(message.name);
  if(message.type==='applyStarts')return exact(['entries'])&&Array.isArray(message.entries)&&message.entries.length>=2&&message.entries.length<=512&&message.entries.every(entry=>exactObject(entry,['line','name','value'])&&boundedInt(entry.line)&&boundedString(entry.name)&&boundedString(entry.value,128)&&/^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/.test(entry.value));
  return false;
}
function stageSelection(owner) { const reference = backgroundReference(owner.payload, owner.selected || 0); return reference ? { surfaceId: 'stage.workspace', uri: owner.document?.uri?.toString?.() || vscode.Uri.file(owner.filename).toString(), reference } : null; }
function claimStage(owner) { if (!owner || owner.disposed || !(owner.panel.active||activeStageCompanion(owner,false)) || !owner.contextModel) return; owner.contextModel.update({ selection: stageSelection(owner), activeSurfaceId: 'stage.workspace' }); }
function normalizeStageBrowserSelection(owner) {
  const total=owner?.payload?.model?.backgrounds?.length||0,selected=Math.max(0,Math.min(Math.max(0,total-1),Number(owner?.selected)||0));
  let indices=[...new Set(Array.isArray(owner?.selectedIndices)?owner.selectedIndices.filter(index=>Number.isInteger(index)&&index>=0&&index<total):[])];
  if(total&&!indices.length)indices=[selected];
  owner.selected=total?(indices.includes(selected)?selected:indices.at(-1)):0;owner.selectedIndices=indices;owner.selectionAnchor=Number.isInteger(owner.selectionAnchor)&&owner.selectionAnchor>=0&&owner.selectionAnchor<total?owner.selectionAnchor:owner.selected;
  return owner;
}
function applyStageBrowserSelection(owner,index,mode='replace') {
  normalizeStageBrowserSelection(owner);const total=owner?.payload?.model?.backgrounds?.length||0;if(!Number.isInteger(index)||index<0||index>=total||!['replace','toggle','range'].includes(mode))return false;
  const selected=new Set(owner.selectedIndices);
  if(mode==='range'){selected.clear();const low=Math.min(owner.selectionAnchor,index),high=Math.max(owner.selectionAnchor,index);for(let cursor=low;cursor<=high;cursor++)selected.add(cursor);}
  else if(mode==='toggle'){if(selected.has(index)&&selected.size>1)selected.delete(index);else selected.add(index);owner.selectionAnchor=index;}
  else{selected.clear();selected.add(index);owner.selectionAnchor=index;}
  owner.selectedIndices=[...selected].sort((a,b)=>a-b);owner.selected=selected.has(index)?index:owner.selectedIndices.at(-1);return true;
}
function stageBrowserCommit(owner){normalizeStageBrowserSelection(owner);return{type:'stageSelectionCommit',generation:owner.generation,selected:owner.selected,selectedIndices:owner.selectedIndices.slice(),anchor:owner.selectionAnchor};}
function validStageBrowserInfo(value){return exactObject(value,['inspector','validation','services','status'])&&Object.values(value).every(item=>typeof item==='string'&&item.length<=4096)}
function stageBrowserModel(owner){normalizeStageBrowserSelection(owner);const browser=owner.backgroundBrowser.snapshot(),rowsByOrdinal=new Map(browser.rows.map(row=>[row.ordinal,row.id])),actionNumbers=(owner.payload.model.backgrounds||[]).map(item=>item.action);return{generation:owner.generation,binding:browser.binding,scope:{id:'backgrounds',label:'Stage backgrounds',ordinal:0,total:1},scopes:[{id:'backgrounds',label:'Stage backgrounds'}],browser,selection:{rowIds:owner.selectedIndices.map(index=>rowsByOrdinal.get(index)).filter(Boolean),anchorId:rowsByOrdinal.get(owner.selectionAnchor)||''},thumbnails:owner.payload.images||{},thumbnailAnimations:projectRowAnimations(browser.rows,actionNumbers,owner.payload.thumbnailAnimations),stageControls:owner.stageBrowserControlsComplete===false?[]:owner.stageBrowserControls||[],stageControlsComplete:owner.stageBrowserControlsComplete!==false,stageInfo:owner.stageBrowserInfo||{},stageSelected:owner.selected};}
function stageBrowserOwnerKey(filename){return path.resolve(filename);}
function forwardStageBrowserControl(owner,service,ownerKey,id,value,intent){
  const browser=service.tryCurrent?.()?.snapshot?.('stage',ownerKey),live=owner.backgroundBrowser?.snapshot?.(),control=owner.stageBrowserControls?.find?.(item=>item.id===id);
  if(owner.stageBrowserControlsComplete===false||owner.disposed||owner.visualBrowserOwnerKey!==ownerKey||!browser?.panel?.active||browser.panel.disposed||owner.generation!==intent.generation||live?.binding!==intent.binding||owner.selected!==intent.selected||!require('./stage_companion_controls').validIntent(control,value))return false;
  const requestId=++owner.stageControlSerial,nonce=require('node:crypto').randomBytes(16).toString('hex'),expiresAt=Date.now()+2500;return new Promise(resolve=>{const timer=setTimeout(()=>{owner.stageControlPending?.delete(requestId);resolve(false)},3000);owner.stageControlPending.set(requestId,{resolve:value=>{clearTimeout(timer);resolve(value)},generation:intent.generation,binding:intent.binding,selected:intent.selected,id,nonce});Promise.resolve(owner.panel.webview.postMessage({type:'stageBrowserControlIntent',id,value,requestId,nonce,expiresAt,...intent})).then(sent=>{if(sent===false){const pending=owner.stageControlPending.get(requestId);owner.stageControlPending.delete(requestId);pending?.resolve(false)}},()=>{const pending=owner.stageControlPending.get(requestId);owner.stageControlPending.delete(requestId);pending?.resolve(false)})});
}
function acceptStageControlAck(owner,panel,message){
  const pending=owner.stageControlPending?.get(message?.requestId),controls=require('./stage_companion_controls').cleanControls(message?.controls),binding=owner.backgroundBrowser?.snapshot?.().binding;
  if(!pending||!exactObject(message,['type','requestId','nonce','generation','binding','selected','id','applied','controls','complete'])||message.nonce!==pending.nonce||message.applied!==true||message.complete!==true||!controls||owner.disposed||owner.panel!==panel||message.generation!==owner.generation||message.generation!==pending.generation||message.binding!==binding||message.binding!==pending.binding||message.selected!==owner.selected||message.selected!==pending.selected||message.id!==pending.id){if(pending){owner.stageControlPending.delete(message.requestId);pending.resolve(false)}return false}
  owner.stageBrowserControls=controls;owner.stageBrowserControlsComplete=true;owner.stageControlPending.delete(message.requestId);pending.resolve(true);return true;
}
function detachStageBrowser(owner){
  // The registration's lease belongs to this panel. Another restored panel can
  // already hold a newer lease for the same stage.
  owner.visualBrowserRegistration?.dispose?.();
  owner.visualBrowserRegistration=null;
  owner.visualBrowserOwnerKey='';
}
async function publishStageBrowser(owner,service=visualBrowserService){if(!owner?.visualBrowserOwnerKey)return false;try{return await service.publish('stage',owner.visualBrowserOwnerKey);}catch(_){return false;}}
function openStageBrowserDefault(owner,service=visualBrowserService,currentOwner=panel=>panelOwners.get(panel)){const key=owner?.visualBrowserOwnerKey;if(!key||!owner.stageBrowserReady||owner.disposed||!owner.panel.active||currentOwner(owner.panel)!==owner||owner.stageBrowserDefaultKey===key)return false;owner.stageBrowserDefaultKey=key;return service.openDefault('stage',key).catch(()=>false);}
async function commitStageBrowserSelection(owner,index,mode='replace',publish=true){if(!applyStageBrowserSelection(owner,index,mode))return false;claimStage(owner);await owner.panel.webview.postMessage(stageBrowserCommit(owner));await owner.panel.webview.postMessage({type:'stageToolbarState',generation:owner.generation,model:stageToolbarModel(owner)});if(publish)await publishStageBrowser(owner);return true;}
async function routeStageBrowserAction(owner,rowId,actionId,binding=owner?.backgroundBrowser?.snapshot?.().binding){
  if(!owner||owner.disposed||panelOwners.get(owner.panel)!==owner)return false;
  const resolved=owner.backgroundBrowser?.resolve({type:'visualBrowserAction',binding,rowId,actionId}),item=resolved&&findBackground(owner.payload,resolved.source.reference);if(!resolved||!item)return false;
  const currentText=liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8');if(hash(currentText)!==owner.payload.sourceHash){await populate(owner.panel,owner.filename);await publishStageBrowser(owner);vscode.window.showWarningMessage('The stage changed. The background browser was refreshed; choose the contextual action again.');return false;}
  if(actionId==='open-source'){await openViewerSource(owner.filename,item.line,currentPoint(owner.filename,'stage',{navigationSelection:{backgroundName:item.name,backgroundType:item.type}},owner.panel));return true;}
  if(actionId==='open-action'&&item.actionLine!==null){await openViewerSource(owner.filename,item.actionLine,currentPoint(owner.filename,'stage',{navigationSelection:{backgroundName:item.name,backgroundType:item.type}},owner.panel));return true;}
  if(actionId==='open-sprite'&&item.assetSprite&&owner.payload.sffPath&&!owner.payload.sffError&&fs.existsSync(owner.payload.sffPath)){await vscode.commands.executeCommand('sff.openViewer',vscode.Uri.file(owner.payload.sffPath),undefined,{group:item.assetSprite[0],number:item.assetSprite[1]});return true;}
  if(['copy-background','cut-background','paste-before','paste-after','duplicate-background'].includes(actionId))return handleStageBrowserClipboardAction(owner,resolved.source.reference,actionId);
  return false;
}
function attachStageBrowser(owner,service=visualBrowserService){
  const ownerKey=stageBrowserOwnerKey(owner.filename);if(owner.visualBrowserRegistration&&owner.visualBrowserOwnerKey===ownerKey)return owner.visualBrowserRegistration;
  detachStageBrowser(owner);owner.visualBrowserOwnerKey=ownerKey;
  try{owner.visualBrowserRegistration=service.registerOwner({surface:'stage',ownerKey,panel:owner.panel,label:owner.payload.model.name||path.basename(owner.filename),dockBeside:true,getModel:()=>stageBrowserModel(owner),onScope:async()=>{},onSelect:async(rowId,mode)=>{const row=owner.backgroundBrowser.snapshot().rows.find(candidate=>candidate.id===rowId);if(!row)return false;return commitStageBrowserSelection(owner,row.ordinal,mode,false);},onAction:(rowId,actionId)=>routeStageBrowserAction(owner,rowId,actionId),onControl:(id,value,intent)=>forwardStageBrowserControl(owner,service,ownerKey,id,value,intent),onVisibility:open=>owner.panel.webview.postMessage({type:'stageCompanionVisibility',generation:owner.generation,binding:owner.backgroundBrowser.snapshot().binding,open:open===true})});}
  catch(_){owner.visualBrowserOwnerKey='';owner.visualBrowserRegistration=null;}
  return owner.visualBrowserRegistration;
}
function stageSourceSaveAvailability(owner){
 const document=liveDocument(owner.filename);
 if(owner.busy||owner.invalidated)return{enabled:false,reason:'Wait for the current Stage operation or source refresh.'};
 if(owner.candidateReview||stageBackgroundPreviewDirty(owner)||owner.depthPreviewDirty)return{enabled:false,reason:'Apply or discard the Stage preview before saving its source.'};
 if(!document||document.isClosed||!document.isDirty)return{enabled:false,reason:'No unsaved Stage DEF source changes. Canvas proposals require their own reviewed Apply.'};
 if(document.isReadonly===true||vscode.workspace.fs?.isWritableFileSystem?.(document.uri?.scheme||'file')===false)return{enabled:false,reason:'The exact Stage DEF source is read-only.'};
 if(owner.payload?.sourceHash&&hash(document.getText())!==owner.payload.sourceHash)return{enabled:false,reason:'Wait for the Stage preview to refresh from the changed source.'};
 return{enabled:true,dispatch:'internal:save'};
}
function stageToolbarModel(owner = {}) {
  const capabilities = Object.fromEntries(SLOTS.map(slot => [slot.id, { enabled: false, reason: `${slot.label} is unavailable for the current Stage Workspace context.` }]));
  const enable = (id, dispatch = `internal:${id}`) => { capabilities[id] = { enabled: true, dispatch }; };
  for (const id of ['new','open','backup','recovery','project','stage','viewer-browser','actions-search','suite-switch','help','settings']) enable(id);
  capabilities.close=owner.busy?{enabled:false,reason:'Wait for the current stage operation to finish.'}:{enabled:true,dispatch:'internal:close'};
  capabilities.save=stageSourceSaveAvailability(owner);
  capabilities['auto-save']={enabled:false,reason:'Canvas proposals use reviewed Apply. Native Stage DEF Auto Save belongs to the text editor.'};
  capabilities['save-as']={enabled:false,reason:'Open the exact Stage DEF in the text editor to use Save As and review its resource paths.'};
  capabilities.run=gameRoot(owner.filename)?{enabled:true,dispatch:'internal:run'}:{enabled:false,reason:'No containing IKEMEN game was proven for this stage.'};
  if (findBackground(owner.payload || {}, backgroundReference(owner.payload, owner.selected || 0))) capabilities['text-source'] = { enabled: true, dispatch: 'internal:text-source', capabilityId: 'implemented.stage-source', resolverId: 'stage.exact-background-source', routeKind: 'selected-block' };
  else capabilities['text-source'] = { enabled: false, reason: 'Choose one current stage background to open its exact source block.' };
  const connected = [owner.filename, owner.payload?.sffPath&&!owner.payload?.sffError?owner.payload.sffPath:''].filter(Boolean);
  if (connected.length > 1) capabilities['connected-resources'] = { enabled: true, dispatch: 'internal:connected-resources', routeKind: 'connected-resources' };
  else capabilities['connected-resources'] = { enabled: false, reason: 'This stage has no currently resolvable connected asset.' };
  for (const id of ['versus','training']) capabilities[id]={enabled:false,reason:'This Stage Workspace does not prove a current character-owned launch target.'};
  capabilities.sprites = owner.payload?.sffPath && !owner.payload?.sffError ? { enabled: true, dispatch: 'internal:sprites' } : { enabled: false, reason: 'The assigned stage SFF is unavailable.' };
  for(const id of ['animations','states','code-structure'])capabilities[id]=owner.busy||owner.invalidated?{enabled:false,reason:'Wait for the current Stage operation or source refresh.'}:{enabled:true,dispatch:'internal:'+id};
  capabilities.commands={enabled:false,reason:'Commands belong to a linked character CMD source. Create or link an attached entity, then open its assigned source through Stage Code.'};
  capabilities.palettes=owner.payload?.sffPath&&!owner.payload?.sffError&&!owner.busy&&!owner.invalidated?{enabled:true,dispatch:'internal:palettes'}:{enabled:false,reason:owner.busy||owner.invalidated?'Wait for the current Stage operation or source refresh.':'Assign a readable Stage SFF to open its palettes.'};
  capabilities.sounds={enabled:true,dispatch:'internal:sounds'};

  const toolbar=adapt('stage.workspace',capabilities,{resolverIds:['stage.exact-background-source'],autoSaveEnabled:false});
  return deepFreeze({...toolbar,slots:toolbar.slots.map(slot=>slot.id==='save'?{...slot,savePolicyOwned:true}:slot.id==='animations'?{...slot,contextLabel:'Stage embedded animation source (Stage Code)'}:slot)});
}

function stageQuickControlsClientScript() { return `
function installStageQuickControls(){
  const actions=document.getElementById('stageQuickActions'),specialty=document.getElementById('stageSpecialtyControls'),scroll=document.getElementById('stageBackgroundScroll'),readout=document.getElementById('stageSelectionReadout'),direct=document.getElementById('stageDirectSelect'),collection=document.getElementById('stageNavCollection');
  if(actions&&data.sffPath&&!data.sffError){const wrap=document.createElement('label'),writer=document.createElement('select');wrap.className='stage-sff-writer';wrap.title='Shared output writer for SFF-building actions. Stage browsing and preview are unaffected.';wrap.setAttribute('aria-label','SFF output writer');for(const option of [{value:'ikemaker',label:'IKEMaker'},{value:'sprmake2',label:'SprMake2'},{value:'both',label:'Both'}]){const node=document.createElement('option');node.value=option.value;node.textContent=option.label;writer.append(node)}writer.disabled=true;writer.title='Loading the saved SFF output-writer preference.';writer.setAttribute('aria-label','SFF output writer');wrap.append(writer);actions.append(wrap);writer.onchange=()=>{writer.disabled=true;writer.title='Saving the SFF output-writer preference.';vscode.postMessage({type:'sffWriterPreferenceChange',mode:writer.value})};addEventListener('message',event=>{const message=event.data||{};if(message.type!=='sffWriterPreferenceState')return;writer.value=['ikemaker','sprmake2','both'].includes(message.mode)?message.mode:'ikemaker';writer.disabled=false;writer.title='Choose the output writer used by SFF-building actions.'});vscode.postMessage({type:'sffWriterPreferenceReady'})}
  const compact=(id,symbol,label)=>{const button=document.getElementById(id);if(!button||!actions)return;button.dataset.fullLabel=button.textContent.trim();button.textContent=symbol;button.title=button.title||label;button.setAttribute('aria-label',label);actions.appendChild(button)};
  [['stageRig','▶','Launch Stage Rig'],['addBg','＋','Add background'],['layeredPsd','▤','Import layered PSD'],['pngLayers','▧','New Stage from ordered PNG layers…'],['duplicateBg','▣','Duplicate background'],['removeBg','×','Remove background'],['source','⌕','Open source line'],['assetSprite','▧','Open selected sprite'],['assetAction','A','Open embedded action'],['guides','#','Toggle guides'],['fit','□','Fit preview'],['reset','↶','Reset preview']].forEach(item=>compact(...item));
  (${require('./stage_audio_client').mountStageAudio.toString()})({document,window,container:actions.parentElement,send:message=>vscode.postMessage(message),generation:data.generation});
  (${require('./stage_attached_authoring_client').mountStageAttachedEntities.toString()})({document,container:actions.parentElement,send:message=>vscode.postMessage(message),generation:data.generation,count:model.attachedChars.length});
  (${require('./stage_areas_client').mountStageAreas.toString()})({document,container:actions.parentElement,send:message=>vscode.postMessage(message),generation:data.generation,rounds:model.roundDefs});
  const stageReaction=(${require('./stage_reaction_client').mountStageReaction.toString()})({document,window,anchor:document.getElementById('inspector'),toolbar:actions,filename:data.filename,sourceHash:data.sourceHash,generation:data.generation,getSelection:()=>({index:selected,item:model.backgrounds[selected]}),send:message=>vscode.postMessage(message),getState:()=>vscode.getState(),setState:state=>vscode.setState(state)});const stageArea=(${require('./stage_area_client').mountStageArea.toString()})({document,window,mountTransition:(${require('./stage_area_transition_client').mountStageTransition.toString()}),container:actions.parentElement,toolbar:actions,filename:data.filename,sourceHash:data.sourceHash,generation:data.generation,getSelection:()=>({index:selected}),send:message=>vscode.postMessage(message),getState:()=>vscode.getState(),setState:state=>vscode.setState(state)});const stageSurface=(${require('./stage_area_surface_client').mountStageSurface.toString()})({document,window,container:actions.parentElement,toolbar:actions,filename:data.filename,sourceHash:data.sourceHash,generation:data.generation,getSelection:()=>({index:selected}),send:message=>vscode.postMessage(message),getState:()=>vscode.getState(),setState:state=>vscode.setState(state),render:()=>render(),zoom:()=>Number(cameraZoom.value),project:p=>({x:model.localCoord[0]/2+p.x-Number(cameraX.value),y:groundY()+p.y-Number(cameraY.value)}),toWorld:p=>({x:p.x-model.localCoord[0]/2+Number(cameraX.value),y:p.y-groundY()+Number(cameraY.value)}),prepare:()=>{finishMove(true);cancelSeamAlignment();cancelFloorAlignment();}});globalThis.ikemenStageSurfaceDraw=ctx=>stageSurface.draw(ctx);globalThis.ikemenStageSurfacePick=point=>stageSurface.handlePoint(point);globalThis.ikemenStageReactionSelection=()=>{stageReaction.sync();stageArea.sync();stageSurface.sync();};
  const cameraTools=document.getElementById('stageCameraTools');
  cameraTools?.addEventListener('click',event=>{if(!event.isTrusted)requestAnimationFrame(()=>{cameraTools.scrollIntoView({block:'center'});cameraTools.focus({preventScroll:true})})});
  const move=node=>{if(node&&specialty)specialty.appendChild(node)};move(document.getElementById('cameraZoom')?.closest('label'));['cameraPreset','previewSweep','captureA','captureB','compare'].forEach(id=>move(document.getElementById(id)));
  model.backgrounds.forEach((item,index)=>{const option=document.createElement('option');option.value=String(index);option.textContent=(index+1)+' · '+(item.name||'Background');direct.appendChild(option);const button=document.createElement('button');button.textContent=option.textContent;button.dataset.stageIndex=String(index);button.setAttribute('role','option');button.setAttribute('aria-describedby','stageSelectionReadout');button.onclick=()=>requestSelection(index);collection.appendChild(button)});
  const navModes=[...document.querySelectorAll('[data-stage-nav-mode]')];let navMode='tabs';
  const setNavMode=mode=>{navMode=['tabs','list','cards'].includes(mode)?mode:'tabs';collection.className='stage-nav-'+navMode;for(const button of navModes){const active=button.dataset.stageNavMode===navMode;button.setAttribute('aria-pressed',String(active));button.tabIndex=active?0:-1;button.title=active?button.textContent+' layout is active':'Switch background navigation to '+button.textContent+' layout'}};
  const sync=()=>{const count=model.backgrounds.length,index=Math.max(0,Math.min(count-1,selected)),previous=document.getElementById('stagePrevious'),next=document.getElementById('stageNext');scroll.max=String(Math.max(0,count-1));scroll.value=String(index);direct.value=String(index);scroll.disabled=direct.disabled=!count;scroll.title=direct.title=count?'Choose the current stage background.':'Add a background to enable navigation.';previous.disabled=!count||index<=0;next.disabled=!count||index>=count-1;previous.title=!count?'Add a background to enable navigation.':index<=0?'Already at the first background.':'Previous background';next.title=!count?'Add a background to enable navigation.':index>=count-1?'Already at the last background.':'Next background';readout.textContent=count?(index+1)+' / '+count+' · '+(model.backgrounds[index].name||'Background'):'No backgrounds. Add a background to begin.';for(const button of collection.children){const active=Number(button.dataset.stageIndex)===index;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1}};
  const requestSelection=value=>{if(!model.backgrounds.length)return;post('selectionChanged',{selected:Math.max(0,Math.min(model.backgrounds.length-1,Number(value)||0))})};scroll.onchange=()=>requestSelection(scroll.value);direct.onchange=()=>requestSelection(direct.value);document.getElementById('stagePrevious').onclick=()=>requestSelection(selected-1);document.getElementById('stageNext').onclick=()=>requestSelection(selected+1);
  for(const button of navModes){button.onclick=()=>setNavMode(button.dataset.stageNavMode);button.onkeydown=event=>{const key=event.key;if(!['ArrowLeft','ArrowRight','Home','End'].includes(key))return;event.preventDefault();const current=Math.max(0,navModes.indexOf(button)),target=key==='Home'?0:key==='End'?navModes.length-1:(current+(key==='ArrowRight'?1:-1)+navModes.length)%navModes.length;navModes[target].focus();navModes[target].click()}}setNavMode(navMode);window.addEventListener('message',event=>{const message=event.data;if(message.type!=='stageSelectionCommit'||message.generation!==data.generation)return;selected=message.selected;selectedSet=new Set(Array.isArray(message.selectedIndices)&&message.selectedIndices.length?message.selectedIndices:[selected]);selectionAnchor=Number.isInteger(message.anchor)?message.anchor:selected;list();inspect();render();sync()});
  const originalList=list;list=(...args)=>{const result=originalList(...args);sync();return result};sync();
}installStageQuickControls();`;
}
function stageHistoryClientScript(){return `addEventListener('message',event=>{const message=event.data;if(message.type!=='viewerHistoryRestore')return;let ok=true;try{if(message.reference){ok=globalThis.ikemenCanRestoreNavigation?.(message.reference)===true;if(ok)globalThis.ikemenRestoreNavigation?.(message.reference)}}catch(_){ok=false}vscode.postMessage({type:'viewerHistoryRestored',requestId:message.requestId,ok})});`;}

function stageComparisonAvailability(captureA, captureB) {
  const hasA = Boolean(captureA), hasB = Boolean(captureB);
  if (hasA && hasB) return Object.freeze({ disabled: false, reason: 'Compare the two in-memory stage captures.' });
  return Object.freeze({ disabled: true, reason: !hasA && !hasB ? 'Capture both A and B before comparing them.' : hasA ? 'Capture B before comparing.' : 'Capture A before comparing.' });
}

function stageRigControlAvailability(values = {}) {
  const fields = [
    ['rigSpeed', 'normal speed', values.speed],
    ['rigFine', 'fine speed', values.fineSpeed],
    ['rigFast', 'fast speed', values.fastSpeed]
  ];
  const invalid = fields.find(([, , value]) => !Number.isFinite(Number(value)) || Number(value) <= 0 || Number(value) > 100);
  if (values.cycleLength !== undefined && (!Number.isInteger(values.cycleLength) || values.cycleLength < 1 || values.cycleLength > 2147483647)) return Object.freeze({ disabled: true, invalidId: 'stageTimeCycle', reason: 'Enter a whole cycle length from 1 to 2147483647.' });
  if (invalid) return Object.freeze({ disabled: true, invalidId: invalid[0], reason: `Enter a ${invalid[1]} greater than 0 and no more than 100.` });
  return Object.freeze({ disabled: false, invalidId: '', reason: 'Launch the Stage Rig with these reviewed movement speeds.' });
}

function stagePreviewSelectionAvailability(values = {}) {
  const hasSelection = values.hasSelection === true;
  const currentDirty = hasSelection && values.currentDirty === true;
  const selectionDirty = hasSelection && (currentDirty || values.selectionDirty === true);
  const selectionCount = Math.max(0, Number(values.selectionCount) || 0);
  return Object.freeze({
    positionDisabled: !hasSelection,
    copyDisabled: !hasSelection,
    applyDisabled: !currentDirty,
    discardDisabled: !selectionDirty,
    applySelectedDisabled: selectionCount < 2 || !selectionDirty,
    selectionReason: hasSelection ? 'Edit the selected background preview position.' : 'Add or select a stage background to edit its preview position.',
    currentDirtyReason: !hasSelection ? 'Add or select a stage background to enable this action.' : currentDirty ? 'The current preview position differs from the stage source.' : 'Move the current background before applying its preview position.',
    selectionDirtyReason: !hasSelection ? 'Add or select a stage background to enable this action.' : selectionDirty ? 'At least one selected preview position differs from the stage source.' : 'Move at least one selected background before discarding selected preview positions.',
    applySelectedReason: selectionCount < 2 ? 'Select at least two stage backgrounds to apply their reviewed positions together.' : selectionDirty ? 'Apply the selected preview positions as one undoable transaction.' : 'Move at least one selected background before applying selected positions.'
  });
}

function stagePreviewFitScale(viewportWidth, viewportHeight, canvasWidth, canvasHeight, padding = 30) {
  const width = Number(viewportWidth), height = Number(viewportHeight), canvasW = Number(canvasWidth), canvasH = Number(canvasHeight), pad = Math.max(0, Number(padding) || 0);
  if (![width, height, canvasW, canvasH].every(Number.isFinite) || canvasW <= 0 || canvasH <= 0) return 1;
  return Math.max(0.1, Math.min((width - pad) / canvasW, (height - pad) / canvasH));
}

function stageHtml(payload, toolbarModel = stageToolbarModel({ payload, filename: payload.filename, selected: 0 })) {
  const universalToolbar = require('./shared_workspace_header').html('stage',toolbarModel);
  const page = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <style>
  ${require('./fixed_dark_theme').follow(`:root{color-scheme:dark;--panel:#181b20;--line:#343b46;--muted:#9aa5b1;--accent:#38d5d5;--warn:#ffcc54;--danger:#ff6b6b}*{box-sizing:border-box}body{margin:0;background:#101217;color:#e8edf2;font:12px var(--vscode-font-family,Segoe UI);overflow:hidden}.app{height:100vh;display:grid;grid-template-columns:250px minmax(360px,1fr) 300px;grid-template-rows:auto minmax(0,1fr) auto}.toolbar{grid-column:1/4;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:6px 10px;background:var(--panel);border-bottom:1px solid var(--line);overflow-x:auto}button,select,input{font:inherit;color:inherit;background:#262b33;border:1px solid #46505d;border-radius:3px;padding:5px}button:hover{border-color:var(--accent)}button.active{background:#15525a;border-color:var(--accent)}.side{min-width:0;background:var(--panel);overflow:auto;padding:10px}.left{border-right:1px solid var(--line)}.right{border-left:1px solid var(--line)}h2,h3{margin:5px 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#b9c8d6}.canvas-wrap{position:relative;overflow:hidden;background:repeating-conic-gradient(#151a20 0 25%,#11161b 0 50%) 50%/24px 24px}.canvas-pan{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}canvas{display:block;background:#27112b;box-shadow:0 0 0 1px #566270}.bg{display:grid;grid-template-columns:24px 1fr auto auto;gap:5px;align-items:center;padding:5px;border-bottom:1px solid #272d35;cursor:pointer}.bg.selected{background:#16464d}.bg.drop-before{box-shadow:inset 0 3px var(--accent)}.bg.drop-after{box-shadow:inset 0 -3px var(--accent)}.bg .meta{color:var(--muted);font-size:10px}.bg-controls{display:flex;gap:3px;align-items:center}.bg-controls button{padding:2px 4px}.layers{display:flex;gap:5px}.status{grid-column:1/4;padding:5px 10px;background:var(--panel);border-top:1px solid var(--line);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.row{display:grid;grid-template-columns:90px 1fr;gap:7px;margin:5px 0;align-items:center}.value{font-family:var(--vscode-editor-font-family,monospace);color:#dce7ef}.issue{padding:6px;margin:5px 0;border-left:3px solid #5d6875;background:#22272e}.issue.warning{border-color:var(--warn)}.issue.error{border-color:var(--danger)}.issue.info{border-color:#62a9ff}.issue.active{border-color:var(--warn);background:#3c3420}.guide{display:flex;gap:4px;flex-wrap:wrap}.small{color:var(--muted);font-size:10px}.drag{color:var(--accent);font-weight:600}.patch{width:100%;min-height:54px;background:#11151a;color:#dce7ef;font-family:monospace;resize:vertical}.separator{border-top:1px solid var(--line);margin:10px 0}.badge{padding:2px 5px;border-radius:9px;background:#333b46}.camera{width:150px;padding:2px}.fit{margin-left:auto}.compare{position:absolute;inset:16px;z-index:5;background:#101217eF;border:1px solid var(--accent);padding:12px;display:none;overflow:auto}.compare.open{display:block}.compare-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.compare img{width:100%;image-rendering:pixelated;border:1px solid var(--line)}.compact{width:62px}.row input,.row select{min-width:0;width:100%}.toolbar button{white-space:nowrap}.bg>div{min-width:0;overflow-wrap:anywhere}.browser-tools{display:grid;grid-template-columns:1fr auto;gap:4px;margin:8px 0}.browser-tools input{grid-column:1/3;width:100%}#backgrounds.thumbnails{display:grid;grid-template-columns:repeat(auto-fill,minmax(105px,1fr));gap:5px}#backgrounds.thumbnails .bg{display:block;border:1px solid var(--line);padding:6px}#backgrounds.thumbnails .bg>input,#backgrounds.thumbnails .bg>span{display:none}.bg-thumb{width:100%;height:76px;object-fit:contain;image-rendering:pixelated;background:#11151a;margin-bottom:4px}.browser-context{position:fixed;z-index:50;min-width:170px;padding:5px;background:#20252d;border:1px solid var(--accent);box-shadow:0 5px 18px #000a}.browser-context button{display:block;width:100%;text-align:left;margin:2px 0}@media(max-width:1100px){body{overflow:auto}.app{height:auto;min-height:100vh;grid-template-columns:minmax(0,1fr);grid-template-rows:auto 380px auto auto auto}.toolbar,.status{grid-column:1}.toolbar{grid-row:1}.canvas-wrap{grid-row:2}.left{grid-row:3;max-height:360px}.right{grid-row:4;overflow:visible}.status{grid-row:5;white-space:normal;overflow-wrap:anywhere}.compare-grid{grid-template-columns:1fr}}
  #seamAlignmentPanel>label:has(input[type=checkbox]){display:flex;align-items:center;gap:4px;margin-block:3px}
  /* Keep Stage controls below the shared header and reachable at short sizes. */
  .shared-workspace-header[data-workspace-kind="stage"]{flex:0 0 auto;min-width:0;max-width:100%;overflow:visible}
  .shared-workspace-header~.app{min-height:0;overflow:hidden}
  .shared-workspace-header .viewer-icon-row{max-width:100%;flex-wrap:wrap}
  .app>.toolbar{flex-wrap:wrap;min-width:0;overflow:visible}
  .app>.toolbar>*{flex-shrink:0}
  @media(max-width:1100px){.shared-workspace-header~.app{min-height:0;overflow-y:auto;grid-template-rows:max-content 380px max-content max-content max-content;align-content:start}}
  body.stage-companion-open .app,body.stage-companion-open .shared-workspace-header~.app{grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr) auto;overflow:hidden;min-height:0}
  body.stage-companion-open .shared-workspace-header~.app{grid-template-rows:auto minmax(120px,1fr) auto;overflow-y:auto}
  body.stage-companion-open .app>.toolbar,body.stage-companion-open .app>.status{grid-column:1;min-width:0}
  body.stage-companion-open .app>.toolbar{grid-row:1;flex-wrap:wrap;align-content:start}
  body.stage-companion-open .app>.toolbar>b:first-child{order:-30}
  body.stage-companion-open #stageControlsOpen{order:-29}
  body.stage-companion-open #fit{order:-28}
  body.stage-companion-open #reset{order:-27}
  body.stage-companion-open .layers{order:-26}
  body.stage-companion-open #guides{order:-25}
  body.stage-companion-open #previewSweep{order:-24}
  body.stage-companion-open .toolbar>label:has(#cameraX){order:-23}
  body.stage-companion-open .toolbar>label:has(#cameraY){order:-22}
  body.stage-companion-open .toolbar>label:has(#cameraZoom){order:-21}
  body.stage-companion-open .toolbar>label:has(#timeline){order:-20}
  body.stage-companion-open .camera{width:90px}
  body.stage-companion-open .app>.canvas-wrap{grid-column:1;grid-row:2;min-height:0;min-width:0}
  body.stage-companion-open .app>.status{grid-row:3}
  body.stage-companion-open .app>.side{display:none}
  @media(max-width:1100px),(max-height:740px){
    body:has(>.shared-workspace-header[data-workspace-kind="stage"]){overflow-y:auto}
    body .shared-workspace-header[data-workspace-kind="stage"]~.app{flex:1 0 auto;min-height:min-content;overflow:visible}
    body.stage-companion-open .shared-workspace-header[data-workspace-kind="stage"]~.app{grid-template-rows:auto minmax(380px,1fr) auto}
  }`)}
  </style><style>${universalToolbarStyle()}</style></head><body>${universalToolbar}<div class="app">
  <div class="toolbar"><b>Stage Workspace</b><button id="stageControlsOpen" title="Open the single Stage controls browser beside this preview">Stage controls ▤</button><button id="stageEngineFrames" hidden aria-controls="stageCaptureView">Engine frames</button>${visualHistory.controlsHtml(payload.visualHistory)}<span id="title"></span><span class="badge" id="coord" aria-label="Stage local coordinate size"></span><span class="badge" title="Change this with IKEMEN: Configure Expanded / Compact Explanations">${payload.experience.label}</span><button id="stageRig" aria-describedby="stageRigReason" title="Launch the configurable two-player camera diagnostic rig.">▶ Stage Rig</button><div class="layers" role="group" aria-label="Visible stage layers"><button data-layer="-1" class="active" aria-pressed="true">Layer -1</button><button data-layer="0" class="active" aria-pressed="true">Layer 0</button><button data-layer="1" class="active" aria-pressed="true">Layer 1</button></div><button id="guides" class="active" aria-pressed="true">Guides</button><label>Camera X <input class="camera" id="cameraX" type="range"></label><label>Camera Y <input class="camera" id="cameraY" type="range"></label><label>Camera zoom <input class="camera" id="cameraZoom" type="range" min="0.1" max="4" step="0.01"></label><select id="cameraPreset" aria-label="Camera preview preset" title="Preview authored camera stress positions"><option value="">Camera preset…</option><option value="start">Authored start</option><option value="left">Left bound</option><option value="right">Right bound</option><option value="high">High bound</option><option value="low">Low bound</option><option value="wide">Zoom out</option><option value="tight">Zoom in</option><optgroup label="Saved camera shots"><option value="shot-save">Save camera shot...</option><option value="shot-recall">Recall camera shot...</option><option value="shot-compare">Compare saved shots...</option><option value="shot-remove">Remove saved shot...</option><option value="shot-reference">Use saved shot as accepted reference...</option></optgroup><optgroup label="Project camera shots"><option value="shot-save-project">Save project camera shot...</option><option value="shot-recall-project">Recall project camera shot...</option><option value="shot-compare-project">Compare project camera shots...</option><option value="shot-reference-project">Use project shot as accepted reference...</option><option value="shot-remove-project">Remove project camera shot...</option></optgroup></select><button id="previewSweep" aria-pressed="false" title="Animate the editor camera through its bounds; this does not alter the stage.">Sweep</button><label>Offline tick <input class="camera" id="timeline" type="range" min="0" max="600" step="1" value="0"></label><output id="timelineValue" for="timeline">0</output>${require('./stage_time_client').markup()}<small id="motionStatus" role="status"></small><small id="animationStatus" role="status"></small><small id="projectionStatus" role="status"></small><button id="inspectSchedule" title="Inspect authored controller timing and affected layers">BGCtrl schedule</button><span id="scheduleNavigation" hidden><button id="previousChange" aria-label="Previous BGCtrl schedule change" title="Previous schedule change" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous schedule change</span></button><button id="nextChange" aria-label="Next BGCtrl schedule change" title="Next schedule change" data-ikm-action-icon="▶"><span data-ikm-action-label>Next schedule change</span></button></span><details id="scheduleLoopControls" hidden><summary id="scheduleLoopSummary">Loop BGCtrl ticks</summary><label>First tick <input type="number" min="0" max="2147483647" step="1" id="loopFirst" value="0"></label><button id="loopSetFirst" title="Use the current timeline tick as the first tick">Set first here</button><label>Last tick <input type="number" min="0" max="2147483647" step="1" id="loopLast" value="60"></label><button id="loopSetLast" title="Use the current timeline tick as the last tick">Set last here</button><button id="loopPlay" aria-pressed="false">Play interval</button><small id="loopHelp">Shows scheduled controllers at 12 ticks per second. Both endpoints are included.</small></details><button id="captureA" title="Capture the current preview as comparison A in memory">Capture A</button><button id="captureB" title="Capture the current preview as comparison B in memory">Capture B</button><button id="compare" disabled title="Capture both A and B before comparing them.">Compare</button><button class="fit" id="fit" title="Fit the stage canvas in the current preview area" aria-label="Fit preview" data-ikm-action-icon="⊡"><span data-ikm-action-label>Fit preview</span></button><button id="reset" title="Reset the camera to the authored start, then fit the preview" aria-label="Reset camera" data-ikm-action-icon="↻"><span data-ikm-action-label>Reset camera</span></button></div>
  <aside class="side left"><h2>Background stack</h2><div id="stageLayerTools"></div><div class="guide"><button id="addBg" title="Create a new normal, animated, or parallax stage background">+ Background</button><button id="gifVideo" title="Convert an animated GIF and review a Stage video background">GIF to Video</button><button id="layeredPsd" title="Import a Photoshop document as an ordered, previewable stage background stack">Layered PSD…</button><button id="pngLayers" title="Create a separate Stage from an ordered PNG layer stack">New Stage from PNG layers…</button><button id="duplicateBg" title="Duplicate the selected background">Duplicate</button><button id="removeBg" title="Remove the selected background section">Remove</button></div><div class="guide"><button id="inheritStageProperties" title="Copy selected properties from this background to several reviewed targets">Inherit properties…</button><button id="copyStageLayerProperties" title="Choose source layers, exact target mappings and protected rendering/motion properties">Copy layer properties…</button><button id="saveStageAssembly" title="Save selected layers, closed BGCtrl references and embedded AIR as one reusable recipe">Save selected assembly…</button><button id="insertStageAssembly" title="Map saved assembly sprite requirements to destination SFF art, then review internal IDs">Insert assembly…</button><button id="createStageVariant" title="Copy this calibrated layout into a reviewed new round variant with replacement art">New round variant…</button><button id="saveStageComponent" title="Save this complete BG as a reusable favorite-like recipe in the shared visual component library">Save reusable BG…</button><button id="insertStageComponent" title="Insert a saved reusable BG with a collision-safe section name">Insert saved BG…</button><button id="manageStageComponents" title="Review or delete saved reusable Stage BGs">Manage saved BGs…</button></div><p class="small" data-ikm-help="Reusable stage layers">Save layers to reuse their layout, animation and controllers. Choose destination art when inserting an assembly.</p><div class="browser-tools"><input id="backgroundFilter" type="search" placeholder="Filter backgrounds" aria-label="Filter stage backgrounds"><select id="backgroundKind" aria-label="Background kind"><option value="">All kinds</option>${(payload.backgroundBrowser?.kinds||[]).map(kind=>`<option value="${kind}">${kind}</option>`).join('')}</select><select id="backgroundView" aria-label="Background browser view"><option value="list">List</option><option value="thumbnails">Thumbnails</option></select></div><div id="backgrounds" role="list" aria-label="Stage background stack"></div><div id="backgroundContext" class="browser-context" hidden></div><div class="separator"></div><h3>Stage services</h3><div id="services"></div><div class="separator"></div><h3>Validation</h3><div id="issues"></div></aside>
  <main class="canvas-wrap" id="viewport"><div class="canvas-pan" id="pan"><canvas id="canvas"></canvas></div>${require('./stage_capture_view').html()}<div class="compare" id="comparePanel" role="dialog" aria-modal="true" aria-labelledby="compareTitle" aria-hidden="true"><div class="guide"><b id="compareTitle">Stage comparison</b><button id="closeCompare">Close</button></div><p class="small">Captures stay in this editor session and are never written to disk.</p><style>#savedShotGrid:not([hidden]){display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:8px}#savedShotGrid figure{min-width:0;margin:0}#savedShotGrid canvas{width:100%;height:auto}</style><div id="savedShotGrid" hidden></div><div class="compare-grid" id="manualShotGrid"><div><h3>Capture A</h3><img id="imageA" alt="Stage comparison capture A"></div><div><h3>Capture B</h3><img id="imageB" alt="Stage comparison capture B"></div></div></div></main>
  <aside class="side right"><h2>Selected element</h2><div id="inspector"></div><button id="stageLive" title="Open the limited static-background start X / delta X live-edit pilot">Live X / delta pilot…</button><h3>Full stage in engine</h3><p id="stageEngineContent" class="small">${payload.model.backgrounds.length} backgrounds · ${payload.model.controllers.length} BGCtrl controllers · ${payload.model.attachedChars.length} attached-character declarations. Preview the complete authored stage, including native motion and actor effects, from reviewed source and open editor changes.</p><button id="stageRebuild" aria-label="Preview full stage in engine…" aria-describedby="stageEngineContent" title="Review and launch this complete Stage, its BGCtrl and declared attached characters in an owned disposable engine at the current camera">Preview full stage in engine…</button><div id="stageRebuildPanel" hidden><p id="stageRebuildStatus" role="status" tabindex="-1">No full-stage game running. Review opens a separate engine; native animation and controller state restart from zero. Canvas scrub is a reference, not restored runtime time.</p><button id="stageRebuildStop" disabled>Stop full-stage engine preview</button></div><div id="stageLivePanel" hidden><h3>Live start X / delta X pilot</h3><p class="small">Canvas previews are local. Live opens a separate disposable game from this source snapshot. Live edits never save your DEF. For BGCtrl, attached characters, moving or animated backgrounds, use Preview full stage in engine. Runtime tick and controller state restart.</p><p id="stageLiveStatus" role="status" tabindex="-1">Canvas only — no Live game.</p><div class="row"><label for="stageLiveX">Live start X</label><input id="stageLiveX" type="number" step="0.1"></div><div class="row"><label for="stageLiveDelta">Live delta X</label><input id="stageLiveDelta" type="number" step="0.01"></div><button id="stageLiveLaunch">Launch Live snapshot…</button><button id="stageLiveApply" disabled>Send to Live</button><button id="stageLiveRestore" disabled>Restore Live baseline</button><button id="stageLiveStop" disabled>Stop Live preview game</button><p class="small">Only the exact pinned runtime is supported. BG identity and engine readback must agree before controls enable. Source/selection/round changes require a fresh launch. Project edits remain separate: use the reviewed source Apply workflow.</p></div><button id="alignSeam" title="Match two artwork anchors and their camera motion without changing the reference layer">Align layer seam…</button><div id="seamAlignmentPanel" hidden><p class="small">Target is the selected background. Reference is temporarily locked; only the target can be patched.</p><label>Locked reference <select id="seamReference"></select></label><div class="row"><label for="seamTargetRow">Target row (px)</label><input id="seamTargetRow" type="number" step="0.001"></div><div class="row"><label for="seamTargetX">Target X (px)</label><input id="seamTargetX" type="number" step="0.001"></div><div class="row"><label for="seamTargetTile">Target tile</label><input id="seamTargetTile" type="number" step="1" value="0"></div><button id="seamPickTarget">Pick target artwork</button><div class="row"><label for="seamReferenceRow">Reference row (px)</label><input id="seamReferenceRow" type="number" step="0.001"></div><div class="row"><label for="seamReferenceX">Reference X (px)</label><input id="seamReferenceX" type="number" step="0.001"></div><div class="row"><label for="seamReferenceTile">Reference tile</label><input id="seamReferenceTile" type="number" step="1" value="0"></div><button id="seamPickReference">Pick reference artwork</button><label><input id="seamFitWidth" type="checkbox"> Constrain target width with pair B</label><div id="seamSecondPair" hidden><p class="small">Pair B is a second separated correspondence. Only target width/horizontal scale may change; locked reference and vertical scale stay fixed.</p><div class="row"><label for="seamTargetSecondRow">Target B row (px)</label><input id="seamTargetSecondRow" type="number" step="0.001" value="0"></div><div class="row"><label for="seamTargetSecondX">Target B X (px)</label><input id="seamTargetSecondX" type="number" step="0.001" value="0"></div><div class="row"><label for="seamTargetSecondTile">Target B tile</label><input id="seamTargetSecondTile" type="number" step="1" value="0"></div><div class="row"><label for="seamReferenceSecondRow">Reference B row (px)</label><input id="seamReferenceSecondRow" type="number" step="0.001" value="0"></div><div class="row"><label for="seamReferenceSecondX">Reference B X (px)</label><input id="seamReferenceSecondX" type="number" step="0.001" value="0"></div><div class="row"><label for="seamReferenceSecondTile">Reference B tile</label><input id="seamReferenceSecondTile" type="number" step="1" value="0"></div></div><label><input id="seamMatchPosition" type="checkbox" checked> Match anchor position at reference camera</label><label><input id="seamMatchHorizontal" type="checkbox" checked> Match horizontal motion</label><label><input id="seamMatchVertical" type="checkbox"> Match vertical motion (changes delta Y)</label><p id="seamAlignmentSummary" tabindex="-1" role="status"></p><button id="seamMeasure">Measure entered anchors</button><button id="seamPreview" disabled>Preview seam alignment</button><button id="seamCancel">Cancel seam preview</button><button id="seamApply" disabled>Review &amp; apply target only…</button></div><button id="alignFloor" title="Pick a row of the selected floor artwork and review horizontal foot-slip correction">Align floor to fighters…</button><div id="floorAlignmentPanel" hidden><p class="small" data-ikm-help="Floor alignment">Select the floor background, then click a point on its artwork to identify the contact row.</p><label>Ground row <input id="floorGroundRow" type="number" step="0.001" value="${payload.model.stageInfo.zOffset}"></label><label><input id="floorMoveY" type="checkbox"> Also move this row to the ground (start Y only)</label><div class="row"><label for="floorArtworkRow">Artwork row (pixels)</label><input id="floorArtworkRow" type="number" step="0.001"></div><div class="row"><label for="floorArtworkX">Artwork X (pixels)</label><input id="floorArtworkX" type="number" step="0.001"></div><div class="row"><label for="floorArtworkTile">Tile copy</label><input id="floorArtworkTile" type="number" step="1" value="0"></div><button id="floorUseRow">Use entered artwork anchor</button><p id="floorAlignmentSummary" tabindex="-1" role="status">Click the selected artwork to choose its row and anchor.</p><button id="floorPick">Pick artwork anchor</button><button id="floorPreview" disabled>Preview alignment</button><button id="floorCancel">Cancel preview</button><button id="floorApply" disabled>Review &amp; apply alignment…</button></div><button id="stageCode" title="Choose this stage’s DEF, BGCtrl, embedded AIR or declared attached-character code">Stage Code…</button><button id="source">Open source line</button><div class="separator"></div><h3>Preview position</h3><div class="row"><label for="startX">Start X</label><input id="startX" type="number" step="1"></div><div class="row"><label for="startY">Start Y</label><input id="startY" type="number" step="1"></div><textarea id="patch" class="patch" aria-label="Generated stage position patch" readonly></textarea><div class="guide"><button id="copy">Copy patch</button><button id="apply">Apply reviewed position</button><button id="applySelected">Apply selected positions</button><button id="discard">Discard preview</button><button id="undoPreview" disabled>Undo preview edit</button><button id="redoPreview" disabled>Redo preview edit</button></div><p class="small" data-ikm-help="Moving backgrounds">Drag a background or nudge it with the arrow keys. Shift nudges farther. Escape cancels the movement. Ctrl/Command/Shift-select rows to move them together. Apply selected positions commits one reviewed, undoable transaction.</p><div class="separator"></div><details ${payload.experience.guidanceOpen ? 'open' : ''}><summary><b>What am I editing?</b></summary><p class="small"><b>${payload.experience.title}.</b> ${payload.experience.guidance}</p></details><details><summary><b>Stage Rig controls</b></summary><div class="row"><label for="rigSpeed">Normal speed</label><input class="compact" id="rigSpeed" type="number" min="0.1" max="100" step="0.1" value="${payload.rig.speed}"></div><div class="row"><label for="rigFine">Fine speed</label><input class="compact" id="rigFine" type="number" min="0.05" max="100" step="0.05" value="${payload.rig.fineSpeed}"></div><div class="row"><label for="rigFast">Fast speed</label><input class="compact" id="rigFast" type="number" min="0.1" max="100" step="0.5" value="${payload.rig.fastSpeed}"></div><p id="stageRigReason" class="small" role="status" aria-live="polite"></p><p class="small">Directions: P1 · D+directions: P2 · W+directions: both/reversed<br>X/Y: fine/fast · A/B/C: reset P1/P2/both<br>A+B: stress presets · X+Y: auto sweep · Z: lock X/Y/both · A+C: markers<br>B+C: measurements/info · Y+Z: bottom button guide<br>Pause key: pause/resume · Scroll Lock: single frame. Set either visibility toggle before native Pause; the paused inspection remains unobstructed.</p><button id="stageRigPanel" aria-describedby="stageRigReason">Launch with these speeds</button></details></aside>
  <div class="status" id="status" role="status" aria-live="polite"></div></div>
  <script>
  var stageState=null;const vscode=acquireVsCodeApi(),data=${safeJson(payload)},model=data.model,post=(type,fields={})=>{if(type==='selectionChanged'||type==='browserSelectionIntent')stageState?.selectionIntent();return vscode.postMessage({type,generation:data.generation,...fields})},canvas=document.getElementById('canvas'),viewport=document.getElementById('viewport'),pan=document.getElementById('pan'),stageComparisonState=(${stageComparisonAvailability.toString()}),stageRigState=(${stageRigControlAvailability.toString()}),stagePreviewSelectionState=(${stagePreviewSelectionAvailability.toString()}),stageFitScale=(${stagePreviewFitScale.toString()});let ctx=canvas.getContext('2d');
  document.getElementById('source').textContent='Open exact block native';document.getElementById('source').insertAdjacentHTML('afterend','<div class="guide" style="margin-top:5px"><button id="editPreferred" title="Uses the saved Native / Integrated / Ask coding preference">Edit selected source</button><button id="assetSprite" data-ikemen-destination="sff" disabled>Open sprite in SFF</button><button id="assetAction" data-ikemen-destination="stage" disabled>Open embedded action</button></div><p class="small">Source editing follows the optional Native / Integrated / Ask preference. Asset buttons navigate to the exact authored destination.</p>');document.getElementById('source').dataset.ikemenDestination='stage';
  document.getElementById('applySelected').insertAdjacentHTML('afterend','<details id="stageArrange"><summary>Arrange selected backgrounds</summary><div class="row"><span>Snap grid</span><input id="stageSnap" type="number" min="0" step="1" value="1" aria-label="Stage background snap grid; zero disables snapping"></div><div class="guide"><button data-stage-align="left">Left</button><button data-stage-align="center-x">Center X</button><button data-stage-align="right">Right</button><button data-stage-align="top">Top</button><button data-stage-align="center-y">Center Y</button><button data-stage-align="bottom">Bottom</button><button data-stage-distribute="x">Distribute X</button><button data-stage-distribute="y">Distribute Y</button></div><p class="small" data-ikm-help="Aligning backgrounds">Alignment uses the focused background as the anchor. Distribution needs three visible selections. Arrow keys nudge authored Start units; pointer drag follows the clicked artwork anchor when supported.</p></details>');
  const images={},opaqueImages={},visible={[-1]:true,0:true,1:true},locked=new Set(),savedView=vscode.getState();let selected=Number.isInteger(data.selected)?data.selected:0,selectedSet=new Set(Array.isArray(data.selectedIndices)&&data.selectedIndices.length?data.selectedIndices:[selected]),selectionAnchor=Number.isInteger(data.selectionAnchor)?data.selectionAnchor:selected,viewScale=1,panX=0,panY=0,guides=true,drag=null,previewStarts=Array.isArray(data.previewStarts)&&data.previewStarts.length===model.backgrounds.length?data.previewStarts.map(x=>[Number(x[0])||0,Number(x[1])||0]):model.backgrounds.map(x=>[...x.start]),draftStoreOk=true,bounds=[],captureA='',captureB='',sweepTimer=null,sweepDirection=1;
  const stageTimeUi=(${require('./stage_time_client').createStageTimeClient.toString()})({document,window,filename:data.filename,scope:globalThis,selection:()=>selected,tick:()=>Number(document.getElementById('timeline').value),getState:()=>vscode.getState(),setState:state=>vscode.setState(state),defaultCycle:${require('./stage_cycle').DEFAULT_CYCLE_LENGTH},isCycleLength:(${require('./stage_cycle').isCycleLength.toString()})});
  let floorState=null,floorPicking=false,seamState=null,seamPicking='';const floorCameraRounding=(${floorCameraRounding.toString()}),solveFloor=(${floorAlignment.toString()}),parallaxRow=(${parallaxRowGeometry.toString()}),solveSeam=(${seamAlignment.toString()}),solveSeamWidth=(...args)=>(${require('./stage_seam_width_fit').fitSeamWidth.toString()})(...args,bgProjection,solveFloor);
  if(savedView&&savedView.filename===data.filename&&savedView.sourceHash===data.sourceHash){for(const index of Array.isArray(savedView.previewHidden)?savedView.previewHidden:[])if(Number.isInteger(index)&&index>=0&&index<model.backgrounds.length)model.backgrounds[index].hidden=true;for(const index of Array.isArray(savedView.editorLocks)?savedView.editorLocks:[])if(Number.isInteger(index)&&index>=0&&index<model.backgrounds.length)locked.add(index)}
  function saveView(){vscode.setState({...vscode.getState(),filename:data.filename,sourceHash:data.sourceHash,previewHidden:model.backgrounds.map((item,index)=>item.hidden?index:-1).filter(index=>index>=0),editorLocks:[...locked]})}
  window.addEventListener('message',event=>(${require('./stage_clean_decode_client').applyStageCleanDecodeBaseline.toString()})(data,event.data,saveView));
  const previewDirty=()=>previewStarts.some((start,index)=>start[0]!==model.backgrounds[index].start[0]||start[1]!==model.backgrounds[index].start[1]);globalThis.ikemenHasUnappliedForms=()=>previewDirty()||depthEditor.dirty();globalThis.ikemenCanKeepDraft=()=>globalThis.ikemenHasUnappliedForms()&&draftStoreOk;globalThis.ikemenIsBusy=()=>Boolean(drag||nudge||depthEditor.isBusy());window.addEventListener('message',event=>{if(event.data.type==='stageDraftStoreStatus')draftStoreOk=event.data.ok===true});
  canvas.width=model.localCoord[0];canvas.height=model.localCoord[1];canvas.tabIndex=0;canvas.setAttribute('aria-label','Stage background canvas. Click to select, Ctrl or Command-click to toggle, Shift-click for a range, and use arrow keys to nudge selected backgrounds.');document.getElementById('title').textContent=model.name;document.getElementById('coord').textContent=model.localCoord.join(' × ');
  for(const [key,src] of Object.entries(data.images)){const image=new Image();image.onload=render;image.src=src;images[key]=image}
  for(const [key,src] of Object.entries(data.opaqueImages||{})){const image=new Image();image.onload=render;image.onerror=render;image.src=src;opaqueImages[key]=image}
  const cameraX=document.getElementById('cameraX'),cameraY=document.getElementById('cameraY'),cameraZoom=document.getElementById('cameraZoom');cameraX.min=model.camera.bounds[0];cameraX.max=model.camera.bounds[1];cameraX.step=1;cameraX.value=model.camera.start[0];cameraY.min=model.camera.bounds[2];cameraY.max=model.camera.bounds[3];cameraY.step=1;cameraY.value=model.camera.start[1];cameraZoom.min=Math.min(.1,model.camera.zoom[1]);cameraZoom.max=Math.max(2,model.camera.zoom[2]);cameraZoom.value=model.camera.zoom[0];
  function fit(){viewScale=stageFitScale(viewport.clientWidth,viewport.clientHeight,canvas.width,canvas.height,30);panX=panY=0;transform()}
  function transform(){pan.style.transform='translate(calc(-50% + '+panX+'px),calc(-50% + '+panY+'px)) scale('+viewScale+')';document.getElementById('status').textContent='View '+Math.round(viewScale*100)+'% | camera '+cameraX.value+', '+cameraY.value+' | zoom '+Number(cameraZoom.value).toFixed(2)+' | Direct save · backups '+(data.mutation.backups?'on':'off')+' · history '+(data.mutation.history?'on':'off')+' | '+pathLabel();render()}
  function pathLabel(){return data.fileLabel+(data.sffError?' | SFF unavailable; see validation details':'')}
  const sampleAnimation=(${stageAnimationSample.toString()}),animationGeometry=(${stageAnimationGeometry.toString()});
  let animationCacheTick=-1,animationCache=new Map();
  function art(item){
    const animated=item.action!==null&&!(item.type==='normal'&&item.sprite);let sample=null,frame=null,reason='';
    if(animated){const tick=Number(document.getElementById('timeline').value);if(tick!==animationCacheTick){animationCacheTick=tick;animationCache.clear()}if(!animationCache.has(item.action))animationCache.set(item.action,sampleAnimation(data.canvasAnimations?.[item.action],tick));sample=animationCache.get(item.action);frame=sample.frame;reason=sample.reason||'';if(item.type==='parallax'){reason='Animated parallax transforms require runtime verification.';frame=null;}if(sample.blank)frame=null;}
    const ref=animated?frame?.sprite:item.sprite,key=ref&&ref.join(','),unmasked=!animated&&item.mask===0&&['none','default'].includes(item.trans||'none'),opaque=unmasked&&typeof opaqueImages!=='undefined'&&opaqueImages[key],image=opaque||key&&images[key],info=key&&data.spriteInfo[key],maskReason=unmasked&&key&&!opaque?(data.opaqueImageIssues?.[key]||'Opaque-mask artwork variant is unavailable; PNG alpha remains an estimate.'):'';if(frame&&!image)reason='AIR sprite '+key+' is missing or outside the loaded sprite limit.';
    return{frame,ref,key,image,info,sample,reason,animated,maskReason};
  }
  const bgProjection=(${stageProjectionRuntime.toString()})();
  const motionPreview=(${require('./stage_motion_preview').stageMotionPreview.toString()});
  let motionCacheKey='',motionCache=null;
  function motionFrame(){const tick=Number(document.getElementById('timeline').value)||0,starts=previewStarts.map((start,index)=>floorState?.preview&&floorState.index===index?floorState.plan.start:start),key=JSON.stringify([tick,starts,floorState?.preview?floorState.plan.delta:null]);if(key!==motionCacheKey){const motionModel=floorState?.preview?{...model,backgrounds:model.backgrounds.map((item,index)=>index===floorState.index?{...item,delta:floorState.plan.delta}:item)}:model;motionCache=motionPreview(motionModel,tick,starts);motionCacheKey=key}return motionCache}
  function effectiveBackground(index){const item=model.backgrounds[index];return floorState?.preview&&floorState.index===index?{...item,delta:floorState.plan.delta,...(floorState.plan.width?{width:floorState.plan.width}:{}),...(floorState.plan.scaleStart?{scaleStart:floorState.plan.scaleStart}:{})}:item;}
  function bgScreen(item,index){const motion=motionFrame(),row=motion.supported?motion.rows[index]:null,start=row?row.position:floorState?.preview&&floorState.index===index?floorState.plan.start:previewStarts[index],delta=row?row.delta:item.delta,asset=art(item),info=asset.info,hidden=item.hidden?10000000:0;if((item.type==='normal'&&!asset.animated||asset.frame)&&info){const projected=projectionFor(item,index,asset);if(projected.supported){const anchor=cameraAnchor(),zoom=Number(cameraZoom.value),x=anchor[0]+(projected.top.left-anchor[0])/zoom,y=anchor[1]+(projected.top.y-anchor[1])/zoom;return{x:hidden+x,y:hidden+y,info,air:projected.frameGeometry,projected:{w:(projected.top.right-projected.top.left)/zoom,h:(projected.bottom.y-projected.top.y)/zoom,scaleX:projected.native.xt/projected.native.local/zoom,scaleY:projected.native.hy/projected.native.local/zoom}};}}if(asset.frame&&info){const air=animationGeometry(asset.frame,info,start,delta,[Number(cameraX.value),Number(cameraY.value)],item.scaleStart,model.localCoord[0]/2);return{x:hidden+air.x,y:hidden+air.y,info,air};}const x=hidden+model.localCoord[0]/2+start[0]-Number(cameraX.value)*delta[0]-(info?info.axisX*item.scaleStart[0]:0),y=hidden+start[1]-Number(cameraY.value)*delta[1]-(info?info.axisY*item.scaleStart[1]:0);return{x,y,info}}


  function projectionCamera(){return{x:Number(cameraX.value),y:Number(cameraY.value),zoom:Number(cameraZoom.value)}}
  function cameraAnchor(){const motion=motionFrame(),bottom=bgProjection.effectiveSettings(model,{type:'normal',raw:{}}).bottomAnchor;return[model.localCoord[0]/2,bottom?model.localCoord[1]:bgProjection.groundBase(model,motion.supported?motion.rows:undefined)]}
  function projectionFor(item,index,asset=art(item)){const motion=motionFrame(),runtime={allowRaster:true,start:previewStarts[index],motionRow:motion.supported?motion.rows[index]:undefined,motionRows:motion.supported?motion.rows:undefined},result=asset.frame?(${require('./stage_animation_projection').stageAnimationProjection.toString()})(bgProjection,model,item,asset.info,asset.frame,projectionCamera(),runtime):bgProjection.project(model,item,asset.info,projectionCamera(),runtime);if(result.supported&&item.type==='normal'&&(Math.abs((result.top.right-result.top.left)-(result.bottom.right-result.bottom.left))>.001||Math.abs(result.native.shear)>.001))return{supported:false,reason:'Normal BG parallax-like autoresize needs runtime verification.'};return result}
  function stageTransform(){const z=Number(cameraZoom.value),anchor=cameraAnchor();ctx.translate(anchor[0],anchor[1]);ctx.scale(z,z);ctx.translate(-anchor[0],-anchor[1])}
  const windowClip=(item,scene,camera)=>{const motion=motionFrame(),row=motion.supported?motion.rows[item.order]:null;return bgProjection.clip(row?{...item,delta:row.delta}:item,scene,camera,{motionRows:motion.supported?motion.rows:undefined})};
  function pointInsideWindow(item,point){const z=Number(cameraZoom.value),clip=windowClip(item,model,{x:Number(cameraX.value),y:Number(cameraY.value),zoom:z});if(!clip)return true;const anchor=cameraAnchor(),x=anchor[0]+(point.x-anchor[0])*z,y=anchor[1]+(point.y-anchor[1])*z;return x>=clip.x&&x<clip.x+clip.w&&y>=clip.y&&y<clip.y+clip.h}
  function drawParallax(image,x,y,item,shape,scaleX,scaleY){const evaluated=projectionFor(item,item.order),anchor=cameraAnchor(),zoom=Number(cameraZoom.value);let h=image.height*scaleY,top=shape.top*scaleX,bottom=shape.bottom*scaleX,slices=Math.min(image.height,180),motion=motionFrame(),motionRow=motion.supported?motion.rows[item.order]:null,start=motionRow?motionRow.position:floorState?.preview&&floorState.index===item.order?floorState.plan.start:previewStarts[item.order],delta=motionRow?motionRow.delta:item.delta;let edge=row=>shape.mode==='width'?parallaxRow(model.localCoord[0],start[0],Number(cameraX.value),delta[0],shape.top,shape.bottom,scaleX,row,image.height):{left:x+(top-(top+(bottom-top)*row/image.height))/2,width:top+(bottom-top)*row/image.height};if(evaluated.supported){y=anchor[1]+(evaluated.top.y-anchor[1])/zoom;h=(evaluated.bottom.y-evaluated.top.y)/zoom;slices=Number.isInteger(coverageRow)?1:Math.max(1,Math.ceil(Math.min(model.localCoord[1],evaluated.bottom.y)-Math.max(0,evaluated.top.y)));edge=row=>{const value=bgProjection.row(evaluated,row/image.height);return{left:anchor[0]+(value.left-anchor[0])/zoom,width:value.width/zoom}}}const topEdge=edge(0),bottomEdge=edge(image.height),view=normalViewport(),tiles=(${require('./stage_parallax_tiles').parallaxTileRange.toString()})(Number(item.tile?.[0]||0),[topEdge,bottomEdge],view,Math.max(1,Math.floor(16384/slices)));if(!tiles.supported){if(Number.isInteger(coverageRow))throw Error(tiles.reason);ctx.fillStyle='#ffcc54';ctx.font='12px sans-serif';ctx.fillText(tiles.reason,view.left+4,view.top+14);return}if(!tiles.count)return;for(let tile=tiles.first;tile<=tiles.last;tile++){if(evaluated.supported){const first=Math.max(Number.isInteger(coverageRow)?coverageRow:0,Math.ceil(evaluated.top.y-.5)),last=Math.min(Number.isInteger(coverageRow)?coverageRow+1:model.localCoord[1],Math.ceil(evaluated.bottom.y-.5));for(let py=first;py<last;py++){const t=(py+.5-evaluated.top.y)/(evaluated.bottom.y-evaluated.top.y),a=edge(image.height*t),dy=anchor[1]+(py-anchor[1])/zoom;ctx.drawImage(image,0,Math.min(image.height-1,Math.floor(image.height*t)),image.width,1,a.left+tile*a.width,dy,a.width,1/zoom)}}else{for(let row=0;row<slices;row++){const t=row/slices,next=(row+1)/slices,a=edge(image.height*t),b=edge(image.height*next),dy=y+h*t,dh=Math.max(1,h/slices+1);ctx.drawImage(image,0,image.height*t,image.width,image.height/slices,a.left+tile*a.width,dy,Math.max(a.width,b.width),dh)}}const a=topEdge,b=bottomEdge;if(selectedSet.has(item.order)||guides){ctx.strokeStyle=selectedSet.has(item.order)?'#38d5d5':'rgba(255,204,84,.7)';ctx.beginPath();ctx.moveTo(a.left+tile*a.width,y);ctx.lineTo(b.left+tile*b.width,y+h);ctx.lineTo(b.left+(tile+1)*b.width,y+h);ctx.lineTo(a.left+(tile+1)*a.width,y);ctx.closePath();ctx.stroke()}}const left=Math.min(topEdge.left+tiles.first*topEdge.width,bottomEdge.left+tiles.first*bottomEdge.width),right=Math.max(topEdge.left+(tiles.last+1)*topEdge.width,bottomEdge.left+(tiles.last+1)*bottomEdge.width);bounds[item.order]={x:Math.min(topEdge.left,bottomEdge.left),y,w:Math.max(topEdge.left+topEdge.width,bottomEdge.left+bottomEdge.width)-Math.min(topEdge.left,bottomEdge.left),h,parallaxHit:{top:topEdge,bottom:bottomEdge,first:tiles.first,last:tiles.last,y,h},transform:{x,y,angle:item.angle||0,shear:item.xShear||0}}}

  function normalTileRange(flag,position,size,sourceSize,spacing,scale,low,high,animated){
    if(!flag||(animated&&spacing===0))return{first:0,last:0,step:0};
    // stage.go adds sprite size only for static sprites; render.go normalizes positive strides.
    const stored=spacing+(animated?0:sourceSize),step=(stored>0?stored:stored+sourceSize)*scale;
    if(!Number.isFinite(step)||Math.abs(step)<0.01||!(size>0))return{first:0,last:0,step:0};
    const a=(low-position-size)/step,b=(high-position)/step;let first=Math.ceil(Math.min(a,b)),last=Math.floor(Math.max(a,b));
    if(flag!==1){first=Math.max(0,first);last=Math.min(Math.max(1,flag)-1,last)}
    return{first,last,step};
  }
  function normalViewport(){const zoom=Number(cameraZoom.value),anchor=cameraAnchor();return{left:anchor[0]-anchor[0]/zoom,right:anchor[0]+(model.localCoord[0]-anchor[0])/zoom,top:anchor[1]+((Number.isInteger(coverageRow)?coverageRow:0)-anchor[1])/zoom,bottom:anchor[1]+((Number.isInteger(coverageRow)?coverageRow+1:model.localCoord[1])-anchor[1])/zoom}}
  function drawNormal(image,p,item,index,sx,sy){if(p.projected){sx=p.projected.scaleX;sy=p.projected.scaleY}const w=p.projected?p.projected.w:p.air?p.air.w:image.width*sx,h=p.projected?p.projected.h:p.air?p.air.h:image.height*sy,view=normalViewport(),animated=item.action!==null&&!(item.type==='normal'&&item.sprite),xflag=item.tile[0]<0?2147483647:item.tile[0],xs=normalTileRange(xflag,p.x,w,image.width,item.tileSpacing[0]||0,sx,view.left,view.right,animated),ys=normalTileRange(item.tile[1],p.y,h,image.height,item.tileSpacing[1]||0,sy,view.top,view.bottom,animated);let count=0;const hitRects=[];for(let tx=xs.first;tx<=xs.last&&count<16384;tx++)for(let ty=ys.first;ty<=ys.last&&count<16384;ty++){const dx=p.x+tx*xs.step,dy=p.y+ty*ys.step;hitRects.push({x:Math.min(dx,dx+w),y:Math.min(dy,dy+h),w:Math.abs(w),h:Math.abs(h)});if(p.air&&(p.air.flip[0]||p.air.flip[1])){ctx.save();ctx.translate(dx+(p.air.flip[0]?w:0),dy+(p.air.flip[1]?h:0));ctx.scale(p.air.flip[0]?-1:1,p.air.flip[1]?-1:1);ctx.drawImage(image,0,0,w,h);ctx.restore()}else ctx.drawImage(image,dx,dy,w,h);count++}if((xs.last-xs.first+1)*(ys.last-ys.first+1)>16384){if(Number.isInteger(coverageRow))throw Error('Normal tile draw budget exceeded.');ctx.fillStyle='#ffcc54';ctx.font='12px sans-serif';ctx.fillText('Tile preview limited: unusually dense spacing.',view.left+4,view.top+14)}if(selectedSet.has(index)){ctx.strokeStyle='#38d5d5';ctx.lineWidth=2;ctx.strokeRect(p.x,p.y,w,h)}bounds[index]={x:p.x,y:p.y,w,h,hitRects,transform:{x:p.x,y:p.y,angle:item.angle||0,shear:item.xShear||0}}}
  let isolatedController=null;
  const motionOwners=(${require('./stage_motion_client').createStageMotionClient.toString()})({document,window,post,selected:()=>selected,generation:data.generation,onIsolation:()=>{isolatedController=null;services();},render:()=>render()});
  const motionLayerExcluded=index=>{const only=motionOwners.isolation();return only!==null&&!only.includes(index);};
  const readabilityFocus=(${require('./stage_readability_focus_client').createStageReadabilityFocusClient.toString()})({document,window,container:document.getElementById('dimFront').closest('details'),render:()=>render()});
  function readability(){
    const fighters=typeof fighterPreview==='undefined'?[null,null]:fighterPreview.references();return {size:document.getElementById('fighterSize').value,one:document.getElementById('fighterOne').value,two:document.getElementById('fighterTwo').value,dim:document.getElementById('dimFront').checked,gray:document.getElementById('grayStage').checked,...(document.getElementById('hudSafeEnabled')?.checked?{hud:Object.fromEntries(['left','top','right','bottom'].map(key=>[key,Number(document.getElementById('hudInset'+key).value)]))}:{}),...(fighters.some(Boolean)?{fighters}:{})};
  }
  function setReadability(value){
    document.getElementById('fighterSize').value=value.size;
    document.getElementById('fighterOne').value=value.one;document.getElementById('fighterTwo').value=value.two;
    document.getElementById('dimFront').checked=value.dim;document.getElementById('grayStage').checked=value.gray;const hud=document.getElementById('hudSafeEnabled');if(hud){hud.checked=Boolean(value.hud);for(const key of ['left','top','right','bottom'])document.getElementById('hudInset'+key).value=value.hud?.[key]??(key==='bottom'?10:5);}
    if(typeof fighterPreview!=='undefined')fighterPreview.restore(value.fighters||[null,null]);
  }
  const depthPosition=(${stageDepthPosition.toString()});
  function drawHudSafeArea(){const value=readability().hud;if(!value)return;if(!(${require('./stage_hud_safe_area').validHudInsets.toString()})(value)){document.getElementById('hudSafeReason').textContent='Use inset percentages0–45.';return}const r=(${require('./stage_hud_safe_area').hudSafeRectangle.toString()})(canvas.width,canvas.height,value);ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.strokeStyle='#ffcc54';ctx.setLineDash([5,4]);ctx.strokeRect(r.x,r.y,r.w,r.h);ctx.restore();}
  for(const id of ['hudSafeEnabled','hudInsetleft','hudInsettop','hudInsetright','hudInsetbottom'])document.getElementById(id).addEventListener('input',()=>{shotUserRevision++;render();});
  function groundY(){const motion=motionFrame();return motion.supported?motion.groundY:bgProjection.groundBase(model);}
  const fields=${safeJson(depthAuthoring.fields)};
  const validDepthValues=(${depthAuthoring.validDepthValues.toString()});
  const depthPreview=(${depthAuthoring.depthPreview.toString()});
  const depthKeys=${safeJson(Object.keys(depthAuthoring.fields))};
  const depthEditor=(${require('./stage_depth_client').createDepthEditor.toString()})({model,canvas,document,window,render,point:stagePointer,project:depthPosition,groundY,cameraX,cameraY,post:(type,fields)=>{if(type==='previewDepthDraft')draftStoreOk=false;post(type,fields)},valuesOf:depth=>Object.fromEntries(depthKeys.map(key=>[key,depth[key]])),validate:validDepthValues,preview:depthPreview,recovered:data.depthDraft,prepare:()=>{finishMove(true);cancelSeamAlignment();cancelFloorAlignment()},isBusy:()=>Boolean(drag||nudge||floorPicking||seamPicking)});
  const fighterPreview=(${require('./stage_fighter_client').createStageFighterClient.toString()})({document,window,model,ctx,post,render,generation:data.generation,playback:(${require('./air_playback').runtime.toString()})(),visual:(${require('./air_visual').runtime.toString()})(),scaleFor:(${stageFighterPreview.fighterPreviewScale.toString()}),tick:()=>Number(document.getElementById('timeline').value),createImage:()=>new Image(),ensureVisible:()=>{if(document.getElementById('fighterSize').value==='off')document.getElementById('fighterSize').value='standard'}});
  function drawFighterSilhouettes(settings){
    if(settings.size==='off')return;
    const height=model.localCoord[1]*({small:.22,standard:.37,giant:.72}[settings.size]);
    for(const player of model.playerStarts.filter(p=>p.player===1||p.player===2).sort((a,b)=>(a.z||0)-(b.z||0))){
      const pose=depthPosition(depthEditor.active(),player,Number(cameraX.value)),x=model.localCoord[0]/2+pose.x-Number(cameraX.value),y=groundY()+pose.y-Number(cameraY.value),scaledHeight=height*pose.scale;
      if(typeof fighterPreview!=='undefined'&&fighterPreview.draw(player,pose,x,y))continue;
      ctx.save();ctx.translate(x,y);ctx.scale(player.player===1?scaledHeight:-scaledHeight,scaledHeight);
      ctx.fillStyle=player.player===1?settings.one:settings.two;
      ctx.beginPath();ctx.arc(.025,-.88,.105,0,Math.PI*2);ctx.fill();
      ctx.beginPath();ctx.moveTo(-.095,-.79);for(const [dx,dy] of [[.085,-.79],[.13,-.64],[.23,-.69],[.26,-.62],[.13,-.52],[.075,-.55],[.09,-.43],[.21,-.04],[.25,0],[.11,0],[-.005,-.32],[-.12,-.04],[-.1,0],[-.23,0],[-.13,-.43],[-.12,-.58],[-.18,-.48],[-.24,-.54]])ctx.lineTo(dx,dy);ctx.closePath();ctx.fill();ctx.restore();
    }
  }
  let lastCameraState='',restoreCameraPending=true,shotLayerNotice='';var shotReference=null,snapshotRendering=false,seamInspection=null,coverageInspector=null,coverageRow=null,renderOriginY=0;
  function syncCameraReadout(){
    for(const node of [cameraX,cameraY,cameraZoom,document.getElementById('timeline')]){node.setAttribute('aria-valuenow',node.value);node.setAttribute('aria-valuemin',node.min);node.setAttribute('aria-valuemax',node.max);}
    document.getElementById('status').textContent='View '+Math.round(viewScale*100)+'% | camera '+cameraX.value+', '+cameraY.value+' | zoom '+Number(cameraZoom.value).toFixed(2)+' | Direct save · backups '+(data.mutation.backups?'on':'off')+' · history '+(data.mutation.history?'on':'off')+' | '+pathLabel()+(shotLayerNotice?' | '+shotLayerNotice:'');
  }
  function rememberCamera(){
    syncCameraReadout();
    if(restoreCameraPending)return;
    const cameraState={...shotPose(),viewScale,panX,panY},encoded=JSON.stringify(cameraState);
    if(encoded===lastCameraState)return;lastCameraState=encoded;
    vscode.setState({...vscode.getState(),filename:data.filename,sourceHash:data.sourceHash,cameraState});
    post('stageCameraState',{cameraState});
  }
  function canvasIdentity(){ctx.setTransform(1,0,0,1,0,renderOriginY||0);}
  function paintBackground(i,settings){const item=effectiveBackground(i);const asset=art(item),image=asset.image,p=bgScreen(item,i);if(!image||!image.complete||image.naturalWidth===0||image.naturalHeight===0)return;const sx=item.scaleStart[0],sy=item.scaleStart[1],clip=windowClip(item,model,{x:Number(cameraX.value),y:Number(cameraY.value),zoom:Number(cameraZoom.value)});ctx.save();if(clip){const matrix=ctx.getTransform();canvasIdentity();ctx.beginPath();ctx.rect(clip.x,clip.y,clip.w,clip.h);ctx.clip();ctx.setTransform(matrix)}ctx.globalAlpha=item.trans==='addalpha'?Math.max(0,Math.min(1,item.alpha[0]/256)):1;if(item.layer===1&&settings.dim)ctx.globalAlpha*=.25;ctx.translate(p.x,p.y);if(item.angle)ctx.rotate(item.angle*Math.PI/180);ctx.transform(1,0,item.xShear,1,0,0);ctx.translate(-p.x,-p.y);if(item.type==='parallax'&&item.parallax)drawParallax(image,p.x,p.y,item,item.parallax,sx,sy);else drawNormal(image,p,item,i,sx,sy);ctx.restore();if(clip&&coverageRow===null){ctx.save();canvasIdentity();ctx.strokeStyle=selectedSet.has(i)?'#ffcc54':'rgba(255,204,84,.55)';ctx.setLineDash([6,4]);ctx.strokeRect(clip.x,clip.y,clip.w,clip.h);ctx.restore()}}
  function render(){if(typeof stageTimeUi!=='undefined')stageTimeUi.offline();const motion=motionFrame(),notice=document.getElementById('motionStatus');notice.textContent=motion.supported?'Authored motion · '+motion.updates+' BG updates':'Static geometry · runtime motion required';notice.title=motion.supported?'Completed background updates after reset; AIR timing is sampled separately. BGCtrl effects are not simulated.':motion.reasons.join(' ');const animationIssues=[...new Set(model.backgrounds.map(item=>art(item).reason).filter(Boolean))],animationNotice=document.getElementById('animationStatus');animationNotice.textContent=animationIssues.length?'AIR · '+animationIssues[0]:Object.keys(data.canvasAnimations||{}).length?'Authored AIR · '+Number(document.getElementById('timeline').value)+' completed BG updates':'';animationNotice.title='Authored AIR only; BGCtrl and attached-character effects are not simulated. '+animationIssues.join(' ');const projectionIssues=[...new Set(model.backgrounds.map((item,index)=>{const asset=art(item);if(!asset.image)return'';return asset.maskReason||projectionFor(item,index,asset).reason||''}).filter(Boolean))],projectionNotice=document.getElementById('projectionStatus');projectionNotice.textContent=projectionIssues.length?'Projection estimate · '+projectionIssues[0]:'Stage-local projection';projectionNotice.title=projectionIssues.join(' ')+' Modeled Stage-local viewport; runtime aspect, shake and viewport corrections require explicit inputs.';const settings=readability();settings.dim=readabilityFocus.foregroundDim(settings.dim,snapshotRendering);ctx.save();if(settings.gray)ctx.filter='grayscale(1)';ctx.clearRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#28112c';ctx.fillRect(0,0,canvas.width,canvas.height);stageTransform();bounds=[];for(const layer of [-1,0,1]){if(layer===1&&readabilityFocus.fightersVisible(snapshotRendering))drawFighterSilhouettes(settings);for(let i=0;i<model.backgrounds.length;i++){const item=effectiveBackground(i);if(layer===-1&&!model.ikemenLayerMinusOne||item.layer!==layer||!readabilityFocus.backgroundVisible(layer,snapshotRendering)||!visible[layer]||item.hidden||motionLayerExcluded(i)||isolatedController!==null&&!model.controllers[isolatedController]?.affectedBackgrounds?.includes(i))continue;paintBackground(i,settings);}}ctx.filter='none';if(guides)drawGuides();if(!snapshotRendering){depthEditor.draw(ctx);globalThis.ikemenStageSurfaceDraw?.(ctx);}ctx.restore();if(!snapshotRendering){drawHudSafeArea();coverageInspector?.draw(ctx);}syncArrangeAvailability();if(!snapshotRendering){rememberCamera();shotReference?.sync();seamInspection?.refresh();coverageInspector?.sync();}}
  function drawGuides(){ctx.save();ctx.lineWidth=1;ctx.setLineDash([7,5]);ctx.strokeStyle='rgba(255,255,255,.55)';ctx.strokeRect(0,0,model.localCoord[0],model.localCoord[1]);ctx.strokeStyle='#ffcc54';ctx.beginPath();ctx.moveTo(0,groundY()-Number(cameraY.value));ctx.lineTo(model.localCoord[0],groundY()-Number(cameraY.value));ctx.stroke();const cx=model.localCoord[0]/2-Number(cameraX.value);ctx.strokeStyle='#ff6b6b';ctx.strokeRect(cx+model.camera.bounds[0],model.camera.bounds[2],model.camera.bounds[1]-model.camera.bounds[0],model.localCoord[1]-model.camera.bounds[2]);ctx.setLineDash([]);ctx.font='11px sans-serif';for(const p of model.playerStarts.slice(0,8)){const pose=depthPosition(depthEditor.active(),p,Number(cameraX.value)),x=model.localCoord[0]/2+pose.x-Number(cameraX.value),y=groundY()+pose.y-Number(cameraY.value);ctx.fillStyle=p.player<=2?'#ffffff':'#9aa5b1';ctx.beginPath();ctx.arc(x,y,6,0,Math.PI*2);ctx.fill();ctx.fillText('P'+p.player,x+8,y-4)}ctx.restore()}
  function chooseBackground(index,event={}){shotLayerNotice='';if(index!==selected){cancelSeamAlignment();cancelFloorAlignment();}const mode=event.shiftKey?'range':event.ctrlKey||event.metaKey?'toggle':'replace';if(mode==='range'){selectedSet.clear();const low=Math.min(selectionAnchor,index),high=Math.max(selectionAnchor,index);for(let i=low;i<=high;i++)selectedSet.add(i)}else if(mode==='toggle'){if(selectedSet.has(index)&&selectedSet.size>1)selectedSet.delete(index);else selectedSet.add(index);selectionAnchor=index}else{selectedSet=new Set([index]);selectionAnchor=index}selected=selectedSet.has(index)?index:[...selectedSet].at(-1);post('browserSelectionIntent',{selected:index,mode});list();inspect();render()}
  let backgroundContextOpener=null,backgroundContextIndex=-1;
  function closeBackgroundContext(restore=false){const menu=document.getElementById('backgroundContext');menu.hidden=true;if(restore){const fallback=document.querySelector('#backgrounds [data-stage-index="'+backgroundContextIndex+'"]');(backgroundContextOpener?.isConnected?backgroundContextOpener:fallback)?.focus?.()}}
  function handleBackgroundContextKey(event){const menu=document.getElementById('backgroundContext'),items=[...menu.querySelectorAll('[role=menuitem]')],current=Math.max(0,items.indexOf(document.activeElement));let target=-1;if(event.key==='ArrowDown')target=(current+1)%items.length;else if(event.key==='ArrowUp')target=(current-1+items.length)%items.length;else if(event.key==='Home')target=0;else if(event.key==='End')target=items.length-1;else if(event.key==='Escape'){event.preventDefault();event.stopPropagation?.();closeBackgroundContext(true);return}if(target>=0){event.preventDefault();items[target]?.focus()}}
  function dismissBackgroundContextFromPointer(event){const menu=document.getElementById('backgroundContext');if(!menu.contains(event.target))closeBackgroundContext()}
  function openBackgroundContext(browserRow,x,y,opener=null){
    const menu=document.getElementById('backgroundContext'),index=browserRow.ordinal,item=model.backgrounds[index],local=[{id:'preview',label:(item.hidden?'Show':'Hide')+' in preview (H)'},{id:'lock',label:(locked.has(index)?'Unlock':'Lock')+' editor movement (L)'}];
    backgroundContextOpener=opener||document.activeElement;backgroundContextIndex=index;menu.setAttribute('role','menu');menu.innerHTML=local.map(action=>'<button role="menuitem" data-local="'+action.id+'">'+escapeHtml(action.label)+'</button>').join('')+browserRow.actions.map(action=>'<button role="menuitem" data-action="'+action.id+'">'+escapeHtml(action.label)+'</button>').join('');menu.style.left=Math.min(Math.max(0,x),innerWidth-190)+'px';menu.style.top=Math.min(Math.max(0,y),innerHeight-150)+'px';menu.hidden=false;menu.onkeydown=handleBackgroundContextKey;menu.querySelector('[data-local=preview]').onclick=()=>{closeBackgroundContext();item.hidden=!item.hidden;saveView();list();render();closeBackgroundContext(true)};menu.querySelector('[data-local=lock]').disabled=seamState?.reference===index;menu.querySelector('[data-local=lock]').onclick=()=>{closeBackgroundContext();locked.has(index)?locked.delete(index):locked.add(index);saveView();list();inspect();render();closeBackgroundContext(true)};menu.querySelectorAll('[data-action]').forEach(button=>button.onclick=()=>{closeBackgroundContext(true);post('visualBrowserAction',{binding:data.backgroundBrowser.binding,rowId:browserRow.id,actionId:button.dataset.action})});menu.querySelector('button')?.focus()
  }
  function list(){const host=document.getElementById('backgrounds'),filter=document.getElementById('backgroundFilter'),kindControl=document.getElementById('backgroundKind'),viewControl=document.getElementById('backgroundView'),query=String(filter?.value||'').trim().toLowerCase(),kind=String(kindControl?.value||''),view=String(viewControl?.value||'list'),rows=(data.backgroundBrowser?.rows||[]).filter(row=>(!kind||row.kind===kind)&&(!query||(row.label+' '+row.description+' '+row.kind).toLowerCase().includes(query))),rowByOrdinal=new Map((data.backgroundBrowser?.rows||[]).map(row=>[row.ordinal,row]));host.className=view;host.innerHTML='';for(const browserRow of rows){const index=browserRow.ordinal,item=model.backgrounds[index],row=document.createElement('div'),thumb=browserRow.thumbnailKey&&data.images[browserRow.thumbnailKey];if(!item)continue;row.className='bg'+(selectedSet.has(index)?' selected':'');row.dataset.stageIndex=String(index);row.tabIndex=0;row.draggable=!locked.has(index);row.setAttribute('role','listitem');row.setAttribute('aria-label',item.name+', '+browserRow.description+(selectedSet.has(index)?', selected':'')+(locked.has(index)?', editor movement locked':''));row.innerHTML='<input type="checkbox" title="Show this background in the editor preview" aria-label="Show '+escapeHtml(item.name)+' in preview" checked>'+(view==='thumbnails'?(thumb?'<img class="bg-thumb" src="'+thumb+'" alt="">':'<div class="bg-thumb"></div>'):'')+'<div><b>'+escapeHtml(item.name)+'</b><div class="meta">'+escapeHtml(browserRow.description)+(locked.has(index)?' · editor locked':'')+'</div></div><div class="bg-controls"><span>#'+(index+1)+'</span><button type="button" data-lock title="'+(locked.has(index)?'Unlock editor movement':'Lock editor movement')+'" aria-label="'+(locked.has(index)?'Unlock':'Lock')+' '+escapeHtml(item.name)+'">'+(locked.has(index)?'🔒':'🔓')+'</button></div>';row.querySelector('input').checked=!item.hidden;row.querySelector('input').onchange=e=>{item.hidden=!e.target.checked;saveView();render()};row.querySelector('[data-lock]').disabled=seamState?.reference===index;row.querySelector('[data-lock]').onclick=e=>{e.stopPropagation();locked.has(index)?locked.delete(index):locked.add(index);saveView();list();render()};row.onclick=e=>{if(e.target.tagName==='INPUT'||e.target.closest('[data-lock]'))return;chooseBackground(index,e)};row.ondragstart=e=>{if(locked.has(index)){e.preventDefault();return}if(!selectedSet.has(index))chooseBackground(index,e);const rowIds=[...selectedSet].filter(value=>!locked.has(value)).map(value=>rowByOrdinal.get(value)?.id).filter(Boolean);if(!rowIds.length){e.preventDefault();return}e.dataTransfer.setData('application/x-ikemaker-stage-backgrounds',JSON.stringify({rowIds}));e.dataTransfer.effectAllowed='move'};row.ondragover=e=>{if(!e.dataTransfer.types.includes('application/x-ikemaker-stage-backgrounds'))return;e.preventDefault();row.classList.toggle('drop-before',e.clientY<row.getBoundingClientRect().top+row.getBoundingClientRect().height/2);row.classList.toggle('drop-after',!row.classList.contains('drop-before'))};row.ondragleave=()=>row.classList.remove('drop-before','drop-after');row.ondrop=e=>{const raw=e.dataTransfer.getData('application/x-ikemaker-stage-backgrounds');if(!raw)return;e.preventDefault();row.classList.remove('drop-before','drop-after');let transfer;try{transfer=JSON.parse(raw)}catch(_){return}const placement=e.clientY<row.getBoundingClientRect().top+row.getBoundingClientRect().height/2?'before':'after';post('stageBackgroundDrop',{binding:data.backgroundBrowser.binding,sourceRowIds:Array.isArray(transfer.rowIds)?transfer.rowIds:[],targetRowId:browserRow.id,placement})};row.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();chooseBackground(index,e)}else if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();const rect=row.getBoundingClientRect();openBackgroundContext(browserRow,rect.left+16,rect.top+16,row)}};row.oncontextmenu=e=>{e.preventDefault();chooseBackground(index,e);openBackgroundContext(browserRow,e.clientX,e.clientY,row)};host.appendChild(row)}if(!rows.length){host.innerHTML='<div class="issue info" role="status">'+(model.backgrounds.length?'No stage backgrounds match this filter. Clear the filter or choose All kinds.':'No stage backgrounds yet. Use Add background to create one.')+'</div>'}stageLayerStack.sync(rows);services();issues()}
  const stageLayerStack=(${require('./stage_layer_stack_client').clientScript()})({document,model:()=>model,rows:()=>data.backgroundBrowser?.rows||[],binding:()=>data.backgroundBrowser?.binding,selected:()=>selectedSet,locked:()=>locked,post,refresh:list,select:chooseBackground,hasIkemenVersion:${Boolean(payload.model.ikemenLayerMinusOne)}});
  const stageSchedule=(${require('./stage_controller_schedule').scheduleAt.toString()});
  function services(){
    const host=document.getElementById('services'),items=[];
    items.push(model.attachedChars.length+' attached character(s)');items.push(model.roundDefs.length+' round-swapped stage(s)');items.push(Object.keys(model.constants).length+' stage constant(s)');items.push(model.backgrounds.filter(x=>x.id!==null).length+' BG target ID(s)');items.push(model.controllers.filter(x=>x.sctrlid!==null).length+' controller target ID(s)');
    items.push(data.integration.scans.length+' interaction code file(s) scanned');
    host.innerHTML=items.map(x=>'<div class="row"><span>•</span><span>'+x+'</span></div>').join('');
    const tick=Number(document.getElementById('timeline').value)||0, active=updateSchedule(tick);if(model.controllers.length){host.innerHTML+='<h3 id="scheduleHeading" tabindex="-1">BGCtrl timeline · tick '+tick+'</h3>'+model.controllers.map((x,index)=>'<div data-schedule-index="'+index+'" class="issue info '+(active.has(index)?'active':'')+'"><b>'+escapeHtml(x.name)+'</b><br>'+escapeHtml(x.type||'unspecified')+' · time '+x.time.join(', ')+' · sctrlid '+(x.sctrlid??'—')+'<span data-scheduled-now'+(active.has(index)?'':' hidden')+'><br><b>Scheduled now</b></span>'+(x.affectedBackgrounds?.length?' <button data-isolate-controller="'+index+'" aria-pressed="'+(isolatedController===index)+'">'+(isolatedController===index?'Show other layers':'Isolate affected layers ('+x.affectedBackgrounds.length+')')+'</button>':' · No matched layers')+' <button data-controller-code="'+x.line+'">Open controller code</button></div>').join('')}
    if(model.roundDefs.length){host.innerHTML+='<h3>Round stages</h3>'+model.roundDefs.map(x=>'<div class="small">Round '+x.round+': '+escapeHtml(x.path)+'</div>').join('')}
    if(data.integration.scans.length){host.innerHTML+='<h3>Interaction cross-links</h3>'+data.integration.scans.map(x=>'<div class="issue info"><b>'+escapeHtml(x.filename)+'</b><br>BG writes '+x.modifyStageBg.length+' · BGCtrl writes '+x.modifyBgCtrl.length+' · camera/stage writes '+x.modifyStageVar.length+' · constants '+x.stageConstants.length+'</div>').join('')}
    host.querySelectorAll('[data-controller-code]').forEach(button=>button.onclick=()=>post('openControllerCode',{line:Number(button.dataset.controllerCode)}));
    host.querySelectorAll('[data-isolate-controller]').forEach(button=>{
      button.onclick=()=>{
        const index=Number(button.dataset.isolateController);
        motionOwners.clearIsolation(false);isolatedController=isolatedController===index?null:index;
        render();services();
        host.querySelector('[data-isolate-controller="'+index+'"]')?.focus();
      };
    });
  }
  let scheduleLoop=null;
  function stopScheduleLoop(){
    if(scheduleLoop===null)return;
    clearInterval(scheduleLoop);scheduleLoop=null;
    const button=document.getElementById('loopPlay');button.textContent='Play interval';button.setAttribute('aria-pressed','false');
  }
  function loopBounds(){
    const first=document.getElementById('loopFirst').valueAsNumber,last=document.getElementById('loopLast').valueAsNumber;
    return Number.isInteger(first)&&Number.isInteger(last)&&first>=0&&last>=first&&last<=2147483647?{first,last}:null;
  }
  function validateLoop(){
    stopScheduleLoop();const valid=Boolean(loopBounds());document.getElementById('loopPlay').disabled=!valid;
    document.getElementById('loopHelp').textContent=valid?'Shows scheduled controllers at 12 ticks per second. Both endpoints are included.':'Enter whole ticks from 0 through 2147483647. Last tick must be at or after first tick.';
  }
  function showLoopTick(tick){
    const slider=document.getElementById('timeline');slider.max=Math.max(Number(slider.max),tick);slider.value=tick;
    document.getElementById('timelineValue').textContent=slider.value;
    const active=updateSchedule(tick);render();
    document.getElementById('scheduleHeading').textContent='BGCtrl timeline · tick '+tick;
    for(const row of document.querySelectorAll('[data-schedule-index]')){
      const on=active.has(Number(row.dataset.scheduleIndex));row.classList.toggle('active',on);row.querySelector('[data-scheduled-now]').hidden=!on;
    }
  }
  document.getElementById('loopPlay').onclick=()=>{
    if(scheduleLoop!==null)return stopScheduleLoop();const range=loopBounds();if(!range||!model.controllers.length)return;
    let tick=range.first;showLoopTick(tick);const button=document.getElementById('loopPlay');button.textContent='Pause interval';button.setAttribute('aria-pressed','true');
    scheduleLoop=setInterval(()=>{tick=tick>=range.last?range.first:tick+1;showLoopTick(tick)},1000/12);
  };
  for(const [button,input] of [['loopSetFirst','loopFirst'],['loopSetLast','loopLast']]){
    document.getElementById(button).onclick=()=>{document.getElementById(input).value=document.getElementById('timeline').value;validateLoop()};
  }
  document.getElementById('loopFirst').oninput=document.getElementById('loopLast').oninput=validateLoop;
  document.getElementById('scheduleLoopControls').ontoggle=e=>{if(!e.target.open)stopScheduleLoop()};
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stopScheduleLoop()});
  function updateSchedule(tick){
    const state=stageSchedule(model.controllers,tick), slider=document.getElementById('timeline');
    document.getElementById('scheduleNavigation').hidden=!model.controllers.length;document.getElementById('scheduleLoopControls').hidden=!model.controllers.length;
    const inspectButton=document.getElementById('inspectSchedule');
    inspectButton.hidden=!model.controllers.length;
    inspectButton.onclick=()=>{const heading=document.getElementById('scheduleHeading');heading?.scrollIntoView({block:'center'});heading?.focus({preventScroll:true})};
    for(const [id,destination] of [['previousChange',state.previous],['nextChange',state.next]]){
      const button=document.getElementById(id);
      button.disabled=destination===null;
      button.title=destination===null?'No further authored change in this direction.':'Go to BGCtrl change at tick '+destination;
      button.onclick=()=>{if(destination===null)return;stopScheduleLoop();slider.max=String(Math.max(Number(slider.max),destination));slider.value=String(destination);document.getElementById('timelineValue').textContent=slider.value;services();render()};
    }
    return new Set(state.active);
  }
  const shotLayerReference=${require('./stage_shot_layer').shotLayerReference.toString()},resolveShotLayer=${require('./stage_shot_layer').resolveShotLayer.toString()};
  function shotPose(){return {x:Number(cameraX.value),y:Number(cameraY.value),zoom:Number(cameraZoom.value),tick:Number(document.getElementById('timeline').value),appearance:readability(),layer:shotLayerReference(model.backgrounds,selected)}}
  function shotCurrentAssessment(){const item=effectiveBackground(selected)||{},hidden=item.hidden||!visible[item.layer]||motionLayerExcluded(selected)||isolatedController!==null&&!model.controllers[isolatedController]?.affectedBackgrounds?.includes(selected),projection=hidden?{supported:false,reason:'Selected layer is hidden or excluded by controller isolation.'}:projectionFor(item,selected);return(${require('./stage_shot_assessment').shotGapAssessment.toString()})(projection,item,shotLayerReference(model.backgrounds,selected));}
  function shotSceneIntent(ignoreFighters=false){const pose=shotPose();if(ignoreFighters&&pose.appearance)delete pose.appearance.fighters;return JSON.stringify([pose,previewStarts,depthEditor.active(),floorState?.preview?floorState.plan:null,visible,model.backgrounds.map(item=>Boolean(item.hidden)),isolatedController,motionOwners.isolation()]);}
  function reportCaptureNotice(text){document.getElementById('stageCaptureNotice').textContent=text;document.getElementById('status').textContent=text;}
  function assertCaptureArtworkReady(){for(let index=0;index<model.backgrounds.length;index++){const item=effectiveBackground(index);if(item.hidden||!visible[item.layer]||motionLayerExcluded(index)||isolatedController!==null&&!model.controllers[isolatedController]?.affectedBackgrounds?.includes(index))continue;const asset=art(item);if(asset.sample?.blank)continue;if(asset.maskReason)throw Error('Cannot capture '+item.name+': '+asset.maskReason);if(!asset.image){if(asset.ref||item.sprite||item.action!==null)throw Error('Cannot capture '+item.name+': '+(asset.reason||'artwork is missing or unavailable.'));continue;}if(!asset.image.complete)throw Error('Artwork still loading: '+item.name+'. Retry capture when it appears.');if(asset.image.naturalWidth===0||asset.image.naturalHeight===0)throw Error('Artwork decoding failed: '+item.name+'. Refresh the Stage before capturing.');}}
  function coverageIntent(){return JSON.stringify([shotSceneIntent(),selected,viewScale,panX,panY]);}
  function coveragePoses(batch){if(!batch)return[{x:Number(cameraX.value),y:Number(cameraY.value),zoom:Number(cameraZoom.value)}];const xs=[...new Set([model.camera.bounds[0],model.camera.start[0],model.camera.bounds[1]])],ys=[...new Set([model.camera.bounds[2],model.camera.start[1],model.camera.bounds[3]])],zooms=[...new Set(model.camera.zoom)];return xs.flatMap(x=>ys.flatMap(y=>zooms.map(zoom=>({x,y,zoom}))));}
  function sampleCoverageRow(pose,row,budget){
    if(!Number.isInteger(row)||row<0||row>=canvas.height||canvas.width>4096)throw Error('Choose a valid viewport row; coverage is limited to4096 pixels wide.');
    const stack=[-1,0,1].flatMap(layer=>model.backgrounds.map((item,index)=>({item,index})).filter(({item,index})=>item.layer===layer&&(layer!==-1||model.ikemenLayerMinusOne)&&visible[layer]&&!item.hidden&&!motionLayerExcluded(index)&&(isolatedController===null||model.controllers[isolatedController]?.affectedBackgrounds?.includes(index)))),at=stack.findIndex(entry=>entry.index===selected);if(at<0)throw Error('Selected layer is hidden or excluded from the rendered stack.');const layers=stack.slice(0,at+1);if(layers.length>32)throw Error('Coverage needs all lower layers; limit32 exceeded. No layers were silently omitted.');
    const saved={ctx,bounds,guides,selectedSet,coverageRow,renderOriginY,x:cameraX.value,y:cameraY.value,zoom:cameraZoom.value},off=document.createElement('canvas');off.width=canvas.width;off.height=1;const observations=[];
    try{cameraX.value=pose.x;cameraY.value=pose.y;cameraZoom.value=pose.zoom;if(Number(cameraX.value)!==pose.x||Number(cameraY.value)!==pose.y||Math.abs(Number(cameraZoom.value)-pose.zoom)>1e-6)throw Error('Requested camera/zoom pose lies outside current preview controls.');ctx=off.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingEnabled=saved.ctx.imageSmoothingEnabled;const draw=ctx.drawImage.bind(ctx);ctx.drawImage=(...args)=>{if(++budget.calls>budget.max)throw Error('Coverage draw budget exceeded; batch is incomplete.');return draw(...args);};guides=false;selectedSet=new Set();coverageRow=row;renderOriginY=-row;
      for(const entry of layers){const index=entry.index,item=effectiveBackground(index),asset=art(item),observation={index,label:item.name+' (line'+(item.line+1)+')'};if(asset.sample?.blank){observation.alpha=new Uint8Array(canvas.width);observations.push(observation);continue;}const projected=projectionFor(item,index,asset),reason=asset.maskReason||(!motionFrame().supported?'Authored motion or runtime BGCtrl/external effects are unresolved: '+motionFrame().reason:'')||(!projected.supported?projected.reason:projected.clip?.reason||(!['none','default'].includes(item.trans)?'This blend mode is not evaluated by source-over alpha coverage.':''));if(reason||asset.reason){observation.reason=reason||asset.reason;observations.push(observation);continue;}if(!asset.image)throw Error('Missing artwork for '+item.name+'.');if(!asset.image.complete)throw Error('Artwork still loading: '+item.name+'. Retry row sampling.');if(asset.image.naturalWidth===0||asset.image.naturalHeight===0)throw Error('Artwork decoding failed: '+item.name+'.');ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,off.width,1);ctx.globalAlpha=1;ctx.filter='none';canvasIdentity();stageTransform();bounds=[];paintBackground(index,{dim:false});const rgba=ctx.getImageData(0,0,off.width,1).data,alpha=new Uint8Array(off.width);for(let x=0;x<alpha.length;x++)alpha[x]=rgba[x*4+3];observation.alpha=alpha;observations.push(observation);}
    }finally{ctx=saved.ctx;bounds=saved.bounds;guides=saved.guides;selectedSet=saved.selectedSet;coverageRow=saved.coverageRow;renderOriginY=saved.renderOriginY;cameraX.value=saved.x;cameraY.value=saved.y;cameraZoom.value=saved.zoom;}
    return(${require('./stage_alpha_coverage').analyzeAlphaCoverage.toString()})(observations,selected,canvas.width,canvas.getBoundingClientRect().width/canvas.width);
  }
  function shotSnapshot(){assertCaptureArtworkReady();const savedGuides=guides,savedSelection=selectedSet,thumb=document.createElement('canvas');let image;try{snapshotRendering=true;guides=false;selectedSet=new Set();render();const ratio=Math.min(1,144/Math.max(canvas.width,canvas.height));thumb.width=Math.max(1,Math.round(canvas.width*ratio));thumb.height=Math.max(1,Math.round(canvas.height*ratio));thumb.getContext('2d').drawImage(canvas,0,0,thumb.width,thumb.height);image=thumb.toDataURL('image/png');}finally{guides=savedGuides;selectedSet=savedSelection;snapshotRendering=false;render();}if(image.length>131072)throw Error('Reference thumbnail exceeds the bounded storage limit.');return{image,width:thumb.width,height:thumb.height,localCoord:[...model.localCoord],assessment:shotCurrentAssessment()};}
  function setShot(pose,restoreLayer=true){stopScheduleLoop();shotLayerNotice='';if(restoreLayer){const target=resolveShotLayer(model.backgrounds,pose.layer);shotLayerNotice=target.notice;if(target.index!==null)chooseBackground(target.index);}
    setReadability(pose.appearance||{size:'off',one:'#dedede',two:'#503c74',dim:false,gray:false});
    cameraX.value=pose.x;cameraY.value=pose.y;cameraZoom.value=pose.zoom;
    const slider=document.getElementById('timeline');slider.max=Math.max(Number(slider.max),pose.tick);slider.value=pose.tick;
    document.getElementById('timelineValue').textContent=slider.value;services();render();
    return Number(cameraX.value)!==pose.x||Number(cameraY.value)!==pose.y||Number(cameraZoom.value)!==pose.zoom;
  }
  shotReference=(${require('./stage_shot_reference_client').createShotReferenceClient.toString()})({document,model,container:document.getElementById('stageSpecialtyControls').parentElement,pose:shotPose,layer:()=>shotLayerReference(model.backgrounds,selected),resolve:reference=>resolveShotLayer(model.backgrounds,reference),intent:shotSceneIntent,fingerprint:()=>JSON.stringify([shotSceneIntent(),fighterPreview.notice(),[...Object.values(images),...Object.values(opaqueImages)].map(image=>image.complete)]),snapshot:shotSnapshot,delta:(${require('./stage_shot_assessment').shotAssessmentDelta.toString()}),ready:()=>fighterPreview.ready(),restore:pose=>setShot(pose),notice:reportCaptureNotice,reveal:()=>{const details=document.getElementById('stageSpecialtyControls').parentElement;details.open=true;}});
  coverageInspector=(${require('./stage_coverage_client').createStageCoverageClient.toString()})({document,window,model,container:document.getElementById('stageSpecialtyControls').parentElement,defaultRow:()=>{const anchor=cameraAnchor();return anchor[1]+(groundY()-Number(cameraY.value)-anchor[1])*Number(cameraZoom.value);},intent:coverageIntent,poses:coveragePoses,sample:sampleCoverageRow,createSweep:batch=>(${require('./stage_coverage_sweep').createCoverageSweep.toString()})({width:canvas.width,height:canvas.height,poses:coveragePoses(batch),intent:coverageIntent,sample:sampleCoverageRow,yield:()=>new Promise(resolve=>window.setTimeout(resolve,0))}),render,beginPick:()=>{floorPicking=false;seamPicking='';canvas.scrollIntoView?.({block:'center'});canvas.focus({preventScroll:true});}});
  let shotComparisonSerial=0,shotUserRevision=0;for(const type of ['pointerdown','keydown','input','change'])document.addEventListener(type,()=>{shotUserRevision++},true);
  addEventListener('message',async event=>{
    const msg=event.data;if(msg?.type!=='stageCameraShots'||msg.generation!==data.generation||!msg.shots?.length)return;
    if(msg.reference){shotReference.use(msg.shots[0]);return;}let sceneIntent=shotSceneIntent(true);const comparisonSerial=++shotComparisonSerial,userRevision=shotUserRevision,currentComparison=()=>comparisonSerial===shotComparisonSerial&&userRevision===shotUserRevision&&sceneIntent===shotSceneIntent(true);
    if(sweepTimer)toggleSweep();
    const original=shotPose();
    if(!msg.compare){const clamped=setShot(msg.shots[0].pose);document.getElementById('status').textContent='Recalled '+msg.shots[0].name+(clamped?' within the current camera bounds.':'.')+(shotLayerNotice?' '+shotLayerNotice:'');return}
    const grid=document.getElementById('savedShotGrid');grid.replaceChildren();
    try{for(const shot of msg.shots){
      const clamped=setShot(shot.pose,false),figure=document.createElement('figure'),caption=document.createElement('figcaption'),thumb=document.createElement('canvas');
      sceneIntent=shotSceneIntent(true);await fighterPreview.ready();if(!currentComparison())return;assertCaptureArtworkReady();render();
      thumb.width=Math.min(480,canvas.width);thumb.height=Math.max(1,Math.round(canvas.height*thumb.width/canvas.width));thumb.style.maxWidth='100%';thumb.getContext('2d').drawImage(canvas,0,0,thumb.width,thumb.height);
      caption.textContent=shot.name+(clamped?' (current camera bounds)':'')+(fighterPreview.notice()?' · '+fighterPreview.notice():'');
      const recall=document.createElement('button');recall.type='button';recall.setAttribute('aria-label','Recall camera shot '+shot.name);recall.title='Restore this camera, tick and readability sample';recall.style.padding='0';recall.style.maxWidth='100%';recall.append(thumb);recall.onclick=()=>{shotComparisonSerial++;shotUserRevision++;const limited=setShot(shot.pose);closeCompare();document.getElementById('status').textContent='Recalled '+shot.name+(limited?' within the current camera bounds.':'.')+(shotLayerNotice?' '+shotLayerNotice:'');};figure.append(caption,recall);grid.append(figure);
    }}catch(error){reportCaptureNotice('Camera comparison could not finish: '+error.message);return;}finally{if(currentComparison()){setShot(original,false);sceneIntent=shotSceneIntent(true);}}
    if(!currentComparison())return;
    grid.hidden=false;document.getElementById('manualShotGrid').style.display='none';
    const panel=document.getElementById('comparePanel');panel.classList.add('open');panel.setAttribute('aria-hidden','false');document.getElementById('closeCompare').focus();
  });
  async function cameraPreset(value){if(value.startsWith('shot-')){const action=value.slice(5);document.getElementById('cameraPreset').value='';if(['save','save-project'].includes(action)){const pose=shotPose(),intent=shotSceneIntent();try{await fighterPreview.ready();if(intent!==shotSceneIntent()){reportCaptureNotice('Preview changed while preparing the snapshot. Save again.');return}const snapshot=shotSnapshot();reportCaptureNotice('');post('cameraShots',{action,pose,snapshot});}catch(error){reportCaptureNotice(error.message);}}else post('cameraShots',{action});return}if(value==='start'){cameraX.value=model.camera.start[0];cameraY.value=model.camera.start[1];cameraZoom.value=model.camera.zoom[0]}if(value==='left')cameraX.value=model.camera.bounds[0];if(value==='right')cameraX.value=model.camera.bounds[1];if(value==='high')cameraY.value=model.camera.bounds[2];if(value==='low')cameraY.value=model.camera.bounds[3];if(value==='wide')cameraZoom.value=model.camera.zoom[1];if(value==='tight')cameraZoom.value=model.camera.zoom[2];render()}
  function toggleSweep(){const button=document.getElementById('previewSweep');if(sweepTimer){clearInterval(sweepTimer);sweepTimer=null;button.classList.remove('active');button.textContent='Sweep';button.setAttribute('aria-pressed','false');return}button.classList.add('active');button.textContent='Stop sweep';button.setAttribute('aria-pressed','true');sweepTimer=setInterval(()=>{let x=Number(cameraX.value)+sweepDirection*Math.max(1,(model.camera.bounds[1]-model.camera.bounds[0])/180);if(x>=model.camera.bounds[1]){x=model.camera.bounds[1];sweepDirection=-1}if(x<=model.camera.bounds[0]){x=model.camera.bounds[0];sweepDirection=1}cameraX.value=x;render()},16)}
  function updateCompareAvailability(){const button=document.getElementById('compare'),state=stageComparisonState(captureA,captureB);button.disabled=state.disabled;button.title=state.reason;button.setAttribute('aria-description',state.reason)}
  async function capture(slot){const intent=shotSceneIntent();try{assertCaptureArtworkReady();await fighterPreview.ready();if(intent!==shotSceneIntent())throw Error('Preview changed while preparing capture. Retry.');assertCaptureArtworkReady();const value=readabilityFocus.withCapture(()=>{render();return canvas.toDataURL('image/png');});render();if(slot==='A')captureA=value;else captureB=value;document.getElementById('image'+slot).src=value;document.getElementById('status').textContent='Captured comparison '+slot+' in memory. '+pathLabel();updateCompareAvailability();document.getElementById('stageCaptureNotice').textContent='';}catch(error){reportCaptureNotice(error.message);}}
  function closeCompare(){const panel=document.getElementById('comparePanel');panel.classList.remove('open');panel.setAttribute('aria-hidden','true');const saved=document.getElementById('savedShotGrid');const wasSaved=!saved.hidden;saved.hidden=true;saved.replaceChildren();document.getElementById('manualShotGrid').style.display='';document.getElementById(wasSaved?'cameraPreset':'compare').focus()}
  function showCompare(){if(!captureA||!captureB){updateCompareAvailability();return}document.getElementById('imageA').src=captureA;document.getElementById('imageB').src=captureB;const panel=document.getElementById('comparePanel');panel.classList.add('open');panel.setAttribute('aria-hidden','false');document.getElementById('closeCompare').focus()}
  function issues(){document.getElementById('issues').innerHTML=data.issues.length?data.issues.map(x=>'<div class="issue '+x.severity+'"><b>'+x.severity.toUpperCase()+'</b><br>'+escapeHtml(x.message)+'</div>').join(''):'<div class="issue info">No model-level issues found.</div>'}
  function syncPreviewAvailability(){const item=model.backgrounds[selected],isDirty=index=>Boolean(previewStarts[index]&&model.backgrounds[index])&&(previewStarts[index][0]!==model.backgrounds[index].start[0]||previewStarts[index][1]!==model.backgrounds[index].start[1]),currentDirty=Boolean(item)&&isDirty(selected),selectionDirty=Boolean(item)&&[...selectedSet].some(isDirty),state=stagePreviewSelectionState({hasSelection:Boolean(item),currentDirty,selectionDirty,selectionCount:selectedSet.size});for(const id of ['startX','startY']){const control=document.getElementById(id);control.disabled=state.positionDisabled;control.title=state.selectionReason}const patchOutput=document.getElementById('patch');patchOutput.disabled=state.positionDisabled;patchOutput.title=state.selectionReason;for(const [id,disabled,reason] of [['copy',state.copyDisabled,state.selectionReason],['apply',state.applyDisabled,state.currentDirtyReason],['discard',state.discardDisabled,state.selectionDirtyReason],['applySelected',state.applySelectedDisabled,state.applySelectedReason]]){const control=document.getElementById(id);control.disabled=disabled;control.title=reason}return state}
  function inspect(){
    globalThis.ikemenStageReactionSelection?.();
    const item=model.backgrounds[selected];
    const selectionControls=['duplicateBg','removeBg','inheritStageProperties','saveStageComponent','copyStageLayerProperties','source','editPreferred','copy','apply','discard'];
    for(const id of selectionControls){const control=document.getElementById(id);if(!control)continue;control.disabled=!item;if(!item)control.title='Add or select a stage background to enable this action.';else if(control.title==='Add or select a stage background to enable this action.')control.removeAttribute('title')}
    if(!item){document.getElementById('assetSprite').disabled=true;document.getElementById('assetSprite').title='Add or select a stage background to open its sprite.';document.getElementById('assetAction').disabled=true;document.getElementById('assetAction').title='Add or select a stage background to open its embedded action.';document.getElementById('inspector').textContent='No background elements. Add a background to begin.';document.getElementById('startX').value='';document.getElementById('startY').value='';document.getElementById('patch').value='';syncPreviewAvailability();return}
    const rows=[['Type',item.type],['Source line',item.line+1],['Sprite / anim',item.sprite?item.sprite.join(','):'Action '+item.action],['Layer',item.layer],['ID',item.id??'—'],['SctrlId',item.sctrlid??'—'],['Delta',item.delta.join(', ')],['Scale',item.scaleStart.join(', ')],['Zoom delta',item.zoomDelta.join(', ')],['Velocity',item.velocity.join(', ')],['Window',item.window?item.window.join(', '):'—'],['Projection',item.projection]];
    const parallaxMoved=previewStarts[selected][0]!==item.start[0]||previewStarts[selected][1]!==item.start[1];
    const coverageNote=item.parallaxAnalysis?(parallaxMoved?'Preview position changed. Apply or discard the position preview to refresh the source coverage estimate.':item.parallaxAnalysis.note):'';
    if(item.parallax){
      rows.push(['Parallax form',item.parallax.mode],['Top width',Math.round(item.parallax.top*100)/100],['Bottom width',Math.round(item.parallax.bottom*100)/100],['Auto resize',item.autoResizeParallax?'Yes':'No']);
      if(item.parallaxAnalysis){const analysis=item.parallaxAnalysis;rows.push(['Horizontal coverage',parallaxMoved?'Not evaluated (preview moved)':analysis.label]);if(!parallaxMoved&&analysis.coverage!=='unknown')rows.push(['Failing camera samples',analysis.failing],['Largest edge gap',Math.round(analysis.maxGap*100)/100+' local units']);}
    }
    document.getElementById('inspector').innerHTML=rows.map(x=>'<div class="row"><span>'+x[0]+'</span><span class="value">'+escapeHtml(String(x[1]))+'</span></div>').join('')+(coverageNote?'<p class="small">'+escapeHtml(coverageNote)+'</p>':'');
    motionOwners.mount(document.getElementById('inspector'));
    const spriteButton=document.getElementById('assetSprite'),actionButton=document.getElementById('assetAction');spriteButton.disabled=!item.assetSprite||!data.sffPath||Boolean(data.sffError);spriteButton.title=!item.assetSprite?'This background has no resolvable sprite.':!data.sffPath?'No stage SFF is assigned.':data.sffError?'The assigned stage SFF is unavailable: '+data.sffError:'Open sprite '+item.assetSprite.join(',')+' in '+data.sffPath;actionButton.disabled=item.actionLine===null;actionButton.title=item.actionLine===null?'This background does not use an embedded Begin Action.':'Open Begin Action '+item.action+' in the stage DEF';
    document.getElementById('startX').value=previewStarts[selected][0];document.getElementById('startY').value=previewStarts[selected][1];patch();syncPreviewAvailability()
  }
  function patch(){const item=model.backgrounds[selected],s=previewStarts[selected];document.getElementById('patch').value='[BG '+item.name+']\\nstart = '+round(s[0])+', '+round(s[1])}
  const previewHistory=(${require('./stage_preview_history').createPreviewHistory.toString()})(previewStarts);
  function syncPreviewHistory(){document.getElementById('undoPreview').disabled=!previewHistory.canUndo();document.getElementById('redoPreview').disabled=!previewHistory.canRedo()}
  function stepPreview(forward){if(drag||nudge||!previewHistory.step(previewStarts,forward))return;cancelSeamAlignment();cancelFloorAlignment();inspect();render();savePreviewDraft()}
  document.getElementById('undoPreview').onclick=()=>stepPreview(false);document.getElementById('redoPreview').onclick=()=>stepPreview(true);
  function savePreviewDraft(){previewHistory.record(previewStarts);syncPreviewHistory();post('previewDraft',{selected,previewStarts:previewStarts.map(x=>[Number(x[0])||0,Number(x[1])||0])})}function setStart(){cancelSeamAlignment();cancelFloorAlignment();previewStarts[selected]=[Number(document.getElementById('startX').value)||0,Number(document.getElementById('startY').value)||0];patch();render();savePreviewDraft()}
  function escapeHtml(x){return x.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}function round(x){return Math.round(x*1000)/1000}function snapped(x){const step=Math.max(0,Number(document.getElementById('stageSnap')?.value)||0);return step?Math.round(x/step)*step:round(x)}
  function arrangeEdge(box,mode){if(mode==='left')return box.x;if(mode==='right')return box.x+box.w;if(mode==='top')return box.y;if(mode==='bottom')return box.y+box.h;if(mode==='center-x')return box.x+box.w/2;return box.y+box.h/2}
  function alignSelected(mode){const indices=[...selectedSet].filter(index=>bounds[index]);if(indices.length<2||!bounds[selected])return;const horizontal=['left','center-x','right'].includes(mode),target=arrangeEdge(bounds[selected],mode);for(const index of indices){const delta=target-arrangeEdge(bounds[index],mode);previewStarts[index][horizontal?0:1]=snapped(previewStarts[index][horizontal?0:1]+delta)}inspect();render();savePreviewDraft()}
  function distributeSelected(axis){const indices=[...selectedSet].filter(index=>bounds[index]);if(indices.length<3)return;const horizontal=axis==='x',center=index=>horizontal?bounds[index].x+bounds[index].w/2:bounds[index].y+bounds[index].h/2;indices.sort((a,b)=>center(a)-center(b));const first=center(indices[0]),last=center(indices.at(-1)),step=(last-first)/(indices.length-1);indices.forEach((index,slot)=>{const delta=first+step*slot-center(index);previewStarts[index][horizontal?0:1]=snapped(previewStarts[index][horizontal?0:1]+delta)});inspect();render();savePreviewDraft()}
  function syncArrangeAvailability(){const assembly=document.getElementById('saveStageAssembly');if(assembly){assembly.disabled=selectedSet.size<2||selectedSet.size>64;assembly.title=selectedSet.size<2?'Select at least two backgrounds with Ctrl/Shift.':selectedSet.size>64?'Select at most 64 backgrounds.':'Save authored selected layers as one reviewed assembly.'}const rendered=[...selectedSet].filter(index=>bounds[index]),alignReady=rendered.length>=2&&Boolean(bounds[selected]),distributeReady=rendered.length>=3;for(const button of document.querySelectorAll('[data-stage-align]')){button.disabled=!alignReady;button.title=alignReady?'Align the rendered selection to the focused background.':selectedSet.size<2?'Select at least two stage backgrounds to align them.':'Wait for at least two selected backgrounds to finish rendering.'}for(const button of document.querySelectorAll('[data-stage-distribute]')){button.disabled=!distributeReady;button.title=distributeReady?'Distribute the rendered selection evenly.':selectedSet.size<3?'Select at least three stage backgrounds to distribute them.':'Wait for at least three selected backgrounds to finish rendering.'}const fingerprint=JSON.stringify(['saveStageAssembly','applySelected','duplicateBg','removeBg','undoPreview','redoPreview','alignFloor','alignSeam','copyStageLayerProperties'].map(id=>{const node=document.getElementById(id);return node?[id,node.disabled,node.title]:[id]}));if(syncArrangeAvailability.toolbarFingerprint!==fingerprint){syncArrangeAvailability.toolbarFingerprint=fingerprint;if(typeof document.dispatchEvent==='function')document.dispatchEvent(new Event('ikemaker-toolbar-state-changed'))}}
  document.querySelectorAll('[data-layer]').forEach(button=>button.onclick=()=>{const layer=Number(button.dataset.layer);visible[layer]=!visible[layer];button.classList.toggle('active',visible[layer]);button.setAttribute('aria-pressed',String(visible[layer]));render()});for(const id of ['fighterSize','fighterOne','fighterTwo','dimFront','grayStage'])document.getElementById(id).oninput=render;cameraX.oninput=cameraY.oninput=cameraZoom.oninput=render;document.getElementById('cameraPreset').onchange=e=>cameraPreset(e.target.value);document.getElementById('previewSweep').onclick=toggleSweep;document.getElementById('timeline').oninput=e=>{stopScheduleLoop();document.getElementById('timelineValue').textContent=e.target.value;services();render()};document.getElementById('captureA').onclick=()=>capture('A');document.getElementById('captureB').onclick=()=>capture('B');document.getElementById('compare').onclick=showCompare;document.getElementById('closeCompare').onclick=closeCompare;document.getElementById('guides').onclick=e=>{guides=!guides;e.target.classList.toggle('active',guides);e.target.setAttribute('aria-pressed',String(guides));render()};document.getElementById('fit').onclick=fit;document.getElementById('reset').onclick=()=>{cameraX.value=model.camera.start[0];cameraY.value=model.camera.start[1];cameraZoom.value=model.camera.zoom[0];fit()};document.getElementById('startX').oninput=document.getElementById('startY').oninput=setStart;document.getElementById('discard').onclick=()=>{cancelFloorAlignment();for(const index of selectedSet)previewStarts[index]=[...model.backgrounds[index].start];inspect();render();savePreviewDraft()};document.getElementById('copy').onclick=()=>post('copyPatch',{text:document.getElementById('patch').value});document.getElementById('apply').onclick=()=>post('applyStart',{sectionLine:model.backgrounds[selected].line,value:round(previewStarts[selected][0])+', '+round(previewStarts[selected][1]),name:model.backgrounds[selected].name});document.getElementById('applySelected').onclick=()=>post('applyStarts',{entries:[...selectedSet].map(index=>({line:model.backgrounds[index].line,name:model.backgrounds[index].name,value:round(previewStarts[index][0])+', '+round(previewStarts[index][1])}))});updateCompareAvailability();
  document.querySelectorAll('[data-stage-align]').forEach(button=>button.onclick=()=>alignSelected(button.dataset.stageAlign));document.querySelectorAll('[data-stage-distribute]').forEach(button=>button.onclick=()=>distributeSelected(button.dataset.stageDistribute));
  function showStageLive(){document.getElementById('stageLivePanel').hidden=false;const item=model.backgrounds[selected];document.getElementById('stageLiveX').value=previewStarts[selected]?.[0]??item?.start[0]??0;document.getElementById('stageLiveDelta').value=item?.delta[0]??1;document.getElementById('stageLivePanel').scrollIntoView?.({block:'center'});document.getElementById('stageLiveLaunch').focus?.({preventScroll:true})}
  function renderStageLive(status){if(typeof stageTimeUi!=='undefined')stageTimeUi.live(status);const ready=status.state==='ready',live=['starting','ready','cleanup-pending'].includes(status.state);document.getElementById('stageLiveStatus').textContent=(ready?'Live acknowledged':status.state==='terminal'?'Live revoked — Reload required':status.state==='starting'?'Launching disposable Live game…':'Canvas only')+(status.readback?(ready?' · start X ':' · last Live ack start X ')+status.readback.startX+' · delta X '+status.readback.deltaX+' · round '+status.readback.round+' game tick '+status.readback.tick:'')+(status.reason?' · '+status.reason:'');document.getElementById('stageLiveLaunch').disabled=live;document.getElementById('stageLiveApply').disabled=!ready;document.getElementById('stageLiveRestore').disabled=!ready;document.getElementById('stageLiveStop').disabled=!live;}
  document.getElementById('createStageVariant').onclick=()=>post('createStageVariant');
  ;(${require('./stage_capture_view').client.toString()})(data.generation,type=>post(type));
  function renderStageRebuild(status){const panel=document.getElementById('stageRebuildPanel'),node=document.getElementById('stageRebuildStatus');panel.hidden=false;node.textContent=(status.state==='ready'?'Full-stage engine preview running':status.state==='starting'?'Preparing full-stage engine preview…':status.state==='cleanup-pending'?'Preview cleanup needs attention':'Full-stage engine preview stopped')+(status.readback?' · camera '+status.readback.x+', '+status.readback.y+' · zoom '+status.readback.zoom+' · reference tick '+status.referenceTick+' / restarted runtime tick '+status.runtimeStageTick:'')+(status.runtimeContent?' · '+status.runtimeContent.controllers+' BGCtrl / '+status.runtimeContent.attachedCharacters+' declared actors':'')+(status.reason?' · '+status.reason:'');document.getElementById('stageRebuild').disabled=status.state==='starting';document.getElementById('stageRebuildStop').disabled=!['starting','ready','cleanup-pending'].includes(status.state);}
  document.getElementById('stageRebuild').onclick=()=>{renderStageRebuild({state:'starting'});document.getElementById('stageRebuildPanel').scrollIntoView?.({block:'nearest'});document.getElementById('stageRebuildStatus').focus({preventScroll:true});post('stageRebuild',{pose:{x:Number(cameraX.value),y:Number(cameraY.value),zoom:Number(cameraZoom.value),tick:Number(document.getElementById('timeline').value)},hasDrafts:Boolean(floorState?.preview||seamState?.preview||depthEditor.dirty()||previewStarts.some((start,index)=>start.some((value,axis)=>value!==model.backgrounds[index].start[axis])))})};document.getElementById('stageRebuildStop').onclick=()=>post('stageRebuildStop');window.addEventListener('message',event=>{if(event.data?.type==='stageRebuildState'&&event.data.generation===data.generation)renderStageRebuild(event.data.status);});
  document.getElementById('stageLive').onclick=showStageLive;document.getElementById('stageLiveLaunch').onclick=()=>{renderStageLive({state:'starting'});post('stageLiveLaunch')};document.getElementById('stageLiveApply').onclick=()=>{const startX=Number(document.getElementById('stageLiveX').value),deltaX=Number(document.getElementById('stageLiveDelta').value);if(!Number.isFinite(startX)||Math.abs(startX)>1000000||!Number.isFinite(deltaX)||Math.abs(deltaX)>100){document.getElementById('stageLiveStatus').textContent='Unsupported Live values. Start X must be within ±1,000,000 and delta X within ±100.';return}document.getElementById('stageLiveApply').disabled=true;post('stageLiveApply',{startX,deltaX})};document.getElementById('stageLiveRestore').onclick=()=>post('stageLiveRestore');document.getElementById('stageLiveStop').onclick=()=>{if(typeof stageTimeUi!=='undefined')stageTimeUi.live({state:'closed',reason:'Stopping Live preview.'});post('stageLiveStop')};window.addEventListener('message',event=>{if(event.data?.type==='stageLiveState'&&event.data.generation===data.generation)renderStageLive(event.data.status)});
  function revealSeamAlignment(id='seamReference'){document.getElementById('seamAlignmentPanel').scrollIntoView?.({block:'center',behavior:'auto'});document.getElementById(id).focus?.({preventScroll:true})}
  function cancelSeamAlignment(){if(seamState){if(!seamState.referenceWasLocked)locked.delete(seamState.reference);if(floorState?.plan===seamState.plan)floorState=null}seamState=null;seamPicking='';document.getElementById('seamAlignmentPanel').hidden=true;document.getElementById('seamPreview').disabled=true;document.getElementById('seamApply').disabled=true;list();render()}
  function seamAnchorFields(which,anchor){document.getElementById('seam'+which+'Row').value=anchor.v;document.getElementById('seam'+which+'X').value=anchor.u;document.getElementById('seam'+which+'Tile').value=anchor.tile}
  function defaultSeamAnchor(index){const item=model.backgrounds[index],sprite=art(item).info;if(!sprite)return{u:0,v:0,tile:0};return{u:sprite.width/2,v:Math.max(0,Math.min(sprite.height,(model.stageInfo.zOffset-item.start[1])/item.scaleStart[1]+sprite.axisY)),tile:0}}
  function seamSummary(plan){if(!plan.supported)return plan.reason;const n=x=>Math.round(x*1000000)/1000000,pair=x=>x.map(n).join(', ');return 'At-reference position gap (X, Y): '+pair(plan.before.referenceGap)+' → '+pair(plan.after.referenceGap)+'. Horizontal sweep drift: '+n(plan.before.horizontalDrift)+' → '+n(plan.after.horizontalDrift)+'. Vertical sweep drift: '+n(plan.before.verticalDrift)+' → '+n(plan.after.verticalDrift)+'. Target start = '+pair(plan.start)+'; delta = '+pair(plan.delta)+'. '+(plan.widthFit?'Pair B position gap: '+pair(plan.secondBefore.referenceGap)+' → '+pair(plan.secondAfter.referenceGap)+'. Pair B horizontal drift: '+n(plan.secondBefore.horizontalDrift)+' → '+n(plan.secondAfter.horizontalDrift)+'. '+plan.propertyChanges.map(change=>change.key+' '+pair(change.original)+' → '+pair(change.value)).join('; ')+'. Residual '+n(plan.residual)+' local units. ':'')+plan.note+(plan.changed?'':' Already matched; no source write needed.')}
  function measureSeamAlignment(reveal=true){if(!seamState)return;const anchor=which=>({u:Number(document.getElementById('seam'+which+'X').value),v:Number(document.getElementById('seam'+which+'Row').value),tile:Number(document.getElementById('seam'+which+'Tile').value)}),target=model.backgrounds[seamState.target],reference=model.backgrounds[seamState.reference];seamState.options={camera:seamState.camera,zoom:seamState.zoom,targetAnchor:anchor('Target'),referenceAnchor:anchor('Reference'),matchPosition:document.getElementById('seamMatchPosition').checked,matchHorizontal:document.getElementById('seamMatchHorizontal').checked,matchVertical:document.getElementById('seamMatchVertical').checked,...(document.getElementById('seamFitWidth').checked?{widthFit:true,targetSecondAnchor:anchor('TargetSecond'),referenceSecondAnchor:anchor('ReferenceSecond')}:{})};seamState.plan=solveSeam(model,target,art(target).info,reference,art(reference).info,seamState.options,solveFloor,solveSeamWidth);floorState=null;document.getElementById('seamAlignmentSummary').textContent=seamSummary(seamState.plan);document.getElementById('seamPreview').disabled=!seamState.plan.supported||!seamState.plan.changed;document.getElementById('seamApply').disabled=true;render();if(reveal!==false)revealSeamAlignment(seamState.plan.supported&&seamState.plan.changed?'seamPreview':'seamAlignmentSummary')}
  function chooseSeamReference(){if(!seamState)return;if(!seamState.referenceWasLocked)locked.delete(seamState.reference);const index=Number(document.getElementById('seamReference').value);if(!Number.isInteger(index)||index===seamState.target||!model.backgrounds[index])return;seamState.reference=index;seamState.referenceWasLocked=locked.has(index);locked.add(index);seamAnchorFields('Reference',defaultSeamAnchor(index));const anchor=defaultSeamAnchor(index);seamAnchorFields('ReferenceSecond',{...anchor,u:Math.min(art(model.backgrounds[index]).info?.width||0,anchor.u+(art(model.backgrounds[index]).info?.width||0)/4)});list();measureSeamAlignment()}
  function pickSeamAnchor(point){if(!seamState)return;const which=seamPicking,index=which.startsWith('Target')?seamState.target:seamState.reference,item=model.backgrounds[index],plan=solveFloor(model,item,art(item).info,{point:[point.x,point.y],camera:[Number(cameraX.value),Number(cameraY.value)],zoom:Number(cameraZoom.value),groundRow:model.stageInfo.zOffset,alignVertical:false});seamPicking='';if(!plan.supported){document.getElementById('seamAlignmentSummary').textContent=plan.reason;revealSeamAlignment('seamAlignmentSummary');return}seamAnchorFields(which,plan.anchor);measureSeamAlignment()}
  document.getElementById('alignSeam').onclick=()=>{cancelFloorAlignment();cancelSeamAlignment();document.getElementById('seamAlignmentPanel').hidden=false;document.getElementById('seamFitWidth').checked=false;document.getElementById('seamSecondPair').hidden=true;if(model.backgrounds.length<2||locked.has(selected)||previewStarts.some((start,index)=>start.some((x,i)=>x!==model.backgrounds[index].start[i]))){document.getElementById('seamAlignmentSummary').textContent='Choose two distinct layers, unlock the target, and apply or discard existing position previews first.';revealSeamAlignment('seamAlignmentSummary');return}const reference=model.backgrounds.findIndex((_,index)=>index!==selected);seamState={target:selected,reference,referenceWasLocked:locked.has(reference),camera:[Number(cameraX.value),Number(cameraY.value)],zoom:Number(cameraZoom.value)};locked.add(reference);const select=document.getElementById('seamReference');select.innerHTML=model.backgrounds.map((item,index)=>index===selected?'':'<option value="'+index+'">'+escapeHtml(item.name)+'</option>').join('');select.value=reference;seamAnchorFields('Target',defaultSeamAnchor(selected));seamAnchorFields('Reference',defaultSeamAnchor(reference));for(const [which,index]of [['Target',selected],['Reference',reference]]){const anchor=defaultSeamAnchor(index);seamAnchorFields(which+'Second',{...anchor,u:Math.min(art(model.backgrounds[index]).info?.width||0,anchor.u+(art(model.backgrounds[index]).info?.width||0)/4)});}list();document.getElementById('seamAlignmentSummary').textContent='Pick or enter an artwork anchor for each layer. Measure to separate position gap from sweep drift. Reference remains locked.';revealSeamAlignment()};document.getElementById('seamReference').onchange=chooseSeamReference;document.getElementById('seamMeasure').onclick=measureSeamAlignment;for(const id of ['seamTargetRow','seamTargetX','seamTargetTile','seamReferenceRow','seamReferenceX','seamReferenceTile','seamTargetSecondRow','seamTargetSecondX','seamTargetSecondTile','seamReferenceSecondRow','seamReferenceSecondX','seamReferenceSecondTile'])document.getElementById(id).oninput=()=>{if(seamState){floorState=null;document.getElementById('seamApply').disabled=true;document.getElementById('seamPreview').disabled=true;render()}};for(const id of ['seamMatchPosition','seamMatchHorizontal','seamMatchVertical'])document.getElementById(id).onchange=measureSeamAlignment;for(const which of ['Target','Reference'])document.getElementById('seamPick'+which).onclick=()=>{if(!seamState)return;seamPicking=which+(document.getElementById('seamFitWidth').checked&&document.getElementById('seamMagnifierPair').value==='2'?'Second':'');floorState=null;document.getElementById('seamApply').disabled=true;render();canvas.scrollIntoView?.({block:'center',behavior:'auto'});canvas.focus()};document.getElementById('seamPreview').onclick=()=>{if(!seamState?.plan?.supported)return;floorState={index:seamState.target,plan:seamState.plan,preview:true};document.getElementById('seamApply').disabled=!seamState.plan.changed;render()};document.getElementById('seamCancel').onclick=cancelSeamAlignment;document.getElementById('seamApply').onclick=()=>{if(!seamState?.plan?.supported||floorState?.plan!==seamState.plan||!floorState.preview)return;const target=model.backgrounds[seamState.target],reference=model.backgrounds[seamState.reference];post('applySeamAlignment',{sectionLine:target.line,name:target.name,referenceLine:reference.line,referenceName:reference.name,...seamState.options})};
  seamInspection=(${require('./stage_seam_inspection_client').createSeamInspection.toString()})({document,container:document.getElementById('seamAlignmentPanel'),state:()=>seamState,view:which=>{if(!seamState)return null;const index=which==='Target'?seamState.target:seamState.reference,item=model.backgrounds[index];return{...art(item),name:item.name};},anchor:(which,pair)=>{const key=which+(pair===2?'Second':'');return{u:Number(document.getElementById('seam'+key+'X').value),v:Number(document.getElementById('seam'+key+'Row').value),tile:Number(document.getElementById('seam'+key+'Tile').value)};},pick:(which,pair,anchor)=>{seamAnchorFields(which+(pair===2?'Second':''),anchor);measureSeamAlignment(false);}});
  document.getElementById('seamFitWidth').onchange=()=>{document.getElementById('seamSecondPair').hidden=!document.getElementById('seamFitWidth').checked;measureSeamAlignment();};
  function revealFloorAlignment(id='floorGroundRow'){document.getElementById('floorAlignmentPanel').scrollIntoView?.({block:'center',behavior:'auto'});document.getElementById(id).focus?.({preventScroll:true})}
  function floorSummary(plan){if(!plan.supported)return plan.reason;const n=x=>Math.round(x*1000000)/1000000;return 'Artwork row '+n(plan.anchor.v)+' / tile '+plan.anchor.tile+'. Horizontal sweep drift: '+n(plan.before.horizontalDrift)+' → '+n(plan.after.horizontalDrift)+' local units. Vertical sweep drift stays '+n(plan.after.verticalDrift)+'. Ground gap at reference camera: '+n(plan.before.referenceGroundGap)+' → '+n(plan.after.referenceGroundGap)+'. Candidate start Y '+plan.candidateY+' (only moved if checked). Proposed start = '+plan.start.join(', ')+'; delta = '+plan.delta.join(', ')+'. '+plan.note+(plan.changed?'':' Already aligned; no source write needed.')}
  function cancelFloorAlignment(){floorState=null;floorPicking=false;document.getElementById('floorAlignmentPanel').hidden=true;document.getElementById('floorPreview').disabled=true;document.getElementById('floorApply').disabled=true;render()}
  function pickFloorAnchor(point,anchor){floorPicking=false;const item=model.backgrounds[selected];if(!item)return;const sprite=art(item).info;if(locked.has(selected)||previewStarts[selected].some((n,i)=>n!==item.start[i])){document.getElementById('floorAlignmentSummary').textContent='Unlock this background and apply or discard its existing position preview before floor alignment.';return;}const options={...(anchor?{anchor}:{point:[point.x,point.y]}),camera:[Number(cameraX.value),Number(cameraY.value)],zoom:Number(cameraZoom.value),groundRow:Number(document.getElementById('floorGroundRow').value),alignVertical:document.getElementById('floorMoveY').checked},plan=solveFloor(model,item,sprite,options);floorState=plan.supported?{index:selected,plan,options:{...options,anchor:plan.anchor,point:undefined},preview:false}:null;document.getElementById('floorAlignmentSummary').textContent=floorSummary(plan);document.getElementById('floorPreview').disabled=!plan.supported||!plan.changed;document.getElementById('floorApply').disabled=true;if(plan.supported){document.getElementById('floorArtworkRow').value=plan.anchor.v;document.getElementById('floorArtworkX').value=plan.anchor.u;document.getElementById('floorArtworkTile').value=plan.anchor.tile}render();revealFloorAlignment(plan.supported&&plan.changed?'floorPreview':'floorAlignmentSummary')}
  function reviseFloorAlignment(){if(!floorState)return;floorState.options.groundRow=Number(document.getElementById('floorGroundRow').value);floorState.options.alignVertical=document.getElementById('floorMoveY').checked;floorState.plan=solveFloor(model,model.backgrounds[floorState.index],art(model.backgrounds[floorState.index]).info,floorState.options);floorState.preview=false;document.getElementById('floorAlignmentSummary').textContent=floorSummary(floorState.plan);document.getElementById('floorPreview').disabled=!floorState.plan.supported||!floorState.plan.changed;document.getElementById('floorApply').disabled=true;render()}
  document.getElementById('alignFloor').onclick=()=>{cancelSeamAlignment();cancelFloorAlignment();document.getElementById('floorAlignmentPanel').hidden=false;floorPicking=true;const item=model.backgrounds[selected],sprite=item&&art(item).info;if(sprite){document.getElementById('floorArtworkRow').value=Math.max(0,Math.min(sprite.height,(Number(document.getElementById('floorGroundRow').value)-Number(cameraY.value)-item.start[1]+Number(cameraY.value)*item.delta[1])/item.scaleStart[1]+sprite.axisY));document.getElementById('floorArtworkX').value=sprite.width/2;document.getElementById('floorArtworkTile').value=0}document.getElementById('floorAlignmentSummary').textContent='Click the selected floor artwork, or enter an artwork row/X and choose Use entered artwork anchor. Delta Y is preserved.';revealFloorAlignment()};document.getElementById('floorUseRow').onclick=()=>pickFloorAnchor(null,{u:Number(document.getElementById('floorArtworkX').value),v:Number(document.getElementById('floorArtworkRow').value),tile:Number(document.getElementById('floorArtworkTile').value)});document.getElementById('floorPick').onclick=()=>{floorPicking=true;floorState=null;document.getElementById('floorPreview').disabled=true;document.getElementById('floorApply').disabled=true;document.getElementById('floorAlignmentSummary').textContent='Click the selected floor artwork to choose its contact row.';render();canvas.scrollIntoView?.({block:'center',behavior:'auto'});canvas.focus()};document.getElementById('floorGroundRow').oninput=document.getElementById('floorMoveY').onchange=reviseFloorAlignment;document.getElementById('floorPreview').onclick=()=>{if(!floorState?.plan.supported)return;floorState.preview=true;document.getElementById('floorApply').disabled=!floorState.plan.changed;render()};document.getElementById('floorCancel').onclick=cancelFloorAlignment;document.getElementById('floorApply').onclick=()=>{if(!floorState?.preview||!floorState.plan.supported||!floorState.plan.changed)return;const item=model.backgrounds[floorState.index],o=floorState.options;post('applyFloorAlignment',{sectionLine:item.line,name:item.name,anchor:o.anchor,camera:o.camera,groundRow:o.groundRow,alignVertical:o.alignVertical,zoom:o.zoom})};
  document.getElementById('stageCode').onclick=()=>post('openStageCode');
  document.getElementById('source').onclick=()=>post('openExactBackground',{selected,reference:globalThis.ikemenNavigationSelection()});document.getElementById('editPreferred').onclick=()=>post('editPreferred',{selected,reference:globalThis.ikemenNavigationSelection()});
  document.getElementById('assetSprite').onclick=()=>{const item=model.backgrounds[selected];if(item&&item.assetSprite)post('openStageSprite',{line:item.line,name:item.name,group:item.assetSprite[0],number:item.assetSprite[1]})};document.getElementById('assetAction').onclick=()=>{const item=model.backgrounds[selected];if(item&&item.actionLine!==null)post('openSource',{line:item.actionLine,navigationSelection:globalThis.ikemenNavigationSelection()})};
  for(const action of ['saveStageAssembly','insertStageAssembly','copyStageLayerProperties'])document.getElementById(action).onclick=()=>post(action);
  document.getElementById('addBg').onclick=()=>post('addBackground');document.getElementById('layeredPsd').onclick=()=>post('openLayeredPsd');document.getElementById('gifVideo').onclick=()=>post('openGifVideo');document.getElementById('pngLayers').onclick=()=>post('createStageFromPngLayers');document.getElementById('duplicateBg').onclick=()=>{const item=model.backgrounds[selected];if(item)post('duplicateBackground',{line:item.line,name:item.name})};document.getElementById('removeBg').onclick=()=>{const item=model.backgrounds[selected];if(item)post('removeBackground',{line:item.line,name:item.name})};document.getElementById('inheritStageProperties').onclick=()=>{const item=model.backgrounds[selected];if(item)post('inheritBackgroundProperties',{line:item.line,name:item.name})};document.getElementById('saveStageComponent').onclick=()=>{const item=model.backgrounds[selected];if(item)post('saveStageComponent',{line:item.line,name:item.name})};document.getElementById('insertStageComponent').onclick=()=>post('insertStageComponent');document.getElementById('manageStageComponents').onclick=()=>post('manageStageComponents');
  function currentStageRigValues(){return{speed:Number(document.getElementById('rigSpeed').value),fineSpeed:Number(document.getElementById('rigFine').value),fastSpeed:Number(document.getElementById('rigFast').value),...(typeof globalThis.ikemenStageCycleLength==='function'?{cycleLength:globalThis.ikemenStageCycleLength()}:{} )}}function syncStageRigAvailability(){const values=currentStageRigValues(),state=stageRigState(values),reason=document.getElementById('stageRigReason');for(const id of ['stageRig','stageRigPanel']){const button=document.getElementById(id);button.disabled=state.disabled;button.title=state.reason;button.setAttribute('aria-description',state.reason)}reason.textContent=state.disabled?state.reason:'';return{state,values}}function launchRig(){const current=syncStageRigAvailability();if(current.state.disabled){document.getElementById(current.state.invalidId)?.focus();return}post('launchStageRig',current.values)}for(const id of ['rigSpeed','rigFine','rigFast'])document.getElementById(id).addEventListener('input',syncStageRigAvailability);document.getElementById('stageRig').onclick=launchRig;document.getElementById('stageRigPanel').onclick=launchRig;globalThis.ikemenStageRigCycleChanged=syncStageRigAvailability;syncStageRigAvailability();
  function stagePointer(e){const rect=canvas.getBoundingClientRect(),rawX=(e.clientX-rect.left)*canvas.width/rect.width,rawY=(e.clientY-rect.top)*canvas.height/rect.height,zoom=Number(cameraZoom.value),anchor=cameraAnchor();return{x:(rawX-anchor[0])/zoom+anchor[0],y:(rawY-anchor[1])/zoom+anchor[1]}}
  let nudge=null;
  const movableStarts=()=>[...selectedSet].filter(index=>!locked.has(index)).map(index=>[index,[...previewStarts[index]]]);
  function finishMove(cancel){
    const gesture=drag||nudge;if(!gesture)return;
    drag=null;nudge=null;canvas.classList.remove('drag');
    if(cancel){for(const [index,start] of gesture.starts)previewStarts[index]=start;inspect();render()}
    else if(gesture.starts.some(([index,start])=>start.some((n,axis)=>previewStarts[index][axis]!==n)))savePreviewDraft();
  }
  canvas.onmousedown=e=>{
    if(e.button!==0)return;finishMove(false);canvas.focus();
    const point=stagePointer(e);if(globalThis.ikemenStageSurfacePick?.(point)){e.preventDefault();return;}if(coverageInspector?.isPicking()){e.preventDefault();const anchor=cameraAnchor(),zoom=Number(cameraZoom.value);coverageInspector.pick(anchor[1]+(point.y-anchor[1])*zoom);return;}if(seamPicking){pickSeamAnchor(point);return}if(floorPicking){pickFloorAnchor(point);return}
    const hit=(${require('./stage_canvas_hit').stageCanvasHit.toString()})(bounds,model.backgrounds,point,pointInsideWindow);
    if(!Number.isInteger(hit))return;
    if(!selectedSet.has(hit)||selectedSet.size===1||e.ctrlKey||e.metaKey||e.shiftKey)chooseBackground(hit,e);
    if(!selectedSet.has(hit)||locked.has(hit))return;
    const starts=movableStarts();if(!starts.length)return;
    const item=model.backgrounds[hit],asset=art(item),motion=motionFrame(),anchor=cameraAnchor(),zoom=Number(cameraZoom.value),input=(${require('./stage_drag_projection').stageDragProjection.toString()})(bgProjection,model,item,asset.info,projectionCamera(),{allowRaster:true,start:previewStarts[hit],motionRow:motion.supported?motion.rows[hit]:undefined,motionRows:motion.supported?motion.rows:undefined},{x:anchor[0]+(point.x-anchor[0])*zoom,y:anchor[1]+(point.y-anchor[1])*zoom});if(!input.supported){vscode.postMessage({type:'notice',message:input.reason});document.getElementById('projectionStatus').textContent=input.reason;return}drag={x:e.clientX,y:e.clientY,starts,input,anchor:starts.find(([index])=>index===hit)[1]};canvas.classList.add('drag')
  };
  canvas.onkeydown=e=>{
    if(e.key==='Escape'&&(drag||nudge)){e.preventDefault();finishMove(true);return}
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();if(!e.repeat)stepPreview(e.shiftKey||e.key.toLowerCase()==='y');return}
    const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(!delta||drag)return;e.preventDefault();
    if(nudge&&nudge.key!==e.key)finishMove(false);
    if(!nudge){if(e.repeat)return;const starts=movableStarts();if(!starts.length)return;nudge={key:e.key,starts};cancelSeamAlignment();cancelFloorAlignment()}
    const amount=Math.max(1,Number(document.getElementById('stageSnap')?.value)||0)*(e.shiftKey?10:1);
    const anchor=previewStarts[nudge.starts.find(([index])=>index===selected)?.[0]??nudge.starts[0][0]];
    const shift=delta.map((direction,axis)=>direction?snapped(anchor[axis]+direction*amount)-anchor[axis]:0);
    for(const [index] of nudge.starts)previewStarts[index]=previewStarts[index].map((v,i)=>v+shift[i]);
    inspect();render()
  };
  canvas.onkeyup=e=>{if(nudge?.key===e.key)finishMove(false)};
  canvas.onblur=()=>{if(nudge)finishMove(false)};
  window.addEventListener('blur',()=>finishMove(true));
  window.onmousemove=e=>{
    if(!drag)return;if(e.buttons===0){finishMove(true);return}
    const rect=canvas.getBoundingClientRect(),dx=(e.clientX-drag.x)*canvas.width/rect.width,dy=(e.clientY-drag.y)*canvas.height/rect.height;
    if(!dx&&!dy&&!drag.moved)return;
    if(!drag.moved){cancelSeamAlignment();cancelFloorAlignment();drag.moved=true}
    const shift=drag.input.shift(dx,dy).map((distance,axis)=>distance?snapped(drag.anchor[axis]+distance)-drag.anchor[axis]:0);
    for(const [index,start] of drag.starts)previewStarts[index]=[start[0]+shift[0],start[1]+shift[1]];
    inspect();render()
  };
  window.onmouseup=e=>{if(drag&&e.button===0)finishMove(false)};
  viewport.onwheel=e=>{e.preventDefault();viewScale=Math.max(.1,Math.min(6,viewScale*(e.deltaY<0?1.1:.9)));transform()};
  document.getElementById('backgrounds').addEventListener('change',saveView);document.getElementById('backgrounds').addEventListener('click',event=>{if(event.target.closest('[data-lock]'))setTimeout(saveView,0)},true);
  document.addEventListener('keydown',event=>{if(event.target.closest('input,select,textarea,button,[contenteditable=true]')||!selectedSet.size)return;if(event.key==='h'||event.key==='H'){event.preventDefault();const hide=[...selectedSet].some(index=>!model.backgrounds[index].hidden);for(const index of selectedSet)model.backgrounds[index].hidden=hide;saveView();list();render()}else if(event.key==='l'||event.key==='L'){event.preventDefault();const shouldLock=[...selectedSet].some(index=>!locked.has(index));for(const index of selectedSet)shouldLock?locked.add(index):locked.delete(index);saveView();list();inspect();render()}});
  for(const id of ['backgroundFilter','backgroundKind','backgroundView'])document.getElementById(id).addEventListener(id==='backgroundFilter'?'input':'change',list);
  document.addEventListener('click',dismissBackgroundContextFromPointer);
  document.addEventListener('keydown',event=>{const compareOpen=document.getElementById('comparePanel').classList.contains('open');if(compareOpen&&event.key==='Tab'){event.preventDefault();document.getElementById('closeCompare').focus();return}if(event.key!=='Escape')return;if(compareOpen){event.preventDefault();closeCompare()}else if(!document.getElementById('backgroundContext').hidden){event.preventDefault();closeBackgroundContext(true)}});
  window.onresize=transform;saveView();list();inspect();setTimeout(()=>{
    fit();
    const state=(${require('./stage_camera_remount').stageCameraRemountState.toString()})(data,savedView,{x:[Number(cameraX.min),Number(cameraX.max)],y:[Number(cameraY.min),Number(cameraY.max)],zoom:[Number(cameraZoom.min),Number(cameraZoom.max)]});
    if(state&&(${require('./stage_camera_shots').validCameraState.toString().replace("require('./stage_hud_safe_area').validHudInsets", '('+require('./stage_hud_safe_area').validHudInsets.toString()+')')})(state)){
      setShot(state);viewScale=state.viewScale;panX=state.panX;panY=state.panY;transform();
    }
    restoreCameraPending=false;rememberCamera();
  },20);
  </script></body></html>`;
  return page
    .replace('</style>', '.viewer-quick{margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--line)}.viewer-quick-actions{display:flex;flex-wrap:wrap;gap:3px;overflow:visible}.viewer-quick-actions>button{box-sizing:border-box;width:28px;height:27px;padding:0;display:grid;place-items:center}.viewer-selection-nav{display:flex;align-items:center;gap:4px;margin-top:6px}.viewer-selection-nav input{flex:1;min-width:0;padding:0}.viewer-selection-nav button{width:28px;height:28px;padding:0}.viewer-selection-readout{margin-top:4px}.viewer-specialty{margin-top:7px}.viewer-specialty>summary{cursor:pointer}.viewer-specialty>div{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}.viewer-specialty [hidden]{display:none}.viewer-specialty label{display:flex;align-items:center;gap:5px}#stageDirectSelect{width:100%;margin-top:5px}#stageNavCollection{gap:4px;margin-top:5px}.stage-nav-tabs{display:flex;flex-wrap:wrap;overflow:visible}.stage-nav-list{display:grid;grid-template-columns:1fr}.stage-nav-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(92px,1fr))}#stageNavCollection button{min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}</style>')
    .replace('<aside class="side left"><h2>Background stack</h2>', '<aside class="side left"><section class="viewer-quick" aria-label="Stage quick access"><div id="stageQuickActions" class="viewer-quick-actions"></div><div class="viewer-selection-nav"><button id="stagePrevious" aria-describedby="stageSelectionReadout" title="Previous background">◀</button><input id="stageBackgroundScroll" type="range" min="0" value="0" step="1" aria-label="Selected stage background" aria-describedby="stageSelectionReadout"><button id="stageNext" aria-describedby="stageSelectionReadout" title="Next background">▶</button></div><select id="stageDirectSelect" aria-label="Choose stage background" aria-describedby="stageSelectionReadout"></select><div id="stageSelectionReadout" class="small viewer-selection-readout" role="status" aria-live="polite"></div><details><summary>Background navigation</summary><div class="guide" role="group" aria-label="Background navigation layout"><button data-stage-nav-mode="tabs" aria-pressed="true">Tabs</button><button data-stage-nav-mode="list" aria-pressed="false" tabindex="-1">List</button><button data-stage-nav-mode="cards" aria-pressed="false" tabindex="-1">Cards</button></div><div id="stageNavCollection" class="stage-nav-tabs" role="listbox" aria-label="Stage backgrounds" aria-describedby="stageSelectionReadout"></div></details><details class="viewer-specialty"><summary id="stageCameraTools">Stage camera and comparison…</summary><div id="stageSpecialtyControls"></div><p id="stageCaptureNotice" class="small" role="status"></p><details><summary>Fighter readability</summary><label>Silhouette scale <select id="fighterSize"><option value="off">Off</option><option value="small">Small</option><option value="standard">Standard</option><option value="giant">Giant</option></select></label><label>P1 swatch <input id="fighterOne" type="color" value="#dedede"></label><label>P2 swatch <input id="fighterTwo" type="color" value="#503c74"></label><label><input type="checkbox" id="dimFront"> Dim foreground</label><label><input type="checkbox" id="grayStage"> Grayscale preview</label><small>Silhouettes use the fighter start positions. Saved camera shots remember these preview settings.</small></details><details><summary>HUD safe area (approximation)</summary><label><input type="checkbox" id="hudSafeEnabled"> Show editor HUD safe area</label><label>Left inset % <input type="number" min="0" max="45" step="1" id="hudInsetleft" value="5" aria-label="HUD left inset percent"></label><label>Top inset % <input type="number" min="0" max="45" step="1" id="hudInsettop" value="5" aria-label="HUD top inset percent"></label><label>Right inset % <input type="number" min="0" max="45" step="1" id="hudInsetright" value="5" aria-label="HUD right inset percent"></label><label>Bottom inset % <input type="number" min="0" max="45" step="1" id="hudInsetbottom" value="10" aria-label="HUD bottom inset percent"></label><small id="hudSafeReason">Editor-defined screen-space approximation. Actual motif/lifebar/HUD layout is not loaded.</small></details></details></section><h2>Background stack</h2>')
    .replace('</p></details><details><summary><b>Stage Rig controls', `</p>${workflowHtml(workflowFor('stage', { localCoord: payload.model.localCoord, hasSff: Boolean(payload.sffPath), sffError: payload.sffError, backgrounds: payload.model.backgrounds.length, issues: payload.issues }))}</details>${taskRecipesHtml('stage', payload.experience)}${advancedActionBarHtml('stage', payload.experience)}<details><summary><b>Stage Rig controls`)
    .replace('</script></body>', `${require('./stage_navigation').clientScript()}${stageHistoryClientScript()}${workflowClientScript()}${stageQuickControlsClientScript()}${visualHistory.controlsClientScript()}</script><script>${require('./shared_workspace_header').clientScript()}</script><script>if(!data.candidateMode){(${require('./stage_candidate_canvas').installStageCandidateCanvas.toString()})({window,document,post:message=>vscode.postMessage(message),drafts:()=>Boolean(floorState?.preview||seamState?.preview||depthEditor.dirty()||previewStarts.some((start,index)=>start.some((value,axis)=>value!==model.backgrounds[index].start[axis]))) });stageState=(${require('./stage_state_handshake').createStageStateClient.toString()})({window,document,data,post,getSelection:()=>({index:selected})});}</script>${require('./stage_companion_client').clientScript()}</body>`);
}

function liveDocument(filename) { const key=file=>process.platform==='win32'?path.resolve(file).toLowerCase():path.resolve(file);return (vscode.workspace?.textDocuments || []).find(document => !document.isClosed && key(document.fileName) === key(filename)) || null; }
function liveStageCapture(owner) {
  if(owner?.invalidated||owner?.disposed)return null;
  const item = findBackground(owner.payload, backgroundReference(owner.payload, owner.selected || 0)), document = liveDocument(owner.filename), text = document ? document.getText() : fs.readFileSync(owner.filename, 'utf8');
  if (!item || hash(text) !== owner.payload.sourceHash) return null;
  return { reference: backgroundReference(owner.payload, owner.selected || 0), filename: owner.filename, uri: document?.uri?.toString?.() || vscode.Uri.file(owner.filename).toString(), version: String(document?.version ?? hash(text)), fingerprint: hash(text), line: item.line };
}
function activeStageCompanion(owner,requireSelection=true,services={}){const currentOwner=services.currentOwner||((panel)=>panelOwners.get(panel)),browserService=services.browserService||visualBrowserService;if(!owner?.visualBrowserRegistration||!owner.visualBrowserOwnerKey||currentOwner(owner.panel)!==owner||owner.disposed)return false;const snapshot=browserService.tryCurrent?.()?.snapshot?.('stage',owner.visualBrowserOwnerKey),model=snapshot?.model;return Boolean(snapshot?.panel?.active&&!snapshot.panel.disposed&&model?.owner?.key===owner.visualBrowserOwnerKey&&model.generation===owner.generation&&model.binding===owner.backgroundBrowser?.snapshot?.().binding&&(!requireSelection||model.stageSelected===owner.selected));}
function stageAuthority(owner, requireSelection=true){const context=owner.contextModel?.snapshot?.(),document=liveDocument(owner.filename),text=document?document.getText():fs.readFileSync(owner.filename,'utf8'),capture=requireSelection?liveStageCapture(owner):null,expectedSelection=stageSelection(owner);if(owner.disposed||!(owner.panel.active||activeStageCompanion(owner))||!context||context.activeSurfaceId!=='stage.workspace'||requireSelection&&(!capture||JSON.stringify(context.selection)!==JSON.stringify(expectedSelection))||!requireSelection&&context.selection!==null&&JSON.stringify(context.selection)!==JSON.stringify(expectedSelection))return null;return{generation:owner.generation,uri:document?.uri?.toString?.()||vscode.Uri.file(owner.filename).toString(),version:String(document?.version??hash(text)),fingerprint:hash(text),reference:capture?.reference||null,contextId:context.identity,contextRevision:context.revision,selectionRevision:context.selectionRevision};}
function assertStageAuthority(owner,authority,requireSelection=true){const fresh=stageAuthority(owner,requireSelection);if(!fresh||JSON.stringify(fresh)!==JSON.stringify(authority)){const context=owner.contextModel?.snapshot?.(),document=liveDocument(owner.filename),changed=fresh?Object.keys({...authority,...fresh}).filter(key=>JSON.stringify(authority?.[key])!==JSON.stringify(fresh[key])):['authority unavailable'];if(process.env.IKEMAKER_STAGE_AUTHORITY_DEBUG==='1')try{const file=path.join(require('node:os').tmpdir(),'ikemaker-stage-authority-diagnostics.jsonl');if(!fs.existsSync(file)||fs.statSync(file).size<262144)fs.appendFileSync(file,JSON.stringify({time:new Date().toISOString(),pid:process.pid,filename:owner.filename,requireSelection,changed,expected:authority,fresh,owner:{generation:owner.generation,disposed:owner.disposed,invalidated:owner.invalidated,active:owner.panel?.active,selected:owner.selected,selectedIndices:owner.selectedIndices},document:document?{fileName:document.fileName,version:document.version,isClosed:document.isClosed,isDirty:document.isDirty}:null,context:context?{identity:context.identity,revision:context.revision,selectionRevision:context.selectionRevision,activeSurfaceId:context.activeSurfaceId,selection:context.selection}:null})+'\n');}catch{}throw new Error('The active stage source or selected background changed before the operation completed. Nothing was changed. ('+changed.join(', ')+')');}return fresh;}
function stageBrowserMutationAuthority(owner,reference){
  const text=liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8'),authority={generation:owner.generation,filename:path.resolve(owner.filename),fingerprint:hash(text),reference};
  browserMutationAuthorities.add(authority);return authority;
}
function assertStageBrowserMutationAuthority(owner,authority){
  const text=liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8');
  if(!browserMutationAuthorities.has(authority)||owner.disposed||panelOwners.get(owner.panel)!==owner||owner.generation!==authority.generation||path.resolve(owner.filename)!==authority.filename||hash(text)!==authority.fingerprint||hash(text)!==owner.payload.sourceHash||!findBackground(stagePayload(owner.filename,owner.payload.experience,text),authority.reference))throw new Error('The Stage source or contextual background changed before the operation completed. Nothing was changed.');
  return authority;
}
async function handleStageLive(owner,message){
 const state=status=>{if(!owner.disposed)owner.panel.webview.postMessage({type:'stageLiveState',generation:owner.generation,status})};
 try{
  if(message.type==='stageLiveStop'){await owner.livePilot?.stop();return;}
  if(message.type==='stageLiveRestore'){if(!owner.livePilot)throw Error('Launch a disposable Live snapshot first.');return await owner.livePilot.restore();}
  if(message.type==='stageLiveApply'){if(!owner.livePilot)throw Error('Launch a disposable Live snapshot first.');return await owner.livePilot.update(message.startX,message.deltaX);}
  if(owner.busy)throw Error('Wait for the current Stage operation.');if(process.platform!=='win32'||vscode.workspace.isTrusted!==true)throw Error('Live preview requires a trusted local Windows workspace.');
  if(owner.rebuildRig?.directory)throw Error('Stop the existing rebuilt preview before launching a Live snapshot.');if(owner.livePilot?.directory)throw Error('Stop the existing Live preview before launching another.');const authority=stageAuthority(owner,true);if(!authority)throw Error('Choose one current Stage background.');const {StageLiveRig,eligibility}=require('./stage_live_rig'),sourceText=liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8'),reason=eligibility(owner.payload.model,owner.selected);if(reason)throw Error(reason);if(hash(sourceText)!==owner.payload.sourceHash)throw Error('Stage source changed. Reload this workspace before Live launch.');const sffPath=owner.payload.sffPath;if(!sffPath||owner.payload.sffError)throw Error('Assign a readable Stage SFF first.');const sffHash=hash(fs.readFileSync(sffPath)),diskHash=hash(fs.readFileSync(owner.filename));
  const answer=await vscode.window.showWarningMessage('Launch a disposable Live Stage preview game?',{modal:true,detail:'A separate temporary runtime will be copied from the exact pinned engine. It launches visibly and supports only this selected BG start X and delta X. It does not save project files. Stop closes this owned preview game. Native source changes still require Save DEF for ordinary gameplay.'},'Launch Live Snapshot');if(answer!=='Launch Live Snapshot'){state({state:'closed',reason:'Live launch cancelled. Canvas is unchanged.'});return;}
  assertStageAuthority(owner,authority,true);let executable='';try{const root=gameRoot(owner.filename),configured=vscode.workspace.getConfiguration('ikemenZss',vscode.Uri.file(owner.filename)).get('ikemenPath','');const candidate=require('./engine_runtime').resolve(root,configured,owner.filename);if(fs.existsSync(candidate)){require('./stage_preview_runtime').selectRuntime(candidate);executable=candidate;}}catch{}
  if(!executable){const picked=await vscode.window.showOpenDialog({title:'Choose reviewed exact IKEMEN runtime (6a093924 or fb269c9) for disposable Live preview',canSelectMany:false,filters:{'IKEMEN Windows executable':['exe']}});if(!picked?.length){state({state:'closed',reason:'Pinned runtime selection cancelled. Canvas is unchanged.'});return;}executable=picked[0].fsPath;}
  assertStageAuthority(owner,authority,true);const generation=owner.generation,pilot=new StageLiveRig({isCurrent:()=>{try{assertStageAuthority(owner,authority,true);return !owner.disposed&&owner.livePilot===pilot&&hash(fs.readFileSync(owner.filename))===diskHash&&hash(fs.readFileSync(sffPath))===sffHash;}catch{return false;}},onState:status=>{if(owner.livePilot===pilot&&owner.generation===generation)state(status)}});owner.livePilot=pilot;await pilot.start({executable,filename:owner.filename,sourceText,sffPath,selected:owner.selected});
 }catch(error){state({...owner.livePilot?.status?.()||{state:'closed'},reason:error.message});await vscode.window.showInformationMessage('Stage Live preview: '+error.message);}
}
async function stagePreviewExecutable(owner){
 const runtimes=require('./stage_preview_runtime');try{const root=gameRoot(owner.filename),configured=vscode.workspace.getConfiguration('ikemenZss',vscode.Uri.file(owner.filename)).get('ikemenPath',''),candidate=require('./engine_runtime').resolve(root,configured,owner.filename);if(fs.existsSync(candidate)){runtimes.selectRuntime(candidate);return candidate;}}catch{}
 const chosen=await vscode.window.showOpenDialog({title:'Choose reviewed exact IKEMEN runtime (6a093924 or fb269c9) for disposable Stage rebuild',canSelectMany:false,filters:{'IKEMEN Windows executable':['exe']}});if(!chosen?.length)return;const filename=chosen[0].fsPath;runtimes.selectRuntime(filename);return filename;
}
async function handleStageRebuild(owner,message){
 const state=status=>{status=workflow.normalizeRebuildState(status);owner.rebuildState=status;if(status.state!=='ready'){owner.engineFrames=[];owner.engineFrameRig=null;}if(!owner.disposed)Promise.resolve(owner.panel.webview.postMessage({type:'stageRebuildState',generation:owner.generation,status})).catch(()=>{});},workflow=require('./stage_rebuild_workflow');
 const env={state,captures:(rig,frames)=>require('./stage_capture_view').publish(owner,rig,frames),info:text=>vscode.window.showInformationMessage(text),error:text=>vscode.window.showErrorMessage(text),trusted:()=>process.platform==='win32'&&vscode.workspace.isTrusted===true,capture:()=>stageAuthority(owner,false),assertCurrent:authority=>assertStageAuthority(owner,authority,false),root:()=>gameRoot(owner.filename),read:()=>liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8'),documents:()=>vscode.workspace.textDocuments.filter(document=>!document.isClosed&&document.uri.scheme==='file').map(document=>({filename:document.fileName,text:document.getText()})),confirm:(title,detail,answer)=>vscode.window.showWarningMessage(title,{modal:true,detail},answer),executable:()=>stagePreviewExecutable(owner),onBusy:()=>publishStageOperationState(owner)};
 if(message.type==='stageRebuildStop')return workflow.stopStageRebuild(owner,env);
 if(message.hasDrafts||stageBackgroundPreviewDirty(owner)||owner.depthPreviewDirty){state({...((owner.rebuildRig?.directory&&(owner.rebuildState||owner.rebuildRig.status?.()))||{state:'closed'}),reason:'Apply or cancel the local position/floor/seam/depth preview before rebuilding authored source. Existing preview and Canvas remain unchanged.'});return false;}
 return workflow.reviewStageRebuild(owner,message.pose,env);
}
function stageCandidateCanvas(owner){
 if(owner.candidateCanvas)return owner.candidateCanvas;
 const service=require('./stage_candidate_canvas');
 owner.candidateCanvas=service.createStageCandidateCanvas(owner,{
  read:()=>liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8'),
  post:message=>owner.panel.webview.postMessage(message),
  refuse:text=>vscode.window.showInformationMessage(text),
  build:async candidate=>{
   const payload=stagePayload(candidate.filename,owner.payload.experience,candidate.text);payload.generation=owner.generation;payload.candidateMode=true;payload.selected=candidate.layerIndices[0]??0;payload.selectedIndices=[...candidate.layerIndices];payload.selectionAnchor=payload.selected;payload.cameraState=owner.cameraState;payload.backgroundBrowser=stageBackgroundBrowser(payload).snapshot();
   const nonce=/nonce="([^"]+)"/.exec(owner.panel.webview.html)?.[1];
   return service.stageCandidateFrameHtml(stageHtml(payload),candidate,nonce);
  }
 });return owner.candidateCanvas;
}
async function reviewStageVariant(owner){
 if(owner.busy)return false;const filename=owner.filename,generation=owner.generation;owner.busy++;let document;try{document=await require('./stage_variant_native_transaction').prepareNativeStageVariant(vscode,owner,()=>{if(owner.disposed||owner.filename!==filename||owner.generation!==generation||!owner.panel.active)throw Error('Stage owner changed while preparing variant review.');});}finally{owner.busy=Math.max(0,owner.busy-1);}
 return require('./stage_variant_workflow').runStageVariantWorkflow(owner,{
  api:vscode,capture:()=>stageAuthority(owner,false),assertCurrent:authority=>assertStageAuthority(owner,authority,false),read:()=>liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8'),
  previewCandidate:candidate=>stageCandidateCanvas(owner).previewCandidate(candidate),clearCandidate:token=>stageCandidateCanvas(owner).clearCandidate(token),
  resolveDependency:(reference,sourceFile)=>resolveAsset(reference,sourceFile),dependencyIsDirty:file=>Boolean(liveDocument(file)?.isDirty),
  applyVariant:(plan,authority)=>{if(hash(fs.readFileSync(owner.filename))!==owner.payload.sourceDiskHash)throw Error('Stage disk bytes changed before native variant creation.');return require('./stage_variant_native_transaction').commitNativeStageVariant(vscode,document,plan,{assertCurrent:()=>assertStageAuthority(owner,authority,false),history:owner.history});},
  completeVariant:result=>require('./stage_variant_completion').notifyStageVariantCompletion(owner,result,{readParent:()=>liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8'),currentOwner:()=>panelOwners.get(owner.panel),info:(...args)=>vscode.window.showInformationMessage(...args),openVariant:destination=>vscode.commands.executeCommand('ikemen.stage.openWorkspace',vscode.Uri.file(destination))}),
  refresh:async()=>{await stageDrafts.discard(owner.draftKey);await populate(owner.panel,owner.filename);},onBusy:()=>publishStageOperationState(owner)
 });
}
function publishStageOperationState(owner){
 const panel=owner.panel;if(owner.disposed||!panel?.webview||panelOwners.get(panel)!==owner)return;
 for(const message of [{type:'stageToolbarState',generation:owner.generation,model:stageToolbarModel(owner)},visualHistory.stateMessage(owner.history,owner.generation,owner.busy>0)])try{Promise.resolve(panel.webview.postMessage(message)).catch(()=>{});}catch{}
}
async function reviewSeamAlignment(owner,message,services={}){
 if(owner.busy||!validStageMessage(message,owner.generation))return false;
 const notices=require('./stage_terminal_notices').createStageNotices({info:services.info||(text=>vscode.window.showInformationMessage(text)),error:services.error||(text=>vscode.window.showErrorMessage(text))}),info=notices.info;
 const capture=services.capture||(()=>stageAuthority(owner,true)),assertCurrent=services.assertCurrent||((authority)=>assertStageAuthority(owner,authority,true)),read=services.read||(()=>liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8')),build=services.build||((text)=>stagePayload(owner.filename,owner.payload.experience,text)),assetHash=services.assetHash||(()=>owner.payload.sffPath?hash(fs.readFileSync(owner.payload.sffPath)):''),confirm=services.confirm||((detail)=>vscode.window.showWarningMessage('Apply reviewed layer seam alignment?',{modal:true,detail},'Apply Target Alignment'));
 owner.busy++;
 try{
  const authority=capture(),target=owner.payload.model.backgrounds[owner.selected],references=owner.payload.model.backgrounds.filter(item=>item.line===message.referenceLine&&item.name===message.referenceName);if(!authority||!target||target.line!==message.sectionLine||target.name!==message.name||references.length!==1||target===references[0])return false;
  const reference=references[0];if(owner.previewStarts?.some((start,index)=>start.some((x,i)=>x!==owner.payload.model.backgrounds[index].start[i])))throw Error('Apply or discard existing position previews before seam alignment.');
  const text=read();if(hash(text)!==owner.payload.sourceHash)throw Error('The Stage changed after this preview.');const sffHash=assetHash(),fresh=build(text);if(assetHash()!==sffHash)throw Error('The sprite source changed while preparing alignment.');
  const find=item=>fresh.model.backgrounds.find(x=>x.line===item.line&&x.name===item.name),ft=find(target),fr=find(reference);if(!ft||!fr)throw Error('A seam layer changed.');
  const sprite=item=>{const key=item.sprite?.join(',');if(JSON.stringify(fresh.spriteInfo[key])!==JSON.stringify(owner.payload.spriteInfo[key])||fresh.images[key]!==owner.payload.images[key])throw Error('A selected seam sprite changed after the visible preview.');return fresh.spriteInfo[key];},options={targetAnchor:message.targetAnchor,referenceAnchor:message.referenceAnchor,camera:message.camera,zoom:message.zoom,matchPosition:message.matchPosition,matchHorizontal:message.matchHorizontal,matchVertical:message.matchVertical,...(message.widthFit?{widthFit:true,targetSecondAnchor:message.targetSecondAnchor,referenceSecondAnchor:message.referenceSecondAnchor}:{})},plan=seamAlignment(fresh.model,ft,sprite(ft),fr,sprite(fr),options,undefined,(...args)=>require('./stage_seam_width_fit').fitSeamWidth(...args,require('./stage_parallax_projection'),floorAlignment));if(!plan.supported)throw Error(plan.reason);if(!plan.changed){info('The layer seam is already matched. No source was written.');return false;}
  const displayDistance=value=>Number(value.toFixed(6));
  const detail=`Locked reference BG ${reference.name} remains unchanged. Target BG ${target.name} only.\nReference camera: ${message.camera.join(', ')}; target artwork anchor: ${Object.values(plan.targetAnchor).join(', ')}; reference artwork anchor: ${Object.values(plan.referenceAnchor).join(', ')}.\nPosition gap at reference camera (X,Y): ${plan.before.referenceGap.map(displayDistance).join(', ')} → ${plan.after.referenceGap.map(displayDistance).join(', ')}.\nRelative horizontal sweep drift: ${displayDistance(plan.before.horizontalDrift)} → ${displayDistance(plan.after.horizontalDrift)}; vertical: ${displayDistance(plan.before.verticalDrift)} → ${displayDistance(plan.after.verticalDrift)}.\nTarget start ${target.start.join(', ')} → ${plan.start.join(', ')}; delta ${target.delta.join(', ')} → ${plan.delta.join(', ')}.\n${message.matchVertical?'Explicit vertical-motion match may change delta Y.':'Delta Y is preserved.'} ${plan.widthFit?'Pair B gap '+plan.secondBefore.referenceGap.join(', ')+' → '+plan.secondAfter.referenceGap.join(', ')+'; residual '+plan.residual+' (tolerance '+plan.tolerance+'). Modified authored fields: '+plan.propertyChanges.map(change=>change.key+' '+change.original.join(', ')+' → '+change.value.join(', ')).join('; ')+'. Raster xscale and vertical scale remain unchanged. ':''}One undoable recovery-history transaction. ${plan.note}${liveDocument(owner.filename)?'\nOpen native DEF: applies an UNSAVED native edit. Save DEF to use in game. Native Save may normalize mixed line endings to the editor setting; original disk bytes remain untouched until Save.':''}`;
  if(await confirm(detail)!=='Apply Target Alignment')return false;assertCurrent(authority);if(read()!==text||assetHash()!==sffHash)throw Error('The Stage or sprite source changed during seam review. Nothing was changed.');
  const next=applyFloorAlignment(text,owner.filename,target.line,plan);if(next===text)return false;await(services.apply||((next,authority)=>applyStageMutation(owner,next,'align-stage-layer-seam',authority)))(next,authority);if(services.refresh)await services.refresh();else{await stageDrafts.discard(owner.draftKey);await populate(owner.panel,owner.filename);}info('Reviewed layer seam alignment applied to the target only. Reference unchanged.'+(liveDocument(owner.filename)?' UNSAVED native edit: Save DEF to use in game. Native Save may normalize mixed line endings; original disk bytes are unchanged until Save.':''));return true;
 }catch(error){notices.error('Could not align layer seam: '+error.message);return false;}
 finally{owner.busy=Math.max(0,owner.busy-1);try{(services.onBusy||(()=>publishStageOperationState(owner)))();}finally{notices.flush();}}
}
async function reviewFloorAlignment(owner,message,services={}){
 if(owner.busy||!validStageMessage(message,owner.generation))return false;
 const notices=require('./stage_terminal_notices').createStageNotices({info:services.info||(text=>vscode.window.showInformationMessage(text)),error:services.error||(text=>vscode.window.showErrorMessage(text))});
 const capture=services.capture||(()=>stageAuthority(owner,true)),assertCurrent=services.assertCurrent||((authority)=>assertStageAuthority(owner,authority,true)),read=services.read||(()=>liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8')),build=services.build||((text)=>stagePayload(owner.filename,owner.payload.experience,text)),assetHash=services.assetHash||(()=>owner.payload.sffPath?hash(fs.readFileSync(owner.payload.sffPath)):''),confirm=services.confirm||((detail)=>vscode.window.showWarningMessage('Apply reviewed floor alignment?',{modal:true,detail},'Apply Alignment')),info=notices.info;
 owner.busy++;
 try{
  const authority=capture(),item=owner.payload.model.backgrounds[owner.selected],reference=backgroundReference(owner.payload,owner.selected);if(!authority||!item||item.line!==message.sectionLine||item.name!==message.name)return false;
  if(owner.previewStarts?.[owner.selected]?.some((n,i)=>n!==item.start[i]))throw Error('Apply or discard the existing position preview before floor alignment.');
  const text=read();if(hash(text)!==owner.payload.sourceHash)throw Error('The Stage changed after this preview.');
  const sffHash=assetHash(),fresh=build(text);if(assetHash()!==sffHash)throw Error('The sprite source changed while preparing alignment.');const target=findBackground(fresh,reference),sprite=target&&fresh.spriteInfo[target.sprite?.join(',')],options={anchor:message.anchor,camera:message.camera,groundRow:message.groundRow,alignVertical:message.alignVertical,zoom:message.zoom},plan=target&&floorAlignment(fresh.model,target,sprite,options);const spriteKey=target?.sprite?.join(',');if(JSON.stringify(sprite)!==JSON.stringify(owner.payload.spriteInfo[spriteKey])||fresh.images[spriteKey]!==owner.payload.images[spriteKey])throw Error('The selected sprite changed after the visible preview. Refresh the Stage.');if(!plan?.supported)throw Error(plan?.reason||'The selected floor changed.');
  if(!plan.changed){info('The selected floor is already aligned. No source was written.');return false;}
  const detail=`BG ${target.name}: start ${target.start.join(', ')} → ${plan.start.join(', ')}; delta ${target.delta.join(', ')} → ${plan.delta.join(', ')}.\nHorizontal camera-sweep foot slip: ${plan.before.horizontalDrift} → ${plan.after.horizontalDrift} local units.\nDelta Y remains ${target.delta[1]}; vertical sweep drift remains ${plan.after.verticalDrift}.\n${message.alignVertical?'Explicit vertical placement: start Y moves the chosen artwork row to the ground at the reference camera only.':'Vertical placement is unchanged.'}\nGround gap at reference camera: ${plan.before.referenceGroundGap} → ${plan.after.referenceGroundGap}.\nOnly this BG start/delta will change in one recovery-history transaction. Estimates assume supported static geometry; verify in IKEMEN.${liveDocument(owner.filename)?'\nOpen native DEF: applies an UNSAVED native edit. Save DEF to use in game. Native Save may normalize mixed line endings to the editor setting; original disk bytes remain untouched until Save.':''}`;
  if(await confirm(detail)!=='Apply Alignment')return false;
  assertCurrent(authority);if(read()!==text||assetHash()!==sffHash)throw Error('The Stage or sprite source changed during review. Nothing was changed.');
  const next=applyFloorAlignment(text,owner.filename,target.line,plan);if(next===text)return false;
  await (services.apply||((next,authority)=>applyStageMutation(owner,next,'align-stage-floor',authority)))(next,authority);
  if(services.refresh)await services.refresh();else{await stageDrafts.discard(owner.draftKey);await populate(owner.panel,owner.filename);}
  info('Reviewed floor alignment applied. Delta Y was preserved.'+(liveDocument(owner.filename)?' UNSAVED native edit: Save DEF to use in game. Native Save may normalize mixed line endings; original disk bytes are unchanged until Save.':''));return true;
 }catch(error){notices.error('Could not align floor: '+error.message);return false;}
 finally{owner.busy=Math.max(0,owner.busy-1);try{(services.onBusy||(()=>publishStageOperationState(owner)))();}finally{notices.flush();}}
}
async function applyStageMutation(owner, next, label, authority=stageAuthority(owner,false)) {
  if(owner.depthPreviewDirty&&label!=='stage-depth')throw Error('Apply or cancel the depth preview before changing Stage source.');
  const browserBound=browserMutationAuthorities.has(authority),selectionBound=Boolean(authority?.reference);if(browserBound)assertStageBrowserMutationAuthority(owner,authority);else assertStageAuthority(owner,authority,selectionBound);
  const document = liveDocument(owner.filename), current = document ? document.getText() : fs.readFileSync(owner.filename, 'utf8');
  if (hash(current) !== owner.payload.sourceHash) throw new Error('The stage source changed after this preview. Refresh and try again.');
  const raw=fs.readFileSync(owner.filename);
  if(!owner.payload.sourceDiskHash||hash(raw)!==owner.payload.sourceDiskHash)throw new Error('The Stage file bytes changed after this preview. Nothing was changed. Refresh before editing.');
  if(document&&!document.isDirty)stageDiskEdit(raw,current,current); // Prove clean-buffer equivalence without equating normalized text with raw bytes.
  owner.history?.prepare(current,next,label);
  if (document) {
    const edit = new vscode.WorkspaceEdit();
    edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(current.length)), next);
    if(browserBound)assertStageBrowserMutationAuthority(owner,authority);else assertStageAuthority(owner,authority,selectionBound);
    if (!await vscode.workspace.applyEdit(edit)) throw new Error('VS Code rejected the stage edit. Nothing was changed.');
    owner.history?.record(current,next,label);
    return { dirty: true, backup: '' };
  }
  const diskNext=stageDiskEdit(raw,current,next),result=transactionalWrite(fs, owner.filename, diskNext, mutationOptions(owner.filename, label, { expectedHash: owner.payload.sourceDiskHash }));
  owner.history?.record(current,diskNext.toString('utf8'),label);
  return result;
}
async function handleStageBrowserClipboardAction(owner,reference,actionId){
  if(owner.busy)return false;const notices=require('./stage_terminal_notices').createStageNotices({info:text=>vscode.window.showInformationMessage(text),error:text=>vscode.window.showErrorMessage(text)});
  const current=()=>liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8');
  const resolveTarget=text=>{const target=findBackground(stagePayload(owner.filename,owner.payload.experience,text),reference);if(!target)throw new Error('The selected background is no longer uniquely identifiable.');return target;};
  try{
    const initial=current(),target=resolveTarget(initial);
    if(actionId==='copy-background'){
      stageBackgroundClipboard.set(stageClipboardModel.capture(initial,target.line,{sourceFile:owner.filename}));
      notices.info(`Copied BG ${target.name} to the in-session IKEMaker BG clipboard.`);return true;
    }
    owner.busy++;await owner.panel.webview.postMessage({type:'stageToolbarState',generation:owner.generation,model:stageToolbarModel(owner)});
    const authority=stageBrowserMutationAuthority(owner,reference);let next,label,success,pendingClipboard=null;
    if(actionId==='cut-background'){
      pendingClipboard=stageClipboardModel.capture(initial,target.line,{sourceFile:owner.filename});
      const answer=await vscode.window.showWarningMessage(`Cut BG ${target.name}?`,{modal:true,detail:'The complete BG section, including its comments and properties, will be placed on the in-session IKEMaker BG clipboard. This is one undoable Stage mutation.'},'Cut Background');if(answer!=='Cut Background')return false;
      assertStageBrowserMutationAuthority(owner,authority);const text=current(),fresh=resolveTarget(text);next=stageClipboardModel.remove(text,fresh.line);label='cut-stage-background';success=`Cut BG ${target.name} to the in-session IKEMaker BG clipboard.`;
    }else if(actionId==='duplicate-background'){
      const answer=await vscode.window.showWarningMessage(`Duplicate BG ${target.name}?`,{modal:true,detail:'A collision-safe copy of the complete BG section will be inserted after it as one undoable Stage mutation.'},'Duplicate Background');if(answer!=='Duplicate Background')return false;
      assertStageBrowserMutationAuthority(owner,authority);const text=current(),fresh=resolveTarget(text),result=stageClipboardModel.duplicate(text,fresh.line);next=result.text;label='duplicate-stage-background';success=`Duplicated BG as ${result.identity}.`;
    }else{
      const clipboard=stageBackgroundClipboard.get();if(!clipboard){notices.info('The in-session IKEMaker BG clipboard is empty. Copy or cut a Stage BG first.');return false;}
      const placement=actionId==='paste-before'?'before':'after',answer=await vscode.window.showWarningMessage(`Paste ${clipboard.sectionName} ${placement} BG ${target.name}?`,{modal:true,detail:'The complete stored BG section will receive a collision-safe name and be inserted as one undoable Stage mutation.'},'Paste Background');if(answer!=='Paste Background')return false;
      assertStageBrowserMutationAuthority(owner,authority);const text=current(),fresh=resolveTarget(text),result=stageClipboardModel.insert(text,fresh.line,clipboard,placement);next=result.text;label=`paste-stage-background-${placement}`;success=`Pasted ${result.identity} ${placement} BG ${target.name}.`;
    }
    await applyStageMutation(owner,next,label,authority);if(pendingClipboard)stageBackgroundClipboard.set(pendingClipboard);await stageDrafts.discard(owner.draftKey);await populate(owner.panel,owner.filename);notices.info(success);return true;
  }catch(error){notices.error(`Stage background clipboard: ${error.message}`);return false;}
  finally{owner.busy=Math.max(0,owner.busy-1);try{publishStageOperationState(owner);}finally{notices.flush();}}
}
async function handleStageLayerNumber(owner,message){
  if(owner.busy||owner.disposed||!(owner.panel.active||activeStageCompanion(owner)))return false;
  const notices=require('./stage_terminal_notices').createStageNotices({info:text=>vscode.window.showInformationMessage(text),error:text=>vscode.window.showErrorMessage(text)});
  try{
    const selected=owner.selected,item=owner.payload?.model?.backgrounds?.[selected];
    if(!item||item.line!==message.line||item.name!==message.name)return false;
    if(stageBackgroundPreviewDirty(owner)||owner.depthPreviewDirty){notices.info('Apply or discard the Stage position/depth preview before changing a native background layer.');return false;}
    const reference=backgroundReference(owner.payload,selected),authority=stageBrowserMutationAuthority(owner,reference),read=()=>liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8');
    assertStageBrowserMutationAuthority(owner,authority);const text=read(),next=require('./stage_layer_stack_model').setNativeLayer(text,item.line,item.name,message.value);if(next===text){notices.info('This background already uses native layer '+message.value+'.');return true;}
    owner.busy++;publishStageOperationState(owner);
    const answer=await vscode.window.showWarningMessage('Change BG '+item.name+' native layer '+item.layer+' to '+message.value+'?',{modal:true,detail:'Only this BG layerno changes. Source section order, BG ids, BGCtrl targets, motion, artwork and position-link settings remain unchanged. Characters may use their own draw layer. An open native Stage DEF receives an unsaved edit; otherwise the shared Stage transaction/history applies.'},'Change Native Layer');if(answer!=='Change Native Layer')return false;
    if(owner.selected!==selected)throw Error('The selected Stage background changed during review. Nothing was changed.');assertStageBrowserMutationAuthority(owner,authority);
    await applyStageMutation(owner,next,'stage-background-layerno',authority);await populate(owner.panel,owner.filename);notices.info('BG '+item.name+' now uses native layer '+message.value+'.');return true;
  }catch(error){notices.error('Could not change the native Stage layer: '+error.message);return false;}
  finally{owner.busy=Math.max(0,owner.busy-1);publishStageOperationState(owner);notices.flush();}
}
async function handleStageBackgroundDrop(owner,message){
  if(owner.busy)return false;const notices=require('./stage_terminal_notices').createStageNotices({info:text=>vscode.window.showInformationMessage(text),error:text=>vscode.window.showErrorMessage(text)});
  try{
    const browser=owner.backgroundBrowser?.snapshot?.();if(!browser||message.binding!==browser.binding)return false;
    const rows=new Map(browser.rows.map(row=>[row.id,row])),sourceRows=[...new Set(message.sourceRowIds)].map(id=>rows.get(id)),targetRow=rows.get(message.targetRowId);
    if(sourceRows.some(row=>!row)||!targetRow||sourceRows.some(row=>row.id===targetRow.id))return false;
    const references=sourceRows.map(row=>backgroundReference(owner.payload,row.ordinal)),targetReference=backgroundReference(owner.payload,targetRow.ordinal);if(references.some(reference=>!reference)||!targetReference)return false;
    const text=liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8');if(hash(text)!==owner.payload.sourceHash)throw new Error('The Stage changed. Refresh the background stack and try the drop again.');
    const targets=references.map(reference=>findBackground(owner.payload,reference)),target=findBackground(owner.payload,targetReference);if(targets.some(item=>!item)||!target)return false;
    owner.busy++;await owner.panel.webview.postMessage({type:'stageToolbarState',generation:owner.generation,model:stageToolbarModel(owner)});const authority=stageBrowserMutationAuthority(owner,targetReference);
    const answer=await vscode.window.showWarningMessage(`Move ${targets.length} Stage background${targets.length===1?'':'s'} ${message.placement} BG ${target.name}?`,{modal:true,detail:'Complete source sections will move together in their current order. Layer numbers stay unchanged; this changes draw order only where IKEMEN uses source order within a layer. The move is one undoable Stage mutation.'},'Move Backgrounds');if(answer!=='Move Backgrounds')return false;
    assertStageBrowserMutationAuthority(owner,authority);const freshText=liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8'),freshPayload=stagePayload(owner.filename,owner.payload.experience,freshText),freshSources=references.map(reference=>findBackground(freshPayload,reference)),freshTarget=findBackground(freshPayload,targetReference);if(freshSources.some(item=>!item)||!freshTarget)throw new Error('One of the dragged Stage backgrounds changed before the move. Nothing was changed.');
    const next=stageClipboardModel.reorder(freshText,freshSources.map(item=>item.line),freshTarget.line,message.placement);await applyStageMutation(owner,next,'reorder-stage-backgrounds',authority);await stageDrafts.discard(owner.draftKey);await populate(owner.panel,owner.filename);notices.info(`Moved ${freshSources.length} Stage background${freshSources.length===1?'':'s'} ${message.placement} BG ${freshTarget.name}.`);return true;
  }catch(error){notices.error(`Could not reorder Stage backgrounds: ${error.message}`);return false;}
  finally{owner.busy=Math.max(0,owner.busy-1);try{publishStageOperationState(owner);}finally{notices.flush();}}
}
async function handleStageAudio(owner,message){
 const host=require('./stage_audio_host'),base={api:vscode,root:gameRoot(owner.filename),readText:file=>liveDocument(file)?.getText()??fs.readFileSync(file,'utf8'),resolveAsset,capture:()=>stageAuthority(owner,false),assert:a=>assertStageAuthority(owner,a,false),post:m=>owner.panel.webview.postMessage(m),openDocument:()=>stageNativeDocument(owner),apply:(next,a)=>applyStageMutation(owner,next,'stage-music',a),refresh:()=>populate(owner.panel,owner.filename)};
 if(!['choose','project','sounds','apply','waveform'].includes(message.operation))return host.handle(owner,message,base);
 if(owner.busy||owner.disposed||!owner.panel.active)return false;owner.busy++;let session;
 try{session=await stageModalAuthoringSession(owner);return await host.handle(owner,message,{...base,api:require('./stage_native_authoring_lease').stageModalApi(vscode,session),busyOwned:true,readText:file=>path.resolve(file).toLowerCase()===path.resolve(owner.filename).toLowerCase()?session.document.getText():base.readText(file),capture:()=>session.token,assert:stamp=>session.assert(stamp),restoreNativeDocument:()=>session.restore(),openDocument:()=>session.restore(),apply:(next,stamp)=>{session.assert(stamp);return applyStageMutation(owner,next,'stage-music',session.authority);}});}catch(error){Promise.resolve(vscode.window.showErrorMessage('Stage Music & Sounds: '+error.message)).catch(()=>{});return false;}finally{session?.dispose();owner.busy=Math.max(0,owner.busy-1);publishStageOperationState(owner);}
}
async function finalizeStageClose(owner,accepted,drafts=stageDrafts,api=vscode){if(!accepted||owner.disposed||owner.busy)return false;if(!owner.keepDraftOnClose){try{await drafts.discard(owner.draftKey);}catch(error){await api.window.showWarningMessage(`The stage preview draft could not be discarded, so the workspace was kept open: ${error.message}`);return false;}}if(owner.disposed||owner.busy)return false;owner.panel.dispose();return true;}
function createStageToolbar(owner, services = {}) {
  let exact;const navigation = services.navigation || require('./viewer_navigation'), isCurrent = services.isCurrent || (() => panelOwners.get(owner.panel) === owner && !owner.disposed);
  const requireActive = () => { const context = owner.contextModel?.snapshot?.(); if (!isCurrent() || !owner.panel.active || !context || context.activeSurfaceId !== 'stage.workspace') throw new Error('Stage Workspace is no longer the active authoring surface.'); return context; };
  const exactRegistry=()=>{if(exact)return exact;exact=new ExactSourceRegistry();exact.register({ id: 'stage.exact-background-source', capabilityId: 'implemented.stage-source', surfaceId: 'stage.workspace', resolve: request => {
    const capture = liveStageCapture(owner), context = owner.contextModel?.snapshot?.(), selection = stageSelection(owner);
    if (!capture || !context || !selection) return unavailable('The selected stage background is no longer available.', request);
    if (request.uri !== capture.uri || request.version !== capture.version || request.fingerprint !== capture.fingerprint || JSON.stringify(request.reference) !== JSON.stringify(capture.reference)) return unavailable('The selected stage background changed before opening.', request);
    if (request.contextId !== context.identity || request.contextRevision !== context.revision || request.selectionRevision !== context.selectionRevision || context.activeSurfaceId !== 'stage.workspace' || JSON.stringify(context.selection) !== JSON.stringify(selection)) return unavailable('Stage Workspace no longer owns the active shared selection.', request);
    return { available: true, filename: capture.filename, line: capture.line, identity: 'selected-block', fingerprint: capture.fingerprint, version: capture.version, label: `Selected BG · ${path.basename(capture.filename)}`, access: 'external-editor', mutationOwner: 'native-text-editor', contextId: context.identity, selectionRevision: context.selectionRevision };
  }});return exact;};
  const authorizeExact=async()=>{const capture=liveStageCapture(owner),context=requireActive();if(!capture)return{available:false,reason:'Choose a current stage background first.'};const request={uri:capture.uri,version:capture.version,fingerprint:capture.fingerprint,reference:capture.reference,contextId:context.identity,contextRevision:context.revision,selectionRevision:context.selectionRevision},route=await exactRegistry().resolve('stage.exact-background-source',request),fresh=liveStageCapture(owner),freshContext=requireActive();if(!route.available||!fresh||JSON.stringify(fresh)!==JSON.stringify(capture)||freshContext.revision!==context.revision||freshContext.selectionRevision!==context.selectionRevision)return unavailable(route.reason||'The selected stage background changed immediately before navigation.',request);return{...route,capture};};
  const openExact = async () => { const capture = liveStageCapture(owner), context = requireActive(); if (!capture) return vscode.window.showInformationMessage('Choose a current stage background first.'); const request = { uri:capture.uri,version:capture.version,fingerprint:capture.fingerprint,reference:capture.reference,contextId:context.identity,contextRevision:context.revision,selectionRevision:context.selectionRevision }; const result = await exactRegistry().open('stage.exact-background-source', request, route => {const fresh=liveStageCapture(owner),freshContext=requireActive();if(!fresh||JSON.stringify(fresh)!==JSON.stringify(capture)||freshContext.revision!==context.revision||freshContext.selectionRevision!==context.selectionRevision)throw new Error('The selected stage background changed immediately before navigation. Nothing was opened.');return navigation.openViewerSource(route.filename,route.line,navigation.currentPoint(route.filename,'stage',{navigationSelection:capture.reference},owner.panel));}); if (!result.available) vscode.window.showInformationMessage(result.reason); return result; };
  const execute = (id, seed = true) => async () => { requireActive(); return vscode.commands.executeCommand(id, ...(seed ? [vscode.Uri.file(owner.filename)] : [])); };
  const close = async () => { requireActive();owner.keepDraftOnClose=false;const accepted=await (services.viewerClose||require('./viewer_close')).prepare([owner.panel],vscode);if(!isCurrent())return false;return finalizeStageClose(owner,accepted,stageDrafts,vscode); };
  const save = async () => { requireActive(); const availability=stageSourceSaveAvailability(owner);if(!availability.enabled)throw new Error(availability.reason);const document=liveDocument(owner.filename);owner.busy++;try{if(await document.save()===false)throw new Error('The Stage DEF was not saved. Its unsaved source changes remain in the text editor.');} finally { owner.busy--; if (isCurrent()) owner.panel.webview.postMessage({type:'stageToolbarState',generation:owner.generation,model:stageToolbarModel(owner)}); } };
  const connected = async () => { requireActive(); const choices = [{label:path.basename(owner.filename),description:'Stage DEF',filename:owner.filename}]; if (owner.payload.sffPath && !owner.payload.sffError) choices.push({label:path.basename(owner.payload.sffPath),description:'Stage SFF',filename:owner.payload.sffPath,sff:true}); const picked=await vscode.window.showQuickPick(choices,{title:'Stage Workspace — Connected Resources'}); if (!picked) return; requireActive(); return picked.sff ? vscode.commands.executeCommand('sff.openViewer',vscode.Uri.file(picked.filename)) : openExact(); };
  const sprites = async () => { requireActive(); if (!owner.payload.sffPath || owner.payload.sffError) throw new Error('The stage SFF is unavailable.'); return vscode.commands.executeCommand('sff.openViewer', vscode.Uri.file(owner.payload.sffPath)); };
  const code=async(controller)=>{requireActive();if(owner.busy||owner.invalidated)throw Error('Wait for the current Stage operation or source refresh.');return (services.openStageCode||openStageCode)(owner,controller);};
  const animations=async()=>{requireActive();const item=owner.payload.model.backgrounds[owner.selected];return require('./stage_air_workspace').openStageAirWorkspace(vscode,owner.filename,{action:Number.isSafeInteger(item?.action)?item.action:null,resolveAsset,toolbarModel:stageToolbarModel(owner),viewColumn:owner.panel.viewColumn||viewerGroup.preferredViewerColumn(vscode.ViewColumn.Active)});};
  const palettes=async()=>{requireActive();if(owner.busy||owner.invalidated)throw Error('Wait for the current Stage operation or source refresh.');const text=liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8');if(hash(text)!==owner.payload.sourceHash)throw Error('The Stage source changed. Refresh before opening its palettes.');if(!owner.payload.sffPath||owner.payload.sffError||!fs.existsSync(owner.payload.sffPath))throw Error('The assigned Stage SFF is unavailable.');return vscode.commands.executeCommand('ikemen.palette.openWorkspace',vscode.Uri.file(owner.payload.sffPath));};
  const visualBrowser=async()=>{requireActive();if(!owner.visualBrowserOwnerKey)throw new Error('The Stage visual browser is still attaching.');return visualBrowserService.open('stage',owner.visualBrowserOwnerKey)};
  const handlers={new:execute('ikemen.stage.createNew',false),close,open:async()=>{requireActive();return vscode.commands.executeCommand('ikemen.stage.openWorkspace',undefined,{forcePicker:true});},save,'text-source':openExact,'connected-resources':connected,backup:execute('ikemen.makeBackup'),recovery:execute('ikemen.mutations.openHistory'),run:execute('ikemen.launchGame'),versus:execute('ikemen.launchMirrorCurrent'),training:execute('ikemen.launchTrainingCurrent'),project:execute('ikemen.projectManager.open',false),stage:execute('ikemen.stage.openWorkspace'),sprites,animations,commands:async()=>{},states:()=>code(),sounds:async()=>{requireActive();return handleStageAudio(owner,{type:'stageAudio',operation:'open',generation:owner.generation});},palettes,'code-structure':()=>code(),'viewer-browser':visualBrowser,'actions-search':execute('ikemen.textActions.open',false),'suite-switch':execute('ikemen.switchSuite',false),help:async()=>{requireActive();return vscode.commands.executeCommand('ikemen.help.open',{screen:'stage'});},settings:execute('ikemen.openExtensionSettings',false)};
  return { dispatcher:createUniversalToolbarDispatcher({handlersBySurface:{'stage.workspace':handlers},getToolbar:async()=>stageToolbarModel(owner)}), openExact, authorizeExact };
}
const { stageAirLegacyToolbarIntent } = require('./stage_air_toolbar_intent');

function stageBackgroundPreviewDirty(owner){return Boolean(owner.previewStarts?.some((start,index)=>start.some((value,axis)=>value!==owner.payload.model.backgrounds[index]?.start[axis])));}
async function storeStagePreviewDraft(owner,store=stageDrafts,api=vscode){
 const generation=owner.generation,payload=owner.payload,starts=owner.previewStarts||payload.model.backgrounds.map(item=>item.start),alias=owner.sourceDecodeAlias&&require('./stage_decode_alias').validStageDecodeAlias(owner.sourceDecodeAlias,payload,fs.readFileSync(owner.filename))?owner.sourceDecodeAlias:undefined,record={sourceHash:payload.sourceHash,...(alias?{sourceDecodeAlias:alias}:{}),selected:owner.selected,entries:starts.map((start,index)=>({reference:backgroundReference(payload,index),start})),...(owner.depthPreviewDirty?{depth:owner.depthDraft}:{})};
 try{if(!stageBackgroundPreviewDirty(owner)&&!owner.depthPreviewDirty)await store.discard(owner.draftKey);else await store.stage(owner.draftKey,record);if(owner.disposed||owner.generation!==generation)return;owner.draftStoreFailed=false;await owner.panel.webview.postMessage({type:'stageDraftStoreStatus',ok:true});}catch(error){if(owner.disposed||owner.generation!==generation)return;owner.draftStoreFailed=true;await owner.panel.webview.postMessage({type:'stageDraftStoreStatus',ok:false});api.window.showWarningMessage('Stage preview remains in this session but could not be stored for reopening: '+error.message);}
}

async function populate(panel, filename, options = {}) {
  if (!trackPanel(panel, filename)) return;
  panel.webview.options = { enableScripts: true };
  const document = liveDocument(filename), sourceText = document ? document.getText() : fs.readFileSync(filename, 'utf8');
  if(options.payload&&options.payload.sourceHash!==hash(sourceText))throw new Error('The destination stage changed after switch validation.');
  const payload = options.payload||stagePayload(filename, workspaceExperience('stage', mode('stageUi', vscode.Uri.file(filename))), sourceText), draftKey = `stage-preview:${path.resolve(filename).toLowerCase()}`, recovered = stageDrafts.read(draftKey),rawBytes=fs.readFileSync(filename),draftBaseline=require('./stage_decode_alias').stageDraftBaselineMatches(recovered,payload,rawBytes);
  if (draftBaseline && Array.isArray(recovered.entries) && recovered.entries.length===payload.model.backgrounds.length && recovered.entries.every((entry,index)=>JSON.stringify(entry.reference)===JSON.stringify(backgroundReference(payload,index))&&Array.isArray(entry.start)&&entry.start.length===2&&entry.start.every(Number.isFinite))) { payload.previewStarts = recovered.entries.map(entry=>entry.start); payload.selected = Math.max(0, Math.min(payload.model.backgrounds.length - 1, Number(recovered.selected) || 0)); }
  if(draftBaseline&&depthAuthoring.validDepthDraft(recovered.depth)){try{depthAuthoring.depthPreview(payload.model.depth,recovered.depth.values);payload.depthDraft=recovered.depth;}catch(_) {}}
  let owner = panelOwners.get(panel);
  if(owner?.livePilot){await owner.livePilot.stop();owner.livePilot=null;}
  if(owner?.rebuildRig){if(owner.rebuildRequest)owner.rebuildRequest.cancelled=true;await owner.rebuildRig.stop();owner.rebuildRig=null;owner.rebuildState=null;}
  if (!owner) { owner = { panel, filename:path.resolve(filename), payload, document, selected:payload.selected||0, selectedIndices:[payload.selected||0], selectionAnchor:payload.selected||0, previewStarts:payload.previewStarts, busy:0, disposed:false, entityIdentity:'', draftKey, contextEntry:null, contextModel:null, toolbar:null, history:new visualHistory.VisualWorkspaceHistory(),visualBrowserRegistration:null,visualBrowserOwnerKey:'' }; panelOwners.set(panel, owner); }
  else {
    const resolved=path.resolve(filename),sameSource=!owner.unavailable&&path.resolve(owner.filename)===resolved;
    if(!sameSource){for(const player of [1,2])stageFighterWorkflow.disposeFighterWatchers(owner,player);owner.fighterSelections={};owner.fighterRequests={};owner.history=new visualHistory.VisualWorkspaceHistory();detachStageBrowser(owner);owner.selectedIndices=[payload.selected||0];owner.selectionAnchor=payload.selected||0;}
    Object.assign(owner,{filename:resolved,payload,document,cameraState:payload.cameraState??(sameSource?owner.cameraState:undefined),selected:payload.selected ?? (sameSource?owner.selected:0),previewStarts:Array.isArray(payload.previewStarts)?payload.previewStarts:(sameSource?owner.previewStarts:undefined),draftKey,unavailable:false,sourceRemoved:false,entityIdentity:''});
  }
  owner.sourceDecodeAlias=require('./stage_decode_alias').validStageDecodeAlias(recovered?.sourceDecodeAlias||owner.sourceDecodeAlias,payload,rawBytes)?(recovered?.sourceDecodeAlias||owner.sourceDecodeAlias):undefined;
  owner.depthDraft=payload.depthDraft;owner.depthPreviewDirty=Boolean(payload.depthDraft&&Object.keys(depthAuthoring.fields).some(key=>payload.depthDraft.values[key]!==payload.model.depth[key]));
  owner.backgroundBrowser=stageBackgroundBrowser(payload);payload.backgroundBrowser=owner.backgroundBrowser.snapshot();
  for(const pending of owner.stageControlPending?.values?.()||[])pending.resolve(false);
  owner.stageControlPending=new Map();owner.stageControlSerial=0;
  owner.stageBrowserControls=[];owner.stageBrowserControlsComplete=true;owner.stageBrowserInfo={};
  owner.stageBrowserReady=false;
  owner.generation=(owner.generation||0)+1;owner.fighterRequests={};owner.invalidated=false;payload.generation=owner.generation;require('./stage_refresh_retry').refreshed(owner);
  normalizeStageBrowserSelection(owner);payload.selected=owner.selected;payload.selectedIndices=owner.selectedIndices.slice();payload.selectionAnchor=owner.selectionAnchor;
  payload.visualHistory=owner.history.state(owner.busy>0);
  const stageFolder=path.dirname(filename),broadStageFolder=path.basename(stageFolder).toLowerCase()==='stages';
  owner.contextEntry = registerAuthoringPanel(panel, { type:'stage', key:path.resolve(filename), label:payload.model.name || path.basename(filename), root:broadStageFolder?'':stageFolder, files:[filename,payload.sffPath&&!payload.sffError&&fs.existsSync(payload.sffPath)?payload.sffPath:''].filter(Boolean) });
  owner.contextModel = authoringContextRegistry.getContextModel(owner.contextEntry);
  attachStageBrowser(owner);
  owner.toolbar = createStageToolbar(owner);
  if (!owner.writerPreferenceAttachment) owner.writerPreferenceAttachment = require('./sff_writer_preference').attach(panel);
  if(typeof panel.webview.postMessage==='function')require('./viewer_navigation').registerSourcePanel(panel,filename);
  if (!owner.lifecycleInstalled) {
    owner.lifecycleInstalled=true;
    require('./viewer_close').support(panel,{isBusy:()=>owner.busy>0,keepDraft:async()=>{if(owner.draftStoreFailed)throw new Error('The latest stage preview draft was not stored.');await stageDrafts.flush();owner.keepDraftOnClose=true;}});
    owner.activation=panel.onDidChangeViewState?.(event=>{if(event.webviewPanel.active&&!owner.disposed){void require('./stage_toolbar_activation').publishStageToolbarActivation(owner,{currentOwner:()=>panelOwners.get(panel),claim:()=>claimStage(owner)});void openStageBrowserDefault(owner);}});
    panel.onDidDispose(()=>{require('./stage_refresh_retry').clear(owner);owner.candidateCanvas?.cancel();if(owner.rebuildRequest)owner.rebuildRequest.cancelled=true;void owner.rebuildRig?.stop().catch(error=>vscode.window.showWarningMessage('Stage rebuild cleanup: '+error.message));for(const player of [1,2])stageFighterWorkflow.disposeFighterWatchers(owner,player);void owner.livePilot?.stop().catch(error=>vscode.window.showWarningMessage('Live preview cleanup: '+error.message));owner.disposed=true;owner.invalidated=true;owner.generation++;clearTimeout(owner.refreshTimer);owner.activation?.dispose?.();owner.writerPreferenceAttachment?.dispose?.();detachStageBrowser(owner);panelOwners.delete(panel);});
  }
  panel.title = `Stage: ${payload.model.name}`;
  const nextHtml = require('./webview_policy').protect(stageHtml(payload, stageToolbarModel(owner)), panel.webview.cspSource);
  const previousHandler = panelMessageHandlers.get(panel);
  if (previousHandler) previousHandler.dispose();
  const generation=owner.generation,receive = async (message) => {
    const notices=require('./stage_terminal_notices').createStageNotices({info:text=>vscode.window.showInformationMessage(text),error:text=>vscode.window.showErrorMessage(text)});try{
    if(owner.disposed||owner.generation!==generation){if(!owner.disposed&&require('./stage_refresh_retry').rememberRetry(owner,message,validStageMessage(message,message?.generation)))require('./stage_refresh_retry').publish(owner,m=>panel.webview.postMessage(m));return;}
    if((message?.type==='sffWriterPreferenceChange'||message?.type==='sffWriterPreferenceReady')
      && await require('./sff_writer_preference').handle(message,vscode))return;
    if(message?.type==='viewerHistoryRestored'&&exactObject(message,['type','requestId','ok'])&&Number.isInteger(message.requestId)&&typeof message.ok==='boolean')return require('./viewer_navigation').acknowledgeRestore(panel,message);
    if(message?.type==='stageOpenControls'&&exactObject(message,['type','generation'])&&message.generation===generation&&panelOwners.get(panel)===owner&&!owner.disposed&&owner.visualBrowserOwnerKey)return visualBrowserService.open('stage',owner.visualBrowserOwnerKey);
    if(message?.type==='stageBrowserControls'){
      const controls=require('./stage_companion_controls').cleanControls(message.controls),binding=owner.backgroundBrowser?.snapshot?.().binding;
      if(!exactObject(message,['type','generation','binding','selected','controls','complete','info'])||message.generation!==generation||message.binding!==binding||message.selected!==owner.selected||typeof message.complete!=='boolean'||!controls||!validStageBrowserInfo(message.info))return false;
      owner.stageBrowserControls=controls;owner.stageBrowserControlsComplete=message.complete;owner.stageBrowserInfo=message.info;await publishStageBrowser(owner);
      const browser=visualBrowserService.tryCurrent?.()?.snapshot?.('stage',owner.visualBrowserOwnerKey);
      if(browser?.panel&&!browser.panel.disposed&&controls.length)await panel.webview.postMessage({type:'stageCompanionVisibility',generation,binding,open:message.complete});
      return true;
    }
    if(visualHistory.validMessage(message,generation)){
      if(owner.busy)return panel.webview.postMessage(visualHistory.stateMessage(owner.history,generation,true));
      owner.busy++;await panel.webview.postMessage(visualHistory.stateMessage(owner.history,generation,true));
      try{const result=await owner.history.apply(message.action,{read:async()=>liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8'),isActive:()=>panelOwners.get(panel)===owner&&!owner.disposed&&panel.active===true&&owner.generation===generation&&Boolean(stageAuthority(owner,false)),write:async(next,label,entry,action)=>{const authority=stageAuthority(owner,false);if(entry?.resource?.kind==='stage-variant'){const document=liveDocument(owner.filename);if(!document)throw Error('Open the owning native Stage document before resource Undo/Redo.');return require('./stage_variant_native_transaction').replayNativeStageVariant(vscode,document,entry,action,()=>assertStageAuthority(owner,authority,false));}return applyStageMutation(owner,next,label,authority);}});await populate(panel,owner.filename);return result;}catch(error){return notices.error(`Stage ${message.action}: ${error.message}`);}finally{owner.busy=Math.max(0,owner.busy-1);publishStageOperationState(owner);}
    }
    if(stageAirLegacyToolbarIntent(message)) { try { return await owner.toolbar.dispatcher.dispatch('stage.workspace',{type:MESSAGE_TYPE,slotId:'animations'}); } catch(error) { return notices.info(error.message); } }
    if(await require('./shared_workspace_header').handle(message,owner,'stage'))return;
    if (message?.type === MESSAGE_TYPE) { try { return await owner.toolbar.dispatcher.dispatch('stage.workspace',message); } catch (error) { return notices.info(error.message); } }
    if(!validStageMessage(message,owner.generation)){if(require('./stage_refresh_retry').rememberRetry(owner,message,validStageMessage(message,message?.generation)))require('./stage_refresh_retry').publish(owner,m=>panel.webview.postMessage(m));return;}
    require('./stage_refresh_retry').currentRequest(owner,message);
    if(message.type==='stageAudio')return handleStageAudio(owner,message);
    if(message.type==='stageCameraState'){owner.cameraState=message.cameraState;return;}
    if(message.type==='stageFighter')return stageFighterWorkflow.handleStageFighter(owner,message,{api:vscode,root:gameRoot(filename),capture:()=>stageAuthority(owner,false),assert:authority=>assertStageAuthority(owner,authority,false),resolveAssigned:require('./related_work').resolveAssigned});
    if(message.type==='cameraShots')return require('./stage_camera_shots').chooseShots(vscode,cameraShotStorage,owner,message,{projectRoot:gameRoot(owner.filename)});
    if(message.type==='openStageCode')return openStageCode(owner);
    if(message.type==='createStageAttachedEntity')return handleStageAttachedEntity(owner);
    if(message.type==='editStageAttachedEntity')return editStageAttachedEntity(owner);
    if(message.type==='stageReactionOperation')return handleStageReaction(owner,message);
    if(message.type==='stageAreaOperation')return handleStageArea(owner,message);
    if(message.type==='stageSurfaceOperation')return handleStageSurface(owner,message);
    if(message.type==='stageTransitionOperation')return handleStageTransition(owner,message);
    if(message.type==='stageAreasOperation')return message.operation==='variant'?reviewStageVariant(owner):handleStageRoundAssignment(owner,message.operation);
    if(message.type==='openControllerCode'){
      const controller=payload.model.controllers.find(item=>item.line===message.line);
      const authority=stageAuthority(owner,false);
      if(!controller||!authority||authority.fingerprint!==payload.sourceHash)return notices.info('Refresh the Stage Workspace before opening this controller.');
      return openStageCode(owner,{line:controller.line,heading:controller.heading});
    }
    if(message.type==='visualBrowserAction'){
      return routeStageBrowserAction(owner,message.rowId,message.actionId,message.binding);
    }
    if(message.type==='stageLayerNumber')return handleStageLayerNumber(owner,message);
    if(message.type==='stageBackgroundDrop')return handleStageBackgroundDrop(owner,message);
    if(message.type==='createStageFromPngLayers'){
      if(panelOwners.get(panel)!==owner||owner.disposed||owner.generation!==generation||panel.active!==true)return;
      return vscode.commands.executeCommand('ikemen.stage.createFromPngLayers');
    }
    if(message.type==='openGifVideo'){
      if(panelOwners.get(panel)!==owner||owner.disposed||owner.generation!==generation||panel.active!==true)return;
      return vscode.commands.executeCommand('ikemen.video.openConversion',{kind:'stage',ownerFilename:owner.filename});
    }
    if(message.type==='openLayeredPsd'){
      if(panelOwners.get(panel)!==owner||owner.disposed||owner.generation!==generation||panel.active!==true)return;
      if(owner.busy)return panel.webview.postMessage(visualHistory.stateMessage(owner.history,generation,true));
      const psdDocument=liveDocument(owner.filename),psdAuthority=stageAuthority(owner,false);if(!psdAuthority)return;
      if(psdDocument?.isDirty)return notices.info('Save or undo the stage DEF changes before importing a Layered PSD so the generated layer plan matches the visible source.');
      if(psdAuthority.fingerprint!==payload.sourceHash)return notices.info('The stage DEF changed after this workspace loaded. Refresh or reopen the Stage Workspace before importing a Layered PSD.');
      owner.busy++;await panel.webview.postMessage(visualHistory.stateMessage(owner.history,generation,true));
      try{return await require('./layered_psd_workspace').openLayeredPsdWorkspace({target:'stage',ownerFile:filename,sffPath:payload.sffPath&&!payload.sffError?payload.sffPath:'',targetName:payload.model.name,group:0,startIndex:payload.model.backgrounds.length,targetCanvas:payload.model.localCoord,origin:[-payload.model.localCoord[0]/2,0],isCurrent:()=>{try{assertStageAuthority(owner,psdAuthority,false);return panelOwners.get(panel)===owner&&panel.active===true&&!liveDocument(owner.filename)?.isDirty&&psdAuthority.fingerprint===payload.sourceHash}catch(_){return false}}});}
      catch(error){return notices.error(`Stage Layered PSD: ${error.message}`);}
      finally{owner.busy=Math.max(0,owner.busy-1);if(panelOwners.get(panel)===owner&&!owner.disposed&&owner.generation===generation)await panel.webview.postMessage(visualHistory.stateMessage(owner.history,generation,false));}
    }
    if (message?.type === 'selectionChanged' && message.selected < payload.model.backgrounds.length) return commitStageBrowserSelection(owner,message.selected,'replace');
    if (message?.type === 'browserSelectionIntent' && message.selected < payload.model.backgrounds.length) return commitStageBrowserSelection(owner,message.selected,message.mode);
    if(message.type==='applyDepth'){
      try{return await require('./stage_depth_workflow').reviewStageDepth(owner,message.values,{capture:()=>stageAuthority(owner,false),assert:authority=>assertStageAuthority(owner,authority,false),read:()=>liveDocument(filename)?.getText()??fs.readFileSync(filename,'utf8'),backgroundDirty:()=>stageBackgroundPreviewDirty(owner),nativeOpen:()=>Boolean(liveDocument(filename)),confirm:detail=>vscode.window.showWarningMessage('Apply reviewed depth settings?',{modal:true,detail},'Apply Depth'),info:text=>vscode.window.showInformationMessage(text),onBusy:()=>publishStageOperationState(owner),apply:(next,authority)=>applyStageMutation(owner,next,'stage-depth',authority),refresh:async()=>{await stageDrafts.discard(owner.draftKey);await populate(panel,filename);}});}catch(error){return notices.error('Stage depth: '+error.message);}
    }
    if(message.type==='previewDepthDraft'&&stageAuthority(owner,false)){
      try{depthAuthoring.depthPreview(payload.model.depth,message.draft.values);owner.depthDraft=message.draft;owner.depthPreviewDirty=Object.keys(depthAuthoring.fields).some(key=>message.draft.values[key]!==payload.model.depth[key]);await storeStagePreviewDraft(owner);}catch(error){owner.draftStoreFailed=true;await panel.webview.postMessage({type:'stageDraftStoreStatus',ok:false});vscode.window.showWarningMessage('Depth preview could not be stored: '+error.message);}return;
    }
    if (message?.type === 'previewDraft' && message.selected===owner.selected && message.selected<payload.model.backgrounds.length && message.previewStarts.length === payload.model.backgrounds.length && stageAuthority(owner,true)) {
      owner.previewStarts=message.previewStarts;await storeStagePreviewDraft(owner);return;
    }
    if (message?.type === 'openExactBackground') { const selected=payload.model.backgrounds[owner.selected];if(message.selected!==owner.selected||!selected||message.reference.backgroundName!==selected.name||message.reference.backgroundType!==selected.type)return;return owner.toolbar.openExact(); }
    if (message?.type === 'editPreferred') { const selected=payload.model.backgrounds[owner.selected];if(message.selected!==owner.selected||!selected||message.reference.backgroundName!==selected.name||message.reference.backgroundType!==selected.type)return;const authorized=await owner.toolbar.authorizeExact();if(!authorized.available)return notices.info(authorized.reason);return vscode.commands.executeCommand('ikemen.authoringWorkspace.open',vscode.Uri.file(authorized.filename)); }
    if (message.type === 'launchStageRig') {
      const authority=stageAuthority(owner,true);if(!authority)return;assertStageAuthority(owner,authority,true);
      await launchStageRig(vscode.Uri.file(filename), { speed: message.speed, fineSpeed: message.fineSpeed, fastSpeed: message.fastSpeed, ...(message.cycleLength!==undefined?{cycleLength:message.cycleLength}:{}) });
      return;
    }
    if (message.type === 'openSource') {
      const item=payload.model.backgrounds[owner.selected],ref=message.navigationSelection,authority=stageAuthority(owner,true);if(!item||!authority||ref.backgroundName!==item.name||ref.backgroundType!==item.type||![item.line,item.actionLine].includes(message.line))return;assertStageAuthority(owner,authority,true);await openViewerSource(filename,message.line,currentPoint(filename,'stage',{navigationSelection:{backgroundName:item.name,backgroundType:item.type}},panel));
      return;
    }
    if (message.type === 'openStageSprite') {
      const selected=payload.model.backgrounds[owner.selected],reference=selected?.assetSprite,authority=stageAuthority(owner,true),target=selected&&authority&&reference&&selected.line===message.line&&selected.name===message.name&&reference[0]===message.group&&reference[1]===message.number?{sffPath:payload.sffPath,group:reference[0],number:reference[1],selected}:null;
      if (!target) return vscode.window.showWarningMessage('The selected stage background changed. Refresh the Stage Workspace and choose it again.');
      if (!payload.sffPath || payload.sffError || !fs.existsSync(payload.sffPath)) return vscode.window.showWarningMessage('The stage SFF is not currently available. Review the Stage Workspace validation details.');
      if (!liveStageCapture(owner)) { await populate(panel, filename); return vscode.window.showWarningMessage('The stage changed. The Stage Workspace was refreshed; choose the background again.'); }
      assertStageAuthority(owner,authority,true);await vscode.commands.executeCommand('sff.openViewer', vscode.Uri.file(target.sffPath), undefined, { group: target.group, number: target.number });
      return;
    }
    if (message.type === 'copyPatch') { const selected=payload.model.backgrounds[owner.selected],start=owner.previewStarts?.[owner.selected]||selected?.start;if(!selected||!start||!stageAuthority(owner,true))return;await vscode.env.clipboard.writeText(`[BG ${selected.name}]\nstart = ${start[0]}, ${start[1]}`); return notices.info('Stage position patch copied.'); }
    if(message.type==='stageCaptureRefresh')return require('./stage_capture_view').refreshFrame(owner);
    if(message.type==='stageRebuild'||message.type==='stageRebuildStop')return handleStageRebuild(owner,message);
    if(message.type==='stageMotionOwners'||message.type==='stageMotionRoute'){const env={api:vscode,readText:file=>liveDocument(file)?.getText()??fs.readFileSync(file,'utf8'),openDocument:file=>path.resolve(file)===owner.filename?stageNativeDocument(owner):vscode.workspace.openTextDocument(vscode.Uri.file(file)),resolveAsset,projectRoot:gameRoot(filename),capture:()=>stageAuthority(owner,false),assertCurrent:a=>assertStageAuthority(owner,a,false),post:m=>panel.webview.postMessage(m),openSource:target=>openStageCode(owner,undefined,target)};return message.type==='stageMotionOwners'?require('./stage_motion_host').loadStageMotionInventory(owner,env,message.requestId):require('./stage_motion_host').routeStageMotionInventory(owner,message,env);}
    if(message.type==='createStageVariant')return reviewStageVariant(owner);
    if(['saveStageAssembly','insertStageAssembly','copyStageLayerProperties'].includes(message.type))return require('./stage_component_workflows').runStageComponentWorkflow(owner,message.type,{api:vscode,library:visualComponents,previewCandidate:candidate=>stageCandidateCanvas(owner).previewCandidate(candidate),clearCandidate:token=>stageCandidateCanvas(owner).clearCandidate(token),capture:()=>stageAuthority(owner,false),assertCurrent:authority=>assertStageAuthority(owner,authority,false),read:()=>liveDocument(owner.filename)?.getText()??fs.readFileSync(owner.filename,'utf8'),apply:(next,label,authority)=>applyStageMutation(owner,next,label,authority),refresh:async()=>{await stageDrafts.discard(owner.draftKey);await populate(panel,filename)},nativeOpen:()=>Boolean(liveDocument(owner.filename)),resolveDependency:(reference,sourceFile)=>resolveAsset(reference,sourceFile),dependencyIsDirty:file=>Boolean(liveDocument(file)?.isDirty),openRound:file=>vscode.commands.executeCommand('ikemen.stage.openWorkspace',vscode.Uri.file(file)),onBusy:()=>{if(panelOwners.get(panel)===owner&&!owner.disposed){panel.webview.postMessage({type:'stageToolbarState',generation:owner.generation,model:stageToolbarModel(owner)});panel.webview.postMessage(visualHistory.stateMessage(owner.history,owner.generation,owner.busy>0));}}});
    if(message.type==='inheritBackgroundProperties'){
      if(owner.busy)return;owner.busy++;try{
        const selected=payload.model.backgrounds[owner.selected],sourceReference=backgroundReference(payload,owner.selected),authority=stageAuthority(owner,true);if(!selected||!sourceReference||!authority||message.line!==selected.line||message.name!==selected.name)return;
        const targetChoices=payload.model.backgrounds.map((item,index)=>({label:`BG ${item.name}`,description:item.type||'background',picked:false,index,reference:backgroundReference(payload,index)})).filter(item=>item.index!==owner.selected);
        if(!targetChoices.length)return notices.info('Add another stage background before inheriting properties.');
        const chosenTargets=await vscode.window.showQuickPick(targetChoices,{title:`Inherit properties from BG ${selected.name}`,placeHolder:'Choose one or more target backgrounds',canPickMany:true});if(!chosenTargets?.length)return;
        assertStageAuthority(owner,authority,true);let text=liveDocument(filename)?.getText()??fs.readFileSync(filename,'utf8'),fresh=stagePayload(filename,payload.experience,text),source=findBackground(fresh,sourceReference);if(!source)throw new Error('The source background is no longer uniquely identifiable.');
        const sourceSection=parseDef(text,filename).sections.find(section=>section.name&&section.line===source.line);if(!sourceSection)throw new Error('The source background section no longer exists.');
        const propertyChoices=sourceSection.entries.filter(entry=>require('./stage_layer_property_copy').COPY_KEYS.includes(entry.normalized)).map(entry=>({label:entry.key,description:entry.value,key:entry.key,picked:['start','delta','tile','mask','trans'].includes(entry.normalized)}));
        if(!propertyChoices.length)return notices.info('This background has no authored motion or appearance settings to copy. IDs and art references stay unchanged.');
        const chosenProperties=await vscode.window.showQuickPick(propertyChoices,{title:`Properties from BG ${selected.name}`,placeHolder:'Rendering/motion only. ID/controller/resource references stay unchanged.',canPickMany:true});if(!chosenProperties?.length)return;
        assertStageAuthority(owner,authority,true);const modeChoice=await vscode.window.showQuickPick([{label:'Fill missing only',description:'Keep every property already present on each target.',mode:'missing'},{label:'Overwrite existing',description:'Replace the chosen properties on every target.',mode:'overwrite'}],{title:'Inheritance policy'});if(!modeChoice)return;
        assertStageAuthority(owner,authority,true);text=liveDocument(filename)?.getText()??fs.readFileSync(filename,'utf8');fresh=stagePayload(filename,payload.experience,text);source=findBackground(fresh,sourceReference);const targets=chosenTargets.map(item=>findBackground(fresh,item.reference));if(!source||targets.some(item=>!item))throw new Error('A selected background changed while the inheritance plan was open.');
        const plan=inheritSectionEntries(text,source.line,targets.map(item=>item.line),chosenProperties.map(item=>item.key),{mode:modeChoice.mode}),summary=batchSummary(plan),confirmation=await vscode.window.showWarningMessage(`Apply inherited Stage properties?`,{modal:true,detail:`Source: BG ${source.name}\nTargets: ${targets.map(item=>`BG ${item.name}`).join(', ')}\nMode: ${modeChoice.label}\n${summary}`},'Apply Inheritance');if(confirmation!=='Apply Inheritance')return;
        assertStageAuthority(owner,authority,true);await applyStageMutation(owner,plan.text,'inherit-stage-background-properties',authority);await stageDrafts.discard(owner.draftKey);await populate(panel,filename);return notices.info(`Stage inheritance applied: ${summary}`);
      }catch(error){return notices.error(`Could not inherit Stage properties: ${error.message}`)}finally{owner.busy--;publishStageOperationState(owner)}
    }
    if(message.type==='saveStageComponent'){
      if(owner.busy)return;owner.busy++;try{
        if(!visualComponents)throw new Error('The reusable component library is not initialized.');
        const selected=payload.model.backgrounds[owner.selected],reference=backgroundReference(payload,owner.selected),authority=stageAuthority(owner,true);if(!selected||!authority||message.line!==selected.line||message.name!==selected.name)return;
        const name=await vscode.window.showInputBox({title:'Save Stage BG component',value:selected.name.replace(/^BG\s+/i,''),prompt:'This saves the selected BG properties, not its sprite pixels.',validateInput:value=>value.trim()?undefined:'Enter a reusable component name.'});if(!name)return;
        assertStageAuthority(owner,authority,true);const text=liveDocument(filename)?.getText()??fs.readFileSync(filename,'utf8'),fresh=stagePayload(filename,payload.experience,text),target=findBackground(fresh,reference);if(!target)throw new Error('The selected background is no longer uniquely identifiable.');
        const component=visualComponentModel.captureSection(text,target.line,'stage-background',{name:name.trim(),metadata:{sourceFile:path.basename(filename)}}),existing=visualComponents.list('stage-background').find(item=>item.id===component.id);
        if(existing){const replace=await vscode.window.showWarningMessage(`Replace reusable Stage component “${existing.name}”?`,{modal:true,detail:'This changes only the persistent component library. Existing stages are not modified.'},'Replace Component');if(replace!=='Replace Component')return;assertStageAuthority(owner,authority,true)}
        await visualComponents.save(component);return notices.info(`Saved reusable Stage BG component “${component.name}”.`);
      }catch(error){return notices.error(`Could not save Stage component: ${error.message}`)}finally{owner.busy--;publishStageOperationState(owner)}
    }
    if(message.type==='insertStageComponent'){
      if(owner.busy)return;owner.busy++;try{
        if(!visualComponents)throw new Error('The reusable component library is not initialized.');
        const authority=stageAuthority(owner,false);if(!authority)return;const components=visualComponents.list('stage-background');if(!components.length)return notices.info('No reusable Stage BG components have been saved yet.');
        const picked=await vscode.window.showQuickPick(components.map(component=>({label:component.name,description:`${component.entries.length} properties`,detail:component.metadata?.sourceFile?`Saved from ${component.metadata.sourceFile}`:'Reusable Stage BG',component})),{title:'Insert reusable Stage BG',placeHolder:'The new BG section receives a collision-safe name.'});if(!picked)return;
        assertStageAuthority(owner,authority,false);const confirmation=await vscode.window.showWarningMessage(`Insert reusable Stage BG “${picked.component.name}”?`,{modal:true,detail:`${picked.component.entries.length} properties will be appended as a new uniquely named BG section. The Stage Workspace mutation history and normal undo path remain active.`},'Insert Component');if(confirmation!=='Insert Component')return;
        assertStageAuthority(owner,authority,false);const text=liveDocument(filename)?.getText()??fs.readFileSync(filename,'utf8'),insertion=visualComponentModel.insertSectionComponent(text,picked.component);await applyStageMutation(owner,insertion.text,'insert-stage-bg-component',authority);await stageDrafts.discard(owner.draftKey);await populate(panel,filename);return notices.info(`Inserted ${insertion.identity}.`);
      }catch(error){return notices.error(`Could not insert Stage component: ${error.message}`)}finally{owner.busy--;publishStageOperationState(owner)}
    }
    if(message.type==='manageStageComponents'){
      if(owner.busy)return;owner.busy++;try{
        if(!visualComponents)throw new Error('The reusable component library is not initialized.');
        const authority=stageAuthority(owner,false);if(!authority)return;const components=visualComponents.list().filter(item=>['stage-background','stage-assembly'].includes(item.kind));if(!components.length)return notices.info('No reusable Stage BG components have been saved yet.');
        const picked=await vscode.window.showQuickPick(components.map(component=>({label:component.name,description:component.kind==='stage-assembly'?`${component.layers.length}-layer assembly`:`${component.entries.length} properties`,component})),{title:'Manage saved layers and assemblies',placeHolder:'Choose a component to delete from the library.'});if(!picked)return;
        assertStageAuthority(owner,authority,false);const confirmation=await vscode.window.showWarningMessage(`Delete reusable Stage component “${picked.component.name}”?`,{modal:true,detail:'Existing stages that used this component are unchanged.'},'Delete Component');if(confirmation!=='Delete Component')return;
        assertStageAuthority(owner,authority,false);await visualComponents.remove(picked.component.id);return notices.info(`Deleted reusable Stage component “${picked.component.name}”.`);
      }catch(error){return notices.error(`Could not manage Stage components: ${error.message}`)}finally{owner.busy--;publishStageOperationState(owner)}
    }
    if (message.type === 'addBackground') {
      if (owner.busy) return; owner.busy++;
      try {const authority=stageAuthority(owner,false);if(!authority)return;
      const namingText=liveDocument(filename)?.getText()??fs.readFileSync(filename,'utf8'),suggested=visualComponentModel.uniqueSectionName(parseDef(namingText,filename),`BG Background ${payload.model.backgrounds.length+1}`).replace(/^BG\s+/i,'');
      const name = await vscode.window.showInputBox({ title: 'New background name', value:suggested, validateInput: (value) => value.trim() ? undefined : 'Enter a background name.' }); if (!name) return;
      assertStageAuthority(owner,authority,false);
      const selectedType = await vscode.window.showQuickPick([{ label: 'Normal sprite', value: 'normal' }, { label: 'Animated background', value: 'anim' }, { label: 'Parallax floor or plane', value: 'parallax' }], { title: 'Background type' }); if (!selectedType) return;
      assertStageAuthority(owner,authority,false);
      const reference = selectedType.value === 'anim'
        ? await pickEmbeddedAction(vscode,payload.animations,{title:'Choose embedded action for animated background',value:payload.model.backgrounds[owner.selected]?.action??0})
        : await pickSpriteReference(vscode,payload.sffPath,{title:'Choose stage background sprite',value:payload.model.backgrounds[owner.selected]?.assetSprite?.join(',')||'0,0'}); if (reference === undefined) return;
      try { assertStageAuthority(owner,authority,false);const text = liveDocument(filename)?.getText() ?? fs.readFileSync(filename, 'utf8'), next = appendStageBackground(text, { name, type: selectedType.value, action: reference, sprite: reference }); await applyStageMutation(owner,next,'add-stage-background',authority); await stageDrafts.discard(owner.draftKey); await populate(panel, filename); } catch (error) { notices.error(`Could not add background: ${error.message}`); } return;
      } finally { owner.busy--; publishStageOperationState(owner); }
    }
    if (message.type === 'duplicateBackground') {
      if(owner.busy)return;owner.busy++;try{const selected=payload.model.backgrounds[owner.selected],reference=backgroundReference(payload,owner.selected),authority=stageAuthority(owner,true);if(!selected||!authority||message.line!==selected.line||message.name!==selected.name)return;
      const namingText=liveDocument(filename)?.getText()??fs.readFileSync(filename,'utf8'),suggested=visualComponentModel.uniqueSectionName(parseDef(namingText,filename),`BG ${selected.name.replace(/^BG\s+/i,'')} Copy`).replace(/^BG\s+/i,'');
      const name = await vscode.window.showInputBox({ title: 'Duplicate background as', value:suggested }); if (!name) return;
      try { assertStageAuthority(owner,authority,true);const text = liveDocument(filename)?.getText() ?? fs.readFileSync(filename, 'utf8'), fresh=stagePayload(filename,payload.experience,text),target=findBackground(fresh,reference);if(!target)throw new Error('The selected background is no longer uniquely identifiable.');const next = duplicateSection(text, target.line, `BG ${name.replace(/^BG\s+/i, '')}`); await applyStageMutation(owner,next,'duplicate-stage-background',authority); await stageDrafts.discard(owner.draftKey); await populate(panel, filename); } catch (error) { notices.error(`Could not duplicate background: ${error.message}`); } return;}finally{owner.busy--;publishStageOperationState(owner);}
    }
    if (message.type === 'removeBackground') {
      if(owner.busy)return;owner.busy++;try{const selected=payload.model.backgrounds[owner.selected],reference=backgroundReference(payload,owner.selected),authority=stageAuthority(owner,true);if(!selected||!authority||message.line!==selected.line||message.name!==selected.name)return;const answer = await vscode.window.showWarningMessage(`Remove BG ${selected.name}?`, { modal: true, detail: 'This removes the complete background section. Recovery history and configured backups remain active.' }, 'Remove Background'); if (answer !== 'Remove Background') return;
      try { assertStageAuthority(owner,authority,true);const text = liveDocument(filename)?.getText() ?? fs.readFileSync(filename, 'utf8'),fresh=stagePayload(filename,payload.experience,text),target=findBackground(fresh,reference);if(!target)throw new Error('The selected background is no longer uniquely identifiable.');const next = deleteSection(text, target.line); await applyStageMutation(owner,next,'remove-stage-background',authority); await stageDrafts.discard(owner.draftKey); await populate(panel, filename); } catch (error) { notices.error(`Could not remove background: ${error.message}`); } return;}finally{owner.busy--;publishStageOperationState(owner);}
    }
    if(message.type.startsWith('stageLive'))return handleStageLive(owner,message);
    if(message.type==='applySeamAlignment')return reviewSeamAlignment(owner,message);
    if(message.type==='applyFloorAlignment')return reviewFloorAlignment(owner,message);
    if(message.type==='applyStarts'){
      if(owner.busy)return;owner.busy++;try{
        const authority=stageAuthority(owner,false);if(!authority)return;
        const seen=new Set(),planned=[];for(const entry of message.entries){const key=`${entry.line}\u0000${entry.name}`;if(seen.has(key))return;seen.add(key);const index=payload.model.backgrounds.findIndex(item=>item.line===entry.line&&item.name===entry.name);if(index<0)return;planned.push({reference:backgroundReference(payload,index),value:String(entry.value)})}
        const detail=planned.map((entry,index)=>`BG ${findBackground(payload,entry.reference)?.name||index+1}: start = ${entry.value}`).join('\n'),answer=await vscode.window.showWarningMessage(`Apply ${planned.length} selected Stage positions?`,{modal:true,detail:'All selected positions will be written as one undoable transaction.\n\n'+detail},'Apply Selected');if(answer!=='Apply Selected')return;
        assertStageAuthority(owner,authority,false);const text=liveDocument(filename)?.getText()??fs.readFileSync(filename,'utf8'),fresh=stagePayload(filename,payload.experience,text),targets=planned.map(entry=>({target:findBackground(fresh,entry.reference),value:entry.value}));if(targets.some(entry=>!entry.target))throw new Error('A selected background changed while the position review was open.');targets.sort((a,b)=>b.target.line-a.target.line);let next=text;for(const entry of targets)next=setSectionEntry(parseDef(next,filename),entry.target.line,'start',entry.value);
        const result=await applyStageMutation(owner,next,'stage-bg-positions',authority);await stageDrafts.discard(owner.draftKey);await populate(panel,filename);return notices.info(`Updated ${targets.length} Stage background positions.${result.backup?` Backup: ${path.basename(result.backup)}`:''}${result.dirty?' The native document remains unsaved.':''}`);
      }catch(error){return notices.error(`Could not update selected Stage positions: ${error.message}`)}finally{owner.busy--;publishStageOperationState(owner)}
    }
    if (message.type !== 'applyStart') return;
    if(owner.busy)return;owner.busy++;try{const selected=payload.model.backgrounds[owner.selected],reference=backgroundReference(payload,owner.selected),authority=stageAuthority(owner,true);if(!selected||!authority||message.sectionLine!==selected.line||message.name!==selected.name)return;const value=String(message.value||'');if(!/^-?\d+(?:\.\d+)?,\s*-?\d+(?:\.\d+)?$/.test(value))return;const answer = await vscode.window.showWarningMessage(`Apply Start = ${value} to BG ${selected.name}?`, { modal: true }, 'Apply');
    if (answer !== 'Apply') return;
    try {
      assertStageAuthority(owner,authority,true);const text = liveDocument(filename)?.getText() ?? fs.readFileSync(filename, 'utf8'),fresh=stagePayload(filename,payload.experience,text),target=findBackground(fresh,reference);if(!target)throw new Error('The selected background is no longer uniquely identifiable.');const document = parseDef(text, filename);
      const next = setSectionEntry(document, target.line, 'start', value);
      const result = await applyStageMutation(owner,next,'stage-bg-position',authority); await stageDrafts.discard(owner.draftKey);
      await populate(panel, filename);
      notices.info(`Updated BG ${selected.name} position.${result.backup ? ` Backup: ${path.basename(result.backup)}` : ''}${result.dirty?' The native document remains unsaved.':''}`);
    } catch (error) { notices.error(`Could not update stage position: ${error.message}`); }
    }finally{owner.busy--;publishStageOperationState(owner);}    }finally{notices.flush();}
  };
  const handler=panel.webview.onDidReceiveMessage(message=>{
    if(require('./entity_header').isEntityHeaderIntent(message))return;
    if(message?.type==='stageBrowserControlAck')return acceptStageControlAck(owner,panel,message);if(owner.candidateReview)return stageCandidateCanvas(owner).handle(message);if(message?.type==='stageWorkspaceReady')return Promise.resolve(require('./stage_state_handshake').publishStageReadyState(owner,message,{current:()=>panelOwners.get(panel)===owner,post:m=>panel.webview.postMessage(m),toolbar:()=>stageToolbarModel(owner),selection:()=>stageBrowserCommit(owner)})).then(result=>{if(!owner.disposed&&message.generation===owner.generation){owner.stageBrowserReady=true;void openStageBrowserDefault(owner)}return result});if(message?.type==='stageRebuildStop'&&validStageMessage(message,owner.generation))return handleStageRebuild(owner,message);if(message?.type==='viewerHistoryRestored')return receive(message);const operation=()=>receive(message);owner.queue=(owner.queue||Promise.resolve()).then(operation,operation);return owner.queue;});
  panelMessageHandlers.set(panel, handler);
  require('./entity_switch_runtime').attachEntitySurface(panel,{surfaceId:'stage.workspace',createAdapter:()=>createStageRetargetAdapter(panel)});
  // Install the current receive handler before new HTML can post its one-shot
  // readiness request. Neither first open nor a mutation refresh needs retries.
  panel.webview.html=nextHtml;
  if(panel.active)claimStage(owner);
  await publishStageBrowser(owner);
  return owner;
}

function stageRetainedState(owner) {
  if(owner?.unavailable)return Object.freeze({unavailable:true,entityIdentity:String(owner.entityIdentity||'')});
  const reference=owner?.payload?backgroundReference(owner.payload,owner.selected||0):null;
  return Object.freeze({ selectedReference:reference, selected:Number(owner?.selected)||0, cameraState:owner?.cameraState });
}

function restoreStageRetainedState(payload, state) {
  if(!payload||!state||state.unavailable)return payload;
  const matched=findBackground(payload,state.selectedReference),index=matched?payload.model.backgrounds.indexOf(matched):-1;
  if(require('./stage_camera_shots').validCameraState(state.cameraState))payload.cameraState=state.cameraState;
  payload.selected=index>=0?index:Math.max(0,Math.min(payload.model.backgrounds.length-1,Number(state.selected)||0));
  return payload;
}

function suspendStagePanel(owner, descriptor, reason, services = {}) {
  owner.invalidated=true;owner.generation=(owner.generation||0)+1;owner.unavailable=true;owner.entityIdentity=String(descriptor?.identity||descriptor?.id||'');
  detachStageBrowser(owner);
  panelMessageHandlers.get(owner.panel)?.dispose?.();panelMessageHandlers.delete(owner.panel);openPanels.release(owner.panel);
  const registry=services.contextRegistry||authoringContextRegistry,kind=String(descriptor?.kind||descriptor?.type||'workspace'),ownerFile=typeof descriptor?.ownerFile==='string'?descriptor.ownerFile:'',root=ownerFile?path.dirname(ownerFile):'';
  owner.contextEntry=registry.registerAuthoringPanel(owner.panel,{type:kind,key:ownerFile||owner.entityIdentity||kind,label:String(descriptor?.label||kind),root,ownerDef:kind==='character'?ownerFile:'',files:ownerFile?[ownerFile]:[]});owner.contextModel=registry.getContextModel(owner.contextEntry);
  owner.panel.title=`Stage · ${String(descriptor?.label||'Unavailable')}`;owner.panel.webview.html=(services.unavailableHtml||require('./entity_unavailable_view').entityUnavailableHtml)({surface:'stage.workspace',label:String(descriptor?.label||'Selected entity'),reason});
  return owner;
}

function createStageRetargetAdapter(panel, services = {}) {
  const owner=panelOwners.get(panel);if(!owner)throw new Error('Stage retargeting requires a populated Stage Workspace panel.');
  const resolveTargets=services.resolveTargets||require('./entity_target_resolver').resolveEntityTargets,buildPayload=services.stagePayload||stagePayload,repopulate=services.populate||populate,drafts=services.drafts||stageDrafts;
  const textFor=filename=>{const document=(services.liveDocument||liveDocument)(filename);return document?document.getText():(services.fs||fs).readFileSync(filename,'utf8');};
  return {
    id:'stage.workspace',surfaceId:'stage.workspace',transferPinned:false,
    async supports(){return !owner.disposed;},
    async prepare(transaction){
      if(owner.disposed)return{ok:false,reason:'The Stage Workspace closed during switching.'};
      if(owner.busy)return{ok:false,reason:'Wait for the current Stage Workspace operation to finish.'};
      if(owner.draftStoreFailed)return{ok:false,reason:'The current stage preview draft could not be retained.'};
      await drafts.flush();
      const capture=owner.unavailable?{unavailable:true,descriptor:transaction.from}:{unavailable:false,filename:owner.filename,payload:owner.payload,retainedState:stageRetainedState(owner)};
      if(transaction.to.kind!=='stage')return{ok:true,capture,target:null,retainedState:stageRetainedState(owner)};
      let targets;try{targets=resolveTargets(transaction.to,services);}catch(error){return{ok:true,capture,target:null,targetReason:error.message,retainedState:stageRetainedState(owner)}}
      if(!targets.stage?.available)return{ok:true,capture,target:null,targetReason:targets.stage?.reason||'No stage applies to this entity.',retainedState:stageRetainedState(owner)};
      const filename=targets.stage.filename,text=textFor(filename),retained=transaction.toState?.adapterRetainedState?.['stage.workspace'],payload=restoreStageRetainedState(buildPayload(filename,workspaceExperience('stage',mode('stageUi',vscode.Uri.file(filename))),text),retained);
      return{ok:true,capture,target:{filename,payload,sourceHash:hash(text)},retainedState:stageRetainedState(owner)};
    },
    async validate(_transaction,prepared){if(owner.disposed||owner.busy)return{ok:false,reason:'The Stage Workspace changed while switching.'};if(!prepared.target)return true;return hash(textFor(prepared.target.filename))===prepared.target.sourceHash||{ok:false,reason:'The destination stage changed while switching.'};},
    async commit(transaction,prepared){
      if(!prepared.target){suspendStagePanel(owner,transaction.to,prepared.targetReason||'This entity has no applicable stage resource.',services);prepared.committed=true;return;}
      const rebound=await repopulate(panel,prepared.target.filename,{payload:prepared.target.payload});if(!rebound||path.resolve(rebound.filename)!==path.resolve(prepared.target.filename))throw new Error('The Stage Workspace could not adopt the destination stage.');prepared.committed=true;
    },
    async rollback(transaction,prepared){
      if(!prepared?.committed||prepared.rolledBack)return;
      if(prepared.capture?.unavailable)suspendStagePanel(owner,transaction.from,'This entity has no applicable stage resource.',services);
      else if(prepared.capture?.filename){
        const currentText=textFor(prepared.capture.filename),capturedPayload=prepared.capture.payload,
          payload=capturedPayload&&capturedPayload.sourceHash===hash(currentText)
            ?restoreStageRetainedState(capturedPayload,prepared.capture.retainedState)
            :undefined,
          rebound=await repopulate(panel,prepared.capture.filename,payload?{payload}:{});
        if(!rebound||path.resolve(rebound.filename)!==path.resolve(prepared.capture.filename))throw new Error('The Stage Workspace could not restore its prior exact stage.');
      }
      prepared.rolledBack=true;prepared.committed=false;
    }
  };
}

function stageOpenResources(filename, opening, visited = new Set()) {
  const id = panelKey(filename);
  if (visited.has(id)) return [];
  visited.add(id);
  let text;
  try { text = opening.readResourceText(vscode, filename); } catch (_) { return []; }
  const document = parseDef(text, filename);
  if (kind(document) !== 'stage') return [];
  const resources = [{ filename, role: 'stage' }];
  const model = stageModel(document);
  const sff = resolveAsset(model.sff, filename);
  if (sff) resources.push({ filename: sff, role: 'sff' });
  const modelFile = resolveAsset(model.model, filename);
  if (modelFile) resources.push({ filename: modelFile, role: 'source' });
  for (const info of document.sections.filter(section => section.normalized === 'info')) {
    for (const entry of info.entries) {
      const role = entry.normalized;
      const attached = require('./stage_attached_declarations').isAttachedDeclaration(role);
      if (!attached && !/^round\d+def$/.test(role)) continue;
      const target = resolveAsset(require('./def_model').unquote(entry.value), filename);
      if (!target || !fs.existsSync(target)) continue;
      if (attached) resources.push(...opening.characterResources(target));
      else resources.push(...stageOpenResources(target, opening, visited));
    }
  }
  return resources;
}

async function openStageWorkspace(uri, options = {}) {
  if(options.start)return require('./visual_workspace_start').open('stage');
  let filename = options.forcePicker ? '' : uri && uri.fsPath;
  if(!options.forcePicker&&options.contextHint===true){const target=await require('./visual_resource_open_target').resolveVisualResourceOpen(vscode,'stage',uri);if(target.cancelled)return;filename=target.filename;}
  if (!filename&&!options.forcePicker) {
    const active = vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.uri;
    if (active && /\.def$/i.test(active.fsPath)) {
      try { if (kind(parseDef(fs.readFileSync(active.fsPath, 'utf8'), active.fsPath)) === 'stage') filename = active.fsPath; } catch (_) {}
    }
  }
  if(!filename&&!options.forcePicker)return require('./visual_workspace_start').open('stage');
  if (!filename) {
    filename = await chooseFileOrFolder({ title: 'Open IKEMEN Stage', filters: { 'IKEMEN stage': ['def'] }, extensions: ['def'], predicate: (candidate) => kind(parseDef(fs.readFileSync(candidate, 'utf8'), candidate)) === 'stage', maxDepth: 4, invalidMessage: 'That DEF is not an IKEMEN stage.', emptyMessage: 'No stage DEF files were found in that folder.' });
  }
  if (!filename) return;
  try {
    if (kind(parseDef(fs.readFileSync(filename, 'utf8'), filename)) !== 'stage') return vscode.window.showErrorMessage('Choose a stage DEF containing Camera, StageInfo, and BGDef sections.');
  } catch (error) { return vscode.window.showErrorMessage(`Could not read stage DEF: ${error.message}`); }
  if (options.forcePicker || options.chooseOpenMode || options.contextHint === true || (!uri?.fsPath && !options.preset && !options.restoreBrowserOwner)) {
    const opening = require('./entity_open_modes');
    const mode = await opening.chooseOpenMode(vscode, path.basename(filename));
    if (!mode) return;
    const resources = stageOpenResources(filename, opening);
    if (mode !== opening.VIEWERS_ONLY) {
      return opening.openConnectedText(vscode, mode, opening.entityContext('stage', filename), resources);
    }
    const panel = await openStageWorkspace(vscode.Uri.file(filename), { keepTextHeader: true });
    if (!panel) return;
    await opening.openConnectedViewers(vscode, resources.filter(item => panelKey(item.filename) !== panelKey(filename)), { column: panel.viewColumn });
    panel.reveal(panel.viewColumn, false);
    return panel;
  }
  const existing = openPanels.get(panelKey(filename));
  const targetColumn = options.restoreBrowserOwner ? {viewColumn:vscode.ViewColumn.One,preserveFocus:true} : options.keepTextHeader ? viewerGroup.preferredViewerColumn(vscode.ViewColumn.Active) : await focusedVisualWorkspaceColumn(vscode.ViewColumn.Active);
  if (existing) {
    const owner=panelOwners.get(existing);
    if(!options.restoreBrowserOwner)existing.reveal(targetColumn, false);
    if(owner?.sourceRemoved)await populate(existing,filename);
    else if(options.restoreBrowserOwner&&owner&&!owner.disposed&&!owner.unavailable){
      detachStageBrowser(owner);
      attachStageBrowser(owner);
    }
     return require('./visual_workspace_start').completed('stage',existing); }
  try {
    const panel = trackViewerPanel(vscode.window.createWebviewPanel('ikemenStageWorkspace', `Stage: ${path.basename(filename)}`, targetColumn, { enableScripts: true, retainContextWhenHidden: true }));
    await populate(panel, filename);
    return require('./visual_workspace_start').completed('stage',panel);
  } catch (error) { vscode.window.showErrorMessage(`Could not open stage workspace: ${error.message}`); }
}

async function createStageInteraction(uri) {
 const activeOwners=()=>[...openPanels.values()].map(panel=>panelOwners.get(panel)).filter(owner=>owner&&!owner.disposed&&owner.panel.active&&(!uri?.fsPath||path.resolve(uri.fsPath)===owner.filename));
 let candidates=activeOwners();if(candidates.length===1)return handleStageAttachedEntity(candidates[0]);if(candidates.length>1)return vscode.window.showInformationMessage('Activate one intended Stage Workspace before linking an entity.');
 const filename=uri?.fsPath||vscode.window.activeTextEditor?.document?.fileName;
 if(!filename)return vscode.window.showInformationMessage('Activate the intended Stage Workspace or choose its Stage DEF.');
 try{
  const text=liveDocument(filename)?.getText()??fs.readFileSync(filename,'utf8');if(kind(parseDef(text,filename))!=='stage')throw Error('Choose a Stage DEF; the active document is not a Stage.');
  const panel=await openStageWorkspace(vscode.Uri.file(filename)),owner=panel&&panelOwners.get(panel);
  if(!owner||owner.disposed||path.resolve(owner.filename)!==path.resolve(filename)||!owner.panel.active)throw Error('The exact Stage Workspace could not be activated.');
  return handleStageAttachedEntity(owner);
 }catch(error){Promise.resolve(vscode.window.showErrorMessage('Stage attached entity: '+error.message)).catch(()=>{});return false;}
}

async function handleStageTransition(owner,message,services={}){return handleStageReaction(owner,message,{...services,resultType:'stageTransitionResult',host:require('./stage_area_transition_host')});}
async function handleStageSurface(owner,message,services={}){return handleStageReaction(owner,message,{...services,resultType:'stageSurfaceResult',host:require('./stage_area_surface_host')});}
async function handleStageArea(owner,message,services={}){return handleStageReaction(owner,message,{...services,resultType:'stageAreaResult',host:require('./stage_area_host')});}
async function handleStageReaction(owner,message,services={}){
 require('./stage_authority_diagnostics').record(vscode,{event:'reaction-message',type:message?.type,operation:message?.operation,filename:owner.filename,ownerGeneration:owner.generation,clientGeneration:message?.generation,selected:owner.selected});
 if(owner.busy||owner.disposed||!owner.panel.active)return false;
 const post=m=>{require('./stage_authority_diagnostics').record(vscode,{event:'reaction-post',type:m.type,generation:m.generation,participants:m.participants?.length,filename:owner.filename});return owner.panel.webview.postMessage(m);},reject=message=>post({type:services.resultType||'stageReactionResult',generation:owner.generation,selected:owner.selected,error:message,status:message});
 if(owner.candidateReview||stageBackgroundPreviewDirty(owner)||owner.depthPreviewDirty)return reject('Apply or discard the current Stage preview before authoring a reaction.');
 const filename=owner.filename,selection=JSON.stringify(backgroundReference(owner.payload,owner.selected));let session;owner.busy++;
 try{
  session=await stageModalAuthoringSession(owner,services);
  const assert=()=>{session.assert();if(selection!==JSON.stringify(backgroundReference(owner.payload,owner.selected)))throw Error('Stage selection changed during reaction review.');};
  const result=await (services.host||require('./stage_reaction_host')).handle(owner,message,{api:require('./stage_native_authoring_lease').stageModalApi(vscode,session),assert,post,root:gameRoot(filename),resolveAsset,readText:file=>path.resolve(file).toLowerCase()===path.resolve(filename).toLowerCase()?session.document.getText():liveDocument(file)?.getText()??fs.readFileSync(file,'utf8'),openSource:target=>openStageCode(owner,undefined,target),openParticipantSource:file=>openViewerSource(file,0,currentPoint(owner.filename,'stage',{},owner.panel)),onReviewDispose:callback=>owner.panel.onDidDispose(callback),beginReadonlyReview:isCurrent=>session.beginReadonlyReview(isCurrent),returnToStage:async()=>{await require('./stage_source_review').returnToStageReview(owner,filename,session.authority.generation);await session.restore();}});
  if(result?.stageChanged){if(owner.history){owner.history.undoStack.length=0;owner.history.redoStack.length=0;owner.history.resourceError='Stage and linked sources were edited together. Use native Undo/Redo for this compound edit.';}await(services.refresh||(()=>populate(owner.panel,filename)))();Promise.resolve(vscode.window.showInformationMessage('Applied to unsaved native sources. Save all affected files before testing in game. Native Undo reverts the compound edit.'+(Array.isArray(result.filenames)&&result.filenames.length?'\n'+result.filenames.join('\n'):''))).catch(()=>{});}
  return result;
 }catch(error){return reject(error.message);}
 finally{session?.dispose();owner.busy=Math.max(0,owner.busy-1);(services.publish||publishStageOperationState)(owner);}
}
async function handleStageAttachedEntity(owner,services={}){
 if(owner.busy)return false;const notify=text=>Promise.resolve(vscode.window.showInformationMessage(text)).catch(()=>{});
 if(owner.disposed||!owner.panel.active)return false;
 if(owner.candidateReview||stageBackgroundPreviewDirty(owner)||owner.depthPreviewDirty){notify('Apply or discard the current Stage preview before linking an entity.');return false;}
 const filename=owner.filename,generation=owner.generation;let nativeLease;owner.busy++;
 const workflow=require('./stage_attached_authoring_workflow'),fence=()=>{if(owner.history){owner.history.undoStack.length=0;owner.history.redoStack.length=0;owner.history.resourceError='Attached entity creation is a compound native edit. Use native Undo/Redo after checking the Stage and created files.';}};
 try{
  let document=await(services.nativeDocument||(()=>stageNativeDocument(owner)))();
  if(owner.disposed||owner.filename!==filename||owner.generation!==generation||!owner.panel.active)throw Error('The exact Stage changed while opening native source.');
  let authority=stageAuthority(owner,false);if(!authority)throw Error('Activate the intended Stage Workspace.');
  const diskIdentity=workflow.identity(filename),diskHash=hash(fs.readFileSync(filename));
  const assertCurrent=()=>{assertStageAuthority(owner,authority,false);if(owner.filename!==filename||workflow.identity(filename)!==diskIdentity||hash(fs.readFileSync(filename))!==diskHash)throw Error('The Stage file was changed or replaced during entity review. Nothing was applied.');if(owner.candidateReview||stageBackgroundPreviewDirty(owner)||owner.depthPreviewDirty)throw Error('The Stage preview changed during entity review.');};
  nativeLease=require('./stage_native_authoring_lease').createStageNativeAuthoringLease(owner,document,{diskProof:()=>workflow.identity(filename)+':'+hash(fs.readFileSync(filename)),ownerProof:()=>({filename:owner.filename,generation:owner.generation,disposed:owner.disposed,invalidated:owner.invalidated,active:owner.panel.active,selected:owner.selected,selectedIndices:owner.selectedIndices,context:owner.contextModel?.snapshot?.()}),open:services.nativeDocument||(()=>stageNativeDocument(owner)),adopt:next=>{const fresh=stageAuthority(owner,false),expected={...authority,uri:next.uri?.toString?.()||authority.uri,version:String(next.version)};if(!fresh||JSON.stringify(fresh)!==JSON.stringify(expected))throw Error('Stage ownership, source or selection changed while restoring native authoring. Nothing was applied.');document=next;authority=fresh;}});
  return await workflow.runAttachedAuthoring(vscode,{document,assertCurrent,resolveAsset,restoreNativeDocument:()=>nativeLease.restore(),commit:async(api,doc,plan,env)=>{
   if(!plan.files.size)owner.history?.prepare?.(plan.link.before,plan.link.text,'stage-attached-entity');
   let result;try{result=await workflow.commitAttachedPlan(api,doc,plan,env);}catch(error){if(error.partial){fence();owner.invalidated=true;if(!owner.disposed&&owner.filename===filename)try{await(services.refresh||(()=>populate(owner.panel,filename)))();}catch{}}throw error;}
   if(plan.files.size)fence();else owner.history?.record?.(plan.link.before,plan.link.text,'stage-attached-entity');return result;
  },refresh:services.refresh||(()=>populate(owner.panel,filename))});
 }catch(error){Promise.resolve(vscode.window.showErrorMessage('Stage attached entity: '+error.message)).catch(()=>{});return false;}
 finally{nativeLease?.dispose();owner.busy=Math.max(0,owner.busy-1);(services.publish||publishStageOperationState)(owner);}
}
async function editStageAttachedEntity(owner){
 if(owner.busy||owner.candidateReview||owner.disposed||!owner.panel.active)return false;
 return require('./stage_attached_authoring_navigation').editAttachedEntity(vscode,owner,{nativeDocument:()=>stageNativeDocument(owner),capture:()=>stageAuthority(owner,false),assert:a=>assertStageAuthority(owner,a,false),readText:file=>liveDocument(file)?.getText()??fs.readFileSync(file,'utf8'),resolveAsset,openSource:target=>openStageCode(owner,undefined,target)});
}

async function handleStageRoundAssignment(owner,operation,services={}){
 if(owner.busy||owner.disposed||!owner.panel.active)return false;
 const info=text=>Promise.resolve(vscode.window.showInformationMessage(text)).catch(()=>{});
 if(owner.candidateReview||stageBackgroundPreviewDirty(owner)||owner.depthPreviewDirty){info('Apply or discard the current Stage preview before assigning round Stages.');return false;}
 const filename=owner.filename;let session;owner.busy++;
 try{
  session=await stageModalAuthoringSession(owner,services);
  return await require('./stage_round_assignment_workflow').reviewRoundAssignment(operation,{api:require('./stage_native_authoring_lease').stageModalApi(vscode,session),document:session.document,resolveAsset,restoreNativeDocument:()=>session.restore(),assertCurrent:()=>session.assert(),apply:next=>applyStageMutation(owner,next,'stage-round-assignment',session.authority),refresh:services.refresh||(()=>populate(owner.panel,filename))});
 }catch(error){Promise.resolve(vscode.window.showErrorMessage('Round Stage assignment: '+error.message)).catch(()=>{});return false;}
 finally{session?.dispose();owner.busy=Math.max(0,owner.busy-1);(services.publish||publishStageOperationState)(owner);}
}

async function stageModalAuthoringSession(owner,services={}){
 const filename=owner.filename,generation=owner.generation,open=services.nativeDocument||(()=>stageNativeDocument(owner)),document=await open();if(owner.disposed||owner.filename!==filename||owner.generation!==generation||!owner.panel.active)throw Error('The Stage owner changed while opening native source.');const workflow=require('./stage_attached_authoring_workflow');
 return require('./stage_native_authoring_lease').createStageNativeAuthoringSession(owner,document,{capture:()=>stageAuthority(owner,false),assertAuthority:authority=>assertStageAuthority(owner,authority,false),open,diskProof:()=>workflow.identity(filename)+':'+hash(fs.readFileSync(filename)),ownerProof:()=>({filename:owner.filename,generation:owner.generation,disposed:owner.disposed,invalidated:owner.invalidated,active:owner.panel.active,selected:owner.selected,selectedIndices:owner.selectedIndices,candidateReview:Boolean(owner.candidateReview),previewStarts:owner.previewStarts,depthPreviewDirty:Boolean(owner.depthPreviewDirty),context:owner.contextModel?.snapshot?.()})});
}

async function stageNativeDocument(owner){
 const filename=owner.filename,generation=owner.generation;return require('./stage_native_document').openStageNativeDocument(owner,{api:vscode,nativeDocument:()=>liveDocument(filename),assertRetained:()=>{if(owner.disposed||owner.filename!==filename||owner.generation!==generation||!owner.panel.active)throw Error('Stage owner changed while opening native source.');},adopted:async result=>{const aliases=require('./stage_decode_alias'),alias=aliases.createStageDecodeAlias(owner,result);try{await aliases.rebaseStageDecodeDraft(stageDrafts,owner.draftKey,alias);owner.draftStoreFailed=false;}catch(error){owner.draftStoreFailed=true;try{await owner.panel.webview?.postMessage({type:'stageDraftStoreStatus',ok:false});}catch{}Promise.resolve(vscode.window.showWarningMessage('Stage preview is retained in this session but its decoding baseline could not be stored: '+error.message)).catch(()=>{});}},post:message=>owner.panel.webview?.postMessage(message)});
}
async function openStageCode(owner,controller,target) {
  const filename=owner.filename,generation=owner.generation,notices=require('./stage_terminal_notices').createStageNotices({info:text=>vscode.window.showInformationMessage(text)}),notice=text=>{notices.info(text);notices.flush();return false;};
  if(owner.candidateReview)return notice('Finish or cancel the Stage candidate preview before opening code.');
  if(owner.disposed||!owner.panel.active)return notice('Activate the Stage Workspace before opening Stage Code.');
  // Capture Stage authority after VS Code opens/decodes the DEF, never across that transition.
  try{await stageNativeDocument(owner);}catch(error){return notice('Stage Code could not open the Stage DEF: '+error.message);}
  if(owner.disposed||owner.generation!==generation||owner.filename!==filename||!owner.panel.active)return notice('The active Stage changed while opening Stage Code. Try again.');
  const authority=stageAuthority(owner,false);if(!authority)return notice('Activate the Stage Workspace before opening Stage Code.');
  return require('./stage_code_targets').openStageCode(vscode,{filename,controller,target,originPanel:owner.panel,isReturnOwnerCurrent:()=>!owner.disposed&&owner.filename===filename,isCurrent:()=>{try{assertStageAuthority(owner,authority,false);return true;}catch{return false;}},isRetainedCurrent:()=>!owner.disposed&&owner.generation===generation&&owner.filename===filename&&hash(liveDocument(filename)?.getText()??fs.readFileSync(filename,'utf8'))===authority.fingerprint},{readText:file=>liveDocument(file)?.getText()??fs.readFileSync(file,'utf8'),resolveAsset,projectRoot:gameRoot(filename),...(typeof codePresentation==='function'?{presentation:()=>codePresentation(filename)}:{})});
}
async function openActiveStageCode(uri) {
  const candidates=[...openPanels.values()].map(panel=>panelOwners.get(panel)).filter(owner=>owner&&!owner.disposed&&owner.panel.active&&(!uri?.fsPath||path.resolve(uri.fsPath)===owner.filename));
  if(candidates.length!==1)return vscode.window.showInformationMessage('Open and activate the intended Stage Workspace before using Stage Code.');
  return openStageCode(candidates[0]);
}
function openActiveStageReference(reference) {
  const owners=[...openPanels.values()].map(panel=>panelOwners.get(panel)).filter(owner=>owner&&!owner.disposed&&owner.panel.active);
  const owner=owners.length===1?owners[0]:null;
  const filename=owner?.filename,generation=owner?.generation;
  return require('./stage_reference_picker').openStageReference(vscode,()=>true,owner?{originPanel:owner.panel,isReturnOwnerCurrent:()=>!owner.disposed&&owner.filename===filename&&owner.generation===generation}:undefined,reference);
}

function registerStageWorkspace(context) {
  cameraShotStorage=context.workspaceState;
  codePresentation=filename=>vscode.commands.executeCommand('ikemen.authoringWorkspace.resolvePresentation',{sessionId:filename});
  stageDrafts = new FormDrafts(context.workspaceState, 'ikemaker.stagePreviewDrafts.v1');
  visualComponents = createVisualComponentLibrary(context.globalState || context.workspaceState);
  context.subscriptions.push(require('./stage_variant_history_events').registerStageVariantHistoryEvents(vscode,{owners:()=>[...openPanels.values()].map(panel=>panelOwners.get(panel)).filter(Boolean),publish:publishStageOperationState}));
  context.subscriptions.push(
    vscode.commands.registerCommand('ikemen.stage.openWorkspace', openStageWorkspace),vscode.commands.registerCommand('ikemen.stage.openStart',()=>require('./visual_workspace_start').open('stage')),
    vscode.commands.registerCommand('ikemen.stage.createInteraction', createStageInteraction),
    vscode.commands.registerCommand('ikemen.stage.openCode', openActiveStageCode),
    vscode.commands.registerCommand('ikemen.stage.openReference', openActiveStageReference),
    vscode.commands.registerCommand('ikemen.stage.launchRig', launchStageRig),
    vscode.window.registerWebviewPanelSerializer('ikemenStageWorkspace', { async deserializeWebviewPanel(panel, state) {
      if (!state || !state.filename || !fs.existsSync(state.filename)) { panel.dispose(); return; }
      try { await populate(panel, state.filename); } catch (error) { panel.dispose(); vscode.window.showErrorMessage(`Could not restore stage workspace: ${error.message}`); }
    } })
  );
  if(vscode.workspace.onDidChangeTextDocument)context.subscriptions.push(vscode.workspace.onDidChangeTextDocument(event=>{for(const panel of openPanels.values()){const owner=panelOwners.get(panel);if(owner&&!owner.disposed)stageFighterWorkflow.invalidateFighterFile(owner,event.document.fileName);if(owner&&!owner.disposed&&owner.candidateReview&&path.resolve(event.document.fileName)===owner.filename){owner.candidateCanvas?.cancel('Stage source changed; candidate review cancelled. Nothing was applied.');owner.invalidated=true;owner.generation++;const refresh=()=>!owner.disposed?populate(owner.panel,owner.filename):false;owner.queue=(owner.queue||Promise.resolve()).then(refresh,refresh).catch(error=>vscode.window.showWarningMessage('Stage candidate could not refresh: '+error.message));continue;}if(!owner||owner.disposed||owner.busy||path.resolve(event.document.fileName)!==owner.filename)continue;owner.invalidated=true;owner.generation++;clearTimeout(owner.refreshTimer);owner.refreshTimer=setTimeout(()=>{const operation=()=>!owner.disposed&&!owner.busy?populate(panel,owner.filename):false;owner.queue=(owner.queue||Promise.resolve()).then(operation,operation).catch(error=>vscode.window.showWarningMessage(`Stage Workspace could not refresh safely: ${error.message}`));},180);}}));
  if(vscode.workspace.onDidCloseTextDocument)context.subscriptions.push(vscode.workspace.onDidCloseTextDocument(document=>{for(const panel of openPanels.values()){const owner=panelOwners.get(panel);if(!owner||owner.disposed||path.resolve(document.fileName).toLowerCase()!==path.resolve(owner.filename).toLowerCase())continue;const retainedClose=require('./stage_native_authoring_lease').retainStageNativeClose(owner,document);require('./stage_authority_diagnostics').record(vscode,{event:'native-stage-close',filename:owner.filename,beforeGeneration:owner.generation,afterGeneration:owner.generation+(retainedClose?0:1),retained:retainedClose,activeLease:Boolean(owner.nativeAuthoringLease),version:document.version,dirty:document.isDirty,participants:owner.stageSurface?.participants?.length});if(retainedClose)continue;require('./stage_refresh_retry').markCleanRefresh(owner,document);owner.candidateCanvas?.cancel();owner.invalidated=true;owner.generation++;const operation=()=>{if(owner.disposed||owner.busy)return false;const removed=require('./stage_source_removed');return removed.stageSourceAbsent(owner.filename)?removed.showStageSourceRemoved(owner,{current:()=>panelOwners.get(panel)===owner,detach:()=>detachStageBrowser(owner)}):populate(panel,owner.filename);};owner.queue=(owner.queue||Promise.resolve()).then(operation,operation).catch(error=>vscode.window.showWarningMessage(`Stage Workspace could not rebind after the source closed: ${error.message}`));}}));
}

module.exports = { createStageToolbar,stageAirLegacyToolbarIntent,stageSourceSaveAvailability,handleStageTransition,handleStageSurface,handleStageArea,handleStageReaction,handleStageRoundAssignment,handleStageAttachedEntity,editStageAttachedEntity,stageNativeDocument,handleStageRebuild,reviewStageVariant,stageCandidateCanvas,stageBackgroundPreviewDirty, storeStagePreviewDraft, handleStageLive, reviewSeamAlignment, reviewFloorAlignment, openStageCode, openActiveStageCode, registerStageWorkspace, openStageWorkspace, createStageInteraction, stagePayload, stageHtml, stageSpriteHandoff, resolveAsset, gameRoot, stageQuickControlsClientScript, stageToolbarModel, backgroundReference, findBackground, applyStageMutation, stageAuthority, assertStageAuthority, validStageMessage, finalizeStageClose, stageRetainedState, restoreStageRetainedState, suspendStagePanel, createStageRetargetAdapter, normalizeStageBrowserSelection, applyStageBrowserSelection, stageBrowserCommit, stageBrowserModel, stageBrowserOwnerKey, attachStageBrowser, detachStageBrowser, publishStageBrowser, routeStageBrowserAction, stageComparisonAvailability, stageRigControlAvailability, stagePreviewSelectionAvailability, stagePreviewFitScale, forwardStageBrowserControl, acceptStageControlAck, activeStageCompanion, openStageBrowserDefault };
