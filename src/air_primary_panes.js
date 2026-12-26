'use strict';
function installAirPrimaryPanes(doc, bridge, grid, moveGrip, railDivider, divider, recovery, installRecovery, layerGeometry, layerVisibility) {
  const root = doc.querySelector('.workspace');
  const rail = root?.querySelector(':scope > .left');
  const heading = rail?.querySelector('.air-shell-rail-heading');
  const preview = root?.querySelector('.air-shell-canvas-header');
  if (!heading || !preview) return;
  const opposite = {left:'right',right:'left',top:'bottom',bottom:'top'};
  const ZONES = Object.keys(opposite);
  let layout = {};
  let pending = {}, refresh;
  let serial=0;
  const waiting=new Map();
  function redraw() {
    const {side,width,rowHeight} = {...layout,...pending};
    if (rail.hasAttribute('data-pane-closed')) root.style.setProperty('--air-sized-width','26px');
    else if (width) root.style.setProperty('--air-sized-width','min('+width+'px,max(32px,100% - 32px - var(--air-dock-left,0px) - var(--air-dock-right,0px) - var(--air-dock-grip-left,0px) - var(--air-dock-grip-right,0px)))');
    else root.style.removeProperty('--air-sized-width');
    grid(root,side,rowHeight);
    refresh?.();
  }
  refresh=railDivider(root,rail,divider,(axis,size,phase)=>{
    const delta=axis==='x'?{width:size}:{rowHeight:size};
    pending=phase==='preview'?delta:{};
    if(phase==='commit') bridge.postMessage({type:'viewerLayoutSave',surface:'air',airPrimary:delta});
    else redraw();
  });
  const save = side => bridge.postMessage({type:'viewerLayoutSave',surface:'air',airPrimary:{side}});
  const layers=root.querySelector('.air-preview-layer-split>#layerPanel');
  const saveLayer=delta=>bridge.postMessage({type:'viewerLayoutSave',surface:'air',airPrimary:delta});

  const read = () => ({
    panes:[{id:'airRail',zone:layout.side||'left'},{id:'airPreview',zone:opposite[layout.side]||'right'},{id:'airLayers',zone:layout.layerSide||'left'}],
    relative:{airRail:'preview',airPreview:'animation editor',airLayers:'preview'}
  });
  for (const [host,id,label] of [[heading,'airRail','animation editor'],[preview,'airPreview','preview'],[layers,'airLayers','preview layers']]) {
    if(!host)continue;
    const button = doc.createElement('button');
    button.type='button';
    button.className='air-primary-grip';
    button.dataset.paneMove=id;
    button.title='Move '+label;
    button.setAttribute('aria-label',button.title);
    button.setAttribute('aria-haspopup','dialog');
    button.innerHTML='<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1v14M1 8h14M5 4l3-3 3 3M5 12l3 3 3-3M4 5L1 8l3 3M12 5l3 3-3 3" stroke="currentColor" fill="none"/></svg>';
    host.dataset.paneId=id;
    host.dataset.paneLabel=label;
    if(host===layers) host.firstElementChild.after(button);
    else host.prepend(button);
  }
  function showZones() {
    var r = root.getBoundingClientRect();
    var l = Math.max(0, r.left), t = Math.max(0, r.top);
    var w = Math.max(0, Math.min(window.innerWidth, r.right) - l);
    var h = Math.max(0, Math.min(window.innerHeight, r.bottom) - t);
    var overlay = document.createElement('div');
    overlay.style.position = 'fixed';
    overlay.style.left = l + 'px';
    overlay.style.top = t + 'px';
    overlay.style.width = w + 'px';
    overlay.style.height = h + 'px';
    overlay.className='timing-drop-targets';
    overlay.style.display = 'grid';
    overlay.style.gridTemplateAreas = '". top ." "left . right" ". bottom ."';
    overlay.style.zIndex = '2147483647';
    ZONES.forEach(function (zone) {
      var target = document.createElement('button');
      target.type = 'button';
      target.setAttribute('data-pane-drop', zone);
      target.setAttribute('data-pane-zone', zone);
      target.textContent = zone.charAt(0).toUpperCase() + zone.slice(1);
      target.style.gridArea=zone;target.tabIndex=-1;
      overlay.appendChild(target);
    });
    root.appendChild(overlay);
    return function () { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  }

  // Direct header swap: drag the title or grip of the animation editor or the preview onto the other and they trade sides.
  const CONTROLS='button,input,select,textarea,a,label,summary,[role=button],[role=tab],[role=separator],[contenteditable]';
  const headers={airRail:heading,airPreview:preview};
  const panes={airRail:rail,airPreview:preview.closest('.air-shell-preview-column')||preview};
  const shown=id=>!panes[id].hidden && !panes[id].hasAttribute('data-pane-closed') &&
    !panes[id].hasAttribute('data-layout-hidden') && panes[id].getClientRects().length>0;
  // Where the animation editor is on screen: a narrow window stacks a left or right one below the preview.
  const railSide=()=>{
    const a=rail.getBoundingClientRect(),b=root.querySelector(':scope > .center').getBoundingClientRect();
    return a.right<=b.left+1?'left':a.left>=b.right-1?'right':a.top>=b.bottom-1?'bottom':'top';
  };
  const situation=()=>JSON.stringify([layout,pending,[...waiting.values()],railSide()]);
  const headerAt=target=>Object.keys(headers).find(id=>headers[id].contains(target));
  const controlAt=(id,target)=>{const control=target.closest(CONTROLS);return control && headers[id].contains(control)?control:null;};
  let grab=null;
  const swap={
    handle(target){
      const id=!headersOff() && headerAt(target);
      if(!id)return null;
      const control=controlAt(id,target);
      if(control && control.dataset.paneMove!==id)return null;
      grab={id,situation:situation()};
      return {id,el:control||headers[id]};
    },
    over(x,y){
      const peer=grab?.id==='airRail'?'airPreview':'airRail';
      const hit=doc.elementFromPoint(x,y);
      // Preview layers, timing and docks have their own placement and are never a target here.
      const valid=grab && hit && panes[peer].contains(hit) && shown('airRail') && shown('airPreview') && grab.situation===situation();
      return valid?panes[peer]:null;
    },
    commit(){
      grab=null;
      save(opposite[railSide()]);
    }
  };
  // Pressing on header text must not take focus from where the user is working.
  root.addEventListener('mousedown',event=>{
    const id=headerAt(event.target);
    if(event.button===0 && !headersOff() && id && !controlAt(id,event.target))event.preventDefault();
  });
  function headersOff(){return doc.documentElement.dataset.ikmPaneHeaders==='off';}
  for(const id of Object.keys(headers))headers[id].dataset.paneSwap=id;
  const styles=new CSSStyleSheet();
  styles.replaceSync('.workspace [data-pane-swap]{cursor:grab;touch-action:none;user-select:none}'+
    '.air-swap-frame{position:fixed;z-index:2147483646;pointer-events:none;box-sizing:border-box;border:2px solid var(--vscode-focusBorder,Highlight);background:var(--vscode-list-dropBackground,rgba(127,127,127,.3))}');
  doc.adoptedStyleSheets=[...doc.adoptedStyleSheets,styles];
  // The canvas and sticky rows paint over a pane's own outline, so the mark is a frame laid over the visible part of the pane.
  const frame=doc.createElement('div');
  frame.className='air-swap-frame';
  frame.hidden=true;
  frame.setAttribute('aria-hidden','true');
  root.append(frame);
  const mark=()=>{
    const target=Object.values(panes).find(pane=>pane.dataset.paneTarget==='swap');
    frame.hidden=!target;
    if(!target)return;
    const a=target.getBoundingClientRect(),b=root.getBoundingClientRect();
    const left=Math.max(a.left,b.left,0),top=Math.max(a.top,b.top,0);
    frame.style.left=left+'px';
    frame.style.top=top+'px';
    frame.style.width=Math.max(0,Math.min(a.right,b.right,innerWidth)-left)+'px';
    frame.style.height=Math.max(0,Math.min(a.bottom,b.bottom,innerHeight)-top)+'px';
  };
  const marks=new MutationObserver(mark);
  for(const pane of Object.values(panes))marks.observe(pane,{attributes:true,attributeFilter:['data-pane-target']});
  root.addEventListener('scroll',mark,true);

  moveGrip(root,read,action=>{
    if(!ZONES.includes(action.zone)) return false;
    if(action.id==='airLayers')return saveLayer({layerSide:action.zone});
    save(action.id==='airRail'?action.zone:opposite[action.zone]);
  },showZones,()=>saveLayer({side:'left',layerSide:'left'}),null,ZONES,swap);
  const saveVisibility=delta=>{
    waiting.set(++serial,delta);
    bridge.postMessage({type:'viewerLayoutSave',surface:'air',airPrimary:delta,recoveryRequest:serial});
  };
  const restore=recovery(root,rail,heading,preview,installRecovery,saveVisibility,redraw);
  const restoreLayers=layerVisibility(layers,root.querySelector('[data-preview-layers-launcher]'),saveVisibility);
  function reconcileVisibility(){
    const state=Object.assign({},layout,...waiting.values());
    restore(state);
    restoreLayers(state);
  }
  const updateLayers=layers?layerGeometry(layers.parentElement,layers,divider,saveLayer):null;
  window.addEventListener('message',({data:m})=>{
    if(m?.type==='viewerLayoutError' && waiting.delete(m.recoveryRequest)){
      reconcileVisibility();
      return;
    }
    if(m?.type!=='viewerLayoutState'||m.surface!=='air') return;
    waiting.delete(m.recoveryRequest);
    layout=m.current?.airPrimary||{};
    updateLayers?.(layout);
    reconcileVisibility();
    dropStaleMenu();
  });
  // Pane headers can be switched off from the main header; the shared switch and Arrange menu do the rest.
  let menuBuiltFrom=null;
  const lower=()=>{
    const panel=root.querySelector('.air-lower-region');
    return {panel,place:panel?.querySelector('#airLowerPlacement'),fold:panel?.querySelector('.air-lower-bar [aria-label="Collapse timeline"]'),
      closed:panel?.getAttribute('data-timing-closed')==='true'};
  };
  const layersOpen=()=>!!layers && !layers.hidden;
  // Everything an open Arrange menu was built from. Another viewer can change the saved layout under it.
  function menuState(){return JSON.stringify([layout,pending,[...waiting.values()],railSide(),shown('airRail'),shown('airPreview'),layersOpen(),lower().place?.value,lower().closed]);}
  function dropStaleMenu(){
    if(menuBuiltFrom===null || menuState()===menuBuiltFrom)return;
    menuBuiltFrom=null;
    doc.dispatchEvent(new CustomEvent('ikmPaneArrangeClose'));
  }
  function arrangeChoices(){
    const built=menuBuiltFrom=menuState(),fresh=run=>()=>{ if(menuState()===built)run(); };
    const groups=[['Swap',[]],['Move',[]],['Close',[]]];
    const both=shown('airRail')&&shown('airPreview');
    if(both)groups[0][1].push(['Animation editor with Preview',fresh(()=>save(opposite[railSide()]))]);
    const side=layout.side||'left',timing=lower();
    for(const zone of ZONES){
      if(shown('airRail') && zone!==side)groups[1][1].push(['Animation editor to '+zone,fresh(()=>save(zone))]);
      if(shown('airPreview') && zone!==opposite[side])groups[1][1].push(['Preview to '+zone,fresh(()=>save(opposite[zone]))]);
      if(layersOpen() && zone!==(layout.layerSide||'left'))groups[1][1].push(['Preview layers to '+zone,fresh(()=>saveLayer({layerSide:zone}))]);
    }
    // The timeline keeps its own placement list; this chooses from it.
    if(timing.place && !timing.closed)for(const option of timing.place.options)if(option.value!==timing.place.value)
      groups[1][1].push(['Timeline '+option.textContent.toLowerCase(),fresh(()=>{timing.place.value=option.value;timing.place.dispatchEvent(new Event('change',{bubbles:true}));})]);
    for(const [id,name] of [['airRail','Animation editor'],['airPreview','Preview']]){
      const fold=shown(id)&&doc.querySelector('[data-pane-collapse="'+id+'"]');
      if(fold)groups[2][1].push([name,fresh(()=>fold.click())]);
    }
    if(layersOpen() && layers.firstElementChild)groups[2][1].push(['Preview layers',fresh(()=>layers.firstElementChild.click())]);
    if(timing.fold && !timing.closed)groups[2][1].push(['Timeline and sprites',fresh(()=>timing.fold.click())]);
    return {groups:groups.filter(group=>group[1].length),reset:fresh(()=>saveLayer({side:'left',layerSide:'left'}))};
  }
  function mountHeaderSwitch(){
    const identity=preview.querySelector('.air-shell-canvas-identity'),commands=preview.querySelector('.air-shell-canvas-commands');
    const column=panes.airPreview;
    // The file, the action and the canvas commands are not a title bar, so they join the drop bar and the row goes.
    const place=()=>{
      const bar=column.querySelector(':scope > #airGestureBar');
      if(!identity||!commands||!bar)return;
      const focused=doc.activeElement;
      if(headersOff()){
        if(commands.parentNode!==bar)bar.insertBefore(identity,bar.querySelector(':scope > [id$="Status"]')),bar.insertBefore(commands,identity.nextSibling);
      }else if(commands.parentNode===bar)preview.append(identity,commands);
      if(focused!==doc.activeElement && focused?.isConnected)focused.focus({preventScroll:true});
    };
    // The drop bar is created after this script has run.
    new MutationObserver(place).observe(column,{childList:true});
    const focusPane=node=>{ if(!node.hasAttribute('tabindex'))node.tabIndex=-1; node.focus({preventScroll:true}); };
    let was=headersOff();
    root.dataset.paneHeaderHost='air';
    root.ikemakerPaneArrange=arrangeChoices;
    place();
    doc.addEventListener('ikmPresentationChanged',()=>{
      if(headersOff()===was)return;
      was=headersOff();
      const active=doc.activeElement,pane=[rail,column,lower().panel,layers].find(node=>node?.contains(active));
      place();
      redraw();
      if(pane && active!==doc.body && !active.getClientRects().length)focusPane(pane);
    });
    // Reopening a pane hands focus to its close button, which is not there while headers are off.
    root.addEventListener('click',event=>{
      const reopen=event.target.closest?.('[data-pane-reopen]');
      if(!reopen || !headersOff())return;
      const node=panes[reopen.dataset.paneReopen];
      if(node)setTimeout(()=>{ if(doc.activeElement===doc.body && node.getClientRects().length)focusPane(node); },0);
    });
    new MutationObserver(dropStaleMenu).observe(root,{subtree:true,attributes:true,attributeFilter:['data-pane-closed','data-layout-hidden','hidden','data-timing-closed','data-air-docks']});
    const off='html[data-ikm-pane-headers=off] ';
    const slim=new CSSStyleSheet();
    slim.replaceSync(off+'.workspace .air-shell-rail-heading:not(#ikm-a):not(#ikm-b):not(#ikm-c),'+off+'.workspace [data-pane-move],'+off+'.workspace [data-pane-collapse],'+
      off+'.workspace .air-lower-bar [aria-label="Collapse timeline"],'+off+'.workspace #layerPanel>h3,'+
      off+'.workspace .air-shell-canvas-header:not(:has(.air-shell-canvas-commands)){display:none!important}'+
      off+'.workspace [data-pane-swap]{cursor:auto;user-select:auto}'+
      // The words go, the placement list stays; the label keeps naming it.
      off+'.workspace .air-lower-bar label:has(>#airLowerPlacement){font-size:0}'+off+'.workspace #airLowerPlacement{font-size:12px}'+
      off+'#airGestureBar>.air-shell-canvas-identity{display:flex;align-items:center;flex:0 1 auto;min-width:0;margin:0}'+
      off+'#airGestureBar>.air-shell-canvas-commands{display:flex;flex-wrap:wrap;align-items:center;margin:0 0 0 auto;min-width:0}'+
      off+'#airGestureBar>[id$="GestureZone"]{flex:1 1 120px!important;min-width:100px}'+
      // Both states, so the added switch does not push the main header onto a second row.
      '@media (max-width:640px){.air-header-options{column-gap:4px}.air-header-options>label[data-air-header-button-labels]{font-size:0!important}.air-header-options>label[data-air-header-button-labels]>select{font-size:12px}}');
    doc.adoptedStyleSheets=[...doc.adoptedStyleSheets,slim];
  }
  mountHeaderSwitch();
  const sizeObserver=new ResizeObserver(redraw);
  for(const el of [root,rail,root.querySelector(':scope > .center'),root.querySelector('#ikmUtilityStrip')]) if(el) sizeObserver.observe(el);
  const observer=new MutationObserver(redraw);
  observer.observe(root,{attributes:true,attributeFilter:['data-air-docks']});
  observer.observe(rail,{attributes:true,attributeFilter:['data-layout-hidden']});
  redraw();
}
module.exports={installAirPrimaryPanes};
