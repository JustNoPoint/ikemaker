'use strict';

// Turning a page of the image gallery changes the thumbnails and their page buttons only. The canvas, the drawers, the steps
// and the reference strip stay as they are, with their scroll, focus, selection and drafts. Anything else that differs in
// the host's answer (filter, colors, cleanup, another image set) still draws the whole image view.
const clientScript = () => String.raw`
const CONTACT_PAGE_KEYS=new Set(['type','page','images','currentPreview','pageRequestId','pageGeneration','filterRequestId','filterGeneration','filterIntent','navigationRequestId','_ikemakerContactAccepted']);
const contactPageShape=model=>JSON.stringify(Object.keys(model).filter(key=>!CONTACT_PAGE_KEYS.has(key)).sort().map(key=>[key,model[key]]))+'|'+String(model.currentPreview?.imageId||'');
function turnContactPage(next){
 const model=renderedContactModel,host=document.getElementById('contact'),grid=host?.querySelector('div.contact');
 if(!next?.pageRequestId||next===model||!model||!grid||!redressContactArticles||contactPageInteraction.pending||contactFilterInteraction.pending||contactInteraction.applyBusy||
  !host.querySelector('.contact-pager-above')||contactPageShape(model)!==contactPageShape(next))return false;
 galleryState.depart();
 // Every control of the view reads this one model, so none of them can still speak for the earlier page.
 Object.assign(model,next);collectiveContact=model;
 const drawn=document.createElement('template');drawn.innerHTML=contactArticles(model);
 grid.replaceChildren(drawn.content);grid.scrollTop=0;grid.scrollLeft=0;
 const list=host.querySelector('[data-contact-list]');if(list)list.innerHTML=contactListRows(model);
 bindContactChoices(grid,model);redressContactArticles();syncContactPagers();
 const heading=[...host.querySelectorAll('h3')].find(item=>item.textContent.startsWith('2. Sprites'))?.firstChild;
 if(heading?.nodeType===3)heading.textContent=heading.textContent.replace(/page \d+ of \d+ · \d+ shown/,'page '+(model.page+1)+' of '+model.pageCount+' · '+model.images.length+' shown');
 const status=document.getElementById('collectiveStatus');if(status)status.textContent=contactStatusText(model);
 bankHighlight.refresh(session);syncIncludeBoxes();if(templateLayout)refreshTemplatePaletteFocus();
 const desk=host.querySelector('.pw-template-desk');
 if(desk){galleryState.attach(desk,model);templateDrawers(desk,model.inventoryHash);globalThis.refreshWorkshopPanes?.()}
 return true;
}
addEventListener('message',event=>{
 const pending=contactPageInteraction.pending;
 if(event.data?.type!=='paletteCollectivePageFailed'||!pending||event.data.pageRequestId!==pending.pageRequestId)return;
 contactPageInteraction.pending=null;collectiveContactRequestKey='';
 syncContactPagers('Page '+(pending.page+1)+' was not loaded. '+String(event.data.reason||''));
});
`;
module.exports = { clientScript };
