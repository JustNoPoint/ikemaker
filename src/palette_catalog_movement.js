'use strict';
function clientScript() { return `const catalogView=(()=>{
  ${require('./list_drag_client').clientScript()}
  const moveRows=(${require('./view_list_move').moveSelectedRows.toString()}),archiveKey=()=>String(model.filename||'').replace(/\\\\/g,'/').toLowerCase();let activeKey=archiveKey(),views=retained.paletteViews||{},order=views[activeKey]?.order||[],marks=new Set(views[activeKey]?.marks||[]),last=null;
  const sort=document.getElementById('paletteSort'),option=document.createElement('option');option.value='custom';option.textContent='Saved view order';sort.append(option);
  const controls=document.createElement('div');controls.className='tool-links';controls.setAttribute('aria-label','Move palette display rows');controls.innerHTML='<span>View order only · Ctrl+click marks rows</span><button id="paletteMoveStart">Move to Start</button><button id="paletteMoveEnd">Move to End</button><label>Position <input id="paletteMovePosition" type="number" min="1" step="1" value="1" style="width:5em"></label><button id="paletteMoveAt">Move to Position</button><button id="paletteMoveUndo" disabled>Undo Move</button><button id="paletteMoveClear">Clear Marks</button>';paletteList.before(controls);
  function reconcile(){if(activeKey!==archiveKey()){activeKey=archiveKey();views=vscode.getState()?.paletteViews||{};order=views[activeKey]?.order||[];marks=new Set(views[activeKey]?.marks||[]);last=null;document.getElementById('paletteMoveUndo').disabled=true}const ids=model.palettes.map(item=>item.stableId),valid=new Set(ids);order=order.filter(id=>valid.has(id));for(const id of ids)if(!order.includes(id))order.push(id);for(const id of marks)if(!valid.has(id))marks.delete(id)}
  function persist(){views={...views,[activeKey]:{order:order.slice(),marks:[...marks]}};vscode.setState({...vscode.getState(),paletteViews:views,paletteViewOrder:order,paletteMoveMarks:[...marks]})}
  const oldCompare=catalogCompare;catalogCompare=(a,b)=>catalogFilters.sort==='custom'?order.indexOf(a.stableId)-order.indexOf(b.stableId):oldCompare(a,b);
  function selected(){const current=catalogById()?.stableId;return marks.size?[...marks]:current?[current]:[]}
  function move(position,chosen=selected()){try{reconcile();const before=order.slice(),plan=moveRows(order,chosen,position);if(!plan.changed){catalogStatus.textContent='These palette rows are already at that position.';return}last=before;order=plan.order;catalogFilters.sort='custom';saveCatalogState();persist();renderCatalog();document.getElementById('paletteMoveUndo').disabled=false;catalogStatus.textContent='Moved '+plan.count+' palette display row(s). Palette identities, colors, and physical archive order are unchanged.'}catch(error){catalogStatus.textContent=error.message}}
  const beforeRender=renderCatalog;renderCatalog=()=>{reconcile();const result=beforeRender();for(const row of paletteList.querySelectorAll('[data-palette-id]')){const id=row.dataset.paletteId;row.classList.toggle('marked',marks.has(id));row.setAttribute('aria-pressed',String(marks.has(id)));const handle=document.createElement('span');handle.className='palette-move-handle';handle.dataset.paletteId=id;handle.textContent='↕';handle.title='Drag to move this palette in saved view order';handle.style.cssText='padding:8px;cursor:grab;touch-action:none';row.prepend(handle)}const field=document.getElementById('paletteMovePosition');field.max=String(Math.max(1,order.length-selected().length+1));field.setAttribute('aria-label','Position in full palette list ('+order.length+' rows)');field.title='Position counts the full list of '+order.length+' palettes, including filtered rows';const visibleIds=new Set([...paletteList.querySelectorAll('.catalog-row')].map(row=>row.dataset.paletteId)),hidden=[...marks].filter(id=>!visibleIds.has(id)).length;if(hidden)catalogStatus.textContent+=' · '+hidden+' marked row(s) are hidden by filters and will also move';return result};
  paletteList.addEventListener('click',event=>{const row=event.target.closest('[data-palette-id]');if(!row||!event.ctrlKey&&!event.metaKey)return;event.preventDefault();event.stopImmediatePropagation();const id=row.dataset.paletteId;if(marks.has(id))marks.delete(id);else marks.add(id);persist();renderCatalog()},true);
  document.getElementById('paletteMoveStart').onclick=()=>move(1);document.getElementById('paletteMoveEnd').onclick=()=>move(order.length-selected().length+1);document.getElementById('paletteMoveAt').onclick=()=>move(Number(document.getElementById('paletteMovePosition').value));document.getElementById('paletteMovePosition').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();document.getElementById('paletteMoveAt').click()}};document.getElementById('paletteMoveClear').onclick=()=>{marks.clear();persist();renderCatalog()};document.getElementById('paletteMoveUndo').onclick=()=>{if(!last)return;order=last;last=null;reconcile();persist();renderCatalog();document.getElementById('paletteMoveUndo').disabled=true};
  paletteList.addEventListener('dragstart',event=>{if(event.target.closest('.palette-move-handle'))event.preventDefault()});
  paletteList.addEventListener('keydown',event=>{if(!event.altKey||!['ArrowUp','ArrowDown'].includes(event.key))return;event.preventDefault();const chosen=selected(),start=Math.min(...chosen.map(id=>order.indexOf(id)).filter(index=>index>=0))+1,maximum=order.length-chosen.length+1;move(Math.max(1,Math.min(maximum,start+(event.key==='ArrowUp'?-1:1))),chosen)});
  installListDrag({root:paletteList,selector:'.palette-move-handle',targetSelector:'[data-palette-id]',preventNative:true,edgeVelocity:listEdgeVelocity,drop:(source,target,after)=>{reconcile();const id=source.dataset.paletteId,targetId=target.dataset.paletteId,chosen=marks.has(id)?[...marks]:[id],remaining=order.filter(key=>!chosen.includes(key)),index=remaining.indexOf(targetId);if(index<0)return;move(index+1+(after?1:0),chosen)}});
  reconcile();renderCatalog();
  const normalize=(${require('./palette_catalog_state').toString()});
  let focusRow=null;
  paletteList.addEventListener('focusin',event=>{
    focusRow=event.target.closest('[data-palette-id]')?.dataset.paletteId||null;
  });
  return {
    snapshot(){
      return normalize({filename:model.filename,sourceHash:model.sourceHash,selection:catalogById()?.stableId,
        filters:catalogFilters,order,marks:[...marks],focusRow,scrollTop:paletteList.scrollTop},model);
    },
    restore(input,focus=false){
      const state=normalize(input,model);
      order=state.order;marks=new Set(state.marks);last=null;
      document.getElementById('paletteMoveUndo').disabled=true;
      catalogSelection=state.selection||'';catalogFilters=state.filters;
      persist();saveCatalogState();renderCatalog();
      focusRow=state.focusRow;
      paletteList.scrollTop=state.scrollTop;
      if(focus){
        const rows=Array.from(paletteList.querySelectorAll('button[data-palette-id]'));
        const explicit=focusRow?rows.find(row=>row.dataset.paletteId===focusRow):null;
        const target=explicit||rows.find(row=>row.dataset.paletteId===catalogSelection);
        (target||document.getElementById('paletteFind')).focus({preventScroll:true});
        if(explicit){
          // Keep saved offsets for partially visible rows. Reveal only a fully clipped focus anchor.
          const er=explicit.getBoundingClientRect(),ecs=getComputedStyle(explicit);
          if(er.width>0&&er.height>0&&ecs.visibility!=='hidden'){
            let left=0,top=0,right=innerWidth,bottom=innerHeight;
            for(let a=explicit.parentElement;a;a=a.parentElement){
              const acs=getComputedStyle(a);
              if(acs.display==='none'||acs.visibility==='hidden')continue;
              if(!/(hidden|auto|scroll|clip)/.test(acs.overflow+acs.overflowX+acs.overflowY))continue;
              const ar=a.getBoundingClientRect();
              if(ar.width<=0||ar.height<=0)continue;
              if(acs.overflowX!=='visible'){
                left=Math.max(left,ar.left+a.clientLeft);
                right=Math.min(right,ar.left+a.clientLeft+a.clientWidth);
              }
              if(acs.overflowY!=='visible'){
                top=Math.max(top,ar.top+a.clientTop);
                bottom=Math.min(bottom,ar.top+a.clientTop+a.clientHeight);
              }
            }
            const iw=Math.min(er.right,right)-Math.max(er.left,left);
            const ih=Math.min(er.bottom,bottom)-Math.max(er.top,top);
            if(iw<=0||ih<=0)explicit.scrollIntoView({block:"nearest",inline:"nearest",behavior:"instant"});
          }
        }
      }
    }
  };
})();`; }
module.exports = { clientScript };
