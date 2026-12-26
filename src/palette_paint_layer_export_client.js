'use strict';

function installPaintLayerExport(options) {
  const {mount,opener,post,rendered,readLayers,readRevision,canOpen,onWritten} = options;
  const dialog=document.createElement('dialog');
  dialog.className='sprite-merge-dialog paint-layer-export-dialog';
  dialog.setAttribute('aria-labelledby','paintLayerExportTitle');
  dialog.innerHTML='<h3 id="paintLayerExportTitle">Save visible as sprites</h3><p data-layer-destination></p><div data-layer-fields></div><p data-hidden-layers></p><ol data-layer-review hidden></ol><p data-layer-status role="status"></p><div class="sprite-layer-row"><button type="button" data-layer-cancel autofocus>Cancel</button><button type="button" data-layer-back hidden>Back</button><button type="button" data-layer-review-button>Review</button><button type="button" data-layer-write hidden>Write SFF</button></div>';
  mount.append(dialog);
  const find=selector=>dialog.querySelector(selector),fields=find('[data-layer-fields]'),
    summary=find('[data-layer-review]'),status=find('[data-layer-status]'),
    cancel=find('[data-layer-cancel]'),review=find('[data-layer-review-button]'),
    back=find('[data-layer-back]'),write=find('[data-layer-write]');
  let request='',token='',waiting='',rowEditors=[],launchRoute='',generation=0;
  const observer=new MutationObserver(()=>{
    if(request&&(!mount.isConnected||document.body.dataset.paletteRoute!==launchRoute))close(false);
  });
  const send=(phase,extra={})=>post('paintLayerExport',{phase,request,generation,...extra});
  const describe=items=>items.length?'Hidden layers excluded: '+items.map(item=>item.name).join(', ')+'.':'';
  function bytesBase64(bytes) {
    let text='';
    for(let i=0;i<bytes.length;i+=32768)text+=String.fromCharCode(...bytes.subarray(i,i+32768));
    return btoa(text);
  }
  function layerPayload(layer) {
    const bytes=new Uint8Array(layer.pixels.length*2), view=new DataView(bytes.buffer);
    for(let i=0;i<layer.pixels.length;i++)view.setInt16(i*2,layer.pixels[i],true);
    return {id:layer.id,name:layer.name,visible:layer.visible,opacity:layer.opacity,
      pixels:bytesBase64(bytes),mask:layer.mask?bytesBase64(layer.mask):null};
  }
  function updateControls() {
    fields.hidden=Boolean(token);
    summary.hidden=!token;
    back.hidden=write.hidden=!token;
    review.hidden=Boolean(token);
    review.disabled=Boolean(waiting)||!rowEditors.length;
    write.disabled=Boolean(waiting)||!token;
    back.disabled=Boolean(waiting);
    cancel.disabled=waiting==='write';
  }
  function close(restoreFocus=true) {
    if(request)send('cancel');
    request='';token='';waiting='';rowEditors=[];
    observer.disconnect();
    removeEventListener('message',receive);
    if(dialog.open)dialog.close();
    if(restoreFocus&&opener.isConnected)opener.focus();
  }
  function invalidate(reason='Review the current output settings before writing.',forget=false) {
    if(!request)return;
    generation++;
    if(waiting==='write'){send('invalidate');return;}
    send(forget?'cancel':'invalidate');
    token='';waiting='';status.textContent=reason;
    if(forget){rowEditors=[];fields.replaceChildren();}
    updateControls();
  }
  function input(label,min,max,initial) {
    const field=document.createElement('input');
    field.type='number';field.min=String(min);field.max=String(max);field.step='1';field.required=true;
    if(initial!==undefined)field.value=String(initial);
    const wrapper=document.createElement('label');
    wrapper.append(label+' ',field);
    return {wrapper,field};
  }
  function configure(message) {
    const layers=readLayers();
    find('[data-layer-destination]').textContent=message.destination;
    find('[data-hidden-layers]').textContent=describe(layers.filter(layer=>!layer.visible));
    fields.replaceChildren();
    rowEditors=layers.filter(layer=>layer.visible).map(layer=>{
      const group=document.createElement('fieldset'), legend=document.createElement('legend');
      legend.textContent=layer.name+' · '+Math.round(layer.opacity*100)+'% opacity';
      group.append(legend);
      const g=input('Group',0,65535,message.source.group), i=input('Index',0,65535),
        x=input('Axis X',-32768,32767,message.source.axisX), y=input('Axis Y',-32768,32767,message.source.axisY);
      group.append(g.wrapper,i.wrapper,x.wrapper,y.wrapper);
      const paletteLabel=document.createElement('label'),select=document.createElement('select');
      select.required=true;
      select.add(new Option('Choose physical palette',''));
      for(const palette of message.palettes){
        const label=palette.group+','+palette.number+' · physical #'+palette.physicalIndex+(palette.linked?' · linked':'');
        select.add(new Option(label,String(palette.physicalIndex)));
      }
      paletteLabel.append('Output palette ',select);
      group.append(paletteLabel);
      group.oninput=()=>invalidate();
      fields.append(group);
      return {id:layer.id,g:g.field,i:i.field,x:x.field,y:y.field,select,palettes:message.palettes};
    });
    status.textContent=rowEditors.length?'Choose an unused index and an exact palette for every visible layer.':'Show a paint layer before reviewing outputs.';
  }
  function renderer() { return rendered(); }
  opener.onclick=()=>{
    if(dialog.open||!canOpen())return;
    const projection=renderer();
    if(!projection){options.notice('Return to the selected embedded palette and finish the current canvas gesture first.');return;}
    options.notice('');
    request=Array.from(crypto.getRandomValues(new Uint32Array(4)),part=>part.toString(16).padStart(8,'0')).join('');
    generation=0;
    launchRoute=document.body.dataset.paletteRoute;
    waiting='open';token='';rowEditors=[];summary.replaceChildren();fields.replaceChildren();
    find('[data-layer-destination]').textContent='';find('[data-hidden-layers]').textContent='';
    status.textContent='Checking the exact destination…';
    updateControls();
    dialog.showModal();cancel.focus();
    addEventListener('message',receive);
    for(let node=mount.parentElement;node;node=node.parentElement)observer.observe(node,{childList:true});
    observer.observe(document.body,{childList:true,attributes:true,attributeFilter:['data-palette-route']});
    send('open',projection);
  };
  cancel.onclick=()=>close();
  back.onclick=()=>{invalidate();fields.querySelector('input')?.focus();};
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(waiting!=='write')close();});
  dialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation();});
  review.onclick=()=>{
    if(review.disabled)return;
    const projection=renderer();
    if(!projection){invalidate('Return to the exact embedded palette and reopen the review.',true);return;}
    for(const row of rowEditors)for(const field of [row.g,row.i,row.x,row.y,row.select])if(!field.checkValidity()){field.reportValidity();return;}
    const assignments=rowEditors.map(row=>({layerId:row.id,group:row.g.valueAsNumber,index:row.i.valueAsNumber,
      axisX:row.x.valueAsNumber,axisY:row.y.valueAsNumber,palette:row.palettes.find(item=>String(item.physicalIndex)===row.select.value)}));
    generation++;waiting='review';status.textContent='Checking sprite IDs, axes and palette matches…';updateControls();
    send('review',{...projection,assignments,draftRevision:readRevision(),layers:readLayers().map(layerPayload)});
  };
  write.onclick=()=>{
    if(write.disabled||!token)return;
    waiting='write';status.textContent='Writing the reviewed sprites…';updateControls();send('write',{token});
  };
  function receive(event) {
    const message=event.data||{};
    if(message.type!=='paintLayerExport'||!request||message.request!==request||!mount.isConnected)return;
    if(message.phase==='written'){
      onWritten(message);
      request='';close();
      options.notice([message.message,message.warning].filter(Boolean).join(' '));
      return;
    }
    if(message.phase==='configure'&&waiting==='open'){waiting='';configure(message);updateControls();fields.querySelector('input')?.focus();return;}
    if(message.phase==='review'&&waiting==='review'&&message.generation===generation){
      waiting='';token=message.review.token;summary.replaceChildren();
      for(const row of message.review.rows){
        const item=document.createElement('li');
        item.textContent=row.name+' → '+row.identity+' · axis '+row.axisX+', '+row.axisY+
          ' · palette '+row.palette.group+','+row.palette.number+' (physical #'+row.palette.physicalIndex+')'+
          ' · '+row.width+'×'+row.height+(row.fullyTransparent?' · fully transparent':'');
        summary.append(item);
      }
      find('[data-hidden-layers]').textContent=describe(message.review.hidden);
      status.textContent='Review the exact outputs. Write SFF appends all listed sprites.';
      updateControls();cancel.focus();return;
    }
    if(message.phase==='error'||message.phase==='invalid'){
      if(message.phase==='error'&&message.generation!==generation&&waiting!=='write')return;
      token='';waiting='';status.textContent=message.reason;
      if(message.phase==='invalid'){fields.replaceChildren();rowEditors=[];}
      updateControls();cancel.focus();
    }
  }
  return { isOpen:()=>dialog.open, invalidate };
}

function clientScript() { return installPaintLayerExport.toString(); }
module.exports={clientScript};
