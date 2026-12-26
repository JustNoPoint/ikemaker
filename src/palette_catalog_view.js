'use strict';

// Both hosts provide model, tab, vscode, identity, catalogFilters, catalogSelection,
// paletteList, catalogStatus and a scoped document. Keep the drag token local.
function bindCatalogPreviewDrop({ list, image, hint, getModel, getTab, post }) {
  const mime='application/x-ikemaker-local-palette-preview';
  const doc=list.ownerDocument, win=doc.defaultView;
  let drag=null, pending=null, pointer=null, swallowPointerClick=null;
  function clearDrag(){
    drag=null;
    image.classList.remove('catalog-preview-drop-active');
  }
  function sameSprite(left,right){
    return left?.physicalIndex===right?.physicalIndex && left?.group===right?.group && left?.number===right?.number;
  }
  function eligible(model){
    return getTab()==='palettes' && model.previewDropAllowed && model.preview && model.previewSprite;
  }
  function current(captured){
    return captured?.row.isConnected && captured.model===getModel() && eligible(captured.model) &&
      Number.isInteger(captured.palette?.physicalIndex);
  }
  function capture(row){
    const model=getModel();
    return {row,model,palette:model.palettes.find(item=>item.stableId===row.dataset.paletteId)};
  }
  function requestPreview({model,palette}){
    pending={model,palette};
    post({type:'selectPalette',mode:'preview-current',physicalIndex:palette.physicalIndex,
      previewPalette:{physicalIndex:palette.physicalIndex,group:palette.group,number:palette.number},
      previewTarget:model.previewSprite,previewArchive:model.filename,expectedHash:model.sourceHash,revision:model.sessionRevision});
  }
  function localDrag(event){
    return current(drag) && event.dataTransfer?.types.includes(mime);
  }
  function invalidatePointer(){
    if(!pointer)return;
    pointer.cancelled=true;
    image.classList.remove('catalog-preview-drop-active');
  }
  function abandonAll(){
    clearDrag();
    invalidatePointer();
  }
  function atPreview(event){
    return image.contains(doc.elementFromPoint(event.clientX,event.clientY));
  }
  win.addEventListener('pointerdown',event=>{
    if(!event.isPrimary)return;
    if(drag)clearDrag();
    if(pointer){invalidatePointer();pointer=null;}
    swallowPointerClick=null;
  },true);
  list.addEventListener('pointerdown',event=>{
    const swatch=event.target.closest('.catalog-mini-swatch'), row=swatch?.closest('button[data-palette-id]');
    if(!row || !event.isPrimary || event.button!==0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)return;
    event.preventDefault();
    row.focus({preventScroll:true});
    pointer={...capture(row),id:event.pointerId,x:event.clientX,y:event.clientY,armed:false,cancelled:false};
    swatch.setPointerCapture(event.pointerId);
  });
  win.addEventListener('pointermove',event=>{
    if(!pointer || event.pointerId!==pointer.id)return;
    if(!event.buttons){finishPointer(event,false);return;}
    if(!pointer.armed && Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)>=8)pointer.armed=true;
    image.classList.toggle('catalog-preview-drop-active',Boolean(pointer.armed && !pointer.cancelled && current(pointer) && atPreview(event)));
  });
  function finishPointer(event,allowPreview){
    if(!pointer || event.pointerId!==pointer.id)return;
    const captured=pointer;
    pointer=null;
    image.classList.remove('catalog-preview-drop-active');
    if(!allowPreview || captured.cancelled || captured.armed || !captured.row.isConnected)swallowPointerClick={id:captured.id,row:captured.row};
    if(allowPreview && captured.armed && !captured.cancelled && current(captured) && atPreview(event))requestPreview(captured);
  }
  win.addEventListener('pointerup',event=>finishPointer(event,true),true);
  win.addEventListener('pointercancel',event=>finishPointer(event,false),true);
  win.addEventListener('lostpointercapture',event=>finishPointer(event,false),true);
  win.addEventListener('blur',abandonAll);
  win.addEventListener('keydown',event=>{if(event.key==='Escape')abandonAll();},true);
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)abandonAll();});
  win.addEventListener('click',event=>{
    if(swallowPointerClick===null || event.detail===0 || event.pointerId!==undefined && event.pointerId!==swallowPointerClick.id)return;
    if(!swallowPointerClick.row.contains(event.target))return;
    swallowPointerClick=null;
    event.preventDefault();
    event.stopImmediatePropagation();
  },true);
  list.addEventListener('dragstart',event=>{
    clearDrag();
    const row=event.target.closest('button[data-palette-id]');
    if(pointer || event.target.closest('.catalog-mini-swatch')){
      event.preventDefault();
      return;
    }
    if(!row || !event.dataTransfer)return;
    const source=capture(row);
    if(!current(source))return;
    const token=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    event.dataTransfer.setData(mime,token);
    drag={...source,token};
  });
  // The source may have been replaced, or release may be consumed by another panel.
  win.addEventListener('dragend',clearDrag,true);
  win.addEventListener('drop',event=>{
    if(drag && event.target!==image)clearDrag();
  },true);
  win.addEventListener('dragover',event=>{
    if(drag && event.target!==image)image.classList.remove('catalog-preview-drop-active');
  },true);
  image.addEventListener('dragover',event=>{
    if(!localDrag(event)){image.classList.remove('catalog-preview-drop-active');return;}
    event.preventDefault();
    event.dataTransfer.dropEffect='copy';
    image.classList.add('catalog-preview-drop-active');
  });
  image.addEventListener('dragleave',()=>image.classList.remove('catalog-preview-drop-active'));
  image.addEventListener('drop',event=>{
    const accepted=localDrag(event) && event.dataTransfer.getData(mime)===drag.token;
    const captured=drag;
    clearDrag();
    if(!accepted)return;
    event.preventDefault();
    requestPreview(captured);
  },true);
  return {
    update(){
      hint.hidden=!eligible(getModel());
      if(drag && !current(drag))clearDrag();
      if(pointer && !current(pointer))invalidatePointer();
    },
    accept(next){
      const previous=pending;
      if(!previous || next.sourceHash===previous.model.sourceHash && next.sessionRevision<=previous.model.sessionRevision)return '';
      pending=null;
      if(next.sourceHash===previous.model.sourceHash && next.paletteSpriteMode==='preview-current' && sameSprite(next.previewSprite,previous.model.previewSprite) &&
         sameSprite(next.selection.palette,previous.palette))return previous.palette.stableId;
      return '';
    },
    refuse(){pending=null;}
  };
}

function paletteCatalogSectionHtml() {
  return `<section id="palettes" class="palette-catalog hidden"><div><div class="catalog-controls"><button id="paletteDeleteUnused">Review & Delete Unused…</button><input id="paletteFind" class="wide" type="search" placeholder="Find group, index, name, comment, role, or usage"><select id="paletteGroup" aria-label="Filter palette group"><option value="">All groups</option></select><select id="paletteSort" aria-label="Sort palette list"><option value="coordinate">Group and index</option><option value="name">Name / comment</option><option value="usage">Sprite use count</option><option value="physical">Physical order</option></select><select id="paletteSortDirection" aria-label="Palette display sort direction" title="Changes this list only; archive order and palette IDs stay unchanged."><option value="asc">Ascending</option><option value="desc">Descending</option></select><input id="paletteFrom" type="number" min="0" max="65535" placeholder="Index from" aria-label="Index range start"><input id="paletteThrough" type="number" min="0" max="65535" placeholder="Index through" aria-label="Index range end"><label><input id="paletteLinked" type="checkbox"> Linked only</label><label><input id="paletteUnused" type="checkbox"> Unused only</label><label><input id="paletteDuplicates" type="checkbox"> Exact duplicates</label><button id="paletteClearFilters" type="button">Clear filters</button></div><div id="paletteList" class="catalog-list"></div></div><div class="catalog-detail"><h3 id="paletteDetailTitle">Palette preview</h3><p id="paletteIdentityDetail" class="note"></p><div class="catalog-preview"><img id="palettePreview" alt="Selected sprite with selected palette" aria-describedby="catalogPreviewDropHelp"><div id="palettePreviewEmpty" class="note" hidden><p id="palettePreviewEmptyText" role="status"></p><button id="palettePreviewRecover" type="button">Preview on current sprite</button></div></div><p id="catalogPreviewDropHelp" class="note" data-catalog-preview-drop-help data-ikm-help="Previewing palettes" data-ikm-help-mode="popover" hidden>Drag a palette onto this sprite to preview its colors. With the keyboard, choose Preview on current sprite, then select a palette.</p><div id="paletteSwatchPreview" class="catalog-swatch" aria-label="Selected 256-color palette table"></div><label class="wide">Comment / display name<input id="paletteComment" maxlength="256" placeholder="Optional IKEMaker metadata"></label><div class="catalog-actions"><button id="paletteSaveComment" type="button">Save comment</button><button id="paletteOpenWorkshop" type="button">Open in color editor</button><button id="paletteReviewNumbering" type="button" aria-expanded="false">Review numbering / gaps</button></div><div id="paletteNumberingReport" hidden tabindex="0" role="region" aria-label="Palette numbering and gaps" style="white-space:pre-wrap;overflow-wrap:anywhere;user-select:text"></div><div id="paletteDrop" class="catalog-drop" tabindex="0">Drop ACT or indexed image palettes here, or <button id="paletteChooseFiles" type="button">choose files</button>.<input id="paletteFiles" type="file" multiple accept=".act,.png,.bmp,.gif,.pcx,.psd,.tga,.webp,.jpg,.jpeg" hidden><div><label>Group <input id="paletteDropGroup" type="number" min="0" max="65535" value="1"></label> <label>Start searching for gaps at index <input id="paletteDropStart" type="number" min="0" max="65535" value="0"></label></div></div><p id="paletteCatalogStatus" class="note" role="status" aria-live="polite"></p></div></section>`;
}

function catalogClientDefinitions() {
  return `function catalogById(){return model.palettes.find(item=>item.stableId===catalogSelection)||model.palettes.find(item=>item.physicalIndex===model.selection.palette?.physicalIndex)||model.palettes[0]||null}function saveCatalogState(){vscode.setState({...vscode.getState(),catalogSelection,catalogFilters})}function catalogMatches(item){const q=String(catalogFilters.query||'').trim().toLowerCase(),hay=[identity(item),item.name,item.comment,item.role,item.sourceStatus,(item.aliases||[]).join(' '),(item.spriteCount||0)+' sprites'].join(' ').toLowerCase();return(!q||hay.includes(q))&&(!catalogFilters.group||Number(item.group)===Number(catalogFilters.group))&&(!catalogFilters.from||Number(item.number)>=Number(catalogFilters.from))&&(!catalogFilters.through||Number(item.number)<=Number(catalogFilters.through))&&(!catalogFilters.linked||item.linked)&&(!catalogFilters.unused||Number(item.spriteCount)===0)&&(!catalogFilters.duplicates||item.duplicate)}function catalogCompare(a,b){const descending=(catalogFilters.direction||(catalogFilters.sort==='usage'?'desc':'asc'))==='desc',factor=descending?-1:1;let value=0;if(catalogFilters.sort==='name')value=String(a.name||a.comment||'').localeCompare(String(b.name||b.comment||''),undefined,{numeric:true});else if(catalogFilters.sort==='usage')value=Number(a.spriteCount||0)-Number(b.spriteCount||0);else if(catalogFilters.sort==='physical'){const av=Number.isInteger(a.physicalIndex),bv=Number.isInteger(b.physicalIndex);if(av!==bv)return av?-1:1;value=av?Number(a.physicalIndex)-Number(b.physicalIndex):0;}else value=Number(a.group)-Number(b.group)||Number(a.number)-Number(b.number);return value*factor||catalogCompareCoordinate(a,b)}function catalogCompareCoordinate(a,b){return Number(a.group)-Number(b.group)||Number(a.number)-Number(b.number)||String(a.stableId).localeCompare(String(b.stableId))}function swatches(root,colors){root.textContent='';for(const color of(colors||[]).slice(0,256)){const chip=document.createElement('span');chip.style.background='rgba('+color[0]+','+color[1]+','+color[2]+','+(color[3]/255)+')';chip.title='RGBA '+color.join(',');root.append(chip)}}
const catalogPreviewDrop=(${bindCatalogPreviewDrop.toString()})({list:paletteList,image:document.getElementById('palettePreview'),hint:document.getElementById('catalogPreviewDropHelp'),getModel:()=>model,getTab:()=>tab,post:message=>vscode.postMessage(message)});
function showCatalogPreview(image,selected){
  const empty=document.getElementById('palettePreviewEmpty'),text=document.getElementById('palettePreviewEmptyText'),recover=document.getElementById('palettePreviewRecover');
  const current=selected?.physicalIndex===model.selection.palette?.physicalIndex,source=current?model.preview||'':'';
  image.hidden=!source;empty.hidden=Boolean(source);
  if(source){image.src=source;text.textContent='';return}
  image.removeAttribute('src');
  const name=selected&&(selected.identityLabel||('Palette '+identity(selected))),previewing=model.paletteSpriteMode==='preview-current',rows=current?model.paletteAssociations?.rows:null;
  const message=!selected?'No palette is selected. Choose a palette in the list.'
    :!Number.isInteger(selected.physicalIndex)?name+' has no stored colors to preview. Choose another palette in the list.'
    :!current?'No preview loaded for '+name+' yet. Select it in the list to load it.'
    :previewing?'No sprite preview is available for '+name+'. Choose a palette with associated sprites, then preview again.'
    :rows&&!rows.length?'No sprite uses '+name+', so there is no associated sprite to show. Previewing on the current sprite does not change which sprites use it.'
    :'No sprite preview is available for '+name+'. Choose an associated sprite, or preview on the current sprite.';
  if(text.textContent!==message)text.textContent=message;
  recover.hidden=!current||previewing||!Number.isInteger(selected?.physicalIndex);
  recover.onclick=()=>vscode.postMessage({type:'paletteSpriteMode',mode:'preview-current',expectedHash:model.sourceHash,revision:model.sessionRevision});
}
function updateNumbering(){
  const report=document.getElementById('paletteNumberingReport');
  if(!report.hidden)report.textContent=(${require('./palette_catalog_numbering').numberingLines.toString()})(model.palettes).join('\\n');
}
function renderCatalog(){updateNumbering();catalogFilters.direction=catalogFilters.direction||(catalogFilters.sort==='usage'?'desc':'asc');const groups=[...new Set(model.palettes.map(item=>Number(item.group)))].sort((a,b)=>a-b),groupSelect=document.getElementById('paletteGroup');if(groupSelect.options.length!==groups.length+1){groupSelect.innerHTML='<option value="">All groups</option>'+groups.map(group=>'<option value="'+group+'">Group '+group+'</option>').join('')}for(const[id,key,type]of[['paletteFind','query','value'],['paletteGroup','group','value'],['paletteFrom','from','value'],['paletteThrough','through','value'],['paletteLinked','linked','checked'],['paletteUnused','unused','checked'],['paletteDuplicates','duplicates','checked'],['paletteSort','sort','value'],['paletteSortDirection','direction','value']])document.getElementById(id)[type]=catalogFilters[key]??(type==='checked'?false:'');paletteList.textContent='';const shown=model.palettes.filter(catalogMatches).sort(catalogCompare);for(const item of shown){const row=document.createElement('button');row.type='button';row.className='catalog-row'+(item.stableId===catalogById()?.stableId?' active':'');row.draggable=true;row.dataset.paletteId=item.stableId;const mini=document.createElement('span');mini.className='catalog-mini-swatch';swatches(mini,item.colors);const copy=document.createElement('span'),title=document.createElement('b'),meta=document.createElement('span');title.title=item.identityDetail||'';title.textContent=(item.identityLabel||identity(item))+(item.name?' · '+item.name:'');meta.className='note';meta.textContent=(item.legacyIdentity?'Temporary display ID · ':'')+(item.sourceStatus||item.role||'palette')+' · '+Number(item.spriteCount||0)+' sprite(s)'+(item.duplicate?' · exact duplicate':'');copy.append(title,document.createElement('br'),meta);row.append(mini,copy);row.onclick=()=>{catalogSelection=item.stableId;saveCatalogState();if(Number.isInteger(item.physicalIndex))vscode.postMessage({type:'selectPalette',physicalIndex:item.physicalIndex,expectedHash:model.sourceHash,revision:model.sessionRevision});renderCatalog()};row.ondragstart=event=>{const payload=JSON.stringify({schema:'ikemaker.palette-catalog-entry',sourceSff:model.filename,physicalIndex:item.physicalIndex,group:item.group,index:item.number,name:item.name||'',sourceStatus:item.sourceStatus});event.dataTransfer.effectAllowed='copyMove';event.dataTransfer.setData('application/x-ikemaker-palette',payload);event.dataTransfer.setData('text/plain',payload)};paletteList.append(row)}const selected=catalogById(),palettePreview=document.getElementById('palettePreview');document.getElementById('paletteDetailTitle').textContent=selected?(selected.identityLabel||('Palette '+identity(selected)))+(selected.name?' · '+selected.name:''):'Palette preview';const target=model.paletteSpriteMode==='preview-current'&&model.preview&&selected?.physicalIndex===model.selection.palette?.physicalIndex?model.previewSprite:null;
const proofLabel=target?'Preview only: sprite '+target.group+','+target.number+' (#'+target.physicalIndex+') with palette '+selected.group+','+selected.number:'';
document.getElementById('paletteIdentityDetail').textContent=[selected?.identityDetail,proofLabel].filter(Boolean).join(' · ');
palettePreview.alt=proofLabel||'Selected sprite with selected palette';showCatalogPreview(palettePreview,selected);swatches(document.getElementById('paletteSwatchPreview'),selected?.colors||[]);const comment=document.getElementById('paletteComment');if(document.activeElement!==comment)comment.value=selected?.comment||selected?.name||'';comment.disabled=!Number.isInteger(selected?.physicalIndex)||Boolean(model.metadataError);document.getElementById('paletteSaveComment').disabled=comment.disabled;document.getElementById('paletteOpenWorkshop').disabled=!Number.isInteger(selected?.physicalIndex);const old=document.querySelector('.palette-associated-sprites');old?.remove();(${require('./palette_sprite_association_client').mountPaletteSpriteAssociations.toString()})({document,container:palettePreview.parentElement,association:selected?.physicalIndex===model.selection.palette?.physicalIndex?model.paletteAssociations:null,mode:model.paletteSpriteMode,selected:model.selection.sprite,send:(type,extra)=>vscode.postMessage({type,...extra,expectedHash:model.sourceHash,revision:model.sessionRevision})});
const recover=document.getElementById('palettePreviewRecover');
if(document.activeElement===recover&&(recover.hidden||!palettePreview.hidden))document.querySelector('.palette-associated-sprites select')?.focus({preventScroll:true});
catalogPreviewDrop.update();catalogStatus.textContent=(model.selectionIssue?model.selectionIssue+' · ':'')+(model.metadataError?model.metadataError+' · ':'')+shown.length+' of '+model.palettes.length+' palettes shown'+(model.palettes.filter(item=>item.staged).length?' · '+model.palettes.filter(item=>item.staged).length+' staged':'')}`;
}

function catalogClientWiring() {
  return `async function encodeCatalogFiles(files){const encoded=[];for(const file of [...files].slice(0,32)){const bytes=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(reader.error);reader.onload=()=>resolve(String(reader.result||'').split(',').pop()||'');reader.readAsDataURL(file)});encoded.push({name:file.name,size:file.size,bytes})}return encoded}async function submitCatalogFiles(files){if(!files?.length)return;catalogStatus.textContent='Reviewing dropped palettes and exact duplicates…';vscode.postMessage({type:'catalogDropFiles',group:Number(document.getElementById('paletteDropGroup').value),beforeNumber:Number(document.getElementById('paletteDropStart').value),files:await encodeCatalogFiles(files)})}
for(const[id,key,type]of[['paletteFind','query','input'],['paletteGroup','group','change'],['paletteFrom','from','input'],['paletteThrough','through','input'],['paletteLinked','linked','change'],['paletteUnused','unused','change'],['paletteDuplicates','duplicates','change'],['paletteSort','sort','change'],['paletteSortDirection','direction','change']])document.getElementById(id).addEventListener(type,event=>{catalogFilters[key]=event.target.type==='checkbox'?event.target.checked:event.target.value;saveCatalogState();renderCatalog()});document.getElementById('paletteClearFilters').onclick=()=>{catalogFilters={query:'',group:'',from:'',through:'',linked:false,unused:false,duplicates:false,sort:'coordinate'};saveCatalogState();renderCatalog()};document.getElementById('paletteSaveComment').onclick=()=>{const selected=catalogById();if(Number.isInteger(selected?.physicalIndex))vscode.postMessage({type:'savePaletteMetadata',physicalIndex:selected.physicalIndex,value:document.getElementById('paletteComment').value})};document.getElementById('paletteOpenWorkshop').onclick=()=>vscode.postMessage({type:'focusTool',focus:'live-edit'});document.getElementById('paletteDeleteUnused').onclick=()=>vscode.postMessage({type:'deleteUnusedPalettes',expectedHash:model.sourceHash,revision:model.sessionRevision});
const numberingButton=document.getElementById('paletteReviewNumbering'),numberingReport=document.getElementById('paletteNumberingReport');
numberingButton.setAttribute('aria-controls',numberingReport.id);
numberingButton.onclick=()=>{
  numberingReport.hidden=!numberingReport.hidden;
  numberingButton.setAttribute('aria-expanded',String(!numberingReport.hidden));
  if(!numberingReport.hidden){updateNumbering();numberingReport.focus();numberingReport.scrollIntoView({block:'nearest'})}
};
numberingReport.onkeydown=event=>{
  if(event.key!=='Escape')return;
  event.preventDefault();event.stopPropagation();numberingReport.hidden=true;
  numberingButton.setAttribute('aria-expanded','false');numberingButton.focus();
};
const paletteDrop=document.getElementById('paletteDrop'),paletteFiles=document.getElementById('paletteFiles');document.getElementById('paletteChooseFiles').onclick=()=>paletteFiles.click();paletteFiles.onchange=()=>submitCatalogFiles(paletteFiles.files);paletteDrop.ondragover=event=>{event.preventDefault();event.dataTransfer.dropEffect='copy'};paletteDrop.ondrop=event=>{event.preventDefault();submitCatalogFiles(event.dataTransfer.files)};`;
}

module.exports = { bindCatalogPreviewDrop, paletteCatalogSectionHtml, catalogClientDefinitions, catalogClientWiring };
