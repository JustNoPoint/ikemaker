'use strict';

exports.tools = function (art) {
  const btn = (id, key, cap, label, title, off) =>
    `<button type="button" id="${id}" class="ikm-oa-btn"${off ? ' disabled' : ''} aria-label="${label}" title="${title}">` +
    `<svg class="ikm-oa-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${art[key]}</svg>` +
    `<span class="ikm-oa-cap">${cap}</span></button>`;
  return '<span class="ikm-oa" role="group" aria-label="Controller actions">' +
    btn('outlineNew', 'New animation', 'New\u2026',
      'New controller at caret',
      'Choose a controller to insert at the caret', false) +
    btn('outlineEdit', 'Edit AIR source', 'Edit',
      'Edit selected controller',
      'Select this controller in the live source', true) +
    btn('outlineDelete', 'Delete animations', 'Delete\u2026',
      'Delete selected controller',
      'Preview removal of this controller from the live source', true) +
    '</span>';
};

exports.style = `
.ikm-oa{display:inline-flex;flex-wrap:wrap;align-items:center;gap:3px;max-width:100%;font:inherit;color:inherit}
#outlineEntryTools .ikm-oa-btn{box-sizing:border-box;display:inline-flex;align-items:center;gap:4px;flex:0 1 auto;min-width:0;margin:0;padding:2px 3px!important;font:inherit;line-height:1.2;white-space:nowrap;color:inherit;background:transparent;border:1px solid currentColor;border-radius:3px;cursor:pointer}
.ikm-oa-btn:disabled{opacity:.5;cursor:default}
.ikm-oa-btn:focus-visible{outline:2px solid currentColor;outline-offset:1px}
.ikm-oa-ico{display:none;width:18px;height:18px;flex:none;fill:currentColor}
html[data-ikm-action-labels="icons"] .ikm-oa .ikm-oa-ico{display:block}
html[data-ikm-action-labels="icons"] .ikm-oa .ikm-oa-cap{display:none}
html[data-ikm-action-labels="named"] .ikm-oa .ikm-oa-ico{display:none}
@media (forced-colors:active){
  html[data-ikm-action-labels="icons"] .ikm-oa .ikm-oa-ico{display:none}
  html[data-ikm-action-labels="icons"] .ikm-oa .ikm-oa-cap{display:inline}
  .ikm-oa-btn:disabled{opacity:1;color:GrayText;border-color:GrayText}
}`;

exports.markup=`<div id="outlineEntryTools" role="group" aria-label="Source controllers">
${exports.tools(require('./air_character_shell').ANIMATION_ICONS)}
<div role="status" id="outlineTarget"></div>
<div id="outlineConfirm" hidden><pre style="white-space:pre-wrap;overflow-wrap:anywhere;max-height:8em;overflow:auto"></pre>
<button type="button" id="outlineRemove">Remove from source</button>
<button type="button" id="outlineKeep">Cancel</button></div></div>`;

exports.mount=function mountEntry(area,api,ready){
  const get=id=>document.getElementById('outline'+id);
  if(!get('EntryTools'))return;
  let target,serial=0,pending;
  const label=get('Target'),review=get('Confirm');
  function cancel(){
    pending=null;
    review.hidden=true;
    review.firstElementChild.textContent='';
  }
  function sync({detail}){
    cancel();
    target=detail;
    const {visible,row}=detail;
    const valid=visible && !!row?.length;
    get('Edit').disabled=get('Delete').disabled=!valid;
    label.textContent=valid ? row.label+' · line '+(row.line+1) :
      visible && row?.kind==='controller'?'Edit inline to preserve comments or shared lines.':'Select a controller in the linked source.';
  }
  document.addEventListener('viewerOutlineTarget',sync);
  function fresh(t){
    return !!t && t===target && ready() && t.measured===area.value && document.hasFocus();
  }
  function request(action){
    if(!fresh(target)||!target.visible||!target.row?.length){
      cancel();label.textContent='Select a current controller in synchronized live text.';return;
    }
    pending={action,target,request:++serial,draft:api.draft()?.draftId};
    api.route({type:'viewerOutlineCheck',id:target.row.id,revision:target.revision,request:serial});
  }
  get('New').onclick=()=>{
    cancel();
    if(!ready() || area.selectionStart!==area.selectionEnd){
      label.textContent='Place the caret on a blank line in live text.';return;
    }
    document.dispatchEvent(new CustomEvent('viewerOutlineNew'));
  };
  get('Edit').onclick=()=>request('edit');
  get('Delete').onclick=()=>request('review');
  get('Keep').onclick=()=>{cancel();get('Delete').focus();};
  get('Remove').onclick=()=>{if(!review.hidden)request('remove');};
  area.addEventListener('input',cancel);
  window.addEventListener('blur',cancel);
  window.addEventListener('message',({data:m})=>{
    if(m?.type!=='viewerOutlineChecked'||!pending||pending.request!==m.request)return;
    const {target:t,action,draft}=pending;
    pending=null;
    if(m.reason||!fresh(t)||draft!==api.draft()?.draftId||m.offset!==t.row.offset||m.length!==t.row.length){
      cancel();label.textContent=m.reason||'Source changed. Select the controller again.';return;
    }
    const start=m.offset,end=start+m.length,text=area.value;
    if(start<0||end>text.length||!m.length)return cancel();
    if(action==='review'){
      review.hidden=false;
      review.firstElementChild.textContent=text.slice(start,end);
      get('Keep').focus();return;
    }
    if(action==='edit'){
      cancel();
      if(!globalThis.ikemenRevealDraftOutline(start,t.measured))return;
      area.setSelectionRange(start,end);
    }else{
      if(review.hidden || review.firstElementChild.textContent!==text.slice(start,end))return cancel();
      cancel();
      const after=text[end]==='\n'?end+1:end;
      api.insertSection(text.slice(0,start)+text.slice(after),start);
    }
    area.focus();
  });
};