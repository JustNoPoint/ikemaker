'use strict';
const csControls = require('./palette_cs_editor_client');
const { visibleLayerSwatchIndexes } = require('./palette_visible_layer_colors');
const { polygonSelection, snapPolygonPoint } = require('./sprite_polygon_selection');

// Classic SFF 2.0 stores reserved bytes rather than authored alpha.
function spriteDisplayColors(colors, opacityByIndex) {
 return opacityByIndex ? colors.map(([r,g,b],index)=>[r,g,b,index===0?0:255]) : colors;
}

function decodeIndexPlane(value,expectedLength){
 const text=String(value||'').trim().replace(/^data:[^,]*,/, '').replace(/\s+/g,'').replace(/-/g,'+').replace(/_/g,'/'),clean=text.replace(/=+$/,'');
 if(!Number.isInteger(expectedLength)||expectedLength<1||clean.length%4===1||!/^[A-Za-z0-9+/]*$/.test(clean))throw new Error('The indexed sprite pixel data is malformed.');
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',output=new Uint8Array(expectedLength);let accumulator=0,bits=0,written=0;
 for(const character of clean){accumulator=(accumulator<<6)|alphabet.indexOf(character);bits+=6;if(bits>=8){bits-=8;if(written>=output.length)throw new Error('The indexed sprite pixel data is larger than expected.');output[written++]=(accumulator>>bits)&255;accumulator&=(1<<bits)-1}}
 if(written!==expectedLength||bits&&accumulator!==0)throw new Error('The indexed sprite pixel data does not match the selected sprite.');
 return output;
}

function assignRemapIndex(pairs,activePair,index,button=0,color=null){
 if(!Array.isArray(pairs)||!pairs[activePair])throw new Error('Choose a valid Remappen pair before assigning a color.');
 const value=Math.max(0,Math.min(255,Number(index)||0)),side=button===2?'to':'from';
 pairs[activePair][side]=value;
 if(Array.isArray(color)&&color.length>=3)pairs[activePair][side+'Color']=color.slice(0,4);
 return{pair:activePair,index:value,side,from:pairs[activePair].from,to:pairs[activePair].to};
}

function paintRemapSwatch(button,color){
 button.dataset.viewerColorSwatch='true';
 button.style.setProperty('background-color',color,'important');
 return button;
}

// Pixel tool names and art (the approved corrections reference; polygon drawn to match).
const SPRITE_TOOL_ART = {"hand":["Move canvas","<svg class=\"sprite-tool-art\" viewBox=\"0 0 32 32\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"#162737\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M2 16q14-20 28 0-14 20-28 0z\" fill=\"#addefc\"/><circle cx=\"16\" cy=\"16\" r=\"5\" fill=\"#ffb947\"/></svg>"],"move":["Move selection","<svg class=\"sprite-tool-art\" viewBox=\"0 0 32 32\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"#162737\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M16 1l5 6h-3v7h7v-3l6 5-6 5v-3h-7v7h3l-5 6-5-6h3v-7H7v3l-6-5 6-5v3h7V7h-3z\" fill=\"#addefc\"/></svg>"],"rect":["Rectangle selection","<svg class=\"sprite-tool-art\" viewBox=\"0 0 32 32\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"#162737\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"4\" y=\"5\" width=\"24\" height=\"22\" stroke=\"currentColor\" stroke-width=\"2.500\" stroke-dasharray=\"5 3\"/></svg>"],"lasso":["Free selection","<svg class=\"sprite-tool-art\" viewBox=\"0 0 32 32\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M16 5c8 0 12 4 12 8s-5 8-12 8S4 17 4 13s4-8 12-8zM9 20c-3 3 3 4 1 8\" stroke=\"currentColor\"/></svg>"],"polygon":["Polygon selection","<svg class=\"sprite-tool-art\" viewBox=\"0 0 32 32\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M16 4 28 13l-5 14H9L4 13z\" stroke-dasharray=\"6 3\"/><circle cx=\"16\" cy=\"4\" r=\"2.5\" fill=\"#ffcf73\"/></svg>"],"wand":["Magic wand","<svg class=\"sprite-tool-art\" viewBox=\"0 0 32 32\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"#162737\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m4 28 16-16 3 3L7 31z\" fill=\"#addefc\"/><path d=\"m23 1 2 5 5 2-5 2-2 5-2-5-5-2 5-2z\" fill=\"#ffcf73\"/></svg>"],"picker":["Color picker","<svg class=\"sprite-tool-art\" viewBox=\"0 0 32 32\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"#162737\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 28l2-7L18 9l5 5-12 12z\" fill=\"#addefc\"/><path d=\"m16 7 3-3 9 9-3 3z\" fill=\"#ff7770\"/></svg>"],"pen":["Pen","<svg class=\"sprite-tool-art\" viewBox=\"0 0 32 32\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"#162737\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 29l3-9L22 4l6 6-16 16z\" fill=\"#ffcf73\"/><path d=\"m18 8 6 6\" /></svg>"],"eraser":["Eraser","<svg class=\"sprite-tool-art\" viewBox=\"0 0 32 32\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"#162737\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m3 20 14-15 11 9-14 15H8z\" fill=\"#ff9ea8\"/><path d=\"m10 13 11 9\"/></svg>"],"remap":["Remappen pencil","<svg class=\"sprite-tool-art\" viewBox=\"0 0 32 32\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"#162737\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M3 4h11v11H3z\" fill=\"#479aff\"/><path d=\"M18 17h11v11H18z\" fill=\"#ffb947\"/><path d=\"M18 6h8v6m-3-3 3 3 3-3M14 27H6v-7m-3 3 3-3 3 3\" stroke=\"#95afc6\" stroke-width=\"2\"/></svg>"],"bucket":["Paint bucket","<svg class=\"sprite-tool-art\" viewBox=\"0 0 32 32\" aria-hidden=\"true\" focusable=\"false\" fill=\"none\" stroke=\"#162737\" stroke-width=\"1.5\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"m4 16 12-12 11 11-12 13z\" fill=\"#95afc6\"/><path d=\"M27 19q5 8 0 9-5-1 0-9z\" fill=\"#479aff\"/></svg>"]};
function styles() { return String.raw`
.sprite-editor{display:grid;grid-template-columns:190px minmax(340px,1fr);gap:8px;min-height:440px;align-items:start}.sprite-merge-dialog{box-sizing:border-box;width:min(530px,calc(100% - 20px));max-height:calc(100% - 20px);overflow:auto;color:var(--vscode-foreground);background:var(--vscode-editor-background);border:1px solid var(--vscode-focusBorder);padding:12px}.sprite-merge-dialog h3{margin:0}.sprite-merge-dialog .sprite-merge-previews{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.sprite-merge-dialog figure{margin:0;min-width:0}.sprite-merge-dialog canvas{display:block;max-width:100%;max-height:120px;aspect-ratio:auto;image-rendering:pixelated;background:var(--vscode-editorWidget-background);border:1px solid var(--vscode-panel-border)}.sprite-merge-dialog ul{max-height:120px;overflow:auto;padding-inline-start:20px}.sprite-merge-dialog .sprite-layer-row{justify-content:flex-end}.paint-layer-export-dialog [data-layer-fields]{display:grid;gap:6px}.paint-layer-export-dialog [hidden]{display:none!important}.paint-layer-export-dialog fieldset{min-width:0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.paint-layer-export-dialog fieldset label{display:grid;gap:2px;min-width:0}.paint-layer-export-dialog fieldset label:last-child{grid-column:1/-1}.paint-layer-export-dialog input,.paint-layer-export-dialog select{width:100%;min-width:0}.paint-layer-export-dialog [data-layer-destination]{overflow-wrap:anywhere}
.sprite-editor-bar button[data-workshop-preview-zoom]>svg{display:none;width:19px;height:19px;flex:0 0 19px}html[data-ikm-action-labels="icons"]:not(#ikm-a):not(#ikm-b) body .sprite-editor-bar button[data-workshop-preview-zoom]{display:inline-flex;align-items:center;justify-content:center;width:26px!important;min-width:26px!important;max-width:26px!important;height:26px!important;padding:0!important}html[data-ikm-action-labels="icons"] .sprite-editor-bar button[data-workshop-preview-zoom]>svg{display:block}html[data-ikm-action-labels="icons"] [data-workshop-zoom-caption]{display:none!important}@media(forced-colors:active){html[data-ikm-action-labels="icons"]:not(#ikm-a):not(#ikm-b) body .sprite-editor-bar button[data-workshop-preview-zoom]{width:auto!important;max-width:none!important;padding:1px 4px!important}html[data-ikm-action-labels="icons"] .sprite-editor-bar button[data-workshop-preview-zoom]>svg{display:none}html[data-ikm-action-labels="icons"] [data-workshop-zoom-caption]{display:inline!important}}
.sprite-tools[hidden]{display:none!important}
.sprite-tool-name{display:none}
html:not([data-ikm-action-labels="named"]) body button[data-tool]:has(>.sprite-tool-art):not(#ikm-a):not(#ikm-b):not(#ikm-c){box-sizing:border-box;width:100%!important;max-width:30px!important;min-width:0!important;height:28px!important;min-height:28px!important;padding:0!important;justify-self:center;display:inline-flex;align-items:center;justify-content:center}
html:not([data-ikm-action-labels="named"]) body button[data-tool]:has(>.sprite-tool-art):not(#ikm-a):not(#ikm-b):not(#ikm-c)>.sprite-tool-art{display:block;width:18px;height:18px;flex:none;pointer-events:none}
html[data-ikm-action-labels="named"] .sprite-tool-art{display:none}
html[data-ikm-action-labels="named"] .sprite-tool-name{display:inline}
html[data-ikm-action-labels="named"] body button[data-tool]:has(>.sprite-tool-art):not(#ikm-a):not(#ikm-b):not(#ikm-c){width:auto!important;min-width:0!important;max-width:100%!important;height:auto!important;min-height:24px!important;white-space:normal!important;overflow-wrap:anywhere;font-size:12px!important;line-height:16px}
html[data-ikm-action-labels="named"] body #bankImageToolsSlot#bankImageToolsSlot:has(>button[data-tool]>.sprite-tool-art):not(#ikm-a):not(#ikm-b){grid-template-columns:repeat(2,minmax(0,1fr))!important}
button[data-tool]:has(>.sprite-tool-art):focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight)!important;outline-offset:-1px}.sprite-remap-primary-home{display:none}.sprite-remap-dock{min-width:0;align-self:end;border:1px solid var(--vscode-panel-border);padding:6px;background:var(--vscode-editor-background)}.sprite-remap-dock h4{margin:0 0 3px}.sprite-remap-dock p{margin:0 0 5px}.sprite-remap-legend{display:grid;grid-template-columns:1fr 1fr;gap:5px;font-size:11px;color:var(--vscode-descriptionForeground);margin-bottom:3px}.sprite-remap-legend span:last-child{text-align:right}.sprite-tools{display:flex;flex-direction:column;gap:3px}.sprite-tools button{width:34px;height:30px;padding:2px}.sprite-tools button.active{outline:2px solid var(--vscode-focusBorder);background:var(--vscode-list-activeSelectionBackground)}.sprite-stage-shell{min-width:0}.sprite-viewport{height:420px;overflow:hidden;overscroll-behavior:contain;position:relative;background-color:#242424;background-image:linear-gradient(45deg,#303030 25%,transparent 25%),linear-gradient(-45deg,#303030 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#303030 75%),linear-gradient(-45deg,transparent 75%,#303030 75%);background-size:20px 20px;background-position:0 0,0 10px,10px -10px,-10px 0;border:1px solid var(--vscode-panel-border);touch-action:none}.sprite-viewport canvas{position:absolute;image-rendering:pixelated;transform-origin:0 0;cursor:crosshair}.sprite-editor-bar,.sprite-brush-row,.sprite-color-row,.sprite-layer-row,.sprite-mask-row{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin:5px 0}.sprite-stage-shell>.sprite-brush-row,.sprite-stage-shell>.sprite-color-row,.sprite-stage-shell>details{margin-left:10px}.sprite-editor-bar input[type=range]{min-width:100px;flex:1}.sprite-color-well{display:grid;grid-template-columns:auto 1fr;gap:4px;align-items:center}.sprite-color-well button{width:30px;height:24px;padding:0;border:2px solid var(--vscode-foreground)}.sprite-layer-list{display:grid;gap:3px;max-height:130px;overflow:auto}.sprite-layer-row.active{outline:1px solid var(--vscode-focusBorder)}.sprite-layer-row button:first-child{flex:1;text-align:left}.remap-presets{display:grid;grid-template-columns:repeat(10,16px);grid-auto-columns:16px;gap:7px 2px;width:max-content;max-width:100%;overflow:auto;padding:3px}.remap-pair{box-sizing:content-box;display:grid;grid-template-rows:16px 16px;width:16px;gap:1px;padding:1px;border:1px solid transparent}.remap-pair.active{border-color:var(--vscode-focusBorder);box-shadow:0 0 0 1px var(--vscode-focusBorder)}.remap-pair button{box-sizing:border-box;min-width:16px;width:16px;max-width:16px;height:16px;min-height:16px;padding:0;border:1px solid var(--vscode-panel-border)}.sprite-selection-info{min-height:18px}.palette-swatch.active-index{outline:3px solid var(--vscode-focusBorder);z-index:1}.live-preview:has(.sprite-editor){display:block;min-width:0;position:relative!important;top:auto!important}.live-layout:has(.sprite-editor){grid-template-columns:minmax(540px,1.7fr) minmax(270px,1fr)}.live-preview.sprite-viewer-expanded{grid-column:1/-1!important;width:100%;max-width:none;position:relative!important;top:auto!important;z-index:4;background:var(--vscode-editor-background)}.dual-bank-live:has(>.sprite-viewer-expanded)>.live-controls{display:none}.sprite-viewer-expanded .sprite-editor{grid-template-columns:1fr}.sprite-viewer-expanded .sprite-remap-dock{display:none}.sprite-viewer-expanded .sprite-viewport{height:calc(100vh - 190px);min-height:560px}.sprite-viewer-expanded .sprite-stage-shell>.sprite-brush-row,.sprite-viewer-expanded .sprite-stage-shell>.sprite-color-row,.sprite-viewer-expanded .sprite-stage-shell>details{margin-left:0}
.sprite-editor{grid-template-columns:minmax(0,1fr)}.sprite-stage-shell{grid-row:1;grid-column:1}.sprite-remap-overflow{grid-row:2;grid-column:1;align-self:start;width:max-content;max-width:100%;box-sizing:border-box}
.sprite-canvas-hand{cursor:grab!important}.sprite-canvas-hand.dragging{cursor:grabbing!important}.sprite-canvas-move{cursor:move!important}.sprite-canvas-rect,.sprite-canvas-lasso,.sprite-canvas-polygon,.sprite-canvas-picker,.sprite-canvas-pen,.sprite-canvas-eraser{cursor:crosshair!important}.sprite-canvas-wand{cursor:cell!important}.sprite-canvas-remap{cursor:copy!important}.sprite-canvas-bucket{cursor:cell!important}
.sprite-stage-shell[aria-label="Truecolor sprite pixel editor"] .sprite-tools{flex-direction:row;flex-wrap:wrap}.live-layout:has(#tcCanvas),.live-layout:has(#tcCanvas)>*,.live-preview:has(#tcCanvas),#spriteEditorMount,.sprite-stage-shell[aria-label="Truecolor sprite pixel editor"]{min-width:0;max-width:100%}.live-preview:has(#tcCanvas){display:block;width:100%;overflow:visible}.sprite-stage-shell[aria-label="Truecolor sprite pixel editor"]{width:100%}.sprite-stage-shell[aria-label="Truecolor sprite pixel editor"] .sprite-viewport{width:100%;max-width:100%;min-width:0;overflow:auto}.live-layout:has(#tcCanvas){grid-template-columns:minmax(0,1.7fr) minmax(270px,1fr)}@media(max-width:1360px){.live-layout:has(#tcCanvas){grid-template-columns:minmax(0,1fr)}}
.palette-ab-comparison{box-sizing:border-box;width:100%;padding:6px}.palette-ab-comparison[hidden],.palette-ab-open > :not(.palette-ab-comparison){display:none!important}.palette-ab-comparison select,.palette-ab-comparison button{margin:2px}.palette-ab-comparison img,.palette-ab-comparison canvas{display:block;margin:5px auto;max-width:100%;image-rendering:pixelated}.palette-ab-comparison img{width:auto;max-height:320px}
.sprite-pixel-grid{position:absolute;left:0;top:0;pointer-events:none;transform-origin:0 0;z-index:2;background-image:linear-gradient(to right,rgba(255,255,255,.28) 0 1px,transparent 1px),linear-gradient(to bottom,rgba(255,255,255,.28) 0 1px,transparent 1px)}.sprite-brush-preview{position:absolute;left:0;top:0;pointer-events:none;z-index:3;box-sizing:border-box;border:1px solid #fff;outline:1px solid #000;box-shadow:0 0 0 1px rgba(0,0,0,.35) inset}.sprite-brush-readout{min-width:58px;font-variant-numeric:tabular-nums}
.remap-pair{box-sizing:border-box;padding:0;border:0}.remap-pair.active{outline:2px solid var(--vscode-focusBorder);outline-offset:1px;box-shadow:none}
@media(max-width:820px){.sprite-editor{grid-template-columns:1fr}.sprite-remap-dock{order:2;align-self:start}.sprite-stage-shell{order:1}.sprite-viewport{height:360px}.live-layout:has(.sprite-editor){grid-template-columns:1fr}}
.dual-palette-layout{display:grid;grid-template-columns:repeat(2,minmax(270px,1fr));gap:12px;align-items:start;margin:8px 0}.dual-palette-panel{min-width:0;border:1px solid var(--vscode-panel-border);padding:8px;background:var(--vscode-editor-background)}.dual-palette-panel h4{margin:0 0 3px}.dual-palette-panel p{margin:0 0 7px}.dual-palette-grid{display:grid;grid-template-columns:repeat(16,minmax(15px,1fr));gap:2px}.dual-palette-grid button{aspect-ratio:1;min-width:0;padding:0;border:1px solid color-mix(in srgb,var(--vscode-panel-border) 75%,transparent);position:relative}.dual-palette-grid button.selected{outline:2px solid var(--vscode-focusBorder);z-index:2}.dual-palette-grid button:hover{outline:1px solid var(--vscode-focusBorder);z-index:1}.dual-palette-grid button:focus-visible{outline:2px solid var(--vscode-focusBorder);outline-offset:1px;z-index:3}.dual-palette-grid button.locked::after{content:'🔒';position:absolute;inset:auto 0 0;font-size:8px;line-height:1}.dual-palette-readout{min-height:22px;margin:7px 0 0}.dual-palette-next{display:flex;justify-content:flex-end;align-items:center;gap:8px;margin-top:8px}.dual-palette-next .muted{flex:1}@media(max-width:760px){.dual-palette-layout{grid-template-columns:1fr}}
`; }

function exactSpritePalette(model) {
 const evidence=model?.constraints?.evidence,index=evidence?.authoredPalettePhysicalIndex,sprite=model?.sprite;
 if(!model?.available||model.previewDirty||model.candidateReadOnly||!Number.isInteger(index)||index<0||!sprite||!evidence?.resource?.byteHash)return null;
 if(['physicalIndex','group','number'].some(key=>evidence.sprite?.[key]!==sprite[key]))return null;
 if(model.constraints?.blockers?.some(item=>['STALE_WORKSPACE','STALE_CANDIDATE','ACTIVE_CONFLICT_REVIEW'].includes(item.code)))return null;
 return (model.paletteBanks||[]).filter(item=>item.physicalIndex===index).length===1?index:null;
}

function clientScript() { return String.raw`
${visibleLayerSwatchIndexes.toString()}
${require('./sprite_floating_paste').clientScript()}
${require('./sprite_selection_pixels').clientScript()}
${require('./sprite_paint_layers').clientScript()}
${require('./palette_paint_layer_export_client').clientScript()}
${exactSpritePalette.toString()}
${decodeIndexPlane.toString()}
${spriteDisplayColors.toString()}
${polygonSelection.toString()}
${snapPolygonPoint.toString()}
${csControls.clientScript()}
${assignRemapIndex.toString()}
${paintRemapSwatch.toString()}
// Local history survives a model remount in this webview without enlarging the saved draft.
let indexedSpriteHistory = null,indexedLayerExportNotice=null,indexedLayerExportHistory=null;
const paletteZoomArt=${JSON.stringify(require('./viewer_zoom_icons'))};
const paletteToolArt=${JSON.stringify(SPRITE_TOOL_ART)};
// The picture and the name are both in the button; the label mode decides which shows. The longer hint stays as its title.
function dressSpriteTool(button,id){const[name,art]=paletteToolArt[id];button.innerHTML=art+'<span class="sprite-tool-name">'+name+'</span>';button.setAttribute('aria-label',name);button.setAttribute('aria-pressed','false')}
// The palette desk shows copies of these buttons, so both are marked.
function markSpriteTool(host,tool){for(const button of [...host.querySelectorAll('[data-tool]'),...document.querySelectorAll('#bankImageToolsSlot>button[data-tool]')]){button.classList.toggle('active',button.dataset.tool===tool);button.setAttribute('aria-pressed',String(button.dataset.tool===tool))}}
let paletteSpriteZoomAvailability='';
function syncPaletteSpriteZoom(){
 const buttons=[...document.querySelectorAll('#spriteEditorMount [data-workshop-preview-zoom]')];
 const state=JSON.stringify(buttons.map(button=>[button.id,button.ikemakerToolbarUnavailable?.()]));
 if(state!==paletteSpriteZoomAvailability){paletteSpriteZoomAvailability=state;document.dispatchEvent(new Event('ikemaker-toolbar-state-changed'));}
}
function attachLiveSpriteEditor(host,model,post){
 const mount=host.querySelector('#spriteEditorMount');if(!mount||!model.available||!model.indexPlane)return false;
 const width=Number(model.sprite.width),height=Number(model.sprite.height),count=width*height;if(!width||!height||count>1048576)return false;
 const base=decodeIndexPlane(model.indexPlane,count);
 const key='sprite-edit:'+model.pixelPickToken,saved=vscode.getState()||{},retained=saved.spriteEditor?.key===key?saved.spriteEditor:null;
 const filename = session.target?.filename;
 const revision = session.revision;
 // Byte-identical archives can produce the same token. The Workshop owner is part of the key.
 const historyKey = filename && Number.isSafeInteger(revision) && model.pixelPickToken
   ? JSON.stringify([filename, revision, model.pixelPickToken])
   : null;
 const exportRecovery=retained&&historyKey&&indexedLayerExportHistory?.filename===filename&&
   indexedLayerExportHistory.token===model.pixelPickToken&&revision<=indexedLayerExportHistory.revision;
 const history = exportRecovery ? indexedLayerExportHistory.history : retained && historyKey && indexedSpriteHistory?.key === historyKey
   ? indexedSpriteHistory
   : { key: historyKey, undo: [], redo: [] };
 if(exportRecovery)history.key=historyKey;
 indexedSpriteHistory = historyKey ? history : null;
 const { undo, redo } = history;
 let tool=retained?.tool||'hand',zoom=Math.max(.25,Math.min(32,Number(retained?.zoom)||Math.min(8,Math.max(1,Math.floor(300/Math.max(width,height)))))),pan=retained?.pan||{x:30,y:30},brush=Math.max(1,Math.min(64,Number(retained?.brush)||1)),primary=Math.max(0,Math.min(255,Number(retained?.primary??model.interaction.activeIndex)||0)),secondary=Math.max(0,Math.min(255,Number(retained?.secondary??0)||0)),contiguous=retained?.contiguous!==false,pixelGrid=retained?.pixelGrid!==false,expanded=retained?.expanded===true,selection=null,polygonPoints=[],polygonHover=null,drag=null,activeLayer=0;
 const layerId=()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),value=>value.toString(16).padStart(8,'0')).join('');
 let layers=[{id:layerId(),name:'Base sprite',pixels:Int16Array.from(base),opacity:1,visible:true,mask:null}];
 if(retained?.layers?.length){try{layers=retained.layers.map((item,index)=>({id:typeof item.id==='string'&&item.id?item.id:layerId(),name:String(item.name||('Layer '+(index+1))),pixels:Int16Array.from(item.pixels),opacity:Number(item.opacity??1),visible:item.visible!==false,mask:item.mask?Uint8Array.from(item.mask):null})).filter(item=>item.pixels.length===count&&(!item.mask||item.mask.length===count));if(!layers.length)throw 0;activeLayer=Math.max(0,Math.min(layers.length-1,Number(retained.activeLayer)||0))}catch(_){layers=[{id:layerId(),name:'Base sprite',pixels:Int16Array.from(base),opacity:1,visible:true,mask:null}]}}
 const retainedPairs=retained?.remapSchema===2&&Array.isArray(retained.pairs)?retained.pairs:[];let pairs=Array.from({length:100},(_,index)=>{const pair=retainedPairs[index]||{},from=pair.from===null||pair.from===undefined?NaN:Number(pair.from),to=pair.to===null||pair.to===undefined?NaN:Number(pair.to),fromColor=Array.isArray(pair.fromColor)?pair.fromColor.slice(0,4):null,toColor=Array.isArray(pair.toColor)?pair.toColor.slice(0,4):null;return{from:Number.isInteger(from)&&from>=0&&from<=255?from:null,to:Number.isInteger(to)&&to>=0&&to<=255?to:null,fromColor,toColor}}),activePair=Math.max(0,Math.min(99,Number(retained?.activePair)||0));
 mount.innerHTML='<div class="sprite-remap-primary-home" id="spriteRemapPrimaryHome"><aside class="sprite-remap-dock sprite-remap-primary" id="spriteRemapPrimaryDock" data-editor-section="remap"><h4>Remappen 1–70</h4><p class="muted" data-ikm-help="Remap pair layout" data-ikm-help-mode="popover">Old/source above new/replacement.</p><div class="sprite-remap-legend"><span>Old ↑</span><span>New ↓</span></div><div class="remap-presets" id="spriteRemapPairsPrimary" role="grid" aria-label="Remappen pairs 1 through 70"></div></aside></div><div class="sprite-editor"><aside class="sprite-remap-dock sprite-remap-overflow" data-editor-section="remap"><h4>Remappen 71–100</h4><p class="muted" data-ikm-help="Additional remap pairs" data-ikm-help-mode="popover">Remaining pairs. Ten pairs across.</p><div class="sprite-remap-legend"><span>Old / source ↑</span><span>New / replacement ↓</span></div><div class="remap-presets" id="spriteRemapPairsOverflow" role="grid" aria-label="Remappen pairs 71 through 100"></div><div class="sprite-tools" hidden role="toolbar" aria-label="Sprite editing tools"></div></aside><div class="sprite-stage-shell"><div class="sprite-editor-bar"><button data-zoom="out" title="Zoom out">−</button><input id="spriteZoom" type="range" min="25" max="3200" step="25" aria-label="Sprite zoom"><button data-zoom="in" title="Zoom in">＋</button><button data-zoom="actual">100%</button><button data-zoom="fit">Fit</button><button id="spritePixelGrid" aria-pressed="true" title="Show or hide the pixel grid">Pixel grid</button><button id="spriteExpandViewer" aria-pressed="false" title="Let the sprite canvas use the full workshop area">Expand viewer</button><output id="spriteZoomText"></output><span class="muted" data-ikm-help="Sprite zoom help" data-ikm-help-mode="popover">Mouse wheel zooms at the pointer</span></div><div class="sprite-viewport" id="spriteViewport" tabindex="0" aria-label="Editable indexed sprite canvas"><canvas id="spriteCanvas"></canvas></div><div class="sprite-brush-row"><label>Tool size <input id="spriteBrush" type="range" min="1" max="64"></label><input id="spriteBrushNumber" type="number" min="1" max="64"><label><input id="spriteContiguous" type="checkbox"> Contiguous fill / wand</label><span class="sprite-selection-info" id="spriteSelectionInfo"></span></div><div class="sprite-color-row"><span class="sprite-color-well"><button id="spritePrimary" title="Primary tool color"></button><label>Primary index <input id="spritePrimaryIndex" type="number" min="0" max="255"></label></span><span class="sprite-color-well"><button id="spriteSecondary" title="Secondary tool color"></button><label>Secondary index <input id="spriteSecondaryIndex" type="number" min="0" max="255"></label></span><button id="spriteSwapColors" title="Swap primary and secondary colors">⇄</button><button id="spriteUndo">Undo</button><button id="spriteRedo">Redo</button><button id="spriteReset">Reset pixels</button><button id="spriteReview">Review Sprite Replacement…</button></div><details data-editor-section="layers"><summary>Layers</summary><p class="muted">Opacity changes the visible preview. Merging or reviewing an indexed replacement requires every resulting color to exist exactly in the current palette.</p><div class="sprite-layer-row"><button id="spriteLayerAdd">Add layer</button><button id="spriteLayerDuplicate">Duplicate</button><button id="spriteLayerUp">↑</button><button id="spriteLayerDown">↓</button><button id="spriteLayerMerge">Merge down</button><button id="spriteLayerDelete">Delete</button></div><div class="sprite-layer-row"><button id="spriteMergeVisible" type="button">Merge visible…</button><button id="spriteMergeAll" type="button">Merge all…</button><button id="spritePlayLayers" type="button">Play layers…</button><button id="spriteSaveLayers" type="button">Save visible as sprites…</button></div><p id="spriteLayerHandoffNotice" class="muted" role="status"></p><p id="spriteLayerExportNotice" class="muted" role="status"></p><p id="spriteMergeStatus" class="muted" role="status"></p><div class="sprite-layer-list" id="spriteLayers"></div><div class="sprite-layer-row" role="group" aria-label="Active layer pixel selection" aria-describedby="spritePixelSelectionStatus"><button id="spriteSelectAllPixels" type="button">Select all pixels</button><button id="spriteDeselectPixels" type="button">Deselect pixels</button><button id="spriteInvertPixels" type="button">Invert pixel selection</button></div><p id="spritePixelSelectionStatus" class="muted" role="status"></p><div class="sprite-layer-row" role="group" aria-label="Active layer pixel transforms"><button id="spriteRotatePixels" type="button">Rotate…</button><button id="spriteFlipPixelsX" type="button">Flip horizontally…</button><button id="spriteFlipPixelsY" type="button">Flip vertically…</button></div><p id="spriteTransformStatus" class="muted" role="status"></p></details><details data-editor-section="masks"><summary>CS masks</summary><p class="muted" data-ikm-help="Selection mask help" data-ikm-help-mode="popover">Limit edits on the active layer to the current rectangle, lasso, or magic-wand selection.</p><div class="sprite-mask-row"><button id="spriteMaskFromSelection">Create mask from selection</button><button id="spriteMaskClear">Remove active-layer mask</button><output id="spriteMaskStatus"></output></div></details></div></div>';
 const primaryDock=mount.querySelector('#spriteRemapPrimaryDock'),primaryPairs=mount.querySelector('#spriteRemapPairsPrimary'),overflowDock=mount.querySelector('.sprite-remap-overflow'),hiddenTools=overflowDock?.querySelector('.sprite-tools');primaryDock.querySelector('h4').textContent='Remappen 1–100';primaryDock.querySelector('p').textContent='Select a pair, then left-click a color for old/source or right-click for new/replacement.';primaryPairs.setAttribute('aria-label','Remappen pairs 1 through 100');if(hiddenTools)mount.append(hiddenTools);overflowDock?.remove();
 const tools=[['hand','✋','Move canvas'],['move','✥','Move selection'],['rect','▭','Rectangle selection'],['lasso','⌁','Free selection'],['polygon','⬡','Polygon selection · click vertices, Shift snaps 45°, Enter or double-click to finish, Escape to cancel'],['wand','✦','Magic wand'],['picker','⌾','Color picker · left primary, right secondary'],['pen','✎','Pen'],['eraser','⌫','Eraser (index 0)'],['remap','✎','Remappen pencil · replaces only the active old/source color with its new/replacement color'],['bucket','▰','Paint bucket']];const toolHost=mount.querySelector('.sprite-tools');for(const item of tools){const button=document.createElement('button');button.dataset.tool=item[0];button.title=item[2];dressSpriteTool(button,item[0]);button.onclick=()=>{tool=item[0];polygonPoints=[];polygonHover=null;refresh()};toolHost.append(button)}
 const brushReadout=document.createElement('output');brushReadout.id='spriteBrushReadout';brushReadout.className='sprite-brush-readout';brushReadout.setAttribute('aria-live','polite');mount.querySelector('#spriteBrushNumber').after(brushReadout);const canvas=mount.querySelector('#spriteCanvas'),ctx=canvas.getContext('2d'),viewport=mount.querySelector('#spriteViewport'),gridOverlay=document.createElement('div'),brushPreview=document.createElement('div');gridOverlay.className='sprite-pixel-grid';gridOverlay.setAttribute('aria-hidden','true');brushPreview.className='sprite-brush-preview';brushPreview.hidden=true;brushPreview.setAttribute('aria-hidden','true');viewport.append(gridOverlay,brushPreview);canvas.width=width;canvas.height=height;ctx.imageSmoothingEnabled=false;let brushCursor=null;
 let palette=model.colors||[],displayPalette=palette,paletteIndexMap=Array.from({length:256},(_,index)=>index),paletteIndexInverse=paletteIndexMap.slice(),dimUnselected=false,lightenUnselected=false,focusedIndexes=new Set();const setPaletteIndexMap=value=>{const next=Array.isArray(value)&&value.length===256?value.map(Number):[];if(next.length!==256||next.some((index,at)=>!Number.isInteger(index)||index<0||index>255||(at===0&&index!==0))||new Set(next).size!==256){paletteIndexMap=Array.from({length:256},(_,index)=>index)}else paletteIndexMap=next;paletteIndexInverse=Array(256);paletteIndexMap.forEach((current,stored)=>paletteIndexInverse[current]=stored)};const displayIndex=index=>index<0?0:paletteIndexMap[index],storageIndex=index=>paletteIndexInverse[index]??index,rgba=index=>palette[index]||[0,0,0,index===0?0:255],css=index=>{const c=rgba(index);return 'rgba('+c.slice(0,3).concat((c[3]??255)/255).join(',')+')'};
 function paintColors(table=palette){return Array.from({length:256},(_,index)=>{const slot=displayIndex(index);return (table[slot]||rgba(slot)).slice()})}
 function compositeAppearance(stack=layers){return compositeIndexedPaintLayers(stack,width,height,paintColors())}
 function composite(){return compositeAppearance().indices}
 function displayAppearance(){
   return compositeIndexedPaintLayers(layers,width,height,spriteDisplayColors(paintColors(displayPalette),model.opacityByIndex));
 }
  mount.readMakerPixel=function(clientX,clientY){
    if(!Number.isFinite(clientX)||!Number.isFinite(clientY))return null;
    if(!canvas)return null;
    const rect=canvas.getBoundingClientRect();
    if(!rect.width||!rect.height)return null;
    const x=Math.floor((clientX-rect.left)*width/rect.width),y=Math.floor((clientY-rect.top)*height/rect.height);
    if(x<0||y<0||x>=width||y>=height)return null;
    const at=y*width+x;
    const singleBase=Array.isArray(layers)&&layers.length===1&&layers[0]&&layers[0].visible!==false&&Number(layers[0].opacity??1)===1;
    if(singleBase&&base){
      const index=layers[0].pixels[at];
      if(!Number.isInteger(index)||index<0||index>255)return null;
      const table=spriteDisplayColors(paintColors(displayPalette),model.opacityByIndex);
      const rgba=(table[index]||[0,0,0,0]).slice();
      return{rgba,index,displayIndex:displayIndex(index),x,y};
    }
    const comp=displayAppearance();
    const rgba=Array.from(comp.rgba.subarray(at*4,at*4+4));
    if(rgba.length!==4)return null;
    return{rgba:rgba.slice(),index:null,displayIndex:null,x,y};
  };


 function copyVisibleSelection(){if(selection?.w===0)throw new Error('No pixels are selected.');const appearance=compositeAppearance(),clipboard=selectionClipboard(width,height,appearance.rgba,4,selection);clipboard.indices=new Int16Array(clipboard.width*clipboard.height).fill(-1);clipboard.colors=paintColors();const bounds=selection||{x:0,y:0,w:width,h:height};for(let y=0;y<bounds.h;y++)for(let x=0;x<bounds.w;x++)clipboard.indices[y*bounds.w+x]=appearance.indices[(y+bounds.y)*width+x+bounds.x];return clipboard}
 function flattenPaintLayers(stack=layers){const appearance=compositeAppearance(stack);return convertClipboard({width,height,rgba:appearance.rgba,indices:appearance.indices,colors:paintColors()},'indexed',paintColors()).pixels}

 function draw(){const appearance=displayAppearance(),pixels=appearance.indices,image=ctx.createImageData(width,height);for(let i=0;i<count;i++){const index=displayIndex(pixels[i]),c=appearance.rgba.subarray(i*4,i*4+4),at=i*4,unselected=focusedIndexes.size&&!focusedIndexes.has(index),shade=dimUnselected&&unselected?0.22:1,lighten=lightenUnselected&&unselected?0.62:0;image.data[at]=Math.round(c[0]*shade+(255-c[0])*lighten);image.data[at+1]=Math.round(c[1]*shade+(255-c[1])*lighten);image.data[at+2]=Math.round(c[2]*shade+(255-c[2])*lighten);image.data[at+3]=pixels[i]<0?0:c[3]}ctx.putImageData(image,0,0);if(selection?.w&&selection.h){drawPixelSelectionTint();ctx.save();ctx.strokeStyle='#fff';ctx.lineWidth=Math.max(.5,1/zoom);ctx.setLineDash([Math.max(1,2/zoom),Math.max(1,2/zoom)]);ctx.strokeRect(selection.x+.5/zoom,selection.y+.5/zoom,selection.w,selection.h);ctx.restore()}if(polygonPoints.length){ctx.save();ctx.strokeStyle='#fff';ctx.lineWidth=Math.max(.5,1/zoom);ctx.setLineDash([Math.max(1,2/zoom),Math.max(1,2/zoom)]);ctx.beginPath();ctx.moveTo(polygonPoints[0].x+.5,polygonPoints[0].y+.5);for(const vertex of polygonPoints.slice(1))ctx.lineTo(vertex.x+.5,vertex.y+.5);if(polygonHover)ctx.lineTo(polygonHover.x+.5,polygonHover.y+.5);ctx.stroke();ctx.restore()}canvas.style.transform='translate('+pan.x+'px,'+pan.y+'px) scale('+zoom+')';const gridVisible=pixelGrid&&zoom>=4;gridOverlay.hidden=!gridVisible;gridOverlay.style.width=(width*zoom)+'px';gridOverlay.style.height=(height*zoom)+'px';gridOverlay.style.transform='translate('+pan.x+'px,'+pan.y+'px)';gridOverlay.style.backgroundSize=zoom+'px '+zoom+'px';const brushTool=['pen','eraser','remap'].includes(tool),radius=Math.floor((brush-1)/2);brushPreview.hidden=!brushTool||!brushCursor;if(brushTool&&brushCursor){brushPreview.style.width=(brush*zoom)+'px';brushPreview.style.height=(brush*zoom)+'px';brushPreview.style.transform='translate('+(pan.x+(brushCursor.x-radius)*zoom)+'px,'+(pan.y+(brushCursor.y-radius)*zoom)+'px)'}mount.querySelector('#spriteZoom').value=String(Math.round(zoom*100));mount.querySelector('#spriteZoomText').textContent=Math.round(zoom*100)+'%';brushReadout.textContent=brush+' × '+brush+' px';mount.querySelector('#spritePixelGrid').setAttribute('aria-pressed',String(gridVisible));mount.querySelector('#spritePixelGrid').title=gridVisible?'Hide pixel grid':'Show pixel grid (zooms to 400% when needed)';const pickSummary=pixelSelectionSummary();if(pixelSelectionStatus.textContent!==pickSummary)pixelSelectionStatus.textContent=pickSummary;mount.querySelector('#spriteSelectionInfo').textContent=polygonPoints.length?'Polygon: '+polygonPoints.length+' vertices · Shift snaps 45° · Enter or double-click to finish · Escape to cancel':pickSummary}
 function serial(){return{key,tool,zoom,pan,brush,primary,secondary,contiguous,pixelGrid,expanded,remapSchema:2,pairs,activePair,activeLayer,layers:layers.map(item=>({id:item.id||(item.id=layerId()),name:item.name,pixels:Array.from(item.pixels),opacity:item.opacity,visible:item.visible,mask:item.mask?Array.from(item.mask):null}))}}
 function persist(){vscode.setState({...vscode.getState(),spriteEditor:serial()})}
 function copyLayers(){return layers.map(item=>({...item,pixels:Int16Array.from(item.pixels),mask:item.mask?Uint8Array.from(item.mask):null}))}
 function editState(withSelection=false){const state={layers:copyLayers(),activeLayer};if(withSelection)state.selection=selection;return state}
 function snapshot(withSelection=false){undo.push(editState(withSelection));if(undo.length>30)undo.shift();redo.length=0}
 function restore(stack,destination){
   if(!stack.length)return;
   const state=stack.pop(),withSelection=Object.hasOwn(state,"selection");
   destination.push(editState(withSelection));
   ({layers,activeLayer}=state);
   if(withSelection)selection=state.selection;
   refresh();
 }
 let layerReviewRevision=0, mergeReview=null;
 const mergeVisible=mount.querySelector('#spriteMergeVisible'),mergeAll=mount.querySelector('#spriteMergeAll');
 const mergeStatus=mount.querySelector('#spriteMergeStatus'),mergeDialog=document.createElement('dialog');
 mergeDialog.className='sprite-merge-dialog';
 mergeDialog.setAttribute('aria-labelledby','spriteMergeTitle');
 mergeDialog.innerHTML='<h3 id="spriteMergeTitle"></h3><p id="spriteMergeSummary"></p><div class="sprite-merge-previews"><figure><canvas role="img" aria-label="Current visible sprite"></canvas><figcaption>Current visible</figcaption></figure><figure><canvas role="img" aria-label="Reviewed merged sprite"></canvas><figcaption>After merge</figcaption></figure></div><ul aria-label="Paint layers in original order, bottom to top"></ul><p role="status" class="blocked" data-merge-message></p><div class="sprite-layer-row"><button type="button" data-merge-cancel autofocus>Cancel</button><button type="button" data-merge-apply>Merge layers</button></div>';
 mount.append(mergeDialog);
 const mergeCancel=mergeDialog.querySelector('[data-merge-cancel]'),mergeApply=mergeDialog.querySelector('[data-merge-apply]');
 const mergeMessage=mergeDialog.querySelector('[data-merge-message]');
 let mergeOpener=null;
 function showLayerPreview(canvas,rgba){
   canvas.width=width;canvas.height=height;
   const scale=Math.min(160/width,120/height);
   canvas.style.width=Math.max(1,Math.round(width*scale))+'px';
   canvas.style.height=Math.max(1,Math.round(height*scale))+'px';
   canvas.getContext('2d').putImageData(new ImageData(rgba,width,height),0,0);
 }
 function reviewMerge(includeHidden,opener){
   if(mergeDialog.open||transformDialog.open||layerPlaybackDialog.open)return;
   mergeStatus.textContent='';
   if(drag||polygonPoints.length||floatingPaste.active()){
     mergeStatus.textContent='Finish the current brush, selection or floating paste before merging layers.';return;
   }
   const colors=paintColors();
   let plan;
   try { plan=planIndexedPaintMerge(layers,width,height,colors,includeHidden); }
   catch(error){mergeStatus.textContent=error.message;return;}
   const targets=new Set(plan.input),hidden=layers.length-targets.size;
   mergeReview={plan,targets,includeHidden,colors:JSON.stringify(colors),revision:layerReviewRevision};
   mergeOpener=opener;
   mergeDialog.querySelector('#spriteMergeTitle').textContent=includeHidden?'Merge all paint layers':'Merge visible paint layers';
   const summary=includeHidden
     ? 'Includes hidden layers at their current opacity. The merged layer will be visible.'
     : 'Hidden layers stay separate in their order. The merged layer replaces the lowest visible layer, so showing an interleaved hidden layer can change overlap.';
   mergeDialog.querySelector('#spriteMergeSummary').textContent=summary+
     ' Merged layers’ edit masks are removed. Undo restores the original layers and masks.';
   const list=mergeDialog.querySelector('ul');
   list.replaceChildren();
   for(const layer of layers){
     const row=document.createElement('li');
     row.textContent=layer.name+' · '+(layer.visible?'Visible':'Hidden')+' · '+Math.round(layer.opacity*100)+'% opacity'+
       (layer.mask?' · edit mask':'')+' · '+(targets.has(layer)?'Merge':'Keep separate');
     list.append(row);
   }
   const [before,after]=mergeDialog.querySelectorAll('canvas');
   showLayerPreview(before,compositeIndexedPaintLayers(layers,width,height,colors).rgba);
   showLayerPreview(after,plan.rgba);
   mergeMessage.textContent='';
   mergeApply.disabled=false;
   mergeApply.textContent=includeHidden?'Merge all layers':'Merge visible layers';
   mergeApply.title=hidden?'Keep '+hidden+' hidden layer(s) separate':'Flatten the reviewed paint layers';
   mergeDialog.showModal();
   mergeCancel.focus();
 }
 mergeVisible.onclick=()=>reviewMerge(false,mergeVisible);
 mergeAll.onclick=()=>reviewMerge(true,mergeAll);
 mergeCancel.onclick=()=>mergeDialog.close();
 mergeDialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation()});
 mergeDialog.addEventListener('close',()=>{
   mergeReview=null;
   if(mergeOpener?.isConnected){
     const focus=mergeOpener.disabled?mount.querySelector('.sprite-layer-row.active button'):mergeOpener;
     focus?.focus();
   }
 });
 mergeApply.onclick=()=>{
   if(!mergeDialog.open)return;
   const review=mergeReview;
   if(!review||review.revision!==layerReviewRevision||JSON.stringify(paintColors())!==review.colors||
       !mount.isConnected||session.target?.filename!==filename||session.revision!==revision){
     mergeMessage.textContent='The sprite, layers or palette changed during review. Cancel and review the current layers again.';
     mergeApply.disabled=true;return;
   }
   const merged={id:layerId(),name:review.includeHidden?'Merged paint layers':'Merged visible layers',
     pixels:review.plan.pixels,opacity:1,visible:true,mask:null};
   const first=layers.indexOf(review.plan.input[0]);
   const next=layers.flatMap((layer,index)=>index===first?[merged]:review.targets.has(layer)?[]:[layer]);
   snapshot();
   layers=next;
   activeLayer=layers.indexOf(merged);
   refresh();
   mergeDialog.close();
   mergeStatus.textContent='Paint layers merged in the Workshop draft. Undo restores the previous stack.';
 };

 const transformDialog=document.createElement('dialog');
 transformDialog.className='sprite-merge-dialog';
 transformDialog.setAttribute('aria-labelledby','spriteTransformTitle');
 transformDialog.innerHTML='<h3 id="spriteTransformTitle"></h3><p data-transform-scope></p><label data-transform-rotation>Rotation <select><option value="rotate-cw">90° clockwise</option><option value="rotate-ccw">90° counterclockwise</option><option value="rotate-180">180°</option></select></label><div class="sprite-merge-previews"><figure><canvas role="img" aria-label="Active layer before transform"></canvas><figcaption>Active layer before</figcaption></figure><figure><canvas role="img" aria-label="Active layer after transform"></canvas><figcaption>Active layer after</figcaption></figure></div><p role="status" data-transform-message></p><div class="sprite-layer-row"><button type="button" data-transform-cancel autofocus>Cancel</button><button type="button" data-transform-apply>Apply to draft</button></div>';
 mount.append(transformDialog);
 const transformStatus=mount.querySelector('#spriteTransformStatus'),
   transformAngle=transformDialog.querySelector('select'),
   transformCancel=transformDialog.querySelector('[data-transform-cancel]'),
   transformApply=transformDialog.querySelector('[data-transform-apply]'),
   transformMessage=transformDialog.querySelector('[data-transform-message]');
 let transformReview=null;
 function transformReviewCurrent(review){
   return review&&mount.isConnected&&document.body.dataset.paletteRoute!=='editing'&&
     session.target?.filename===filename&&session.revision===revision&&review.revision===layerReviewRevision&&
     review.layer===layers[activeLayer]&&review.selection===selection&&review.colorsKey===JSON.stringify(paintColors())&&
     !drag&&!polygonPoints.length&&!floatingPaste.active();
 }
 function previewPixelTransform(){
   const review=transformReview;
   const after=transformDialog.querySelector('[aria-label="Active layer after transform"]');
   after.getContext('2d').clearRect(0,0,after.width,after.height);
   transformApply.disabled=true;
   if(!transformReviewCurrent(review)){
     transformMessage.textContent='The sprite, active layer, selection or palette changed. Cancel and open a fresh preview.';
     return;
   }
   review.operation=review.fixedOperation||transformAngle.value;
   review.plan=null;
   try { review.plan=planIndexedPixelTransform(review.layer,width,height,review.selection,review.operation); }
   catch(error){transformMessage.textContent=error.message;return;}
   const {pixels,pixelCount,changedPixels,beforeSize,afterSize}=review.plan;
   const appearance=compositeIndexedPaintLayers([{...review.layer,pixels,visible:true,opacity:1}],width,height,review.colors);
   showLayerPreview(after,appearance.rgba);
   transformMessage.textContent=pixelCount+' cells in scope · '+beforeSize.join(' × ')+' → '+afterSize.join(' × ')+
     ' · '+(changedPixels?changedPixels+' artwork cells change.':'No artwork cells change.');
   transformApply.disabled=!changedPixels;
 }
 function reviewPixelTransform(fixedOperation,opener){
   if(document.body.dataset.paletteRoute==='editing'||mergeDialog.open||transformDialog.open||layerPlaybackDialog.open)return;
   if(drag||polygonPoints.length||floatingPaste.active()){
     transformStatus.textContent='Finish or cancel the current canvas gesture first.';return;
   }
   const layer=layers[activeLayer],colors=paintColors();
   transformStatus.textContent='';
   transformReview={layer,selection,fixedOperation,opener,colors,colorsKey:JSON.stringify(colors),revision:layerReviewRevision};
   transformDialog.querySelector('#spriteTransformTitle').textContent=fixedOperation==='flip-x'?'Flip pixels horizontally':fixedOperation==='flip-y'?'Flip pixels vertically':'Rotate layer pixels';
   transformDialog.querySelector('[data-transform-scope]').textContent=layer.name+' · '+
     (selection?'Selected pixels':'Entire layer')+'. The preview isolates this layer at full opacity. Placement starts at the top-left of the current selection or layer. The artwork size and edit mask stay fixed.';
   transformDialog.querySelector('[data-transform-rotation]').hidden=Boolean(fixedOperation);
   transformAngle.value='rotate-cw';
   const before=transformDialog.querySelector('[aria-label="Active layer before transform"]');
   showLayerPreview(before,compositeIndexedPaintLayers([{...layer,visible:true,opacity:1}],width,height,colors).rgba);
   previewPixelTransform();
   transformDialog.showModal();
   (fixedOperation?transformCancel:transformAngle).focus();
 }
 transformAngle.onchange=previewPixelTransform;
 transformCancel.onclick=()=>transformDialog.close();
 transformDialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation()});
 transformDialog.addEventListener('close',()=>{if(transformDialog.open)return;const opener=transformReview?.opener;transformReview=null;opener?.focus()});
 transformApply.onclick=()=>{
   const review=transformReview;
   if(!transformDialog.open||transformApply.disabled||!review?.plan)return;
   if(!transformReviewCurrent(review)||review.operation!==(review.fixedOperation||transformAngle.value)){previewPixelTransform();return;}
   snapshot(true);
   review.layer.pixels=review.plan.pixels;
   if(review.plan.selection)selection={...review.plan.selection,layerId:review.layer.id};
   refresh();
   transformDialog.close();
   transformStatus.textContent='Pixels transformed in the Workshop draft. Undo restores the previous pixels and selection.';
 };
 for(const [id,operation] of [['spriteRotatePixels',null],['spriteFlipPixelsX','flip-x'],['spriteFlipPixelsY','flip-y']]){
   const button=mount.querySelector('#'+id);
   button.onclick=()=>reviewPixelTransform(operation,button);
 }
 const layerPlaybackOpener=mount.querySelector('#spritePlayLayers'),layerPlaybackDialog=document.createElement('dialog');
 layerPlaybackDialog.className='sprite-merge-dialog';
 layerPlaybackDialog.setAttribute('aria-labelledby','spriteLayerPlaybackTitle');
 layerPlaybackDialog.innerHTML='<h3 id="spriteLayerPlaybackTitle">Play visible paint layers</h3><p>Plays one layer at a time from bottom to top, using the current palette and each layer’s opacity.</p><figure><canvas role="img" aria-label="Paint layer playback frame" aria-describedby="spriteLayerPlaybackFrame"></canvas><figcaption id="spriteLayerPlaybackFrame" data-layer-frame></figcaption></figure><p role="status" data-layer-playback-status></p><label>Time per layer (ms) <input type="number" min="50" max="10000" step="1" value="250"></label><div class="sprite-layer-row"><button type="button" data-layer-prev>Previous</button><button type="button" data-layer-play>Play</button><button type="button" data-layer-next>Next</button><button type="button" data-layer-close>Close</button></div>';
 mount.append(layerPlaybackDialog);
 const playbackCanvas=layerPlaybackDialog.querySelector('canvas'),
   playbackFrame=layerPlaybackDialog.querySelector('[data-layer-frame]'),
   playbackStatus=layerPlaybackDialog.querySelector('[data-layer-playback-status]'),
   playbackInterval=layerPlaybackDialog.querySelector('input'),
   playbackButton=layerPlaybackDialog.querySelector('[data-layer-play]'),
   playbackClose=layerPlaybackDialog.querySelector('[data-layer-close]');
 let layerPlayback=null,layerPlaybackTimer;
 const playbackObserver=new MutationObserver(()=>{if(!playbackContextCurrent())closeLayerPlayback(false)});
 function playbackContextCurrent(){
   return Boolean(layerPlayback&&mount.isConnected&&!document.hidden&&
     document.body.dataset.paletteRoute===layerPlayback.route&&session.target?.filename===filename&&session.revision===revision);
 }
 function stopLayerPlayback(){
   clearTimeout(layerPlaybackTimer);
   layerPlaybackTimer=undefined;
   playbackButton.textContent='Play';
 }
 function hideLayerPlayback(){if(document.hidden)closeLayerPlayback(false)}
 function clearLayerPlayback(restoreFocus){
   stopLayerPlayback();
   playbackObserver.disconnect();
   document.removeEventListener('visibilitychange',hideLayerPlayback);
   const canFocus=restoreFocus&&playbackContextCurrent();
   layerPlayback=null;
   if(canFocus)layerPlaybackOpener.focus();
 }
 function closeLayerPlayback(restoreFocus=true){
   if(!layerPlayback)return;
   if(layerPlaybackDialog.open)layerPlaybackDialog.close();
   clearLayerPlayback(restoreFocus);
 }
 function renderLayerPlaybackFrame(){
   const {frames,position,colors}=layerPlayback,layer=frames[position];
   showLayerPreview(playbackCanvas,compositeIndexedPaintLayers([layer],width,height,colors).rgba);
   playbackFrame.textContent=(position+1)+' / '+frames.length+' · '+layer.name+' · '+Math.round(layer.opacity*100)+'% opacity';
 }
 function moveLayerPlaybackFrame(step){
   const {frames,position}=layerPlayback;
   layerPlayback.position=(position+step+frames.length)%frames.length;
   renderLayerPlaybackFrame();
 }
 function queueLayerPlayback(interval){
   layerPlaybackTimer=setTimeout(()=>{
     if(!playbackContextCurrent()){closeLayerPlayback(false);return;}
     moveLayerPlaybackFrame(1);
     queueLayerPlayback(interval);
   },interval);
 }
 function changeLayerPlaybackPosition(step){
   if(!playbackContextCurrent()){closeLayerPlayback(false);return;}
   stopLayerPlayback();
   moveLayerPlaybackFrame(step);
   playbackStatus.textContent='Paused on '+playbackFrame.textContent+'.';
 }
 layerPlaybackOpener.onclick=()=>{
   if(document.body.dataset.paletteRoute==='editing'||document.hidden||mergeDialog.open||transformDialog.open||layerPlaybackDialog.open)return;
   if(drag||polygonPoints.length||floatingPaste.active()){
     mergeStatus.textContent='Finish or cancel the current canvas gesture before playing layers.';return;
   }
   const frames=layers.filter(layer=>layer.visible);
   if(!frames.length){mergeStatus.textContent='Show a paint layer before playing layers.';return;}
   mergeStatus.textContent='';
   layerPlayback={frames,position:0,colors:paintColors(),route:document.body.dataset.paletteRoute};
   playbackButton.disabled=frames.length<2;
   for(const button of layerPlaybackDialog.querySelectorAll('[data-layer-next],[data-layer-prev]'))button.disabled=frames.length<2;
   playbackInterval.disabled=frames.length<2;
   playbackStatus.textContent=frames.length<2?'Show another layer to play a sequence.':'Paused. Choose Play or step through the layers.';
   renderLayerPlaybackFrame();
   layerPlaybackDialog.showModal();
   for(let node=mount.parentElement;node;node=node.parentElement)playbackObserver.observe(node,{childList:true});
   playbackObserver.observe(document.body,{childList:true,attributes:true,attributeFilter:['data-palette-route']});
   document.addEventListener('visibilitychange',hideLayerPlayback);
   (playbackButton.disabled?playbackClose:playbackButton).focus();
 };
 playbackButton.onclick=()=>{
   if(!playbackContextCurrent()){closeLayerPlayback(false);return;}
   if(layerPlaybackTimer!==undefined){stopLayerPlayback();playbackStatus.textContent='Paused on '+playbackFrame.textContent+'.';return;}
   if(!playbackInterval.checkValidity()||!Number.isInteger(playbackInterval.valueAsNumber)){
     playbackStatus.textContent='Enter a whole number from 50 to 10000 milliseconds.';playbackInterval.focus();return;
   }
   playbackButton.textContent='Pause';
   playbackStatus.textContent='Playing visible layers.';
   queueLayerPlayback(playbackInterval.valueAsNumber);
 };
 playbackInterval.oninput=()=>{if(layerPlaybackTimer!==undefined){stopLayerPlayback();playbackStatus.textContent='Paused. Choose Play to use the new timing.'}};
 layerPlaybackDialog.querySelector('[data-layer-prev]').onclick=()=>changeLayerPlaybackPosition(-1);
 layerPlaybackDialog.querySelector('[data-layer-next]').onclick=()=>changeLayerPlaybackPosition(1);
 playbackClose.onclick=()=>closeLayerPlayback();
 layerPlaybackDialog.addEventListener('keydown',event=>{if(event.key==='Escape')event.stopPropagation()});
 layerPlaybackDialog.addEventListener('cancel',event=>{event.preventDefault();closeLayerPlayback()});
 layerPlaybackDialog.addEventListener('close',()=>{if(!layerPlaybackDialog.open&&layerPlayback)clearLayerPlayback(true)});

 function activePixels(){return layers[activeLayer].pixels}
 function point(event){const r=canvas.getBoundingClientRect();return{x:Math.max(0,Math.min(width-1,Math.floor((event.clientX-r.left)/zoom))),y:Math.max(0,Math.min(height-1,Math.floor((event.clientY-r.top)/zoom)))}}
 const pixelSelectionStatus=mount.querySelector('#spritePixelSelectionStatus');
 let tintSelection,tintCanvas;
 function pixelSelectionSummary(){
   if(!selection)return 'No active pixel selection';
   if(selection.w===0)return 'No pixels selected. Deselect to edit without a pixel selection.';
   if(selection.layerId)return selection.pixelCount+' of '+count+' pixels selected on '+layers[activeLayer].name;
   return 'Selection '+selection.w+'×'+selection.h+' at '+selection.x+','+selection.y;
 }
 function drawPixelSelectionTint(){
   if(!selection.layerId||!selection.mask)return;
   if(tintSelection!==selection){
     tintSelection=selection;
     tintCanvas??=document.createElement('canvas');
     tintCanvas.width=width;tintCanvas.height=height;
     const tint=tintCanvas.getContext('2d'), image=tint.createImageData(width,height);
     for(let at=0;at<count;at++)if(selection.mask[at]){
       image.data[at*4]=190;image.data[at*4+1]=220;image.data[at*4+2]=255;image.data[at*4+3]=75;
     }
     tint.putImageData(image,0,0);
   }
   ctx.drawImage(tintCanvas,0,0);
 }
 function changePixelSelection(action){
   if(document.body.dataset.paletteRoute==='editing'||mergeDialog.open||transformDialog.open||layerPlaybackDialog.open)return;
   if(drag||polygonPoints.length||floatingPaste.active()){
     pixelSelectionStatus.textContent='Finish or cancel the current canvas gesture first.';
     return;
   }
   if(action==='deselect')selection=null;
   else {
     const bounds=action==='all'?{x:0,y:0,w:width,h:height,mask:null,pixelCount:count}:invertPixelSelection(width,height,selection);
     selection={...bounds,layerId:layers[activeLayer].id};
   }
   draw();
 }
 mount.querySelector('#spriteSelectAllPixels').onclick=()=>changePixelSelection('all');
 mount.querySelector('#spriteDeselectPixels').onclick=()=>changePixelSelection('deselect');
 mount.querySelector('#spriteInvertPixels').onclick=()=>changePixelSelection('invert');
 function inSelection(x,y){const mask=layers[activeLayer]?.mask;return pixelSelectionContains(selection,x,y,width)&&(!mask||mask[y*width+x])}
 function paintAt(x,y,value,remap=false){const p=activePixels(),radius=Math.floor((brush-1)/2),pair=pairs[activePair];if(remap&&(!Number.isInteger(pair?.from)||!Number.isInteger(pair?.to)))return;const from=storageIndex(pair.from),to=storageIndex(pair.to);for(let yy=y-radius;yy<y-radius+brush;yy++)for(let xx=x-radius;xx<x-radius+brush;xx++){if(xx<0||yy<0||xx>=width||yy>=height||!inSelection(xx,yy))continue;const at=yy*width+xx;if(!remap||p[at]===from)p[at]=remap?to:value}}
 function flood(x,y,value,onlyContiguous){const p=activePixels(),start=y*width+x,target=p[start];if(target===value)return;if(!onlyContiguous){for(let i=0;i<count;i++){const xx=i%width,yy=Math.floor(i/width);if(p[i]===target&&inSelection(xx,yy))p[i]=value}return}const queue=[start],seen=new Uint8Array(count);seen[start]=1;while(queue.length){const at=queue.pop(),xx=at%width,yy=Math.floor(at/width);if(p[at]!==target||!inSelection(xx,yy))continue;p[at]=value;for(const next of [at-1,at+1,at-width,at+width])if(next>=0&&next<count&&!seen[next]&&(next%width===xx||Math.floor(next/width)===yy)){seen[next]=1;queue.push(next)}}}
 function wand(x,y){const pixels=composite(),target=pixels[y*width+x],mask=new Uint8Array(count);if(!contiguous){let minX=width,minY=height,maxX=-1,maxY=-1;for(let i=0;i<count;i++)if(pixels[i]===target){mask[i]=1;const xx=i%width,yy=Math.floor(i/width);minX=Math.min(minX,xx);minY=Math.min(minY,yy);maxX=Math.max(maxX,xx);maxY=Math.max(maxY,yy)}selection=maxX<0?null:{x:minX,y:minY,w:maxX-minX+1,h:maxY-minY+1,mask};return}const queue=[y*width+x],seen=new Uint8Array(count);seen[queue[0]]=1;let minX=x,minY=y,maxX=x,maxY=y;while(queue.length){const at=queue.pop(),xx=at%width,yy=Math.floor(at/width);if(pixels[at]!==target)continue;mask[at]=1;minX=Math.min(minX,xx);minY=Math.min(minY,yy);maxX=Math.max(maxX,xx);maxY=Math.max(maxY,yy);for(const next of [at-1,at+1,at-width,at+width])if(next>=0&&next<count&&!seen[next]&&(next%width===xx||Math.floor(next/width)===yy)){seen[next]=1;queue.push(next)}}selection={x:minX,y:minY,w:maxX-minX+1,h:maxY-minY+1,mask}}
 function finishPolygon(){try{selection=polygonSelection(width,height,polygonPoints);polygonPoints=[];polygonHover=null;refresh()}catch(error){mount.querySelector('#spriteSelectionInfo').textContent=error.message||String(error)}}
 function renderLayers(){const root=mount.querySelector('#spriteLayers');root.textContent='';layers.forEach((layer,index)=>{const row=document.createElement('div');row.className='sprite-layer-row'+(index===activeLayer?' active':'');row.innerHTML='<button>'+esc(layer.name)+(layer.mask?' · masked':'')+'</button><label><input type="checkbox" '+(layer.visible?'checked':'')+'> visible</label><label>opacity <input type="range" min="0" max="100" value="'+Math.round(layer.opacity*100)+'"></label>';row.querySelector('button').onclick=()=>{activeLayer=index;refresh()};row.querySelector('input[type=checkbox]').onchange=e=>{layer.visible=e.target.checked;refresh()};row.querySelector('input[type=range]').onchange=e=>{layer.opacity=Number(e.target.value)/100;refresh()};root.append(row)});mount.querySelector('#spriteMaskStatus').textContent=layers[activeLayer]?.mask?'Active layer has a CS mask.':'No mask on active layer.'}
 function renderPairs(){const primaryRoot=primaryPairs;if(!primaryRoot?.isConnected)return;primaryRoot.textContent='';pairs.forEach((pair,index)=>{const cell=document.createElement('div');cell.className='remap-pair'+(index===activePair?' active':'');cell.setAttribute('role','group');cell.setAttribute('aria-selected',String(index===activePair));cell.setAttribute('aria-label','Remappen pair '+(index+1)+': old index '+(pair.from??'unset')+', new index '+(pair.to??'unset'));cell.title='Remappen '+(index+1)+': '+(pair.from??'unset')+' → '+(pair.to??'unset')+' · select this pair';for(const side of ['from','to']){const assigned=Number.isInteger(pair[side]),snapshot=pair[side+'Color'],swatch=Array.isArray(snapshot)?'rgba('+snapshot.slice(0,3).concat((snapshot[3]??255)/255).join(',')+')':assigned?css(pair[side]):'transparent',button=paintRemapSwatch(document.createElement('button'),swatch);button.style.borderStyle=assigned?'solid':'dashed';button.style.opacity=assigned?'1':'.58';button.title=(side==='from'?'Old/source':'New/replacement')+' '+(assigned?'index '+pair[side]:'unset')+' · select pair '+(index+1);button.setAttribute('aria-label',button.title);button.onclick=event=>{event.stopPropagation();activePair=index;tool='remap';refresh()};cell.append(button)}cell.onclick=()=>{activePair=index;tool='remap';refresh()};primaryRoot.append(cell)})}
 function refresh(){
  if(layerPlayback)closeLayerPlayback(false);
  if(layerExport.isOpen())layerExport.invalidate('The paint draft changed. Open a fresh layer review.',true);
  if(selection?.layerId&&selection.layerId!==layers[activeLayer]?.id)selection=null;
  layerReviewRevision++;mergeVisible.disabled=layers.filter(layer=>layer.visible).length<2;mergeAll.disabled=layers.length<2;markSpriteTool(toolHost,tool);canvas.className='sprite-canvas-'+tool+(drag?' dragging':'');mount.closest('.live-preview')?.classList.toggle('sprite-viewer-expanded',expanded);const expandButton=mount.querySelector('#spriteExpandViewer');if(expandButton){labelPalettePanelButton(expandButton,expanded?'↙':'↗',expanded?'Restore workspace':'Expand viewer',
  expanded?'Restore the Workshop layout':'Let the sprite canvas use the full Workshop area');expandButton.setAttribute('aria-pressed',String(expanded))}mount.querySelector('#spriteBrush').value=mount.querySelector('#spriteBrushNumber').value=String(brush);mount.querySelector('#spriteContiguous').checked=contiguous;mount.querySelector('#spritePrimaryIndex').value=String(primary);mount.querySelector('#spriteSecondaryIndex').value=String(secondary);mount.querySelector('#spritePrimary').style.background=css(primary);mount.querySelector('#spriteSecondary').style.background=css(secondary);mount.querySelector('#spriteUndo').disabled=!undo.length;mount.querySelector('#spriteRedo').disabled=!redo.length;renderLayers();renderPairs();draw();persist()}
 canvas.onpointerdown=event=>{if(globalThis.document?.body?.dataset?.paletteRoute==='editing'&&tool!=='hand'&&tool!=='picker'){tool='picker';refresh()}canvas.setPointerCapture(event.pointerId);const p=tool==='polygon'&&event.shiftKey?snapPolygonPoint(polygonPoints.at(-1),point(event),width,height):point(event),button=event.button===2?secondary:primary,rawSample=displayAppearance().indices[p.y*width+p.x],sampled=displayIndex(rawSample);brushCursor=p;if(tool==='polygon'){if(polygonPoints.length>=3&&Math.hypot(point(event).x-polygonPoints[0].x,point(event).y-polygonPoints[0].y)*zoom<=5){finishPolygon();return}if(!polygonPoints.length)selection=null;if(!polygonPoints.length||polygonPoints.at(-1).x!==p.x||polygonPoints.at(-1).y!==p.y)polygonPoints.push(p);polygonHover=null;viewport.focus();draw();return}if(tool==='hand'){drag={kind:'pan',x:event.clientX,y:event.clientY,start:{...pan}};refresh();return}if(tool==='picker'){if(event.button===2)secondary=sampled;else primary=sampled;mount.dispatchEvent(new CustomEvent('ikemaker-sprite-color-picked',{bubbles:true,detail:{index:sampled,button:event.button===2?2:0}}));refresh();return}if(tool==='wand'){wand(p.x,p.y);refresh();return}if(tool==='rect'||tool==='lasso'){drag={kind:tool,start:p,points:[p]};selection={x:p.x,y:p.y,w:1,h:1};draw();return}if(selection?.w===0)return;if(tool==='move'){if(!selection)return;snapshot();drag={kind:'move',start:p,source:layers.map(item=>Int16Array.from(item.pixels)),selection:{...selection}};return}snapshot();if(tool==='bucket')flood(p.x,p.y,storageIndex(button),contiguous);else paintAt(p.x,p.y,tool==='eraser'?0:storageIndex(button),tool==='remap');drag={kind:'paint',last:p};refresh()};
 canvas.onpointermove=event=>{const p=tool==='polygon'&&event.shiftKey?snapPolygonPoint(polygonPoints.at(-1),point(event),width,height):point(event);brushCursor=p;if(!drag){if(tool==='polygon'&&polygonPoints.length)polygonHover=p;draw();return}if(drag.kind==='pan'){pan={x:drag.start.x+event.clientX-drag.x,y:drag.start.y+event.clientY-drag.y};draw();return}if(drag.kind==='rect'||drag.kind==='lasso'){drag.points.push(p);const xs=drag.points.map(v=>v.x),ys=drag.points.map(v=>v.y),x=Math.min(...xs),y=Math.min(...ys);selection={x,y,w:Math.max(...xs)-x+1,h:Math.max(...ys)-y+1};draw();return}if(drag.kind==='move'){
 const dx=p.x-drag.start.x,dy=p.y-drag.start.y,s=drag.selection;
 if(s.layerId){
  const index=layers.findIndex(layer=>layer.id===s.layerId);
  if(index<0)return;
  const layer=layers[index], original=drag.source[index], mask=new Uint8Array(count), moves=[];
  layer.pixels.set(original);
  for(let y=s.y;y<s.y+s.h;y++)for(let x=s.x;x<s.x+s.w;x++){
   if(!pixelSelectionContains(s,x,y,width))continue;
   const from=y*width+x, tx=x+dx, ty=y+dy, inside=tx>=0&&ty>=0&&tx<width&&ty<height;
   const to=inside?ty*width+tx:-1;
   if(layer.mask&&(!layer.mask[from]||(inside&&!layer.mask[to]))){mask[from]=1;continue;}
   moves.push({from,to});
   if(inside)mask[to]=1;
  }
  for(const {from} of moves)layer.pixels[from]=-1;
  for(const {from,to} of moves)if(to>=0)layer.pixels[to]=original[from];
  selection={...indexedMaskSelection(width,height,mask,mask.reduce((n,bit)=>n+bit,0)),layerId:s.layerId};
  draw();return;
 }
 const newMask=s.mask?new Uint8Array(count):null;
 const selected=[];
 for(let yy=s.y;yy<s.y+s.h;yy++)for(let xx=s.x;xx<s.x+s.w;xx++){
  const from=yy*width+xx;if(!s.mask||s.mask[from])selected.push({from,x:xx+dx,y:yy+dy});
 }
 layers.forEach((layer,index)=>{
  layer.pixels.set(drag.source[index]);
  // Clear every source before writing any destination; overlapping moves are safe.
  for(const pixel of selected)layer.pixels[pixel.from]=-1;
  for(const pixel of selected)if(pixel.x>=0&&pixel.y>=0&&pixel.x<width&&pixel.y<height){
   const to=pixel.y*width+pixel.x;layer.pixels[to]=drag.source[index][pixel.from];if(newMask)newMask[to]=1;
  }
 });
 const left=Math.max(0,s.x+dx),top=Math.max(0,s.y+dy),right=Math.min(width,s.x+s.w+dx),bottom=Math.min(height,s.y+s.h+dy);
 selection=newMask?maskSelection(width,height,newMask):(right>left&&bottom>top?{x:left,y:top,w:right-left,h:bottom-top,mask:null}:null);
 draw();return;
 }if(drag.kind==='paint'){paintAt(p.x,p.y,tool==='eraser'?0:storageIndex(event.buttons===2?secondary:primary),tool==='remap');draw()}};
 canvas.ondblclick=event=>{if(tool!=='polygon')return;event.preventDefault();finishPolygon()};canvas.onpointerup=()=>{if(drag?.kind==='lasso'&&drag.points.length>2){const polygon=drag.points,mask=new Uint8Array(count),xs=polygon.map(p=>p.x),ys=polygon.map(p=>p.y),minX=Math.max(0,Math.min(...xs)),maxX=Math.min(width-1,Math.max(...xs)),minY=Math.max(0,Math.min(...ys)),maxY=Math.min(height-1,Math.max(...ys));for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){let inside=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if((a.y>y)!==(b.y>y)&&x<(b.x-a.x)*(y-a.y)/(b.y-a.y||1)+a.x)inside=!inside}if(inside)mask[y*width+x]=1}selection={x:minX,y:minY,w:maxX-minX+1,h:maxY-minY+1,mask}}drag=null;refresh()};canvas.onpointerleave=()=>{if(!drag){brushCursor=null;draw()}};canvas.onpointercancel=()=>{if(drag?.kind==='move'){layers.forEach((layer,index)=>{if(!drag.selection.layerId||layer.id===drag.selection.layerId)layer.pixels.set(drag.source[index])});selection=drag.selection;}drag=null;brushCursor=null;refresh()};canvas.oncontextmenu=event=>event.preventDefault();viewport.addEventListener('wheel',event=>{event.preventDefault();const old=zoom;zoom=Math.max(.25,Math.min(32,zoom*(event.deltaY<0?1.25:.8)));const r=viewport.getBoundingClientRect(),x=event.clientX-r.left,y=event.clientY-r.top;pan={x:x-(x-pan.x)*zoom/old,y:y-(y-pan.y)*zoom/old};refresh()},{passive:false});
 const setZoom=value=>{zoom=Math.max(.25,Math.min(32,value));refresh()};mount.querySelector('#spriteZoom').oninput=e=>setZoom(Number(e.target.value)/100);mount.querySelector('#spritePixelGrid').onclick=()=>{const visible=pixelGrid&&zoom>=4;if(visible)pixelGrid=false;else{pixelGrid=true;if(zoom<4)zoom=4}refresh()};mount.querySelector('#spriteExpandViewer').onclick=()=>{expanded=!expanded;refresh()};const zoomPreview=action=>{if(action==='in')setZoom(zoom*1.25);else if(action==='out')setZoom(zoom*.8);else if(action==='actual'){zoom=1;pan={x:20,y:20};refresh()}else{zoom=Math.max(.25,Math.min(32,Math.min((viewport.clientWidth-30)/width,(viewport.clientHeight-30)/height)));pan={x:(viewport.clientWidth-width*zoom)/2,y:(viewport.clientHeight-height*zoom)/2};refresh()}};
 for(const button of mount.querySelectorAll('[data-zoom]')){
  const action=button.dataset.zoom;
  if(data.templateCompanion){button.onclick=()=>zoomPreview(action);continue;}
  const label={out:'Zoom out',in:'Zoom in',actual:'100%',fit:'Fit'}[action],id={out:'paletteSpriteZoomOut',in:'paletteSpriteZoomIn',actual:'paletteSpriteZoomActual',fit:'paletteSpriteZoomFit'}[action];
  button.id=id;button.type='button';button.dataset.workshopPreviewZoom='';button.setAttribute('aria-label',label);
  const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');icon.setAttribute('focusable','false');icon.setAttribute('stroke','currentColor');icon.setAttribute('stroke-width','1.6');icon.setAttribute('stroke-linejoin','round');icon.setAttribute('stroke-linecap','round');icon.setAttribute('fill','none');icon.innerHTML=paletteZoomArt[action];
  const caption=document.createElement('span');caption.dataset.workshopZoomCaption='';caption.textContent=label;button.replaceChildren(icon,caption);
  const visiblePreview=()=>button.isConnected&&mount.isConnected&&mount===host.querySelector('#spriteEditorMount')&&host===sections.querySelector('[data-body=live-edit]')&&button.getClientRects().length>0&&viewport.clientWidth>0&&viewport.clientHeight>0;
  const current=()=>visiblePreview()&&live===model&&session.context.kind==='existing-sff'&&session.target?.filename===filename&&session.selection?.sprite?.physicalIndex===model.sprite.physicalIndex&&!live.candidateReadOnly&&!session.externalConflict&&!(session.stale&&(session.staleReasons||[]).includes('source'));
  button.title=label+' in the visible sprite preview';
  // Local viewing stays available for a visible retained preview. Only the shared menu needs current source authority.
  button.ikemakerToolbarUnavailable=()=>current()?'':'Open the current indexed sprite preview before using zoom.';
  button.onclick=()=>{if(visiblePreview())zoomPreview(action);};
  button.ikemakerToolbarRun=()=>{if(current())zoomPreview(action);};
 }
 const setBrush=value=>{brush=Math.max(1,Math.min(64,Number(value)||1));refresh()};mount.querySelector('#spriteBrush').oninput=e=>setBrush(e.target.value);mount.querySelector('#spriteBrushNumber').onchange=e=>setBrush(e.target.value);mount.querySelector('#spriteContiguous').onchange=e=>{contiguous=e.target.checked;refresh()};const setColor=(which,value)=>{if(which==='primary')primary=Math.max(0,Math.min(255,Number(value)||0));else secondary=Math.max(0,Math.min(255,Number(value)||0));refresh()};mount.querySelector('#spritePrimaryIndex').onchange=e=>setColor('primary',e.target.value);mount.querySelector('#spriteSecondaryIndex').onchange=e=>setColor('secondary',e.target.value);mount.querySelector('#spriteSwapColors').onclick=()=>{[primary,secondary]=[secondary,primary];refresh()};mount.querySelector('#spriteUndo').onclick=()=>restore(undo,redo);mount.querySelector('#spriteRedo').onclick=()=>restore(redo,undo);mount.querySelector('#spriteReset').onclick=()=>{snapshot();layers=[{name:'Base sprite',pixels:Int16Array.from(base),opacity:1,visible:true,mask:null}];activeLayer=0;selection=null;refresh()};
 mount.addEventListener('ikemaker-palette-preview',event=>{if(Array.isArray(event.detail?.colors)&&event.detail.colors.length===256){const prior=mergeReview||transformReview||layerPlayback||layerExport.isOpen()?JSON.stringify([paintColors(),paletteIndexMap]):null;palette=event.detail.colors.map(color=>color.slice());displayPalette=event.detail.displayColors?.length===256?event.detail.displayColors:palette;setPaletteIndexMap(event.detail.indexMap);if(prior!==null&&prior!==JSON.stringify([paintColors(),paletteIndexMap])){layerReviewRevision++;if(layerPlayback)closeLayerPlayback(false);if(layerExport.isOpen())layerExport.invalidate('The preview palette changed. Open a fresh layer review.',true)}dimUnselected=event.detail.dimUnselected===true;lightenUnselected=event.detail.lightenUnselected===true;focusedIndexes=new Set((event.detail.focusIndices||[]).map(Number).filter(Number.isInteger));draw();renderPairs();mount.querySelector('#spritePrimary').style.background=css(primary);mount.querySelector('#spriteSecondary').style.background=css(secondary)}});
 mount.querySelector('#spriteLayerAdd').onclick=()=>{snapshot();const pixels=new Int16Array(count);pixels.fill(-1);layers.push({name:'Layer '+(layers.length+1),pixels,opacity:1,visible:true,mask:null});activeLayer=layers.length-1;refresh()};mount.querySelector('#spriteLayerDuplicate').onclick=()=>{snapshot();const source=layers[activeLayer];layers.splice(activeLayer+1,0,{...source,id:layerId(),name:source.name+' copy',pixels:Int16Array.from(source.pixels),mask:source.mask?Uint8Array.from(source.mask):null});activeLayer++;refresh()};mount.querySelector('#spriteLayerUp').onclick=()=>{if(activeLayer>=layers.length-1)return;snapshot();[layers[activeLayer],layers[activeLayer+1]]=[layers[activeLayer+1],layers[activeLayer]];activeLayer++;refresh()};mount.querySelector('#spriteLayerDown').onclick=()=>{if(activeLayer<=0)return;snapshot();[layers[activeLayer],layers[activeLayer-1]]=[layers[activeLayer-1],layers[activeLayer]];activeLayer--;refresh()};mount.querySelector('#spriteLayerMerge').onclick=()=>{if(activeLayer<=0)return;snapshot();const top=layers[activeLayer],below=layers[activeLayer-1];let flattened;try{flattened=flattenPaintLayers([below,top])}catch(error){mount.querySelector('#spriteSelectionInfo').textContent='Merge needs exact palette colors. Adjust opacity or review mapping in Creator. '+error.message;return;}below.pixels=flattened;below.opacity=1;below.visible=true;layers.splice(activeLayer,1);activeLayer--;refresh()};mount.querySelector('#spriteLayerDelete').onclick=()=>{if(layers.length===1)return;snapshot();layers.splice(activeLayer,1);activeLayer=Math.max(0,activeLayer-1);refresh()};mount.querySelector('#spriteMaskFromSelection').onclick=()=>{if(!selection?.w||!selection.h)return mount.querySelector('#spriteMaskStatus').textContent='Select at least one pixel first.';snapshot();const mask=new Uint8Array(count);for(let y=selection.y;y<selection.y+selection.h;y++)for(let x=selection.x;x<selection.x+selection.w;x++){const at=y*width+x;if(!selection.mask||selection.mask[at])mask[at]=1}layers[activeLayer].mask=mask;refresh()};mount.querySelector('#spriteMaskClear').onclick=()=>{if(!layers[activeLayer].mask)return;snapshot();layers[activeLayer].mask=null;refresh()};
 mount.querySelector('#spriteReview').onclick=()=>{
  if(paletteIndexMap.some((index,at)=>index!==at)){
    mount.querySelector('#spriteSelectionInfo').textContent='Restore the stored index layout before reviewing a sprite replacement.';
    return;
  }
  let pixels;try{pixels=flattenPaintLayers()}catch(error){mount.querySelector('#spriteSelectionInfo').textContent='Visible layer colors need an explicit palette mapping. Adjust opacity or use Creator. '+error.message;return;}if(pixels.some(index=>index<0)&&paintColors()[0][3]!==0){mount.querySelector('#spriteSelectionInfo').textContent='Transparent pixels cannot use the opaque slot 0 of this palette. Review a transparent palette before replacing the sprite.';return;}const out=new Uint8Array(count);for(let i=0;i<count;i++)out[i]=pixels[i]<0?0:pixels[i];let binary='';for(let start=0;start<out.length;start+=32768)binary+=String.fromCharCode(...out.subarray(start,start+32768));post('spritePixelReview',{token:model.pixelPickToken,indices:btoa(binary),displayColors:paintColors()})};
 viewport.onkeydown=event=>{if(event.target!==viewport)return;if(tool==='polygon'&&event.key==='Backspace'){event.preventDefault();polygonPoints.pop();refresh()}else if(tool==='polygon'&&event.key==='Enter'){event.preventDefault();finishPolygon()}else if(tool==='polygon'&&event.key==='Escape'){event.preventDefault();polygonPoints=[];polygonHover=null;selection=null;refresh()}else if(event.key==='+'||event.key==='='){event.preventDefault();setBrush(brush+1)}else if(event.key==='-'){event.preventDefault();setBrush(brush-1)}else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'&&globalThis.document?.body?.dataset?.paletteRoute!=='editing'){event.preventDefault();restore(event.shiftKey?redo:undo,event.shiftKey?undo:redo)}else if(event.key==='Delete'&&selection&&globalThis.document?.body?.dataset?.paletteRoute!=='editing'){event.preventDefault();if(selection.w===0)return;snapshot();const p=activePixels();for(let y=selection.y;y<selection.y+selection.h;y++)for(let x=selection.x;x<selection.x+selection.w;x++)if(inSelection(x,y))p[y*width+x]=0;refresh()}else if(event.key==='Escape'&&!expanded){changePixelSelection('deselect')}};mount.addEventListener('keydown',event=>{if(event.key==='Escape'&&expanded){event.preventDefault();expanded=false;refresh()}});
 const assignSpriteIndex=(index,button=0,color=null)=>{index=Math.max(0,Math.min(255,Number(index)||0));let assigned={pair:activePair,index,side:button===2?'to':'from',from:pairs[activePair].from,to:pairs[activePair].to};if(tool==='remap')assigned=assignRemapIndex(pairs,activePair,index,button,color);else if(button===2)secondary=index;else primary=index;refresh();return{tool,...assigned}};const cloneUniqueRemap=entries=>{const unique=[];for(const entry of entries||[]){const index=Number(typeof entry==='object'?entry.index:entry),color=typeof entry==='object'&&Array.isArray(entry.color)?entry.color.slice(0,4):null;if(!Number.isInteger(index)||index<0||index>255||unique.some(item=>item.index===index))continue;unique.push({index,color});if(unique.length===100)break}pairs=Array.from({length:100},(_,index)=>{const entry=unique[index];return entry?{from:entry.index,to:entry.index,fromColor:entry.color?.slice()||null,toColor:entry.color?.slice()||null}:{from:null,to:null,fromColor:null,toColor:null}});activePair=0;tool='remap';refresh();return{count:unique.length}};mount.ikemakerUseSpriteIndex=assignSpriteIndex;primaryDock.ikemakerUseSpriteIndex=assignSpriteIndex;mount.ikemakerCloneUniqueRemap=cloneUniqueRemap;primaryDock.ikemakerCloneUniqueRemap=cloneUniqueRemap;mount.addEventListener('ikemaker-use-sprite-index',event=>{if(event.detail)event.detail.result=assignSpriteIndex(event.detail.index,event.detail.button,event.detail.color)});globalThis.ikemenSelectSpriteIndex=index=>assignSpriteIndex(index,0);globalThis.ikemenUseSpriteIndex=assignSpriteIndex;
 const pointerDownBeforeContext=canvas.onpointerdown;canvas.onpointerdown=event=>{if(event.button===2)return;pointerDownBeforeContext(event)};
 mount.ikemakerVisibleSwatches=()=>visibleLayerSwatchIndexes(layers,width,height,paintColors(),paletteIndexMap);
 let spriteContext=null;function dismissSpriteContext(event){if(spriteContext&&!spriteContext.contains(event.target))closeSpriteContext(false)}function closeSpriteContext(restoreFocus=true){if(!spriteContext)return;document.removeEventListener('pointerdown',dismissSpriteContext,true);spriteContext.remove();spriteContext=null;if(restoreFocus&&viewport.isConnected)viewport.focus()}
 canvas.oncontextmenu=event=>{event.preventDefault();closeSpriteContext();const p=point(event),sampled=displayIndex(displayAppearance().indices[p.y*width+p.x]),paletteTarget=exactSpritePalette(model),menu=document.createElement('div');spriteContext=menu;menu.setAttribute('role','menu');menu.setAttribute('aria-label','Sprite actions');menu.style.cssText='position:absolute;z-index:10;padding:6px;background:var(--vscode-editor-background);border:1px solid var(--vscode-panel-border);display:grid;gap:4px;max-width:100%';viewport.append(menu);const rect=viewport.getBoundingClientRect();menu.style.left=Math.max(0,Math.min(rect.width-240,event.clientX-rect.left))+'px';menu.style.top=Math.max(0,Math.min(rect.height-110,event.clientY-rect.top))+'px';
 const pick=document.createElement('button');pick.textContent='Select color under pointer';pick.setAttribute('role','menuitem');pick.onclick=()=>{primary=sampled;mount.dispatchEvent(new CustomEvent('ikemaker-sprite-color-picked',{bubbles:true,detail:{index:sampled,button:0}}));refresh();closeSpriteContext()};
 const paletteButton=document.createElement('button');paletteButton.textContent="Switch to this sprite's palette";paletteButton.setAttribute('role','menuitem');paletteButton.disabled=paletteTarget===null;paletteButton.title=paletteTarget===null?'Exact sprite palette is unavailable, or the retained draft must first be reset or applied.':'Select authored physical palette '+paletteTarget+'; does not alter the sprite palette assignment.';paletteButton.onclick=()=>{const current=exactSpritePalette(model);if(current===null)return;const selector=host.querySelector('#bankASelect');if(selector){selector.value=String(current);selector.dispatchEvent(new Event('change',{bubbles:true}))}post('paletteSelect',{value:current});closeSpriteContext()};
 const swatchItems=[['used-visible','Select colors used by this visible image'],['scope','Select colors used by saved sprite','current'],['scope','Select colors used by chosen sprites…','selected'],['scope','Select colors used by animation…','animation'],['scope','Select colors used by all sprites using this palette','family'],['variations','Grouped palette variations…'],['invert','Invert palette swatch selection'],['fill','Fill selected swatch RGB (Bank B)']].map(([action,label,scope])=>{const button=document.createElement('button');button.type='button';button.textContent=label;button.setAttribute('role','menuitem');button.onclick=()=>{try{const detail={action,scope};if(action==='used-visible')detail.indexes=mount.ikemakerVisibleSwatches();mount.dispatchEvent(new CustomEvent('ikemaker-palette-selection-action',{bubbles:true,detail}));closeSpriteContext(action!=='variations')}catch(error){mount.querySelector('#spriteSelectionInfo').textContent=error.message;closeSpriteContext()}};return button});
 menu.append(pick,paletteButton,...swatchItems);menu.style.maxHeight=Math.max(100,rect.height-12)+'px';menu.style.overflowY='auto';menu.style.top=Math.max(0,Math.min(rect.height-menu.offsetHeight-6,event.clientY-rect.top))+'px';menu.onkeydown=e=>{if(e.key==='Escape'||e.key==='Tab'){if(e.key==='Escape')e.preventDefault();closeSpriteContext()}else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();const items=[pick,paletteButton,...swatchItems].filter(item=>!item.disabled),at=items.indexOf(document.activeElement),next=e.key==='Home'?0:e.key==='End'?items.length-1:(at+(e.key==='ArrowUp'?-1:1)+items.length)%items.length;items[next].focus()}};document.addEventListener('pointerdown',dismissSpriteContext,true);pick.focus()};
 viewport.addEventListener('keydown',event=>{if(event.target!==viewport||!(event.key==='ContextMenu'||(event.shiftKey&&event.key==='F10')))return;event.preventDefault();const rect=canvas.getBoundingClientRect();canvas.oncontextmenu({preventDefault(){},clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2})});
 const replaceWhole=document.createElement('button');replaceWhole.textContent='Replace active pair in visible sprite';replaceWhole.title='Flatten the visible sprite into a new paint layer while replacing only the active old/source index. Existing layers are retained.';
 mount.querySelector('#spriteReview').before(replaceWhole);
 replaceWhole.onclick=()=>{const pair=pairs[activePair];if(!Number.isInteger(pair.from)||!Number.isInteger(pair.to)){mount.querySelector('#spriteSelectionInfo').textContent='Choose an old/source and new/replacement index in the active Remappen pair first.';return;}snapshot();const from=storageIndex(pair.from),to=storageIndex(pair.to);let pixels;try{pixels=Int16Array.from(flattenPaintLayers(),value=>value===from?to:value)}catch(error){mount.querySelector('#spriteSelectionInfo').textContent=error.message;return;}layers.push({name:'Replaced visible sprite',pixels,opacity:1,visible:true,mask:null});activeLayer=layers.length-1;selection=null;refresh();};
 const floatingPaste=installFloatingPaste({mount,viewport,canvas,context:ctx,width,height,kind:'indexed',
  point,read:()=>composite(),copy:copyVisibleSelection,selection:()=>selection,colors:()=>Array.from({length:256},(_,index)=>rgba(displayIndex(index)).slice()),redraw:()=>draw(),
  commit:floating=>{snapshot();const destination=new Int16Array(count).fill(-1),pasted=pastePixels(destination,width,height,floating,floating.x,floating.y);layers.push({name:'Pasted artwork',pixels:pasted,opacity:1,visible:true,mask:null});activeLayer=layers.length-1;selection=null;refresh();}
 });
 installCsControls({dock:primaryDock,maskPanel:mount.querySelector('details[data-editor-section="masks"]'),width,height,spriteToken:model.pixelPickToken,
  activeLayer:()=>layers[activeLayer],layers:()=>layers,paintColors,indexMap:()=>paletteIndexMap,displayIndex,storageIndex,
  paletteAuthority:()=>[session.target?.byteHash,session.selection?.palette,palette,paletteIndexMap],
  eligible:pixel=>inSelection(pixel%width,Math.floor(pixel/width)),
  getPairs:()=>pairs.map((pair,position)=>{if(pair.from===null&&pair.to===null)return null;if(pair.from===null||pair.to===null)throw Error('Complete or clear Remappen pair '+(position+1)+'.');return[pair.from,pair.to]}),
  setPairs:values=>{pairs=Array.from({length:100},(_,index)=>{const pair=values[index];return pair?{from:pair[0],to:pair[1],fromColor:null,toColor:null}:{from:null,to:null,fromColor:null,toColor:null}});activePair=0;refresh()},
  patchLayer:patch=>{snapshot();Object.assign(layers[activeLayer],patch);refresh()},
  selectedSwatches:()=>{if(typeof dualBankUi==='undefined')return[];const bank=dualBankUi.previewB?'B':'A';return dualBankUi.selection?.bank===bank?dualBankUi.selection.indices.slice():[]},
  selectSwatches:indexes=>mount.dispatchEvent(new CustomEvent('ikemaker-palette-selection-action',{bubbles:true,detail:{action:'used-visible',indexes}})),
  portable:model.csPortableAssets===true?(action,detail)=>{
   if(paletteIndexMap.some((slot,index)=>slot!==index)||JSON.stringify(palette)!==JSON.stringify(model.colors)||typeof dualBankUi!=='undefined'&&dualBankUi.previewB)throw Error('Use the saved Bank A palette for portable CS assets.');
   const basis={pixelToken:model.pixelPickToken,expectedHash:session.target?.byteHash,revision:session.revision};
   if(action)post(action,{...detail,...basis});
   return basis;
  }:null,
  scopedRemap:model.csScopedRemap===true?(scope,pairs,allowTransparency)=>{
   if(!pairs.some(Boolean))throw Error('Enter at least one complete remap pair.');
   if(paletteIndexMap.some((slot,index)=>slot!==index)||JSON.stringify(palette)!==JSON.stringify(model.colors)||typeof dualBankUi!=='undefined'&&dualBankUi.previewB)throw Error('Use the saved Bank A palette before reviewing a scoped remap.');
   post('spriteCsScopedRemap',{scope,pairs,allowTransparency,pixelToken:model.pixelPickToken,expectedHash:session.target?.byteHash,revision:session.revision});
  }:null
 });
 const exportNotice=mount.querySelector('#spriteLayerExportNotice');
 if(indexedLayerExportNotice?.token===model.pixelPickToken)exportNotice.textContent=indexedLayerExportNotice.text;
 const layerExport=installPaintLayerExport({mount,opener:mount.querySelector('#spriteSaveLayers'),post,
  canOpen:()=>document.body.dataset.paletteRoute!=='editing'&&!mergeDialog.open&&!transformDialog.open&&!layerPlaybackDialog.open,
  readLayers:()=>layers,readRevision:()=>layerReviewRevision,notice:message=>{exportNotice.textContent=message;},
  rendered:()=>{
   if(drag||polygonPoints.length||floatingPaste.active()||model.previewDirty||
      paletteIndexMap.some((slot,index)=>slot!==index)||JSON.stringify(palette)!==JSON.stringify(model.colors)||
      typeof dualBankUi!=='undefined'&&(dualBankUi.previewB||dualBankUi.bankAPhysical!==model.palette.physicalIndex))return null;
   return {pixelToken:model.pixelPickToken,palettePhysicalIndex:model.palette.physicalIndex,colors:paintColors()};
  },
  onWritten:result=>{
   if(result.previousPixelToken!==model.pixelPickToken||!result.nextPixelToken)return;
   const savedState=vscode.getState();
   if(savedState?.spriteEditor?.key!==key)return;
   vscode.setState({...savedState,spriteEditor:{...serial(),key:'sprite-edit:'+result.nextPixelToken}});
   indexedLayerExportHistory={filename,token:result.nextPixelToken,revision:result.nextSessionRevision,history};
   indexedLayerExportNotice={token:result.nextPixelToken,text:[result.message,result.warning].filter(Boolean).join(' ')};
  }
 });
 const drawBeforePaste=draw;draw=()=>{drawBeforePaste();floatingPaste.draw()};
 mount.paletteTaskHasDraft=()=>Boolean(drag||polygonPoints.length||floatingPaste.active()||layers.length!==1||
   layers[0].mask||!layers[0].visible||layers[0].opacity!==1||layers[0].name!=='Base sprite'||
   layers[0].pixels.some((index,at)=>index!==base[at])||pairs.some(pair=>pair.from!==null||pair.to!==null));
 refresh();return true;
}
function attachTruecolorSpriteEditor(host,model,post){
 const mount=host.querySelector('#spriteEditorMount');if(!mount||!model.available||!['rgb24','rgba32'].includes(model.pixelKind)||!model.rgbaPlane)return false;
 const width=model.sprite.width,height=model.sprite.height,count=width*height,base=decodeIndexPlane(model.rgbaPlane,count*4),key='sprite-truecolor:'+model.pixelPickToken,saved=vscode.getState()||{},retained=saved.spriteTruecolor?.key===key?saved.spriteTruecolor:null;
 let pixels=Uint8ClampedArray.from(base),zoom=Math.max(1,Math.min(16,Number(retained?.zoom)||Math.min(8,Math.max(1,Math.floor(360/Math.max(width,height)))))),tool='pen',brush=1,color=[255,0,0,255],selection=null,polygonPoints=[],hover=null,drag=false,undo=[],redo=[];
 if(retained?.pixels){try{const recovered=decodeIndexPlane(retained.pixels,count*4);pixels=Uint8ClampedArray.from(recovered);zoom=Math.max(1,Math.min(16,Number(retained.zoom)||zoom));tool=String(retained.tool||tool);brush=Math.max(1,Math.min(64,Number(retained.brush)||brush));if(Array.isArray(retained.color)&&retained.color.length===4)color=retained.color.map(value=>Math.max(0,Math.min(255,Number(value)||0)));}catch(_){pixels=Uint8ClampedArray.from(base)}}
 let wandContiguous=true;
 const encode=value=>{let binary='';for(let start=0;start<value.length;start+=32768)binary+=String.fromCharCode(...value.subarray(start,start+32768));return btoa(binary)};
 mount.innerHTML='<section class="sprite-stage-shell" aria-label="Truecolor sprite pixel editor"><h3>Truecolor pixel editor</h3><p class="muted">'+(model.pixelKind==='rgba32'?'RGBA32: color and alpha are edited exactly.':'RGB24: color is editable; alpha stays 255. Use SFF Creator for an explicit RGBA conversion.')+' Reviewed replacement opens in SFF Creator; the active archive stays unchanged until its candidate is validated and adopted.</p><div class="sprite-editor-bar"><button id="tcZoomOut" aria-label="Zoom out">−</button><output id="tcZoomText"></output><button id="tcZoomIn" aria-label="Zoom in">＋</button><label>Brush <input id="tcBrush" type="number" min="1" max="64" value="1"></label></div><div class="sprite-tools" role="toolbar" aria-label="Truecolor pixel tools"></div><div class="sprite-viewport" id="tcViewport" tabindex="0" aria-label="Truecolor sprite canvas; arrow keys do not change pixels"><canvas id="tcCanvas" aria-label="Editable truecolor pixels"></canvas></div><div class="sprite-color-row"><label>Color <input id="tcColor" type="color" value="#ff0000"></label><label>Alpha 0–255 <input id="tcAlpha" type="number" min="0" max="255" value="255" '+(model.pixelKind==='rgb24'?'disabled':'')+'></label><output id="tcPicked" aria-live="polite"></output></div><div class="sprite-editor-bar"><button id="tcUndo">Undo</button><button id="tcRedo">Redo</button><button id="tcReset">Reset pixels</button><button id="tcReview">Review Sprite Replacement…</button></div><p id="tcStatus" role="status" aria-live="polite">Click pixels to edit. Polygon: click vertices, Shift snaps 45°, Enter or double-click to finish, Escape to cancel.</p></section>';
 const $=id=>mount.querySelector('#'+id),canvas=$('tcCanvas'),viewport=$('tcViewport'),ctx=canvas.getContext('2d'),tools=mount.querySelector('.sprite-tools');canvas.width=width;canvas.height=height;ctx.imageSmoothingEnabled=false;viewport.style.overflow='auto';canvas.style.position='relative';
 for(const [id,label,title] of [['pen','✎','Paint RGBA pixels'],['picker','⌾','Pick exact RGBA pixel'],['bucket','▰','Fill contiguous exact RGBA pixels'],['move','✥','Move selection'],['rect','▭','Rectangle selection'],['lasso','⌁','Free selection'],['wand','✦','Magic wand'],['polygon','⬡','Polygon selection: click vertices, Shift snaps 45°, Enter or double-click to finish'],...(model.pixelKind==='rgba32'?[['eraser','⌫','Clear RGB and alpha to transparent black']]:[])]){const button=document.createElement('button');button.dataset.tool=id;button.title=title;dressSpriteTool(button,id);button.onclick=()=>{tool=id;polygonPoints=[];hover=null;refresh()};tools.append(button)}
 const inSelection=(x,y)=>!selection||x>=selection.x&&y>=selection.y&&x<selection.x+selection.w&&y<selection.y+selection.h&&(!selection.mask||selection.mask[y*width+x]);
 const point=event=>{const box=canvas.getBoundingClientRect();return{x:Math.max(0,Math.min(width-1,Math.floor((event.clientX-box.left)/zoom))),y:Math.max(0,Math.min(height-1,Math.floor((event.clientY-box.top)/zoom)))}};
 const at=(x,y)=>(y*width+x)*4,rgbaAt=(x,y)=>Array.from(pixels.subarray(at(x,y),at(x,y)+4)),same=(x,y,value)=>rgbaAt(x,y).every((channel,index)=>channel===value[index]);
 const save=()=>vscode.setState({...vscode.getState(),spriteTruecolor:{key,pixels:encode(pixels),zoom,tool,brush,color}});
 const snapshot=()=>{undo.push(Uint8ClampedArray.from(pixels));if(undo.length>20)undo.shift();redo=[]};
 const restore=(from,to)=>{if(!from.length)return;to.push(Uint8ClampedArray.from(pixels));pixels=from.pop();refresh();save()};
 function draw(){const image=ctx.createImageData(width,height);image.data.set(pixels);ctx.putImageData(image,0,0);if(selection){ctx.save();ctx.strokeStyle='#fff';ctx.lineWidth=1/zoom;ctx.setLineDash([2/zoom,2/zoom]);ctx.strokeRect(selection.x,selection.y,selection.w,selection.h);ctx.restore()}if(polygonPoints.length){ctx.save();ctx.strokeStyle='#fff';ctx.lineWidth=1/zoom;ctx.setLineDash([2/zoom,2/zoom]);ctx.beginPath();ctx.moveTo(polygonPoints[0].x+.5,polygonPoints[0].y+.5);for(const vertex of polygonPoints.slice(1))ctx.lineTo(vertex.x+.5,vertex.y+.5);if(hover)ctx.lineTo(hover.x+.5,hover.y+.5);ctx.stroke();ctx.restore()}canvas.style.transform='none';canvas.style.width=(width*zoom)+'px';canvas.style.height=(height*zoom)+'px'}
 function refresh(){markSpriteTool(tools,tool);$('tcZoomText').textContent=Math.round(zoom*100)+'%';$('tcZoomOut').disabled=zoom<=1;$('tcZoomIn').disabled=zoom>=16;$('tcUndo').disabled=!undo.length;$('tcRedo').disabled=!redo.length;$('tcBrush').value=String(brush);$('tcColor').value='#'+color.slice(0,3).map(value=>value.toString(16).padStart(2,'0')).join('');$('tcAlpha').value=String(color[3]);$('tcStatus').textContent=polygonPoints.length?'Polygon: '+polygonPoints.length+' vertices · Shift snaps 45° · Enter or double-click to finish · Escape to cancel':selection?'Selection '+selection.w+'×'+selection.h+' at '+selection.x+','+selection.y:'Click pixels to edit. Alpha is '+(model.pixelKind==='rgba32'?'preserved exactly':'fixed at 255')+'.';draw()}
 function paint(x,y,value){const radius=Math.floor((brush-1)/2);for(let yy=y-radius;yy<y-radius+brush;yy++)for(let xx=x-radius;xx<x-radius+brush;xx++)if(xx>=0&&yy>=0&&xx<width&&yy<height&&inSelection(xx,yy))pixels.set(value,at(xx,yy))}
 function flood(x,y,value){const original=rgbaAt(x,y);if(original.every((channel,index)=>channel===value[index]))return;const queue=[y*width+x],seen=new Uint8Array(count);seen[queue[0]]=1;while(queue.length){const current=queue.pop(),xx=current%width,yy=Math.floor(current/width);if(!inSelection(xx,yy)||!same(xx,yy,original))continue;pixels.set(value,at(xx,yy));for(const next of[current-1,current+1,current-width,current+width])if(next>=0&&next<count&&!seen[next]&&(next%width===xx||Math.floor(next/width)===yy)){seen[next]=1;queue.push(next)}}}
 const colorTools=document.createElement('div'),sourceColor=document.createElement('input'),sourceAlpha=document.createElement('input'),replaceWhole=document.createElement('button'),wandScope=document.createElement('input'),sourceLabel=document.createElement('label'),alphaLabel=document.createElement('label'),wandLabel=document.createElement('label');
 sourceColor.type='color';sourceColor.value='#ff0000';sourceColor.setAttribute('aria-label','Whole-sprite source color');sourceAlpha.type='number';sourceAlpha.min=0;sourceAlpha.max=255;sourceAlpha.value=255;sourceAlpha.disabled=model.pixelKind==='rgb24';sourceAlpha.setAttribute('aria-label','Whole-sprite source alpha');wandScope.type='checkbox';wandScope.checked=true;wandScope.onchange=()=>{wandContiguous=wandScope.checked};
 sourceLabel.append('Source color ',sourceColor);alphaLabel.append('Source alpha ',sourceAlpha);wandLabel.append(wandScope,' Contiguous wand');replaceWhole.textContent='Replace source in whole sprite';colorTools.append(sourceLabel,alphaLabel,replaceWhole,wandLabel);viewport.after(colorTools);
 replaceWhole.onclick=()=>{const alpha=Number(sourceAlpha.value);if(!Number.isInteger(alpha)||alpha<0||alpha>255){$('tcStatus').textContent='Enter a source alpha from 0 through 255.';return;}const from=[1,3,5].map(index=>parseInt(sourceColor.value.slice(index,index+2),16)).concat(model.pixelKind==='rgb24'?255:alpha);snapshot();for(let pixel=0;pixel<count;pixel++)if(from.every((channel,index)=>pixels[pixel*4+index]===channel))pixels.set(color,pixel*4);refresh();save();};
 function finishPolygon(){try{selection=polygonSelection(width,height,polygonPoints);polygonPoints=[];hover=null;refresh()}catch(error){$('tcStatus').textContent=error.message||String(error)}}
 canvas.onpointerdown=event=>{if(event.button!==0)return;const p=tool==='polygon'&&event.shiftKey?snapPolygonPoint(polygonPoints.at(-1),point(event),width,height):point(event);canvas.setPointerCapture(event.pointerId);if(tool==='polygon'){if(polygonPoints.length>=3&&Math.hypot(point(event).x-polygonPoints[0].x,point(event).y-polygonPoints[0].y)*zoom<=5){finishPolygon();return}if(!polygonPoints.length)selection=null;if(!polygonPoints.length||polygonPoints.at(-1).x!==p.x||polygonPoints.at(-1).y!==p.y)polygonPoints.push(p);hover=null;viewport.focus();refresh();return}if(tool==='wand'){selection=wandPixelSelection(width,height,pixels,4,p.x,p.y,wandContiguous);viewport.focus();refresh();return}if(tool==='move'&&selection){snapshot();drag={kind:'move',start:p,source:Uint8ClampedArray.from(pixels),selection:{...selection}};viewport.focus();return}if(tool==='rect'||tool==='lasso'){selection={x:p.x,y:p.y,w:1,h:1};drag={kind:tool,start:p,points:[p]};viewport.focus();refresh();return}if(tool==='picker'){color=rgbaAt(p.x,p.y);$('tcPicked').textContent='Pixel '+p.x+','+p.y+': '+color.join(', ');refresh();save();return}snapshot();const value=tool==='eraser'?[0,0,0,0]:color;if(tool==='bucket'){flood(p.x,p.y,value);drag=false;save()}else{paint(p.x,p.y,value);drag={kind:'paint'}}viewport.focus();refresh()};
 canvas.onpointermove=event=>{const p=tool==='polygon'&&event.shiftKey?snapPolygonPoint(polygonPoints.at(-1),point(event),width,height):point(event);if(tool==='polygon'&&polygonPoints.length){hover=p;draw();return}if(drag?.kind==='move'){const moved=movePixelSelection(drag.source,width,height,4,drag.selection,p.x-drag.start.x,p.y-drag.start.y,model.pixelKind==='rgb24'?[0,0,0,255]:[0,0,0,0]);pixels=moved.pixels;selection=moved.selection;draw();return}if(drag?.kind==='rect'||drag?.kind==='lasso'){drag.points.push(p);const x=Math.min(p.x,drag.start.x),y=Math.min(p.y,drag.start.y);selection={x,y,w:Math.abs(p.x-drag.start.x)+1,h:Math.abs(p.y-drag.start.y)+1};draw()}else if(drag?.kind==='paint'){paint(p.x,p.y,tool==='eraser'?[0,0,0,0]:color);draw()}};
 canvas.onpointerup=()=>{if(drag?.kind==='lasso'){try{selection=polygonSelection(width,height,drag.points)}catch(_){selection=null;}}if(drag?.kind==='paint'||drag?.kind==='move')save();drag=false;refresh()};canvas.onpointercancel=()=>{if(drag?.kind==='move'){pixels=Uint8ClampedArray.from(drag.source);selection=drag.selection;}if(drag?.kind==='paint')save();drag=false;refresh()};canvas.ondblclick=event=>{if(tool==='polygon'){event.preventDefault();finishPolygon()}};
 viewport.onkeydown=event=>{if(event.target!==viewport)return;if(tool==='polygon'&&event.key==='Backspace'){event.preventDefault();polygonPoints.pop();refresh()}else if(tool==='polygon'&&event.key==='Enter'){event.preventDefault();finishPolygon()}else if(event.key==='Delete'&&selection&&model.pixelKind==='rgba32'){event.preventDefault();snapshot();for(let y=selection.y;y<selection.y+selection.h;y++)for(let x=selection.x;x<selection.x+selection.w;x++)if(inSelection(x,y))pixels.set([0,0,0,0],at(x,y));refresh();save()}else if(event.key==='Escape'){event.preventDefault();polygonPoints=[];hover=null;selection=null;refresh()}else if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();restore(event.shiftKey?redo:undo,event.shiftKey?undo:redo)}};
 $('tcColor').oninput=event=>{const value=event.target.value;color=[1,3,5].map(index=>parseInt(value.slice(index,index+2),16)).concat(color[3]);save()};$('tcAlpha').onchange=event=>{color[3]=Math.max(0,Math.min(255,Number(event.target.value)||0));refresh();save()};$('tcBrush').onchange=event=>{brush=Math.max(1,Math.min(64,Number(event.target.value)||1));refresh();save()};$('tcZoomOut').onclick=()=>{zoom=Math.max(1,zoom/2);refresh();save()};$('tcZoomIn').onclick=()=>{zoom=Math.min(16,zoom*2);refresh();save()};$('tcUndo').onclick=()=>restore(undo,redo);$('tcRedo').onclick=()=>restore(redo,undo);$('tcReset').onclick=()=>{snapshot();pixels=Uint8ClampedArray.from(base);selection=null;refresh();save()};$('tcReview').onclick=()=>post('spritePixelReview',{token:model.pixelPickToken,pixels:encode(pixels)});
 const floatingPaste=installFloatingPaste({mount,viewport,canvas,context:ctx,width,height,kind:model.pixelKind,
  point,read:()=>pixels,selection:()=>selection,redraw:()=>draw(),
  commit:floating=>{snapshot();pixels=pastePixels(pixels,width,height,floating,floating.x,floating.y);selection=null;refresh();save();}
 });
 const drawBeforePaste=draw;draw=()=>{drawBeforePaste();floatingPaste.draw()};
 mount.paletteTaskHasDraft=()=>Boolean(drag||polygonPoints.length||floatingPaste.active()||pixels.some((value,at)=>value!==base[at]));
 if(model.reviewEdges?.length){
   zoom=16;tool='picker';
   const markers=document.createElement('div'),bar=document.createElement('div');
   markers.style.cssText='position:absolute;inset:0;pointer-events:none';
   bar.className='sprite-editor-bar';bar.textContent='Review opacity at ';
   viewport.before(bar);viewport.append(markers);
   const marks=model.reviewEdges.map(i=>{
     const x=i%width,y=Math.floor(i/width),mark=document.createElement('span'),button=document.createElement('button');
     mark.style.cssText='position:absolute;box-sizing:border-box;border:2px solid #ffdc40;box-shadow:inset 0 0 0 1px #222;pointer-events:none';
     markers.append(mark);button.textContent=x+','+y;button.title='Source opacity '+base[i*4+3]+' / 255';
     const center=()=>mark.scrollIntoView({block:'center',inline:'center'});
     button.onclick=center;bar.append(button);return {x,y,mark,center};
   });
   const paint=draw;draw=()=>{paint();for(const {x,y,mark} of marks){Object.assign(mark.style,{left:(canvas.offsetLeft+x*zoom)+'px',top:(canvas.offsetTop+y*zoom)+'px',width:zoom+'px',height:zoom+'px'})}};
   const reveal=()=>{if(!viewport.isConnected||!viewport.clientHeight)return;draw();marks[0].center()};
   requestAnimationFrame(reveal);const settle=setTimeout(reveal,450);viewport.addEventListener('pointerdown',()=>clearTimeout(settle),{once:true});
 }
 refresh();return true;
}
function activatePaletteSpriteEditor(){
 const host=document.querySelector('[data-body="live-edit"]'),preview=host?.querySelector('.live-preview');
 if (!preview || !live?.available || live.pixelKind) indexedSpriteHistory = null;
 if(host&&preview&&live?.available&&!preview.dataset.spriteEditorAttempted&&!preview.querySelector('.sprite-editor')){const comparison=preview.querySelector(':scope > .palette-ab-comparison');comparison?.remove();const fallback=preview.innerHTML;preview.dataset.spriteEditorAttempted='loading';try{preview.innerHTML='<div id="spriteEditorMount">'+fallback+'</div>';if((live.pixelKind?attachTruecolorSpriteEditor(host,live,post):attachLiveSpriteEditor(host,live,post))!==true)throw new Error('The selected sprite does not expose an exact editable pixel plane.');preview.dataset.spriteEditorAttempted='ready'}catch(error){preview.dataset.spriteEditorAttempted='failed';preview.innerHTML=fallback+'<p class="blocked" role="alert">Image tools could not start: '+esc(error.message||String(error))+'</p>'}finally{if(comparison)preview.append(comparison)}}
 enhanceDualPaletteLayout();
 if(typeof focusPendingSffPaintLayer==='function')focusPendingSffPaintLayer();
 syncPaletteSpriteZoom();
}
${require('./palette_workshop_index_drag').paletteIndexDrag.toString()}
function enhanceDualPaletteLayout(){
 const grid=document.querySelector('#layoutGrid'),snapshot=migration?.snapshot;
 if(!grid||!snapshot||grid.closest('.dual-palette-layout'))return;
 const authority=snapshot.authority,plan=snapshot.plan,selected=new Set(session.migration?.selectedSourceIndexes||[]),host=grid.parentElement;
 if(!authority?.colors||authority.colors.length!==256||!plan?.slots)return;
 const layout=document.createElement('div');layout.className='dual-palette-layout';
 const sourcePanel=document.createElement('section');sourcePanel.className='dual-palette-panel';sourcePanel.innerHTML='<h4>1 · Source indexes</h4><p class="muted" data-ikm-help="Source index help" data-ikm-help-mode="popover">The original 256 indexes stay fixed. Choose or drag a source color.</p><div class="dual-palette-grid" role="grid" aria-label="Original source palette indexes"></div><p class="dual-palette-readout" aria-live="polite"></p>';
 const destinationPanel=document.createElement('section');destinationPanel.className='dual-palette-panel';destinationPanel.innerHTML='<h4>2 · Destination indexes</h4><p class="muted" data-ikm-help="Index placement help" data-ikm-help-mode="popover">Choose where that source index should go. The displaced color swaps into its old slot.</p>';
 grid.classList.remove('topology-grid');grid.classList.add('dual-palette-grid');grid.setAttribute('aria-label','Rearranged destination palette indexes');
 destinationPanel.append(grid);layout.append(sourcePanel,destinationPanel);host.insertBefore(layout,host.querySelector('fieldset'));
 const sourceGrid=sourcePanel.querySelector('.dual-palette-grid'),readout=sourcePanel.querySelector('.dual-palette-readout');
 const colorCss=value=>'rgba('+value.slice(0,3).concat((value[3]??255)/255).join(',')+')';
 const selectSource=index=>{if(index!==0)post('migrationSelect',{sourceIndexes:[index]})};
 authority.colors.forEach((color,index)=>{const button=document.createElement('button');button.type='button';{const css=colorCss(color);button.style.setProperty('background',(color[3]??255)<255?'linear-gradient('+css+','+css+'),repeating-conic-gradient(#9a9a9a 0 25%,#d8d8d8 0 50%) 0 0/8px 8px':css,'important')}button.classList.toggle('selected',selected.has(index));button.classList.toggle('locked',index===0);button.title='Source index '+index+(index===0?' · transparent index is locked':' · choose or drag');button.setAttribute('aria-label',button.title);button.setAttribute('aria-selected',String(selected.has(index)));button.onclick=()=>selectSource(index);sourceGrid.append(button)});
 const chosen=[...selected].filter(index=>index!==0);readout.textContent=chosen.length===1?'Source '+chosen[0]+' selected · now choose a destination index.':chosen.length?'Choose one source index for exact placement.':'Choose or drag a source index.';
 [...grid.children].forEach((button,destination)=>{const slot=plan.slots[destination],source=slot?.kind==='source'?slot.sourceIndex:null;button.textContent='';button.dataset.destinationIndex=String(destination);button.classList.toggle('locked',destination===0);button.onclick=()=>{if(destination===0)return;if(chosen.length===1)post('migrationPlace',{sourceIndex:chosen[0],destinationIndex:destination});else if(source!==null&&source!==0)selectSource(source)};button.title='Destination index '+destination+(source!==null?' currently contains source '+source:' · '+(slot?.kind||'empty'))+(destination===0?' · locked':'');button.setAttribute('aria-label',button.title)});
 paletteIndexDrag({layout,sourceGrid,grid,colors:authority.colors,slots:plan.slots,revision:plan.revision,say:text=>{readout.textContent=text},place:(sourceIndex,destinationIndex)=>{if(migration?.snapshot?.headByteHash!==snapshot.headByteHash){readout.textContent='The layout changed during the drag. Nothing was moved.';return}post('migrationPlace',{sourceIndex,destinationIndex})}});
 const next=document.createElement('div');next.className='dual-palette-next';next.innerHTML='<span class="muted" data-ikm-help="Template layout help" data-ikm-help-mode="popover">After arranging indexes, build a visible template image from this exact layout.</span><button type="button">Create / Update Palette Template…</button>';next.querySelector('button').onclick=()=>{activeTier='advanced';activeMode='template';activeStep='source';chooseExperience('advanced');showWorkflow()};layout.after(next);
}
let paletteEnhancementQueued=false;function queuePaletteEnhancements(){if(paletteEnhancementQueued)return;paletteEnhancementQueued=true;requestAnimationFrame(()=>{paletteEnhancementQueued=false;activatePaletteSpriteEditor()})}const paletteSpriteObserver=new MutationObserver(queuePaletteEnhancements);paletteSpriteObserver.observe(sections,{childList:true,subtree:true});
const paletteZoomObserver=new MutationObserver(syncPaletteSpriteZoom);paletteZoomObserver.observe(sections,{attributes:true,attributeFilter:['hidden','open'],subtree:true});paletteZoomObserver.observe(document.body,{attributes:true,attributeFilter:['data-palette-route','data-palette-group']});queuePaletteEnhancements();
`; }

module.exports = { styles, clientScript, decodeIndexPlane, spriteDisplayColors, assignRemapIndex, paintRemapSwatch, exactSpritePalette };
