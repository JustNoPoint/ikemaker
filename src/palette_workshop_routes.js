'use strict';

const management = require('./palette_workshop_management');
const {PAINT_LAYER_ROUTES,PAINT_REPLACEMENT,samePaintSprite,samePaintPalette}=require('./sff_paint_layer_routes');

// Task routes for the Palette Workshop (November 20 design). Routes only place
// the retained sections; every control, handler and write owner stays where it
// was. "Guided workflows" is the previous tier/step presentation, unchanged.
const ROUTES = Object.freeze([
  Object.freeze({ id: 'editing', label: 'Palette Editing', desk: ['embedded', 'live-edit'], sections: [] }),
  Object.freeze({ id: 'layout', label: 'Palette Layout', desk: ['embedded', 'live-edit'], sections: ['topology-layout', 'organize', 'index-migration', 'domains-matrix'] }),
  Object.freeze({ id: 'cs', label: 'Color Separation', desk: ['live-edit', 'embedded'], sections: [] })
]);

// "Workshop tools" destinations. A group either shows retained sections or
// hosts one of the retained step workflows.
const TOOLS = Object.freeze([
  Object.freeze({ id: 'images', label: 'Images & Templates', groups: [
    Object.freeze({ id: 'template', label: 'Make / edit template', workflow: 'template' }),
    Object.freeze({ id: 'board', label: 'Compare images', sections: [] }),
    Object.freeze({ id: 'sources', label: 'Images & source colors', sections: ['sources-preflight', 'organize'] }),
    Object.freeze({ id: 'family', label: 'Palette family & image sync', sections: ['palette-family', 'bulk-gallery'] }),
    Object.freeze({ id: 'clean', label: 'Image cleanup', workflow: 'clean', hosts: ['manual-reduction'] })
  ] }),
  Object.freeze({ id: 'library', label: 'Library & batch', sections: ['library-candidates', 'bulk-gallery'] }),
  Object.freeze({ id: 'build', label: 'Build & export', sections: ['plan-build', 'advanced-export', 'references'] }),
  Object.freeze({ id: 'safety', label: 'Integrity, saves & preview defaults', sections: ['integrity', 'user-runtime', 'preview-defaults'] }),
  Object.freeze({ id: 'workflows', label: 'Guided workflows', guided: true })
]);
const WORKSHOP_TASKS = Object.freeze({
  editing: Object.freeze({ route: 'editing', section: 'live-edit' }),
  layout: Object.freeze({ route: 'layout', section: 'topology-layout' }),
  cs: Object.freeze({ route: 'cs', section: 'live-edit' }),
  create: Object.freeze({ route: 'images', group: 'template', section: 'template' })
});

function initialRoute(context = {}) {
  if (context.kind !== 'existing-sff') return 'workflows';
  if (context.section === 'template') return 'workflows';
  if (String(context.origin?.surface || '').includes('image-clean')) return 'workflows';
  return context.section === 'index-migration' ? 'layout' : 'editing';
}

// The route that shows a retained section, preferring the route already open.
function routeForSection(section, current = '') {
  const places = [];
  for (const route of ROUTES) if ([...route.desk, ...route.sections].includes(section)) places.push({ route: route.id, group: '' });
  for (const tool of TOOLS) {
    if (tool.sections?.includes(section)) places.push({ route: tool.id, group: '' });
    for (const group of tool.groups || []) if ((group.sections || group.hosts)?.includes(section)) places.push({ route: tool.id, group: group.id });
  }
  return places.find(place => place.route === current) || places[0] || null;
}

function styles() {
  return `.route-bar{container-type:inline-size;position:relative;z-index:6;display:flex;flex-wrap:wrap;gap:3px;align-items:center;padding:2px 0;border-bottom:1px solid var(--vscode-panel-border);margin-bottom:6px}#sections .route-bar.route-bar .pw-cmd{box-sizing:border-box;display:inline-flex;flex:0 0 auto;align-items:center;justify-content:center;gap:4px;width:auto;height:27px;min-height:27px;margin:0;padding:0 7px;font-family:inherit;font-size:12px;line-height:1;white-space:nowrap;list-style:none;cursor:pointer;border:1px solid var(--vscode-panel-border);border-radius:2px;background:transparent;color:inherit}.route-bar summary::-webkit-details-marker{display:none}#sections .route-bar.route-bar .pw-cmd:is([aria-pressed="true"],[aria-expanded="true"]){border-color:var(--vscode-focusBorder)!important;background:var(--vscode-list-activeSelectionBackground)!important;color:var(--vscode-list-activeSelectionForeground)!important;box-shadow:inset 0 -2px 0 var(--vscode-focusBorder);font-weight:600}#sections .route-bar.route-bar details[open]>.pw-cmd{border-color:var(--vscode-focusBorder)}#sections .route-bar.route-bar :is(.pw-cmd,select,[role^="menuitem"]):focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:1px}#sections .route-bar.route-bar .pw-cmd[aria-disabled="true"]{border-style:dashed;opacity:.58;cursor:default}#sections .route-bar.route-bar [hidden]{display:none}#sections .route-bar.route-bar details{margin:0}.pw-seg{display:inline-flex;flex-wrap:wrap}#sections .route-bar.route-bar .pw-seg>.pw-cmd{border-radius:0;margin-left:-1px}.pw-lead{color:var(--vscode-descriptionForeground);font-size:11px;margin-right:2px}.pw-sep{align-self:stretch;width:1px;margin:3px 4px;background:var(--vscode-panel-border)}.pw-right{display:flex;align-items:center;gap:3px;margin-left:auto}.pw-grid-size{display:inline-flex;align-items:center;gap:4px}.pw-grid-size select{height:23px;font-family:inherit;font-size:12px}.pw-tools,.route-bar .tool-index{position:relative}.pw-menu,.route-bar .tool-index>.quick-paths{position:absolute;top:100%;z-index:20;box-sizing:border-box;padding:4px;margin:2px 0 0;border:1px solid var(--vscode-panel-border);background:var(--vscode-menu-background,var(--vscode-editor-background));color:var(--vscode-menu-foreground,var(--vscode-foreground));box-shadow:0 4px 12px rgba(0,0,0,.35)}.pw-menu{left:0;min-width:232px;display:flex;flex-direction:column;gap:1px}.route-bar .tool-index>.quick-paths{right:0;width:min(560px,calc(100vw - 24px));max-height:70vh;overflow:auto}.route-bar .tool-index:not([open])>.quick-paths,.pw-tools:not([open])>.pw-menu{display:none}#sections .route-bar.route-bar .pw-menu button{display:block;width:100%;height:24px;min-height:24px;margin:0;padding:0 8px 0 22px;font-family:inherit;border:0;background:transparent;color:inherit;text-align:left;white-space:nowrap}#sections .route-bar.route-bar .pw-menu button:is(:hover,:focus-visible){background:var(--vscode-list-activeSelectionBackground);color:var(--vscode-list-activeSelectionForeground)}#sections .route-bar.route-bar .pw-menu button[aria-checked="true"]::before{content:"✓";display:inline-block;width:14px;margin-left:-14px}.pw-menu hr{width:100%;margin:3px 0;border:0;border-top:1px solid var(--vscode-panel-border)}.pw-ico{display:none;width:16px;height:16px;flex:0 0 auto;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}html[data-ikm-action-labels="icons"] #sections .route-bar.route-bar .pw-ico{display:block}html[data-ikm-action-labels="icons"] #sections .route-bar.route-bar .pw-txt{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}html[data-ikm-action-labels="icons"] #sections .route-bar.route-bar .pw-cmd{width:27px;padding:0;gap:0}html[data-ikm-action-labels="icons"] #sections .route-bar.route-bar summary.pw-cmd{width:34px}html[data-ikm-action-labels="icons"] .pw-lead{display:none}@container (max-width:1100px){.pw-lead,.pw-caption{display:none}.pw-sep{margin:3px 2px}#sections .route-bar.route-bar .pw-cmd{padding:0 5px}html[data-ikm-action-labels="icons"] #sections .route-bar.route-bar .pw-cmd{padding:0}}@container (max-width:1000px){.pw-sep{margin:3px 0}.pw-right{gap:2px}#sections .route-bar.route-bar .pw-cmd{padding:0 3px}#sections .route-bar.route-bar summary.pw-cmd{gap:2px}html[data-ikm-action-labels="icons"] #sections .route-bar.route-bar .pw-cmd{padding:0}html[data-ikm-action-labels="icons"] #sections .route-bar.route-bar summary.pw-cmd{gap:0}}@media(max-width:1060px){.route-bar{column-gap:2px}}body[data-palette-route]:not([data-palette-route="workflows"]) .experience-switch{display:none}@media(forced-colors:active){#sections .route-bar.route-bar .pw-cmd{border-color:ButtonText}#sections .route-bar.route-bar .pw-cmd:is([aria-pressed="true"],[aria-expanded="true"]){background:Highlight!important;color:HighlightText!important;border-color:Highlight!important;forced-color-adjust:none}#sections .route-bar.route-bar .pw-cmd[aria-disabled="true"]{color:GrayText;border-color:GrayText}#sections .route-bar.route-bar :is(.pw-cmd,select):focus-visible{outline-color:Highlight}}.pw-menu-heading{padding:5px 8px;font-size:11px;font-weight:600;background:var(--vscode-sideBar-background);color:var(--vscode-sideBar-foreground)}#sections .route-bar.route-bar .pw-menu button[data-group]{padding-left:12px}.route-links{display:flex;flex-wrap:wrap;gap:4px;margin:4px 0}.route-links[hidden]{display:none}body[data-palette-route]:not([data-palette-route="workflows"]) :is(.experience-switch>button,.experience-help,.flow-choices,.workflow-intro){display:none!important}body[data-palette-route]:not([data-palette-route="workflows"]):not([data-palette-group="template"]):not([data-palette-group="clean"]) .step-tabs{display:none!important}body[data-palette-route="editing"] .palette-desk{grid-template-columns:minmax(220px,300px) minmax(0,1fr)}body[data-palette-route="editing"] :is(.sprite-brush-row,.sprite-color-row,.sprite-tools,.sprite-remap-dock,#bankImageToolsSlot,#bankRemapPrimarySlot,#focusPixelTools,#focusLayers,#focusMasks,[data-editor-section="layers"],[data-editor-section="masks"],[data-editor-section="remap"],[data-pixel-write]){display:none!important}body[data-palette-group="management"] .palette-desk{grid-template-columns:minmax(0,1fr)!important}.management-area{min-width:0}.management-tabs,.management-specialist-buttons{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.management-tabs{align-items:flex-start}
.management-tabs .management-specialist{flex:0 1 auto;min-width:0;margin:0;border:0}
.management-specialist summary{cursor:pointer;width:fit-content;padding:3px 6px;border:1px solid var(--vscode-panel-border);background:var(--vscode-input-background)}
.management-specialist:not([open])>.management-specialist-buttons{display:none}
.management-specialist-buttons{padding-block:3px}
.management-tabs button,.management-body .actions>button{width:auto;max-width:100%;white-space:normal}
.management-tabs button[aria-pressed="true"]{outline:2px solid var(--vscode-focusBorder)}.management-records{overflow:auto;max-height:360px}.management-records table{width:100%;border-collapse:collapse}.management-records :is(th,td){text-align:left;padding:2px 6px;border-bottom:1px solid var(--vscode-panel-border)}body[data-palette-route="editing"] .embedded-palette-layout{grid-template-columns:minmax(0,1fr)}body[data-palette-route="editing"] .palette-desk>details{min-width:0;overflow:auto}body[data-palette-route="editing"] .sprite-editor{grid-template-columns:minmax(0,1fr)}@media(max-width:850px){body[data-palette-route="editing"] .palette-desk{grid-template-columns:minmax(0,1fr)}}`;
}

function clientScript() {
  return `
const paletteRoutes=${JSON.stringify(ROUTES)},paletteTools=${JSON.stringify(TOOLS)};
const paletteWorkshopTasks=${JSON.stringify(WORKSHOP_TASKS)};
const sffPaintLayerRoutes=${JSON.stringify(PAINT_LAYER_ROUTES)};
const paintReplacementFocus=${JSON.stringify(PAINT_REPLACEMENT)};
const sameSffPaintPalette=(${samePaintPalette.toString()});
const samePaintSprite=(${samePaintSprite.toString()});
let pendingSffPaintFocus=null;
function focusPendingSffPaintLayer(){
  const request=pendingSffPaintFocus;
  if(!request)return;
  if(session.sessionId!==request.sessionId||session.revision>request.revision){pendingSffPaintFocus=null;return;}
  if(session.revision!==request.revision||session.target?.byteHash!==request.archiveHash||
     !samePaintSprite(request.sprite,session.selection?.sprite)||!sameSffPaintPalette(request.palette,session.selection?.palette)||
     !samePaintSprite(request.sprite,live?.sprite)||!sameSffPaintPalette(request.palette,live?.palette)||
     live?.pixelPickToken!==request.pixelToken)return;
  if(request.operation===paintReplacementFocus){
    if(paletteRoute!=='cs')setPaletteRoute('cs');
    if(pendingSffPaintFocus!==request)return;
    const editor=sections.querySelector('#spriteEditorMount');
    const original=editor?.querySelector(request.palette?'#spriteReview':'#tcReview');
    const control=original?.getClientRects().length?original:sections.querySelector('[data-pw-cs-proxy="review"]');
    if(!control?.getClientRects().length)return;
    pendingSffPaintFocus=null;
    const notice=editor.querySelector(request.palette?'#spriteSelectionInfo':'#tcStatus');
    if(notice){
      notice.setAttribute('role','status');
      control.setAttribute('aria-describedby',notice.id);
      notice.textContent='Review Sprite Replacement sends edited pixels for review in Advanced Creator. Edit this sprite here first, then activate the button when ready.';
    }
    control.focus();
    return;
  }
  if(!Object.hasOwn(sffPaintLayerRoutes,request.operation)){pendingSffPaintFocus=null;return;}
  const [label,id]=sffPaintLayerRoutes[request.operation];
  const mount=sections.querySelector('#spriteEditorMount'),layerSection=mount?.querySelector('details[data-editor-section="layers"]');
  if(!layerSection)return;
  pendingSffPaintFocus=null;
  if(paletteRoute!=='cs')setPaletteRoute('cs');
  layerSection.open=true;
  const control=layerSection.querySelector('#'+id);
  const status=layerSection.querySelector('#spriteLayerHandoffNotice');
  if(!control||control.disabled){
    if(status)status.textContent=label+' is unavailable for this paint stack. Review the visible layers and current selection.';
    layerSection.querySelector('summary')?.focus();
    return;
  }
  if(status)status.textContent='';
  control.focus();
}
for(const type of ['pointerdown','keydown'])document.addEventListener(type,event=>{if(event.isTrusted)pendingSffPaintFocus=null;},true);
addEventListener('message',event=>{
  const request=event.data;
  if(request?.type!=='paletteWorkshopPaintFocus'||request.sessionId!==session.sessionId||request.revision<session.revision)return;
  pendingSffPaintFocus=request;
  focusPendingSffPaintLayer();
});
const paletteInitialRoute=(${initialRoute.toString().replace(/^function initialRoute/, 'function')});
const paletteRouteForSection=((ROUTES,TOOLS)=>(${routeForSection.toString().replace(/^function routeForSection/, 'function')}))(paletteRoutes,paletteTools);
const paletteManagementTasks=${JSON.stringify(management.TASKS)};
let paletteRoute='',paletteRouteGroup='',paletteRouteApplying=false;
function paletteRouteSpec(id){return paletteRoutes.find(item=>item.id===id)||paletteTools.find(item=>item.id===id)}
const paletteToolbarIcons={
  editing:'<path d="M12 3a9 9 0 1 0 0 18c1.6 0 2.2-1.1 1.8-2.2-.5-1.3.4-2.3 1.7-2.3H18a3 3 0 0 0 3-3C21 7 17 3 12 3z"/><circle cx="7.5" cy="11.5" r="1.2"/><circle cx="10" cy="7.5" r="1.2"/><circle cx="15" cy="7.8" r="1.2"/>',
  layout:'<rect x="3.5" y="3.5" width="7" height="7"/><rect x="13.5" y="3.5" width="7" height="7"/><rect x="3.5" y="13.5" width="7" height="7"/><rect x="13.5" y="13.5" width="7" height="7"/>',
  cs:'<circle cx="9" cy="9.5" r="5.5"/><circle cx="15" cy="9.5" r="5.5"/><circle cx="12" cy="15" r="5.5"/>',
  images:'<rect x="3" y="4.5" width="18" height="15" rx="1.5"/><circle cx="8.5" cy="9.5" r="1.8"/><path d="M3.5 18l5.5-5.5 4 4 2.5-2.5 5 5"/>',
  index:'<path d="M5.5 10.5l4-4"/><path d="M7 4.5l1-1a3.2 3.2 0 0 1 4.5 4.5l-1 1M8 12.5l-1 1a3.2 3.2 0 0 1-4.5-4.5l1-1"/><path d="M16.5 13.5v9M20.5 13.5v9M14 16h9M14 20h9"/>',
  color:'<path d="M5.5 10.5l4-4"/><path d="M7 4.5l1-1a3.2 3.2 0 0 1 4.5 4.5l-1 1M8 12.5l-1 1a3.2 3.2 0 0 1-4.5-4.5l1-1"/><rect x="13.5" y="13.5" width="9" height="9" rx="1" fill="currentColor"/>',
  manage:'<rect x="3" y="4" width="4" height="4"/><rect x="3" y="10" width="4" height="4"/><rect x="3" y="16" width="4" height="4"/><path d="M10 6h11M10 12h11M10 18h11"/>',
  tools:'<path d="M14.5 5.5a4 4 0 0 0-5 5L4 16v4h4l5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-2.5-.5-.5-2.5z"/>',
  all:'<path d="M4 6h3M4 12h3M4 18h3M10 6h10M10 12h10M10 18h6"/>'
};
// Named buttons show the text and Icons shows the glyph; the full name stays accessible in both.
function paletteToolbarCommand(node,label,icon,menu){
  node.classList.add('pw-cmd');node.setAttribute('aria-label',label);node.title=label;
  node.innerHTML=(menu?'<span aria-hidden="true">›</span>':'')+'<svg class="pw-ico" viewBox="0 0 24 24" aria-hidden="true">'+paletteToolbarIcons[icon]+'</svg><span class="pw-txt"></span>';
  node.querySelector('.pw-txt').textContent=label;return node;
}
function paletteToolbarButton(label,icon,run){const button=paletteToolbarCommand(document.createElement('button'),label,icon);button.type='button';button.onclick=run;return button}
const paletteToolbarAll=bar=>[...bar.querySelectorAll('button,summary,select')].filter(node=>!node.closest('.pw-menu,.quick-paths'));
// One Tab stop for the toolbar.
function paletteToolbarStop(bar,stop){
  const all=paletteToolbarAll(bar),shown=all.filter(node=>node.getClientRects().length);
  if(!shown.includes(stop))stop=shown.find(node=>node.tabIndex===0)||shown[0];
  for(const node of all)node.tabIndex=node===stop?0:-1;
}
function paletteToolbarKeys(event){
  const bar=event.currentTarget,shown=paletteToolbarAll(bar).filter(node=>node.getClientRects().length),at=shown.indexOf(event.target);
  if(at<0||event.altKey||event.ctrlKey||event.metaKey)return;
  const next=event.key==='ArrowRight'?at+1:event.key==='ArrowLeft'?at-1:event.key==='Home'?0:event.key==='End'?shown.length-1:null;
  if(next===null)return;
  event.preventDefault();const node=shown[(next+shown.length)%shown.length];paletteToolbarStop(bar,node);node.focus();
}
// A disclosure in the toolbar: Escape and leaving it close it.
function paletteToolbarPopup(details){
  const summary=details.querySelector(':scope > summary');
  details.addEventListener('keydown',event=>{if(event.key!=='Escape'||!details.open)return;event.preventDefault();event.stopPropagation();details.open=false;summary.focus()});
  details.addEventListener('focusout',event=>{if(event.relatedTarget&&!details.contains(event.relatedTarget))details.open=false});
  document.addEventListener('pointerdown',event=>{if(!details.contains(event.target))details.open=false});
}
function drawPaletteToolMenu(details){
  const menu=details.querySelector('.pw-menu'),summary=details.querySelector(':scope > summary');menu.textContent='';
  const add=(role,text,run)=>{const item=document.createElement('button');item.type='button';item.tabIndex=-1;item.setAttribute('role',role);item.textContent=text;item.onclick=()=>{details.open=false;summary.focus();run()};menu.append(item);return item};
  if(paletteRoute==='cs'){add('menuitem','Masters, additions & mappings (guided)',()=>{activeTier='advanced';activeMode='modify';activeStep='source';chooseExperience('advanced')});menu.append(document.createElement('hr'))}
  const heading=text=>{
    const label=document.createElement('span');
    label.className='pw-menu-heading';label.textContent=text;menu.append(label);
  };
  const images=paletteTools.find(tool=>tool.id==='images');
  heading(images.label);
  for(const group of images.groups){
    if(group.id==='template')continue;
    const item=add('menuitemradio',group.label,()=>setPaletteRoute(images.id,group.id));
    item.dataset.group=group.id;
    item.setAttribute('aria-checked',String(paletteRoute===images.id&&paletteRouteGroup===group.id));
  }
  heading('Other tools');
  for(const tool of paletteTools){
    if(tool===images)continue;
    const item=add('menuitemradio',tool.label,()=>setPaletteRoute(tool.id));
    item.dataset.tool=tool.id;
    item.setAttribute('aria-checked',String(tool.id===paletteRoute));
  }
}
function paletteToolMenu(){
  const details=document.createElement('details'),summary=document.createElement('summary'),menu=document.createElement('div');
  details.className='pw-tools';summary.id='paletteWorkshopTools';paletteToolbarCommand(summary,'Workshop tools','tools',true);summary.setAttribute('aria-haspopup','menu');
  menu.className='pw-menu';menu.setAttribute('role','menu');menu.setAttribute('aria-label','Workshop tools');details.append(summary,menu);paletteToolbarPopup(details);
  const open=at=>{details.open=true;const items=menu.querySelectorAll('button');items[at<0?items.length-1:at].focus()};
  summary.onkeydown=event=>{if(!['Enter',' ','ArrowDown','ArrowUp'].includes(event.key))return;event.preventDefault();open(event.key==='ArrowUp'?-1:0)};
  menu.onkeydown=event=>{
    const items=[...menu.querySelectorAll('button')],at=items.indexOf(event.target);
    const next=event.key==='ArrowDown'?at+1:event.key==='ArrowUp'?at-1:event.key==='Home'?0:event.key==='End'?items.length-1:null;
    if(next===null)return;
    event.preventDefault();event.stopPropagation();items[(next+items.length)%items.length].focus();
  };
  return details;
}
// The existing task guard decides; an unavailable link stays focusable and says why.
// Only an explicit true allows a link; a missing, failing or unclear guard keeps it closed.
function paletteLinkRefusal(){
  try{const answer=ikemenPaletteTaskCanOpen();if(answer===true)return '';if(answer===false)return 'Finish or cancel the current palette task first.'}catch{}
  return 'Linking is not ready. Reopen this Palette Workshop if this stays unavailable.';
}
function refreshPaletteLinks(){
  const reason=paletteLinkRefusal();
  for(const button of sections.querySelectorAll(':scope > .route-bar [data-link-mode]')){
    const label=button.getAttribute('aria-label');button.hidden=session.context.kind!=='existing-sff';
    if(!reason){button.removeAttribute('aria-disabled');button.removeAttribute('aria-description');button.title=label}
    else{button.setAttribute('aria-disabled','true');button.setAttribute('aria-description',reason);button.title=label+' — '+reason}
  }
}
addEventListener('message',()=>setTimeout(refreshPaletteLinks));
for(const type of ['change','input','click','keyup'])document.addEventListener(type,()=>setTimeout(refreshPaletteLinks));
function paletteRouteChrome(){
  let bar=sections.querySelector(':scope > .route-bar');if(bar)return bar;
  const desk=sections.querySelector(':scope > .palette-desk');if(!desk)return null;
  const make=(tag,name)=>{const node=document.createElement(tag);node.className=name;return node};
  bar=make('div','route-bar');bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','Palette Workshop');
  const lead=make('span','pw-lead'),segment=make('span','pw-seg'),right=make('div','pw-right');
  lead.textContent='Workshop';lead.setAttribute('aria-hidden','true');segment.setAttribute('role','group');segment.setAttribute('aria-label','Workshop category');
  for(const route of [...paletteRoutes,paletteTools.find(tool=>tool.id==='images')]){const button=paletteToolbarButton(route.label,route.id,()=>setPaletteRoute(route.id));button.dataset.route=route.id;
    if(route.id==='images'){
      button.title='Images & Templates — Compare images, source colors, templates, family sync and cleanup';
      button.setAttribute('aria-description','Opens Make / edit template. Other image tools are available in Workshop tools.');
    }
    segment.append(button)}
  bar.append(lead,segment,make('span','pw-sep'));
  for(const[mode,label]of [['index','Link by Index…'],['color','Link by Color…']]){
    const button=paletteToolbarButton(label,mode,()=>{if(!paletteLinkRefusal())paletteImageLink.open(button,{mode});else refreshPaletteLinks()});
    button.dataset.linkMode=mode;button.setAttribute('aria-haspopup','dialog');button.onfocus=button.onpointerenter=refreshPaletteLinks;bar.append(button);
  }
  const manage=paletteToolbarButton('Palette management','manage',()=>setPaletteRoute('editing','management'));manage.dataset.paletteManage='';
  bar.append(make('span','pw-sep'),manage,paletteToolMenu(),right);
  bar.addEventListener('keydown',paletteToolbarKeys);
  bar.addEventListener('focusin',event=>{if(paletteToolbarAll(bar).includes(event.target))paletteToolbarStop(bar,event.target)});
  const links=document.createElement('div');links.className='route-links';
  sections.prepend(bar,links);return bar;
}
// The retained "All tools" catalog, with its search and handlers, sits at the right of the toolbar.
function adoptPaletteCatalog(bar){
  const catalog=sections.querySelector('.experience-switch > .tool-index');if(!catalog)return;
  const summary=catalog.querySelector(':scope > summary'),list=catalog.querySelector('.quick-paths');
  paletteToolbarCommand(summary,'All tools…','all',true);summary.title='Fallback index of every Palette Workshop tool';
  if(list)list.tabIndex=-1;
  paletteToolbarPopup(catalog);bar.querySelector('.pw-right').append(catalog);
}
let paletteManagementTab=0,paletteManagementSpecialistsOpen=false;
// Read-only facts about each embedded palette record, from the page's own data.
function paletteManagementRows(){
  const palettes=[...(data.palettes||[])].sort((a,b)=>Number(a.group)-Number(b.group)||Number(a.number)-Number(b.number)||Number(a.physicalIndex)-Number(b.physicalIndex));
  const keys=palettes.map(item=>JSON.stringify(item.colors||null));
  return palettes.map((item,at)=>{const same=palettes.filter((other,i)=>i!==at&&item.colors&&keys[i]===keys[at]),owner=item.linked&&Number.isInteger(item.ownerPhysicalIndex)?palettes.find(other=>other.physicalIndex===item.ownerPhysicalIndex):null;
    const table=owner?'Linked to '+owner.group+','+owner.number:item.linked?'Linked (owner unavailable)':'Independent';
    return{item,id:item.group+','+item.number,name:item.name||item.comment||'',table,same:same.map(other=>other.group+','+other.number)}});
}
let paletteUsers=null;
function paletteUsersText(physicalIndex){
  if(!paletteUsers)return 'Reading…';
  const entry=paletteUsers.find(item=>item.physicalIndex===physicalIndex);if(!entry||entry.error)return entry?.error||'Unknown';
  const parts=[];if(entry.directCount)parts.push(entry.directCount+' direct: '+entry.sprites.join(' · ')+(entry.directCount>entry.sprites.length?' …':''));if(entry.sharedCount)parts.push(entry.sharedCount+' through shared colors');
  return parts.join('; ')||'None';
}
function paletteManagementTable(tab){
  const rows=paletteManagementRows(),shown=tab===0?rows.filter(row=>row.same.length||row.item.linked):rows;
  const wrap=document.createElement('div');wrap.className='management-records';
  const note=document.createElement('p');note.className='muted';
  note.textContent=tab===0?shown.length+' of '+rows.length+' records are linked or have exactly matching RGBA tables. The SFF Viewer review confirms what can change.':rows.length+' palette records.';
  const table=document.createElement('table'),head=table.createTHead().insertRow();
  for(const text of ['Group, index','Palette','Stored table','Exact color matches','Indexed sprite users']){const cell=document.createElement('th');cell.textContent=text;head.append(cell)}
  const body=table.createTBody();
  for(const row of shown){const line=body.insertRow();for(const text of [row.id,row.name,row.table,row.same.join(' · ')||'None',paletteUsersText(row.item.physicalIndex)])line.insertCell().textContent=text}
  wrap.append(note,table);return wrap;
}
function placePaletteManagement(show){
  let area=sections.querySelector(':scope > .management-area');
  if(!show){area?.remove();return}
  if(area)return;
  area=document.createElement('section');area.className='management-area';area.setAttribute('aria-label','Palette management');
  const tabs=document.createElement('nav'),body=document.createElement('div'),status=document.createElement('p');
  const specialists=document.createElement('details'),summary=document.createElement('summary'),more=document.createElement('div');
  specialists.className='management-specialist';summary.textContent='Folder sync & catalog';more.className='management-specialist-buttons';
  specialists.open=paletteManagementSpecialistsOpen||paletteManagementTab>=3;
  specialists.ontoggle=()=>{if(specialists.isConnected)paletteManagementSpecialistsOpen=specialists.open};
  specialists.onkeydown=event=>{
    if(event.key!=='Escape'||!specialists.open)return;
    event.preventDefault();event.stopPropagation();specialists.open=false;summary.focus();
  };
  specialists.append(summary,more);
  tabs.className='management-tabs';tabs.setAttribute('aria-label','Palette management tasks');body.className='management-body';status.className='management-status';status.setAttribute('role','status');
  const draw=area.drawManagement=()=>{
    tabs.querySelectorAll('[data-management-tab]').forEach(button=>button.setAttribute('aria-pressed',String(Number(button.dataset.managementTab)===paletteManagementTab)));
    if(paletteManagementTab>=3)summary.setAttribute('aria-description','Current task: '+paletteManagementTasks[paletteManagementTab].title);
    else summary.removeAttribute('aria-description');
    const group=paletteManagementTasks[paletteManagementTab],help=document.createElement('p'),actions=document.createElement('div');
    help.className='muted';help.textContent=group.help;actions.className='actions';
    for(const task of group.tasks){const button=document.createElement('button');button.type='button';button.dataset.managementTask=task.id;button.textContent=task.label;button.onclick=()=>post('paletteManagement',{task:task.id,marks:[...paletteMarks]});actions.append(button)}
    body.textContent='';body.append(help,actions,paletteManagementTable(paletteManagementTab));
  };
  paletteManagementTasks.forEach((group,at)=>{
    const button=document.createElement('button');button.type='button';button.textContent=group.title;
    button.dataset.managementTab=String(at);
    button.onclick=()=>{paletteManagementTab=at;status.textContent='';draw()};
    (at<3?tabs:more).append(button);
  });
  tabs.append(specialists);
  const back=document.createElement('button');back.type='button';back.textContent='Back to colors';back.onclick=()=>setPaletteRoute('editing');
  const title=document.createElement('h3'),heading=document.createElement('div');title.textContent='Palette management';heading.className='management-heading';tabs.append(back);heading.append(title,tabs);
  area.append(heading,paletteMarkControls(),body,status);draw();drawPaletteMarks();paletteUsers=null;post('paletteManagement',{task:'users'});
  sections.querySelector('.palette-desk').before(area);
}
addEventListener('message',event=>{if(event.data?.type==='paletteManagementStatus'&&event.data.users){paletteUsers=event.data.users;sections.querySelector(':scope > .management-area')?.drawManagement();return}
  if(event.data?.type!=='paletteManagementStatus')return;const status=sections.querySelector('.management-status');if(status)status.textContent=String(event.data.message||'')});
function placePaletteRoute(){
  const bar=paletteRouteChrome();if(!bar)return;
  const spec=paletteRouteSpec(paletteRoute)||paletteRouteSpec('workflows'),group=spec.groups?(spec.groups.find(item=>item.id===paletteRouteGroup)||spec.groups[0]):null;
  document.body.dataset.paletteRoute=paletteRoute;document.body.dataset.paletteGroup=group?.id||'';
  for(const button of bar.querySelectorAll('[data-route]'))button.setAttribute('aria-pressed',String(button.dataset.route===paletteRoute));
  drawPaletteToolMenu(bar.querySelector('.pw-tools'));adoptPaletteCatalog(bar);
  bar.querySelector('[data-palette-manage]').setAttribute('aria-pressed',String(paletteRoute==='editing'&&paletteRouteGroup==='management'));
  refreshPaletteLinks();paletteToolbarStop(bar);
  const links=sections.querySelector(':scope > .route-links');links.textContent='';links.hidden=true;
  const desk=sections.querySelector('.palette-desk'),panel=sections.querySelector('.workflow-panel'),store=sections.querySelector('.section-store');
  const managing=paletteRoute==='editing'&&paletteRouteGroup==='management';
  if(managing)document.body.dataset.paletteGroup='management';
  placePaletteManagement(managing);
  if(spec.guided||group?.workflow)return;
  for(const item of sectionNodes.values())store.append(item);
  panel.textContent='';panel.removeAttribute('role');panel.removeAttribute('aria-labelledby');
  const wanted=managing?['embedded']:spec.desk||[];desk.hidden=!wanted.length;
  for(const id of ['embedded','live-edit']){const item=desk.querySelector(':scope > [data-section="'+id+'"]');if(!item)continue;item.hidden=!wanted.includes(id);if(!item.hidden){item.open=paletteDeskFolds?.open(paletteRoute,id)??true;desk.append(item)}}
  const shown=group?.sections||spec.sections||[];
  shown.forEach((id,index)=>{const item=sectionNodes.get(id);if(!item)return;item.open=sectionDisclosureState.has(id)?sectionDisclosureState.get(id):index===0;panel.append(item)});
  if(shown.includes('palette-family'))renderFamily();
}
function showPaletteDeskSections(){for(const item of sections.querySelectorAll('.palette-desk > details'))item.hidden=false}
// The chosen route and group live in the panel's existing webview state next to its other saved fields, owned by the target
// character file. Restoring is for the plain editing context only: an explicit section deep link, a guided origin, the template
// companion and any malformed, stale or foreign saved value use the context default instead.
function paletteRouteSave(){
  if(data.templateCompanion||!paletteRoute)return;
  const owner=String(session.target?.filename||'');if(!owner)return;
  try{const saved=vscode.getState(),base=saved&&typeof saved==='object'&&!Array.isArray(saved)?saved:{};vscode.setState({...base,paletteRoute:{owner,route:paletteRoute,group:paletteRouteGroup}})}catch{}
}
function paletteRestoredRoute(context){
  if(context?.kind==='existing-sff'&&Object.hasOwn(paletteWorkshopTasks,data.workshopTask))return paletteWorkshopTasks[data.workshopTask];
  const initial={route:paletteInitialRoute(context),group:''};
  if(data.templateCompanion||context?.kind!=='existing-sff'||(context.section&&context.section!=='embedded')||initial.route!=='editing')return initial;
  let saved;try{saved=vscode.getState()?.paletteRoute}catch{}
  if(!saved||typeof saved!=='object'||Array.isArray(saved))return initial;
  const owner=String(session.target?.filename||''),{route,group=''}=saved;
  if(!owner||saved.owner!==owner||typeof route!=='string'||typeof group!=='string')return initial;
  const spec=paletteRouteSpec(route);if(!spec||spec.guided)return initial;
  if(group){const item=spec.groups?.find(entry=>entry.id===group);if(!item||item.workflow)return initial}
  return{route,group};
}
function setPaletteRoute(id,groupId=''){
  const spec=paletteRouteSpec(id);if(!spec)return;
  paletteRoute=id;paletteRouteGroup=groupId||(spec.groups?spec.groups[0].id:'');
  const group=spec.groups?.find(item=>item.id===paletteRouteGroup);
  if(spec.guided||group?.workflow){
    paletteRouteApplying=true;
    try{showPaletteDeskSections();if(group?.workflow){activeMode=group.workflow;activeStep='';activeTier=workflowModes[group.workflow].tier;chooseExperience(activeTier)}else chooseExperience(activeTier||'standard')}finally{paletteRouteApplying=false}
  }
  placePaletteRoute();paletteRouteSave();
}
globalThis.revealPaletteSection=id=>{if(!paletteRoute||paletteRoute==='workflows')return;const place=paletteRouteForSection(id,paletteRoute);if(!place)return;if(place.route!==paletteRoute||(place.group&&place.group!==paletteRouteGroup))setPaletteRoute(place.route,place.group);const item=sections.querySelector('[data-section="'+id+'"]');if(item){item.open=true;item.scrollIntoView({block:'nearest'})}};
// Any retained entry point that picks a guided workflow leaves the task route.
const routedChooseExperience=chooseExperience;
chooseExperience=tier=>{const hosted=paletteTools.find(item=>item.id===paletteRoute)?.groups?.find(item=>item.id===paletteRouteGroup)?.workflow;if(!paletteRouteApplying&&paletteRoute&&hosted!==activeMode){paletteRoute='workflows';paletteRouteGroup='';showPaletteDeskSections()}routedChooseExperience(tier);if(!paletteRouteApplying&&paletteRoute)placePaletteRoute()};
const taskRouteShowWorkflow=showWorkflow;
showWorkflow=()=>{taskRouteShowWorkflow();if(paletteRoute&&paletteRoute!=='workflows')placePaletteRoute()};
const taskRouteArrange=arrangeWorkspace;
arrangeWorkspace=()=>{paletteRoute='';taskRouteArrange();if(data.templateCompanion||!sections.querySelector(':scope > .palette-desk'))return;{const place=paletteRestoredRoute(session.context);setPaletteRoute(place.route,place.group)}};
addEventListener('message',event=>{
  const message=event.data;
  if(message?.type!=='paletteWorkshopTask'||session.context.kind!=='existing-sff'||message.sessionId!==session.sessionId||
    message.revision!==session.revision||!Object.hasOwn(paletteWorkshopTasks,message.task))return;
  const task=paletteWorkshopTasks[message.task];
  setPaletteRoute(task.route,task.group);
});
`;
}

module.exports = { ROUTES, TOOLS, WORKSHOP_TASKS, initialRoute, routeForSection, styles, clientScript };
