'use strict';

const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const { hash } = require('./mutation_safety');
const catalog = require('../data/sctrl.json').find((item) => String(item.name).toLowerCase() === 'hitdef');
const { describeOption } = require('./controller_option_guidance');
const { parseHitDefs, chooseHitDef, groupedParameters, updateHitDef, newHitDef, STARTER } = require('./hitdef_model');
const { moveEditorColumn } = require('./move_editor_column');
const { trackViewerPanel } = require('./viewer_group');
const { chooseCharacterDef } = require('./character_picker');
const { resolveAssigned } = require('./related_work');
const { commandCharacter } = require('./character_command_target');
const { readSff } = require('./sff_reader');
const { assignedDefault } = require('./palette_preview');
const { stateNumberAt, previewModel } = require('./hitdef_preview_model');
const { sourceState, saveSourceDocument } = require('./source_document_save');
const { adapt } = require('./universal_toolbar_adapter');
const { SLOTS } = require('./viewer_toolbar_contract');
const { MESSAGE_TYPE, universalToolbarStyle, universalToolbarClientScript, createUniversalToolbarDispatcher } = require('./universal_toolbar_webview');
const { ExactSourceRegistry, unavailable } = require('./exact_source_routes');
const { exactStateSources } = require('./exact_state_sources');
const { malformedAssignedCnsText } = require('./assigned_state_text_dialect');
const { buildHitDefResourceAuthorities, validateHitDefResourceAuthority, MAX_DEF_BYTES:MAX_RESOURCE_DEF_BYTES, MAX_AIR_BYTES:MAX_RESOURCE_AIR_BYTES } = require('./hitdef_resource_authority');
const { MAX_SND_BYTES:MAX_RESOURCE_SND_BYTES } = require('./projectile_resource_authority');
const { buildHitDefStateAuthorities, validateHitDefStateAuthority, MAX_ASSIGNED_FILES:MAX_STATE_FILES } = require('./hitdef_state_authority');
const { MAX_SOURCE_BYTES:MAX_STATE_SOURCE_BYTES } = require('./exact_controller_resource_authority');
const { createNavigationState, projectNavigation, reduceNavigation } = require('./authoring_navigation_model');
const authoringContextRegistry = require('./authoring_context_registry');
const registerAuthoringPanel = authoringContextRegistry.registerAuthoringPanel || (()=>null);
const getContextModel = authoringContextRegistry.getContextModel || (()=>null);

let session = null;
let formDrafts=new (require('./form_drafts').FormDrafts)();
const draftKey=(file,index)=>file.toLowerCase()+'#'+index;
function safe(value) { return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026'); }
function syntaxFor(document) {
  const ext = path.extname(document.fileName).toLowerCase();
  if (ext === '.zss') return 'zss';
  if (['.cns', '.cmd', '.st', '.mfg', '.inp', '.jnp'].includes(ext)) return 'cns';
  if (ext === '.txt') {
    const text=document.getText();
    if (engineAssignedText(document.fileName)) return malformedAssignedCnsText(text) ? '' : 'cns';
    if (/^\s*\[\s*State\b/im.test(text)) return 'cns';
    return /^\s*\[\s*StateDef\s+[+-]?\d+\s*;/im.test(text) || parseHitDefs(text,'zss').length ? 'zss' : 'cns';
  }
  if (document.languageId === 'zss') return 'zss';
  if (document.languageId === 'ikemen-cns') return 'cns';
  return '';
}
function assignedFileSyntax(filename) {
  const document=openText(filename);
  return syntaxFor(document || {fileName:filename,getText:()=>fs.readFileSync(filename,'utf8')});
}
function eligible(editor) { return editor && syntaxFor(editor.document); }
const fileKey=filename=>path.resolve(filename||'').toLowerCase();
function engineAssignedText(filename){if(!/\.txt$/i.test(filename||''))return false;try{const owner=commandCharacter(filename);return Boolean(owner&&fs.existsSync(owner)&&exactStateSources(owner,currentText(owner)).some(file=>fileKey(file)===fileKey(filename)));}catch{return false;}}
function uniqueExistingCode(files){const seen=new Set(),result=[];for(const value of files||[]){if(!value||typeof value!=='string')continue;const filename=path.resolve(value),id=fileKey(filename);if(seen.has(id)||!fs.existsSync(filename)||!['.zss','.cns','.cmd','.st','.txt','.mfg','.inp','.jnp'].includes(path.extname(filename).toLowerCase()))continue;seen.add(id);result.push(filename);}return result;}
function exactOwner(document){let owners=[];try{owners=require('./viewer_navigation').associatedDefs(document.fileName)||[];}catch{}owners=owners.filter(item=>item&&fs.existsSync(item)).map(filename=>path.resolve(filename));return owners.length===1?owners[0]:'';}
function hitdefDescriptor(document,seedOwner){const assigned=seedOwner && (resolveAssigned(seedOwner).code||[]).some(file=>fileKey(file)===fileKey(document.fileName));const ownerDef=assigned?seedOwner:exactOwner(document);if(ownerDef){const root=path.dirname(ownerDef);return{type:'character',key:root,label:path.basename(root),root,ownerDef,files:[ownerDef,document.fileName]};}return{type:'project',key:path.resolve(document.fileName),label:path.basename(document.fileName),root:'',private:true,files:[path.resolve(document.fileName)]};}
function connectedHitDefFiles(document,descriptor){let assigned=[];if(descriptor.ownerDef){try{assigned=resolveAssigned(descriptor.ownerDef).code||[];}catch{}}return uniqueExistingCode([document.fileName,...assigned]);}
function hitdefNavigation(files,current,mode='tabs'){return createNavigationState({mode,items:files.map(filename=>({id:fileKey(filename),label:path.basename(filename),title:path.basename(filename),filename,kind:path.extname(filename).slice(1)})),currentId:files.some(item=>fileKey(item)===fileKey(current))?fileKey(current):(files[0]?fileKey(files[0]):null)});}
function canonicalBlockSignature(text,block){return hash(text.slice(block.start,block.end).replace(/\r\n?/g,'\n').trim());}
function hitdefReference(document,index){const syntax=syntaxFor(document),text=document.getText(),blocks=parseHitDefs(text,syntax),block=blocks[index];if(!block)return null;const signature=canonicalBlockSignature(text,block),occurrence=blocks.slice(0,index).filter(item=>canonicalBlockSignature(text,item)===signature).length;return{filename:path.resolve(document.fileName),syntax,signature,occurrence};}
function findHitDefReference(document,reference){if(!reference||fileKey(document.fileName)!==fileKey(reference.filename)||syntaxFor(document)!==reference.syntax)return null;const text=document.getText(),blocks=parseHitDefs(text,reference.syntax);let occurrence=0;for(let index=0;index<blocks.length;index++){const block=blocks[index];if(canonicalBlockSignature(text,block)!==reference.signature)continue;if(occurrence===reference.occurrence)return{block,index,line:document.positionAt(block.start).line};occurrence++;}return null;}
function hitdefSelection(owner){const reference=owner?.reference;if(!reference)return null;return{surfaceId:'code.hitdef',uri:owner.uri.toString(),reference};}
function claimHitDef(owner){if(!owner?.panel?.active||owner.disposed||!owner.contextModel)return null;return owner.contextModel.update({selection:hitdefSelection(owner),activeSurfaceId:'code.hitdef'});}
function hitdefToolbarModel(owner={}){const document=owner.document,available=Boolean(document&&!document.isClosed&&syntaxFor(document)),selected=Boolean(available&&owner.reference&&findHitDefReference(document,owner.reference)),character=owner.descriptor?.type==='character'&&Boolean(owner.descriptor.ownerDef),nav=projectNavigation(owner.navigation||hitdefNavigation([],''));const capabilities=Object.fromEntries(SLOTS.map(slot=>[slot.id,{enabled:false,reason:`${slot.label} is unavailable for the current HitDef context.`}])),enable=(id,dispatch)=>capabilities[id]={enabled:true,dispatch};for(const id of ['new','close','open','recovery','run','project','stage','viewer-browser','actions-search','suite-switch','help','settings'])enable(id,'internal:'+id);if(available&&document.isDirty&&!owner.busy)enable('save','internal:save');else capabilities.save={enabled:false,reason:owner.busy?'Wait for the current HitDef operation to finish.':available?'The complete bound code document has no unsaved changes.':'No supported bound source is available.'};if(available)enable('backup','internal:backup');if(selected)capabilities['text-source']={enabled:true,dispatch:'internal:text-source',capabilityId:'implemented.hitdef-source',resolverId:'hitdef.exact-source',routeKind:'selected-block'};else capabilities['text-source']={enabled:false,reason:'Select a current existing HitDef controller to open its exact native source.'};if(nav.visibleCount>1)capabilities['connected-resources']={enabled:true,dispatch:'internal:connected-resources',routeKind:'connected-resources'};else capabilities['connected-resources']={enabled:false,reason:'No other truthful connected code file is available.'};if(character)for(const id of ['versus','training','sprites','animations','commands','states','sounds','palettes'])enable(id,'internal:'+id);else for(const id of ['versus','training','sprites','animations','commands','states','sounds','palettes'])capabilities[id]={enabled:false,reason:`${SLOTS.find(slot=>slot.id===id)?.label||id} requires one proven character owner.`};enable('code-structure','internal:code-structure');return adapt('code.hitdef',capabilities,{resolverIds:['hitdef.exact-source']});}

function currentText(filename) {
  const open = vscode.workspace.textDocuments.find((document) => path.resolve(document.fileName).toLowerCase() === path.resolve(filename).toLowerCase());
  return open ? open.getText() : fs.readFileSync(filename, 'utf8');
}
function detectedDef(document) {
  return commandCharacter(document.fileName);
}
let cachedAttackList;
function characterAttacks(assets) {
  const files=uniqueExistingCode(assets.code);
  const constantsFile=assets.constants&&fs.existsSync(assets.constants)?assets.constants:'';
  const revision=[...new Set([...files,assets.air,constantsFile].filter(Boolean))].map(filename=>{
    const doc=openText(filename);
    return [filename,fs.statSync(filename).mtimeMs,doc?.version];
  });
  const key=JSON.stringify(revision);
  if(cachedAttackList?.key===key)return cachedAttackList.choices;
  const sources=files.map(filename=>({filename,text:currentText(filename),syntax:assignedFileSyntax(filename)}));
  const choices=require('./hitdef_attack_choices').attackChoices(sources,currentText(assets.air),require('./move_constants_model').parseConstants(constantsFile?currentText(constantsFile):'').byName);
  cachedAttackList={key,choices};
  return choices;
}
function visualModel(document, offset, defPath, requestedP1, requestedP2) {
  if (!defPath) return { state: 'unavailable', detail: 'Open a character or choose one to enable AIR/SFF previews.' };
  const assets = resolveAssigned(defPath);
  if (!assets.air || !assets.sff || !fs.existsSync(assets.air) || !fs.existsSync(assets.sff)) return { state: 'unavailable', detail: 'The chosen character DEF does not resolve an existing AIR and SFF.', defPath };
  try {
    const blocks=parseHitDefs(document.getText(),syntaxFor(document)),index=blocks.indexOf(chooseHitDef(blocks,offset));
    const linked=characterAttacks(assets).filter(choice=>fileKey(choice.filename)===fileKey(document.fileName)&&choice.index===index);
    const state=stateNumberAt(document.getText(),offset),archive=readSff(assets.sff),palette=assignedDefault(archive,assets.sff).index;
    const result=previewModel(currentText(assets.air),archive,palette,requestedP1 ?? linked[0]?.anim ?? state,requestedP2 ?? 5000);
    const attack=linked.find(choice=>choice.anim===result.p1Action);
    result.attackLabel=attack?attack.label+' · State '+attack.state+' · AIR '+attack.anim:'Manual AIR preview';
    result.sparkSetup=attack?.sparkSetup?{expression:blocks[index]?.values.sparkxy,values:attack.sparkSetup.offsets,keys:attack.sparkSetup.keys,token:hash(JSON.stringify([defPath,document.fileName,index,result.p1Action,attack.sparkSetup,assets.constants,blocks[index]?.values.sparkxy]))}:null;
    result.attackSource=attack?[attack.source,...attack.chain,path.basename(document.fileName)].join(' → '):'';
    const size = require('./pushbox_authoring').parseSizeboxes(boundedText(assets.constants, MAX_STATE_SOURCE_BYTES)).stand.box;
    return { ...result, p2StandingWidth: { front: size[2], back: -size[0] }, defPath, character: path.basename(path.dirname(defPath)), stateNumber: state, files: assets, palette: assignedDefault(archive, assets.sff) };
  } catch (error) { return { state: 'unavailable', detail: error.message, defPath }; }
}

function documentModel(document, offset, defPath = '', requestedP1, requestedP2) {
  const text = document.getText(), syntax = syntaxFor(document), blocks = parseHitDefs(text, syntax), current = chooseHitDef(blocks, offset);
  const groups = groupedParameters(catalog).map((group) => ({ ...group, parameters: group.parameters.map((parameter) => ({
    ...parameter,
    description: describeOption(parameter.name, 'HitDef'),
    value: current && current.values[parameter.key] !== undefined ? current.values[parameter.key] : STARTER[parameter.key] || '',
    enabled: Boolean(current && current.entries[parameter.key]) || (!current && Object.prototype.hasOwnProperty.call(STARTER, parameter.key))
  })) }));
  return { outputPreference:vscode.workspace.getConfiguration?.('ikemen',document.uri)?.get?.('codingLanguage','auto') || 'auto', cnsContext:require('./hitdef_model').cnsHitDefContext(text,current), formDraft:formDrafts.read(draftKey(document.fileName,current?blocks.indexOf(current):-1)), sourceHash: hash(text), file: document.fileName, fileLabel: path.basename(document.fileName), sourceState: sourceState(document, path.basename(document.fileName)), syntax, blocks: blocks.map((item, index) => ({ index, start: item.start, end: item.end })), currentIndex: current ? blocks.indexOf(current) : -1, duplicates: current ? current.duplicates : [], groups, description: catalog.description || '', url: catalog.url || '', visual: visualModel(document, current?.start ?? offset, defPath || detectedDef(document), requestedP1, requestedP2) };
}

function openText(filename){const document=(vscode.workspace.textDocuments||[]).find(item=>!item.isClosed&&fileKey(item.fileName)===fileKey(filename));return document||null;}
function boundedText(filename,limit){const document=openText(filename);if(document){const text=document.getText();return Buffer.byteLength(text,'utf8')<=limit?text:'';}if(!filename||!fs.existsSync(filename)||fs.statSync(filename).size>limit)return'';const text=fs.readFileSync(filename,'utf8');return Buffer.byteLength(text,'utf8')<=limit?text:'';}
function boundedBuffer(filename,limit){if(!filename||!fs.existsSync(filename)||fs.statSync(filename).size>limit)return null;const buffer=fs.readFileSync(filename);return buffer.length<=limit?buffer:null;}
function boundedSourceRecord(filename,limit){const document=openText(filename);if(document){const text=document.getText();return{filename:path.resolve(filename),text,available:Buffer.byteLength(text,'utf8')<=limit};}if(!filename||!fs.existsSync(filename)||fs.statSync(filename).size>limit)return{filename:path.resolve(filename||'.'),text:'',available:false};const text=fs.readFileSync(filename,'utf8');return{filename:path.resolve(filename),text,available:Buffer.byteLength(text,'utf8')<=limit};}
function hitDefResourceContext(owner,model){
 const document=owner.document,text=document.getText(),syntax=syntaxFor(document),blocks=parseHitDefs(text,syntax),index=model.currentIndex,block=blocks[index],rawDefPath=owner.descriptor?.type==='character'?owner.descriptor.ownerDef:'',defPath=rawDefPath?path.resolve(rawDefPath):'';
 let defText='',assigned={},assignedSources=[];try{defText=boundedText(defPath,MAX_RESOURCE_DEF_BYTES);assigned=defText?resolveAssigned(defPath,defText):{};assignedSources=defText?exactStateSources(defPath,defText):[];}catch{}
 const airText=assigned.air?boundedText(assigned.air,MAX_RESOURCE_AIR_BYTES):'',sndBuffer=assigned.snd?boundedBuffer(assigned.snd,MAX_RESOURCE_SND_BYTES):null,defDocument=openText(defPath);
 return{block,index,context:{generation:owner.generation,defPath,defText,defDirty:Boolean(defDocument?.isDirty),sourcePath:document.fileName,sourceText:text,syntax,blocks,assignedSources,airPath:assigned.air||'',airText,sndPath:assigned.snd||'',sndBuffer,token:()=>require('crypto').randomBytes(24).toString('hex')}};
}
function decorateHitDefResources(owner,model){const {block,index,context}=hitDefResourceContext(owner,model),built=buildHitDefResourceAuthorities(block,index,context);owner.resourceAuthorities=built.authorities;owner.resourceContext=context;owner.resourceIndex=index;owner.resourceEvidence=built.evidence;return{...model,groups:model.groups.map(group=>({...group,parameters:group.parameters.map(parameter=>({...parameter,resource:built.publicFields[parameter.key]||null}))}))};}
function hitDefStateContext(owner,model){
 const document=owner.document,text=document.getText(),syntax=syntaxFor(document),blocks=parseHitDefs(text,syntax),index=model.currentIndex,block=blocks[index],rawDefPath=owner.descriptor?.type==='character'?owner.descriptor.ownerDef:'',defPath=rawDefPath?path.resolve(rawDefPath):'',defDocument=openText(defPath);let defText='',assignedSources=[],sources=[],inventoryComplete=false;
 try{defText=boundedText(defPath,MAX_RESOURCE_DEF_BYTES);if(defText){assignedSources=exactStateSources(defPath,defText);if(assignedSources.length<=MAX_STATE_FILES){sources=assignedSources.map(filename=>({...boundedSourceRecord(filename,MAX_STATE_SOURCE_BYTES),syntax:path.extname(filename).toLowerCase()==='.zss'?'zss':'cns'}));inventoryComplete=true;}}}catch{}
 return{block,index,context:{generation:owner.generation,defPath,defText,defDirty:Boolean(defDocument?.isDirty),sourcePath:document.fileName,sourceText:text,sourceDocument:document,syntax,blocks,assignedSources,sources,inventoryComplete,token:()=>require('crypto').randomBytes(24).toString('hex')}};
}
function decorateHitDefStates(owner,model){const {block,index,context}=hitDefStateContext(owner,model),built=buildHitDefStateAuthorities(block,index,context);owner.stateAuthorities=built.authorities;owner.stateContext=context;return{...model,groups:model.groups.map(group=>({...group,parameters:group.parameters.map(parameter=>({...parameter,state:built.publicFields[parameter.key]||null}))}))};}
function decorateHitDefModel(owner,model){return decorateHitDefStates(owner,decorateHitDefResources(owner,model));}

function hitDefControlAvailability(input={}){
  const index=Number.isInteger(input.currentIndex)?input.currentIndex:-1,total=Math.max(0,Number(input.blockCount)||0),busy=Boolean(input.busy),duplicates=Math.max(0,Number(input.duplicateCount)||0),ready=input.visualState==='ready',actions=Math.max(0,Number(input.actionCount)||0),files=Math.max(0,Number(input.fileCount)||0),fileIndex=Math.max(-1,Number(input.fileIndex)||0),changed=Boolean(input.changed),spark=Boolean(input.sparkEnabled);
  const state=(enabled,reason='')=>({enabled:Boolean(enabled),reason:enabled?'':reason});
  return{
    previous:state(!busy&&index>0,busy?'Wait for the current HitDef edit to finish.':'This is the first HitDef in the file.'),
    next:state(!busy&&index>=0&&index<total-1,busy?'Wait for the current HitDef edit to finish.':index<0?'No HitDef is selected.':'This is the last HitDef in the file.'),
    apply:state(!busy&&index>=0&&!duplicates&&changed,busy?'Wait for the current HitDef edit to finish.':index<0?'Select an existing HitDef, or use New HitDef.':duplicates?'Resolve duplicate options in text before applying.':'No field changes are ready to apply.'),
    create:state(!busy,busy?'Wait for the current HitDef edit to finish.':''),
    visual:state(ready&&actions>0,ready?'The selected character has no AIR actions to preview.':'Choose a character with readable AIR and SFF files to enable preview controls.'),
    spark:state(ready&&spark,ready?'Enter two numeric sparkxy offsets before centering its marker.':'A character preview is required before centering sparkxy.'),
    filePrevious:state(!busy&&files>1&&fileIndex>0,busy?'Wait for the current HitDef edit to finish.':files<2?'No other connected code file is available.':'This is the first connected code file.'),
    fileNext:state(!busy&&files>1&&fileIndex>=0&&fileIndex<files-1,busy?'Wait for the current HitDef edit to finish.':files<2?'No other connected code file is available.':'This is the last connected code file.'),
    fileChoice:state(!busy&&files>1,busy?'Wait for the current HitDef edit to finish.':'No other connected code file is available.')
  };
}
function hitDefListboxTarget(input={}){const length=Math.max(0,Number(input.length)||0);if(!length)return-1;const index=Math.max(0,Math.min(length-1,Number(input.index)||0));if(input.key==='Home')return 0;if(input.key==='End')return length-1;if(['ArrowRight','ArrowDown'].includes(input.key))return Math.min(length-1,index+1);if(['ArrowLeft','ArrowUp'].includes(input.key))return Math.max(0,index-1);return index;}
function hitDefPostWriteFailure(action,error){const changed=action==='new'?'The new HitDef was inserted into the open document':'The HitDef changes were applied to the open document';return`${changed}, but the editor could not finish draft cleanup or refresh its view. The document is still unsaved. Do not repeat the action blindly; use Undo if the edit is unwanted, then use Follow Cursor or reopen the HitDef editor. ${error?.message||error||''}`.trim();}

function page(model,toolbarModel) { const navigation=model.navigation||projectNavigation(hitdefNavigation([model.file||'source.zss'],model.file||'source.zss'));const fallbackDocument={fileName:model.file||'source.zss',uri:{toString:()=>model.uri||''},isClosed:false,isDirty:false,getText:()=>'',positionAt:()=>({line:0})};const toolbar=require('./shared_workspace_header').html('hitdef',toolbarModel||hitdefToolbarModel({document:fallbackDocument,reference:null,navigation:hitdefNavigation([],''),descriptor:{type:'project'}}));return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>
:root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;height:100vh;overflow:hidden;font:12px var(--vscode-font-family);color:var(--vscode-foreground);background:var(--vscode-editor-background)}button,input,select{font:inherit;color:inherit;background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);padding:5px 7px}button{cursor:pointer;background:var(--vscode-button-secondaryBackground);color:var(--vscode-button-secondaryForeground,var(--vscode-foreground))}header{min-height:48px;height:auto;flex-wrap:wrap;display:flex;gap:6px;align-items:center;padding:8px;border-bottom:1px solid var(--vscode-panel-border);background:var(--vscode-editor-background)}.grow{flex:1}.file{max-width:25vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--vscode-descriptionForeground)}main{flex:1;min-height:0;display:grid;grid-template-columns:minmax(360px,520px) minmax(420px,1fr) minmax(260px,340px);gap:8px;padding:8px}.fields,.right{overflow:auto}.intro,.preview,.notice{border:1px solid var(--vscode-panel-border);padding:10px;margin-bottom:10px}.notice{color:var(--vscode-charts-yellow)}details.group{border:1px solid var(--vscode-panel-border);margin-bottom:8px}details.group>summary{cursor:pointer;padding:9px;font-weight:700;background:var(--vscode-sideBar-background)}.field{display:grid;grid-template-columns:22px minmax(120px,175px) minmax(145px,1fr);gap:7px;align-items:center;padding:6px 8px;border-top:1px solid color-mix(in srgb,var(--vscode-panel-border),transparent 45%)}.field input[type=checkbox]{width:auto}.field input[type=text]{width:100%}.name{font-family:var(--vscode-editor-font-family);font-weight:600}.name button{padding:1px 4px;margin-left:4px}.resource-link{min-width:24px;height:22px;padding:0 4px}.resource-scope{margin-left:4px;color:var(--vscode-descriptionForeground);font:10px var(--vscode-font-family)}.hint{grid-column:2/4;color:var(--vscode-descriptionForeground);font-size:11px;margin-top:-4px}.visual{min-width:0;display:grid;grid-template-rows:auto minmax(150px,1fr) auto minmax(65px,145px);border:1px solid var(--vscode-panel-border)}.visual-tools{display:flex;gap:5px;align-items:center;flex-wrap:wrap;padding:7px;background:var(--vscode-sideBar-background)}.visual-tools select{max-width:155px}.stage{position:relative;overflow:hidden;background:#152033}.stage canvas{position:absolute;inset:0;display:block;width:100%;height:100%;image-rendering:pixelated;cursor:grab}.stage canvas:active{cursor:grabbing}.timeline{overflow:auto;padding:6px;border-top:1px solid var(--vscode-panel-border)}.track{display:flex;gap:4px;min-width:max-content;margin-bottom:5px}.track-label{position:sticky;left:0;z-index:1;width:65px;background:var(--vscode-sideBar-background);padding:6px}.frame{min-width:66px;padding:4px;text-align:center}.frame.active{outline:2px solid var(--vscode-focusBorder)}.right{align-self:stretch}.preview pre{white-space:pre-wrap;max-height:40vh;overflow:auto}.primary{background:var(--vscode-button-background);color:var(--vscode-button-foreground)}.muted{color:var(--vscode-descriptionForeground)}.active{outline:2px solid var(--vscode-focusBorder)}.fields,.right{min-width:0}@media (max-width:1100px){
 body{overflow:auto;height:auto}
 .hitdef-content main{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start}
 .fields,.right{overflow:visible}
 .right{grid-column:1/-1}
 .visual{grid-template-rows:auto clamp(180px,32vh,320px) auto auto}
 .file{max-width:100%}
}
@media (max-width:760px){
 .hitdef-content main{display:flex;flex-direction:column}
 .hitdef-content main> *{width:100%}
 .visual{order:-1;grid-template-rows:auto clamp(140px,24vh,220px) auto auto}
}
@media(max-width:500px){.field{grid-template-columns:22px minmax(0,1fr)}.field input[type=text]{grid-column:2}.hint{grid-column:2}}
</style><style>${universalToolbarStyle()}.hitdef-content{display:flex;flex-direction:column;flex:1;min-height:0;overflow:hidden}.hitdef-file-nav{display:flex;align-items:center;flex-wrap:wrap;gap:4px;flex:1 0 100%}.hitdef-file-nav>input[type=range]{flex:1;min-width:100px}.hitdef-file-collection{flex:1 0 100%;margin:0;padding:4px}.hitdef-file-collection>div{display:flex;flex-wrap:wrap;gap:4px;padding-top:4px}.hitdef-file-collection .navigation-list,.hitdef-file-collection .navigation-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}body{display:flex;flex-direction:column}
.hitdef-draft-bar{position:sticky;bottom:0;z-index:2;flex:none;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:4px 8px;background:var(--vscode-editor-background,Canvas);border-top:1px solid var(--vscode-panel-border)}
.hitdef-draft-bar[hidden]{display:none}
.hitdef-readout{padding:5px 7px;overflow-wrap:anywhere;font-size:12px}
.hitdef-readout p{margin:2px 0}
@media(max-width:1100px),(max-height:650px){
 body{height:auto;min-height:100vh;overflow:auto}
 .hitdef-content{overflow:visible;flex:0 0 auto}
 .hitdef-content:has(.hitdef-draft-bar:not([hidden])){padding-bottom:64px}
 .hitdef-draft-bar{position:fixed;left:0;right:0;bottom:0}
 .hitdef-content main{height:auto;flex:0 0 auto;align-items:start}
 .hitdef-content .fields,.hitdef-content .right{overflow:visible}
 .timeline{min-width:0}
}
</style></head><body>${toolbar}<div class="hitdef-content"><header aria-label="HitDef editor controls"><b>Universal HitDef Editor</b><span class="file" id="file"></span><button id="previous" title="Select the previous HitDef in this file" aria-label="Previous HitDef" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous HitDef</span></button><span id="count" role="status" aria-live="polite"></span><button id="next" title="Select the next HitDef in this file" aria-label="Next HitDef" data-ikm-action-icon="▶"><span data-ikm-action-label>Next HitDef</span></button><button id="follow" title="Reload the HitDef nearest the text editor cursor">Follow Cursor</button><button id="codeSource" title="Choose a connected CNS or ZSS file to edit">Code source</button><button id="chooseCharacter" title="Choose which character supplies only the AIR and SFF preview">Preview Character…</button><button id="new">New HitDef</button><button id="apply" class="primary">Apply to Code</button><label>HitDef options <select id="optionGroup" aria-label="Jump to HitDef options"></select></label><span id="saveStatus" class="muted" role="status" aria-live="polite"></span><div class="hitdef-file-nav" aria-label="Connected code file navigation"><button id="filePrevious" title="Previous connected code file" aria-label="Previous connected code file" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous connected code file</span></button><input id="fileSlider" type="range" min="1" max="1" value="1" aria-label="Connected code file"><button id="fileNext" title="Next connected code file" aria-label="Next connected code file" data-ikm-action-icon="▶"><span data-ikm-action-label>Next connected code file</span></button><span id="fileReadout" role="status" aria-live="polite">0 of 0</span><select id="fileSelect" aria-label="Choose connected code file"></select><span><button data-nav-mode="tabs">Tabs</button><button data-nav-mode="list">List</button><button data-nav-mode="cards">Cards</button></span></div><details class="hitdef-file-collection"><summary>Connected code files</summary><div id="fileCollection" role="listbox" aria-label="Connected code files"></div></details></header><main><section class="fields" aria-label="HitDef fields"><div class="intro"><b>Direct controller editing</b><p data-ikm-help="Editing HitDef fields">Common options are visible first. Expand a specialist group only when the move needs it. Checked options are written; unchecking an existing option removes that line when you apply.</p></div><div id="warning" role="alert"></div><div id="groups"></div></section><section class="visual" aria-label="HitDef visual preview"><div class="visual-tools"><button id="play">Play</button><button id="prevFrame" aria-label="Previous preview frame" title="Previous preview frame" data-ikm-action-icon="◀"><span data-ikm-action-label>Previous preview frame</span></button><button id="nextFrame" aria-label="Next preview frame" title="Next preview frame" data-ikm-action-icon="▶"><span data-ikm-action-label>Next preview frame</span></button><button hidden id="applyPlacement">Apply spark placement</button><button hidden id="resetPlacement">Reset placement</button><button id="chooseAttack">Choose attack…</button><span id="attackLabel"></span><label>P1 AIR <select id="p1Action"></select></label><label>P2 <select id="p2Action"></select></label><label title="Darken P2 only as a positioning aid. PalFX preview automatically uses P2's normal assigned palette."><input id="shadeP2" type="checkbox" checked> Position shade</label><button id="fit" aria-label="Fit preview" title="Fit preview" data-ikm-action-icon="⊡"><span data-ikm-action-label>Fit preview</span></button><button id="actual">100%</button><button id="throwCreator" title="Open the full bind and throw sequencing workspace">Throw Creator…</button></div><div class="stage"><canvas id="canvas" width="1000" height="600" tabindex="0" role="img" aria-label="HitDef character preview. Ctrl or Command + wheel zooms; drag empty space to pan; drag the spark marker to draft sparkxy. The sparkxy text field is the keyboard-editable alternative." title="Ctrl or Command + wheel zooms. Drag the yellow spark to draft sparkxy, or drag empty space to pan. Double-click to center."></canvas></div><section class="hitdef-readout" aria-label="Attack and hit reaction"><p><b>AIR timing</b> <span id="attackTiming" title="Zero-based Clsn1 ticks on the first animation pass. State logic determines when control returns."></span></p><p><b>P2 get-hit</b> <span id="hitReaction"></span></p><p><b>Hit spark</b> <span id="hitSpark" title="Standing P2 width and the preview positions determine the marker. In-engine contact can differ."></span></p></section><div class="timeline"><div id="visualStatus" class="muted" role="status" aria-live="polite"></div><div id="p1Track" class="track" aria-label="Player 1 animation frames"></div><div id="p2Track" class="track" aria-label="Player 2 animation frames"></div></div></section><aside class="right"><div class="preview"><label><b>Generated controller preview</b> <select id="outputSyntax" aria-label="Generated code language"><option value="auto">Follow source</option><option value="cns">CNS</option><option value="zss">ZSS</option></select></label><span class="muted" id="outputScope"></span><pre id="preview" tabindex="0" aria-label="Generated HitDef controller preview"></pre></div><details class="preview"><summary><b>HitDef documentation</b></summary><p>${String(model.description).replace(/[&<>]/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}</p><p class="muted" data-ikm-help="Offline documentation">Descriptions below are bundled for offline use. The controller list remains the complete authority for every documented option.</p></details><div class="preview"><b>State bridge</b><p class="muted" data-ikm-help="State bridge">Use the ↗ buttons beside p1stateno and p2stateno to open their destination state. Bind controllers belong to those state flows; use Throw Creator for synchronized bind sequences.</p></div><div id="status" class="muted" role="status" aria-live="polite"></div></aside></main><footer class="hitdef-draft-bar" id="draftBar" hidden><button class="primary" id="applyDraft" aria-keyshortcuts="Control+Enter Meta+Enter">Apply to Code</button><span id="draftBarStatus" role="status"></span></footer></div><script>
const vscode=acquireVsCodeApi(),saved=vscode.getState()||{};let placementDraft=null;let model=${safe(model)},visual=model.visual,tick=0,playing=false,timer=null,zoom=Math.max(.25,Math.min(8,Number(saved.zoom)||2)),panX=Number(saved.panX)||0,panY=Number(saved.panY)||0;const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),images=new Map(),fxImages=new Map();
let autoFit=saved.autoFit??!Number.isFinite(saved.zoom);
const hitDefAvailability=${hitDefControlAvailability.toString()},hitDefListTarget=${hitDefListboxTarget.toString()};let hitDefMutationPending=false;
function draftChanged(){return[...document.querySelectorAll('[data-option]')].some(row=>{const checkbox=row.querySelector('input[type=checkbox]'),input=row.querySelector('input[type=text]');return checkbox&&input&&(checkbox.checked!==(row.dataset.authoredEnabled==='1')||input.value!==row.dataset.authoredValue)})}
function setControlState(id,state){const control=document.getElementById(id);if(!control)return;control.disabled=!state.enabled;control.setAttribute('aria-disabled',String(!state.enabled));if(!control.dataset.baseTitle)control.dataset.baseTitle=control.title||control.getAttribute('aria-label')||control.textContent.trim();control.title=state.enabled?control.dataset.baseTitle:control.dataset.baseTitle+' — unavailable: '+state.reason}
function updateControlStates(){const changed=draftChanged(),conflict=globalThis.ikemenHitdefDraftBase?.()!==undefined&&globalThis.ikemenHitdefDraftBase()!==model.sourceHash;const items=fileNavigation?.visibleItems||[],fileIndex=items.findIndex(item=>item.id===fileNavigation.currentId),availability=hitDefAvailability({currentIndex:model.currentIndex,blockCount:model.blocks.length,duplicateCount:model.duplicates.length,busy:hitDefMutationPending,changed,visualState:visual?.state,actionCount:visual?.actions?.length||0,sparkEnabled:previewSpark().length===2,fileCount:items.length,fileIndex});setControlState('previous',availability.previous);setControlState('next',availability.next);const applyState=conflict?{enabled:false,reason:'The source changed. Review and discard the stale draft first.'}:availability.apply;
setControlState('apply',applyState);setControlState('applyDraft',applyState);
document.getElementById('draftBar').hidden=!changed&&!conflict;
const status=conflict?'Source changed. Review the retained draft.':hitDefMutationPending?'Applying changes…':'Unapplied HitDef edits · Ctrl+Enter / ⌘Enter';
const barStatus=document.getElementById('draftBarStatus');if(barStatus.textContent!==status)barStatus.textContent=status;
const saveStatus=document.getElementById('saveStatus');if(saveStatus.dataset.documentStatus)showHitDefSaveState(saveStatus,changed||conflict);
for(const id of ['new','follow','chooseCharacter','throwCreator'])setControlState(id,id==='new'&&conflict?applyState:availability.create);for(const id of ['play','prevFrame','nextFrame','p1Action','p2Action','shadeP2','fit','actual'])setControlState(id,availability.visual);setControlState('findSpark',availability.spark);setControlState('filePrevious',availability.filePrevious);setControlState('fileNext',availability.fileNext);setControlState('fileSlider',availability.fileChoice);setControlState('fileSelect',availability.fileChoice)}
document.querySelector('header').style.cssText+='height:auto;min-height:48px;flex-wrap:wrap';document.querySelector('main').style.height='calc(100vh - 76px)';
const saveCodeStatus=document.getElementById('saveStatus');function showHitDefSaveState(node,draft){const text=draft?'Unapplied HitDef edits · Source: '+node.dataset.documentStatus:node.dataset.documentStatus;if(node.textContent!==text)node.textContent=text}
function renderSourceSave(state,message=''){saveCodeStatus.dataset.documentStatus=message||(!state?.available?'Source unavailable':state.dirty?'Unsaved document changes':'Saved to disk');saveCodeStatus.title=state?.filename||model.file;showHitDefSaveState(saveCodeStatus,draftChanged())}renderSourceSave(model.sourceState);window.addEventListener('message',event=>{const message=event.data;if(message.type==='sourceSaveStatus')renderSourceSave(message.state,message.message||'');if(message.type==='model'&&message.model?.sourceState)renderSourceSave(message.model.sourceState);if(message.type==='hitdefToolbarState')for(const slot of message.model?.slots||[]){const button=document.querySelector('[data-universal-slot="'+slot.id+'"]');if(!button)continue;button.disabled=!slot.enabled;button.setAttribute('aria-disabled',String(!slot.enabled));button.title=slot.enabled?slot.label:slot.label+' — unavailable: '+slot.reason;}});
let fileNavigation=${safe(navigation)};function renderFileNavigation(){const items=fileNavigation.visibleItems||[],slider=fileNavigation.slider||{},collection=document.getElementById('fileCollection');document.getElementById('fileSlider').min=slider.min||0;document.getElementById('fileSlider').max=slider.max||0;document.getElementById('fileSlider').value=slider.value||0;document.getElementById('fileReadout').textContent=slider.title||'0 of 0';document.getElementById('fileSelect').innerHTML=items.map(item=>'<option value="'+esc(item.id)+'" '+(item.id===fileNavigation.currentId?'selected':'')+'>'+esc(item.label)+'</option>').join('');collection.className='navigation-'+fileNavigation.mode;collection.innerHTML=items.map(item=>'<button role="option" aria-selected="'+String(item.id===fileNavigation.currentId)+'" tabindex="'+(item.id===fileNavigation.currentId?'0':'-1')+'" data-file-id="'+esc(item.id)+'" '+(item.id===fileNavigation.currentId?'class="active"':'')+'>'+esc(item.label)+'</button>').join('');document.querySelectorAll('[data-nav-mode]').forEach(button=>{button.classList.toggle('active',button.dataset.navMode===fileNavigation.mode);button.setAttribute('aria-pressed',String(button.dataset.navMode===fileNavigation.mode))});document.querySelectorAll('[data-file-id]').forEach(button=>{button.onclick=()=>vscode.postMessage({type:'fileNavigate',action:'select',id:button.dataset.fileId});button.onkeydown=event=>{const buttons=[...document.querySelectorAll('[data-file-id]')],at=buttons.indexOf(button),next=hitDefListTarget({length:buttons.length,index:at,key:event.key});if(next===at)return;event.preventDefault();buttons[next].focus();vscode.postMessage({type:'fileNavigate',action:'select',id:buttons[next].dataset.fileId})}});updateControlStates()}document.getElementById('filePrevious').onclick=()=>vscode.postMessage({type:'fileNavigate',action:'previous'});document.getElementById('fileNext').onclick=()=>vscode.postMessage({type:'fileNavigate',action:'next'});document.getElementById('fileSlider').oninput=()=>{const at=Number(document.getElementById('fileSlider').value)-1,item=(fileNavigation.visibleItems||[])[at];if(item)document.getElementById('fileReadout').textContent=(at+1)+' of '+fileNavigation.visibleItems.length+' · '+item.label};document.getElementById('fileSlider').onchange=()=>vscode.postMessage({type:'fileNavigate',action:'select-index',index:Number(document.getElementById('fileSlider').value)-1});document.getElementById('fileSelect').onchange=()=>vscode.postMessage({type:'fileNavigate',action:'select',id:document.getElementById('fileSelect').value});document.querySelectorAll('[data-nav-mode]').forEach(button=>button.onclick=()=>vscode.postMessage({type:'navigationMode',mode:button.dataset.navMode}));window.addEventListener('message',event=>{if(event.data.type==='navigation')fileNavigation=event.data.navigation,renderFileNavigation()});renderFileNavigation();
function parameters(){return [...document.querySelectorAll('[data-option]')].map(row=>({name:row.dataset.option,enabled:row.querySelector('input[type=checkbox]').checked,value:row.querySelector('input[type=text]').value}))}
function parameter(name){const row=document.querySelector('[data-option="'+name+'" i]');return row?{enabled:row.querySelector('input[type=checkbox]').checked,value:row.querySelector('input[type=text]').value}:{enabled:false,value:''}}function value(name,fallback=''){const p=parameter(name);return p.enabled?p.value:fallback}function tuple(name,fallback=[0,0]){const raw=value(name,'').trim();if(!raw)return fallback;const p=raw.split(',').map(part=>part.trim()?Number(part):NaN);return p.every(Number.isFinite)?p:fallback}function previewSpark(){const literal=tuple('sparkxy',[]);if(literal.length===2)return literal;const setup=visual?.sparkSetup;return setup&&setup.expression===value('sparkxy')?(placementDraft?.token===setup.token?placementDraft.values:setup.values):[]}function number(name,fallback=0){const raw=value(name,'').trim(),n=Number(raw);return raw&&Number.isFinite(n)?n:fallback}
function updateReadout(){
 const runs=visual?.attackWindows||[];
 document.getElementById('attackTiming').textContent=runs.length?runs.map(r=>r.label+' '+r.start+(r.end===null?' onward':r.end===r.start?'':'–'+r.end)).join(' · ')+' (ticks)':'No authored attack-box interval';
 const fields=[['damage','Damage'],['animtype','Reaction'],['ground.type','Ground'],['ground.hittime','Ground hit ticks'],['ground.velocity','Ground velocity'],['air.type','Air'],['air.hittime','Air hit ticks'],['air.velocity','Air velocity'],['pausetime','Hit pause'],['p2stateno','P2 state']];
 document.getElementById('hitReaction').textContent=fields.filter(([key])=>value(key)).map(([key,label])=>label+' '+value(key)).join(' · ')||'No reaction values set';
 const offset=value('sparkxy');
 document.getElementById('hitSpark').textContent=(value('sparkno')?'Animation '+value('sparkno')+' · ':'')+(offset?'sparkxy '+offset+' · '+(previewSpark().length===2?(tuple('sparkxy',[]).length!==2?'Attack setup ('+previewSpark().join(', ')+') · ':'')+'X from P2 edge, Y from P1 axis':'runtime expression'):'No sparkxy authored');
}
const outputSyntax=document.getElementById('outputSyntax');
outputSyntax.value=saved.outputSyntax || model.outputPreference || 'auto';
outputSyntax.onchange=()=>{vscode.setState({...vscode.getState(),outputSyntax:outputSyntax.value});preview()};
addEventListener('message',event=>{if(event.data?.type==='hitdefOutputLanguage'&&['auto','cns','zss'].includes(event.data.value)){outputSyntax.value=event.data.value;outputSyntax.onchange()}});
const formatHitDef=${require('./hitdef_model').generatedHitDefPreview.toString()};
function preview(){updateReadout();const fields=parameters().filter(x=>x.enabled&&x.value.trim()),language=outputSyntax.value==='auto'?model.syntax:outputSyntax.value;
 document.getElementById('preview').textContent=formatHitDef(language,fields,model.cnsContext,model.syntax);
 document.getElementById('outputScope').textContent=language===model.syntax?'  /  '+language.toUpperCase():'  /  Fields only. Review conditions and expressions. Apply edits the '+model.syntax.toUpperCase()+' source.';}
function image(info){if(!info?.src)return null;if(images.has(info.src))return images.get(info.src);const img=new Image();img.onload=draw;img.src=info.src;images.set(info.src,img);return img}
function palfx(){const time=number('palfx.time',0),mul=tuple('palfx.mul',[256,256,256]),add=tuple('palfx.add',[0,0,0]),active=parameter('palfx.time').enabled&&time!==0;return{active,time,mul:[mul[0]??256,mul[1]??256,mul[2]??256],add:[add[0]||0,add[1]||0,add[2]||0]}}
function fxImage(info,fx){const src=image(info);if(!src?.complete)return null;if(!fx.active)return src;const key=info.src+'|'+fx.mul.join(',')+'|'+fx.add.join(',');if(fxImages.has(key))return fxImages.get(key);const c=document.createElement('canvas');c.width=info.width;c.height=info.height;const x=c.getContext('2d',{willReadFrequently:true});x.imageSmoothingEnabled=false;x.drawImage(src,0,0);const data=x.getImageData(0,0,c.width,c.height);for(let i=0;i<data.data.length;i+=4)for(let n=0;n<3;n++)data.data[i+n]=Math.max(0,Math.min(255,data.data[i+n]*fx.mul[n]/256+fx.add[n]));x.putImageData(data,0,0);fxImages.set(key,c);return c}
function trackFrame(track,at){if(!track?.frames?.length)return null;let left=Math.max(0,at);for(const frame of track.frames){const duration=Math.max(1,Number(frame.time)||1);if(left<duration)return frame;left-=duration}return track.frames[track.frames.length-1]}
function total(track){return(track?.frames||[]).reduce((sum,f)=>sum+Math.max(1,Number(f.time)||1),0)}
function boxes(ctx,frame,x,y,face,color,key){if(!frame)return;ctx.strokeStyle=color;ctx.fillStyle=color+'28';for(const b of frame[key]||[]){const a=x+b[0]*face*zoom,c=x+b[2]*face*zoom,top=y+b[1]*zoom,bottom=y+b[3]*zoom;ctx.fillRect(Math.min(a,c),Math.min(top,bottom),Math.abs(c-a),Math.abs(bottom-top));ctx.strokeRect(Math.min(a,c),Math.min(top,bottom),Math.abs(c-a),Math.abs(bottom-top))}}
function arrow(ctx,x,y,velocity,color){const vx=(velocity[0]||0)*12*zoom,vy=(velocity[1]||0)*12*zoom;if(!vx&&!vy)return;ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+vx,y+vy);ctx.stroke();const a=Math.atan2(vy,vx);ctx.beginPath();ctx.moveTo(x+vx,y+vy);ctx.lineTo(x+vx-Math.cos(a-.45)*9,y+vy-Math.sin(a-.45)*9);ctx.lineTo(x+vx-Math.cos(a+.45)*9,y+vy-Math.sin(a+.45)*9);ctx.closePath();ctx.fill()}
function drawSprite(ctx,frame,x,y,face,opponent,fx){const info=frame?.image,img=opponent?fxImage(info,fx):image(info);if(!img?.complete&&!img?.getContext)return;const flip=(frame.flags||'').includes('H')?-1:1;ctx.save();ctx.translate(x+(frame.x||0)*zoom,y+(frame.y||0)*zoom);ctx.scale(face*flip*zoom,(frame.flags||'').includes('V')?-zoom:zoom);if(opponent&&document.getElementById('shadeP2').checked&&!fx.active){ctx.globalAlpha=.68;ctx.filter='brightness(.38) saturate(.55)'}ctx.imageSmoothingEnabled=false;ctx.drawImage(img,-info.axisX,-info.axisY);ctx.restore();boxes(ctx,frame,x,y,face,'#ff3b45','clsn1');boxes(ctx,frame,x,y,face,'#3d8dff','clsn2')}
function draw(){const canvas=document.getElementById('canvas'),w=Math.max(1,Math.round(canvas.clientWidth)),h=Math.max(1,Math.round(canvas.clientHeight));if(canvas.width!==w)canvas.width=w;if(canvas.height!==h)canvas.height=h;const ctx=canvas.getContext('2d');ctx.clearRect(0,0,w,h);ctx.fillStyle='#132033';ctx.fillRect(0,0,w,h);const floor=h*.78+panY,p1x=w*.42+panX,step=Math.max(16,30*zoom),gx=((p1x%step)+step)%step,gy=((floor%step)+step)%step;ctx.strokeStyle='#34475e';for(let x=gx;x<w;x+=step){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke()}for(let y=gy;y<h;y+=step){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke()}const fx=palfx(),shakeTime=number('envshake.time',0),shakeAmp=number('envshake.ampl',0),shakeFreq=number('envshake.freq',60),shakePhase=number('envshake.phase',0),shake=shakeTime!==0?Math.sin((tick+shakePhase)*shakeFreq*Math.PI/180)*shakeAmp:0;ctx.save();ctx.translate(0,shake);const snap=tuple('snap',[85,0]),p2x=p1x+(parameter('snap').enabled?snap[0]*zoom:85*zoom),p2y=floor+(parameter('snap').enabled?snap[1]*zoom:0);ctx.strokeStyle='#5cb6ff';ctx.beginPath();ctx.moveTo(0,floor);ctx.lineTo(w,floor);ctx.stroke();let p1face=number('p1facing',1)>=0?1:-1,p2face=parameter('p2facing').enabled?(number('p2facing',-1)>=0?p1face:-p1face):-p1face;if(parameter('p1getp2facing').enabled)p1face=number('p1getp2facing',-1)>=0?p2face:-p2face;drawSprite(ctx,trackFrame(visual?.p1,tick),p1x,floor,p1face,false,fx);drawSprite(ctx,trackFrame(visual?.p2,tick),p2x,p2y,p2face,true,fx);const point=sparkCanvasPoint();if(point){ctx.strokeStyle='#ffd84d';ctx.beginPath();ctx.arc(point.x,point.y-shake,8,0,Math.PI*2);ctx.stroke()}arrow(ctx,p2x,p2y,tuple('ground.velocity',[0,0]),'#ffb04d');ctx.fillStyle='#fff';ctx.fillText('P1'+(visual?.stateNumber!==null?' · State '+visual.stateNumber:''),p1x-28,floor+22);ctx.fillText('P2 · '+(fx.active?'normal palette + PalFX':'position preview'),p2x-45,p2y+22);ctx.restore();document.getElementById('visualStatus').textContent=visual?.state==='ready'?(visual.character+' · P1 Action '+visual.p1Action+' · P2 Action '+visual.p2Action+' · tick '+tick+(fx.active?' · PalFX color-accurate P2 (no darkening)':'')+(shakeTime!==0?' · envshake preview':'')):(visual?.detail||'No character preview available.')}
function fitPreview(){
 const canvas=document.getElementById('canvas');
 if(!canvas.clientWidth||!canvas.clientHeight||visual?.state!=='ready')return;
 const snap=tuple('snap',[85,0]),spark=previewSpark();
 let left=0,right=0,top=0,bottom=0;
 for(const [track,x,y] of [[visual.p1,0,0],[visual.p2,snap[0],snap[1]||0]]){
  for(const frame of track?.frames||[]){
   const image=frame.image;if(!image)continue;
   const extentX=Math.max(Math.abs(image.axisX),Math.abs(image.width-image.axisX));
   const extentY=Math.max(Math.abs(image.axisY),Math.abs(image.height-image.axisY));
   const cx=x+(frame.x||0),cy=y+(frame.y||0);
   left=Math.min(left,cx-extentX);right=Math.max(right,cx+extentX);
   if((frame.flags||'').includes('V')){top=Math.min(top,cy-extentY);bottom=Math.max(bottom,cy+extentY)}
   else{top=Math.min(top,cy-image.axisY);bottom=Math.max(bottom,cy+image.height-image.axisY)}
  }
 }
 if(spark.length===2){
  const edgeExtent=Math.max(visual.p2StandingWidth?.front||0,visual.p2StandingWidth?.back||0)+Math.abs(spark[0]);
  left=Math.min(left,snap[0]-edgeExtent);right=Math.max(right,snap[0]+edgeExtent);
  top=Math.min(top,spark[1]);bottom=Math.max(bottom,spark[1]);
 }
 const w=canvas.clientWidth,h=canvas.clientHeight;
 zoom=Math.min(8,Math.max(.01,Math.min((w-32)/Math.max(1,right-left),(h-44)/Math.max(1,bottom-top))));
 panX=w/2-w*.42-(left+right)*zoom/2;
 panY=(h-14)/2-h*.78-(top+bottom)*zoom/2;
}
function actionOptions(selected){return(visual?.actions||[]).map(a=>'<option value="'+a.number+'" '+(a.number===selected?'selected':'')+'>'+a.number+' · '+a.frames+'f / '+a.ticks+'t</option>').join('')}
function renderTrack(id,label,track){let start=0;document.getElementById(id).innerHTML='<span class="track-label">'+label+'</span>'+(track?.frames||[]).map((f,i)=>{const at=start;start+=Math.max(1,Number(f.time)||1);return'<button class="frame '+(trackFrame(track,tick)===f?'active':'')+'" data-tick="'+at+'">'+(f.image?'<img src="'+f.image.src+'" style="width:52px;height:48px;object-fit:contain;image-rendering:pixelated">':'')+'<br>'+f.group+','+f.index+' · '+f.time+'t</button>'}).join('');document.querySelectorAll('#'+id+' [data-tick]').forEach(x=>x.onclick=()=>{stop();tick=Number(x.dataset.tick);renderTracks();draw()})}
function renderTracks(){renderTrack('p1Track','P1',visual?.p1);renderTrack('p2Track','P2',visual?.p2)}
function placementButtons(){const pending=placementDraft&&placementDraft.token===visual?.sparkSetup?.token;for(const id of ['applyPlacement','resetPlacement'])document.getElementById(id).hidden=!pending;}
document.getElementById('resetPlacement').onclick=()=>{placementDraft=null;placementButtons();updateReadout();draw()};
document.getElementById('applyPlacement').onclick=()=>{if(placementDraft&&placementDraft.token===visual?.sparkSetup?.token)vscode.postMessage({type:'applySparkPlacement',...placementDraft})};
function renderVisual(){if(placementDraft?.token!==visual?.sparkSetup?.token)placementDraft=null;placementButtons();updateReadout();const attackLabel=document.getElementById("attackLabel");attackLabel.textContent=visual?.attackLabel||"";attackLabel.title=visual?.attackSource||"";const p1=document.getElementById('p1Action'),p2=document.getElementById('p2Action');p1.innerHTML=actionOptions(visual?.p1Action);p2.innerHTML=actionOptions(visual?.p2Action);if(visual?.p1Action!==undefined)p1.value=visual.p1Action;if(visual?.p2Action!==undefined)p2.value=visual.p2Action;tick=0;images.clear();fxImages.clear();renderTracks();if(autoFit)fitPreview();draw();updateControlStates()}
function stop(){playing=false;clearInterval(timer);document.getElementById('play').textContent='Play'}function play(){if(playing)return stop();playing=true;document.getElementById('play').textContent='Pause';timer=setInterval(()=>{const end=Math.max(total(visual?.p1),total(visual?.p2),1);tick=(tick+1)%end;renderTracks();draw()},1000/60)}function step(amount){stop();const end=Math.max(total(visual?.p1),total(visual?.p2),1);tick=(tick+amount+end)%end;renderTracks();draw()}
function resourceControl(p){const r=p.resource;if(!r)return'';if(r.available){const label=r.kind==='air'?'AIR '+r.action:'SND '+r.group+','+r.index;return'<button class="resource-link" data-resource-route="'+esc(r.route)+'" title="Open exact assigned '+esc(label)+' in its existing viewer">↗</button>'}return r.scope==='engine-common'?'<small class="resource-scope" title="This is an engine-common resource, not a character-local file reference.">common</small>':''}
function stateControl(p){const s=p.state;if(!s)return'';return s.available?'<button class="resource-link" data-state-route="'+esc(s.route)+'" title="Open exact assigned StateDef '+s.state+' in '+esc(s.file)+'">↗</button>':'<button class="resource-link" disabled title="'+esc(s.reason)+'">↗</button>'}
const optionGroup=document.getElementById('optionGroup');
optionGroup.onchange=()=>{
 const group=document.querySelectorAll('#groups > details')[optionGroup.selectedIndex-1];
 if(!group)return;
 group.open=true;
 const summary=group.querySelector('summary');
 summary.focus();
 summary.scrollIntoView({block:'start'});
 optionGroup.selectedIndex=0;
};
function syncExactLinks(row){const checkbox=row.querySelector('input[type=checkbox]'),input=row.querySelector('input[type=text]'),unchanged=Boolean(checkbox&&input&&checkbox.checked===(row.dataset.authoredEnabled==='1')&&input.value===row.dataset.authoredValue);row.querySelectorAll('[data-state-route],[data-resource-route]').forEach(button=>{if(!button.dataset.exactTitle)button.dataset.exactTitle=button.title;button.disabled=!unchanged;button.title=unchanged?button.dataset.exactTitle:'Apply or discard this field draft before exact source navigation.'})}
function focusSnapshot(){const active=document.activeElement;if(!active||active===document.body)return null;const row=active.closest?.('[data-option]');if(row)return{option:row.dataset.option,kind:active.matches('input[type=checkbox]')?'checkbox':active.matches('input[type=text]')?'text':'',start:active.selectionStart,end:active.selectionEnd};return active.id?{id:active.id}:null}
function restoreFocus(snapshot){if(!snapshot)return;let target=snapshot.id?document.getElementById(snapshot.id):[...document.querySelectorAll('[data-option]')].find(row=>row.dataset.option===snapshot.option)?.querySelector(snapshot.kind==='checkbox'?'input[type=checkbox]':'input[type=text]');if(!target||target.disabled)return;target.focus({preventScroll:true});if(snapshot.kind==='text'&&Number.isInteger(snapshot.start))target.setSelectionRange(snapshot.start,snapshot.end)}
function render(){document.getElementById('codeSource').textContent='Code source: '+model.syntax.toUpperCase();optionGroup.replaceChildren(new Option('Choose a group…',''),...model.groups.map(g=>new Option(g.label+' · '+g.parameters.length,g.id)));const retainedFocus=focusSnapshot();document.body.dataset.codeLanguage=model.syntax==='zss'?'zss':'ikemen-cns';document.getElementById('file').textContent=model.fileLabel;document.getElementById('count').textContent=model.currentIndex<0?'No HitDef':(model.currentIndex+1)+' / '+model.blocks.length;document.getElementById('warning').innerHTML=model.duplicates.length?'<div class="notice">Duplicate options must be resolved in text before applying: '+esc([...new Set(model.duplicates)].join(', '))+'</div>':'';document.getElementById('groups').innerHTML=model.groups.map(g=>'<details class="group" '+(g.open?'open':'')+'><summary>'+esc(g.label)+' · '+g.parameters.length+'</summary>'+g.parameters.map(p=>'<div class="field" data-option="'+esc(p.name)+'" data-authored-enabled="'+(p.enabled?'1':'0')+'" data-authored-value="'+esc(p.value)+'" title="'+esc(p.description)+'"><input type="checkbox" '+(p.enabled?'checked':'')+' aria-label="Include '+esc(p.name)+'"><span class="name">'+esc(p.name)+(p.required?' *':'')+stateControl(p)+resourceControl(p)+'</span><input type="text" data-ikemen-map-field="expression" data-ikemen-map-id="hitdef-'+esc(p.key)+'" aria-label="'+esc(p.name)+' value" value="'+esc(p.value)+'" placeholder="'+esc(p.placeholder||'value')+'"><span class="hint" data-ikm-help="'+esc(p.name)+'">'+esc(p.description)+'</span></div>').join('')+'</details>').join('');document.querySelectorAll('.field').forEach(row=>{row.querySelectorAll('input').forEach(input=>input.addEventListener('input',()=>{syncExactLinks(row);preview();fxImages.clear();draw();updateControlStates()}));syncExactLinks(row)});document.querySelectorAll('[data-state-route]').forEach(x=>x.onclick=()=>vscode.postMessage({type:'openHitDefStateRoute',route:x.dataset.stateRoute}));document.querySelectorAll('[data-resource-route]').forEach(x=>x.onclick=()=>vscode.postMessage({type:'openHitDefResourceRoute',route:x.dataset.resourceRoute}));globalThis.ikemenRestoreHitdefDraft?.();document.querySelectorAll('.field').forEach(syncExactLinks);preview();renderVisual();updateControlStates();restoreFocus(retainedFocus)}
function postMutation(type){if(hitDefMutationPending)return;hitDefMutationPending=true;updateControlStates();document.getElementById('status').textContent=type==='apply'?'Applying HitDef to the open document…':'Inserting a new HitDef…';vscode.postMessage({type,file:model.file,index:model.currentIndex,sourceHash:globalThis.ikemenHitdefDraftBase(),changes:parameters()})}
document.getElementById('apply').onclick=document.getElementById('applyDraft').onclick=()=>postMutation('apply');
document.getElementById('groups').addEventListener('keydown',event=>{
 if(event.key!=='Enter'||(!event.ctrlKey&&!event.metaKey)||event.isComposing)return;
 event.preventDefault();if(!event.repeat)document.getElementById('applyDraft').click();
});
document.getElementById('chooseAttack').onclick=()=>vscode.postMessage({type:'chooseAttack'});document.getElementById('codeSource').onclick=()=>vscode.postMessage({type:'chooseCodeSource'});document.getElementById('new').onclick=()=>postMutation('new');document.getElementById('follow').onclick=()=>vscode.postMessage({type:'follow'});document.getElementById('chooseCharacter').onclick=()=>vscode.postMessage({type:'chooseCharacter'});document.getElementById('previous').onclick=()=>vscode.postMessage({type:'select',index:model.currentIndex-1});document.getElementById('next').onclick=()=>vscode.postMessage({type:'select',index:model.currentIndex+1});document.getElementById('play').onclick=play;document.getElementById('prevFrame').onclick=()=>step(-1);document.getElementById('nextFrame').onclick=()=>step(1);document.getElementById('p1Action').onchange=e=>vscode.postMessage({type:'previewActions',p1:Number(e.target.value),p2:Number(document.getElementById('p2Action').value)});document.getElementById('p2Action').onchange=e=>vscode.postMessage({type:'previewActions',p1:Number(document.getElementById('p1Action').value),p2:Number(e.target.value)});document.getElementById('shadeP2').onchange=draw;document.getElementById('throwCreator').onclick=()=>vscode.postMessage({type:'throwCreator'});document.getElementById('fit').onclick=()=>{autoFit=true;fitPreview();vscode.setState({...vscode.getState(),autoFit,zoom,panX,panY});draw()};document.getElementById('actual').onclick=()=>{autoFit=false;zoom=1;panX=panY=0;vscode.setState({...vscode.getState(),autoFit,zoom,panX,panY});draw()};
const canvas=document.getElementById('canvas');let drag=null,pointer=null;
const findSparkButton=document.createElement('button');findSparkButton.id='findSpark';findSparkButton.textContent='Find Spark';findSparkButton.title='Pan the view to the current hit spark without changing sparkxy';document.getElementById('actual').after(findSparkButton);
function canvasPoint(e){const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height,dx:canvas.width/r.width,dy:canvas.height/r.height}}
function sparkCanvasPoint(){
 const spark=previewSpark();if(spark.length!==2)return null;
 const w=canvas.clientWidth,h=canvas.clientHeight,snap=tuple('snap',[85,0]),p2x=w*.42+panX+snap[0]*zoom;
 const p1before=number('p1facing',1)<0?-1:1,p2face=parameter('p2facing').enabled?(number('p2facing',-1)>=0?p1before:-p1before):-p1before;
 const p1face=parameter('p1getp2facing').enabled?(number('p1getp2facing',-1)>=0?p2face:-p2face):p1before;
 const size=visual?.p2StandingWidth||{front:16,back:16},edge=p2face!==p1face?p2face*size.front:-p2face*size.back;
 const shake=number('envshake.time',0)!==0?Math.sin((tick+number('envshake.phase',0))*number('envshake.freq',60)*Math.PI/180)*number('envshake.ampl',0):0;
 return{x:p2x+(edge-p1face*spark[0])*zoom,y:h*.78+panY+spark[1]*zoom+shake,values:spark,xDirection:-p1face};
}
findSparkButton.onclick=()=>{const point=sparkCanvasPoint();if(!point){document.getElementById('status').textContent='Enter two numeric sparkxy offsets before centering its marker.';return}autoFit=false;panX+=canvas.width/2-point.x;panY+=canvas.height/2-point.y;vscode.setState({...vscode.getState(),autoFit,zoom,panX,panY});draw();document.getElementById('status').textContent='Centered the sparkxy marker without changing its values.'};
function overSpark(e){if(tuple('sparkxy',[]).length!==2&&!visual?.sparkSetup?.keys)return null;const spark=sparkCanvasPoint();if(!spark)return null;const p=canvasPoint(e);return Math.hypot(p.x-spark.x,p.y-spark.y)<=18?spark:null}
function sparkControls(){const row=[...document.querySelectorAll('[data-option]')].find(x=>x.dataset.option.toLowerCase()==='sparkxy');return row?{row,check:row.querySelector('input[type=checkbox]'),input:row.querySelector('input[type=text]')}:null}
canvas.onpointerdown=e=>{pointer=e.pointerId;const spark=overSpark(e);if(spark)stop();drag={mode:spark?'spark':'pan',x:e.clientX,y:e.clientY,panX,panY,spark:spark?.values,xDirection:spark?.xDirection};canvas.setPointerCapture(e.pointerId)};
canvas.onpointermove=e=>{if(e.pointerId===pointer&&drag){const p=canvasPoint(e),dx=(e.clientX-drag.x)*p.dx,dy=(e.clientY-drag.y)*p.dy;if(drag.mode==='spark'){const controls=sparkControls();if(controls){const nextX=Math.round(drag.spark[0]+drag.xDirection*dx/zoom),nextY=Math.round(drag.spark[1]+dy/zoom);if(tuple('sparkxy',[]).length!==2&&visual?.sparkSetup?.keys){placementDraft={token:visual.sparkSetup.token,values:[nextX,nextY]};placementButtons();updateReadout();draw();document.getElementById('status').textContent='Placement draft: '+visual.sparkSetup.keys.join(', ');return;}controls.check.checked=true;controls.input.value=nextX+', '+nextY;preview();fxImages.clear();draw();document.getElementById('status').textContent='sparkxy position drafted. Use Apply to Code when ready.'}}else{autoFit=false;panX=drag.panX+dx;panY=drag.panY+dy;draw()}return}canvas.style.cursor=overSpark(e)?'crosshair':'grab'};
const endDrag=e=>{if(e.pointerId!==pointer)return;const controls=drag?.mode==='spark'?sparkControls():null;pointer=null;drag=null;canvas.style.cursor='grab';if(controls&&!placementDraft)controls.input.dispatchEvent(new Event('input',{bubbles:true}));vscode.setState({...vscode.getState(),autoFit,zoom,panX,panY})};canvas.onpointerup=endDrag;canvas.onpointercancel=endDrag;canvas.onlostpointercapture=endDrag;
canvas.onwheel=e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();autoFit=false;zoom=Math.max(.25,Math.min(8,zoom*(e.deltaY<0?1.12:.89)));vscode.setState({...vscode.getState(),autoFit,zoom,panX,panY});draw()};canvas.ondblclick=()=>document.getElementById('fit').click();window.addEventListener('message',e=>{if(e.data.type==='model'){stop();hitDefMutationPending=false;model=e.data.model;visual=model.visual;render()}else if(e.data.type==='visual'){stop();visual=e.data.visual;renderVisual()}else if(e.data.type==='hitdefMutationState'){hitDefMutationPending=Boolean(e.data.pending);if(e.data.message)document.getElementById('status').textContent=e.data.message;updateControlStates()}else if(e.data.type==='status'||e.data.type==='navigationStatus')document.getElementById('status').textContent=e.data.text||e.data.message||''});${require('./hitdef_drafts').clientScript()}const canvasObserver=new ResizeObserver(()=>{if(autoFit)fitPreview();draw()});canvasObserver.observe(canvas.parentElement);render();
</script><script>globalThis.ikemenNavigationSelection=()=>({sourceHash:model.sourceHash,index:model.currentIndex,defPath:visual?.defPath||'',p1Action:visual?.p1Action,p2Action:visual?.p2Action});globalThis.ikemenCanRestoreNavigation=reference=>JSON.stringify(reference)===JSON.stringify(globalThis.ikemenNavigationSelection());globalThis.ikemenRestoreNavigation=()=>{};${universalToolbarClientScript({vscodeVariable:'vscode'})}${require('./shared_workspace_header').clientScript()}${require('./viewer_close').clientScript?.()||''}</script></body></html>`; }

async function resolveEditor() {
  const owner=session,uri=owner?.uri;
  if (eligible(vscode.window.activeTextEditor) && (!uri || vscode.window.activeTextEditor.document.uri.toString() === uri.toString())) return vscode.window.activeTextEditor;
  if (uri) {
    const document = await vscode.workspace.openTextDocument(uri);
    if(session!==owner||owner.uri!==uri)return null;
    return vscode.window.visibleTextEditors.find((item) => item.document.uri.toString() === uri.toString()) || { document, selection: { active: document.positionAt(owner.offset || 0) } };
  }
  return null;
}
async function refresh(index) {
  const owner=session,uri=owner?.uri;if(!owner)return;
  const editor = await resolveEditor(); if (!editor||session!==owner||owner.uri!==uri) return;
  const document = editor.document, offset = Number.isInteger(index) && index >= 0 ? parseHitDefs(document.getText(), syntaxFor(document))[index]?.start || 0 : document.offsetAt(editor.selection.active);
  session.uri = document.uri; session.offset = offset; session.index = Number.isInteger(index) ? index : undefined;
  let model = documentModel(document, offset, session.defPath, session.p1Action, session.p2Action);
  session.document=document;session.index=model.currentIndex;session.reference=hitdefReference(document,model.currentIndex);model=decorateHitDefModel(session,model);
  if (model.visual?.defPath) session.defPath = model.visual.defPath;
  session.panel.webview.postMessage({ type: 'model', model });
  session.panel.webview.postMessage({type:'hitdefToolbarState',model:hitdefToolbarModel(session)});
  if(session.panel.active)claimHitDef(session);
}
async function resolveHitDefSource(seed, selection, ownerDef) {
  let filename = seed?.fsPath || (typeof seed === 'string' ? seed : '');
  if (!filename) {
    if (eligible(vscode.window.activeTextEditor)) return { editor: vscode.window.activeTextEditor, defPath: '' };
    const activeFile = vscode.window.activeTextEditor?.document.fileName || '';
    filename = commandCharacter(activeFile) || await chooseCharacterDef(undefined, { title: 'HitDef Editor — Choose Character' });
    if (!filename) return null;
  }
  const defPath = commandCharacter(filename, ownerDef);
  let source=filename;
  if (!/\.(?:cns|st|cmd|txt|zss|mfg|inp|jnp)$/i.test(filename)) {
    if (!defPath) {
      await vscode.window.showWarningMessage('Choose a character DEF or an assigned attack source to open the HitDef editor.');
      return null;
    }
    const files=uniqueExistingCode(resolveAssigned(defPath).code);
    if (selection) {
      source=files.find(file=>typeof selection.filename==='string' && fileKey(file)===fileKey(selection.filename));
      if (!source) {
        await vscode.window.showWarningMessage('The selected attack source is no longer assigned to this character. Reopen the move to choose its current source.');
        return null;
      }
    } else {
      // Inspect in assignment order and stop on the first attack. Open just the
      // chosen document in memory, leaving source selection inside HitDef Editor.
      const preference=vscode.workspace.getConfiguration?.('ikemen',vscode.Uri.file(defPath))?.get?.('codingLanguage','auto');
      const matching=['cns','zss'].includes(preference)?new Set(files.filter(file=>assignedFileSyntax(file)===preference)):new Set();
      const ordered=matching.size?[...matching,...files.filter(file=>!matching.has(file))]:files;
      source=ordered.find(file=>{
        try {
          const text=openText(file)?.getText() ?? fs.readFileSync(file,'utf8');
          return parseHitDefs(text,syntaxFor({fileName:file,getText:()=>text})).length>0;
        } catch { return false; }
      }) || ordered[0];
    }
    if (!source) {
      await vscode.window.showWarningMessage('This character has no existing assigned code file. Assign a state file under [Files] in its DEF, then reopen HitDef Editor.');
      return null;
    }
  }
  const document=await vscode.workspace.openTextDocument(vscode.Uri.file(source));
  if (selection?.fingerprint && hash(document.getText())!==selection.fingerprint) {
    await vscode.window.showWarningMessage('The selected attack source changed. Refresh the move and try again.');
    return null;
  }
  let offset=0;
  if (Number.isInteger(selection?.line) && selection.line>=0 && selection.line<document.lineCount) {
    const line=document.lineAt(selection.line),text=document.getText();
    const state=stateNumberAt(text,document.offsetAt(line.range.end));
    const blocks=parseHitDefs(text,syntaxFor(document));
    const first=state===null?null:blocks.find(block=>stateNumberAt(text,block.start)===state);
    offset=first?.start ?? document.offsetAt(line.range.start);
    if (!first && state!==null && blocks.length) vscode.window.showInformationMessage('This state has no HitDef. The editor lists attacks from the same source file.');
  }
  return {document,offset,defPath};
}
function validHitDefMessage(message){
  if(!message||(Object.getPrototypeOf(message)!==Object.prototype&&Object.getPrototypeOf(message)!==null)||typeof message.type!=='string')return false;try{if(JSON.stringify(message).length>100000)return false;}catch{return false;}const keys=Object.keys(message),exact=(allowed,required=[])=>keys.every(key=>allowed.includes(key))&&required.every(key=>Object.prototype.hasOwnProperty.call(message,key)),plain=value=>value&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null),validField=item=>plain(item)&&Object.keys(item).length===3&&['name','enabled','value'].every(key=>Object.prototype.hasOwnProperty.call(item,key))&&typeof item.name==='string'&&item.name.length>0&&item.name.length<=200&&typeof item.enabled==='boolean'&&typeof item.value==='string'&&item.value.length<=20000;
  if(message.type===MESSAGE_TYPE)return (exact(['type','slotId'],['slotId'])||message.slotId==='updates'&&message.configure===true&&exact(['type','slotId','configure'],['slotId','configure']))&&typeof message.slotId==='string';
  if(message.type==='applySparkPlacement')return exact(['type','token','values'],['token','values'])&&typeof message.token==='string'&&Array.isArray(message.values)&&message.values.length===2&&message.values.every(Number.isSafeInteger);
  if(message.type==='chooseAttack'||message.type==='chooseCodeSource'||message.type==='follow'||message.type==='chooseCharacter'||message.type==='throwCreator'||message.type==='saveCode')return exact(['type']);
  if(message.type==='select')return exact(['type','index'],['index'])&&Number.isInteger(message.index)&&message.index>=0&&message.index<=100000;
  if(message.type==='previewActions')return exact(['type','p1','p2'],['p1','p2'])&&Number.isFinite(message.p1)&&Number.isFinite(message.p2);
  if(message.type==='openHitDefStateRoute')return exact(['type','route'],['route'])&&typeof message.route==='string'&&/^[0-9a-f]{48}$/.test(message.route);
  if(message.type==='apply'||message.type==='new'){if(!exact(['type','file','sourceHash','changes','index'],['file','sourceHash','changes','index'])||typeof message.file!=='string'||message.file.length===0||message.file.length>4096||typeof message.sourceHash!=='string'||message.sourceHash.length===0||message.sourceHash.length>256||!Number.isInteger(message.index)||message.index < -1||message.index>100000||!Array.isArray(message.changes)||message.changes.length>500)return false;return message.changes.every(validField);}
  if(message.type==='hitdefDraft'){const draft=message.draft;return Boolean(exact(['type','file','index','draft'],['file','index','draft'])&&typeof message.file==='string'&&message.file.length>0&&message.file.length<=4096&&Number.isInteger(message.index)&&message.index>=-1&&message.index<=100000&&plain(draft)&&Object.keys(draft).length===2&&Object.prototype.hasOwnProperty.call(draft,'base')&&Object.prototype.hasOwnProperty.call(draft,'fields')&&typeof draft.base==='string'&&draft.base.length>0&&draft.base.length<=256&&Array.isArray(draft.fields)&&draft.fields.length<=500&&draft.fields.every(validField));}
  if(message.type==='hitdefDiscardDraft')return exact(['type','file','index'],['file','index'])&&typeof message.file==='string'&&message.file.length>0&&message.file.length<=4096&&Number.isInteger(message.index)&&message.index>=-1&&message.index<=100000;
  if(message.type==='fileNavigate'){if(['previous','next'].includes(message.action))return exact(['type','action'],['action']);if(message.action==='select')return exact(['type','action','id'],['action','id'])&&typeof message.id==='string'&&message.id.length<=4096;if(message.action==='select-index')return exact(['type','action','index'],['action','index'])&&Number.isInteger(message.index)&&message.index>=0&&message.index<=100000;return false;}
  if(message.type==='navigationMode')return exact(['type','mode'],['mode'])&&['tabs','list','cards'].includes(message.mode);
  if(message.type==='openHitDefResourceRoute')return exact(['type','route'],['route'])&&typeof message.route==='string'&&/^[0-9a-f]{48}$/.test(message.route);
  const schemas={ikemenCloseState:[['id','clean','busy','canKeepDraft','verified'],[]],ikemenPresetState:[['id','reference'],[]]};const schema=schemas[message.type];return Boolean(schema&&exact(['type',...schema[0],...schema[1]],schema[0]));
}
function liveHitDefCapture(owner){if(!owner||owner.disposed||owner.document?.isClosed||!owner.reference)return null;const found=findHitDefReference(owner.document,owner.reference);if(!found)return null;const text=owner.document.getText();return{reference:hitdefReference(owner.document,found.index),filename:owner.document.fileName,uri:owner.document.uri.toString(),line:found.line,start:found.block.start,end:found.block.end,fingerprint:hash(text),version:String(owner.document.version??hash(text))};}
async function openHitDefResourceRoute(owner,route,services={}){
  const authority=owner.resourceAuthorities?.get(route);if(!authority)return vscode.window.showInformationMessage('That exact HitDef resource link is stale or has already been used.');owner.resourceAuthorities.delete(route);
  const isCurrent=services.isCurrent||(()=>session===owner),execute=services.executeCommand||((...args)=>vscode.commands.executeCommand(...args));if(!isCurrent()||owner.disposed||owner.panel?.active!==true||authority.generation!==owner.generation)return vscode.window.showInformationMessage('The HitDef selection is no longer active. Nothing stale was opened.');
  const model=documentModel(owner.document,owner.offset,owner.defPath,owner.p1Action,owner.p2Action),fresh=hitDefResourceContext(owner,model),validated=validateHitDefResourceAuthority(authority,fresh.block,fresh.index,fresh.context);if(!validated)return vscode.window.showInformationMessage('The exact HitDef, assignment, or target resource changed. Nothing stale was opened.');
  const evidence=validated.evidence,origin={schema:'ikemaker.related-source-authority',version:1,controllerKind:'hitdef',resourceField:true,identity:evidence.identity,filename:evidence.sourcePath,sourceHash:evidence.sourceHash,syntax:evidence.syntax,startOffset:evidence.startOffset,endOffset:evidence.endOffset,rangeHash:evidence.rangeHash,signature:evidence.signature,occurrence:evidence.occurrence,field:validated.field,expression:validated.expression};
  if(validated.kind==='air'){const exactAuthority={schema:'ikemaker.air-action-authority',version:1,defPath:evidence.defPath,defHash:validated.defHash,filename:validated.targetPath,action:validated.action,sourceHash:validated.targetHash,line:validated.line,actionHash:validated.targetIdentityHash,origin};return execute('air.openAnimationPreview',vscode.Uri.file(validated.targetPath),{action:validated.action,exactAuthority});}
  const exactAuthority={schema:'ikemaker.snd-sound-authority',version:1,defPath:evidence.defPath,defHash:validated.defHash,filename:validated.targetPath,group:validated.group,index:validated.index,archiveIndex:validated.archiveIndex,sourceHash:validated.targetHash,identityHash:validated.targetIdentityHash,origin};return execute('snd.openExactSoundPreview',vscode.Uri.file(validated.targetPath),{group:validated.group,index:validated.index},exactAuthority);
}
async function openHitDefStateRoute(owner,route,services={}){
  const authority=owner.stateAuthorities?.get(route);if(!authority)return vscode.window.showInformationMessage('That exact HitDef state link is stale or has already been used.');owner.stateAuthorities.delete(route);
  const isCurrent=services.isCurrent||(()=>session===owner),active=()=>isCurrent()&&!owner.disposed&&owner.panel?.active===true&&authority.generation===owner.generation,openDocument=services.openDocument||(uri=>vscode.workspace.openTextDocument(uri)),showDocument=services.showDocument||((document,options)=>vscode.window.showTextDocument(document,options));if(!active())return vscode.window.showInformationMessage('The HitDef selection is no longer active. Nothing stale was opened.');
  const verify=()=>{const model=documentModel(owner.document,owner.offset,owner.defPath,owner.p1Action,owner.p2Action),fresh=hitDefStateContext(owner,model);return validateHitDefStateAuthority(authority,fresh.block,fresh.index,fresh.context);};
  let valid=verify();if(!valid)return vscode.window.showInformationMessage('The exact HitDef, DEF assignment, or destination StateDef changed. Nothing stale was opened.');
  const document=await openDocument(vscode.Uri.file(valid.targetPath));if(!active())return;valid=verify();if(!valid||fileKey(document.fileName)!==fileKey(valid.targetPath)||hash(document.getText())!==valid.targetHash)return vscode.window.showInformationMessage('The destination source changed while opening. Nothing stale was selected.');
  const editor=await showDocument(document,{preview:false});if(!active())return;valid=verify();if(!valid||editor.document!==document||hash(document.getText())!==valid.targetHash)return vscode.window.showInformationMessage('The exact state authority changed before reveal. Nothing stale was selected.');const start=document.positionAt(valid.targetStart),end=document.positionAt(valid.targetEnd),range=new vscode.Range(start,end);editor.selection=new vscode.Selection(start,end);editor.revealRange(range,vscode.TextEditorRevealType.InCenter);return{available:true,filename:valid.targetPath,state:valid.state,line:valid.targetLine};
}
function createHitDefToolbar(owner,services={}){
  const exactSources=new ExactSourceRegistry(),navigation=services.navigation||require('./viewer_navigation'),isCurrent=services.isCurrent||(()=>session===owner&&!owner.disposed),generation=owner.generation;
  const requireActive=()=>{const context=owner.contextModel?.snapshot();if(!isCurrent()||owner.generation!==generation||!owner.panel.active||!context||context.activeSurfaceId!=='code.hitdef')throw new Error('HitDef Editor is no longer the active authoring surface.');return context;};
  exactSources.register({id:'hitdef.exact-source',capabilityId:'implemented.hitdef-source',surfaceId:'code.hitdef',resolve:request=>{const capture=liveHitDefCapture(owner),context=owner.contextModel?.snapshot(),selection=hitdefSelection(owner);if(!capture||!context||!selection)return unavailable('The selected HitDef controller is no longer available.',request);if(request.generation!==owner.generation||request.uri!==capture.uri||request.version!==capture.version||request.fingerprint!==capture.fingerprint||request.start!==capture.start||request.end!==capture.end||JSON.stringify(request.reference)!==JSON.stringify(capture.reference))return unavailable('The selected HitDef controller changed before opening.',request);if(request.contextId!==context.identity||request.contextRevision!==context.revision||request.selectionRevision!==context.selectionRevision||context.activeSurfaceId!=='code.hitdef'||JSON.stringify(context.selection)!==JSON.stringify(selection))return unavailable('HitDef Editor is no longer the active shared selection.',request);return{available:true,filename:capture.filename,line:capture.line,identity:'selected-block',fingerprint:capture.fingerprint,version:capture.version,label:`HitDef · ${path.basename(capture.filename)}`,access:'external-editor',mutationOwner:'native-text-editor'};}});
  const openExact=async()=>{const capture=liveHitDefCapture(owner),context=requireActive();if(!capture)return vscode.window.showInformationMessage('Select one current existing HitDef controller first.');const request={generation:owner.generation,uri:capture.uri,version:capture.version,fingerprint:capture.fingerprint,start:capture.start,end:capture.end,reference:capture.reference,contextId:context.identity,contextRevision:context.revision,selectionRevision:context.selectionRevision};let result;try{result=await exactSources.open('hitdef.exact-source',request,async route=>{await services.beforeNavigateCheck?.();const fresh=liveHitDefCapture(owner),freshContext=requireActive();if(!fresh||fresh.uri!==capture.uri||fresh.version!==capture.version||fresh.fingerprint!==capture.fingerprint||fresh.start!==capture.start||fresh.end!==capture.end||JSON.stringify(fresh.reference)!==JSON.stringify(capture.reference)||freshContext.revision!==context.revision)throw new Error('The selected HitDef changed immediately before navigation. Nothing was opened.');return navigation.openViewerSource(route.filename,route.line,navigation.currentPoint(route.filename,'code',{navigationSelection:capture.reference},owner.panel));});}catch(error){vscode.window.showInformationMessage(error.message);return unavailable(error.message,request);}if(!result.available)vscode.window.showInformationMessage(result.reason);return result;};
  const execute=(id,useSeed=true)=>async()=>{requireActive();return vscode.commands.executeCommand(id,...(useSeed?[vscode.Uri.file(owner.descriptor?.ownerDef||owner.document.fileName)]:[]));},characterTarget=target=>async()=>{requireActive();if(!owner.descriptor?.ownerDef)throw new Error('This action requires one proven character owner.');return navigation.openConnected(owner.descriptor.ownerDef,target,owner.reference,undefined,navigation.currentPoint(owner.document.fileName,'code',{navigationSelection:owner.reference},owner.panel));};
  const save=async()=>{requireActive();const document=owner.document,uri=document.uri.toString(),version=document.version;if(owner.busy||!document.isDirty)throw new Error(owner.busy?'Wait for the current HitDef operation to finish.':'The complete bound document has no unsaved changes.');owner.busy=true;try{if(!isCurrent()||owner.document.uri.toString()!==uri||owner.document.version!==version)throw new Error('The bound document changed before save began. Nothing was saved.');const result=await saveSourceDocument(document,path.basename(document.fileName));if(isCurrent())await owner.panel.webview.postMessage({type:'sourceSaveStatus',state:sourceState(document,path.basename(document.fileName)),message:result.message});}finally{owner.busy=false;if(isCurrent())await owner.panel.webview.postMessage({type:'hitdefToolbarState',model:hitdefToolbarModel(owner)});}};
  const connected=async()=>{requireActive();const items=projectNavigation(owner.navigation).visibleItems,picked=await vscode.window.showQuickPick(items.map(item=>({label:item.label,description:item.filename,item})),{title:'HitDef Editor — Connected Code Files'});if(picked){requireActive();return switchHitDefFile(owner,picked.item.id,owner.navigation);}};
  const close=async()=>{requireActive();const accepted=await (services.viewerClose||require('./viewer_close')).prepare([owner.panel],vscode);if(accepted&&isCurrent()&&!owner.busy)owner.panel.dispose();};
  const handlers={new:execute('ikemen.text.createNew',false),open:execute('workbench.action.files.openFile',false),close,save,'text-source':openExact,'connected-resources':connected,backup:execute('ikemen.makeBackup'),recovery:execute('ikemen.mutations.openHistory'),run:execute('ikemen.launchGame'),versus:execute('ikemen.launchMirrorCurrent'),training:execute('ikemen.launchTrainingCurrent'),project:execute('ikemen.projectManager.open',false),stage:execute('ikemen.stage.openWorkspace'),sprites:characterTarget('sff'),animations:characterTarget('air'),commands:execute('ikemen.commandMovelist.openEditor'),states:execute('zss.openControllers'),sounds:characterTarget('snd'),palettes:execute('ikemen.palette.openWorkspace'),'code-structure':execute('ikemen.codeStructure.openWorkspace'),'viewer-browser':execute('ikemen.authoringBrowser.open'),'actions-search':execute('ikemen.textActions.open',false),'suite-switch':execute('ikemen.switchSuite',false),help:execute('ikemen.help.open',false),settings:execute('ikemen.openExtensionSettings',false)};
  return{dispatcher:createUniversalToolbarDispatcher({handlersBySurface:{'code.hitdef':handlers},getToolbar:async()=>hitdefToolbarModel(owner)}),openExact,save};
}
async function bindHitDefSession(owner,document,options={}){if(!owner||owner.disposed||owner.busy||!syntaxFor(document))return false;const descriptor=hitdefDescriptor(document,owner.defPath),files=connectedHitDefFiles(document,descriptor),mode=options.navigationMode||owner.navigation?.mode||'tabs',navigation=hitdefNavigation(files,document.fileName,mode),offset=Number.isInteger(options.offset)?options.offset:0;owner.generation+=1;owner.document=document;owner.uri=document.uri;owner.offset=offset;owner.descriptor=descriptor;owner.navigation=navigation;let model=documentModel(document,offset,owner.defPath||'',owner.p1Action,owner.p2Action),reference=hitdefReference(document,Math.max(0,model.currentIndex));owner.index=model.currentIndex;owner.reference=reference;model=decorateHitDefModel(owner,model);owner.draftFiles.add(document.fileName.toLowerCase());owner.contextEntry=registerAuthoringPanel(owner.panel,{...descriptor,files});owner.contextModel=getContextModel(owner.contextEntry);const sessions=require('./viewer_sessions');if(sessions.has(owner.panel))sessions.updateSource(owner.panel,document.fileName);else sessions.register(owner.panel,document.fileName,'hitdef',true);require('./viewer_navigation').registerSourcePanel(owner.panel,document.fileName);owner.toolbar=createHitDefToolbar(owner);const pageModel={...model,navigation:projectNavigation(navigation)};owner.panel.title=`${path.basename(document.fileName)} — HitDef Editor`;owner.panel.webview.html=require('./webview_policy').protect(page(pageModel,hitdefToolbarModel(owner)),owner.panel.webview.cspSource);if(options.claim&&owner.panel.active)claimHitDef(owner);return true;}
async function switchHitDefFile(owner,id,candidateNavigation=owner.navigation,services={}){const isCurrent=services.isCurrent||(()=>session===owner),viewerClose=services.viewerClose||require('./viewer_close'),openDocument=services.openDocument||(uri=>vscode.workspace.openTextDocument(uri)),bind=services.bind||bindHitDefSession,restore=async()=>{if(isCurrent()&&!owner.disposed)await owner.panel.webview.postMessage({type:'navigation',navigation:projectNavigation(owner.navigation)});return false;},item=projectNavigation(candidateNavigation).items.find(entry=>entry.id===id);if(!item||owner.busy||fileKey(item.filename)===fileKey(owner.document.fileName))return restore();const accepted=await viewerClose.prepare([owner.panel],vscode);if(!accepted||!isCurrent()||owner.disposed||owner.busy)return restore();try{const document=await openDocument(vscode.Uri.file(item.filename));if(!isCurrent()||owner.disposed||owner.busy||!syntaxFor(document))throw new Error('The selected file is no longer a supported HitDef source.');const committed=await bind(owner,document,{offset:0,navigationMode:candidateNavigation.mode,claim:true});return committed||restore();}catch(error){await owner.panel.webview.postMessage({type:'navigationStatus',message:`Could not open ${path.basename(item.filename)}. The current file and selection were kept. ${error.message}`});return restore();}}
async function openHitDefEditor(seed, options={}) {
  if(session?.busy){await vscode.window.showWarningMessage('Wait for the current HitDef edit to finish before reopening this view.');return session.panel;}
  const reference=options?.preset?options.reference:null,filename=seed?.fsPath||(typeof seed==='string'?seed:'');let resolved;
  if(reference){
    if(!filename||!fs.existsSync(filename)||typeof reference.sourceHash!=='string'||!Number.isInteger(reference.index))return;
    const document=await vscode.workspace.openTextDocument(vscode.Uri.file(filename));if(hash(document.getText())!==reference.sourceHash)return vscode.window.showWarningMessage('The selected attack source changed. Refresh the move and select its HitDef again.');
    const blocks=parseHitDefs(document.getText(),syntaxFor(document));if(reference.index<0||reference.index>=blocks.length)return vscode.window.showWarningMessage('The selected HitDef is no longer in this source. Refresh the move and select it again.');
    resolved={document,offset:blocks[reference.index].start,defPath:reference.defPath&&fs.existsSync(reference.defPath)?reference.defPath:''};
  }else resolved = await resolveHitDefSource(seed,options?.sourceSelection,options?.ownerDef);
  if (!resolved) return;
  const document=resolved.document || resolved.editor.document;
  if (!syntaxFor(document)) return vscode.window.showWarningMessage('Open a ZSS, CNS, CMD, or compatible text code file first.');
  const offset = resolved.offset ?? document.offsetAt(resolved.editor.selection.active), defPath = resolved.defPath || detectedDef(document), model = documentModel(document, offset, defPath, reference?.p1Action, reference?.p2Action);
  if(session?.busy)return session.panel;
  if(session&&session.uri.toString()!==document.uri.toString()){const previous=session;if(!await require('./viewer_close').prepare([previous.panel],vscode)||session!==previous)return;await formDrafts.flush();}
  const originColumn = await moveEditorColumn(vscode, document.fileName);
  if (session) { const owner=session;owner.defPath=model.visual?.defPath||defPath;owner.p1Action=model.visual?.p1Action;owner.p2Action=model.visual?.p2Action;if(!await bindHitDefSession(owner,document,{offset,navigationMode:owner.navigation?.mode,claim:true}))return owner.panel;owner.panel.reveal(originColumn, false); return owner.panel; }
  const panel = trackViewerPanel(vscode.window.createWebviewPanel('ikemenHitDefEditor', 'HitDef Editor', originColumn, { enableScripts: true, retainContextWhenHidden: true }));
  const owner=session={panel,draftFiles:new Set(),generation:0,queue:Promise.resolve(),busy:false,disposed:false,document:document,uri:document.uri,offset,index:model.currentIndex,defPath:model.visual?.defPath||defPath,p1Action:model.visual?.p1Action,p2Action:model.visual?.p2Action,navigation:hitdefNavigation([document.fileName],document.fileName)};
  await bindHitDefSession(owner,document,{offset,claim:true});
  require('./viewer_close').support(panel,{isBusy:()=>session===owner&&!!owner.busy,keepDraft:()=>formDrafts.flush()});
  const activation=panel.onDidChangeViewState?.(event=>{if(event.webviewPanel.active&&session===owner&&!owner.disposed)claimHitDef(owner);});
  panel.onDidDispose(() => { activation?.dispose?.();owner.disposed=true;owner.generation+=1;owner.resourceAuthorities?.clear();owner.stateAuthorities?.clear();if(session===owner)session=null; });
  const receive=async(message)=>{
    if(session!==owner||owner.disposed)return;
    if(await require('./shared_workspace_header').handle(message,owner,'hitdef'))return;
    if(!validHitDefMessage(message))return;
    if(message.type===MESSAGE_TYPE){try{return await owner.toolbar.dispatcher.dispatch('code.hitdef',message);}catch(error){return vscode.window.showInformationMessage(error.message);}}
    const sourceUri=owner.uri?.toString();
    // Retain the pre-toolbar Save route until physical parity sign-off. It uses
    // the same bound-document authority as the universal Save action.
    if(message.type==='saveCode'){try{return await owner.toolbar.save();}catch(error){return vscode.window.showInformationMessage(error.message);}}
    if(['hitdefDraft','hitdefDiscardDraft'].includes(message.type)){
      if(!owner.draftFiles.has(message.file.toLowerCase()))return;
      const key=draftKey(message.file,message.index);
      try{if(message.type==='hitdefDiscardDraft')await formDrafts.discard(key);else if(typeof message.draft?.base==='string'&&Array.isArray(message.draft.fields))await formDrafts.stage(key,message.draft);}
      catch(error){vscode.window.showWarningMessage('The HitDef draft remains in this session but could not be stored for reopening: '+error.message);}
      return;
    }
    if(message.type==='applySparkPlacement'){
      const status=text=>panel.webview.postMessage({type:'status',text});
      const assets=resolveAssigned(owner.defPath);
      if(!assets.constants)return status('No character constants are assigned.');
      const constants=await vscode.workspace.openTextDocument(vscode.Uri.file(assets.constants));
      const currentVisual=()=>visualModel(owner.document,owner.offset,owner.defPath,owner.p1Action,owner.p2Action);
      const setup=currentVisual().sparkSetup;
      if(session!==owner||!setup?.keys||setup.token!==message.token)return status('The attack or its spark placement changed. Review the marker again.');
      const parsed=require('./move_constants_model').parseConstants(constants.getText());
      const edit=new vscode.WorkspaceEdit();
      for(const [axis,name] of setup.keys.entries()){
        const entries=parsed.values.filter(item=>item.name.toLowerCase()===name.toLowerCase());
        if(entries.length!==1||entries[0].value!==setup.values[axis])return status('The spark constant is ambiguous or has changed.');
        const entry=entries[0],start=entry.indent.length+entry.name.length+entry.separator.length;
        edit.replace(constants.uri,new vscode.Range(entry.line,start,entry.line,start+entry.rawValue.length),String(message.values[axis]));
      }
      const alreadyDirty=constants.isDirty;
      if(!await vscode.workspace.applyEdit(edit))return status('VS Code could not apply the spark placement.');
      const saved=!alreadyDirty&&await constants.save();
      await panel.webview.postMessage({type:'visual',visual:currentVisual()});
      return status(saved?'Saved spark placement in '+path.basename(assets.constants):'Spark placement applied to the open constants document. Save it to keep your edits.');
    }
    if(message.type==='chooseAttack'){
      if(!owner.defPath)return vscode.window.showInformationMessage('Choose a preview character to list its attacks.');
      const assets=resolveAssigned(owner.defPath),generation=owner.generation;
      const choices=assets.air&&fs.existsSync(assets.air)?characterAttacks(assets):[];
      if(!choices.length)return vscode.window.showInformationMessage('No HitDefs could be traced to states with a literal AIR animation. Use the code source and P1 AIR selectors to inspect this character.');
      const items=choices.map(choice=>({label:choice.label,description:'State '+choice.state+' · AIR '+choice.anim,
        detail:[choice.source,...choice.chain,path.basename(choice.filename)+' · HitDef '+(choice.index+1)].join(' → '),choice}));
      const picked=await vscode.window.showQuickPick(items,{title:'Choose attack · '+path.basename(owner.defPath),matchOnDescription:true,matchOnDetail:true});
      if(!picked||session!==owner||owner.generation!==generation)return;
      const choice=picked.choice;
      if(!characterAttacks(resolveAssigned(owner.defPath)).includes(choice))return vscode.window.showInformationMessage('Attack sources changed. Choose the attack again.');
      return openHitDefEditor(vscode.Uri.file(choice.filename),{preset:true,reference:{sourceHash:hash(currentText(choice.filename)),index:choice.index,defPath:owner.defPath,p1Action:choice.anim,p2Action:owner.p2Action}});
    }
    if(message.type==='chooseCodeSource'){
      const generation=owner.generation;
      const items=projectNavigation(owner.navigation).items.map(item=>{
        const language=assignedFileSyntax(item.filename);
        return {label:language.toUpperCase()+' - '+item.label,description:item.filename,id:item.id};
      });
      const selected=await vscode.window.showQuickPick(items,{title:'Choose a connected code source',placeHolder:'Search by CNS, ZSS, or filename',matchOnDescription:true});
      if(selected&&session===owner&&!owner.disposed&&owner.generation===generation)return switchHitDefFile(owner,selected.id);
      return;
    }
    if(message.type==='fileNavigate'){let next;try{next=reduceNavigation(owner.navigation,message.action==='select'?{type:'select',id:message.id}:message.action==='select-index'?{type:'select-index',index:message.index}:{type:message.action});}catch{return;}const target=projectNavigation(next).currentId;if(target)return switchHitDefFile(owner,target,next);return;}
    if(message.type==='navigationMode'){owner.navigation=reduceNavigation(owner.navigation,{type:'set-mode',mode:message.mode});return panel.webview.postMessage({type:'navigation',navigation:projectNavigation(owner.navigation)});}
    if(message.type==='openHitDefResourceRoute')return openHitDefResourceRoute(owner,message.route);
    if(message.type==='openHitDefStateRoute')return openHitDefStateRoute(owner,message.route);
    if(owner.busy)return;const mutating=['apply','new'].includes(message.type);if(mutating){owner.busy=true;await panel.webview.postMessage({type:'hitdefMutationState',pending:true,message:message.type==='apply'?'Applying HitDef to the open document…':'Inserting a new HitDef…'});}try{
    const target = await resolveEditor(); if (!target||session!==owner||session.uri.toString()!==sourceUri) return;
    const document = target.document, text = document.getText(), syntax = syntaxFor(document), blocks = parseHitDefs(text, syntax);
    if (message.type === 'follow') { session.p1Action = undefined; return refresh(); }
    if (message.type === 'select') { session.index = message.index; session.p1Action = undefined; return refresh(message.index); }
    if (message.type === 'previewActions') {
      session.p1Action = message.p1; session.p2Action = message.p2;
      return panel.webview.postMessage({ type: 'visual', visual: visualModel(document, session.offset, session.defPath, session.p1Action, session.p2Action) });
    }
    if (message.type === 'chooseCharacter') {
      const chosen = await chooseCharacterDef(undefined, { title: 'HitDef Preview Character' }); if (!chosen||session!==owner||session.uri.toString()!==sourceUri) return;
      session.defPath = chosen; session.p1Action = undefined; session.p2Action = undefined; return refresh(session.index);
    }
    if (message.type === 'throwCreator') return vscode.commands.executeCommand('ikemen.throwCreator.open', session.defPath ? vscode.Uri.file(session.defPath) : undefined);
    if (['apply', 'new'].includes(message.type) && (message.file!==document.fileName || message.sourceHash !== hash(text))) {
      const warning = 'The source changed after this preview. Use Follow Cursor to reload it before applying.';
      panel.webview.postMessage({ type: 'status', text: warning });
      return vscode.window.showWarningMessage(warning);
    }
    if (message.type === 'apply') {
      const block = blocks[message.index]; if (!block) return vscode.window.showWarningMessage('No existing HitDef is selected. Use New HitDef instead.');
      let editApplied=false;
      try {
        const next = updateHitDef(text, block, message.changes), edit = new vscode.WorkspaceEdit(); edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(text.length)), next); if(!await vscode.workspace.applyEdit(edit))return panel.webview.postMessage({type:'status',text:'VS Code did not apply the HitDef edit. Nothing was saved.'});editApplied=true;await acknowledgeDraft(document.fileName,message.index,message.sourceHash,message.changes,panel);if(session!==owner||session.uri.toString()!==sourceUri)return; session.index = message.index; await refresh(message.index); panel.webview.postMessage({ type: 'status', text: 'HitDef applied to the open document—not saved to disk yet. Use Undo to reverse the complete edit.' });
      } catch (error) {const text=editApplied?hitDefPostWriteFailure('apply',error):'The HitDef edit failed. Nothing was changed. '+error.message;await panel.webview.postMessage({type:'status',text});if(editApplied)vscode.window.showWarningMessage(text);else vscode.window.showErrorMessage(error.message);}
      return;
    }
    if (message.type === 'new') {
      let editApplied=false;
      try{const selected = Object.fromEntries(message.changes.filter((item) => item.enabled && String(item.value).trim()).map((item) => [item.name, item.value])), insert = target.selection.active, insertOffset = document.offsetAt(insert), controller = newHitDef(syntax, 'New', selected), prefix = insert.character ? '\n' : '', edit = new vscode.WorkspaceEdit(); edit.insert(document.uri, insert, `${prefix}${controller}`); if(!await vscode.workspace.applyEdit(edit))return panel.webview.postMessage({type:'status',text:'VS Code did not insert the HitDef. Nothing was saved.'});editApplied=true;await acknowledgeDraft(document.fileName,message.index,message.sourceHash,message.changes,panel);if(session!==owner||session.uri.toString()!==sourceUri)return; session.offset = insertOffset + prefix.length; await refresh(); panel.webview.postMessage({ type: 'status', text: 'New HitDef inserted into the open document—not saved to disk yet.' });}
      catch(error){const text=editApplied?hitDefPostWriteFailure('new',error):'The new HitDef could not be inserted. Nothing was changed. '+error.message;await panel.webview.postMessage({type:'status',text});if(editApplied)vscode.window.showWarningMessage(text);else vscode.window.showErrorMessage(error.message);}
    }
    }finally{if(mutating){owner.busy=false;if(session===owner&&!owner.disposed){await panel.webview.postMessage({type:'hitdefMutationState',pending:false});await panel.webview.postMessage({type:'hitdefToolbarState',model:hitdefToolbarModel(owner)});}}}
  };
  panel.webview.onDidReceiveMessage(message=>{if(['hitdefDraft','hitdefDiscardDraft'].includes(message?.type))return receive(message);if(['apply','new'].includes(message?.type)&&owner.busy)return false;const messageGeneration=owner.generation,operation=()=>messageGeneration===owner.generation?receive(message):false;owner.queue=owner.queue.then(operation,operation);return owner.queue;});
  return panel;
}

async function acknowledgeDraft(file,index,base,fields,panel){
  const key=draftKey(file,index),draft={base,fields};
  try{await formDrafts.discard(key,draft);}catch(error){await vscode.window.showWarningMessage('The HitDef was applied successfully, but clearing its stored draft failed. An older recovery draft may appear when reopened: '+error.message);}
  await panel.webview.postMessage({type:'hitdefDraftApplied',key,draft});
}
async function chooseCodingLanguage() {
  const resource = vscode.window.activeTextEditor?.document.uri || session?.uri;
  const config = vscode.workspace.getConfiguration('ikemen',resource);
  const current = config.get('codingLanguage','auto');
  const choices = [
    {label:'Automatic',value:'auto',detail:'Follow the HitDef source or the character state files.'},
    {label:'CNS',value:'cns',detail:'Prefer CNS for HitDef and new Helper Lab code.'},
    {label:'ZSS',value:'zss',detail:'Prefer ZSS for HitDef and new Helper Lab code.'}
  ].map(item=>({...item,description:item.value===current?'Current':''}));
  const target = vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  const choice = await vscode.window.showQuickPick(choices,{title:'Coding language',placeHolder:target===vscode.ConfigurationTarget.Workspace?'Choose the default for this workspace':'Choose your default coding language'});
  if (!choice) return;
  await config.update('codingLanguage',choice.value,target);
  if (session && !session.disposed) {
    const effective = vscode.workspace.getConfiguration('ikemen',session.uri).get('codingLanguage','auto');
    await session.panel.webview.postMessage({type:'hitdefOutputLanguage',value:effective});
  }
}
function registerHitDefWorkspace(context) {
  formDrafts=new (require('./form_drafts').FormDrafts)(context.workspaceState);
  context.subscriptions.push(
    vscode.commands.registerCommand('ikemen.hitDef.openEditor', openHitDefEditor),
    vscode.commands.registerCommand('ikemen.code.chooseLanguage', chooseCodingLanguage),
    vscode.window.onDidChangeTextEditorSelection((event) => {
      if (!session || !eligible(event.textEditor) || event.textEditor.document.uri.toString() !== session.uri.toString()) return;
      session.offset = event.textEditor.document.offsetAt(event.selections[0].active);
    })
  );
  if(vscode.workspace.onDidChangeTextDocument)context.subscriptions.push(vscode.workspace.onDidChangeTextDocument((event) => { if (session && event.document.uri.toString() === session.uri.toString()) {session.document=event.document;session.panel.webview.postMessage({ type: 'sourceSaveStatus', state: sourceState(event.document, path.basename(event.document.fileName)) });session.panel.webview.postMessage({type:'hitdefToolbarState',model:hitdefToolbarModel(session)});} }));
  if(vscode.workspace.onDidSaveTextDocument)context.subscriptions.push(vscode.workspace.onDidSaveTextDocument((document) => { if (session && document.uri.toString() === session.uri.toString()) {session.panel.webview.postMessage({ type: 'sourceSaveStatus', state: sourceState(document, path.basename(document.fileName)) });session.panel.webview.postMessage({type:'hitdefToolbarState',model:hitdefToolbarModel(session)});} }));
}
module.exports = { registerHitDefWorkspace, openHitDefEditor, documentModel, syntaxFor, page, visualModel, resolveHitDefSource, hitdefDescriptor, connectedHitDefFiles, hitdefNavigation, hitdefReference, findHitDefReference, hitdefToolbarModel, hitDefControlAvailability, hitDefListboxTarget, hitDefPostWriteFailure, validHitDefMessage, liveHitDefCapture, createHitDefToolbar, bindHitDefSession, switchHitDefFile, boundedText, boundedBuffer, boundedSourceRecord, hitDefResourceContext, decorateHitDefResources, openHitDefResourceRoute, hitDefStateContext, decorateHitDefStates, decorateHitDefModel, openHitDefStateRoute };
