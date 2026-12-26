'use strict';

const icon = '<path d="M2 12h20M12 2v20" stroke="#26a8ff" stroke-width="2.2"/>';

function html({air=false}={}) {
  return `<dialog id="previewGuidePositions" aria-labelledby="previewGuideHeading"${air?' aria-describedby="previewGuideHint"':''}><form method="dialog">
    <h3 id="previewGuideHeading">Guide positions</h3>
    ${air?'<p id="previewGuideHint">Drag guides in clear preview space. Collision editing, sprite moves and Preview Layers take priority; adjust covered guides here.</p>':''}
    <label>Horizontal guide (Y) <input type="number" step="1" required id="previewGuideY"></label>
    <label>Vertical guide (X) <input type="number" step="1" required id="previewGuideX"></label>
    <div><button type="button" id="previewGuideReset">Reset to origin</button> <button type="submit">Done</button></div>
  </form></dialog>`;
}

function styles() {
  return `#previewGuidePositions{max-width:calc(100vw - 24px);max-height:calc(100vh - 24px);box-sizing:border-box;overflow:auto;color:var(--vscode-foreground);background:var(--vscode-editorWidget-background);border:1px solid var(--vscode-panel-border);padding:12px}
#previewGuidePositions form{display:grid;gap:8px;margin:0}#previewGuidePositions h3{margin:0;font-size:14px}#previewGuideHint{max-width:250px;margin:0;color:var(--vscode-descriptionForeground,var(--vscode-foreground));font-size:11px}#previewGuidePositions label{display:flex;align-items:center;justify-content:space-between;gap:8px}#previewGuidePositions input{width:100px;min-width:0}#previewGuidePositions form>div{display:flex;gap:5px;justify-content:flex-end}#previewGuidePositions::backdrop{background:#0005}`;
}

function mount({canvas, ctx, initial, camera, rulers, repaint, persist}) {
  const coordinate = value => Number.isSafeInteger(Math.round(value)) ? Math.round(value) : 0;
  let state = {visible: initial?.visible === true, x: coordinate(initial?.x), y: coordinate(initial?.y)};
  let drag = null, returnFocus = null;
  const toggle = document.getElementById('previewGuidesToggle');
  const positionButton = document.getElementById('previewGuidePositionsAction');
  const dialog = document.getElementById('previewGuidePositions');
  const fields = {x: document.getElementById('previewGuideX'), y: document.getElementById('previewGuideY')};
  function sync() {
    const changed = toggle.checked !== state.visible;
    toggle.checked = state.visible;
    toggle.setAttribute('aria-pressed', String(state.visible));
    if (changed) toggle.dispatchEvent(new Event('change', {bubbles:true}));
    for (const key of ['x','y']) fields[key].value = state[key];
  }
  function changed() { sync(); repaint(); persist(); }
  function finish(cancel = false) {
    if (!drag) return false;
    const current = drag;
    drag = null;
    if (cancel) state[current.key] = current.start;
    if (canvas.hasPointerCapture(current.pointer)) canvas.releasePointerCapture(current.pointer);
    canvas.style.cursor = 'move';
    changed();
    return true;
  }
  toggle.ikemakerToolbarSync = () => toggle.setAttribute('aria-pressed', String(state.visible));
  toggle.ikemakerToolbarRun = () => { finish(true); state.visible = !state.visible; changed(); };
  positionButton.ikemakerToolbarRun = () => {
    finish(true);
    sync();
    if (dialog.open) return;
    const menu = document.activeElement?.closest('[data-toolbar-menu]');
    returnFocus = menu?.querySelector(':scope > summary') || document.querySelector('[data-toolbar-menu="View"] > summary') || canvas;
    dialog.showModal();
  };
  dialog.addEventListener('close', () => {
    const target = returnFocus?.isConnected && returnFocus.getClientRects().length ? returnFocus : canvas;
    returnFocus = null;
    target.focus({preventScroll:true});
  });
  for (const key of ['x','y']) fields[key].addEventListener('change', () => {
    const value = fields[key].valueAsNumber;
    if (Number.isSafeInteger(value)) state[key] = value;
    changed();
  });
  document.getElementById('previewGuideReset').onclick = () => { state.x = state.y = 0; changed(); };
  function positions() {
    const view = camera();
    return {x: canvas.width / 2 + view.x + state.x * view.zoom,
      y: canvas.height / 2 + view.y + state.y * view.zoom};
  }
  function paint() {
    if (!state.visible) return;
    const p = positions();
    ctx.save();
    const light = document.body.classList.contains('vscode-light') || document.body.classList.contains('vscode-high-contrast-light');
    ctx.strokeStyle = window.matchMedia?.('(forced-colors: active)').matches ? getComputedStyle(canvas).color : light ? '#007b89' : '#00ffff';
    ctx.lineWidth = 1;
    ctx.setLineDash([]);
    ctx.beginPath();
    if (p.x >= 0 && p.x < canvas.width) { const x = Math.floor(p.x)+.5;ctx.moveTo(x,0);ctx.lineTo(x,canvas.height); }
    if (p.y >= 0 && p.y < canvas.height) { const y = Math.floor(p.y)+.5;ctx.moveTo(0,y);ctx.lineTo(canvas.width,y); }
    ctx.stroke();
    ctx.restore();
  }
  function point(event) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || !(camera().zoom > 0)) return null;
    return {x:(event.clientX-rect.left)*canvas.width/rect.width,y:(event.clientY-rect.top)*canvas.height/rect.height,
      scaleX:rect.width/canvas.width,scaleY:rect.height/canvas.height};
  }
  function hit(event) {
    if (!state.visible) return null;
    const p = point(event), lines = positions();
    if (!p || p.x < 0 || p.y < 0 || p.x >= canvas.width || p.y >= canvas.height || (rulers() && (p.x <= 38 || p.y <= 22))) return null;
    const dx = lines.x >= 0 && lines.x < canvas.width ? Math.abs(p.x-lines.x)*p.scaleX : Infinity;
    const dy = lines.y >= 0 && lines.y < canvas.height ? Math.abs(p.y-lines.y)*p.scaleY : Infinity;
    if (Math.min(dx,dy) > 5) return null;
    return dx <= dy ? 'x' : 'y';
  }
  function world(p,key) {
    const view = camera(), center = key==='x' ? canvas.width/2 : canvas.height/2;
    return (p[key]-center-view[key])/view.zoom;
  }
  function begin(event) {
    if (drag || event.button !== 0) return false;
    const key=hit(event), p=point(event);
    if (!key || !p) return false;
    drag={key,pointer:event.pointerId,start:state[key],offset:state[key]-world(p,key)};
    try { canvas.setPointerCapture(event.pointerId); } catch (_) { drag=null;return false; }
    canvas.style.cursor=key==='x'?'ew-resize':'ns-resize';
    event.preventDefault();
    return true;
  }
  function move(event) {
    if (!drag || event.pointerId !== drag.pointer) return false;
    const p=point(event);
    if (p) {state[drag.key]=coordinate(world(p,drag.key)+drag.offset);repaint();}
    return true;
  }
  function end(event,cancel=false) {
    return drag?.pointer===event.pointerId && finish(cancel);
  }
  canvas.addEventListener('lostpointercapture',event=>end(event,true));
  window.addEventListener('blur',()=>finish(true));
  window.addEventListener('keydown',event=>{if(event.key==='Escape'&&drag){event.preventDefault();event.stopImmediatePropagation();finish(true)}},true);
  sync();
  return {state:()=>({...state}),visible:()=>state.visible,paint,hit,begin,move,end,cancel:()=>finish(true),active:()=>Boolean(drag),resetBinding:()=>{finish(true);state={visible:false,x:0,y:0};sync();}};
}

module.exports={icon, html, styles, mount};
