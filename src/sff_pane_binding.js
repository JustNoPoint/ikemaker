'use strict';
function bindSffPanes(workspace, saved, visibility, widths, preference, applyLayout, createPaneModel, installPaneMove, paneGrid, installPaneRecovery, installPaneDivider, redraw, installStripDock, resolvePaneDrawerFit) {
  const entries = [
    ['rail', 'Sprites', 'left', '#left1', '.sff-inspector-top h3'],
    ['preview', 'Sprite canvas', 'center', ':scope > .preview', '.sff-canvas-heading'],
    ['drawer', 'Inspector', 'right', '#right1'],
    ['strip', 'Thumbnails', 'bottom', '#sffSpriteStrip', '.sff-strip-header'],
    ['tools', 'SFF workspace', 'bottom', '#right2', '.pane-title']
  ];
  const layout = createPaneModel('sff','workspace',entries.map(([id,,zone])=>({id,zone,height:id==='strip'?100:id==='rail'?320:240,width:id==='tools'?280:300})));
  let state = layout.restore(saved), moved = !!saved;
  let stripMoved=moved && saved.stripMoved===true;
  const detached=()=>stripMoved || isClosed('preview');
  let syncRecovery, drag;
  const dividers=[];
  const byId=id=>state.panes.find(p=>p.id===id);
  function divider(id){
    if (id==='strip' ? !dockStrip.expanded() : (!visibility[visibilityKey[id]] || isClosed(id))) return null;
    const p=byId(id), canvas=byId('preview');
    const narrow=workspace.clientWidth<620;
    // A strip sharing a side column needs the divider between the stacked panes.
    const sibling=id==='strip' && ['left','right'].includes(p.zone)
      ? state.panes.find(q=>q.id!==id && q.zone===p.zone &&
          (q.id==='drawer'?visibility.right1:q.id==='preview'?!q.collapsed:visibility[visibilityKey[q.id]]))
      : null;
    const stacks=!!sibling || (['left','right'].includes(p.zone) && canvas.zone===p.zone);
    const y=narrow || stacks || ['top','bottom'].includes(p.zone);
    const peer=(stacks || p.zone===canvas.zone) && !narrow;
    const end=peer ? state.panes.indexOf(p)<state.panes.indexOf(sibling||canvas)
      : narrow ? p.zone==='top' : p.zone==='left'||p.zone==='top'||
        (p.zone==='center' && canvas.zone==='right');
    const axis=y?'y':'x',node=nodes[id];
    // With headers off the attached strip is drawn one header shorter than its saved size.
    const cut=id==='strip' && y && !detached() && document.documentElement.dataset.ikmPaneHeaders==='off' ? 30 : 0;
    const dim=(y?node.offsetHeight:node.offsetWidth)+cut;
    // The existing SFF view state stores tools height in widths.right2 (170..420).
    const verticalRail=y && id==='rail';
    const min=id==='strip'?(y?90:170):verticalRail?120:170,max=verticalRail?640:420;
    const initial=id==='strip'?(y?100:300):y?(id==='rail'?320:250):(id==='rail'?230:280);
    return {axis,edge:end?'end':'start',min,max,initial,size:Math.min(max,Math.max(min,dim||initial))};
  }
  function resize(id,n,phase){
    const current=divider(id);
    if (phase==='cancel'||!current){drag=null;redraw();return;}
    const axis=current.axis==='x'?'width':'height';
    if (phase==='preview') {drag={id,axis,n};redraw();return;}
    drag=null;
    if(id==='rail' && axis==='width')widths.left1=n;
    if(id==='tools' && axis==='height')widths.right2=n;
    state=layout.apply(state,{type:'resize',id,axis,size:n});
    moved=true;
    applyLayout();
  }
  const isClosed=id=>state.panes.find(p=>p.id===id).collapsed;
  const visibilityKey={rail:'left1',tools:'right2'};
  if (moved) {
    visibility.left1=!isClosed('rail');
    if (isClosed('tools')) visibility.right2=false;
  }
  const nodes = {};
  for (const [id,label,,selector] of entries) {
    const node = nodes[id] = workspace.querySelector(selector);
    node.dataset.paneId = id;
    node.dataset.paneLabel = label;
  }
  const dockStrip=installStripDock(workspace,nodes.strip,nodes.preview,redraw);
  // Show explicit zone targets only while dragging a layout grip, never for artwork.
  function showZones() {
    const strip=document.createElement('div');
    strip.className='pane-drop-zones';
    strip.setAttribute('aria-hidden','true');
    for(const zone of ['left','top','center','bottom','right']) {
      const item=document.createElement('span');
      item.dataset.paneZone=zone;
      item.dataset.paneDrop=zone;
      item.textContent=zone;
      strip.appendChild(item);
    }
    const rect=workspace.getBoundingClientRect();
    strip.style.left=rect.left+rect.width/2+'px';
    strip.style.top=Math.max(0,rect.top+rect.height/2-16)+'px';
    strip.style.maxWidth=rect.width+'px';
    workspace.appendChild(strip);
    return ()=>strip.remove();
  }
  // Direct header swap: drag one pane's header onto another pane and the two trade places.
  const HEADERS={rail:'.sff-inspector-top h3',preview:'.sff-canvas-heading',drawer:':scope > .pane-title',strip:'.sff-strip-header',tools:'.pane-title'};
  const CONTROLS='button,input,select,textarea,a,label,summary,[role=button],[role=tab],[role=separator],[contenteditable]';
  const header=id=>nodes[id].querySelector(HEADERS[id]);
  const headerAt=target=>Object.keys(HEADERS).find(id=>header(id)?.contains(target));
  // Rendered and open now. The model alone does not know a hidden SFF workspace, a closed Inspector or a closed strip.
  const shown=id=>!nodes[id].hidden && nodes[id].getClientRects().length>0 && !byId(id).collapsed &&
    (id!=='drawer' || (!!visibility.right1 && !nodes.drawer.inert)) && (id!=='tools' || !!visibility.right2) &&
    (id!=='strip' || dockStrip.expanded());
  const situation=()=>JSON.stringify([Object.keys(HEADERS).filter(shown),preference.zone,detached(),moved]);
  let grab=null;
  function swapped(peer){
    if (!grab || !peer || peer===grab.id || !shown(grab.id) || !shown(peer) || grab.situation!==situation()) return null;
    // A narrow stack always puts the canvas first, so trading it with a pane below would change nothing on screen.
    if (workspace.clientWidth<620 && [grab.id,peer].includes('preview') && ![grab.id,peer].some(id=>byId(id).zone==='top')) return null;
    try { return layout.apply(state,{type:'swap',id:grab.id,peer,from:grab.from}); } catch { return null; }
  }
  const swap={
    handle(target){
      const id=headerAt(target);
      if (!id) return null;
      const control=target.closest(CONTROLS);
      let el=header(id);
      if (control && el.contains(control)) {
        if (control.dataset.paneMove!==id) return null;
        el=control;
      }
      grab={id,from:JSON.parse(JSON.stringify(state)),situation:situation(),peer:null};
      return {id,el};
    },
    over(x,y){
      const hit=document.elementFromPoint(x,y);
      // The attached strip sits inside the canvas pane, so it is asked first.
      const peer=hit && ['strip','rail','drawer','tools','preview'].find(id=>nodes[id].contains(hit));
      if (grab) grab.peer=swapped(peer)?peer:null;
      return grab?.peer ? nodes[grab.peer] : null;
    },
    commit(){
      const peer=grab.peer, next=swapped(peer), ids=[grab.id,peer];
      if (!next) return;
      const top=workspace.scrollTop, left=workspace.scrollLeft;
      state=next;
      if (ids.includes('strip')) stripMoved=true;
      moved=true;
      // The Inspector's saved zone has to agree, or the next fit would move it back.
      if (ids.includes('drawer')) preference.zone=byId('drawer').zone;
      grab=null;
      applyLayout();
      workspace.scrollTop=top; workspace.scrollLeft=left;
    }
  };
  function movePane(action){
    state=layout.apply(state,action);
    if(action.id==='strip'||action.peer==='strip')stripMoved=true;
    moved=true;
    applyLayout();
    return true;
  }
  function resetPositions(){
    state=layout.restore();stripMoved=false;
    moved=false;
    visibility.left1=true;
    preference.zone='right';
    applyLayout();
  }
  function collapsePane(id,collapsed){
    state=layout.apply(state,{type:'collapse',id,collapsed});
    if (visibilityKey[id]) visibility[visibilityKey[id]]=!collapsed;
    moved=true;
    applyLayout();
  }
  // Pane headers can be switched off from the main header. CSS does the hiding; this keeps focus and
  // scroll in place and offers, as one small menu, what the hidden bars did.
  function mountHeaderSwitch(){
    const root=document.documentElement;
    const off=()=>root.dataset.ikmPaneHeaders==='off';
    let was=off();
    workspace.dataset.paneHeaderHost='sff';
    const focusPane=node=>{ if(!node.hasAttribute('tabindex'))node.tabIndex=-1; node.focus({preventScroll:true}); };
    document.addEventListener('ikmPresentationChanged',()=>{
      if(off()===was)return;
      was=off();
      const active=document.activeElement, pane=Object.values(nodes).find(node=>node.contains(active));
      const top=workspace.scrollTop, left=workspace.scrollLeft;
      placeCommands();
      redraw();
      workspace.scrollTop=top; workspace.scrollLeft=left;
      // A focused grip or close button that has just gone leaves its pane focused.
      if(pane && !active.getClientRects().length) focusPane(pane);
    });
    // Reopening a pane hands focus to its close button, which is not there while headers are off.
    workspace.addEventListener('click',event=>{
      const reopen=event.target.closest('[data-pane-reopen]');
      if(!reopen || !off())return;
      const node=nodes[reopen.dataset.paneReopen];
      setTimeout(()=>{ if(document.activeElement===document.body && node.getClientRects().length) focusPane(node); },0);
    });
    // The canvas heading's two commands move to the drop bar, so the heading row can go.
    let moved_=[], mark=null;
    // Marks the drop zone while it only invites, so a narrow bar may show a shorter invitation.
    const markIdle=bar=>{
      const zone=bar.querySelector(':scope>#sffGestureZone');
      if(mark)return mark();
      if(!zone)return;
      mark=()=>{
        const idle=off() && zone.textContent.includes('Drop PNGs or a sprite');
        zone.toggleAttribute('data-pane-idle',idle);
        // The narrow bar shows a short text, so the full one is kept as its name. The title always explains both uses.
        idle ? zone.setAttribute('aria-label',zone.textContent) : zone.removeAttribute('aria-label');
      };
      new MutationObserver(mark).observe(zone,{childList:true,characterData:true,subtree:true});
      mark();
    };
    const placeCommands=()=>{
      const head=header('preview'), bar=nodes.preview.querySelector('#sffGestureBar');
      if(!head||!bar)return;
      markIdle(bar);
      const focused=document.activeElement;
      if(off()){
        moved_=[...head.querySelectorAll(':scope>button:not([data-pane-move],[data-pane-collapse])')];
        // Ahead of the full-width status line, so they share the first row.
        const status=bar.querySelector(':scope>#sffGestureStatus');
        for(const button of moved_) bar.insertBefore(button,status);
      }else{
        head.append(...moved_);
        moved_=[];
      }
      if(focused!==document.activeElement && focused.isConnected)focused.focus({preventScroll:true});
    };
    function choices(){
      const ids=Object.keys(HEADERS).filter(shown), label=id=>nodes[id].dataset.paneLabel;
      const groups=[['Swap',[]],['Move',[]],['Close',[]]];
      ids.forEach((a,i)=>ids.slice(i+1).forEach(b=>{
        grab={id:a,from:JSON.parse(JSON.stringify(state)),situation:situation(),peer:null};
        if(swapped(b)) groups[0][1].push([label(a)+' with '+label(b),()=>{
          grab={id:a,from:JSON.parse(JSON.stringify(state)),situation:situation(),peer:b};
          swap.commit();
        }]);
      }));
      grab=null;
      for(const id of ids) for(const zone of ['left','right','top','bottom','center']){
        if(byId(id).zone===zone)continue;
        groups[1][1].push([label(id)+' to '+zone,()=>{
          if(id==='drawer')preference.zone=zone;
          movePane({type:'move',id,zone});
        }]);
      }
      for(const id of ids) if(id!=='drawer' && id!=='strip') groups[2][1].push([label(id),()=>collapsePane(id,true)]);
      return groups.filter(group=>group[1].length);
    }
    // The menu itself is shared (toolbar_access); this viewer only says what can change right now.
    workspace.ikemakerPaneArrange=()=>({groups:choices(),reset:resetPositions});
  }
  function mountSwapHeaders(){
    for (const id of Object.keys(HEADERS)) header(id)?.setAttribute('data-pane-swap',id);
    // Pressing on header text must not take focus from where the user is working.
    workspace.addEventListener('mousedown',e=>{
      const id=headerAt(e.target), control=e.target.closest(CONTROLS);
      if (e.button===0 && id && !(control && header(id).contains(control))) e.preventDefault();
    });
  }
  function mount() {
    for (const [id,label,,,title] of entries) {
      if (!title) continue; // inspector has its own move, resize and reveal toolbar
      const heading = nodes[id].querySelector(title);
      if (!heading || heading.querySelector('[data-pane-move]')) continue;
      const button = document.createElement('button');
      button.type='button'; button.dataset.paneMove=id;
      button.title='Move '+label+' (drag or choose position)';
      button.setAttribute('aria-label','Move '+label);
      button.innerHTML='<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path stroke="currentColor" fill="none" d="M8 1V15 M5 4L8 1L11 4 M5 12L8 15L11 12 M1 8H15 M4 5L1 8L4 11 M12 5L15 8L12 11"/></svg>';
      heading.prepend(button);
    }
    const recoverable=entries.filter(e=>e[4] && e[0]!=='strip').map(([id,label,,,selector])=>({
      id,label,node:nodes[id],heading:nodes[id].querySelector(selector)
    })).filter(e=>e.heading);
    syncRecovery=installPaneRecovery(workspace,recoverable,isClosed,(id,collapsed)=>{
      collapsePane(id,collapsed);
    });
    for(const id of ['rail','tools','strip']){
      const sync=installPaneDivider(workspace,id,nodes[id].dataset.paneLabel,()=>divider(id),(n,phase)=>resize(id,n,phase));
      if(id==='strip')nodes.strip.prepend(workspace.querySelector('[data-pane-divider=strip]'));
      dividers.push(sync);
    }
    installPaneMove(workspace,()=>state,movePane,showZones,resetPositions,null,null,swap);
    mountSwapHeaders();
    mountHeaderSwitch();
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',mount,{once:true});
  else mount();
  return {
    save:()=>moved?{...state,stripMoved}:undefined,
    reset(){ state=layout.restore();stripMoved=false; moved=false; },
    resolveFit(fit){
      // Legacy menu/shortcut visibility still owns the rail and optional tools.
      for(const [id,key] of Object.entries(visibilityKey)){
        if (id==='tools' && !visibility[key] && !isClosed(id)) continue;
        if (isClosed(id)===visibility[key]) {
          state=layout.apply(state,{type:'collapse',id,collapsed:!visibility[key]});
          moved=true;
        }
      }
      const zone=fit.preference.zone;
      if(state.panes.find(p=>p.id==='drawer').zone!==zone)
        state=layout.apply(state,{type:'move',id:'drawer',zone});
      if(!moved&&!drag)return fit;
      const visible=state.panes.filter(p=>p.id!=='strip'||detached())
        .filter(p=>p.id!=='tools'||visibility.right2||p.collapsed)
        .map(p=>p.id==='drawer'?{...p,collapsed:fit.preference.collapsed}:
          p.id==='strip'?{...p,collapsed:!dockStrip.expanded()}:p);
      return resolvePaneDrawerFit(fit,visible,workspace.clientWidth);
    },
    draw(fit,rail,legacy){
      for(const p of state.panes)nodes[p.id].dataset.paneZone=p.zone;
      const strip=byId('strip');
      dockStrip(detached(),drag?.id==='strip'&&drag.axis==='height'?drag.n:strip.height);
      workspace.toggleAttribute('data-user-grid',moved||!!drag);
      // Legacy applyLayout updates .hidden after drawing. Restore focus only once visible.
      if(syncRecovery) queueMicrotask(syncRecovery);
      for(const button of workspace.querySelectorAll(':scope > [data-pane-reopen]')){
        const pane=state.panes.find(p=>p.id===button.dataset.paneReopen);
        button.toggleAttribute('data-vertical',workspace.clientWidth>=620 && ['left','right','center'].includes(pane.zone));
      }
      if(dividers.length) queueMicrotask(()=>dividers.forEach(sync=>sync()));
      if(!moved&&!drag)return legacy;
      const extent={
        strip:[strip.width,strip.height],
        rail:[rail,byId('rail').height],preview:[280,230],tools:[byId('tools').width,widths.right2||250],
        drawer:fit.preference.collapsed?[28,28]:[fit.axis==='x'?fit.size:Math.max(200,fit.preference.width),fit.axis==='y'?fit.size:Math.max(170,fit.preference.height)]
      };
      if(drag)extent[drag.id][drag.axis==='width'?0:1]=drag.n;
      const items=state.panes.filter(p=>p.id!=='strip'||detached()).filter(p=>p.id!=='tools'||visibility.right2||p.collapsed)
        .map(p=>{
          if(p.id==='strip' && !dockStrip.expanded())return {...p,width:p.width,height:32,collapsed:true};
          const collapsed=p.id==='drawer'?fit.preference.collapsed:p.collapsed;
          return {...p,collapsed,width:collapsed?28:extent[p.id][0],height:collapsed?28:extent[p.id][1]};
        });
      return paneGrid(items,workspace.clientWidth,workspace.clientHeight);
    }
  };
}
function styles(){return `
#workspace #sffSpriteStrip{position:relative;min-height:0;box-sizing:border-box;overflow:auto}
#workspace>.preview>#sffSpriteStrip:has(#sffStripToggle[aria-expanded=true]){height:var(--strip-size)}
#workspace>#sffSpriteStrip{grid-area:strip}
#workspace #sffSpriteStrip:has(#sffStripToggle[aria-expanded=true]){container-type:size}
@container (min-height:158px){
  #workspace #sffStripList{flex-wrap:wrap;align-content:flex-start;overflow:auto;max-height:calc(100cqh - 53px)}
}
#workspace #sffSpriteStrip .sff-strip-header{min-width:0;gap:2px}
#workspace #sffStripGroup{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
#workspace #sffSpriteStrip>[data-pane-divider]{position:absolute;z-index:3}
#workspace #sffSpriteStrip>[data-axis=y]{inset:0 0 auto}
#workspace #sffSpriteStrip>[data-axis=y][data-edge=end]{inset:auto 0 0}
#workspace #sffSpriteStrip>[data-axis=x]{inset:0 0 0 auto}
#workspace #sffSpriteStrip>[data-axis=x][data-edge=start]{inset:0 auto 0 0}
#workspace [data-pane-divider]{z-index:3;touch-action:none;background:var(--vscode-panel-border,GrayText);opacity:.65}
#workspace [data-pane-divider][hidden]{display:none!important}
#workspace [data-pane-divider][data-axis=x]{cursor:ew-resize;width:5px;justify-self:end;align-self:stretch}
#workspace [data-pane-divider][data-axis=x][data-edge=start]{justify-self:start}
#workspace [data-pane-divider][data-axis=y]{cursor:ns-resize;height:5px;align-self:end;justify-self:stretch}
#workspace [data-pane-divider][data-axis=y][data-edge=start]{align-self:start}
#workspace [data-pane-divider]:is(:hover,:focus-visible){opacity:1;background:var(--vscode-focusBorder,Highlight);outline:1px solid var(--vscode-focusBorder,Highlight)}
#workspace>[data-pane-closed],#workspace>[data-pane-reopen][hidden]{display:none!important}
#workspace [data-pane-collapse],#workspace>[data-pane-reopen]{display:inline-flex;align-items:center;justify-content:center;gap:3px;flex:0 0 22px;min-height:22px;min-width:0;border:0;padding:2px;vertical-align:middle;color:inherit;background:transparent}
#workspace [data-pane-collapse]{width:22px;height:22px}
#workspace>[data-pane-reopen]{container-type:inline-size;width:100%;height:28px;align-self:start;max-width:180px;overflow:hidden;white-space:nowrap;background:var(--vscode-sideBar-background,Canvas);color:var(--vscode-sideBar-foreground,CanvasText)}
#workspace>[data-pane-reopen][data-vertical]{width:28px;height:100%;max-height:160px;writing-mode:vertical-rl}
@container (inline-size < 132px){#workspace>[data-pane-reopen]>span{display:none}}
#workspace>[data-pane-reopen]>svg{flex:none}
#workspace :is([data-pane-collapse],[data-pane-reopen]):focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px}
#workspace[data-user-grid]{gap:0!important}
#workspace[data-user-grid]>#right2{grid-area:tools!important}
#workspace [data-pane-move]{display:inline-flex;align-items:center;justify-content:center;vertical-align:middle;flex:0 0 22px;width:22px;min-width:22px;height:22px;padding:1px;border:0;background:transparent;color:inherit;touch-action:none;cursor:grab}
#workspace [data-pane-move]:focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px}
#workspace .pane-drop-zones{position:fixed;transform:translateX(-50%);display:flex;flex-wrap:wrap;justify-content:center;z-index:1200;color:var(--vscode-foreground,CanvasText);background:var(--vscode-editorWidget-background,Canvas);border:1px solid var(--vscode-focusBorder,Highlight)}
#workspace [data-pane-drop]{text-transform:capitalize;padding:8px;cursor:move}
#workspace [data-pane-target]{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px}
#workspace [data-pane-target=swap]{background-color:var(--vscode-list-dropBackground,rgba(127,127,127,.3))}
#workspace [data-pane-swap]{cursor:grab;touch-action:none;user-select:none}
#workspace [data-pane-move] svg{pointer-events:none}
@media (max-width:640px){
  .sff-header-options{column-gap:4px}
  .sff-header-options>label[data-sff-header-button-labels]{font-size:0!important}
  .sff-header-options>label[data-sff-header-button-labels]>select{font-size:12px}
}
html[data-ikm-pane-headers=off] #workspace [data-pane-move],
html[data-ikm-pane-headers=off] #workspace [data-pane-collapse],
html[data-ikm-pane-headers=off] #workspace .sff-inspector-top>h3,
html[data-ikm-pane-headers=off] #workspace .sff-canvas-title,
html[data-ikm-pane-headers=off] #right1 .sff-inspector-title strong,
html[data-ikm-pane-headers=off] #right1 .sff-inspector-title::after,
html[data-ikm-pane-headers=off] #workspace .sff-strip-header>strong{display:none!important}
html[data-ikm-pane-headers=off] #workspace>.preview{position:relative}
html[data-ikm-pane-headers=off] #workspace #sffGestureBar>#sffGestureZone{flex:1 1 0!important;min-width:70px}
html[data-ikm-pane-headers=off] #workspace #sffGestureBar{container:ikm-drop / inline-size}
@container ikm-drop (max-width:619px){
  html[data-ikm-pane-headers=off] #workspace #sffGestureBar>button:not(#ikm-a):not(#ikm-b):not(#ikm-c){min-width:0!important;padding-inline:4px!important;font-size:12px}
  html[data-ikm-pane-headers=off] #workspace #sffGestureBar>#sffGestureZone:not(#ikm-a):not(#ikm-b):not(#ikm-c){box-sizing:border-box;height:auto!important;min-height:28px!important;min-width:72px;padding:0 2px!important;font-size:11px;line-height:12px;text-align:center}
}
@container ikm-drop (max-width:559px){
  html[data-ikm-pane-headers=off] #workspace #sffGestureBar>#sffGestureZone[data-pane-idle]:not(#ikm-a):not(#ikm-b):not(#ikm-c){font-size:0}
  html[data-ikm-pane-headers=off] #workspace #sffGestureBar>#sffGestureZone[data-pane-idle]:not(#ikm-a):not(#ikm-b):not(#ikm-c)::after{content:"⤓ Drop here";font-size:11px}
}
/* A side-by-side canvas pane can be 400-470px wide. One row there: whole labels, on two lines where needed.
   Each box starts from a fixed width and shares the spare room, so changing drop text moves nothing.
   The bar is the query container, so only its children are sized here. Narrower bars wrap as before. */
@container ikm-drop (min-width:360px) and (max-width:440px){
  html[data-ikm-pane-headers=off] #workspace #sffGestureBar>:not(#sffGestureStatus):not(#ikm-a):not(#ikm-b):not(#ikm-c):not(#ikm-d){box-sizing:border-box;margin:0;min-width:0!important;height:auto!important;min-height:28px!important;white-space:normal;line-height:12px;text-align:center}
  html[data-ikm-pane-headers=off] #workspace #sffGestureBar>:not(#sffGestureStatus,[data-pane-idle]):not(#ikm-a):not(#ikm-b):not(#ikm-c):not(#ikm-d){font-size:11px}
  html[data-ikm-pane-headers=off] #workspace #sffGestureBar>button:not(#ikm-a):not(#ikm-b):not(#ikm-c):not(#ikm-d){padding:1px 3px!important}
  html[data-ikm-pane-headers=off] #workspace #sffGestureBar>#sffGestureGrab:not(#ikm-a):not(#ikm-b):not(#ikm-c):not(#ikm-d){flex:1 1 70px!important}
  html[data-ikm-pane-headers=off] #workspace #sffGestureBar>#sffGestureSend:not(#ikm-a):not(#ikm-b):not(#ikm-c):not(#ikm-d){flex:1 1 48px!important}
  html[data-ikm-pane-headers=off] #workspace #sffGestureBar>#sffGestureZone:not(#ikm-a):not(#ikm-b):not(#ikm-c):not(#ikm-d){flex:2 1 80px!important;line-height:11px}
  html[data-ikm-pane-headers=off] #workspace #sffGestureBar>button:not(#sffGestureGrab,#sffGestureSend):not(#ikm-a):not(#ikm-b):not(#ikm-c):not(#ikm-d){flex:1 1 68px!important}
}
html[data-ikm-pane-headers=off] #workspace .sff-canvas-heading:not(:has(>button:not([data-pane-move],[data-pane-collapse]))){display:none}
html[data-ikm-pane-headers=off] #right1 .sff-inspector-header{display:flex;flex-wrap:wrap;align-items:center}
html[data-ikm-pane-headers=off] #right1 .sff-inspector-title{display:contents}
html[data-ikm-pane-headers=off] #right1 .sff-inspector-section{flex:1 1 90px;order:1}
html[data-ikm-pane-headers=off] #right1 .sff-inspector-title :is(.size-tool,#closeSffInspector){order:2}
html[data-ikm-pane-headers=off] #right1 .sff-inspector-options{flex:1 0 100%;order:3}
html[data-ikm-pane-headers=off] #workspace #right2 h3.pane-title{float:right;margin:0;min-height:0;font-size:0}
html[data-ikm-pane-headers=off] #workspace #right2 h3.pane-title .size-tool{font-size:12px}
html[data-ikm-pane-headers=off] #workspace #sffSpriteStrip:has(#sffStripToggle[aria-expanded=true])>.sff-strip-header{position:absolute;top:2px;right:2px;bottom:auto;width:72px;box-sizing:border-box;flex-wrap:wrap;justify-content:center;gap:2px;z-index:2}
html[data-ikm-pane-headers=off] #workspace #sffSpriteStrip:has(#sffStripToggle[aria-expanded=true])>#sffStripList{margin-right:76px}
html[data-ikm-pane-headers=off] #workspace #sffSpriteStrip:has(#sffStripToggle[aria-expanded=true]) #sffStripGroup{flex:1 0 100%;text-align:center}
html[data-ikm-pane-headers=off] #workspace>.preview>#sffSpriteStrip:has(#sffStripToggle[aria-expanded=true]){height:calc(var(--strip-size) - 30px)}
@container (min-height:128px){
  html[data-ikm-pane-headers=off] #workspace #sffStripList{flex-wrap:wrap;align-content:flex-start;overflow:auto;max-height:calc(100cqh - 23px)}
}
`;}
module.exports={bindSffPanes,styles};
