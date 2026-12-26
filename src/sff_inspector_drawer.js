function mountInspectorDrawer({paneBinding, workspace, inspector, visibility, widths, preference, fitDrawer, drawerGrid, mountDrawerGrip, applyLayout, saved, vscode, model}) {
  const grip = document.createElement('div');
  grip.className = 'inspector-grip';
  grip.tabIndex = -1;
  workspace.insertBefore(grip, inspector);
  const expand = document.createElement('button');
  expand.type = 'button';
  expand.className = 'inspector-expand';
  expand.dataset.drawer = 'expand';
  expand.title = 'Expand inspector';
  expand.setAttribute('aria-label', 'Expand inspector');
  expand.setAttribute('aria-controls', inspector.id);
  expand.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  expand.hidden = true;
  expand.addEventListener('click', expandCompact);
  let preview = null, fit, sync, priorScroll = 0, compactOn = false;
  function draw() {
    const narrow = workspace.clientWidth <= 620;
    const rail = visibility.left1 ? Math.max(170, Math.min(420, workspace.clientWidth - 280, Math.round(widths.left1 || 276))) : 0;
    const space = {width: workspace.clientWidth < 960 ? 0 : workspace.clientWidth - rail, height: workspace.clientHeight};
    const resolve = input => {
      const legacy = fitDrawer(input,space);
      return paneBinding?.resolveFit ? paneBinding.resolveFit(legacy) : legacy;
    };
    fit = resolve({...preference, width:widths.right1, collapsed:!visibility.right1});
    if (preview !== null) fit = resolve({...fit.preference,[fit.axis==='x'?'width':'height']:preview});
    const compact = !fit.preference.collapsed && ((fit.axis==='x' && fit.size<150) || (fit.axis==='y' && fit.size<100));
    const closingTools = workspace.dataset.inspectorTools === '1' && !visibility.right2;
    if(compact)workspace.dataset.inspectorCompact='1';
    else delete workspace.dataset.inspectorCompact;
    const tools = !!visibility.right2, toolsEl = workspace.querySelector('#right2');
    if (toolsEl) { toolsEl.classList.toggle('hidden', !tools); toolsEl.hidden = !tools; toolsEl.setAttribute('aria-hidden', tools ? 'false' : 'true'); }
    let layout = drawerGrid(fit,visibility.left1,narrow,rail);
    if (tools && fit.axis === 'x') layout.rows = 'minmax(230px,1fr)';
    if (paneBinding) layout = paneBinding.draw(fit,rail,layout);
    workspace.dataset.inspectorAxis=fit.axis;
    if (tools) { workspace.dataset.inspectorTools='1'; workspace.style.setProperty('--inspector-tools-max', Math.max(140, Math.min(380, Math.round(widths.right2 || 240))) + 'px'); }
    else { delete workspace.dataset.inspectorTools; workspace.style.removeProperty('--inspector-tools-max'); }
    workspace.style.gridTemplateAreas=layout.areas;
    workspace.style.gridTemplateColumns=layout.columns;
    workspace.style.gridTemplateRows=layout.rows;
    grip.classList.toggle('collapsed',!visibility.right1);
    sync?.();
    applyCompact(compact);
    if (closingTools) {
      const previewEl = workspace.querySelector(':scope > .preview');
      if (previewEl) {
        const previewRect = previewEl.getBoundingClientRect(), workspaceRect = workspace.getBoundingClientRect();
        if (previewRect.bottom <= workspaceRect.top) workspace.scrollTop += previewRect.top - workspaceRect.top;
      }
    }
  }
  function reveal(){
    if(fit.axis==='y') workspace.scrollTop += grip.getBoundingClientRect().top - workspace.getBoundingClientRect().top;
    else grip.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function focusGrip() {
    const sep = grip.querySelector('[role=separator]:not([hidden])');
    if (sep && typeof sep.focus === 'function') sep.focus();
    else grip.focus();
  }
  function applyCompact(on) {
    if(!sync) return;
    const bar=grip.querySelector('[role=toolbar]');
    if(expand.parentElement!==bar) bar.appendChild(expand);
    if ((on && inspector.contains(document.activeElement)) || (!on && document.activeElement===expand)) focusGrip();
    expand.hidden=!on;
    inspector.inert=on;
  }
  function expandCompact() {
    const scroll = inspector.scrollTop;
    if (fit.axis === 'y') preference.height = 240; else widths.right1 = 300;
    applyLayout();

    inspector.scrollTop = scroll;
    reveal();
    focusGrip();
  }
  function zoneAt(x,y) {
    const r=workspace.getBoundingClientRect();
    if(x<r.left||x>r.right||y<r.top||y>r.bottom)return null;
    const u=(x-r.left)/r.width,v=(y-r.top)/r.height;
    return u<.24?'left':u>.76?'right':v<.28?'top':v>.72?'bottom':'center';
  }
  draw();
  // Keep the temporary stacked viewport separate from the saved pane dimensions.
  const owner = () => JSON.stringify([model.fullPath,model.sourceFingerprint,model.sessionActiveOwnerDef]);
  const savedScroll = saved?.drawerScroll;
  let restoringScroll = false;
  if (fit.stacked && visibility.right1 && savedScroll?.zone === fit.preference.zone &&
      savedScroll.owner === owner() && Number.isFinite(savedScroll.top) && savedScroll.top > 0) {
    // Header fitting changes the workspace height over the first few frames.
    // Never take the viewport back from a user who has already begun interacting.
    restoringScroll = true;
    const stop = () => {
      restoringScroll = false;
      for (const type of events) window.removeEventListener(type, stop, true);
    };
    const events = ['wheel','pointerdown','keydown','touchstart','pagehide'];
    for (const type of events) window.addEventListener(type, stop, {capture:true,passive:true});
    let previous = -1, stable = 0, frames = 0;
    function restore() {
      if (!restoringScroll) return;
      if (!fit.stacked || !visibility.right1 || savedScroll.zone !== fit.preference.zone ||
          savedScroll.owner !== owner() || !workspace.isConnected) return stop();
      const height = workspace.clientHeight;
      stable = height && height === previous ? stable + 1 : 0;
      previous = height;
      if (++frames < 10 && stable < 2) return requestAnimationFrame(restore);
      stop();
      if (height) workspace.scrollTop = Math.min(savedScroll.top, Math.max(0, workspace.scrollHeight - height));
    }
    requestAnimationFrame(restore);
  }
  function persistStackedScroll() {
    if (restoringScroll || !fit.stacked || !visibility.right1 || !workspace.clientHeight) return;
    const base = vscode.getState();
    if (!base || base.filename !== model.fullPath || base.sourceFingerprint !== model.sourceFingerprint ||
        base.sessionActiveOwnerDef !== model.sessionActiveOwnerDef) return;
    const top = Math.max(0, workspace.scrollTop);
    if (base.drawerScroll?.top === top && base.drawerScroll.zone === fit.preference.zone && base.drawerScroll.owner === owner()) return;
    vscode.setState({...base,drawerScroll:{zone:fit.preference.zone,top,owner:owner()}});
  }
  let scrollTimer = 0;
  workspace.addEventListener('scroll', () => {
    if (!scrollTimer) scrollTimer = setTimeout(() => { scrollTimer = 0; persistStackedScroll(); }, 100);
  }, {passive:true});
  window.addEventListener('pagehide', () => { clearTimeout(scrollTimer); persistStackedScroll(); });
  sync=mountDrawerGrip(grip,{
    read:()=>({zone:fit.preference.zone,resizeZone:fit.resizeZone,axis:fit.axis,size:fit.size,collapsed:!visibility.right1,min:fit.axis==='x'?40:56,max:fit.axis==='x'?420:640}),
    toggle(){
      if(visibility.right1)priorScroll=inspector.scrollTop;
      visibility.right1=!visibility.right1;
      applyLayout();
      if(visibility.right1)inspector.scrollTop=priorScroll;
      reveal();
    },
    resize(n){if(fit.axis==='x')widths.right1=n;else preference.height=n;applyLayout();reveal()},
    preview(n){preview=n;draw()},
    setZone(zone){preference.zone=zone;applyLayout();reveal()},
    zoneAt,
    hint(z){if(z)workspace.dataset.moveHint=z;else delete workspace.dataset.moveHint},
    reset(){preference.zone='right';preference.height=240;widths.right1=300;visibility.right1=true;applyLayout();reveal()}
  });
  applyCompact(compactOn);
  new ResizeObserver(()=>{
    const inPane = grip.contains(document.activeElement) || inspector.contains(document.activeElement);
    draw();
    if(inPane)reveal();
  }).observe(workspace);
  return draw;
}
function styles(){return `
#workspace[data-inspector-axis] {display:grid!important;overflow:auto;position:relative}
#workspace[data-inspector-axis][data-inspector-tools]{grid-auto-rows:minmax(140px,var(--inspector-tools-max,300px))}
#workspace[data-inspector-axis]>#left1{grid-area:rail;width:auto;min-width:0;max-width:none;overflow:auto!important;min-height:0}
#workspace[data-inspector-axis]>.preview{grid-area:preview;min-width:0;min-height:0;overflow:auto}
#workspace[data-inspector-axis]>#right1{grid-area:drawer;margin-top:28px!important;min-height:0!important;max-height:none!important;height:auto!important;align-self:stretch;overflow:auto}
#workspace[data-inspector-axis]>#right2{grid-area:auto;grid-column:1/-1;min-width:0;min-height:0;overflow:auto}
#workspace[data-inspector-axis]>#right2[hidden],#workspace[data-inspector-axis]>#right2.hidden{display:none!important}
#workspace[data-inspector-axis]>.inspector-grip{grid-area:drawer;align-self:start;z-index:2;min-width:0;background:var(--vscode-sideBar-background);color:var(--vscode-foreground)}
.inspector-grip [role=toolbar]{display:flex;align-items:center;height:28px;gap:2px}
.inspector-grip [data-drawer]{padding:0 2px;min-width:0;height:24px;box-sizing:border-box;flex:0 0 24px;line-height:22px;text-align:center}
.inspector-grip [data-drawer=zone]{flex:1 1 auto}
.inspector-grip [data-drawer=move]{touch-action:none;cursor:grab}
.inspector-grip [data-drawer=resize]{touch-action:none;user-select:none;cursor:ew-resize}
.inspector-grip [data-drawer=resize][aria-orientation=horizontal]{cursor:ns-resize}
.inspector-grip [data-drawer]:is(button){font-size:0!important;width:24px!important;min-width:0!important;max-width:24px!important;overflow:hidden}
.inspector-grip svg{width:16px;height:16px;vertical-align:middle;pointer-events:none}
.inspector-grip.collapsed svg{transform:rotate(180deg)}
.inspector-grip [hidden]{display:none!important}
.inspector-grip [data-drawer]:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:-2px}
@media (forced-colors:none){body.vscode-dark .inspector-grip{--vscode-focusBorder:var(--vscode-foreground,CanvasText)}}
#workspace[data-inspector-axis=x][data-inspector-compact]>.inspector-grip{min-width:0;max-width:100%}
#workspace[data-inspector-axis=x][data-inspector-compact]>.inspector-grip [role=toolbar]{flex-direction:column;flex-wrap:nowrap;align-items:center;align-self:start;height:auto;gap:2px;padding:2px 0;box-sizing:border-box;max-width:100%}
#workspace[data-inspector-axis=x][data-inspector-compact]>.inspector-grip [data-drawer]{flex:0 0 24px;align-self:center;width:24px;height:24px;min-width:0;max-width:24px;box-sizing:border-box}
#workspace[data-inspector-axis=x][data-inspector-compact]>.inspector-grip [data-drawer=zone]{flex:0 0 24px;width:24px}

#workspace[data-inspector-compact]>.inspector-grip [data-drawer=expand]{display:inline-flex;align-items:center;justify-content:center;width:24px;min-width:0;max-width:24px;padding:0;border:0;background:transparent;color:inherit;cursor:pointer}
#workspace[data-inspector-compact]>.inspector-grip [data-drawer=expand]:hover{background:var(--vscode-toolbar-hoverBackground)}
#workspace[data-inspector-compact]>.inspector-grip [data-drawer=expand] svg{flex:0 0 16px}
#workspace[data-inspector-axis=y][data-inspector-compact]>.inspector-grip [data-drawer=expand] svg{transform:rotate(90deg)}
#workspace[data-inspector-compact]>#right1{visibility:hidden!important}
#workspace[data-move-hint]::after{position:absolute;pointer-events:none;z-index:12;content:'Move Pane → ' attr(data-move-hint);left:35%;top:35%;background:var(--vscode-editorWidget-background);border:2px solid var(--vscode-focusBorder);padding:6px}
`}
module.exports={mountInspectorDrawer,styles}
