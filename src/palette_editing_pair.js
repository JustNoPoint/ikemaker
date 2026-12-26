'use strict';
function bindEditingRecovery(grid, bar, els, bridge, installRecovery) {
  const PAIRS = [['pwBanks', 'Banks'], ['pwProof', 'Preview']];
  const read = id => {
    const s = bridge.getState() || {};
    return !!(s.pwPairClosed && s.pwPairClosed[id]);
  };
  const set = (id, closed) => {
    const s = bridge.getState() || {};
    bridge.setState(Object.assign({}, s, {
      pwPairClosed: Object.assign({}, s.pwPairClosed, { [id]: !!closed })
    }));
  };

  const entries = PAIRS.map(([id, label], i) => {
    const grip = bar.querySelector(':scope > button[data-pane-move="' + id + '"]');
    const heading = document.createElement('span');
    heading.className = 'pw-pair-heading';
    bar.insertBefore(heading, grip);
    heading.appendChild(grip);
    // A retained draft can regain focus before the new pane listeners are installed.
    const initialFocus=els[i].contains(document.activeElement)?document.activeElement:null;
    return {id,label,node:els[i],heading,initialFocus};
  });
  const sync=installRecovery(bar,entries,read,set);
  for(const e of entries){
    e.collapse=e.heading.querySelector('[data-pane-collapse]');
    e.reopen=bar.querySelector('[data-pane-reopen="'+e.id+'"]');
    e.collapse.addEventListener('click',()=>{
      if(!read(e.id))return;
      if(document.activeElement===e.collapse)e.reopen.focus();
      e.collapse.hidden=true;
    });
    e.reopen.addEventListener('click',()=>{
      const parent=grid.closest('details[data-section=live-edit]');
      if(parent)parent.open=true;
      e.collapse.hidden=false;
    },true);
  }
  function project(){
    sync();
    for(const e of entries)e.collapse.hidden=read(e.id);
  }
  function clear(){
    for(const e of entries)e.node.removeAttribute('data-pane-closed');
  }
  function reset(){
    const state={...bridge.getState()};
    delete state.pwPairClosed;
    bridge.setState(state);
    project();
  }
  project();
  return {project,clear,reset};
}
function editingPair(makeBtn, bridge, installRecovery, bindEditingRecovery, pairDivider, installDivider, paneHead) {
  let divider=null;
  const cache=new WeakMap();
  let recovery=null;
  const ZONES = ['left', 'right', 'top', 'bottom'];
  const OPP = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
  const PANES = [
    { id: 'pwBanks', label: 'Banks', title: 'Palette banks & color editor', sel: ':scope > .live-controls' },
    { id: 'pwProof', label: 'Preview', title: 'Sprite preview', sel: ':scope > .live-preview' } // .live-ab-dock stays with Preview, untouched
  ];
  let grid = null, els = null, heads = null;
  const back = {};

  const bankZone = () => {
    const z = (bridge.getState() || {}).pwBankZone;
    return ZONES.includes(z) ? z : 'left';
  };
  const zoneOf = id => (id === 'pwBanks' ? bankZone() : OPP[bankZone()]);

  function fit() {
    if(!grid)return;
    const z=grid.dataset.bankZone;
    const natural=(parseInt(getComputedStyle(grid).getPropertyValue('--pw-grid'))||160)+244;
    const stack=['top','bottom'].includes(z)?z:
      (grid.clientWidth<natural+262 || innerWidth<=900 ? 'bottom' : '');
    if(stack){if(grid.dataset.bankStack!==stack)grid.dataset.bankStack=stack;}
    else delete grid.dataset.bankStack;
    marks();
    divider?.refresh();
  }
  // A closed pane keeps its header: a rail beside an open neighbour, otherwise a row.
  function marks(){
    if(!heads)return;
    const shut=els.map(node=>node.hasAttribute('data-pane-closed')),rail=!grid.dataset.bankStack&&!(shut[0]&&shut[1]);
    heads.forEach((item,i)=>{item.head.toggleAttribute('data-head-closed',shut[i]);item.head.toggleAttribute('data-head-rail',shut[i]&&rail)});
    grid.toggleAttribute('data-pair-shut',shut[0]&&shut[1]);
  }
  // The choice of preview sprite belongs to the preview. Drawn above both panes, it takes its place in the preview's own row while this page shows.
  function tools(){
    const dock=grid.querySelector(':scope > .live-ab-dock'),body=grid.parentElement;
    if(!dock)return;
    const fresh=['.palette-associated-sprites','#paletteReturnOrigin'].map(sel=>body.querySelector(':scope > '+sel));
    if(fresh[0])dock.querySelector(':scope > .palette-associated-sprites')?.remove();
    if(fresh[1])dock.querySelector(':scope > #paletteReturnOrigin')?.remove();
    dock.prepend(...fresh.filter(Boolean));
  }
  function untools(){
    const dock=grid?.querySelector(':scope > .live-ab-dock');
    if(dock&&grid.parentElement)grid.parentElement.prepend(...dock.querySelectorAll(':scope > :is(.palette-associated-sprites,#paletteReturnOrigin)'));
  }
  const observer=new ResizeObserver(fit);
  const closed=new MutationObserver(fit);
  function paint() {
    if (!grid || !els) return;
    grid.dataset.bankZone = bankZone();
    fit();
    PANES.forEach((p, i) => {
      els[i].dataset.paneId = p.id;
      els[i].dataset.paneZone = zoneOf(p.id);
      els[i].dataset.paneLabel = p.label;
    });
  }

  function clean() {
    untools();
    heads?.forEach(item=>item.head.remove());
    recovery?.clear(); recovery=null;
    observer.disconnect();closed.disconnect();divider?.clear();divider=null;
    if(grid){delete grid.dataset.bankZone; delete grid.dataset.bankStack; grid.removeAttribute('data-pair-shut');}
    if (els) els.forEach(el => {
      delete el.dataset.paneId; delete el.dataset.paneZone; delete el.dataset.paneLabel;
    });
    grid = els = heads = null;
  }

  function project(desk, active) {
    const details = desk && desk.querySelector(':scope > details[data-section="live-edit"]');
    const g = details && details.querySelector('.dual-bank-live');
    const found = g && PANES.map(p => g.querySelector(p.sel));
    if (!active || !found || found.some(el => !el)) { clean(); return; }
    if (grid === g && els && els[0] === found[0] && els[1] === found[1] && heads?.every(item => item.head.parentNode === grid)) {
      tools(); paint(); return; // unchanged: never recreate
    }
    clean(); // inactive or replaced: drop only our own decoration
    grid = g; els = found; observer.observe(grid);
    for(const node of els)closed.observe(node,{attributes:true,attributeFilter:['data-pane-closed']});
    const saved=cache.get(grid);
    if(saved && saved.els.every((node,i)=>node===els[i])){
      heads=saved.heads;
      grid.prepend(...heads.map(item=>item.head));
      tools();
      recovery=saved.recovery;divider=saved.divider;
      recovery.project();
      paint();return;
    }
    const bar = document.createElement('span');
    PANES.forEach(p => {
      const b = makeBtn();
      b.type = 'button';
      b.dataset.paneMove = p.id;
      b.title = 'Move ' + p.label;
      b.setAttribute('aria-label', 'Move ' + p.label);
      bar.append(b);
    });
    recovery=bindEditingRecovery(grid,bar,els,bridge,installRecovery);
    heads=PANES.map(p=>{const pick=name=>bar.querySelector('['+name+'='+p.id+']');return paneHead(document,{id:p.id,title:p.title,move:pick('data-pane-move'),collapse:pick('data-pane-collapse'),reopen:pick('data-pane-reopen')})});
    grid.prepend(...heads.map(item=>item.head));
    tools();
    grid.querySelector(':scope > [data-pane-divider=pwPairSplit]')?.remove();
    divider=pairDivider(grid,els,bridge,installDivider);
    cache.set(grid,{heads,recovery,els,divider});
    paint();
  }

  function read() {
    if(!grid?.isConnected)return {panes:[],relative:{}};
    return {
      panes: PANES.map(p => ({ id: p.id, zone: zoneOf(p.id) })),
      relative: { pwBanks: 'Preview', pwProof: 'Banks' }
    };
  }

  function commit(action) {
    if (!grid?.isConnected || action?.type!=="move") return false;
    const id = action.id;
    const p = PANES.find(x => x.id === id);
    if (!p || !ZONES.includes(action.zone)) return false;
    const peer = action.peer != null ? action.peer : action.sibling;
    const other = PANES.find(x => x.id !== id).id;
    if (peer != null && peer !== other) return false;
    bridge.setState({ ...bridge.getState(), pwBankZone: p.id === 'pwBanks' ? action.zone : OPP[action.zone] });
    paint();
    return true;
  }

  // Banks and Preview trade places. Without room beside each other, left and right look the same: Banks then goes on top, and the next trade puts it back.
  function trade(){
    if(!grid?.isConnected)return;
    const zone=bankZone(),stacked=grid.dataset.bankStack;let to=OPP[zone];
    if(stacked&&zone!=='top'&&zone!=='bottom'){back.zone=zone;to='top'}
    else if(zone==='top'&&back.zone&&innerWidth<=900){to=back.zone;delete back.zone}
    commit({type:'move',id:'pwBanks',zone:to});
  }
  // What a header drag may do now: the pane whose header holds the pointer, and the pane it would trade with.
  const headOf=target=>grid?.isConnected&&heads?.find((item,i)=>item.head.contains(target)&&!els[i].hasAttribute('data-pane-closed'))?.head||null;
  const paneOf=id=>els?.[PANES.findIndex(p=>p.id===id)]||null;
  const ready=()=>Boolean(grid?.isConnected&&els.every(node=>!node.hasAttribute('data-pane-closed')&&node.getClientRects().length));
  function show(id,text){heads?.[PANES.findIndex(p=>p.id===id)]?.show(text)}
  function reset() {
    recovery?.reset();divider?.reset();
    bridge.setState({ ...bridge.getState(), pwBankZone: undefined });
    paint();
  }

  return { project, read, commit, reset, trade, headOf, paneOf, ready, show };
}
const styles=`
#sections .dual-bank-live[data-bank-zone]{position:relative}
#sections .dual-bank-live>[data-pane-divider=pwPairSplit]{cursor:col-resize;z-index:4;box-sizing:border-box}
#sections .dual-bank-live>[data-pane-divider=pwPairSplit][data-axis=y]{cursor:row-resize}
#sections .dual-bank-live>[data-pane-divider=pwPairSplit]:is(:focus-visible,:hover){background:var(--vscode-focusBorder,Highlight);outline:1px solid var(--vscode-focusBorder,Highlight)}
#sections .pw-pair-actions :is([data-pane-collapse],[data-pane-reopen]){display:inline-flex;align-items:center;gap:3px;min-width:18px;min-height:22px;padding:1px 2px;font-size:11px}
#sections .pw-pair-actions [hidden]{display:none!important}
#sections .dual-bank-live[data-bank-zone]>[data-pane-closed],
#sections .dual-bank-live[data-bank-zone]:has(>.live-preview[data-pane-closed])>.live-ab-dock{display:none!important}
#sections .dual-bank-live[data-bank-zone=left]:not([data-bank-stack]):has(>.live-controls[data-pane-closed]),
#sections .dual-bank-live[data-bank-zone=right]:not([data-bank-stack]):has(>.live-preview[data-pane-closed]){grid-template-columns:24px minmax(0,1fr)!important}
#sections .dual-bank-live[data-bank-zone=left]:not([data-bank-stack]):has(>.live-preview[data-pane-closed]),
#sections .dual-bank-live[data-bank-zone=right]:not([data-bank-stack]):has(>.live-controls[data-pane-closed]){grid-template-columns:minmax(0,1fr) 24px!important}
#sections .dual-bank-live[data-bank-stack]:has(>.live-controls[data-pane-closed]){--banks-height:0px!important;--proof-height:max(290px,calc(var(--desk-fit,560px) - 120px))!important}
#sections .dual-bank-live[data-bank-stack]:has(>.live-preview[data-pane-closed]){--proof-height:0px!important;--banks-height:max(290px,calc(var(--desk-fit,560px) - 120px))!important}
#sections .dual-bank-live[data-bank-zone][data-pair-shut]{display:grid!important;grid-template-columns:minmax(0,1fr)!important;grid-template-rows:auto auto!important;grid-template-areas:"hbanks" "hproof"!important;height:auto!important;min-height:0!important}
#sections .dual-bank-live[data-bank-zone]>[data-head-rail][data-head-for=pwBanks]{grid-row:1/-1!important}
#sections .dual-bank-live[data-bank-zone]>[data-head-rail][data-head-for=pwProof]{grid-row:1/-1!important}
#sections [data-body="live-edit"]:has(>.dual-bank-live>.live-preview[data-pane-closed]):has(>.dual-bank-live>.live-controls[data-pane-closed]){min-height:0!important}

#sections .pw-pair-actions{display:inline-flex;align-items:center;vertical-align:middle;gap:3px;flex-wrap:wrap;margin-inline-start:6px}
#sections .pw-pair-actions button[data-pane-move]{display:inline-flex;align-items:center;gap:3px;min-height:22px;padding:1px 3px;cursor:grab;touch-action:none;font-size:11px}
#sections .pw-pair-actions button:focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px}
#sections .dual-bank-live[data-bank-zone]>.pw-head[data-head-for=pwBanks]{grid-area:hbanks}
#sections .dual-bank-live[data-bank-zone]>.pw-head[data-head-for=pwProof]{grid-area:hproof}
#sections .live-ab-dock>.palette-associated-sprites{display:flex;flex:1 1 300px;flex-wrap:wrap;align-items:center;gap:4px;min-width:0;margin:0}
#sections .live-ab-dock>.palette-associated-sprites>label{display:inline-flex;align-items:center;gap:3px;white-space:nowrap}
#sections .live-ab-dock>.palette-associated-sprites>label>input{width:auto;margin:0}
#sections .live-ab-dock>.palette-associated-sprites>select{flex:0 1 150px;min-width:80px}
#sections .live-ab-dock>.palette-associated-sprites>p{flex:1 1 60px;min-width:0;margin:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#sections .dual-bank-live[data-bank-zone]>.live-controls{grid-area:banks!important}
#sections .dual-bank-live[data-bank-zone]>.live-ab-dock{grid-area:original!important}
#sections .dual-bank-live[data-bank-zone]>.live-preview{grid-area:proof!important;justify-items:start}
#sections .dual-bank-live[data-bank-zone]>.live-preview>#spriteEditorMount{justify-self:stretch}
body[data-palette-route=editing] #sections#sections .palette-desk.palette-desk>[data-section=live-edit][open]:has(.pw-head){border:0;&>summary{display:none!important}&>.body{padding:0}}
#sections .dual-bank-live[data-bank-zone]>:is(.live-preview,.live-controls){min-width:0;min-height:0;overflow:auto;box-sizing:border-box;height:100%}
#sections .dual-bank-live[data-bank-zone]{--banks-width:calc(var(--pw-grid,160px) + 244px);gap:0 8px!important;grid-template-rows:auto auto minmax(0,1fr)!important}
#sections .dual-bank-live[data-bank-zone]>.live-ab-dock{padding:3px 4px}
#sections .dual-bank-live[data-bank-zone=left]{grid-template-columns:var(--banks-width) minmax(0,1fr)!important;grid-template-areas:"hbanks hproof" "banks original" "banks proof"!important}
#sections .dual-bank-live[data-bank-zone=right]{grid-template-columns:minmax(0,1fr) var(--banks-width)!important;grid-template-areas:"hproof hbanks" "original banks" "proof banks"!important}
#sections .dual-bank-live[data-bank-stack]{grid-template-columns:minmax(0,1fr)!important;height:auto!important;min-height:0!important}
#sections .dual-bank-live[data-bank-stack=top]{grid-template-areas:"hbanks" "banks" "hproof" "original" "proof"!important;grid-template-rows:auto var(--banks-height,220px) auto auto var(--proof-height,315px)!important}
#sections .dual-bank-live[data-bank-stack=bottom]{grid-template-areas:"hproof" "original" "proof" "hbanks" "banks"!important;grid-template-rows:auto auto var(--proof-height,315px) auto var(--banks-height,220px)!important}
`;
module.exports={editingPair,styles,bindEditingRecovery};
