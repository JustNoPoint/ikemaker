'use strict';

// Images opened from an SFF take the SFF's place in this Workshop. Choosing Palette Editing, Palette Layout or Color
// Separation then goes back to the SFF first and keeps the images as a draft; Images & Templates opens that same draft
// again on the step and page it was left on. The host decides both ways with its own checks. When it cannot go, the page
// shows where the images are and a button, never an empty screen.
const clientScript = () => String.raw`
const MODE_ROUTES=new Set(['editing','layout','cs']),MODE_WAIT=6000;
let modeVisit=null,modeGoing=null,modeWaitTimer=0,modeKind=session.context.kind;
const modeRoute=setPaletteRoute,imageGroup=()=>session.context.origin?.surface==='palette-image-clean-inline'?'clean':'template';
function drawParkedMode(){
 const name=parkedSffName(),parked=Boolean(name)&&MODE_ROUTES.has(paletteRoute);
 let place=sections.querySelector(':scope > .parked-mode');
 document.body.toggleAttribute('data-palette-parked',parked);
 if(!parked){place?.remove();return}
 if(!place){place=document.createElement('section');place.className='parked-mode';place.setAttribute('aria-label','Images open in place of the SFF');const bar=sections.querySelector(':scope > .route-bar');if(bar)bar.after(place);else sections.prepend(place)}
 const body=sections.querySelector('[data-body="live-edit"]');
 if(!place.firstChild||body?.querySelector('#parkedSffReturn')){const said=place.querySelector('#parkedSffStatus')?.textContent||'';renderParkedSff(place,name);place.querySelector('#parkedSffStatus').textContent=said}
 // One set of these controls, without the palette tools that need an SFF.
 body?.replaceChildren();
 const back=place.querySelector('#parkedSffReturn');if(back)back.onclick=()=>goSffMode(paletteRoute,paletteRouteGroup,name);
}
const parkedModeLive=renderLive;renderLive=()=>{parkedModeLive();drawParkedMode()};
function markMode(route){for(const button of sections.querySelectorAll('.route-bar [data-route]')){const going=Boolean(modeGoing)&&button.dataset.route===route;button.toggleAttribute('data-mode-going',going);if(going)button.setAttribute('aria-busy','true');else button.removeAttribute('aria-busy')}}
function stopMode(reason=''){
 const going=modeGoing;modeGoing=null;clearTimeout(modeWaitTimer);markMode('');if(!going)return;
 modeRoute(going.route,going.group);drawParkedMode();
 const status=sections.querySelector('.parked-mode #parkedSffStatus');
 if(status){status.textContent=reason;sections.querySelector('.parked-mode #parkedSffReturn')?.focus({preventScroll:true})}
 else if(reason){const note=sections.querySelector('.workflow-panel .tpl-choices,.workflow-panel');if(note){const line=document.createElement('p');line.className='mode-note';line.setAttribute('role','status');line.textContent=reason;sections.querySelector('.mode-note')?.remove();note.before(line)}}
}
// A step that is still being saved ends by itself; only a choice that is the user's keeps the images open.
function startMode(going,free,run,why){
 modeGoing=going;markMode(going.route);clearTimeout(modeWaitTimer);const until=performance.now()+2500;
 const step=()=>{if(modeGoing!==going)return;if(free()){going.sent=true;run();modeWaitTimer=setTimeout(()=>{if(modeGoing===going)stopMode(going.slow)},MODE_WAIT)}else if(performance.now()>until)stopMode(why());else modeWaitTimer=setTimeout(step,60)};step();
}
function goSffMode(route,group,name){
 const draft=templateSwatchDraft,inside=activeMode===imageGroup();
 startMode({to:'sff',route,group,slow:name+' did not open yet. Your images are still here.'},()=>globalThis.ikemenPaletteTaskCanOpen()&&!contactPageInteraction.pending&&!contactFilterInteraction.pending,()=>{
  modeVisit={sessionId:session.sessionId,group:imageGroup(),step:inside?activeStep:modeVisit?.sessionId===session.sessionId?modeVisit.step:'',page:renderedContactModel?.page||0,image:templateSelectedImageId,draft:templateSwatchDraft||draft,colors:templatePaletteSelectedColorIds.slice(),kept:imageDraftKept()};
  post('templateReturnToTarget',{sessionId:session.sessionId,visit:true});
 },()=>'Finish or cancel the current image task first. Your images are still open.');
}
function goImages(group){
 const find=()=>imageDrafts.find(item=>item.sessionId===modeVisit?.sessionId);
 startMode({to:'images',route:'images',group,slow:'The images did not open. Resume them under Choose images.'},()=>Boolean(find())&&globalThis.ikemenPaletteTaskCanOpen(),()=>{
  const item=find();if(!item.available){stopMode('This image draft was replaced elsewhere.');return}
  post('templateResumeDraft',{token:item.token,sessionId:item.sessionId,revision:item.revision,targetSessionId:session.sessionId,page:modeVisit.page,visit:true});
 },()=>find()?'Finish or cancel the open sprite edit first. Then resume the images under Choose images.':'The images are no longer listed for this SFF.');
}
// One mode at a time; a newer choice replaces the one on its way as long as the page has not turned.
setPaletteRoute=(route,group='',...rest)=>{
 const parked=parkedSffName();sections.querySelector('.mode-note')?.remove();
 if(modeGoing?.sent){if(modeGoing.to==='sff'&&MODE_ROUTES.has(route)){Object.assign(modeGoing,{route,group});markMode(route);return}modeGoing.next=[route,group];return}
 if(modeGoing){modeGoing=null;clearTimeout(modeWaitTimer);markMode('')}
 if(parked&&MODE_ROUTES.has(route)&&!paletteRouteApplying&&imageDraftKept()){goSffMode(route,group,parked);return}
 if(parked&&route==='images'&&!group)group=imageGroup();
 if(!parked&&route==='images'&&modeVisit?.kept&&session.context.kind==='existing-sff'&&!parkedBank&&(!group||group===modeVisit.group)){goImages(modeVisit.group);return}
 const result=modeRoute(route,group,...rest);drawParkedMode();return result;
};
addEventListener('message',event=>{
 const message=event.data;
 if(message?.type==='paletteModeVisitFailed'){if(modeGoing)stopMode(String(message.reason||'The Workshop could not change now.'));return}
 // The window was asked for one mode of its SFF while images stand in the SFF's place.
 if(message?.type==='paletteWorkshopTask'&&parkedSffName()&&Object.hasOwn(paletteWorkshopTasks,message.task)){const task=paletteWorkshopTasks[message.task];setPaletteRoute(task.route,task.group);return}
 if(message?.type==='paletteWorkspaceSession'&&modeVisit&&message.session?.sessionId===modeVisit.sessionId&&message.session.context?.kind==='collective-source'&&session.context.kind==='existing-sff'){
  modeVisit.back=true;if(modeVisit.draft)templateSwatchDraft=modeVisit.draft;templatePaletteSelectedColorIds=modeVisit.colors.slice();
 }
});
// Registered after the page's own listeners: the session is drawn, then the mode is shown, in one go.
const modeVisitArrived=event=>{
 const message=event.data;
 if(message?.type==='paletteWorkspaceSession'){
  const going=modeGoing,arrived=going?.sent&&(going.to==='sff'?session.context.kind==='existing-sff':session.context.kind!=='existing-sff');
  if(arrived){modeGoing=null;clearTimeout(modeWaitTimer);markMode('');modeRoute(going.route,going.group);drawParkedMode();if(going.next)setPaletteRoute(...going.next)}
  else drawParkedMode();
  // Return, pressed by hand, leaves the images: they then wait under Choose images and are not opened again unasked.
  if(!arrived&&modeKind!=='existing-sff'&&session.context.kind==='existing-sff')modeVisit=null;
  modeKind=session.context.kind;
  if(session.context.kind==='collective-source'&&modeVisit&&session.sessionId!==modeVisit.sessionId)modeVisit=null;
 }
 if(message?.type==='paletteCollectiveContact'&&modeVisit?.back&&message._ikemakerContactAccepted!==false&&session.sessionId===modeVisit.sessionId){
  const visit=modeVisit;visit.back=false;
  if(visit.image)templateSelectedImageId=visit.image;
  if(paletteRoute==='images'&&activeMode===visit.group&&visit.step&&workflowModes[visit.group].steps[visit.step]&&activeStep!==visit.step)activateWorkflowStep(visit.step);
 }
};
`;
const lateScript = () => `addEventListener('message',modeVisitArrived);`;
const styles = () => `
.parked-mode{margin:10px 0;padding:10px 12px;max-width:640px;border:1px solid var(--vscode-panel-border,GrayText);background:var(--vscode-editorWidget-background,Canvas)}
.parked-mode p{margin:0 0 8px}
.parked-mode button{width:auto}
body[data-palette-parked] #sections#sections#sections>:is(.palette-desk,.workflow-panel){display:none!important}
.route-bar .pw-cmd[data-mode-going]{outline:1px dashed var(--vscode-focusBorder,Highlight);outline-offset:-2px;cursor:progress}
.mode-note{margin:4px 0;padding:4px 8px;border-left:3px solid var(--vscode-focusBorder,Highlight)}
`;
module.exports = { clientScript, lateScript, styles };
