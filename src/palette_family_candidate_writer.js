'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createSffBuildSpecificationV2 } = require('./sff_build_specification_v2');
const { createSffBuildSpecification } = require('./sff_build_specification');
const { createSffV20Raw8Bytes } = require('./sff_v20_raw8_writer');
const { createSffV21Bytes } = require('./sff_v21_writer');
const { assertSffV20Raw8, resolveStored } = require('./sff_v20_strict_validator');
const { assertSffV21Mixed, FORMAT_PNG8, FORMAT_PNG24, FORMAT_PNG32 } = require('./sff_v21_mixed_strict_validator');
const { readIndexedPng, encodeIndexedPng } = require('./palette_indexed_png');
const { transactionalWriteSet, hash } = require('./mutation_safety');
const family = require('./palette_family_planner');
const topology = require('./palette_family_topology_candidate');
const colors = require('./palette_family_color_assignment');
const domain = require('./palette_domain_model');
const templateSync = require('./palette_family_template_sync');
const syncedImages = require('./palette_family_synced_images');

const SCHEMA = 'ikemaker.palette-family-candidate';
const VERSION = 1;
function stable(value) { if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`; if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${stable(value[key])}`).join(',')}}`; return JSON.stringify(value); }
function sha(value) { return crypto.createHash('sha256').update(Buffer.isBuffer(value) ? value : Buffer.from(stable(value))).digest('hex'); }
function templateRecordId(filename){return`template:${sha(path.resolve(filename)).slice(0,24)}`}
function clone(value) { return JSON.parse(JSON.stringify(value)); }
function exactSummary(summary, assignment, candidate) {
  colors.verifyState(assignment); if (assignment.bindings.candidateHash !== candidate.candidateHash || assignment.bindings.topologyPlanHash !== candidate.topologyPlanHash || assignment.bindings.topologyMappingHash !== candidate.topologyMappingHash || assignment.bindings.inventoryHash !== candidate.inventoryHash || assignment.bindings.metadataHash !== candidate.metadataHash || assignment.bindings.metadataRevision !== candidate.metadataRevision) throw new Error('Palette-family color assignment is bound to a different topology candidate.');
  const rebuilt = colors.summary(assignment);
  if (!summary?.readyForLaterCandidate || summary.summaryHash !== rebuilt.summaryHash || stable(summary.rows) !== stable(rebuilt.rows)) throw new Error('Palette-family color summary is incomplete or changed after review.');
  return rebuilt;
}
function assertBound(input, sourceBytes) {
  const inventory = family.normalizeInventory(input.inventory);
  if (inventory.archive.byteHash !== hash(sourceBytes)) throw new Error('Active SFF changed after family review.');
  const expansion = family.verifyPlanBinding(input.expansionPlan, { inventory, archiveMetadata: input.archiveMetadata, metadataRevision: input.metadataRevision });
  topology.verifyCandidate(input.topologyCandidate, { inventory, expansionPlan: expansion, archiveMetadata: input.archiveMetadata, metadataRevision: input.metadataRevision, topologyPlan: input.topologyPlan, topologyAuthority: input.topologyAuthority, aliasDecisions: input.aliasDecisions });
  const summary = exactSummary(input.colorSummary, input.assignment, input.topologyCandidate);
  if (summary.bindings.inventoryHash !== inventory.inventoryHash || summary.bindings.metadataHash !== expansion.metadataHash || summary.bindings.metadataRevision !== expansion.metadataRevision) throw new Error('Palette-family summary evidence is stale.');
  return { inventory, expansion, summary };
}
function remapPlane(bytes, oldToNew) { const out = Buffer.alloc(bytes.length); for (let i = 0; i < bytes.length; i++) { const value = oldToNew[bytes[i]]; if (!Number.isInteger(value)) throw new Error(`Reviewed topology omits used source index ${bytes[i]}.`); out[i] = value; } return out; }
function finalTables(input, inventory, summary) {
  const candidate = input.topologyCandidate;
  const byPhysical = new Map(inventory.palettes.map(item => [item.physicalIndex, item]));
  const selected = new Set(input.expansionPlan.selections.map(item => item.physicalIndex));
  const aliases = new Map(candidate.aliasDecisions.map(item => [item.physicalIndex, item]));
  const tables = new Map(candidate.candidatePaletteTables.map(item => [item.physicalIndex, { ...item, colors: item.colors.map(color => color.slice()) }]));
  const decisions = new Map();

  for (const row of summary.rows) {
    if (row.status !== 'reviewed' || !row.color) throw new Error('Every family color row must be reviewed before candidate build.');
    const palette = byPhysical.get(row.physicalIndex);
    if (!palette || !selected.has(row.physicalIndex)) throw new Error(`Reviewed palette #${row.physicalIndex} is missing from the selected family.`);
    const table = tables.get(row.physicalIndex) || tables.get(palette.effectiveOwnerPhysicalIndex);
    if (!table) throw new Error(`No candidate palette table owns reviewed palette #${row.physicalIndex}.`);
    const key = `${table.physicalIndex}:${row.index}`;
    const existing = decisions.get(key);
    if (existing && !existing.every((value, channel) => value === row.color[channel])) {
      throw new Error(`Reviewed colors disagree for shared palette owner #${table.physicalIndex}, index ${row.index}. Use the same color or materialize the linked palette.`);
    }
    decisions.set(key, row.color);
    table.colors[row.index] = row.color.slice();
  }

  const outputHashes = new Map([...tables].map(([index, table]) => [index, family.sha(table.colors)]));
  for (const palette of inventory.palettes) {
    const table = tables.get(palette.physicalIndex) || tables.get(palette.effectiveOwnerPhysicalIndex);
    if (!table || (table.materialized && table.physicalIndex === palette.physicalIndex)) continue;
    if (outputHashes.get(table.physicalIndex) === palette.colorsHash) continue;
    const owner = palette.effectiveOwnerPhysicalIndex;
    if (!selected.has(owner)) throw new Error(`Select and review stored palette #${owner} before changing its inherited colors.`);
    if (palette.physicalIndex === owner) continue;
    const alias = aliases.get(palette.physicalIndex);
    if (!alias || alias.effectiveOwnerPhysicalIndex !== owner || alias.decision !== 'keep-inherited-owner-color') {
      throw new Error(`Linked palette #${palette.physicalIndex} would inherit changed colors from owner #${owner}. Select it and review its link handling first.`);
    }
  }
  return tables;
}

function paletteRows(parsed, inventory, candidateTables) {
  const reviewed = new Map(inventory.palettes.map(item => [item.physicalIndex, item]));
  if (parsed.palettes.length !== reviewed.size) throw new Error('The SFF palette count differs from the reviewed Family inventory.');
  return parsed.palettes.map((entry, index) => {
    const evidence = reviewed.get(index);
    const owner = resolveStored(parsed.palettes, index, 'Palette');
    if (!evidence || evidence.coordinate.group !== entry.group || evidence.coordinate.number !== entry.number ||
        evidence.dataSize !== entry.dataSize || evidence.effectiveOwnerPhysicalIndex !== owner.index ||
        (!entry.dataSize && evidence.link !== entry.link)) {
      throw new Error(`Palette #${index} has different ownership or identity from the reviewed Family inventory.`);
    }

    const ownTable = candidateTables.get(index);
    const keepLink = !entry.dataSize && !ownTable?.materialized;
    if (keepLink) {
      let target = parsed.palettes[entry.link];
      while (!target.dataSize) {
        if (candidateTables.get(target.index)?.materialized) {
          throw new Error(`Palette #${index} would change effective owner because an intermediate palette #${target.index} was materialized. Review that dependent palette first.`);
        }
        target = parsed.palettes[target.link];
      }
    }

    // Encoders compare the projected RGBA of both sides of each link.
    const finalColors = ownTable?.colors || candidateTables.get(owner.index)?.colors || owner.colorsRgba;
    const colorsHash = sha(Buffer.from(finalColors.flat()));
    return {
      entryId: `palette:${index}`, group: entry.group, number: entry.number, colors: finalColors.map(color => color.slice()),
      ...(keepLink ? { contentLinkTargetEntryId: `palette:${entry.link}` } : {}),
      source: { relativePath: `embedded/palette-${index}.rgba`, byteHash: colorsHash, decodedHash: colorsHash,
        width: 16, height: 16, provenance: { familyCandidate: true } }
    };
  });
}
function sourceOwner(parsed, index) { let entry = parsed.sprites[index], seen = new Set(); while (entry && !entry.dataSize) { if (seen.has(entry.index)) throw new Error('Sprite link cycle.'); seen.add(entry.index); entry = parsed.sprites[entry.link]; } if (!entry) throw new Error(`Sprite #${index} has no stored owner.`); return entry; }
function buildV20(parsed, input, palettes) {
  const mapped = input.topologyCandidate.imageRemaps, remapOwners = new Set(mapped.map(item => item.dataOwnerPhysicalIndex)), oldToNew = input.topologyCandidate.slotTopology.reduce((out, slot) => { if (slot.kind === 'source') out[slot.sourceIndex] = slot.destinationIndex; return out; }, {}), decoded = {};
  const sprites = parsed.sprites.map((entry, index) => { const owner = resolveStored(parsed.sprites, index, 'sprite'), pixels = remapOwners.has(owner.index) ? remapPlane(owner.decodedIndexes, oldToNew) : Buffer.from(owner.decodedIndexes); decoded[`sprite:${index}`] = pixels; return { entryId: `sprite:${index}`, group: entry.group, number: entry.number, width: entry.width, height: entry.height, axisX: entry.axisX, axisY: entry.axisY, pixels: { kind: 'indexed8', decodedHash: sha(pixels) }, paletteEntryId: `palette:${entry.paletteIndex}`, ...(entry.dataSize ? {} : { contentLinkTargetEntryId: `sprite:${entry.link}` }), source: { kind: 'complete-image', relativePath: `embedded/sprite-${index}.raw`, byteHash: sha(pixels), decodedHash: sha(pixels), provenance: { familyCandidate: true } } }; });

  const storage = {}; sprites.forEach(row => { if (row.contentLinkTargetEntryId) storage[row.entryId] = 'share-identical'; }); palettes.forEach(row => { if (row.contentLinkTargetEntryId) storage[row.entryId] = 'share-identical'; });
  const specification = createSffBuildSpecificationV2({ planId: `palette-family-${input.topologyCandidate.candidateHash.slice(0, 16)}`, selection: { targetId: 'sff-v2.0', backendId: 'ikemaker-builtin-sff-v2.0' }, archive: { identity: path.basename(input.sffFilename) }, logical: { sourceRoot: 'embedded', sprites, palettes, provenance: { paletteFamily: true } }, encodingIntent: { compression: { default: 'raw8' }, crop: { default: 'none' }, storage: { byEntryId: storage }, paletteMode: 'embedded', backendOptions: { 'ikemaker-builtin-sff-v2.0': {} } }, capabilityRequest: { requiredFeatures: ['transparency.index0-binary'] }, review: { familySummaryHash: input.colorSummary.summaryHash } });
  return { bytes: createSffV20Raw8Bytes(specification, { decodedPixelsByEntryId: decoded }), specification };
}
function buildV21(sourceBytes, parsed, input, palettes) {
  const remapOwners = new Set(input.topologyCandidate.imageRemaps.map(item => item.dataOwnerPhysicalIndex)), oldToNew = input.topologyCandidate.slotTopology.reduce((out, slot) => { if (slot.kind === 'source') out[slot.sourceIndex] = slot.destinationIndex; return out; }, {}), sources = new Map();
  const sprites = parsed.sprites.map((entry, index) => { const owner = sourceOwner(parsed, index), isIndexed = entry.format === FORMAT_PNG8; let png = Buffer.from(sourceBytes.subarray(owner.dataOffset + 4, owner.dataOffset + owner.dataSize)), decodedHash = isIndexed ? owner.decodedIndexHash : owner.decodedPixelHash;
    if (isIndexed && remapOwners.has(owner.index)) { const decoded = readIndexedPng(png), pixels = remapPlane(decoded.indices, oldToNew); const palette = palettes[entry.paletteIndex].colors; png = encodeIndexedPng({ width: entry.width, height: entry.height }, pixels, palette); decodedHash = sha(pixels); }
    const relativePath = `embedded/sprite-${index}.png`; sources.set(relativePath, png); const format = entry.format === FORMAT_PNG8 ? 'png8' : entry.format === FORMAT_PNG24 ? 'png24' : 'png32'; return { entryId: `sprite:${index}`, group: entry.group, number: entry.number, axisX: entry.axisX, axisY: entry.axisY, colorDepth: entry.colorDepth, format, compression: format, paletteId: isIndexed ? `palette:${entry.paletteIndex}` : null, duplicatePolicy: entry.dataSize ? 'preserve-separate' : 'share-identical', ...(entry.dataSize ? {} : { linkTargetEntryId: `sprite:${entry.link}` }), crop: { mode: 'none', axisDeltaX: 0, axisDeltaY: 0 }, source: { relativePath, byteHash: sha(png), decodedHash, width: entry.width, height: entry.height, provenance: { familyCandidate: true } } }; });
  const paletteSpecs = palettes.map(row => ({ ...row, tableOrder: 'sff', duplicatePolicy: row.contentLinkTargetEntryId ? 'share-identical' : 'preserve-separate', ...(row.contentLinkTargetEntryId ? { linkTargetEntryId: row.contentLinkTargetEntryId } : {}) }));
  const formats=[...new Set(sprites.map(row=>row.format))],requirements=['sff-v2.1','preserve-authored-physical-order','immutable-source-snapshots','candidate-before-adoption',...formats.map(format=>`sprite-${format}`),...(palettes.length?['embedded-palettes']:['true-color'])],specification=createSffBuildSpecification({planId:`palette-family-${input.topologyCandidate.candidateHash.slice(0,16)}`,sourceRoot:'embedded',target:{archiveIdentity:path.basename(input.sffFilename),archiveFingerprint:null,sffVersion:'2.1'},requirements,sprites,palettes:paletteSpecs,decisions:[],options:{shared:{fullRebuild:true},backends:{}}});
  return { bytes: createSffV21Bytes(specification, { sources }), specification };
}
function metadataCandidate(input, sourceHash, candidateHash, templateResult = null, syncedPlan = null) {
  const document = domain.normalizeRegistry(input.metadataDocument), next = clone(document), archive = next.archives[input.archiveKey]; if (!archive) throw new Error('Palette metadata archive binding is missing.');
  next.revision += 1; if(templateResult){const zoneDocument=JSON.parse(templateResult.metadataBytes.toString('utf8')),recordId=templateRecordId(input.templateSync.authority.filename),record={recordId,filenameHint:path.resolve(input.templateSync.authority.filename),templateByteHash:templateResult.pngHash,indexPlaneHash:templateResult.indexPlaneHash,paletteHash:templateResult.paletteHash,familyPlanHash:input.templateSync.plan.planHash,fullySynchronized:templateResult.fullySynchronized,zoneDocument,updatedAt:input.now||new Date().toISOString()},priorId=archive.primaryTemplateRecordId||'',prior=(archive.templateRecords||[]).find(item=>item.recordId===priorId),others=(archive.templateRecords||[]).filter(item=>item.recordId!==recordId&&item.recordId!==priorId);archive.templateRecords=[...others,...(prior&&prior.recordId!==recordId?[prior]:[]),record].slice(-32);archive.primaryTemplateRecordId=recordId;} if(syncedPlan?.outputs?.length){const byId=new Map(syncedPlan.outputs.map(item=>[item.recordId,item]));archive.syncedPaletteImages=(archive.syncedPaletteImages||[]).map(item=>byId.has(item.recordId)?{...item,priorOutputHash:byId.get(item.recordId).candidateHash,colorHash:byId.get(item.recordId).colorHash,updatedAt:input.now||new Date().toISOString()}:item);} archive.familyOperations = [...(archive.familyOperations || []), { operationId: input.operationId, sourceSffHash: sourceHash, candidateSffHash: candidateHash, inventoryHash: input.topologyCandidate.inventoryHash, expansionPlanHash: input.topologyCandidate.expansionPlanHash, topologyCandidateHash: input.topologyCandidate.candidateHash, topologyMappingHash: input.topologyCandidate.topologyMappingHash, colorSummaryHash: input.colorSummary.summaryHash, templatePlanHash: input.templateSync?.plan?.planHash||'', templateFullySynchronized: input.templateSync ? Boolean(input.templateSync.plan.fullySynchronized) : true, aliasDecisions: clone(input.topologyCandidate.aliasDecisions), createdAt: input.now || new Date().toISOString() }].slice(-50);
  return Buffer.from(`${JSON.stringify(next, null, 2)}\n`);
}
function buildCandidate(input) {
  const sourceBytes = fs.readFileSync(input.sffFilename), bound = assertBound(input, sourceBytes), targetVersion=sourceBytes[15]===2&&sourceBytes[25]===0?'2.0':sourceBytes[15]===2&&sourceBytes[25]===1?'2.1':'';
  const sourceParsed = targetVersion==='2.0' ? assertSffV20Raw8(sourceBytes) : targetVersion==='2.1' ? assertSffV21Mixed(sourceBytes) : null; if (!sourceParsed) throw new Error('Palette-family candidate writer supports exact SFF v2.0 and v2.1 archives only.');
  const attachedTemplateRecordId=input.templateSync?templateRecordId(input.templateSync.authority.filename):'',priorPrimaryRecordId=input.archiveMetadata.primaryTemplateRecordId||'',templatePrimaryChanges=Boolean(input.templateSync&&priorPrimaryRecordId!==attachedTemplateRecordId),templateTopologyChanges=Boolean(input.templateSync?.plan&&(input.templateSync.plan.decisions?.some(item=>item.mode!=='defer')||input.templateSync.plan.migratedSourceIndexes?.length)),templateRecordUpdated=Boolean(input.templateSync&&(templateTopologyChanges||templatePrimaryChanges)),tables = finalTables(input, bound.inventory, bound.summary), paletteSpecs = paletteRows(sourceParsed, bound.inventory, tables), built = targetVersion==='2.0' ? buildV20(sourceParsed, input, paletteSpecs) : buildV21(sourceBytes, sourceParsed, input, paletteSpecs), candidateHash = hash(built.bytes),templateResult=templateRecordUpdated?templateSync.buildCandidate(input.templateSync):null,templateHasChanges=Boolean(templateResult&&templateResult.pngHash!==input.templateSync.authority.byteHash),registrations=(input.archiveMetadata.syncedPaletteImages||[]).filter(item=>item.enabled!==false&&item.templateRecordId===attachedTemplateRecordId),syncPalettes=bound.inventory.palettes.map(item=>({physicalIndex:item.physicalIndex,coordinate:item.coordinate,colors:paletteSpecs[item.physicalIndex].colors})),syncedPlan=templateResult&&registrations.length?syncedImages.createPlan({templatePngBytes:templateResult.pngBytes,templatePlanHash:input.templateSync.plan.planHash,templateZoneHash:sha(templateResult.metadataBytes),palettes:syncPalettes,registrations}):null, metadataBytes = metadataCandidate(input, hash(sourceBytes), candidateHash,templateResult,syncedPlan);
  const templateManifest=input.templateSync?{attached:true,recordId:attachedTemplateRecordId,priorPrimaryRecordId,primaryChanges:templatePrimaryChanges,recordUpdated:templateRecordUpdated,planHash:input.templateSync.plan.planHash,authorityHash:input.templateSync.authority.authorityHash,sourceFilename:path.resolve(input.templateSync.authority.filename),sourcePngHash:input.templateSync.authority.byteHash,sourceMetadataHash:input.templateSync.authority.metadataHash,fullySynchronized:Boolean(input.templateSync.plan.fullySynchronized),hasChanges:templateHasChanges,candidatePath:templateHasChanges?path.resolve(`${input.candidatePath}.template.png`):'',candidatePngHash:templateResult?.pngHash||'',candidateMetadataHash:templateResult?.metadataHash||'',verificationHash:templateResult?.verification?.verificationHash||''}:{attached:false,fullySynchronized:true,hasChanges:false,primaryChanges:false,recordUpdated:false};
  const syncedManifest=syncedPlan?{planHash:syncedPlan.planHash,verificationHash:syncedImages.verifyPlan(syncedPlan,{templatePngBytes:templateResult.pngBytes}).verificationHash,outputs:syncedPlan.outputs.map(item=>({...item,candidatePath:path.resolve(`${input.candidatePath}.sync-${sha(item.recordId).slice(0,12)}.png`)}))}:{planHash:'',verificationHash:'',outputs:[],deferred:registrations.length&&!templateResult};
  const body = { schema: SCHEMA, version: VERSION, operationId: input.operationId, candidateOnly: true, adopted: false, sourceSffPath:path.resolve(input.sffFilename),sourceMetadataPath:path.resolve(input.metadataFilename),sourceSffHash: hash(sourceBytes), sourceMetadataHash: hash(fs.readFileSync(input.metadataFilename)), candidateSffHash: candidateHash, candidateMetadataHash: hash(metadataBytes), inventoryHash: bound.inventory.inventoryHash, expansionPlanHash: bound.expansion.planHash, topologyCandidateHash: input.topologyCandidate.candidateHash, colorSummaryHash: bound.summary.summaryHash, targetVersion, candidatePath: path.resolve(input.candidatePath), metadataCandidatePath: path.resolve(`${input.candidatePath}.domains.json`),template:templateManifest,syncedImages:syncedManifest };
  const manifest = { ...body, manifestHash: sha(body) },writes=[[manifest.candidatePath,built.bytes],[manifest.metadataCandidatePath,metadataBytes]];if(templateHasChanges)writes.push([templateManifest.candidatePath,templateResult.pngBytes]);for(const output of syncedManifest.outputs)writes.push([output.candidatePath,syncedPlan.candidateBytes[output.recordId]]);transactionalWriteSet(fs,writes, { label: 'palette-family-candidate', allowExisting: false, journal: false });
  return verifyCandidate({ ...input, manifest });
}
function semanticSnapshot(report, version) { return { version, sprites: report.sprites.map(item => ({ identity: [item.group, item.number], axis: [item.axisX, item.axisY], dimensions: [item.width, item.height], link: item.dataSize ? null : item.link, paletteIndex: item.paletteIndex, decodedHash: version === '2.0' ? resolveStored(report.sprites, item.index, 'sprite').decodedIndexHash : item.format === FORMAT_PNG8 ? item.decodedIndexHash : item.decodedPixelHash })), palettes: report.palettes.map(item => {let owner=item,seen=new Set();while(owner&&!owner.dataSize){if(seen.has(owner.index))throw new Error('Palette link cycle.');seen.add(owner.index);owner=report.palettes[owner.link];}return{ identity: [item.group, item.number], link: item.dataSize ? null : item.link, colorsHash: sha(Buffer.from(owner.colorsRgba.flat())) };}) }; }
function assertManifestPaths(input, manifest) {
  const same=(actual,expected,label)=>{if(path.resolve(String(actual||''))!==path.resolve(String(expected||'')))throw new Error(`Palette-family candidate ${label} path does not match the reviewed writer destination.`);};
  same(manifest.sourceSffPath,input.sffFilename,'active SFF');
  same(manifest.sourceMetadataPath,input.metadataFilename,'active metadata');
  same(manifest.candidatePath,input.candidatePath,'SFF candidate');
  same(manifest.metadataCandidatePath,`${input.candidatePath}.domains.json`,'metadata candidate');
  if(manifest.template?.attached){
    if(!input.templateSync?.authority?.filename)throw new Error('Palette-family candidate template path has no reviewed template authority.');
    same(manifest.template.sourceFilename,input.templateSync.authority.filename,'template source');
    const expectedTemplateCandidate=manifest.template.hasChanges?`${input.candidatePath}.template.png`:'';
    if(expectedTemplateCandidate)same(manifest.template.candidatePath,expectedTemplateCandidate,'template candidate');
    else if(manifest.template.candidatePath)throw new Error('Palette-family candidate unexpectedly names a template candidate path.');
  }
  const registrations=new Map((input.archiveMetadata?.syncedPaletteImages||[]).filter(item=>item.enabled!==false).map(item=>[item.recordId,item]));
  const seen=new Set();
  for(const item of manifest.syncedImages?.outputs||[]){
    if(seen.has(item.recordId))throw new Error(`Palette-family candidate repeats synchronized image ${item.recordId}.`);seen.add(item.recordId);
    const registration=registrations.get(item.recordId);if(!registration)throw new Error(`Palette-family candidate synchronized image ${item.recordId} is not registered in the reviewed archive metadata.`);
    same(item.outputPath,registration.outputPath,`synchronized image ${item.recordId} output`);
    same(item.candidatePath,`${input.candidatePath}.sync-${sha(item.recordId).slice(0,12)}.png`,`synchronized image ${item.recordId} candidate`);
  }
}
function verifyCandidate(input) {
  const manifest = input.manifest, copy = { ...manifest }; delete copy.manifestHash; if (manifest?.schema !== SCHEMA || manifest.version !== VERSION || manifest.manifestHash !== sha(copy) || manifest.candidateOnly !== true || manifest.adopted !== false) throw new Error('Palette-family candidate manifest is invalid.');
  assertManifestPaths(input,manifest);const active = fs.readFileSync(input.sffFilename), metadata = fs.readFileSync(input.metadataFilename), candidateBytes = fs.readFileSync(manifest.candidatePath), candidateMetadata = fs.readFileSync(manifest.metadataCandidatePath); if (hash(active) !== manifest.sourceSffHash || hash(metadata) !== manifest.sourceMetadataHash) throw new Error('Active SFF or palette metadata drifted before candidate verification.'); if (hash(candidateBytes) !== manifest.candidateSffHash || hash(candidateMetadata) !== manifest.candidateMetadataHash) throw new Error('Palette-family candidate bytes were changed after build.'); const bound=assertBound(input,active),tables=finalTables(input,bound.inventory,bound.summary);
  const report = manifest.targetVersion === '2.0' ? assertSffV20Raw8(candidateBytes) : assertSffV21Mixed(candidateBytes), sourceReport = manifest.targetVersion === '2.0' ? assertSffV20Raw8(active) : assertSffV21Mixed(active); const actual = semanticSnapshot(report, manifest.targetVersion), before = semanticSnapshot(sourceReport, manifest.targetVersion);
  if (actual.sprites.length !== before.sprites.length || actual.palettes.length !== before.palettes.length) throw new Error('Candidate changed archive physical counts.'); for (let index = 0; index < actual.sprites.length; index++) { const a=actual.sprites[index], b=before.sprites[index]; if (stable({identity:a.identity,axis:a.axis,dimensions:a.dimensions,paletteIndex:a.paletteIndex,link:a.link}) !== stable({identity:b.identity,axis:b.axis,dimensions:b.dimensions,paletteIndex:b.paletteIndex,link:b.link})) throw new Error(`Candidate changed unrelated sprite structure at physical #${index}.`); }
  const remapped=new Set(input.topologyCandidate.imageRemaps.map(item=>item.dataOwnerPhysicalIndex)),oldToNew=input.topologyCandidate.slotTopology.reduce((out,slot)=>{if(slot.kind==='source')out[slot.sourceIndex]=slot.destinationIndex;return out;},{});
  for(let index=0;index<sourceReport.sprites.length;index++){const source=sourceOwner(sourceReport,index),target=report.sprites[index];let wanted;if(manifest.targetVersion==='2.0'){const plane=remapped.has(source.index)?remapPlane(source.decodedIndexes,oldToNew):source.decodedIndexes;wanted=sha(plane);}else if(source.format===FORMAT_PNG8){const png=active.subarray(source.dataOffset+4,source.dataOffset+source.dataSize),plane=readIndexedPng(png).indices;wanted=sha(remapped.has(source.index)?remapPlane(plane,oldToNew):plane);}else wanted=source.decodedPixelHash;const observed=manifest.targetVersion==='2.0'?resolveStored(report.sprites,index,'sprite').decodedIndexHash:source.format===FORMAT_PNG8?target.decodedIndexHash:target.decodedPixelHash;if(observed!==wanted)throw new Error(`Candidate decoded pixels differ from the exact reviewed remap at sprite #${index} (${observed} != ${wanted}).`);}
  const wantedPalettes = paletteRows(sourceReport, bound.inventory, tables);
  for (const [index, wanted] of wantedPalettes.entries()) {
    const actual = report.palettes[index];
    const owner = resolveStored(report.palettes, index, 'Candidate palette');
    if (actual.group !== wanted.group || actual.number !== wanted.number) throw new Error(`Candidate changed palette identity at physical #${index}.`);
    if (sha(Buffer.from(wanted.colors.flat())) !== sha(Buffer.from(owner.colorsRgba.flat()))) {
      throw new Error(`Candidate palette RGBA differs from reviewed table at physical #${index}.`);
    }
    const wantedLink = wanted.contentLinkTargetEntryId ? sourceReport.palettes[index].link : null;
    if ((actual.dataSize ? null : actual.link) !== wantedLink) throw new Error(`Candidate palette link topology differs at physical #${index}.`);
  }
  const metadataDocument=domain.normalizeRegistry(JSON.parse(candidateMetadata.toString('utf8'))),archiveMetadata=metadataDocument.archives[input.archiveKey],evidence=archiveMetadata?.familyOperations?.at(-1);if(!evidence||evidence.operationId!==manifest.operationId||evidence.candidateSffHash!==manifest.candidateSffHash||evidence.colorSummaryHash!==manifest.colorSummaryHash||evidence.topologyCandidateHash!==manifest.topologyCandidateHash)throw new Error('Candidate palette metadata lacks matching schema-v2 family evidence.');
  let templateVerification=null;if(manifest.template?.attached){const authority=templateSync.verifyAuthority(input.templateSync.authority),plan=templateSync.verifyPlan(input.templateSync.plan,authority);if(plan.planHash!==manifest.template.planHash||authority.authorityHash!==manifest.template.authorityHash||authority.byteHash!==manifest.template.sourcePngHash||Boolean(plan.fullySynchronized)!==Boolean(manifest.template.fullySynchronized))throw new Error('Template synchronization evidence changed after candidate build.');if(manifest.template.recordUpdated){if(archiveMetadata.primaryTemplateRecordId!==manifest.template.recordId)throw new Error('Candidate Palette Domain metadata does not select the reviewed template as primary.');const record=archiveMetadata.templateRecords.find(item=>item.recordId===manifest.template.recordId&&item.familyPlanHash===plan.planHash);if(!record)throw new Error('Candidate Palette Domain metadata lacks the reviewed primary-template zone record.');if(manifest.template.priorPrimaryRecordId&&manifest.template.priorPrimaryRecordId!==manifest.template.recordId&&!archiveMetadata.templateRecords.some(item=>item.recordId===manifest.template.priorPrimaryRecordId))throw new Error('Candidate Palette Domain metadata did not retain the prior primary template as archived history.');const pngBytes=manifest.template.hasChanges?fs.readFileSync(manifest.template.candidatePath):fs.readFileSync(authority.filename),metadataBytes=Buffer.from(`${JSON.stringify(record.zoneDocument,null,2)}\n`),candidate={pngBytes,metadataBytes,pngHash:manifest.template.candidatePngHash,metadataHash:manifest.template.candidateMetadataHash,indexPlaneHash:record.indexPlaneHash,paletteHash:record.paletteHash,fullySynchronized:record.fullySynchronized};templateVerification=templateSync.verifyCandidate({authority,plan,paletteColors:input.templateSync.paletteColors,candidate});if(templateVerification.verificationHash!==manifest.template.verificationHash)throw new Error('Independent template raster/zone verification changed.');}else{templateVerification={verified:true,fullySynchronized:false,deferred:true,planHash:plan.planHash};}if(evidence.templatePlanHash!==plan.planHash||Boolean(evidence.templateFullySynchronized)!==Boolean(plan.fullySynchronized))throw new Error('Family metadata does not retain the template synchronization state.');}
  let syncedVerification=null;if(manifest.syncedImages?.outputs?.length){const templatePngBytes=fs.readFileSync(manifest.template.candidatePath),outputs=manifest.syncedImages.outputs.map(({candidatePath,...item})=>item),candidateBytes={};for(const item of manifest.syncedImages.outputs)candidateBytes[item.recordId]=fs.readFileSync(item.candidatePath);const plan={schema:syncedImages.SCHEMA,version:syncedImages.VERSION,templatePlanHash:manifest.template.planHash,templatePngHash:hash(templatePngBytes),templateIndexPlaneHash:templateVerification.indexPlaneHash||readIndexedPng(templatePngBytes).indexPlaneHash,templateZoneHash:outputs[0]?.templateZoneHash||'',outputs,planHash:manifest.syncedImages.planHash,candidateBytes};syncedVerification=syncedImages.verifyPlan(plan,{templatePngBytes});if(syncedVerification.verificationHash!==manifest.syncedImages.verificationHash)throw new Error('Synchronized palette-image verification changed after candidate build.');}
  const verification = { schema: 'ikemaker.palette-family-candidate-verification', version: 1, manifestHash: manifest.manifestHash, candidateSffHash: manifest.candidateSffHash, candidateMetadataHash: manifest.candidateMetadataHash, semanticHash: sha(actual), templateVerificationHash:templateVerification?.verificationHash||'',syncedImagesVerificationHash:syncedVerification?.verificationHash||'',fullySynchronized:manifest.template?.fullySynchronized!==false&&!manifest.syncedImages?.deferred,spriteCount: actual.sprites.length, paletteCount: actual.palettes.length, verified: true }; verification.verificationHash = sha(verification); return { manifest, verification, snapshot: actual,templateVerification,syncedVerification };
}
function transactionRoot(input) { return path.join(path.dirname(input.metadataFilename), 'family-transactions', input.manifest.operationId); }
function activeTransaction(input, writes, options) { return (input.transactionalWriteSet || transactionalWriteSet)(fs, writes, options); }
function adopt(input) {
  const checked = verifyCandidate(input), { manifest } = checked; if (input.expectedVerificationHash !== checked.verification.verificationHash) throw new Error('Candidate comparison changed or was not explicitly approved.'); const root = transactionRoot(input), receiptFile = path.join(root, 'receipt.json'); if (fs.existsSync(receiptFile)) throw new Error('This palette-family operation already has a transaction receipt.'); fs.mkdirSync(root, { recursive: true });
  const active=[{filename:path.resolve(input.sffFilename),before:fs.readFileSync(input.sffFilename),after:fs.readFileSync(manifest.candidatePath),backupName:'before.sff'},{filename:path.resolve(input.metadataFilename),before:fs.readFileSync(input.metadataFilename),after:fs.readFileSync(manifest.metadataCandidatePath),backupName:'before.domains.json'}];if(manifest.template?.hasChanges)active.push({filename:path.resolve(manifest.template.sourceFilename),before:fs.readFileSync(manifest.template.sourceFilename),after:fs.readFileSync(manifest.template.candidatePath),backupName:'before.template.png'});for(const [index,item] of (manifest.syncedImages?.outputs||[]).entries())active.push({filename:path.resolve(item.outputPath),before:fs.readFileSync(item.outputPath),after:fs.readFileSync(item.candidatePath),backupName:`before.synced-${index}.png`});const receipt = { schema:'ikemaker.palette-family-adoption-receipt',version:1,operationId:manifest.operationId,status:'prepared',files:active.map(item=>({filename:item.filename,beforeHash:hash(item.before),afterHash:hash(item.after),backup:path.join(root,item.backupName)})),manifestHash:manifest.manifestHash,verificationHash:checked.verification.verificationHash,fullySynchronized:checked.verification.fullySynchronized,createdAt:input.now||new Date().toISOString() }; receipt.receiptHash=sha(receipt); transactionalWriteSet(fs, [...active.map((item,index)=>[receipt.files[index].backup,item.before]),[receiptFile,Buffer.from(`${JSON.stringify(receipt,null,2)}\n`)]], {label:'palette-family-adoption-journal',allowExisting:false,journal:false});
  let installed=false,verified;
  try { activeTransaction(input, active.map(item=>[item.filename,item.after]), {label:'palette-family-adoption',allowExisting:true,expectedHashes:Object.fromEntries(active.map(item=>[item.filename,hash(item.before)])),journal:true,aggregateJournal:true,journalRoot:path.dirname(path.dirname(input.metadataFilename))}); installed=true; verified=verifyAdopted({ ...input, receiptFile }); }
  catch(error) { try { if(installed)undoAdoption({...input,receiptFile});else recover({...input,receiptFile}); error.rolledBack=true; } catch(recoveryError) { error.recoveryError=recoveryError.message; } error.receiptFile=receiptFile; error.recoveryRequired=!error.rolledBack; throw error; }
  receipt.status='adopted'; receipt.adoptedAt=input.now||new Date().toISOString(); delete receipt.receiptHash; receipt.receiptHash=sha(receipt); transactionalWriteSet(fs, [[receiptFile,Buffer.from(`${JSON.stringify(receipt,null,2)}\n`)]], {label:'palette-family-adoption-receipt',allowExisting:true,expectedHash:hash(fs.readFileSync(receiptFile)),journal:false}); return {receiptFile,receipt,verified};
}
function readReceipt(receiptFile) { const value=JSON.parse(fs.readFileSync(receiptFile,'utf8')), copy={...value};delete copy.receiptHash;if(value.schema!=='ikemaker.palette-family-adoption-receipt'||value.version!==1||value.receiptHash!==sha(copy))throw new Error('Palette-family adoption receipt is invalid.');return value; }
function verifyAdopted(input) { const receipt=readReceipt(input.receiptFile); for(const item of receipt.files)if(hash(fs.readFileSync(item.filename))!==item.afterHash)throw new Error(`Adopted file drifted: ${item.filename}`); const report=input.manifest.targetVersion==='2.0'?assertSffV20Raw8(fs.readFileSync(input.sffFilename)):assertSffV21Mixed(fs.readFileSync(input.sffFilename));return{receiptHash:receipt.receiptHash,sffVerified:true,spriteCount:report.sprites.length,paletteCount:report.palettes.length}; }
function undoAdoption(input) { const receipt=readReceipt(input.receiptFile); const writes=[];for(const item of receipt.files){if(hash(fs.readFileSync(item.filename))!==item.afterHash)throw new Error(`Cannot undo because adopted file drifted: ${item.filename}`);const before=fs.readFileSync(item.backup);if(hash(before)!==item.beforeHash)throw new Error(`Undo backup is invalid: ${item.backup}`);writes.push([item.filename,before]);} transactionalWriteSet(fs,writes,{label:'undo-palette-family-adoption',allowExisting:true,expectedHashes:Object.fromEntries(receipt.files.map(item=>[path.resolve(item.filename),item.afterHash])),journal:true,aggregateJournal:true,journalRoot:path.dirname(path.dirname(input.metadataFilename))});return{undone:true,receiptHash:receipt.receiptHash}; }
function recover(input) { const receipt=readReceipt(input.receiptFile), states=receipt.files.map(item=>{const observed=hash(fs.readFileSync(item.filename));return observed===item.afterHash?'after':observed===item.beforeHash?'before':'drift';});if(states.every(x=>x==='after'))return{status:'adopted',receipt};if(states.every(x=>x==='before'))return{status:'rolled-back',receipt};if(states.includes('drift'))throw new Error('Recovery stopped because an active file no longer matches either journal state.');const writes=receipt.files.map(item=>{const bytes=fs.readFileSync(item.backup);if(hash(bytes)!==item.beforeHash)throw new Error(`Recovery backup is invalid: ${item.backup}`);return[item.filename,bytes]});transactionalWriteSet(fs,writes,{label:'recover-palette-family-adoption',allowExisting:true,expectedHashes:Object.fromEntries(receipt.files.map((item,index)=>[path.resolve(item.filename),states[index]==='after'?item.afterHash:item.beforeHash])),journal:true,aggregateJournal:true,journalRoot:path.dirname(path.dirname(input.metadataFilename))});return{status:'rolled-back',receipt}; }

module.exports={SCHEMA,VERSION,templateRecordId,buildCandidate,verifyCandidate,adopt,verifyAdopted,undoAdoption,recover,semanticSnapshot};
