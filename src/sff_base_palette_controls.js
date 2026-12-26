'use strict';

// Quick Add "Base Palette" and "Applied Palette" controls. The browse-all list is the existing Palette select.
function html() {
  return `<div id="baseRow" class="grid" role="group" aria-label="Base Palette and Applied Palette">
<p id="baseStatus" class="muted" role="status" aria-live="polite">Choose images to see a Base Palette recommendation.</p>
<div class="actions"><button id="baseUse" type="button" hidden>Use recommendation</button><button id="baseBrowse" type="button">Browse All Palettes</button></div>
<label class="field">Base Palette (group,index)<input id="baseTyped" type="text" autocomplete="off" placeholder="for example 1,1"></label>
<label class="field">Applied Palette (group,index)<input id="appliedTyped" type="text" autocomplete="off" value="Same as Base"></label>
<label><input id="storeApplied" type="checkbox"> Store as the sprite's default palette</label>
<p id="appliedStatus" class="muted" role="status" aria-live="polite"></p>
<p id="appliedSuggest" class="muted" role="status" aria-live="polite"></p>
<img id="appliedPreview" alt="First sprite shown with the Applied Palette" hidden style="max-width:160px;image-rendering:pixelated">
</div>`;
}
function clientScript() {
  return `(function(){const $=id=>document.getElementById(id),status=$('baseStatus'),use=$('baseUse'),typed=$('baseTyped'),applied=$('appliedTyped'),store=$('storeApplied'),image=$('appliedPreview'),appliedStatus=$('appliedStatus'),appliedSuggest=$('appliedSuggest');
let seq=0,lastKey='',state=null;
function reset(text){state=null;use.hidden=true;image.hidden=true;appliedStatus.textContent='';appliedSuggest.textContent='';status.textContent=text}
const mine=()=>typeof activeSources==='function'?activeSources():sources;
function key(){return JSON.stringify([mine().map(s=>s.id),palette.value,reversed.checked,typed.value,applied.value,store.checked])}
function refresh(){if(initial.noActive)return;if(!sources.length){lastKey='';reset('Choose images to see a Base Palette recommendation.');return}
if(!mine().length){const was=state&&state.recommendation&&state.recommendation.selection;if(was&&palette.value===was.palette){palette.value='image';reversed.checked=false;palette.dispatchEvent(new Event('change'))}lastKey=key();seq+=1;reset('No images are assigned to the active SFF, so its Base Palette recommendation is cleared. Each new SFF gets its own palette.');return}
const k=key();if(k===lastKey)return;lastKey=k;const requestId=++seq;status.textContent='Checking palettes\\u2026';
vscode.postMessage({...quickIndexContext(),sourceIds:mine().map(s=>s.id),type:'baseRecommendation',requestId,reversed:reversed.checked,typedBase:typed.value,appliedText:applied.value,storeApplied:store.checked})}
function select(selection){if(!selection)return;const option=[...palette.options].find(o=>o.value===selection.palette);if(!option)return;palette.value=selection.palette;reversed.checked=selection.reversed===true;palette.dispatchEvent(new Event('change'));lastKey=key()}
use.onclick=()=>{if(state?.recommendation?.selection)select(state.recommendation.selection)};
$('baseBrowse').onclick=()=>palette.focus();
typed.onchange=refresh;applied.onchange=refresh;store.onchange=refresh;
const opacityEdited=event=>{if(event.isTrusted&&event.target.closest?.('main'))vscode.postMessage({type:'appliedOpacityEdited'})};
document.addEventListener?.('input',opacityEdited,true);
document.addEventListener?.('change',opacityEdited,true);
document.addEventListener?.('click',event=>{if(event.target.closest?.('#choose,#chooseSheet,#clear,#baseUse,#destAddExisting,#destCreateNew,#destAssignChecked,[data-echoose],[data-eremove],[data-choose],[data-remove]'))opacityEdited(event)},true);
addEventListener('message',event=>{const m=event.data||{};if(m.type!=='baseState'||m.requestId!==seq)return;
if(m.error){reset(m.error);return}
state=m;const r=m.recommendation;use.hidden=true;
if(r.status==='invalid-id')status.textContent=r.reason+' The selection was not changed.';
else if(r.status==='typed-fits'){status.textContent='Base Palette '+r.typed.id+' fits: '+r.reason;select(r.selection)}
else if(r.status==='recommended'){const notes=(r.view.sprites.flatMap(s=>s.detail)).filter((v,i,a)=>v&&a.indexOf(v)===i);status.textContent='Recommended Base Palette '+r.recommendedId+': '+r.why[0]+(notes.length?' '+notes.join(' '):'');use.hidden=false}
else if(r.status==='review-needed')status.textContent=String(r.reason).indexOf('Review needed:')===0?r.reason:'Review needed: '+r.reason;
else if(r.status==='typed-fits'===false&&r.typed)status.textContent='Base Palette '+r.typed.id+' does not fit: '+r.reason;
else status.textContent=r.reason+(r.misfits&&r.misfits.length?' Sprites that do not fit: '+r.misfits.map(x=>x.sourceIndex+1).join(', ')+'.':'')+' Use Browse All Palettes to choose one.';
const a=m.applied;if(a&&a.ok){appliedStatus.textContent=a.invalid&&store.checked?'Applied Palette '+applied.value.trim()+' cannot be stored: '+a.invalid+' Base '+a.storedPalette+' is shown as a preview only. Choose an existing palette, Same as Base, or turn Store off.':((a.same?'Applied Palette: same as Base ('+a.storedPalette+').':(a.review||'')+(a.warnings&&a.warnings.length?' '+a.warnings.join(' '):''))+(a.invalid?' '+a.invalid+' Using Same as Base.':''))}else appliedStatus.textContent=a?a.reason:'';
if(a?.opacityChanges?.length)appliedStatus.textContent+=' Preview uses changed opacity: '+a.opacityChanges.slice(0,8).map(row=>'slot '+row.slot+' (alpha '+row.before+' → '+row.after+')').join(', ')+(a.opacityChanges.length>8?' and '+(a.opacityChanges.length-8)+' more':'')+'. Write reviews the exact slots kept in the output.';
appliedSuggest.textContent=Array.isArray(m.suggested)&&m.suggested.length?'Compatible Applied Palettes for this batch: '+m.suggested.join(', ')+'.':'';
if(m.preview){image.src=m.preview.dataUri;image.hidden=false}else image.hidden=true;if(typeof render==='function')render()});
const baseContext=quickIndexContext;quickIndexContext=function(){const stored=store.checked&&state?.applied&&state.applied.ok&&!state.applied.same?state.applied.appliedId:'';return{...baseContext(),storedPaletteId:stored}};
// The acquireVsCodeApi object is frozen in a real VS Code webview, so postMessage cannot be wrapped; the Write/Stage message reads the stored id here instead.
globalThis.baseStoredPaletteId=()=>quickIndexContext().storedPaletteId;
// The explicit Applied text and Store flag travel with Stage/Write so the host can refuse an invalid explicit Applied Palette instead of writing Base.
globalThis.baseAppliedIntent=()=>({appliedText:applied.value,storeApplied:store.checked});
globalThis.keepBaseApplied=()=>{store.checked=false;refresh()};
addEventListener('message',event=>{if(event.data?.type==='result'&&event.data.keepBase?.includes('active'))globalThis.keepBaseApplied()});
globalThis.baseAppliedProblem=()=>{if(initial.noActive||!mine().length)return'';const text=applied.value.trim();if(!store.checked||!text||/^same as base$/i.test(text))return'';if(!state||lastKey!==key())return'Applied Palette: checking the palette before it can be stored.';const a=state.applied;if(!a)return'Applied Palette: it could not be checked, so it cannot be stored.';if(a.invalid)return'Applied Palette '+text+' cannot be stored: '+a.invalid+' Choose an existing palette, Same as Base, or turn Store off.';if(!a.ok)return'Applied Palette: '+(a.reason||'Choose a Base Palette first.');return''};
const baseRender=render;render=function(){baseRender.apply(this,arguments);refresh()};refresh()})();`;
}
module.exports = { html, clientScript };
