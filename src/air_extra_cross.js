'use strict';

function html() {
  return `<section id="airExtraCrossTool" role="dialog" aria-modal="false" aria-labelledby="airExtraCrossHeading" hidden>
    <h3 id="airExtraCrossHeading" title="Drag to reposition this tool">Extra cross</h3>
    <div class="air-extra-cross-fields">
      <label>X <input id="airExtraCrossX" type="number" step="1" aria-label="Extra cross X"></label>
      <label>Y <input id="airExtraCrossY" type="number" step="1" aria-label="Extra cross Y"></label>
    </div>
    <div class="air-extra-cross-actions"><button id="airExtraCrossReset" type="button">Reset</button><button id="airExtraCrossClose" type="button">Close</button></div>
  </section>`;
}

function styles() {
  return `#airExtraCrossTool[hidden]{display:none!important}
#airExtraCrossTool{position:fixed;z-index:10000;right:8px;top:112px;width:min(232px,calc(100vw - 16px));max-height:calc(100vh - 128px);overflow:auto;box-sizing:border-box;color:var(--vscode-foreground);background:var(--vscode-editorWidget-background,var(--vscode-editor-background));border:1px solid var(--vscode-panel-border);padding:6px 8px;box-shadow:0 2px 6px #0005}
#airExtraCrossTool h3{margin:0 0 5px;font-size:13px;font-weight:600;cursor:move;touch-action:none}
#airExtraCrossTool .air-extra-cross-fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
#airExtraCrossTool label{display:flex;align-items:center;gap:4px;min-width:0}#airExtraCrossTool input{width:100%;min-width:0}
#airExtraCrossTool .air-extra-cross-actions{display:flex;justify-content:flex-end;gap:5px;margin-top:6px}
#airExtraCrossTool :is(input,button):focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:1px}`;
}

function mount({initial, allowed, repaint, persist, paintMarker, fallbackFocus, canvas}) {
  const coordinate = value => Number.isSafeInteger(value) ? value : 0;
  let state = {visible:initial?.visible===true,x:coordinate(initial?.x),y:coordinate(initial?.y)};
  const tool=document.getElementById('airExtraCrossTool'),toggle=document.getElementById('airExtraCrossToggle');
  const fields={x:document.getElementById('airExtraCrossX'),y:document.getElementById('airExtraCrossY')};
  let manualPosition=null,drag=null;
  function place() {
    if(tool.hidden)return;
    const rect=canvas.getBoundingClientRect(),size=tool.getBoundingClientRect();
    const maxX=Math.max(8,window.innerWidth-size.width-8),maxY=Math.max(8,window.innerHeight-size.height-8);
    // Keep the existing preview toolbar clear; use the visible canvas edge for the modeless tool.
    tool.style.left=Math.min(maxX,Math.max(8,manualPosition?.x??rect.right-size.width-8))+'px';
    tool.style.right='auto';
    tool.style.top=Math.min(maxY,Math.max(8,manualPosition?.y??rect.top+24))+'px';
  }
  function syncFields() { for(const key of ['x','y']) fields[key].value=state[key]; }
  function syncToggle() {
    const available=allowed();
    toggle.disabled=!available;
    toggle.title=available?'Open or hide the world-coordinate Extra cross tool':'Canvas origin style is Hidden. Choose a visible origin style to show the Extra cross.';
    toggle.setAttribute('aria-pressed',String(available&&state.visible));
  }
  function updateAvailability() {
    if(!allowed()&&state.visible){state.visible=false;tool.hidden=true;syncToggle();persist();}
  }
  function focusView() {
    const target=document.querySelector('[data-toolbar-menu="View"] > summary')||fallbackFocus;
    target?.focus({preventScroll:true});
  }
  function close(restoreFocus=true) {
    state.visible=false;tool.hidden=true;syncFields();syncToggle();persist();repaint();
    if(restoreFocus)focusView();
  }
  function open() {
    if(!allowed())return;
    state.visible=true;tool.hidden=false;syncFields();syncToggle();persist();repaint();place();
    fields.x.focus({preventScroll:true});fields.x.select();
  }
  toggle.ikemakerToolbarSync=()=>{updateAvailability();syncToggle()};
  toggle.ikemakerToolbarRun=()=>state.visible?close():open();
  for(const key of ['x','y']) {
    fields[key].addEventListener('input',()=>{
      const value=fields[key].valueAsNumber;
      if(!Number.isSafeInteger(value))return;
      state[key]=value;persist();repaint();
    });
    fields[key].addEventListener('change',()=>{fields[key].value=state[key]});
  }
  document.getElementById('airExtraCrossClose').onclick=()=>close();
  document.getElementById('airExtraCrossReset').onclick=()=>{state.x=state.y=0;syncFields();persist();repaint()};
  // Keys in the tool act on the tool only. Tab may leave the nonmodal surface.
  tool.addEventListener('keydown',event=>{
    event.stopPropagation();
    if(event.key==='Escape'){event.preventDefault();close();}
  });
  const heading=document.getElementById('airExtraCrossHeading');
  heading.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;
    const rect=tool.getBoundingClientRect();
    drag={id:event.pointerId,x:event.clientX-rect.left,y:event.clientY-rect.top};
    try{heading.setPointerCapture(event.pointerId)}catch(_){drag=null;return}
    event.preventDefault();
  });
  heading.addEventListener('pointermove',event=>{
    if(drag?.id!==event.pointerId)return;
    manualPosition={x:event.clientX-drag.x,y:event.clientY-drag.y};place();
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture'])heading.addEventListener(type,event=>{if(drag?.id===event.pointerId)drag=null});
  syncFields();tool.hidden=!state.visible;
  window.addEventListener('resize',place);
  new ResizeObserver(place).observe(canvas);
  if(state.visible)requestAnimationFrame(place);
  return {state:()=>({...state}),visible:()=>state.visible&&allowed(),updateAvailability,
    paint:()=>{if(state.visible&&allowed())paintMarker(state.x,state.y)},
    resetBinding:()=>{state={visible:false,x:0,y:0};manualPosition=null;tool.hidden=true;syncFields();syncToggle()}};
}

module.exports={html,styles,mount};
