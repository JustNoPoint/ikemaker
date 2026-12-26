'use strict';

function styles(){
  return `
.palette-sprite-proof{border:1px solid var(--vscode-panel-border);padding:6px;margin-block:5px;background:var(--vscode-editor-background)}
.palette-sprite-proof img{display:block;max-width:100%;max-height:300px;width:auto;image-rendering:pixelated;margin:6px auto}
.palette-sprite-proof[hidden],.palette-sprite-proof-choice[hidden],.palette-sprite-proof img[hidden]{display:none!important}
.palette-sprite-proof:not([hidden])~#spriteEditorMount{display:none}
.palette-sprite-proof-choice select{max-width:100%}
.palette-sprite-proof-drop{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px}
body[data-palette-route="editing"] .embedded-palette-row{touch-action:pan-y;user-select:none}
`;
}

function installSpriteProof({root,getSession,getLive,getPalettes,getAirProof,previewAir,syncAir,clientId,post}){
  const doc=root.ownerDocument,win=doc.defaultView;
  const identity=row=>({physicalIndex:row.physicalIndex,group:row.group,number:row.number});
  const same=(left,right)=>left && right && ['physicalIndex','group','number'].every(key=>left[key]===right[key]);
  const choice=doc.createElement('details'), board=doc.createElement('section'), hint=doc.createElement('p');
  choice.className='palette-sprite-proof-choice';
  choice.innerHTML='<summary>Preview on sprite / AIR…</summary><label>Proof palette <select aria-label="Proof palette"></select></label> <button type="button">Preview on sprite</button> <button type="button">Preview on AIR</button><p class="muted" role="status" aria-live="polite"></p>';
  board.className='palette-sprite-proof';
  board.innerHTML='<strong>Read-only sprite preview</strong> <button type="button">Clear preview override</button><img alt=""><p class="muted"></p>';
  board.setAttribute('aria-label','Read-only sprite preview');
  hint.className='muted';
  hint.dataset.spriteProofHint='';
  const dragHint='Drag a palette row onto the sprite for a read-only preview.';
  hint.textContent=dragHint;
  hint.setAttribute('role','status');
  hint.setAttribute('aria-live','polite');
  const [select,preview,air,status]=choice.querySelectorAll('select,button,p');
  const [clear,image,caption]=board.querySelectorAll('button,img,p');
  let sequence=0, requested=null, shown=null, held=null, swallow=null, highlight=null, lastPalettes=null, proofNotice='';

  function binding(){
    const session=getSession(), live=getLive();
    if(doc.body.dataset.paletteRoute!=='editing' || doc.body.dataset.paletteGroup==='management' ||
       root.querySelector('.palette-ab-comparison:not([hidden])') ||
       session.context.kind!=='existing-sff' || !session.applyAllowed || session.stale ||
       !live?.available || !live.indexPlane || !live.pixelPickToken || !Number.isInteger(live.spriteProofRevision) ||
       live.constraints?.evidence?.resource?.byteHash!==session.target?.byteHash ||
       !same(live.sprite,session.selection?.sprite))return null;
    return JSON.stringify([session.sessionId,session.target.filename,session.target.byteHash,session.revision,
      identity(live.sprite),live.pixelPickToken,live.spriteProofRevision]);
  }
  function catalog(index){
    if(index==='' || index===null)return null;
    return getPalettes().find(row=>Number.isInteger(row.physicalIndex) && row.physicalIndex===Number(index))||null;
  }
  function current(state){
    return state && state.binding===binding() && state.palette===catalog(state.palette.physicalIndex);
  }
  function currentAir(state){
    const proof=getAirProof();
    return proof && state?.airBinding===JSON.stringify(proof) && state.palette===catalog(state.palette.physicalIndex);
  }
  function decorate(target){
    if(highlight===target)return;
    highlight?.classList.remove('palette-sprite-proof-drop');
    highlight=target;
    highlight?.classList.add('palette-sprite-proof-drop');
  }
  function clearPreview(text){
    requested=shown=null;
    board.hidden=true;
    image.removeAttribute('src');
    status.textContent=text || '';
    proofNotice=text||'';
  }
  function targetAt(event){
    const target=doc.elementFromPoint(event.clientX,event.clientY)?.closest('.palette-sprite-proof,#spriteViewport,.palette-animation-stage');
    return target && root.contains(target) ? target : null;
  }
  function accepts(target,gesture){
    return target && (target.matches('.palette-animation-stage') ? currentAir(gesture) : current(gesture));
  }
  function sync(){
    syncAir();
    const controls=root.querySelector('.embedded-palette-tools'), mount=root.querySelector('.live-preview #spriteEditorMount');
    if(controls && choice.parentNode!==controls)controls.append(choice);
    if(mount && board.nextElementSibling!==mount){
      mount.before(board);
      board.before(hint);
    }
    const key=binding();
    const airProof=getAirProof();
    // Keep the dock stationary while Original temporarily prevents sprite proof.
    const reserveChoice=!key && !airProof && !choice.hidden && !!root.querySelector('.live-preview.ab-held-sprite');
    choice.hidden=!key && !airProof && !reserveChoice;
    choice.style.visibility=reserveChoice?'hidden':'';
    choice.inert=reserveChoice;
    air.hidden=!airProof;
    if(!key || shown && !current(shown) || requested && !current(requested))clearPreview(key?'Preview cleared because its source changed.':'');
    if(held && (!held.row.isConnected || !current(held) && !currentAir(held))){held.cancelled=true;decorate(null);}
    const palettes=getPalettes();
    if(palettes!==lastPalettes){
      lastPalettes=palettes;
      const value=select.value;
      select.replaceChildren(new Option('Choose a palette',''));
      for(const row of palettes)if(Number.isInteger(row.physicalIndex))
        select.add(new Option((row.identityLabel||row.group+','+row.number)+' · physical row '+(row.physicalIndex+1),row.physicalIndex));
      if(catalog(value))select.value=value;
    }
    preview.disabled=!key || !catalog(select.value);
    air.disabled=!airProof || !catalog(select.value);
    board.hidden=!shown && !requested;
    image.hidden=!shown;
    hint.textContent=proofNotice || (airProof ? 'Drag a palette row onto the '+(key?'sprite or ':'')+'AIR preview to try its colors.' : dragHint);
    // Between two host replies the preview has no binding for a moment. Keep the line's space so that nothing below it moves.
    const waiting=!key && !airProof && hint.isConnected && !hint.hidden && doc.body.dataset.paletteRoute==='editing' && Boolean(getLive()?.indexPlane);
    hint.style.visibility=waiting?'hidden':'';
    hint.hidden=!waiting && !(key || airProof) || !board.hidden;
  }
  function request(palette,keyboard){
    const key=binding();
    if(!palette||!key)return;
    const session=getSession(), live=getLive(), id=clientId+'-sprite-'+(++sequence);
    clearPreview('Rendering read-only sprite preview…');
    requested={id,palette,binding:key,keyboard};
    caption.textContent='Rendering read-only sprite preview…';
    sync();
    post('paletteSpriteProof',{requestId:id,filename:session.target.filename,expectedHash:session.target.byteHash,
      revision:Math.max(session.revision,live.spriteProofRevision),palette:identity(palette),sprite:identity(live.sprite),spriteToken:live.pixelPickToken});
  }
  function finish(event,apply){
    if(!held || held.id!==event.pointerId)return;
    const gesture=held;
    held=null;
    decorate(null);
    if(!apply || gesture.cancelled || gesture.armed || !gesture.row.isConnected)swallow=gesture.id;
    const target=apply && gesture.armed && !gesture.cancelled && gesture.row.isConnected ? targetAt(event) : null;
    if(accepts(target,gesture)){
      select.value=String(gesture.palette.physicalIndex);
      if(target.matches('.palette-animation-stage'))previewAir(gesture.palette);
      else request(gesture.palette,false);
      sync();
    }
  }
  select.onchange=sync;
  preview.onclick=event=>request(catalog(select.value),event.detail===0);
  air.onclick=event=>{const palette=catalog(select.value);if(palette && getAirProof())previewAir(palette,event.detail===0?air:null);};
  clear.onclick=()=>{
    clearPreview('Preview cleared. The sprite editor is unchanged.');
    sync();
    if(choice.open)preview.focus();
    else choice.querySelector('summary').focus();
  };

  win.addEventListener('pointerdown',event=>{
    if(!event.isPrimary)return;
    held=null;swallow=null;decorate(null);
  },true);
  root.addEventListener('pointerdown',event=>{
    const row=event.target.closest('#embeddedPaletteList .embedded-palette-row');
    if(!row || !event.isPrimary || event.button!==0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)return;
    const palette=catalog(row.dataset.physical), key=binding(), proof=getAirProof();
    if(!palette || !key && !proof)return;
    row.focus({preventScroll:true});
    held={row,palette,binding:key,airBinding:JSON.stringify(proof),id:event.pointerId,x:event.clientX,y:event.clientY,armed:false,cancelled:false};
    row.setPointerCapture(event.pointerId);
  });
  win.addEventListener('pointermove',event=>{
    if(!held || held.id!==event.pointerId)return;
    if(!event.buttons){finish(event,false);return;}
    if(Math.hypot(event.clientX-held.x,event.clientY-held.y)>=8)held.armed=true;
    const target=held.armed && !held.cancelled ? targetAt(event) : null;
    decorate(accepts(target,held)?target:null);
  });
  win.addEventListener('pointerup',event=>finish(event,true));
  win.addEventListener('pointercancel',event=>finish(event,false));
  win.addEventListener('lostpointercapture',event=>{if(held?.id===event.pointerId)finish(event,false);});
  win.addEventListener('blur',()=>{if(held){held.cancelled=true;decorate(null);}});
  win.addEventListener('keydown',event=>{if(event.key==='Escape' && held){held.cancelled=true;decorate(null);}});
  win.addEventListener('click',event=>{
    if(swallow===null || event.detail===0 || event.pointerId!==undefined && event.pointerId!==swallow)return;
    swallow=null;
    event.preventDefault();
    event.stopImmediatePropagation();
  },true);
  win.addEventListener('message',({data})=>{
    if(['paletteWorkspaceSession','paletteWorkspaceModel','paletteLiveInteraction','selectablePaletteOwnerChanged'].includes(data?.type)){queueMicrotask(sync);return;}
    if(data?.type!=='paletteSpriteProof' || requested?.id!==data.requestId)return;
    if(!current(requested)){clearPreview('Preview cleared because its source changed.');sync();return;}
    const request=requested;
    requested=null;
    if(data.error){
      clearPreview(data.error);sync();return;
    }
    if(!same(data.palette,request.palette) || !same(data.sprite,getLive().sprite)){
      clearPreview('Preview cleared because its source changed.');sync();return;
    }
    shown=request;
    const {group,number,physicalIndex}=data.sprite;
    const description='Sprite '+group+','+number+' (physical row '+(physicalIndex+1)+') with palette '+data.palette.group+','+data.palette.number+
      ' (physical row '+(data.palette.physicalIndex+1)+'). Editing and assignments are unchanged.';
    caption.textContent=image.alt=description;
    image.src=data.dataUri;
    status.textContent=description;
    sync();
    if(request.keyboard && doc.activeElement===preview)clear.focus();
  });
  doc.addEventListener('ikemaker-palette-ab-visibility',sync);
  new MutationObserver(sync).observe(doc.body,{attributes:true,attributeFilter:['data-palette-route','data-palette-group']});
  return {sync};
}

const clientScript=()=> '('+installSpriteProof.toString()+')';
module.exports={styles,clientScript};
