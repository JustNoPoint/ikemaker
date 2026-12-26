'use strict';
const KEY='ikemaker.viewerLayouts.v1';
const supported=new Set(['air','move_constants','snd','sff']);
const AIR_GROUPS = Object.freeze(['animations', 'playback', 'palette', 'review', 'onion', 'frame-edits', 'code', 'collisions']);
const AIR_DOCK_WIDTH = Object.freeze({ min: 220, max: 520, default: 260 });
let storage,layouts={},queue=Promise.resolve();
const panels=new Map();
function normalize(value){return {left:value?.left!==false,right:value?.right!==false,leftWidth:Math.max(160,Math.min(600,Number(value?.leftWidth)||280)),rightWidth:Math.max(180,Math.min(600,Number(value?.rightWidth)||320)),...(value?.groups!==undefined?{groups:value.groups!==false,groupsWidth:Math.max(160,Math.min(420,Number(value.groupsWidth)||220))}:{})};}
function spriteLayout(visibility={},widths={}){const defaults={left1:230,left2:270,right1:300,right2:250};return {panes:Object.fromEntries(Object.keys(defaults).map(id=>[id,{visible:visibility[id]!==false,width:Math.max(id==='right1'?40:170,Math.min(420,Number(widths[id])||defaults[id]))}]))};}
function normalizeAirLower(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const size = (key, minimum, maximum) => Number.isFinite(value[key]) ?
    { [key]: Math.max(minimum, Math.min(maximum, Math.round(value[key]))) } : {};
  return {
    place: ['below', 'above', 'left', 'right'].includes(value.place) ? value.place : 'below',
    ...(value.collapsed===true?{collapsed:true}:{}),
    ...size('belowSize', 96, 900), ...size('sideSize', 280, 900)
  };
}
function airGroupEntries(value, allowed) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  return AIR_GROUPS.filter(id => Object.hasOwn(value, id) && allowed.includes(value[id])).map(id => [id, value[id]]);
}
function airDockWidths(value) {
  return Object.fromEntries(['left', 'right']
    .filter(side => value && Object.hasOwn(value, side) && Number.isFinite(value[side]))
    .map(side => [side, Math.max(AIR_DOCK_WIDTH.min, Math.min(AIR_DOCK_WIDTH.max, Math.round(value[side])))]));
}
function applyAirDockWidths(current, change) {
  const next = { ...current, ...airDockWidths(change) };
  for (const side of ['left', 'right']) {
    if (change && Object.hasOwn(change, side) && change[side] === null) delete next[side];
  }
  return next;
}
function soundModel(){return require('./viewer_pane_model').createPaneModel('snd','workspace',require('./snd_pane_binding').defaults);}
function soundState(saved){
  const state=soundModel().restore(saved);
  for(const key of ['widthAt','heightAt'])if(Number.isInteger(saved?.[key])&&saved[key]>0&&saved[key]<=32768)state[key]=saved[key];
  return state;
}
function normalizeLayout(surface,value) {
  if(surface==='snd' && value?.sndPanes)return {...normalize(value),sndPanes:soundState(value.sndPanes)};
  if (surface!=='air') {
    if (surface!=='sff') return normalize(value);
    return spriteLayout(Object.fromEntries(Object.entries(value?.panes||{}).map(([id,pane])=>[id,pane?.visible])),Object.fromEntries(Object.entries(value?.panes||{}).map(([id,pane])=>[id,pane?.width])));
  }
  const side = value?.airPrimary?.side;
  const airPrimary = ['left','right','top','bottom'].includes(side) ? {
    side, railClosed:value.airPrimary.railClosed===true, previewClosed:value.airPrimary.previewClosed===true,
    layerOpen:value.airPrimary.layerOpen===true,
    layerSide:['left','right','top','bottom'].includes(value.airPrimary.layerSide)?value.airPrimary.layerSide:'left',
    ...Object.fromEntries(['width','rowHeight','layerWidth','layerHeight','layerWidthAt','layerHeightAt'].filter(k=>Number.isFinite(value.airPrimary[k]))
      .map(k=>[k,Math.min(16384,Math.max(32,Math.round(value.airPrimary[k]))) ]))
  } : undefined;
  const airLower = normalizeAirLower(value?.airLower);
  const groups = airGroupEntries(value?.airGroups, ['left', 'right']);
  const widths = airDockWidths(value?.airDockWidths);
  return { ...normalize(value), right: false, rightWidth: 0, ...(airPrimary ? {airPrimary} : {}), ...(airLower ? { airLower } : {}),
    ...(groups.length ? { airGroups: Object.fromEntries(groups) } : {}),
    ...(Object.keys(widths).length ? { airDockWidths: widths } : {}) };
}
function presets(surface){if(surface==='sff')return {Default:spriteLayout(),Animation:spriteLayout({right1:false,right2:false}),'Attack Editing':spriteLayout({right2:false}),'Sprite Cleanup':spriteLayout({right1:false})};const result={
  Default:normalize(surface==='snd'?{groups:true,right:true,groupsWidth:220,leftWidth:300,rightWidth:340}:surface==='air'?{leftWidth:245,rightWidth:360}:{leftWidth:360,rightWidth:300}),
  Animation:normalize({leftWidth:200,rightWidth:280,right:false}),
  'Attack Editing':normalize({leftWidth:360,rightWidth:300}),
  'Sprite Cleanup':normalize({leftWidth:240,rightWidth:260,right:false})
};return surface==='air'?Object.fromEntries(Object.entries(result).map(([name,value])=>[name,{...value,right:false,rightWidth:0}])):result;}
function configure(context){storage=context.globalState;layouts=storage?.get(KEY,{})||{};}
function html(surface){if(!supported.has(surface))return '';return '<button data-viewer-layout title="Show, hide, or resize this viewer’s side panels">Layout…</button><button data-viewer-layout-reset title="Restore this viewer’s default panel layout">Reset Layout</button>';}
async function handle(message,panel){
  if(!['viewerLayoutReady','viewerLayoutSave','viewerLayoutReset'].includes(message?.type))return false;
  if(!supported.has(message.surface)||!panel?.webview)return true;
  if(!panels.has(panel)){panels.set(panel,{surface:message.surface,mode:'workspace'});panel.onDidDispose?.(()=>panels.delete(panel));}
  const {surface,mode}=panels.get(panel),key=surface+':'+mode,defaults=presets(surface,mode).Default;
  const recordForMode=()=>layouts[key]||(mode==='workspace'?layouts[surface]:undefined);
  const soundOnly=surface==='snd' && message.type==='viewerLayoutSave' && !message.layout && !!message.sndPaneAction;
  const send=(target,saved=false,ack)=>target.webview.postMessage({type:'viewerLayoutState',surface,mode,current:normalizeLayout(surface,recordForMode()?.current||(mode==='workspace'&&message.type==='viewerLayoutReady'&&message.initial)||defaults),savedLayouts:surface==='air'?Object.fromEntries(Object.entries(recordForMode()?.saved||{}).map(([name,value])=>[name,normalizeLayout(surface,value)])):recordForMode()?.saved||{},presets:presets(surface,mode),saved,...(soundOnly?{soundPositionOnly:true}:{}),...ack});
  if(message.type==='viewerLayoutReady'){await send(panel,false,surface==='sff'?{initialLayout:true}:undefined);return true;}
  const airPartial = surface === 'air' && message.type === 'viewerLayoutSave' && !message.layout;
  const lowerOnly = airPartial && Object.hasOwn(message, 'airLower');
  const groupsOnly = airPartial && Object.hasOwn(message, 'airGroups');
  const docksOnly = airPartial && Object.hasOwn(message, 'airDockWidths');
  const primaryOnly = airPartial && Object.hasOwn(message, 'airPrimary');

  const partial = soundOnly || primaryOnly || lowerOnly || groupsOnly || docksOnly;
  const groupRequest = Number.isSafeInteger(message.airGroupsRequest) && message.airGroupsRequest > 0 ? message.airGroupsRequest : null;
  const dockRequest = Number.isSafeInteger(message.airDockRequest) && message.airDockRequest > 0 ? message.airDockRequest : null;
  const sffReset = surface === 'sff' && message.type === 'viewerLayoutReset' &&
    typeof message.nonce === 'string' && message.nonce.length > 0 && message.nonce.length <= 64;
  const ack = { ...(sffReset ? {sffReset:message.nonce} : {}), ...(soundOnly && Number.isSafeInteger(message.soundRequest)?{soundRequest:message.soundRequest}:{}), ...(primaryOnly && Number.isSafeInteger(message.recoveryRequest)?{recoveryRequest:message.recoveryRequest}:{}), ...(groupsOnly ? { airGroupsRequest: groupRequest } : {}),
    ...(docksOnly ? { airDockRequest: dockRequest } : {}),
    ...(surface === 'sff' && message.type === 'viewerLayoutSave' && typeof message.nonce === 'string' && message.nonce && message.nonce.length <= 64 ? { sffNonce: message.nonce } : {}) };
  const replaceDockWidths = surface === 'air' &&
    (message.type === 'viewerLayoutReset' || Object.hasOwn(message.layout || {}, 'airDockWidths'));
  const skipEcho = surface === 'sff' && message.type === 'viewerLayoutSave' && message.inline === true;
  queue=queue.catch(()=>{}).then(async()=>{
    if(!storage)throw Error('Layout storage is unavailable. Reopen the viewer.');
    const previous = recordForMode();
    const current = previous?.current || defaults;
    let nextLayout = message.layout;
    if (partial) nextLayout = { ...current };
    if(soundOnly){
      const action=message.sndPaneAction,model=soundModel();
      if(action.type==='reset')delete nextLayout.sndPanes;
      else if(['move','swap','collapse','resize'].includes(action.type)){
        const updated=require('./snd_pane_binding').applySoundAction(model,model.restore(current.sndPanes),action);
        if(JSON.stringify(updated)===JSON.stringify(model.restore()))delete nextLayout.sndPanes;
        else {
          const sizes=soundState(current.sndPanes);
          if(action.type==='resize')sizes[action.axis+'At']=action.extent;
          nextLayout.sndPanes=soundState({...sizes,...updated});
        }
      }
      else return;
    }else if(surface==='snd' && message.layout && message.sndExplicitSize && !message.layout.sndPanes){
      const prefs=soundModel().restore();
      for(const p of prefs.panes){
        if(p.id==='rail')p.width=message.layout.leftWidth;
        if(p.id==='tools')p.width=message.layout.rightWidth;
      }
      nextLayout={...message.layout,sndPanes:soundState(prefs)};
    }else if(surface==='snd' && message.layout && !Object.hasOwn(message.layout,'sndPanes') && current.sndPanes){
      nextLayout={...message.layout,sndPanes:current.sndPanes};
    }
    if (primaryOnly) {
      if (!message.airPrimary || (message.airPrimary.side !== undefined && !['left','right','top','bottom'].includes(message.airPrimary.side))) { await send(panel,false,ack); return; }
      nextLayout.airPrimary = {side:'left',...current.airPrimary, ...message.airPrimary};
    }
    if (lowerOnly) {
      const change = message.airLower;
      if (!change || typeof change !== 'object' || Array.isArray(change)) return;
      nextLayout.airLower = { ...current.airLower, ...change };
    }
    if (groupsOnly) {
      const changes = airGroupEntries(message.airGroups, ['inline', 'left', 'right']);
      if (!changes.length) { await send(panel, false, ack); return; }
      const placements = { ...current.airGroups };
      for (const [id, place] of changes) {
        if (place === 'inline') delete placements[id];
        else placements[id] = place;
      }
      nextLayout.airGroups = placements;
    }
    if (!partial && surface === 'air') {
      for (const field of ['airPrimary', 'airLower', 'airGroups', 'airDockWidths']) {
        if (!Object.hasOwn(message.layout || {}, field) && previous?.current?.[field]) {
          nextLayout = { ...nextLayout, [field]: previous.current[field] };
        }
      }
    }
    if (surface === 'air' && message.type === 'viewerLayoutSave') {
      const change = message.airDockWidths;
      if (change) nextLayout = { ...nextLayout, airDockWidths: applyAirDockWidths(nextLayout?.airDockWidths, change) };
      else if (docksOnly && !lowerOnly && !groupsOnly) { await send(panel, false, ack); return; }
    }
    const record={...(previous||{}),current:message.type==='viewerLayoutReset'?defaults:normalizeLayout(surface,nextLayout)};
    if(!partial&&message.type==='viewerLayoutSave'&&typeof message.name==='string'&&message.name.trim()){
      const name=message.name.trim().slice(0,60);
      record.saved={...(record.saved||{}),[name]:record.current};
    }
    const next={...layouts,[key]:record};await storage.update(KEY,next);layouts=next;
    for(const [target,kind] of panels)if(kind.surface===surface&&kind.mode===mode&&(!sffReset||target===panel)&&!(target===panel&&skipEcho))await send(target,!partial,{
      ...(target===panel?ack:{}), ...(replaceDockWidths?{airDockReset:true}:{})
    });
  });
  try{await queue;}catch(error){await panel.webview.postMessage({type:'viewerLayoutError',mode,message:error.message,...(lowerOnly?{airLower:true}:{}),...(groupsOnly?{airGroupSave:true}:{}),...(docksOnly?{airDockSave:true}:{}),...ack});}
  return true;
}
function client(soundDialogLayout){
  const button=document.querySelector('[data-viewer-layout]');if(!button)return;
  const surface=document.querySelector('[data-toolbar-surface]')?.dataset?.toolbarSurface;
  if(!['air','move_constants','snd'].includes(surface))return;
  if(surface==='air'&&document.body?.dataset?.airInspectorLocal==='true')return;
  const sndDockedTools=surface==='snd' && document.body?.hasAttribute?.('data-snd-docked-tools');
  const characterAir=surface==='air'&&document.body?.hasAttribute?.('data-air-character-shell');
  const root=document.querySelector(surface==='move_constants'?'.layout':'.workspace'),left=root?.querySelector(surface==='snd'?':scope > aside:nth-child(2)':':scope > .left'),right=root?.querySelector(':scope > .right'),groups=surface==='snd'?root?.querySelector(':scope > aside:first-child'):null;
  if(!root||!left||!right)return;
  const style=document.createElement('style');style.nonce=document.currentScript?.nonce||'';style.textContent='[data-layout-hidden]{display:none!important}.viewer-layout-dialog{max-width:min(440px,90vw);color:var(--vscode-foreground);background:var(--vscode-editor-background);border:1px solid var(--vscode-panel-border)}.viewer-layout-dialog label{display:block;margin:10px 0}.viewer-layout-dialog input[type=number]{width:90px}.viewer-layout-dialog button{margin:4px}.viewer-layout-dialog select,.viewer-layout-dialog input[type=text]{max-width:100%}@media(min-width:1100px){[data-custom-viewer-layout]{grid-template-columns:var(--viewer-left-width) minmax(240px,1fr) var(--viewer-right-width)!important}[data-custom-viewer-layout]>.center{grid-column:2!important;grid-row:1!important}[data-custom-viewer-layout]>.left{grid-column:1!important;grid-row:1!important}[data-custom-viewer-layout]>.right{grid-column:3!important;grid-row:1!important}}@media(min-width:481px) and (max-width:1099px){[data-viewer-layout-surface=air]{grid-template-columns:minmax(0,min(var(--viewer-left-width),280px)) minmax(240px,1fr)!important;grid-template-rows:390px auto!important;overflow:auto;align-content:start}[data-viewer-layout-surface=air]>.left{grid-column:1!important;grid-row:1!important}[data-viewer-layout-surface=air]>.center{grid-column:2!important;grid-row:1!important}[data-viewer-layout-surface=air]>.right{grid-column:1 / -1!important;grid-row:2!important;overflow:visible}}@media(min-width:651px) and (max-width:1099px){[data-viewer-layout-surface=move_constants]{grid-template-columns:minmax(0,min(var(--viewer-left-width),300px)) minmax(240px,1fr)!important;grid-template-rows:minmax(500px,1fr) auto;overflow:auto;align-content:start}[data-viewer-layout-surface=move_constants]>.left{grid-column:1!important;grid-row:1!important}[data-viewer-layout-surface=move_constants]>.center{grid-column:2!important;grid-row:1!important}[data-viewer-layout-surface=move_constants]>.right{display:block;grid-column:1 / -1!important;grid-row:2!important;min-height:240px;max-height:320px;overflow:auto}}@media(max-width:650px){[data-viewer-layout-surface=move_constants]{display:flex!important;flex-direction:column;overflow:auto}[data-viewer-layout-surface=move_constants]>.center{order:-1;height:500px;min-height:500px;flex:none}[data-viewer-layout-surface=move_constants]>.rail{flex:none;max-height:360px;overflow:auto}}';document.head.append(style);
  const dialog=document.createElement('dialog');dialog.className='viewer-layout-dialog';dialog.setAttribute('aria-label','Viewer layout');dialog.innerHTML='<h2>Viewer layout</h2><p>Side panels can be hidden without clearing edits. Widths apply when there is room for columns.</p><label>Preset or saved layout <select id="viewer-layout-preset"></select></label><label><input id="viewer-layout-left" type="checkbox"> Show left panel</label><label>Left width <input id="viewer-layout-left-width" type="number" min="160" max="600"> px</label><label><input id="viewer-layout-right" type="checkbox"> Show right panel</label><label>Right width <input id="viewer-layout-right-width" type="number" min="180" max="600"> px</label><label>Save as (optional) <input id="viewer-layout-name" type="text" maxlength="60"></label><p role="status" id="viewer-layout-status"></p><button id="viewer-layout-apply">Apply</button><button id="viewer-layout-cancel">Cancel</button>';document.body.append(dialog);
  if(groups){
    dialog.innerHTML=dialog.innerHTML.replace('Show left panel','Show sounds panel').replace('Left width','Sounds width').replace('Show right panel','Show profile and tools').replace('Right width','Profile/tools width');
    const fields=document.createElement('div');fields.innerHTML='<label><input id="viewer-layout-groups" type="checkbox"> Show groups panel</label><label>Groups width <input id="viewer-layout-groups-width" type="number" min="160" max="420"> px</label>';dialog.insertBefore(fields,dialog.querySelector('p'));
    const soundStyle=document.createElement('style');soundStyle.nonce=document.currentScript?.nonce||'';soundStyle.textContent='[data-sound-layout]{grid-template-columns:var(--viewer-groups-width) var(--viewer-left-width) minmax(240px,1fr) var(--viewer-right-width)!important}[data-sound-layout]>aside:first-child{grid-column:1!important;grid-row:1!important}[data-sound-layout]>aside:nth-child(2){grid-column:2!important;grid-row:1!important}[data-sound-layout]>.center{grid-column:3!important;grid-row:1!important}@media(min-width:651px){[data-sound-layout]{grid-template-rows:minmax(0,1fr)!important}[data-sound-layout]>*{min-height:0;overflow:auto!important}}[data-sound-layout]>.right{grid-column:4!important;grid-row:1!important}@media(min-width:651px) and (max-width:1099px){[data-sound-layout]{grid-template-columns:minmax(0,min(var(--viewer-groups-width),180px)) minmax(0,min(var(--viewer-left-width),230px)) minmax(240px,1fr)!important;grid-template-rows:minmax(400px,1fr) auto!important;align-content:start}[data-sound-layout]>.right{grid-column:1 / -1!important;grid-row:2!important;min-height:240px;max-height:320px}}@media(max-width:650px){[data-sound-layout]{display:flex!important;flex-direction:column;height:auto!important;flex:1;min-height:0}[data-sound-layout]>.center{order:-1;min-height:360px;flex-shrink:0}[data-sound-layout]>aside{max-height:320px;flex-shrink:0}}';document.head.append(soundStyle);
  }
  const get=id=>dialog.querySelector('#viewer-layout-'+id);let current,options={},pickedAir;
  const dockFields = {}, dirtyDockWidths = new Set();
  if (characterAir) {
    for (const side of ['left', 'right']) {
      const label = document.createElement('label'), input = document.createElement('input');
      label.textContent = (side === 'left' ? 'Left' : 'Right') + ' tool column width ';
      input.type = 'number';
      input.min = AIR_DOCK_WIDTH.min;
      input.max = AIR_DOCK_WIDTH.max;
      input.required = true;
      input.addEventListener('input', () => dirtyDockWidths.add(side));
      label.append(input, ' px');
      dialog.insertBefore(label, get('name').closest('label'));
      dockFields[side] = input;
    }
  }
  if(surface==='air'){for(const id of ['right','right-width']){const field=get(id);field.disabled=true;const label=field.closest?.('label');if(label)label.hidden=true;}const note=document.createElement('p');note.textContent=characterAir?'The AIR inspector is in the AIR Browser. Saved layouts include the left panel, tool group placement and timeline placement.':'The AIR inspector is in the AIR Browser. Saved layouts only control the viewer’s left panel.';dialog.append(note);}
  function fillDockWidths(value) {
    dirtyDockWidths.clear();
    for (const [side, field] of Object.entries(dockFields)) field.value = value.airDockWidths?.[side] ?? AIR_DOCK_WIDTH.default;
  }
  let soundBase;
  function soundPair(value){
    const panes=value?.sndPanes?.panes||[];
    return ['rail','tools'].map(id=>panes.find(p=>p.id===id));
  }
  if(sndDockedTools){
    for(const side of ['left','right']){
      const input=get(side+'-width');
      input.min=40;input.max=4096;input.step=1;
      input.addEventListener('input',()=>{
        const [a,b]=soundPair(soundBase);
        if(a && b && a.zone===b.zone && ['left','right'].includes(a.zone))
          get((side==='left'?'right':'left')+'-width').value=input.value;
      });
    }
  }
  function fill(value){
    if(groups){get('groups').checked=value.groups!==false;get('groups-width').value=value.groupsWidth||220;}
    get('left').checked=value.left && !(characterAir && value.airPrimary?.railClosed);get('right').checked=surface==='air'?false:value.right;get('left-width').value=value.airPrimary?.width??value.leftWidth;
    if(characterAir){get('left-width').min=32;get('left-width').max=16384;get('left-width').step=1;}get('right-width').value=surface==='air'?0:value.rightWidth;
    if(sndDockedTools){
      soundBase=value.sndPanes?value:{...value,rightWidth:Math.min(280,value.rightWidth)};
      const [a,b]=soundPair(value);
      get('left').checked=value.left&&!a?.collapsed;
      get('right').checked=value.right&&!b?.collapsed;
      get('left-width').value=a?.width??value.leftWidth;
      get('right-width').value=b?.width??soundBase.rightWidth;
    }
    fillDockWidths(value);
  }
  function apply(value){if(groups){root.dataset.soundLayout='';groups.toggleAttribute('data-layout-hidden',value.groups===false);root.style.setProperty('--viewer-groups-width',value.groups===false?'0px':(value.groupsWidth||220)+'px');}root.dataset.customViewerLayout='';root.dataset.viewerLayoutSurface=surface;left.toggleAttribute('data-layout-hidden',!value.left);if(!sndDockedTools)right.toggleAttribute('data-layout-hidden',surface==='air'||!value.right);root.style.setProperty('--viewer-left-width',value.left?value.leftWidth+'px':'0px');root.style.setProperty('--viewer-right-width',surface!=='air'&&(sndDockedTools||value.right)?value.rightWidth+'px':'0px');}
  // View > Left panel (AIR): the same save message the Layout dialog sends, with only the left panel changed.
  // SND: every saved field (groups, groupsWidth, widths) is sent back as it is, and right is the dock's real state, so only left changes and a hidden dock is never reopened.
  if(surface==='air'||sndDockedTools)globalThis.ikemakerViewerLayoutLeft={ready:()=>Boolean(current),toggle:()=>{if(!current)return;vscode.postMessage({mode:document.querySelector('[data-toolbar-surface]')?.dataset?.mode,type:'viewerLayoutSave',surface,name:'',layout:surface==='air'?{left:!current.left,right:false,leftWidth:current.leftWidth,rightWidth:0,...(!current.left&&current.airPrimary?.railClosed?{airPrimary:{...current.airPrimary,railClosed:false}}:{})}:{...current,left:!current.left,right:!document.getElementById('toolsPane')?.hidden}});}};
  if(sndDockedTools) document.addEventListener('ikemakerSndDockVisibility',event=>{
    if(current && typeof event.detail==='boolean') current={...current,right:event.detail};
  });
  button.onclick=()=>{if(!current)return;fill(current);pickedAir=undefined;get('preset').value='';get('name').value='';get('status').textContent='';dialog.showModal();};
  document.querySelector('[data-viewer-layout-reset]').onclick=()=>vscode.postMessage({mode:document.querySelector('[data-toolbar-surface]')?.dataset?.mode,type:'viewerLayoutReset',surface});
  get('preset').onchange=()=>{const preset=options[get('preset').value];pickedAir=characterAir&&preset?{airPrimary:preset.airPrimary||null,airLower:preset.airLower||null,airGroups:preset.airGroups||null,airDockWidths:preset.airDockWidths||null}:undefined;if(preset)fill(preset);else if(sndDockedTools)fill(current);else if(characterAir)fillDockWidths(current);};
  get('cancel').onclick=()=>dialog.close();
  get('apply').onclick=()=>{
    if(sndDockedTools && ['left-width','right-width'].some(id=>!get(id).reportValidity()||!get(id).value))return;
    if(characterAir && !get('left-width').reportValidity())return;
    const primary=pickedAir?pickedAir.airPrimary:current.airPrimary;
    const width=Number(get('left-width').value);
    const showRail=characterAir && primary?.railClosed && get('left').checked;
    const keepDrawer=characterAir && primary?.railClosed && !get('left').checked && (pickedAir?options[get('preset').value]?.left:current.left);
    const editedWidth=characterAir && width!==(primary?.width??(pickedAir?options[get('preset').value]?.leftWidth:current.leftWidth));
    const sound=sndDockedTools?soundDialogLayout(soundBase,{
      left:get('left').checked,right:get('right').checked,leftWidth:width,rightWidth:Number(get('right-width').value)
    }):null;
    const dockEdits = [...dirtyDockWidths].map(side => [side, dockFields[side]]);
    for (const [, field] of dockEdits) if (!field.reportValidity()) return;
    get('status').textContent='Saving…';
    vscode.postMessage({mode:document.querySelector('[data-toolbar-surface]')?.dataset?.mode,type:'viewerLayoutSave',surface,name:get('name').value,
      layout:{...(groups?{groups:get('groups').checked,groupsWidth:Number(get('groups-width').value)}:{}),left:!!keepDrawer||get('left').checked,right:surface==='air'?false:get('right').checked,leftWidth:Number(get('left-width').value),rightWidth:surface==='air'?0:Number(get('right-width').value),...pickedAir,...sound,...(editedWidth||showRail?{airPrimary:{side:"left",...primary,...(editedWidth?{width}:{}),...(showRail?{railClosed:false}:{})}}:{})},
      ...(sound && !soundBase.sndPanes && (sound.leftWidth!==soundBase.leftWidth||sound.rightWidth!==soundBase.rightWidth)?{sndExplicitSize:true}:{}),
      ...(dockEdits.length?{airDockWidths:Object.fromEntries(dockEdits.map(([side,field])=>[side,field.valueAsNumber]))}:{})});
  };
  addEventListener('message',event=>{
    const m=event.data;if(m.mode&&m.mode!==document.querySelector('[data-toolbar-surface]')?.dataset?.mode)return;
    if(m.type==='viewerLayoutError'){if(!m.airLower&&!m.airGroupSave&&!m.airDockSave)get('status').textContent=m.message;return;}
    if(m.type!=='viewerLayoutState'||m.surface!==surface)return;current=m.current;options={...m.presets,...m.savedLayouts};
    const selected=get('preset').value;get('preset').replaceChildren();const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='Current arrangement';get('preset').append(placeholder);for(const name of Object.keys(options)){const option=document.createElement('option');option.value=name;option.textContent=name;get('preset').append(option);}
    if((characterAir||sndDockedTools)&&dialog.open&&Object.hasOwn(options,selected))get('preset').value=selected;
    if (!pickedAir) for (const [side, field] of Object.entries(dockFields)) {
      if (!dirtyDockWidths.has(side)) field.value = current.airDockWidths?.[side] ?? AIR_DOCK_WIDTH.default;
    }
    if(m.soundPositionOnly){
      if(sndDockedTools) current={...current,right:!right.hidden};
      return;
    }
    apply(current);
    if(sndDockedTools) document.dispatchEvent(new CustomEvent('ikemakerSndLayoutChanged',{detail:{visible:current.right,committed:m.saved===true}}));
    if(m.saved)dialog.close();
  });
  vscode.postMessage({mode:document.querySelector('[data-toolbar-surface]')?.dataset?.mode,type:'viewerLayoutReady',surface});
}
function spriteClient(){
  const adapter=globalThis.ikemenSpriteLayout;if(!adapter)return;
  const button=document.querySelector('[data-viewer-layout]');if(!button)return;
  const labels={left1:'Groups',left2:'Sprites',right1:'Inspector',right2:'Tools'},dialog=document.createElement('dialog');
  dialog.className='sprite-layout-dialog';
  const style=document.createElement('style');style.nonce=document.currentScript?.nonce||'';style.textContent='.sprite-layout-dialog p{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:12px 0}.sprite-layout-dialog label{display:inline-flex;align-items:center;gap:6px;max-width:100%}.sprite-layout-dialog input[type=checkbox]{width:16px!important;height:16px!important;min-height:16px!important;margin:0}.sprite-layout-dialog input[type=number]{width:80px!important}.sprite-layout-dialog input,.sprite-layout-dialog select,.sprite-layout-dialog button{color:var(--vscode-input-foreground);background:var(--vscode-input-background);border:1px solid var(--vscode-input-border);padding:6px;font:inherit;max-width:100%}.sprite-layout-dialog button{margin:4px}.sprite-layout-dialog :focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:2px}';document.head.append(style);
  dialog.setAttribute('aria-label','Viewer layout');dialog.style.cssText='max-width:min(460px,90vw);max-height:85vh;overflow:auto;background:var(--vscode-editor-background);color:var(--vscode-foreground);border:1px solid var(--vscode-panel-border);padding:18px';
  dialog.innerHTML='<h2>Viewer layout</h2><label>Preset or saved layout <select id="sprite-layout-choice"></select></label><div id="sprite-layout-panes"></div><label>Save as (optional) <input id="sprite-layout-name" maxlength="60"></label><p role="status" id="sprite-layout-status"></p><button id="sprite-layout-save">Apply</button><button id="sprite-layout-cancel">Cancel</button>';
  document.body.append(dialog);const get=id=>dialog.querySelector('#sprite-layout-'+id);let options={},applying=false,pendingNonce='',pendingExplorer=false;
  for(const [id,label] of Object.entries(labels)){
    if(id==='left2'){
      const row=document.createElement('p');row.innerHTML='<input type="hidden" data-visible="left2"><input type="hidden" data-width="left2"><label id="sprite-layout-explorer-row" hidden><input type="checkbox" id="sprite-layout-explorer"> Show Sprite Explorer on Apply</label>';get('panes').append(row);continue;
    }
    const row=document.createElement('p');const control=id==='right2'?'Max height':'Width';const max=id==='right2'?380:420;row.innerHTML='<label><input type="checkbox" data-visible="'+id+'"> '+label+'</label> <label>'+control+' <input style="width:80px" type="number" min="'+(id==='right1'?40:170)+'" max="'+max+'" data-width="'+id+'"> px</label>';get('panes').append(row);}
  const showExplorer=!!document.getElementById('spriteExplorerPanel'),explorerRow=dialog.querySelector('#sprite-layout-explorer-row'),explorerBox=dialog.querySelector('#sprite-layout-explorer'),inspectorBox=dialog.querySelector('[data-visible="right1"]');
  explorerRow.hidden=!showExplorer;
  if(!showExplorer)explorerRow.parentElement.style.display='none';
  explorerBox.onchange=()=>{if(explorerBox.checked)inspectorBox.checked=true;};
  inspectorBox.addEventListener('change',()=>{if(!inspectorBox.checked&&explorerBox.checked)explorerBox.checked=false;});
  const read=()=>({panes:Object.fromEntries(Object.keys(labels).map(id=>[id,{visible:id==='left2'?false:dialog.querySelector('[data-visible="'+id+'"]').checked,width:Number(dialog.querySelector('[data-width="'+id+'"]').value)}]))});
  function fill(layout){for(const id of Object.keys(labels)){dialog.querySelector('[data-visible="'+id+'"]').checked=id==='left2'?false:layout.panes[id].visible;dialog.querySelector('[data-width="'+id+'"]').value=layout.panes[id].width;}explorerBox.checked=false;}
  button.onclick=()=>{fill(adapter.read());get('choice').value='';get('name').value='';get('status').textContent='';dialog.showModal();};
  get('choice').onchange=()=>{const value=options[get('choice').value];if(value)fill(value);};
  get('cancel').onclick=()=>{
    pendingNonce='';
    pendingExplorer=false;
    get('status').textContent='';
    dialog.close();
  };
  dialog.addEventListener('cancel',()=>{pendingNonce='';pendingExplorer=false;});
  get('save').onclick=()=>{
    if(pendingNonce)return;
    const nonce=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    pendingNonce=nonce;
    pendingExplorer=showExplorer && explorerBox.checked && inspectorBox.checked;
    get('status').textContent='Applying\u2026';
    vscode.postMessage({
      mode:document.querySelector('[data-toolbar-surface]')?.dataset?.mode,
      type:'viewerLayoutSave',
      surface:'sff',
      name:get('name').value,
      layout:read(),
      nonce
    });
  };
  let pendingResetNonce='';
  document.querySelector('[data-viewer-layout-reset]').onclick=()=>{
    pendingResetNonce=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    vscode.postMessage({mode:document.querySelector('[data-toolbar-surface]')?.dataset?.mode,
      type:'viewerLayoutReset',surface:'sff',nonce:pendingResetNonce});
  };
  globalThis.ikemenSpriteLayoutChanged=()=>{if(!applying)vscode.postMessage({mode:document.querySelector('[data-toolbar-surface]')?.dataset?.mode,type:'viewerLayoutSave',surface:'sff',inline:true,layout:adapter.read()});};
  const sffNonceMatches=m=>Boolean(pendingNonce)&&m.sffNonce===pendingNonce;
  const openExplorerView=()=>{
    const menuItem=document.querySelector('[data-sff-viewer-menu-action="explorer"]');
    if(!menuItem)return;
    menuItem.click();
    if(document.querySelector('#workspace[data-inspector-compact]')){
      const expandButton=document.querySelector('.inspector-expand');
      if(expandButton)expandButton.click();
    }
    const search=document.querySelector('#spriteSearch');
    if(search&&typeof search.focus==='function')search.focus();
  };
  const completeAck=m=>{pendingNonce='';pendingExplorer=false;if(m.type==='viewerLayoutError')get('status').textContent=m.message;};
  addEventListener('message',event=>{
    const m=event.data;
    if(m.mode&&m.mode!==document.querySelector('[data-toolbar-surface]')?.dataset?.mode)return;
    if(m.sffReset){
      if(m.sffReset!==pendingResetNonce)return;
      pendingResetNonce='';
      if(m.type==='viewerLayoutError'){
        const status=document.querySelector('[data-sff-viewer-status]');
        if(status)status.textContent=m.message;
        return;
      }
      if(m.type!=='viewerLayoutState'||m.surface!=='sff'||!m.saved)return;
      applying=true;
      try{adapter.apply(m.current,true);}finally{applying=false;}
      return;
    }
    if(m.type==='viewerLayoutError'){
      if(sffNonceMatches(m))completeAck(m);
      return;
    }
    if(m.type!=='viewerLayoutState'||m.surface!=='sff')return;
    options={...m.presets,...m.savedLayouts};
    get('choice').replaceChildren();
    const placeholder=document.createElement('option');
    placeholder.value='';
    placeholder.textContent='Current arrangement';
    get('choice').append(placeholder);
    for(const name of Object.keys(options)){
      const option=document.createElement('option');
      option.value=name;
      option.textContent=name;
      get('choice').append(option);
    }
    const toolsBefore=document.getElementById('right2');
    const toolsWasVisible=pendingNonce&&sffNonceMatches(m)&&m.saved&&!!(toolsBefore&&toolsBefore.getClientRects().length>0);
    applying=true;
    // A restored local pane arrangement wins over startup preferences. Explicit presets still apply.
    try{if(!m.initialLayout||!adapter.hasLocalLayout?.())adapter.apply(m.current);}finally{applying=false;}
    if(pendingNonce&&sffNonceMatches(m)&&m.saved){
      const dialogVisible=dialog.open&&document.visibilityState==='visible'&&dialog.getClientRects().length>0;
      const shouldNavigate=pendingExplorer&&dialogVisible;
      const toolsAfter=document.getElementById('right2');
      const toolsWentHidden=toolsWasVisible&&(!toolsAfter||toolsAfter.getClientRects().length===0);
      completeAck(m);
      get('status').textContent='';
      dialog.close();
      if(shouldNavigate){
        openExplorerView();
      }else if(dialogVisible&&toolsWentHidden){
        const workspace=document.getElementById('workspace');
        const preview=workspace&&workspace.querySelector(':scope > .preview');
        if(workspace&&preview&&preview.getClientRects().length){
          const wb=workspace.getBoundingClientRect();
          const pb=preview.getBoundingClientRect();
          let delta=0;
          if(pb.height<=wb.height){
            if(pb.bottom>wb.bottom)delta=pb.bottom-wb.bottom;
            else if(pb.top<wb.top)delta=pb.top-wb.top;
          }else{
            delta=pb.top-wb.top;
          }
          if(delta){
            const maxScroll=workspace.scrollHeight-workspace.clientHeight;
            const next=Math.min(maxScroll,Math.max(0,workspace.scrollTop+delta));
            if(next!==workspace.scrollTop)workspace.scrollTop=next;
          }
        }
      }
    }
  });
  vscode.postMessage({mode:document.querySelector('[data-toolbar-surface]')?.dataset?.mode,type:'viewerLayoutReady',surface:'sff',initial:adapter.read()});
}
module.exports={AIR_GROUPS,AIR_DOCK_WIDTH,normalize,normalizeLayout,presets,configure,html,handle,clientScript:()=>`((AIR_DOCK_WIDTH)=>{(${client.toString()})(${require('./snd_dialog_layout').soundDialogLayout.toString()});})(${JSON.stringify(AIR_DOCK_WIDTH)});(${spriteClient.toString()})();`};
