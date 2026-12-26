'use strict';
// Fit the sidebar's actual width. Keep the drop target next to the list at every size.
function tabStyle(){return `
#ikmCatalogTab.palette-catalog{display:grid;grid-template-columns:minmax(0,1fr);gap:8px;padding:8px;font-size:12px;color:var(--vscode-foreground,ButtonText);background:var(--vscode-sideBar-background,var(--vscode-editor-background,Canvas))}
#ikmCatalogTab *{box-sizing:border-box;min-width:0;max-width:100%}
#ikmCatalogTab :is(button,input,select,label){font:inherit;line-height:1.3}
#ikmCatalogTab :is(button,input,select){height:22px;padding:0 5px;border-radius:3px;min-height:0;color:var(--vscode-foreground,ButtonText);background:var(--vscode-input-background,Field);border:1px solid var(--vscode-input-border,var(--vscode-panel-border,GrayText))}
#ikmCatalogTab button{cursor:pointer;color:var(--vscode-button-secondaryForeground,var(--vscode-foreground,ButtonText));background:var(--vscode-button-secondaryBackground,var(--vscode-button-background,ButtonFace))}
#ikmCatalogTab button:hover:not(:disabled){background:var(--vscode-button-secondaryHoverBackground,ButtonShadow)}
#ikmCatalogTab button:disabled{opacity:.5;cursor:default}
#ikmCatalogTab select{padding-inline-end:2px}
#ikmCatalogTab input[type=search]{appearance:none;-webkit-appearance:none}
#ikmCatalogTab input[type=number]{width:100%}
#ikmCatalogTab input[type=checkbox]{width:13px;height:13px;padding:0;vertical-align:-2px}
#ikmCatalogTab label{display:inline-flex;align-items:center;gap:4px;white-space:normal;flex-wrap:wrap;overflow-wrap:anywhere}
#ikmCatalogTab :is(h3,p),#ikmCatalogTab .note{margin:0}
#ikmCatalogTab h3{font-size:12px;font-weight:600}
#ikmCatalogTab .note,#ikmCatalogTab .muted{font-size:11px;color:var(--vscode-descriptionForeground,GrayText);overflow-wrap:anywhere}
#ikmCatalogTab .catalog-controls{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:4px;align-items:center}
#ikmCatalogTab .catalog-controls>*{min-width:0}
#ikmCatalogTab .catalog-controls .wide,#ikmCatalogTab .catalog-controls input[type=search],#ikmCatalogTab #ikmCat-paletteDeleteUnused,#ikmCatalogTab #ikmCat-paletteClearFilters{grid-column:1/-1}
#ikmCatalogTab .catalog-controls label{grid-column:span 2;justify-self:start;max-width:100%}
#ikmCatalogTab .catalog-list{display:block;padding:0}
#ikmCatalogTab .catalog-row{display:grid;width:100%;text-align:left;grid-template-columns:40px minmax(0,1fr);grid-auto-rows:min-content;align-items:center;gap:2px 6px;padding:4px 5px;margin:0 0 3px;cursor:pointer;touch-action:pan-y;overflow-wrap:anywhere}
#ikmCatalogTab .catalog-row:has(.palette-move-handle){grid-template-columns:14px 40px minmax(0,1fr)}
#ikmCatalogTab .catalog-row>img,#ikmCatalogTab .catalog-mini-swatch{align-self:center}
#ikmCatalogTab .catalog-row img{width:16px;height:16px;image-rendering:pixelated;background:var(--vscode-editor-background,Canvas)}
#ikmCatalogTab .catalog-mini-swatch{display:grid;grid-template-columns:repeat(16,1fr);grid-template-rows:repeat(16,1fr);width:40px;height:40px;aspect-ratio:1;touch-action:none;user-select:none;background:var(--vscode-editorWidget-background,Canvas)}
#ikmCatalogTab .catalog-mini-swatch>span{aspect-ratio:1;min-width:0}
#ikmCatalogTab .catalog-row .note{font-size:11px}
#ikmCatalogTab>.catalog-detail{display:grid;gap:6px;align-content:start}
#ikmCatalogTab .catalog-preview{display:grid;place-items:center;padding:4px;max-height:112px;overflow:clip;background:var(--vscode-editorWidget-background,var(--vscode-editor-background,Canvas))}
#ikmCatalogTab .catalog-preview img{max-width:100%;max-height:104px;image-rendering:pixelated}
#ikmCatalogTab .catalog-swatch{display:grid;grid-template-columns:repeat(16,minmax(0,1fr));background:var(--vscode-editorWidget-background,Canvas);touch-action:pan-y}
#ikmCatalogTab .catalog-swatch>span{aspect-ratio:1;min-width:0}
#ikmCatalogTab label.wide{display:grid;gap:3px}
#ikmCatalogTab .catalog-actions{display:grid;grid-template-columns:minmax(0,1fr);gap:4px}
#ikmCatalogTab .catalog-actions>button{width:100%}
#ikmCatalogTab .catalog-drop{display:grid;gap:5px;padding:6px;border:1px dashed var(--vscode-focusBorder,GrayText);border-radius:4px;background:var(--vscode-editorWidget-background,transparent)}
#ikmCatalogTab .catalog-drop:has(>div){grid-template-columns:minmax(0,1fr)}
#ikmCatalogTab .catalog-drop>div{grid-column:1/-1}
#ikmCatalogTab #ikmCat-palettePreview,#ikmCatalogTab .catalog-preview~*{grid-column:1/-1}
#ikmCatalogTab #ikmCat-paletteCatalogStatus.catalog-error{color:var(--vscode-errorForeground,var(--vscode-editorError-foreground,red))}
#ikmCatalogTab .catalog-row.active{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px;font-weight:600;color:var(--vscode-list-activeSelectionForeground,var(--vscode-foreground,HighlightText));background:var(--vscode-list-activeSelectionBackground,var(--vscode-list-hoverBackground,Highlight))}
#ikmCatalogTab .catalog-row.active .note{color:inherit;opacity:.85}
#ikmCatalogTab .catalog-row.marked{box-shadow:inset 3px 0 0 var(--vscode-charts-yellow,var(--vscode-focusBorder,Highlight))}
#ikmCatalogTab .catalog-row.dragging,#ikmCatalogTab .palette-move-handle:active{opacity:.55}
#ikmCatalogTab .palette-move-handle{cursor:grab;touch-action:none}
#ikmCatalogTab .catalog-preview img.catalog-preview-drop-active,#ikmCatalogTab #ikmCat-palettePreview.catalog-preview-drop-active{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:2px;background:var(--vscode-list-hoverBackground,transparent)}
#ikmCatalogTab .catalog-drop.catalog-preview-drop-active,#ikmCatalogTab .catalog-drop:is(:hover,:focus-visible):not([hidden]){border-color:var(--vscode-focusBorder,Highlight);background:var(--vscode-list-hoverBackground,transparent)}
#ikmCatalogTab :focus-visible{outline:1px solid var(--vscode-focusBorder,Highlight);outline-offset:1px}
#ikmCatalogTab :is(button,input,select,[tabindex]):focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:1px}
#ikmCatalogTab .catalog-drop:focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:2px}
#ikmCatalogTab :focus:not(:focus-visible){outline:none}
#ikmCatalogTab [hidden]{display:none!important}
@media (forced-colors:active){
  #ikmCatalogTab{background:Canvas}
  #ikmCatalogTab :is(button,input,select,.catalog-row,.catalog-drop,.catalog-preview,.catalog-swatch){border-color:CanvasText}
  #ikmCatalogTab .catalog-row.active{background:Highlight;color:HighlightText;outline-color:Highlight}
  #ikmCatalogTab .catalog-row.active .note{color:HighlightText}
  #ikmCatalogTab :is(.catalog-mini-swatch,.catalog-swatch)>span{forced-color-adjust:none}
  #ikmCatalogTab .catalog-row.marked{box-shadow:inset 3px 0 0 Highlight}
  #ikmCatalogTab :is(.catalog-preview img.catalog-preview-drop-active,.catalog-drop.catalog-preview-drop-active,.catalog-drop:focus-visible,.catalog-row:focus-visible,.catalog-drop:is(:hover,:focus-visible):not([hidden])){outline-color:Highlight;border-color:Highlight}
  #ikmCatalogTab :focus-visible{outline-color:Highlight}}
#ikmCatalogTab[hidden]{display:none!important}
#ikmCatalogTab.palette-catalog{container-type:inline-size;box-sizing:border-box;width:100%;padding:4px;gap:4px;overflow-wrap:anywhere}
#ikmCatalogTab button{white-space:normal;height:auto;min-height:22px;overflow-wrap:anywhere}
#ikmCatalogTab .catalog-row{grid-template-columns:40px minmax(0,1fr);height:auto}
#ikmCatalogTab .palette-move-handle{padding:6px 0!important}
#ikmCatalogTab .catalog-list{max-height:clamp(96px,27vh,240px);overflow:auto;scroll-padding:3px;padding:2px}
#ikmCatalogTab .tool-links{display:flex;flex-wrap:wrap;gap:3px;margin-block:4px}
#ikmCatalogTab .tool-links span{width:100%}
#ikmCatalogTab .catalog-detail{display:contents}
#ikmCatalogTab .catalog-preview{order:0;grid-row:2;max-height:none;overflow:visible;gap:6px}
#ikmCatalogTab .catalog-preview img[src]:not([src=""]){order:-1;width:100%;height:clamp(56px,15vh,104px);object-fit:contain}
#ikmCatalogTab .palette-associated-sprites{display:grid;width:100%;gap:4px}
#ikmCatalogTab #ikmCat-paletteFind{width:100%}
#ikmCatalogTab summary{cursor:pointer;padding:3px 2px}
#ikmCatalogTab .catalog-drop{display:block}
#ikmCatalogTab .catalog-drop label{display:grid;width:100%}
#ikmCatalogTab .catalog-swatch{max-width:224px;justify-self:center;width:100%}
#ikmCatalogTab .catalog-controls>select:last-of-type{grid-column:1/-1}
@container (min-width:350px){
 #ikmCatalogTab .catalog-controls{grid-template-columns:repeat(3,minmax(0,1fr))}
 #ikmCatalogTab .catalog-controls label,#ikmCatalogTab .catalog-controls>select:last-of-type{grid-column:auto}
 #ikmCatalogTab .catalog-actions{grid-template-columns:repeat(3,minmax(0,1fr))}
}
`;}
module.exports={tabStyle};
