'use strict';

function clientScript() {
  return `
  function installAuthoritativeSffQuickControls(){
    const quick=document.getElementById('left1'),oldScroll=document.getElementById('quickSpriteScroll'),sourceScroll=document.getElementById('spritePosition');if(!quick||!oldScroll||!sourceScroll)return;
    // Older layout passes wired both the temporary and original ranges. Move a
    // clean clone into the quick rail so this control has exactly one owner.
    const scroll=sourceScroll.cloneNode(true);sourceScroll.remove();oldScroll.replaceWith(scroll);
    if(model.transfer)for(const axisInput of [document.getElementById('axisXInput'),document.getElementById('axisYInput')])if(axisInput){axisInput.onchange=()=>{previewAxis();scheduleAxisSave()};axisInput.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();axisInput.blur()}})}
    if(typeof globalThis.ikemenSffSelectSprite==='function')selectSprite=globalThis.ikemenSffSelectSprite;
    const navigationRow=scroll.parentElement;scroll.hidden=false;scroll.classList?.add('sff-authoritative-position');Object.assign(scroll.style||{},{flex:'1 1 0',width:'auto',minWidth:'0',maxWidth:'100%',margin:'0'});if(navigationRow){navigationRow.classList?.add('sff-sprite-navigation');Object.assign(navigationRow.style||{},{display:'flex',flexWrap:'nowrap',alignItems:'center',minWidth:'0',width:'100%'})}
    const positionOf=item=>model.sprites.findIndex(sprite=>sprite.index===item?.index);
    const quickFields=document.getElementById('quickFields');
    const controlForLabel=label=>{const labels=[...(quickFields?.children||[])];const index=labels.findIndex(node=>node.tagName==='LABEL'&&node.textContent.trim()===label);return index>=0?labels[index+1]:null};
    const groupInput=controlForLabel('Group'),indexInput=controlForLabel('Index'),nameInput=document.getElementById('customSpriteName'),axisXInput=document.getElementById('axisXInput'),axisYInput=document.getElementById('axisYInput');
    if(groupInput)groupInput.id='quickSpriteGroup';if(indexInput)indexInput.id='quickSpriteIndex';
    const readout=document.getElementById('quickSpritePosition'),contextReadout=document.getElementById('spritePositionReadout');
    const showPosition=position=>{const bounded=Math.max(0,Math.min(model.sprites.length-1,Math.round(Number(position)||0))),text=(bounded+1)+' / '+model.sprites.length;scroll.value=bounded;scroll.setAttribute?.('aria-valuetext',(bounded+1)+' of '+model.sprites.length);if(readout)readout.textContent=text;if(contextReadout)contextReadout.textContent=text};
    const refresh=()=>{if(!model.sprites.length){scroll.disabled=true;scroll.title='This SFF contains no sprites yet. Add a sprite before navigating.';scroll.value=0;scroll.max=0;if(readout)readout.textContent='0 / 0';if(contextReadout)contextReadout.textContent='0 / 0';globalThis.ikemenSyncSffQuickAvailability?.();return}scroll.disabled=false;scroll.title='Select a physical sprite position';if(selected){scroll.max=Math.max(0,model.sprites.length-1);showPosition(positionOf(selected));if(groupInput)groupInput.value=selected.group;if(indexInput)indexInput.value=selected.number;if(nameInput&&!globalThis.ikemenSffFieldInProgress?.(nameInput))nameInput.value=reviewFor(selected).customName||'';if(axisXInput&&!globalThis.ikemenSffFieldInProgress?.(axisXInput))axisXInput.value=selected.axisX;if(axisYInput&&!globalThis.ikemenSffFieldInProgress?.(axisYInput))axisYInput.value=selected.axisY;const info=document.getElementById('quickSpriteInfo');if(info)info.textContent=selected.width+' × '+selected.height+' px · '+selected.colorDepth+' bit · '+(selected.link===null?'unique image':'linked image')}globalThis.ikemenSyncSffQuickAvailability?.();globalThis.ikemenSyncOnionQuickFields?.()};
    // Blue block arrows: previous/next populated sprite group, and the four one-pixel axis buttons.
    const arrowArt=(turn,key)=>{const shape='M3.5 8.5H11.5V3.5L21 12L11.5 20.5V15.5H3.5Z';return '<svg class="sff-arrow-art" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><defs><linearGradient id="sffArrow'+key+'" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9dcff"/><stop offset=".5" stop-color="#3b97f7"/><stop offset="1" stop-color="#0b3fae"/></linearGradient></defs><g transform="rotate('+turn+' 12 12)" stroke-linejoin="round"><path class="edge" d="'+shape+'" fill="none" stroke="#0d1f6e" stroke-width="4.4"/><path class="face" d="'+shape+'" fill="url(#sffArrow'+key+')" stroke="#fff" stroke-width="1.8"/></g></svg>'};
    const groupButtons=[];
    // Indexed once from the viewer's own group map (the archive does not change within a page), so a
    // selection costs one lookup however many sprites there are.
    const groupOrder=[...byGroup.keys()].sort((a,b)=>a-b),groupAt=new Map(groupOrder.map((group,at)=>[group,at]));
    const groupFirst=groupOrder.map(group=>byGroup.get(group).reduce((a,b)=>b.index<a.index?b:a));
    const groupTarget=step=>selected?groupFirst[groupAt.get(selected.group)+step]:undefined;
    const syncGroupButtons=()=>{for(const {button,step} of groupButtons)button.disabled=!groupTarget(step)};
    if(!model.transfer){
      for(const [id,step,turn,label,key] of [['sffGroupPrevious',-1,180,'Previous sprite group','ArrowLeft'],['sffGroupNext',1,0,'Next sprite group','ArrowRight']]){
        const button=document.createElement('button');button.type='button';button.id=id;button.className='sff-group-step';button.title=label+' (Ctrl+Shift+'+key.slice(5)+')';button.setAttribute('aria-label',label);button.setAttribute('aria-keyshortcuts','Control+Shift+'+key);button.innerHTML=arrowArt(turn,key);
        groupButtons.push({button,step,key});groupInput?.parentElement?.append(button);
      }
      for(const [id,turn] of [['axisUp',270],['axisDown',90],['axisLeft',180],['axisRight',0]]){const button=document.getElementById(id);if(button){button.classList.add('sff-axis-step');button.innerHTML=arrowArt(turn,id)}}
      // Goes to the first physical sprite of the nearest populated group, through the ordinary guarded selection.
      globalThis.ikemenSffStepGroup=step=>{const first=groupTarget(step);if(!first||document.body.inert)return false;const result=selectSprite(first);syncGroupButtons();return result!==false};
      // Capture first: focused thumbnails and the canvas also read the arrow keys.
      addEventListener('keydown',event=>{
        if(!event.ctrlKey||!event.shiftKey||event.altKey||event.metaKey||event.defaultPrevented||event.isComposing)return;
        const owner=groupButtons.find(entry=>entry.key===event.key),target=event.target;
        if(!owner||target.isContentEditable||target.closest?.('input,textarea,select,[contenteditable],[role="menu"],#paletteGrid')||document.querySelector('dialog[open]'))return;
        event.preventDefault();event.stopImmediatePropagation();
        if(!event.repeat)owner.button.click();
      },true);
    }
    const priorSelect=selectSprite;selectSprite=(...args)=>{const result=priorSelect(...args);refresh();syncGroupButtons();return result};
    const choosePosition=value=>{const position=Math.max(0,Math.min(model.sprites.length-1,Math.round(Number(value))));const item=model.sprites[position];showPosition(position);if(item&&position!==positionOf(selected))selectSprite(item)};
    // Dragging previews only the physical position. Selecting an intermediate
    // sprite rebuilds lists and starts image/palette/layer requests, so commit
    // exactly once when the pointer or keyboard interaction is finished.
    scroll.addEventListener('input',event=>showPosition(event.currentTarget.value));
    scroll.addEventListener('change',event=>choosePosition(event.currentTarget.value));
    const persistSessionOwners=ownerDefs=>{model.sessionOwnerDefs=[...new Set((ownerDefs||[]).map(String))];model.sessionOwnershipVersion=1;model.restoredUnowned=false;if(typeof vscode.setState!=='function')return;const prior=typeof vscode.getState==='function'?(vscode.getState()||{}):{};vscode.setState(Object.assign({},prior,{filename:model.fullPath,sessionOwnerDefs:model.sessionOwnerDefs,sessionOwnershipVersion:1,restoredUnowned:false}))};
    const persistLegacyOwnership=()=>{if(typeof vscode.setState!=='function')return;const prior=typeof vscode.getState==='function'?(vscode.getState()||{}):{};vscode.setState(Object.assign({},prior,{filename:model.fullPath,sessionOwnerDefs:[],sessionOwnershipVersion:0,restoredUnowned:true}))};
    if(model.restoredUnowned)persistLegacyOwnership();else persistSessionOwners(model.sessionOwnerDefs||[]);
    addEventListener('message',event=>{const message=event.data||{};if(message.type==='sessionOwners')persistSessionOwners(message.ownerDefs)});
    const onionToggle=document.getElementById('onionSkin');if(onionToggle)onionToggle.onchange=requestOnion;
    const onionSection=quick.querySelector('.onion-controls');
    if(onionSection){
      const identity=document.createElement('div'),onionGroup=document.createElement('input'),onionIndexField=document.createElement('input'),onionName=document.createElement('input'),onionAxisX=document.createElement('input'),onionAxisY=document.createElement('input');
      identity.className='onion-identity options';onionGroup.readOnly=onionIndexField.readOnly=onionName.readOnly=true;onionGroup.id='onionGroup';onionIndexField.id='onionIndex';onionName.id='onionName';onionAxisX.id='onionAxisX';onionAxisY.id='onionAxisY';onionGroup.type=onionIndexField.type=onionAxisX.type=onionAxisY.type='number';onionName.placeholder='No onion sprite selected';
      const add=(label,node)=>{const text=document.createElement('label');text.textContent=label;identity.append(text,node)};add('Group',onionGroup);add('Index',onionIndexField);add('Name or comment',onionName);add('X axis',onionAxisX);add('Y axis',onionAxisY);onionSection.append(identity);
      const effectiveOnion=()=>{const mode=document.getElementById('onionMode')?.value;if(mode==='previous'){const position=positionOf(selected);return position>0?model.sprites[position-1]:null}return model.sprites[Math.max(0,Math.min(model.sprites.length-1,Number(onionIndex)||0))]||null};
      const syncOnionFields=()=>{const sprite=effectiveOnion(),available=Boolean(sprite);onionGroup.value=available?sprite.group:'';onionIndexField.value=available?sprite.number:'';onionName.value=available?(reviewFor(sprite).customName||displayedSystemName(sprite)||''):'';onionAxisX.value=available?sprite.axisX:'';onionAxisY.value=available?sprite.axisY:'';onionAxisX.disabled=onionAxisY.disabled=!available};
      const commitOnionAxis=()=>{const sprite=effectiveOnion(),x=Number(onionAxisX.value),y=Number(onionAxisY.value);if(!sprite||!Number.isInteger(x)||!Number.isInteger(y)||x<-32768||x>32767||y<-32768||y>32767)return;sprite.axisX=x;sprite.axisY=y;dirtyAxes.set(sprite.index,{index:sprite.index,x,y});const status=document.getElementById('axisSaveStatus');if(status)status.textContent=model.autoSave?'Onion-skin axis change pending Auto Save…':'Onion-skin axis change pending. Use Save when ready.';redraw();scheduleAxisSave()};
      for(const input of [onionAxisX,onionAxisY]){input.onchange=commitOnionAxis;input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();commitOnionAxis();input.blur()}}}
      globalThis.ikemenSyncOnionQuickFields=syncOnionFields;const priorOnionReadout=updateOnionReadout,priorRequestOnion=requestOnion;updateOnionReadout=()=>{priorOnionReadout();syncOnionFields()};requestOnion=()=>{priorRequestOnion();syncOnionFields()};if(onionToggle)onionToggle.onchange=requestOnion;addEventListener('message',event=>{if(event.data?.type==='assetHistoryApplied'||event.data?.type==='axesAutoSaved')queueMicrotask(syncOnionFields)});syncOnionFields();
    }
    addEventListener('message',event=>{const message=event.data||{};if(message.type!=='onionImage'||!selected||message.onionFor!==selected.index)return;const expectedIndex=selected.index,loaded=new Image();loaded.onload=()=>{if(!selected||selected.index!==expectedIndex||!document.getElementById('onionSkin')?.checked)return;onionImage=loaded;redraw()};loaded.onerror=()=>error.textContent='Could not display onion-skin PNG.';loaded.src=message.dataUri});
    const iconBar=document.createElement('div');iconBar.id='sffQuickIconBar';iconBar.className='palette-workshop-actions compact-icon-bar';iconBar.setAttribute?.('role','toolbar');iconBar.setAttribute?.('aria-label','Quick sprite actions');quick.prepend(iconBar);
    const writerWrap=document.createElement('label'),writer=document.createElement('select'),writerReadyTitle='Choose which reviewed writer handles SFF-building actions. Browsing, exports, palettes, and ordinary Save are unaffected.';writerWrap.className='sff-writer-choice';writerWrap.title=writerReadyTitle;writerWrap.setAttribute?.('aria-label','SFF output writer');writer.setAttribute?.('aria-label','SFF output writer');for(const option of [{value:'ikemaker',label:'IKEMaker'},{value:'sprmake2',label:'SprMake2'},{value:'both',label:'Both'}]){const node=document.createElement('option');node.value=option.value;node.textContent=option.label;writer.append(node)}writer.value='ikemaker';writer.disabled=true;writer.title='Loading the saved SFF output writer preference…';writerWrap.append(writer);iconBar.append(writerWrap);writer.onchange=()=>{writer.disabled=true;writer.title='Saving the SFF output writer preference…';vscode.postMessage({type:'sffWriterPreferenceChange',mode:writer.value})};addEventListener('message',event=>{const message=event.data||{};if(message.type!=='sffWriterPreferenceState')return;writer.value=['ikemaker','sprmake2','both'].includes(message.mode)?message.mode:'ikemaker';writer.disabled=false;writer.title=writerReadyTitle});vscode.postMessage({type:'sffWriterPreferenceReady'});
    const actions=[
      {icon:'✳',label:'Add sprites',title:'Add sprites',action:'addSprites'},
      {icon:'⚙',label:'Full SFF Creator',title:'Full SFF Creator',action:'advancedSffCreator'},
      {icon:'✕',label:'Delete sprite',title:'Delete selected sprites',action:'deleteSprite',requires:'batch'},
      {icon:'⊟',label:'Delete group',title:'Delete the current sprite group',action:'deleteGroup',requires:'exact'},
      {icon:'▣',label:'Duplicate sprite',title:model.transfer?'Duplicate the selected sprite':'Review duplicating the selected sprite in this SFF',action:'duplicateSprite',requires:'exact'},
      {icon:'🖼',label:'Change image',title:'Replace the selected sprite image',action:'changeImage',requires:'exact'},
      {icon:'◈',label:'Shader preview',title:'Preview this exact decoded sprite in Shader Workshop',action:'shaderPreview',requires:'exact'},
      {icon:'▤',label:'Save image',title:'Save image: export sprite image copies to a folder (you choose the scope, then the folder)',action:'exportSprites'},
      {icon:'▥',label:'Export aligned',title:'Export aligned sprite image copies to a folder',action:'saveAligned'},
      {icon:'⌑',label:'Export cropped',title:'Export cropped sprite image copies to a folder',action:'cropImages'},
      {icon:'R',label:'Rename group',title:'Rename this sprite group',action:'renameGroup',requires:'exact'},
      {icon:'↩',label:'Align axes',title:'Open the axis alignment tool',action:'alignmentTool'},
      {icon:'✎',label:'Editor',title:'Open an exported sprite copy in the shared image editor',action:'openImageEditor',requires:'exact'},
      {icon:'⇅',label:'Sync palettes',title:'Sync palette colors: choose Import, Export, or Two-Way Sync',action:'paletteSync'}
    ],actionButtons=[];
    for(const spec of actions){
      const button=document.createElement('button'),label=document.createElement('span');
      button.type='button';button.dataset.ikmActionIcon=spec.icon;button.title=spec.title;button.setAttribute?.('aria-label',spec.label);
      button.dataset.sffQuickAction=spec.action;
      label.dataset.ikmActionLabel='';label.textContent=spec.label;button.append(label);
      button.onclick=()=>{if(spec.action==='deleteSprite'&&typeof globalThis.ikemenRequestSffDeletion==='function')globalThis.ikemenRequestSffDeletion();else if(spec.action==='duplicateSprite'&&!model.transfer&&typeof globalThis.ikemenRequestSffDuplicate==='function')globalThis.ikemenRequestSffDuplicate();else if(spec.action)vscode.postMessage({type:'sffAction',action:spec.action,...(spec.action==='shaderPreview'&&(typeof importedPaletteColors!=='undefined' || typeof effectivePalette==='function')?{paletteOverride:(typeof importedPaletteColors!=='undefined' && importedPaletteColors)||(typeof effectivePalette==='function'?effectivePalette(selected):null)}:{}),selectedIndex:selected&&selected.index,selectedIndices:[...selectedIndices],group:selected&&selected.group})};
      if(spec.action==='shaderPreview')button.id='sffShaderPreview';
      if(spec.action==='advancedSffCreator')button.dataset.command='sff.openCreator';
      button.dataset.sffRequirement=spec.requires||'';actionButtons.push({button,spec});iconBar.append(button);
    }
    const exactSelectionAvailable=()=>Boolean(selected&&model.sprites.some(sprite=>sprite.index===selected.index));
    const syncActionAvailability=()=>{syncGroupButtons();const exact=exactSelectionAvailable(),batch=exact||selectedIndices.size>0;for(const {button,spec} of actionButtons){const available=spec.requires==='exact'?exact:spec.requires==='batch'?batch:true,reason=spec.requires==='exact'?'Select an exact sprite before using this action.':'Select or mark one or more sprites before staging deletion.';button.disabled=!available;button.title=available?spec.title:reason;button.setAttribute?.('aria-label',available?spec.label:spec.label+'. '+reason)}};
    globalThis.ikemenSyncSffQuickAvailability=syncActionAvailability;syncActionAvailability();refresh()
  }
  installAuthoritativeSffQuickControls();${require('./sff_view_organization_panel').clientScript()}`;
}

module.exports = { clientScript };
