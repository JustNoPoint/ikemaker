'use strict';
const {projectSources}=require('./palette_source_projection');
const sourceBridge=require('./palette_source_bridge');
const { paletteIdentityDisplay } = require('./palette_identity_display');
const paletteSpriteAssociations=require('./palette_sprite_associations');
const truecolorEdit=require('./sprite_truecolor_edit');
const selectablePalette = require('./selectable_palette');
const paletteControls = require('./palette_assignment_controls');

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const vscode = require('vscode');
const { readSff, parseSffBuffer, resolvedSprite, resolvedPalette, paletteRgba, paletteAct, spritePng, spriteDataUri, spriteIndexPlane } = require('./sff_reader');
const { readAct, writeAct, INDEX_ORDER, REVERSED_ORDER } = require('./act_palette_order');
const { pngPaletteRgba, paletteLibraryFiles, safePaletteSource, paletteSourceLabel, retainedPaletteActOrder } = require('./palette_library');
const paletteLibraryLifecycle = require('./palette_library_lifecycle');
const { createScratchPaletteDocument, actAlphaLossEligibility } = require('./palette_scratch_document');
const { paletteAco, paletteGpl, palettePackReadme, paletteSwatchPng, bufferWithPaletteReplacement } = require('./palette_editor');
const { batchPalettePreflight, stagePaletteBatch, stagePalette, readPalettePlan } = require('./palette_plan');
const { hash, transactionalWrite, transactionalWriteSet, optionsFromConfig } = require('./mutation_safety');
const { ACTION: LINK_IMAGE, createImageLinkHost } = require('./palette_image_link_host');
const { paletteWorkspaceService, fileEvidence, planEvidence, sameEvidence } = require('./palette_workspace_service');
const { paletteDraftSaveAvailability, paletteDraftSaveIdentity } = require('./palette_workspace_save');
const { applyPaletteWorkspaceRoute, initialPaletteSelection } = require('./palette_workspace_route');
const { WORKSHOP_TASKS } = require('./palette_workshop_routes');
const { PAINT_REPLACEMENT,paintFocusSupported,samePaintSprite,samePaintPalette } = require('./sff_paint_layer_routes');
const SFF_PAINT_TOOL = Symbol('live SFF paint layer tool');
const workshopOwnerOpen = require('./palette_workshop_owner_open');
const { inspectImages, batchSummary } = require('./palette_import_assistant');
const organizer = require('./palette_workspace_organizer');
const { sourceHtml, presentationSession, templateIntakePresentation } = require('./palette_workspace_view');
const { GRID_SIZES } = require('./palette_workshop_editing_layout');
const assetWorkspace = require('./asset_workspace');
const { handleLaunchMessage } = require('./launch_controls');
const collectiveModel = require('./palette_collective_model');
const { writeCollectiveCopies, verifyReceiptFile } = require('./palette_collective_copy_writer');
const collectiveIntake = require('./palette_collective_intake');
const { PaletteDomainRegistry } = require('./palette_domain_registry');
const { buildMatrix, inventory, validateReturnContext, filterCoordinates } = require('./palette_matrix_model');
const domainModel = require('./palette_domain_model');
const { PaletteDomainAuthoring } = require('./palette_domain_authoring');
const migrationModel = require('./palette_index_migration_model');
const migrationSources = require('./palette_index_migration_sources');
const layoutSffCandidate = require('./palette_layout_sff_candidate');
const csWorkspace = require('./palette_cs_workspace_actions');
const templateCompanion = require('./palette_template_controls_companion');
const collectiveNavigation = require('./palette_collective_navigation');
const { PaletteIndexMigrationStore } = require('./palette_index_migration_store');
const { writeStandaloneCopies, prepareSffHandoff, verifySffHandoff } = require('./palette_index_migration_writer');
const familyPlanner = require('./palette_family_planner');
const familyTopology = require('./palette_family_topology_candidate');
const familyColors = require('./palette_family_color_assignment');
const familyWriter = require('./palette_family_candidate_writer');
const primaryTemplateWriter = require('./palette_primary_template_candidate_writer');
const familyTemplate = require('./palette_family_template_sync');
const templatePlacement = require('./palette_template_placement_draft');
const gallerySyncReview = require('./palette_gallery_sync_review');
const legendRecovery = require('./palette_unindexed_legend_recovery');
const syncConflictReview = require('./palette_sync_conflict_review');
const needsPaletteHandoff = require('./sff_needs_palette_handoff');
const { PaletteReplacementRuleStore, normalizeRule } = require('./palette_replacement_rule_store');
const reverseSync = require('./palette_reverse_sync_candidate');
const paletteReferenceAudit = require('./palette_reference_audit');
const { compactPaletteSlots } = require('./palette_slot_compaction');
const { PaletteSlotCompactionAuthority } = require('./palette_slot_compaction_authority');
const { PaletteReductionController } = require('./palette_reduction_controller');
const imageTemplateLayout = require('./palette_image_template_layout');
const templateSheet = require('./palette_template_sheet');
const templateIntake = require('./palette_template_intake');
const { verifyReceiptFile: verifyReductionReceipt } = require('./palette_reduction_copy_writer');
const { PaletteBulkController } = require('./palette_bulk_controller');
const bulkScanner = require('./palette_bulk_gallery_scan');
const { PaletteTemporaryLifecycleStore } = require('./palette_temporary_lifecycle_store');
const { createHandoff, verifyHandoff } = require('./palette_workspace_handoff_contract');
const { PaletteWorkshopCertificationLedger } = require('./palette_workshop_certification_ledger');
const interactionModel = require('./palette_workshop_interaction_model');
const { spriteDisplayColors } = require('./palette_sprite_editor_client');
const constraintModel = require('./palette_workshop_constraints');
const pixelPicker = require('./palette_workshop_pixel_picker');
const abPreview = require('./palette_workshop_ab_preview');
const usefulAnimation = require('./palette_useful_animation_model');
const candidateModel = require('./palette_workshop_candidate_model');
const candidateComparisonModel = require('./palette_workshop_candidate_comparison_model');
const previewSets = require('./palette_workshop_preview_sets');
const selectiveTransfer = require('./palette_workshop_selective_transfer');
const externalConflict = require('./palette_workshop_external_conflict');
const { readIndexedPng, encodeIndexedPng } = require('./palette_indexed_png');
const scratchDocument = require('./palette_scratch_document');
const { PaletteScratchService, evidence: scratchEvidence } = require('./palette_scratch_service');
const { html: scratchHtml } = require('./palette_scratch_view');
const { reviewAndStageScratchPlan } = require('./palette_scratch_handoff');
const { disposeOtherPalettePanels, singleFlight } = require('./palette_panel_lifecycle');
const { PaletteSyncedImageAuthoring } = require('./palette_synced_image_authoring');
const paletteWorkshopDrop = require('./palette_workshop_drop');
const { PaletteBankSelectionStore } = require('./palette_bank_selection_store');
const { preferredViewerColumn } = require('./viewer_group');
const templateSwatchGroups = require('./palette_template_swatch_groups');
const templateTablePlace = require('./palette_template_table_place');
const imageSessionCache = require('./palette_image_session_cache');
const templateLabelRaster = require('./palette_template_label_raster');
const { encodeLayeredPsd } = require('./palette_layered_psd');
const csSffModel = require('./palette_cs_sff_model');
const { createSffBuildSpecification } = require('./sff_build_specification');
const { createSffV21Bytes } = require('./sff_v21_writer');
const { decodePng } = require('./palette_index_organizer_model');
const { encodeBmp, encodePcx24 } = require('./palette_merged_image_export');
const templateFinalization = require('./palette_template_finalization');

const TEMPLATE_SWATCH_LAYER_ID = 'ikemaker:template-swatches';
const TEMPLATE_FILLER_LAYER_ID = 'ikemaker:template-filler';
function palettePreviewSession(service,filename){
  const session=service.snapshot(filename),observed=fileEvidence(filename,true);
  if(!session.applyAllowed)throw new Error(`Palette Workspace draft is stale (${(session.staleReasons||[]).join(', ')||'authority'} changed). Preview/review it again before continuing.`);
  if(!sameEvidence(session.target,observed))throw new Error('The SFF changed after this palette preview was prepared. Reload the Palette Workshop before previewing the animation again.');
  return session;
}
function templateShowcaseVisual(image,state={}){
  if(!image?.decoded||!Number.isInteger(image.width)||!Number.isInteger(image.height)||!Buffer.isBuffer(image.decoded.rgba))return{contentHash:String(image?.imageId||''),pose:null,colorCounts:[...(image?.colorCounts||[])]};
  const packed=id=>{const rgba=String(id||'').split(',').map(Number);return rgba.length===4&&rgba.every(Number.isInteger)?rgba[0]*16777216+rgba[1]*65536+rgba[2]*256+rgba[3]:-1},ignoredIds=Object.entries(state.dispositions||{}).filter(([,value])=>value==='ignore').map(([id])=>id),ignoredPacked=new Set(ignoredIds.map(packed).filter(value=>value>=0)),display=state.templateDisplay||{},backgroundMode=display.backgroundMode==='index'?'index':'color',backgroundIndex=Math.max(0,Math.min(255,Number(display.backgroundIndex)||0)),backgroundColorId=String(display.backgroundColorId||state.cleanupFillColorId||''),backgroundPacked=packed(backgroundColorId),rectangles=(state.excludedRegions||[]).filter(item=>!item.inventoryHash||item.inventoryHash===state.inventoryHash||item.inventoryHash===state.reviewedInventoryHash).filter(item=>item.scope==='all-images'||item.imageId===image.imageId).map(item=>{const rect=item.rect||item,x=Math.max(0,Math.floor(Number(rect.x)||0)),y=Math.max(0,Math.floor(Number(rect.y)||0));return{x,y,right:Math.min(image.width,x+Math.max(0,Math.ceil(Number(rect.width)||0))),bottom:Math.min(image.height,y+Math.max(0,Math.ceil(Number(rect.height)||0)))}}).filter(rect=>rect.right>rect.x&&rect.bottom>rect.y),insideRegion=(x,y)=>{for(const rect of rectangles)if(x>=rect.x&&x<rect.right&&y>=rect.y&&y<rect.bottom)return true;return false},rgba=image.decoded.rgba,indices=image.decoded.indices,visible=(x,y)=>{if(insideRegion(x,y))return false;const pixel=y*image.width+x,at=pixel*4,alpha=rgba[at+3];if(!alpha)return false;const value=rgba[at]*16777216+rgba[at+1]*65536+rgba[at+2]*256+alpha;if(ignoredPacked.has(value))return false;if(backgroundMode==='index'&&Buffer.isBuffer(indices)&&indices[pixel]===backgroundIndex)return false;if(backgroundMode==='color'&&backgroundPacked>=0&&value===backgroundPacked)return false;return true},counts=collectiveModel.colorCountsOutsideRegions(image,rectangles.map(rect=>({x:rect.x,y:rect.y,width:rect.right-rect.x,height:rect.bottom-rect.y})),backgroundMode==='color'&&backgroundColorId?[...ignoredIds,backgroundColorId]:ignoredIds);const sampleSize=32,mask=Buffer.alloc(sampleSize*sampleSize);let left=sampleSize,top=sampleSize,right=-1,bottom=-1;for(let sy=0;sy<sampleSize;sy++)for(let sx=0;sx<sampleSize;sx++){const x=Math.min(image.width-1,Math.floor((sx+.5)*image.width/sampleSize)),y=Math.min(image.height-1,Math.floor((sy+.5)*image.height/sampleSize));if(!visible(x,y))continue;mask[sy*sampleSize+sx]=1;left=Math.min(left,sx);top=Math.min(top,sy);right=Math.max(right,sx);bottom=Math.max(bottom,sy)}const pose=Buffer.alloc(256);if(right>=left&&bottom>=top){const width=right-left+1,height=bottom-top+1;for(let py=0;py<16;py++)for(let px=0;px<16;px++){const sx=Math.min(right,left+Math.floor((px+.5)*width/16)),sy=Math.min(bottom,top+Math.floor((py+.5)*height/16));pose[py*16+px]=mask[sy*sampleSize+sx]}}const size=Buffer.alloc(8);size.writeUInt32LE(image.width,0);size.writeUInt32LE(image.height,4);return{contentHash:crypto.createHash('sha256').update(size).update(rgba).digest('hex'),pose,colorCounts:[...counts].filter(([,count])=>count>0).map(([colorId,count])=>({colorId,count}))};
}
function templatePoseNovelty(visual,selectedVisuals){if(!visual?.pose||!selectedVisuals.length)return 1;let nearest=1;for(const selected of selectedVisuals){if(!selected?.pose)continue;let distance=0;for(let index=0;index<visual.pose.length;index++)distance+=Math.abs(visual.pose[index]-selected.pose[index]);nearest=Math.min(nearest,distance/(visual.pose.length*4))}return nearest;}
function templateEffectiveCollective(collective,state={}){const hidden=new Set(state.hiddenIntakeImageIds||[]),visuals=new Map(),totals=new Map(),images=collective.images.map(image=>{const visual=templateShowcaseVisual(image,{...state,inventoryHash:collective.inventoryHash});visuals.set(image.imageId,visual);if(!hidden.has(image.imageId))for(const item of visual.colorCounts)totals.set(item.colorId,(totals.get(item.colorId)||0)+item.count);return{...image,colorCounts:visual.colorCounts}}),entries=[...totals].map(([colorId,count])=>({colorId,rgba:colorId.split(',').map(Number),count}));return{collective:{...collective,images,entries},visuals};}
function templateUniqueSelection(collective, state = {}, imageIds = []) {
  const effective = templateEffectiveCollective(collective, state);
  const known = new Map(effective.collective.images.map(image => [image.imageId, image]));
  const requested = [...new Set((imageIds || []).map(String))].filter(id => known.has(id));

  // Explicitly chosen layers/frames are trusted only when the raw image's exact
  // filename AND byteHash match a source receipt entry (composites excluded).
  const receiptKeys = new Set();
  const receipts = Array.isArray(state.sourceReceipts) ? state.sourceReceipts : [];
  for (const receipt of receipts) {
    const entries = Array.isArray(receipt?.selected) ? receipt.selected : [];
    for (const item of entries) {
      if (!item || (item.kind !== 'layer' && item.kind !== 'frame')) continue;
      if (receipt.mode !== (item.kind === 'frame' ? 'frames' : 'layers')) continue;
      if (typeof item.filename !== 'string' || !item.filename) continue;
      if (typeof item.byteHash !== 'string' || !item.byteHash) continue;
      receiptKeys.add(item.filename + '\u0000' + item.byteHash);
    }
  }
  const rawById = new Map(
    (Array.isArray(collective?.images) ? collective.images : [])
      .map(image => [String(image.imageId), image])
  );
  const isChosenSource = id => {
    const raw = rawById.get(id);
    return !!raw
      && typeof raw.filename === 'string'
      && typeof raw.byteHash === 'string'
      && receiptKeys.has(raw.filename + '\u0000' + raw.byteHash);
  };

  const seen = new Set(), selectedImageIds = [];
  for (const id of requested) {
    const identity = effective.visuals.get(id).contentHash;
    if (isChosenSource(id)) {
      // Distinct chosen frames/layers may share pixels (GIF delays, PSD layers).
      selectedImageIds.push(id);
      seen.add(identity);
      continue;
    }
    if (seen.has(identity)) continue;
    seen.add(identity);
    selectedImageIds.push(id);
  }

  const covered = new Set();
  for (const id of selectedImageIds)
    for (const item of known.get(id).colorCounts) covered.add(item.colorId);
  const required = effective.collective.entries.map(item => item.colorId);
  const missingColorIds = required.filter(id => !covered.has(id));
  return {
    selectedImageIds,
    requestedCount: requested.length,
    minimumCoverageCount: Number(state.coverageSelection?.recommendedImageIds?.length || 0),
    finalCount: selectedImageIds.length,
    missingColorIds,
    complete: missingColorIds.length === 0,
    duplicateOmittedCount: requested.length - selectedImageIds.length,
    poseDiversityApplied: false
  };
}


function templateShowcaseSelection(collective, state = {}, requestedCount = 8, spacingPercent = 0) {
  const minimumCount = Math.max(1, Math.min(Math.max(1, collective.images.length), Math.trunc(Number(requestedCount) || 1)));
  const percent = Math.max(0, Math.min(100, Number(spacingPercent) || 0));
  const distance = percent ? Math.max(1, Math.round(collective.images.length * percent / 100)) : 0;
  const sourceOrder = [...collective.images].sort((a, b) => a.order - b.order);
  const positions = new Map(sourceOrder.map((image, position) => [image.imageId, position]));
  const ignored = new Set(Object.entries(state.dispositions || {}).filter(([, value]) => value === 'ignore').map(([id]) => id));
  if (state.cleanupFillColorId) ignored.add(String(state.cleanupFillColorId));
  const excluded = new Set(state.excludedPoseImageIds || []);
  const pinned = new Set(state.pinnedPoseImageIds || []);
  const { collective: working, visuals } = templateEffectiveCollective(collective, state);
  const eligibleImages = working.images.filter(image => !excluded.has(image.imageId));
  const representatives = new Map();
  const eligible = new Set();
  for (const image of eligibleImages) {
    const id = image.imageId;
    const retainedCounts = image.colorCounts.filter(item => !ignored.has(item.colorId))
      .map(({ colorId, count }) => [colorId, count]).sort();
    const identity = JSON.stringify([visuals.get(id).contentHash, retainedCounts]);
    const prior = representatives.get(identity);
    if (prior && !pinned.has(id)) continue;
    if (prior && !pinned.has(prior)) eligible.delete(prior);
    representatives.set(identity, id);
    eligible.add(id);
  }
  const duplicateOmittedCount = eligibleImages.length - eligible.size;
  const coverage = collectiveModel.selectCoverageImages(working, {
    ignoredColorIds: [...ignored],
    eligibleImageIds: [...eligible],
    pinnedImageIds: [...pinned],
  });
  const selected = [];
  const spacingExceptions = [];
  const positionTooClose = id => distance > 0 && selected.some(other => Math.abs(positions.get(id) - positions.get(other)) < distance);
  const representation = new Map();
  const add = (image, reason) => {
    if (positionTooClose(image.imageId)) spacingExceptions.push({ imageId: image.imageId, reason });
    selected.push(image.imageId);
    for (const item of image.colorCounts) {
      if (!ignored.has(item.colorId)) representation.set(item.colorId, (representation.get(item.colorId) || 0) + 1);
    }
  };
  const imageById = new Map(working.images.map(image => [image.imageId, image]));
  for (const row of coverage.rows) add(imageById.get(row.imageId), pinned.has(row.imageId) ? 'pinned' : 'retained-color coverage');
  const mandatoryIds = new Set(selected);
  const remaining = working.images.filter(image => eligible.has(image.imageId) && !mandatoryIds.has(image.imageId));
  while (selected.length < minimumCount && remaining.length) {
    const floor = Math.min(...working.entries.map(item => ignored.has(item.colorId) ? Number.MAX_SAFE_INTEGER : (representation.get(item.colorId) || 0)));
    const selectedVisuals = selected.map(id => visuals.get(id));
    const spaced = remaining.filter(image => !positionTooClose(image.imageId));
    const score = image => {
      const retained = image.colorCounts.filter(item => !ignored.has(item.colorId));
      const least = retained.filter(item => (representation.get(item.colorId) || 0) === floor);
      return {
        image,
        leastColors: least.length,
        leastPixels: least.reduce((sum, item) => sum + item.count, 0),
        weighted: retained.reduce((sum, item) => sum + Math.log2(item.count + 1) / (1 + (representation.get(item.colorId) || 0)), 0),
        distinct: retained.length,
        pixels: retained.reduce((sum, item) => sum + item.count, 0),
        novelty: templatePoseNovelty(visuals.get(image.imageId), selectedVisuals),
        area: image.width * image.height,
        order: image.order,
      };
    };
    const ranked = (spaced.length ? spaced : remaining).map(score).sort((a, b) => b.leastColors - a.leastColors || b.leastPixels - a.leastPixels || b.weighted - a.weighted || b.distinct - a.distinct || b.pixels - a.pixels || b.novelty - a.novelty || a.area - b.area || a.order - b.order);
    const next = ranked[0].image;
    add(next, 'requested minimum');
    remaining.splice(remaining.indexOf(next), 1);
  }
  return {
    selectedImageIds: selected,
    requestedCount: minimumCount,
    minimumCoverageCount: coverage.selectedImageIds.length,
    finalCount: selected.length,
    missingColorIds: coverage.missingColorIds,
    complete: coverage.complete,
    duplicateOmittedCount,
    poseDiversityApplied: selected.length > 1,
    spacing: { percent, distance, exceptions: spacingExceptions },
  };
}
const contributingColorCache = new WeakMap();
function contributingColors(collective, state) {
  const hidden = new Set(state.hiddenIntakeImageIds || []);
  if (!hidden.size) return null;
  const regions = (state.excludedRegions || []).filter(r => r.inventoryHash === collective.inventoryHash);
  const key = JSON.stringify([[...hidden].sort(), regions]);
  const cached = contributingColorCache.get(collective);
  if (cached?.key === key) return cached.colors;
  const colors = new Set();
  for (const image of collective.images) {
    if (hidden.has(image.imageId)) continue;
    const rects = regions.filter(r => r.scope === 'all-images' || r.imageId === image.imageId);
    const ids = rects.length ? collectiveModel.colorCountsOutsideRegions(image, rects).keys() : image.colorCounts.map(c=>c.colorId);
    for (const id of ids) colors.add(id);
  }
  contributingColorCache.set(collective,{key,colors});
  return colors;
}
function retainedTemplateColors(collective,state={}){const ignored=new Set(Object.entries(state.dispositions||{}).filter(([,value])=>value==='ignore').map(([id])=>id)),cleanupFill=String(state.cleanupFillColorId||'');if(cleanupFill)ignored.add(cleanupFill);const contributions=contributingColors(collective,state);return collective.entries.filter(item=>!ignored.has(item.colorId)&&(!contributions||contributions.has(item.colorId))).map(item=>({colorId:item.colorId,rgba:item.rgba||item.colorId.split(',').map(Number)}));}
function darkestTemplateImageColor(collective,state={}){const colors=retainedTemplateColors(collective,state).map(item=>item.colorId);return colors.sort((left,right)=>templateSwatchGroups.luminance(left)-templateSwatchGroups.luminance(right)||left.localeCompare(right))[0]||'0,0,0,255';}
function templateAnnotationColorId(session,collective){const saved=String(session.organizer?.templateDecorations?.annotationColorId||''),valid=/^(?:\d{1,3},){3}\d{1,3}$/.test(saved)&&saved.split(',').map(Number).every(value=>Number.isInteger(value)&&value>=0&&value<=255);return valid?saved:darkestTemplateImageColor(collective,session.collective);}
// The color, order, dimming and name a Compose list asks for. It applies to that one read and is stored nowhere.
function referenceListView(view) {
  if (!view || typeof view !== 'object') return null;
  const color = String(view.activeColorId || '');
  return { activeColorId: /^(\d{1,3},){3}\d{1,3}$/.test(color) ? color : '', matchSort: String(view.matchSort || ''), focusMode: String(view.focusMode || ''),
    name: String(view.name || '').trim().slice(0, 200).toLowerCase() };
}
function exactTemplateOrderPalette(session) {
  const authority=session.organizer?.templatePaletteAuthority;
  if(!authority?.filename)return {colors:null,error:''};
  try {
    const info=fs.lstatSync(authority.filename);
    if(!info.isFile()||info.size!==authority.byteLength||info.size>64*1024*1024)throw Error('The reference palette changed.');
    if(hash(fs.readFileSync(authority.filename))!==authority.byteHash)throw Error('The reference palette changed.');
    return {colors:paletteWorkshopDrop.exactColors(authority.colors),byteHash:authority.byteHash,error:''};
  } catch(error){return {colors:null,error:error.message};}
}
function buildTemplateSwatchLayers(collective,state={},settings={}){
  const colors=retainedTemplateColors(collective,state),byId=new Map(colors.map(color=>[color.colorId,color])),normalized=templateSwatchGroups.normalize(settings,colors.map(color=>color.colorId)),annotationColorId=String(settings.annotationColorId||darkestTemplateImageColor(collective,state));if(!normalized.enabled)return{layers:[],settings:normalized,colors,annotationColorId};
  let orderError='';
  const layers=normalized.groups.filter(group=>group.colorIds.length).map(group=>{
    let visualColors=group.colorIds;
    if(group.order==='palette-index'){
      try{visualColors=templateSwatchGroups.orderColors(visualColors,'palette-index',settings.orderPaletteColors);}
      catch(error){orderError=error.message;}
    }
    const groupColors=visualColors.map(colorId=>byId.get(colorId)).filter(Boolean),columns=Math.min(normalized.columns,Math.max(1,groupColors.length)),rows=Math.max(1,Math.ceil(groupColors.length/columns)),swatchWidth=Math.max(1,columns*normalized.cellSize+Math.max(0,columns-1)*normalized.gap),labelHeight=normalized.showLabels?7:0,width=Math.max(swatchWidth,normalized.showLabels?templateLabelRaster.measure(group.name):1),height=Math.max(1,labelHeight+rows*normalized.cellSize+Math.max(0,rows-1)*normalized.gap),rgba=Buffer.alloc(width*height*4);if(normalized.showLabels)templateLabelRaster.draw(rgba,width,group.name,annotationColorId,0,0);groupColors.forEach((color,index)=>{const x=(index%columns)*(normalized.cellSize+normalized.gap),y=labelHeight+Math.floor(index/columns)*(normalized.cellSize+normalized.gap);for(let py=0;py<normalized.cellSize;py++)for(let px=0;px<normalized.cellSize;px++){const at=((y+py)*width+x+px)*4;for(let channel=0;channel<4;channel++)rgba[at+channel]=color.rgba[channel]??(channel===3?255:0)}});return{image:{imageId:`${TEMPLATE_SWATCH_LAYER_ID}:${group.id}`,name:group.name},sprite:{width,height,rgba,sourceRect:{x:0,y:0,width,height},empty:false},colors:groupColors,group:{...group,labelColorId:annotationColorId}}});return{layers,settings:normalized,colors,annotationColorId,orderError};
}
function buildTemplateSwatchLayer(collective,state={},settings={}){const built=buildTemplateSwatchLayers(collective,state,{...settings,showLabels:false});if(!built.settings.enabled||!built.layers.length)return null;const first=built.layers[0];return{...first,image:{...first.image,imageId:TEMPLATE_SWATCH_LAYER_ID},settings:built.settings,colors:first.colors};}
function buildTemplateFillerLayer(settings,annotationColorId=''){if(!settings?.fillerEnabled)return null;const color=String(settings.fillerColorId).split(',').map(Number),cell=Math.max(2,Number(settings.cellSize)||12),name='Group padding',labelHeight=settings.showLabels===false?0:7,width=Math.max(cell,labelHeight?templateLabelRaster.measure(name):cell),height=labelHeight+cell,rgba=Buffer.alloc(width*height*4),labelColor=String(annotationColorId||settings.fillerColorId);if(labelHeight)templateLabelRaster.draw(rgba,width,name,labelColor,0,0);for(let y=labelHeight;y<height;y++)for(let x=0;x<cell;x++){const at=(y*width+x)*4;rgba[at]=color[0];rgba[at+1]=color[1];rgba[at+2]=color[2];rgba[at+3]=255}return{image:{imageId:TEMPLATE_FILLER_LAYER_ID,name},sprite:{width,height,rgba,sourceRect:{x:0,y:0,width,height},empty:false},filler:{colorId:settings.fillerColorId,purpose:'named-group-separator',transparentIndex:false}};}
function templateDecorationModel(session,collective){const swatches=templateSwatchGroups.normalize(session.organizer?.templateSwatches||{},retainedTemplateColors(collective,session.collective).map(item=>item.colorId)),annotationColorId=templateAnnotationColorId(session,collective),defaultAnnotationColorId=darkestTemplateImageColor(collective,session.collective),groups=swatches.groups.map(group=>{const sourceDarkestColorId=[...group.colorIds].sort((left,right)=>templateSwatchGroups.luminance(left)-templateSwatchGroups.luminance(right)||left.localeCompare(right))[0]||'0,0,0,255';return{id:group.id,name:group.name,sourceDarkestColorId,darkestColorId:annotationColorId,labelColorId:annotationColorId}}),byId=new Map(groups.map(group=>[group.id,group])),lines=(session.organizer?.templateDecorations?.lines||[]).map(line=>{const group=byId.get(String(line.groupId||''))||groups[0];return{x1:Number(line.x1)||0,y1:Number(line.y1)||0,x2:Number(line.x2)||0,y2:Number(line.y2)||0,extendStart:line.extendStart===true,extendEnd:line.extendEnd===true,thickness:Math.max(1,Math.min(32,Math.trunc(Number(line.thickness)||1))),groupId:group?.id||'',colorId:annotationColorId}}),history=session.organizer?.templateDecorationHistory||{};return{groups,lines,annotationColorId,defaultAnnotationColorId,canUndo:Array.isArray(history.undo)&&history.undo.length>0,canRedo:Array.isArray(history.redo)&&history.redo.length>0,undoLabel:String(history.undo?.at?.(-1)?.label||''),redoLabel:String(history.redo?.at?.(-1)?.label||''),textColorPolicy:'shared-template-annotation-color'};}
function templateDecorationHistoryPush(session,before,after,label){const prior=session.organizer?.templateDecorationHistory||{},entry={before:JSON.parse(JSON.stringify(before||[])),after:JSON.parse(JSON.stringify(after||[])),label:String(label||'Separator edit')},undo=[...(Array.isArray(prior.undo)?prior.undo:[]),entry].slice(-30);return{undo,redo:[]}}
function templateDecorationHistoryStep(session,direction){const prior=session.organizer?.templateDecorationHistory||{},undo=[...(Array.isArray(prior.undo)?prior.undo:[])],redo=[...(Array.isArray(prior.redo)?prior.redo:[])];if(direction==='undo'){const entry=undo.pop();if(!entry)throw new Error('No separator change is available to undo.');redo.push(entry);return{lines:entry.before,history:{undo,redo:redo.slice(-30)},label:entry.label}}const entry=redo.pop();if(!entry)throw new Error('No separator change is available to redo.');undo.push(entry);return{lines:entry.after,history:{undo:undo.slice(-30),redo},label:entry.label}}
function cropVisiblePrepared(prepared,working){const byId=new Map(prepared.map(item=>[item.image.imageId,item])),items=[],output=[];for(const item of working.items){const entry=byId.get(item.imageId),sprite=entry?.sprite;if(!sprite||!Buffer.isBuffer(sprite.rgba))continue;let left=sprite.width,top=sprite.height,right=-1,bottom=-1;for(let y=0;y<sprite.height;y++)for(let x=0;x<sprite.width;x++)if(sprite.rgba[(y*sprite.width+x)*4+3]){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y)}if(right<left||bottom<top)continue;const width=right-left+1,height=bottom-top+1,rgba=Buffer.alloc(width*height*4);for(let y=0;y<height;y++)sprite.rgba.copy(rgba,y*width*4,((top+y)*sprite.width+left)*4,((top+y)*sprite.width+left+width)*4);items.push({...item,x:item.x+left,y:item.y+top,width,height});output.push({...entry,sprite:{...sprite,width,height,rgba,sourceRect:{x:(sprite.sourceRect?.x||0)+left,y:(sprite.sourceRect?.y||0)+top,width,height},empty:false}})}return{prepared:output,contentLayout:{...working,items,layoutHash:working.layoutHash}};}
function finalizedTemplate(session,collective,sources){
  const images=sources.prepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height}));
  const working=imageTemplateLayout.normalize(session.organizer?.templateImageLayout||{},images);
  const workingDecorations=templateDecorationModel(session,collective);
  const visible=cropVisiblePrepared(sources.prepared,working);
  sources.prepared=visible.prepared;
  const projection=templateFinalization.finalize({workingLayout:visible.contentLayout,decorations:workingDecorations,background:sources.display.canvasBackground,inventoryHash:collective.inventoryHash,padding:imageTemplateLayout.DEFAULT_EXPORT_PADDING,maximumPixels:imageTemplateLayout.MAX_PIXELS});
  return{images,working,workingDecorations,prepared:visible.prepared,layout:projection.outputLayout,decorations:projection.outputDecorations,finalization:projection};
}
function opaqueTemplateBackgroundLayer(layout,background){const width=layout.canvas.width,height=layout.canvas.height,color=templateSheet.canvasColor(background),rgba=Buffer.alloc(width*height*4);for(let at=0;at<rgba.length;at+=4)rgba.set(color,at);return{name:'Canvas background (bottom layer)',x:0,y:0,width,height,rgba};}
function layeredTemplatePsdLayers(layout,prepared,decorations,background){const byId=new Map(prepared.map(item=>[item.image.imageId,item])),layers=[opaqueTemplateBackgroundLayer(layout,background)];for(const item of layout.items){const source=byId.get(item.imageId);if(!source)throw new Error(`Layered PSD source is missing for ${item.imageId}.`);layers.push({name:source.image.name,x:item.x,y:item.y,width:item.width,height:item.height,rgba:source.sprite.rgba})}if(decorations.lines.length){const rgba=Buffer.alloc(layout.canvas.width*layout.canvas.height*4);for(const line of decorations.lines)templateSheet.paintLine(rgba,layout.canvas.width,layout.canvas.height,line);layers.push({name:'Manual separator lines',x:0,y:0,width:layout.canvas.width,height:layout.canvas.height,rgba})}return layers}
function finalizationSidecarRecord(finalized){return{version:1,padding:finalized.finalization.padding,contentBoundsWorld:finalized.finalization.contentBoundsWorld,offset:finalized.finalization.offset,canvas:finalized.finalization.canvas,workingLayoutHash:finalized.working.layoutHash,finalizationHash:finalized.finalization.finalizationHash};}
function templateCompletionOptions(message={}){const value=message.completion&&typeof message.completion==='object'?message.completion:{};return{paletteTableFinished:value.paletteTableFinished!==false,saveImageSession:value.saveImageSession===true,savePaletteTemplate:value.savePaletteTemplate===true,resetWorkshop:value.resetWorkshop===true};}
function templateCheckpointWrites(root,session,collective,paletteSidecar,completion,existing=[]){const base=path.basename(existing[0]?.[0]||'template'),writes=[],used=new Set(existing.map(item=>path.resolve(item[0]).toLowerCase()));if(completion.saveImageSession){const output=path.join(root,base+'.image-session.ikemaker.json');if(!used.has(path.resolve(output).toLowerCase()))writes.push([output,Buffer.from(`${JSON.stringify(imageSessionCache.createImageSessionDocument(collective,session))}\n`)])}if(completion.savePaletteTemplate){const output=path.join(root,base+'.palette-template.ikemaker.json');if(!used.has(path.resolve(output).toLowerCase()))writes.push([output,Buffer.from(`${JSON.stringify(paletteSidecar,null,2)}\n`)])}return writes;}
function templateIndexedPalettePlan(session,collective){
  const retained=retainedTemplateColors(collective,session.collective),settings=templateSwatchGroups.normalize(session.organizer?.templateSwatches||{},retained.map(item=>item.colorId)),fillId=String(session.collective?.cleanupFillColorId||session.organizer?.templateDisplay?.backgroundColorId||'0,0,0,0'),fill=fillId.split(',').map(Number),indexZero=settings.indexZeroRgb?[...settings.indexZeroRgb,0]:fill.length===4&&fill.every(Number.isFinite)?[fill[0],fill[1],fill[2],0]:[0,0,0,0],colors=[indexZero.slice()],indexByColorId=new Map(),duplicateIndexes=[],reservedIndexes=[],fillerIndexes=[],paddingIndexes=[],groups=settings.groups.filter(group=>group.colorIds.length),gap=settings.fillerEnabled?settings.effectiveGroupGap:0,filler=settings.fillerEnabled?settings.fillerColorId.split(',').map(Number):null;
  // Enabled filler pads every unassigned slot too (even when the filler is hidden or the gap is zero); disabled filler keeps opaque black padding.
  const padSlot=()=>filler?filler.slice():[0,0,0,255];
  const draft=session.organizer?.templateIndexDraft,assignedIds=new Set(groups.flatMap(group=>group.colorIds));
  if(draft&&draft.inventoryHash&&draft.inventoryHash===collective.inventoryHash&&Array.isArray(draft.assigned)){
    const used=new Set([0]),follows=new Set(draft.placed?draft.follows||[]:[]);
    // A color that stands at more than one index keeps all of them; pixels use the last one listed.
    for(const item of draft.assigned){const colorId=String(item?.colorId||''),index=Math.trunc(Number(item?.index));if(!assignedIds.has(colorId)||follows.has(colorId)||index<1||index>255||used.has(index))continue;used.add(index);if(indexByColorId.has(colorId))duplicateIndexes.push({colorId,index:indexByColorId.get(colorId)});indexByColorId.set(colorId,index)}
    // Reserve retained separators before placing new colors so new assignments skip reserved gaps; corrupt or conflicting reservations fail loudly.
    if(filler&&Array.isArray(draft.fillerIndexes)){
      const reserved=new Set();
      for(const value of draft.fillerIndexes){
        const index=Number(value);
        if(!Number.isInteger(index)||index<1||index>255)throw new Error('The retained partial index table has a corrupt padding separator index.');
        if(reserved.has(index))continue;
        if(used.has(index))throw new Error('The retained partial index table reserves a padding separator index that conflicts with an assigned color.');
        reserved.add(index);used.add(index);fillerIndexes.push(index);
      }
    }
    // Slots kept free between groups in the arranged table. They hold the padding color and take no other color.
    if(draft.placed)for(const value of [...(filler?[]:draft.fillerIndexes||[]),...(draft.reservedIndexes||[])]){const index=Number(value);if(Number.isInteger(index)&&index>0&&index<256&&!used.has(index)){used.add(index);reservedIndexes.push(index)}}
    for(const colorId of groups.flatMap(group=>group.colorIds)){if(indexByColorId.has(colorId))continue;let index=1;while(index<=255&&used.has(index))index++;if(index>255)throw new Error('The retained partial index table has no free cell for another assigned color.');used.add(index);indexByColorId.set(colorId,index)}
    while(colors.length<256)colors.push(padSlot());
    for(const[colorId,index]of indexByColorId)colors[index]=colorId.split(',').map(Number);
    for(const item of duplicateIndexes)colors[item.index]=item.colorId.split(',').map(Number);
    for(const index of fillerIndexes)colors[index]=filler.slice();
    for(let index=1;index<256;index++)if(!used.has(index)||reservedIndexes.includes(index))paddingIndexes.push(index);
    let nextIndex=1;while(nextIndex<=255&&used.has(nextIndex))nextIndex++;
    return{colors,indexByColorId,duplicateIndexes,reservedIndexes,fillerIndexes,paddingIndexes,settings,indexZero,fillId,requestedGroupGap:settings.groupGap,effectiveGroupGap:gap,nextIndex};
  }
  for(let groupIndex=0;groupIndex<groups.length;groupIndex++){for(const colorId of groups[groupIndex].colorIds){if(indexByColorId.has(colorId))continue;indexByColorId.set(colorId,colors.length);colors.push(colorId.split(',').map(Number))}if(groupIndex<groups.length-1)for(let slot=0;slot<gap;slot++){fillerIndexes.push(colors.length);colors.push(filler.slice())}}
  if(colors.length>256)throw new Error('The reviewed color groups and padding gaps exceed 256 palette indexes. Reduce the requested group gap or remove duplicate groups.');
  const used=new Set([0,...indexByColorId.values(),...fillerIndexes]);
  while(colors.length<256){paddingIndexes.push(colors.length);colors.push(padSlot())}
  let nextIndex=1;while(nextIndex<=255&&used.has(nextIndex))nextIndex++;
  return{colors,indexByColorId,duplicateIndexes,reservedIndexes,fillerIndexes,paddingIndexes,settings,indexZero,fillId,requestedGroupGap:settings.groupGap,effectiveGroupGap:gap,nextIndex};
}
function templateIndexedSheet(pngBytes,session,collective,options={}){
  const plan=templateIndexedPalettePlan(session,collective);if(!plan.settings.complete)throw new Error('Finish assigning every retained color before saving an indexed template image.');
  const decoded=decodePng(pngBytes),colors=plan.colors.map(color=>color.slice()),indices=Buffer.alloc(decoded.width*decoded.height),fillRgb=plan.fillId.split(',').slice(0,3).map(Number),fillOpaque=fillRgb.length===3&&fillRgb.every(Number.isFinite)?`${fillRgb[0]},${fillRgb[1]},${fillRgb[2]},255`:'';
  if(fillOpaque)colors[0]=[...plan.indexZero.slice(0,3),255];
  // Export choice: only the written slot 0 alpha changes. Its RGB and every index and other entry stay as planned.
  if(options.transparentIndexZero===true)colors[0]=[...colors[0].slice(0,3),0];
  for(let pixel=0,at=0;pixel<indices.length;pixel++,at+=4){const rgba=[decoded.rgba[at],decoded.rgba[at+1],decoded.rgba[at+2],decoded.rgba[at+3]],id=rgba.join(',');let index=id===fillOpaque||id===plan.fillId?0:plan.indexByColorId.get(id);if(!Number.isInteger(index)&&plan.settings.fillerEnabled&&id===plan.settings.fillerColorId)index=plan.fillerIndexes[0]??plan.paddingIndexes[0];if(!Number.isInteger(index))throw new Error(`The flattened template contains ${id}, which is not represented by the completed palette table. Return to the CS & Palette Index Editor to resolve a custom background or truecolor alpha blend before exporting.`);indices[pixel]=index}
  return{bytes:encodeIndexedPng({width:decoded.width,height:decoded.height},indices,colors),plan,indexPlaneHash:hash(indices),paletteHash:hash(Buffer.from(colors.flat())),backgroundEntry:colors[0],indices,width:decoded.width,height:decoded.height};
}
function* preparedCollectiveSpriteSteps(session,collective){const ignored=Object.entries(session.collective?.dispositions||{}).filter(([,value])=>value==='ignore').map(([id])=>id),regions=session.collective?.excludedRegions||[];for(const image of collective.images){const applicable=regions.filter(item=>item.inventoryHash===collective.inventoryHash&&(item.scope==='all-images'||item.imageId===image.imageId)),prepared=collectiveModel.excludeColorsRgba(image.decoded,ignored,applicable);yield {image,prepared,modified:prepared.changed>0}}}
function paletteOnlySettings(session,collective,mode='manual'){
  const colorZero=String(session.collective?.cleanupFillColorId||session.organizer?.templateDisplay?.backgroundColorId||'');if(!colorZero)throw new Error('Assign the transparent color before generating a palette. That exact color becomes protected index 0.');
  const retained=retainedTemplateColors(collective,session.collective).map(item=>item.colorId),quick=mode==='quick',groups=[{id:'palette-colors',name:quick?'Quick palette':'Palette colors',order:quick?'light-to-dark':'manual',colorIds:retained}];
  return templateSwatchGroups.normalize({enabled:false,showLabels:false,cellSize:12,gap:0,columns:16,groupGap:0,fillerEnabled:false,groups},retained);
}
function preparedCollectiveSprites(session,collective){return [...preparedCollectiveSpriteSteps(session,collective)];}
async function readBatchSteps(iterator,total,{signal,onProgress}={}){
  let step, count=0;
  while(!signal?.aborted){
    if(count%8===0){await new Promise(resolve=>setImmediate(resolve));if(signal?.aborted)return null;}
    step=iterator.next();
    if(step.done)return step.value;
    count++;
    if(count%8===0||count===total)onProgress?.({phase:'prepare',completed:count,total});
  }
  return null;
}

function* paletteIndexedCopySteps(filename,session,collective,{sffCandidate=false}={}){
  const plan=templateIndexedPalettePlan(session,collective);if(!plan.settings.complete)throw new Error('Assign every retained color before saving the palette and indexed sprite copies.');
  // Only a new SFF 2.1 candidate uses the explicit alpha. ACT and legacy
  // imports retain their ordinary transparent-index contract.
  const alpha = sffCandidate ? plan.settings.indexZeroAlpha || 0 : 0;
  plan.colors[0][3] = alpha;
  const prepared=[],base=(path.basename(filename,path.extname(filename))||'palette').replace(/[^A-Za-z0-9._-]+/g,'-'),used=new Set(),items=[];
  for(const item of preparedCollectiveSpriteSteps(session,collective)){const imageIndex=prepared.length;prepared.push(item);const indices=Buffer.alloc(item.prepared.width*item.prepared.height);for(let pixel=0,at=0;pixel<indices.length;pixel++,at+=4){const id=collectiveModel.rgbaId(item.prepared.rgba.subarray(at,at+4));if(item.prepared.rgba[at+3]===0||id===plan.fillId)indices[pixel]=0;else{const mapped=plan.indexByColorId.get(id);if(!Number.isInteger(mapped))throw new Error(`The completed palette does not contain color ${id} used by ${item.image.name}.`);indices[pixel]=mapped}}let name=path.basename(item.image.name||item.image.filename||`sprite-${imageIndex+1}.png`,path.extname(item.image.name||item.image.filename||''))+'-indexed.png',candidate=name,suffix=2;while(used.has(candidate.toLowerCase()))candidate=path.basename(name,'.png')+'-'+suffix+++'.png';used.add(candidate.toLowerCase());const bytes=encodeIndexedPng(item.prepared,indices,plan.colors),decoded=readIndexedPng(bytes);items.push({item,imageIndex,name:candidate,bytes,decoded});yield null}
  const actName=base+'-palette.act',metadataName=base+'-palette.ikemaker.json',metadata={schema:'ikemaker.palette-indexed-image-output',version:1,createdAt:new Date().toISOString(),inventoryHash:collective.inventoryHash,mode:String(session.organizer?.templatePaletteOnly?.mode||'template-image'),palette:{act:actName,transparentIndex:alpha===0?0:null,transparentColorId:alpha===0?plan.fillId:null,colors:plan.colors,groups:plan.settings.groups,requestedGroupGap:plan.requestedGroupGap,effectiveGroupGap:plan.effectiveGroupGap,filler:plan.settings.fillerEnabled?{colorId:plan.settings.fillerColorId}:null},sprites:{count:items.length,sourceFiles:collective.evidence.map(item=>item.filename)}};
  return{base,plan,prepared,items,actName,metadataName,metadata,actBytes:writeAct(plan.colors,INDEX_ORDER)};
}

function paletteIndexedCopyPlan(filename,session,collective) {
  const steps=paletteIndexedCopySteps(filename,session,collective);
  let step=steps.next();
  while(!step.done)step=steps.next();
  return step.value;
}

const paintLayerOwnerChanged = new WeakMap();

function bindPaletteCharacterOwner(panel, filename, options = {}) {
  const owners = options.ownerDef ? [options.ownerDef] : options.ownerDefs || [];
  const candidates = new Set(owners.filter(def => typeof def === 'string' && path.isAbsolute(def)).map(def => path.resolve(def)));
  const archive = path.resolve(filename).toLowerCase();
  const exact = [...candidates].filter(def => {
    let text;
    try { text = fs.readFileSync(def, 'utf8'); } catch (_) { return false; }
    const document = require('./def_model').parseDef(text, def);
    if (!options.airDestination && !require('./character_picker').isCharacterDef(def, document)) return false;
    const assigned = require('./related_work').resolveAssigned(def, text);
    return assigned.sff && path.resolve(assigned.sff).toLowerCase() === archive;
  });
  if (exact.length !== 1) return false;
  const policy = require('./character_view_policy');
  if (policy.hasCharacterPanel(panel)) policy.rebindCharacterPanel(panel, filename, exact);
  else {
    policy.registerCharacterPanel(panel, filename, 'palette', undefined, { ownerDefs: exact, onOwnersChanged:()=>{
      paintLayerOwnerChanged.get(panel)?.();
      require('./palette_workshop_destinations').ownerChanged(panel);
    }});
    require('./palette_workshop_destinations').ownerChanged(panel);
  }
  require('./shared_workspace_header').attachObserver(panel, 'palette.workspace');
  return true;
}

async function paletteWorkspaceColumn(options = {}) {
  const suspended = !options.keepTextHeader && await vscode.commands.executeCommand('ikemen.textToolbar.suspendForVisualViewer');
  if (suspended) return vscode.window.tabGroups?.activeTabGroup?.viewColumn || vscode.ViewColumn.One;
  return preferredViewerColumn(vscode.ViewColumn.Beside);
}

function hasPaletteTaskDraft(filename, session, owner) {
  if (owner?.busy || owner?.inlineSource || owner?.paletteImages?.intakeToken || owner?.paletteImages?.review || owner?.imageLink?.isOpen() ||
      session.preview?.dirty || session.candidate?.baseline || session.context.needsPaletteHandoff ||
      session.externalConflict || session.selectiveTransfer ||
      (session.migration?.operationId && session.migration.status !== 'adopted') ||
      session.family?.template?.placementDraft || session.family?.template?.conflictReview ||
      session.family?.reverseSync?.reviewInput || (session.bulk?.operationId && session.bulk.status !== 'verified') ||
      ['choosing', 'reviewed', 'running', 'adopted-cleanup-required'].includes(session.buildAttempt?.status)) return true;
  const plan = readPalettePlan(filename);
  return Boolean(plan.palettes?.length || plan.deletions?.length || plan.shifts?.length);
}

function mutationOptions(filename, label, overrides = {}) { return optionsFromConfig(vscode, filename, label, { backup: false, ...overrides }); }
function colorsFromFile(filename, order = INDEX_ORDER) { const bytes = fs.readFileSync(filename); return /\.png$/i.test(filename) ? pngPaletteRgba(bytes) : readAct(bytes, order); }
function exactPalette(archive, selection) { const index = Number(selection?.physicalIndex); const palette = archive.palettes[index]; if (!palette || palette.group !== Number(selection.group) || palette.number !== Number(selection.number)) throw new Error('The selected physical palette changed. Select and review it again.'); return palette; }
function paletteSyncNavigationPatch(session) { if (session?.context?.kind !== 'existing-sff') throw new Error('Palette image sync requires an exact existing SFF target. Open the character SFF first.'); return { context: { section: 'palette-family' } }; }
function paletteSourceKey(filename) { const resolved=path.resolve(filename);return process.platform==='win32'?resolved.toLowerCase():resolved; }
function adoptedFamilyFileStamp(filename) {
  const stat = fs.lstatSync(filename, { bigint: true });
  if (!stat.isFile() || stat.ino === 0n || stat.nlink !== 1n ||
      paletteSourceKey(fs.realpathSync(filename)) !== paletteSourceKey(filename)) {
    throw new Error('Family adoption requires exact regular files without links.');
  }
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':');
}
function paletteSourceId(filename, origin = 'added') { return `palette-${origin}-${crypto.createHash('sha256').update(Buffer.from(paletteSourceKey(filename))).digest('hex').slice(0,24)}`; }
function boundedPaletteSourceRows(tray = [], folderFiles = [], limit = candidateModel.MAX_CANDIDATES, pinnedPath = '') {
  const cap=Math.max(1,Number(limit)||candidateModel.MAX_CANDIDATES),addedPaths=tray.map(item=>path.resolve(item.filename)),addedKeys=new Set(addedPaths.map(paletteSourceKey)),addedRows=tray.map(item=>({filename:path.resolve(item.filename),origin:'added',id:item.id||paletteSourceId(item.filename,'source'),removable:true,addedAt:item.addedAt||''})),folderPaths=folderFiles.map(filename=>path.resolve(filename)),folderCandidates=folderPaths.filter(filename=>!addedKeys.has(paletteSourceKey(filename))),pin=pinnedPath?path.resolve(pinnedPath):'',pinKey=pin?paletteSourceKey(pin):'',pinAdded=pinKey?addedRows.find(item=>paletteSourceKey(item.filename)===pinKey):null;
  if(pinKey&&!pinAdded&&!folderCandidates.some(filename=>paletteSourceKey(filename)===pinKey))folderCandidates.push(pin);
  const rows=addedRows.slice(0,cap),room=Math.max(0,cap-rows.length);for(const filename of folderCandidates.slice(0,room))rows.push({filename,origin:'folder',id:paletteSourceId(filename,'folder'),removable:false});
  if(pinKey&&!rows.some(item=>paletteSourceKey(item.filename)===pinKey)){const pinned=pinAdded||{filename:pin,origin:'folder',id:paletteSourceId(pin,'folder'),removable:false};if(rows.length>=cap)rows.pop();rows.push(pinned);}
  const visibleKeys=new Set(rows.map(item=>paletteSourceKey(item.filename))),omittedAddedCount=addedRows.filter(item=>!visibleKeys.has(paletteSourceKey(item.filename))).length,omittedFolderCount=folderCandidates.filter(filename=>!visibleKeys.has(paletteSourceKey(filename))).length;
  const authorizedFolderPaths=pinKey&&!pinAdded&&!folderPaths.some(filename=>paletteSourceKey(filename)===pinKey)?folderPaths.concat(pin):folderPaths;
  return{rows,addedPaths,folderPaths:authorizedFolderPaths,omittedAddedCount,omittedFolderCount};
}
function resolvedCandidateIndex(files = [], retainedPath = '', fallback = 0) {
  const exact=retainedPath?files.findIndex(filename=>paletteSourceKey(filename)===paletteSourceKey(retainedPath)):-1;
  return exact>=0?exact:Math.max(0,Math.min(Math.max(0,files.length-1),Number(fallback)||0));
}
function libraryTrayRemovalPlan({ tray = [], items = [], files = [], folderPaths = [], ids = [], clear = false, activeCandidate = '', stagedSources = [] } = {}) {
  const requested=clear?new Set(tray.map(item=>String(item.id))):new Set(ids.map(String));
  if(!requested.size)return{retained:tray,removedEntries:[],stagedRetained:0,message:'Select one or more Added sources first.'};
  const visibleById=new Map(items.map(item=>[String(item.id),item]));
  if(!clear)for(const id of requested){const item=visibleById.get(id);if(!item||!item.removable)throw new Error('Only files in the Added tray can be removed. Folder discoveries stay read-only.');}
  const folderKeys=new Set(folderPaths.concat(items.filter(item=>item.origin==='folder').map(item=>files[item.index])).map(paletteSourceKey)),removedEntries=tray.filter(item=>requested.has(String(item.id)));
  if(activeCandidate&&removedEntries.some(item=>paletteSourceKey(item.filename)===paletteSourceKey(activeCandidate))&&!folderKeys.has(paletteSourceKey(activeCandidate)))throw new Error('This source is the active candidate. Use it in the retained draft or Restore prior draft before removing it.');
  const retained=tray.filter(item=>!requested.has(String(item.id))),stagedKeys=new Set(stagedSources.map(paletteSourceKey)),stagedRetained=removedEntries.filter(item=>stagedKeys.has(paletteSourceKey(item.filename))).length;
  return{retained,removedEntries,stagedRetained,message:removedEntries.length?'':'No removable Added sources matched the current tray.'};
}
function paletteOwnerChain(archive, start) { const chain=[],seen=new Set();let at=Number(start);while(Number.isInteger(at)&&!seen.has(at)&&archive.palettes[at]){chain.push(at);seen.add(at);const palette=archive.palettes[at];if(palette.dataSize!==0)break;at=Number(palette.link);}return chain; }
function workshopPaletteCatalog(archive) {
  return archive.palettes.map(palette => ({
    ...palette,
    ...paletteIdentityDisplay(archive, palette),
    physicalIndex: palette.index,
    linked: palette.dataSize === 0,
    ownerPhysicalIndex: resolvedPalette(archive, palette.index)?.index ?? null,
    colors: paletteRgba(archive, palette.index)
  }));
}
function workshopAirAnimations(filename,ownerPanel){
  const owners=require('./character_view_policy').characterPanelOwners(ownerPanel);
  const options=owners.length?{ownerDefs:owners}:{};
  const context=require('./sff_assigned_air').airSources(filename,options);
  const animations=require('./sff_viewer').nearbyAirAnimations(filename,options,context);
  const [def]=owners, [source]=context.files;
  if(owners.length!==1 || context.files.length!==1 || !source.assigned || source.dirty ||
     require('./authoring_context_registry').isClosingOwner(def) ||
     vscode.workspace.textDocuments?.some(doc=>doc.isDirty && typeof doc.fileName==='string' &&
       paletteSourceKey(doc.fileName)===paletteSourceKey(def)))return animations;
  const {fileStamp}=require('./sff_workspace_destinations'), airStamp=fileStamp(source.filename), defStamp=fileStamp(def);
  if(!defStamp || !airStamp)return animations;
  const sourceKey=hash(Buffer.from(JSON.stringify([filename,def,defStamp,source.filename,airStamp,source.text])));
  return animations.map(animation=>({...animation,proofKey:hash(Buffer.from(JSON.stringify([sourceKey,animation.id])))}));
}
function pixelPickToken(archive,sprite,plane=spriteIndexPlane(archive,sprite)){return pixelPicker.previewToken({resourceHash:hash(archive.buffer),sprite:{physicalIndex:sprite.index,group:sprite.group,number:sprite.number},indexPlane:plane});}

function reviewableReplacementSource(archive,row){
  const id=row.group+','+row.number;
  if(archive.header.legacy)throw Error('This sprite replacement workflow requires an SFF v2 archive.');
  if(id==='59000,0'||id==='59000,1')throw Error('This protected template sprite cannot be replaced through Creator.');
  if(archive.sprites.some(other=>other.index!==row.index&&other.group===row.group&&other.number===row.number))
    throw Error('Sprite '+id+' has multiple physical rows. Resolve that identity before reviewing a replacement.');
  if([24,32].includes(row.colorDepth)){
    const plane=truecolorEdit.exactPlane(archive,row);
    return {plane,token:plane.token,palette:null,truecolor:true};
  }
  if(![5,8].includes(row.colorDepth)||!row.dataSize)throw Error('Select a stored indexed sprite. For a linked sprite, open its physical source.');
  const palette=archive.palettes[row.paletteIndex], owner=palette&&resolvedPalette(archive,palette.index);
  if(!owner?.dataSize||!Number.isInteger(owner.colors)||owner.colors<1||owner.colors>256||owner.dataSize<owner.colors*4)
    throw Error('This indexed sprite has no verified stored palette.');
  const plane=spriteIndexPlane(archive,row);
  if(plane.width*plane.height>1048576)throw Error('This indexed sprite exceeds the Workshop paint editor limit.');
  return {plane,token:pixelPickToken(archive,row,plane),palette:paletteSpriteAssociations.identity(palette),truecolor:false};
}

function pickInteractionPixel(archive,selection,message){const sprite=archive.sprites[Number(selection?.physicalIndex)];if(!sprite||sprite.group!==Number(selection?.group)||sprite.number!==Number(selection?.number))throw new Error('The selected physical sprite changed. Select and review it again.');const plane=spriteIndexPlane(archive,sprite),expected=pixelPickToken(archive,sprite,plane),observed=String(message?.previewToken||'');if(!/^[0-9a-f]{64}$/i.test(observed)||observed.toLowerCase()!==expected)throw new Error('The sprite preview changed before the pixel click was applied. Click the refreshed preview again.');return pixelPicker.pickExactIndex(plane,message.u,message.v);}
function legendResolutionMaps(review,retained={}){const resolutions=review?{}:{...(retained.resolutions||{})},replacements=review?{}:{...(retained.replacements||{})};for(const [id,decision]of Object.entries(review?.resolutions||{})){const occurrence=(review.occurrences||[]).find(item=>`${item.imageId}:${item.x},${item.y}:${item.code}`===id),source=occurrence?.rgba?.join(',');if(!source)continue;if(decision.action==='resolve-to-index'){if(replacements[source])throw new Error(`RGBA ${source} has both index and replacement resolutions.`);if(Object.prototype.hasOwnProperty.call(resolutions,source)&&resolutions[source]!==Number(decision.index))throw new Error(`RGBA ${source} has conflicting reviewed index resolutions.`);resolutions[source]=Number(decision.index);}else if(decision.action==='replace'){const target=(decision.rgba||[]).map(Number).join(',');if(Object.prototype.hasOwnProperty.call(resolutions,source))throw new Error(`RGBA ${source} has both index and replacement resolutions.`);if(replacements[source]&&replacements[source]!==target)throw new Error(`RGBA ${source} has conflicting reviewed replacement colors.`);replacements[source]=target;}}return{resolutions,replacements};}
function exactLegendRecoverySource(evidence){const filename=path.resolve(evidence?.filename||''),stat=fs.lstatSync(filename);if(!stat.isFile()||stat.isSymbolicLink())throw new Error('The submitted palette image is no longer a regular file. Start recovery again.');const bytes=fs.readFileSync(filename),source={filename,byteHash:hash(bytes),byteLength:bytes.length};if(source.byteHash!==evidence.byteHash||source.byteLength!==evidence.byteLength)throw new Error('The submitted palette image changed after conflict review. Start recovery again.');return{source,bytes};}
function paletteBuildPlanModel(filename, session = paletteWorkspaceService().snapshot(filename)) {
  const plan = readPalettePlan(filename), target = fileEvidence(filename, true), observedPlan = planEvidence(filename), additions = plan.palettes || [], deletions = plan.deletions || [], shifts = plan.shifts || [], count = additions.length + deletions.length;
  const sameTarget = session.target?.filename === target.filename && session.target?.byteHash === target.byteHash && Number(session.target?.byteLength) === target.byteLength, samePlan = session.plan?.exists === observedPlan.exists && session.plan?.byteHash === observedPlan.byteHash && Number(session.plan?.byteLength) === observedPlan.byteLength;
  const ready = count > 0 && sameTarget && samePlan && !session.stale;
  const blocker = count === 0 ? 'No reviewed palette plan is staged.' : !sameTarget ? 'The active SFF changed after review. Reopen or review the plan again.' : !samePlan ? 'The staged plan changed. Review the refreshed plan before building.' : session.stale ? `The workspace is stale (${(session.staleReasons || []).join(', ')} changed).` : '';
  const items = additions.slice(0, 100).map(item => ({ kind: item.kind === 'alias' ? 'alias' : 'add', label: `${Number(item.group)},${Number(item.number)} · ${String(item.name || path.basename(item.source || 'palette'))}` })).concat(deletions.slice(0, 100).map(item => ({ kind: 'delete', label: `${Number(item.group)},${Number(item.number)} · delete` })));
  return { ready, blocker, count, additions: additions.length, deletions: deletions.length, shifts: shifts.length, target: { filename: target.filename, basename: path.basename(target.filename), byteHash: target.byteHash, byteLength: target.byteLength }, plan: { filename: observedPlan.filename, byteHash: observedPlan.byteHash, byteLength: observedPlan.byteLength }, items, omitted: Math.max(0, count - items.length) };
}
function replayLegendRecovery(recovery,review=null){const exact=exactLegendRecoverySource(recovery?.source),maps=legendResolutionMaps(review,recovery);return{result:legendRecovery.recover({bytes:exact.bytes,imageId:exact.source.filename,imageLabel:path.basename(exact.source.filename),zoneDocument:recovery.zoneDocument,resolutions:maps.resolutions,replacements:maps.replacements}),source:exact.source,maps};}
async function confirmLegendRecoveryCopy(recovery,chooseSave){const before=replayLegendRecovery(recovery);if(!before.result.ready)throw new Error('The retained resolutions no longer produce an exact indexed copy. Review the remaining conflicts.');const destination=await chooseSave(before);if(!destination)return null;const after=replayLegendRecovery(recovery);if(!after.result.ready)throw new Error('The retained resolutions no longer produce an exact indexed copy. Review the remaining conflicts.');return{destination:path.resolve(destination),replayed:after};}
function paletteAbModel(archive,session,sprite,embeddedColors,draftColors,discoveredAir=null){const context=session.context?.returnContext;let air=discoveredAir;if(!air&&context?.kind==='air'){try{const filename=path.resolve(context.airPath),stat=fs.lstatSync(filename);if(stat.isFile()&&!stat.isSymbolicLink()){const bytes=fs.readFileSync(filename);air={text:bytes.toString('utf8'),expectedHash:String(context.airByteHash||''),actualHash:hash(bytes),actionNumber:context.actionNumber,frameIndex:context.frameIndex,sourceLine:context.sourceLine,referencedSprite:context.referencedSprite};}}catch(_){air={expectedHash:String(context.airByteHash||''),actualHash:'',actionNumber:context.actionNumber,frameIndex:context.frameIndex,sourceLine:context.sourceLine,referencedSprite:context.referencedSprite};}}return abPreview.create({archive,sprite,embeddedColors,draftColors,render:spriteDataUri,air});}
function exactReadableFile(filename,maximumBytes,label){const resolved=path.resolve(filename),stat=fs.lstatSync(resolved);if(!stat.isFile()||stat.isSymbolicLink())throw new Error(`${label} is not an exact regular file.`);if(stat.size>maximumBytes)throw new Error(`${label} exceeds the bounded discovery limit.`);const open=(vscode.workspace.textDocuments||[]).find(document=>!document.isClosed&&path.resolve(document.fileName).toLowerCase()===resolved.toLowerCase());if(open?.isDirty)throw new Error(`Save or revert ${path.basename(resolved)} before finding an exact animation preview.`);const bytes=open?Buffer.from(open.getText(),'utf8'):fs.readFileSync(resolved);if(bytes.length>maximumBytes)throw new Error(`${label} grew beyond the bounded discovery limit while it was read.`);if(!open){const after=fs.lstatSync(resolved);if(!after.isFile()||after.isSymbolicLink()||after.size!==bytes.length)throw new Error(`${label} changed while it was read. Try again.`);}return{filename:resolved,bytes,text:bytes.toString('utf8'),byteHash:hash(bytes)};}
async function navigatePaletteWorkspaceReturn(filename,message,services={}){
 const api=services.api||vscode,context=message.context||{},exact=message.type==='paletteWorkspaceExactReturn',file=path.resolve(filename);if(path.resolve(context.sffPath||'')!==file)throw Error('The palette origin belongs to another SFF. Open its exact source again.');
 const observe=()=>{const archive=(services.readArchive||readSff)(file),observed={sffPath:file,sffByteHash:hash(fs.readFileSync(file)),sprites:archive.sprites,palettes:archive.palettes};if(context.kind==='air'){const bytes=fs.readFileSync(context.airPath);Object.assign(observed,{airPath:context.airPath,airByteHash:hash(bytes),actions:require('./air_preview_model').parseAir(bytes.toString('utf8'))});}return observed;};
 if(exact)validateReturnContext(context,observe());
 if(context.kind==='air'){const air=services.air||require('./air_viewer');await air.openAirPreview(api.Uri.file(context.airPath),{preserveFocus:false,action:exact?context.actionNumber:undefined});if(exact){validateReturnContext(context,observe());air.selectAirAction(context.airPath,context.actionNumber,context.frameIndex);}return true;}
 const browser=services.browser||require('./sff_browser'),record=await browser.open(api.Uri.file(file),{autoFloat:false,tab:context.browserState?.tab||'groupsSprites'});if(!record?.panel)throw Error('The original SFF browser could not be opened.');if(exact){validateReturnContext(context,observe());await record.panel.webview.postMessage({type:'physicalSelection',physicalIndex:context.sprite.physicalIndex,group:context.sprite.group,number:context.sprite.number});}record.panel.reveal();return true;
}
function exactUsefulAssignment(sffPath){const owners=require('./viewer_navigation').associatedDefs(sffPath);if(owners.length!==1)return{available:false,reason:owners.length?'More than one character DEF assigns this SFF. Open the exact character context before animation discovery.':'No unique character DEF assigns this SFF.',owners};const def=exactReadableFile(owners[0],1024*1024,'Character DEF'),assets=require('./related_work').resolveAssigned(def.filename,def.text);if(!assets.sff||path.resolve(assets.sff).toLowerCase()!==path.resolve(sffPath).toLowerCase())throw new Error('The character DEF no longer assigns this exact SFF.');if(!assets.air||!fs.existsSync(assets.air))return{available:false,reason:'The exact character DEF has no available assigned AIR file.',owners:[def.filename]};const air=exactReadableFile(assets.air,16*1024*1024,'Assigned AIR');return{available:true,def,air,assets};}
function usefulAssignmentHash(sffPath,defPath,airPath){return hash(Buffer.from(JSON.stringify({defPath:path.resolve(defPath),sffPath:path.resolve(sffPath),airPath:path.resolve(airPath)})));}
function discoveredAirPreview(state,palette,archive){const retained=state.usefulPreview;if(!retained||retained.palettePhysicalIndex!==Number(palette.index)||retained.sffHash!==hash(archive.buffer))return null;try{const assignment=exactUsefulAssignment(state.filename),assignmentHash=assignment.available?usefulAssignmentHash(state.filename,assignment.def.filename,assignment.air.filename):'';if(!assignment.available||assignment.def.filename!==retained.defPath||assignmentHash!==retained.assignmentHash||assignment.def.byteHash!==retained.defHash||assignment.air.byteHash!==retained.air.expectedHash||assignment.air.filename!==retained.airPath)throw new Error('Useful-animation authority changed.');return{...retained.air,text:assignment.air.text,actualHash:assignment.air.byteHash};}catch(_){state.usefulPreview=null;return null;}}
function namedRevertGroups(session,embeddedColors,context){
  const selected=session.selection?.palette;
  if(!selected)return [];
  try {
    const verified=context??exactNamedGroupContext(session,{...selected,index:selected.physicalIndex},embeddedColors);
    return verified.authorities.map(group=>({id:group.id,name:group.name,indexes:group.indexes,authorityHash:group.authorityHash}));
  } catch { return []; }
}
function exactVariationTemplate(filename, metadataFilename, expectedHash) {
  const authority=familyTemplate.loadAuthority(filename,metadataFilename);
  if(expectedHash&&authority.authorityHash!==expectedHash)throw Error('The reviewed named-group template or zone metadata changed. Load and review it again.');
  if(!authority.zonesTrusted||!authority.zones.length||authority.zones.length>256)throw Error('Choose an indexed PNG with 1 through 256 exact named groups in reviewed .zones.json metadata.');
  const plane=Buffer.from(authority.indices,'base64');
  for(const zone of authority.zones)for(const {index,rect,mask} of zone.members){
    if(rect.x+rect.width>authority.width||rect.y+rect.height>authority.height||
        mask.some(offset=>plane[(rect.y+Math.floor(offset/rect.width))*authority.width+rect.x+offset%rect.width]!==index)){
      throw Error('Named group '+zone.name+' does not match the exact indexed swatches in the template.');
    }
  }
  return authority;
}
function exactNamedGroupContext(session,palette,embeddedColors,verifyAuthority=familyTemplate.verifyAuthority){
  const explicit=session.organizer?.variationNamedGroups;
  const matches=explicit?.palette?.physicalIndex===palette.index&&explicit.palette.group===palette.group&&explicit.palette.number===palette.number;
  const retained=matches?{palettePhysicalIndex:palette.index,authority:explicit}:session.family?.template,stored=retained?.authority;
  if(!stored)return{authorities:[],groups:[],notice:''};
  if(Number(retained.palettePhysicalIndex)!==Number(palette.index))return{authorities:[],groups:[],notice:'Named groups belong to another exact palette.'};
  const exact=matches?exactVariationTemplate(stored.filename,stored.metadataFilename,stored.authorityHash):verifyAuthority(stored);
  if(!exact.zonesTrusted)throw new Error('Named index groups require reviewed template zone metadata.');
  if(JSON.stringify(exact.colors)!==JSON.stringify(embeddedColors))throw new Error('Named index-group palette evidence changed. Review the current template again.');
  const scopePalette={physicalIndex:Number(palette.index),group:Number(palette.group),number:Number(palette.number)},authorities=exact.zones.map(zone=>interactionModel.createNamedGroupAuthority({id:zone.id,name:zone.name,authorityHash:exact.authorityHash,memberIndexes:zone.memberIndexes},scopePalette));
  return{authorities,groups:authorities.map(value=>interactionModel.publicNamedGroup(value,scopePalette)),scopePalette,notice:''};
}
function namedScopeFallback(interaction,reason){return interactionModel.normalizeInteraction({...interaction,scope:'index',namedGroupRef:null,randomArmed:false,status:`Named group scope reset to Current index: ${String(reason||'the reviewed group is no longer available.')}`});}
function blockedRemapReview(error,summary='Review the named RemapPal ranges before applying metadata.'){return{blocked:true,canApply:false,blockers:[{code:'remap-review-blocked',message:error?.message||String(error)}],warnings:[],summary,counts:{rangeCount:0,expandedPairCount:0,resolvedCount:0,missingCount:0,ambiguousCount:/ambiguous/i.test(error?.message||'')?1:0},details:{cascadeReferences:[],diagnostics:[],unresolvedCoordinates:[]},metadataOnly:true,activeSffChanged:false};}
function changedIndexReview(session,embeddedColors,currentColors,namedContext){const baselines={embedded:embeddedColors},candidate=Boolean(session.candidate?.active);if(candidate)baselines.retained=session.candidate.baseline.preview.dirty?session.candidate.baseline.preview.colors:embeddedColors;const comparisons={};for(const [id,colors]of Object.entries(baselines)){const comparison=candidateComparisonModel.comparePalettes(colors,currentColors);comparisons[id]={changedCount:comparison.changedCount,entries:comparison.entries.filter(entry=>entry.changed).map(entry=>({index:entry.index,before:entry.before,after:entry.after,alphaChanged:entry.alphaChanged}))};}return{palette:{...session.selection.palette},comparisons,namedGroups:namedRevertGroups(session,embeddedColors,namedContext),candidate,baselines:candidate?['retained','embedded']:['embedded']};}
function changedRevertRequest(session,palette,embedded,current,message,verifyAuthority=familyTemplate.verifyAuthority){const identity=message?.palette||{};if(Number(identity.physicalIndex)!==palette.index||Number(identity.group)!==palette.group||Number(identity.number)!==palette.number)throw new Error('The reviewed palette identity changed before the batch revert. Refresh and choose the indexes again.');const baseline=message.baseline==='retained'?'retained':'embedded';if(baseline==='retained'&&!session.candidate?.active)throw new Error('The prior retained baseline is available only while reviewing a library candidate.');const baselineColors=baseline==='retained'?(session.candidate.baseline.preview.dirty?session.candidate.baseline.preview.colors:embedded):embedded;let requested;if(message.groupId){const named=exactNamedGroupContext(session,palette,embedded,verifyAuthority),group=named.authorities.find(item=>item.id===String(message.groupId));if(!group||group.authorityHash!==String(message.authorityHash||''))throw new Error('Named index-group topology or palette identity changed. Review the current template before reverting.');requested=group.indexes;}else requested=message.indexes;const differences=new Set(candidateComparisonModel.comparePalettes(baselineColors,current).changedIndices),targets=[...new Set((requested||[]).map(Number).filter(index=>differences.has(index)))];if(!targets.length)throw new Error('The selected scope has no colors that differ from the chosen baseline.');return{baseline,baselineColors,targets};}
function applyChangedRevertSession(session,palette,embedded,current,message,options={}){const request=changedRevertRequest(session,palette,embedded,current,message,options.verifyAuthority),result=interactionModel.revertExactIndexes(current,request.baselineColors,session.interaction,request.targets,request.baseline,{now:options.now||''}),patch={preview:{...session.preview,dirty:true,stale:false,colors:result.colors,label:`Reverted ${result.indexes.length} exact index(es) to ${result.baseline}`},interaction:result.interaction,facts:{preview:session.candidate?.active?'candidate':'draft'},applyAllowed:session.candidate?.active?session.candidate.baseline.applyAllowed:true};if(session.candidate?.active)patch.candidate={...session.candidate,status:`Reverted ${result.indexes.length} exact candidate index(es) to ${result.baseline}; one Undo restores the batch.`};return{request,result,patch};}
function interactionUndoPatch(session,result,palette){const candidate=Boolean(session.candidate?.active),patch={preview:{dirty:true,stale:false,colors:result.colors,label:`Undo for ${palette.group},${palette.number}`},interaction:result.interaction,facts:{preview:candidate?'candidate':'draft'},applyAllowed:candidate?Boolean(session.candidate.baseline.applyAllowed):true};if(candidate)patch.candidate={...session.candidate,status:'Undid the last candidate-local palette edit; the library source and SFF remain unchanged.'};return patch;}
// Editing back to the saved colors leaves no draft behind.
function settledDraft(session,colors,embedded){return !session.candidate?.active&&JSON.stringify(colors)===JSON.stringify(embedded)?{preview:{dirty:false},facts:{preview:'none'}}:{}}
function assertEditableColorIndex(interaction, index) { const normalized=interactionModel.normalizeInteraction(interaction),value=Math.max(0,Math.min(255,Math.trunc(Number(index)||0)));if(normalized.lockedIndexes.includes(value))throw new Error(`Palette index ${value} is locked. Unlock it before changing its color.`);return value; }
function latchCandidateStale(stored, observed) { return Boolean(stored || observed); }
function archiveMatchesCandidateBaseline(archive, filename, baseline) { if (!archive?.buffer || !baseline?.target) return false; const expected=baseline.target;return path.resolve(expected.filename)===path.resolve(filename)&&expected.byteHash===hash(archive.buffer)&&expected.byteLength===archive.buffer.length; }
function stampPaletteNameOperation(archive, session, operation, now = new Date()) { if (operation?.kind !== 'putPaletteName') return operation; const palette = exactPalette(archive, session.selection.palette), coordinate = domainModel.coordinate(operation.coordinate, 'Palette name'); if (coordinate.group !== palette.group || coordinate.number !== palette.number) throw new Error('Palette-name metadata must target the exact selected physical palette.'); const observed = inventory(archive), exact = observed.palettes[palette.index]; if (!exact || exact.unavailable) throw new Error('The selected palette colors could not be resolved for exact name evidence.'); return { kind: 'putPaletteName', coordinate, value: { name: operation.value?.name, aliases: operation.value?.aliases || [], confirmedColorHash: exact.effectiveColorHash, reviewedPhysicalIndex: palette.index, reviewedInventoryHash: observed.inventoryHash, updatedAt: now.toISOString() } }; }
async function actOrder(resource, title) { const config = vscode.workspace.getConfiguration('ikemenZss', vscode.Uri.file(resource)), remembered = config.get('actPaletteOrder', INDEX_ORDER) === REVERSED_ORDER ? REVERSED_ORDER : INDEX_ORDER, picked = await vscode.window.showQuickPick([{ label: 'Index order', value: INDEX_ORDER }, { label: 'Reversed Photoshop table order', value: REVERSED_ORDER }], { title, placeHolder: `Remembered: ${remembered}` }); return picked?.value || null; }

const WORKSHOP_ENTITY = Symbol('confirmed Palette Workshop entity');
const PALETTE_GRID_SIZE_KEY = 'ikemaker.paletteWorkshop.gridSize';

// States resent to the page after every session change.
const RESENT_STATES = new Set(['paletteDomainState', 'paletteIndexMigration', 'paletteFamilyWorkflow', 'paletteSyncedImageManager', 'paletteBulkGallery', 'paletteLiveInteraction']);
// Picking a color in Palette Layout changes only the selection. Each resent state redraws the page, so one that equals
// what the page already has is left out. The live preview also names the session revision; when nothing else in it
// changed, the page gets just the new revision and precision review.
function postChangedStates(state, send, step) {
  const post = state.post, text = message => JSON.stringify(message);
  const unbound = message => { const { spriteProofRevision, precisionConversion, ...model } = message.model || {}; return text(model); };
  state.post = message => {
    if (step && message.type === 'paletteLiveInteraction') { step.answered = true; return post({ ...message, colorStep: { seq: step.seq } }); }
    const before = state.sent[message.type];
    if (!RESENT_STATES.has(message.type) || !before) return post(message);
    if (message.type !== 'paletteLiveInteraction') return text(before) === text(message) ? undefined : post(message);
    if (unbound(before) !== unbound(message)) return post(message);
    state.sent[message.type] = message;
    const { spriteProofRevision, precisionConversion } = message.model;
    return post({ type: 'paletteLiveBinding', spriteProofRevision, precisionConversion });
  };
  try { send(); } finally { state.post = post; }
}

// Changes to the retained colors. The session may report several updates while one is applied; the page gets one answer
// after the last of them, with the number of the change it asked for.
const COLOR_STEPS = new Set(['paletteBankColor', 'interactionUndo', 'interactionRedo', 'interactionReset', 'interactionPaste', 'interactionRestore', 'interactionRandom', 'paletteHtmlColor']);
const colorSteps = new Map(), colorStepKey = filename => path.resolve(filename).toLowerCase();

// Post-write success notices are non-modal and resolve only on dismissal. Never hold the source-busy
// operation for them. With `openRoot`, an Open Folder button reveals it when chosen; failures are swallowed.
function announceSaved(message, openRoot) {
  const pending = openRoot ? vscode.window.showInformationMessage(message, 'Open Folder') : vscode.window.showInformationMessage(message);
  void Promise.resolve(pending).then(answer => openRoot && answer === 'Open Folder' ? vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(openRoot)) : undefined).catch(() => undefined);
}

class PaletteWorkspaceController {
  bindEntityPicker(panel) {
    let closing = false, opening = false;
    panel.onDidDispose(() => { closing = true; });
    const current = () => !closing && panel.active === true && panel.visible !== false;
    panel.webview.onDidReceiveMessage(async message => {
      if (!['paletteWorkshopOpenEntity', 'paletteWorkshopNewDraft', 'paletteWorkshopRestoreEntity'].includes(message?.type) ||
          Object.keys(message).length !== 1 || !current() || opening) return;
      opening = true;
      try {
        if (message.type === 'paletteWorkshopNewDraft') {
          await vscode.commands.executeCommand('ikemen.palette.createScratch', undefined, {
            assetOpenMode: 'new', keepTextHeader: true
          });
        } else if (message.type === 'paletteWorkshopRestoreEntity') {
          await this.restoreWorkshopEntity(current);
        } else {
          const picked = await vscode.window.showOpenDialog({ title: 'Choose a Character DEF for Palette Workshop',
            canSelectFiles: true, canSelectFolders: false, canSelectMany: false, filters: { 'IKEMEN character DEF': ['def'] } });
          if (!picked?.[0]) return;
          if (!current()) throw Error('The opening Palette Workshop changed. Open the entity again.');
          if (picked[0].scheme !== 'file') throw Error('Choose a local Character DEF.');
          await this.reviewWorkshopEntity(picked[0].fsPath, current);
        }
      } catch (error) {
        if (!closing) vscode.window.showWarningMessage('Palette Workshop: ' + error.message);
      } finally { opening = false; }
    });
  }

  async reviewWorkshopEntity(defPath, current, restoring = false) {
    const reviewed = workshopOwnerOpen.inspect(defPath, vscode.workspace.textDocuments);
    const action = restoring ? 'Restore in Palette Workshop' : 'Open in Palette Workshop';
    const approved = await vscode.window.showInformationMessage(
      restoring ? 'Restore this character tab and open its assigned SFF?' : 'Open the assigned SFF in Palette Workshop?',
      { modal: true, detail: reviewed.defPath + '\n' + reviewed.sffPath }, action);
    if (approved !== action) return;
    if (!current()) throw Error('The opening Palette Workshop or closed entity changed. Try again.');
    return this.openTargetWorkspace(vscode.Uri.file(reviewed.sffPath), {
      ownerDef: reviewed.defPath, [WORKSHOP_ENTITY]: { reviewed, current }
    });
  }

  async restoreWorkshopEntity(current) {
    const { currentEntitySwitchRuntime } = require('./entity_switch_runtime');
    const runtime = currentEntitySwitchRuntime();
    const snapshot = runtime?.coordinator.snapshot();
    if (snapshot?.pending) throw Error('Wait for the current entity switch to finish.');
    const choices = (snapshot?.closedEntities || []).filter(entity => entity.kind === 'character')
      .map(entity => ({ label: entity.label, detail: entity.ownerFile, identity: entity.identity }));
    if (!choices.length) throw Error('There are no closed character tabs to restore.');
    const picked = await vscode.window.showQuickPick(choices, {
      title: 'Restore a closed character tab in Palette Workshop', matchOnDetail: true
    });
    if (!picked) return;
    const originIsCurrent = () => current() && currentEntitySwitchRuntime() === runtime &&
      runtime.coordinator.snapshot() === snapshot;
    if (!originIsCurrent()) throw Error('The opening Palette Workshop or closed entity changed. Try again.');
    if (!choices.includes(picked)) throw Error('Choose one of the offered closed character tabs.');
    const checked = runtime.checkClosedEntity(picked.identity);
    if (checked.status !== 'available') throw Error(checked.reason);
    const opened = await this.reviewWorkshopEntity(checked.entity.ownerFile, originIsCurrent, true);
    if (!opened) return;
    const restored = await runtime.restoreEntity({ identity: picked.identity });
    if (restored.status === 'unavailable') throw Error(restored.reason);
  }

  async templateLayoutPreference() {
    await this.templateLayoutWrite?.catch(() => {});
    return require('./palette_template_store').load(this.context?.globalState);
  }

  async saveTemplateLayout(panels, key, panel, message) {
    if (message.type === 'palettePaneLayout') {
      const current = () => panels.get(key) === panel;
      if (!current()) return;
      const job = require('./palette_pane_store').save(this.context?.globalState, current, message);
      this.workshopLayoutWrite = job;
      if (!await job && current()) vscode.window.showWarningMessage('Workshop pane settings changed elsewhere or could not be saved. Reopen Workshop to load the saved arrangement.');
      return;
    }
    const current = () => panels.get(key) === panel;
    if (!current()) return;
    const job = require('./palette_template_store').save(this.context?.globalState, current, message);
    this.templateLayoutWrite = job;
    if (!await job && current()) {
      vscode.window.showWarningMessage('Template layout changed elsewhere or could not be saved. This panel retains your arrangement. Reopen Workshop to load the saved layout.');
    }
  }

  async readGridSizePreference() {
    await this.gridSizeWrite?.catch(() => {}); // Reopen with the last successfully stored choice after a write error.
    const value = this.context?.globalState?.get?.(PALETTE_GRID_SIZE_KEY);
    return GRID_SIZES.includes(value) ? value : GRID_SIZES[0];
  }

  async storeGridSizePreference(panels, key, panel, size) {
    if (panels.get(key) !== panel || !GRID_SIZES.includes(size)) return;
    const storage = this.context?.globalState;
    if (!storage?.update) return;
    const previous = this.gridSizeWrite ?? Promise.resolve();
    this.gridSizeWrite = previous.catch(() => {}).then(() => storage.update(PALETTE_GRID_SIZE_KEY, size));
    await this.gridSizeWrite;
  }

  constructor(context) { this.context = context; this.targets = new Map(); this.targetPanels = new Map(); this.sourcePanels = new Map(); this.scratchPanels = new Map(); this.openingPanels = new Map(); this.workshopEntityOpenings = new Set(); this.bankSelectionStore = new PaletteBankSelectionStore(context?.globalState); this.scratchService = new PaletteScratchService(context?.globalState); this.sourceBusy = new Set(); this.imageSessionTokens = new Map(); this.inlineDrafts = new Map(); this.collectivePosts = new WeakMap(); this.collectiveNavigations = new WeakMap(); this.collectiveFilterQueues = new WeakMap(); this.collectivePreviewQueues = new WeakMap(); this.templateLayoutPosts = new WeakMap(); this.templateCompanions = new WeakMap(); this.collectiveSessionCache = new WeakMap(); this.collectiveEvidenceCache = new Map(); this.collectiveRestores = new Map(); this.collectiveThumbnailCache = new Map(); this.collectiveThumbnailPrefetch = new Map(); this.collectivePageModelCache = new Map(); this.collectiveCoverageColorCache = new Map(); this.collectiveTemplateCoverageCache = new Map(); this.domainRegistries = new Map(); this.domainTopologyAuthoring = new PaletteDomainAuthoring(); this.syncedImageAuthoring = new PaletteSyncedImageAuthoring(); this.migrationStores = new Map(); this.reductionControllers = new Map(); this.bulkControllers = new Map(); this.temporaryStores = new Map(); this.certificationLedgers = new Map(); this.replacementStores = new Map(); this.slotCompactionAuthority = new PaletteSlotCompactionAuthority(); this.archiveHistories = new Map(); }
  closeOtherPalettePanels(keep=null){return disposeOtherPalettePanels([this.targetPanels,this.sourcePanels,this.scratchPanels],keep);}
  projectRoot(filename) { const folder = vscode.workspace.getWorkspaceFolder?.(vscode.Uri.file(filename)); return path.resolve(folder?.uri?.fsPath || path.dirname(filename)); }
  archiveHistory(filename){const key=path.resolve(filename).toLowerCase();if(!this.archiveHistories.has(key))this.archiveHistories.set(key,{undo:[],redo:[]});return this.archiveHistories.get(key);}
  clearArchiveHistory(filename){return this.archiveHistories.delete(path.resolve(filename).toLowerCase());}
  bindArchiveHistoryDisposal(panel,filename){return panel.onDidDispose(()=>this.clearArchiveHistory(filename));}
  archiveHistoryModel(filename){const history=this.archiveHistory(filename),undo=history.undo.at(-1),redo=history.redo.at(-1);return{undo:Boolean(undo),redo:Boolean(redo),undoLabel:undo?.label||'',redoLabel:redo?.label||'',undoReason:undo?'':`No Palette Workshop archive change is available to undo.`,redoReason:redo?'':`No Palette Workshop archive change is available to redo.`};}
  postArchiveHistory(state){state.post({type:'paletteArchiveHistory',model:this.archiveHistoryModel(state.filename)});}
  createArchiveHistoryEntry(before,after,label){const left=Buffer.from(before),right=Buffer.from(after);if(left.length!==right.length)throw new Error('Palette Undo cannot retain an archive-size-changing operation. Use the reviewed build workflow for structural SFF changes.');let first=-1,last=-1;for(let index=0;index<left.length;index+=1)if(left[index]!==right[index]){if(first<0)first=index;last=index}if(first<0)throw new Error('The selected palette already has these exact stored colors; no archive change was written.');const length=last-first+1,retainedBytes=length*2;if(retainedBytes>PaletteWorkspaceController.ARCHIVE_HISTORY_MAX_ENTRY_BYTES)throw new Error('This palette change exceeds the in-session Undo byte limit. Use Save B as New Palette and the reviewed build workflow instead.');return{offset:first,length,fileLength:left.length,beforeSpan:Buffer.from(left.subarray(first,last+1)),afterSpan:Buffer.from(right.subarray(first,last+1)),beforeHash:hash(left),afterHash:hash(right),retainedBytes,label:String(label||'Palette archive change')};}
  archiveHistoryBytes(history){return[...history.undo,...history.redo].reduce((sum,entry)=>sum+Number(entry.retainedBytes||entry.beforeSpan?.length+entry.afterSpan?.length||0),0);}
  recordArchiveHistoryEntry(filename,entry){const history=this.archiveHistory(filename);history.redo=[];history.undo.push(entry);while(history.undo.length>PaletteWorkspaceController.ARCHIVE_HISTORY_MAX_ENTRIES||this.archiveHistoryBytes(history)>PaletteWorkspaceController.ARCHIVE_HISTORY_MAX_BYTES)history.undo.shift();return entry;}
  recordArchiveHistory(filename,before,after,label){return this.recordArchiveHistoryEntry(filename,this.createArchiveHistoryEntry(before,after,label));}
  applyArchiveHistory(state,direction){const history=this.archiveHistory(state.filename),from=direction==='redo'?history.redo:history.undo,to=direction==='redo'?history.undo:history.redo,entry=from.at(-1);if(!entry)throw new Error(direction==='redo'?'No Palette Workshop archive change is available to redo.':'No Palette Workshop archive change is available to undo.');const current=fs.readFileSync(state.filename),expected=direction==='redo'?entry.beforeHash:entry.afterHash,targetHash=direction==='redo'?entry.afterHash:entry.beforeHash,targetSpan=direction==='redo'?entry.afterSpan:entry.beforeSpan;if(hash(current)!==expected)throw new Error(`The SFF changed outside this Palette Workshop after ${entry.label}. Reopen the current archive before using Palette Undo or Redo.`);if(current.length!==entry.fileLength||entry.offset<0||entry.offset+entry.length>current.length||targetSpan.length!==entry.length)throw new Error('The retained Palette Undo span no longer matches this exact SFF. Reopen the archive before editing.');const target=Buffer.from(current);targetSpan.copy(target,entry.offset);if(hash(target)!==targetHash)throw new Error('The retained Palette Undo span does not reconstruct the reviewed SFF bytes. No file was changed.');transactionalWrite(fs,state.filename,target,mutationOptions(state.filename,`palette-${direction}-${entry.label}`,{expectedHash:expected}));const verified=fs.readFileSync(state.filename);if(hash(verified)!==targetHash)throw new Error(`Palette ${direction} did not verify after writing the SFF.`);from.pop();to.push(entry);const service=paletteWorkspaceService();let refreshed=service.refresh(state.filename,{acceptTarget:true});service.mutate(state.filename,{interaction:{...refreshed.interaction,checkpoints:[],randomArmed:false,status:`${direction==='redo'?'Redid':'Undid'} ${entry.label} in ${path.resolve(state.filename)}.`}});this.publish(state);return true;}
  domainRegistry(filename) { const root = this.projectRoot(filename), key = process.platform === 'win32' ? root.toLowerCase() : root; if (!this.domainRegistries.has(key)) this.domainRegistries.set(key, new PaletteDomainRegistry(root)); return this.domainRegistries.get(key); }
  domainSnapshot(filename) { return this.domainRegistry(filename).snapshot(filename); }
  primaryTemplateAuthority(state,snapshot=this.domainSnapshot(state.filename)) {
    if(snapshot.readOnly)throw new Error(`The current primary template cannot be opened because Palette Domain metadata is read-only: ${snapshot.error||'review the metadata file and try again.'}`);
    const id=String(snapshot.archive?.primaryTemplateRecordId||'');if(!id)throw new Error('No primary indexed template is registered for this SFF. Review or attach a template candidate first.');
    const records=(snapshot.archive?.templateRecords||[]).filter(item=>item.recordId===id);if(records.length!==1)throw new Error('The saved primary-template identity is missing or ambiguous. Review Palette Domain template metadata before continuing.');
    const record=records[0],filename=path.resolve(String(record.filenameHint||''));if(!record.filenameHint)throw new Error('The saved primary template has no file location. Relink or review the primary template before continuing.');
    let stat;try{stat=fs.lstatSync(filename)}catch(_){throw new Error(`The saved primary template is unavailable at ${filename}. Relink or review it before continuing.`)}
    if(!stat.isFile()||stat.isSymbolicLink())throw new Error('The saved primary template is no longer an exact regular file. Relink or review it before continuing.');
    const bytes=fs.readFileSync(filename);if(hash(bytes)!==record.templateByteHash)throw new Error('The saved primary template changed outside IKEMaker. Review the current file before editing, importing a recolor, or expanding it.');
    const authority=familyTemplate.loadAuthority(filename,'',record.zoneDocument||null);if(authority.byteHash!==record.templateByteHash||authority.indexPlaneHash!==record.indexPlaneHash||authority.paletteHash!==record.paletteHash)throw new Error('The saved primary-template pixels, indexes, or palette no longer match Palette Domain metadata. Review it again before continuing.');
    return{record,authority};
  }
  restorePrimaryTemplateSession(state,session=paletteWorkspaceService().snapshot(state.filename)) {
    const resolved=this.primaryTemplateAuthority(state),service=paletteWorkspaceService(),current=session.family?.template?.authority,same=Boolean(current&&path.resolve(current.filename)===path.resolve(resolved.authority.filename)&&current.byteHash===resolved.authority.byteHash&&session.family.template?.priorPrimaryRecordId===resolved.record.recordId);if(same)return{session,authority:resolved.authority,record:resolved.record};
    const next=service.mutate(state.filename,{family:{...session.family,template:{authority:resolved.authority,purpose:'current-primary',priorPrimaryRecordId:resolved.record.recordId,intentionallyUnlistedIndexes:[],plan:null,decisions:[],placementDraft:null,palettePhysicalIndex:null,error:''}}});
    return{session:next,authority:resolved.authority,record:resolved.record};
  }
  resetSyncedImageDraft(state) {
    this.syncedImageAuthoring.revoke(state.filename);
    state.paletteImages = { intakeToken:'', rows:[], canReview:false, review:null, status:'', error:'' };
  }

  bindAdoptedFamilyRegistration(state, input, result) {
    const { manifest, expectedVerificationHash, templateSync } = input;
    const plan = templateSync.plan, template = manifest.template;
    const verified = familyWriter.verifyAdopted({ ...input, receiptFile:result.receiptFile });
    const { receipt } = result;
    if (receipt.status !== 'adopted' || verified.receiptHash !== receipt.receiptHash ||
        receipt.manifestHash !== manifest.manifestHash || receipt.verificationHash !== expectedVerificationHash ||
        template.planHash !== plan.planHash || template.authorityHash !== templateSync.authority.authorityHash) {
      throw new Error('The completed Family receipt no longer matches the reviewed template plan.');
    }

    const files = [input.sffFilename, input.metadataFilename, template.sourceFilename];
    const stamps = files.map(adoptedFamilyFileStamp);
    const snapshot = this.domainSnapshot(state.filename);
    const { record, authority } = this.primaryTemplateAuthority(state, snapshot);
    const operation = snapshot.archive.familyOperations.at(-1);
    const zoneHash = hash(Buffer.from(JSON.stringify(record.zoneDocument, null, 2) + '\n'));
    if (snapshot.archiveKey !== input.archiveKey || snapshot.byteHash !== manifest.candidateMetadataHash ||
        hash(fs.readFileSync(input.sffFilename)) !== manifest.candidateSffHash ||
        record.recordId !== template.recordId || record.familyPlanHash !== plan.planHash ||
        paletteSourceKey(authority.filename) !== paletteSourceKey(template.sourceFilename) ||
        authority.byteHash !== template.candidatePngHash || !authority.zonesTrusted ||
        authority.paletteHash !== plan.paletteHash || authority.width !== plan.outputWidth ||
        authority.height !== plan.outputHeight || zoneHash !== template.candidateMetadataHash ||
        operation?.operationId !== manifest.operationId || operation.candidateSffHash !== manifest.candidateSffHash ||
        operation.templatePlanHash !== plan.planHash ||
        files.some((filename, index) => adoptedFamilyFileStamp(filename) !== stamps[index])) {
      throw new Error('The adopted SFF, registry or indexed template does not match the verified Family output.');
    }
    return { authority, record, operation, archiveKey:snapshot.archiveKey, planHash:plan.planHash,
      manifestHash:manifest.manifestHash, verifiedReceiptHash:receipt.receiptHash,
      sffStamp:stamps[0], registryPath:snapshot.filename, registryStamp:stamps[1],
      registryHash:snapshot.byteHash, templateStamp:stamps[2] };
  }

  checkAdoptedFamilyRegistration(state, session, snapshot, savedRegistry = null) {
    const bridge = state.adoptedFamilyRegistration, output = session.family.output;
    if (!bridge?.authority) return { record:null, error:bridge?.error ||
      'The adopted template review is unavailable in this Workshop. Review the current template again.' };
    try {
      const record = snapshot.archive.templateRecords.find(item=>item.recordId===snapshot.archive.primaryTemplateRecordId);
      const registryStamp = adoptedFamilyFileStamp(snapshot.filename);
      const registryMatches = savedRegistry
        ? snapshot.byteHash === savedRegistry.byteHash && snapshot.document.revision === savedRegistry.document.revision
        : snapshot.byteHash === bridge.registryHash && registryStamp === bridge.registryStamp;
      if (snapshot.readOnly || snapshot.archiveKey !== bridge.archiveKey ||
          paletteSourceKey(snapshot.filename) !== paletteSourceKey(bridge.registryPath) || !registryMatches ||
          JSON.stringify(record) !== JSON.stringify(bridge.record) ||
          JSON.stringify(snapshot.archive.familyOperations.at(-1)) !== JSON.stringify(bridge.operation) ||
          output.manifest?.manifestHash !== bridge.manifestHash || output.receipt?.receiptHash !== bridge.verifiedReceiptHash ||
          session.family.template.plan?.planHash !== bridge.planHash ||
          adoptedFamilyFileStamp(state.filename) !== bridge.sffStamp ||
          adoptedFamilyFileStamp(bridge.authority.filename) !== bridge.templateStamp) {
        throw new Error('The adopted SFF, template or Palette Domain metadata changed. Review the current files again.');
      }
      if (savedRegistry) {
        bridge.registryHash = snapshot.byteHash;
        bridge.registryStamp = registryStamp;
      }
      return { record, error:'', adopted:true };
    } catch (error) {
      this.resetSyncedImageDraft(state);
      const reason = error.message;
      state.adoptedFamilyRegistration = { error:reason };
      return { record:null, error:reason };
    }
  }

  requireSyncedImageTemplate(state, snapshot) {
    const result = this.currentSyncedImageTemplate(state, snapshot);
    if (!result.record) { this.postSyncedImages(state); throw new Error(result.error); }
    return result;
  }

  currentSyncedImageTemplate(state,snapshot=this.domainSnapshot(state.filename)) {
    const session=paletteWorkspaceService().snapshot(state.filename),authority=session.family?.template?.authority,plan=session.family?.template?.plan;
    if(!authority||!plan)return{record:null,error:'Attach and review one indexed image template before registering palette images.'};
    const output=session.family.output;
    if(output?.status==='adopted'&&output.manifest?.template?.hasChanges&&output.manifest.template.planHash===plan.planHash) {
      return this.checkAdoptedFamilyRegistration(state,session,snapshot);
    }
    const canonical=value=>{const resolved=path.resolve(String(value||''));return process.platform==='win32'?resolved.toLowerCase():resolved;},zoneMatches=item=>{const template=item.zoneDocument?.template||{};return JSON.stringify(item.zoneDocument?.zones||[])===JSON.stringify(authority.zones||[])&&template.sourceByteHash===authority.byteHash&&template.indexPlaneHash===authority.indexPlaneHash&&template.paletteHash===authority.paletteHash&&Number(template.width)===Number(authority.width)&&Number(template.height)===Number(authority.height)},matches=(snapshot.archive?.templateRecords||[]).filter(item=>canonical(item.filenameHint)===canonical(authority.filename)&&item.templateByteHash===authority.byteHash&&item.indexPlaneHash===authority.indexPlaneHash&&item.paletteHash===authority.paletteHash&&item.familyPlanHash===plan.planHash&&zoneMatches(item));
    if(matches.length!==1)return{record:null,error:matches.length?'More than one saved template matches the current reviewed template. Resolve the duplicate metadata before registering images.':'Save the current reviewed indexed template before registering palette images.'};
    return{record:matches[0],error:''};
  }
  postSyncedImages(state) {
    let snapshot;
    try { snapshot=this.domainSnapshot(state.filename); } catch(error) { state.post({type:'paletteSyncedImageManager',model:{readOnly:true,error:error.message,templates:[],rows:[],review:null,existingCount:0,metadataOnly:true}});return; }
    const resolved=this.currentSyncedImageTemplate(state,snapshot),draft=state.paletteImages||{},registrations=(snapshot.archive?.syncedPaletteImages||[]).filter(item=>!resolved.adopted||item.templateRecordId===resolved.record.recordId);
    const registeredById = new Map(registrations.map(registration => [registration.recordId, registration]));
    const rows = (draft.rows || []).map(item => {
      const saved = item.kind === 'existing' ? registeredById.get(item.registrationId) : null;
      return {
        rowId:item.rowId, kind:item.kind, displayName:item.displayName, displayPath:item.displayPath,
        action:item.action, enabled:item.enabled, status:item.status, error:item.error||'', reviewable:item.reviewable,
        relinkPending:Boolean(draft.relinkTargets?.[item.rowId]), selectedCandidateId:item.selectedCandidateId,
        suggestedCandidateId:item.suggestedCandidateId, filenameCoordinate:item.filenameCoordinate,
        filenameCoordinateLabel:item.filenameCoordinateLabel,
        savedPalette:saved ? { coordinate:saved.coordinate, physicalIndex:saved.palettePhysicalIndex, enabled:saved.enabled } : null,
        candidates:(item.candidates||[]).map(candidate=>({candidateId:candidate.candidateId,
          coordinate:candidate.coordinate, physicalIndex:candidate.physicalIndex}))
      };
    });
    const review=draft.review?{summary:draft.review.summary,counts:draft.review.counts,canApply:draft.review.canApply!==false,metadataOnly:true}:null;
    state.post({type:'paletteSyncedImageManager',model:{readOnly:Boolean(snapshot.readOnly||!resolved.record),error:draft.error||snapshot.error||resolved.error||'',committedStale:Boolean(draft.committedStale),status:draft.status||'',template:resolved.record?{label:path.basename(resolved.record.filenameHint),displayPath:resolved.record.filenameHint}:null,existingCount:registrations.length,rows,canReview:Boolean(draft.canReview),review,metadataOnly:true,activeSffChanged:false,imageFilesChanged:false}});
  }
  beginSyncedImageIntake(state,{chosenPaths=[],registrationIds=[]}={}) {
    const snapshot=this.domainSnapshot(state.filename),template=this.requireSyncedImageTemplate(state,snapshot);
    if(template.adopted&&registrationIds.some(id=>!snapshot.archive.syncedPaletteImages.some(item=>item.recordId===id&&item.templateRecordId===template.record.recordId)))throw new Error('The selected registration does not belong to the adopted indexed template.');
    if(chosenPaths.length+registrationIds.length>256)throw new Error('Choose at most 256 palette-image rows per review.');
    const intake=this.syncedImageAuthoring.beginIntake({filename:state.filename,archive:readSff(state.filename),registrySnapshot:snapshot,templateRecordId:template.record.recordId,chosenPaths,registrationIds});
    const projection=this.syncedImageAuthoring.intakeProjection(intake.intakeToken);state.paletteImages={...state.paletteImages,intakeToken:intake.intakeToken,rows:intake.rows,relinkTargets:{},canReview:projection.canReview,review:null,error:'',status:`Ready to review ${intake.counts.chosen} chosen and ${intake.counts.existing} registered palette image${intake.counts.chosen+intake.counts.existing===1?'':'s'}.`};
    this.postSyncedImages(state);
  }
  patchSyncedImageIntake(state,patch) {
    if(!state.paletteImages?.intakeToken)throw new Error('Choose files or open registered images before changing the draft.');
    const projection=this.syncedImageAuthoring.patchIntake(state.paletteImages.intakeToken,[patch]),byId=new Map(projection.rows.map(item=>[item.rowId,item]));
    state.paletteImages.rows=(state.paletteImages.rows||[]).map(item=>({...item,...(byId.get(item.rowId)||{})}));state.paletteImages.canReview=projection.canReview;state.paletteImages.review=null;state.paletteImages.error='';state.paletteImages.status=projection.canReview?'Draft ready for exact review.':'Choose an action and exact palette for every active row.';this.postSyncedImages(state);
  }
  migrationStore(filename) { const root = this.projectRoot(filename), key = process.platform === 'win32' ? root.toLowerCase() : root; if (!this.migrationStores.has(key)) this.migrationStores.set(key, new PaletteIndexMigrationStore(root)); return this.migrationStores.get(key); }
  reductionOwner(filename) { const root = this.projectRoot(filename), key = process.platform === 'win32' ? root.toLowerCase() : root; if (!this.reductionControllers.has(key)) this.reductionControllers.set(key, new PaletteReductionController(root)); return this.reductionControllers.get(key); }
  bulkOwner(filename) { const root = this.projectRoot(filename), key = process.platform === 'win32' ? root.toLowerCase() : root; if (!this.bulkControllers.has(key)) this.bulkControllers.set(key, new PaletteBulkController(root)); return this.bulkControllers.get(key); }
  temporaryOwner(filename) { const root = this.projectRoot(filename), key = process.platform === 'win32' ? root.toLowerCase() : root; if (!this.temporaryStores.has(key)) this.temporaryStores.set(key, new PaletteTemporaryLifecycleStore(root)); return this.temporaryStores.get(key); }
  certificationOwner(filename) { const root = this.projectRoot(filename), key = process.platform === 'win32' ? root.toLowerCase() : root; if (!this.certificationLedgers.has(key)) this.certificationLedgers.set(key, new PaletteWorkshopCertificationLedger(root)); return this.certificationLedgers.get(key); }
  replacementOwner(filename) { const root=this.projectRoot(filename),key=process.platform==='win32'?root.toLowerCase():root;if(!this.replacementStores.has(key))this.replacementStores.set(key,new PaletteReplacementRuleStore(root));return this.replacementStores.get(key); }
  postCertification(state) { try { const saved=this.certificationOwner(state.filename).snapshot(),records=saved.document?.records||[],latest=records.at(-1)||null; state.post({type:'paletteWorkshopCertification',readOnly:saved.readOnly,error:saved.error||'',revision:saved.document?.revision||0,latest,physicalStatus:latest?.status==='physical-passed'?'physical-passed':'physical-pending',releaseReady:false}); } catch(error) { state.post({type:'paletteWorkshopCertification',readOnly:true,error:error.message,revision:0,latest:null,physicalStatus:'physical-pending',releaseReady:false}); } }
  postTemporary(state) { try { const saved=this.temporaryOwner(state.filename).snapshot(state.filename); state.post({type:'paletteTemporaryLifecycle',readOnly:saved.readOnly,error:saved.error||'',registryHash:saved.byteHash,sffHash:saved.source.byteHash,records:saved.document?.records||[]}); } catch(error) { state.post({type:'paletteTemporaryLifecycle',readOnly:true,error:error.message,records:[]}); } }
  postBulk(state,session=paletteWorkspaceService().snapshot(state.filename)){if(!session.bulk?.operationId){state.post({type:'paletteBulkGallery',snapshot:null});return}try{const saved=this.bulkOwner(state.filename).snapshot(session.bulk.operationId);state.post({type:'paletteBulkGallery',snapshot:{operationId:saved.head.operationId,revision:saved.head.revision,headByteHash:saved.headByteHash,plan:saved.plan,status:session.bulk.status,galleryRoot:session.bulk.galleryRoot,receiptFile:session.bulk.receiptFile}})}catch(error){state.post({type:'paletteBulkGallery',snapshot:null,readOnly:true,error:error.message})}}
  migrationSnapshot(filename, session = paletteWorkspaceService().snapshot(filename)) { if (!session.migration?.operationId) return null; return this.migrationStore(filename).load(session.migration.operationId); }
  postMigration(state, session = paletteWorkspaceService().snapshot(state.filename)) { try { const saved = this.migrationSnapshot(state.filename, session); if (!saved) { state.post({ type: 'paletteIndexMigration', snapshot: null }); return; } if (!['adopted','layout-adoption-pending'].includes(session.migration.status)) migrationSources.revalidate(saved.authority); const mapped = migrationModel.mapping(saved.plan); state.post({ type: 'paletteIndexMigration', snapshot: { authority: saved.authority, plan: saved.plan, headByteHash: saved.headByteHash, revision: saved.head.revision, mapping: mapped, duplicates: migrationModel.duplicateDiagnostics(saved.plan), candidate: this.layoutCandidateView(state, session, saved), unadoptedCandidateCount: saved.authority.kind==='embedded-sff-palette-cluster'?layoutSffCandidate.layoutCandidateInventory(saved,session.migration.layoutCandidate?.built).unadopted.length:0 } }); } catch (error) { state.post({ type: 'paletteIndexMigration', snapshot: null, readOnly: true, error: `Retained migration is blocked until its exact sources are restored or a new review starts: ${error.message}` }); } }
  layoutDefReferences(state) {
    const candidates=new Set(require('./viewer_navigation').associatedDefs(state.filename,undefined,{discoverAll:true}));
    const folder=path.dirname(state.filename);
    for (const name of fs.readdirSync(folder)) if (/\.def$/i.test(name)) candidates.add(path.join(folder,name));
    const exact=layoutSffCandidate.externalPaletteReferences(state.filename,[...candidates]);
    const candidateKeys=new Set([...candidates].map(filename=>filename.toLowerCase()));
    const dirty=vscode.workspace.textDocuments?.some(document=>document.isDirty&&candidateKeys.has(String(document.uri?.fsPath||'').toLowerCase()));
    if (dirty) throw Error('Save the associated DEF before reviewing external palette references.');
    return exact;
  }
  layoutCandidateView(state, session, saved) {
    const retained=session.migration.layoutCandidate;
    if(!retained || retained.headHash!==saved.headByteHash) return null;
    if (!['reviewed','built'].includes(retained.state)) return retained;
    try {
      const references=this.layoutDefReferences(state), cached=state.layoutSffReview;
      const review=cached?.reviewHash===retained.reviewHash&&cached.referenceHash===migrationModel.semanticHash(references)?cached:layoutSffCandidate.createReview(saved,references);
      state.layoutSffReview=review;
      if (review.reviewHash!==retained.reviewHash) return {state:'stale'};
      return {...retained,review};
    } catch (error) { return {state:'stale',error:error.message}; }
  }
  async handleLayoutSffCandidate(state, action, message) {
    const service = paletteWorkspaceService();
    const read = () => {
      const session = service.snapshot(state.filename), saved = this.migrationSnapshot(state.filename, session);
      if (!saved || saved.headByteHash !== session.migration.headByteHash || saved.headByteHash !== message.headHash) throw Error('The saved layout changed. Review the current revision.');
      if (path.resolve(saved.authority.sff?.filename || '').toLowerCase() !== path.resolve(state.filename).toLowerCase()) throw Error('The reviewed layout has a different SFF target.');
      return {session,saved,retained:session.migration.layoutCandidate};
    };
    const retain = (layoutCandidate, status) => service.mutate(state.filename,{migration:{layoutCandidate,...(status?{status}:{})}});
    const context=read(), {session,saved,retained}=context;
    const blockedDraft=session.preview?.dirty || session.candidate?.active || session.family?.workflow;
    const dirtyEditor=()=>vscode.workspace.textDocuments?.some(document => document.isDirty && String(document.uri?.fsPath||'').toLowerCase()===state.filename.toLowerCase());
    const options=references=>mutationOptions(state.filename,'palette-layout-candidate',{journalRoot:saved.paths.root,references});
    const exactCandidate = () => {
      const built=retained?.built, base=path.basename(built?.filename||'');
      if (!built || built.reviewHash!==message.reviewHash || built.candidateHash!==message.candidateHash ||
          !/^layout-[0-9a-f]{12}-[0-9a-f]{8}\.candidate\.sff$/.test(base) ||
          path.resolve(built.filename)!==path.resolve(saved.paths.root,base) || built.backupPath!==built.filename+'.original') throw Error('The retained test SFF does not match this layout review.');
      return built;
    };
    const finishAdopt = () => {
      const before=service.snapshot(state.filename), mapped=migrationModel.mapping(saved.plan).oldToNew;
      const selected=saved.authority.sff.paletteLinkTopology.find(row=>row.physicalIndex===before.selection.palette?.physicalIndex);
      const locks=retained.lockSnapshot||[0];
      const affected=selected && retained.paletteIds?.includes(selected.physicalIndex);
      const lockedIndexes=affected?[...new Set([0,...locks.map(index=>mapped[index]).filter(Number.isInteger)])]:locks;
      service.refresh(state.filename,{acceptTarget:true});
      service.mutate(state.filename,{migration:{status:'adopted',layoutCandidate:{...retained,state:'adopted'}},
        interaction:{lockedIndexes,groupLocks:affected?[]:before.interaction.groupLocks,scope:affected?'index':before.interaction.scope,namedGroupRef:affected?null:before.interaction.namedGroupRef,clipboard:affected?null:before.interaction.clipboard,activeIndex:affected?(mapped[retained.activeIndex]??0):retained.activeIndex,checkpoints:[],randomArmed:false,
          status:'Layout applied. Index locks were mapped where applicable. Review named groups, templates, saved selections, and remaps for the new layout.'}});
      this.publish(state);
      vscode.window.showInformationMessage('Adopted and verified the layout SFF. The exact prior archive is available through Undo.');
    };
    if (action==='migrationReviewOldCandidates') {
      if(retained?.state==='pending')throw Error('Verify the interrupted adoption before reviewing old test files.');
      const review=layoutSffCandidate.layoutCandidateInventory(saved,retained?.built,{exact:true});
      if(!review.unadopted.length)throw Error('There are no unadopted test SFF copies for this layout.');
      const detail=review.unadopted.map(row=>path.basename(row.filename)+' and its original copy · '+row.totalBytes+' bytes').join('\n');
      const confirmed=await vscode.window.showWarningMessage('Remove unadopted layout test copies?',{modal:true,detail},'Remove test copies');
      if(confirmed!=='Remove test copies')return true;
      const current=read();
      if(JSON.stringify(current.retained)!==JSON.stringify(retained))throw Error('The retained candidate changed during cleanup review.');
      const removed=layoutSffCandidate.removeLayoutCandidateCopies(current.saved,current.retained?.built,review.reviewHash);
      this.postMigration(state);
      vscode.window.showInformationMessage('Removed '+removed+' reviewed test SFF pair(s).');
      return true;
    }
    if (action==='migrationVerifySffAdoption') {
      if (retained?.state!=='pending') throw Error('There is no interrupted layout adoption to verify.');
      const built=exactCandidate(), active=fileEvidence(state.filename,true);
      if (active.byteHash===built.sourceHash) {
        retain({...retained,state:'built'},'reviewed-durable');
        this.postMigration(state);
        return true;
      }
      layoutSffCandidate.verifyAdoption(state.filename,built);
      finishAdopt();
      return true;
    }
    if (action==='migrationUndoSffAdoption') {
      if (retained?.state!=='adopted' || blockedDraft || dirtyEditor()) throw Error('Set aside any active edits before undoing the adopted layout.');
      const built=exactCandidate();
      layoutSffCandidate.undoAdoption(state.filename,built,mutationOptions(state.filename,'palette-layout-undo'));
      service.refresh(state.filename,{acceptTarget:true});
      service.mutate(state.filename,{migration:{status:'reviewed-durable',layoutCandidate:{...retained,state:'built'}},
        interaction:{lockedIndexes:retained.lockSnapshot||[0],groupLocks:[],activeIndex:retained.activeIndex??0,scope:'index',namedGroupRef:null,clipboard:null,checkpoints:[],
          status:'Restored the exact pre-layout SFF. Review named groups, templates, selections, and remaps before continuing.'}});
      this.publish(state);
      return true;
    }
    if (!['reviewed-durable','handoff-verified'].includes(session.migration.status)) throw Error('Save the reviewed layout before building an SFF candidate.');
    if (blockedDraft) throw Error('Set aside the active palette draft or candidate before preparing a layout SFF.');
    if (action === 'migrationReviewSffCandidate') {
      const review=layoutSffCandidate.createReview(saved,this.layoutDefReferences(state));
      state.layoutSffReview=review;
      retain({state:'reviewed',headHash:saved.headByteHash,reviewHash:review.reviewHash});
      this.postMigration(state);
      return true;
    }
    if (!retained || retained.headHash!==saved.headByteHash || retained.reviewHash!==message.reviewHash) throw Error('Review the current layout before continuing.');
    if (action === 'migrationBuildSffCandidate') {
      const root = saved.paths.root;
      const filename = path.join(root, 'layout-' + retained.reviewHash.slice(0,12) + '-' + crypto.randomBytes(4).toString('hex') + '.candidate.sff');
      const built = layoutSffCandidate.buildCandidate(saved,retained.reviewHash,filename,options(this.layoutDefReferences(state)));
      retain({...retained,state:'built',built});
      this.postMigration(state);
      return true;
    }
    if (retained.state!=='built') throw Error('Build a verified separate SFF candidate first.');
    const built=exactCandidate();
    if (action==='migrationOpenSffCandidate') {
      if (migrationSources.exactFile(built.filename).byteHash!==built.candidateHash) throw Error('The test SFF changed since build.');
      await vscode.commands.executeCommand('sff.openViewer',vscode.Uri.file(built.filename));
      return true;
    }
    if (dirtyEditor()) throw Error('Save or close the dirty SFF editor before adopting the candidate.');
    const confirmed = await vscode.window.showWarningMessage('Adopt the verified layout candidate into the active SFF?',
      { modal:true, detail:'The exact prior archive is retained for Undo. Reviewed stored alternatives follow the layout. Verify any game logic that applies other palette groups.' }, 'Adopt layout');
    if (confirmed !== 'Adopt layout') return true;
    const current=read();
    if (dirtyEditor() || current.session.preview?.dirty || current.session.candidate?.active || current.session.family?.workflow ||
        JSON.stringify(current.retained)!==JSON.stringify(retained)) throw Error('The layout or active draft changed during confirmation.');
    const references=this.layoutDefReferences(state), topology=current.saved.authority.sff.paletteLinkTopology;
    const group=current.saved.authority.sff.group, owner=current.saved.authority.sff.effectiveOwnerPhysicalIndex;
    const paletteOwners=migrationSources.effectiveGroupOwners(topology,group,owner);
    const recovery={...retained,state:'pending',lockSnapshot:current.session.interaction.lockedIndexes,
      activeIndex:current.session.interaction.activeIndex,paletteIds:topology.filter(row=>paletteOwners.has(row.effectiveOwnerPhysicalIndex)).map(row=>row.physicalIndex)};
    retain(recovery,'layout-adoption-pending');
    try {
      layoutSffCandidate.adoptCandidate(current.saved,built,{...options(references),label:'palette-layout-adopt'});
    } catch (error) {
      if (error.committed || fileEvidence(state.filename,true).byteHash!==built.sourceHash) {
        this.postMigration(state);
        throw Error('The layout may have reached the SFF. Verify the interrupted adoption before continuing. '+error.message);
      }
      retain(retained,'reviewed-durable');
      throw error;
    }
    // Use the same recovery route after a successful write and after a restart.
    return this.handleLayoutSffCandidate(state,'migrationVerifySffAdoption',message);
  }
  familyContext(state, session = paletteWorkspaceService().snapshot(state.filename), override = {}) {
    const registry=this.domainSnapshot(state.filename);if(registry.readOnly)throw new Error(`Palette metadata is read-only: ${registry.error}`);const migration=this.migrationSnapshot(state.filename,session);if(!migration)throw new Error('Start and review an exact SFF index migration first.');migrationSources.revalidate(migration.authority);if(migration.authority.kind!=='embedded-sff-palette-cluster')throw new Error('Palette-family review requires an exact SFF palette-cluster migration.');if(session.migration.status!=='reviewed-durable')throw new Error('Save the reviewed migration plan before opening family colors.');
    const config={...session.family.config,...override},inventory=familyPlanner.inventoryFromSff(state.filename),namedMappingIds=Object.prototype.hasOwnProperty.call(override,'namedMappingIds')?(override.namedMappingIds||[]):(config.namedMappingIds?.length?config.namedMappingIds:session.domains.selectedRemapPalGroupIds)||[],requiredNewSlots=migration.plan.slots.filter(slot=>slot?.kind==='new').length;if(!requiredNewSlots)throw new Error('Insert and review at least one new palette index before opening family colors.');const expansionPlan=familyPlanner.planPaletteFamily({inventory,archiveMetadata:registry.archive,metadataRevision:registry.document.revision,namedMappingIds,explicitRangeMappings:config.explicitRangeMappings||[],scope:config.scope||'both',requiredNewSlots});
    if(expansionPlan.blockers.length)throw new Error(expansionPlan.blockers.map(item=>item.message).join(' '));
    const candidate=familyTopology.createCandidate({inventory,archiveMetadata:registry.archive,metadataRevision:registry.document.revision,expansionPlan,topologyAuthority:migration.authority,topologyPlan:migration.plan,aliasDecisions:config.aliasDecisions||{}});familyTopology.verifyCandidate(candidate,{inventory,archiveMetadata:registry.archive,metadataRevision:registry.document.revision,expansionPlan,topologyAuthority:migration.authority,topologyPlan:migration.plan,aliasDecisions:config.aliasDecisions||{}});
    return{registry,migration,inventory,expansionPlan,candidate,config:{scope:config.scope||'both',namedMappingIds,explicitRangeMappings:config.explicitRangeMappings||[],aliasDecisions:config.aliasDecisions||{},defaults:config.defaults||{}}};
  }
  familySetup(state, session = paletteWorkspaceService().snapshot(state.filename), override = {}) { const registry=this.domainSnapshot(state.filename),groups=registry.readOnly?[]:registry.archive.remapPalGroups.filter(group=>group.enabled!==false&&group.rangeMappings?.length).map(group=>({id:group.id,name:group.name,rangeCount:group.rangeMappings.length})),selectedMappingIds=override.namedMappingIds?.length?override.namedMappingIds:session.family.config.namedMappingIds?.length?session.family.config.namedMappingIds:session.domains.selectedRemapPalGroupIds;let setup={available:false,groups,selectedMappingIds,scope:override.scope||session.family.config.scope||'both',reviewItems:[],blockers:[],summary:null};try{const migration=this.migrationSnapshot(state.filename,session);if(!migration)throw new Error('Start an exact SFF index migration first.');if(session.migration.status!=='reviewed-durable')throw new Error('Save the reviewed migration plan first.');const inventory=familyPlanner.inventoryFromSff(state.filename),namedMappingIds=setup.selectedMappingIds,requiredNewSlots=migration.plan.slots.filter(slot=>slot?.kind==='new').length;if(!requiredNewSlots)throw new Error('Insert and review at least one new palette index first.');const plan=familyPlanner.planPaletteFamily({inventory,archiveMetadata:registry.archive,metadataRevision:registry.document.revision,namedMappingIds,explicitRangeMappings:session.family.config.explicitRangeMappings||[],scope:setup.scope,requiredNewSlots});setup={...setup,available:plan.blockers.every(item=>item.code==='NO_MAPPINGS_SELECTED'),reviewItems:plan.reviewItems,blockers:plan.blockers,summary:plan.summary};}catch(error){setup.blockers=[{code:'FAMILY_SETUP_BLOCKED',message:error.message}];setup.summary={selectedPaletteCount:0};}return setup; }
  familyPreview(state, context, assignment) { const status=familyColors.status(assignment),item=status.current;if(!item)return{...status,preview:null,previews:{sprite:{available:false,reason:'No current palette-family item is available.'},template:{available:false,reason:'No current palette-family item is available.'}}};try{const archive=readSff(state.filename),session=paletteWorkspaceService().snapshot(state.filename),sprite=archive.sprites[Number(session.selection.sprite.physicalIndex)]||archive.sprites.find(value=>[5,8].includes(Number(value.colorDepth))),selection=context.expansionPlan.selections.find(value=>value.physicalIndex===item.physicalIndex),table=context.candidate.candidatePaletteTables.find(value=>value.physicalIndex===item.physicalIndex)||context.candidate.candidatePaletteTables.find(value=>value.physicalIndex===selection?.effectiveOwnerPhysicalIndex);if(!table)throw new Error('The selected palette has no verified candidate table.');const palette=table.colors.map(color=>color.slice());if(status.current.color)palette[item.index]=status.current.color.slice();const spritePreview=sprite&&[5,8].includes(Number(sprite.colorDepth))?{available:true,kind:'current-sprite',label:`Current sprite ${sprite.group},${sprite.number}`,dataUri:spriteDataUri(archive,sprite,palette)}:{available:false,reason:'No exact indexed SFF sprite is available for this palette.'};let templatePreview={available:false,reason:'Attach a verified indexed template to preview visual swatches.'};if(session.family.template?.authority){try{templatePreview={available:true,...familyTemplate.exactPreview(session.family.template.authority,palette)}}catch(error){templatePreview={available:false,reason:error.message}}}const preview=spritePreview.available?spritePreview:templatePreview.available?templatePreview:null;return{...status,preview,previews:{sprite:spritePreview,template:templatePreview}};}catch(error){return{...status,preview:null,previews:{sprite:{available:false,reason:error.message},template:{available:false,reason:error.message}}};} }
  familyTemplateColors(context,session){const physical=session.family.template?.palettePhysicalIndex,selected=context.expansionPlan.selections.find(item=>item.physicalIndex===physical)||context.expansionPlan.selections[0];if(!selected)throw new Error('Choose one exact family palette for the indexed template.');const table=context.candidate.candidatePaletteTables.find(item=>item.physicalIndex===selected.physicalIndex)||context.candidate.candidatePaletteTables.find(item=>item.physicalIndex===selected.effectiveOwnerPhysicalIndex);if(!table)throw new Error('The selected template palette has no verified candidate table.');const colors=table.colors.map(color=>color.slice());for(const row of session.family.summary?.rows||[])if(row.status==='reviewed'&&row.color&&(row.physicalIndex===selected.physicalIndex||row.physicalIndex===selected.effectiveOwnerPhysicalIndex))colors[row.index]=row.color.slice();return{colors,paletteIdentity:{physicalIndex:selected.physicalIndex,group:selected.coordinate.group,number:selected.coordinate.number}};}
  familyPlacementContext(state,session,draft){const authority=session.family.template?.authority;if(!authority||!draft)throw new Error('Attach and review an indexed PNG template first.');const context=this.familyContext(state,session),coverage=familyTemplate.visualSwatchCoverage(authority,{intentionallyUnlistedIndexes:session.family.template?.intentionallyUnlistedIndexes}),indexes=[...new Set(context.candidate.slotTopology.filter(slot=>slot.kind==='new').map(slot=>slot.destinationIndex).concat(coverage.missingIndexes))].sort((a,b)=>a-b),placementDraft=templatePlacement.assertBinding(draft,{authorityHash:authority.authorityHash,topologyCandidateHash:context.candidate.candidateHash,indexes});return{authority,context,indexes,coverage,placementDraft};}
  familyWriterInput(state,session=paletteWorkspaceService().snapshot(state.filename),operationId=''){const context=this.familyContext(state,session),registry=context.registry,id=operationId||session.family.output?.manifest?.operationId||`family-${crypto.randomBytes(12).toString('hex')}`,candidatePath=path.join(this.projectRoot(state.filename),'.ikemen-tools','palette-workspace','candidates',`${id}.sff`),template=session.family.template?.authority&&session.family.template?.plan?{authority:session.family.template.authority,plan:session.family.template.plan,paletteColors:this.familyTemplateColors(context,session).colors}:null;return{sffFilename:state.filename,metadataFilename:registry.filename,candidatePath,operationId:id,inventory:context.inventory,archiveMetadata:registry.archive,metadataRevision:registry.document.revision,metadataDocument:registry.document,archiveKey:registry.archiveKey,expansionPlan:context.expansionPlan,topologyPlan:context.migration.plan,topologyAuthority:context.migration.authority,topologyCandidate:context.candidate,aliasDecisions:context.config.aliasDecisions,assignment:session.family.assignment,colorSummary:session.family.summary,templateSync:template};}
  primaryTemplateWriterInput(state,session=paletteWorkspaceService().snapshot(state.filename),operationId=''){
    const registry=this.domainSnapshot(state.filename);if(registry.readOnly)throw new Error(`Palette metadata is read-only: ${registry.error}`);const template=session.family.template||{},authority=template.authority;if(!authority||!['template-expansion','replacement-template'].includes(template.purpose)||template.plan)throw new Error('Attach a reviewed indexed primary-template replacement with unchanged palette topology first.');const prior=this.primaryTemplateAuthority(state,registry);if(prior.record.recordId!==template.priorPrimaryRecordId)throw new Error('The primary-template owner changed after this candidate was attached. Review the current primary again.');const palette=exactPalette(readSff(state.filename),session.selection.palette),paletteTopologyHash=crypto.createHash('sha256').update(Buffer.from(paletteRgba(readSff(state.filename),palette.index).flat())).digest('hex');if(authority.paletteHash!==paletteTopologyHash)throw new Error('The submitted template palette differs from the reviewed embedded palette. Continue through palette-index repair before primary-template adoption.');const id=operationId||session.family.output?.manifest?.operationId||`primary-template-${crypto.randomBytes(12).toString('hex')}`,candidatePath=path.join(this.projectRoot(state.filename),'.ikemen-tools','palette-workspace','primary-template-candidates',`${id}.sff`);return{sffFilename:state.filename,metadataFilename:registry.filename,metadataHash:registry.byteHash,metadataRevision:registry.document.revision,metadataDocument:registry.document,archiveKey:registry.archiveKey,authority,priorAuthority:prior.authority,priorPrimaryRecordId:prior.record.recordId,paletteTopologyHash,candidatePath,operationId:id};
  }
  reverseWriterInput(state,session=paletteWorkspaceService().snapshot(state.filename)){const registry=this.domainSnapshot(state.filename),review=session.family.reverseSync?.reviewInput;if(!review)throw new Error('Prepare a reviewed Images-to-Project sync first.');const id=review.operationId,candidatePath=path.join(this.projectRoot(state.filename),'.ikemen-tools','palette-workspace','candidates',`${id}.reverse.sff`);return{...review,sffFilename:state.filename,metadataFilename:registry.filename,archiveKey:registry.archiveKey,candidatePath,plan:session.family.reverseSync.plan||undefined};}
  revokeSlotCompaction(filename){this.slotCompactionAuthority.revoke(filename);}
  compactionWriterInput(state,session=paletteWorkspaceService().snapshot(state.filename)){
    const retained=session.slotCompaction||{},generation=this.slotCompactionAuthority.get(state.filename),authority=generation?.payload;
    if(!authority||authority.reviewHash!==retained.review?.reviewHash)throw new Error('Preview palette-number compaction again. Its private review authority is no longer active.');
    const registry=this.domainSnapshot(state.filename);if(registry.byteHash!==authority.registryByteHash||registry.document.revision!==authority.registryRevision)throw new Error('Palette Domain metadata changed after the compaction preview. Preview again.');
    const audit=this.reviewedReferenceFiles(state.filename,authority.shifted);if(audit.blocked||audit.auditFingerprint!==authority.auditFingerprint)throw new Error('Project palette references changed after the compaction preview. Preview again; no candidate or active file was changed.');
    const id=authority.reviewInput.operationId,candidatePath=path.join(this.projectRoot(state.filename),'.ikemen-tools','palette-workspace','candidates',`${id}.compact.sff`);
    return{...authority.reviewInput,sffFilename:state.filename,metadataFilename:registry.filename,archiveKey:registry.archiveKey,candidatePath,plan:authority.plan};
  }
  reviewedReferenceFiles(filename,shifted){const files=paletteReferenceAudit.referenceFiles(this.projectRoot(filename),2000,{maxFileBytes:2*1024*1024,maxTotalBytes:32*1024*1024}),audit=paletteReferenceAudit.auditPaletteReferences(files,shifted,{maxFindings:4096,maxOccurrences:4096}),affectedReferenceCount=audit.affected.reduce((count,item)=>count+item.references.filter(ref=>ref.shiftedTo).length,0),incomplete=Boolean(files.summary?.incomplete||audit.incomplete),identities=files.map(file=>({filename:path.resolve(file.filename),byteHash:hash(Buffer.from(file.text))})).sort((a,b)=>a.filename.localeCompare(b.filename)),auditBody={identities,fileSummary:files.summary,shifted:[...shifted].sort((a,b)=>a.from.group-b.from.group||a.from.number-b.from.number),findingCount:audit.findingCount,occurrenceCount:audit.occurrenceCount,incomplete};return{referenceFiles:[],auditFingerprint:hash(Buffer.from(JSON.stringify(auditBody))),summary:{...files.summary,affectedFileCount:audit.affected.length,affectedReferenceCount,unresolvedCount:audit.unresolved.length,findingCount:audit.findingCount,occurrenceCount:audit.occurrenceCount,occurrenceLimit:4096,incomplete},blocked:incomplete||affectedReferenceCount>0||audit.unresolved.length>0};}
  postFamily(state, session = paletteWorkspaceService().snapshot(state.filename)) { const setup=this.familySetup(state,session),output=session.family.output||{},template=session.family.template||{},reverseSync=session.family.reverseSync||{},replacementRules=this.replacementOwner(state.filename).read(),standalone=Boolean(template.authority&&['template-expansion','replacement-template'].includes(template.purpose)&&!template.plan);if(!session.family.assignment){const blocker=setup.blockers.find(item=>item.code!=='NO_MAPPINGS_SELECTED');state.post({type:'paletteFamilyWorkflow',setup,workflow:null,output,template,reverseSync,replacementRules,templateOptions:null,standalonePrimaryTemplate:standalone,readOnly:standalone?false:Boolean(blocker),error:session.family.error||(standalone?'':blocker?.message||'')});return}try{const context=this.familyContext(state,session),assignment=familyColors.assertBindings(session.family.assignment,{candidate:context.candidate,expansionPlan:context.expansionPlan}),workflow={...this.familyPreview(state,context,assignment),stateHash:assignment.stateHash},mapping=migrationModel.mapping(context.migration.plan).oldToNew,templatePalette=template.authority?this.familyTemplateColors(context,session):null,coverage=template.authority?familyTemplate.visualSwatchCoverage(template.authority,{intentionallyUnlistedIndexes:template.intentionallyUnlistedIndexes}):null,templateOptions={newIndexes:context.candidate.slotTopology.filter(slot=>slot.kind==='new').map(slot=>slot.destinationIndex),swatchCoverage:coverage,swatchColors:templatePalette?.colors||null,palettes:context.expansionPlan.selections.map(item=>({physicalIndex:item.physicalIndex,group:item.coordinate.group,number:item.coordinate.number})),placementDraft:template.placementDraft||null,migrationPreview:template.authority?familyTemplate.migrationPreview(template.authority,templatePalette.colors,mapping):null,syncedOutputs:(context.registry.archive.syncedPaletteImages||[]).filter(item=>item.enabled!==false).map(item=>({recordId:item.recordId,path:item.outputPath,palettePhysicalIndex:item.palettePhysicalIndex}))};state.post({type:'paletteFamilyWorkflow',setup,workflow,summary:session.family.summary||null,output,template,reverseSync,replacementRules,templateOptions,standalonePrimaryTemplate:false,readOnly:false,error:''});}catch(error){state.post({type:'paletteFamilyWorkflow',setup,workflow:null,summary:session.family.summary||null,output,template,reverseSync,replacementRules,templateOptions:null,standalonePrimaryTemplate:false,readOnly:true,error:`Family color review is read-only until exact evidence is restored: ${error.message}`});} }
  retainMigration(filename, saved, status = 'reviewing', error = '', clearSelection = false) { const current = paletteWorkspaceService().snapshot(filename), validSources = new Set(saved.plan.slots.filter(slot => slot?.kind === 'source').map(slot => slot.sourceIndex)); return paletteWorkspaceService().mutate(filename, { migration: { operationId: saved.plan.operationId, headByteHash: saved.headByteHash, revision: saved.head.revision, selectedSourceIndexes: clearSelection ? [] : current.migration.selectedSourceIndexes.filter(index => validSources.has(index)), status, error } }); }
  startSffMigration(state, message) { const session = paletteWorkspaceService().snapshot(state.filename), authority = migrationSources.sffCluster(state.filename, session.selection.palette), operationId = `migration-${crypto.randomBytes(12).toString('hex')}`, plan = migrationModel.createPlan({ operationId, sourceAuthorityHash: authority.authorityHash, colors: authority.colors, usedSourceIndexes: authority.usedSourceIndexes, mode: message.mode, columns: message.columns }); const saved = this.migrationStore(state.filename).create(authority, plan); this.retainMigration(state.filename, saved, 'reviewing', '', true); paletteWorkspaceService().mutate(state.filename,{migration:{handoffFile:'',handoffHash:''}}); }
  appendMigration(state, transform) { const service = paletteWorkspaceService(), session = service.snapshot(state.filename), saved = this.migrationSnapshot(state.filename, session); if (!saved) throw new Error('Start or restore an index migration first.'); migrationSources.revalidate(saved.authority); const next = transform(saved.plan, saved.authority, session), appended = this.migrationStore(state.filename).append(saved.plan.operationId, session.migration.headByteHash, next); return this.retainMigration(state.filename, appended); }
  postDomainMatrix(state, session = paletteWorkspaceService().snapshot(state.filename)) { this.domainTopologyAuthoring.revoke(state.filename); try { const registry = this.domainSnapshot(state.filename); if (registry.readOnly) { state.post({ type: 'paletteDomainState', readOnly: true, error: registry.error, metadata: null, matrix: null }); return; } const archive = readSff(state.filename), matrix = buildMatrix(archive, session.selection.sprite, registry.archive, { domainIds: session.domains?.selectedDomainIds, remapPalGroupIds: session.domains?.selectedRemapPalGroupIds, page: session.domains?.matrixPage, mode: session.domains?.matrixMode }); state.post({ type: 'paletteDomainState', readOnly: false, metadata: { archive: registry.archive, conventions: registry.conventions, conventionDiagnostics: domainModel.conventionDiagnostics(registry.conventions.rules), revision: registry.document.revision, byteHash: registry.byteHash, reconciliation: domainModel.reconcileArchive(registry.archive, inventory(archive)) }, matrix }); } catch (error) { state.post({ type: 'paletteDomainState', readOnly: true, error: error.message, metadata: null, matrix: null }); } }
  currentColors(archive, session, palette = exactPalette(archive, session.selection.palette)) { return session.preview?.dirty && Array.isArray(session.preview.colors) ? require('./palette_editor').normalizeColors(session.preview.colors) : paletteRgba(archive, palette.index); }
  interactionContext(state,applicable=true){const service=paletteWorkspaceService(),session=applicable?service.assertApplicable(state.filename):service.snapshot(state.filename),archive=readSff(state.filename),palette=exactPalette(archive,session.selection.palette),scopePalette={physicalIndex:palette.index,group:palette.group,number:palette.number},embeddedColors=paletteRgba(archive,palette.index),named=exactNamedGroupContext(session,palette,embeddedColors),interaction=interactionModel.normalizeInteraction(session.interaction);if(interaction.scope==='group')interactionModel.resolveNamedGroup(interaction,scopePalette,{namedGroupAuthorities:named.authorities});return{service,session,archive,palette,scopePalette,embeddedColors,colors:this.currentColors(archive,session,palette),interaction,named};}
  async resolvePaletteUsageScope(state, context, kind, scopePalette=context.scopePalette) {
    const { limits } = require('./palette_used_color_scope');
    const scope = { kind };
    let recheck=()=>{};
    if (kind === 'current') {
      if (!Number.isInteger(context.session.selection.sprite?.physicalIndex)) throw Error('Choose an indexed sprite before selecting its used colors.');
      scope.sprites = [context.session.selection.sprite];
    } else if (kind === 'selected') {
      const associated = paletteSpriteAssociations.associations(context.archive, scopePalette);
      if (!associated.rows.length) throw Error('No indexed sprites reference the selected palette’s stored colors. Choose the palette authored for those sprites. This audit uses stored references.');
      if (associated.rows.length > limits.entries) throw Error('This palette has too many sprites for selected-sprite review.');
      const picked = await vscode.window.showQuickPick(associated.rows.map(row => ({
        label: row.group + ',' + row.number, description: 'Physical sprite ' + row.physicalIndex, row
      })), { title: 'Select exact indexed sprites', canPickMany: true,
        placeHolder: 'Sprites using the selected palette’s stored colors, including linked aliases' });
      if (!picked?.length) return null;
      scope.sprites = picked.map(item => item.row);
    } else if (kind === 'animation') {
      const returnContext = context.session.context?.returnContext;
      if (returnContext?.kind === 'air') {
        const air = exactReadableFile(returnContext.airPath, 16 * 1024 * 1024, 'Origin AIR');
        const actions = require('./air_preview_model').parseAir(air.text);
        validateReturnContext(returnContext, { sffPath: state.filename, sffByteHash: hash(context.archive.buffer),
          airPath: air.filename, airByteHash: air.byteHash, actions });
        recheck=()=>{if(exactReadableFile(air.filename,16*1024*1024,'Origin AIR').byteHash!==air.byteHash)throw Error('The originating AIR changed during the audit.');};
        const action = actions.find(row => row.number === returnContext.actionNumber);
        Object.assign(scope, { actions, action: { number: action.number, line: action.line }, airHash: air.byteHash });
      } else {
        const assignment = exactUsefulAssignment(state.filename);
        if (!assignment.available) throw Error(assignment.reason);
        const actions = require('./air_preview_model').parseAir(assignment.air.text);
        const counts = new Map();
        for (const action of actions) counts.set(action.number, (counts.get(action.number) || 0) + 1);
        const eligible = actions.filter(action => counts.get(action.number) === 1 && Number.isInteger(action.line));
        if (!eligible.length) throw Error('This assigned AIR has no unambiguous action.');
        if (eligible.length > limits.entries) throw Error('The assigned AIR has too many actions for an exact picker.');
        const picked = await vscode.window.showQuickPick(eligible.map(action => ({
          label: 'Action ' + action.number, description: 'AIR line ' + (action.line + 1), action
        })), { title: 'Select one exact AIR animation', placeHolder: path.basename(assignment.air.filename) });
        if (!picked) return null;
        recheck=()=>{
          const fresh = exactUsefulAssignment(state.filename);
          if (!fresh.available || fresh.def.filename !== assignment.def.filename || fresh.air.filename !== assignment.air.filename ||
              fresh.def.byteHash !== assignment.def.byteHash || fresh.air.byteHash !== assignment.air.byteHash) {
            throw Error('The assigned AIR changed while choosing an action or auditing. Review the animation again.');
          }
        };
        recheck();
        Object.assign(scope, { actions, action: { number: picked.action.number, line: picked.action.line }, airHash: assignment.air.byteHash });
      }
    } else if (kind !== 'family') throw Error('Choose an exact used-color scope.');

    return {scope,recheck};
  }
  async selectUsedColors(state, message, alternate=false) {
    const { auditUsedColorsAsync, reviewAlternatePaletteUsage, auditAlternatePaletteUsageAsync } = require('./palette_used_color_scope');
    const read = () => {
      const session=paletteWorkspaceService().snapshot(state.filename), archive=readSff(state.filename);
      paletteSpriteAssociations.assertEvidence(archive,session,message);
      return {session,archive,scopePalette:paletteSpriteAssociations.identity(exactPalette(archive,session.selection.palette))};
    };
    const requestId=message.requestId;
    if (requestId !== undefined && (typeof requestId !== 'string' || !requestId || requestId.length > 120)) throw Error('Invalid used-color review request.');
    if (alternate && !requestId) throw Error('The alternate usage review needs a current request.');
    const abort=new AbortController(), progress=(phase,detail={})=>{if(requestId)state.post({type:'paletteUsageProgress',requestId,phase,...detail});};
    state.paletteUsageAudit?.abort.abort();
    state.paletteUsageAudit={requestId,abort};
    try {
      const context=read(), kind=message.scope;
      let sourcePalette, review;
      if (alternate) {
        const {resolvedPalette}=require('./sff_reader');
        const targetOwner=resolvedPalette(context.archive,context.scopePalette.physicalIndex)?.index;
        const sourceOwners=new Set(context.archive.sprites.flatMap(sprite=>{
          if(![5,8].includes(Number(sprite.colorDepth)))return [];
          try { const owner=resolvedPalette(context.archive,sprite.paletteIndex);return owner?[owner.index]:[]; } catch { return []; }
        }));
        sourceOwners.delete(targetOwner);
        const options=[...sourceOwners].map(index=>{
          const row=context.archive.palettes[index];
          return {label:row.group+','+row.number,description:'Physical palette '+index,row};
        });
        if(!options.length)throw Error('No different stored palette owns indexed sprite assignments for this projection.');
        const picked=await vscode.window.showQuickPick(options,{title:'Choose the authored source palette for this alternate preview'});
        if(!picked){progress('cancelled');return true;}
        sourcePalette=paletteSpriteAssociations.identity(picked.row);
        read();
      }
      const usage=await this.resolvePaletteUsageScope(state,context,kind,sourcePalette||context.scopePalette);
      if(!usage || abort.signal.aborted){progress('cancelled');return true;}
      let current=read();
      const input={archive:current.archive,palette:current.scopePalette,scope:usage.scope,sourcePalette};
      if(alternate){
        review=reviewAlternatePaletteUsage(input);
        const from=review.sourcePalette,to=review.previewPalette;
        const answer=await vscode.window.showWarningMessage('Review alternate palette usage?',{modal:true,
          detail:'Project authored palette '+from.group+','+from.number+' (#'+from.physicalIndex+') onto preview palette '+to.group+','+to.number+' (#'+to.physicalIndex+'). Scope: '+kind+' · '+review.scopedSprites+' candidate sprites. This counts stored indexes and does not predict runtime RemapPal.'},'Audit alternate usage');
        if(answer!=='Audit alternate usage'||abort.signal.aborted){progress('cancelled');return true;}
        current=read();usage.recheck();input.archive=current.archive;
      }
      const options={signal:abort.signal,onProgress:value=>progress('running',value)};
      const audit=await (alternate?auditAlternatePaletteUsageAsync({...input,review},options):auditUsedColorsAsync(input,options));
      if(audit.cancelled||abort.signal.aborted){progress('cancelled');return true;}
      const verified=read();usage.recheck();
      if (audit.archiveHash!==hash(verified.archive.buffer)) throw Error('The archive changed during the used-color audit. Review usage again.');
      progress('complete',{auditedSprites:audit.auditedSprites});
      state.post({ type:alternate?'paletteAlternateUsageResult':'paletteUsedSelection',scope:kind,palette:audit.palette,
        ...(alternate?{sourcePalette:audit.sourcePalette,usedIndexes:audit.usedIndexes}:{indexes:audit.usedIndexes}),
        authorityHash:audit.authorityHash,archiveHash:audit.archiveHash,complete:audit.complete,revision:verified.session.revision,
        expectedHash:message.expectedHash,requestId,excluded:audit.excluded,auditedSprites:audit.auditedSprites });
      return true;
    } catch(error) {
      progress('failed',{reason:error.message});
      throw error;
    } finally {
      if(state.paletteUsageAudit?.abort===abort)state.paletteUsageAudit=null;
    }
  }
  usefulSearch(state){
    const context=this.interactionContext(state),indexes=interactionModel.scopeIndexes(context.interaction,{palette:context.scopePalette,namedGroupAuthorities:context.named.authorities}),scopeIndexes=context.interaction.scope==='palette'?indexes:indexes.filter(index=>index!==0),assignment=exactUsefulAssignment(state.filename),sffHash=hash(context.archive.buffer),colorsHash=hash(Buffer.from(context.colors.flat())),membershipHash=context.interaction.scope==='group'?String(context.interaction.namedGroupRef?.membershipHash||''):'';
    let result,airText='',airHash='',defHash='',airPath='',defPath='';
    if(assignment.available){usefulAnimation.preflightAirText(assignment.air.text);const actions=require('./air_preview_model').parseAir(assignment.air.text);result=usefulAnimation.discover({archive:context.archive,actions,indexes:scopeIndexes});airText=assignment.air.text;airHash=assignment.air.byteHash;defHash=assignment.def.byteHash;airPath=assignment.air.filename;defPath=assignment.def.filename;}
    else result=usefulAnimation.discoverSprites({archive:context.archive,indexes:scopeIndexes});
    const assignmentHash=usefulAssignmentHash(state.filename,defPath,airPath),publicSuggestions=result.suggestions.map(item=>{const thumbnail=context.archive.sprites[item.thumbnailSprite.physicalIndex],pixels=Number(thumbnail?.width)*Number(thumbnail?.height);if(!Number.isSafeInteger(pixels)||pixels<1||pixels>1048576)throw new Error('A useful-animation thumbnail exceeds the responsive one-megapixel preview limit. Choose a narrower palette scope or another sprite.');return{...item,thumbnailDataUri:spriteDataUri(context.archive,thumbnail,context.colors)}});if(Buffer.byteLength(JSON.stringify(publicSuggestions),'utf8')>8*1024*1024)throw new Error('Useful-animation preview results exceed the responsive eight-megabyte browser limit. Choose a narrower palette scope.');const palette={physicalIndex:context.palette.index,group:context.palette.group,number:context.palette.number},binding=usefulAnimation.binding({sffPath:path.resolve(state.filename),sffHash,defPath,defHash,airPath,airHash,assignmentHash,palette,colorsHash,scopeHash:result.scopeHash,membershipHash,suggestions:result.suggestions}),search={searchId:crypto.randomBytes(24).toString('hex'),binding,sffHash,defHash,airHash,airPath,defPath,airText,assignmentHash,palette,colorsHash,scopeHash:result.scopeHash,membershipHash,result,publicSuggestions},notes=[];
    if(!assignment.available)notes.push(assignment.reason);if(context.palette.dataSize===0)notes.push(`Palette ${context.palette.group},${context.palette.number} is linked to physical owner ${paletteOwnerChain(context.archive,context.palette.index).at(-1)}; suggestions use the explicit current preview colors.`);if(result.skipped.truecolor)notes.push(`${result.skipped.truecolor} truecolor sprite coordinate(s) were excluded because they have no palette index plane.`);if(result.skipped.duplicateActions)notes.push(`${result.skipped.duplicateActions} duplicate-number AIR action declaration(s) were excluded because Action selection would be ambiguous.`);if(result.skipped.missing||result.skipped.duplicate||result.skipped.decode)notes.push(`${result.skipped.missing||0} missing, ${result.skipped.duplicate||0} duplicate-coordinate, and ${result.skipped.decode||0} undecodable sprite reference(s) were excluded.`);
    const scopeLabel=context.interaction.scope==='group'?(context.named.groups.find(group=>group.id===context.interaction.namedGroupRef?.id)?.name||'Named group'):context.interaction.scope==='palette'?'Whole palette':`Index ${context.interaction.activeIndex}`;state.usefulSearch=search;return{search,public:{available:result.available,reason:[...notes,result.reason].filter(Boolean).join(' '),scopeLabel,searchId:search.searchId,suggestions:publicSuggestions,skipped:result.skipped,scanned:result.scanned,mode:assignment.available?'animation':'sprite'}};
  }
  exactUsefulChoice(state,message){const retained=state.usefulSearch;if(!retained||retained.searchId!==String(message.searchId||''))throw new Error('Useful-animation results changed. Find suggestions again.');const fresh=this.usefulSearch(state).search;if(fresh.binding!==retained.binding)throw new Error('The SFF, palette scope, character assignment, or AIR changed. Review fresh suggestions.');const suggestion=fresh.result.suggestions.find(item=>item.id===String(message.suggestionId||''));if(!suggestion)throw new Error('That useful-animation suggestion is no longer available.');return{fresh,suggestion};}
  postLive(state, session = paletteWorkspaceService().snapshot(state.filename)) {
    state.usefulSearch=null;
    try {
      const archive = readSff(state.filename), sprite = paletteSpriteAssociations.exactSprite(archive,session.selection.sprite);
      if(sprite&&[24,32].includes(Number(sprite.colorDepth))){
        let plane;
        try { plane=truecolorEdit.exactPlane(archive,sprite); }
        catch (error) { state.post({type:'paletteLiveInteraction',model:{available:false,pixelKind:sprite.dataSize===0?'linked-truecolor':'unsupported-truecolor',reason:error.message,sprite:{physicalIndex:sprite.index,group:sprite.group,number:sprite.number,colorDepth:sprite.colorDepth,width:sprite.width,height:sprite.height},sourcePhysicalIndex:sprite.dataSize===0&&Number.isInteger(sprite.link)&&archive.sprites[sprite.link]?sprite.link:null,spriteCount:archive.sprites.length,paletteCount:archive.palettes.length}});return; }
        const origin=session.context?.origin;
        const reviewEdges=origin?.surface==='sff-layer-pixel-review'&&origin.index===sprite.index&&origin.archiveHash===hash(archive.buffer)&&Array.isArray(origin.edges)?origin.edges.filter(i=>Number.isInteger(i)&&i>=0&&i<sprite.width*sprite.height):[];
        state.post({type:'paletteLiveInteraction',model:{available:true,reviewEdges,pixelKind:plane.kind,sourceFormat:plane.sourceFormat,pixelPickToken:plane.token,rgbaPlane:plane.rgba.toString('base64'),dataUri:spriteDataUri(archive,sprite),sprite:{physicalIndex:sprite.index,group:sprite.group,number:sprite.number,colorDepth:sprite.colorDepth,width:sprite.width,height:sprite.height},spriteCount:archive.sprites.length,paletteCount:archive.palettes.length,previewDirty:Boolean(session.preview?.dirty),reason:plane.kind==='rgba32'?'Exact RGBA editing preserves each pixel alpha byte.':'Exact RGB editing preserves the sprite as PNG24; alpha is fixed at 255.'}});return;
      }
      const palette=exactPalette(archive,session.selection.palette);
      const paletteAssociations=paletteSpriteAssociations.associations(archive,session.selection.palette);if (!sprite) {state.post({type:'paletteLiveInteraction',model:{available:false,reason:'No associated indexed sprite is selected. Use Preview on current sprite to recover your prior preview.',paletteAssociations,spriteCount:archive.sprites.length,paletteCount:archive.palettes.length,palette:{...paletteIdentityDisplay(archive,palette),physicalIndex:palette.index,group:palette.group,number:palette.number},previewDirty:Boolean(session.preview?.dirty),interaction:interactionModel.normalizeInteraction(session.interaction)}});return;}if(sprite.group !== Number(session.selection.sprite.group) || sprite.number !== Number(session.selection.sprite.number)) throw new Error('The selected physical sprite changed. Select and review it again.');
      const embeddedColors=paletteRgba(archive,palette.index),colors = this.currentColors(archive, session, palette);let interaction=interactionModel.normalizeInteraction(session.interaction),namedContext,groupError='';
      try{namedContext=exactNamedGroupContext(session,palette,embeddedColors);}catch(error){namedContext={authorities:[],groups:[],notice:''};groupError=error.message;}
      const scopePalette={physicalIndex:palette.index,group:palette.group,number:palette.number};if(interaction.scope==='group'){try{interactionModel.resolveNamedGroup(interaction,scopePalette,{namedGroupAuthorities:namedContext.authorities});}catch(error){const fallback=namedScopeFallback(interaction,groupError||error.message);paletteWorkspaceService().mutate(state.filename,{interaction:fallback});return;}}
      const quantized = interactionModel.quantize(colors, interaction.precisionProfile), active = interaction.activeIndex,scopeIndexes=interactionModel.scopeIndexes(interaction,{palette:scopePalette,namedGroupAuthorities:namedContext.authorities}),lockedSet=new Set(interaction.lockedIndexes),scopeSummary={memberCount:scopeIndexes.length,editableCount:scopeIndexes.filter(index=>!lockedSet.has(index)&&(interaction.scope!=='group'||index!==0)).length,lockedCount:scopeIndexes.filter(index=>lockedSet.has(index)||(interaction.scope==='group'&&index===0)).length};
      const ownerChain=paletteOwnerChain(archive,palette.index),ownerPhysicalIndex=ownerChain.at(-1),constraints=constraintModel.explainPaletteAction({action:'edit',index:active,lockedIndexes:interaction.lockedIndexes,preserveAlpha:interaction.preserveAlpha,workspaceStale:session.stale,applyAllowed:session.applyAllowed,candidateStale:session.candidate?.stale,conflictingWorkflow:session.family?.template?.conflictReview?'palette conflict review':'',ownershipResolved:Boolean(archive.palettes[ownerPhysicalIndex])&&archive.palettes[ownerPhysicalIndex].dataSize!==0,linkedPalette:palette.dataSize===0,ownerPhysicalIndex,spriteColorDepth:sprite.colorDepth,renderedEvidence:{resource:session.target,sprite:{physicalIndex:sprite.index,group:sprite.group,number:sprite.number},authoredPalettePhysicalIndex:sprite.paletteIndex,previewPalettePhysicalIndex:palette.index,ownerChain,runtimeRemap:'unknown'}});
      const model = { available: false, reason: '', constraints, paletteAssociations, spriteCount: archive.sprites.length, paletteCount: archive.palettes.length, previewDirty:Boolean(session.preview?.dirty),candidateReadOnly:Boolean(session.candidate?.stale),sprite: { physicalIndex: sprite.index, group: sprite.group, number: sprite.number, colorDepth: sprite.colorDepth, width: sprite.width, height: sprite.height }, palette: { ...paletteIdentityDisplay(archive,palette), physicalIndex: palette.index, group: palette.group, number: palette.number, linked: palette.dataSize === 0, link: palette.link }, interaction, namedGroups:namedContext.groups,scopeSummary,namedGroupNotice:groupError||namedContext.notice||'',scopeFallbackNotice:String(interaction.status||'').startsWith('Named group scope reset to Current index:')?interaction.status:'', embeddedColor:embeddedColors[active],activeColor: colors[active], quantizedColor: quantized.colors[active], quantization: { profile: quantized.profile, changedCount: quantized.changedCount, sourceHash: quantized.sourceHash, resultHash: quantized.resultHash }, canUndo: interaction.checkpoints.length > 0, canRedo: interactionModel.canRedo(colors, interaction) };
      if (![5, 8].includes(Number(sprite.colorDepth))) model.reason = 'The selected sprite is truecolor; exact indexed-palette focus is unavailable.';
      else {
        const plane=spriteIndexPlane(archive,sprite);
        const focusOptions={interaction,palette:scopePalette,namedGroupAuthorities:namedContext.authorities};
        const opacityByIndex=archive.header.version?.join('.')==='2.0.0.0';
        const abEmbedded=interactionModel.focusPalette(spriteDisplayColors(embeddedColors,opacityByIndex),active,interaction.focusMode,focusOptions);
        const abDraft=interactionModel.focusPalette(spriteDisplayColors(colors,opacityByIndex),active,interaction.focusMode,focusOptions);
        const discovered=discoveredAirPreview(state,palette,archive);
        model.available=true;
        model.pixelPickToken=pixelPickToken(archive,sprite,plane);
        model.opacityByIndex=opacityByIndex;
        const displayColors=spriteDisplayColors(interaction.precisionProfile==='full'?colors:quantized.colors,model.opacityByIndex);
        model.dataUri=spriteDataUri(archive,sprite,displayColors);
        model.focusDataUri=spriteDataUri(archive,sprite,interactionModel.focusPalette(displayColors,active,interaction.focusMode,focusOptions));
        model.ab=paletteAbModel(archive,session,sprite,abEmbedded,abDraft,discovered);
        model.changedReview=changedIndexReview(session,embeddedColors,colors,namedContext);
      }
      if(model.available)model.precisionConversion=require('./palette_precision_conversion').publicReview({session,archive,palette,colors,interaction,scopePalette,named:{authorities:namedContext.authorities}});
      if(model.available){const exactPlane=spriteIndexPlane(archive,sprite);model.csPortableAssets=vscode.workspace.isTrusted===true;model.csScopedRemap=model.csPortableAssets&&archive.header.version?.[0]===2&&[0,1].includes(archive.header.version?.[2]);model.indexPlane=exactPlane.indices.toString('base64');model.spriteProofRevision=session.revision;model.colors=colors.map(color=>color.slice());model.paletteBanks=(palette.index>=256?[...archive.palettes.slice(0,255),palette]:archive.palettes.slice(0,256)).map(item=>{const chain=paletteOwnerChain(archive,item.index);return{physicalIndex:item.index,group:item.group,number:item.number,linked:item.dataSize===0,ownerPhysicalIndex:chain.at(-1),storedColorCount:archive.palettes[chain.at(-1)]?.colors,colors:paletteRgba(archive,item.index).map(color=>color.slice())}});model.omittedPaletteBanks=Math.max(0,archive.palettes.length-model.paletteBanks.length);}
      state.post({ type: 'paletteLiveInteraction', model });
    } catch (error) { state.post({ type: 'paletteLiveInteraction', model: { available: false, reason: error.message, interaction: interactionModel.normalizeInteraction(session.interaction) } }); }
  }
  paintLayerExportContext(state) {
    const {filename,ownerPanel}=state,key=filename.toLowerCase();
    const {characterPanelOwners}=require('./character_view_policy');
    const {fileStamp}=require('./sff_workspace_destinations');
    const {readOwner}=require('./viewer_character_owner_choice');
    const {isClosingFile,isClosingOwner}=require('./authoring_context_registry');
    if (vscode.workspace.isTrusted!==true||!ownerPanel?.active||ownerPanel.visible===false||
        this.targets.get(key)!==state||this.targetPanels.get(key)!==ownerPanel||state.inlineSource||isClosingFile(filename)) {
      throw Error('Focus the exact trusted SFF Palette Workshop before saving paint layers.');
    }
    const defs=characterPanelOwners(ownerPanel);
    if(defs.length)state.layerExportOwnerRequired=true;
    if(defs.length>1||(!defs.length&&state.layerExportOwnerRequired))throw Error('Choose the exact Character DEF for this Workshop.');
    let ownerToken=hash(JSON.stringify([filename,'exact standalone SFF']));
    if(defs.length){
      const [def]=defs,before=fileStamp(def);
      const owner=readOwner(filename,'sff',def,{openDocuments:vscode.workspace.textDocuments});
      if(!before||!owner||before!==fileStamp(def)||isClosingOwner(def))throw Error('The verified Character DEF no longer assigns this SFF. Reopen the exact Workshop.');
      if(owner.dirty)throw Error('Save or revert the exact Character DEF before saving paint layers.');
      ownerToken=hash(JSON.stringify([owner.defPath,before,owner.defHash]));
    }
    const session=paletteWorkspaceService().snapshot(filename);
    if(session.context.kind!=='existing-sff'||session.preview?.dirty||session.candidate?.active||session.stale||
        !session.applyAllowed||session.interaction?.precisionProfile!=='full') {
      throw Error('Return to the exact embedded palette and resolve the current palette draft or comparison first.');
    }
    const archiveStamp=fileStamp(filename),archive=readSff(filename),archiveHash=hash(archive.buffer);
    if(!archiveStamp||fileStamp(filename)!==archiveStamp||archiveHash!==session.target.byteHash)throw Error('The SFF changed after the sprite preview opened. Reopen the exact Workshop.');
    if(require('./sff_reader').friendlyVersion(archive.header.version)!=='2.1')throw Error('Save visible as sprites requires an existing SFF 2.1 archive.');
    const sprite=paletteSpriteAssociations.exactSprite(archive,session.selection.sprite);
    if(!sprite||![5,8].includes(sprite.colorDepth))throw Error('Choose the exact indexed sprite to save paint layers.');
    const palette=exactPalette(archive,session.selection.palette);
    const scope=item=>({physicalIndex:item.index,group:item.group,number:item.number});
    return {filename,ownerToken,archiveHash,archiveStamp,sessionRevision:session.revision,width:sprite.width,height:sprite.height,
      sprite:scope(sprite),source:{group:sprite.group,axisX:sprite.axisX,axisY:sprite.axisY},
      pixelToken:pixelPickToken(archive,sprite),sourcePalette:scope(palette),colors:paletteRgba(archive,palette.index),
      palettes:archive.palettes.map(item=>({...scope(item),linked:item.dataSize===0}))};
  }
  async completePaintLayerAppend(state,receipt,previous,request) {
    const service=paletteWorkspaceService(),session=service.snapshot(state.filename);
    const result={type:'paintLayerExport',phase:'written',request,message:receipt.message,warning:receipt.warning||''};
    try {
      const archive=readSff(state.filename),sprite=paletteSpriteAssociations.exactSprite(archive,previous.sprite);
      if(!receipt.verified||hash(archive.buffer)!==receipt.byteHash||!sprite||session.revision!==previous.sessionRevision){
        result.warning=[result.warning,'The SFF was written. Reload the exact archive to verify the current Workshop selection.'].filter(Boolean).join(' ');
        await state.post(result);return;
      }
      await state.post({...result,previousPixelToken:previous.pixelToken,nextPixelToken:pixelPickToken(archive,sprite),
        nextSessionRevision:session.revision+1});
      service.refresh(state.filename,{acceptTarget:true});
    } catch(error) {
      await state.post({...result,warning:[result.warning,'The SFF was written. Workshop refresh requires reopening the exact archive.',error.message].filter(Boolean).join(' ')});
    }
  }
  syncSffDomains(target, registry) {
    const service = paletteWorkspaceService();
    const session = service.snapshot(target);
    if (registry.readOnly || (session.domains.registryByteHash === registry.byteHash &&
        session.domains.registryRevision === registry.document.revision)) return session;
    return service.mutate(target, { domains: { registryByteHash: registry.byteHash,
      registryRevision: registry.document.revision, readOnly: false, error: '' } });
  }

  attachSff(filename, post, ownerPanel, options = {}, initialRegistry) {
    const target = path.resolve(filename), key = target.toLowerCase(), state = { filename: target, sent: {}, post: message => { if (RESENT_STATES.has(message?.type)) state.sent[message.type] = message; return post(message); }, ownerPanel, busy: false, inlineSource: null, selectedSourceIds: new Set(), paletteImages: { templateRecordId:'', intakeToken:'', rows:[], canReview:false, review:null, status:'', error:'' } }; this.targets.set(key, state);
    state.imageLink = createImageLinkHost({ vscode, filename: target, post,
      isCurrent: () => Boolean(ownerPanel?.active && ownerPanel.visible !== false && !state.inlineSource &&
        this.targets.get(key) === state && this.targetPanels.get(key) === ownerPanel),
      ownerPaths: () => require('./character_view_policy').characterPanelOwners(ownerPanel),
      lockedIndexes: () => paletteWorkspaceService().snapshot(target).interaction?.lockedIndexes || [] });
    state.sffPaintOwner=Boolean(options[SFF_PAINT_TOOL]);
    state.fixedWorkshopOwner = Boolean(options[WORKSHOP_ENTITY] || options[SFF_PAINT_TOOL] ||
      (options.airDestination && !options.airDestination.fromSffViewer));
    const paintLayerAction=require('./palette_paint_layer_export_host');
    state.layerExportOwnerRequired=Boolean(options.ownerDef||options.ownerDefs?.length||options.airDestination||options[WORKSHOP_ENTITY]);
    state.paintLayerExport=paintLayerAction.createPaintLayerExportHost({api:vscode,post,context:()=>this.paintLayerExportContext(state),
      locked:work=>this.locked(state,work),afterWrite:(receipt,previous,request)=>this.completePaintLayerAppend(state,receipt,previous,request)});
    const invalidateLayers=()=>state.paintLayerExport.invalidate('The Workshop owner, active panel or palette changed. Open a fresh layer review.');
    // Only ever counts up, so choosing DEF A, then B, then A again cannot revive a review opened for the first A.
    state.paletteOwnerEpoch=0;
    state.paletteAssignment=paletteControls.createPaletteAssignmentHost({vscode,post,getBinding:()=>state.paletteOwnerEpoch,getContext:()=>this.paletteAssignmentContext(state)});
    paintLayerOwnerChanged.set(ownerPanel,()=>{
      invalidateLayers();
      post({type:paletteControls.REBIND,binding:++state.paletteOwnerEpoch});
      post({type:'selectablePaletteOwnerChanged'});
    });
    const detachLayerVisibility=ownerPanel.onDidChangeViewState?.(event=>{if(!event.webviewPanel?.active||event.webviewPanel?.visible===false)invalidateLayers()});
    const detachLayerDefEdit=vscode.workspace.onDidChangeTextDocument?.(event=>{
      const identity=require('./viewer_character_owner_choice').identity;
      const def=identity(event.document?.fileName);
      if(def&&require('./character_view_policy').characterPanelOwners(ownerPanel).some(filename=>identity(filename)===def))invalidateLayers();
    });
    this.sendLibrary(state); this.postCertification(state);
    const service = paletteWorkspaceService();
    this.syncSffDomains(target, initialRegistry ?? this.domainSnapshot(target)); this.postTemporary(state); this.postSyncedImages(state); const detach = service.attach(target, `palette-domains:${key}`, next => { invalidateLayers(); const send = () => { this.postDomainMatrix(state, next); this.postMigration(state, next); this.postFamily(state,next); this.postSyncedImages(state); this.postBulk(state,next); this.postLive(state,next); }, selectionOnly = state.layoutSelectionOnly, step = colorSteps.get(colorStepKey(target)); state.layoutSelectionOnly = false; if (step) step.after.set('states', () => postChangedStates(state, send, step)); else if (selectionOnly) postChangedStates(state, send); else send(); });
    return { handle: message => this.handleAttachedWorkspace(state, message), replay: () => state.inlineSource ? this.replayInlineSource(state) : this.replaySff(state), inlineActive: () => Boolean(state.inlineSource), dispose: () => { sourceBridge.cancel(state.inlinePanelBridge);state.paintLayerExport.dispose();paintLayerOwnerChanged.delete(ownerPanel);detachLayerVisibility?.dispose();detachLayerDefEdit?.dispose();state.imageLink.dispose(); this.closeInlineTemplateCompanion(state);state.inlineSource?.detach?.();state.inlineSource=null;this.domainTopologyAuthoring.revoke(target); this.syncedImageAuthoring.dispose(target); this.revokeSlotCompaction(target); detach(); if (this.targets.get(key) === state) this.targets.delete(key); } };
  }
  inlinePanel(state){if(!state.inlinePanelBridge)state.inlinePanelBridge={webview:{postMessage:message=>state.post(message)},reveal:()=>state.ownerPanel?.reveal(state.ownerPanel.viewColumn,false)};return state.inlinePanelBridge}
  closeInlineTemplateCompanion(state){const bridge=state.inlinePanelBridge;if(bridge)this.templateCompanions.get(bridge)?.panel.dispose();}
  // Unsaved images are stored by their first image, one set each. An import for another SFF, character or standalone window
  // that starts with the same image would take that set over, choices included. Such an import asks first: declining changes
  // nothing, and replacing starts empty. Returns false when declined. Imports by the same owner go straight on, as before.
  async claimImageSeed(seed,evidence,targetSff='',state=null){
    const service=paletteWorkspaceService(),seedKey=path.resolve(seed).toLowerCase(),sff=value=>/\.sff$/i.test(String(value||''))?path.resolve(value):'',target=sff(targetSff).toLowerCase(),first=path.basename(seed);
    const read=()=>{
      const session=service.sourceSnapshot(seed);if(session.context.kind!=='collective-source')return null;
      const origin=sff(session.context.origin?.targetSff),listed=origin?this.inlineDraftList(origin).get(seedKey):null;
      const kept=listed&&this.inlineDraftSession({filename:origin},listed)?listed:null,otherCharacter=Boolean(kept&&state&&origin.toLowerCase()===target&&kept.characters!==this.inlineDraftCharacters(state));
      if(origin.toLowerCase()===target&&!otherCharacter)return null;
      const names=kept?JSON.parse(kept.characters).map(item=>path.basename(item)).join(', '):'';
      return{session,kept,owner:(origin?path.basename(origin):'a standalone image window')+(names?' ('+names+')':''),seal:JSON.stringify([this.imageOwner(session),session.revision,session.context.origin])};
    };
    const held=read();if(!held)return true;
    const stop=reason=>{throw new Error(reason+' Nothing was replaced.')};
    const guard=()=>{
      const open=this.sourcePanels.has(seedKey)||[...this.targets.values()].some(item=>item.inlineSource&&path.resolve(item.inlineSource.filename).toLowerCase()===seedKey);
      if(open||this.sourceBusy.has(seedKey))stop('The unsaved images that start with '+first+' are still open or in use for '+held.owner+'. Go to that window and choose Save image session JSON… or Return there first.');
      if(held.session.stale||held.session.sources.some(item=>{const now=fileEvidence(item.filename,false);return!now.exists||now.byteHash!==item.byteHash||now.byteLength!==item.byteLength}))
        stop('The unsaved images kept for '+held.owner+' also start with '+first+', and one of their files changed or is missing on disk. Put the original file back and import again, or begin this import with a different first image.');
    };
    guard();
    const place=()=>state?JSON.stringify([this.targets.get(target)===state,this.targetPanels.get(target)===state.ownerPanel,service.snapshot(state.filename).sessionId,service.snapshot(state.filename).revision,this.inlineDraftCharacters(state),state.inlineSource?.filename||'']):'';
    const before=place(),count=(number,one,many)=>number+' '+(number===1?one:many),choices=held.session.collective,kept=held.kept;
    const detail='Both sets start with '+first+', and only one unsaved set can be kept for that image.\n\nKept for '+held.owner+': '+count(held.session.sources.length,'image','images')+', '+(choices.selectedImageIds||[]).length+' included, '+
      count(Object.values(choices.dispositions||{}).filter(value=>value==='ignore').length,'color','colors')+' ignored.\n\nReplace deletes that unsaved set. Your new images start fresh; none of its choices are carried over.\n\nCancel keeps it and opens nothing. To keep both, cancel, '+
      (kept?'open the Workshop for '+held.owner+' and choose Resume under Images & Templates > '+(kept.surface==='palette-image-clean-inline'?'Image cleanup':'Make / edit template'):'run IKEMaker: Open Palette Workspace with no character file active, choose Standalone ACT / indexed PNG… and open '+first)+
      ', then use Save image session JSON….\n\nNo SFF or image file is changed.';
    if(await vscode.window.showWarningMessage('Replace the unsaved images kept for '+held.owner+'?',{modal:true,detail},'Replace unsaved images')!=='Replace unsaved images')return false;
    const now=read();
    if(!now||now.seal!==held.seal)stop('The unsaved images for '+held.owner+' changed while you were asked. Import again to see their current state.');
    if(place()!==before)stop('This Workshop changed while you were asked. Import again.');
    guard();
    for(const item of evidence){const file=fileEvidence(item.filename,false);if(!file.exists||file.byteHash!==item.byteHash)stop(path.basename(item.filename)+' changed while you were asked. Import again.')}
    const reset=service.resetSource(seed,{origin:{surface:'palette-image-import',targetSff:targetSff||''},returnContext:{surface:'palette-workshop',targetSff:targetSff||''},section:'sources-preflight'});
    this.imageSessionTokens.delete(String(reset.sessionId));
    return true;
  }
  async activateInlineTemplate(state,chosen){
    const seed=chosen.collective.evidence[0]?.filename;if(!seed)throw new Error('No PNG artwork was selected.');
    if(!await this.claimImageSeed(seed,chosen.collective.evidence,state.filename,state))return true;
    const service=paletteWorkspaceService(),sourceKind=String(chosen.sourceKind||'image-files'),context={section:'template',origin:{surface:'palette-template-inline',targetSff:state.filename,sourceKind},returnContext:{surface:'palette-workshop',targetSff:state.filename}};this.closeInlineTemplateCompanion(state);state.inlineSource?.detach?.();service.openSource(seed,context);service.rebindSourceContext(seed,context);const sourceSession=service.sourceSnapshot(seed),patch={...this.collectivePatch(sourceSession,chosen.collective,false,chosen.receipts),sourceReceipts:chosen.receipts||[]},promoted=service.promoteCollective(seed,chosen.collective.evidence,patch),next=service.mutateSource(seed,{organizer:{...promoted.organizer,templateSource:{kind:sourceKind,indexed:chosen.indexed===true,root:String(chosen.root||''),sff:chosen.sffSource||null,csBuild:chosen.csBuild||null}}}),surfaceId=`palette-inline:${state.filename.toLowerCase()}`;state.inlineSource={filename:seed,detach:service.attachSource(seed,surfaceId,session=>state.post({type:'paletteWorkspaceSession',session}))};this.postCollective(this.inlinePanel(state),next);return true;
  }
  async activateInlineImageClean(state,chosen){
    const seed=chosen.collective.evidence[0]?.filename;if(!seed)throw new Error('No indexed artwork was selected for Image Clean.');
    if(!await this.claimImageSeed(seed,chosen.collective.evidence,state.filename,state))return true;
    const service=paletteWorkspaceService(),context={section:'manual-reduction',origin:{surface:'palette-image-clean-inline',targetSff:state.filename},returnContext:{surface:'palette-workshop',targetSff:state.filename}};this.closeInlineTemplateCompanion(state);state.inlineSource?.detach?.();service.openSource(seed,context);service.rebindSourceContext(seed,context);const sourceSession=service.sourceSnapshot(seed),patch=this.collectivePatch(sourceSession,chosen.collective,false),next=service.promoteCollective(seed,chosen.collective.evidence,patch),surfaceId=`palette-inline:${state.filename.toLowerCase()}`;state.inlineSource={filename:seed,detach:service.attachSource(seed,surfaceId,session=>state.post({type:'paletteWorkspaceSession',session}))};this.postCollective(this.inlinePanel(state),next);return true;
  }
  // A change of Workshop mode waits for a running image read or save, then goes or says why not. Nothing is closed on a refusal.
  async visitMode(state,run){
    try{
      const busy=()=>state.inlineSource&&this.sourceBusy.has(path.resolve(state.inlineSource.filename).toLowerCase());
      for(let wait=0;wait<100&&busy();wait++)await new Promise(resolve=>setTimeout(resolve,50));
      return await run();
    }catch(error){state.post({type:'paletteModeVisitFailed',reason:error.message});return true}
  }
  // Return leaves the image draft in the workspace service. This keeps only a pointer to it, listed under its own SFF, so the
  // same draft can be opened again. A sprite bank has its own checked way back (palette_cs_bank_resume.js) and is not listed.
  returnFromInlineTemplate(state,message={}){
    const service=paletteWorkspaceService(),filename=state.inlineSource.filename,session=service.sourceSnapshot(filename);
    if(message.sessionId!==undefined&&message.sessionId!==session.sessionId)throw new Error('Those images are no longer the ones open here. Nothing was closed.');
    if(this.sourceBusy.has(path.resolve(filename).toLowerCase()))throw new Error('Wait for the current image operation to finish, then return. The images are still open.');
    const list=this.inlineDraftList(state.filename),seed=path.resolve(filename).toLowerCase();list.delete(seed);
    if(session.context.kind==='collective-source'&&session.organizer?.templateSource?.exactBankOnly!==true)
      list.set(seed,{token:crypto.randomUUID(),filename,surface:String(session.context.origin?.surface||''),owner:JSON.stringify(this.imageOwner(session)),revision:session.revision,characters:this.inlineDraftCharacters(state)});
    return this.leaveInlineTemplate(state);
  }
  inlineDraftList(filename){const key=path.resolve(filename).toLowerCase();if(!this.inlineDrafts.has(key))this.inlineDrafts.set(key,new Map());return this.inlineDrafts.get(key)}
  inlineDraftCharacters(state){return JSON.stringify(require('./character_view_policy').characterPanelOwners(state.ownerPanel).map(item=>path.resolve(item).toLowerCase()).sort())}
  // The session is stored by its first image, so another import that starts with the same image takes it over.
  // The image owner, the SFF it was opened for and the revision together show whether it is still the draft that was left.
  inlineDraftSession(state,draft){
    let session;try{session=paletteWorkspaceService().sourceSnapshot(draft.filename)}catch(_){return null}
    const origin=session.context.origin||{};
    return session.context.kind==='collective-source'&&origin.surface===draft.surface&&path.resolve(String(origin.targetSff||'')).toLowerCase()===path.resolve(state.filename).toLowerCase()&&
      JSON.stringify(this.imageOwner(session))===draft.owner&&session.revision>=draft.revision?session:null;
  }
  postInlineDrafts(state){
    state.post({type:'paletteInlineDrafts',drafts:[...this.inlineDraftList(state.filename).values()].reverse().map(draft=>{
      const session=this.inlineDraftSession(state,draft),name=path.basename(draft.filename),base={token:draft.token,surface:draft.surface,name};
      return session?{...base,available:true,sessionId:session.sessionId,revision:session.revision,count:session.sources.length,included:(session.collective.selectedImageIds||[]).length,ignored:Object.values(session.collective.dispositions||{}).filter(value=>value==='ignore').length}:{...base,available:false};
    })});
  }
  resumeInlineDraft(state,message){
    const service=paletteWorkspaceService(),key=state.filename.toLowerCase(),name=path.basename(state.filename);
    const refuse=reason=>{if(!state.inlineSource)this.postInlineDrafts(state);throw new Error(reason)};
    if(this.targets.get(key)!==state||this.targetPanels.get(key)!==state.ownerPanel)throw new Error('Return to the original Palette Workshop window before resuming these images.');
    if(state.inlineSource)refuse('Return to '+name+' before resuming another image draft.');
    if(state.bankTicket)refuse('Finish the open sprite bank before resuming these images.');
    if(message.targetSessionId!==service.snapshot(state.filename).sessionId)refuse('That button belonged to another SFF. Nothing was opened.');
    const draft=[...this.inlineDraftList(state.filename).values()].find(item=>item.token===message.token);
    if(!draft)refuse('That image draft is no longer listed for '+name+'. Nothing was opened.');
    let session=this.inlineDraftSession(state,draft);
    if(!session)refuse('This image draft was replaced when its first image, '+path.basename(draft.filename)+', was opened again elsewhere. Nothing was opened.');
    if(draft.characters!==this.inlineDraftCharacters(state)){const names=JSON.parse(draft.characters).map(item=>path.basename(item)).join(', ');refuse('These images were opened '+(names?'for '+names+'. Open the Workshop for '+names+' again':'with no character DEF chosen. Open the Workshop that way again')+' to resume them. The draft is kept.')}
    if(message.sessionId!==session.sessionId||message.revision!==session.revision)refuse('This image draft changed after it was listed. The list is now current; choose Resume again.');
    if(this.sourceBusy.has(path.resolve(draft.filename).toLowerCase()))refuse('Another operation is still using these images. Try again when it finishes. The draft is kept.');
    try{session=service.assertSourceApplicable(draft.filename)}catch(_){refuse('An image in this draft changed or is missing on disk, so it was not opened. The draft is kept: put the original file back to resume it.')}
    state.inlineSource={filename:draft.filename,detach:service.attachSource(draft.filename,`palette-inline:${key}`,next=>state.post({type:'paletteWorkspaceSession',session:next}))};
    const panel=this.inlinePanel(state);this.postCollective(panel,session,Math.max(0,Math.trunc(Number(message.page))||0));
    if(session.reduction?.operationId)this.postReduction(draft.filename,panel,session);
    return true;
  }
  leaveInlineTemplate(state){if(!state.inlineSource)return false;this.closeInlineTemplateCompanion(state);state.inlineSource.detach?.();state.inlineSource=null;state.post({type:'paletteWorkspaceSession',session:presentationSession(paletteWorkspaceService().snapshot(state.filename))});this.replaySff(state);return true}
  replayInlineSource(state){if(!state.inlineSource)return false;const session=paletteWorkspaceService().sourceSnapshot(state.inlineSource.filename);state.post({type:'paletteWorkspaceSession',session});if(session.context.kind==='collective-source')this.postCollective(this.inlinePanel(state),session,0);if(session.reduction?.operationId)this.postReduction(state.inlineSource.filename,this.inlinePanel(state),session);return true}
  inspectSelectablePalette(state, message) {
    const {filename, ownerPanel} = state, key = filename.toLowerCase();
    if (state.inlineSource || this.targets.get(key) !== state || this.targetPanels.get(key) !== ownerPanel) return;
    const defs = require('./character_view_policy').characterPanelOwners(ownerPanel);
    const def = defs.length === 1 ? defs[0] : '';
    const documents = vscode.workspace.textDocuments;
    const owner = def && !require('./authoring_context_registry').isClosingOwner(def) ?
      require('./viewer_character_owner_choice').readOwner(filename, 'sff', def, {openDocuments: documents}) : null;
    const result = selectablePalette.inspect(message, {filename, owner, documents,
      expectedArchiveHash: paletteWorkspaceService().snapshot(filename).target?.byteHash});
    if (result) return state.post(result);
  }
  // Assignment edits the one exact Character DEF, never the archive, and only while nothing is pending on it.
  paletteAssignmentContext(state) {
    const {filename, ownerPanel} = state, key = filename.toLowerCase();
    if (state.inlineSource) return {unavailable: 'Return to the SFF Workshop to assign palettes.'};
    if (this.targets.get(key) !== state || this.targetPanels.get(key) !== ownerPanel) return {unavailable: 'This Palette Workshop changed. Reopen it.'};
    const defs = require('./character_view_policy').characterPanelOwners(ownerPanel);
    if (defs.length !== 1) return {unavailable: 'Choose the exact Character DEF to assign palettes.'};
    if (require('./authoring_context_registry').isClosingOwner(defs[0])) return {unavailable: 'The Character DEF is closing.'};
    const owner = require('./viewer_character_owner_choice').readOwner(filename, 'sff', defs[0], {openDocuments: vscode.workspace.textDocuments});
    if (!owner) return {unavailable: 'The Character DEF no longer resolves this SFF. Choose it again.'};
    const session = paletteWorkspaceService().snapshot(filename);
    return {filename, owner, expectedArchiveHash: session.target?.byteHash,
      archiveDirty: hasPaletteTaskDraft(filename, session, state) || require('./sff_viewer').sffArchivePendingEdits(filename)};
  }
  async handleCatalog(state,message){
    return require('./palette_catalog_workshop_host').dispatchWorkshop(this,state,message,{vscode,hasPaletteTaskDraft});
  }
  async handleBankRoute(state,message) {
    const service = paletteWorkspaceService(), bridge = require('./palette_cs_handoff');
    const key = state.filename.toLowerCase(), panel = state.ownerPanel;
    const ownerKey = () => {
      if (!panel?.active || panel.visible === false || this.targets.get(key)!==state || this.targetPanels.get(key)!==panel)
        throw Error('Return to the original Palette Workshop panel before using this sprite bank.');
      const defs = require('./character_view_policy').characterPanelOwners(panel);
      if (defs.length > 1) throw Error('Choose a single character DEF for this bank.');
      if (defs.length === 1) {
        const assigned = require('./related_work').resolveAssigned(defs[0],fs.readFileSync(defs[0],'utf8')).sff;
        if (!assigned || path.resolve(assigned).toLowerCase() !== key)
          throw Error('The active character DEF no longer references this sprite archive.');
      }
      return JSON.stringify([state.filename,...defs.map(file => [file, hash(fs.readFileSync(file))])]);
    };
    const {action,revision} = message;
    if(action==='csBankStart'||action==='csBankResume'){
      if(state.inlineSource||state.bankTicket)
        throw Error('Finish the current template draft before starting a sprite bank from this SFF.');
      const capturedOwner=ownerKey(),initial=service.snapshot(state.filename),expectedHash=initial.target?.byteHash;
      if(message.sessionId!==initial.sessionId||revision!==initial.revision)
        throw Error('The Workshop session changed. Refresh the SFF before starting this bank.');
      const assertCurrent=expectedHash=>{
        if(ownerKey()!==capturedOwner)
          throw Error('Return to the original Palette Workshop panel before using this sprite bank.');
        const current=service.snapshot(state.filename);
        if(current!==initial||current.stale)
          throw Error('The SFF session changed while choosing the bank. Start the bank again.');
        if(state.inlineSource||state.bankTicket||(state.inlinePanelBridge&&this.templateCompanions.has(state.inlinePanelBridge)))
          throw Error('Another template draft is still attached. Close it before starting this bank.');
        if(hash(fs.readFileSync(state.filename))!==expectedHash||expectedHash!==initial.target?.byteHash)
          throw Error('The sprite archive changed on disk. Refresh before starting this bank.');
      };
      assertCurrent(expectedHash);
      const cacheRoot=path.join(this.context?.globalStorageUri?.fsPath||path.join(path.dirname(state.filename),'.ikemaker-cache'),'palette-template-sff');
      if(action==='csBankResume'){
        const ticket=await require('./palette_cs_bank_resume').resumeBank({
          service,state,ownerKey,expectedHash,cacheRoot,assertCurrent,window:vscode.window,bridge
        });
        if(!ticket)return true;
        assertCurrent(expectedHash);
        const view=bridge.currentView(ticket,state,service,ownerKey);
        state.bankTicket=ticket;
        state.post(view);
        return true;
      }
      const root=path.join(cacheRoot,crypto.randomUUID());
      const reviewed=await require('./palette_cs_bank_intake').chooseBankIntake({filename:state.filename,window:vscode.window,root,assertCurrent});
      if(!reviewed)return true;
      const {chosen,draft,selectedImageIds,writes}=reviewed,seed=chosen.collective.evidence[0]?.filename;
      if(!seed)throw new Error('No PNG artwork was selected.');
      assertCurrent(expectedHash);
      if(fs.existsSync(root))throw Error('The private bank cache folder already exists. Start the bank again.');
      fs.mkdirSync(path.dirname(root),{recursive:true});
      fs.mkdirSync(root);
      transactionalWriteSet(fs,writes,mutationOptions(state.filename,'palette-template-sff-source-cache',{allowExisting:false,journal:false,backup:false}));
      const collective=collectiveIntake.readCollectivePaths(chosen.sffSource.records.map(r=>r.filename));
      if(collective.inventoryHash!==chosen.collective.inventoryHash)
        throw Error('The cached bank artwork no longer matches the reviewed selection. Start the bank again.');
      assertCurrent(expectedHash);
      const sourceKind=String(chosen.sourceKind||'image-files'),context={section:'template',origin:{surface:'palette-template-inline',targetSff:state.filename,sourceKind},returnContext:{surface:'palette-workshop',targetSff:state.filename}};
      service.openSource(seed,context);service.rebindSourceContext(seed,context);
      const sourceSession=service.sourceSnapshot(seed),patch=this.collectivePatch(sourceSession,collective,false);
      patch.selectedImageIds=selectedImageIds;
      const promoted=service.promoteCollective(seed,collective.evidence,patch),next=service.mutateSource(seed,{organizer:{...promoted.organizer,templateSource:{kind:sourceKind,indexed:chosen.indexed===true,root:String(chosen.root||''),exactBankOnly:true,ownerEvidence:capturedOwner,sff:chosen.sffSource,csBuild:chosen.csBuild||null},templateBankDraft:{...draft,revision:promoted.revision+1},templateImageLayout:imageTemplateLayout.normalize({},collective.images),templateDisplay:{backgroundMode:'index',backgroundIndex:0,canvasBackground:'#222222',linkCanvasToTransparent:false},templateSwatches:{enabled:false}}});
      state.bankTicket=bridge.capture({state,service,ownerKey,revision:next.revision,seed});
      state.post(bridge.currentView(state.bankTicket,state,service,ownerKey));
      return true;
    }
    if (action === 'templateBankToCs') {
      if (!state.inlineSource || this.sourceBusy.has(state.inlineSource.filename.toLowerCase()))
        throw Error('Finish the current template operation before switching to Color Separation.');
      if (state.inlinePanelBridge && this.templateCompanions.has(state.inlinePanelBridge))
        throw Error('Return the floating template to Workshop before opening this bank in Color Separation. Your draft is still open.');
      const ticket = bridge.capture({state,service,ownerKey,revision});
      const target = service.snapshot(state.filename);
      if (target.target?.byteHash !== ticket.cell.session.organizer.templateSource.sff.byteHash)
        throw Error('Refresh the SFF before switching to Color Separation.');
      this.leaveInlineTemplate(state);
      state.bankTicket = ticket;
      state.post({type:'paletteWorkshopTask',task:'cs',sessionId:target.sessionId,revision:target.revision});
    } else {
      const ticket = state.bankTicket;
      if (!ticket || state.inlineSource || message.token !== ticket.token || revision !== ticket.cell.session.revision)
        throw Error('Sprite bank handoff changed. Reopen the template.');
      if (action === 'csBankReturn') {
        const session = bridge.check(ticket,state,service,ownerKey);
        const layoutPanel = this.inlinePanel(state);
        state.inlineSource = {filename:ticket.seed};
        state.inlineSource.detach = service.attachSource(ticket.seed, 'palette-inline:'+key,
          next => state.post({type:'paletteWorkspaceSession',session:next}));
        state.bankTicket = null;
        state.post({type:'paletteBankParked',token:null});
        this.postCollective(layoutPanel,session,0,{navigationRequestId:'bank-return'});
        this.postTemplateLayout(layoutPanel,session,{force:true});
        return true;
      }
      await require('./palette_cs_bank_actions').bankAction({
        service:bridge.guardedService(ticket,state,service,ownerKey),filename:ticket.seed,
        window:vscode.window,getCollective:session=>this.collectiveFromSession(session),
        action:action==='csBankRecolor'?'templateBankRecolor':'templateBankUndoColor',slot:message.slot,revision
      });
    }
    state.post(bridge.currentView(state.bankTicket,state,service,ownerKey));
    return true;
  }
  async handleAttachedWorkspace(state,message={}){
    if(message.type==='paletteSourceReply'){sourceBridge.receive(this.inlinePanel(state),message);return true;}
    if (message.type==='workspaceAction' && ['csBankStart','csBankResume','templateBankToCs','csBankReturn','csBankRecolor','csBankUndoColor'].includes(message.action))
      return this.locked(state,()=>this.handleBankRoute(state,message));
    if(message.type==='workspaceAction'&&message.action==='templateResumeDraft')return message.visit?this.visitMode(state,()=>this.locked(state,()=>this.resumeInlineDraft(state,message))):this.locked(state,()=>this.resumeInlineDraft(state,message));
    if(message.type==='sffCatalogRequest')return this.handleCatalog(state,message);if(message.type===paletteControls.MESSAGE){if(message.binding!==state.paletteOwnerEpoch)return state.post({type:paletteControls.REBIND,binding:state.paletteOwnerEpoch});return state.paletteAssignment.handle(message);}if(message.type===selectablePalette.MESSAGE)return this.inspectSelectablePalette(state,message);if(message.type==='workspaceAction'&&message.action==='paintLayerExport')return state.paintLayerExport.handle(message);if(message.type==='workspaceAction'&&message.action===LINK_IMAGE)return state.imageLink.handle(message);if(!state.inlineSource)return this.handleSff(state,message);const action=message.action||message.type;if(action==='templateReturnToTarget')return message.visit?this.visitMode(state,()=>this.returnFromInlineTemplate(state,message)):this.returnFromInlineTemplate(state,message);if(action==='add')return this.add(state);if(action==='library'){this.sendLibrary(state);state.post({type:'paletteWorkspaceOpenLibrary'});return true}const panel=this.inlinePanel(state);if(this.queueCollectivePreview(state.inlineSource.filename,panel,message)||this.queueCollectiveFilter(state.inlineSource.filename,panel,message))return true;const result=await this.handleSource(state.inlineSource.filename,panel,message);if(action==='templateReturnToOwner')this.leaveInlineTemplate(state);return result}
  replaySff(state) {
    const session=paletteWorkspaceService().snapshot(state.filename);
    this.sendLibrary(state);this.postCertification(state);this.postTemporary(state);this.postSyncedImages(state);this.postDomainMatrix(state,session);this.postMigration(state,session);this.postFamily(state,session);this.postBulk(state,session);this.postLive(state,session);this.publish(state);this.postInlineDrafts(state);
    return true;
  }
  libraryItems(state) {
    const session=paletteWorkspaceService().snapshot(state.filename),root=vscode.workspace.getConfiguration('ikemenZss',vscode.Uri.file(state.filename)).get('paletteLibraryPath',''),folderFiles=paletteLibraryFiles(root,candidateModel.MAX_CANDIDATES),tray=session.libraryTray||[],trayPaths=tray.map(item=>item.filename),retainedPath=session.candidate?.active?session.candidate.candidate?.filename:'',pinnedPath=(()=>{if(!retainedPath)return'';try{return safePaletteSource(root,retainedPath,trayPaths)}catch(_){return''}})(),projection=boundedPaletteSourceRows(tray,folderFiles,candidateModel.MAX_CANDIDATES,pinnedPath),{rows,addedPaths}=projection;
    const stagedSources=new Set((readPalettePlan(state.filename).palettes||[]).filter(item=>item.source).map(item=>paletteSourceKey(item.source))),files=rows.map(item=>item.filename),items=rows.map((item,index)=>{let missing=true;try{const stat=fs.lstatSync(item.filename);missing=!stat.isFile()||stat.isSymbolicLink()}catch(_){}return{index,id:item.id,label:paletteSourceLabel(root,item.filename,addedPaths),format:/\.png$/i.test(item.filename)?'png':'act',origin:item.origin,removable:item.removable,missing,staged:stagedSources.has(paletteSourceKey(item.filename))}});
    return{root,files,items,folderPaths:projection.folderPaths,addedPaths,addedCount:tray.length,trayCount:tray.length,omittedAddedCount:projection.omittedAddedCount,omittedFolderCount:projection.omittedFolderCount};
  }
  candidateFile(state,index){const library=this.libraryItems(state),offset=Math.max(0,Math.min(library.files.length-1,Math.trunc(Number(index)||0))),filename=library.files[offset];if(!filename)throw new Error('The Palette Workshop library contains no ACT or indexed-PNG candidates.');return{...library,index:offset,filename:safePaletteSource(library.root,filename,library.addedPaths)};}
  authorizeCandidate(state,filename){let library,authorized;try{library=this.libraryItems(state);authorized=safePaletteSource(library.root,filename,library.addedPaths)}catch(_){throw new Error('The retained candidate is no longer authorized by the current palette folder or Added tray.');}const key=paletteSourceKey(authorized),exact=library.files.find(item=>paletteSourceKey(item)===key);if(!exact)throw new Error('The exact retained candidate could not be pinned into the bounded Palette Workshop source list.');return{...library,index:library.files.indexOf(exact),filename:authorized};}
  candidateBytes(filename){const stat=fs.lstatSync(filename),limit=/\.act$/i.test(filename)?4096:64*1024*1024;if(!stat.isFile()||stat.isSymbolicLink())throw new Error('Palette candidate must be a regular ACT or indexed-PNG file.');if(stat.size>limit)throw new Error(`Palette candidate exceeds the bounded ${/\.act$/i.test(filename)?'ACT':'indexed-PNG'} preview size.`);const before=fileEvidence(filename,true),bytes=fs.readFileSync(filename),bufferEvidence={filename:path.resolve(filename),byteHash:hash(bytes),byteLength:bytes.length},after=fileEvidence(filename,true);if(before.byteHash!==bufferEvidence.byteHash||before.byteLength!==bufferEvidence.byteLength||after.byteHash!==bufferEvidence.byteHash||after.byteLength!==bufferEvidence.byteLength)throw new Error('Palette candidate changed while it was being read. Preview was not updated.');return{evidence:bufferEvidence,bytes};}
  candidateColors(filename,bytes,actOrder){return/\.png$/i.test(filename)?readIndexedPng(bytes).colors:readAct(bytes,actOrder);}
  candidateStale(state,session){if(!session.candidate?.baseline)return false;if(!session.candidate.candidate)return true;try{candidateModel.assertBaseline(session.candidate.baseline,fileEvidence(session.target.filename,true),session.selection.palette);const authorized=this.authorizeCandidate(state,session.candidate.candidate.filename),observed=this.candidateBytes(authorized.filename).evidence,expected=session.candidate.candidate;return observed.byteHash!==expected.byteHash||observed.byteLength!==expected.byteLength;}catch(_){return true;}}
  candidateComparison(state,session){if(!session.candidate?.active||session.candidate.stale)return null;const archive=readSff(state.filename);if(!archiveMatchesCandidateBaseline(archive,state.filename,session.candidate.baseline))throw new Error('The exact SFF target changed before comparison publication.');const palette=exactPalette(archive,session.selection.palette),embedded=paletteRgba(archive,palette.index),retained=session.candidate.baseline.preview.dirty?session.candidate.baseline.preview.colors:embedded,candidate=session.preview?.colors;if(!candidate)return null;return candidateComparisonModel.buildCandidateComparison({candidateColors:candidate,retainedColors:retained,embeddedColors:embedded,metadata:session.candidate.displayMetadata});}
  previewSetRows(state,session=paletteWorkspaceService().snapshot(state.filename)){let archive=null,target=null;try{archive=readSff(state.filename);target=fileEvidence(state.filename,true);}catch(_){archive={sprites:[],palettes:[]};target=fileEvidence(state.filename,false);}return(session.previewSets?.items||[]).map(item=>previewSets.reconcile(item,{target,archive,domains:session.domains,fileEvidence}));}
  transferOptions(state,session){try{const archive=readSff(state.filename),registry=this.domainSnapshot(state.filename),filters=filterCoordinates(registry.archive,session.domains.selectedDomainIds,session.domains.selectedRemapPalGroupIds),source=Number(session.selection.palette.physicalIndex),groups=namedRevertGroups(session,paletteRgba(archive,source)).map(group=>({id:group.id,name:group.name,indexes:group.indexes,authorityHash:group.authorityHash}));return{active:session.selectiveTransfer||null,groups,targets:archive.palettes.filter(palette=>palette.index!==source).map(palette=>({physicalIndex:palette.index,group:palette.group,number:palette.number,linked:palette.dataSize===0,writable:palette.dataSize!==0&&palette.colors===256&&palette.dataSize>=1024,domainCompatible:filters.accepts(`${palette.group},${palette.number}`)}))};}catch(error){return{active:session.selectiveTransfer||null,groups:[],targets:[],error:error.message};}}
  sendLibrary(state) {
    const library=this.libraryItems(state),plan=require('./palette_plan').readPalettePlan(state.filename),service=paletteWorkspaceService();
    let session=service.snapshot(state.filename),observedStale=this.candidateStale(state,session),stale=latchCandidateStale(session.candidate?.stale,observedStale),comparison=null;
    if(!stale){try{comparison=this.candidateComparison(state,session)}catch(_){stale=true}}
    if(!stale&&session.candidate?.active&&this.candidateStale(state,session))stale=true;
    if(session.candidate?.baseline&&!session.candidate.stale&&stale)session=service.mutate(state.filename,{candidate:{...session.candidate,stale:true,status:'Candidate or target authority changed; only exact reload or baseline restore is allowed.'}});
    const candidate=session.candidate||{},allowed=new Set(library.items.filter(item=>item.removable).map(item=>item.id));
    state.selectedSourceIds=new Set([...state.selectedSourceIds].filter(id=>allowed.has(id)));
    const retainedPath=candidate.candidate?.filename,selectedIndex=resolvedCandidateIndex(library.files,retainedPath,candidate.selectedIndex);
    state.post({type:'paletteLibraryList',root:library.root,addedCount:library.addedCount,trayCount:library.trayCount,omittedAddedCount:library.omittedAddedCount,omittedFolderCount:library.omittedFolderCount,selected:[...state.selectedSourceIds],items:library.items,staged:plan.palettes||[],candidate:{active:Boolean(candidate.active),recoverable:Boolean(candidate.baseline),stale,selectedIndex,status:candidate.status||'',displayMetadata:candidate.displayMetadata||{}},comparison:stale?null:comparison,previewSets:{selectedId:session.previewSets?.selectedId||'',items:this.previewSetRows(state,session)},transfer:this.transferOptions(state,session)});
  }
  libraryOwnedSelection(state,index){const library=this.libraryItems(state),selected=Math.max(0,Math.min(Math.max(0,library.items.length-1),Math.trunc(Number(index)||0))),item=library.items[selected],filename=library.files[selected];if(!item||!filename||item.origin!=='folder')throw new Error('Choose a palette owned by the configured Palette Library folder first.');return{library,item,index:selected,filename:safePaletteSource(library.root,filename,library.addedPaths)};}
  postLibraryLifecycle(state,result){state.libraryReceipt=result.receipt||'';this.sendLibrary(state);const items=this.libraryItems(state),focus=items.files.findIndex(filename=>result.filename&&paletteSourceKey(filename)===paletteSourceKey(result.filename)),focusId=focus>=0?items.items[focus]?.id||'':'';state.post({type:'paletteLibraryLifecycleResult',message:result.message,focusId,receipt:state.libraryReceipt});return result;}
  activeCandidateRestorePatch(state,filename){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),active=session.candidate?.active&&paletteSourceKey(session.candidate.candidate?.filename)===paletteSourceKey(filename);if(!active)return null;const baseline=candidateModel.assertBaseline(session.candidate.baseline,fileEvidence(state.filename,true),session.selection.palette);return candidateModel.restorePatch(baseline);}
  applyCandidateRestorePatch(state,patch){if(!patch)return;const service=paletteWorkspaceService();service.mutate(state.filename,patch);service.refresh(state.filename);}
  async saveToLibrary(state){const service=paletteWorkspaceService(),initial=service.assertApplicable(state.filename),library=this.libraryItems(state);if(!library.root)throw new Error('Choose a Palette Library folder before saving a reusable palette.');const coordinate=initial.selection.palette||{},name=await vscode.window.showInputBox({title:'Save Current Palette to Library',prompt:'Save the current reviewed 256-color draft as a reusable RGB ACT file. The SFF is unchanged.',value:`palette_${coordinate.group ?? 1}_${coordinate.number ?? 1}`,validateInput:value=>{try{paletteLibraryLifecycle.cleanName(value);return undefined}catch(error){return error.message}}});if(name===undefined)return null;const session=service.assertApplicable(state.filename),archive=readSff(state.filename),palette=exactPalette(archive,session.selection.palette),colors=this.currentColors(archive,session,palette),alphaReview=actAlphaLossEligibility(createScratchPaletteDocument({name:String(name),colors:colors.map((color,index)=>index===0?[0,0,0,0]:color.slice())}));if(alphaReview.requiresAlphaLoss){const indexes=alphaReview.lossyIndexes.join(', '),answer=await vscode.window.showWarningMessage(`ACT cannot preserve alpha at ${alphaReview.lossyIndexes.length} palette index${alphaReview.lossyIndexes.length===1?'':'es'}.`,{modal:true,detail:`Lossy indexes: ${indexes}\n\nSave an RGB ACT only if discarding alpha at exactly these indexes is intended. Cancel to retain the lossless draft and export an indexed PNG or IKEMaker palette document instead.`},'Save RGB ACT');if(answer!=='Save RGB ACT')return null;}const order=vscode.workspace.getConfiguration('ikemenZss',vscode.Uri.file(state.filename)).get('actPaletteOrder',INDEX_ORDER)===REVERSED_ORDER?REVERSED_ORDER:INDEX_ORDER,result=paletteLibraryLifecycle.save({root:library.root,name,bytes:writeAct(colors,order),metadata:{source:'palette-workshop',group:palette.group,number:palette.number,alphaLossIndexes:alphaReview.lossyIndexes}});return this.postLibraryLifecycle(state,result);}
  async renameLibraryItem(state,index){const selected=this.libraryOwnedSelection(state,index),expected=fileEvidence(selected.filename,true),name=await vscode.window.showInputBox({title:'Rename Palette Library File',prompt:'Rename this folder-owned palette. The operation is recoverable and will not change the active SFF.',value:path.basename(selected.filename,path.extname(selected.filename)),validateInput:value=>{try{paletteLibraryLifecycle.cleanName(value);return undefined}catch(error){return error.message}}});if(name===undefined)return null;const restorePatch=this.activeCandidateRestorePatch(state,selected.filename),result=paletteLibraryLifecycle.rename({root:selected.library.root,source:selected.filename,name,expected});this.applyCandidateRestorePatch(state,restorePatch);return this.postLibraryLifecycle(state,result);}
  async duplicateLibraryItem(state,index){const selected=this.libraryOwnedSelection(state,index),expected=fileEvidence(selected.filename,true),base=path.basename(selected.filename,path.extname(selected.filename)),name=await vscode.window.showInputBox({title:'Duplicate Palette Library File',prompt:'Create a recoverable copy inside this Palette Library. The active SFF is unchanged.',value:`${base} copy`,validateInput:value=>{try{paletteLibraryLifecycle.cleanName(value);return undefined}catch(error){return error.message}}});if(name===undefined)return null;const result=paletteLibraryLifecycle.duplicate({root:selected.library.root,source:selected.filename,name,expected});return this.postLibraryLifecycle(state,result);}
  async deleteLibraryItem(state,index){const selected=this.libraryOwnedSelection(state,index),expected=fileEvidence(selected.filename,true),answer=await vscode.window.showWarningMessage(`Delete ${path.basename(selected.filename)} from the Palette Library?`,{modal:true,detail:'This deletes only the selected folder-owned library file. The active SFF and staged palette plan are unchanged. A recoverable copy and receipt are retained.'},'Delete Library File');if(answer!=='Delete Library File')return null;const restorePatch=this.activeCandidateRestorePatch(state,selected.filename),result=paletteLibraryLifecycle.remove({root:selected.library.root,source:selected.filename,expected});this.applyCandidateRestorePatch(state,restorePatch);return this.postLibraryLifecycle(state,result);}
  async savePreviewSet(state){const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename),archive=readSff(state.filename),palette=exactPalette(archive,session.selection.palette),sprite=archive.sprites[Number(session.selection.sprite?.physicalIndex)];if(!sprite||sprite.group!==Number(session.selection.sprite.group)||sprite.number!==Number(session.selection.sprite.number))throw new Error('Select an exact sprite before saving a preview set.');const name=await vscode.window.showInputBox({title:'Save Palette Preview Set',prompt:'A saved set retains this exact sprite, palette, optional AIR frame, Palette Domain assumptions, and preview colors. It does not change project files.',value:`${sprite.group},${sprite.number} · ${palette.group},${palette.number}`,validateInput:value=>String(value||'').trim()?undefined:'Enter a short preview-set name.'});if(name===undefined)return;const item=previewSets.capture({name,session,archive,colors:this.currentColors(archive,session,palette)}),next=previewSets.upsert(session.previewSets,item);service.mutate(state.filename,{previewSets:next});this.sendLibrary(state);}
  async openPreviewSet(state,id){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),item=session.previewSets?.items?.find(value=>value.id===String(id));if(!item)throw new Error('The selected preview set no longer exists.');const archive=readSff(state.filename),review=previewSets.reconcile(item,{target:fileEvidence(state.filename,true),archive,domains:session.domains,fileEvidence});if(!review.canOpen)throw new Error(`Preview set is ${review.status}: ${review.issues.map(issue=>issue.message).join(' ')}`);if(session.preview?.dirty&&JSON.stringify(session.preview.colors)!==JSON.stringify(item.preview.colors)){const answer=await vscode.window.showWarningMessage('Open this saved preview set and replace the current retained preview?',{modal:true,detail:'No SFF, AIR, ACT, or PNG file will be changed. The current retained palette draft remains available only if it was saved as another preview set.'},'Open Saved Set');if(answer!=='Open Saved Set')return;}if(session.candidate?.baseline)this.restoreCandidate(state);const fresh=service.snapshot(state.filename),patch=previewSets.restorePatch(item);patch.candidate=candidateModel.normalizeCandidate();patch.interaction={...fresh.interaction,checkpoints:[],selectedIndices:[],randomArmed:false,status:`Opened saved preview set ${item.name}; project files remain unchanged.`};patch.stale=false;patch.staleReasons=[];patch.applyAllowed=true;service.mutate(state.filename,patch);this.sendLibrary(state);}
  deletePreviewSet(state,id){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),next=previewSets.remove(session.previewSets,id);service.mutate(state.filename,{previewSets:next});this.sendLibrary(state);}
  prepareSelectiveTransfer(state,message){const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename);if(!session.candidate?.active||this.candidateStale(state,session))throw new Error('Preview an exact current library candidate before preparing a selective transfer.');const archive=readSff(state.filename),sourcePalette=exactPalette(archive,session.selection.palette),registry=this.domainSnapshot(state.filename),observed=inventory(archive),filters=filterCoordinates(registry.archive,session.domains.selectedDomainIds,session.domains.selectedRemapPalGroupIds),requested=new Set((message.indexes||[]).map(Number));if(message.groupId){const group=namedRevertGroups(session,paletteRgba(archive,sourcePalette.index)).find(value=>value.id===String(message.groupId)&&value.authorityHash===String(message.authorityHash||''));if(!group)throw new Error('The named index group changed. Review it again.');for(const index of group.indexes)requested.add(index);}const destinations=(message.destinations||[]).map(Number).map(physicalIndex=>{const palette=archive.palettes[physicalIndex];if(!palette)throw new Error(`Destination physical palette ${physicalIndex} is missing.`);return{palette:{physicalIndex:palette.index,group:palette.group,number:palette.number},colors:paletteRgba(archive,palette.index),linked:palette.dataSize===0,writable:palette.dataSize!==0&&palette.colors===256&&palette.dataSize>=1024,domainCompatible:filters.accepts(`${palette.group},${palette.number}`)};});const operation=selectiveTransfer.prepare({target:fileEvidence(state.filename,true),inventoryHash:observed.inventoryHash,source:{palette:{physicalIndex:sourcePalette.index,group:sourcePalette.group,number:sourcePalette.number},colors:this.currentColors(archive,session,sourcePalette),candidate:session.candidate.candidate},destinations,indexes:[...requested],lockedIndexes:session.interaction.lockedIndexes,allowIndexZero:Boolean(message.allowIndexZero),domainIds:session.domains.selectedDomainIds,remapPalGroupIds:session.domains.selectedRemapPalGroupIds});service.mutate(state.filename,{selectiveTransfer:operation,candidate:{...session.candidate,status:`Prepared one all-or-nothing transfer to ${operation.destinations.length} palette(s); source and files are unchanged.`}});this.sendLibrary(state);}
  discardSelectiveTransfer(state){const service=paletteWorkspaceService(),session=service.snapshot(state.filename);service.mutate(state.filename,{selectiveTransfer:null,candidate:session.candidate?.active?{...session.candidate,status:'Discarded the complete selective-transfer draft; every destination remains unchanged.'}:candidateModel.normalizeCandidate()});this.sendLibrary(state);}
  async applySelectiveTransfer(state){const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename),operation=session.selectiveTransfer;if(!operation)throw new Error('No reviewed selective-transfer draft is available.');if(!session.candidate?.active||this.candidateStale(state,session))throw new Error('The immutable candidate source changed. Reload or restore before applying.');const archive=readSff(state.filename),observed=inventory(archive),sourcePalette=exactPalette(archive,operation.source.palette),destinations=operation.destinations.map(item=>{const palette=archive.palettes[item.palette.physicalIndex];return{palette:palette?{physicalIndex:palette.index,group:palette.group,number:palette.number}:item.palette,colors:palette?paletteRgba(archive,palette.index):[]};}),reviewed=selectiveTransfer.revalidate(operation,{target:fileEvidence(state.filename,true),inventoryHash:observed.inventoryHash,sourceColors:this.currentColors(archive,session,sourcePalette),destinations});const answer=await vscode.window.showWarningMessage(`Save selected indexes to ${reviewed.destinations.length} embedded palette(s)?`,{modal:true,detail:`Indexes: ${reviewed.indexes.join(', ')}\nDestination alpha is preserved, including transparent index 0. The candidate file is never changed. All destinations are written in one transaction.`},'Save Reviewed Batch');if(answer!=='Save Reviewed Batch')return;const before=fs.readFileSync(state.filename);let current=archive,output=before;for(const destination of reviewed.destinations){const prepared=bufferWithPaletteReplacement(current,destination.palette.physicalIndex,destination.draft);output=prepared.buffer;current=parseSffBuffer(output,state.filename);}transactionalWrite(fs,state.filename,output,mutationOptions(state.filename,'palette-selective-transfer',{expectedHash:hash(before)}));service.mutate(state.filename,{selectiveTransfer:null,candidate:candidateModel.normalizeCandidate(),preview:{dirty:false},facts:{preview:'none'},interaction:{...session.interaction,checkpoints:[],randomArmed:false,status:`Saved one atomic selective transfer to ${reviewed.destinations.length} palette(s).`}});service.refresh(state.filename,{acceptTarget:true});this.publish(state);this.sendLibrary(state);}
  inspectExternalConflict(state){const service=paletteWorkspaceService(),session=service.snapshot(state.filename);if(session.candidate?.active)throw new Error('Library candidate drift uses Reload as new evidence or Restore prior draft, not external-source rebase.');if(!session.preview?.dirty||!session.preview.source?.filename)throw new Error('No retained external palette source is attached to this draft.');const baseline=session.preview.sourceBaseline;if(!baseline?.evidence||!Array.isArray(baseline.colors))throw new Error('This older draft lacks a retained source baseline. Keep the local draft or reload the source explicitly.');const target=fileEvidence(state.filename,true);if(target.byteHash!==session.target.byteHash||target.byteLength!==session.target.byteLength)throw new Error('The SFF target also changed. Reload the Palette Workshop before reviewing the palette source.');const sourceNow=fileEvidence(session.preview.source.filename,false);let external=null;if(sourceNow.exists)external=colorsFromFile(sourceNow.filename,session.preview.actOrder||INDEX_ORDER);const review=externalConflict.create({baseline:baseline.colors,local:session.preview.colors,external,deleted:!sourceNow.exists,sourceBefore:baseline.evidence,sourceNow,target});service.mutate(state.filename,{externalConflict:review});return review;}
  assertExternalReviewCurrent(state,review){return externalConflict.assertCurrent(review,{target:fileEvidence(state.filename,true),sourceNow:fileEvidence(review.sourceNow.filename,false)});}
  keepExternalDraft(state){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),review=this.assertExternalReviewCurrent(state,session.externalConflict);service.mutate(state.filename,{target:fileEvidence(state.filename,true),sources:[],preview:{...session.preview,stale:false,source:null,sourceBaseline:null,label:`Local draft retained after external change to ${path.basename(review.sourceNow.filename)}`},externalConflict:null,stale:false,staleReasons:[],applyAllowed:true});}
  reloadExternalSource(state){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),review=this.assertExternalReviewCurrent(state,session.externalConflict);if(!review.external)throw new Error('The external palette source is missing or unreadable; Reload is unavailable.');service.mutate(state.filename,{target:fileEvidence(state.filename,true),sources:[review.sourceNow],preview:{dirty:true,stale:false,colors:review.external,source:review.sourceNow,sourceBaseline:{evidence:review.sourceNow,colors:review.external},actOrder:session.preview.actOrder,label:`Reloaded ${path.basename(review.sourceNow.filename)}`},externalConflict:null,stale:false,staleReasons:[],applyAllowed:true,facts:{preview:'draft'}});}
  acceptExternalRebase(state){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),review=this.assertExternalReviewCurrent(state,session.externalConflict),proposal=externalConflict.proposal(review);if(proposal.unresolved.length)throw new Error(`Resolve ${proposal.unresolved.length} same-index conflict(s) before accepting the rebase.`);service.mutate(state.filename,{target:fileEvidence(state.filename,true),sources:[review.sourceNow],preview:{dirty:true,stale:false,colors:proposal.colors,source:review.sourceNow,sourceBaseline:{evidence:review.sourceNow,colors:review.external},actOrder:session.preview.actOrder,label:`Rebased local draft onto ${path.basename(review.sourceNow.filename)}`},externalConflict:null,stale:false,staleReasons:[],applyAllowed:true,facts:{preview:'draft'}});}
  refreshCandidateComparison(state){if(paletteWorkspaceService().snapshot(state.filename).candidate?.active)this.sendLibrary(state);}
  restoreCandidate(state){const service=paletteWorkspaceService(),session=service.snapshot(state.filename);if(!session.candidate?.baseline)return session;const liveTarget=fileEvidence(state.filename,true),baseline=candidateModel.assertBaseline(session.candidate.baseline,liveTarget,session.selection.palette),restored=service.mutate(state.filename,candidateModel.restorePatch(baseline));return service.refresh(state.filename);}
  previewCandidate(state,index,{reload=false,expectedFilename=''}={}){const service=paletteWorkspaceService();let session=service.assertApplicable(state.filename),liveTarget=fileEvidence(state.filename,true),archive=readSff(state.filename);exactPalette(archive,session.selection.palette);if(!session.candidate?.baseline&&(session.target.filename!==liveTarget.filename||session.target.byteHash!==liveTarget.byteHash||session.target.byteLength!==liveTarget.byteLength))throw new Error('The SFF target changed before candidate browsing began. Reload the Palette Workshop first.');const selected=this.candidateFile(state,index);if(expectedFilename&&path.resolve(selected.filename).toLowerCase()!==path.resolve(expectedFilename).toLowerCase())throw new Error('The retained candidate moved or the library order changed. Reload will not bind to a different file.');const actOrder=/\.act$/i.test(selected.filename)?(vscode.workspace.getConfiguration('ikemenZss',vscode.Uri.file(state.filename)).get('actPaletteOrder',INDEX_ORDER)===REVERSED_ORDER?REVERSED_ORDER:INDEX_ORDER):null,read=this.candidateBytes(selected.filename),prior=session.candidate?.candidate;if(session.candidate?.baseline&&!reload&&prior?.filename===read.evidence.filename&&(prior.byteHash!==read.evidence.byteHash||prior.byteLength!==read.evidence.byteLength))throw new Error('The palette candidate changed externally. Choose Reload as new evidence or Restore prior draft.');const baseline=session.candidate?.baseline?candidateModel.assertBaseline(session.candidate.baseline,liveTarget,session.selection.palette):candidateModel.captureBaseline(session),colors=this.candidateColors(selected.filename,read.bytes,actOrder),after=fileEvidence(selected.filename,true);if(after.byteHash!==read.evidence.byteHash||after.byteLength!==read.evidence.byteLength)throw new Error('Palette candidate changed during decode. Preview was not updated.');const candidate={...after,format:/\.png$/i.test(selected.filename)?'png':'act',actOrder},candidateInteraction=interactionModel.normalizeInteraction({...session.interaction,checkpoints:[],randomArmed:false,status:`Previewing library candidate ${selected.index+1} of ${selected.files.length}; no file has been changed.`}),displayMetadata=reload&&prior?.filename===candidate.filename?session.candidate.displayMetadata:{label:path.basename(selected.filename),groupLabel:'',tags:[]};return service.mutate(state.filename,{preview:{dirty:true,stale:false,colors,source:after,actOrder,label:path.basename(selected.filename)},facts:{preview:'candidate'},interaction:candidateInteraction,candidate:{active:true,baseline,candidate,selectedIndex:selected.index,stale:false,status:'Candidate preview is retained and reversible.',displayMetadata},applyAllowed:baseline.applyAllowed});}
  reloadCandidate(state){const session=paletteWorkspaceService().snapshot(state.filename);if(!session.candidate?.candidate)throw new Error('No exact retained candidate is available to reload.');const authorized=this.authorizeCandidate(state,session.candidate.candidate.filename);return this.previewCandidate(state,authorized.index,{reload:true,expectedFilename:session.candidate.candidate.filename});}
  chooseCandidate(state){const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename);if(!session.candidate?.active)throw new Error('Preview a palette candidate before choosing it.');candidateModel.assertBaseline(session.candidate.baseline,fileEvidence(state.filename,true),session.selection.palette);const expected=session.candidate.candidate,authorized=this.authorizeCandidate(state,expected.filename),read=this.candidateBytes(authorized.filename);if(read.evidence.byteHash!==expected.byteHash||read.evidence.byteLength!==expected.byteLength)throw new Error('The palette candidate changed externally. Reload or restore before choosing it.');this.candidateColors(authorized.filename,read.bytes,expected.actOrder);return service.mutate(state.filename,{candidate:candidateModel.normalizeCandidate(),interaction:{...session.interaction,status:'Candidate promoted to the retained palette draft. The SFF and library remain unchanged.'},facts:{preview:'draft'}});}
  async locked(state, work) { if (state.busy) throw new Error('Palette Workspace is already completing another operation for this target.'); state.busy = true; try { return await work(); } finally { state.busy = false; } }
  publish(state) { this.domainTopologyAuthoring.revoke(state.filename); const archive = readSff(state.filename), buildPlan = paletteBuildPlanModel(state.filename), animations=workshopAirAnimations(state.filename,state.ownerPanel); state.post({ type: 'paletteWorkspaceModel', palettes: workshopPaletteCatalog(archive), animations, animationPreviewRevision:paletteWorkspaceService().snapshot(state.filename).revision, stagedCount: buildPlan.count, buildPlan }); this.postArchiveHistory(state); return archive; }
  async chooseSources(state, many = true, assertTableScope) { const picked = await vscode.window.showOpenDialog({ title: 'Choose ACT or indexed PNG palette sources', canSelectMany: many, canSelectFiles: true, canSelectFolders: false, filters: { 'ACT or indexed PNG palettes': ['act', 'png'] } }); if (!picked?.length) return []; assertTableScope?.(); const service=paletteWorkspaceService(),session=service.snapshot(state.filename),addedAt=new Date().toISOString(),entries=picked.map(item=>({filename:path.resolve(item.fsPath),addedAt}));service.mutate(state.filename,{libraryTray:[...(session.libraryTray||[]),...entries]});this.sendLibrary(state); return entries.map(item=>item.filename); }
  removeAddedSources(state, ids = [], clear = false) {
    const service=paletteWorkspaceService(),session=service.snapshot(state.filename),library=this.libraryItems(state),requested=clear?new Set((session.libraryTray||[]).map(item=>item.id)):new Set((ids||[]).map(String));
    const stagedSources=(readPalettePlan(state.filename).palettes||[]).filter(item=>item.source).map(item=>item.source),planned=libraryTrayRemovalPlan({tray:session.libraryTray||[],items:library.items,files:library.files,folderPaths:library.folderPaths,ids:[...requested],clear,activeCandidate:session.candidate?.active?session.candidate.candidate?.filename:'',stagedSources}),{retained,removedEntries,stagedRetained}=planned;
    if(!removedEntries.length)return{removed:0,stagedRetained:0,message:planned.message};
    service.mutate(state.filename,{libraryTray:retained});for(const id of requested)state.selectedSourceIds.delete(id);const remaining=this.libraryItems(state).items.filter(item=>item.removable),focusId=remaining[0]?.id||'';this.sendLibrary(state);const message=`Removed ${removedEntries.length} Added source${removedEntries.length===1?'':'s'} from this working tray. No files were deleted.${stagedRetained?` ${stagedRetained} staged plan row${stagedRetained===1?' was':'s were'} retained.`:''}`;state.post({type:'paletteLibraryTrayResult',removed:removedEntries.length,stagedRetained,focusId,message});return{removed:removedEntries.length,stagedRetained,focusId,message};
  }
  async previewSource(state, filename, compare = false) {
    const source = path.resolve(filename), tray=(paletteWorkspaceService().snapshot(state.filename).libraryTray||[]).map(item=>item.filename), allowed = safePaletteSource(vscode.workspace.getConfiguration('ikemenZss', vscode.Uri.file(state.filename)).get('paletteLibraryPath', ''), source, tray), decodeOrder = /\.act$/i.test(allowed) ? await actOrder(state.filename, compare ? 'Compared ACT table order' : 'Imported ACT table order') : INDEX_ORDER; if (!decodeOrder) return true;
    const colors = colorsFromFile(allowed, decodeOrder), retainedOrder = retainedPaletteActOrder(allowed, decodeOrder), service = paletteWorkspaceService(), session = service.assertApplicable(state.filename);
    if (compare) { const archive = readSff(state.filename), palette = exactPalette(archive, session.selection.palette), before = paletteRgba(archive, palette.index), changed = before.reduce((count, color, index) => count + (color.slice(0, 3).some((value, channel) => value !== colors[index][channel]) ? 1 : 0), 0); state.post({ type: 'paletteWorkspaceComparison', source: allowed, changedCount: changed, exact: changed === 0 }); return true; }
    const exactSource=fileEvidence(allowed,true);service.preview(state.filename, { source: exactSource, sourceBaseline:{evidence:exactSource,colors}, colors, actOrder: retainedOrder, label: path.basename(allowed), rebase: true }); return true;
  }
  async saveCurrentPaletteDraft(state, request) {
    const {filename,ownerPanel}=state, key=path.resolve(filename).toLowerCase();
    const service=paletteWorkspaceService(), {fileStamp}=require('./sff_workspace_destinations');
    const {characterPanelOwners}=require('./character_view_policy');
    const {readOwner}=require('./viewer_character_owner_choice');
    const {isClosingFile,isClosingOwner}=require('./authoring_context_registry');
    const owners=()=>characterPanelOwners(ownerPanel);
    const originalOwners=owners(), [def]=originalOwners;
    const archiveStamp=fileStamp(filename), defStamp=def && fileStamp(def);
    const stale='The displayed palette draft, physical palette, or SFF changed. Review the current draft again.';
    const assertCurrent=()=>{
      if (!ownerPanel?.active || ownerPanel.visible===false || this.targetPanels.get(key)!==ownerPanel ||
          this.targets.get(key)!==state || state.inlineSource || isClosingFile(filename) || vscode.workspace.isTrusted===false) {
        throw Error('Focus the exact Palette Workshop on this SFF before saving an embedded palette draft.');
      }
      if (originalOwners.length>1 || JSON.stringify(owners())!==JSON.stringify(originalOwners)) {
        throw Error('Choose the exact Character DEF before saving this palette draft.');
      }
      if (def) {
        const owner=readOwner(filename,'sff',def,{openDocuments:vscode.workspace.textDocuments});
        if (!owner || !defStamp || fileStamp(def)!==defStamp || isClosingOwner(def)) {
          throw Error('The Character DEF or its SFF assignment changed. Reopen the exact Palette Workshop.');
        }
        if (owner.dirty) throw Error('Save or revert the exact Character DEF before saving this palette draft.');
      }
      const session=service.assertApplicable(filename,{skipUnchanged:true});
      const availability=paletteDraftSaveAvailability(session);
      if (!availability.enabled) throw Error(availability.reason);
      const exact=paletteDraftSaveIdentity(session);
      if (!request || Object.keys(request).length!==Object.keys(exact).length ||
          !Object.entries(exact).every(([field,value])=>request[field]===value) ||
          path.resolve(exact.filename).toLowerCase()!==key || !archiveStamp || fileStamp(filename)!==archiveStamp) {
        throw Error(stale);
      }
      return session;
    };
    return this.replace(state,undefined,assertCurrent);
  }
  async runPaletteTableTool(state, message) {
    const { tool, request, id } = message;
    const clearProof=tool==='clearProof';
    if(clearProof && (typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id)))return false;
    if(!clearProof && (!['add','change','export','count','unused','deletePalette','duplicates','applyToSprites'].includes(tool)||!Number.isSafeInteger(request)))return false;
    const { filename, ownerPanel } = state, key = filename.toLowerCase();
    const { characterPanelOwners } = require('./character_view_policy');
    const { readOwner } = require('./viewer_character_owner_choice');
    const { fileStamp } = require('./sff_workspace_destinations');
    const { isClosingFile, isClosingOwner } = require('./authoring_context_registry');
    const service = paletteWorkspaceService();
    const defs = characterPanelOwners(ownerPanel), [def] = defs;
    const archiveStamp = fileStamp(filename), defStamp = def && fileStamp(def);
    const reply = text => state.post(clearProof ? {type:'paletteTableClearProof',id,message:text} :
      {type:'paletteTableToolResult',request,message:text});
    const cleanup = ['unused','deletePalette','duplicates'].includes(tool), assignment = tool==='applyToSprites';
    const stale = 'The Workshop palette or archive changed. Select the palette and open Table tools again.';
    if (defs.length) state.layerExportOwnerRequired = true;
    const assertCurrent = () => {
      if (vscode.workspace.isTrusted !== true || !ownerPanel?.active || ownerPanel.visible === false ||
          this.targetPanels.get(key) !== ownerPanel || this.targets.get(key) !== state || state.inlineSource || isClosingFile(filename)) {
        throw Error('Focus the exact trusted SFF Palette Workshop before using Table tools.');
      }
      if (defs.length > 1 || (!def && state.layerExportOwnerRequired) ||
          JSON.stringify(characterPanelOwners(ownerPanel)) !== JSON.stringify(defs)) {
        throw Error('Choose the exact Character DEF for this Workshop.');
      }
      if (def) {
        const owner = readOwner(filename, 'sff', def, { openDocuments: vscode.workspace.textDocuments });
        if (!owner || !defStamp || fileStamp(def) !== defStamp || isClosingOwner(def)) throw Error('The Character DEF or its SFF assignment changed.');
        if (owner.dirty) throw Error('Save or revert the exact Character DEF before using Table tools.');
      }
      const session = service.assertApplicable(filename, { skipUnchanged: true });
      const selection = session.selection?.palette;
      if (!archiveStamp || fileStamp(filename) !== archiveStamp || !message.expectedHash ||
          message.expectedHash !== session.target.byteHash ||
          ['physicalIndex','group','number'].some(field => message.palette?.[field] !== selection?.[field])) throw Error(stale);
      if (session.candidate?.active || session.candidate?.baseline || (tool !== 'count' && session.preview?.dirty)) {
        throw Error('Finish or discard the current palette draft before opening this Table tool.');
      }
      if((cleanup||assignment) && (hasPaletteTaskDraft(filename,session,{...state,busy:false}) || vscode.workspace.textDocuments.some(document=>document.isDirty&&String(document.uri?.fsPath).toLowerCase()===key))) {
        throw Error('Finish or set aside the existing Workshop draft or staged plan before reviewing this Table tool.');
      }
      return session;
    };
    try {
      const session = assertCurrent();
      if(clearProof){
        const scope=JSON.stringify([archiveStamp,defStamp,defs,session.target.byteHash,session.selection?.palette]);
        const prior=state.tableClearProof;
        state.tableClearProof=null;
        if(message.token!==undefined&&(prior?.token!==message.token||prior.scope!==scope)){
          throw Error('The archive, Character DEF, or palette changed. Reopen Clear palette for a fresh review.');
        }
        const token=message.token||crypto.randomUUID();
        if(message.token===undefined)state.tableClearProof={token,scope};
        state.post({type:'paletteTableClearProof',id,token});
        return true;
      }
      if (tool === 'add') return await this.add(state, assertCurrent);
      const archive = readSff(filename);
      if (hash(archive.buffer) !== message.expectedHash) throw Error(stale);
      if(cleanup||assignment){
        const palette=(assignment||tool==='deletePalette')?exactPalette(archive,session.selection.palette):null;
        const verifyWorkshop=async()=>{
          let bankDirty=false;
          const clean=await assetWorkspace.capture(ownerPanel,snapshot=>{bankDirty=snapshot.state?.bankBWorkingDraft?.dirty===true;},'palette-workshop-task');
          if(!clean||bankDirty)throw Error('Finish or set aside the current paint, Bank B, or Workshop draft before using this Table tool.');
          assertCurrent();
        };
        const args={filename,tool,palette,archive,defs,verifyWorkshop,assertCurrent};
        if(assignment){
          const viewer=require('./sff_viewer');
          const assigned=await viewer.runWorkshopPaletteAssignment(args);
          if(!assigned)return true;
          const saved='Assigned the reviewed stored palette to '+assigned.changed+' physical sprite(s).';
          try{
            service.refresh(filename,{acceptTarget:true});
            this.publish(state);
            if(!await viewer.refreshRestoredSprites(filename)){reply(saved+' A busy SFF Viewer still needs a refresh.');return true;}
          }catch(error){reply(saved+' Refresh the open viewers: '+error.message);return true;}
          reply(saved);
          return true;
        }
        const result=await require('./palette_table_cleanup').run({...args,vscode});
        if(result){
          this.publish(state);
          if(result.saved){await require('./sff_viewer').refreshRestoredSprites(filename);await require('./sff_browser').refresh(filename);}
          reply(result.message);
        }
        return true;
      }
      const selected = exactPalette(archive, session.selection.palette);
      if (tool === 'change') return await this.replace(state, undefined, undefined, assertCurrent);
      if (tool === 'export') return await this.export(state, assertCurrent);
      const owner = resolvedPalette(archive, selected.index);
      if (!owner || !Number.isInteger(owner.colors) || owner.colors < 1 || owner.colors > 256 ||
          owner.dataSize < owner.colors * (archive.header.legacy ? 3 : 4)) throw Error('The exact stored palette count is unavailable.');
      const linked = owner.index === selected.index ? '' : ' (stored in linked owner row ' + (owner.index + 1) + ')';
      reply('Palette ' + selected.group + ',' + selected.number + ' · physical row ' + (selected.index + 1) + ': ' + owner.colors + ' stored colors' + linked + '.');
    } catch (error) { reply(error.message); }
    return true;
  }
  async replace(state, suppliedColors, assertDraftReview, assertTableScope) {
    const service = paletteWorkspaceService(), reviewed = assertDraftReview ? assertDraftReview() : assertTableScope?.() ?? service.assertApplicable(state.filename),
      before = fs.readFileSync(state.filename), archive = readSff(state.filename), palette = exactPalette(archive, reviewed.selection.palette);
    if (assertDraftReview) {
      if (hash(before)!==reviewed.target.byteHash || !before.equals(archive.buffer)) {
        throw Error('The exact SFF changed before the embedded palette review.');
      }
      const available=paletteDraftSaveAvailability(reviewed,[{
        physicalIndex:palette.index,group:palette.group,number:palette.number,linked:palette.dataSize===0,
        colors:paletteRgba(archive,palette.index)
      }]);
      if (!available.enabled) throw Error(available.reason);
    }
    let colors = assertDraftReview ? reviewed.preview.colors : suppliedColors; if (!colors) { const chosen = await this.chooseSources(state, false, assertTableScope); if (!chosen.length) return true; const decodeOrder = /\.act$/i.test(chosen[0]) ? await actOrder(state.filename, 'Replacement ACT order') : INDEX_ORDER; if (!decodeOrder) return true; assertTableScope?.(); colors = colorsFromFile(chosen[0], decodeOrder); if (!assertTableScope) service.preview(state.filename, { source: { filename: chosen[0] }, colors, actOrder: retainedPaletteActOrder(chosen[0], decodeOrder), label: `Replacement preview for ${palette.group},${palette.number}` }); }
    const preview=bufferWithPaletteReplacement(archive,palette.index,colors);
    if(preview.plan.exact){if(!assertTableScope){service.discardPreview(state.filename);this.publish(state);}return true;}
    const answer = await vscode.window.showWarningMessage(`Replace embedded palette ${palette.group},${palette.number}?`, { modal: true, detail: `Save the reviewed colors to:\n${path.resolve(state.filename)}${assertDraftReview ? '\nPhysical palette row: '+(palette.index+1)+'\nOnly RGB changes are saved. Existing opacity is preserved.' : assertTableScope ? '\nPhysical palette row: '+(palette.index+1)+'\n'+preview.plan.changedIndices.length+' RGB slot(s) change. Existing opacity is preserved.\nSlots: '+preview.plan.changedIndices.slice(0,16).join(', ')+(preview.plan.changedIndices.length>16?'…':'') : ''}\n\nThis changes only this occupied palette. It never performs Add or Insert.` }, 'Replace Palette'); if (answer !== 'Replace Palette') return true;
    const confirmed=assertDraftReview ? assertDraftReview() : assertTableScope?.() ?? service.assertApplicable(state.filename);
    const current = readSff(state.filename), currentPalette = exactPalette(current, confirmed.selection.palette), prepared = bufferWithPaletteReplacement(current, currentPalette.index, colors);
    assertDraftReview?.();
    assertTableScope?.();
    transactionalWrite(fs, state.filename, prepared.buffer, mutationOptions(state.filename, 'palette-workspace-replace', { expectedHash: hash(before) })); service.discardPreview(state.filename); let refreshed=service.refresh(state.filename, { acceptTarget: true }); service.mutate(state.filename,{interaction:{...refreshed.interaction,checkpoints:[],randomArmed:false,status:'Saved the reviewed palette to the SFF.'}}); this.publish(state); return true;
  }
  async export(state, assertTableScope) {
    const service = paletteWorkspaceService(), session = assertTableScope?.() ?? service.assertApplicable(state.filename), archive = readSff(state.filename), palette = exactPalette(archive, session.selection.palette), colors = session.preview?.dirty && session.preview.colors || paletteRgba(archive, palette.index), format = await vscode.window.showQuickPick([{ label: 'ACT', ext: 'act' }, { label: 'Photoshop ACO', ext: 'aco' }, { label: 'Aseprite GPL', ext: 'gpl' }, { label: 'Swatch PNG', ext: 'png' }, { label: 'Complete artist pack', ext: 'pack' }], { title: 'Export Palette' }); if (!format) return true;
    assertTableScope?.();
    const base = `${path.basename(state.filename, path.extname(state.filename))}_${palette.group}_${palette.number}`;
    if (format.ext === 'pack') { const folder = await vscode.window.showOpenDialog({ title: 'Choose output folder', canSelectFiles: false, canSelectFolders: true, canSelectMany: false }); if (!folder?.[0]) return true; assertTableScope?.(); const root = folder[0].fsPath, writes = [[path.join(root, `${base}.act`), paletteAct(colors)], [path.join(root, `${base}_Photoshop.aco`), paletteAco(colors)], [path.join(root, `${base}_Aseprite.gpl`), paletteGpl(colors, base)], [path.join(root, `${base}_Swatch.png`), paletteSwatchPng(colors)], [path.join(root, `${base}_README.txt`), palettePackReadme(base)]]; transactionalWriteSet(fs, writes, mutationOptions(state.filename, 'palette-workspace-export-pack', { journalRoot: root, allowExisting: false })); return true; }
    const uri = await vscode.window.showSaveDialog({ title: `Export ${format.label}`, defaultUri: vscode.Uri.file(path.join(path.dirname(state.filename), `${base}.${format.ext}`)), filters: { [format.label]: [format.ext] } }); if (!uri) return true; assertTableScope?.(); const bytes = format.ext === 'act' ? paletteAct(colors) : format.ext === 'aco' ? paletteAco(colors) : format.ext === 'gpl' ? Buffer.from(paletteGpl(colors, base)) : paletteSwatchPng(colors); transactionalWrite(fs, uri.fsPath, bytes, mutationOptions(state.filename, 'palette-workspace-export', { allowExisting: false })); return true;
  }
  async add(state, assertTableScope) {
    const service = paletteWorkspaceService(), session = assertTableScope?.() ?? service.assertApplicable(state.filename), files = await this.chooseSources(state, true, assertTableScope); if (!files.length) return true; const archive = readSff(state.filename), order = files.some(file => /\.act$/i.test(file)) ? await actOrder(state.filename, 'Added ACT table order') : INDEX_ORDER; if (!order) return true;
    const mode = await vscode.window.showQuickPick([{ label: 'Append', mode: 'append' }, { label: 'Insert Before', mode: 'insert' }], { title: `Add ${files.length} palette(s)` }); if (!mode) return true; const groupText = await vscode.window.showInputBox({ title: 'Destination palette group', value: String(session.selection.palette.group ?? 1), validateInput: value => Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) <= 65535 ? undefined : 'Enter 0 through 65535.' }); if (groupText === undefined) return true; let beforeNumber; if (mode.mode === 'insert') { const value = await vscode.window.showInputBox({ title: 'Insert before palette number', value: String(session.selection.palette.number ?? 1), validateInput: input => Number.isInteger(Number(input)) && Number(input) >= 0 && Number(input) <= 65535 ? undefined : 'Enter 0 through 65535.' }); if (value === undefined) return true; beforeNumber = Number(value); }
    const incoming = files.map(source => ({ source, name: path.basename(source), tableOrder: /\.png$/i.test(source) ? INDEX_ORDER : order })), preflight = batchPalettePreflight(state.filename, { group: Number(groupText), mode: mode.mode, beforeNumber, incoming, occupiedIds: archive.palettes.map(palette => `${palette.group},${palette.number}`), existingColors: archive.palettes.map(palette => ({ label: `Embedded ${palette.group},${palette.number}`, group: palette.group, number: palette.number, colors: paletteRgba(archive, palette.index) })) });
    const detail = [`Add ${preflight.assigned.length}; replace none.`, ...preflight.assigned.map(item => `${item.name} → ${item.group},${item.number}`), ...preflight.shifted.slice(0, 40).map(item => `${item.from.group},${item.from.number} → ${item.to.group},${item.to.number}`)]; const answer = await vscode.window.showWarningMessage('Stage this exact Add / Insert plan?', { modal: true, detail: detail.join('\n') }, 'Stage Reviewed Plan'); if (answer !== 'Stage Reviewed Plan') return true;
    if (assertTableScope) assertTableScope(); else service.assertApplicable(state.filename);
    stagePaletteBatch(state.filename, preflight); service.refreshFacts(state.filename, { staged: 'reviewed-plan' }); this.publish(state); state.post({ type: 'paletteWorkspaceAdvance', event: 'add-staged' }); return true;
  }
  renderSpriteProof(state,message) {
    const {filename,ownerPanel}=state, key=filename.toLowerCase(), requestId=message.requestId;
    if(typeof requestId!=='string' || !requestId || requestId.length>100)return;
    const answer={type:'paletteSpriteProof',requestId};
    const {isClosingFile}=require('./authoring_context_registry');
    try{
      if(state.busy || state.inlineSource || !ownerPanel?.active || ownerPanel.visible===false ||
         this.targets.get(key)!==state || this.targetPanels.get(key)!==ownerPanel || isClosingFile(filename))
        throw Error('Return to the current Palette Workshop to preview its sprite.');
      const session=paletteWorkspaceService().snapshot(filename), target=session.target;
      if(message.filename!==filename || message.revision!==session.revision || message.expectedHash!==target?.byteHash ||
         session.context.kind!=='existing-sff' || !session.applyAllowed || session.stale)
        throw Error('The palette preview source changed. Select a current palette and sprite again.');
      const archive=readSff(filename), sprite=paletteSpriteAssociations.exactSprite(archive,message.sprite);
      if(hash(archive.buffer)!==target.byteHash || !sprite ||
         sprite!==paletteSpriteAssociations.exactSprite(archive,session.selection.sprite))
        throw Error('The current archive or sprite changed. Refresh the preview first.');
      const palette=paletteSpriteAssociations.exact(archive,message.palette), owner=resolvedPalette(archive,palette.index);
      const source=resolvedSprite(archive,sprite);
      if(!source || source.width*source.height>1048576 || !paletteSpriteAssociations.indexed(archive,sprite))
        throw Error('Choose a supported indexed sprite up to 1,048,576 pixels.');
      const plane=spriteIndexPlane(archive,sprite);
      if(pixelPickToken(archive,sprite,plane)!==message.spriteToken)
        throw Error('The sprite preview changed. Select the current sprite again.');
      if(!Number.isInteger(owner?.colors) || !owner.colors || plane.indices.some(index=>index>=owner.colors))
        throw Error('The palette does not have a stored color for every index used by this sprite.');
      Object.assign(answer,{palette:paletteSpriteAssociations.identity(palette),sprite:paletteSpriteAssociations.identity(sprite),
        dataUri:spriteDataUri(archive,sprite,palette.index)});
    }catch(error){answer.error=error.message;}
    state.post(answer);
  }

  async colorStep(state, message) {
    const key = colorStepKey(state.filename), step = { seq: Number.isSafeInteger(message.seq) ? message.seq : 0, answered: false, after: new Map() };
    colorSteps.set(key, step);
    try { return await this.handleSff(state, message, true); }
    catch (error) { if (step.seq) { step.answered = true; state.post({ type: 'paletteColorStepFailed', seq: step.seq, reason: error.message }); } throw error; }
    finally {
      if (colorSteps.get(key) === step) colorSteps.delete(key);
      for (const send of step.after.values()) send();
      if (step.seq && !step.answered) state.post({ type: 'paletteColorStepDone', seq: step.seq });
    }
  }
  async handleSff(state, message = {}, inStep = false) {
    if (!inStep && message.type === 'workspaceAction' && COLOR_STEPS.has(message.action)) return this.colorStep(state, message);
    if(message.type==='workspaceAction' && message.action==='paletteSpriteProof'){
      this.renderSpriteProof(state,message);
      return true;
    }
    if (message.type==='workspaceAction'&&['interactionSelectUsed','interactionProjectAlternateUsage'].includes(message.action)) {
      return this.selectUsedColors(state,message,message.action==='interactionProjectAlternateUsage');
    }
    if (message.type === 'workspaceAction' && message.action === 'interactionCancelUsage') {
      if (message.requestId && state.paletteUsageAudit?.requestId === message.requestId) state.paletteUsageAudit.abort.abort();
      return true;
    }
    if (message.type === 'workspaceAction' && message.action === 'interactionConvertPrecision' && state.busy) {
      state.post({ type: 'palettePrecisionConversionResult', token: message.token, success: false,
        message: 'Wait for the current Palette Workshop operation, then review this conversion again.' });
      return true;
    }
    return this.locked(state, async () => {
    const action = message.type === 'workspaceAction' ? message.action : message.type === 'control' ? message.id : message.type;
    if(action==='paletteTableTool')return this.runPaletteTableTool(state,message);
    if(action==='createFromImages'){await this.createFromImages();return true}if(action==='createScratch'){await vscode.commands.executeCommand('ikemen.palette.createScratch');return true}
    if(action==='openWorkspace'){await vscode.commands.executeCommand('ikemen.palette.openWorkspace');return true}
    if(action==='templateEditExisting'){
      const restored=this.restorePrimaryTemplateSession(state),templateFilename=restored.authority.filename,authority=restored.authority,collective=collectiveIntake.readCollectivePaths([templateFilename]),panel=await this.openSourceWorkspace(vscode.Uri.file(templateFilename),{section:'template',origin:{surface:'palette-template-edit',targetSff:state.filename,primaryTemplateRecordId:restored.record?.recordId||restored.session.family.template?.priorPrimaryRecordId||''}}),sourceSession=paletteWorkspaceService().sourceSnapshot(templateFilename),patch=this.collectivePatch(sourceSession,collective,false);paletteWorkspaceService().promoteCollective(templateFilename,collective.evidence,patch);const next=paletteWorkspaceService().mutateSource(templateFilename,{organizer:{...sourceSession.organizer,templateEditAuthority:authority,templateEditMode:true}});if(panel)this.postCollective(panel,next);return true;
    }
    if(action==='templateReviewCandidate'){
      const picked=await vscode.window.showOpenDialog({title:'Review a submitted image as a possible new template',canSelectMany:false,canSelectFiles:true,canSelectFolders:false,filters:{'PNG image':['png']}});if(!picked?.[0])return true;
      const candidateFilename=path.resolve(picked[0].fsPath),bytes=fs.readFileSync(candidateFilename);let intake=templateIntake.begin({filename:candidateFilename,bytes,purpose:'replacement-template'});
      if(!intake.source.indexed){const choice=await vscode.window.showWarningMessage('This submitted template is true color, not indexed.',{modal:true,detail:'The default is to reject it. Manual repair keeps it isolated from the current primary template and cannot promote it until indexing, color coverage, and swatch placement are reviewed.'},'Repair Manually','Reject');if(!choice||choice==='Reject')return true;intake=templateIntake.decide(intake,'repair-manually');}else intake=templateIntake.decide(intake,'review-candidate');
      const collective=collectiveIntake.readCollectivePaths([candidateFilename]),panel=await this.openSourceWorkspace(vscode.Uri.file(candidateFilename),{section:'template',origin:{surface:'palette-template-replacement-candidate',targetSff:state.filename}}),service=paletteWorkspaceService(),sourceSession=service.sourceSnapshot(candidateFilename),patch=this.collectivePatch(sourceSession,collective,false);service.promoteCollective(candidateFilename,collective.evidence,patch);const next=service.mutateSource(candidateFilename,{organizer:{...sourceSession.organizer,templateIntake:intake,templateEditMode:false,templateEditAuthority:null}});if(panel)this.postCollective(panel,next);return true;
    }
    if(action==='templateReviewDerivative'||action==='templateReviewExpansion'){
      const service=paletteWorkspaceService(),restored=this.restorePrimaryTemplateSession(state,service.snapshot(state.filename)),session=restored.session,authority=restored.authority;
      if(!authority.zonesTrusted||!(authority.zones||[]).length)throw new Error('The primary template needs reviewed swatch layout metadata before it can guide a recolored or expanded submission.');
      const picked=await vscode.window.showOpenDialog({title:action==='templateReviewDerivative'?'Import a recolored copy of the current template':'Review an expanded copy of the current template',canSelectMany:false,canSelectFiles:true,canSelectFolders:false,filters:{'PNG image':['png']}});if(!picked?.[0])return true;
      const submitted=path.resolve(picked[0].fsPath),bytes=fs.readFileSync(submitted),purpose=action==='templateReviewDerivative'?'derived-palette':'template-expansion',primary={filename:authority.filename,byteHash:authority.byteHash,width:authority.width,height:authority.height},intake=templateIntake.begin({filename:submitted,bytes,purpose,primary});
      if(purpose==='derived-palette'){
        if(!intake.geometryMatches)throw new Error('This copy changed the template canvas. Use “Review an expanded copy of this template” so its added area and swatches receive a separate review.');
        const reviewed=templateIntake.decide(intake,'recover-with-overlay'),zoneDocument={schema:'ikemaker.palette-template-zones',version:1,template:{sourceByteHash:authority.byteHash,indexPlaneHash:authority.indexPlaneHash,paletteHash:authority.paletteHash,width:authority.width,height:authority.height},zones:authority.zones},sourceEvidence=fileEvidence(submitted,true),recovered=legendRecovery.recover({bytes,imageId:submitted,imageLabel:path.basename(submitted),zoneDocument}),recovery={source:sourceEvidence,zoneDocument,resolutions:{},replacements:{},status:recovered.ready?'ready':'conflicts',summary:recovered.summary||null,outputHash:recovered.outputHash||'',indexPlaneHash:recovered.indexPlaneHash||'',paletteHash:recovered.paletteHash||'',provenance:recovered.provenance||null,intake:reviewed},reducedMotion=vscode.workspace.getConfiguration('workbench').get('reduceMotion')==='on',conflictReview=recovered.ready?null:syncConflictReview.create({conflicts:recovered.conflicts,sourceHash:recovered.originalHash,imageId:submitted,imageLabel:path.basename(submitted),reducedMotion});
        const next=service.mutate(state.filename,{context:{section:'palette-family'},family:{...session.family,template:{...session.family.template,syncReview:{direction:'images-to-project',blockers:recovered.conflicts||[],blinkMask:recovered.blinkMask||[],summary:recovered.summary||{},recovery},conflictReview}}});this.postFamily(state,next);state.post({type:'paletteTemplateIntakeRoute',route:'derived-recovery'});return true;
      }
      let reviewed=intake;if(!intake.source.indexed){const choice=await vscode.window.showWarningMessage('This expanded template copy is true color, not indexed.',{modal:true,detail:'Repair keeps the expanded copy isolated. IKEMaker must verify its old overlay, new artwork colors, new swatches, and final indexes before it can replace the primary.'},'Repair Manually','Reject');if(!choice||choice==='Reject')return true;reviewed=templateIntake.decide(intake,'repair-manually');}else reviewed=templateIntake.decide(intake,'review-expanded-candidate');
      const collective=collectiveIntake.readCollectivePaths([submitted]),panel=await this.openSourceWorkspace(vscode.Uri.file(submitted),{section:'template',origin:{surface:'palette-template-expansion-candidate',targetSff:state.filename}}),sourceSession=service.sourceSnapshot(submitted),patch=this.collectivePatch(sourceSession,collective,false);service.promoteCollective(submitted,collective.evidence,patch);const next=service.mutateSource(submitted,{organizer:{...sourceSession.organizer,templateIntake:reviewed,templateEditMode:false,templateEditAuthority:null,templateOverlay:{authorityHash:authority.authorityHash,width:authority.width,height:authority.height,zones:authority.zones}}});if(panel)this.postCollective(panel,next);return true;
    }
    if(action==='templateUseSffSprites'){
      const chosen=await this.chooseSffTemplateSprites(state);if(!chosen)return true;return this.activateInlineTemplate(state,chosen);
    }
    if(action==='templateCsUseSffSprites'){
      const chosen=await this.chooseCsSffSprites(state);if(!chosen)return true;return this.activateInlineTemplate(state,chosen);
    }
    if(action==='templateCsScanIndexedFolder'){
      const chosen=await this.chooseCsIndexedFolder();if(!chosen)return true;return this.activateInlineTemplate(state,chosen);
    }
    if(action==='templateScanIndexedFolder'){
      const chosen=await this.chooseIndexedTemplateFolder();if(!chosen)return true;return this.activateInlineTemplate(state,chosen);
    }
    if(action==='loadPaletteImageSession'){
      const chosen=await this.choosePaletteImageSession();if(!chosen)return true;const seed=chosen.loaded.collective.evidence[0]?.filename;if(!seed)throw new Error('The saved image session contains no source images.');if(!await this.claimImageSeed(seed,chosen.loaded.collective.evidence,state.filename,state))return true;const service=paletteWorkspaceService(),context={section:'template',origin:{surface:'palette-template-inline',targetSff:state.filename,sourceKind:'image-session'},returnContext:{surface:'palette-workshop',targetSff:state.filename}};this.closeInlineTemplateCompanion(state);state.inlineSource?.detach?.();service.openSource(seed,context);service.rebindSourceContext(seed,context);const surfaceId=`palette-inline:${state.filename.toLowerCase()}`;state.inlineSource={filename:seed,detach:service.attachSource(seed,surfaceId,session=>state.post({type:'paletteWorkspaceSession',session}))};const panel=this.inlinePanel(state);await panel.webview.postMessage({type:'paletteImageSessionProgress',message:'Restoring the saved decoded-image cache and template workspace…',restoring:true});this.restorePaletteImageSession(seed,panel,chosen.filename,chosen.loaded,{organizer:{templateSource:{kind:'image-session',indexed:false,root:path.dirname(chosen.filename)}}});return true;
    }
    if(action==='templateChooseImages'||action==='templateScanFolder'){
      const chosen=await this.chooseCollectiveFiles(action==='templateScanFolder',this.inlinePanel(state));if(!chosen)return true;
      return this.activateInlineTemplate(state,chosen);
    }
    if(action==='imageCleanChooseImages'||action==='imageCleanScanFolder'){
      const chosen=await this.chooseImageCleanFiles(action==='imageCleanScanFolder');if(!chosen)return true;
      if(chosen.repair.length){const detail=chosen.repair.slice(0,20).map(item=>`${path.basename(item.filename)} — ${item.reason}`).join('\n')+(chosen.repair.length>20?'\n…':'')+'\n\nImage Clean itself accepts only indexed working copies with at most 256 colors. Repair is optional: cancel if you prefer to reject these files.';const answer=await vscode.window.showWarningMessage('Some selected images need repair/indexing before Image Clean.',{modal:true,detail},'Open Repair Path');if(answer==='Open Repair Path')await vscode.commands.executeCommand('sff.openCreator',vscode.Uri.file(state.filename),{imageCleanRepairSources:chosen.paths,refreshDraft:true});return true}
      return this.activateInlineImageClean(state,chosen);
    }
    if(action==='templateLoadPalette'){
      const picked=await vscode.window.showOpenDialog({title:'Load optional palette index reference',canSelectMany:false,canSelectFiles:true,canSelectFolders:false,filters:{'ACT or indexed PNG palette':['act','png']}});if(!picked?.[0])return true;
      const filename=path.resolve(picked[0].fsPath),order=/\.act$/i.test(filename)?await actOrder(state.filename,'Optional template palette order'):INDEX_ORDER;if(!order)return true;
      const bytes=fs.readFileSync(filename),colors=colorsFromFile(filename,order),service=paletteWorkspaceService(),session=service.snapshot(state.filename);
      service.mutate(state.filename,{family:{...session.family,template:{...session.family.template,indexAuthority:{filename,byteHash:hash(bytes),byteLength:bytes.length,colorCount:colors.length,colors,tableOrder:order}}}});
      return true;
    }
    if(action==='sync'){
      const service=paletteWorkspaceService(),session=service.snapshot(state.filename);
      const next=service.mutate(state.filename,paletteSyncNavigationPatch(session));
      this.postFamily(state,next);this.postSyncedImages(state);return true;
    }
    if(action==='slotCompactionPreview'){
      this.revokeSlotCompaction(state.filename);const service=paletteWorkspaceService(),session=service.snapshot(state.filename),archive=readSff(state.filename),registry=this.domainSnapshot(state.filename),request={group:message.group,start:message.start,end:message.end,reservedNumbers:Array.isArray(message.reservedNumbers)?message.reservedNumbers:[]},review=compactPaletteSlots({palettes:archive.palettes, ...request});
      if(!review.reviewedCount)throw new Error('No occupied palette slots are inside that group and range.');
      const shifted=review.rows.filter(item=>item.changed).map(item=>({from:item.from,to:item.to})),references=this.reviewedReferenceFiles(state.filename,shifted);
      const operationId=`slot-compact-${crypto.randomBytes(12).toString('hex')}`,reviewInput={operationId,proposals:review.proposals,aliasDecisions:{},referenceFiles:references.referenceFiles,evidenceFiles:[],promptProjectUpdates:true},full=reverseSync.normalizePlan({sffFilename:state.filename,metadataFilename:registry.filename,archiveKey:registry.archiveKey,...reviewInput}),plan=JSON.parse(JSON.stringify(full,(key,value)=>key.startsWith('_')?undefined:value)),publicReview={reviewHash:review.reviewHash,group:review.group,start:review.start,end:review.end,reservedNumbers:review.reservedNumbers,reviewedCount:review.reviewedCount,changeCount:review.changeCount,rows:review.rows.map(item=>({from:item.from,to:item.to,status:item.status,linked:item.linked,changed:item.changed})),references:references.summary,blockers:plan.blockers.map(item=>({code:item.code,message:item.message||''}))};
      if(references.blocked)publicReview.blockers.push({code:'SOURCE_REFERENCE_REVIEW_REQUIRED',message:references.summary.incomplete?'The bounded code-reference audit is incomplete. Narrow the workspace or reduce source size before compacting.':'Supported or dynamic palette references may need manual updates. Review and update those source references first; IKEMaker will not rewrite heuristic matches.'});publicReview.omittedRowCount=Math.max(0,publicReview.rows.length-200);publicReview.rows=publicReview.rows.slice(0,200);const ready=review.changeCount>0&&plan.ready&&!references.blocked;this.slotCompactionAuthority.begin(state.filename,{reviewHash:review.reviewHash,registryByteHash:registry.byteHash,registryRevision:registry.document.revision,reviewInput,plan,shifted,auditFingerprint:references.auditFingerprint});const actionToken=ready?this.slotCompactionAuthority.issue(state.filename,'build',session.revision+1):'';service.mutate(state.filename,{slotCompaction:{status:!review.changeCount?'no-changes':ready?'reviewed':'blocked',request,review:publicReview,actionToken,plan:null,reviewInput:null,manifest:null,verification:null,receiptFile:'',error:publicReview.blockers.map(item=>item.message||item.code).join(' ')}});return true;
    }
    if(action==='slotCompactionBuild'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename);this.slotCompactionAuthority.consume(state.filename,'build',session.revision,message.actionToken);if(session.slotCompaction.status!=='reviewed')throw new Error('Preview a ready palette-number compaction first.');const input=this.compactionWriterInput(state,session),result=reverseSync.buildCandidate(input);this.slotCompactionAuthority.update(state.filename,{manifest:result.manifest});const actionToken=this.slotCompactionAuthority.issue(state.filename,'compare',session.revision+1);service.mutate(state.filename,{slotCompaction:{...session.slotCompaction,status:'built',actionToken,manifest:result.manifest,verification:null,error:''}});return true}
    if(action==='slotCompactionCompare'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename);this.slotCompactionAuthority.consume(state.filename,'compare',session.revision,message.actionToken);const manifest=session.slotCompaction?.manifest;if(!manifest)throw new Error('Build the palette-number candidate first.');const result=reverseSync.verifyCandidate({...this.compactionWriterInput(state,session),manifest});this.slotCompactionAuthority.update(state.filename,{verification:result.verification});const actionToken=this.slotCompactionAuthority.issue(state.filename,'adopt',session.revision+1);service.mutate(state.filename,{slotCompaction:{...session.slotCompaction,status:'verified',actionToken,verification:result.verification,error:''}});return true}
    if(action==='slotCompactionAdopt'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),compact=session.slotCompaction||{};this.slotCompactionAuthority.consume(state.filename,'adopt',session.revision,message.actionToken);if(!compact.manifest||!compact.verification?.verified)throw new Error('Compare the palette-number candidate first.');const answer=await vscode.window.showWarningMessage('Apply this reviewed palette-number compaction?',{modal:true,detail:'The SFF and Palette Domain metadata change together. Palette colors, physical order, links, sprites, other groups, and preserved gaps stay unchanged. Source-code references are never rewritten by this flow.'},'Apply Compaction');if(answer!=='Apply Compaction'){const actionToken=this.slotCompactionAuthority.issue(state.filename,'adopt',session.revision+1);service.mutate(state.filename,{slotCompaction:{...compact,actionToken}});return true}let result;try{result=reverseSync.adopt({...this.compactionWriterInput(state,session),manifest:compact.manifest,expectedVerificationHash:compact.verification.verificationHash})}catch(error){if(!error.committed||!error.receiptFile)throw error;const refreshed=service.refresh(state.filename,{acceptTarget:true}),actionToken=this.slotCompactionAuthority.issue(state.filename,'recover',refreshed.revision+1);service.mutate(state.filename,{slotCompaction:{...compact,status:'committed-unverified',actionToken,receiptFile:error.receiptFile,error:'Files were committed, but post-write verification could not be confirmed. Verify the applied result before continuing.'}});return true}const refreshed=service.refresh(state.filename,{acceptTarget:true}),actionToken=this.slotCompactionAuthority.issue(state.filename,'undo',refreshed.revision+1);service.mutate(state.filename,{slotCompaction:{...compact,status:'adopted',actionToken,receiptFile:result.receiptFile,error:''}});return true}
    if(action==='slotCompactionRecover'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),receiptFile=session.slotCompaction?.receiptFile;this.slotCompactionAuthority.consume(state.filename,'recover',session.revision,message.actionToken);if(!receiptFile)throw new Error('No committed palette-number receipt is available.');let result;try{result=reverseSync.recover({metadataFilename:this.domainSnapshot(state.filename).filename,receiptFile})}catch(error){const actionToken=this.slotCompactionAuthority.issue(state.filename,'recover',session.revision+1);service.mutate(state.filename,{slotCompaction:{...session.slotCompaction,status:'recovery-blocked',actionToken,error:`Recovery is blocked by external file drift: ${error.message}`}});return true}if(result.status!=='adopted'){const refreshed=service.refresh(state.filename,{acceptTarget:true});service.mutate(state.filename,{slotCompaction:{...refreshed.slotCompaction,status:'rolled-back',actionToken:'',error:'The transaction is rolled back. Preview exact mapping again before retrying.'}});this.revokeSlotCompaction(state.filename);return true}try{reverseSync.verifyAdopted({receiptFile})}catch(error){const refreshed=service.refresh(state.filename,{acceptTarget:true}),actionToken=this.slotCompactionAuthority.issue(state.filename,'recover',refreshed.revision+1);service.mutate(state.filename,{slotCompaction:{...session.slotCompaction,receiptFile,status:'recovery-blocked',actionToken,error:`The applied result could not be verified yet: ${error.message}`}});return true}const refreshed=service.refresh(state.filename,{acceptTarget:true}),actionToken=this.slotCompactionAuthority.issue(state.filename,'undo',refreshed.revision+1);service.mutate(state.filename,{slotCompaction:{...session.slotCompaction,status:'adopted',actionToken,error:''}});return true}
    if(action==='slotCompactionUndo'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),receiptFile=session.slotCompaction?.receiptFile;this.slotCompactionAuthority.consume(state.filename,'undo',session.revision,message.actionToken);if(!receiptFile)throw new Error('No palette-number compaction receipt is available.');reverseSync.undo({metadataFilename:this.domainSnapshot(state.filename).filename,receiptFile});const refreshed=service.refresh(state.filename,{acceptTarget:true});service.mutate(state.filename,{slotCompaction:{...refreshed.slotCompaction,status:'undone',actionToken:'',error:''}});this.revokeSlotCompaction(state.filename);return true}
    if(action==='familyPaletteImagesRegister'){
      this.requireSyncedImageTemplate(state);
      const picked=await vscode.window.showOpenDialog({title:'Register indexed palette images',canSelectFiles:true,canSelectFolders:false,canSelectMany:true,filters:{'Indexed PNG':['png']}});if(!picked?.length)return true;if(picked.length>256)throw new Error('Choose at most 256 indexed PNG files in one review.');this.beginSyncedImageIntake(state,{chosenPaths:picked.map(item=>item.fsPath)});return true;
    }
    if(action==='familyPaletteImagesManage'){
      const snapshot=this.domainSnapshot(state.filename);
      const template=this.requireSyncedImageTemplate(state,snapshot);
      const records=(snapshot.archive?.syncedPaletteImages||[]).filter(item=>!template.adopted||item.templateRecordId===template.record.recordId);if(!records.length)throw new Error('No palette-image registrations are saved for this SFF yet.');
      const picked=await vscode.window.showQuickPick(records.map(item=>({label:path.basename(item.outputPath),description:`${item.coordinate.group},${item.coordinate.number} · ${item.enabled===false?'disabled':'enabled'}`,detail:item.outputPath,recordId:item.recordId})),{title:'Manage palette-image registrations',placeHolder:`Choose up to 256 of ${records.length} registration${records.length===1?'':'s'}`,canPickMany:true,ignoreFocusOut:true});if(!picked?.length)return true;if(picked.length>256)throw new Error(`Choose at most 256 registrations per review. ${records.length} are available; none were selected automatically.`);this.beginSyncedImageIntake(state,{registrationIds:picked.map(item=>item.recordId)});return true;
    }
    if(action==='familyPaletteImagePatch'){
      const rowId=String(message.rowId||''),rowAction=String(message.rowAction||''),allowed={rowId,action:rowAction};if(message.paletteCandidateId)allowed.paletteCandidateId=String(message.paletteCandidateId);if(typeof message.enabled==='boolean')allowed.enabled=message.enabled;if(rowAction==='relink'){const targetRowId=state.paletteImages?.relinkTargets?.[rowId];if(!targetRowId)throw new Error('The relink target is stale. Choose Relink again.');allowed.targetRowId=targetRowId;}this.patchSyncedImageIntake(state,allowed);return true;
    }
    if(action==='familyPaletteImageRelink'){
      const target=(state.paletteImages?.rows||[]).find(item=>item.rowId===String(message.rowId||'')&&item.kind==='existing');if(!target?.registrationId)throw new Error('The selected registration row is stale. Open Manage registrations again.');
      const picked=await vscode.window.showOpenDialog({title:`Relink ${target.displayName}`,canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{'Indexed PNG':['png']}});if(!picked?.[0])return true;
      this.beginSyncedImageIntake(state,{chosenPaths:[picked[0].fsPath],registrationIds:[target.registrationId]});const chosen=state.paletteImages.rows.find(item=>item.kind==='chosen'),existing=state.paletteImages.rows.find(item=>item.kind==='existing');state.paletteImages.relinkTargets={[chosen.rowId]:existing.rowId};if(chosen.suggestedCandidateId)this.patchSyncedImageIntake(state,{rowId:chosen.rowId,action:'relink',targetRowId:existing.rowId,paletteCandidateId:chosen.suggestedCandidateId});else{state.paletteImages.status='Choose the exact embedded palette, then review the relink.';this.postSyncedImages(state);}return true;
    }
    if(action==='familyPaletteImagesReview'){
      this.requireSyncedImageTemplate(state);
      if(!state.paletteImages?.intakeToken||!state.paletteImages.canReview)throw new Error('Complete at least one valid palette-image change before review.');const review=this.syncedImageAuthoring.preview({intakeToken:state.paletteImages.intakeToken,archive:readSff(state.filename),registrySnapshot:this.domainSnapshot(state.filename)});state.paletteImages={...state.paletteImages,intakeToken:'',canReview:false,review,error:'',status:'Exact metadata-only review ready. SFF and image files remain unchanged.'};this.postSyncedImages(state);return true;
    }
    if(action==='familyPaletteImagesApply'){
      const template=this.requireSyncedImageTemplate(state);
      const token=state.paletteImages?.review?.reviewToken;
      if(!token)throw new Error('Review the exact registration changes before saving.');
      state.paletteImages.review=null;
      const service=paletteWorkspaceService();
      const adoption=template.adopted?state.adoptedFamilyRegistration:null;
      const assertAdoptedFiles=adoption?phase=>{
        if(phase==='before')this.requireSyncedImageTemplate(state);
        if(adoptedFamilyFileStamp(state.filename)!==adoption.sffStamp||
            adoptedFamilyFileStamp(adoption.authority.filename)!==adoption.templateStamp) {
          throw new Error('The adopted SFF or indexed template changed during registration.');
        }
      }:undefined;
      try {
        const result=this.syncedImageAuthoring.apply(token,{
          filename:state.filename,registry:this.domainRegistry(state.filename),assertAdoptedFiles
        });
        const snapshot=this.domainSnapshot(state.filename);
        const binding=adoption&&!result.committedStale
          ?this.checkAdoptedFamilyRegistration(state,service.snapshot(state.filename),snapshot,result):null;
        const committedStale=Boolean(result.committedStale||binding?.error);
        const error=committedStale
          ? 'Palette-image metadata was saved, but the live authority changed. Reload and review before continuing.' : '';
        if(committedStale&&adoption){
          this.resetSyncedImageDraft(state);
          state.adoptedFamilyRegistration={error};
        }
        state.paletteImages={...state.paletteImages,intakeToken:'',rows:[],canReview:false,review:null,error,
          status:committedStale?'Metadata committed; live review required.':
            'Registrations saved. Metadata only; SFF and image files were unchanged.',committedStale};
        service.mutate(state.filename,{domains:{registryByteHash:snapshot.byteHash,
          registryRevision:snapshot.document.revision,readOnly:false,error}});
        this.postFamily(state);
        this.postSyncedImages(state);
      } catch(error) {
        let snapshot=null;
        try { snapshot=this.domainSnapshot(state.filename); } catch(_) {}
        const committed=error.committed===true;
        state.paletteImages={...state.paletteImages,intakeToken:'',rows:[],canReview:false,review:null,error:error.message,
          status:committed?'Metadata was or may have been committed. Reload and review before continuing.':'Nothing was saved. Start a fresh review.',
          committedStale:committed||Boolean(state.paletteImages.committedStale)};
        if(committed&&snapshot&&!snapshot.readOnly){
          service.mutate(state.filename,{domains:{registryByteHash:snapshot.byteHash,
            registryRevision:snapshot.document.revision,readOnly:false,
            error:'Palette-image metadata may have committed but post-save verification failed. Reload and review.'}});
        }
        this.postSyncedImages(state);
      }
      return true;
    }
    if(action==='familyPaletteImagesDiscard'){this.syncedImageAuthoring.revoke(state.filename);state.paletteImages={intakeToken:'',rows:[],relinkTargets:{},canReview:false,review:null,status:'Palette-image draft discarded. No files or metadata changed.',error:'',committedStale:Boolean(state.paletteImages?.committedStale)};this.postSyncedImages(state);return true}
    if(action==='findUsefulAnimation'){try{const found=this.usefulSearch(state);state.post({type:'paletteUsefulAnimation',model:found.public});}catch(error){state.usefulSearch=null;state.post({type:'paletteUsefulAnimation',model:{available:false,reason:error.message,searchId:'',suggestions:[],mode:'error'}});}return true}
    if(action==='useUsefulAnimation'){
      const {fresh,suggestion}=this.exactUsefulChoice(state,message),archive=readSff(state.filename),service=paletteWorkspaceService(),session=service.snapshot(state.filename);
      if(suggestion.kind==='sprite'){const sprite=archive.sprites[suggestion.thumbnailSprite.physicalIndex];if(!sprite)throw new Error('The suggested sprite changed. Find suggestions again.');state.usefulPreview=null;service.mutate(state.filename,{selection:{sprite:{physicalIndex:sprite.index,group:sprite.group,number:sprite.number}}});state.post({type:'paletteUsefulAnimationApplied',message:`Using sprite ${sprite.group},${sprite.number} as the static palette preview.`});return true}
      const actions=require('./air_preview_model').parseAir(fresh.airText),selected=actions.find(item=>item.number===suggestion.actionNumber&&item.line===suggestion.sourceLine),frame=selected?.frames?.[suggestion.firstFrameIndex];if(!frame)throw new Error('The suggested AIR action changed. Find suggestions again.');const matches=archive.sprites.filter(sprite=>sprite.group===frame.group&&sprite.number===frame.index);if(matches.length!==1)throw new Error('The suggested AIR frame no longer resolves to one exact SFF sprite.');state.usefulPreview={palettePhysicalIndex:fresh.palette.physicalIndex,sffHash:fresh.sffHash,defPath:fresh.defPath,defHash:fresh.defHash,assignmentHash:fresh.assignmentHash,airPath:fresh.airPath,air:{expectedHash:fresh.airHash,actualHash:fresh.airHash,text:fresh.airText,actionNumber:suggestion.actionNumber,frameIndex:suggestion.firstFrameIndex,sourceLine:frame.line,referencedSprite:{group:frame.group,number:frame.index}}};service.mutate(state.filename,{selection:{sprite:{physicalIndex:matches[0].index,group:matches[0].group,number:matches[0].number}}});state.post({type:'paletteUsefulAnimationApplied',message:`Using Action ${suggestion.actionNumber} as the synchronized palette preview.`});return true
    }
    if(action==='openUsefulAnimation'){const {fresh,suggestion}=this.exactUsefulChoice(state,message);if(suggestion.kind==='sprite')throw new Error('This fallback is a static sprite, not an AIR action.');const airViewer=require('./air_viewer'),opened=await airViewer.openAirPreview(vscode.Uri.file(fresh.airPath),{preserveFocus:false,action:suggestion.actionNumber});if(!opened)return true;const key=path.resolve(state.filename).toLowerCase();if(this.targets.get(key)!==state)return true;const check=this.usefulSearch(state).search;if(check.binding!==fresh.binding)throw new Error('The AIR or palette scope changed while the viewer opened. No stale action was selected.');airViewer.selectAirAction(fresh.airPath,suggestion.actionNumber);return true}
    let retainedCandidate=paletteWorkspaceService().snapshot(state.filename);const observedCandidateStale=retainedCandidate.candidate?.baseline&&this.candidateStale(state,retainedCandidate),effectiveCandidateStale=latchCandidateStale(retainedCandidate.candidate?.stale,observedCandidateStale);if(observedCandidateStale&&!retainedCandidate.candidate.stale){retainedCandidate=paletteWorkspaceService().mutate(state.filename,{candidate:{...retainedCandidate.candidate,stale:true,status:'Candidate authority changed; only exact reload or baseline restore is allowed.'}})}if(effectiveCandidateStale&&!['candidateReload','candidateRestore','candidateCancel','libraryRefresh','librarySelection','removeAddedSources','clearAddedSources'].includes(action))throw new Error('The retained palette candidate is stale and read-only. Reload that exact file as new evidence or restore the prior draft.');
    if(action==='library'){paletteWorkspaceService().mutate(state.filename,{context:{section:'library-candidates'}});this.sendLibrary(state);return true}
    if(action==='libraryRefresh'){this.sendLibrary(state);return true}
    if(action==='librarySelection'){const removable=new Set(this.libraryItems(state).items.filter(item=>item.removable).map(item=>item.id));state.selectedSourceIds=new Set((message.ids||[]).map(String).filter(id=>removable.has(id)));this.sendLibrary(state);return true}
    if(action==='removeAddedSources'){this.removeAddedSources(state,message.ids||[...state.selectedSourceIds],false);return true}
    if(action==='clearAddedSources'){this.removeAddedSources(state,[],true);return true}
    if(action==='librarySave'){await this.saveToLibrary(state);return true}
    if(action==='libraryRename'){await this.renameLibraryItem(state,message.index);return true}
    if(action==='libraryDuplicate'){await this.duplicateLibraryItem(state,message.index);return true}
    if(action==='libraryDelete'){await this.deleteLibraryItem(state,message.index);return true}
    if(action==='candidateSelect'){this.previewCandidate(state,message.index);this.sendLibrary(state);return true}
    if(action==='candidateReload'){this.reloadCandidate(state);this.sendLibrary(state);return true}
    if(action==='candidateRestore'||action==='candidateCancel'){this.restoreCandidate(state);this.sendLibrary(state);return true}
    if(action==='candidateChoose'){this.chooseCandidate(state);this.sendLibrary(state);return true}
    if(action==='interactionRevertChanged'){const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename),archive=readSff(state.filename),palette=exactPalette(archive,session.selection.palette);if(session.candidate?.active&&this.candidateStale(state,session))throw new Error('The palette candidate or target changed. Reload or restore before reverting.');const embedded=paletteRgba(archive,palette.index),current=this.currentColors(archive,session,palette),applied=applyChangedRevertSession(session,palette,embedded,current,message,{now:new Date().toISOString()});service.mutate(state.filename,applied.patch);if(session.candidate?.active)this.sendLibrary(state);return true}
    if(action==='candidateRevertIndex'){const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename);if(!session.candidate?.active)throw new Error('Preview a current palette candidate before reverting one of its indexes.');if(this.candidateStale(state,session))throw new Error('The palette candidate or target changed. Reload or restore before reverting.');const archive=readSff(state.filename),palette=exactPalette(archive,session.selection.palette),embedded=paletteRgba(archive,palette.index),retained=session.candidate.baseline.preview.dirty?session.candidate.baseline.preview.colors:embedded,baseline=message.baseline==='embedded'?'embedded':'retained',result=interactionModel.revertExactIndex(this.currentColors(archive,session,palette),baseline==='embedded'?embedded:retained,session.interaction,message.index,baseline,{now:new Date().toISOString()});service.mutate(state.filename,{preview:{...session.preview,dirty:true,stale:false,colors:result.colors,label:`Candidate with index ${result.index} reverted to ${result.baseline}`},interaction:result.interaction,candidate:{...session.candidate,status:`Index ${result.index} reverted to the exact ${result.baseline} baseline; Undo remains available.`},facts:{preview:'candidate'},applyAllowed:session.candidate.baseline.applyAllowed});this.sendLibrary(state);return true}
    if(action==='candidateMetadata'){const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename);if(!session.candidate?.active)throw new Error('Preview a candidate before adding display labels.');service.mutate(state.filename,{candidate:{...session.candidate,displayMetadata:candidateComparisonModel.normalizeDisplayMetadata(message.metadata)}});this.sendLibrary(state);return true}
    if(action==='previewSetSave'){await this.savePreviewSet(state);return true}
    if(action==='previewSetOpen'){await this.openPreviewSet(state,message.id);return true}
    if(action==='previewSetDelete'){this.deletePreviewSet(state,message.id);return true}
    if(action==='selectiveTransferPrepare'){this.prepareSelectiveTransfer(state,message);return true}
    if(action==='selectiveTransferDiscard'){this.discardSelectiveTransfer(state);return true}
    if(action==='selectiveTransferApply'){await this.applySelectiveTransfer(state);return true}
    if(action==='externalConflictInspect'){this.inspectExternalConflict(state);return true}
    if(action==='externalConflictKeep'){this.keepExternalDraft(state);return true}
    if(action==='externalConflictReload'){this.reloadExternalSource(state);return true}
    if(action==='externalConflictResolve'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),review=this.assertExternalReviewCurrent(state,session.externalConflict);service.mutate(state.filename,{externalConflict:externalConflict.resolve(review,message.index,message.choice)});return true}
    if(action==='externalConflictAccept'){this.acceptExternalRebase(state);return true}
    if(action==='externalConflictCancel'){paletteWorkspaceService().mutate(state.filename,{externalConflict:null});return true}
    if(paletteWorkspaceService().snapshot(state.filename).candidate?.active&&['preview','add','replace','edit','export','applyPalettePreview'].includes(action))this.restoreCandidate(state);
    if(['temporaryCreate','temporaryRename','temporaryAttachOwner','temporaryDetachOwner','temporaryMakePermanent'].includes(action)&&(!message.registryHash||!message.sffHash))throw new Error('Temporary palette lifecycle action lacks reviewed registry/SFF authority.');
    if(['temporaryCreate','temporaryRename','temporaryAttachOwner','temporaryDetachOwner','temporaryMakePermanent'].includes(action)) {
      const owner=this.temporaryOwner(state.filename),observed=owner.snapshot(state.filename);
      if(observed.readOnly)throw new Error(`Temporary palette lifecycle is read-only: ${observed.error}`);
      const expected={registryHash:String(message.registryHash),sffHash:String(message.sffHash)};
      let operation;
      if(action==='temporaryCreate') {
        const session=paletteWorkspaceService().assertApplicable(state.filename),archive=readSff(state.filename),palette=exactPalette(archive,session.selection.palette),sprite=archive.sprites[Number(session.selection.sprite.physicalIndex)];
        if(!sprite||sprite.group!==Number(session.selection.sprite.group)||sprite.number!==Number(session.selection.sprite.number)||sprite.paletteIndex!==palette.index)throw new Error('Select one exact placeholder sprite that uses the selected palette.');
        const entryId=`sprite:${sprite.group},${sprite.number}`,lifecycleId=String(message.lifecycleId||'').trim();
        operation={kind:'create',record:{lifecycleId,paletteId:`${palette.group},${palette.number}`,name:String(message.name||lifecycleId),note:String(message.note||''),ownerSpriteIds:[entryId],owners:[{ownerId:String(message.ownerId||`manual:${entryId}`),entryId,group:sprite.group,number:sprite.number}]}};
      } else if(action==='temporaryAttachOwner') {
        const session=paletteWorkspaceService().assertApplicable(state.filename),archive=readSff(state.filename),sprite=archive.sprites[Number(session.selection.sprite.physicalIndex)],record=observed.document.records.find(item=>item.lifecycleId===message.lifecycleId),palette=record&&archive.palettes.find(item=>`${item.group},${item.number}`===record.paletteId);
        if(!sprite||!record||!palette||sprite.paletteIndex!==palette.index)throw new Error('The selected sprite does not use this temporary palette.');
        const entryId=`sprite:${sprite.group},${sprite.number}`;
        operation={kind:'attachOwner',lifecycleId:record.lifecycleId,owner:{ownerId:String(message.ownerId||`manual:${entryId}`),entryId,group:sprite.group,number:sprite.number}};
      } else if(action==='temporaryRename') operation={kind:'rename',lifecycleId:String(message.lifecycleId||''),name:String(message.name||''),note:String(message.note||'')};
      else if(action==='temporaryDetachOwner') operation={kind:'detachOwner',lifecycleId:String(message.lifecycleId||''),ownerId:String(message.ownerId||'')};
      else operation={kind:'makePermanent',lifecycleId:String(message.lifecycleId||'')};
      const result=owner.update(state.filename,expected,operation);
      if(result.proposalOnly){state.post({type:'paletteTemporaryProposal',result:result.result,cleanup:{eligible:result.cleanup.eligible,blocked:result.cleanup.blocked},message:'Owner removal produced a reviewed cleanup proposal only. The active SFF and lifecycle registry are unchanged.'});return true}
      this.postTemporary(state);state.post({type:'paletteTemporaryLifecycleOutput',result:result.result,receiptFile:result.receiptFile,activeSffChanged:false,paletteDeleted:false});return true;
    }
    if(action==='bulkPrepare'){const folder=await vscode.window.showOpenDialog({title:'Choose explicit palette gallery root',canSelectFiles:false,canSelectFolders:true,canSelectMany:false});if(!folder?.[0])return true;let templateFilename='';if(message.template===true){const picked=await vscode.window.showOpenDialog({title:'Choose exact indexed PNG render template',canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{'Indexed PNG':['png']}});if(!picked?.[0])return true;templateFilename=picked[0].fsPath}const service=paletteWorkspaceService(),before=service.snapshot(state.filename),registry=this.domainSnapshot(state.filename);if(registry.readOnly)throw new Error('Palette metadata is read-only; repair it before binding named groups.');const archive=readSff(state.filename),coordinate=item=>`${item.group},${item.number}`,domainIds=palette=>registry.archive.domains.filter(domain=>(domain.paletteIds||[]).some(item=>coordinate(item)===coordinate(palette))).map(domain=>domain.id),remapIds=palette=>registry.archive.remapPalGroups.filter(group=>(group.paletteIds||[]).some(item=>coordinate(item)===coordinate(palette))).map(group=>group.id),names=registry.archive.paletteNames||{},selections=archive.palettes.map(palette=>({physicalIndex:palette.index,group:palette.group,number:palette.number,name:names[coordinate(palette)]?.name||'',domainIds:domainIds(palette),remapPalGroupIds:remapIds(palette)})),scan=bulkScanner.scan(folder[0].fsPath);let updateDecisions=[];if(message.mode==='reviewed-update'&&scan.inventory.entries.length){const answer=await vscode.window.showWarningMessage(`Review updates to ${scan.inventory.entries.length} existing gallery artifact(s)?`,{modal:true,detail:scan.inventory.entries.slice(0,100).map(item=>`${item.relative} · ${item.byteHash}`).join('\n')},'Approve Exact Old Hashes');if(answer!=='Approve Exact Old Hashes')return true;updateDecisions=scan.inventory.entries.map(item=>({relative:item.relative,expectedOldHash:item.byteHash}))}const current=service.snapshot(state.filename);if(current.revision!==before.revision)throw new Error('Palette Workspace changed while gallery options were open.');const saved=this.bulkOwner(state.filename).startSff(state.filename,selections,{revision:registry.document.revision,byteHash:registry.byteHash,archiveKey:registry.archiveKey},{galleryRoot:folder[0].fsPath,templateFilename,formats:message.formats||['act','gpl','swatch'],mode:message.mode||'append',direction:message.direction||'game-to-gallery',actOrder:message.actOrder||'index',perGroupFolders:message.perGroupFolders!==false,includeNames:message.includeNames!==false,filters:{domainIds:before.domains.selectedDomainIds,remapPalGroupIds:before.domains.selectedRemapPalGroupIds},updateDecisions});service.mutate(state.filename,{bulk:{operationId:saved.head.operationId,headByteHash:saved.headByteHash,revision:saved.head.revision,galleryRoot:folder[0].fsPath,status:'reviewed-plan',error:''}});return true}
    if (action==='bulkWrite') {
      const service=paletteWorkspaceService(),session=service.snapshot(state.filename);
      const {operationId,headByteHash,galleryRoot}=session.bulk;
      if(!operationId)throw Error('Prepare and review a bulk gallery plan first.');
      const owner=this.bulkOwner(state.filename),saved=owner.snapshot(operationId),expectedRegistry=saved.source.registryEvidence;
      const checkRegistry=()=>{
        const observed=this.domainSnapshot(state.filename);
        if(expectedRegistry&&(observed.readOnly||observed.document.revision!==expectedRegistry.revision||
            observed.byteHash!==expectedRegistry.byteHash||observed.archiveKey!==expectedRegistry.archiveKey)) throw Error('Named palette metadata changed after gallery review. Prepare a new exact plan.');
      };
      checkRegistry();
      const prepared=await this.runCollectiveIntake('Prepare reviewed palette gallery files',options=>owner.prepareWrite(operationId,headByteHash,galleryRoot,options));
      if(!prepared)return true;
      const {summary}=prepared,lines=summary.files.slice(0,60).map(row=>(row.overwrites?'Replace ':'Create ')+row.filename+' · '+row.bytes+' bytes');
      if(summary.files.length>lines.length)lines.push((summary.files.length-lines.length)+' additional planned destinations are listed in Files in this plan.');
      const skipLines=summary.skipped.slice(0,20).map(row=>'Palette '+row.label+' · '+row.reason);
      const detail=[summary.fileCount+' files · '+summary.totalBytes+' bytes · '+summary.overwriteCount+' reviewed replacements',
        'Destination '+summary.root, summary.skipped.length+' palettes skipped by review filters',...skipLines,...lines].join('\n');
      const answer=await vscode.window.showWarningMessage('Write the exact reviewed gallery batch?',{modal:true,detail},'Write batch');
      if(answer!=='Write batch')return true;
      const current=service.snapshot(state.filename);
      if(current.bulk.operationId!==operationId||current.bulk.headByteHash!==headByteHash||current.bulk.galleryRoot!==galleryRoot)throw Error('The retained gallery plan changed during review.');
      checkRegistry();
      const result=owner.writePrepared(operationId,headByteHash,galleryRoot,prepared);
      service.mutate(state.filename,{bulk:{...current.bulk,status:'verified',receiptFile:result.receiptFile,receiptHash:result.receipt.receiptHash}});
      state.post({type:'paletteBulkGalleryOutput',result});
      return true;
    }
    if(action==='replacementRuleToggle'||action==='replacementRuleDelete'||action==='replacementRuleEdit'){const owner=this.replacementOwner(state.filename),saved=owner.read(),rule=saved.document.rules.find(item=>item.id===String(message.ruleId||''));if(!rule)throw new Error('The selected replacement rule no longer exists.');if(action==='replacementRuleDelete')owner.remove(saved.byteHash,rule.id);else{let next={...rule,enabled:action==='replacementRuleToggle'?!rule.enabled:rule.enabled,updatedAt:new Date().toISOString()};delete next.ruleHash;if(action==='replacementRuleEdit'){const value=await vscode.window.showInputBox({title:'Exact destination index and reason',value:`${rule.destinationIndex} | ${rule.reason}`,prompt:'Format: index | reason. Matching remains exact and fingerprint-bound.'});if(value==null)return true;const match=/^\s*(\d{1,3})\s*\|\s*(.*)$/.exec(value);if(!match||Number(match[1])>255)throw new Error('Enter an exact destination index from 0 through 255, then | and an optional reason.');next.destinationIndex=Number(match[1]);next.reason=match[2].slice(0,500);const archive=readSff(state.filename),selected=archive.palettes[paletteWorkspaceService().snapshot(state.filename).selection.palette.physicalIndex];if(selected)next.destinationRgba=paletteRgba(archive,selected.index)[next.destinationIndex];}owner.upsert(saved.byteHash,normalizeRule(next));}this.postFamily(state);return true}
    if(action==='replacementRulesExport'){const uri=await vscode.window.showSaveDialog({title:'Export exact replacement rules',filters:{'IKEMaker replacement rules':['json']},defaultUri:vscode.Uri.file(path.join(this.projectRoot(state.filename),'palette-replacement-rules.json'))});if(!uri)return true;transactionalWrite(fs,uri.fsPath,this.replacementOwner(state.filename).export(),mutationOptions(state.filename,'palette-replacement-rules-export',{allowExisting:false,journal:false}));return true}
    if(action==='replacementRulesImport'){const picked=await vscode.window.showOpenDialog({title:'Import exact replacement rules',canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{'IKEMaker replacement rules':['json']}});if(!picked?.[0])return true;const owner=this.replacementOwner(state.filename),saved=owner.read();owner.import(saved.byteHash,fs.readFileSync(picked[0].fsPath),'merge');this.postFamily(state);return true}
    if(action==='familyConfigure'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),config={...session.family.config,scope:message.scope||session.family.config.scope,namedMappingIds:message.namedMappingIds||session.family.config.namedMappingIds,explicitRangeMappings:message.explicitRangeMappings||[],aliasDecisions:{}};service.mutate(state.filename,{family:{...session.family,config,error:'',summary:null}});return true}
    if(action==='familyStart'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),config={scope:message.scope||'both',namedMappingIds:message.namedMappingIds||session.domains.selectedRemapPalGroupIds,explicitRangeMappings:message.explicitRangeMappings||[],aliasDecisions:message.aliasDecisions||{},defaults:message.defaults||{}},context=this.familyContext(state,session,config),assignment=familyColors.createState({candidate:context.candidate,expansionPlan:context.expansionPlan,defaults:config.defaults});service.mutate(state.filename,{family:{status:'browsing',error:'',config,assignment,summary:null}});return true}
    if(action==='familyAttachTemplate'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),pending=session.context.origin?.surface==='palette-template-intake'?session.context.origin.candidate:null;let filename='';if(pending){const observed=fileEvidence(pending.filename,true);if(observed.byteHash!==pending.byteHash||observed.byteLength!==pending.byteLength)throw new Error('The retained template candidate changed before attachment. Return to its intake review and reopen the current file.');if(!pending.indexed)throw new Error('This retained candidate is true color. Repair it into an indexed PNG before attaching it as the primary template.');filename=observed.filename}else{const picked=await vscode.window.showOpenDialog({title:'Attach reviewed indexed PNG template',canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{'Indexed PNG':['png']}});if(!picked?.[0])return true;filename=path.resolve(picked[0].fsPath)}const registry=this.domainSnapshot(state.filename),bytes=fs.readFileSync(filename),record=(registry.archive.templateRecords||[]).find(item=>item.templateByteHash===hash(bytes)&&(!item.filenameHint||path.resolve(item.filenameHint)===filename)),authority=familyTemplate.loadAuthority(filename,'',record?.zoneDocument||null),purpose=pending?.purpose||'';
      if(['template-expansion','replacement-template'].includes(purpose)&&registry.archive.primaryTemplateRecordId&&!session.family.assignment&&session.selection.palette?.physicalIndex!==null&&session.selection.palette?.physicalIndex!==undefined&&Number.isInteger(Number(session.selection.palette.physicalIndex))){const prior=this.primaryTemplateAuthority(state,registry),archive=readSff(state.filename),palette=exactPalette(archive,session.selection.palette),paletteTopologyHash=crypto.createHash('sha256').update(Buffer.from(paletteRgba(archive,palette.index).flat())).digest('hex');if(authority.paletteHash===paletteTopologyHash){service.mutate(state.filename,{context:{origin:{surface:'palette-template-review',candidate:{purpose,filename,byteHash:hash(bytes),byteLength:bytes.length,indexed:true}}},family:{...session.family,status:'primary-template-review',error:'',template:{authority,purpose,priorPrimaryRecordId:prior.record.recordId,intentionallyUnlistedIndexes:[],plan:null,decisions:[],placementDraft:null,palettePhysicalIndex:palette.index,error:''},output:{status:'none',manifest:null,verification:null,receiptFile:'',receipt:null,error:''}}});return true}}
      const context=this.familyContext(state,session),selected=context.expansionPlan.selections.some(item=>item.physicalIndex===session.selection.palette.physicalIndex)?session.selection.palette.physicalIndex:context.expansionPlan.selections[0]?.physicalIndex,coverage=familyTemplate.visualSwatchCoverage(authority),newIndexes=[...new Set(context.candidate.slotTopology.filter(slot=>slot.kind==='new').map(slot=>slot.destinationIndex).concat(coverage.missingIndexes))].sort((a,b)=>a-b),placementDraft=templatePlacement.create({authorityHash:authority.authorityHash,topologyCandidateHash:context.candidate.candidateHash,sourceWidth:authority.width,sourceHeight:authority.height,indexes:newIndexes});service.mutate(state.filename,{context:{origin:{surface:'palette-template-review',candidate:{purpose,filename,byteHash:hash(bytes),byteLength:bytes.length,indexed:true}}},family:{...session.family,template:{authority,purpose,priorPrimaryRecordId:registry.archive.primaryTemplateRecordId||'',intentionallyUnlistedIndexes:[],plan:null,decisions:[],placementDraft,palettePhysicalIndex:selected,error:''},output:{status:'none',manifest:null,verification:null,receiptFile:'',receipt:null,error:''}}});return true}
    if(action==='familyDetachTemplate'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename);service.mutate(state.filename,{family:{...session.family,template:{authority:null,plan:null,decisions:[],placementDraft:null,palettePhysicalIndex:null,error:''},output:{status:'none',manifest:null,verification:null,receiptFile:'',receipt:null,error:''}}});return true}
    if(action==='familyTemplatePlacement'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),bound=this.familyPlacementContext(state,session,session.family.template?.placementDraft),placementDraft=templatePlacement.revise(bound.placementDraft,message.draftHash,message.index,message.patch||{});service.mutate(state.filename,{family:{...session.family,template:{...session.family.template,placementDraft,plan:null,decisions:placementDraft.decisions,error:''},output:{status:'none',manifest:null,verification:null,receiptFile:'',receipt:null,error:''}}});return true}
    if(action==='familyTemplatePlacementAdvance'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),bound=this.familyPlacementContext(state,session,session.family.template?.placementDraft),revised=templatePlacement.revise(bound.placementDraft,message.draftHash,message.index,message.patch||{}),placementDraft=templatePlacement.navigate(revised,revised.draftHash,'next');service.mutate(state.filename,{family:{...session.family,template:{...session.family.template,placementDraft,plan:null,decisions:placementDraft.decisions,error:''},output:{status:'none',manifest:null,verification:null,receiptFile:'',receipt:null,error:''}}});return true}
    if(action==='familyTemplateNavigate'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),bound=this.familyPlacementContext(state,session,session.family.template?.placementDraft),placementDraft=templatePlacement.navigate(bound.placementDraft,message.draftHash,message.direction);service.mutate(state.filename,{family:{...session.family,template:{...session.family.template,placementDraft}}});return true}
    if(action==='familyTemplateActivateIndex'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),bound=this.familyPlacementContext(state,session,session.family.template?.placementDraft),placementDraft=templatePlacement.activate(bound.placementDraft,message.draftHash,message.index);service.mutate(state.filename,{family:{...session.family,template:{...session.family.template,placementDraft}}});return true}
    if(action==='familyTemplateToggleUnlisted'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),template=session.family.template||{},authority=template.authority;if(!authority)throw new Error('Attach the indexed template before changing swatch coverage.');const index=Number(message.index);if(!Number.isInteger(index)||index<1||index>255)throw new Error('Choose an exact palette index.');const unlisted=new Set(template.intentionallyUnlistedIndexes||[]);if(unlisted.has(index))unlisted.delete(index);else unlisted.add(index);const intentionallyUnlistedIndexes=[...unlisted].sort((a,b)=>a-b),coverage=familyTemplate.visualSwatchCoverage(authority,{intentionallyUnlistedIndexes}),context=this.familyContext(state,session),indexes=[...new Set(context.candidate.slotTopology.filter(slot=>slot.kind==='new').map(slot=>slot.destinationIndex).concat(coverage.missingIndexes))].sort((a,b)=>a-b),prior=template.placementDraft?templatePlacement.normalize(template.placementDraft):null,decisions=prior?.decisions.filter(item=>indexes.includes(item.index))||[],placementDraft=templatePlacement.create({authorityHash:authority.authorityHash,topologyCandidateHash:context.candidate.candidateHash,sourceWidth:authority.width,sourceHeight:authority.height,indexes,activeIndex:indexes.includes(prior?.activeIndex)?prior.activeIndex:indexes[0],decisions});service.mutate(state.filename,{family:{...session.family,template:{...template,intentionallyUnlistedIndexes,placementDraft,plan:null,decisions:placementDraft.decisions,error:''}}});return true}
    if(action==='familyTemplateNudge'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),bound=this.familyPlacementContext(state,session,session.family.template?.placementDraft),placementDraft=templatePlacement.nudge(bound.placementDraft,message.draftHash,message.command||{});service.mutate(state.filename,{family:{...session.family,template:{...session.family.template,placementDraft,plan:null,decisions:placementDraft.decisions,error:''},output:{status:'none',manifest:null,verification:null,receiptFile:'',receipt:null,error:''}}});return true}
    if(action==='familyTemplateDecisions'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),bound=this.familyPlacementContext(state,session,session.family.template?.placementDraft),authority=bound.authority,draft=bound.placementDraft;if(message.draftHash&&message.draftHash!==draft.draftHash)throw new Error('Template placement changed before final review.');const context=bound.context,selected=Number(message.palettePhysicalIndex??session.family.template.palettePhysicalIndex),templateSession={...session,family:{...session.family,template:{...session.family.template,palettePhysicalIndex:selected}}},palette=this.familyTemplateColors(context,templateSession),newIndexes=bound.indexes,decisions=familyTemplate.bindPlacementEvidence(authority,templatePlacement.reviewedDecisions(draft)),indexMapping=migrationModel.mapping(context.migration.plan).oldToNew,plan=familyTemplate.createPlan({authority,indexMapping,newIndexes,decisions,paletteColors:palette.colors,paletteIdentity:palette.paletteIdentity,bindings:{topologyCandidateHash:context.candidate.candidateHash,colorSummaryHash:session.family.summary?.summaryHash||'',inventoryHash:context.inventory.inventoryHash,metadataRevision:context.registry.document.revision}});service.mutate(state.filename,{family:{...session.family,template:{...session.family.template,authority,plan,decisions,placementDraft:draft,palettePhysicalIndex:selected,error:''},output:{status:'none',manifest:null,verification:null,receiptFile:'',receipt:null,error:''}}});return true}
    if(action==='familySyncReview'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),context=this.familyContext(state,session),registrations=(context.registry.archive.syncedPaletteImages||[]).filter(item=>item.enabled!==false),folders=[...new Set(registrations.map(item=>path.dirname(item.outputPath)))],discovered=folders.flatMap(folder=>fs.existsSync(folder)?fs.readdirSync(folder,{withFileTypes:true}).filter(item=>item.isFile()&&/\.png$/i.test(item.name)).map(item=>path.join(folder,item.name)):[]),tables=new Map(context.candidate.candidatePaletteTables.map(item=>[item.physicalIndex,item.colors.map(color=>color.slice())]));for(const row of session.family.summary?.rows||[])if(row.status==='reviewed'&&row.color&&tables.has(row.physicalIndex))tables.get(row.physicalIndex)[row.index]=row.color.slice();const projectPalettes=context.inventory.palettes.map(item=>({physicalIndex:item.physicalIndex,coordinate:item.coordinate,colors:tables.get(item.physicalIndex)||tables.get(item.effectiveOwnerPhysicalIndex)||item.colors})),review=gallerySyncReview.review({direction:message.direction||'project-to-images',templatePlanHash:session.family.template?.plan?.planHash||'',projectPalettes,registrations,discoveredPaths:discovered});service.mutate(state.filename,{family:{...session.family,template:{...session.family.template,syncReview:review}}});return true}
    if(action==='familyRecoverUnindexed'){
      const service=paletteWorkspaceService(),session=service.snapshot(state.filename),template=session.family.template;
      if(!template?.authority||!template?.plan)throw new Error('Review the indexed template swatch placement before recovering an unindexed image.');
      const chosen=await vscode.window.showOpenDialog({title:'Choose RGB/RGBA rendered palette image',canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{PNG:['png']}});if(!chosen?.[0])return true;
      const context=this.familyContext(state,session),palette=this.familyTemplateColors(context,session),templateCandidate=familyTemplate.buildCandidate({authority:template.authority,plan:template.plan,paletteColors:palette.colors}),source=path.resolve(chosen[0].fsPath),sourceEvidence=fileEvidence(source,true),sourceBytes=fs.readFileSync(source),zoneDocument=JSON.parse(templateCandidate.metadataBytes.toString('utf8'));
      if(hash(sourceBytes)!==sourceEvidence.byteHash||sourceBytes.length!==sourceEvidence.byteLength)throw new Error('The submitted palette image changed while it was being opened. Start recovery again.');
      const recovered=legendRecovery.recover({bytes:sourceBytes,imageId:source,imageLabel:path.basename(source),zoneDocument}),recovery={source:sourceEvidence,zoneDocument,resolutions:{},replacements:{},status:recovered.ready?'ready':'conflicts',summary:recovered.summary||null,outputHash:recovered.outputHash||'',indexPlaneHash:recovered.indexPlaneHash||'',paletteHash:recovered.paletteHash||'',provenance:recovered.provenance||null},reducedMotion=vscode.workspace.getConfiguration('workbench').get('reduceMotion')==='on',conflictReview=recovered.ready?null:syncConflictReview.create({conflicts:recovered.conflicts,sourceHash:recovered.originalHash,imageId:source,imageLabel:path.basename(source),reducedMotion});
      service.mutate(state.filename,{family:{...session.family,template:{...template,syncReview:{schema:'ikemaker.palette-gallery-sync-conflict',version:1,direction:'images-to-project',blockers:recovered.conflicts||[],blinkMask:recovered.blinkMask||[],summary:recovered.summary||{affectedImages:0,affectedPixels:0,affectedColors:0},projectMutationPrepared:false,recovery},conflictReview}}});return true;
    }
    if(action==='familyConflictAction'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),review=session.family.template?.conflictReview;if(!review)throw new Error('No palette conflict is open.');const command=message.command||{},next=syncConflictReview.update(review,command);if(command.kind==='resolve'&&command.action==='resolve-to-index'&&command.saveRule&&session.context.origin?.kind==='unmatched-color'){const issue=session.context.origin.unmatchedHandoff?.issue,index=Number(command.index),archive=readSff(state.filename),palette=exactPalette(archive,session.selection.palette),colors=paletteRgba(archive,palette.index);if(!issue||!colors[index])throw new Error('The exact unmatched-color handoff or destination palette changed.');const owner=this.replacementOwner(state.filename),saved=owner.read(),now=new Date().toISOString(),id=`replace-${crypto.createHash('sha256').update(`${issue.issueId}:${index}:${now}`).digest('hex').slice(0,20)}`,rule=normalizeRule({id,enabled:true,scope:{kind:'character',id:path.resolve(state.filename).toLowerCase()},sourceRgba:issue.sourceRgba||issue.rgba,destinationIndex:index,destinationRgba:colors[index],masterFingerprint:issue.masterFingerprint,masterVersion:issue.masterVersion,alphaPolicy:issue.alphaPolicy,conversionProfile:issue.conversionProfile,sourceHashes:issue.affectedSourceHashes||[],exclusions:[],reason:String(command.reason||'Saved from SFF Creator exact conflict review'),createdAt:now,updatedAt:now});owner.upsert(saved.byteHash,rule);}let conflictReview=next,syncReview=session.family.template?.syncReview;if(syncReview?.recovery&&command.kind==='resolve'){const recovery=syncReview.recovery;if(command.action==='cancel'){syncReview={...syncReview,recovery:{...recovery,status:'cancelled'}};conflictReview=null;}else if(command.action==='add-color'||command.action==='workshop'){syncReview={...syncReview,recovery:{...recovery,status:'needs-workshop'}};}else if(command.action==='resolve-to-index'||command.action==='replace'){const replayed=replayLegendRecovery(recovery,next),status=replayed.result.ready?'ready':'conflicts';syncReview={...syncReview,blockers:replayed.result.conflicts||[],blinkMask:replayed.result.blinkMask||[],summary:replayed.result.summary||syncReview.summary,recovery:{...recovery,...replayed.maps,status,outputHash:replayed.result.outputHash||'',indexPlaneHash:replayed.result.indexPlaneHash||'',paletteHash:replayed.result.paletteHash||'',provenance:replayed.result.provenance||null}};if(replayed.result.ready)conflictReview=null;}}service.mutate(state.filename,{family:{...session.family,template:{...session.family.template,syncReview,conflictReview}}});return true}
    if(action==='familySaveRecoveredCopy'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),syncReview=session.family.template?.syncReview,recovery=syncReview?.recovery;if(!recovery||recovery.status!=='ready')throw new Error('Resolve every exact legend conflict before saving an indexed working copy.');const confirmed=await confirmLegendRecoveryCopy(recovery,async before=>{const save=await vscode.window.showSaveDialog({title:'Save new exact indexed working copy',filters:{'Indexed PNG':['png']},defaultUri:vscode.Uri.file(path.join(path.dirname(before.source.filename),`${path.basename(before.source.filename,'.png')}-indexed.png`))});return save?.fsPath||null});if(!confirmed)return true;const output=confirmed.destination,replayed=confirmed.replayed,recovered=replayed.result,receiptFile=`${output}.recovery.json`,receipt={schema:'ikemaker.palette-legend-recovery-receipt',version:1,source:replayed.source.filename,output,sourceHash:recovered.originalHash,outputHash:recovered.outputHash,indexPlaneHash:recovered.indexPlaneHash,paletteHash:recovered.paletteHash,provenance:recovered.provenance};transactionalWriteSet(fs,[[output,recovered.bytes],[receiptFile,Buffer.from(`${JSON.stringify(receipt,null,2)}\n`)]],mutationOptions(state.filename,'palette-legend-recovery',{allowExisting:false,journal:false}));service.mutate(state.filename,{family:{...session.family,template:{...session.family.template,syncReview:{...syncReview,recovery:{...recovery,status:'saved',output,receiptFile}},conflictReview:null}}});return true}
    if(action==='returnSffConflict'){const session=paletteWorkspaceService().snapshot(state.filename),origin=session.context.origin,review=session.family.template?.conflictReview,handoff=origin?.unmatchedHandoff;if(origin?.kind!=='unmatched-color'||!handoff||!review)throw new Error('No retained SFF Creator color handoff is available.');const resolution=Object.values(review.resolutions||{})[0];if(!resolution)throw new Error('Choose an exact palette resolution before returning to SFF Creator.');let decision;if(resolution.action==='resolve-to-index'){const archive=readSff(state.filename),selected=exactPalette(archive,session.selection.palette);decision={kind:'map-index',destinationIndex:resolution.index,destinationRgba:paletteRgba(archive,selected.index)[resolution.index]};}else if(resolution.action==='add-color')throw new Error('Adopt the reviewed master-palette addition through Palette Workshop first. Then return to SFF Creator so it can rescan the changed master palette.');else throw new Error('This resolution requires a reviewed working copy before returning.');await vscode.commands.executeCommand(origin.returnCommand||'sff.openCreator',vscode.Uri.file(state.filename),{unmatchedResolution:{handoffHash:handoff.handoffHash,issueId:handoff.issueId,decision}});return true}
    if(action==='familyPrepareReverseSync'){
      const service=paletteWorkspaceService(),session=service.snapshot(state.filename),registry=this.domainSnapshot(state.filename),review=session.family.template?.syncReview;if(!review||!['images-to-project','both'].includes(review.direction))throw new Error('Run Images → Project sync review first.');
      const registrations=new Map((registry.archive.syncedPaletteImages||[]).map(item=>[item.recordId,item])),proposals=[];for(const item of review.diff||[]){const record=registrations.get(item.recordId);if(item.kind==='changed-swatch-colors'&&record){proposals.push(reverseSync.proposalFromIndexedImage({kind:'colors',physicalIndex:record.palettePhysicalIndex,filename:item.path,expectedHash:item.observedHash||''}));}else if(item.kind==='renumbered-file'&&record)proposals.push({kind:'renumber',physicalIndex:record.palettePhysicalIndex,to:item.to});else if(item.kind==='added-image'&&item.coordinate){proposals.push(reverseSync.proposalFromIndexedImage({kind:'add',coordinate:item.coordinate,filename:item.path,expectedHash:item.observedHash||''}));}}
      let referenceFiles=message.referenceFiles||null;if(!referenceFiles){const shifted=proposals.filter(item=>item.kind==='renumber').map(item=>{const palette=readSff(state.filename).palettes[item.physicalIndex];return{from:{group:palette.group,number:palette.number},to:item.to}}),files=paletteReferenceAudit.referenceFiles(this.projectRoot(state.filename)),audit=paletteReferenceAudit.auditPaletteReferences(files,shifted,{maxFindings:4096,maxOccurrences:4096}),occurrenceCount=audit.occurrenceCount;if(files.summary?.incomplete||audit.incomplete)throw new Error('The bounded palette-reference audit is incomplete. Narrow the workspace or source set before building project changes.');const byFile=new Map();for(const file of files)byFile.set(path.resolve(file.filename),{filename:path.resolve(file.filename),byteHash:hash(Buffer.from(file.text)),occurrences:[]});for(const finding of audit.affected)for(const ref of finding.references.filter(item=>item.shiftedTo))byFile.get(path.resolve(finding.filename)).occurrences.push({from:ref.coordinate,start:ref.start,end:ref.end,expected:ref.raw,replacement:`${ref.shiftedTo.group},${ref.shiftedTo.number}`,line:finding.line});for(const finding of audit.unresolved)byFile.get(path.resolve(finding.filename)).occurrences.push({dynamic:true,line:finding.line,reason:finding.reason||'Dynamic or free-form palette reference requires manual review.'});referenceFiles=[...byFile.values()].filter(item=>item.occurrences.length);}
      const reviewInput={operationId:`reverse-sync-${crypto.randomBytes(12).toString('hex')}`,proposals,aliasDecisions:message.aliasDecisions||{},referenceFiles,evidenceFiles:message.evidenceFiles||[],promptProjectUpdates:message.promptProjectUpdates!==false},full=reverseSync.normalizePlan({sffFilename:state.filename,metadataFilename:registry.filename,archiveKey:registry.archiveKey,...reviewInput}),plan=JSON.parse(JSON.stringify(full,(key,value)=>key.startsWith('_')?undefined:value));service.mutate(state.filename,{family:{...session.family,reverseSync:{status:plan.ready?'reviewed':'blocked',plan,reviewInput,promptProjectUpdates:reviewInput.promptProjectUpdates,error:plan.blockers.map(item=>item.message||item.code).join(' ')}}});return true}
    if(action==='familyBuildReverseSync'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),input=this.reverseWriterInput(state,session),result=reverseSync.buildCandidate(input);service.mutate(state.filename,{family:{...session.family,reverseSync:{...session.family.reverseSync,status:'built',manifest:result.manifest,verification:null,error:''}}});return true}
    if(action==='familyCompareReverseSync'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),manifest=session.family.reverseSync?.manifest;if(!manifest)throw new Error('Build the reverse-sync candidate first.');const result=reverseSync.verifyCandidate({...this.reverseWriterInput(state,session),manifest});service.mutate(state.filename,{family:{...session.family,reverseSync:{...session.family.reverseSync,status:'verified',verification:result.verification,error:''}}});return true}
    if(action==='familyAdoptReverseSync'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),reverse=session.family.reverseSync||{};if(!reverse.manifest||!reverse.verification?.verified)throw new Error('Compare the reverse-sync candidate first.');const answer=await vscode.window.showWarningMessage('Adopt reviewed Images-to-Project changes?',{modal:true,detail:'The SFF, Palette Domain metadata, and verified owned reference files change as one journalled transaction. Missing images never delete palettes.'},'Adopt Reverse Sync');if(answer!=='Adopt Reverse Sync')return true;const result=reverseSync.adopt({...this.reverseWriterInput(state,session),manifest:reverse.manifest,expectedVerificationHash:reverse.verification.verificationHash});service.mutate(state.filename,{family:{...session.family,reverseSync:{...reverse,status:'adopted',receiptFile:result.receiptFile,error:''}}});service.refresh(state.filename,{acceptTarget:true});return true}
    if(action==='familyUndoReverseSync'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),receiptFile=session.family.reverseSync?.receiptFile;if(!receiptFile)throw new Error('No reverse-sync receipt is available.');reverseSync.undo({metadataFilename:this.domainSnapshot(state.filename).filename,receiptFile});service.mutate(state.filename,{family:{...session.family,reverseSync:{...session.family.reverseSync,status:'undone',error:''}}});service.refresh(state.filename,{acceptTarget:true});return true}
    if(action==='familyRecoverReverseSync'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),receiptFile=session.family.reverseSync?.receiptFile;if(!receiptFile)throw new Error('No reverse-sync receipt is available.');const result=reverseSync.recover({metadataFilename:this.domainSnapshot(state.filename).filename,receiptFile});service.mutate(state.filename,{family:{...session.family,reverseSync:{...session.family.reverseSync,status:result.status,error:''}}});service.refresh(state.filename,{acceptTarget:true});return true}
    if(action==='primaryTemplateBuildCandidate'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),result=primaryTemplateWriter.buildCandidate(this.primaryTemplateWriterInput(state,session));service.mutate(state.filename,{family:{...session.family,status:'primary-template-review',output:{status:'built',manifest:result.manifest,verification:null,receiptFile:'',receipt:null,error:''}}});return true}
    if(action==='primaryTemplateCompareCandidate'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),manifest=session.family.output?.manifest;if(!manifest)throw new Error('Build the primary-template candidate copies first.');const result=primaryTemplateWriter.verifyCandidate({...this.primaryTemplateWriterInput(state,session,manifest.operationId),manifest});service.mutate(state.filename,{family:{...session.family,output:{...session.family.output,status:'verified',verification:result.verification,error:''}}});return true}
    if(action==='primaryTemplateAdoptCandidate'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),output=session.family.output||{};if(!output.manifest||!output.verification?.verified)throw new Error('Compare and verify the exact primary-template candidate before adoption.');const answer=await vscode.window.showWarningMessage('Adopt this verified primary template?',{modal:true,detail:'Only Palette Domain primary-template metadata changes. The active SFF, submitted template, and prior primary-template bytes remain unchanged. The prior record is retained and metadata Undo is journalled.'},'Adopt Primary Template');if(answer!=='Adopt Primary Template')return true;const result=primaryTemplateWriter.adopt({...this.primaryTemplateWriterInput(state,session,output.manifest.operationId),manifest:output.manifest,expectedVerificationHash:output.verification.verificationHash});service.mutate(state.filename,{family:{...session.family,status:'adopted',output:{...output,status:'adopted',receiptFile:result.receiptFile,receipt:result.receipt,error:''}}});return true}
    if(action==='primaryTemplateUndoAdoption'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),receiptFile=session.family.output?.receiptFile,manifest=session.family.output?.manifest;if(!receiptFile||!manifest)throw new Error('No primary-template adoption receipt is available to Undo.');primaryTemplateWriter.undoAdoption({sffFilename:state.filename,metadataFilename:this.domainRegistry(state.filename).filename,authority:session.family.template.authority,priorAuthority:familyTemplate.loadAuthority(manifest.priorTemplatePath),receiptFile});const refreshed=service.refresh(state.filename,{acceptTarget:true});service.mutate(state.filename,{family:{...refreshed.family,status:'primary-template-review',output:{...session.family.output,status:'undone',error:''}}});return true}
    if(action==='primaryTemplateRecoverAdoption'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),receiptFile=session.family.output?.receiptFile,manifest=session.family.output?.manifest;if(!receiptFile||!manifest)throw new Error('No primary-template transaction receipt is available for recovery.');const result=primaryTemplateWriter.recover({sffFilename:state.filename,metadataFilename:this.domainRegistry(state.filename).filename,authority:session.family.template.authority,priorAuthority:familyTemplate.loadAuthority(manifest.priorTemplatePath),receiptFile});service.mutate(state.filename,{family:{...session.family,status:result.status==='adopted'?'adopted':'primary-template-review',output:{...session.family.output,status:result.status,error:''}}});service.refresh(state.filename,{acceptTarget:true});return true}
    if(action==='familyBuildCandidate'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename);if(!session.family.summary?.readyForLaterCandidate)throw new Error('Finish every family color decision before building a candidate.');const input=this.familyWriterInput(state,session),result=familyWriter.buildCandidate(input);service.mutate(state.filename,{family:{...session.family,status:'summary',output:{status:'built',manifest:result.manifest,verification:null,receiptFile:'',receipt:null,error:''}}});return true}
    if(action==='familyCompareCandidate'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),manifest=session.family.output?.manifest;if(!manifest)throw new Error('Build a palette-family candidate first.');const result=familyWriter.verifyCandidate({...this.familyWriterInput(state,session,manifest.operationId),manifest});service.mutate(state.filename,{family:{...session.family,output:{...session.family.output,status:'verified',verification:result.verification,error:''}}});return true}
    if(action==='familyAdoptCandidate'){
      const service=paletteWorkspaceService(),session=service.snapshot(state.filename),output=session.family.output||{};
      const manifest=output.manifest;
      if(!manifest||!output.verification?.verified)throw new Error('Compare and verify the exact candidate before adoption.');
      const changed=['the active SFF','Palette Domain metadata'];
      if(manifest.template?.hasChanges)changed.push('the primary indexed template');
      else if(manifest.template?.primaryChanges)changed.push('the primary-template selection');
      const syncedCount=manifest.syncedImages?.outputs?.length||0;
      if(syncedCount)changed.push(syncedCount+' synchronized palette image'+(syncedCount===1?'':'s'));
      const reviewedFiles=manifest.template?.hasChanges
        ? [manifest.sourceSffPath,manifest.sourceMetadataPath,manifest.template.sourceFilename,
          manifest.candidatePath,manifest.metadataCandidatePath,manifest.template.candidatePath] : [];
      const stamps=reviewedFiles.map(adoptedFamilyFileStamp);
      const answer=await vscode.window.showWarningMessage('Adopt this verified palette-family candidate?',
        {modal:true,detail:'This adoption replaces '+changed.join(', ')+' together. A journalled Undo copy of every replaced file is retained.'},
        'Adopt Verified Candidate');
      if(answer!=='Adopt Verified Candidate')return true;
      const fresh=service.snapshot(state.filename);
      if(fresh.family.output?.verification?.verificationHash!==output.verification.verificationHash ||
          reviewedFiles.some((filename,index)=>adoptedFamilyFileStamp(filename)!==stamps[index])) {
        throw new Error('The reviewed Family files changed while the adoption confirmation was open. Compare again.');
      }
      const input={...this.familyWriterInput(state,fresh,manifest.operationId),manifest,
        expectedVerificationHash:output.verification.verificationHash};
      let result;
      try {
        result=familyWriter.adopt(input);
      } catch(error) {
        if(error.receiptFile){
          const failedStatus=error.recoveryRequired?'recovery-needed':'rolled-back';
          service.mutate(state.filename,{family:{...fresh.family,status:error.recoveryRequired?'recovery-needed':'summary',
            output:{...output,status:failedStatus,receiptFile:error.receiptFile,error:error.message}}});
        }
        throw error;
      }
      this.resetSyncedImageDraft(state);
      state.adoptedFamilyRegistration=null;
      if(manifest.template?.hasChanges){
        try { state.adoptedFamilyRegistration=this.bindAdoptedFamilyRegistration(state,input,result); }
        catch(error) { state.adoptedFamilyRegistration={error:'Family adoption completed, but registration needs a fresh template review. '+error.message}; }
      }
      service.mutate(state.filename,{family:{...fresh.family,status:'adopted',
        output:{...output,status:'adopted',receiptFile:result.receiptFile,receipt:result.receipt,error:''}}});
      service.recordBuildResult(state.filename,{status:'adopted'});
      return true;
    }
    if(action==='familyUndoAdoption'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),receiptFile=session.family.output?.receiptFile;if(!receiptFile)throw new Error('No palette-family adoption receipt is available to Undo.');familyWriter.undoAdoption({metadataFilename:this.domainSnapshot(state.filename).filename,receiptFile});service.mutate(state.filename,{family:{...session.family,status:'summary',output:{...session.family.output,status:'undone',error:''}}});service.refresh(state.filename,{acceptTarget:true});return true}
    if(action==='familyRecoverAdoption'){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),receiptFile=session.family.output?.receiptFile;if(!receiptFile)throw new Error('No palette-family transaction receipt is available for recovery.');const result=familyWriter.recover({metadataFilename:this.domainRegistry(state.filename).filename,receiptFile});service.mutate(state.filename,{family:{...session.family,status:result.status==='adopted'?'adopted':'summary',output:{...session.family.output,status:result.status,error:''}}});service.refresh(state.filename,{acceptTarget:true});return true}
    if(action.startsWith('family')){const service=paletteWorkspaceService(),session=service.snapshot(state.filename),assignment=session.family.assignment;if(!assignment)throw new Error('Start a verified palette-family color review first.');if(String(message.stateHash||'')!==assignment.stateHash)throw new Error('Palette-family browse state changed after this control was rendered. Refresh before continuing.');const context=this.familyContext(state,session);familyColors.assertBindings(assignment,{candidate:context.candidate,expansionPlan:context.expansionPlan});let next=assignment,status='browsing',summary=session.family.summary;
      if(action==='familyEdit')next=familyColors.editCurrent(assignment,message.rgba);else if(action==='familyBack')next=familyColors.back(assignment);else if(action==='familyNext')next=familyColors.next(assignment);else if(action==='familySkip')next=familyColors.skipCurrent(assignment);else if(action==='familyCopyMaster')next=familyColors.copyMaster(assignment);else if(action==='familyCopyPrevious')next=familyColors.copyPrevious(assignment);else if(action==='familyUndo')next=familyColors.undo(assignment);else if(action==='familyApplyNext')next=familyColors.applyAndNext(assignment);else if(action==='familyScope')next=familyColors.setActiveScope(assignment,message.scope);else if(action==='familySetBase')next=familyColors.setBaseFromHere(assignment,message.rgba);else if(action==='familyBatchScope')next=familyColors.applyBatchScope(assignment,message.rgba);else if(action==='familyEscape'){next=familyColors.escapeBrowse(assignment);status='paused';}else if(action==='familyResume'){next=familyColors.resumeBrowse(assignment);status='browsing';summary=null;}else if(action==='familyFinish'){const finished=familyColors.finish(assignment);next=finished.state;summary=finished.summary;status='summary';}else throw new Error(`Unknown palette-family action: ${action}`);service.mutate(state.filename,{family:{...session.family,status,error:'',assignment:next,summary}});return true}
    if (action === 'migrationStartPng') { const picked = await vscode.window.showOpenDialog({ title: 'Choose one indexed PNG palette family', canSelectMany: true, canSelectFiles: true, canSelectFolders: false, filters: { 'Indexed PNG': ['png'] } }); if (!picked?.length) return true; const authority = migrationSources.pngFamily(picked.map(item => item.fsPath)), operationId = `migration-${crypto.randomBytes(12).toString('hex')}`, plan = migrationModel.createPlan({ operationId, sourceAuthorityHash: authority.authorityHash, colors: authority.colors, usedSourceIndexes: authority.usedSourceIndexes, mode: message.mode, columns: message.columns }); const saved = this.migrationStore(state.filename).create(authority, plan); this.retainMigration(state.filename, saved, 'reviewing', '', true); paletteWorkspaceService().mutate(state.filename,{migration:{handoffFile:'',handoffHash:''}}); return true; }
    if (action === 'migrationStartSff') { this.startSffMigration(state, message); return true; }
    if (action === 'migrationSelect') { const current = paletteWorkspaceService().snapshot(state.filename), selected = [...new Set((message.sourceIndexes || []).map(Number).filter(value => Number.isInteger(value) && value >= 0 && value < 256))]; // Results the user is still reviewing keep the full update, which clears them on both sides.
      state.layoutSelectionOnly = !state.usefulSearch && !this.domainTopologyAuthoring.hasReview(state.filename);
      try { paletteWorkspaceService().mutate(state.filename, { migration: { ...current.migration, selectedSourceIndexes: selected } }); } finally { state.layoutSelectionOnly = false; } return true; }
    if (action === 'migrationMode') { this.appendMigration(state, plan => migrationModel.update(plan, next => { next.mode = message.mode; next.columns = Number(message.columns); return next; })); return true; }
    if (action === 'migrationMove') { this.appendMigration(state, (plan, authority, session) => migrationModel.move(plan, session.migration.selectedSourceIndexes, message.direction)); return true; }
    if (action === 'migrationPlace') { const sourceIndex=Number(message.sourceIndex),destinationIndex=Number(message.destinationIndex);this.appendMigration(state,plan=>migrationModel.place(plan,sourceIndex,destinationIndex));paletteWorkspaceService().mutate(state.filename,{migration:{...paletteWorkspaceService().snapshot(state.filename).migration,selectedSourceIndexes:[sourceIndex]}});return true; }
    if (action === 'migrationPlaceSelection') {
      this.appendMigration(state, (plan, _authority, session) => {
        if (message.revision !== session.revision || message.headHash !== session.migration.headByteHash || !Array.isArray(message.sourceIndexes) || message.sourceIndexes.length > 256 || JSON.stringify(message.sourceIndexes) !== JSON.stringify(session.migration.selectedSourceIndexes)) throw Error('The layout changed before placement. Review the current layout.');
        return migrationModel.placeSelection(plan, session.migration.selectedSourceIndexes, message.destinationIndex);
      });
      return true;
    }
    if (action === 'migrationMoveGroup') { this.appendMigration(state, plan => migrationModel.moveGroup(plan, message.groupId, message.direction)); return true; }
    if (action === 'migrationGroup') { this.appendMigration(state, (plan, authority, session) => migrationModel.update(plan, next => { const selected = [...new Set(session.migration.selectedSourceIndexes.map(Number))].sort((a, b) => next.slots.findIndex(slot => slot?.kind === 'source' && slot.sourceIndex === a) - next.slots.findIndex(slot => slot?.kind === 'source' && slot.sourceIndex === b)), positions = selected.map(sourceIndex => next.slots.findIndex(slot => slot?.kind === 'source' && slot.sourceIndex === sourceIndex)); if (!selected.length || positions.some((position, index) => position < 0 || (index && position !== positions[index - 1] + 1))) throw new Error('Named shading blocks require an ordered contiguous selection.'); next.groups.push({ id: `group-${crypto.randomBytes(8).toString('hex')}`, name: String(message.name || '').trim(), sourceIndexes: selected }); return next; })); return true; }
    if (action === 'migrationReclaim') { this.appendMigration(state, (plan, authority, session) => migrationModel.update(plan, next => { const used = new Set(authority.usedSourceIndexes), selected = session.migration.selectedSourceIndexes; if (!selected.length || selected.some(index => used.has(index) || index === 0)) throw new Error('Only reviewed source indexes unused by every affected image may be reclaimed.'); next.reclaimableSourceIndexes = [...new Set([...next.reclaimableSourceIndexes, ...selected])]; return next; })); return true; }
    if (action === 'migrationInsertColor') { this.appendMigration(state, plan => migrationModel.insertColor(plan, Number(message.at), message.rgba, message.label)); return true; }
    if (action === 'migrationInsertGap') { this.appendMigration(state, plan => migrationModel.insertGap(plan, Number(message.at), Number(message.count), message.label)); return true; }
    if (action === 'migrationInsertRow') { this.appendMigration(state, plan => migrationModel.insertRow(plan, Number(message.at), message.label)); return true; }
    if (action === 'migrationCheckpoint') { const service = paletteWorkspaceService(), session = service.snapshot(state.filename), saved = this.migrationSnapshot(state.filename, session); migrationSources.revalidate(saved.authority); service.mutate(state.filename, { migration: { ...session.migration, status: 'reviewed-durable', error: '' } }); return true; }
    if ((action === 'migrationCopies' || action === 'migrationHandoff') && paletteWorkspaceService().snapshot(state.filename).migration?.status !== 'reviewed-durable') throw new Error('Save the reviewed layout before creating migration output.');
    if (action === 'migrationRestore') { const service = paletteWorkspaceService(), session = service.snapshot(state.filename), saved = this.migrationSnapshot(state.filename, session); migrationSources.revalidate(saved.authority); const restored = this.migrationStore(state.filename).restore(saved.plan.operationId, session.migration.headByteHash, Number(message.revision)); this.retainMigration(state.filename, restored, 'reviewing', '', true); return true; }
    if (action === 'migrationCopies' || action === 'migrationHandoff') { const service = paletteWorkspaceService(), beforeSession = service.snapshot(state.filename), saved = this.migrationSnapshot(state.filename, beforeSession); if (!saved) throw new Error('No reviewed migration is available.'); const picked = await vscode.window.showOpenDialog({ title: action === 'migrationCopies' ? 'Choose a new or empty folder for reviewed copies' : 'Choose a new or empty folder for the SFF build handoff', canSelectFiles: false, canSelectFolders: true, canSelectMany: false }); if (!picked?.[0]) return true; const after = service.snapshot(state.filename); if (after.migration.operationId !== beforeSession.migration.operationId || after.migration.headByteHash !== beforeSession.migration.headByteHash) throw new Error('The migration changed while the output folder was open. Review the latest revision.'); const result = action === 'migrationCopies' ? writeStandaloneCopies({ authority: saved.authority, plan: saved.plan, outputRoot: picked[0].fsPath }) : prepareSffHandoff(saved.authority, saved.plan, picked[0].fsPath), handoffFile=action==='migrationHandoff'?result.filename:'', handoffHash=action==='migrationHandoff'?result.handoff.handoffHash:''; service.mutate(state.filename, { migration: { ...after.migration, status: action === 'migrationCopies' ? 'copies-verified' : 'handoff-verified', handoffFile, handoffHash, error: '' } }); state.post({ type: 'paletteIndexMigrationOutput', result, activeSffChanged: false, draftRetained: true, canContinueCandidate: action==='migrationHandoff' }); return true; }
    if (['migrationReviewSffCandidate','migrationBuildSffCandidate','migrationAdoptSffCandidate','migrationOpenSffCandidate','migrationVerifySffAdoption','migrationUndoSffAdoption','migrationReviewOldCandidates'].includes(action)) return this.handleLayoutSffCandidate(state, action, message);
    if (action === 'migrationContinueCandidate') { const service=paletteWorkspaceService(),session=service.snapshot(state.filename);if(session.migration.status!=='handoff-verified'||!session.migration.handoffFile)throw new Error('Export and verify the SFF build handoff before continuing to candidate review.');const saved=this.migrationSnapshot(state.filename,session);if(!saved)throw new Error('The reviewed migration is no longer available. Restore or review it again.');const verified=verifySffHandoff(session.migration.handoffFile,saved.authority,saved.plan);if(verified.handoffHash!==session.migration.handoffHash)throw new Error('The retained SFF migration handoff changed after verification. Export it again.');migrationSources.revalidate(saved.authority);if(!saved.plan.slots.some(slot=>slot?.kind==='new')){await this.handleLayoutSffCandidate(state,'migrationReviewSffCandidate',{headHash:saved.headByteHash});const reviewed=service.snapshot(state.filename);state.post({type:'paletteIndexMigrationContinue',route:'layout-review',handoffFile:path.resolve(session.migration.handoffFile),handoffHash:verified.handoffHash,activeSffChanged:false,migrationStatus:reviewed.migration.status,reviewHash:reviewed.migration.layoutCandidate?.reviewHash||'',familySetupAvailable:false,familySetupBlockers:[]});return true;}const next=service.mutate(state.filename,{context:{section:'palette-family'},migration:{...session.migration,status:'reviewed-durable',error:''}}),setup=this.familySetup(state,next);state.post({type:'paletteIndexMigrationContinue',handoffFile:path.resolve(session.migration.handoffFile),handoffHash:verified.handoffHash,activeSffChanged:false,migrationStatus:next.migration.status,familySetupAvailable:setup.available,familySetupBlockers:setup.blockers});return true; }
    if (action === 'domainFilter') { const current = paletteWorkspaceService().snapshot(state.filename); paletteWorkspaceService().mutate(state.filename, { domains: { selectedDomainIds: message.domainIds || [], selectedRemapPalGroupIds: message.remapPalGroupIds || [], matrixPage: 0, matrixMode: message.matrixMode || current.domains.matrixMode } }); return true; }
    if (action === 'domainMatrixPage') { paletteWorkspaceService().mutate(state.filename, { domains: { matrixPage: Math.max(0, Number(message.page) || 0) } }); return true; }
    if (action === 'domainTopologyPreview') { const snapshot = this.domainSnapshot(state.filename), archive = readSff(state.filename), review = this.domainTopologyAuthoring.preview({ filename: state.filename, archive, registrySnapshot: snapshot, draft: message.draft });if(review.remapPalGroup)throw new Error('Use the named RemapPal review route for range topology.');state.post({ type: 'paletteDomainTopologyReview', review }); return true; }
    if (action === 'domainTopologyApply') { const service = paletteWorkspaceService(), snapshot = this.domainSnapshot(state.filename), archive = readSff(state.filename), authorized = this.domainTopologyAuthoring.consume(message.reviewToken, { filename: state.filename, archive, registrySnapshot: snapshot });if(!['putDomainTopology','deleteDomain'].includes(authorized.operation.kind))throw new Error('This review token does not authorize a master-domain topology change.');const assertSourceCurrent = phase => { const current = fs.readFileSync(state.filename); if (hash(current) !== authorized.evidence.sffHash || current.length !== authorized.evidence.sffByteLength) throw new Error(phase === 'after' ? 'The SFF changed immediately after domain metadata was committed.' : 'The SFF changed after domain topology review. No metadata was applied.'); }; assertSourceCurrent('before'); const result = this.domainRegistry(state.filename).update(state.filename, authorized.expected, authorized.operation, { assertSourceCurrent }); service.mutate(state.filename, { domains: { registryByteHash: result.byteHash, registryRevision: result.document.revision, readOnly: false, error: result.sourceStatus === 'changed-after-commit' ? 'Metadata was saved, but the SFF changed immediately afterward. Review the current archive before making another change.' : '' } }); this.postDomainMatrix(state); if (result.sourceStatus === 'changed-after-commit') state.post({ type: 'paletteDomainTopologyCommittedStale', committed: true, activeSffChangedByOperation: false, registryRevision: result.document.revision, message: 'Domain metadata was saved, but the SFF changed immediately after metadata commit. Reload and review the current archive before continuing.', detail: result.sourceError }); return true; }
    if (action === 'domainRemapReview') { try { const snapshot=this.domainSnapshot(state.filename),archive=readSff(state.filename),review=this.domainTopologyAuthoring.preview({filename:state.filename,archive,registrySnapshot:snapshot,draft:message.draft});if(!review.remapPalGroup||!['create','update','delete'].includes(review.details?.action))throw new Error('The review did not produce an exact RemapPal topology operation.');state.post({type:'paletteDomainRemapReview',review});} catch(error){state.post({type:'paletteDomainRemapReview',review:blockedRemapReview(error)});}return true; }
    if (action === 'domainRemapRevoke') { this.domainTopologyAuthoring.revoke(state.filename);state.post({type:'paletteDomainRemapReview',review:null});return true; }
    if (action === 'domainRemapApply') { try{const service=paletteWorkspaceService(),snapshot=this.domainSnapshot(state.filename),archive=readSff(state.filename),authorized=this.domainTopologyAuthoring.consume(message.reviewToken,{filename:state.filename,archive,registrySnapshot:snapshot});if(!['putRemapPalTopology','deleteRemapPalGroup'].includes(authorized.operation.kind))throw new Error('This review token does not authorize a RemapPal topology change.');const assertSourceCurrent=phase=>{const current=fs.readFileSync(state.filename);if(hash(current)!==authorized.evidence.sffHash||current.length!==authorized.evidence.sffByteLength)throw new Error(phase==='after'?'The SFF changed immediately after RemapPal metadata was committed.':'The SFF changed after RemapPal review. No metadata was applied.');};assertSourceCurrent('before');const result=this.domainRegistry(state.filename).update(state.filename,authorized.expected,authorized.operation,{assertSourceCurrent});service.mutate(state.filename,{domains:{registryByteHash:result.byteHash,registryRevision:result.document.revision,readOnly:false,error:result.sourceStatus==='changed-after-commit'?'RemapPal metadata was saved, but the SFF changed immediately afterward. Review the current archive before making another change.':''}});state.post({type:'paletteDomainRemapReview',review:null});this.postDomainMatrix(state);if(result.sourceStatus==='changed-after-commit')state.post({type:'paletteDomainRemapCommittedStale',committed:true,activeSffChangedByOperation:false,registryRevision:result.document.revision,message:'RemapPal metadata was saved, but the SFF changed immediately after metadata commit. Reload and review the current archive before continuing.',detail:result.sourceError});}catch(error){state.post({type:'paletteDomainRemapReview',review:blockedRemapReview(error,'Apply blocked. Review the current SFF and named RemapPal metadata again.')});}return true; }
    if (action === 'domainMetadata') { const service = paletteWorkspaceService(), session = service.snapshot(state.filename), before = this.domainSnapshot(state.filename); if (before.readOnly) throw new Error(`Palette metadata is read-only: ${before.error}`); if (['putDomain','putBinding','deleteBinding','deleteDomain','putDomainTopology','putRemapPalGroup','putRemapPalTopology','deleteRemapPalGroup'].includes(String(message.operation?.kind || ''))) throw new Error('Domain, binding, and RemapPal topology changes require Preview, then Apply, in the canonical Palette Workshop flow.'); const expected = { byteHash: session.domains.registryByteHash, revision: session.domains.registryRevision }; if (expected.byteHash !== before.byteHash || expected.revision !== before.document.revision) throw new Error('Palette metadata changed after review. Reload it before saving.'); const targetBefore = fs.readFileSync(state.filename), liveArchive = readSff(state.filename), operation = stampPaletteNameOperation(liveArchive, session, message.operation), result = this.domainRegistry(state.filename).update(state.filename, expected, operation); if (hash(fs.readFileSync(state.filename)) !== hash(targetBefore)) throw new Error('The read-only metadata operation unexpectedly changed the SFF target.'); service.mutate(state.filename, { domains: { registryByteHash: result.byteHash, registryRevision: result.document.revision, readOnly: false, error: '' } }); return true; }
    if (action === 'paletteManagement') { const result = await require('./palette_workshop_management').run({ vscode, filename: state.filename, task: String(message.task || ''), marks: message.marks, sffViewer: () => require('./sff_viewer'), readArchive: () => readSff(state.filename) }); state.post({ type: 'paletteManagementStatus', ...result }); return true; }
    if (action === 'migrationApplyMap') { await require('./palette_workshop_scratch_review').run({ message, current: () => this.migrationSnapshot(state.filename, paletteWorkspaceService().snapshot(state.filename)), start: () => this.startSffMigration(state, { mode: 'one-to-one', columns: 16 }), append: transform => this.appendMigration(state, transform), confirm: async () => (await vscode.window.showWarningMessage('Replace the current layout candidate with the Scratch arrangement?', { modal: true, detail: 'Scratch is kept. The previous candidate remains in the layout history.' }, 'Replace Candidate')) === 'Replace Candidate' }); return true; }
    if (action === 'openAssetBrowser') { await vscode.commands.executeCommand('ikemen.palette.openCompanion', vscode.Uri.file(state.filename), { tab: String(message.tab || 'sprites') }); return true; }
    if(action==='paletteAnimationPreview'){
      const answer={type:'paletteWorkspaceAnimationFrames',requestId:message.requestId,animationId:message.animationId};
      try{
        const service=paletteWorkspaceService(),session=palettePreviewSession(service,state.filename),archive=readSff(state.filename);
        const animations=workshopAirAnimations(state.filename,state.ownerPanel);
        const matches=animations.filter(item=>item.id===String(message.animationId||''));
        if(matches.length!==1)throw Error('That exact AIR Action is no longer available. Refresh the Palette Workshop.');
        const [animation]=matches, override=message.override;
        if(override && (typeof message.requestId!=='string' || !message.requestId || message.requestId.length>100 ||
           !state.ownerPanel?.active || state.ownerPanel.visible===false ||
           this.targetPanels.get(state.filename.toLowerCase())!==state.ownerPanel ||
           require('./authoring_context_registry').isClosingFile(state.filename) ||
           override.filename!==state.filename || override.expectedHash!==session.target.byteHash ||
           hash(archive.buffer)!==session.target.byteHash || override.revision!==session.revision ||
           !animation.proofKey || animation.proofKey!==override.proofKey || animation.id!==override.animationId))
          throw Error('The assigned AIR, character DEF or palette workspace changed. Refresh before previewing again.');
        const palette=override?paletteSpriteAssociations.exact(archive,override.palette):exactPalette(archive,session.selection.palette);
        const owner=override?resolvedPalette(archive,palette.index):null;
        if(override && !Number.isInteger(owner?.colors))throw Error('The preview palette has no exact stored colors.');
        const byIdentity=new Map();
        for(const sprite of archive.sprites){
          const key=`${sprite.group},${sprite.number}`, rows=byIdentity.get(key)||[];
          rows.push(sprite);byIdentity.set(key,rows);
        }
        const frames=[];let missing=0,ambiguous=0;
        const previews=new Map();
        for(const frame of animation.frames.slice(0,500)){
          const rows=byIdentity.get(`${frame.group},${frame.index}`)||[];
          if(!rows.length){missing++;continue;}
          if(rows.length!==1){ambiguous++;continue;}
          const [sprite]=rows;
          if(!previews.has(sprite.index)){
            let dataUri='';
            try{
              if(!override) dataUri=spriteDataUri(archive,sprite,palette.index);
              else {
                const source=resolvedSprite(archive,sprite), count=source.width*source.height;
                if(!count || count>1048576) throw Error('Unsupported sprite dimensions.');
                if(paletteSpriteAssociations.indexed(archive,sprite)){
                  if(spriteIndexPlane(archive,sprite).indices.some(index=>index>=owner.colors))
                    throw Error('A used color index is missing.');
                  dataUri=spriteDataUri(archive,sprite,palette.index);
                }else{
                  const {format,colorDepth,dataSize}=source;
                  const isRaw=format===0 && [24,32].includes(colorDepth) && dataSize===count*colorDepth/8;
                  const isPng=format===11 && colorDepth===24 || format===12 && colorDepth===32;
                  if(!isRaw && !isPng) throw Error('Unsupported truecolor sprite.');
                  const png=spritePng(archive,sprite);
                  if(isPng){
                    const decoded=decodePng(png,{maximumPixels:1048576});
                    if(decoded.width!==source.width || decoded.height!==source.height ||
                       decoded.bitDepth!==8 || decoded.colorType!==(format===11?2:6))
                      throw Error('The truecolor image does not match its SFF sprite header.');
                  }
                  dataUri='data:image/png;base64,'+png.toString('base64');
                }
              }
            }catch(_){/* Keep omitted-frame reporting on the existing preview. */}
            previews.set(sprite.index,dataUri);
          }
          const dataUri=previews.get(sprite.index);
          if(!dataUri){missing++;continue;}
          frames.push({physicalIndex:sprite.index,group:sprite.group,number:sprite.number,time:frame.time,dataUri});
        }
        Object.assign(answer,{actionNumber:animation.number,proofKey:override?animation.proofKey:'',palette:{
          ...paletteIdentityDisplay(archive,palette),...paletteSpriteAssociations.identity(palette)},frames,missing,ambiguous});
      }catch(error){answer.error=error.message;}
      state.post(answer);return true;
    }
    if(action==='openPaletteAnimation'){
      const animation=require('./sff_viewer').nearbyAirAnimations(state.filename).find(item=>item.id===String(message.animationId||''));if(!animation)throw new Error('That neighboring AIR animation is no longer available.');await vscode.commands.executeCommand('air.openAnimationPreview',vscode.Uri.file(path.resolve(path.dirname(state.filename),animation.file)),{action:Number(animation.number)});return true;
    }
    if(action==='openPaletteEffects'){await vscode.commands.executeCommand('zss.openPalFxEditor',vscode.Uri.file(state.filename));return true}
    if (action === 'paletteChooseBankBFile' || String(action || '').startsWith('paletteBankBScratch') || String(action || '').startsWith('paletteBankBSelection')) return this.handlePaletteBankB(state,action,message);
    if(action==='paletteDropFiles')return this.handlePaletteDrop(state,message);
    if(action==='paletteArchiveUndo')return this.applyArchiveHistory(state,'undo');
    if(action==='paletteArchiveRedo')return this.applyArchiveHistory(state,'redo');
    if(action==='paletteStageBankBNew'){
      const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename),archive=readSff(state.filename),name=String(message.name||'').trim().slice(0,128),group=Number(message.group),number=Number(message.number),incoming=message.colors,indexMap=message.indexMap;
      if(!name)throw new Error('Give the new Bank B palette a name.');if(!Number.isInteger(group)||group<0||group>65535||!Number.isInteger(number)||number<0||number>65535)throw new Error('New palette group and index must be whole values from 0 through 65535.');if(!Array.isArray(indexMap)||indexMap.length!==256||indexMap.some((value,index)=>Number(value)!==index))throw new Error('Retained color connections are active, so the saved palette would not match Preview B. Turn off Retain color values and restore an identity layout, or continue through Index Layout & Migration for a reviewed all-attached-sprites reindex.');if(!Array.isArray(incoming)||incoming.length!==256)throw new Error('Bank B must contain exactly 256 colors.');const colors=incoming.map((color,index)=>{if(!Array.isArray(color)||color.length!==4||color.some(value=>!Number.isInteger(value)||value<0||value>255))throw new Error(`Bank B index ${index} is not exact RGBA.`);return color.slice()});
      const answer=await vscode.window.showWarningMessage(`Save Bank B as new palette ${group},${number}?`,{modal:true,detail:`${name}\nPreview B and the staged palette use the same identity index layout and exact RGBA values. A temporary lossless indexed PNG source will be retained in .ikemen-tools/palette-workspace/bank-b-sources. The active SFF is not changed until the reviewed plan is built and adopted.`},'Stage New Palette');if(answer!=='Stage New Palette')return true;service.assertApplicable(state.filename);const current=readSff(state.filename);if(hash(current.buffer)!==session.target.byteHash)throw new Error('The SFF changed while the new palette was being reviewed. Try again.');const root=path.join(this.projectRoot(state.filename),'.ikemen-tools','palette-workspace','bank-b-sources');fs.mkdirSync(root,{recursive:true});const safe=name.replace(/[^a-z0-9._-]+/gi,'_').replace(/^_+|_+$/g,'')||'palette',source=path.join(root,`${safe}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.png`),indices=Buffer.from(Array.from({length:256},(_,index)=>index));transactionalWrite(fs,source,encodeIndexedPng({width:16,height:16},indices,colors,{bitDepth:8}),mutationOptions(state.filename,'palette-bank-b-source',{journalRoot:root,allowExisting:false}));stagePalette(state.filename,source,group,number,current.palettes.map(item=>`${item.group},${item.number}`),{name,tableOrder:INDEX_ORDER});service.refreshFacts(state.filename,{staged:'reviewed-plan'});const refreshed=service.snapshot(state.filename);service.mutate(state.filename,{interaction:{...refreshed.interaction,status:`Staged new palette ${name} at ${group},${number} from a lossless RGBA indexed PNG. Preview B and saved output match; the active SFF is unchanged.`}});this.publish(state);return true;
    }
    if(action==='paletteOverwriteBankB'){
      const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename),archive=readSff(state.filename),physicalIndex=Number(message.physicalIndex),palette=archive.palettes[physicalIndex],incoming=message.colors,indexMap=message.indexMap;
      if(!palette||palette.group!==Number(message.group)||palette.number!==Number(message.number))throw new Error('The selected Bank B palette changed. Select it again before overwriting.');if(palette.dataSize===0)throw new Error(`Bank B is linked. Overwrite its physical owner ${paletteOwnerChain(archive,palette.index).at(-1)} or materialize it through the reviewed build flow.`);if(!Array.isArray(indexMap)||indexMap.length!==256||indexMap.some((value,index)=>Number(value)!==index))throw new Error('Retained color connections are active. Review and reindex every attached sprite before overwriting this palette.');if(!Array.isArray(incoming)||incoming.length!==256)throw new Error('Bank B must contain exactly 256 colors.');const embedded=paletteRgba(archive,palette.index),colors=incoming.map((color,index)=>{if(!Array.isArray(color)||color.length!==4||color.some(value=>!Number.isInteger(value)||value<0||value>255))throw new Error(`Bank B index ${index} is not exact RGBA.`);if(index===0&&color.some((value,channel)=>value!==embedded[0][channel]))throw new Error('Protected Bank B index 0 cannot be changed.');return color.slice()});
      const initiallyPrepared=bufferWithPaletteReplacement(archive,physicalIndex,colors);if(hash(archive.buffer)===hash(initiallyPrepared.buffer)){service.mutate(state.filename,{interaction:{...session.interaction,status:`Palette ${palette.group},${palette.number} already has these exact stored RGB values. Nothing was written and no confirmation was needed.`}});this.publish(state);return true}const before=fs.readFileSync(state.filename),answer=await vscode.window.showWarningMessage(`Overwrite palette ${palette.group},${palette.number} with Bank B?`,{modal:true,detail:`This explicitly replaces only palette ${palette.group},${palette.number} in:\n${path.resolve(state.filename)}\n\nPalette Undo remains available in this open Workshop. Closing or externally changing the SFF ends that in-session Undo authority.`},'Overwrite Palette');if(answer!=='Overwrite Palette')return true;service.assertApplicable(state.filename);const current=readSff(state.filename),currentPalette=current.palettes[physicalIndex];if(hash(before)!==hash(current.buffer)||!currentPalette||currentPalette.group!==palette.group||currentPalette.number!==palette.number)throw new Error('The SFF or Bank B palette changed during confirmation. Review it again.');const prepared=bufferWithPaletteReplacement(current,physicalIndex,colors);if(hash(before)===hash(prepared.buffer)){service.mutate(state.filename,{interaction:{...session.interaction,status:`Palette ${palette.group},${palette.number} already has these exact stored RGB values. Nothing was written.`}});this.publish(state);return true}const label=`Bank B overwrite of palette ${palette.group},${palette.number}`,historyEntry=this.createArchiveHistoryEntry(before,prepared.buffer,label);transactionalWrite(fs,state.filename,prepared.buffer,mutationOptions(state.filename,'palette-bank-b-overwrite',{expectedHash:hash(before)}));const written=fs.readFileSync(state.filename);if(hash(written)!==hash(prepared.buffer))throw new Error('The Bank B overwrite did not verify after writing the SFF.');this.recordArchiveHistoryEntry(state.filename,historyEntry);let refreshed=service.refresh(state.filename,{acceptTarget:true});service.mutate(state.filename,{interaction:{...refreshed.interaction,checkpoints:[],randomArmed:false,status:`Overwrote palette ${palette.group},${palette.number} in ${path.resolve(state.filename)}. Palette Undo is available while this Workshop retains the exact archive history.`}});this.publish(state);return true;
    }
    if (action === 'returnExact') { const session = paletteWorkspaceService().snapshot(state.filename), context = session.context.returnContext;if(session.preview?.dirty)throw Error('Save or reset the retained palette draft before restoring its origin selection.'); if(!context)throw new Error('No exact Palette Workspace return context is available.'); const archive=readSff(state.filename), selectedPalette=archive.palettes?.[session.selection.palette.physicalIndex], contract=createHandoff(this.projectRoot(state.filename),{origin:'palette-workspace',destination:context.kind==='air'?'air-viewer':'sff-browser',requestedAction:'restore-selection',sffPath:state.filename,airPath:context.kind==='air'?context.airPath:'',airSelection:context.kind==='air'?{actionNumber:context.actionNumber,frameIndex:context.frameIndex,sourceLine:context.sourceLine,referencedSprite:context.referencedSprite}:null,sprite:session.selection.sprite,palette:{...session.selection.palette,link:selectedPalette?.dataSize===0?Number(selectedPalette.link):null},sources:[],operationHash:session.migration?.headByteHash||session.bulk?.headByteHash||'',receiptHash:session.bulk?.receiptHash||''}),verified=verifyHandoff(this.projectRoot(state.filename),contract,{readArchive:readSff}); if(!verified.restorable){state.post({type:'paletteWorkspaceOpenOrigin',context:{kind:context.kind,sffPath:context.sffPath,airPath:context.airPath||''},restoredSelection:false,reason:verified.reason,handoff:contract});return true} try { const observed={sffPath:state.filename,sffByteHash:hash(fs.readFileSync(state.filename)),sprites:archive.sprites,palettes:archive.palettes};if(context.kind==='air'){const {parseAir}=require('./air_preview_model'),airBytes=fs.readFileSync(context.airPath);Object.assign(observed,{airPath:context.airPath,airByteHash:hash(airBytes),actions:parseAir(airBytes.toString('utf8'))})}const exact=validateReturnContext(context,observed);state.post({type:'paletteWorkspaceExactReturn',context:exact,handoff:contract,verifiedSelection:verified.selection});}catch(error){state.post({type:'paletteWorkspaceOpenOrigin',context:{kind:context.kind,sffPath:context.sffPath,airPath:context.airPath||''},restoredSelection:false,reason:error.message,handoff:contract});}return true; }
    if(action==='openSffOrigin'){const session=paletteWorkspaceService().snapshot(state.filename);if(session.preview?.dirty)throw Error('Save or reset the retained palette draft before opening its SFF browser.');state.post({type:'paletteWorkspaceOpenOrigin',context:{kind:'sff',sffPath:state.filename},restoredSelection:false});return true;}
    if (action === 'returnWithoutRestore') { const context = paletteWorkspaceService().snapshot(state.filename).context.returnContext; if (!context) throw new Error('No Palette Workspace origin is available.'); state.post({ type: 'paletteWorkspaceOpenOrigin', context: { kind: context.kind, sffPath: context.sffPath, airPath: context.airPath || '' }, restoredSelection: false }); return true; }
    if (action === 'spritePixelReview') return this.reviewSpritePixels(state,message);
    if (action === 'spriteSelect') { const service=paletteWorkspaceService(),session=service.snapshot(state.filename),archive=readSff(state.filename),sprite=archive.sprites[Number(message.value)];if(!sprite)throw new Error('The selected physical sprite no longer exists.');service.mutate(state.filename,{selection:{sprite:{physicalIndex:sprite.index,group:sprite.group,number:sprite.number}},context:{palettePreviewSprite:{physicalIndex:sprite.index,group:sprite.group,number:sprite.number}}});return true; }
    if (['paletteSelect','paletteSpriteMode','associatedSpriteSelect'].includes(action)) { const service=paletteWorkspaceService(),session=service.snapshot(state.filename),archive=readSff(state.filename);paletteSpriteAssociations.assertEvidence(archive,session,message);
      if(action==='associatedSpriteSelect'){const row=paletteSpriteAssociations.associations(archive,session.selection.palette).rows.find(item=>item.physicalIndex===Number(message.value));if(!row)throw Error('That sprite is not associated with the selected palette.');service.mutate(state.filename,{selection:{sprite:{physicalIndex:row.physicalIndex,group:row.group,number:row.number}},context:{palettePreviewSprite:{physicalIndex:row.physicalIndex,group:row.group,number:row.number}}});return true;}
      const palette=action==='paletteSelect'?archive.palettes[Number(message.value)]:exactPalette(archive,session.selection.palette);if(!palette)throw Error('The selected physical palette changed. Refresh and choose again.');const patch=paletteSpriteAssociations.selectionPatch(archive,session,paletteSpriteAssociations.identity(palette),message.mode||session.context?.paletteSpriteMode||'associated');delete patch.association;service.mutate(state.filename,patch);return true;
    }

    if (action === 'interactionIndex') { const service=paletteWorkspaceService(),session=service.snapshot(state.filename),activeIndex=Math.max(0,Math.min(255,Math.trunc(Number(message.value)||0)));service.mutate(state.filename,{interaction:{...session.interaction,activeIndex,randomArmed:false,status:`Selected exact palette index ${activeIndex}.`}});return true; }
    if (action === 'interactionPickPixel') { const service=paletteWorkspaceService(),session=service.snapshot(state.filename),archive=readSff(state.filename),picked=pickInteractionPixel(archive,session.selection.sprite,message),suffix=picked.transparentConvention?' (transparent index convention)':'';service.mutate(state.filename,{interaction:{...session.interaction,activeIndex:picked.index,randomArmed:false,status:`Pixel ${picked.x},${picked.y} uses stored palette index ${picked.index}${suffix}.`}});return true; }
    if (action === 'interactionScope') { const context=this.interactionContext(state),scope=String(message.scope||'index');let interaction;if(scope==='group')interaction=interactionModel.selectNamedGroup(context.interaction,message.groupRef,context.scopePalette,{namedGroupAuthorities:context.named.authorities});else interaction=interactionModel.normalizeInteraction({...context.interaction,scope:scope==='palette'?'palette':'index',namedGroupRef:null,selectedIndexes:[],randomArmed:false,status:scope==='palette'?'Selected the whole palette scope.':'Selected the current index scope.'});context.service.mutate(state.filename,{interaction});return true; }
    if (action === 'interactionFocus') { const service=paletteWorkspaceService(),session=service.snapshot(state.filename),focusMode=['off','dim'].includes(message.mode)?message.mode:'off';service.mutate(state.filename,{interaction:{...session.interaction,focusMode,focusExplicit:true,status:focusMode==='dim'?'Index focus is on. Clear it to show the full palette at normal brightness.':''}});return true; }
    if (action === 'interactionConvertPrecision') {
      try {
        if (Object.keys(message).sort().join(',') !== 'action,token,type'
          || message.type !== 'workspaceAction' || typeof message.token !== 'string'
          || !/^[a-f0-9]{64}$/.test(message.token)) throw Error('Invalid RGB precision conversion request.');
        // assertApplicable refreshes the shared session and advances its revision.
        // Bind to the revision the user reviewed, while comparing fresh content.
        const reviewedRevision = paletteWorkspaceService().snapshot(state.filename).revision;
        const context = this.interactionContext(state);
        const reviewedContext = { ...context, session: { ...context.session, revision: reviewedRevision } };
        const sprite = paletteSpriteAssociations.exactSprite(context.archive, context.session.selection.sprite);
        if (!sprite || ![5, 8].includes(Number(sprite.colorDepth))) {
          throw Error('Select an exact indexed sprite before converting palette RGB precision.');
        }
        const result = require('./palette_precision_conversion').apply(reviewedContext, message.token, new Date().toISOString());
        context.service.mutate(state.filename, result.patch);
        this.refreshCandidateComparison(state);
        state.post({ type: 'palettePrecisionConversionResult', token: message.token, success: true });
      } catch (error) {
        state.post({ type: 'palettePrecisionConversionResult', token: message.token, success: false, message: error.message });
        this.postLive(state);
      }
      return true;
    }
    if (action === 'interactionPrecision') { const service=paletteWorkspaceService(),session=service.snapshot(state.filename),precisionProfile=interactionModel.PRECISION_PROFILES[message.profile]?message.profile:'full';service.mutate(state.filename,{interaction:{...session.interaction,precisionProfile,status:'Precision comparison is preview-only; the retained colors are unchanged.'}});return true; }
    if (csWorkspace.isCsWorkspaceAction(action)) return csWorkspace.handleCsWorkspaceAction({
      vscode,state,message:{...message,action},
      readContext:()=>{
        const session=paletteWorkspaceService().snapshot(state.filename), archive=readSff(state.filename);
        paletteSpriteAssociations.assertEvidence(archive,session,message);
        return {session,archive,scopePalette:paletteSpriteAssociations.identity(exactPalette(archive,session.selection.palette)),
          pixelToken:sprite=>pixelPickToken(archive,sprite)};
      },
      resolveScope:(context,kind)=>this.resolvePaletteUsageScope(state,context,kind)
    });
    if(action==='interactionLoadNamedGroups'||action==='interactionClearNamedGroups'){
      const service=paletteWorkspaceService();
      const bound=()=>{
        const session=service.snapshot(state.filename),archive=readSff(state.filename);
        paletteSpriteAssociations.assertEvidence(archive,session,message);
        const selected=exactPalette(archive,session.selection.palette);
        return {session,palette:paletteSpriteAssociations.identity(selected),colors:paletteRgba(archive,selected.index)};
      };
      const initial=bound();
      if(action==='interactionClearNamedGroups'){
        const prior=initial.session.organizer?.variationNamedGroups;
        if(!prior)return true;
        if(interactionModel.paletteIdentity(prior.palette)!==interactionModel.paletteIdentity(initial.palette))throw Error('Select the palette that owns the loaded named groups before clearing them.');
        const notice=initial.session.interaction.groupLocks?.length?' Locks from previous groups were kept.':'';
        service.mutate(state.filename,{organizer:{variationNamedGroups:null},interaction:{scope:'index',namedGroupRef:null,randomArmed:false,
          status:'Cleared loaded named groups.'+notice}});
        return true;
      }
      const picker=await vscode.window.showOpenDialog({title:'Load exact named palette groups from an indexed PNG',canSelectMany:false,canSelectFiles:true,canSelectFolders:false,filters:{'Indexed PNG':['png']}});
      if(!picker?.[0])return true;
      const current=bound(),authority=exactVariationTemplate(picker[0].fsPath);
      if(JSON.stringify(authority.colors)!==JSON.stringify(current.colors))throw Error('The template palette must match the selected saved palette at every RGBA index.');
      const variationNamedGroups={filename:authority.filename,metadataFilename:authority.metadataFilename,authorityHash:authority.authorityHash,palette:current.palette};
      service.mutate(state.filename,{organizer:{variationNamedGroups},interaction:{scope:'index',namedGroupRef:null,randomArmed:false,
        status:'Loaded '+authority.zones.length+' exact named group(s) from '+path.basename(authority.filename)+'.'+(current.session.interaction.groupLocks?.length?' Locks from previous groups were kept.':'')}});
      return true;
    }
    if (action === 'interactionLockGroup' || action === 'interactionGroupVariation') {
      const reviewedRevision = paletteWorkspaceService().snapshot(state.filename).revision;
      const context = this.interactionContext(state);
      paletteSpriteAssociations.assertEvidence(context.archive, { ...context.session, revision: reviewedRevision }, message);
      const options = { palette: context.scopePalette, namedGroupAuthorities: context.named.authorities,
        randomHue: () => crypto.randomInt(25, 336), now: new Date().toISOString() };
      if (action === 'interactionLockGroup') {
        const interaction = interactionModel.lockNamedGroup(context.interaction, message.groupRef, message.locked, options);
        context.service.mutate(state.filename, { interaction });
        return true;
      }
      const result = interactionModel.groupHueVariation(context.colors, context.interaction, message, options);
      if (!result.changedCount) {
        context.service.mutate(state.filename, { interaction: result.interaction });
        return true;
      }
      context.service.mutate(state.filename, { preview: { dirty: true, stale: false, colors: result.colors,
        label: 'Grouped hue variations for ' + context.palette.group + ',' + context.palette.number },
        interaction: result.interaction, facts: { preview: 'draft' }, applyAllowed: true });
      this.refreshCandidateComparison(state);
      return true;
    }
    if (action === 'interactionToggleLock') { const service=paletteWorkspaceService(),session=service.snapshot(state.filename),index=session.interaction.activeIndex,locks=new Set(session.interaction.lockedIndexes||[]);locks.has(index)?locks.delete(index):locks.add(index);service.mutate(state.filename,{interaction:{...session.interaction,lockedIndexes:[...locks],randomArmed:false,status:`Index ${index} is now ${locks.has(index)?'locked':'editable'}.`}});return true; }
    if (action === 'interactionCopy') { const context=this.interactionContext(state),interaction=interactionModel.copyScope(context.colors,context.interaction,context.scopePalette,{namedGroupAuthorities:context.named.authorities});context.service.mutate(state.filename,{interaction});return true; }
    if (action === 'interactionPaste') { const context=this.interactionContext(state),result=interactionModel.pasteScope(context.colors,context.interaction,context.scopePalette,{namedGroupAuthorities:context.named.authorities,now:new Date().toISOString()});context.service.mutate(state.filename,{preview:{dirty:true,stale:false,colors:result.colors,label:`Scoped paste for ${context.palette.group},${context.palette.number}`},interaction:result.interaction,facts:{preview:'draft'},applyAllowed:true});this.refreshCandidateComparison(state);return true; }
    if (action === 'interactionRestore') { const context=this.interactionContext(state),result=interactionModel.restoreScope(context.colors,context.embeddedColors,context.interaction,{palette:context.scopePalette,namedGroupAuthorities:context.named.authorities,now:new Date().toISOString()});context.service.mutate(state.filename,{preview:{dirty:true,stale:false,colors:result.colors,label:`Restored embedded colors for ${context.palette.group},${context.palette.number}`},interaction:result.interaction,facts:{preview:'draft'},applyAllowed:true});this.refreshCandidateComparison(state);return true; }
    if (action === 'interactionRandom') { const context=this.interactionContext(state),bytes=crypto.randomBytes(1024),result=interactionModel.randomize(context.colors,context.interaction,(index,channel)=>bytes[index*4+channel],{palette:context.scopePalette,namedGroupAuthorities:context.named.authorities,now:new Date().toISOString()});context.service.mutate(state.filename,{preview:result.armedOnly?{}:{dirty:true,stale:false,colors:result.colors,label:`Random exploration for ${context.palette.group},${context.palette.number}`},interaction:result.interaction,facts:result.armedOnly?{}:{preview:'draft'},applyAllowed:true});this.refreshCandidateComparison(state);return true; }
    if (action === 'interactionUndo') { const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename),archive=readSff(state.filename),palette=exactPalette(archive,session.selection.palette),result=interactionModel.undo(this.currentColors(archive,session,palette),session.interaction);service.mutate(state.filename,{...interactionUndoPatch(session,result,palette),...settledDraft(session,result.colors,paletteRgba(archive,palette.index))});this.refreshCandidateComparison(state);return true; }
    if (action === 'interactionRedo') { const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename),archive=readSff(state.filename),palette=exactPalette(archive,session.selection.palette),result=interactionModel.redo(this.currentColors(archive,session,palette),session.interaction);service.mutate(state.filename,{...interactionUndoPatch(session,result,palette),...settledDraft(session,result.colors,paletteRgba(archive,palette.index))});this.refreshCandidateComparison(state);return true; }
    if (action === 'paletteBankColor') {
      // One color from the Bank A editor, added to the retained draft of the palette that is open now. Nothing is written to the SFF.
      const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename),archive=readSff(state.filename),palette=exactPalette(archive,session.selection.palette);
      if(Number(message.physicalIndex)!==palette.index)throw new Error('Another palette was opened before this color was applied. Nothing was changed.');
      const index=assertEditableColorIndex(session.interaction,message.index),color=message.color;
      if(!Array.isArray(color)||color.length!==4||color.some(value=>!Number.isInteger(value)||value<0||value>255))throw new Error('Choose exact RGBA values from 0 to 255.');
      const before=this.currentColors(archive,session,palette);if(before[index].every((value,channel)=>value===color[channel]))return true;
      const colors=before.map((value,at)=>at===index?color.slice():value.slice()),interaction={...interactionModel.joinCheckpoint(session.interaction,before,before.map((value,at)=>at===index?color:value),`Index ${index} color`,new Date().toISOString(),message.group),activeIndex:index,status:`Index ${index} changed in the draft. The SFF is unchanged until you save.`};
      service.preview(state.filename,{colors,label:`Color edits for ${palette.group},${palette.number}`});service.mutate(state.filename,{interaction,...settledDraft(session,colors,paletteRgba(archive,palette.index))});this.refreshCandidateComparison(state);return true;
    }
    if (action === 'interactionReset') { const context=this.interactionContext(state);if(context.interaction.scope==='group'){const result=interactionModel.resetScope(context.colors,context.embeddedColors,context.interaction,{palette:context.scopePalette,namedGroupAuthorities:context.named.authorities,now:new Date().toISOString()});context.service.mutate(state.filename,{preview:{dirty:true,stale:false,colors:result.colors,label:`Reset named group for ${context.palette.group},${context.palette.number}`},facts:{preview:'draft'},interaction:result.interaction,applyAllowed:true});this.refreshCandidateComparison(state);}else context.service.mutate(state.filename,{preview:{dirty:false},facts:{preview:'none'},interaction:{...context.interaction,checkpoints:[],randomArmed:false,status:'Retained draft reset to the exact embedded palette.'}});return true; }
    if (action === 'preview' || action === 'applyPalettePreview') { const service=paletteWorkspaceService(),session = service.snapshot(state.filename), archive = readSff(state.filename), palette = exactPalette(archive, session.selection.palette); service.preview(state.filename, { colors: paletteRgba(archive, palette.index), label: `Embedded ${palette.group},${palette.number}`, rebase: true }); service.mutate(state.filename,{interaction:{...session.interaction,checkpoints:[],randomArmed:false,status:'Preview rebased to the exact embedded palette.'}}); return true; }
    if (['paletteRed', 'paletteGreen', 'paletteBlue', 'paletteHtmlColor'].includes(action)) {
      const service = paletteWorkspaceService(), session = service.assertApplicable(state.filename), archive = readSff(state.filename), palette = exactPalette(archive, session.selection.palette), colors = (session.preview?.dirty && Array.isArray(session.preview.colors) ? session.preview.colors : paletteRgba(archive, palette.index)).map(color => color.slice()), index = assertEditableColorIndex(session.interaction,message.colorIndex ?? message.index ?? 0);
      if (action === 'paletteHtmlColor') { const match = /^#?([0-9a-f]{6})$/i.exec(String(message.value || '')); if (!match) throw new Error('Enter a six-digit HTML color.'); colors[index][0] = parseInt(match[1].slice(0, 2), 16); colors[index][1] = parseInt(match[1].slice(2, 4), 16); colors[index][2] = parseInt(match[1].slice(4, 6), 16); }
      else { const channel = { paletteRed: 0, paletteGreen: 1, paletteBlue: 2 }[action]; colors[index][channel] = Math.max(0, Math.min(255, Math.round(Number(message.value) || 0))); }
      const interaction=interactionModel.pushCheckpoint(session.interaction,this.currentColors(archive,session,palette),'Before color edit',new Date().toISOString());service.preview(state.filename, { colors, label: `Color edits for ${palette.group},${palette.number}` });service.mutate(state.filename,{interaction});this.refreshCandidateComparison(state); return true;
    }
    if(action==='paletteColorsBatch'){
      const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename),archive=readSff(state.filename),palette=exactPalette(archive,session.selection.palette),before=this.currentColors(archive,session,palette),incoming=message.colors;
      if(!Array.isArray(incoming)||incoming.length!==256)throw new Error('A reviewed palette bank must contain exactly 256 colors.');const locks=new Set([0,...(session.interaction.lockedIndexes||[])]),colors=incoming.map((color,index)=>{if(!Array.isArray(color)||color.length!==4||color.some(value=>!Number.isInteger(value)||value<0||value>255))throw new Error(`Palette index ${index} does not contain exact RGBA bytes.`);if(locks.has(index)&&color.some((value,channel)=>value!==before[index][channel]))throw new Error(`Locked palette index ${index} cannot be changed or displaced.`);return color.slice()});
      const interaction=interactionModel.pushCheckpoint(session.interaction,before,String(message.label||'Before palette-bank edit'),new Date().toISOString());service.preview(state.filename,{colors,label:String(message.label||`Palette bank edits for ${palette.group},${palette.number}`)});service.mutate(state.filename,{interaction,applyAllowed:true,facts:{preview:'draft'}});this.refreshCandidateComparison(state);return true;
    }
    if(action==='paletteAdoptBankDraft'){
      const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename),archive=readSff(state.filename),palette=archive.palettes[Number(message.physicalIndex)];if(!palette)throw new Error('Bank B no longer exists in this SFF.');if(palette.dataSize===0)throw new Error(`Bank B is a linked palette. Edit its physical owner ${paletteOwnerChain(archive,palette.index).at(-1)} or materialize it through the reviewed SFF build flow.`);if(session.preview?.dirty&&Number(session.selection.palette.physicalIndex)!==palette.index)throw new Error('Save or reset Bank A before adopting a different palette as Bank B.');const embedded=paletteRgba(archive,palette.index),incoming=message.colors;if(!Array.isArray(incoming)||incoming.length!==256)throw new Error('Bank B must contain exactly 256 colors.');const colors=incoming.map((color,index)=>{if(!Array.isArray(color)||color.length!==4||color.some(value=>!Number.isInteger(value)||value<0||value>255))throw new Error(`Bank B index ${index} is not exact RGBA.`);if(index===0&&color.some((value,channel)=>value!==embedded[0][channel]))throw new Error('Protected Bank B index 0 cannot be changed.');return color.slice()});const interaction=interactionModel.pushCheckpoint({...session.interaction,activeIndex:Math.max(1,session.interaction.activeIndex||1)},embedded,'Before adopting Bank B',new Date().toISOString());service.mutate(state.filename,{selection:{palette:{physicalIndex:palette.index,group:palette.group,number:palette.number}},preview:{dirty:true,stale:false,colors,label:String(message.label||'Bank B comparison adopted')},interaction,applyAllowed:true,facts:{preview:'draft'}});this.refreshCandidateComparison(state);return true;
    }
    if (action === 'replace' || action === 'replacePalette') return this.replace(state);
    if (action === 'saveCurrentPaletteDraft') return this.saveCurrentPaletteDraft(state,message.draft);
    if (action === 'edit' || action === 'savePaletteEdits') return this.replace(state, message.colors || paletteWorkspaceService().snapshot(state.filename).preview.colors);
    if (action === 'resetPaletteEdits') { const service=paletteWorkspaceService(),session=service.discardPreview(state.filename);service.mutate(state.filename,{interaction:{...session.interaction,checkpoints:[],randomArmed:false,status:'Retained draft reset to the exact embedded palette.'}}); return true; }
    if (action === 'importAct') { const files = await this.chooseSources(state, false); return files.length ? this.previewSource(state, files[0], false) : true; }
    if (action === 'compareAct') { const files = await this.chooseSources(state, false); return files.length ? this.previewSource(state, files[0], true) : true; }
    if (action === 'previewLibraryPalette' || action === 'compareLibraryPalette') { let source = message.file; if (!source) { const files = await this.chooseSources(state, false); source = files[0]; } return source ? this.previewSource(state, source, action === 'compareLibraryPalette') : true; }
    if (action === 'export' || ['exportAct', 'exportAco', 'exportSwatchPng', 'exportArtistPack'].includes(action)) return this.export(state);
    if (action === 'add' || action === 'stageLibraryPalette') return this.add(state);
    if (action === 'choosePaletteFiles') { await this.chooseSources(state, true); return true; }
    if (action === 'choosePaletteLibrary') { const picked = await vscode.window.showOpenDialog({ title: 'Choose project palette library', canSelectFiles: false, canSelectFolders: true, canSelectMany: false }); if (picked?.[0]) { const config = vscode.workspace.getConfiguration('ikemenZss', vscode.Uri.file(state.filename)); await config.update('paletteLibraryPath', picked[0].fsPath, vscode.ConfigurationTarget.WorkspaceFolder); this.sendLibrary(state); } return true; }
    if (action === 'finishPaletteBuild') { await vscode.commands.executeCommand('ikemen.palettePlayer.finishStaged', vscode.Uri.file(state.filename)); this.publish(state); this.sendLibrary(state); return true; }
    return false;
  }); }
  async scratchSaveAs(draftId){const state=this.scratchService.snapshot(draftId),picked=await vscode.window.showSaveDialog({title:'Save lossless IKEMaker palette document',defaultUri:state.destination?.filename?vscode.Uri.file(state.destination.filename):undefined,filters:{'IKEMaker palette document':['ikpalette.json']}});if(!picked)return null;let filename=path.resolve(picked.fsPath);if(!/\.ikpalette\.json$/i.test(filename))filename+='.ikpalette.json';const replaceEvidence=fs.existsSync(filename)?scratchEvidence(filename):null;if(replaceEvidence){const answer=await vscode.window.showWarningMessage(`Replace ${path.basename(filename)}?`,{modal:true,detail:`This replaces only the lossless palette document at:\n${filename}\n\nThe retained draft and any SFF remain unchanged until the verified save completes.`},'Replace Existing File');if(answer!=='Replace Existing File')return null;}return this.scratchService.save(draftId,filename,{replace:Boolean(replaceEvidence),replaceEvidence});}
  async scratchImportText() {
    const picked=await vscode.window.showOpenDialog({title:'Import palette into a new draft',filters:{'Palette files':['pal','rgba','act','png','pcx']},canSelectMany:false});
    if(!picked?.length)return;
    return this.importPaletteFile(picked[0].fsPath);
  }
  async importPaletteFile(filename,options={}) {
    const size=fs.statSync(filename).size;
    let input, actSource;
    if(/\.(pal|rgba)$/i.test(filename)) {
      if(size>32768)throw Error('Palette text exceeds 32 KB.');
      input=require('./palette_text_format').parsePaletteText(fs.readFileSync(filename));
    }else{
      if(!/\.(act|png|pcx)$/i.test(filename))throw Error('Unsupported palette format.');
      if(size>64*1024*1024)throw Error('Palette file exceeds 64 MB.');
      const bytes=fs.readFileSync(filename);
      if(/\.pcx$/i.test(filename)){
        input=require('./palette_pcx').readPalette(bytes);
      }else if(/\.png$/i.test(filename)){
        input=pngPaletteRgba(bytes,{padTo256:false});
      }else{
        const order=vscode.workspace.getConfiguration('ikemenZss',vscode.Uri.file(filename)).get('actPaletteOrder',INDEX_ORDER);
        input=readAct(bytes,order);
        actSource={bytes:bytes.toString('base64'),order};
        const count=bytes.length===772?bytes.readUInt16BE(768):256;
        const effectiveCount=count||256,transparent=bytes.length===772?bytes.readUInt16BE(770):0;
        if(count>256||transparent!==65535&&transparent>=effectiveCount)throw Error('Invalid ACT count or transparent-index trailer.');
        if(effectiveCount<256)input=input.slice(0,effectiveCount);
      }
    }
    const colors=scratchDocument.defaultColors();
    for(let i=1;i<input.length;i++)colors[i]=input[i];
    const state=this.scratchService.create({name:path.parse(filename).name.slice(0,120),colors,textSource:{count:input.length,firstColor:input[0],...(actSource?{act:actSource}:{})}});
    this.scratchService.status(state.document.draftId,'Imported '+input.length+' colors. Slot 0 is masked in the draft. Text export retains its original color.');
    return this.openScratchWorkspace(null,{...options,importedFile:filename,draftId:state.document.draftId});
  }
  async scratchExportText(draftId) {
    const state=this.scratchService.snapshot(draftId);
    const choice=await vscode.window.showQuickPick([{label:'IKEMEN RGBA (all channels)',format:'rgba'},{label:'JASC PAL (RGB only)',format:'pal'}],{title:'Export palette text'});
    if(!choice)return;
    const doc=state.document, source=doc.textSource;
    let count=source?.count||256;
    for(let i=count;i<256;i++)if(doc.colors[i].some((v,c)=>v!==(c===3?255:0)))count=i+1;
    const colors=doc.colors.slice(0,count);
    if(source)colors[0]=source.firstColor;
    if(choice.format==='pal'&&colors.some((c,i)=>c[3] !== (i===0?0:255))){
      const answer=await vscode.window.showWarningMessage('JASC PAL stores RGB only. Export this copy without alpha?',{modal:true},'Export RGB');
      if(answer!=='Export RGB')return;
    }
    const ext=choice.format;
    const picked=await vscode.window.showSaveDialog({title:'Export '+count+' palette colors',filters:{'Palette file':[ext]}});
    if(!picked)return;
    const filename=picked.fsPath.toLowerCase().endsWith('.'+ext)?picked.fsPath:picked.fsPath+'.'+ext;
    if(this.scratchService.snapshot(draftId).revision!==state.revision)throw Error('The palette changed during export. Review it again.');
    const before=fs.existsSync(filename)?fs.readFileSync(filename):Buffer.alloc(0);
    const bytes=require('./palette_text_format').writePaletteText(colors,ext);
    transactionalWrite(fs,filename,bytes,mutationOptions(filename,'palette-scratch-export-text',{expectedHash:hash(before),allowExisting:true}));
    this.scratchService.status(draftId,'Exported '+count+' colors to '+filename);
  }
  async scratchExportPcx(draftId) {
    const state=this.scratchService.snapshot(draftId);
    const plan=require('./palette_pcx').prepareExport(state.document);
    const details=['PCX stores 256 RGB entries; no alpha is stored. On palette import, index0 is treated as transparent and all other entries are opaque. Original mask RGB is retained.'];
    if(plan.padded)details.push(plan.padded+' unused entries will be padded black; PCX cannot retain a short palette count.');
    if(plan.alphaLoss.length)details.push('Alpha changes at indexes: '+plan.alphaLoss.join(', ')+'. Use indexed PNG or RGBA for lossless alpha.');
    const answer=await vscode.window.showWarningMessage('Export an indexed PCX palette copy?',{modal:true,detail:details.join('\n')},'Export RGB PCX');
    if(answer!=='Export RGB PCX')return null;
    const picked=await vscode.window.showSaveDialog({title:'Export indexed palette swatch PCX',filters:{'Indexed palette PCX':['pcx']}});
    if(!picked)return null;
    if(this.scratchService.snapshot(draftId).revision!==state.revision)throw Error('The palette changed during export. Review it again.');
    const filename=/\.pcx$/i.test(picked.fsPath)?picked.fsPath:picked.fsPath+'.pcx';
    const observed=fs.existsSync(filename)?fs.readFileSync(filename):Buffer.alloc(0);
    transactionalWrite(fs,filename,plan.bytes,mutationOptions(filename,'palette-scratch-export-pcx',{expectedHash:hash(observed),allowExisting:true}));
    if(!fs.readFileSync(filename).equals(plan.bytes))throw Error('Exported palette PCX failed reopen verification.');
    require('./palette_pcx').readPalette(fs.readFileSync(filename));
    this.scratchService.status(draftId,'Exported 256-entry RGB PCX palette copy: '+filename);
    return filename;
  }
  async scratchExportPng(draftId) {
    const state=this.scratchService.snapshot(draftId);
    const bytes=require('./palette_standalone_export').palettePng(state.document);
    const picked=await vscode.window.showSaveDialog({title:'Export indexed palette swatch PNG',filters:{'Indexed palette PNG':['png']}});
    if(!picked)return null;
    if(this.scratchService.snapshot(draftId).revision!==state.revision)throw Error('The palette changed during export. Review it again.');
    const filename=/\.png$/i.test(picked.fsPath)?picked.fsPath:picked.fsPath+'.png';
    const observed=fs.existsSync(filename)?fs.readFileSync(filename):Buffer.alloc(0);
    transactionalWrite(fs,filename,bytes,mutationOptions(filename,'palette-scratch-export-png',{expectedHash:hash(observed),allowExisting:true}));
    if(!fs.readFileSync(filename).equals(bytes))throw Error('Exported palette PNG failed reopen verification.');
    this.scratchService.status(draftId,'Exported indexed palette PNG with original mask RGB and exact alpha: '+filename);
    return filename;
  }
  async scratchExportAct(draftId) {
    const state=this.scratchService.snapshot(draftId);
    const codec=require('./palette_standalone_export');
    const layout=await vscode.window.showQuickPick(codec.actLayouts(state.document),{title:'Export ACT palette layout'});
    if(!layout)return null;
    const result=codec.paletteAct(state.document,layout);
    if(result.padded){
      const answer=await vscode.window.showWarningMessage('This ACT layout stores 256 RGB colors.',{modal:true,detail:result.padded+' unused entries will be padded black. Choose Modern ACT or indexed PNG to retain the short palette count.'},'Export Padded ACT');
      if(answer!=='Export Padded ACT')return null;
    }
    const picked=await vscode.window.showSaveDialog({title:'Export RGB palette as ACT',filters:{'Adobe color table':['act']}});
    if(!picked)return null;
    if(this.scratchService.snapshot(draftId).revision!==state.revision)throw Error('The palette changed during export. Review it again.');
    const filename=/\.act$/i.test(picked.fsPath)?picked.fsPath:picked.fsPath+'.act';
    const observed=fs.existsSync(filename)?fs.readFileSync(filename):Buffer.alloc(0);
    transactionalWrite(fs,filename,result.bytes,mutationOptions(filename,'palette-scratch-export-act',{expectedHash:hash(observed),allowExisting:true}));
    if(!fs.readFileSync(filename).equals(result.bytes))throw Error('Exported ACT failed reopen verification.');
    this.scratchService.status(draftId,'Exported ACT copy: '+filename);
    return filename;
  }
  async scratchAddToSff(draftId){const state=this.scratchService.snapshot(draftId),eligibility=scratchDocument.actAlphaLossEligibility(state.document);if(!eligibility.eligible)throw new Error('An SFF palette handoff uses ACT and cannot preserve alpha outside index 0. Resolve the reported alpha entries before continuing.');const picked=await vscode.window.showOpenDialog({title:'Choose the exact SFF that will receive the reviewed palette plan',canSelectMany:false,canSelectFiles:true,canSelectFolders:false,filters:{'SFF archive':['sff']}});if(!picked?.[0])return null;const sff=path.resolve(picked[0].fsPath),archive=readSff(sff),mode=await vscode.window.showQuickPick([{label:'Append palette',description:'Use the next free number in the selected group.',mode:'append'},{label:'Insert before a palette number',description:'Shift later palette numbers only after review.',mode:'insert'}],{title:'Place scratch palette in the SFF build plan'});if(!mode)return null;const groupText=await vscode.window.showInputBox({title:'Destination palette group',value:'1',validateInput:value=>/^\d+$/.test(String(value||''))&&Number(value)<=65535?undefined:'Enter a whole group number from 0 through 65535.'});if(groupText===undefined)return null;let beforeNumber=0;if(mode.mode==='insert'){const text=await vscode.window.showInputBox({title:'Insert before palette number',value:'1',validateInput:value=>/^\d+$/.test(String(value||''))&&Number(value)<=65535?undefined:'Enter a whole palette number from 0 through 65535.'});if(text===undefined)return null;beforeNumber=Number(text)}const root=path.join(path.dirname(sff),'.ikemen-tools','palette-scratch-sources'),source=path.join(root,`${state.document.draftId}-${state.document.semanticHash.slice(0,12)}.act`),request={group:Number(groupText),mode:mode.mode,beforeNumber,occupiedIds:archive.palettes.map(item=>`${item.group},${item.number}`),existingColors:archive.palettes.map(item=>({label:`Embedded ${item.group},${item.number}`,group:item.group,number:item.number,colors:paletteRgba(archive,item.index)}))};let approvedPreflight=null;const result=await reviewAndStageScratchPlan({sffFilename:sff,request,sourceFilename:source,sourceBytes:paletteAct(state.document.colors),name:state.document.name,tableOrder:INDEX_ORDER,confirm:async preflight=>{approvedPreflight=preflight;const detail=`${state.document.name} → ${preflight.assigned.map(item=>`${item.group},${item.number}`).join(', ')}. ${preflight.shifted.length} existing palette coordinate${preflight.shifted.length===1?'':'s'} will shift in the staged plan. The active SFF remains unchanged.`;return await vscode.window.showWarningMessage('Add this palette to the reviewed SFF build plan?',{modal:true,detail},'Stage Reviewed Plan')==='Stage Reviewed Plan';}});if(!result)return null;this.scratchService.status(draftId,`Staged reviewed palette ${approvedPreflight.assigned[0].group},${approvedPreflight.assigned[0].number} for ${path.basename(sff)}. The active SFF is unchanged.`);await this.openTargetWorkspace(vscode.Uri.file(sff),{origin:{surface:'palette-scratch',draftId}});return result;}
  async handleScratch(draftId,message={}){if(message.type==='openPaletteWorkspace'){await vscode.commands.executeCommand('ikemen.palette.openWorkspace',undefined,{section:message.section});return true}if(message.type!=='scratchAction')return false;const state=this.scratchService.snapshot(draftId),action=String(message.action||'');if(Number(message.revision)!==state.revision)throw new Error('The palette draft changed. Review the refreshed values and try again.');if(action==='importText'){await this.scratchImportText();return true}if(action==='exportText'){await this.scratchExportText(draftId);return true}if(action==='exportPng'){await this.scratchExportPng(draftId);return true}if(action==='exportPcx'){await this.scratchExportPcx(draftId);return true}if(action==='createFromImages'){await this.createFromImages();return true}if(action==='select'){this.scratchService.select(draftId,message.index);return true}if(action==='rename'){this.scratchService.rename(draftId,state.revision,message.name);return true}if(action==='color'){this.scratchService.color(draftId,state.revision,message.index,message.rgba);return true}if(action==='undo'){this.scratchService.undo(draftId,state.revision);return true}if(action==='redo'){this.scratchService.redo(draftId,state.revision);return true}if(action==='save'){if(!state.destination)return Boolean(await this.scratchSaveAs(draftId));this.scratchService.save(draftId,state.destination.filename);return true}if(action==='saveAs'){await this.scratchSaveAs(draftId);return true}if(action==='export'){await this.scratchExportAct(draftId);return true}if(action==='add'){await this.scratchAddToSff(draftId);return true}return false;}
    async createFromImages() {
        const picked = await vscode.window.showOpenDialog({
            title: 'Create working palette from images',
            canSelectMany: true,
            canSelectFiles: true,
            canSelectFolders: false,
            filters: {
                'PNG or PCX images': ['png', 'pcx']
            }
        });
        if (!picked?.length) return;
        const model = require('./palette_from_images');
        if (picked.length > model.LIMITS.files) throw Error('Choose at most 32 images.');
        let total = 0;
        const files = picked.map(uri => {
                const stat = fs.statSync(uri.fsPath);
                total += stat.size;
                if (!stat.isFile() || total > model.LIMITS.bytes) throw Error('Combined image files exceed 32 MB or contain a non-file.');
                return {
                    name: path.basename(uri.fsPath),
                    bytes: fs.readFileSync(uri.fsPath)
                }
            });
        let review = model.buildWorkingPalette(files,{reduction:'median'});
        const panel = vscode.window.createWebviewPanel('ikemenPaletteFromImages', 'Create From Images · Review', await paletteWorkspaceColumn(), {
                enableScripts: true
            });
    require('./viewer_group').trackViewerPanel(panel);
        panel.webview.html = require('./webview_policy').protect(model.reviewHtml(review), panel.webview.cspSource);
        let accepted = false;
        panel.webview.onDidReceiveMessage(message => {
            if(message?.type === 'mergePage' && !accepted && Number.isSafeInteger(message.page)){
                panel.webview.html=require('./webview_policy').protect(model.reviewHtml(review,message.page),panel.webview.cspSource);
                return;
            }
            if(message?.type === 'pcxTransparency' && !accepted){review=model.buildWorkingPalette(files,{pcxTransparentZero:message.transparentZero===true,reduction:review.reduction,maximum:review.maximum});panel.webview.html=require('./webview_policy').protect(model.reviewHtml(review),panel.webview.cspSource);return;}
            if(message?.type === 'reviewReduction' && !accepted){try{review=model.buildWorkingPalette(files,{pcxTransparentZero:review.pcxTransparentZero,reduction:message.reduction,maximum:message.maximum});panel.webview.html=require('./webview_policy').protect(model.reviewHtml(review),panel.webview.cspSource);}catch(error){vscode.window.showErrorMessage(error.message);}return;}
            if (message?.type !== 'createWorkingPalette' || accepted) return;
            accepted = true;
            const state = this.scratchService.create({
                name: 'Palette from images',
                colors: review.colors
            });
            panel.dispose();
            this.openScratchWorkspace(null, {
                draftId: state.document.draftId
            }).catch(error => vscode.window.showErrorMessage(error.message));
        });
    }

  async resumeScratchWorkspace(){const items=this.scratchService.list(),picked=await vscode.window.showQuickPick(items.map(item=>({label:item.name,description:item.dirty?'Unsaved retained draft':item.destination||'Retained palette',detail:item.status,draftId:item.draftId})),{title:'Resume retained palette draft',placeHolder:items.length?'Choose an exact retained palette draft.':'No retained palette drafts are available.'});return picked?this.openScratchWorkspace(null,{draftId:picked.draftId}):undefined;}
  async focusTargetTool(uri,options={}){const filename=path.resolve(uri?.fsPath||uri?.path||'');if(!filename||!/[.]sff$/i.test(filename))return false;let panel=this.targetPanels.get(filename.toLowerCase());if(!panel){panel=await this.openTargetWorkspace(vscode.Uri.file(filename),{section:'live-edit',origin:{surface:'palette-companion'}})}if(!panel)return false;panel.reveal();await panel.webview.postMessage({type:'paletteCompanionFocusTool',focus:String(options.focus||'live-edit'),tool:String(options.tool||'')});return true;}
  async invokeCompanionControl(uri,action={}){const filename=path.resolve(uri?.fsPath||uri?.path||'');if(!filename||!/[.]sff$/i.test(filename))return false;let panel=this.targetPanels.get(filename.toLowerCase());if(!panel)panel=await this.openTargetWorkspace(vscode.Uri.file(filename),{section:'live-edit',origin:{surface:'palette-companion'}});if(!panel)return false;await panel.webview.postMessage({type:'paletteCompanionBridgeAction',action});return true;}
  async openScratchWorkspace(uri,options={}){let state;if(options.draftId)state=this.scratchService.snapshot(options.draftId);else if(uri?.fsPath||uri?.path){const filename=path.resolve(uri.fsPath||uri.path);state=this.scratchService.openFile(filename)}else state=this.scratchService.create({name:options.name||'Untitled palette'});const draftId=state.document.draftId,targetColumn=await paletteWorkspaceColumn(),existing=this.scratchPanels.get(draftId);if(existing){if(options.assetOpenMode!=='new')this.closeOtherPalettePanels(existing);existing.reveal(existing.viewColumn||targetColumn,false);return existing}const seed=state.destination?.filename||`scratch:${draftId}`;if(!await assetWorkspace.beforeOpen(seed,options))return;if(options.assetOpenMode!=='new')this.closeOtherPalettePanels();const panel=vscode.window.createWebviewPanel('ikemenPaletteScratch',`${state.document.name} · Palette Workshop`,targetColumn,{enableScripts:true,retainContextWhenHidden:true});this.scratchPanels.set(draftId,panel);this.bindEntityPicker(panel);assetWorkspace.setOpenDisposition(panel,options);assetWorkspace.trackStandalonePalette(panel,()=>this.scratchService.snapshot(draftId).destination?.filename||options.importedFile);panel.webview.html=require('./webview_policy').protect(assetWorkspace.decorate(panel,seed,'palette',scratchHtml({state,appearance:require('./viewer_appearance_preferences').read(vscode,'palette',state.destination?.filename||options.importedFile)})),panel.webview.cspSource);const detach=this.scratchService.attach(draftId,`palette-scratch:${draftId}`,next=>{panel.title=`${next.document.name} · Palette Workshop`;panel.webview.postMessage({type:'paletteScratchState',state:next})});panel.webview.onDidReceiveMessage(message=>(async()=>{if(message?.type==='ikemaker.universal-toolbar.invoke'&&message?.slotId==='save'){await this.handleScratch(draftId,{type:'scratchAction',action:'save',revision:this.scratchService.snapshot(draftId).revision});return}if(message?.type==='assetWorkspaceReady'){await handleLaunchMessage(message,this.scratchService.snapshot(draftId).destination?.filename||'','palette',panel);await panel.webview.postMessage({type:'paletteScratchState',state:this.scratchService.snapshot(draftId)});return}if(await handleLaunchMessage(message,this.scratchService.snapshot(draftId).destination?.filename||'', 'palette',panel))return;await this.handleScratch(draftId,message)})().catch(error=>vscode.window.showErrorMessage(`Palette Workshop: ${error.message}`)));panel.onDidDispose(()=>{detach();if(this.scratchPanels.get(draftId)===panel)this.scratchPanels.delete(draftId)});return panel;}
  async openSourceWorkspace(uri, options = {}) {
    const filename = path.resolve(uri?.fsPath || uri?.path || '');
    if (!filename || !fs.existsSync(filename)) return Promise.resolve();
    return singleFlight(this.openingPanels, `source:${filename.toLowerCase()}`, () => this.openSourceWorkspaceOnce(vscode.Uri.file(filename), options));
  }

  async handlePaletteBankB(state, action, message) {
    const requestId = message.requestId;
    if (typeof requestId !== 'string' || !requestId || requestId.length > 120) throw Error('Invalid palette bank request.');
    const reply = (type, payload = {}) => state.post({ type, requestId, ...payload });
    try {
      if (action === 'paletteChooseBankBFile') {
        const picked = await vscode.window.showOpenDialog({ title:'Choose a Bank B palette file', canSelectMany:false, canSelectFiles:true, canSelectFolders:false,
          filters:{ 'Palette files':['act','png'] } });
        if (!picked?.[0]) { reply('paletteBankBOperationCancelled'); return true; }
        const filename = picked[0].fsPath, info = fs.statSync(filename);
        if (!info.isFile() || info.size > paletteWorkshopDrop.LIMITS.maximumImageBytes) throw Error('The chosen palette file exceeds the supported file size.');
        const bytes = fs.readFileSync(filename);
        if (bytes.length > paletteWorkshopDrop.LIMITS.maximumImageBytes) throw Error('The chosen palette file exceeds the supported file size.');
        return await this.handlePaletteDrop(state, { ...message, files:[{ name:path.basename(filename), bytes:bytes.toString('base64') }] });
      }
      if (action === 'paletteBankBScratchList') {
        reply(action,{items:this.scratchService.list()});
        return true;
      }
      if (action === 'paletteBankBScratchOpen' || action === 'paletteBankBScratchSave') {
        let scratch;
        if (action === 'paletteBankBScratchOpen') scratch = this.scratchService.snapshot(message.draftId);
        else {
          if (typeof message.name !== 'string' || !message.name.trim() || message.name.length > 80) throw Error('Enter a scratch palette name from 1 to 80 characters.');
          const { name, draftId, expectedRevision } = message, colors = paletteWorkshopDrop.exactColors(message.colors);
          if (draftId && (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0)) throw Error('Refresh the scratch palette revision before saving.');
          scratch = draftId ? this.scratchService.update(draftId,expectedRevision,doc=>({...doc,name,colors})) : this.scratchService.create({name,colors});
        }
        const { document, revision, dirty, destination } = scratch;
        reply('paletteBankBScratchDocument',{document:{draftId:document.draftId,name:document.name,colors:document.colors,revision,dirty,destination:destination?.filename}});
        return true;
      }
      if (['paletteBankBSelectionList','paletteBankBSelectionSave','paletteBankBSelectionDelete','paletteBankBSelectionRebind'].includes(action)) {
        const file = fs.realpathSync(state.filename), store = this.bankSelectionStore;
        const evidence = item => {
          const session = paletteWorkspaceService().snapshot(state.filename), archive = readSff(state.filename), archiveHash = hash(archive.buffer);
          if (archiveHash !== session.target?.byteHash) throw Error('The active SFF changed. Refresh the palette workspace.');
          if (item?.bank === 'A' && item.palettePhysicalIndex !== session.selection.palette?.physicalIndex ||
              item?.bank === 'B' && item.palettePhysicalIndex !== null && !archive.palettes[item.palettePhysicalIndex]) throw Error('The selected stored palette changed. Choose its saved selection again.');
          if (item?.scratchId) this.scratchService.snapshot(item.scratchId);
          return {archiveHash, palette:item?.palettePhysicalIndex==null?null:archive.palettes[item.palettePhysicalIndex]};
        };
        const item = action==='paletteBankBSelectionRebind'?message.target:message.item;
        const current=evidence(item);
        let items;
        if (action==='paletteBankBSelectionRebind') {
          const { normalizeBankSelection } = require('./palette_bank_selection_store');
          let next=normalizeBankSelection(message.target,current.archiveHash);
          const prior=normalizeBankSelection(message.item,message.item?.archiveHash);
          if (prior.archiveHash===current.archiveHash || !current.palette || prior.scratchId || next.scratchId) throw Error('Choose a saved selection bound to an older SFF revision and an exact current stored palette.');
          const session=paletteWorkspaceService().snapshot(state.filename), adopted=session.migration.layoutCandidate;
          let expectedIndexes, indexReview='Review the same swatch positions in the current palette.';
          if(adopted?.state==='adopted'&&adopted.built?.sourceHash===prior.archiveHash&&adopted.built.candidateHash!==current.archiveHash&&adopted.paletteIds?.includes(next.palettePhysicalIndex)) throw Error('These swatches were saved before the adopted layout moved indexes. The archive has changed again. Review the current colors and save a new set.');
          if (adopted?.state==='adopted' && adopted.built?.sourceHash===prior.archiveHash &&
              adopted.built?.candidateHash===current.archiveHash && adopted.paletteIds?.includes(next.palettePhysicalIndex)) {
            const saved=this.migrationSnapshot(state.filename,session);
            if (!saved || saved.headByteHash!==adopted.headHash) throw Error('The adopted layout evidence changed.');
            const mapping=migrationModel.mapping(saved.plan).oldToNew;
            expectedIndexes=prior.indexes.map(displayIndex=>mapping[prior.map.indexOf(displayIndex)]).map(index=>Number.isInteger(index)?next.map[index]:null);
            if (expectedIndexes.some(index=>!Number.isInteger(index)||index===0)) throw Error('The layout reclaimed one or more selected swatches. Create a new selection from the current palette.');
            next={...next,indexes:expectedIndexes};
            indexReview='Reviewed layout moves selected positions '+prior.indexes.join(', ')+' to '+expectedIndexes.join(', ')+'.';
          }
          const answer=await vscode.window.showWarningMessage('Rebind saved swatches to the current SFF revision?',{modal:true,
            detail:next.name+' · Bank '+next.bank+' · stored palette '+current.palette.group+','+current.palette.number+' (physical '+current.palette.index+'). '+indexReview+' '+prior.archiveHash.slice(0,12)+' → '+next.archiveHash.slice(0,12)},'Rebind selection');
          if (answer!=='Rebind selection') { reply('paletteBankBOperationCancelled'); return true; }
          if (evidence(next).archiveHash!==current.archiveHash) throw Error('The current SFF changed while reviewing the rebind.');
          items=await store.rebind(file,current.archiveHash,prior,next,{expectedIndexes});
        } else if(action==='paletteBankBSelectionSave') items=await store.save(file,current.archiveHash,item);
        else if(action==='paletteBankBSelectionDelete') items=await store.remove(file,current.archiveHash,item);
        else items=store.list(file,current.archiveHash);
        reply('paletteBankBSelectionList',{items});
        return true;
      }
      throw Error('Unknown palette bank action.');
    } catch (error) {
      reply('paletteBankBOperationCancelled',{reason:error.message});
      return true;
    }
  }

  async handlePaletteDrop(state,message={}){
    const service=paletteWorkspaceService(),session=service.assertApplicable(state.filename),target=fileEvidence(state.filename,true),expected=message.target||{};
    if(expected.byteHash&&expected.byteHash!==target.byteHash||expected.byteLength!==undefined&&Number(expected.byteLength)!==target.byteLength)throw new Error('The SFF changed after the drop began. Drop the file again.');
    const files=Array.isArray(message.files)?message.files:[];if(!files.length||files.length>paletteWorkshopDrop.LIMITS.maximumFiles)throw new Error(`Drop from 1 through ${paletteWorkshopDrop.LIMITS.maximumFiles} palette files at once.`);
    if(files.length!==1)throw new Error('Drop one palette file onto a color index. Use Add Palettes for a reviewed multi-file batch.');
    const file=files[0],bytes=Buffer.from(String(file.bytes||''),'base64'),decoded=paletteWorkshopDrop.decodeDroppedPalette({name:file.name,bytes},{actOrder:vscode.workspace.getConfiguration('ikemenZss',vscode.Uri.file(state.filename)).get('actPaletteOrder',INDEX_ORDER)});
    if(decoded.kind==='repair-required'){
      const root=path.join(this.projectRoot(state.filename),'.ikemen-tools','palette-workshop','drop-repair');fs.mkdirSync(root,{recursive:true});const extension=path.extname(decoded.name).toLowerCase()||'.png',safe=path.basename(decoded.name,extension).replace(/[^a-z0-9._-]+/gi,'_')||'dropped-image',filename=path.join(root,`${safe}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${extension}`);transactionalWrite(fs,filename,bytes,mutationOptions(state.filename,'palette-drop-repair-source',{journalRoot:root,allowExisting:false}));
      state.post({type:'paletteWorkshopDropRepair',name:decoded.name,reason:decoded.reason,requestId:String(message.requestId||'')});
      if(extension==='.png')await this.openSourceWorkspace(vscode.Uri.file(filename),{section:'sources-preflight',origin:{surface:'palette-workshop-drop',targetSff:state.filename,repairRequired:true}});else await vscode.commands.executeCommand('sff.openCreator',vscode.Uri.file(state.filename),{droppedRepairSource:filename,refreshDraft:true});
      return true;
    }
    state.post({type:'paletteWorkshopDropDecoded',name:decoded.name,format:decoded.format,entryCount:decoded.entryCount,colors:decoded.colors,destination:Number(message.destination),placement:String(message.placement||'replace'),requestId:String(message.requestId||'')});return true;
  }

  async externalPaletteDrop(uri,message={}){const filename=path.resolve(uri?.fsPath||uri?.path||'');const state=this.targets.get(filename.toLowerCase());if(!state)throw new Error('Open the exact Palette Workshop before dropping palette files into its browser.');return this.locked(state,()=>this.handlePaletteDrop(state,message));}
  async openSourceWorkspaceOnce(uri, options = {}) {
    const filename = path.resolve(uri?.fsPath || uri?.path || ''); if (!filename || !fs.existsSync(filename)) return;
    const key = filename.toLowerCase(), existing = this.sourcePanels.get(key); if (existing) { const targetColumn=await paletteWorkspaceColumn(options),service = paletteWorkspaceService(); service.rebindSourceContext(filename, options); if (options.assetOpenMode !== 'new') this.closeOtherPalettePanels(existing); existing.reveal(existing.viewColumn||targetColumn,false); return existing; }
    if (!await assetWorkspace.beforeOpen(filename, options)) return;
    const targetColumn=await paletteWorkspaceColumn(options);
    if (options.assetOpenMode !== 'new') this.closeOtherPalettePanels();
    const service = paletteWorkspaceService(); let session = service.openSource(filename, { section: options.section, origin: options.origin, returnContext: options.returnContext });
    session = service.rebindSourceContext(filename, options);
    for(const retained of session.collective?.copyHistory||[])verifyReceiptFile(retained.receiptFile,retained.receiptHash);
    if (!(session.organizer?.semanticEntries || []).length) { const state = this.sourceOrganizerState(filename, session), summary = !options.origin?.assignedAct && /\.png$/i.test(filename) ? batchSummary(inspectImages([filename])) : { title: 'Exact ACT palette', detail: '256 RGB entries in the selected ACT table order.', safeToStage: true }; session = service.mutateSource(filename, { context: { section: options.section || session.context.section }, organizer: { importSummary: summary, semanticEntries: state.model.entries.map(({ id, category, label }) => ({ id, category, label })), durable: true } }); }
    const templateLayoutPreference = await this.templateLayoutPreference();
    await this.workshopLayoutWrite?.catch(() => {});
    const workshopPanePreference = require('./palette_pane_store').load(this.context?.globalState);
    const paletteGridSize = await this.readGridSizePreference();
    const picker=options.sourcePicker;
    if(picker?.closed)return;
    const panel = picker?.panel || vscode.window.createWebviewPanel('ikemenPaletteWorkspace', path.basename(filename)+' · Palette Workshop', targetColumn, { enableScripts: true, retainContextWhenHidden: true });
    if(picker){
      panel.title=options.sourceTitle+' · Palette Workshop';
      picker.detach();
      delete options.sourcePicker;
    }
    this.sourcePanels.set(key, panel); this.bindEntityPicker(panel); assetWorkspace.setOpenDisposition(panel, options); panel.webview.html = require('./webview_policy').protect(assetWorkspace.decorate(panel,filename,'palette',sourceHtml({ workshopPanePreference, templateLayoutPreference, appearance:require('./viewer_appearance_preferences').read(vscode,'palette',filename),paletteGridSize, session })), panel.webview.cspSource);
    const detach = service.attachSource(filename, `palette-source:${key}`, next => panel.webview.postMessage({ type: 'paletteWorkspaceSession', session: next }));
    panel.webview.onDidReceiveMessage(message => (async()=>{if(message?.type==='paletteTemplateLayout'||message?.type==='palettePaneLayout'){await this.saveTemplateLayout(this.sourcePanels,key,panel,message);return}if(message?.type==='paletteGridSizeChanged'){await this.storeGridSizePreference(this.sourcePanels,key,panel,message.size);return}if(message?.type==='assetWorkspaceReady'){await handleLaunchMessage(message,filename,'palette',panel);if(this.sourcePanels.get(key)!==panel)return;const current=service.sourceSnapshot(filename);await panel.webview.postMessage({type:'paletteWorkspaceSession',session:current});if(current.context.kind==='collective-source'){const ready=await this.warmCollectiveProjection(filename,current);if(ready&&this.sourcePanels.get(key)===panel)this.postCollective(panel,ready,0)}if(current.reduction?.operationId)this.postReduction(filename,panel,current);return}if(await handleLaunchMessage(message,filename,'palette',panel))return;if(this.queueCollectivePreview(filename,panel,message)||this.queueCollectiveFilter(filename,panel,message))return;await this.handleSource(filename,panel,message)})().catch(async error=>{if(message?.action==='reviewTemplateRegionExclusion')await panel.webview.postMessage({type:'paletteCollectiveRegionReviewFailed',message:error.message});if(message?.action==='applyTemplateRegionExclusion')await panel.webview.postMessage({type:'paletteCollectiveRegionApplyFailed',message:error.message});vscode.window.showErrorMessage(`Palette Workspace: ${error.message}`)}));
    panel.onDidDispose(() => { sourceBridge.cancel(panel);detach(); if (this.sourcePanels.get(key) === panel) this.sourcePanels.delete(key); }); if(session.reduction?.operationId)this.postReduction(filename,panel,session);return panel;
  }
  followSffViewerSelection(filename,selection,isCurrent) {
    const key=filename.toLowerCase(),target=this.targets.get(key);
    if(!target||this.targetPanels.get(key)!==target.ownerPanel)return false;
    // A paint tool handoff keeps the exact Workshop sprite until the user
    // explicitly opens another tool. Ordinary passive following first asks
    // the real renderer whether the current target can be left safely.
    if(target.sffPaintOwner)return true;
    target.pendingSffFollow={selection,isCurrent};
    if(!target.followingSffSprite)void this.flushSffViewerSelection(target,key);
    return true;
  }
  async flushSffViewerSelection(target,key) {
    const service=paletteWorkspaceService(),filename=target.filename,panel=target.ownerPanel;
    target.followingSffSprite=true;
    try{
      while(target.pendingSffFollow&&this.targets.get(key)===target&&!target.sffPaintOwner){
        const request=target.pendingSffFollow;target.pendingSffFollow=null;
        const prior=service.snapshot(filename);
        const same=()=>samePaintSprite(request.selection.sprite,prior.selection.sprite)&&
          (request.selection.palette===undefined||samePaintSprite(request.selection.palette,prior.selection.palette));
        if(same()||!request.isCurrent()||hasPaletteTaskDraft(filename,prior,target))continue;
        const clean=await assetWorkspace.capture(panel,undefined,'palette-workshop-task');
        if(clean&&!target.pendingSffFollow&&this.targets.get(key)===target&&!target.sffPaintOwner&&request.isCurrent()&&
            service.snapshot(filename).revision===prior.revision&&!hasPaletteTaskDraft(filename,prior,target)){
          service.select(filename,request.selection);
        }
      }
    } catch (_) { /* Passive selection must leave the current Workshop available for explicit recovery. */ }
    finally { target.followingSffSprite=false; }
  }

  async reviewSpritePixels(state,message) {
    const service=paletteWorkspaceService(),{filename,ownerPanel}=state,key=filename.toLowerCase();
    const {characterPanelOwners}=require('./character_view_policy');
    const {fileStamp}=require('./sff_workspace_destinations');
    const {isClosingFile,isClosingOwner}=require('./authoring_context_registry');
    const creator=require('./sff_creator_workspace');
    const defs=characterPanelOwners(ownerPanel),[def]=defs,stamp=fileStamp(filename);
    const owner=def&&workshopOwnerOpen.inspect(def,vscode.workspace.textDocuments||[]);
    const first=service.snapshot(filename);
    const assertCurrent=()=>{
      if(vscode.workspace.isTrusted!==true||!ownerPanel?.active||ownerPanel.visible===false||state.inlineSource||
          this.targetPanels.get(key)!==ownerPanel||this.targets.get(key)!==state||isClosingFile(filename))
        throw Error('Focus the exact trusted SFF Palette Workshop to review sprite pixels.');
      if(defs.length>1||(!def&&state.sffPaintOwner)||JSON.stringify(characterPanelOwners(ownerPanel))!==JSON.stringify(defs))
        throw Error('Choose the exact Character DEF for this sprite replacement.');
      if(!stamp||fileStamp(filename)!==stamp||vscode.workspace.textDocuments.some(document=>document.isDirty&&String(document.uri?.fsPath||document.fileName).toLowerCase()===key))
        throw Error('The SFF changed or has unsaved edits. Refresh the sprite before reviewing replacement.');
      if(owner&&(isClosingOwner(def)||workshopOwnerOpen.recheck(owner,vscode.workspace.textDocuments||[]).sffKey!==require('./viewer_character_owner_choice').identity(filename)))
        throw Error('The exact Character DEF no longer assigns this SFF.');
      const session=service.assertApplicable(filename,{skipUnchanged:true});
      if(session.target.byteHash!==first.target.byteHash||!samePaintSprite(first.selection.sprite,session.selection.sprite)||
          !samePaintPalette(first.selection.palette,session.selection.palette))
        throw Error('The sprite or palette changed. Reopen sprite replacement review.');
      if(hasPaletteTaskDraft(filename,session,{...state,busy:false}))
        throw Error('Finish or set aside the other Workshop draft before reviewing sprite replacement.');
      return session;
    };
    const session=assertCurrent(), archive=readSff(filename);
    const sprite=paletteSpriteAssociations.exactSprite(archive,session.selection.sprite);
    if(!sprite||hash(archive.buffer)!==session.target.byteHash)throw Error('The selected physical sprite changed. Refresh its paint editor.');
    const source=reviewableReplacementSource(archive,sprite);
    if(message.token!==source.token)throw Error('The sprite or SFF changed after the pixel draft opened. Review the current sprite again.');
    let bytes,format,changed;
    if(source.truecolor){
      const result=truecolorEdit.reviewPixels(source.plane,message);
      const rgba=result.rgba;
      changed=0;
      for(let offset=0;offset<rgba.length;offset+=4) {
        if(rgba[offset]!==source.plane.rgba[offset]||rgba[offset+1]!==source.plane.rgba[offset+1]||
           rgba[offset+2]!==source.plane.rgba[offset+2]||rgba[offset+3]!==source.plane.rgba[offset+3])changed++;
      }
      bytes=result.bytes;format=source.plane.kind;
    }else{
      if(!samePaintPalette(source.palette,session.selection.palette))
        throw Error('Restore the sprite’s exact attached palette before reviewing painted pixels.');
      const colors=paletteRgba(archive,source.palette.physicalIndex);
      if(JSON.stringify(message.displayColors)!==JSON.stringify(colors))
        throw Error('Restore the stored palette colors, with Bank B preview off, before reviewing painted pixels.');
      const count=source.plane.indices.length,encoded=message.indices;
      if(typeof encoded!=='string'||encoded.length!==Math.ceil(count/3)*4||!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))
        throw Error('The reviewed sprite pixel plane is invalid.');
      const indices=Buffer.from(encoded,'base64');
      if(indices.length!==count)throw Error('The reviewed sprite pixel plane does not match the selected sprite dimensions.');
      const palette=resolvedPalette(archive,source.palette.physicalIndex);
      const storedCount=Math.min(palette.colors,Math.floor(palette.dataSize/4),256);
      if(indices.some(index=>index>=storedCount))throw Error('A painted index falls outside the sprite’s stored palette. Choose a legal color index before review.');
      changed=0;
      for(let index=0;index<count;index++)if(indices[index]!==source.plane.indices[index])changed++;
      bytes=encodeIndexedPng({width:sprite.width,height:sprite.height},indices,colors,{bitDepth:8});
      format='indexed8';
    }
    if(!changed)throw Error('No pixels changed. Edit this sprite before reviewing a replacement.');
    const capture=async()=>{
      let retained;
      const clean=await assetWorkspace.capture(ownerPanel,snapshot=>{retained=snapshot.state;},'palette-workshop-paint-focus');
      assertCurrent();
      const draft=source.truecolor?retained?.spriteTruecolor:retained?.spriteEditor;
      if(!clean||draft?.key!==(source.truecolor?'sprite-truecolor:':'sprite-edit:')+source.token)
        throw Error('Finish the open paint action or reopen this exact sprite draft before replacement review.');
      return JSON.stringify(source.truecolor?draft.pixels:draft.layers);
    };
    const baseline=creator.workshopReplacementBaseline(), paintDraft=await capture();
    const answer=await vscode.window.showWarningMessage('Review the painted sprite in Advanced Creator?',{
      modal:true,detail:filename+'\nSprite '+sprite.group+','+sprite.number+' · physical row '+(sprite.index+1)+'\n'+
      sprite.width+' × '+sprite.height+' · '+changed+' changed pixel(s)'+
      (source.palette?'\nStored palette '+source.palette.group+','+source.palette.number+' · physical palette row '+(source.palette.physicalIndex+1):'\n'+format.toUpperCase())+
      '\n\nAdvanced Creator reviews a working PNG. The SFF stays unchanged until a separate build and adoption or Save As.'
    },'Open Replacement Review');
    if(answer!=='Open Replacement Review')return true;
    if(await capture()!==paintDraft)throw Error('The painted pixels or layers changed after review. Review the current draft again.');
    creator.assertWorkshopReplacementBaseline(baseline);
    const root=path.join(this.projectRoot(filename),'.ikemen-tools','palette-workspace','sprite-edits');
    fs.mkdirSync(root,{recursive:true});
    const working=path.join(root,sprite.group+'-'+sprite.number+'-physical-'+sprite.index+'-'+crypto.randomUUID()+'.png');
    const digest=hash(bytes);
    let retained=false;
    transactionalWrite(fs,working,bytes,mutationOptions(filename,'palette-sprite-edit-working-copy',{allowExisting:false,journal:false}));
    try{
      await creator.openWorkshopSpriteReplacement(vscode.Uri.file(filename),{
        baseline,physicalIndex:sprite.index,working,digest,archiveHash:session.target.byteHash,
        assertCurrent,retain:()=>{retained=true;}
      });
    }finally{
      if(!retained&&fs.existsSync(working)&&hash(fs.readFileSync(working))===digest)fs.unlinkSync(working);
    }
    return true;
  }
  async openSffPaintTool({filename,ownerDef,sprite,archiveHash,operation,assertCurrent}) {
    if(vscode.workspace.isTrusted!==true||typeof assertCurrent!=='function'||!paintFocusSupported(operation)) {
      throw Error('Open paint layers from the exact trusted SFF Viewer.');
    }
    assertCurrent();
    const reviewed=workshopOwnerOpen.inspect(ownerDef,vscode.workspace.textDocuments||[]);
    if(require('./viewer_character_owner_choice').identity(filename)!==reviewed.sffKey||reviewed.archiveHash!==archiveHash){
      throw Error('The Character DEF or assigned SFF changed. Reopen the exact Viewer.');
    }
    const row=paletteSpriteAssociations.exactSprite(reviewed.archive,sprite);
    if(operation===PAINT_REPLACEMENT){
      if(!row)throw Error('The selected physical sprite changed. Select it again in the SFF Viewer.');
      const source=reviewableReplacementSource(reviewed.archive,row);
      const selection={sprite,palette:source.palette};
      return this.openTargetWorkspace(vscode.Uri.file(filename),{ownerDef,selection,
        [SFF_PAINT_TOOL]:{reviewed,assertCurrent,operation,selection,pixelToken:source.token}});
    }
    const palette=row&&reviewed.archive.palettes[row.paletteIndex];
    if(!row||![5,8].includes(row.colorDepth)||!palette||reviewed.archive.header.legacy){
      throw Error('Select an editable indexed sprite with an embedded palette to open paint layers.');
    }
    const plane=spriteIndexPlane(reviewed.archive,row);
    if(plane.width*plane.height>1048576)throw Error('This indexed sprite exceeds the Workshop paint editor limit.');
    const selection={sprite,palette:{physicalIndex:palette.index,group:palette.group,number:palette.number}};
    return this.openTargetWorkspace(vscode.Uri.file(filename),{ownerDef,selection,
      [SFF_PAINT_TOOL]:{reviewed,assertCurrent,operation,selection,pixelToken:pixelPickToken(reviewed.archive,row)}});
  }
  async openTargetWorkspace(uri, options = {}) {
    const filename = path.resolve(uri?.fsPath || uri?.path || '');
    if (!filename || !fs.existsSync(filename) || !/\.sff$/i.test(filename)) return Promise.resolve();
    const key = `target:${filename.toLowerCase()}`;
    const workshopEntity = options[WORKSHOP_ENTITY],paintTool=options[SFF_PAINT_TOOL];
    if ((options.airDestination || workshopEntity || paintTool || this.workshopEntityOpenings.has(key)) && this.openingPanels.has(key)) {
      throw new Error('An opening is already in progress for this Palette Workshop.');
    }
    const pending = singleFlight(this.openingPanels, key, () => this.openTargetWorkspaceOnce(vscode.Uri.file(filename), options));
    if (!workshopEntity&&!paintTool) return pending;
    this.workshopEntityOpenings.add(key);
    return pending.finally(() => this.workshopEntityOpenings.delete(key));
  }
  async followSffViewerOwner(panel, target, destination, checkSource) {
    const filename = target.filename, key = filename.toLowerCase();
    const policy = require('./character_view_policy');
    const priorOwner = policy.characterPanelOwners(panel);
    if (priorOwner.length !== 1 || target.fixedWorkshopOwner || target.sffPaintOwner) return false;
    const service = paletteWorkspaceService(), prior = service.snapshot(filename);
    const retained = () => hasPaletteTaskDraft(filename, service.snapshot(filename), target);
    const draft = 'Finish or keep the current Palette Workshop draft before changing its Character DEF.';
    const reviewed = workshopOwnerOpen.inspect(destination.ownerDef, vscode.workspace.textDocuments || []);
    if (reviewed.sffKey !== require('./viewer_character_owner_choice').identity(filename) ||
        reviewed.archiveHash !== destination.archiveHash ||
        prior.target?.byteHash !== reviewed.archiveHash || prior.stale) {
      throw Error('The open Palette Workshop has an earlier archive or a different assignment. Refresh it before changing owners.');
    }
    if (retained() || !await assetWorkspace.capture(panel, undefined, 'palette-workshop-task')) throw Error(draft);
    checkSource();
    workshopOwnerOpen.recheck(reviewed, vscode.workspace.textDocuments || []);
    if (this.targetPanels.get(key) !== panel || this.targets.get(key) !== target ||
        JSON.stringify(policy.characterPanelOwners(panel)) !== JSON.stringify(priorOwner) ||
        service.snapshot(filename).revision !== prior.revision || retained()) throw Error(draft);
    if (!bindPaletteCharacterOwner(panel, filename, {ownerDef: reviewed.defPath})) return false;
    target.layerExportOwnerRequired = true;
    return true;
  }
  async openTargetWorkspaceOnce(uri, options = {}) {
    const filename = path.resolve(uri?.fsPath || uri?.path || ''); if (!filename || !fs.existsSync(filename) || !/\.sff$/i.test(filename)) return;
    const airDestination = options.airDestination;
    const workshopEntity = options[WORKSHOP_ENTITY],paintTool=options[SFF_PAINT_TOOL];
    // An archive without a character opens on the page that its Viewer asked for, and leaves another open Workshop alone.
    const unassignedArchive = options.unassignedArchive === true && !airDestination && !options.ownerDef;
    const task = (airDestination || unassignedArchive) && Object.hasOwn(WORKSHOP_TASKS, options.workshopTask) ? WORKSHOP_TASKS[options.workshopTask] : null;
    if (task) options = { ...options, section: task.section };
    const checkAirDestination = () => {
      if (airDestination && !airDestination.current()) throw new Error(airDestination.fromSffViewer ?
        'The SFF Viewer, archive or selected Character DEF changed before Palette Workshop opened.' :
        'The originating AIR or assigned SFF changed before Palette Workshop opened.');
    };
    checkAirDestination();
    const service = paletteWorkspaceService();
    const adoptNeedsPalette = () => options.kind==='sff-needs-palette'?needsPaletteHandoff.adopt(service,filename,options.handoff):service.snapshot(filename);
    const key = filename.toLowerCase(), existing = this.targetPanels.get(key);
    const placement = airDestination?.headerPlacement;
    const headerColumn = () => {
      if (!placement) return undefined;
      if (!task || !airDestination.ownerDef || options.ownerDef !== airDestination.ownerDef ||
          this.targetPanels.get(key) !== existing) throw Error('The Palette Workshop destination changed.');
      const sameOwner = () => {
        const owners = require('./character_view_policy').characterPanelOwners(existing);
        const {identity} = require('./viewer_character_owner_choice');
        return owners.length === 1 && identity(owners[0]) === identity(airDestination.ownerDef) &&
          service.snapshot(filename).target?.byteHash === airDestination.archiveHash;
      };
      const draft = () => this.targets.get(key)?.ownerPanel !== existing ||
        hasPaletteTaskDraft(filename, service.snapshot(filename), this.targets.get(key));
      return require('./workshop_header_column')(placement,existing,sameOwner,draft,vscode.ViewColumn.Beside);
    };
    const requestedColumn = headerColumn();
    const ownerOpenOptions = workshopEntity||paintTool||placement ? { assetOpenMode: 'new', keepTextHeader: true } : undefined;
    const paintEvidence=()=>{
      paintTool.assertCurrent();
      if(vscode.workspace.isTrusted!==true)throw Error('The active workspace is no longer trusted.');
      const fresh=workshopOwnerOpen.recheck(paintTool.reviewed,vscode.workspace.textDocuments||[]);
      for(const other of this.targets.values()){
        if(other.filename.toLowerCase()!==key&&workshopOwnerOpen.isSameArchive(fresh,other.filename))
          throw Error('The same SFF is already open under another path. Use the existing Workshop.');
      }
      return fresh;
    };
    const paintFocus=session=>({type:'paletteWorkshopPaintFocus',operation:paintTool.operation,
      sessionId:session.sessionId,revision:session.revision,sprite:paintTool.selection.sprite,palette:paintTool.selection.palette,
      pixelToken:paintTool.pixelToken,archiveHash:paintTool.reviewed.archiveHash});
    if(paintTool&&existing){
      const target=this.targets.get(key),prior=service.snapshot(filename),fresh=paintEvidence();
      const exact=()=>{
        const owners=require('./character_view_policy').characterPanelOwners(existing);
        return owners.length===1&&require('./viewer_character_owner_choice').identity(owners[0])===fresh.defKey;
      };
      if(!target||target.ownerPanel!==existing||!exact())throw Error('Palette Workshop is open with a different or unverified Character DEF.');
      const same=samePaintSprite(paintTool.selection.sprite,prior.selection.sprite)&&
        samePaintPalette(paintTool.selection.palette,prior.selection.palette);
      const unavailable=()=>hasPaletteTaskDraft(filename,service.snapshot(filename),target);
      const retained='Finish or keep the current Palette Workshop draft before opening another sprite’s paint tools.';
      if(prior.target.byteHash!==fresh.archiveHash||prior.stale)throw Error('The open Palette Workshop has an earlier archive. Reopen its own retained state first.');
      if(unavailable()||!await assetWorkspace.capture(existing,undefined,same?'palette-workshop-paint-focus':'palette-workshop-task'))
        throw Error(same?'Finish the open Workshop tool before focusing another paint control.':retained);
      const archive=paintEvidence().archive;
      if(this.targetPanels.get(key)!==existing||this.targets.get(key)!==target||!exact()||
          service.snapshot(filename).revision!==prior.revision||unavailable())throw Error(retained);
      target.sffPaintOwner=true;target.pendingSffFollow=null;
      const session=same?prior:applyPaletteWorkspaceRoute(service,filename,archive,options).session;
      existing.reveal(existing.viewColumn,false);
      await existing.webview.postMessage(paintFocus(session));
      return existing;
    }
    const openEvidence = () => {
      if (!workshopEntity.current()) throw Error('The opening Palette Workshop changed. Open the entity again.');
      const fresh = workshopOwnerOpen.recheck(workshopEntity.reviewed, vscode.workspace.textDocuments);
      if (fresh.sffPath !== filename) throw Error('The chosen SFF no longer matches the requested Workshop.');
      for (const other of this.targets.values()) {
        if (other.filename.toLowerCase() !== key && workshopOwnerOpen.isSameArchive(fresh, other.filename)) {
          throw Error('This SFF is already open under another path. Use its existing Palette Workshop.');
        }
      }
      return fresh;
    };
    if (workshopEntity && existing) {
      const fresh = openEvidence();
      const owners = require('./character_view_policy').characterPanelOwners(existing);
      const identity = require('./viewer_character_owner_choice').identity;
      if (owners.length !== 1 || identity(owners[0]) !== fresh.defKey) {
        throw Error('Palette Workshop is already open for this SFF with a different or unverified Character DEF.');
      }
      if (service.snapshot(filename).target?.byteHash !== fresh.archiveHash) {
        throw Error('The open Palette Workshop has an earlier version of this SFF. Resolve its retained state before reopening.');
      }
      existing.reveal(existing.viewColumn, false);
      return existing;
    }
    if (airDestination) {
      if (existing) {
        const owners = require('./character_view_policy').characterPanelOwners(existing);
        const identity = require('./viewer_character_owner_choice').identity;
        if (owners.length !== 1 || identity(owners[0]) !== identity(airDestination.ownerDef)) {
          const target = this.targets.get(key);
          if (!airDestination.fromSffViewer || !target || target.ownerPanel !== existing ||
              !await this.followSffViewerOwner(existing, target, airDestination, checkAirDestination)) {
            throw new Error('Palette Workshop is open for this archive with a different or unverified owner. Finish or close it first.');
          }
          existing.reveal(existing.viewColumn, false);
          return existing;
        }
        if (task) {
          const target = this.targets.get(key), prior = service.snapshot(filename);
          const draft = () => hasPaletteTaskDraft(filename, service.snapshot(filename), target);
          const busy = 'Finish or keep the current Palette Workshop draft before opening another task from AIR.';
          if (!target || target.ownerPanel !== existing || draft() ||
              !await assetWorkspace.capture(existing, undefined, 'palette-workshop-task')) throw Error(busy);
          checkAirDestination();
          const currentOwners = require('./character_view_policy').characterPanelOwners(existing);
          if (this.targetPanels.get(key) !== existing || this.targets.get(key) !== target ||
              currentOwners.length !== 1 || identity(currentOwners[0]) !== identity(airDestination.ownerDef) ||
              service.snapshot(filename).revision !== prior.revision || draft() || headerColumn() !== requestedColumn) throw Error(busy);
          const archive = readSff(filename);
          if (hash(archive.buffer) !== airDestination.archiveHash) throw Error('The assigned SFF changed while opening Palette Workshop.');
          applyPaletteWorkspaceRoute(service, filename, archive, options);
          const { sessionId, revision } = service.snapshot(filename);
          await existing.webview.postMessage({ type: 'paletteWorkshopTask', task: options.workshopTask, sessionId, revision });
        }
        existing.reveal(existing.viewColumn, false);
        return existing;
      }
      if (this.targetPanels.size || this.sourcePanels.size || this.scratchPanels.size) {
        throw new Error('Finish or close the current Palette Workshop before opening a different archive from AIR.');
      }
    }
    if (unassignedArchive && !existing && (this.targetPanels.size || this.sourcePanels.size || this.scratchPanels.size)) throw new Error('Another Palette Workshop is open. Finish or close it first. Its work was left in place.');
    if (existing) { const targetColumn=await paletteWorkspaceColumn(),archive=readSff(filename);if(options.kind==='sff-needs-palette')adoptNeedsPalette();else{needsPaletteHandoff.clear(service,filename);applyPaletteWorkspaceRoute(service,filename,archive,options)}bindPaletteCharacterOwner(existing,filename,options);this.closeOtherPalettePanels(existing);existing.reveal(existing.viewColumn||targetColumn,false);if(unassignedArchive&&task){const now=service.snapshot(filename);await existing.webview.postMessage({type:'paletteWorkshopTask',task:options.workshopTask,sessionId:now.sessionId,revision:now.revision});}return existing; }
    if (!await assetWorkspace.beforeOpen(filename, ownerOpenOptions)) return;
    const targetColumn=requestedColumn ?? await paletteWorkspaceColumn(ownerOpenOptions || (airDestination ? options : undefined));
    const exactGridSize = airDestination || workshopEntity || paintTool ? await this.readGridSizePreference() : undefined;
    const selectedOwner = workshopEntity ? openEvidence() : paintTool ? paintEvidence() : null;
    checkAirDestination();
    if (airDestination && (this.targetPanels.size || this.sourcePanels.size || this.scratchPanels.size)) {
      throw new Error('Another Palette Workshop opened while selecting this archive. Its state was left in place.');
    }
    if (!airDestination && !workshopEntity && !paintTool) this.closeOtherPalettePanels();
    const archive = selectedOwner?.archive || readSff(filename);
    if (airDestination && hash(archive.buffer) !== airDestination.archiveHash) throw new Error('The assigned SFF changed while opening Palette Workshop.');
    let session = service.open(filename, { mode: 'workspace', origin: options.origin || { surface: 'palette-workspace' } });
    if (selectedOwner && session.target?.byteHash !== selectedOwner.archiveHash) {
      throw Error('The retained Palette Workshop session has an earlier version of this SFF. Resume it from its original route.');
    }
    if ((task||paintTool) && hasPaletteTaskDraft(filename, session)) {
      throw Error('Resume the retained Palette Workshop draft from its original route before opening this task.');
    }
    if ((airDestination || workshopEntity) && (session.context.needsPaletteHandoff || session.candidate?.baseline ||
        ['choosing', 'reviewed', 'running'].includes(session.buildAttempt?.status))) {
      throw new Error('Resume the retained Palette Workshop draft from its original route before opening this archive.');
    }
    if (!workshopEntity) {
      if (options.kind !== 'sff-needs-palette') session = needsPaletteHandoff.clear(service, filename);
      session = applyPaletteWorkspaceRoute(service,filename,archive,options).session;
    }
    if(session.candidate?.baseline){const recoveryState={filename,selectedSourceIds:new Set()};try{session=this.restoreCandidate(recoveryState)}catch(_){/* Keep the exact retained candidate/baseline read-only for explicit recovery. */}}
    const initial=initialPaletteSelection(archive,session.selection);if(initial&&!(workshopEntity&&session.preview?.dirty))session=service.select(filename,initial);
    if(options.kind==='sff-unmatched-color'&&options.handoff?.issue){const review=syncConflictReview.fromUnmatchedColors({issues:[options.handoff.issue],sourceHash:options.handoff.scanHash,reducedMotion:options.handoff.reducedMotion});session=service.mutate(filename,{context:{origin:{surface:'sff-creator',kind:'unmatched-color',returnCommand:options.returnCommand||'',handoffHash:options.handoff.handoffHash,unmatchedHandoff:options.handoff},section:'index-migration'},family:{...session.family,template:{...session.family.template,conflictReview:review}}});}
    if(options.kind==='sff-needs-palette')session=adoptNeedsPalette();
    const palettes = workshopPaletteCatalog(archive);
    const templateLayoutPreference = await this.templateLayoutPreference();
    await this.workshopLayoutWrite?.catch(() => {});
    const workshopPanePreference = require('./palette_pane_store').load(this.context?.globalState);
    const paletteGridSize = airDestination || workshopEntity || paintTool ? exactGridSize : await this.readGridSizePreference();
    // The first owner challenge can arrive before the ready-message replay.
    // Render the same domain revision that the attachment will publish.
    let prepareNavigation = placement && options.workshopTask === 'editing' ? options.prepareNavigation : undefined;
    let initialRegistry;
    if (prepareNavigation) {
      if (service.snapshot(filename) !== session) prepareNavigation = undefined;
      else {
        initialRegistry = this.domainSnapshot(filename);
        session = this.syncSffDomains(filename, initialRegistry);
      }
    }
    const panel = vscode.window.createWebviewPanel('ikemenPaletteWorkspace', `${path.basename(filename)} · Palette Workshop`, targetColumn, { enableScripts: true, retainContextWhenHidden: true }); this.targetPanels.set(key, panel); require('./authoring_context_registry').trackFront({ panel, filename, kind: 'palette' }); this.bindEntityPicker(panel); const unwatchSections=require('./palette_section_relay').watch(filename,state=>{if(this.targetPanels.get(key)===panel)panel.webview.postMessage(state)});panel.onDidDispose(unwatchSections); if (ownerOpenOptions) assetWorkspace.setOpenDisposition(panel,ownerOpenOptions); bindPaletteCharacterOwner(panel,filename,options); const animations=workshopAirAnimations(filename,panel); panel.webview.html = require('./webview_policy').protect(assetWorkspace.decorate(panel,filename,'palette',require('./palette_section_relay').install(sourceHtml({ workshopPanePreference, templateLayoutPreference, appearance:require('./viewer_appearance_preferences').read(vscode,'palette',filename),paletteGridSize, session, palettes, animations, buildPlan: paletteBuildPlanModel(filename, session), ...(task ? { workshopTask: options.workshopTask } : {}) })), Boolean(task||paintTool)), panel.webview.cspSource);
    const owner = this.attachSff(filename, message => {if(['paletteWorkspaceExactReturn','paletteWorkspaceOpenOrigin'].includes(message.type))return navigatePaletteWorkspaceReturn(filename,message).catch(error=>vscode.window.showWarningMessage('Palette return: '+error.message));return panel.webview.postMessage(message)}, panel, options, initialRegistry), detach = service.attach(filename, `palette-target:${key}`, next => {const step=colorSteps.get(colorStepKey(filename)),send=()=>{if(!owner.inlineActive())panel.webview.postMessage({ type: 'paletteWorkspaceSession', session: presentationSession(next), ...(step?{colorStep:{seq:step.seq}}:{}) })};if(step)step.after.set('session',send);else send()});
    let paintFocusOnReady=Boolean(paintTool);
    panel.webview.onDidReceiveMessage(message => (async()=>{if(message?.type==='paletteBrowserSection'){await require('./palette_section_relay').handle(message,{filename,owned:()=>this.targetPanels.get(key)===panel,post:state=>panel.webview.postMessage(state),api:vscode});return}if(message?.type==='paletteTemplateLayout'||message?.type==='palettePaneLayout'){await this.saveTemplateLayout(this.targetPanels,key,panel,message);return}if(message?.type==='paletteGridSizeChanged'){await this.storeGridSizePreference(this.targetPanels,key,panel,message.size);return}if(message?.type==='paletteCompanionBridgeSnapshot'){require('./palette_workshop_browser').deliverBridge(filename,message.snapshot);return}if(message?.type==='assetWorkspaceReady'){await handleLaunchMessage(message,filename,'palette',panel);if(this.targetPanels.get(key)===panel){
  const focusPaint = paintFocusOnReady;
  paintFocusOnReady = false;
  // Attachment can advance the session before the webview listens for messages.
  const current = service.snapshot(filename);
  if (!owner.inlineActive() && (focusPaint || current.revision !== session.revision)) {
    await panel.webview.postMessage({type:'paletteWorkspaceSession',session:presentationSession(current)});
    if (this.targetPanels.get(key) !== panel) return;
  }
  owner.replay();
  if (focusPaint && !owner.inlineActive() && service.snapshot(filename) === current &&
      current.target.byteHash === paintTool.reviewed.archiveHash &&
      samePaintSprite(paintTool.selection.sprite,current.selection.sprite) &&
      samePaintPalette(paintTool.selection.palette,current.selection.palette)) {
    await panel.webview.postMessage(paintFocus(current));
  }
}return}if(require('./entity_header').isEntityHeaderIntent(message))return;if(message?.type==='ikemenToggleAutoSave'||(message?.type===require('./universal_toolbar_webview').MESSAGE_TYPE&&message.slotId==='auto-save'))return vscode.window.showInformationMessage('Embedded palette drafts require review before saving.');if(await handleLaunchMessage(message,filename,'palette',panel,{rosterTarget:true,embeddedPaletteReview:true}))return;if(message?.type==='workspaceAction'&&['returnNeedsPalette','returnQuickIndexPalette'].includes(message.action)){const paletteEdit=message.action==='returnQuickIndexPalette'?{handoffHash:message.handoffHash,order:message.order,placement:message.placement,label:message.label,edits:message.edits}:undefined;await needsPaletteHandoff.returnToIntake(service,filename,handoff=>vscode.commands.executeCommand(handoff.returnContext.command,vscode.Uri.file(handoff.returnContext.targetPath),...(handoff.returnContext.quickIntake?[{needsPaletteReturn:handoff}]:handoff.returnContext.creatorIntake?[{creatorQuickIndexReturn:handoff}]:[])),paletteEdit);return}await owner.handle(message)})().catch(error => vscode.window.showErrorMessage(`Palette Workshop: ${error.message}`)));
    require('./palette_workshop_destinations').attach(panel, vscode, filename,
      () => service.snapshot(filename), () => hasPaletteTaskDraft(filename, service.snapshot(filename), this.targets.get(key)),
      () => {
        const target = this.targets.get(key);
        return this.targetPanels.get(key) === panel && target?.ownerPanel === panel &&
          !this.inlineDrafts.get(key)?.size && !target.bankTicket && !target.sffPaintOwner &&
          !target.paletteImages?.rows?.length && !target.paletteImages?.templateRecordId;
      }, prepareNavigation);
    this.bindArchiveHistoryDisposal(panel,filename);panel.onDidDispose(() => { owner.dispose();detach();try{this.restoreCandidate({filename,selectedSourceIds:new Set()})}catch(_){/* Exact recovery remains persisted when authority changed. */}if (this.targetPanels.get(key) === panel) this.targetPanels.delete(key); });
    return panel;
  }
  sourceOrganizerState(filename, session = paletteWorkspaceService().sourceSnapshot(filename)) {
    if (session.context.kind === 'collective-source') { const collective=this.collectiveFromSession(session),files=collective.images.map(image=>({path:image.filename,name:image.name,buffer:image.buffer})),model=organizer.applySemanticDraft(require('./palette_index_organizer_model').inventory(files),session.organizer?.semanticEntries);return{files,originalFiles:null,construction:null,sourceKind:'png',sff:null,paletteIndex:null,paletteSignature:null,fingerprint:collective.inventoryHash,model,durable:true}; }
    if (!session.context?.origin?.assignedAct && /\.png$/i.test(filename)) { let state = organizer.loadPngPaths([filename]); if (!state) throw new Error('The PNG source is no longer readable.'); if (session.organizer?.construction) state = organizer.createConstructionDraft(state, session.organizer.construction); state.model = organizer.applySemanticDraft(state.model, session.organizer?.semanticEntries); return state; }
    const order = session.preview?.actOrder || vscode.workspace.getConfiguration('ikemenZss', vscode.Uri.file(filename)).get('actPaletteOrder', INDEX_ORDER), colors = readAct(fs.readFileSync(filename), order), model = organizer.applySemanticDraft(require('./palette_index_organizer_model').inventoryColors(colors, path.basename(filename)), session.organizer?.semanticEntries); return { files: [], originalFiles: null, construction: null, sourceKind: 'act', model, durable: true };
  }
  queueCollectivePreview(filename,panel,message={}){
    const action=message.action||message.type,requestId=String(message.previewRequestId||'');if(action!=='focusTemplateImage'||!requestId)return false;
    let state=this.collectivePreviewQueues.get(panel);if(!state){state={latest:null,timer:null,running:false};this.collectivePreviewQueues.set(panel,state)}state.latest={...message,action,previewRequestId:requestId};if(state.timer)clearTimeout(state.timer);
    const drain=async()=>{state.timer=null;if(state.running||!state.latest)return;const busyKey=path.resolve(filename).toLowerCase();if(this.sourceBusy.has(busyKey)){state.timer=setTimeout(drain,20);return}const latest=state.latest;state.latest=null;state.running=true;try{await this.handleSource(filename,panel,latest)}catch(error){await panel.webview.postMessage({type:'paletteCollectiveCurrentPreviewFailed',previewRequestId:latest.previewRequestId,previewGeneration:Number(latest.previewGeneration)||0,message:error.message});vscode.window.showErrorMessage(`Palette Workshop: ${error.message}`)}finally{state.running=false;if(state.latest)state.timer=setTimeout(drain,0)}};state.timer=setTimeout(drain,35);return true;
  }
  queueCollectiveFilter(filename,panel,message={}){
    const action=message.action||message.type,requestId=String(message.filterRequestId||'');
    if(!requestId||!['highlightColor','clearHighlight'].includes(action))return false;
    for(const prefetch of this.collectiveThumbnailPrefetch.values())prefetch.cancelled=true;this.collectiveThumbnailPrefetch.clear();
    let state=this.collectiveFilterQueues.get(panel);if(!state){state={latest:null,timer:null,running:false};this.collectiveFilterQueues.set(panel,state)}
    state.latest={...message,action,filterRequestId:requestId};if(state.timer)clearTimeout(state.timer);
    const drain=async()=>{state.timer=null;if(state.running||!state.latest)return;const busyKey=path.resolve(filename).toLowerCase();if(this.sourceBusy.has(busyKey)){state.timer=setTimeout(drain,25);return}const latest=state.latest;state.latest=null;state.running=true;try{await this.handleSource(filename,panel,latest)}catch(error){await panel.webview.postMessage({type:'paletteCollectiveFilterFailed',filterRequestId:latest.filterRequestId,filterGeneration:Number(latest.filterGeneration)||0,message:error.message});vscode.window.showErrorMessage(`Palette Workshop: ${error.message}`)}finally{state.running=false;if(state.latest){if(state.timer)clearTimeout(state.timer);state.timer=setTimeout(drain,0)}}};
    state.timer=setTimeout(drain,60);return true;
  }
  // Reference thumbnails only read, so a page asked for during an operation waits for it to end. The reference strip and
  // the Compose lists share this request but not their turn: each keeps only its own newest page, per panel. Never a write.
  waitingReferenceRead(busyKey, panel, message) {
    const consumer = message.pageRequestId ? 'gallery' : /^compose-list-/.test(String(message.referenceId)) ? 'lists' : 'strip';
    return [...this.referenceReads || []].find(read => read.busyKey === busyKey && read.panel === panel && read.consumer === consumer) || { busyKey, panel, consumer };
  }
  waitForReferenceRead(busyKey, panel, message) {
    const read = this.waitingReferenceRead(busyKey, panel, message);
    this.dropReferenceRead(read);
    return new Promise(resolve => {
      Object.assign(read, { message, resolve });
      (this.referenceReads ||= new Set()).add(read);
      read.watch = panel.onDidDispose?.(() => this.dropReferenceRead(read));
    });
  }
  dropReferenceRead(read, message = null) {
    if (!this.referenceReads?.delete(read)) return;
    read.watch?.dispose?.();
    read.resolve(message);
  }
  // Frees the source, then gives waiting reads one turn at a time. A new operation may go first; its own release resumes them.
  releaseSource(busyKey) {
    this.sourceBusy.delete(busyKey);
    if (![...this.referenceReads || []].some(read => read.busyKey === busyKey)) return;
    setImmediate(() => {
      const read = !this.sourceBusy.has(busyKey) && [...this.referenceReads].find(item => item.busyKey === busyKey);
      if (!read) return;
      this.sourceBusy.add(busyKey);
      this.dropReferenceRead(read, read.message);
    });
  }
  async handleSource(filename, panel, message = {}) {
    if(message.action!=='selectImage'||!message.selectionRequest)return this.handleSourceMessage(filename,panel,message);
    try{return await this.handleSourceMessage(filename,panel,message)}catch(error){
      // Not awaited: a closed or slow panel must not delay the error.
      try{Promise.resolve(panel.webview.postMessage({type:'paletteSelectionRefused',imageId:String(message.imageId||''),requestId:String(message.selectionRequest)})).catch(()=>{})}catch(_){/* Nothing to restore in a closed panel. */}
      throw error;
    }
  }
  async handleSourceMessage(filename, panel, message) {
    if(message.type==='paletteSourceReply'){sourceBridge.receive(panel,message);return true;}
    try {
      const busyKey = path.resolve(filename).toLowerCase();
      const action = message.action || message.type;
      // Both galleries only read a page. A read waits for its turn, and a newer one of the same gallery takes its place.
      const pageRead = action === 'referenceContactPage' || action === 'contactPage' && Boolean(message.pageRequestId);
      // Starting the canvas forces a layout post after changing the selection.
      // The same panel may request that very layout in response to the revision.
      if (this.sourceBusy.has(busyKey)) {
        if (action === 'templateLayoutRequest' && this.creatingLayout?.get(busyKey) === panel && panel) return true;
        if (!pageRead || !panel) throw new Error('Palette Workspace is already completing another collective operation.');
        message = await this.waitForReferenceRead(busyKey, panel, message);
        if (!message) return true;
        // Its turn: the lock is already held for this read.
      } else {
        if (pageRead) this.dropReferenceRead(this.waitingReferenceRead(busyKey, panel, message));
        this.sourceBusy.add(busyKey);
      }
      const createsLayout = action === 'templateAutoSelect' || action === 'templateUseCurrentSelection';
      if (createsLayout) (this.creatingLayout ||= new Map()).set(busyKey, panel);
      try { return await this.handleSourceUnlocked(filename, panel, message); }
      finally {
        if (createsLayout) this.creatingLayout.delete(busyKey);
        this.releaseSource(busyKey);
      }
    } catch (error) {
      if (['templateAutoSelect', 'templateUseCurrentSelection'].includes(message.action)) {
        await panel.webview.postMessage({type:'paletteTemplateCreateProgress', phase:'failed', message:error.message});
      }
      if (message.action === 'contactPage' && message.pageRequestId) Promise.resolve(panel?.webview.postMessage({type:'paletteCollectivePageFailed', pageRequestId:String(message.pageRequestId), reason:error.message})).catch(() => {});
      throw error;
    }
  }
  collectiveEvidenceKey(session){const sources=session.sources||[];return hash(Buffer.from(JSON.stringify({inventoryHash:String(session.collective?.inventoryHash||''),sources:sources.map(source=>[path.resolve(source.filename),String(source.byteHash||''),Number(source.byteLength)||0])}))) }
  templateExportBinding(session, finalized, sources, completion) {
    return hash(Buffer.from(JSON.stringify({
      inventory:session.collective.inventoryHash, sources:session.sources.map(row=>[row.filename,row.byteHash]),
      finalization:finalized.finalization.finalizationHash, swatches:sources.swatches.settings,
      display:sources.display,indexDraft:session.organizer?.templateIndexDraft||null,orderPaletteHash:sources.orderPalette?.byteHash||'',
      dispositions:session.collective.dispositions,indexZeroChoice:completion.transparentIndexZero,
      checkpoint:completion.saveImageSession?{context:session.context,collective:session.collective,organizer:session.organizer}:null
    })));
  }
  async confirmTemplateExport(filename, session, finalized, sources, swatches, indexed, writes, completion) {
    if(sources.swatches.orderError)throw Error(sources.swatches.orderError+' Review the template swatch order before exporting.');
    const { summarizeTemplateExport,reviewText } = require('./palette_template_export_review');
    const { buildTemplateExportReview,requireTemplateExportReview } = require('./palette_template_export_evidence');
    const { inspectTemplateReplacements } = require('./palette_template_export_replacement');
    const existing=boundSession=>inspectTemplateReplacements(writes,{protectedFiles:[filename,boundSession.context?.origin?.targetSff,...(boundSession.sources||[]).map(row=>row.filename)]});
    const presentation=(boundSession,boundFinalization,boundSources,found)=>summarizeTemplateExport({finalized:boundFinalization,overwriteCount:found.replaced.size,replaced:found.replaced.size?found.replaced:null,kept:found.kept,display:boundSources.display,settings:swatches,indexed,writes,completion,
      inventoryHash:boundSession.collective.inventoryHash,dispositions:boundSession.collective.dispositions});
    const indexedAuthority=indexed&&{width:indexed.width,height:indexed.height,indices:indexed.indices,zones:swatches.groups.map(group=>({
      memberIndexes:group.colorIds.map(id=>indexed.plan.indexByColorId.get(id)).filter(Number.isInteger)
    }))};
    const evidenceInput = (currentFinalized,boundSession=session,boundSources=sources) => { const found=existing(boundSession); return {
      finalization:currentFinalized.finalization,inventoryHash:boundSession.collective.inventoryHash,presentation:presentation(boundSession,currentFinalized,boundSources,found),
      format:indexed?'indexed-png':path.extname(writes[0][0]).toLowerCase()==='.png'?'rgba-png':path.extname(writes[0][0]).slice(1).toLowerCase(),
      background:{index:indexed?0:null,rgba:indexed?indexed.backgroundEntry:templateSheet.canvasColor(sources.display.canvasBackground)},
      outputs:writes.map(([filename,content],index)=>({
        filename,exists:found.replaced.has(path.resolve(filename)),replaces:found.replaced.get(path.resolve(filename)),byteHash:hash(content),byteLength:content.length,
        role:index===0?'image':path.basename(filename).endsWith('.image-session.ikemaker.json')?'image-session':path.basename(filename).endsWith('.palette-template.ikemaker.json')?'template-checkpoint':'sidecar'
      })),
      indexedAuthority,intentionallyUnlistedIndexes:indexed?.plan.fillerIndexes,swatches
    }; };
    const { captureTemplateExportDestinations } = require('./palette_template_export_writer');
    const {replaced}=existing(session);
    const destinations=replaced.size?{replacing:writes.map(([destination,bytes])=>({destination:path.resolve(destination),bytes:bytes.length,byteHash:hash(bytes),oldHash:replaced.get(path.resolve(destination))||''}))}:captureTemplateExportDestinations(fs,writes);
    const evidence=buildTemplateExportReview(evidenceInput(finalized));
    const before=this.templateExportBinding(session,finalized,sources,completion);
    const coverage=evidence.coverage, extra=coverage?'\nIndexed visual coverage '+(coverage.complete?'complete':'incomplete')+' · missing '+coverage.missingIndexes.length+' · intentionally unlisted '+coverage.intentionallyUnlistedIndexes.length:'';
    const approve=replaced.size?'Replace '+replaced.size+(replaced.size===1?' File':' Files'):'Export';
    const accepted=await vscode.window.showWarningMessage(replaced.size?'Replace the existing template files?':'Export this reviewed template?',{modal:true,detail:reviewText(evidence.presentation)+extra},approve);
    if (accepted!==approve) return false;
    const current=paletteWorkspaceService().assertSourceApplicable(filename), collective=this.collectiveFromSession(current);
    const currentSources=this.templateLayoutSources(current,collective), currentFinalized=finalizedTemplate(current,collective,currentSources);
    if (this.templateExportBinding(current,currentFinalized,currentSources,completion)!==before) throw Error('The template, source images or palette settings changed during review. Prepare the export again.');
    requireTemplateExportReview(evidence.reviewHash,evidenceInput(currentFinalized,current,currentSources));
    return destinations;
  }
  // Replacement moves every original aside, checks its reviewed bytes again and puts all of them back if any file fails.
  writeTemplateExport(filename,writes,destinations){
    if(destinations.replacing)return this.writeCollectiveBatch(filename,writes,destinations.replacing,'palette-template-export-replace');
    return require('./palette_template_export_writer').writeExclusiveTemplateExport(fs,writes,destinations);
  }
  async saveImageSession(filename){
    const service=paletteWorkspaceService(),session=service.assertSourceApplicableQuiet(filename);
    if(session.context.kind!=='collective-source')throw new Error('Open image files before saving an IKEMaker image session.');
    const collective=this.collectiveFromSession(session),picked=await vscode.window.showSaveDialog({title:'Save IKEMaker image session',defaultUri:vscode.Uri.file(path.join(path.dirname(filename),`${path.basename(filename,path.extname(filename))}-image-session.ikemaker.json`)),filters:{'IKEMaker image session':['json']}});
    if(!picked)return null;
    let output=path.resolve(picked.fsPath);if(!/\.json$/i.test(output))output+='.ikemaker.json';
    const read=()=>fs.existsSync(output)?fs.readFileSync(output):null,existing=read(),before=existing?hash(existing):'';
    if(existing){
      if(!require('./palette_template_export_replacement').isImageSession(existing))throw new Error('This file is not an IKEMaker image session and was kept. Choose a new filename: '+output);
      const accepted=await vscode.window.showWarningMessage('Replace this saved image session?',{modal:true,detail:output+'\nThe saved session is replaced by the '+collective.imageCount+' images and canvas open now.'},'Replace Session');
      if(accepted!=='Replace Session')return null;
    }
    const current=service.assertSourceApplicableQuiet(filename);
    if(current.sessionId!==session.sessionId||this.collectiveEvidenceKey(current)!==this.collectiveEvidenceKey(session))throw new Error('The open images changed while saving. Nothing was written. Save the session again.');
    const content=Buffer.from(`${JSON.stringify(imageSessionCache.createImageSessionDocument(collective,current))}\n`);
    transactionalWrite(fs,output,content,mutationOptions(filename,'palette-image-session-save',{allowExisting:Boolean(before),...(before?{expectedHash:before}:{}),exclusiveNew:true,recheckOnInstall:true,journal:false,backup:false}));
    if(hash(fs.readFileSync(output))!==hash(content))throw new Error('The saved image session could not be verified: '+output);
    require('./home_recent').note(output,'image_session');
    return{output,imageCount:collective.imageCount,session:current};
  }
  // Close goes back to the character that the images were opened for. Start from scratch stays, ready for new images.
  async closeTemplateSession(filename,panel,scratch=false){
    const service=paletteWorkspaceService(),session=service.sourceSnapshot(filename);
    if(session.context.kind!=='collective-source')throw new Error('No image session is open.');
    const save=scratch?'Save Session and Start Over':'Save Session and Close',discard=scratch?'Start Over Without Saving':'Close Without Saving',owner=scratch?'':String(session.context.origin?.targetSff||'');
    const accepted=await vscode.window.showWarningMessage(scratch?'Start from scratch with new images?':'Close this image session?',{modal:true,detail:(session.sources||[]).length+' images, their review choices and the canvas are removed from Palette Workshop. Picture files and saved sessions are not deleted.'+(owner?'\nYou return to '+path.basename(owner)+'.':'')},save,discard);
    if(accepted!==save&&accepted!==discard)return false;
    let expected=session;
    if(accepted===save){const saved=await this.saveImageSession(filename);if(!saved)return false;expected=saved.session}
    const current=service.sourceSnapshot(filename);
    if(current.sessionId!==expected.sessionId||current.revision!==expected.revision)throw new Error('The image session changed while the question was open. It stays open.');
    const closed=this.finishTemplateExport(filename,panel,current,{resetWorkshop:true});
    if(!closed||!owner)return closed;
    const state=this.targets.get(path.resolve(owner).toLowerCase());if(state?.inlineSource)this.leaveInlineTemplate(state);
    else if(/\.sff$/i.test(owner)&&fs.existsSync(owner))await this.openTargetWorkspace(vscode.Uri.file(path.resolve(owner)),{section:'template',origin:{surface:'palette-template-return'}});
    return closed;
  }
  finishTemplateExport(filename,panel,session,completion){
    if(!completion.resetWorkshop)return false;
    this.collectiveEvidenceCache.delete(this.collectiveEvidenceKey(session));
    const reset=paletteWorkspaceService().resetSource(filename,{section:'sources-preflight'});
    this.imageSessionTokens.delete(String(reset.sessionId));
    const companion=this.templateCompanions.get(panel), recipients=companion?[companion.main,companion.panel]:[panel];
    for(const target of recipients){
      target.webview.postMessage({type:'paletteWorkspaceSession',session:reset});
      target.webview.postMessage({type:'paletteTemplateProjectCompleted'});
    }
    companion?.panel.dispose();
    return true;
  }
  retainCollective(session,collective){const evidenceKey=this.collectiveEvidenceKey(session);this.collectiveSessionCache.set(session,collective);this.collectiveEvidenceCache.delete(evidenceKey);this.collectiveEvidenceCache.set(evidenceKey,collective);while(this.collectiveEvidenceCache.size>3)this.collectiveEvidenceCache.delete(this.collectiveEvidenceCache.keys().next().value);return collective}
  async warmCollectiveProjection(filename,session) {
    const key=this.collectiveEvidenceKey(session);
    if(this.collectiveSessionCache.has(session)||this.collectiveEvidenceCache.has(key))return session;
    let job=this.collectiveRestores.get(key);
    if(!job){
      job=this.runCollectiveIntake('Restore reviewed PNG source set',options=>collectiveIntake.readCollectivePathsAsync(session.sources.map(row=>row.filename),options));
      this.collectiveRestores.set(key,job);
    }
    let collective;
    try{collective=await job}finally{if(this.collectiveRestores.get(key)===job)this.collectiveRestores.delete(key)}
    if(!collective)return null;
    const current=paletteWorkspaceService().sourceSnapshot(filename);
    if(this.collectiveEvidenceKey(current)!==key||collective.evidence.some((row,i)=>row.byteHash!==session.sources[i]?.byteHash||row.byteLength!==session.sources[i]?.byteLength)){
      throw Error('The retained PNG sources changed during restore. Review the current source set again.');
    }
    this.retainCollective(current,collective);
    return current;
  }
  collectiveFromSession(session) { const cached=this.collectiveSessionCache.get(session);if(cached)return cached;const sources=session.sources||[],evidenceKey=this.collectiveEvidenceKey(session),retained=this.collectiveEvidenceCache.get(evidenceKey);if(retained){this.collectiveEvidenceCache.delete(evidenceKey);this.collectiveEvidenceCache.set(evidenceKey,retained);this.collectiveSessionCache.set(session,retained);return retained}const collective=collectiveIntake.readCollectivePaths(sources.map(source=>source.filename));if(collective.evidence.some((item,index)=>item.byteHash!==sources[index].byteHash||item.byteLength!==sources[index].byteLength))throw new Error('Collective source evidence changed. Review the contact sheet again.');return this.retainCollective(session,collective); }
  restoreTemplateSidecar(filename,panel,saved,{requireExactInventory=false}={}) {
    const service=paletteWorkspaceService(),session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),exactInventory=!saved.inventoryHash||saved.inventoryHash===collective.inventoryHash;
    if(requireExactInventory&&!exactInventory)throw new Error('This layered PSD belongs to a different exact image inventory. Load its original image folder or saved IKEMaker image-session JSON first, then resume the PSD again.');
    const colors=retainedTemplateColors(collective,session.collective).map(item=>item.colorId),settings=templateSwatchGroups.normalize(saved.swatches||{},colors,{createDefault:false}),prepared=this.templateLayoutSources({...session,organizer:{...session.organizer,templateSwatches:settings}},collective).prepared,images=prepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height}));
    let savedLayout=exactInventory&&saved.layout&&Array.isArray(saved.layout.items)?saved.layout:null,savedLines=Array.isArray(saved.swatches?.decorations?.lines)?saved.swatches.decorations.lines:[];
    if(savedLayout?.finalized===true){const offsetX=Number(saved.finalization?.offset?.x??savedLayout.padding??0)||0,offsetY=Number(saved.finalization?.offset?.y??savedLayout.padding??0)||0;savedLayout={items:savedLayout.items.map(item=>({...item,x:Number(item.x)-offsetX,y:Number(item.y)-offsetY})),revision:Number(savedLayout.revision)||0};savedLines=savedLines.map(line=>({...line,x1:Number(line.x1)-offsetX,y1:Number(line.y1)-offsetY,x2:Number(line.x2)-offsetX,y2:Number(line.y2)-offsetY}))}
    const restoredLayout=savedLayout?imageTemplateLayout.normalize(savedLayout,images):null,savedAnnotationColorId=String(saved.swatches?.decorations?.annotationColorId||''),decorations={lines:savedLines,...(/^(?:\d{1,3},){3}\d{1,3}$/.test(savedAnnotationColorId)?{annotationColorId:savedAnnotationColorId}:{})},next=service.mutateSource(filename,{organizer:{...session.organizer,templateSwatches:settings,templateDecorations:decorations,templateImageLayout:restoredLayout,templateFinalizedOutput:null}});this.postTemplateLayout(panel,next,{force:true});return next;
  }
  collectivePatch(session, collective, adding = false, receipts = []) {
    const prior=session.collective||{},baseline=prior.colorIds||[],audit=adding&&baseline.length?collectiveModel.missedColorAudit(baseline,collective):{added:[],missing:[],clean:true,inventoryHash:collective.inventoryHash},knownColors=new Set(collective.entries.map(item=>item.colorId)),knownImages=new Set(collective.evidence.map(item=>item.imageId)),oldImages=new Set((session.sources||[]).map(item=>item.imageId)),excludedRegions=(prior.excludedRegions||[]).filter(item=>item.scope==='all-images'||knownImages.has(item.imageId)).map(item=>({...item,inventoryHash:collective.inventoryHash}));let regionContinuationWarning=null;
    if(adding&&audit.added.length&&excludedRegions.length){const addedColors=new Set(audit.added),rules=new Map();for(const item of excludedRegions){const key=JSON.stringify(item.rect);if(!rules.has(key))rules.set(key,item.rect)}const rows=[];for(const image of collective.images.filter(item=>!oldImages.has(item.imageId)))for(const rect of rules.values()){const colors=collectiveModel.regionColorCounts(image.decoded,rect).filter(item=>addedColors.has(item.colorId));if(colors.length)rows.push({imageId:image.imageId,imageName:image.name,rect,colors,pixelCount:colors.reduce((sum,item)=>sum+item.count,0)})}if(rows.length){const body={schema:'ikemaker.template-region-continuation-warning',version:1,inventoryHash:collective.inventoryHash,rows,colorIds:[...new Set(rows.flatMap(row=>row.colors.map(item=>item.colorId)))].sort()};regionContinuationWarning={...body,warningHash:collectiveModel.sha(Buffer.from(collectiveModel.stable(body)))}}}
    const dispositions=Object.fromEntries(Object.entries(prior.dispositions||{}).filter(([id])=>knownColors.has(id)&&!prior.autoTransparentIds?.includes(id)));
    const autoTransparentIds=receipts.length ? projectSources(collective,receipts).transparentIds.filter(id=>!Object.hasOwn(dispositions,id)) : [];
    for(const id of autoTransparentIds)dispositions[id]='ignore';
    const ignoredColorIds=Object.entries(dispositions).filter(([,value])=>value==='ignore').map(([id])=>id),pinnedImageIds=adding?(prior.selectedImageIds||[]).filter(id=>knownImages.has(id)):[],coverageSelection=collectiveModel.selectCoverageImages(collective,{ignoredColorIds,pinnedImageIds});
    const allImageIds=collective.evidence.map(item=>item.imageId);
    const safeFill=autoTransparentIds.find(id=>!knownColors.has(id.replace(/,0$/,',255')));
    const requestedFill=String(prior.cleanupFillColorId||safeFill||''),cleanupFillColorId=knownColors.has(requestedFill)?requestedFill:excludedRegions.length?String(excludedRegions.find(item=>item.fillColorId)?.fillColorId||'0,0,0,0'):'';
    const navigationBaseline=prior.contactReviewed?(session.sources||[]).map(({filename,byteHash})=>({filename,byteHash})):prior.navigationBaseline||[];
    return{autoTransparentIds,navigationBaseline,generation:Number(prior.generation||0)+1,inventoryHash:collective.inventoryHash,colorIds:collective.entries.map(item=>item.colorId),reviewedImageIds:allImageIds,selectedImageIds:allImageIds,currentImageId:allImageIds[0]||'',activeColorId:'',focusMode:['darken','lighten','none'].includes(prior.focusMode)?prior.focusMode:'none',matchSort:['greatest','least','source','colors-most','colors-least'].includes(prior.matchSort)?prior.matchSort:'greatest',cleanupFillColorId,contactReviewed:false,reviewedInventoryHash:'',dispositions,audit,copyHistory:prior.copyHistory||[],regionExclusionReview:null,regionContinuationWarning,regionContinuationHistory:prior.regionContinuationHistory||[],excludedRegions,pinnedPoseImageIds:adding?(prior.pinnedPoseImageIds||[]).filter(id=>knownImages.has(id)):[],excludedPoseImageIds:adding?(prior.excludedPoseImageIds||[]).filter(id=>knownImages.has(id)):[],organizerReady:false,coverageSelection:{selectionHash:coverageSelection.selectionHash,complete:coverageSelection.complete,coveredColorCount:coverageSelection.coveredColorCount,requiredColorCount:coverageSelection.requiredColorCount,recommendedImageIds:coverageSelection.selectedImageIds}};
  }
  templateImageCoverage(session, collective = this.collectiveFromSession(session)) {
    const layoutIds=(session.organizer?.templateImageLayout?.items||[]).map(item=>String(item.imageId||'')).filter(id=>id&&!id.startsWith('ikemaker:')),selectedIds=layoutIds.length?layoutIds:(session.collective?.selectedImageIds||[]),selected=new Set(selectedIds),ignored=session.collective?.dispositions||{},cleanupFillColorId=String(session.collective?.cleanupFillColorId||''),excludedRegions=(session.collective?.excludedRegions||[]).filter(item=>item.inventoryHash===collective.inventoryHash),coverageKey=crypto.createHash('sha256').update(collective.inventoryHash+':'+collectiveModel.stable(excludedRegions)).digest('hex');let byImage=this.collectiveCoverageColorCache.get(coverageKey);
    if(!byImage){const regionsFor=imageId=>excludedRegions.filter(item=>item.scope==='all-images'||item.imageId===imageId).map(item=>item.rect);byImage=new Map(collective.images.map(image=>{const regions=regionsFor(image.imageId);return[image.imageId,regions.length?new Set(collectiveModel.colorCountsOutsideRegions(image,regions).keys()):new Set(image.colorCounts.map(item=>item.colorId))]}));this.collectiveCoverageColorCache.set(coverageKey,byImage);while(this.collectiveCoverageColorCache.size>8)this.collectiveCoverageColorCache.delete(this.collectiveCoverageColorCache.keys().next().value)}
    const requiredKey=crypto.createHash('sha256').update(coverageKey+':'+collectiveModel.stable({selectedIds:[...selected].sort(),ignored:Object.entries(ignored).filter(([,value])=>value==='ignore').map(([id])=>id).sort(),cleanupFillColorId})).digest('hex'),cached=this.collectiveTemplateCoverageCache.get(requiredKey);if(cached){this.collectiveTemplateCoverageCache.delete(requiredKey);this.collectiveTemplateCoverageCache.set(requiredKey,cached);return cached}
    const selectedColorCounts=new Map();for(const imageId of selected)for(const colorId of byImage.get(imageId)||[]){if(ignored[colorId]==='ignore'||colorId===cleanupFillColorId)continue;selectedColorCounts.set(colorId,(selectedColorCounts.get(colorId)||0)+1)}
    const required=new Map();for(const image of collective.images){const colors=[];if(selected.has(image.imageId))for(const colorId of byImage.get(image.imageId)||[])if(selectedColorCounts.get(colorId)===1)colors.push(colorId);required.set(image.imageId,colors)}
    const result={selected,required,byImage};this.collectiveTemplateCoverageCache.set(requiredKey,result);while(this.collectiveTemplateCoverageCache.size>8)this.collectiveTemplateCoverageCache.delete(this.collectiveTemplateCoverageCache.keys().next().value);return result;
  }
  templateLayoutSources(session,collective=this.collectiveFromSession(session),{useSelected=false}={}){
    const projectBank = require('./palette_cs_bank_preview').bankPreview(session);
    const orderPalette=exactTemplateOrderPalette(session),paletteOnly=Boolean(session.organizer?.templatePaletteOnly),layoutIds=(session.organizer?.templateImageLayout?.items||[]).map(item=>String(item.imageId||'')).filter(id=>id&&!id.startsWith('ikemaker:')),selected=paletteOnly?new Set():new Set(!useSelected&&layoutIds.length?layoutIds:(session.collective?.selectedImageIds||[])),ignoredColorIds=Object.entries(session.collective?.dispositions||{}).filter(([,value])=>value==='ignore').map(([id])=>id),regionsFor=imageId=>(session.collective?.excludedRegions||[]).filter(item=>item.inventoryHash===collective.inventoryHash&&(item.scope==='all-images'||item.imageId===imageId)),display=session.organizer?.templateDisplay||{backgroundMode:'index',backgroundIndex:0,backgroundColorId:'',canvasBackground:'#222222'},prepared=collective.images.filter(image=>selected.has(image.imageId)).map(image=>{const decoded=projectBank(image),cleaned=collectiveModel.excludeColorsRgba(decoded,ignoredColorIds,regionsFor(image.imageId)),sprite=collectiveModel.templateSprite(decoded,{...display,rgba:cleaned.rgba});return{image,sprite}}),annotationColorId=templateAnnotationColorId(session,collective),swatches=buildTemplateSwatchLayers(collective,session.collective,{...(session.organizer?.templateSwatches||{enabled:false}),annotationColorId,orderPaletteColors:orderPalette.colors}),filler=session.organizer?.templateBankDraft?null:buildTemplateFillerLayer(swatches.settings,annotationColorId);prepared.push(...swatches.layers);if(filler){prepared.push(filler);swatches.layers.push(filler)}return{display,prepared,swatches,orderPalette};
  }
  collectiveCurrentPreview(session,collective,imageId){const image=collective.images.find(item=>item.imageId===String(imageId||''));if(!image)throw new Error('The selected template image is no longer available.');const ignoredColorIds=Object.entries(session.collective?.dispositions||{}).filter(([,value])=>value==='ignore').map(([id])=>id),regions=(session.collective?.excludedRegions||[]).filter(item=>item.inventoryHash===collective.inventoryHash&&(item.scope==='all-images'||item.imageId===image.imageId)),active=String(session.collective?.activeColorId||''),focusMode=['darken','lighten','none'].includes(session.collective?.focusMode)?session.collective.focusMode:'none',cleaned=collectiveModel.excludeColorsRgba(require('./palette_cs_bank_preview').bankPreview(session)(image),ignoredColorIds,regions),rendered=collectiveModel.highlightRgba(cleaned,active,1024,focusMode);return{imageId:image.imageId,name:projectSources(collective,session.collective?.sourceReceipts).nameFor(image),width:image.width,height:image.height,dataUri:`data:image/png;base64,${collectiveModel.encodeRgbaPng(rendered.width,rendered.height,rendered.rgba).toString('base64')}`}}
  collectiveThumbnailDataUri(image, cacheKey, render) {
    const cached=this.collectiveThumbnailCache.get(cacheKey);if(cached){this.collectiveThumbnailCache.delete(cacheKey);this.collectiveThumbnailCache.set(cacheKey,cached);return cached}
    const rendered=render(image),dataUri=`data:image/png;base64,${collectiveModel.encodeRgbaPng(rendered.width,rendered.height,rendered.rgba).toString('base64')}`;this.collectiveThumbnailCache.set(cacheKey,dataUri);while(this.collectiveThumbnailCache.size>512)this.collectiveThumbnailCache.delete(this.collectiveThumbnailCache.keys().next().value);return dataUri;
  }
  scheduleCollectiveThumbnailPrefetch(prefetchKey, images, cacheKeyFor, render) {
    if(!images.length||this.collectiveThumbnailPrefetch.has(prefetchKey))return;const state={index:0,cancelled:false};this.collectiveThumbnailPrefetch.set(prefetchKey,state);const step=()=>{if(state.cancelled||this.collectiveThumbnailPrefetch.get(prefetchKey)!==state){this.collectiveThumbnailPrefetch.delete(prefetchKey);return}try{const end=Math.min(images.length,state.index+4);for(;state.index<end;state.index++)this.collectiveThumbnailDataUri(images[state.index],cacheKeyFor(images[state.index]),render);if(state.index<images.length)setImmediate(step);else this.collectiveThumbnailPrefetch.delete(prefetchKey)}catch(_){this.collectiveThumbnailPrefetch.delete(prefetchKey)}};setImmediate(step);
  }
  // Names the exact image set a gallery or list was drawn from. The session id comes from the file name and the
  // generation starts again after a reset, so the token tells a reopened session of the same files from the earlier one.
  imageOwner(session) {
    const sessionId=String(session.sessionId);
    if(!this.imageSessionTokens.has(sessionId))this.imageSessionTokens.set(sessionId,crypto.randomUUID());
    return{sessionId,sessionToken:this.imageSessionTokens.get(sessionId),inventoryHash:String(session.collective?.inventoryHash||''),generation:Number(session.collective?.generation||0)};
  }
  // Returns the session for a choice made on one of its own images, or refuses before anything is chosen or reviewed.
  assertImageChoice(filename, message) {
    const service=paletteWorkspaceService(),sent=message.imageOwner,owner=this.imageOwner(service.sourceSnapshot(filename));
    if(!sent||typeof sent!=='object'||Object.keys(owner).some(name=>sent[name]!==owner[name]))throw new Error('That image was shown for an earlier or different image set. Nothing was changed. Choose it again from the images shown now.');
    const session=service.assertSourceApplicable(filename);
    if(typeof message.imageId!=='string'||!this.collectiveFromSession(session).images.some(image=>image.imageId===message.imageId))throw new Error('That image is not in the current image set. Nothing was changed. Choose an image from the images shown now.');
    return session;
  }
  // After a refusal the page may show a tick that was not taken. Draw the session as it is; the refusal itself is still reported.
  repostImages(filename, panel, page) {
    const session=paletteWorkspaceService().sourceSnapshot(filename);
    panel.webview.postMessage({type:'paletteWorkspaceSession',session});
    // Reading a changed source again can only fail, so a stale session is drawn from what is already held or not at all.
    if(session.context.kind!=='collective-source'||session.stale&&!this.collectiveEvidenceCache.has(this.collectiveEvidenceKey(session)))return;
    this.collectivePosts.delete(panel);
    this.postCollective(panel,session,page);
  }
  postCollective(panel, session, page = 0, response = {}) {
    const previous=this.collectiveNavigations.get(panel), inventory=session.collective?.inventoryHash;
    const mode=response.view?'all':response.navigationMode || (previous?.inventory===inventory?previous.mode:'all');
    const requestedPage=Math.max(0,Number(page)||0),postKey=String(inventory||'')+':'+Number(session.revision||0)+':'+requestedPage+':'+mode;;
    if(!response.referenceId&&!response.navigationRequestId&&!response.pageRequestId&&this.collectivePosts.get(panel)===postKey)return false;
    const hiddenIntake = new Set(session.collective.hiddenIntakeImageIds || []);
    const collective=this.collectiveFromSession(session),shown=response.view||session.collective,active=String(shown?.activeColorId||''),matchSort=['greatest','least','source','colors-most','colors-least'].includes(shown?.matchSort)?shown.matchSort:'greatest',cleanupFillColorId=String(session.collective?.cleanupFillColorId||''),focusMode=['darken','lighten','none'].includes(shown?.focusMode)?shown.focusMode:'none',ignoredColorIds=Object.entries(session.collective?.dispositions||{}).filter(([,value])=>value==='ignore').map(([id])=>id),excludedRegions=(session.collective?.excludedRegions||[]).filter(item=>item.inventoryHash===collective.inventoryHash),analysisKey=crypto.createHash('sha256').update(JSON.stringify({hiddenIntake:[...hiddenIntake].sort(),inventoryHash:collective.inventoryHash,ignoredColorIds:[...ignoredColorIds].sort(),cleanupFillColorId,excludedRegions})).digest('hex');
    let common=this.collectivePageModelCache.get(analysisKey);
    if(!common){
      const ignored=new Set([...ignoredColorIds,...(cleanupFillColorId?[cleanupFillColorId]:[])]),regionsByImage=new Map(collective.images.map(image=>[image.imageId,excludedRegions.filter(item=>item.scope==='all-images'||item.imageId===image.imageId)])),effective=collective.images.map(image=>{const regions=regionsByImage.get(image.imageId)||[],counts=regions.length?collectiveModel.colorCountsOutsideRegions(image,regions,ignored):new Map(image.colorCounts.filter(item=>!ignored.has(item.colorId)).map(item=>[item.colorId,item.count]));return{image,counts}}),colorTotals=new Map();
      for(const item of effective)if(!hiddenIntake.has(item.image.imageId))for(const[colorId,count]of item.counts){if(!colorTotals.has(colorId))colorTotals.set(colorId,{colorId,rgba:colorId.split(',').map(Number),count:0,imageCount:0});const color=colorTotals.get(colorId);color.count+=count;color.imageCount++}
      common={regionsByImage,effective,colors:[...colorTotals.values()].sort((left,right)=>right.count-left.count||left.colorId.localeCompare(right.colorId))};this.collectivePageModelCache.set(analysisKey,common);while(this.collectivePageModelCache.size>8)this.collectivePageModelCache.delete(this.collectivePageModelCache.keys().next().value);
    }
    const displayName=session.collective?.sourceReceipts?.length ? projectSources(collective,session.collective.sourceReceipts).nameFor : image=>image.name;
    const coverage=this.templateImageCoverage(session,collective), imageOwner=this.imageOwner(session), regionsFor=imageId=>common.regionsByImage.get(imageId)||[];
    const matchOrder=(left,right)=>(matchSort==='least'?left.matches-right.matches:right.matches-left.matches)||left.image.name.localeCompare(right.image.name);
    const bankFilter = !response.view && session.organizer?.templateBankDraft && session.organizer.templateBankFilter;
    const bankIds = bankFilter ? new Set(bankFilter.imageIds) : null;
    const scoped=bankIds ? common.effective.filter(item=>bankIds.has(item.image.imageId)).map(item=>({...item,matches:active?item.counts.get(active)||0:0})) : active?common.effective.map(item=>({...item,matches:item.counts.get(active)||0})).filter(item=>item.matches>0):common.effective.map(item=>({...item,matches:0}));
    const named=response.view?.name?scoped.filter(item=>displayName(item.image).toLowerCase().includes(response.view.name)):scoped;
    const ordered=matchSort==='colors-most'||matchSort==='colors-least'?named.sort((left,right)=>(matchSort==='colors-least'?left.counts.size-right.counts.size:right.counts.size-left.counts.size)||left.image.name.localeCompare(right.image.name)):active&&matchSort!=='source'?named.sort(matchOrder):named;
    const selectedIds=session.collective.selectedImageIds||[], selected=new Set(selectedIds), selectedColors=new Set();
    for(const item of common.effective)if(selected.has(item.image.imageId))for(const color of item.counts.keys())selectedColors.add(color);
    const excludedPoses=new Set(session.collective.excludedPoseImageIds||[]), ignoredSet=new Set(ignoredColorIds);
    const baseline=session.collective.navigationBaseline||[], changed=new Set(collectiveNavigation.changedContactImageIds(baseline,collective.evidence));
    const navigation=collectiveNavigation.planContactNavigation({
      rows:ordered.map(({image,counts})=>({imageId:image.imageId,uncovered:[...counts.keys()].some(color=>!selectedColors.has(color)),
        excluded:excludedPoses.has(image.imageId)||regionsFor(image.imageId).length>0||image.colorCounts.some(color=>ignoredSet.has(color.colorId)),
        changed:changed.has(image.imageId)})), mode,page:requestedPage,selectedIds,currentId:session.collective.currentImageId,
      nextUnresolved:response.nextUnresolved===true,pageSize:collectiveModel.LIMITS.contactPageSize
    });
    const visibleSet=new Set(navigation.visibleIds),visible=ordered.filter(item=>visibleSet.has(item.image.imageId));
    const jumpId=response.nextUnresolved&&navigation.nextUnresolvedId;
    if(jumpId&&response.sourceFilename){
      session=paletteWorkspaceService().mutateSourceTransient(response.sourceFilename,{collective:{currentImageId:jumpId,regionExclusionReview:null}});
      this.collectiveSessionCache.set(session,collective);
    }
    if(!response.referenceId)this.collectiveNavigations.set(panel,{inventory,mode});
    const projectBank = require('./palette_cs_bank_preview').bankPreview(session);
    const bankKey = session.organizer?.templateBankDraft?.overrides?.length ? JSON.stringify(session.organizer.templateBankDraft) : '';
    // A list without dimming draws the plain image, so it shares the plain thumbnail.
    const dimColor=response.view&&focusMode==='none'?'':active;
    const colors=common.colors,renderStateKey=crypto.createHash('sha256').update(`${analysisKey}:${dimColor}:${focusMode}:${bankKey}`).digest('hex'),pageCount=navigation.pageCount,pageIndex=navigation.page,start=pageIndex*collectiveModel.LIMITS.contactPageSize,render=image=>collectiveModel.previewRgba(projectBank(image),{ignoredColorIds,regions:regionsFor(image.imageId),selectedColorId:dimColor,maximum:collectiveModel.LIMITS.thumbnailDimension,focusMode}),thumbnailKey=image=>`${renderStateKey}:thumb:${image.imageId}`,images=visible.slice(start,start+collectiveModel.LIMITS.contactPageSize).map(item=>{const image=item.image,requiredColors=coverage.required.get(image.imageId)||[];return{hiddenFromIntake:hiddenIntake.has(image.imageId),imageId:image.imageId,imageOwner,name:displayName(image),width:image.width,height:image.height,colorCount:item.counts.size,requiredColorCount:requiredColors.length,requiredColorIds:requiredColors.slice(0,32),reviewed:(session.collective.reviewedImageIds||[]).includes(image.imageId),selected:(session.collective.selectedImageIds||[]).includes(image.imageId),matches:item.matches,dataUri:this.collectiveThumbnailDataUri(image,thumbnailKey(image),render)}}),retainedCurrent=collective.images.find(item=>item.imageId===session.collective.currentImageId)||collective.images[0],filteredCurrent=visible.find(item=>item.image.imageId===session.collective.currentImageId)?.image,current=response.view?null:bankIds||active||mode!=='all'?(filteredCurrent||visible[0]?.image||null):retainedCurrent,renderLarge=image=>collectiveModel.previewRgba(projectBank(image),{ignoredColorIds,regions:regionsFor(image.imageId),selectedColorId:active,maximum:1024,focusMode}),currentPreview=current?{imageId:current.imageId,name:displayName(current),width:current.width,height:current.height,dataUri:this.collectiveThumbnailDataUri(current,`${renderStateKey}:large:${current.imageId}`,renderLarge)}:null;
    // Reference paging shares projection, filters and bank assignment, never primary navigation. A list's own view shares only the projection.
    if(response.referenceId){
      panel.webview.postMessage({type:'paletteReferenceContact',referenceId:response.referenceId,
        inventoryHash:inventory,generation:Number(session.collective.generation||0),page:pageIndex,pageCount,images,...(response.view?{total:visible.length}:{})});
      return true;
    }
    this.collectivePosts.set(panel,postKey);panel.webview.postMessage({type:'paletteCollectiveContact',navigationRequestId:String(response.navigationRequestId||''),navigation:{mode,visibleCount:navigation.visibleCount,hiddenSelectedCount:navigation.hiddenSelectedCount,selectedCount:navigation.selectedCount,nextUnresolvedId:navigation.nextUnresolvedId,changedEvidenceAvailable:baseline.length>0},pageRequestId:String(response.pageRequestId||''),pageGeneration:Number(response.pageGeneration)||0,filterRequestId:String(response.filterRequestId||''),filterGeneration:Number(response.filterGeneration)||0,filterIntent:response.filterIntent||null,inventoryHash:collective.inventoryHash,generation:Number(session.collective?.generation||0),page:pageIndex,pageCount,pageSize:collectiveModel.LIMITS.contactPageSize,images,currentPreview,colors,activeColorId:active,focusMode,matchSort,cleanupFillColorId,cleanupFillRgba:cleanupFillColorId?cleanupFillColorId.split(',').map(Number):null,visibleImageCount:visible.length,totalImageCount:collective.images.length,gate:collectiveModel.reviewGate(collective,session.collective),audit:session.collective.audit,removalReview:session.collective.removalReview||null,regionExclusionReview:session.collective.regionExclusionReview||null,regionContinuationWarning:session.collective.regionContinuationWarning||null,excludedRegionCount:(session.collective.excludedRegions||[]).length});const adjacentStart=(pageIndex+1)*collectiveModel.LIMITS.contactPageSize,adjacent=visible.slice(adjacentStart,adjacentStart+collectiveModel.LIMITS.contactPageSize).map(item=>item.image);this.scheduleCollectiveThumbnailPrefetch(`${renderStateKey}:${pageIndex+1}`,adjacent,thumbnailKey,render);return true;
  }
  templateProjectionBinding(session) {
    const organizer=Object.fromEntries(Object.entries(session.organizer||{}).filter(([key])=>key.startsWith('template')));
    const { inventoryHash,selectedImageIds,cleanupFillColorId,dispositions,excludedRegions }=session.collective||{};
    return hash(Buffer.from(JSON.stringify({
      kind:session.context.kind,sources:session.sources.map(({filename,byteHash})=>[filename,byteHash]),organizer,
      inventoryHash,selectedImageIds,cleanupFillColorId,dispositions,excludedRegions
    })));
  }
  async openTemplateCompanion(filename, main) {
    const existing=this.templateCompanions.get(main);
    if(existing){existing.panel.reveal(existing.panel.viewColumn,false);return true;}
    const service=paletteWorkspaceService(),session=service.assertSourceApplicableQuiet(filename);
    if(session.context.kind!=='collective-source')throw Error('Open a template canvas first.');
    const panel=vscode.window.createWebviewPanel(templateCompanion.VIEW,path.basename(filename)+' · Template Canvas',
      vscode.ViewColumn.Beside,{enableScripts:true,retainContextWhenHidden:true});
    const record={panel,main,filename,model:null,floatAttempted:false};
    this.templateCompanions.set(main,record);this.templateCompanions.set(panel,record);
    panel.webview.onDidReceiveMessage(async message=>{
      try {
        if(message?.type==='templateCompanionReady'){
          this.postTemplateLayout(panel,service.sourceSnapshot(filename),{force:true});
          main.webview.postMessage({type:'paletteTemplateCompanionVisibility',visible:true});
          if (!record.floatAttempted) {
            record.floatAttempted=true;
            panel.reveal(panel.viewColumn,false);
            await new Promise(resolve=>setImmediate(resolve));
            if(panel.active===true)await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow');
            else panel.webview.postMessage({type:'paletteTemplateCompanionStatus',message:'The canvas opened beside the source. Use Move into New Window from its editor tab to float it.'});
          }
        } else if(message?.type==='templateCompanionFocus'){
          main.reveal?.(main.viewColumn,false);
        } else if(message?.type==='templateCompanionClose'){
          panel.dispose();
        } else {
          if(!templateCompanion.authorize(message,record.model)){
            panel.webview.postMessage({type:'paletteTemplateCompanionStatus',message:'Use the main Palette Workshop window for that action.'});
            return;
          }
          const current=service.sourceSnapshot(filename);
          if(message.templateProjectionHash&&this.templateProjectionBinding(current)!==record.model?.projectionHash)throw Error('The main canvas changed. Review the refreshed template before editing.');
          if(this.sourceBusy.has(path.resolve(filename).toLowerCase()))throw Error('The other Palette Workshop window is completing a template action. Try after its update appears.');
          await this.handleSource(filename,panel,message);
        }
      } catch (error) {
        if(message?.action==='templatePlaceImage')panel.webview.postMessage({type:'paletteTemplatePlacementResult',requestId:message.requestId,ok:false,message:error.message});
        if(['templateRemoveImageFromCanvas','templateAddImageToCanvas'].includes(message?.action))panel.webview.postMessage({type:'paletteTemplateCanvasMutationResult',requestId:message.requestId,ok:false,message:error.message});
        panel.webview.postMessage({type:'paletteTemplateCompanionStatus',message:error.message});
        try{this.postTemplateLayout(panel,service.sourceSnapshot(filename),{force:true})}catch{/* Source refresh errors remain visible. */}
      }
    });
    panel.onDidDispose(()=>{
      this.templateCompanions.delete(panel);
      if(this.templateCompanions.get(main)===record)this.templateCompanions.delete(main);
      main.webview.postMessage({type:'paletteTemplateCompanionVisibility',visible:false});
      record.ownerDispose?.dispose?.();
    });
    record.ownerDispose=main.onDidDispose?.(()=>panel.dispose());
    panel.webview.html=require('./webview_policy').protect(sourceHtml({session,templateCompanion:true,
      appearance:require('./viewer_appearance_preferences').read(vscode,'palette',filename)}),panel.webview.cspSource);
    return true;
  }
  checkBankPlacement(session,layout) {
    const draft=session.organizer?.templateBankDraft;
    if (!draft?.showCells || !draft.cellPositions) return;
    const settings=templateSwatchGroups.normalize(session.organizer.templateSwatches||{},[]);
    require('./palette_cs_bank_cells').previewCells(draft,layout.items,settings);
  }
  postTemplateLayout(panel,session,{force=false,placementRequestId='',canvasMutationRequestId=''}={}){
    if(session.context.kind!=='collective-source')return false;
    const postKey=`${String(session.collective?.inventoryHash||'')}:${Number(session.revision||0)}`;
    if(!force&&this.templateLayoutPosts.get(panel)===postKey)return false;
    const collective=this.collectiveFromSession(session),{display,prepared,swatches,orderPalette}=this.templateLayoutSources(session,collective),layout=imageTemplateLayout.normalize(session.organizer?.templateImageLayout||{},prepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height}))),byId=new Map(prepared.map(item=>[item.image.imageId,item])),coverage=this.templateImageCoverage(session,collective),ignored=session.collective?.dispositions||{},cleanupFillColorId=String(session.collective?.cleanupFillColorId||''),coverageFor=imageId=>{if(String(imageId).startsWith('ikemaker:'))return null;const retained=[...(coverage.byImage.get(imageId)||[])].filter(colorId=>ignored[colorId]!=='ignore'&&colorId!==cleanupFillColorId),unique=coverage.required.get(imageId)||[];return{retainedColorCount:retained.length,uniqueColorCount:unique.length,sharedColorCount:Math.max(0,retained.length-unique.length),safeToRemove:unique.length===0}},assetPageSize=48,intake=session.organizer?.templateIntake||null;
    this.templateLayoutPosts.set(panel,postKey);
    const bank = session.organizer?.templateBankDraft;
    const bankCells = require('./palette_cs_bank_cells').previewCells(bank,layout.items,swatches.settings);
    const canvas = bankCells.length ? {
      width:Math.max(layout.canvas.width,...bankCells.map(c=>c.x+c.width)),
      height:Math.max(layout.canvas.height,...bankCells.map(c=>c.y+c.height))
    } : layout.canvas;
    const message={type:'paletteTemplateLayout',model:{...layout,canvas,bankCells,manualBankCells:Boolean(bank?.cellPositions),sessionRevision:Number(session.revision)||0,projectionHash:this.templateProjectionBinding(session),placementRequestId:String(placementRequestId||''),canvasMutationRequestId:String(canvasMutationRequestId||''),intake,intakePresentation:templateIntakePresentation(intake),overlay:session.organizer?.templateOverlay||null,display,selection:session.organizer?.templateImageSelection||null,paletteOnly:session.organizer?.templatePaletteOnly||null,indexDraft:session.organizer?.templateIndexDraft||null,csBuild:session.organizer?.templateSource?.csBuild||null,decorations:templateDecorationModel(session,collective),swatches:{...swatches.settings,orderRanks:Object.fromEntries(['light-to-dark','dark-to-light','hue'].map(order=>[order,templateSwatchGroups.orderColors(retainedTemplateColors(collective,session.collective).map(item=>item.colorId),order)])),orderPaletteColors:orderPalette.colors,orderNotice:swatches.orderError||orderPalette.error,showFillerCells:session.organizer?.templateFillerDisplay?.showFillerCells!==false,colorCount:swatches.colors.length,layerIds:swatches.layers.map(layer=>layer.image.imageId)},finalized:Boolean(session.organizer?.templateFinalizedOutput),availableCount:collective.images.length,selectedCount:(session.collective?.selectedImageIds||[]).length,assetPageCount:Math.ceil(layout.items.length/assetPageSize),items:layout.items.map((item,index)=>{const preparedImage=byId.get(item.imageId),image=preparedImage.image,sprite=preparedImage.sprite;return{...item,name:image.name,sourceRect:sprite.sourceRect,coverage:coverageFor(item.imageId),assetKey:hash(sprite.rgba)+':'+sprite.width+'x'+sprite.height,dataUri:index<assetPageSize?`data:image/png;base64,${collectiveModel.encodeRgbaPng(sprite.width,sprite.height,sprite.rgba).toString('base64')}`:''}})}};
    panel.webview.postMessage(message);
    const companion=this.templateCompanions.get(panel);
    if(companion){
      companion.model=message.model;
      const other=panel===companion.panel?companion.main:companion.panel;
      other.webview.postMessage({type:'paletteTemplateSessionState',session});
      other.webview.postMessage(templateCompanion.mirrorProjection(message));
    }
    return true;
  }
  postReduction(filename,panel,session=paletteWorkspaceService().sourceSnapshot(filename)){if(!session.reduction?.operationId){panel.webview.postMessage({type:'paletteReductionState',model:null});return}if(session.reduction.stale){panel.webview.postMessage({type:'paletteReductionState',model:{operationId:session.reduction.operationId,stale:true,error:session.reduction.error}});return}try{panel.webview.postMessage({type:'paletteReductionState',model:this.reductionOwner(filename).view(session.reduction.operationId)})}catch(error){paletteWorkspaceService().mutateSource(filename,{reduction:{...session.reduction,stale:true,status:'read-only',error:error.message},applyAllowed:false});panel.webview.postMessage({type:'paletteReductionState',model:{operationId:session.reduction.operationId,stale:true,error:error.message}})}}
  async chooseIndexedTemplateFolder(){const picked=await vscode.window.showOpenDialog({title:'Choose a folder of pre-indexed PNG sprites',canSelectFiles:false,canSelectFolders:true,canSelectMany:false});if(!picked?.[0])return null;const root=path.resolve(picked[0].fsPath),collective=collectiveIntake.scanFolder(root),invalid=[];for(const item of collective.evidence){try{readIndexedPng(fs.readFileSync(item.filename))}catch(error){invalid.push(`${path.basename(item.filename)} — ${error.message}`)}}if(invalid.length)throw new Error(`Pre-indexed folder intake requires every PNG to contain an exact indexed pixel plane. Repair or remove:\n${invalid.slice(0,12).join('\n')}${invalid.length>12?'\n…':''}`);return{collective,root,sourceKind:'indexed-folder',indexed:true}}
  async chooseSffTemplateSprites(state){
    const intake=require('./palette_sff_template_intake');
    const sourceChoice=await vscode.window.showQuickPick([{label:'Current SFF',filename:state.filename},{label:'Choose another SFF…'}],{title:'Template source — open character stays unchanged'});
    if(!sourceChoice)return null;
    let filename=sourceChoice.filename;
    if(!filename){const picked=await vscode.window.showOpenDialog({title:'Choose a separate SFF template source',canSelectMany:false,filters:{'Sprite archives':['sff']}});if(!picked?.[0])return null;filename=picked[0].fsPath;}
    const archive=readSff(filename),inventory=intake.inspectArchive(archive,filename),hasIndexed=inventory.rows.some(row=>row.indexed),hasTruecolor=inventory.rows.some(row=>!row.indexed);
    if(!inventory.rows.length)throw new Error('This SFF contains no decodable indexed or truecolor sprites.');
    const paths=[];if(hasIndexed)paths.push({label:'Indexed sprites',scope:'all-indexed',includeTruecolor:false});if(hasTruecolor)paths.push({label:'Truecolor sprites only',scope:'truecolor',includeTruecolor:true});if(hasIndexed&&hasTruecolor)paths.push({label:'Indexed + truecolor sprites',scope:'all',includeTruecolor:true});
    const choice=await vscode.window.showQuickPick(paths,{title:'Choose Indexed or Truecolor intake',placeHolder:'Truecolor uses explicit combined-color indexing; source archives are never rewritten.'});if(!choice)return null;
    const modeChoice=choice.includeTruecolor?{mode:'combined'}:await vscode.window.showQuickPick([{label:'Preserve palette-family source indexes',mode:'preserve',description:'Identical RGB at different source indexes remains distinct.'},{label:'Combine identical colors',mode:'combined',description:'Explicitly merge equal RGBA across families and indexes.'}],{title:'Choose palette identity policy'});if(!modeChoice)return null;
    const eligible=inventory.rows.filter(row=>choice.scope==='all'||(choice.scope==='truecolor'?!row.indexed:row.indexed));
    const families=[...new Set(eligible.map(row=>row.familyId))];
    const pickedFamilies=await vscode.window.showQuickPick(families.map(id=>({label:id,description:`${eligible.filter(row=>row.familyId===id).length} sprites`,picked:true,id})),{title:'Include palette-owner families',canPickMany:true,placeHolder:'Uncheck families to exclude; Continue expands included families into groups.'});if(!pickedFamilies?.length)return null;
    const familyIds=new Set(pickedFamilies.map(item=>item.id)),familyRows=eligible.filter(row=>familyIds.has(row.familyId)),groups=[...new Set(familyRows.map(row=>row.group))];
    const pickedGroups=await vscode.window.showQuickPick(groups.map(group=>({label:`Group ${group}`,description:`${familyRows.filter(row=>row.group===group).length} sprites`,picked:true,group})),{title:'Include sprite groups',canPickMany:true,placeHolder:'Uncheck groups to exclude; Continue expands included groups into individual sprites.'});if(!pickedGroups?.length)return null;
    const groupIds=new Set(pickedGroups.map(item=>item.group));
    const separatorText=await vscode.window.showInputBox({title:'Reserve separator slots',value:'0',prompt:'These slots count against the 255 usable indexes.',validateInput:value=>/^\d+$/.test(value)&&Number(value)<=255?null:'Enter a whole number from 0 to 255.'});if(separatorText===undefined)return null;
    const review=await intake.chooseReviewedSprites(vscode.window,inventory,{mode:modeChoice.mode,separators:Number(separatorText),physicalIndexes:familyRows.filter(row=>groupIds.has(row.group)).map(row=>row.physicalIndex)});if(!review)return null;
    // The current image organizer is RGBA-based. Never label its lossy merge as
    // preservation: ambiguous semantic candidates remain blocked, not adopted.
    if(review.mode==='preserve'&&review.semanticDuplicates)throw new Error('This candidate contains distinct semantic indexes with identical RGBA. The image-template organizer cannot yet preserve these identities. Nothing was extracted or changed. Choose explicit combined-color mode only if merging is intended.');
    if(review.rows.length>collectiveModel.LIMITS.maximumImages)throw new Error(`Include no more than ${collectiveModel.LIMITS.maximumImages} sprites.`);
    if(hash(fs.readFileSync(filename))!==inventory.source.byteHash)throw new Error('The source SFF changed during review. Restart intake.');
    const storage=path.resolve(this.context?.globalStorageUri?.fsPath||path.join(path.dirname(state.filename),'.ikemaker-cache')),root=path.join(storage,'palette-template-sff',inventory.source.byteHash.slice(0,16),`${Date.now()}-${crypto.randomBytes(4).toString('hex')}`),writes=[],records=[];
    for(const row of review.rows){const sprite=archive.sprites[row.physicalIndex],isIndexed=row.indexed,name=`p${String(sprite.index).padStart(6,'0')}_g${sprite.group}_i${sprite.number}_${isIndexed?'indexed':'truecolor'}.png`,output=path.join(root,name),bytes=spritePng(archive,sprite,null,isIndexed);writes.push([output,bytes]);records.push({...row,filename:output,byteHash:hash(bytes)});}
    fs.mkdirSync(root,{recursive:true});transactionalWriteSet(fs,writes,mutationOptions(state.filename,'palette-template-sff-source-cache',{allowExisting:false,journal:false,backup:false}));
    const collective=collectiveIntake.readCollectivePaths(records.map(item=>item.filename));return{collective,root,sourceKind:choice.includeTruecolor?'sff-mixed':'sff-indexed',indexed:!choice.includeTruecolor,sffSource:{...inventory.source,records,review:{...review,rows:undefined},sourceMayBeModified:false,destination:null,adoption:null}};
  }
  async chooseCsSffSprites(state){
    const archive=readSff(state.filename),indexed=archive.sprites.filter(sprite=>[5,8].includes(Number(sprite.colorDepth)));
    if(!indexed.length)throw new Error('A CS build requires indexed sprites. This SFF contains no decodable indexed sprites.');
    const choice=await vscode.window.showQuickPick([{label:'Indexed sprites using the selected palette',description:'Recommended when one character palette owns the CS work.',scope:'selected-palette'},{label:'All indexed sprites',description:'Include every indexed sprite and retain each exact palette identity.',scope:'all-indexed'}],{title:'Create a CS-only sprite set',placeHolder:'Exact index-safe duplicates are removed; the source SFF is never changed.'});if(!choice)return null;
    let sprites=indexed;if(choice.scope==='selected-palette'){const session=paletteWorkspaceService().snapshot(state.filename),selected=Number(session.selection?.palette?.physicalIndex),owner=paletteOwnerChain(archive,selected).at(-1);sprites=indexed.filter(sprite=>paletteOwnerChain(archive,sprite.paletteIndex).at(-1)===owner);if(!sprites.length)throw new Error('No indexed sprites use the currently selected palette. Select another palette or choose All indexed sprites.');}
    const source={filename:state.filename,byteHash:hash(archive.buffer)},plan=csSffModel.dedupeSffSprites(archive,sprites,source),storage=path.resolve(this.context?.globalStorageUri?.fsPath||path.join(path.dirname(state.filename),'.ikemaker-cache')),root=path.join(storage,'palette-cs-sff',source.byteHash.slice(0,16),`${Date.now()}-${crypto.randomBytes(4).toString('hex')}`),writes=[],records=[];fs.mkdirSync(root,{recursive:true});
    for(const item of plan.canonical){const sprite=item.sprite,name=`${item.canonicalId}_p${String(sprite.index).padStart(6,'0')}_g${String(sprite.group).padStart(5,'0')}_i${String(sprite.number).padStart(5,'0')}.png`,output=path.join(root,name),bytes=spritePng(archive,sprite,null,true);writes.push([output,bytes]);records.push({canonicalId:item.canonicalId,filename:output,physicalIndex:sprite.index,group:sprite.group,number:sprite.number,axisX:sprite.axisX,axisY:sprite.axisY,palettePhysicalIndex:sprite.paletteIndex,indexed:true,colorDepth:sprite.colorDepth,identityHash:item.evidence.identityHash});}
    transactionalWriteSet(fs,writes,mutationOptions(state.filename,'palette-cs-sff-source-cache',{allowExisting:false,journal:false,backup:false}));const collective=collectiveIntake.readCollectivePaths(records.map(item=>item.filename));return{collective,root,sourceKind:'cs-sff-indexed',indexed:true,sffSource:{...source,records},csBuild:{schema:'ikemaker.cs-build-intake',version:1,sourceMap:plan.sourceMap,records,summary:plan.sourceMap.summary}};
  }
  async chooseCsIndexedFolder(){
    const chosen=await this.chooseIndexedTemplateFolder();if(!chosen)return null;const files=chosen.collective.evidence.map(item=>({filename:item.filename,bytes:fs.readFileSync(item.filename)})),plan=csSffModel.dedupeIndexedFiles(files),collective=collectiveIntake.readCollectivePaths(plan.canonical.map(item=>item.filename));return{collective,root:chosen.root,sourceKind:'cs-indexed-folder',indexed:true,sffSource:null,csBuild:{schema:'ikemaker.cs-build-intake',version:1,sourceMap:null,records:plan.canonical.map((item,index)=>({canonicalId:item.canonicalId,filename:item.filename,physicalIndex:index,group:0,number:index,axisX:0,axisY:0,palettePhysicalIndex:0,indexed:true,colorDepth:8,identityHash:item.identityHash})),summary:plan.summary}};
  }
  async exportCsSffCandidate(filename){
    const service=paletteWorkspaceService(),session=service.assertSourceApplicable(filename),source=session.organizer?.templateSource||{},cs=source.csBuild;if(!cs||!Array.isArray(cs.records)||!cs.records.length)throw new Error('Open the CS build intake and review its canonical sprites before creating a candidate SFF.');
    const picked=await vscode.window.showOpenDialog({title:'Choose an empty/new folder for the CS SFF candidate',canSelectFiles:false,canSelectFolders:true,canSelectMany:false});if(!picked?.[0])return null;const root=path.resolve(picked[0].fsPath),sources=new Map(),sprites=[],palettes=[],paletteIds=new Map(),sourceArchive=cs.sourceMap?.source?.filename?readSff(cs.sourceMap.source.filename):null
    if(sourceArchive&&hash(sourceArchive.buffer)!==cs.sourceMap.source.byteHash)throw Error('The original CS source archive changed after intake review.');;
    const paletteFor=(record,decoded)=>{const colors=sourceArchive?paletteRgba(sourceArchive,record.palettePhysicalIndex):decoded.colors,paletteHash=hash(Buffer.from(colors.flat())),key=sourceArchive?`sff:${record.palettePhysicalIndex}:${paletteHash}`:`png:${paletteHash}`;if(paletteIds.has(key))return paletteIds.get(key);const sourcePalette=sourceArchive?.palettes?.[record.palettePhysicalIndex],entryId=`palette-${palettes.length}`,number=sourceArchive?Number(sourcePalette?.number||palettes.length):palettes.length,group=sourceArchive?Number(sourcePalette?.group||1):1,sourceEvidence={relativePath:'sprites/'+path.basename(record.filename),byteHash:decoded.byteHash,decodedHash:decoded.indexPlaneHash,width:decoded.width,height:decoded.height,provenance:{kind:'cs-palette-evidence',paletteHash}};palettes.push({entryId,group,number,tableOrder:'sff',duplicatePolicy:'preserve-separate',colors,source:sourceEvidence});paletteIds.set(key,entryId);return entryId};
    const ready=await this.runCollectiveIntake('Prepare canonical CS sprite copies',options=>readBatchSteps((function*(){for(const record of cs.records){const bytes=fs.readFileSync(record.filename),decoded=readIndexedPng(bytes),relative=`sprites/${path.basename(record.filename)}`;sources.set(relative,bytes);sprites.push({entryId:String(record.canonicalId),group:Number(record.group)||0,number:Number(record.number)||0,axisX:Number(record.axisX)||0,axisY:Number(record.axisY)||0,colorDepth:8,format:'png8',compression:'png8',paletteId:paletteFor(record,decoded),duplicatePolicy:'preserve-separate',crop:{mode:'none',axisDeltaX:0,axisDeltaY:0},source:{relativePath:relative,byteHash:decoded.byteHash,decodedHash:decoded.indexPlaneHash,width:decoded.width,height:decoded.height,provenance:{kind:'cs-canonical-sprite',identityHash:record.identityHash,originalPhysicalIndex:record.physicalIndex}}});;yield null}return true})(),cs.records.length,options));if(!ready)return null;
    const base=path.basename(sourceArchive?cs.sourceMap.source.filename:path.dirname(cs.records[0].filename),sourceArchive?path.extname(cs.sourceMap.source.filename):'').replace(/[^A-Za-z0-9._-]+/g,'-')||'sprites',candidateName=`${base}-cs.sff`,spec=createSffBuildSpecification({planId:`cs-${Date.now().toString(36)}`,sourceRoot:'.',target:{archiveIdentity:candidateName,archiveFingerprint:null,sffVersion:'2.1'},sprites,palettes,requirements:['sff-v2.1','preserve-authored-physical-order','immutable-source-snapshots','candidate-before-adoption','sprite-png8','embedded-palettes'],decisions:[{decisionId:'cs-deduplication',kind:'duplicate-policy',choice:'exact-index-safe-canonical-only'}],options:{shared:{purpose:'color-separation',csSourceMap:cs.sourceMap||null,summary:cs.summary||null,swatchGroups:session.organizer?.templateSwatches||null},backends:{preferred:'built-in-v2.1'}}}),candidate=createSffV21Bytes(spec,{sources}),metadata={schema:'ikemaker.cs-sff-build',version:1,candidate:candidateName,summary:cs.summary,sourceMap:cs.sourceMap||null,swatchGroups:session.organizer?.templateSwatches||null,specificationHash:spec.specificationHash},writes=[[path.join(root,candidateName),candidate],[path.join(root,`${base}-cs-build.json`),Buffer.from(`${JSON.stringify(metadata,null,2)}\n`)],[path.join(root,`${base}-cs-specification.json`),Buffer.from(`${JSON.stringify(spec,null,2)}\n`)]];
    for(const [relative,bytes] of sources)writes.push([path.join(root,...relative.split('/')),bytes]);const batch=await this.confirmCollectiveBatch(filename,session,writes,[],{summary:Number(cs.summary?.removedDuplicateCount||0)+' exact duplicate occurrences are represented in candidate metadata.'});if(!batch)return null;if(sourceArchive&&hash(fs.readFileSync(sourceArchive.filename))!==hash(sourceArchive.buffer))throw Error('The original CS source archive changed during final review.');this.writeCollectiveBatch(filename,writes,batch,'palette-cs-sff-candidate');announceSaved(`Created a separate CS SFF candidate with ${sprites.length} unique sprite(s) and ${Number(cs.summary?.removedDuplicateCount||0)} duplicate occurrence(s) retained in metadata.`,root);return{root,candidate:path.join(root,candidateName),metadata};
  }
  async exportPaletteIndexedOutput(filename,{sffCandidate=false,addToCurrent=false}={}){
    const service=paletteWorkspaceService(),before=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(before),linkedTarget=path.resolve(String(before.context?.origin?.targetSff||''));let targetSff=addToCurrent&&linkedTarget&&fs.existsSync(linkedTarget)?linkedTarget:'';if(addToCurrent&&!targetSff){const target=await vscode.window.showOpenDialog({title:'Choose the current SFF that will receive the indexed sprites',canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{SFF:['sff']}});if(!target?.[0])return null;targetSff=path.resolve(target[0].fsPath)}const seal=hash(Buffer.from(JSON.stringify({inventoryHash:collective.inventoryHash,collective:before.collective,swatches:before.organizer?.templateSwatches,paletteOnly:before.organizer?.templatePaletteOnly}))),picked=await vscode.window.showOpenDialog({title:sffCandidate?'Choose an empty/new folder for the indexed sprites and new SFF candidate':addToCurrent?'Choose a folder for the indexed copies before reviewing their SFF placement':'Choose an empty/new folder for the palette and all indexed sprite copies',canSelectFiles:false,canSelectFolders:true,canSelectMany:false});if(!picked?.[0])return null;
    const session=service.assertSourceApplicable(filename),fresh=this.collectiveFromSession(session),freshSeal=hash(Buffer.from(JSON.stringify({inventoryHash:fresh.inventoryHash,collective:session.collective,swatches:session.organizer?.templateSwatches,paletteOnly:session.organizer?.templatePaletteOnly})));if(freshSeal!==seal)throw new Error('The source images, cleanup decisions, transparent color, or palette order changed while the destination was open. Review and save again.');
    const root=path.resolve(picked[0].fsPath),output=await this.runCollectiveIntake('Prepare reviewed indexed sprites',options=>readBatchSteps(paletteIndexedCopySteps(filename,session,fresh,{sffCandidate}),fresh.images.length,options));if(!output)return null;const writes=[[path.join(root,output.actName),output.actBytes]],spriteRecords=Array.isArray(session.organizer?.templateSource?.sff?.records)?session.organizer.templateSource.sff.records:[],sources=new Map(),sprites=[],savedPaths=[];
    for(const current of output.items){const relative='sprites/'+current.name,destination=path.join(root,...(sffCandidate?relative.split('/'):[current.name])),record=spriteRecords[current.imageIndex]||{};writes.push([destination,current.bytes]);savedPaths.push(destination);sources.set(relative,current.bytes);sprites.push({entryId:`sprite:${current.imageIndex}`,group:Number.isSafeInteger(Number(record.group))?Number(record.group):0,number:Number.isSafeInteger(Number(record.number))?Number(record.number):current.imageIndex,axisX:Number(record.axisX)||0,axisY:Number(record.axisY)||0,colorDepth:8,format:'png8',compression:'png8',paletteId:'palette:0',duplicatePolicy:'preserve-separate',crop:{mode:'none',axisDeltaX:0,axisDeltaY:0},source:{relativePath:relative,byteHash:current.decoded.byteHash,decodedHash:current.decoded.indexPlaneHash,width:current.decoded.width,height:current.decoded.height,provenance:{kind:'palette-indexed-copy',originalPhysicalIndex:Number.isSafeInteger(Number(record.physicalIndex))?Number(record.physicalIndex):null}}})}
    let candidatePath='',spec=null;if(sffCandidate){const candidateName=output.base+'-palette.sff',paletteHash=hash(Buffer.from(output.plan.colors.flat())),palette={entryId:'palette:0',group:1,number:1,tableOrder:'sff',duplicatePolicy:'preserve-separate',colors:output.plan.colors,source:{relativePath:output.actName,byteHash:hash(output.actBytes),decodedHash:paletteHash,width:16,height:16,provenance:{kind:'palette-only-output'}}};spec=createSffBuildSpecification({planId:`palette-output-${Date.now().toString(36)}`,sourceRoot:'.',target:{archiveIdentity:candidateName,archiveFingerprint:null,sffVersion:'2.1'},sprites,palettes:[palette],requirements:['sff-v2.1','preserve-authored-physical-order','immutable-source-snapshots','candidate-before-adoption','sprite-png8','embedded-palettes'],decisions:[{decisionId:'palette-output-mode',kind:'palette-layout',choice:String(session.organizer?.templatePaletteOnly?.mode||'template-image')}],options:{shared:{purpose:'palette-indexed-output',inventoryHash:fresh.inventoryHash,swatchGroups:output.plan.settings.groups},backends:{preferred:'built-in-v2.1'}}});candidatePath=path.join(root,candidateName);writes.push([candidatePath,createSffV21Bytes(spec,{sources})],[path.join(root,output.base+'-palette-sff-specification.json'),Buffer.from(`${JSON.stringify(spec,null,2)}\n`)])}
    output.metadata.sff=sffCandidate?{candidate:path.basename(candidatePath),specificationHash:spec.specificationHash,activeSffChanged:false}:addToCurrent?{target:path.basename(targetSff),status:'placement-review-required',activeSffChanged:false}:null;writes.push([path.join(root,output.metadataName),Buffer.from(`${JSON.stringify(output.metadata,null,2)}\n`)]);const affected = [];
    const zero = output.plan.colors[0];
    if (sffCandidate && zero[3] !== 0) {
      for (const item of output.items) {
        let count = 0;
        for (const index of item.decoded.indices) if (index === 0) count++;
        if (count) affected.push({name:item.name, reason:count+' background pixels at index 0'});
      }
    }
    const summary = sffCandidate
      ? 'SFF 2.1 · index 0 RGBA '+zero.join(', ')+(zero[3] ? ' · Background pixels will become visible. The ACT copy cannot store alpha.' : ' · Transparent')
      : '';
    const batch=await this.confirmCollectiveBatch(filename,session,writes,[],{summary,affected});if(!batch)return null;this.writeCollectiveBatch(filename,writes,batch,sffCandidate?'palette-indexed-sff-candidate':'palette-indexed-copy-export');if(addToCurrent){const first=spriteRecords[0]||{};await vscode.commands.executeCommand('sff.openAddSprites',vscode.Uri.file(targetSff),{sourcePaths:savedPaths,group:Number.isSafeInteger(Number(first.group))?Number(first.group):0,startIndex:Number.isSafeInteger(Number(first.number))?Number(first.number):0});return{root,targetSff,outputs:savedPaths}}const message=sffCandidate?`Saved the common palette, ${output.items.length} indexed sprite copies, and a separate SFF 2.1 candidate. The active SFF and original images were not changed.`:`Saved the common palette and ${output.items.length} indexed sprite copies. Original images were not changed.`;announceSaved(message,root);return{root,candidatePath,outputs:savedPaths};
  }
  async showCompleteBatchReview(lines) {
    const panel=vscode.window.createWebviewPanel('ikemenCollectiveBatchReview','Review all batch files',vscode.ViewColumn.Beside,{enableScripts:true});
    const escape=value=>String(value).replace(/[&<>]/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;'})[char]);
    return new Promise(resolve=>{
      panel.onDidDispose(()=>resolve(false));
      panel.webview.onDidReceiveMessage(message=>{
        if(message?.type!=='continue'&&message?.type!=='cancel')return;
        resolve(message.type==='continue');
        panel.dispose();
      });
      panel.webview.html=require('./webview_policy').protect('<!doctype html><html><head><meta charset="utf-8"><style>body{font-family:var(--vscode-font-family);padding:16px}header{position:sticky;top:0;background:var(--vscode-editor-background);padding:8px}pre{white-space:pre-wrap;overflow-wrap:anywhere}button{margin-right:8px}</style></head><body><header><h1>Review all batch files</h1><button id="next">Continue to confirmation</button><button id="cancel">Cancel</button></header><pre>'+escape(lines.join('\n'))+'</pre><script>const api=acquireVsCodeApi();document.getElementById("next").onclick=()=>api.postMessage({type:"continue"});document.getElementById("cancel").onclick=()=>api.postMessage({type:"cancel"});</script></body></html>',panel.webview.cspSource);
    });
  }
  async confirmCollectiveBatch(filename, session, writes, skipped=[],{expected=new Map(),summary='',affected=[]}={}) {
    const collect=()=>writes.map(([destination,bytes])=>{
      const absolute=path.resolve(destination), oldHash=expected.get(absolute)||'';
      let observed;
      try{observed=fs.lstatSync(absolute);}catch(error){if(error.code!=='ENOENT')throw error;}
      if((observed&&!oldHash)||oldHash&&(!observed?.isFile()||hash(fs.readFileSync(absolute))!==oldHash)){
        throw Error('A reviewed destination changed or is occupied: '+absolute);
      }
      return {destination:absolute,bytes:bytes.length,byteHash:hash(bytes),oldHash};
    });
    const binding=state=>hash(Buffer.from(JSON.stringify({
      sources:this.collectiveEvidenceKey(state),projection:this.templateProjectionBinding(state)
    })));
    const prepared=collect(),before=binding(session),lines=prepared.map(row=>(row.oldHash?'Replace ':'Create ')+row.destination+' · '+row.bytes+' bytes'+(row.oldHash?' · prior SHA-256 '+row.oldHash:''));
    const total=prepared.reduce((sum,row)=>sum+row.bytes,0), skippedLines=skipped.map(row=>row.name+' · '+row.reason);
    const counts=[summary,prepared.length+' files · '+total+' bytes · '+prepared.filter(row=>row.oldHash).length+' reviewed replacements',skipped.length+' sources skipped'].filter(Boolean);
    const visibleLines = affected.map(row=>row.name+' · '+row.reason);
    if (visibleLines.length) counts.push(visibleLines.length+' images with visible background');
    const expanded=lines.length>60||skippedLines.length>20||visibleLines.length>20;
    if(expanded&&!await this.showCompleteBatchReview([...counts,...(visibleLines.length?['','Visible index 0 pixels',...visibleLines]:[]),'','Destinations',...lines,'','Skipped sources',...skippedLines]))return null;
    const accepted=await vscode.window.showWarningMessage('Export the reviewed copy batch?',{modal:true,
      detail:[...counts,...(expanded?['All destinations, effects and skips are listed in the batch review.']:[...visibleLines,...skippedLines,...lines])].join('\n')},'Export batch');
    if(accepted!=='Export batch')return null;
    const observed=paletteWorkspaceService().assertSourceApplicable(filename);
    if(binding(observed)!==before||JSON.stringify(collect())!==JSON.stringify(prepared))throw Error('The source or review output changed during confirmation. Prepare a fresh batch.');
    return prepared;
  }
  writeCollectiveBatch(filename, writes, prepared, label) {
    const oldHashes=Object.fromEntries(prepared.filter(row=>row.oldHash).map(row=>[row.destination,row.oldHash]));
    transactionalWriteSet(fs,writes,mutationOptions(filename,label,{allowExisting:target=>Object.hasOwn(oldHashes,target),expectedHashes:oldHashes,journal:false,backup:Object.keys(oldHashes).length>0,exclusiveNew:true,recheckOnInstall:true}));
    for(const row of prepared)if(hash(fs.readFileSync(row.destination))!==row.byteHash){
      const error=Error('The batch was published but could not verify '+row.destination);error.committed=true;throw error;
    }
  }
  async runCollectiveIntake(title, run) {
    const execute=async(progress,token)=>{
      const abort=new AbortController(), cancellation=token?.onCancellationRequested?.(()=>abort.abort());
      if(token?.isCancellationRequested)abort.abort();
      try {
        const result=await run({signal:abort.signal,onProgress:event=>progress?.report?.({
          message:event.phase+' '+event.completed+(event.total?' / '+event.total:'')})});
        return abort.signal.aborted?null:result;
      } catch(error) {
        if(abort.signal.aborted||error.name==='AbortError'||error.code==='ABORT_ERR')return null;
        throw error;
      } finally { cancellation?.dispose?.(); }
    };
    return typeof vscode.window.withProgress==='function'?
      vscode.window.withProgress({title,location:vscode.ProgressLocation?.Notification??15,cancellable:true},execute):execute();
  }
  async chooseCollectiveFiles(folder = false, panel = null, prior = [], startPanel = null) { if (folder) { const picked=await vscode.window.showOpenDialog({title:'Choose a folder containing PNG source images',canSelectFiles:false,canSelectFolders:true,canSelectMany:false});if(!picked?.[0])return null;const root=path.resolve(picked[0].fsPath),collective=await this.runCollectiveIntake('Scan PNG folder',options=>collectiveIntake.scanFolderAsync(root,options));return collective?{collective,root}:null; }
    const filters=panel || startPanel ? {'Source images':['png','psd','gif']} : {'PNG images':['png']};
    const picked=await vscode.window.showOpenDialog({title:'Choose source images',canSelectFiles:true,canSelectFolders:false,canSelectMany:true,filters});
    if(!picked?.length)return null;
    let paths=picked.map(item=>item.fsPath),receipts=[],adoption;
    if(paths.some(p=>/\.(gif|psd)$/i.test(p))){
      if(vscode.workspace.isTrusted===false)throw new Error('PSD and GIF decoding requires a trusted workspace. PNG files remain available.');
      if(!panel && startPanel)panel=await startPanel();
      if(!panel)return null;
      const storage=this.context.globalStorageUri?.fsPath;
      if(!storage)throw new Error('No Workshop storage is available. Reopen this workspace.');
      const result=await sourceBridge.choose(panel,m=>panel.webview.postMessage(m),paths,path.join(storage,'template-sources'),prior);
      if(!result)return null;
      ({paths,receipts,adoption}=result);
    }
    let accepted=false;
    try{
    const collective=await this.runCollectiveIntake('Inspect source images',options=>collectiveIntake.readCollectivePathsAsync(paths,options));
    if(!collective)return null;
    const hashes=new Map(collective.evidence.map(r=>[r.filename,r.byteHash]));
    for(const receipt of receipts)for(const item of receipt.selected)
      if(hashes.get(item.filename)!==item.byteHash)throw new Error('Source changed while importing. Please select it again.');
    await adoption?.verify();
    accepted=true;
    return {collective,root:null,receipts,adoption};
    }finally{if(!accepted)await adoption?.releaseExcept()}
  }
  async choosePaletteImageSession() { const picked=await vscode.window.showOpenDialog({title:'Load IKEMaker image session',canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{'IKEMaker image session':['json']}});if(!picked?.[0])return null;const filename=path.resolve(picked[0].fsPath),loaded=imageSessionCache.parseImageSessionDocument(fs.readFileSync(filename));return{filename,loaded}; }
  restorePaletteImageSession(filename,panel,sessionFile,loaded,{organizer={}}={}) { require('./home_recent').note(sessionFile,'image_session'); const service=paletteWorkspaceService(),current=service.sourceSnapshot(filename),savedCollective=loaded.workspace?.collective||{},collectiveState={...this.collectivePatch(current,loaded.collective,false),...savedCollective,generation:Number(current.collective?.generation||0)+1,inventoryHash:loaded.collective.inventoryHash,colorIds:loaded.collective.entries.map(item=>item.colorId),regionExclusionReview:null,regionContinuationWarning:null},promoted=service.promoteCollective(filename,loaded.collective.evidence,collectiveState),next=service.mutateSource(filename,{organizer:{...promoted.organizer,...(loaded.workspace?.organizer||{}),...organizer,imageSession:{filename:path.resolve(sessionFile),manifestHash:loaded.manifestHash,createdAt:loaded.createdAt}}});this.retainCollective(next,loaded.collective);
    // Loading a session replaces the view, even if Close reused its revision.
    this.collectivePosts.delete(panel);
    this.templateLayoutPosts.delete(panel);
    this.postCollective(panel,next,0);panel.webview.postMessage({type:'paletteImageSessionProgress',message:`Restored ${loaded.collective.imageCount} cached images without decoding the PNG folder again. The template canvas will prepare only when opened.`});return next; }
  async chooseImageCleanFiles(folder=false){
    const picked=await vscode.window.showOpenDialog({title:folder?'Choose one image folder for Image Clean':'Choose images for Image Clean',canSelectFiles:!folder,canSelectFolders:folder,canSelectMany:!folder,filters:folder?undefined:{'IKEMaker images':['png','bmp','gif','jpeg','jpg','pcx','psd','tga','webp']}});if(!picked?.length)return null;
    const allowed=new Set(['.png','.bmp','.gif','.jpeg','.jpg','.pcx','.psd','.tga','.webp']),paths=folder?fs.readdirSync(path.resolve(picked[0].fsPath),{withFileTypes:true}).filter(item=>item.isFile()&&allowed.has(path.extname(item.name).toLowerCase())).slice(0,1500).map(item=>path.join(path.resolve(picked[0].fsPath),item.name)):picked.map(item=>path.resolve(item.fsPath));if(!paths.length)throw new Error('The selected folder contains no supported image files.');const repair=[];for(const filename of paths){const extension=path.extname(filename).toLowerCase();if(extension!=='.png'){repair.push({filename,reason:`${extension.slice(1).toUpperCase()} must be converted to an indexed working copy first.`});continue}try{const decoded=readIndexedPng(fs.readFileSync(filename));if(decoded.entries>256)repair.push({filename,reason:'The indexed image contains more than 256 palette entries.'})}catch(error){repair.push({filename,reason:`This PNG is not a valid indexed 256-color working copy: ${error.message}`})}}
    if(repair.length)return{paths,repair,collective:null};return{paths,repair:[],collective:collectiveIntake.readCollectivePaths(paths)};
  }
  // Opens a saved image session on its own: the images, canvas and choices that were saved, with no SFF needed.
  async resumeImageSession(uri) {
    const chosen = uri?.fsPath ? { filename: path.resolve(uri.fsPath), loaded: imageSessionCache.parseImageSessionDocument(fs.readFileSync(uri.fsPath)) } : await this.choosePaletteImageSession();
    if (!chosen) return;
    const evidence = chosen.loaded.collective.evidence, seed = evidence[0]?.filename;
    if (!seed) throw new Error('The saved image session contains no source images.');
    if (!await this.claimImageSeed(seed, evidence)) return;
    const panel = await this.openSourceWorkspace(vscode.Uri.file(seed), { section: 'template', origin: { surface: 'standalone-palette-template' } });
    if (!panel) return;
    this.restorePaletteImageSession(seed, panel, chosen.filename, chosen.loaded);
    return panel;
  }
  async openStandaloneTemplateWorkspace(options = {}) {
    let folder = options.folder === true;
    if (options.folder === undefined) {
      const route = await vscode.window.showQuickPick([
        { label: 'Choose PNG, PSD or GIF images…', description: 'Build a template from explicit artwork without changing the open character.', folder: false },
        { label: 'Scan a folder of PNG images…', description: 'Review a folder as one standalone template source set.', folder: true }
      ], { title: 'Create Standalone Palette Template Image', placeHolder: 'Choose source artwork. The current character remains open and unchanged.' });
      if (!route) return;
      folder = route.folder;
    }
    let picker,chosen,adopted=[];
    try{
      chosen=await this.chooseCollectiveFiles(folder,null,[],async()=>{
        picker=await require('./palette_source_standalone').openSourcePickerPanel(vscode,await paletteWorkspaceColumn(options));
        return picker?.panel;
      });
      if(!chosen || picker?.closed)return;
      const receipts=chosen.receipts||[];
      // A new derived seed owns mixed batches without replacing an existing user's PNG draft.
      const seed=receipts[0]?.selected[0]?.filename || chosen.collective.evidence[0]?.filename;
      if(!seed)throw new Error('No artwork was selected.');
      if(!await this.claimImageSeed(seed,chosen.collective.evidence))return;
      const panel=await this.openSourceWorkspace(vscode.Uri.file(seed),{
        section:'template',origin:{surface:'standalone-palette-template'},
        ...(picker?{assetOpenMode:'new',sourcePicker:picker,sourceTitle:path.basename(receipts[0].source)}:{})
      });
      if(!panel)return;
      const service=paletteWorkspaceService(),sourceSession=service.sourceSnapshot(seed);
      const patch={...this.collectivePatch(sourceSession,chosen.collective,false,receipts),sourceReceipts:receipts};
      const next=service.promoteCollective(seed,chosen.collective.evidence,patch);
      adopted=chosen.collective.evidence.map(row=>row.filename);
      this.postCollective(panel,next);
      return panel;
    }finally{
      picker?.dispose();
      await chosen?.adoption?.releaseExcept(adopted);
    }

  }
  async handleSourceUnlocked(filename, panel, message = {}) {
    const service = paletteWorkspaceService();let action = message.action || message.type;
    if (action==='templateFillerSettings' && service.sourceSnapshot(filename).organizer?.templateBankDraft)
      action='templateBankPadding';
    if (['templateBankFilter','templateBankRecolor','templateBankUndoColor','templateBankOrder','templateBankCells','templateBankMove','templateBankPadding','templateBankRelocate'].includes(action)) {
      const next = await require('./palette_cs_bank_actions').bankAction({
        service, filename, window:vscode.window, action, slot:message.slot, by:message.by, change:message.change,
        paddingSettings:(session,collective)=>{
          if (typeof message.enabled!=='boolean' || (message.enabled && !/^#[0-9a-f]{6}$/i.test(message.color)))
            throw Error('Choose an opaque padding color.');
          const fillerColorId = message.enabled ? [1,3,5].map(i=>parseInt(message.color.slice(i,i+2),16)).concat(255).join(',') : '';
          return templateSwatchGroups.normalize({enabled:false,...session.organizer.templateSwatches,
            fillerEnabled:message.enabled,fillerColorId},retainedTemplateColors(collective,session.collective).map(c=>c.colorId));
        },
        layoutFor:(session,collective)=>{
          const {prepared,swatches}=this.templateLayoutSources(session,collective);
          const images=prepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height}));
          const layout=imageTemplateLayout.normalize(session.organizer.templateImageLayout||{},images);
          if (action==='templateBankMove' && (message.layoutHash!==layout.layoutHash || message.projectionHash!==this.templateProjectionBinding(session)))
            throw Error('The canvas changed. Move the group again on the refreshed canvas.');
          return {items:layout.items,settings:swatches.settings};
        },
        revision:message.revision, getCollective:session => this.collectiveFromSession(session)
      });
      if (next) {
        if (action==='templateBankMove') panel.webview.postMessage({type:'paletteTemplateSessionState',session:next});
        else this.postCollective(panel,next);
        if (action==='templateBankCells' || action==='templateBankPadding' || action==='templateBankRelocate' || next.organizer.templateBankDraft?.showCells)
          this.postTemplateLayout(panel,next,{force:true});
      }
      return true;
    }
    if (action === 'templateSeparateSprites') {
      const next = await require('./palette_cs_bank_draft').reviewSelection({
        service, filename, window: vscode.window, getCollective: session => this.collectiveFromSession(session)
      });
      if (next) this.postCollective(panel, next);
      return true;
    }
    if (action === 'templateUndoBank') {
      const session = service.sourceSnapshot(filename);
      if (!session.organizer?.templateBankDraft) throw Error('There is no sprite bank to undo.');
      const next = service.updateSource(filename, session.revision, {organizer:{templateBankDraft:null,templateBankFilter:null}});
      this.postCollective(panel, next);
      if (session.organizer.templateBankDraft.showCells) this.postTemplateLayout(panel,next,{force:true});
      return true;
    }
    if (action !== 'templateSaveBankSheet' &&
        /^(templateSave|templateAddPalette|templateExport|templateContinue|templateFinalize|savePaletteImageSession)/.test(action) &&
        (service.sourceSnapshot(filename).organizer?.templateBankDraft || service.sourceSnapshot(filename).organizer?.templateSource?.exactBankOnly))
      throw Error('This action would lose sprite bank indexes. Use the indexed bank sheet or start a separate standard template.');
    if(action==='templateFloatCanvas')return this.openTemplateCompanion(filename,panel);
    if(action==='savePaletteImageSession'){
      const saved=await this.saveImageSession(filename);if(saved)void vscode.window.showInformationMessage(`Saved a fast-reload IKEMaker image session for ${saved.imageCount} images: ${saved.output}`);return true;
    }
    if(action==='templateCloseSession'){await this.closeTemplateSession(filename,panel,message.scratch===true);return true}
    if(action==='loadPaletteImageSession'){
      const chosen=await this.choosePaletteImageSession();if(!chosen)return true;await panel.webview.postMessage({type:'paletteImageSessionProgress',message:'Validating the saved image session and restoring its decoded image cache…',restoring:true});this.restorePaletteImageSession(filename,panel,chosen.filename,chosen.loaded);return true;
    }
    if(action==='templateAddSffSpriteToCanvas'){
      let sourceSession=service.assertSourceApplicableQuiet(filename),source=sourceSession.organizer?.templateSource?.sff,physicalIndex=Math.trunc(Number(message.physicalIndex)),sourceSff=path.resolve(String(message.sourceSff||'')),record=source?.records?.find(item=>Number(item.physicalIndex)===physicalIndex),collective=this.collectiveFromSession(sourceSession),image=record?collective.images.find(item=>path.resolve(String(item.filename||''))===path.resolve(record.filename)):null;
      if(!image){const allowedSff=path.resolve(String(sourceSession.context.origin?.targetSff||source?.filename||''));if(!allowedSff||allowedSff!==sourceSff)throw new Error('The dragged sprite belongs to a different SFF than this Palette Workshop.');const archive=readSff(sourceSff),sprite=archive.sprites[physicalIndex];if(!sprite)throw new Error('The dragged sprite is no longer available in the source SFF.');const storage=path.resolve(this.context?.globalStorageUri?.fsPath||path.join(path.dirname(sourceSff),'.ikemaker-cache')),root=path.join(storage,'palette-template-browser-drop',hash(archive.buffer).slice(0,16)),output=path.join(root,`p${String(sprite.index).padStart(6,'0')}_g${sprite.group}_i${sprite.number}.png`);if(!fs.existsSync(output)){fs.mkdirSync(root,{recursive:true});transactionalWrite(fs,output,spritePng(archive,sprite,null,[5,8].includes(Number(sprite.colorDepth))),mutationOptions(sourceSff,'palette-template-browser-drop',{allowExisting:false,journal:false,backup:false}))}const combined=collectiveIntake.readCollectivePaths([...sourceSession.sources.map(item=>item.filename),output]),patch=this.collectivePatch(sourceSession,combined,true);sourceSession=service.promoteCollectiveQuiet(filename,combined.evidence,patch);record={filename:output,physicalIndex:sprite.index,group:sprite.group,number:sprite.number,axisX:sprite.axisX,axisY:sprite.axisY,palettePhysicalIndex:sprite.paletteIndex,indexed:[5,8].includes(Number(sprite.colorDepth)),colorDepth:sprite.colorDepth};const prior=source?.records||[],nextSource={filename:sourceSff,byteHash:hash(archive.buffer),records:[...prior.filter(item=>Number(item.physicalIndex)!==physicalIndex),record]};sourceSession=service.mutateSourceQuiet(filename,{organizer:{...sourceSession.organizer,templateSource:{...(sourceSession.organizer?.templateSource||{}),sff:nextSource}}});collective=this.collectiveFromSession(sourceSession);image=collective.images.find(item=>path.resolve(String(item.filename||''))===output)}
      if(!image)throw new Error('The dragged SFF sprite could not be added to this template intake.');message={...message,imageId:image.imageId};action='templateAddImageToCanvas';
    }
    if(action==='createScratch'){await vscode.commands.executeCommand('ikemen.palette.createScratch');return true}
    if(action==='openWorkspace'){await vscode.commands.executeCommand('ikemen.palette.openWorkspace');return true}
    if(action==='imageCleanChooseImages'||action==='imageCleanScanFolder'){
      const chosen=await this.chooseImageCleanFiles(action==='imageCleanScanFolder');if(!chosen)return true;const current=service.assertSourceApplicable(filename),targetSff=path.resolve(String(current.context.origin?.targetSff||''));
      if(chosen.repair.length){const detail=chosen.repair.slice(0,20).map(item=>`${path.basename(item.filename)} — ${item.reason}`).join('\n')+(chosen.repair.length>20?'\n…':'')+'\n\nImage Clean itself accepts only indexed working copies with at most 256 colors. Originals stay unchanged.';const answer=await vscode.window.showWarningMessage('Some selected images need repair/indexing before Image Clean.',{modal:true,detail},targetSff&&fs.existsSync(targetSff)?'Open Repair Path':'OK');if(answer==='Open Repair Path')await vscode.commands.executeCommand('sff.openCreator',vscode.Uri.file(targetSff),{imageCleanRepairSources:chosen.paths,refreshDraft:true});return true}
      const seed=chosen.collective.evidence[0]?.filename;if(!seed)return true;if(!await this.claimImageSeed(seed,chosen.collective.evidence,targetSff&&fs.existsSync(targetSff)?targetSff:''))return true;const cleanPanel=await this.openSourceWorkspace(vscode.Uri.file(seed),{section:'manual-reduction',origin:{surface:'palette-image-clean',targetSff:targetSff&&fs.existsSync(targetSff)?targetSff:''}}),sourceSession=service.sourceSnapshot(seed),patch=this.collectivePatch(sourceSession,chosen.collective,false),next=service.promoteCollective(seed,chosen.collective.evidence,patch);if(cleanPanel)this.postCollective(cleanPanel,next);return true;
    }
    if(action==='templateScanIndexedFolder'){
      const chosen=await this.chooseIndexedTemplateFolder();if(!chosen)return true;const seed=chosen.collective.evidence[0]?.filename;if(!seed)return true;const current=service.sourceSnapshot(filename),targetSff=path.resolve(String(current.context.origin?.targetSff||''));if(targetSff&&fs.existsSync(targetSff)){const targetState=this.targets.get(targetSff.toLowerCase());if(targetState)return this.activateInlineTemplate(targetState,chosen)}if(!await this.claimImageSeed(seed,chosen.collective.evidence))return true;const templatePanel=await this.openSourceWorkspace(vscode.Uri.file(seed),{section:'template',origin:{surface:'pre-indexed-template-folder',sourceKind:'indexed-folder'}}),sourceSession=service.sourceSnapshot(seed),patch=this.collectivePatch(sourceSession,chosen.collective,false),promoted=service.promoteCollective(seed,chosen.collective.evidence,patch),next=service.mutateSource(seed,{organizer:{...promoted.organizer,templateSource:{kind:'indexed-folder',indexed:true,root:chosen.root}}});if(templatePanel)this.postCollective(templatePanel,next);return true;
    }
    if(action==='templateReturnToTarget'){
      const targetSff=path.resolve(String(service.assertSourceApplicable(filename).context.origin?.targetSff||''));
      if(!targetSff||!fs.existsSync(targetSff)||!/\.sff$/i.test(targetSff))throw new Error('The owning character Palette Workshop is no longer available.');
      await this.openTargetWorkspace(vscode.Uri.file(targetSff),{section:'template',origin:{surface:'palette-template-return'}});return true;
    }
    if(action==='templateReturnToOwner'){
      const session=service.assertSourceApplicable(filename),intake=session.organizer?.templateIntake,targetSff=path.resolve(String(session.context.origin?.targetSff||''));
      if(!intake||!['replacement-template','template-expansion'].includes(intake.purpose))throw new Error('This draft is not an isolated primary-template candidate.');
      if(!intake.source?.indexed)throw new Error('This submitted candidate is true color. Use “Choose Repaired Indexed Candidate…” in this intake workspace; canvas edits and review-sheet exports are not silently promoted.');
      if(!targetSff||!fs.existsSync(targetSff)||!/\.sff$/i.test(targetSff))throw new Error('The owning SFF is unavailable. Reopen the character Palette Workshop, then reopen this candidate from its primary-template intake action.');
      const candidate=fileEvidence(intake.source.filename,true);if(candidate.byteHash!==intake.source.byteHash||candidate.byteLength!==intake.source.byteLength)throw new Error('The submitted template candidate changed after intake. Review the current file again before returning to the primary template.');
      await this.openTargetWorkspace(vscode.Uri.file(targetSff),{section:'palette-family',origin:{surface:'palette-template-intake',candidate:{purpose:intake.purpose,filename:candidate.filename,byteHash:candidate.byteHash,byteLength:candidate.byteLength,indexed:Boolean(intake.source.indexed)}}});return true;
    }
    if(action==='templateChooseRepairedCandidate'){
      const session=service.assertSourceApplicable(filename),intake=session.organizer?.templateIntake,targetSff=path.resolve(String(session.context.origin?.targetSff||''));
      if(!intake||!['replacement-template','template-expansion'].includes(intake.purpose))throw new Error('This action requires an isolated primary-template candidate.');
      if(!targetSff||!fs.existsSync(targetSff)||!/\.sff$/i.test(targetSff))throw new Error('The owning SFF is unavailable. Reopen the character Palette Workshop before choosing the repaired candidate.');
      const retainedOrigin=session.organizer?.templateRepairOrigin,repairOrigin=retainedOrigin?.filename&&retainedOrigin?.byteHash?{filename:path.resolve(retainedOrigin.filename),byteHash:String(retainedOrigin.byteHash),byteLength:Number(retainedOrigin.byteLength)}:{filename:path.resolve(intake.source.filename),byteHash:String(intake.source.byteHash),byteLength:Number(intake.source.byteLength)};
      const reviewedOwner={targetSff,purpose:intake.purpose,filename:path.resolve(intake.source.filename),byteHash:String(intake.source.byteHash||''),byteLength:Number(intake.source.byteLength)||0};
      const picked=await vscode.window.showOpenDialog({title:'Choose the repaired indexed template candidate',canSelectMany:false,canSelectFiles:true,canSelectFolders:false,filters:{'Indexed PNG candidate':['png']}});if(!picked?.[0])return true;
      const freshSession=service.assertSourceApplicable(filename),freshIntake=freshSession.organizer?.templateIntake,freshTarget=path.resolve(String(freshSession.context.origin?.targetSff||''));if(!freshIntake||freshTarget!==reviewedOwner.targetSff||freshIntake.purpose!==reviewedOwner.purpose||path.resolve(String(freshIntake.source?.filename||''))!==reviewedOwner.filename||String(freshIntake.source?.byteHash||'')!==reviewedOwner.byteHash||Number(freshIntake.source?.byteLength)!==reviewedOwner.byteLength)throw new Error('The template candidate or owning SFF changed while the repaired file picker was open. Review the current intake and choose the repaired candidate again.');
      const repairedFilename=path.resolve(picked[0].fsPath),bytes=fs.readFileSync(repairedFilename),begun=templateIntake.begin({filename:repairedFilename,bytes,purpose:intake.purpose,primary:intake.primary||undefined});
      if(!begun.source.indexed)throw new Error('The chosen repaired candidate is still true color. Choose a genuinely indexed PNG; the original submission and primary template remain unchanged.');
      const decision=intake.purpose==='template-expansion'?'review-expanded-candidate':'review-candidate',reviewed=templateIntake.decide(begun,decision),collective=collectiveIntake.readCollectivePaths([repairedFilename]),surface=intake.purpose==='template-expansion'?'palette-template-expansion-candidate':'palette-template-replacement-candidate',repairedPanel=await this.openSourceWorkspace(vscode.Uri.file(repairedFilename),{section:'template',origin:{surface,targetSff,repairOf:repairOrigin},returnContext:freshSession.context.returnContext||null});
      if(!repairedPanel)return true;
      const repairedSession=service.sourceSnapshot(repairedFilename),patch=this.collectivePatch(repairedSession,collective,false);service.promoteCollective(repairedFilename,collective.evidence,patch);const next=service.mutateSource(repairedFilename,{organizer:{...repairedSession.organizer,templateIntake:reviewed,templateEditMode:false,templateEditAuthority:null,templateRepairOrigin:repairOrigin}});this.postCollective(repairedPanel,next);return true;
    }
    if(action==='templateEditExisting'){
      const picked=await vscode.window.showOpenDialog({title:'Edit an existing flat indexed image template',canSelectMany:false,canSelectFiles:true,canSelectFolders:false,filters:{'Indexed PNG template':['png']}});if(!picked?.[0])return true;
      const templateFilename=path.resolve(picked[0].fsPath),authority=familyTemplate.loadAuthority(templateFilename),collective=collectiveIntake.readCollectivePaths([templateFilename]),editPanel=await this.openSourceWorkspace(vscode.Uri.file(templateFilename),{section:'template',origin:{surface:'palette-template-edit'}}),sourceSession=service.sourceSnapshot(templateFilename),patch=this.collectivePatch(sourceSession,collective,false);service.promoteCollective(templateFilename,collective.evidence,patch);const next=service.mutateSource(templateFilename,{organizer:{...sourceSession.organizer,templateEditAuthority:authority,templateEditMode:true}});if(editPanel)this.postCollective(editPanel,next);return true;
    }
    if(action==='templateLoadPalette'){
      const picked=await vscode.window.showOpenDialog({title:'Load optional palette index reference',canSelectMany:false,canSelectFiles:true,canSelectFolders:false,filters:{'ACT or indexed PNG palette':['act','png']}});if(!picked?.[0])return true;
      const paletteFilename=path.resolve(picked[0].fsPath),order=/\.act$/i.test(paletteFilename)?await actOrder(filename,'Optional template palette order'):INDEX_ORDER;if(!order)return true;
      const bytes=fs.readFileSync(paletteFilename),colors=colorsFromFile(paletteFilename,order),session=service.sourceSnapshot(filename);
      const next=service.mutateSource(filename,{organizer:{...session.organizer,templatePaletteAuthority:{filename:paletteFilename,byteHash:hash(bytes),byteLength:bytes.length,colorCount:colors.length,colors,tableOrder:order}}});
      if(next.context.kind==='collective-source')this.postTemplateLayout(panel,next,{force:true});
      return true;
    }
    // Palette only keeps the template image it was started from. Going back restores the image and its groups, and keeps the palette.
    if(action==='templateLeavePaletteOnly'){
      const session=service.assertSourceApplicable(filename),now=session.organizer?.templatePaletteOnly;if(!now)return true;
      const collective=this.collectiveFromSession(session),colors=retainedTemplateColors(collective,session.collective).map(item=>item.colorId),image=now.image||{};
      const next=service.mutateSource(filename,{organizer:{...session.organizer,templatePaletteOnly:null,templatePaletteKept:{mode:now.mode,swatches:session.organizer.templateSwatches},templateImageLayout:image.layout||null,templateSwatches:image.swatches?templateSwatchGroups.normalize(image.swatches,colors):session.organizer.templateSwatches,templateFinalizedOutput:null}});
      panel.webview.postMessage({type:'paletteTemplatePaletteOnlyLeft',session:next,hasImage:Boolean(image.layout)});this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if(action==='templateStartPaletteOnly'){
      const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),kept=message.mode==='kept'?session.organizer?.templatePaletteKept:null,mode=kept?kept.mode:message.mode==='quick'?'quick':'manual',settings=kept?templateSwatchGroups.normalize(kept.swatches,retainedTemplateColors(collective,session.collective).map(item=>item.colorId)):paletteOnlySettings(session,collective,mode),image=session.organizer?.templatePaletteOnly?session.organizer.templatePaletteOnly.image||null:{layout:session.organizer?.templateImageLayout||null,swatches:session.organizer?.templateSwatches||null},next=service.mutateSource(filename,{organizer:{...session.organizer,templatePaletteOnly:{mode,colorZero:String(session.collective?.cleanupFillColorId||session.organizer?.templateDisplay?.backgroundColorId||''),inventoryHash:collective.inventoryHash,image},templateSwatches:settings,templateImageLayout:null,templateFinalizedOutput:null}});this.postTemplateLayout(panel,next,{force:true});panel.webview.postMessage({type:'paletteTemplateSessionState',session:next});panel.webview.postMessage({type:'paletteTemplatePaletteOnlyStarted',mode,count:settings.retainedColorCount,order:mode==='quick'?'light-to-dark':'manual'});return true;
    }
    if (action === 'setTemplateSourceContribution') {
      const session = service.assertSourceApplicableQuiet(filename);
      const inventory = this.collectiveFromSession(session);
      if (message.inventoryHash !== inventory.inventoryHash || !inventory.images.some(image=>image.imageId === message.imageId)) {
        throw new Error('This source inventory has changed. Choose the sprite again.');
      }
      const hidden = new Set(session.collective.hiddenIntakeImageIds || []);
      if (message.hidden) hidden.add(message.imageId);
      else hidden.delete(message.imageId);
      const next = service.mutateSource(filename,{collective:{hiddenIntakeImageIds:[...hidden],activeColorId:''}});
      this.postTemplateLayout(panel,next,{force:true});
      this.postCollective(panel,next,message.page);
      return true;
    }
    if(action==='templateAutoSelect'||action==='templateUseCurrentSelection'){
      await panel.webview.postMessage({type:'paletteTemplateCreateProgress',phase:'selecting',message:'Selecting representative sprites and checking retained-color coverage…'});await new Promise(resolve=>setImmediate(resolve));
      const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),selectionState={...session.collective,templateDisplay:session.organizer?.templateDisplay},selection=action==='templateAutoSelect'?templateShowcaseSelection(collective,selectionState,message.count,message.spacingPercent):(session.collective.selectedImageIds?.length?templateUniqueSelection(collective,selectionState,session.collective.selectedImageIds):templateShowcaseSelection(collective,selectionState,message.count)),fill=String(session.collective.cleanupFillColorId||''),rgba=fill.split(',').map(Number),linked=rgba.length===4&&rgba.every(value=>Number.isInteger(value)&&value>=0&&value<=255),canvasBackground=linked?'#'+rgba.slice(0,3).map(value=>value.toString(16).padStart(2,'0')).join(''):(session.organizer?.templateDisplay?.canvasBackground||'#222222'),templateDisplay=linked?{backgroundMode:'color',backgroundIndex:0,backgroundColorId:fill,canvasBackground,linkCanvasToTransparent:true}:{...(session.organizer?.templateDisplay||{backgroundMode:'index',backgroundIndex:0,backgroundColorId:'',canvasBackground}),linkCanvasToTransparent:false};
      await panel.webview.postMessage({type:'paletteTemplateCreateProgress',phase:'layers',message:`Preparing ${selection.selectedImageIds.length} transparent sprite layers and their initial 5-pixel-gap layout…`});await new Promise(resolve=>setImmediate(resolve));
      const next=service.mutateSource(filename,{collective:{selectedImageIds:selection.selectedImageIds,currentImageId:selection.selectedImageIds[0]||session.collective.currentImageId},organizer:{...session.organizer,templateDisplay,templatePaletteOnly:null,templateSwatches:{enabled:true,cellSize:12,gap:1,columns:16,groupGap:5},templateImageSelection:{inventoryHash:collective.inventoryHash,targetCount:selection.requestedCount,selectedCount:selection.finalCount||selection.selectedImageIds.length,selectedImageIds:selection.selectedImageIds,minimumCoverageCount:selection.minimumCoverageCount,missingColorIds:selection.missingColorIds,complete:selection.complete,duplicateOmittedCount:selection.duplicateOmittedCount,spacing:selection.spacing||null},templateImageLayout:null}});
      this.postTemplateLayout(panel,next,{force:true});await new Promise(resolve=>setImmediate(resolve));await panel.webview.postMessage({type:'paletteTemplateCreateProgress',phase:'contact',message:'Template canvas ready. Refreshing the source thumbnails without closing it…'});this.postCollective(panel,next,message.page);return true;
    }
    if(action==='templateExportCsSff'){await this.exportCsSffCandidate(filename);return true;}
    if(action==='templateGroupGapSettings'){
      const session=service.assertSourceApplicableQuiet(filename),collective=this.collectiveFromSession(session),colors=retainedTemplateColors(collective,session.collective).map(item=>item.colorId),settings=templateSwatchGroups.normalize({...session.organizer?.templateSwatches,groupGap:message.groupGap},colors),next=service.mutateSourceQuiet(filename,{organizer:{...session.organizer,templateSwatches:settings,templateFinalizedOutput:null}});panel.webview.postMessage({type:'paletteTemplateSessionState',session:next});this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if (action==='templateSwatchSettings') {
      const org=service.sourceSnapshot(filename).organizer;
      if (org?.templateBankDraft?.showCells && message.enabled!==false)
        throw Error('Hide bank swatches before using ordinary swatch layers. Your bank assignments are unchanged.');
      if (org?.templateBankDraft && ['fillerEnabled','fillerColor','fillerColorId'].some(key=>Object.hasOwn(message,key)))
        throw Error('Use Apply padding before updating the bank swatch settings.');
    }
    if(action==='templateSwatchSettings'){
      const session=service.assertSourceApplicableQuiet(filename),collective=this.collectiveFromSession(session),colors=retainedTemplateColors(collective,session.collective).map(item=>item.colorId),current=session.organizer?.templateSwatches||{},hex=/^#([0-9a-f]{6})$/i.exec(String(message.fillerColor||'')),fillerColorId=hex?[Number.parseInt(hex[1].slice(0,2),16),Number.parseInt(hex[1].slice(2,4),16),Number.parseInt(hex[1].slice(4,6),16),255].join(','):String(message.fillerColorId||current.fillerColorId||''),settings=templateSwatchGroups.normalize({enabled:message.enabled!==false,showLabels:message.showLabels!==false,cellSize:message.cellSize,gap:message.gap,columns:message.columns,groupGap:message.groupGap??current.groupGap??5,groups:message.groups,indexZeroAlpha:message.indexZeroAlpha??current.indexZeroAlpha,indexZeroRgb:Object.hasOwn(message,'indexZeroRgb')?message.indexZeroRgb:current.indexZeroRgb,fillerEnabled:message.fillerEnabled===true||current.fillerEnabled===true,fillerColorId},colors),organizer={...session.organizer,templateSwatches:settings,templateFinalizedOutput:null};this.checkBankPlacement({organizer},organizer.templateImageLayout);if(settings.groups.some(group=>group.order==='palette-index')){const reference=exactTemplateOrderPalette(session);for(const group of settings.groups.filter(row=>row.order==='palette-index'))templateSwatchGroups.orderColors(group.colorIds,group.order,reference.colors)}if(message.placement)organizer.templateIndexDraft={...(session.organizer?.templateIndexDraft?.inventoryHash===collective.inventoryHash?session.organizer.templateIndexDraft:{version:1,inventoryHash:collective.inventoryHash,transparentIndex:0,sourceMode:'rgba-until-indexed',truecolorAllowed:true}),...templateTablePlace.acceptPlacement(message.placement,settings.groups,settings.fillerEnabled)};else if(organizer.templateIndexDraft?.placed&&!organizer.templateIndexDraft.retainCompletedIndices&&organizer.templateIndexDraft.inventoryHash!==collective.inventoryHash)delete organizer.templateIndexDraft;
      if(organizer.templateIndexDraft?.inventoryHash===collective.inventoryHash){const planned=templateIndexedPalettePlan({...session,organizer},collective),fixed=new Set((organizer.templateIndexDraft.assigned||[]).map(item=>item.colorId)),earlier=new Set(organizer.templateIndexDraft.follows||[]);organizer.templateIndexDraft={...organizer.templateIndexDraft,transparentColorId:planned.fillId,...(organizer.templateIndexDraft.placed?{reservedIndexes:planned.reservedIndexes,follows:[...planned.indexByColorId.keys()].filter(colorId=>!fixed.has(colorId)||earlier.has(colorId))}:{}),assigned:[...planned.duplicateIndexes,...[...planned.indexByColorId.entries()].map(([colorId,index])=>({colorId,index}))],unassigned:planned.settings.unassignedColorIds.map(colorId=>({colorId,index:null})),fillerIndexes:planned.fillerIndexes,nextAvailableIndex:planned.nextIndex}}const next=service.mutateSourceQuiet(filename,{organizer});panel.webview.postMessage({type:'paletteTemplateSessionState',session:next});this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if(action==='templateFillerSettings'){
      const session=service.assertSourceApplicableQuiet(filename),collective=this.collectiveFromSession(session),colors=retainedTemplateColors(collective,session.collective).map(item=>item.colorId),hex=/^#([0-9a-f]{6})$/i.exec(String(message.color||''));if(message.enabled===true&&!hex)throw new Error('Choose an exact opaque padding color.');const fillerColorId=hex?[Number.parseInt(hex[1].slice(0,2),16),Number.parseInt(hex[1].slice(2,4),16),Number.parseInt(hex[1].slice(4,6),16),255].join(','):'',settings=templateSwatchGroups.normalize({...session.organizer?.templateSwatches,fillerEnabled:message.enabled===true,fillerColorId},colors),next=service.mutateSourceQuiet(filename,{organizer:{...session.organizer,templateSwatches:settings,templateFinalizedOutput:null}});panel.webview.postMessage({type:'paletteTemplateSessionState',session:next});this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if(action==='templateFillerDisplaySettings'){
      const session=service.assertSourceApplicableQuiet(filename),next=service.mutateSourceQuiet(filename,{organizer:{...session.organizer,templateFillerDisplay:{showFillerCells:message.showFillerCells!==false}}});panel.webview.postMessage({type:'paletteTemplateSessionState',session:next});this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if(action==='templateAnnotationColorSettings'){
      const session=service.assertSourceApplicableQuiet(filename),collective=this.collectiveFromSession(session),hex=/^#([0-9a-f]{6})$/i.exec(String(message.color||'')),annotationColorId=message.useDefault===true?'':hex?[Number.parseInt(hex[1].slice(0,2),16),Number.parseInt(hex[1].slice(2,4),16),Number.parseInt(hex[1].slice(4,6),16),255].join(','):null;if(annotationColorId===null)throw new Error('Choose an exact opaque text and separator color.');const templateDecorations={...(session.organizer?.templateDecorations||{})};if(annotationColorId)templateDecorations.annotationColorId=annotationColorId;else delete templateDecorations.annotationColorId;const next=service.mutateSourceQuiet(filename,{organizer:{...session.organizer,templateDecorations,templateFinalizedOutput:null}});panel.webview.postMessage({type:'paletteTemplateSessionState',session:next});this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if(action==='templateLoadSwatchSidecar'){
      const picked=await vscode.window.showOpenDialog({title:'Load IKEMaker template swatch setup',canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{'IKEMaker template setup':['json']}});if(!picked?.[0])return true;
      const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),saved=templateSwatchGroups.parseSidecar(fs.readFileSync(picked[0].fsPath)),exactInventory=!saved.inventoryHash||saved.inventoryHash===collective.inventoryHash;
      if(!exactInventory){const answer=await vscode.window.showWarningMessage('This swatch setup came from a different exact image inventory. Reuse matching colors and report the rest as missing?',{modal:true},'Reuse Matching Colors');if(answer!=='Reuse Matching Colors')return true}
      this.restoreTemplateSidecar(filename,panel,saved);return true;
    }
    if(action==='templateResumeLayeredPsd'){
      const picked=await vscode.window.showOpenDialog({title:'Resume an IKEMaker layered palette template PSD',canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{'Photoshop document':['psd']}});if(!picked?.[0])return true;
      const psdPath=path.resolve(picked[0].fsPath),sidecarPath=psdPath.replace(/\.psd$/i,'.ikemaker.json');if(!fs.existsSync(sidecarPath))throw new Error(`The layered PSD needs its sibling IKEMaker setup file: ${path.basename(sidecarPath)}. Keep both files together, or load the saved IKEMaker setup from the canvas controls.`);
      const psdBytes=fs.readFileSync(psdPath);if(psdBytes.length<6||psdBytes.subarray(0,4).toString('ascii')!=='8BPS'||psdBytes.readUInt16BE(4)!==1)throw new Error('The selected file is not a supported layered Photoshop PSD.');
      const saved=templateSwatchGroups.parseSidecar(fs.readFileSync(sidecarPath)),layered=saved.swatches?.layeredPsd;if(!layered)throw new Error('The sibling IKEMaker setup does not identify this as an exported layered template PSD.');if(saved.pngFilename&&path.basename(saved.pngFilename).toLowerCase()!==path.basename(psdPath).toLowerCase())throw new Error(`The sibling IKEMaker setup belongs to ${path.basename(saved.pngFilename)}, not ${path.basename(psdPath)}.`);if(layered&&typeof layered==='object'){if(layered.byteLength&&Number(layered.byteLength)!==psdBytes.length)throw new Error('The layered PSD changed after its IKEMaker setup was saved. Use the original paired PSD or load the setup directly.');if(layered.byteHash&&String(layered.byteHash)!==hash(psdBytes))throw new Error('The layered PSD no longer matches its IKEMaker setup. External pixel edits cannot yet be merged back into the original IKEMaker sprite layers.')}
      this.restoreTemplateSidecar(filename,panel,saved,{requireExactInventory:true});panel.webview.postMessage({type:'paletteTemplatePsdResumed',filename:path.basename(psdPath)});return true;
    }
    if(action==='templateDisplaySettings'){
      const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),mode=message.backgroundMode==='color'?'color':'index',index=Math.max(0,Math.min(255,Math.trunc(Number(message.backgroundIndex)||0))),colorId=String(message.backgroundColorId||''),canvasBackground=/^#[0-9a-f]{6}$/i.test(String(message.canvasBackground||''))?String(message.canvasBackground):'#222222';if(mode==='color'&&!collective.entries.some(item=>item.colorId===colorId))throw new Error('The selected exact background color is no longer part of the imported image batch. Choose a current color.');const next=service.mutateSource(filename,{organizer:{...session.organizer,templateDisplay:{backgroundMode:mode,backgroundIndex:index,backgroundColorId:colorId,canvasBackground,linkCanvasToTransparent:message.linkCanvasToTransparent===true}}});this.postCollective(panel,next,message.page);this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if(action==='templateBorderLineAdd'){
      const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),{prepared}=this.templateLayoutSources(session,collective),layout=imageTemplateLayout.normalize(session.organizer?.templateImageLayout||{},prepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height})));if(String(message.layoutHash||'')!==layout.layoutHash)throw new Error('The template canvas changed before the border line was added. Draw it again on the current canvas.');const point=(value,maximum,label)=>{const number=Math.round(Number(value)),overshoot=Math.max(64,Math.min(8192,maximum));if(!Number.isFinite(number)||number< -overshoot||number>maximum-1+overshoot)throw new Error(`${label} is beyond the separator drawing gutter.`);return number},model=templateDecorationModel(session,collective),groupId=String(model.groups[0]?.id||''),x1=point(message.x1,layout.canvas.width,'Border start X'),y1=point(message.y1,layout.canvas.height,'Border start Y'),x2=point(message.x2,layout.canvas.width,'Border end X'),y2=point(message.y2,layout.canvas.height,'Border end Y'),line={x1,y1,x2,y2,extendStart:message.extendStart===true||x1<0||y1<0||x1>=layout.canvas.width||y1>=layout.canvas.height,extendEnd:message.extendEnd===true||x2<0||y2<0||x2>=layout.canvas.width||y2>=layout.canvas.height,thickness:Math.max(1,Math.min(32,Math.trunc(Number(message.thickness)||1))),groupId},before=session.organizer?.templateDecorations?.lines||[],lines=[...before,line];if(lines.length>512)throw new Error('A template supports at most 512 manual border lines.');const next=service.mutateSource(filename,{organizer:{...session.organizer,templateDecorations:{...(session.organizer?.templateDecorations||{}),lines},templateDecorationHistory:templateDecorationHistoryPush(session,before,lines,'Draw separator line')}});this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if(action==='templateBorderLinesAdd'){
      const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),{prepared}=this.templateLayoutSources(session,collective),layout=imageTemplateLayout.normalize(session.organizer?.templateImageLayout||{},prepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height})));if(String(message.layoutHash||'')!==layout.layoutHash)throw new Error('The template canvas changed before the separator chain was added. Draw it again on the current canvas.');const point=(value,maximum,label)=>{const number=Math.round(Number(value)),overshoot=Math.max(64,Math.min(8192,maximum));if(!Number.isFinite(number)||number< -overshoot||number>maximum-1+overshoot)throw new Error(`${label} is beyond the separator drawing gutter.`);return number},model=templateDecorationModel(session,collective),groupId=String(model.groups[0]?.id||''),thickness=Math.max(1,Math.min(32,Math.trunc(Number(message.thickness)||1))),requested=Array.isArray(message.lines)?message.lines:[];if(!requested.length)throw new Error('Draw at least one separator segment before finishing the chain.');if(requested.length>512)throw new Error('A separator chain supports at most 512 segments.');const additions=requested.map((item,index)=>{const x1=point(item?.x1,layout.canvas.width,`Segment ${index+1} start X`),y1=point(item?.y1,layout.canvas.height,`Segment ${index+1} start Y`),x2=point(item?.x2,layout.canvas.width,`Segment ${index+1} end X`),y2=point(item?.y2,layout.canvas.height,`Segment ${index+1} end Y`),line={x1,y1,x2,y2,extendStart:item?.extendStart===true||x1<0||y1<0||x1>=layout.canvas.width||y1>=layout.canvas.height,extendEnd:item?.extendEnd===true||x2<0||y2<0||x2>=layout.canvas.width||y2>=layout.canvas.height,thickness,groupId};if(line.x1===line.x2&&line.y1===line.y2)throw new Error(`Segment ${index+1} has no length.`);return line}),before=session.organizer?.templateDecorations?.lines||[],lines=[...before,...additions];if(lines.length>512)throw new Error('A template supports at most 512 manual separator segments.');const next=service.mutateSource(filename,{organizer:{...session.organizer,templateDecorations:{...(session.organizer?.templateDecorations||{}),lines},templateDecorationHistory:templateDecorationHistoryPush(session,before,lines,`Draw separator chain (${additions.length} segments)`)}});this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if(action==='templateBorderLinesClear'){
      const session=service.assertSourceApplicable(filename),before=session.organizer?.templateDecorations?.lines||[];if(!before.length)return true;const next=service.mutateSource(filename,{organizer:{...session.organizer,templateDecorations:{...(session.organizer?.templateDecorations||{}),lines:[]},templateDecorationHistory:templateDecorationHistoryPush(session,before,[],'Clear separator lines')}});this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if(action==='templateBorderHistoryUndo'||action==='templateBorderHistoryRedo'){
      const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),{prepared}=this.templateLayoutSources(session,collective),layout=imageTemplateLayout.normalize(session.organizer?.templateImageLayout||{},prepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height})));if(String(message.layoutHash||'')!==layout.layoutHash)throw new Error('The template canvas changed before separator history could be applied. Review the current canvas and try again.');const step=templateDecorationHistoryStep(session,action.endsWith('Undo')?'undo':'redo'),next=service.mutateSource(filename,{organizer:{...session.organizer,templateDecorations:{...(session.organizer?.templateDecorations||{}),lines:step.lines},templateDecorationHistory:step.history,templateFinalizedOutput:null}});this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if(action==='templateFinalizeForOrdering'){
      const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),sources=this.templateLayoutSources(session,collective),finalized=finalizedTemplate(session,collective,sources);if(String(message.layoutHash||'')!==finalized.working.layoutHash)throw new Error('The working template changed before finalization. Review it and continue again.');if(!sources.swatches.settings.complete)throw new Error(`${sources.swatches.settings.unassignedColorIds.length} retained color(s) are still missing from named swatch groups.`);const filler=sources.swatches.settings.fillerEnabled?{enabled:true,colorId:sources.swatches.settings.fillerColorId,purpose:'named-group-separator',transparentIndex:false,indexPolicy:'allocate-unused-nonzero'}:null,next=service.mutateSource(filename,{organizer:{...session.organizer,templateFinalizedOutput:{inventoryHash:collective.inventoryHash,workingLayoutHash:finalized.working.layoutHash,layout:finalized.layout,decorations:finalized.decorations,canvasBackground:sources.display.canvasBackground,filler,finalization:finalizationSidecarRecord(finalized)}}});panel.webview.postMessage({type:'paletteTemplateFinalizedForOrdering',workingLayoutHash:finalized.working.layoutHash,finalizationHash:finalized.finalization.finalizationHash,padding:finalized.finalization.padding,canvas:finalized.layout.canvas});this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if(action==='templateLayoutRequest'){
      const current=service.assertSourceApplicable(filename),ready=await this.warmCollectiveProjection(filename,current);if(ready)this.postTemplateLayout(panel,ready);return true;
    }
    if(action==='templateRemoveImageFromCanvas'){
      const requestId=String(message.requestId||'template-remove'),imageId=String(message.imageId||'');
      try{
        if(!imageId||imageId.startsWith('ikemaker:'))throw new Error('Select an imported sprite layer to remove. Swatch layers are controlled by their group settings.');
        let session=service.assertSourceApplicableQuiet(filename),collective=this.collectiveFromSession(session),currentPrepared=this.templateLayoutSources(session,collective).prepared,currentImages=currentPrepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height})),currentLayout=imageTemplateLayout.normalize(session.organizer?.templateImageLayout||{},currentImages);
        if(String(message.layoutHash||'')!==currentLayout.layoutHash)throw new Error('The template canvas changed before this layer was removed. Select it again.');
        const sourceImage=collective.images.find(image=>image.imageId===imageId);if(!sourceImage)throw new Error('The selected sprite is no longer part of this reviewed intake.');
        const onlyColors=this.templateImageCoverage(session,collective).required.get(imageId)||[];
        if(onlyColors.length){const sample=onlyColors.slice(0,12).join(' · '),more=onlyColors.length>12?` · ${onlyColors.length-12} more`:'';const choice=await vscode.window.showWarningMessage(`Remove ${sourceImage.name} from the template? It is the only canvas image showing ${onlyColors.length} retained color${onlyColors.length===1?'':'s'}.`,{modal:true,detail:`Add a replacement image that shows these colors before deleting this one when possible. Missing colors: ${sample}${more}`},'Remove Anyway');if(choice!=='Remove Anyway'){panel.webview.postMessage({type:'paletteTemplateCanvasMutationResult',requestId,kind:'remove',ok:false,cancelled:true,message:'Removal cancelled.'});return true}session=service.assertSourceApplicableQuiet(filename);collective=this.collectiveFromSession(session);currentPrepared=this.templateLayoutSources(session,collective).prepared;currentImages=currentPrepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height}));currentLayout=imageTemplateLayout.normalize(session.organizer?.templateImageLayout||{},currentImages);if(String(message.layoutHash||'')!==currentLayout.layoutHash)throw new Error('The template canvas changed while the removal warning was open. Select the image again.')}
        const selected=new Set(session.collective.selectedImageIds||[]);selected.delete(imageId);const next=service.mutateSourceQuiet(filename,{collective:{selectedImageIds:[...selected]},organizer:{...session.organizer,templateImageLayout:{...currentLayout,items:currentLayout.items.filter(item=>item.imageId!==imageId)},templateFinalizedOutput:null}});
        panel.webview.postMessage({type:'paletteTemplateSessionState',session:next});this.postTemplateLayout(panel,next,{force:true,canvasMutationRequestId:requestId});panel.webview.postMessage({type:'paletteTemplateCanvasMutationResult',requestId,kind:'remove',ok:true,imageId});return true;
      }catch(error){panel.webview.postMessage({type:'paletteTemplateCanvasMutationResult',requestId,kind:'remove',ok:false,message:error.message});try{this.postTemplateLayout(panel,service.sourceSnapshot(filename),{force:true})}catch(_){}return true}
    }
    if(action==='templateAddImageToCanvas'){
      const requestId=String(message.requestId||'template-add');try{const session=service.assertSourceApplicableQuiet(filename),collective=this.collectiveFromSession(session),currentPrepared=this.templateLayoutSources(session,collective).prepared,currentImages=currentPrepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height})),currentLayout=imageTemplateLayout.normalize(session.organizer?.templateImageLayout||{},currentImages);if(String(message.layoutHash||'')!==currentLayout.layoutHash)throw new Error('The template canvas changed before this thumbnail was dropped. Drop it again on the refreshed canvas.');const id=String(message.imageId||''),known=collective.images.some(image=>image.imageId===id);if(!known)throw new Error('The dropped thumbnail is no longer part of this reviewed image intake.');const selected=new Set([...currentLayout.items.map(item=>item.imageId).filter(imageId=>!String(imageId).startsWith('ikemaker:')),id]),selectedSession={...session,collective:{...session.collective,selectedImageIds:[...selected],currentImageId:id},organizer:{...session.organizer,templateImageLayout:currentLayout}},prepared=this.templateLayoutSources(selectedSession,collective,{useSelected:true}).prepared,images=prepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height})),expanded=imageTemplateLayout.normalize(currentLayout,images),layout=imageTemplateLayout.move(expanded,expanded.layoutHash,id,{x:message.x,y:message.y},images);this.checkBankPlacement(session,layout);const next=service.mutateSourceQuiet(filename,{collective:selectedSession.collective,organizer:{...selectedSession.organizer,templateImageLayout:layout,templateFinalizedOutput:null}});panel.webview.postMessage({type:'paletteTemplateSessionState',session:next});this.postTemplateLayout(panel,next,{force:true,canvasMutationRequestId:requestId});panel.webview.postMessage({type:'paletteTemplateCanvasMutationResult',requestId,kind:'add',ok:true,imageId:id});return true}catch(error){panel.webview.postMessage({type:'paletteTemplateCanvasMutationResult',requestId,kind:'add',ok:false,message:error.message});try{this.postTemplateLayout(panel,service.sourceSnapshot(filename),{force:true})}catch(_){}return true}
    }
    if(action==='templatePlaceImage'){
      const requestId=String(message.requestId||'pointer-template-placement');
      try{
        const session=service.assertSourceApplicableQuiet(filename);if(session.context.kind!=='collective-source')throw new Error('Choose template source images before arranging the canvas.');
        const collective=this.collectiveFromSession(session),prepared=this.templateLayoutSources(session,collective).prepared,images=prepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height})),layout=imageTemplateLayout.move(session.organizer?.templateImageLayout||{},message.layoutHash,message.imageId,{x:message.x,y:message.y},images);
        this.checkBankPlacement(session,layout);
        const next=service.mutateSourceQuiet(filename,{organizer:{...session.organizer,templateImageLayout:layout,templateFinalizedOutput:null}});panel.webview.postMessage({type:'paletteTemplateSessionState',session:next});this.postTemplateLayout(panel,next,{force:true,placementRequestId:requestId});panel.webview.postMessage({type:'paletteTemplatePlacementResult',requestId,ok:true,layoutHash:layout.layoutHash});return true;
      }catch(error){panel.webview.postMessage({type:'paletteTemplatePlacementResult',requestId,ok:false,message:error.message});try{this.postTemplateLayout(panel,service.sourceSnapshot(filename),{force:true})}catch(_){/* The correlated failure already permits an explicit reload after wider source drift. */}return true}
    }
    if(action==='templateLayoutAssets'){
      const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),{prepared}=this.templateLayoutSources(session,collective),layout=imageTemplateLayout.normalize(session.organizer?.templateImageLayout||{},prepared.map(({image,sprite})=>({imageId:image.imageId,width:sprite.width,height:sprite.height})));if(String(message.layoutHash||'')!==layout.layoutHash)throw new Error('The template layout changed while its previews were loading.');const page=Math.max(0,Math.trunc(Number(message.page)||0)),pageSize=48,byId=new Map(prepared.map(item=>[item.image.imageId,item])),items=layout.items.slice(page*pageSize,(page+1)*pageSize).map(item=>{const entry=byId.get(item.imageId),sprite=entry.sprite;return{imageId:item.imageId,assetKey:hash(sprite.rgba)+':'+sprite.width+'x'+sprite.height,dataUri:`data:image/png;base64,${collectiveModel.encodeRgbaPng(sprite.width,sprite.height,sprite.rgba).toString('base64')}`}});panel.webview.postMessage({type:'paletteTemplateLayoutAssets',layoutHash:layout.layoutHash,page,pageCount:Math.ceil(layout.items.length/pageSize),items});return true;
    }
    if(action==='templateSavePaletteIndexedSprites'){await this.exportPaletteIndexedOutput(filename,{sffCandidate:false});return true}
    if(action==='templateSavePaletteSffCandidate'){await this.exportPaletteIndexedOutput(filename,{sffCandidate:true});return true}
    if(action==='templateAddPaletteToCurrentSff'){await this.exportPaletteIndexedOutput(filename,{addToCurrent:true});return true}
    if(action==='templateSavePreparedSprites'){
      const session=service.assertSourceApplicable(filename);if(session.context.kind!=='collective-source')throw new Error('Choose template source images before exporting processed sprites.');const collective=this.collectiveFromSession(session),all=await this.runCollectiveIntake('Prepare cleaned sprite copies',options=>readBatchSteps((function*(){const items=[];for(const item of preparedCollectiveSpriteSteps(session,collective)){items.push(item);yield null}return items})(),collective.images.length,options));if(!all)return true;const selected=message.scope==='modified'?all.filter(item=>item.modified):all;if(!selected.length)throw new Error('No imported sprite has a retained cleanup change to export.');const picked=await vscode.window.showOpenDialog({title:message.scope==='modified'?'Choose a new folder for modified/cleaned sprite copies':'Choose a new folder for all processed sprite copies',canSelectFiles:false,canSelectFolders:true,canSelectMany:false});if(!picked?.[0])return true;const root=path.resolve(picked[0].fsPath),used=new Set(),writes=await this.runCollectiveIntake('Encode reviewed sprite copies',options=>readBatchSteps((function*(){const outputs=[];for(const [index,item] of selected.entries()){let name=path.basename(item.image.name||item.image.filename||`sprite-${index+1}.png`,path.extname(item.image.name||item.image.filename||''))+'.png',candidate=name,suffix=2;while(used.has(candidate.toLowerCase())||fs.existsSync(path.join(root,candidate)))candidate=path.basename(name,'.png')+'-'+suffix+++'.png';used.add(candidate.toLowerCase());outputs.push([path.join(root,candidate),collectiveModel.encodeRgbaPng(item.prepared.width,item.prepared.height,item.prepared.rgba)]);yield null}return outputs})(),selected.length,options));if(!writes)return true;const skipped=message.scope==='modified'?all.filter(item=>!item.modified).map(item=>({name:item.image.name,reason:'no retained cleanup changes'})):[];const batch=await this.confirmCollectiveBatch(filename,session,writes,skipped);if(!batch)return true;this.writeCollectiveBatch(filename,writes,batch,'palette-template-processed-sprite-export');announceSaved(`Saved ${writes.length} ${message.scope==='modified'?'modified/cleaned':'processed'} sprite cop${writes.length===1?'y':'ies'}. Original images were not changed.`);return true;
    }
    if(action==='templateSaveMasterAndIndexedSprites'){
      const session=service.assertSourceApplicable(filename);if(session.context.kind!=='collective-source')throw new Error('Choose template source images before saving a master template.');if(!session.organizer?.templateFinalizedOutput)throw new Error('Continue to palette ordering and confirm the completed template image first.');const collective=this.collectiveFromSession(session),sources=this.templateLayoutSources(session,collective),finalized=finalizedTemplate(session,collective,sources),plan=templateIndexedPalettePlan(session,collective);if(!plan.settings.complete)throw new Error('Assign every retained color to a named swatch group before indexing sprites.');const picked=await vscode.window.showOpenDialog({title:'Choose a new folder for the master template, metadata, and indexed sprite copies',canSelectFiles:false,canSelectFolders:true,canSelectMany:false});if(!picked?.[0])return true;const root=path.resolve(picked[0].fsPath),base=path.basename(filename,path.extname(filename))||'palette-template',masterPng=templateSheet.compose(finalized.layout,sources.prepared,sources.display.canvasBackground,finalized.decorations),writes=[[path.join(root,base+'-master-template.png'),masterPng],[path.join(root,base+'-master-palette.act'),writeAct(plan.colors,INDEX_ORDER)]];const metadata={schema:'ikemaker.master-palette-template',version:1,createdAt:new Date().toISOString(),inventoryHash:collective.inventoryHash,template:{png:base+'-master-template.png',layoutHash:finalized.finalization.finalizationHash,padding:finalized.finalization.padding},palette:{act:base+'-master-palette.act',transparentIndex:0,colors:plan.colors,groups:plan.settings.groups,requestedGroupGap:plan.requestedGroupGap,effectiveGroupGap:plan.effectiveGroupGap,filler:plan.settings.fillerEnabled?{colorId:plan.settings.fillerColorId}:null},sprites:{count:collective.images.length,sourceFiles:collective.evidence.map(item=>item.filename)}};writes.push([path.join(root,base+'-master-palette.ikemaker.json'),Buffer.from(JSON.stringify(metadata,null,2)+'\n')]);const used=new Set();const ready=await this.runCollectiveIntake('Prepare master palette and indexed sprites',options=>readBatchSteps((function*(){let imageIndex=0;for(const item of preparedCollectiveSpriteSteps(session,collective)){const indices=Buffer.alloc(item.prepared.width*item.prepared.height);for(let pixel=0,at=0;pixel<indices.length;pixel++,at+=4){const id=collectiveModel.rgbaId(item.prepared.rgba.subarray(at,at+4));if(item.prepared.rgba[at+3]===0||id===plan.fillId)indices[pixel]=0;else{const mapped=plan.indexByColorId.get(id);if(!Number.isInteger(mapped))throw new Error(`The completed master palette does not contain color ${id} used by ${item.image.name}.`);indices[pixel]=mapped}}let name=path.basename(item.image.name||item.image.filename||`sprite-${imageIndex+1}.png`,path.extname(item.image.name||item.image.filename||''))+'-indexed.png',candidate=name,suffix=2;while(used.has(candidate.toLowerCase())||fs.existsSync(path.join(root,candidate)))candidate=path.basename(name,'.png')+'-'+suffix+++'.png';used.add(candidate.toLowerCase());writes.push([path.join(root,candidate),encodeIndexedPng(item.prepared,indices,plan.colors)]);imageIndex++;yield null}return true})(),collective.images.length,options));if(!ready)return true;const batch=await this.confirmCollectiveBatch(filename,session,writes);if(!batch)return true;this.writeCollectiveBatch(filename,writes,batch,'palette-template-master-indexed-export');announceSaved(`Saved the master template, IKEMaker palette metadata, and ${collective.images.length} indexed sprite copies. Original images were not changed.`);return true;
    }
    if(action==='templateSaveLayeredPsd'){
      const session=service.assertSourceApplicable(filename);
      if(session.context.kind!=='collective-source')throw new Error('Choose template source images before saving a layered PSD.');
      const collective=this.collectiveFromSession(session),sources=this.templateLayoutSources(session,collective),reviewed=finalizedTemplate(session,collective,sources);
      if(String(message.layoutHash||'')!==reviewed.working.layoutHash)throw new Error('The template layout changed before PSD export. Review the current canvas and try again.');
      const picked=await vscode.window.showSaveDialog({title:'Save layered palette template PSD',defaultUri:vscode.Uri.file(path.join(path.dirname(filename),`${path.basename(filename,path.extname(filename))}-palette-template.psd`)),filters:{'Photoshop document':['psd']}});
      if(!picked)return true;
      let output=path.resolve(picked.fsPath);if(!/\.psd$/i.test(output))output+='.psd';
      const sidecarOutput=output.replace(/\.psd$/i,'.ikemaker.json'),destinations=[output,sidecarOutput],observed=new Map(destinations.filter(target=>fs.existsSync(target)).map(target=>[path.resolve(target),hash(fs.readFileSync(target))]));
      const freshSession=service.assertSourceApplicable(filename),fresh=this.collectiveFromSession(freshSession),freshSources=this.templateLayoutSources(freshSession,fresh),finalized=finalizedTemplate(freshSession,fresh,freshSources);
      if(fresh.inventoryHash!==collective.inventoryHash||finalized.working.layoutHash!==reviewed.working.layoutHash)throw new Error('The imported images or layer placement changed while choosing the PSD filename. Review the canvas and save again.');
      const freshLayout=finalized.layout,decorations=finalized.decorations,pngBytes=templateSheet.compose(freshLayout,freshSources.prepared,freshSources.display.canvasBackground,decorations),composite=decodePng(pngBytes),layers=layeredTemplatePsdLayers(freshLayout,freshSources.prepared,decorations,freshSources.display.canvasBackground),psdBytes=encodeLayeredPsd({width:freshLayout.canvas.width,height:freshLayout.canvas.height,layers,compositeRgba:composite.rgba}),swatches=templateSwatchGroups.normalize(freshSession.organizer?.templateSwatches||{},retainedTemplateColors(fresh,freshSession.collective).map(item=>item.colorId)),sidecar=templateSwatchGroups.sidecar({inventoryHash:fresh.inventoryHash,pngFilename:path.basename(output),sourceFiles:fresh.evidence.map(item=>item.filename),display:freshSources.display,layout:finalized.working,swatches:{...swatches,decorations:finalized.workingDecorations,layeredPsd:{filename:path.basename(output),byteLength:psdBytes.length,byteHash:hash(psdBytes),layerOrder:'bottom-to-top'}},finalization:finalizationSidecarRecord(finalized)});
      const writes=[[output,psdBytes],[sidecarOutput,Buffer.from(JSON.stringify(sidecar,null,2)+'\n')]];
      const {summarizeTemplateExport,reviewText}=require('./palette_template_export_review');
      const summary=reviewText(summarizeTemplateExport({finalized,display:freshSources.display,settings:swatches,
        completion:{resetWorkshop:false},writes,dispositions:freshSession.collective.dispositions,inventoryHash:fresh.inventoryHash,overwriteCount:observed.size}));
      const batch=await this.confirmCollectiveBatch(filename,freshSession,writes,[],{expected:observed,summary});
      if(!batch)return true;
      this.writeCollectiveBatch(filename,writes,batch,'palette-template-layered-psd-export');
      announceSaved(`${observed.size?'Updated':'Saved'} layered palette template PSD and its IKEMaker setup with the opaque transparent-color preview as the bottom layer and a fresh 10-pixel content margin: ${output}`);
      return true;
    }
    if(action==='templateContinuePaletteEditing'){
      const session=service.assertSourceApplicable(filename);if(session.context.kind!=='collective-source')throw new Error('Choose template source images before continuing to palette indexing.');const collective=this.collectiveFromSession(session),sources=this.templateLayoutSources(session,collective),reviewed=finalizedTemplate(session,collective,sources);if(String(message.layoutHash||'')!==reviewed.working.layoutHash)throw new Error('The template layout changed before the palette-index draft could be retained. Review the canvas and try again.');const plan=templateIndexedPalettePlan(session,collective),assigned=[...plan.duplicateIndexes,...[...plan.indexByColorId.entries()].map(([colorId,index])=>({colorId,index}))],unassigned=plan.settings.unassignedColorIds.map(colorId=>({colorId,index:null})),next=service.mutateSource(filename,{context:{section:'template-index-editor'},organizer:{...session.organizer,templateIndexDraft:{version:1,inventoryHash:collective.inventoryHash,layoutHash:reviewed.working.layoutHash,transparentColorId:plan.fillId,transparentIndex:0,assigned,unassigned,...(session.organizer?.templateIndexDraft?.placed?{placed:true,follows:[],reservedIndexes:plan.reservedIndexes}:{}),fillerIndexes:plan.fillerIndexes,nextAvailableIndex:plan.nextIndex,sourceMode:'rgba-until-indexed',truecolorAllowed:true,retainCompletedIndices:true,alphaPolicy:'preserve-source-rgba-until-reviewed-indexing'}}});panel.webview.postMessage({type:'paletteTemplateContinueIndexEditing',assignedCount:assigned.length,unassignedCount:unassigned.length,nextAvailableIndex:plan.nextIndex,truecolorAllowed:true});this.postTemplateLayout(panel,next,{force:true});return true;
    }
    if (action === 'templateSaveBankSheet') {
      // The webview supplies only the layout receipt. All source and bank choices come from the host.
      const initial = service.assertExactSourceUnchanged(filename);
      if ((initial.organizer?.templateBankDraft?.showCells || message.bankRevision !== undefined) &&
          (message.bankRevision !== initial.organizer?.templateBankDraft?.revision || message.revision !== initial.revision))
        throw Error('The bank preview changed. Review the current swatches before exporting.');
      const current = () => {
        const session = service.sourceSnapshot(filename);
        if (session !== initial || session.revision !== initial.revision || !session.applyAllowed || session.stale)
          throw Error('Template session changed. Refresh the bank before exporting.');
        const collective = this.collectiveFromSession(session);
        if (session.collective.inventoryHash !== collective.inventoryHash)
          throw Error('Sprite inventory changed. Review the source images again.');
        const sources = this.templateLayoutSources(session, collective);
        const reviewed = finalizedTemplate(session, collective, sources);
        if (message.layoutHash !== reviewed.working.layoutHash)
          throw Error('The template layout changed before bank export.');
        const display = sources.display;
        if (display.backgroundMode !== 'index' || Number(display.backgroundIndex) !== 0 ||
            session.collective.excludedRegions?.length || Object.values(session.collective.dispositions || {}).includes('ignore') ||
            reviewed.decorations.lines.length || reviewed.prepared.length !== reviewed.working.items.length ||
            reviewed.working.items.some(item => item.imageId.startsWith('ikemaker:')))
          throw Error('This indexed sprite sheet needs index 0 background and unmodified sprites without labels, swatches or lines.');
        const bank = session.organizer.templateBankDraft;
        if (bank?.showCells) {
          const cells = require('./palette_cs_bank_cells').previewCells(bank,reviewed.working.items,sources.swatches.settings);
          if (!cells.length) throw Error('Include at least one sprite and one bank swatch.');
          const items = reviewed.working.items;
          const markers = cells.map(({index,x,y,width,height})=>({imageId:'ikemaker:bank:'+index,x,y,width,height}));
          const finalized = templateFinalization.finalize({
            workingLayout:{...reviewed.working,items:items.concat(markers)},inventoryHash:collective.inventoryHash,
            background:display.canvasBackground, maximumPixels:imageTemplateLayout.MAX_PIXELS
          });
          const {x,y} = finalized.offset;
          finalized.bankCells = cells.map(c=>({...c,x:c.x+x,y:c.y+y}));
          finalized.outputLayout.items = finalized.outputLayout.items.slice(0,items.length);
          return {session,collective,finalized};
        }
        return { session, collective, finalized: { ...reviewed.finalization, outputDecorations: { lines: [] } } };
      };
      if (!initial.organizer?.templateBankDraft) throw Error('Review the sprite bank before exporting.');
      const picked = await vscode.window.showSaveDialog({ title: 'Save indexed sprite bank sheet', filters: { 'Indexed PNG': ['png'] } });
      if (!picked) return true;
      const output = /\.png$/i.test(picked.fsPath) ? picked.fsPath : picked.fsPath + '.png';
      const confirm = async info => {
        const rows = info.rows.map(row => row.group + ',' + row.number + ' [row ' + row.physicalIndex + ']').join(', ');
        const detail = [
          info.scope + ' · ' + info.width + ' × ' + info.height,
          'Assigned to ' + info.name + ' · ' + rows,
          ...(info.swatches || []),
          ...(info.padding || []),
          'Palette ' + info.palette.group + ',' + info.palette.number,
          'Slots ' + info.pairs.map(pair => pair.join(' → ')).join(', '),
          ...info.colors.map(o => 'Slot ' + o.slot + ' · RGB ' + o.rgb.join(', ')),
          'New file ' + info.output,
          'The source SFF and cached sprites stay unchanged.'
        ].join('\n');
        return await vscode.window.showWarningMessage('Export this sprite bank sheet?', { modal: true, detail }, 'Export') === 'Export';
      };
      const saved = await require('./palette_cs_template_approval').reviewBankSheet({ filename, output, current, snapshot: () => service.sourceSnapshot(filename), confirm });
      if (saved) announceSaved('Saved indexed bank sheet ' + output);
      return true;
    }
    if(action==='templateSaveMergedImage'){
      const completion=templateCompletionOptions(message),session=service.assertSourceApplicable(filename);if(session.context.kind!=='collective-source')throw new Error('Choose template source images before saving a merged image.');const collective=this.collectiveFromSession(session),sources=this.templateLayoutSources(session,collective),reviewed=finalizedTemplate(session,collective,sources);if(completion.paletteTableFinished&&!sources.swatches.settings.complete)throw new Error('The palette table is marked finished, but retained colors are still missing from its named groups. Finish the table or continue to the CS & Palette Index Editor.');if(String(message.layoutHash||'')!==reviewed.working.layoutHash)throw new Error('The template layout changed before merged-image export. Review the canvas and try again.');const picked=await vscode.window.showSaveDialog({title:'Save merged palette template image',defaultUri:vscode.Uri.file(path.join(path.dirname(filename),`${path.basename(filename,path.extname(filename))}-palette-template.png`)),filters:{'PNG image':['png'],'PCX image':['pcx'],'BMP image':['bmp']}});if(!picked)return true;let output=path.resolve(picked.fsPath),extension=path.extname(output).toLowerCase();if(!['.png','.pcx','.bmp'].includes(extension)){output+='.png';extension='.png'}const freshSession=service.assertSourceApplicable(filename),fresh=this.collectiveFromSession(freshSession),freshSources=this.templateLayoutSources(freshSession,fresh),finalized=finalizedTemplate(freshSession,fresh,freshSources);if(fresh.inventoryHash!==collective.inventoryHash||finalized.working.layoutHash!==reviewed.working.layoutHash)throw new Error('The imported images or layer placement changed while choosing the output filename. Review and export again.');const pngBytes=templateSheet.compose(finalized.layout,freshSources.prepared,freshSources.display.canvasBackground,finalized.decorations),decoded=decodePng(pngBytes),indexed=extension==='.png'&&completion.paletteTableFinished?templateIndexedSheet(pngBytes,freshSession,fresh):null,bytes=indexed?indexed.bytes:extension==='.png'?pngBytes:extension==='.pcx'?encodePcx24(decoded.width,decoded.height,decoded.rgba):encodeBmp(decoded.width,decoded.height,decoded.rgba),swatches=templateSwatchGroups.normalize(freshSession.organizer?.templateSwatches||{},retainedTemplateColors(fresh,freshSession.collective).map(item=>item.colorId)),sidecar=templateSwatchGroups.sidecar({inventoryHash:fresh.inventoryHash,pngFilename:path.basename(output),sourceFiles:fresh.evidence.map(item=>item.filename),display:freshSources.display,layout:finalized.working,swatches:{...swatches,decorations:finalized.workingDecorations},finalization:finalizationSidecarRecord(finalized),indexedOutput:indexed?{indexed:true,transparentIndex:0,indexPlaneHash:indexed.indexPlaneHash,paletteHash:indexed.paletteHash}:null}),writes=[[output,bytes]];writes.push(...templateCheckpointWrites(path.dirname(output),freshSession,fresh,sidecar,completion,writes));const destinations=await this.confirmTemplateExport(filename,freshSession,finalized,freshSources,swatches,indexed,writes,completion);if(!destinations)return true;this.writeTemplateExport(filename,writes,destinations);const reset=this.finishTemplateExport(filename,panel,freshSession,completion);announceSaved(`Saved merged palette template ${extension.slice(1).toUpperCase()}${indexed?' as an indexed image using the completed palette table':''} with a 10-pixel background margin${reset?' and reset Palette Workshop':''}: ${output}`);return true;
    }
    if(action==='templateSaveSheet'){
      const completion={...templateCompletionOptions(message),transparentIndexZero:message.completion?.transparentIndexZero===true},session=service.assertSourceApplicable(filename);if(session.context.kind!=='collective-source')throw new Error('Choose template source images before saving a sheet.');const collective=this.collectiveFromSession(session),sources=this.templateLayoutSources(session,collective),reviewed=finalizedTemplate(session,collective,sources);if(completion.paletteTableFinished&&!sources.swatches.settings.complete)throw new Error('The palette table is marked finished, but retained colors are still missing from its named groups. Finish the table or continue to the CS & Palette Index Editor.');if(String(message.layoutHash||'')!==reviewed.working.layoutHash)throw new Error('The template layout changed before save. Review the current canvas and try again.');const picked=await vscode.window.showSaveDialog({title:'Save arranged indexed palette template PNG',defaultUri:vscode.Uri.file(path.join(path.dirname(filename),`${path.basename(filename,path.extname(filename))}-palette-template.png`)),filters:{'Indexed PNG image':['png']}});if(!picked)return true;let output=path.resolve(picked.fsPath);if(!/\.png$/i.test(output))output+='.png';const sidecarOutput=output.replace(/\.png$/i,'.ikemaker.json');const freshSession=service.assertSourceApplicable(filename),fresh=this.collectiveFromSession(freshSession),freshSources=this.templateLayoutSources(freshSession,fresh),finalized=finalizedTemplate(freshSession,fresh,freshSources);if(fresh.inventoryHash!==collective.inventoryHash||finalized.working.layoutHash!==reviewed.working.layoutHash||JSON.stringify(freshSources.display)!==JSON.stringify(sources.display))throw new Error('The imported images, placement, or display settings changed while choosing the output filename. Review the current canvas and save again.');const composed=templateSheet.compose(finalized.layout,freshSources.prepared,freshSources.display.canvasBackground,finalized.decorations),indexed=templateIndexedSheet(composed,freshSession,fresh,{transparentIndexZero:completion.transparentIndexZero}),pngBytes=indexed.bytes,swatches=templateSwatchGroups.normalize(freshSession.organizer?.templateSwatches||{},retainedTemplateColors(fresh,freshSession.collective).map(item=>item.colorId)),sidecar=templateSwatchGroups.sidecar({inventoryHash:fresh.inventoryHash,pngFilename:path.basename(output),sourceFiles:fresh.evidence.map(item=>item.filename),display:freshSources.display,layout:finalized.working,swatches:{...swatches,decorations:finalized.workingDecorations},finalization:finalizationSidecarRecord(finalized),indexedOutput:{indexed:true,transparentIndex:0,indexPlaneHash:indexed.indexPlaneHash,paletteHash:indexed.paletteHash}}),writes=[[output,pngBytes],[sidecarOutput,Buffer.from(`${JSON.stringify(sidecar,null,2)}\n`)]];writes.push(...templateCheckpointWrites(path.dirname(output),freshSession,fresh,sidecar,completion,writes));const destinations=await this.confirmTemplateExport(filename,freshSession,finalized,freshSources,swatches,indexed,writes,completion);if(!destinations)return true;this.writeTemplateExport(filename,writes,destinations);const reset=this.finishTemplateExport(filename,panel,freshSession,completion);/* Not awaited: a notification stays pending until dismissed, and the save is already complete. */void vscode.window.showInformationMessage(`Saved indexed palette template PNG from the completed palette table with a fresh 10-pixel visible-content margin and reusable unpadded IKEMaker setup${reset?', then reset Palette Workshop':''}: ${output}`);return true;
    }
    if(action==='startReduction'){const session=service.assertSourceApplicable(filename);if(session.context.kind!=='collective-source')throw new Error('Manual reduction starts only from a reviewed collective image set.');const collective=this.collectiveFromSession(session),imageClean=String(session.context.origin?.surface||'').includes('image-clean');if(imageClean){const selected=new Set(session.collective.selectedImageIds||[]),invalid=collective.evidence.filter(item=>selected.has(item.imageId)).filter(item=>{try{return readIndexedPng(fs.readFileSync(item.filename)).entries>256}catch(_){return true}});if(invalid.length)throw new Error(`Image Clean requires indexed working copies with at most 256 colors. Repair or reject: ${invalid.slice(0,8).map(item=>path.basename(item.filename)).join(', ')}${invalid.length>8?'…':''}`)}const saved=this.reductionOwner(filename).start(collective,session.collective,session.collective.selectedImageIds);const next=service.mutateSource(filename,{context:{section:'manual-reduction'},reduction:{operationId:saved.head.operationId,headByteHash:saved.headByteHash,revision:saved.head.revision,activeImageId:saved.state.activeImageId,status:'draft',error:'',stale:false}});this.postReduction(filename,panel,next);return true}
    if(action.startsWith('reduction')&&action!=='reductionRefresh'&&service.sourceSnapshot(filename).reduction?.stale)throw new Error('The retained reduction draft is read-only because its exact source context changed.');
    if(action.startsWith('reduction')){const session=service.sourceSnapshot(filename),ref=session.reduction||{};if(!ref.operationId)throw new Error('Start an offline manual reduction draft first.');const owner=this.reductionOwner(filename);let saved;if(action==='reductionApply')saved=owner.apply(ref.operationId,ref.headByteHash,message.command||{});else if(action==='reductionSettings')saved=owner.settings(ref.operationId,ref.headByteHash,message.patch||{});else if(action==='reductionLayer')saved=owner.layer(ref.operationId,ref.headByteHash,message.command||{});else if(action==='reductionUndo')saved=owner.undo(ref.operationId,ref.headByteHash);else if(action==='reductionRedo')saved=owner.redo(ref.operationId,ref.headByteHash);else if(action==='reductionImport'){const picked=await vscode.window.showOpenDialog({title:'Import offline suggestion proposals',canSelectFiles:true,canSelectFolders:false,canSelectMany:false,filters:{JSON:['json']}});if(!picked?.[0])return true;service.assertSourceApplicable(filename);saved=owner.importSuggestions(ref.operationId,ref.headByteHash,fs.readFileSync(picked[0].fsPath));}else if(action==='reductionSuggestion')saved=owner.decideSuggestion(ref.operationId,ref.headByteHash,message.proposalId,message.accept===true);else if(action==='reductionCopies'){const picked=await vscode.window.showOpenDialog({title:'Choose a new or empty folder for verified reduction copies',canSelectFiles:false,canSelectFolders:true,canSelectMany:false});if(!picked?.[0])return true;service.assertSourceApplicable(filename);const result=owner.writeCopies(ref.operationId,ref.headByteHash,picked[0].fsPath);const next=service.mutateSource(filename,{reduction:{...ref,status:'verified copies',outputReceiptFile:result.receiptFile,outputReceiptHash:result.receipt.receiptHash}});this.postReduction(filename,panel,next);return true}else if(action==='reductionUseCopies'){service.assertSourceApplicable(filename);const receipt=verifyReductionReceipt(ref.outputReceiptFile,ref.outputReceiptHash),root=path.dirname(ref.outputReceiptFile),paths=receipt.outputs.map(item=>path.join(root,item.relativeName)),rebuilt=collectiveIntake.readCollectivePaths(paths),patch=this.collectivePatch(session,rebuilt,true);service.promoteCollective(filename,rebuilt.evidence,patch);const next=service.mutateSource(filename,{reduction:{...ref,status:'copies handed to collective',stale:true,error:'Retained reduction remains bound to its original exact sources.'}});this.postCollective(panel,next);this.postReduction(filename,panel,next);return true}else if(action==='reductionRefresh'){this.postReduction(filename,panel,session);return true}else return false;const next=service.mutateSource(filename,{reduction:{...ref,headByteHash:saved.headByteHash,revision:saved.head.revision,activeImageId:saved.state.activeImageId,status:'draft',error:'',stale:false}});this.postReduction(filename,panel,next);return true}
    if (action === 'collectFiles' || action === 'scanFolder' || action === 'addLater') {
      const before=service.sourceSnapshot(filename), evidence=this.collectiveEvidenceKey(before);
      const chosen=await this.chooseCollectiveFiles(action==='scanFolder',panel,before.collective?.sourceReceipts||[]);
      if(!chosen)return true;
      let adopted=[];
      try{
      const current=service.sourceSnapshot(filename);
      if(this.collectiveEvidenceKey(current)!==evidence)throw Error('The source set changed during intake. Open the new source set again.');
      const adding=action==='addLater';
      const hasDerived=chosen.receipts?.length || current.collective?.sourceReceipts?.length;
      const incoming={paths:chosen.collective.evidence.map(row=>row.filename),receipts:chosen.receipts||[]};
      const inventory=hasDerived && current.context.kind==='collective-source' ?
        {...current,sources:this.collectiveFromSession(current).evidence} : current;
      const change=hasDerived ? require('./palette_source_reconcile').planSourceChange(inventory,incoming,adding) : null;
      const requested=change?.paths || (adding ? [...current.sources.map(row=>row.filename),...incoming.paths] : incoming.paths);
      const inspect=()=>this.runCollectiveIntake('Inspect selected source images',options=>collectiveIntake.readCollectivePathsAsync(requested,options));
      let collective=requested.length===incoming.paths.length && requested.every((p,i)=>p===incoming.paths[i]) ? chosen.collective : await inspect();
      if(!collective)return true;
      const verifyRows=()=>{
        const hashes=new Map(collective.evidence.map(row=>[row.filename,row.byteHash]));
        for(const receipt of change?.receipts||[])for(const item of receipt.selected)
          if(hashes.get(item.filename)!==item.byteHash)throw Error('A retained image changed. Reopen its source before continuing.');
      };
      verifyRows();
      if(change && current.context.kind==='collective-source'){
        const sameInventory=collective.inventoryHash===current.collective.inventoryHash;
        if(change.unchanged && sameInventory)return true;
        if(current.organizer?.templateBankDraft)
          throw Error('Finish or cancel the current sprite bank draft before replacing its source images.');
        const reviewHash=collective.inventoryHash;
        const detail=change.detail||'The source image bytes changed. Check existing placements and colors before continuing.';
        const confirm=await vscode.window.showWarningMessage('Change the Workshop source selection?',{
          modal:true,detail:detail+'\nOriginal files stay unchanged. Cancel keeps the current selection and layout.'
        },'Change selection');
        if(confirm!=='Change selection')return true;
        collective=await inspect();
        if(!collective)return true;
        if(collective.inventoryHash!==reviewHash)throw Error('Artwork changed during review. Select the source images again.');
        verifyRows();
      }
      await chosen.adoption?.verify();
      const fresh=service.sourceSnapshot(filename);
      if(this.collectiveEvidenceKey(fresh)!==evidence || (change && before.revision!==fresh.revision))
        throw Error('The Workshop draft changed during intake. Select the source images again.');
      const patch={...this.collectivePatch(change?inventory:fresh,collective,adding||Boolean(change&&fresh.context.kind==='collective-source'),change?.receipts),
        sourceReceipts:change?.receipts||[]};
      let next;
      if(change && fresh.context.kind==='collective-source'){
        const live=new Set(collective.evidence.map(row=>row.imageId));
        const previous=new Set(inventory.sources.map(row=>row.imageId));
        const selected=new Set(fresh.collective.selectedImageIds||[]);
        patch.selectedImageIds=patch.selectedImageIds.filter(id=>!previous.has(id)||selected.has(id));
        if(live.has(fresh.collective.currentImageId))patch.currentImageId=fresh.collective.currentImageId;
        const organizer={templateFinalizedOutput:null};
        const layout=fresh.organizer?.templateImageLayout;
        if(layout?.items && layout.items.some(item=>previous.has(item.imageId)&&!live.has(item.imageId))){
          const kept=layout.items.filter(item=>!previous.has(item.imageId)||live.has(item.imageId));
          organizer.templateImageLayout=imageTemplateLayout.normalize({...layout,revision:(layout.revision||0)+1},kept);
        }
        next=service.updateSource(filename,fresh.revision,{sources:collective.evidence,collective:patch,
          organizer,stale:false,staleReasons:[],applyAllowed:false});
      }else next=service.promoteCollective(filename,collective.evidence,patch);
      adopted=requested;
      this.postCollective(panel,next);
      return true;
      }finally{
        const issues=await chosen.adoption?.releaseExcept(adopted);
        if(issues?.length)console.warn('Workshop source cleanup',issues);
      }
    }
    if (action === 'contactNavigation') {
      const requestId=typeof message.requestId==='string'?message.requestId.slice(0,120):'';
      try {
        if(!requestId||!collectiveNavigation.contactModes.includes(message.mode))throw Error('Choose a supported contact-sheet filter.');
        this.postCollective(panel,service.assertSourceApplicable(filename),0,{navigationMode:message.mode,
          navigationRequestId:requestId,nextUnresolved:message.nextUnresolved===true,sourceFilename:filename});
      } catch(error) {
        panel.webview.postMessage({type:'paletteCollectiveNavigationFailed',navigationRequestId:requestId,reason:error.message});
      }
      return true;
    }
    if (action === 'referenceContactPage') {
      const source=service.assertExactSourceUnchanged(filename);
      if(!source.collective || !message.inventoryHash || message.inventoryHash!==source.collective.inventoryHash ||
        message.generation!==Number(source.collective.generation||0) || !Number.isSafeInteger(message.page) ||
        message.page<0 || !message.referenceId)return true;
      this.postCollective(panel,source,message.page,{referenceId:message.referenceId,view:referenceListView(message.view)});
      return true;
    }
    if (action === 'contactPage') { this.postCollective(panel,message.pageRequestId?service.assertExactSourceUnchanged(filename):service.assertSourceApplicable(filename),message.page,{pageRequestId:String(message.pageRequestId||''),pageGeneration:Number(message.pageGeneration)||0}); return true; }
    if(action==='focusTemplateImage'){const session=service.sourceSnapshot(filename),collective=this.collectiveFromSession(session),imageId=String(message.imageId||'');if(!collective.images.some(item=>item.imageId===imageId))throw new Error('The selected template image is no longer available.');const next=service.mutateSourceTransient(filename,{collective:{currentImageId:imageId,regionExclusionReview:null}});this.collectiveSessionCache.set(next,collective);const currentPreview=this.collectiveCurrentPreview(next,collective,imageId);panel.webview.postMessage({type:'paletteCollectiveCurrentPreview',priorRevision:session.revision,sessionRevision:next.revision,bankRevision:next.organizer?.templateBankDraft?.revision,previewRequestId:String(message.previewRequestId||''),previewGeneration:Number(message.previewGeneration)||0,currentPreview});return true}
    if(action==='setTemplateCleanupFill'){
      const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),colorId=String(message.colorId||'');if(!collective.entries.some(item=>item.colorId===colorId))throw new Error('Choose an exact color present in the imported sprites.');const next=service.mutateSource(filename,{collective:{cleanupFillColorId:colorId,regionExclusionReview:null,contactReviewed:false,reviewedInventoryHash:'',organizerReady:false}});this.postCollective(panel,next,message.page);return true;
    }
    if(action==='setTemplateCleanupFillFromImage'){
      const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),image=collective.images.find(item=>item.imageId===String(message.imageId||'')),x=Math.floor(Number(message.x)),y=Math.floor(Number(message.y));if(!image||!Number.isInteger(x)||!Number.isInteger(y)||x<0||y<0||x>=image.width||y>=image.height)throw new Error('Pick a pixel inside the current sprite image.');const at=(y*image.width+x)*4,colorId=collectiveModel.rgbaId(image.decoded.rgba.subarray(at,at+4)),next=service.mutateSource(filename,{collective:{cleanupFillColorId:colorId,regionExclusionReview:null,contactReviewed:false,reviewedInventoryHash:'',organizerReady:false}});this.postCollective(panel,next,message.page);return true;
    }
    if(action==='reviewTemplateRegionExclusion'){
      const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),fillColorId=String(session.collective.cleanupFillColorId||''),review=collectiveModel.regionExclusionReview(collective,{imageId:message.imageId,rect:message.rect,fillColorId,priorRegions:session.collective.excludedRegions||[]}),next=service.mutateSource(filename,{collective:{regionExclusionReview:review,currentImageId:review.imageId,contactReviewed:false,reviewedInventoryHash:'',organizerReady:false}});this.postCollective(panel,next,message.page);return true;
    }
    if(action==='cancelTemplateRegionExclusion'){const session=service.assertSourceApplicable(filename),next=service.mutateSource(filename,{collective:{regionExclusionReview:null}});this.postCollective(panel,next,message.page);return true}
    if(action==='applyTemplateRegionExclusion'){
      const requestedReviewHash=String(message.reviewHash||'');await panel.webview.postMessage({type:'paletteCollectiveRegionApplyProgress',reviewHash:requestedReviewHash,phase:'authority',processed:0,total:1,message:'Confirming imported image authority…'});await new Promise(resolve=>setImmediate(resolve));const session=service.assertSourceApplicable(filename),stored=session.collective.regionExclusionReview,collective=this.collectiveFromSession(session),fillColorId=String(session.collective.cleanupFillColorId||'');if(!stored)throw new Error('Select and review an unwanted image region first.');const total=Math.max(1,collective.images.length),reviewHash=String(stored.reviewHash||''),progress=async(phase,processed,progressTotal,text)=>{await panel.webview.postMessage({type:'paletteCollectiveRegionApplyProgress',reviewHash,phase,processed,total:progressTotal,message:text});await new Promise(resolve=>setImmediate(resolve))};await progress('authority',1,1,'Imported image authority confirmed.');
      await progress('revalidate',0,total,'Checking the reviewed rectangle across imported sprites…');const priorRegions=session.collective.excludedRegions||[],fresh=collectiveModel.regionExclusionReview(collective,{imageId:stored.imageId,rect:stored.rect,fillColorId,priorRegions});if(fresh.reviewHash!==stored.reviewHash||String(message.reviewHash||'')!==stored.reviewHash||fresh.fillColorId!==stored.fillColorId)throw new Error('The selected region or cleanup fill changed. Review its exact colors again.');await progress('revalidate',total,total,'Reviewed rectangle confirmed across imported sprites.');
      const shared=fresh.rows.filter(row=>row.outsidePixelCount>0),decision=String(message.sharedDecision||'');if(shared.length&&!['selection-only','all-instances'].includes(decision))throw new Error('Some selected colors also occur outside the region. Choose whether to fill only the selection or remove all instances.');const selected=(shared.length&&decision==='selection-only'?fresh.rows.filter(row=>row.outsidePixelCount===0):fresh.rows).map(row=>row.colorId),dispositions={...(session.collective.dispositions||{})};for(const id of selected)dispositions[id]='ignore';const record={inventoryHash:collective.inventoryHash,scope:'all-images',imageId:fresh.imageId,imageName:fresh.imageName,rect:fresh.rect,fillColorId:fresh.fillColorId,colorIds:selected,sharedDecision:shared.length?decision:'all-instances',affectedImageCount:fresh.affectedImageCount,reviewHash:fresh.reviewHash},excludedRegions=priorRegions.filter(item=>item.reviewHash!==record.reviewHash);if(new Set(excludedRegions.map(item=>item.reviewHash)).size>=collectiveModel.LIMITS.maximumRegionMasks)throw new Error(`Template cleanup supports at most ${collectiveModel.LIMITS.maximumRegionMasks} selected regions. Combine or remove an earlier region before adding another.`);excludedRegions.push(record);const next=service.mutateSource(filename,{collective:{dispositions,regionExclusionReview:null,excludedRegions,activeColorId:'',contactReviewed:false,reviewedInventoryHash:'',organizerReady:false}}),pageSize=collectiveModel.LIMITS.contactPageSize,pageCount=Math.max(1,Math.ceil(collective.images.length/pageSize)),pageIndex=Math.max(0,Math.min(pageCount-1,Math.trunc(Number(message.page)||0))),visibleImages=collective.images.slice(pageIndex*pageSize,(pageIndex+1)*pageSize),visibleTotal=visibleImages.length;
      if(message.liveProgress===true&&visibleTotal){const ignoredColorIds=Object.entries(dispositions).filter(([,value])=>value==='ignore').map(([id])=>id),regionsFor=imageId=>excludedRegions.filter(item=>item.inventoryHash===collective.inventoryHash&&(item.scope==='all-images'||item.imageId===imageId)),batchSize=4;await progress('live-previews',0,visibleTotal,'Updating visible thumbnails live…');for(let start=0;start<visibleTotal;start+=batchSize){const items=visibleImages.slice(start,start+batchSize).map(image=>{const rendered=collectiveModel.highlightRgba(collectiveModel.excludeColorsRgba(image.decoded,ignoredColorIds,regionsFor(image.imageId)),'',collectiveModel.LIMITS.thumbnailDimension,'none');return{imageId:image.imageId,dataUri:`data:image/png;base64,${collectiveModel.encodeRgbaPng(rendered.width,rendered.height,rendered.rgba).toString('base64')}`}}),processed=Math.min(visibleTotal,start+items.length);await panel.webview.postMessage({type:'paletteCollectiveRegionThumbnailBatch',reviewHash,processed,total:visibleTotal,items});await new Promise(resolve=>setImmediate(resolve))}}else await progress('previews',0,Math.max(1,visibleTotal),'Updating the visible thumbnail page and retained color counts…');
      this.postCollective(panel,next,message.page);await panel.webview.postMessage({type:'paletteCollectiveRegionApplyProgress',reviewHash,phase:'complete',processed:visibleTotal,total:Math.max(1,visibleTotal),message:'Visible thumbnails and retained color counts updated.'});return true;
    }
    if(action==='resolveTemplateRegionContinuation'){
      const session=service.assertSourceApplicable(filename),warning=session.collective.regionContinuationWarning,collective=this.collectiveFromSession(session),decision=String(message.decision||''),fillColorId=String(session.collective.cleanupFillColorId||'');if(!warning||warning.inventoryHash!==collective.inventoryHash||String(message.warningHash||'')!==warning.warningHash)throw new Error('The overlapping-region warning changed. Review the new colors again.');if(!['ignore-new-colors','remove-colors-going-forward','continue-deleting-area'].includes(decision))throw new Error('Choose how the retained cleanup region should handle the new colors.');const dispositions={...(session.collective.dispositions||{})},excludedRegions=[...(session.collective.excludedRegions||[])];if(decision==='remove-colors-going-forward')for(const id of warning.colorIds)dispositions[id]='ignore';if(decision==='continue-deleting-area'){if(!fillColorId)throw new Error('Choose one exact cleanup fill color before continuing a retained area.');const keys=new Set(excludedRegions.map(item=>`${item.imageId}:${JSON.stringify(item.rect)}`)),globalRects=new Set(excludedRegions.filter(item=>item.scope==='all-images').map(item=>JSON.stringify(item.rect)));for(const row of warning.rows){const key=`${row.imageId}:${JSON.stringify(row.rect)}`;if(keys.has(key)||globalRects.has(JSON.stringify(row.rect)))continue;if(new Set(excludedRegions.map(item=>item.reviewHash)).size>=collectiveModel.LIMITS.maximumRegionMasks)throw new Error(`Template cleanup supports at most ${collectiveModel.LIMITS.maximumRegionMasks} selected regions.`);excludedRegions.push({inventoryHash:collective.inventoryHash,imageId:row.imageId,imageName:row.imageName,rect:row.rect,fillColorId,colorIds:row.colors.map(item=>item.colorId).filter(id=>id!==fillColorId),sharedDecision:'continue-deleting-area',reviewHash:collectiveModel.sha(Buffer.from(`${warning.warningHash}:${key}:${fillColorId}`))});keys.add(key)}for(const colorId of warning.colorIds){if(colorId===fillColorId)continue;const remains=collective.images.some(image=>{const masks=excludedRegions.filter(item=>item.scope==='all-images'||item.imageId===image.imageId).map(item=>item.rect);return collectiveModel.colorIdsOutsideRegions(image.decoded,masks).has(colorId)});if(!remains)dispositions[colorId]='ignore'}}const history=[...(session.collective.regionContinuationHistory||[]),{warningHash:warning.warningHash,inventoryHash:warning.inventoryHash,decision,fillColorId,colorIds:warning.colorIds,imageIds:[...new Set(warning.rows.map(row=>row.imageId))]}],next=service.mutateSource(filename,{collective:{dispositions,excludedRegions,regionContinuationWarning:null,regionContinuationHistory:history,contactReviewed:false,reviewedInventoryHash:'',organizerReady:false}});this.postCollective(panel,next,message.page);return true;
    }
    if (action === 'templatePosePreference') {
      const session = service.sourceSnapshot(filename).applyAllowed ? service.assertSourceApplicableQuiet(filename) : service.assertSourceApplicable(filename);
      const imageId = String(message.imageId || '');
      if (!this.collectiveFromSession(session).images.some(image => image.imageId === imageId)) throw new Error('Choose a sprite from the current source inventory.');
      if (!['automatic', 'pin', 'exclude'].includes(message.preference)) throw new Error('Choose an automatic representative-pose preference.');
      const pinned = new Set(session.collective.pinnedPoseImageIds || []);
      const excluded = new Set(session.collective.excludedPoseImageIds || []);
      pinned.delete(imageId);
      excluded.delete(imageId);
      if (message.preference === 'pin') pinned.add(imageId);
      if (message.preference === 'exclude') excluded.add(imageId);
      const next = service.mutateSourceQuiet(filename, { collective: { pinnedPoseImageIds: [...pinned], excludedPoseImageIds: [...excluded] } });
      panel.webview.postMessage({ type: 'paletteTemplateSessionState', session: next });
      return true;
    }
    if (action === 'reviewImage' || action === 'selectImage') { let session;try{session=this.assertImageChoice(filename,message)}catch(error){try{this.repostImages(filename,panel,message.page)}catch(_){/* The refusal below is the error to show. */}throw error}const id=message.imageId,reviewed=new Set(session.collective.reviewedImageIds||[]),selected=new Set(session.collective.selectedImageIds||[]);if(action==='reviewImage')reviewed.add(id);else if(message.selected===false)selected.delete(id);else selected.add(id);const next=service.mutateSource(filename,{collective:{reviewedImageIds:[...reviewed],selectedImageIds:[...selected],currentImageId:id,removalReview:null,contactReviewed:false,organizerReady:false}});this.postCollective(panel,next,message.page);if(action==='selectImage'&&(session.organizer?.templateImageLayout||session.organizer?.templateSwatches?.enabled))this.postTemplateLayout(panel,next,{force:true});return true; }
    if(action==='cancelTemplateImageRemoval'){const session=service.assertSourceApplicable(filename),next=service.mutateSource(filename,{collective:{removalReview:null,currentImageId:String(message.imageId||session.collective.currentImageId||'')}});this.postCollective(panel,next,message.page);return true}
    if(action==='removeTemplateImageAndColors'){const session=service.assertSourceApplicable(filename),review=session.collective.removalReview;if(!review||String(message.imageId||'')!==review.imageId)throw new Error('Review the current template image and its unique colors again.');const collective=this.collectiveFromSession(session),fresh=this.templateImageCoverage(session,collective).required.get(review.imageId)||[];if(fresh.length!==review.colorIds.length||fresh.some((id,index)=>id!==review.colorIds[index]))throw new Error('Template color coverage changed. Review the image removal again.');const selected=new Set(session.collective.selectedImageIds||[]),dispositions={...(session.collective.dispositions||{})};selected.delete(review.imageId);for(const colorId of fresh)dispositions[colorId]='ignore';const next=service.mutateSource(filename,{collective:{selectedImageIds:[...selected],dispositions,removalReview:null,currentImageId:review.imageId,contactReviewed:false,organizerReady:false}});this.postCollective(panel,next,message.page);return true}
    if (action === 'highlightColor' || action === 'clearHighlight') { const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),colorId=action==='clearHighlight'?'':String(message.colorId||''),requestId=String(message.filterRequestId||''),filterGeneration=Number(message.filterGeneration)||0,next=service.mutateSource(filename,{collective:{activeColorId:colorId}});this.collectiveSessionCache.set(next,collective);this.postCollective(panel,next,message.page,{filterRequestId:requestId,filterGeneration,filterIntent:{action,colorId}});return true; }
    if(action==='setTemplateFocusMode'){const current=service.sourceSnapshot(filename),mode=['darken','lighten'].includes(String(message.mode||''))?String(message.mode):'none';if(!String(current.collective?.activeColorId||'')){const next=service.mutateSourceQuiet(filename,{collective:{focusMode:mode}}),cached=this.collectiveSessionCache.get(current);if(cached)this.collectiveSessionCache.set(next,cached);panel.webview.postMessage({type:'paletteCollectiveFocusMode',focusMode:mode});return true}const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),next=service.mutateSource(filename,{collective:{focusMode:mode}});this.collectiveSessionCache.set(next,collective);this.postCollective(panel,next,message.page);return true}
    if(action==='setTemplateMatchSort'){for(const prefetch of this.collectiveThumbnailPrefetch.values())prefetch.cancelled=true;this.collectiveThumbnailPrefetch.clear();const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),matchSort=['greatest','least','source','colors-most','colors-least'].includes(message.matchSort)?message.matchSort:'greatest',requestedColorId=String(message.colorId||''),activeColorId=requestedColorId&&collective.entries.some(item=>item.colorId===requestedColorId)?requestedColorId:String(session.collective?.activeColorId||''),next=service.mutateSource(filename,{collective:{matchSort,activeColorId}});this.collectiveSessionCache.set(next,collective);this.postCollective(panel,next,0);return true}
    if (action === 'colorDisposition') { const session=service.assertSourceApplicable(filename),dispositions={...(session.collective.dispositions||{}),[String(message.colorId||'')]:String(message.disposition||'include')},next=service.mutateSource(filename,{collective:{dispositions,contactReviewed:false,organizerReady:false}});this.postCollective(panel,next,message.page);return true; }
    if (action === 'acceptMissedColors') { const session=service.assertSourceApplicable(filename),next=service.mutateSource(filename,{collective:{audit:{...(session.collective.audit||{}),added:[],clean:true},contactReviewed:false,organizerReady:false}});this.postCollective(panel,next,message.page);return true; }
    if (action === 'ackContact') { const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),pre=collectiveModel.reviewGate(collective,{...session.collective,contactReviewed:true,reviewedInventoryHash:collective.inventoryHash});if(!pre.ready)throw new Error(pre.reason);const next=service.mutateSource(filename,{collective:{contactReviewed:true,reviewedInventoryHash:collective.inventoryHash,organizerReady:false},applyAllowed:true});this.postCollective(panel,next,message.page);return true; }
    if (action === 'organizeCollective') { const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),handoff=collectiveModel.organizerHandoff(collective,session.collective),semanticEntries=handoff.entries.map(item=>({id:item.colorId,category:item.rgba[3]===0?'Transparency':item.rgba[3]<255?'Semi-transparent / FX':'Unassigned',label:'',templateDisposition:item.templateDisposition}));service.mutateSource(filename,{context:{section:'organize'},organizer:{semanticEntries,collectiveHandoff:handoff},collective:{organizerReady:true},facts:{preview:'draft'}});return true; }
    if (action === 'proposeRemoval') { const session=service.assertSourceApplicable(filename),collective=this.collectiveFromSession(session),gate=collectiveModel.reviewGate(collective,session.collective);if(!gate.ready)throw new Error(gate.reason);const from=String(message.colorId||session.collective.activeColorId||''),to=await vscode.window.showInputBox({title:'Exact replacement RGBA',placeHolder:'red,green,blue,alpha',validateInput:value=>/^(?:\d{1,3},){3}\d{1,3}$/.test(String(value||''))?undefined:'Enter four values, 0 through 255.'});if(!to)return true;const values=to.split(',').map(Number);if(values.some(value=>value>255))throw new Error('RGBA replacement values must be 0 through 255.');const proposal=collectiveModel.replacementProposal(collective,{fromColorId:from,toColorId:values.join(','),imageIds:session.collective.selectedImageIds});const answer=await vscode.window.showWarningMessage(`Create reviewed copies replacing ${proposal.images.reduce((n,x)=>n+x.pixelCount,0)} exact pixel(s) in ${proposal.images.length} selected image(s)?`,{modal:true,detail:'Original images are never changed. Choose a separate output folder next.'},'Create Copies');if(answer!=='Create Copies')return true;const folder=await vscode.window.showOpenDialog({title:'Choose an empty/new output folder for copy-on-write images',canSelectFiles:false,canSelectFolders:true,canSelectMany:false});if(!folder?.[0])return true;service.assertSourceApplicable(filename);const result=writeCollectiveCopies({collective:this.collectiveFromSession(service.sourceSnapshot(filename)),proposal,outputRoot:folder[0].fsPath}),byId=new Map(result.outputs.map(item=>[item.imageId,item.filename])),paths=session.sources.map(item=>byId.get(item.imageId)||item.filename),rebuilt=collectiveIntake.readCollectivePaths(paths),patch=this.collectivePatch(session,rebuilt,true);patch.copyHistory=[...(session.collective.copyHistory||[]),{receiptFile:result.receiptFile,receiptHash:result.receipt.receiptHash,proposalHash:proposal.proposalHash,originals:proposal.images}];const next=service.promoteCollective(filename,rebuilt.evidence,patch);this.postCollective(panel,next);return true; }
    if (['preview','edit','organize'].includes(action)&&service.sourceSnapshot(filename).context.kind==='collective-source'){this.postCollective(panel,service.assertSourceApplicable(filename));return true;}
    if (action === 'preview' || action === 'edit' || action === 'organize') { const png = /\.png$/i.test(filename), state = png ? organizer.loadPngPaths([filename]) : null, colors = png ? null : readAct(fs.readFileSync(filename), vscode.workspace.getConfiguration('ikemenZss', vscode.Uri.file(filename)).get('actPaletteOrder', INDEX_ORDER)), sourceModel = state?.model || require('./palette_index_organizer_model').inventoryColors(colors, path.basename(filename)); if (!sourceModel) throw new Error('The palette source could not be inspected.'); const summary = png ? batchSummary(inspectImages([filename])) : { title: 'Exact ACT palette', detail: '256 RGB entries in the selected ACT table order.', safeToStage: true }; service.mutateSource(filename, { context: { section: action === 'organize' ? 'organize' : 'sources-preflight' }, organizer: { importSummary: summary, semanticEntries: sourceModel.entries.map(({ id, category, label }) => ({ id, category, label })), durable: true }, facts: { preview: 'draft' }, preview: { dirty: true, colors, source: service.sourceSnapshot(filename).sources[0], actOrder: png ? null : vscode.workspace.getConfiguration('ikemenZss', vscode.Uri.file(filename)).get('actPaletteOrder', INDEX_ORDER), label: path.basename(filename) } }); return true; }
    if (action === 'organizerDraft') { const session = service.assertSourceApplicable(filename), state = this.sourceOrganizerState(filename, session), entries = organizer.semanticDraft(message.entries), valid = new Set(state.model.entries.map(item => item.id)); if (entries.some(item => !valid.has(item.id))) throw new Error('The organizer draft no longer matches the exact source colors.'); service.mutateSource(filename, { context: { section: 'organize' }, organizer: { semanticEntries: entries } }); return true; }
    if (action === 'discardSemantic') { service.mutateSource(filename, { organizer: { semanticEntries: [] } }); return true; }
    if (action === 'construct') { const session = service.assertSourceApplicable(filename); if(session.context.kind==='collective-source')throw new Error('Color reduction is not part of the collective exact-color slice.'); if (!/\.png$/i.test(filename)) throw new Error('ACT sources already contain an exact 256-entry table and do not need PNG conversion.'); const state = organizer.createConstructionDraft(organizer.loadPngPaths([filename]), { targetColors: message.targetColors, alphaMode: message.alphaMode }), entries = state.model.entries.map(({ id, category, label }) => ({ id, category, label })); service.mutateSource(filename, { context: { section: 'organize' }, organizer: { construction: state.construction, semanticEntries: entries }, facts: { preview: 'draft' } }); return true; }
    if (action === 'resetConstruction') { const session = service.assertSourceApplicable(filename); if (!session.organizer?.construction) return true; const state = organizer.loadPngPaths([filename]); service.mutateSource(filename, { organizer: { construction: null, semanticEntries: state.model.entries.map(({ id, category, label }) => ({ id, category, label })) } }); return true; }
    if (action === 'export') { let session = service.assertSourceApplicable(filename), state = this.sourceOrganizerState(filename, session), entries = organizer.applySemanticDraft(state.model, session.organizer?.semanticEntries).entries; if(session.context.kind==='collective-source'){collectiveModel.organizerHandoff(this.collectiveFromSession(session),session.collective);if(!session.collective.organizerReady||session.organizer?.collectiveHandoff?.inventoryHash!==session.collective.inventoryHash)throw new Error('Open the reviewed collective in Organize color bank before export.');} const folder = await vscode.window.showOpenDialog({ title: 'Choose output folder for the reviewed organized palette pack', canSelectFiles: false, canSelectFolders: true, canSelectMany: false }); if (!folder?.[0]) return true; const name = await vscode.window.showInputBox({ title: 'Palette contract name', value: path.basename(filename, path.extname(filename)), validateInput: value => String(value || '').trim() ? undefined : 'Enter a name.' }); if (!name) return true; session = service.assertSourceApplicable(filename); state = this.sourceOrganizerState(filename, session); entries = organizer.applySemanticDraft(state.model, session.organizer?.semanticEntries).entries; const ignored=session.context.kind==='collective-source'?(session.organizer?.collectiveHandoff?.ignoredColorIds||[]):[],plan=ignored.length?organizer.exportCollectiveContractPlan(state,entries,ignored,name,folder[0].fsPath,{phase1RowGaps:false}):organizer.exportWritePlan(state, entries, name, folder[0].fsPath, { phase1RowGaps: false }); transactionalWriteSet(fs, plan.writes, mutationOptions(filename, 'palette-workspace-organized-pack', { journalRoot: plan.root, allowExisting: false })); return true; }
    if (action === 'library') { service.mutateSource(filename, { context: { section: 'sources-preflight' } }); return true; }
    return false;
  }
}

PaletteWorkspaceController.ARCHIVE_HISTORY_MAX_ENTRIES=20;
PaletteWorkspaceController.ARCHIVE_HISTORY_MAX_ENTRY_BYTES=128*1024;
PaletteWorkspaceController.ARCHIVE_HISTORY_MAX_BYTES=1024*1024;
PaletteWorkspaceController.templateIndexedPalettePlan=templateIndexedPalettePlan;

let shared = null;
function configurePaletteWorkspaceController(context) { if (!shared) shared = new PaletteWorkspaceController(context); return shared; }
function paletteWorkspaceController() { if (!shared) throw new Error('Palette Workspace controller has not been configured.'); return shared; }

module.exports = { followSffViewerPaletteSelection:(filename,selection,current)=>shared?.followSffViewerSelection(filename,selection,current)===true, bindPaletteCharacterOwner, navigatePaletteWorkspaceReturn, PaletteWorkspaceController, configurePaletteWorkspaceController, paletteWorkspaceController, paletteWorkspaceColumn, disposeOtherPalettePanels, colorsFromFile, exactPalette, paletteOwnerChain, paletteSyncNavigationPatch, pixelPickToken, pickInteractionPixel, legendResolutionMaps, replayLegendRecovery, confirmLegendRecoveryCopy, paletteAbModel, namedRevertGroups, exactNamedGroupContext, namedScopeFallback, changedIndexReview, changedRevertRequest, applyChangedRevertSession, interactionUndoPatch, assertEditableColorIndex, latchCandidateStale, archiveMatchesCandidateBaseline, stampPaletteNameOperation, paletteBuildPlanModel, libraryTrayRemovalPlan, boundedPaletteSourceRows, resolvedCandidateIndex, templateShowcaseSelection, templateUniqueSelection, darkestTemplateImageColor, templateAnnotationColorId, templateDecorationModel, templateCompletionOptions, templateCheckpointWrites, templateIndexedPalettePlan, templateIndexedSheet, buildTemplateSwatchLayer, buildTemplateSwatchLayers, buildTemplateFillerLayer, cropVisiblePrepared, opaqueTemplateBackgroundLayer, layeredTemplatePsdLayers, paletteOnlySettings, paletteIndexedCopyPlan, palettePreviewSession, templateDecorationHistoryPush, templateDecorationHistoryStep };

