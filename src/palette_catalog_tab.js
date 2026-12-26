'use strict';

// Reuse the actual sibling generators at module runtime; never inline their output.
const { paletteCatalogSectionHtml, catalogClientDefinitions, catalogClientWiring } = require('./palette_catalog_view');
const { clientScript: movementClientScript } = require('./palette_catalog_movement');

const NS = 'ikmCat-';
const ROOT_ID = 'ikmCatalogTab';
const STORE = 'paletteCatalogTabs';

function namespaceMarkup(html) {
  return html
    .replace(/\bid="([\w-]+)"/g, 'id="' + NS + '$1"')
    .replace(/\baria-describedby="([^"]+)"/g, (m, value) => 'aria-describedby="' + value.trim().split(/\s+/).map(id => NS + id).join(' ') + '"')
    .replace('id="' + NS + 'palettes" class="palette-catalog hidden"', 'id="' + ROOT_ID + '" class="palette-catalog"');
}

function scopeClient(source) {
  return source
    .replace(/document\.getElementById\(/g, 'getEl(')
    .replace(/document\.querySelector(All)?\(/g, 'root.querySelector$1(')
    .replace(/\bid="([\w-]+)"/g, 'id="' + NS + '$1"');
}

function tabHtml() {
  return namespaceMarkup(paletteCatalogSectionHtml());
}

function tabClient() {
  const scaffoldHead = `
  const NS='${NS}',STORE='${STORE}';
  const getEl=id=>root.querySelector('#'+NS+id);
  const vscode={
    getState(){const all=api.getState()||{};return Object.assign({},(all[STORE]||{})[ownerKey])},
    setState(patch){const all=api.getState()||{},buckets=Object.assign({},all[STORE]);buckets[ownerKey]=Object.assign({},buckets[ownerKey],patch);api.setState(Object.assign({},all,{[STORE]:buckets}))},
    postMessage(message){
      if(message.type==='savePaletteMetadata'){
        const row=catalogById();
        message.stableId=row?.stableId;
        message.previousName=row?.comment||row?.name||'';
      }
      if(message.type==='focusTool')message.tool=message.tool||'';
      send({expectedHash:model.sourceHash,revision:model.sessionRevision,...message});
    }
  };
  const identity=item=>item.group+','+item.number;
  let requestError=null;
  const paletteList=getEl('paletteList'),catalogStatus=getEl('paletteCatalogStatus');
  const retained=vscode.getState();
  let tab='palettes';
  let catalogSelection=retained.catalogSelection||'';
  let catalogFilters=retained.catalogFilters||{query:'',group:'',from:'',through:'',linked:false,unused:false,duplicates:false,sort:'coordinate'};
  let model=initial;
  let visible=!root.hidden,dirty=false;
`;
  const scaffoldTail = `
  // A short inspector must expose rows and their preview before optional controls.
  function disclosure(title, controls) {
    const box=document.createElement('details'),summary=document.createElement('summary');
    summary.textContent=title;
    controls.before(box);box.append(summary,controls);
  }
  const filters=root.querySelector('.catalog-controls');
  filters.before(getEl('paletteFind'));
  const floatCatalog=document.createElement('button');
  floatCatalog.type='button';floatCatalog.textContent='↗';
  floatCatalog.title='Float Palette Browser';floatCatalog.setAttribute('aria-label',floatCatalog.title);
  floatCatalog.onclick=()=>globalThis.ikmFloatVisibleCatalog?.();
  const findRow=document.createElement('div');
  findRow.style.cssText='display:flex;align-items:center;gap:3px';
  const search=getEl('paletteFind');
  search.style.minWidth='0';
  search.before(findRow);findRow.append(search,floatCatalog);
  disclosure('Group, filters and sort',filters);
  disclosure('Marks and view order',root.querySelector('.tool-links'));
  root.querySelector('.catalog-actions').append(getEl('paletteDeleteUnused'));
  const draw=renderCatalog;
  renderCatalog=function paint(){
    const active=document.activeElement,focusId=active&&root.contains(active)?active.id:'',scroll=paletteList.scrollTop;
    const focusedRow=paletteList.contains(active) && active.closest('[data-palette-id]')?.dataset.paletteId;
    draw();
    if(focusedRow){
      const row=Array.from(paletteList.querySelectorAll('button[data-palette-id]')).find(r=>r.dataset.paletteId===focusedRow);
      if(row)row.focus({preventScroll:true});
    }
    paletteList.scrollTop=scroll;
    if(focusId){const back=root.querySelector('[id="'+focusId+'"]');if(back&&document.activeElement!==back&&typeof back.focus==='function')back.focus({preventScroll:true})}
  };
  return{
    snapshot:catalogView.snapshot,restore:catalogView.restore,
    update(next,key=ownerKey){
      const source=next&&(next.model||next);
      if(!source||!Array.isArray(source.palettes))return;
      if(source.filename!==model.filename || source.sessionRevision<model.sessionRevision)return;
      // A successful refresh can return the identical model after a draft is reverted.
      if(requestError!==null){
        if(catalogStatus.textContent===requestError)catalogStatus.textContent='';
        catalogStatus.classList.remove('catalog-error');
        requestError=null;
      }
      if(key!==ownerKey){ ownerKey=key;catalogPreviewDrop.refuse(); }
      if(source.sessionRevision===model.sessionRevision && JSON.stringify(source)===JSON.stringify(model))return;
      model=source;
      const pick=catalogPreviewDrop.accept(model);
      const actual=model.selection?.palette;
      const row=actual&&model.palettes.find(p=>p.physicalIndex===actual.physicalIndex&&p.group===actual.group&&p.number===actual.number);
      if(pick||row){catalogSelection=pick||row.stableId;saveCatalogState()}
      if(!visible){dirty=true;return}
      dirty=false;renderCatalog();
    },
    status(message,error){
      catalogStatus.textContent=String(message||'');
      requestError=error?catalogStatus.textContent:null;
      catalogStatus.classList.toggle('catalog-error',Boolean(error));
      if(error)catalogPreviewDrop.refuse();
    },
    hide(){visible=false;tab='';catalogPreviewDrop.update();root.hidden=true},
    show(){if(visible)return;visible=true;tab='palettes';root.hidden=false;catalogPreviewDrop.update();if(dirty){dirty=false;renderCatalog()}}
  };
`;
  return 'function mountPaletteCatalog(root, api, ownerKey, initial, send) {' +
    scaffoldHead +
    scopeClient(catalogClientDefinitions()) + '\n' +
    scopeClient(catalogClientWiring()) + '\n' +
    scopeClient(movementClientScript()) + '\n' +
    scaffoldTail + '\n}';
}

module.exports = { tabHtml, tabClient };
