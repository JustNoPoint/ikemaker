'use strict';
const defaults=[
  {id:'rail',zone:'left',width:300,height:310,label:'Sound organizer'},
  {id:'preview',zone:'center',width:480,height:410,label:'Waveform'},
  {id:'tools',zone:'right',width:280,height:280,label:'Sound tools'},
  {id:'strip',zone:'bottom',width:270,height:185,label:'Sound list'}
];
const styles=`
#previewPane>#soundsPane[data-snd-bottom-list]{height:var(--snd-inline-list-height,auto);flex:none}
:is(#previewPane>#soundsPane[data-list-sized],.workspace[data-snd-rearranged]>#soundsPane[data-snd-bottom-list]){display:flex;flex-direction:column}
:is(#previewPane>#soundsPane[data-list-sized],.workspace[data-snd-rearranged]>#soundsPane[data-snd-bottom-list])>.snd-sound-bottom{flex:none}
:is(#previewPane>#soundsPane[data-list-sized],.workspace[data-snd-rearranged]>#soundsPane[data-snd-bottom-list])>#sndSoundListContent:not([hidden]){display:flex;flex-direction:column;min-height:0;flex:auto}
:is(#previewPane>#soundsPane[data-list-sized],.workspace[data-snd-rearranged]>#soundsPane[data-snd-bottom-list]) #sndSoundListContent>:not(#entries){flex:none}
:is(#previewPane>#soundsPane[data-list-sized],.workspace[data-snd-rearranged]>#soundsPane[data-snd-bottom-list]) #entries{flex:auto;min-height:44px;max-height:none;overflow:auto}
#previewPane>[data-pane-divider=listInline]{box-sizing:border-box;display:block;cursor:row-resize;height:7px;margin:-4px 0 2px;flex:none;background:linear-gradient(var(--vscode-panel-border,GrayText),var(--vscode-panel-border,GrayText)) center/100% 1px no-repeat}
#previewPane>[data-pane-divider=listInline]:is(:hover,:focus-visible){background:var(--vscode-focusBorder,Highlight);outline-offset:-2px}
#previewPane>[data-pane-divider=listInline][hidden]{display:none!important}
.workspace[data-snd-rearranged]>#soundsPane[data-snd-bottom-list]{min-height:0;max-height:none;height:auto;margin:0;overflow:auto;grid-area:strip;align-self:stretch}
body.voiceDrawerOpen .workspace[data-snd-tool-board]>#organizePane[data-pane-closed]{display:block!important}
body.voiceDrawerOpen .workspace[data-snd-tool-board]>:is([data-pane-reopen],[data-pane-divider]){display:none!important}
body.voiceDrawerOpen #soundsPane [data-pane-move]{display:none!important}
.workspace[data-snd-tool-board]{position:relative}
.workspace[data-snd-tool-board]>[data-pane-divider]{position:absolute;z-index:7;cursor:col-resize;box-sizing:border-box;background:transparent}
.workspace[data-snd-tool-board]>[data-pane-divider][data-axis=y]{cursor:row-resize}
.workspace[data-snd-tool-board]>[data-pane-divider][hidden]{display:none!important}
.workspace[data-snd-tool-board]>[data-pane-divider]:is(:hover,:focus-visible){outline-offset:-2px;background:var(--vscode-focusBorder,Highlight)}

.workspace[data-snd-tool-board]>:is(#organizePane,#previewPane,#toolsPane)[data-pane-closed],
.workspace[data-snd-tool-board]>[data-pane-reopen]:is([hidden],[data-snd-unavailable]){display:none!important}
.workspace[data-snd-tool-board] [data-pane-collapse]{min-width:18px;flex:none;padding:1px 2px}
.workspace[data-snd-tool-board]>[data-pane-reopen]{display:flex;gap:4px;align-items:center;justify-content:safe center;min-width:0;min-height:0;overflow:auto;padding:2px;align-self:stretch;justify-self:stretch}
.workspace[data-snd-tool-board] :is([data-pane-collapse],[data-pane-reopen]):focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px}
@media(min-width:651px){.workspace[data-snd-tool-board]:not([data-snd-folded])>[data-pane-reopen]:is([data-pane-zone=left],[data-pane-zone=right],[data-pane-zone=center]){writing-mode:vertical-rl}}

.workspace[data-snd-rearranged]{display:grid!important;gap:0!important;overflow:auto!important}
@media(max-width:650px){.workspace[data-snd-rearranged]>.compact-section-nav{grid-area:soundNav;min-width:0}}
.workspace[data-snd-rearranged]>:is(#organizePane,#previewPane,#toolsPane):not([hidden]):not([data-layout-hidden]){
 min-width:0!important;min-height:0!important;max-height:none!important;max-width:none!important;width:auto!important;height:auto!important;
 align-self:stretch!important;justify-self:stretch!important;box-sizing:border-box;overflow:auto!important}
.workspace[data-snd-rearranged]>:is(#organizePane,#toolsPane):is([hidden],[data-layout-hidden]){display:none!important}
.workspace[data-snd-tool-board] [data-pane-move]{cursor:grab;touch-action:none;padding:1px 3px;min-width:19px;flex:none}
.workspace[data-snd-tool-board] [data-pane-move]:focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight)}
.snd-move-heading{display:flex;align-items:center;gap:5px;margin:0;font-size:12px}
.snd-placement-zones{position:fixed;z-index:2147483646;display:flex;flex-wrap:wrap;gap:4px;transform:translate(-50%,-50%);justify-content:center}
.snd-placement-zones span{padding:6px;background:var(--vscode-editorWidget-background,Canvas);color:var(--vscode-foreground,CanvasText);border:1px solid var(--vscode-focusBorder,Highlight)}
.workspace[data-snd-tool-board] [data-pane-target]{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px}
.workspace[data-snd-tool-board] [data-pane-target=swap]{box-shadow:inset 0 0 0 9999px var(--vscode-list-dropBackground,rgba(127,127,127,.3))}
.workspace[data-snd-tool-board] [data-pane-swap]{cursor:grab;touch-action:none;user-select:none}
html[data-ikm-pane-headers=off] .workspace[data-snd-tool-board] :is([data-pane-move],[data-pane-collapse]),
html[data-ikm-pane-headers=off] .workspace[data-snd-tool-board] .snd-move-heading,
html[data-ikm-pane-headers=off] #sndSoundToolsHeader .snd-tools-row>strong{display:none!important}
html[data-ikm-pane-headers=off] .workspace[data-snd-tool-board] [data-pane-swap]{cursor:auto;user-select:auto}
html[data-ikm-pane-headers=off] #sndSoundToolsHeader .snd-tools-row>button:not(#ikm-a):not(#ikm-b):not(#ikm-c){min-width:0!important;font-size:11px;padding:1px 4px!important}
html[data-ikm-pane-headers=off] .snd-wave-tools>.snd-clip-band{display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px;flex:1 1 150px;min-width:0;min-height:0;margin:0;padding:0;border:0;background:none;box-shadow:none;overflow-wrap:anywhere}
@media (max-width:640px){
  html[data-ikm-pane-headers=off] .snd-header-options{column-gap:4px}
  html[data-ikm-pane-headers=off] .snd-header-options>label[data-snd-header-button-labels]{font-size:0!important}
  html[data-ikm-pane-headers=off] .snd-header-options>label[data-snd-header-button-labels]>select{font-size:12px}
}
`;
function applySoundAction(model,base,action){
  const next=model.apply(base,action);
  if(action.type!=='resize'||!['rail','tools'].includes(action.id)||!Number.isFinite(action.companionSize))return next;
  const peer=action.id==='rail'?'tools':'rail';
  return model.apply(next,{type:'resize',id:peer,axis:action.axis,size:action.companionSize});
}
function bindSoundPanes(defaults,bridge,applySoundAction,createModel,grid,installGrid,installMove,installRecovery,bindRecovery,bindDividers,soundEdge,innerEdge,installDivider,installList,installInline,stripEdge){
  const root=document.querySelector('.workspace[data-snd-tool-board]');
  if(!root)return;
  const nodes={rail:root.querySelector('#organizePane'),preview:root.querySelector('#previewPane'),tools:root.querySelector('#toolsPane')};
  const bar=root.querySelector('#sndGestureBar'),tools=root.querySelector('#sndSoundToolsHeader .snd-tools-row');
  if(!nodes.rail||!nodes.preview||!nodes.tools||!tools)return;
  const list=root.querySelector('#soundsPane[data-snd-bottom-list]');
  if(!list?.querySelector('.snd-sound-bottom'))return;
  nodes.strip=list;
  // Snapshot home zones before the grid takes ownership so reset keeps drop targets.
  for(const {id,zone} of defaults)nodes[id].dataset.paneZone=zone;
  const model=createModel('snd','workspace',defaults);
  let state=model.restore();
  const draw=installGrid(root,nodes,grid);
  const dock=installList(root,nodes,redraw);
  let transient=null,syncDividers;
  const originalGrid=JSON.stringify(state.panes.filter(p=>p.id!=='strip'));
  function redraw(){
    const visible=dock(transient||state);
    draw({...visible,panes:visible.panes.map(p=>p.collapsed?{...p,width:32,height:30}:p)},JSON.stringify(visible.panes)!==originalGrid);
    resizeInline(transient||state);
    syncDividers?.();
  }
  const rail=document.createElement('h2');
  rail.className='snd-move-heading';
  rail.textContent='Organizer';
  nodes.rail.prepend(rail);
  const hosts={rail,preview:bar||nodes.preview,tools,strip:list.querySelector('.snd-sound-bottom')};
  for(const {id,label} of defaults){
    const node=nodes[id];
    node.dataset.paneId=id;node.dataset.paneLabel=label;
    const grip=document.createElement('button');
    grip.type='button';grip.dataset.paneMove=id;
    grip.title='Move '+label;grip.setAttribute('aria-label',grip.title);grip.setAttribute('aria-haspopup','dialog');
    grip.innerHTML='<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path stroke="currentColor" fill="none" d="M8 1v14M1 8h14M5 4l3-3 3 3M5 12l3 3 3-3M4 5L1 8l3 3M12 5l3 3-3 3"/></svg>';
    hosts[id].prepend(grip);
    if(id==='preview'&&!bar){
      grip.style.alignSelf='flex-start';
      const wait=new MutationObserver(()=>{
        const host=root.querySelector('#sndGestureBar');
        if(!host)return;
        wait.disconnect();
        const fold=nodes.preview.querySelector('[data-pane-collapse=preview]');
        if(fold)host.prepend(grip,fold);else host.prepend(grip);grip.style.alignSelf='';
        markHeaders();
      });
      wait.observe(nodes.preview,{childList:true});
    }
  }
  function zones(){
    const row=document.createElement('div');
    row.className='snd-placement-zones';row.setAttribute('aria-hidden','true');
    const r=root.getBoundingClientRect();
    row.style.left=r.left+r.width/2+'px';
    row.style.top=(Math.max(0,r.top)+Math.min(innerHeight,r.bottom))/2+'px';
    row.style.width='min(360px,96vw)';
    for(const zone of ['left','top','center','bottom','right']){
      const slot=document.createElement('span');
      slot.dataset.paneZone=slot.dataset.paneDrop=zone;slot.textContent=zone;
      row.append(slot);
    }
    root.append(row);
    return ()=>row.remove();
  }
  let seq=0,committed=state;
  const requests=new Map();
  function apply(base,action){
    const next={...base,...applySoundAction(model,base,action)};
    if(action.type==='resize')next[action.axis+'At']=action.extent;
    return next;
  }
  function save(action){
    if(action.type==='collapse'||action.type==='resize'){
      requests.set(++seq,action);
      state=apply(state,action);
      redraw();
    }
    bridge.postMessage({type:'viewerLayoutSave',surface:'snd',sndPaneAction:action,
      ...(action.type==='collapse'||action.type==='resize'?{soundRequest:seq}:{})});
  }
  function resize(action,phase){
    action.extent=action.axis==='width'?root.clientWidth:window.innerHeight;
    transient=phase==='preview'?apply(state,action):null;
    if(phase==='commit')save(action);
    redraw();
  }
  const resizeInline=installInline(nodes,installDivider,resize);
  syncDividers=bindDividers(root,nodes,defaults,soundEdge,innerEdge,installDivider,resize,stripEdge);
  const recover=bindRecovery(root,nodes,hosts,defaults.filter(p=>p.id!=='strip'),installRecovery,save,redraw);
  // Let the original compact navigation scroll and focus only after revealing its target.
  root.addEventListener('click',event=>{
    const section=event.target.closest?.('[data-compact-section]')?.dataset.compactSection;
    const id=({organizePane:'rail',toolsPane:'tools',previewPane:'preview',soundsPane:'strip'})[section];
    if(id==='strip' && list.querySelector('#sndSoundListToggle')?.getAttribute('aria-expanded')==='false')list.querySelector('#sndSoundListToggle').click();
    if(id && nodes[id].hasAttribute('data-pane-closed'))root.querySelector('[data-pane-reopen="'+id+'"]')?.click();
  },true);
  function reconcile(){
    state=committed;
    for(const action of requests.values())state=apply(state,action);

    recover(state);
    dropStaleMenu();
  }
  // What an open Arrange menu was built from: the visible panes and the layout itself. Another viewer can
  // change the layout and leave the same panes visible, and applying would then undo that change.
  function menuState(){return situation()+JSON.stringify(state.panes);}
  let menuBuiltFrom=null;
  function dropStaleMenu(){
    if(menuBuiltFrom===null || menuState()===menuBuiltFrom)return;
    menuBuiltFrom=null;
    document.dispatchEvent(new CustomEvent('ikmPaneArrangeClose'));
  }
  // Direct header swap: drag one pane's title or grip onto another pane and the two trade places.
  const CONTROLS='button,input,select,textarea,a,label,summary,[role=button],[role=tab],[role=separator],[contenteditable],#sndGestureZone';
  function headersOff(){return document.documentElement.dataset.ikmPaneHeaders==='off';}
  const headers=id=>id==='preview'?[root.querySelector('#sndGestureBar'),nodes.preview.querySelector('.snd-clip-band')]:[hosts[id]];
  const headerAt=target=>{
    for(const {id} of defaults){const el=headers(id).find(h=>h?.contains(target));if(el)return {id,el};}
    return null;
  };
  // Rendered and open now. The model alone does not know hidden panes, a folded list or Voice Cuts.
  const shown=id=>!document.body.classList.contains('voiceDrawerOpen') && !nodes[id].hidden &&
    !nodes[id].hasAttribute('data-layout-hidden') && nodes[id].getClientRects().length>0 &&
    !state.panes.find(p=>p.id===id).collapsed &&
    (id!=='strip' || list.querySelector('#sndSoundListToggle')?.getAttribute('aria-expanded')!=='false');
  // Same limit as the shared grid, which stacks the panes below it.
  const narrow=()=>{const s=getComputedStyle(root);return root.clientWidth-(parseFloat(s.paddingLeft)||0)-(parseFloat(s.paddingRight)||0)<620;};
  const situation=()=>JSON.stringify([defaults.map(p=>p.id).filter(shown),narrow()]);
  let grab=null;
  function swapped(peer){
    if(!grab || !peer || peer===grab.id || !shown(grab.id) || !shown(peer) || grab.situation!==situation())return null;
    // A narrow stack puts the waveform first, so it can only trade with a pane above it.
    if(narrow() && [grab.id,peer].includes('preview') && !state.panes.some(p=>[grab.id,peer].includes(p.id)&&p.zone==='top'))return null;
    const action={type:'swap',id:grab.id,peer,from:grab.from};
    try{model.apply(state,action);return action;}catch{return null;}
  }
  const swap={
    handle(target){
      const hit=!headersOff() && headerAt(target);
      if(!hit)return null;
      const control=target.closest(CONTROLS);
      if(control && hit.el.contains(control)){
        if(control.dataset.paneMove!==hit.id)return null;
        hit.el=control;
      }
      const {version,viewer,mode,panes}=state;
      grab={id:hit.id,from:JSON.parse(JSON.stringify({version,viewer,mode,panes})),situation:situation()};
      return hit;
    },
    over(x,y){
      const hit=document.elementFromPoint(x,y);
      // The attached list sits inside the waveform pane, so it is asked first.
      const peer=hit && ['strip','rail','tools','preview'].find(id=>nodes[id].contains(hit));
      if(grab)grab.action=swapped(peer);
      return grab?.action ? nodes[peer] : null;
    },
    // The host applies it to the saved layout, and refuses if that has changed since the drag began.
    commit(){
      const action=grab?.action;
      grab=null;
      if(action)save(action);
    }
  };
  // Pressing on header text must not take focus from where the user is working.
  root.addEventListener('mousedown',event=>{
    const hit=headerAt(event.target),control=event.target.closest(CONTROLS);
    if(event.button===0 && !headersOff() && hit && !(control && hit.el.contains(control)))event.preventDefault();
  });
  function markHeaders(){for(const {id} of defaults)for(const el of headers(id))el?.setAttribute('data-pane-swap',id);}
  markHeaders();
  installMove(root,()=>({...state,panes:state.panes.filter(({id})=>!nodes[id].hidden&&!nodes[id].hasAttribute('data-layout-hidden'))}),save,zones,()=>save({type:'reset'}),null,null,swap);
  window.addEventListener('message',({data:m})=>{
    if(m?.type==='viewerLayoutError' && requests.delete(m.soundRequest)){reconcile();return;}
    if(m?.type!=='viewerLayoutState'||m.surface!=='snd')return;
    requests.delete(m.soundRequest);
    transient=null;
    committed={...m.current?.sndPanes,...model.restore(m.current?.sndPanes)};
    reconcile();
  });
  const visibility=new MutationObserver(redraw);
  for(const node of Object.values(nodes))visibility.observe(node,{attributes:true,attributeFilter:['hidden','data-layout-hidden']});
  mountHeaderSwitch();
  // Pane headers can be switched off from the main header; the shared switch and Arrange menu do the rest.
  function mountHeaderSwitch(){
    const band=nodes.preview.querySelector('.snd-clip-band'),wave=nodes.preview.querySelector('.snd-wave-tools');
    const home=document.createComment('sound title');
    band?.before(home);
    const focusPane=node=>{ if(!node.hasAttribute('tabindex'))node.tabIndex=-1; node.focus({preventScroll:true}); };
    // The sound number and format are information, not a title bar, so they join the waveform tools.
    const place=()=>{
      if(!band||!wave)return;
      if(headersOff()){ if(band.parentNode!==wave)wave.append(band); }
      else if(band.parentNode===wave)home.after(band);
    };
    let was=headersOff();
    root.dataset.paneHeaderHost='snd';
    place();
    document.addEventListener('ikmPresentationChanged',()=>{
      if(headersOff()===was)return;
      was=headersOff();
      const active=document.activeElement,pane=Object.values(nodes).reverse().find(node=>node.contains(active));
      const top=root.scrollTop,left=root.scrollLeft;
      place();
      redraw();
      root.scrollTop=top;root.scrollLeft=left;
      if(pane && active!==document.body && !active.getClientRects().length)focusPane(pane);
    });
    // Reopening a pane hands focus to its close button, which is not there while headers are off.
    root.addEventListener('click',event=>{
      const reopen=event.target.closest?.('[data-pane-reopen]');
      if(!reopen || !headersOff())return;
      const node=nodes[reopen.dataset.paneReopen];
      setTimeout(()=>{ if(document.activeElement===document.body && node.getClientRects().length)focusPane(node); },0);
    });
    const labels=Object.fromEntries(defaults.map(p=>[p.id,p.label]));
    const fits=action=>{try{model.apply(state,action);return true;}catch{return false;}};
    const from=()=>{const{version,viewer,mode,panes}=state;return JSON.parse(JSON.stringify({version,viewer,mode,panes}));};
    root.ikemakerPaneArrange=()=>{
      // Voice Cuts owns the screen: nothing here may move or reset the saved layout underneath it.
      if(document.body.classList.contains('voiceDrawerOpen'))return{groups:[],reset:null};
      const now=menuBuiltFrom=menuState(),ids=defaults.map(p=>p.id).filter(shown);
      const fresh=run=>()=>{ if(menuState()===now)run(); };
      const groups=[['Swap',[]],['Move',[]],['Close',[]]];
      ids.forEach((a,i)=>ids.slice(i+1).forEach(b=>{
        const pair=()=>{grab={id:a,from:from(),situation:situation()};grab.action=swapped(b);return grab.action;};
        if(pair())groups[0][1].push([labels[a]+' with '+labels[b],fresh(()=>{pair();swap.commit();})]);
        grab=null;
      }));
      for(const id of ids)for(const zone of ['left','right','top','bottom','center']){
        const action={type:'move',id,zone};
        if(state.panes.find(p=>p.id===id).zone!==zone && fits(action))groups[1][1].push([labels[id]+' to '+zone,fresh(()=>save(action))]);
      }
      for(const id of ids){
        const fold=root.querySelector('[data-pane-collapse="'+id+'"]');
        if(fold)groups[2][1].push([labels[id],fresh(()=>fold.click())]);
      }
      return{groups:groups.filter(g=>g[1].length),reset:fresh(()=>save({type:'reset'}))};
    };
    // An open menu describes the panes as they were; drop it when they change.
    new MutationObserver(dropStaleMenu).observe(document.body,{subtree:true,attributes:true,attributeFilter:['class','hidden','data-layout-hidden','data-pane-closed','aria-expanded']});
  }
  window.addEventListener('resize',redraw);
  const sizes=new ResizeObserver(redraw);
  for(const el of [root,...Object.values(nodes)])sizes.observe(el);
}
function script(){
 const deps=[applySoundAction,require('./viewer_pane_model').createPaneModel,require('./viewer_pane_grid').paneGrid,require('./snd_pane_grid').installSoundGrid,require('./viewer_pane_move').installPaneMove,require('./viewer_pane_recovery').installPaneRecovery,require('./snd_pane_recovery').installSoundRecovery,require('./snd_pane_dividers').installSoundDividers,require('./snd_pane_edge').soundEdge,require('./snd_pane_inner').soundInnerEdge,require('./viewer_pane_divider').installPaneDivider,require('./snd_list_dock').installSoundListDock,require('./snd_list_resize').installInlineListResize,require('./snd_strip_edge').soundStripEdge];
 return ';queueMicrotask(()=>('+bindSoundPanes.toString()+')('+JSON.stringify(defaults)+',vscode,'+deps.map(f=>f.toString()).join(',')+'));';
}
module.exports={script,styles,defaults,applySoundAction};
