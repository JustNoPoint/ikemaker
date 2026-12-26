'use strict';
/*
 * One Export button beside the canvas, and the same one on Palette only. It opens a small panel: the format, and only the choices that
 * format has. The host then asks for the file, shows the exact files with every replacement, and writes them together or not at all.
 * Nothing here saves on its own and nothing closes the images. clientScript() runs in the page's own script and uses its names.
 */
function clientScript() {
  return `
const templateExports=(()=>{
  const image=()=>!templatePaletteOnly(),complete=()=>templateLayout?.swatches?.complete===true,missing='Some kept colors are not in a group yet.';
  const sheet=(action)=>(o)=>post(action,{layoutHash:templateLayout.layoutHash,completion:{paletteTableFinished:true,saveImageSession:!!o.session,savePaletteTemplate:!!o.template,resetWorkshop:false,...(action==='templateSaveSheet'?{transparentIndexZero:!!o.zero}:{})}});
  return[
    {id:'sheet',label:'Indexed PNG + IKeMaker setup',when:image,options:['zero','session','template'],why:()=>complete()?'':missing,note:'The canvas as one indexed image, with the setup file that opens it again.',run:sheet('templateSaveSheet')},
    {id:'merged',label:'Image only: PNG, PCX or BMP',when:image,options:['session','template'],why:()=>complete()?'':missing,note:'The canvas as one flat image. The file type follows the name you choose.',run:sheet('templateSaveMergedImage')},
    {id:'psd',label:'Layered PSD + IKeMaker setup',when:image,note:'Every pose, swatch row, label and line stays a layer.',run:()=>post('templateSaveLayeredPsd',{layoutHash:templateLayout.layoutHash})},
    {id:'master',label:'Template + every image indexed',when:image,why:()=>!complete()?missing:templateLayout?.finalized?'':'Approve the image and order first, in step 4.',note:'Template, ACT palette, setup and an indexed copy of every image, in a folder you choose.',run:()=>post('templateSaveMasterAndIndexedSprites',{layoutHash:templateLayout.layoutHash})},
    {id:'indexed',label:'Palette + every image indexed',when:()=>true,why:()=>complete()?'':missing,note:'ACT palette, its setup and an indexed copy of every image, in a folder you choose.',run:()=>post('templateSavePaletteIndexedSprites')},
    {id:'add',label:'Add to the current SFF…',when:()=>true,why:()=>complete()?'':missing,note:'Saves indexed copies, then opens the usual group, index and axis review. The SFF changes only when you apply it there.',run:()=>post('templateAddPaletteToCurrentSff')},
    {id:'candidate',label:'New SFF candidate',when:()=>true,why:()=>complete()?'':missing,note:'A separate SFF 2.1 with its palette. The open SFF is not changed.',run:()=>post('templateSavePaletteSffCandidate')},
    {id:'cs',label:'Color separation SFF candidate',when:()=>Boolean(templateLayout?.csBuild),note:'A separate SFF with the unique color separation sprites.',run:()=>post('templateExportCsSff')},
    {id:'cleaned',label:'Changed images as PNG',when:image,note:'Only the images that cleanup changed, in a folder you choose.',run:()=>post('templateSavePreparedSprites',{scope:'modified'})},
    {id:'all',label:'All images as PNG',when:image,note:'Every image as it is after cleanup, in a folder you choose.',run:()=>post('templateSavePreparedSprites',{scope:'all'})}];
})();
let templateExportPanel=null,templateExportLast='';
// Group changes that are typed or arranged here but not applied. Only opening or focusing the fields is no change.
const templateDraftOpen=()=>{const draft=templateSwatchDraft,box=document.querySelector('.template-swatch-settings');if(!draft||!box||!templateSwatchDraftCurrent(draft))return null;
  const now=draft.fields(),typed=Object.keys(now).some(key=>now[key]!==draft.appliedFields[key]);return typed||draft.placeOpen?.()||JSON.stringify(draft.cellColors)!==JSON.stringify(draft.appliedCells)||templateSwatchGroupKey(draft.groups)!==draft.base?box.querySelector('[data-apply-groups]'):null};
function openTemplateExport(from,wanted){
  if(!templateLayout?.layoutHash)return;
  if(!templateExportPanel){
    const dialog=document.createElement('dialog');dialog.className='tpl-export';dialog.setAttribute('aria-labelledby','tplExportTitle');
    dialog.innerHTML='<form method="dialog"><h3 id="tplExportTitle"></h3><label class="tpl-export-kind"><span>Format</span><select data-export-kind aria-label="Export format"></select></label><p data-export-note></p>'
      +'<label data-option="zero"><input type="checkbox" name="transparentIndexZero"> Make index 0 transparent</label><label data-option="session"><input type="checkbox" name="saveImageSession"> Include the image session</label><label data-option="template"><input type="checkbox" name="savePaletteTemplate"> Include the palette template</label>'
      +'<div data-export-draft hidden><p role="status">Your group changes are not applied yet, so they would not be in the file.</p><button type="button" data-export-apply>Apply groups</button></div>'
      +'<div data-export-why hidden><p role="status"></p><button type="button" data-export-continue title="Keeps the indexes planned so far and opens the index editor for the rest.">Continue in the index editor</button></div>'
      +'<p data-export-next>Next: choose the file or folder. You then see every file, and which ones are replaced, before anything is written. Your images stay open.</p>'
      +'<div class="tpl-export-actions"><button type="button" data-export-cancel>Cancel</button><button type="submit" data-export-go>Export…</button></div></form>';
    document.body.append(dialog);
    const form=dialog.querySelector('form'),kind=dialog.querySelector('[data-export-kind]');
    const sync=()=>{const item=templateExports.find(row=>row.id===kind.value),draft=templateDraftOpen(),why=draft?'':item?.why?.()||'';
      const alpha=templateLayout?.swatches?.indexZeroAlpha||0;
      const note=dialog.querySelector('[data-export-note]');
      note.textContent=(item?.note||'')+(item?.id==='candidate'?' Index 0 alpha: '+alpha+'.':alpha?' The custom index 0 alpha applies only to a new SFF 2.1 candidate.':'');
      for(const row of dialog.querySelectorAll('[data-option]'))row.hidden=!item?.options?.includes(row.dataset.option);
      dialog.querySelector('[data-export-draft]').hidden=!draft;
      const reason=dialog.querySelector('[data-export-why]');reason.hidden=!why;reason.firstChild.textContent=why;reason.querySelector('button').hidden=why.startsWith('Approve')||templatePaletteOnly();
      dialog.querySelector('[data-export-go]').disabled=Boolean(draft||why)};
    kind.onchange=()=>{templateExportLast=kind.value;sync()};
    dialog.querySelector('[data-export-cancel]').onclick=()=>dialog.close('cancel');
    dialog.querySelector('[data-export-apply]').onclick=()=>{const apply=templateDraftOpen();dialog._waits=true;apply?.click();dialog.querySelector('[data-export-draft] p').textContent='Applying the group changes…'};
    dialog.querySelector('[data-export-continue]').onclick=()=>{dialog.close('continue');post('templateContinuePaletteEditing',{layoutHash:templateLayout.layoutHash,completion:{paletteTableFinished:false,saveImageSession:false,savePaletteTemplate:false,resetWorkshop:false}})};
    form.onsubmit=event=>{event.preventDefault();sync();if(dialog.querySelector('[data-export-go]').disabled)return;const item=templateExports.find(row=>row.id===kind.value),has=name=>item.options?.includes(name);
      const options={zero:has('zero')&&form.elements.transparentIndexZero.checked,session:has('session')&&form.elements.saveImageSession.checked,template:has('template')&&form.elements.savePaletteTemplate.checked};dialog.close('export');item.run(options)};
    dialog.addEventListener('click',event=>{if(event.target===dialog)dialog.close('cancel')});
    dialog._sync=sync;templateExportPanel=dialog;
  }
  const dialog=templateExportPanel,kind=dialog.querySelector('[data-export-kind]'),rows=templateExports.filter(row=>row.when());
  dialog.querySelector('h3').textContent='Export · '+(templatePaletteOnly()?'palette':'template');
  kind.replaceChildren(...rows.map(row=>new Option(row.label,row.id)));
  const pick=wanted||templateExportLast;kind.value=rows.some(row=>row.id===pick)?pick:rows[0].id;
  dialog.querySelector('[data-export-draft] p').textContent='Your group changes are not applied yet, so they would not be in the file.';dialog._waits=false;
  dialog._sync();dialog.showModal();
  // Beside the button that opened it, and always whole inside the window.
  const at=from?.getClientRects?.().length?from.getBoundingClientRect():null,size=dialog.getBoundingClientRect();
  dialog.style.left=Math.round(Math.max(8,Math.min(innerWidth-size.width-8,at?at.right-size.width:(innerWidth-size.width)/2)))+'px';
  dialog.style.top=Math.round(Math.max(8,Math.min(innerHeight-size.height-8,at?at.bottom+4:(innerHeight-size.height)/2)))+'px';
}
openTemplateCompletionReview=action=>openTemplateExport(document.activeElement,action==='templateSaveMergedImage'?'merged':'sheet');
addEventListener('message',event=>{if(event.data?.type==='paletteTemplateLayout'&&templateExportPanel?.open)setTimeout(()=>{if(!templateLayout)templateExportPanel.close('cancel');else templateExportPanel._sync()})});
// The button: at the end of the canvas bar, or of the palette table's bar when there is no canvas.
function placeTemplateExport(){
  const bar=document.querySelector(templatePaletteOnly()?'.tp-table-bar':'.tp-place');if(!bar)return;
  let button=document.getElementById('templateExport');
  if(button&&button.parentElement===bar)return;
  if(!button){button=document.createElement('button');button.type='button';button.id='templateExport';button.textContent='Export…';button.title='Choose a format and options. You see the exact files before anything is written.';button.onclick=()=>openTemplateExport(button)}
  bar.append(button);
}
`;
}

function styles() {
  return [
    '.tpl-export{position:fixed;inset:auto;margin:0;box-sizing:border-box;width:min(380px,calc(100vw - 16px));max-height:calc(100vh - 16px);overflow:auto;padding:10px;border:1px solid var(--vscode-widget-border,var(--vscode-contrastBorder,GrayText));background:var(--vscode-editorWidget-background,Canvas);color:var(--vscode-editorWidget-foreground,var(--vscode-editor-foreground,CanvasText));box-shadow:0 6px 24px #0008;font-size:12px}',
    ':is(.vscode-dark,.vscode-high-contrast) .tpl-export{color-scheme:dark}:is(.vscode-light,.vscode-high-contrast-light) .tpl-export{color-scheme:light}',
    '.tpl-export::backdrop{background:transparent}',
    '.tpl-export form{display:grid;gap:7px}.tpl-export h3{margin:0;font-size:13px}.tpl-export :is(h3,p,label,span){color:inherit}.tpl-export p{margin:0}.tpl-export [hidden]{display:none!important}',
    '.tpl-export label{margin:0;padding:0;min-height:20px;display:flex;align-items:center;gap:6px}.tpl-export-kind select{flex:1;min-width:0;height:26px}',
    '.tpl-export :is([data-export-draft],[data-export-why]){display:grid;gap:5px;justify-items:start;padding:6px;border-left:3px solid var(--vscode-editorWarning-foreground,#cca700)}',
    '.tpl-export [data-export-next]{color:var(--vscode-descriptionForeground,inherit)}',
    '.tpl-export-actions{display:flex;justify-content:flex-end;gap:6px}',
    '.tpl-export button{height:26px;padding:0 10px}',
    '#templateExport,.tpl-export [data-export-go]:not(:disabled){background:var(--vscode-button-background,Highlight)!important;color:var(--vscode-button-foreground,HighlightText)!important;font-weight:600}',
    '.tp-place>#templateExport{order:9}.tp-table-bar>#templateExport{margin-left:auto;margin-right:22px}'
  ].join('\n');
}

module.exports = { clientScript, styles };
