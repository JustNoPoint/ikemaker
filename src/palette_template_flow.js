'use strict';
/*
 * Make / edit template: six steps, each with only its own controls, and Palette only as its own short route.
 * Index Image and Create Visual Swatches are one step, Build indexed template: the canvas, the named groups and the exact index table show the
 * same draft. Registration and synchronization are the separate Palette family & image sync tool.
 * The step ids stay the ones host messages use. An old id still arriving ("visual", "sync") leads to where that work now is.
 * clientScript() runs in the page's own script and uses its names.
 */
function clientScript() {
  return `
const templateFlowSets=(()=>{
  const old=workflowModes.template.steps,step=(from,label,guide,sections)=>({...old[from],label,guide,sections});
  const build=['sources-preflight','plan-build','topology-layout','organize'],save=['sources-preflight','integrity','advanced-export'];
  const full={
    source:step('source','1 Choose images',old.source.guide,['sources-preflight']),
    colors:step('colors','2 Review colors',old.colors.guide,old.colors.sections),
    image:step('image','3 Arrange canvas',old.image.guide,['sources-preflight']),
    reviewImage:step('reviewImage','4 Review image',old.reviewImage.guide,['sources-preflight','integrity']),
    index:step('index','5 Build indexed template','Canvas, named groups and the 16 by 16 index table show one draft. Move a color or a group in any of them and the others follow. Index 0 stays the transparent color. An existing palette can guide the order. Changing the order asks for the image approval again.',build),
    finish:step('finish','6 Review & save',old.finish.guide,save)};
  const palette={
    source:full.source,colors:full.colors,
    index:step('index','3 Build palette','Put the kept colors in named groups and exact slots. Index 0 stays the transparent color. No image is needed.',build),
    finish:step('finish','4 Review & save','Save the palette with its indexed images, add them to the current SFF, or save a new SFF candidate. Only copies are written.',save)};
  return{full,palette};
})();
const templatePaletteOnly=()=>templateWorkspaceMode==='palette'||Boolean(session.context?.kind==='collective-source'&&session.organizer?.templatePaletteOnly);
function templateFlowReady(){
  const set=templatePaletteOnly()?templateFlowSets.palette:templateFlowSets.full;
  // An SFF that is open on its own has no images yet, so its family review stays beside the build step as before.
  for(const id of ['index','finish'])set[id].sections=[...(session.context?.kind==='existing-sff'?['palette-family']:[]),...set[id].sections.filter(name=>name!=='palette-family')];
  workflowModes.template.steps=set;
  if(activeMode==='template'){if(activeStep==='visual'||activeStep==='swatches')activeStep='index';else if(activeStep==='sync')activeStep='index';else if(set===templateFlowSets.palette&&['image','reviewImage'].includes(activeStep))activeStep='index'}
  return set;
}
templateFlowReady();
const templateFlowQuickPaths=quickPaths;
quickPaths=(mode,step)=>{
  if(mode!=='template'||!['index','colors','finish','image','reviewImage'].includes(step))return templateFlowQuickPaths(mode,step);
  if(step==='index')return[...(templateLayout?[]:[{label:'Load existing palette…',hint:'Optional. An ACT or indexed PNG guides the index order.',action:'post:templateLoadPalette'}]),
    ...(templatePaletteOnly()?[]:[{label:'Swatch rows and names…',hint:'Choose the colors in each row and their exact order in the indexed template.',action:'post:familyAttachTemplate'}]),
    {label:'Palette family & image sync',hint:'Optional, a separate tool: register the template and keep palette images in step.',action:'step:sync'}];
  if(step==='colors')return[...templateFlowQuickPaths(mode,step).filter(item=>item.action!=='step:colors'),{label:'Image cleanup',hint:'Remove or replace colors in reviewed copies. The selected originals remain unchanged.',action:'step:cleanup'}];
  return templateFlowQuickPaths(mode,step);
};
const templateFlowActivate=activateWorkflowStep;
activateWorkflowStep=(step,...rest)=>{
  if(activeMode==='template'&&(step==='sync'||step==='cleanup')){setPaletteRoute('images',step==='sync'?'family':'clean');if(step==='cleanup')activateWorkflowStep('edit');return}
  templateFlowActivate(activeMode==='template'&&step==='visual'?'index':step,...rest);
};
// What each step has so far. "done" is only said of what the session itself shows.
function templateStepFacts(){
  const images=session.context?.kind==='collective-source'?(session.sources||[]).length:0,layout=images?templateLayout:null,swatches=layout?.swatches,placed=(layout?.items||[]).filter(item=>!String(item.imageId||'').startsWith('ikemaker:')).length;
  const colors=images&&collectiveContact?.inventoryHash===collectiveContactKey()?collectiveContact.colors.length:null,total=swatches?.retainedColorCount,set=swatches?.assignedColorCount;
  const finalized=session.organizer?.templateFinalizedOutput,approved=Boolean(layout&&finalized&&finalized.workingLayoutHash===layout.layoutHash),cover=Number.isInteger(total)?set+'/'+total:'';
  return{
    source:{state:images?'done':'todo',text:images?images.toLocaleString('en'):''},
    colors:{state:!images?'todo':images&&contactGateReady()?'done':'wait',text:colors===null?'':String(colors)},
    image:{state:placed?'done':'todo',text:placed?String(placed):''},
    reviewImage:{state:approved?'done':placed?'wait':'todo',text:cover},
    index:{state:!swatches?'todo':swatches.complete&&(approved||templatePaletteOnly())?'done':'wait',text:cover},
    finish:{state:'todo',text:''}};
}
const contactGateReady=()=>Boolean(renderedContactModel?.gate?.ready);
const TEMPLATE_STATE={done:'done',wait:'needs attention',todo:'not started'};
function drawTemplateStepFacts(){
  const tabs=sections.querySelector('.tpl-steps .step-tabs');if(!tabs||activeMode!=='template')return;
  const facts=templateStepFacts(),steps=workflowModes.template.steps;
  for(const tab of tabs.querySelectorAll('.step-tab')){
    const fact=facts[tab.dataset.step],step=steps[tab.dataset.step];if(!fact||!step)continue;
    const name=step.label+(fact.text?', '+fact.text:'')+', '+TEMPLATE_STATE[fact.state];
    if(tab.getAttribute('aria-label')===name)continue;
    tab.dataset.state=fact.state;tab.title=name;tab.setAttribute('aria-label',name);
    const dot=document.createElement('i'),text=document.createElement('span'),count=document.createElement('small');
    const split=step.label.indexOf(' ');
    dot.setAttribute('aria-hidden','true');dot.textContent=step.label.slice(0,split);
    text.textContent=step.label.slice(split+1);count.textContent=fact.text;tab.replaceChildren(dot,text,...(fact.text?[count]:[]));
  }
}
// Another tool of Images & Templates, or another page of the Workshop, is a visit: Make / edit template opens again on the step it was left on.
let templateStepKept='';
const templateFlowRoute=setPaletteRoute;
setPaletteRoute=(route,group,...rest)=>{
  const inside=()=>paletteRoute==='images'&&document.body.dataset.paletteGroup==='template'&&activeMode==='template',owner=()=>String(session.sessionId||'');
  if(inside())templateStepKept=owner()+'|'+activeStep;
  const result=templateFlowRoute(route,group,...rest),[id,step]=templateStepKept.split('|');
  if(inside()&&id===owner()&&workflowModes.template.steps[step]&&activeStep!==step)activateWorkflowStep(step);
  return result;
};
const templateFlowShow=showWorkflow;
showWorkflow=()=>{
  templateFlowReady();
  templateFlowShow();
  if(activeMode==='template'){
    const line=sections.querySelector('.tpl-steps'),tabs=line?.querySelector('.step-tabs');
    if(line&&tabs){
      const load=document.createElement('button');
      load.type='button';load.dataset.tpFor='loadImageSession';
      load.title='Load image session JSON…';load.setAttribute('aria-label',load.title);
      const caption=document.createElement('span'),icon=document.createElement('span');
      caption.textContent='Load session…';icon.textContent='↑';icon.className='tpl-load-icon';
      icon.setAttribute('aria-hidden','true');
      load.append(caption,icon);
      load.onclick=()=>document.getElementById('loadImageSession')?.click();
      line.prepend(load);
      // Palette only starts, continues or leaves its own route. The template image and its groups are kept beside it.
      const only=document.createElement('details'),on=templatePaletteOnly(),images=session.context?.kind==='collective-source',zero=session.collective?.cleanupFillColorId||session.organizer?.templateDisplay?.backgroundColorId;
      const why=!images?'Choose images first.':!zero?'Assign the transparent color in step 2 first. It becomes index 0.':'',kept=session.organizer?.templatePaletteKept;
      only.className='tpl-only';only.id='templatePaletteOnlyRoute';only.dataset.on=String(on);only.innerHTML='<summary></summary><div role="group" aria-label="Palette only"></div>';
      const head=only.firstChild,menu=only.lastChild;head.textContent=on?'Palette only':'Palette only…';head.title=why||(on?'Palette only is on. It builds a palette without a template image.':'Build a palette from the kept colors, without a template image.');
      const add=(text,title,run)=>{const button=document.createElement('button');button.type='button';button.textContent=text;button.title=title;button.disabled=Boolean(why);button.onclick=()=>{only.open=false;run()};menu.append(button)};
      if(on){
        add('Back to the template image','Keeps this palette and returns to the canvas and groups as they were.',()=>post('templateLeavePaletteOnly'));
        add('Sort all colors light to dark','Replaces the groups of this palette with one group of all kept colors.',()=>post('templateStartPaletteOnly',{mode:'quick'}));
      }else{
        if(kept)add('Continue the kept palette','Opens the palette you built before.',()=>post('templateStartPaletteOnly',{mode:'kept'}));
        add('Arrange the colors myself','Opens the groups and the index table without a template image.',()=>post('templateStartPaletteOnly',{mode:'manual'}));
        add('Quick palette, light to dark','One palette with index 0 protected and every kept color sorted light to dark.',()=>post('templateStartPaletteOnly',{mode:'quick'}));
      }
      if(why){const note=document.createElement('p');note.textContent=why;menu.append(note)}
      only.onkeydown=event=>{if(event.key==='Escape'&&only.open){event.stopPropagation();only.open=false;head.focus()}};
      only.addEventListener('focusout',event=>{if(event.relatedTarget&&!only.contains(event.relatedTarget))only.open=false});
      tabs.before(only);
    }
    drawTemplateStepFacts();
  }
  globalThis.refreshWorkshopPanes?.();
};
const templateFlowNotes=refreshTemplateFlowStatus;
refreshTemplateFlowStatus=()=>{templateFlowNotes();drawTemplateStepFacts()};
addEventListener('message',event=>{if(event.data?.type!=='paletteTemplatePaletteOnlyLeft')return;session=event.data.session||session;templateWorkspaceMode='canvas';templateCanvasRevealPending=false;activeMode='template';activeStep=event.data.hasImage?'index':'image';showWorkflow();if(collectiveContact)renderContact(collectiveContact)});
// The canvas came back from its own window: the step shows its panes again.
addEventListener('message',event=>{if(event.data?.type==='paletteTemplateCompanionVisibility')setTimeout(()=>{if(event.data.visible!==true&&!canvasIsFloated()&&activeMode==='template'&&templateLayout&&canvasStep(activeStep)&&templateWorkspaceMode==='sources'&&collectiveContact){templateWorkspaceMode=templatePaletteOnly()?'palette':'canvas';renderContact(collectiveContact)}globalThis.refreshWorkshopPanes?.()})});
addEventListener('message',event=>{if(/^palette(Template|Collective|WorkspaceSession)/.test(event.data?.type||''))setTimeout(drawTemplateStepFacts)});
`;
}

function styles() {
  const line = '#sections .tpl-steps';
  return [
    line + '{flex-wrap:wrap;gap:4px}',
    line + '>.step-tabs{min-width:min(100%,270px)}',
    line + ' .step-tab{display:inline-flex!important;align-items:center;justify-content:center;gap:5px;flex:1 1 0;min-width:32px;padding-inline:5px!important;border:1px solid var(--vscode-panel-border,GrayText);background:var(--vscode-button-secondaryBackground,ButtonFace);color:var(--vscode-button-secondaryForeground,ButtonText);background-image:linear-gradient(#ffffff21,#00000012);box-shadow:inset 0 1px #ffffff29,0 1px 2px #0006}',
    line + ' .step-tab:not([aria-selected=true]):hover{background-color:var(--vscode-button-secondaryHoverBackground,ButtonFace)}',
    line + ' .step-tab[aria-selected=true]{flex-shrink:1;background:var(--vscode-editor-background,Canvas);color:var(--vscode-editor-foreground,CanvasText);box-shadow:inset 0 -2px var(--vscode-focusBorder,Highlight),inset 0 1px 3px #0005!important}',
    line + ' .step-tab>span{min-width:0;overflow:hidden;text-overflow:ellipsis}',
    line + ' .step-tab>small{font-size:11px;font-weight:400;opacity:.85}',
    line + ' .step-tab>i{display:inline-grid;place-items:center;flex:none;box-sizing:border-box;width:15px;height:15px;border-radius:50%;background:#fff;color:#494949;font:600 11px/15px var(--vscode-font-family,sans-serif)}',
    line + ' .step-tab[data-state=done]>i{box-shadow:0 0 0 1px var(--vscode-testing-iconPassed,#73c991)}',
    line + ' .step-tab[data-state=wait]>i{box-shadow:0 0 0 1px var(--vscode-editorWarning-foreground,#cca700)}',
    '@media(min-width:741px) and (max-width:1150px){' + line + '>.step-tabs{order:1;flex-basis:100%;flex-wrap:wrap}' + line + ' .step-tab{flex:1 0 auto}' + line + '>#flowNext{margin-left:auto}}',
    '@media(max-width:740px){' + line + '>.step-tabs{order:1;flex-basis:100%}' + line + ' .step-tab:not([aria-selected=true])>span{display:none}' + line + ' .step-tab[aria-selected=true]{flex-grow:3}}',
    '@media(max-width:360px){' + line + '>.step-tabs{flex-wrap:wrap}' + line + ' .step-tab[aria-selected=true]>span{display:none}}',
    line + ' .tpl-load-icon{display:none}',
    'html[data-ikm-action-labels="icons"] ' + line + ' [data-tp-for=loadImageSession]>span:first-child{display:none}',
    'html[data-ikm-action-labels="icons"] ' + line + ' .tpl-load-icon{display:inline;font-size:16px}',
    line + ' .tpl-only{position:relative;flex:none;margin:0;padding:0;border:0;background:none}',
    line + ' .tpl-only>summary{list-style:none;display:inline-flex;align-items:center;box-sizing:border-box;height:26px;margin:0;padding:0 8px;border:1px solid var(--vscode-button-border,var(--vscode-contrastBorder,GrayText));cursor:pointer;white-space:nowrap;font-weight:400;font-size:inherit;background:transparent;color:inherit}',
    line + ' .tpl-only[data-on=true]>summary{box-shadow:inset 0 -3px 0 var(--vscode-focusBorder,Highlight);font-weight:600}',
    line + ' .tpl-only>div{position:absolute;z-index:60;top:100%;left:0;display:grid;gap:2px;min-width:230px;padding:4px;border:1px solid var(--vscode-widget-border,var(--vscode-contrastBorder,GrayText));background:var(--vscode-editorWidget-background,Canvas);color:var(--vscode-editorWidget-foreground,CanvasText)}',
    line + ' .tpl-only>div>button{text-align:left}',
    line + ' .tpl-only p{margin:2px 4px;max-width:260px}',
    '@media(max-width:1100px){' + line + ' .step-tab>small{display:none}}',
    '@media(forced-colors:active){' + line + ' .step-tab>i{forced-color-adjust:none;background:CanvasText;color:Canvas}}'
  ].join('\n');
}

module.exports = { clientScript, styles };
