'use strict';
function installSoundDividers(root,nodes,defaults,soundEdge,innerEdge,installDivider,change,stripEdge){
  const controls=[];
  function read(id){
    const rects={};
    for(const [key,node] of Object.entries(nodes)){
      if(key==='strip' && (node.parentNode!==root || node.querySelector('#sndSoundListToggle')?.getAttribute('aria-expanded')!=='true'))continue;
      if(!node.getClientRects().length)continue;
      rects[key]=node.getBoundingClientRect();
    }
    const narrow=root.clientWidth<620;
    const inner=innerEdge(rects,narrow);
    const internal=id==='inner';
    const e=id==='strip'?stripEdge(rects,narrow,nodes.strip?.dataset.paneZone):internal?inner:soundEdge(id,rects,narrow);
    if(!e)return null;
    const owner=internal?e.id:id;
    const dim=e.axis==='x'?'width':'height';
    const min=dim==='width'?40:56;
    const size=Math.round(rects[owner][dim]);
    const gap=e.axis==='x'&&!root.hasAttribute('data-snd-rearranged')
      ? (parseFloat(getComputedStyle(root).columnGap)||0)*(Object.keys(rects).length-1) : 0;
    const max=narrow?1400:Math.round(size+rects[e.peer][dim]+gap-min);
    if(max<min)return null;
    const initial=defaults.find(p=>p.id===owner)[dim];
    const pair=internal || (id!=='strip' && inner && e.peer==='preview' && inner.axis!==e.axis);
    return {...e,min,max,initial,size,dim,owner,pair,internal,total:size+Math.round(rects[e.peer][dim])};
  }
  for(const id of ['rail','tools','inner','strip']){
    let active;
    const key=id+'Split';
    const label=id==='inner'?'split between organizer and sound tools':defaults.find(d=>d.id===id).label;
    const sync=installDivider(root,key,label,()=>read(id),(size,phase)=>{
      const start=active||read(id);
      active=phase==='preview'?start:null;
      if(!start)return;
      const action={type:'resize',id:start.owner,axis:start.dim,size};
      if(start.pair)action.companionSize=start.internal?start.total-size:size;
      change(action,phase);
    });
    const el=root.querySelector('[data-pane-divider='+key+']');
    el.style.gridArea='';
    controls.push(()=>{
      sync();
      const e=read(id);
      if(!e)return;
      const r=root.getBoundingClientRect();
      const x=e.axis==='x';
      const dx=root.scrollLeft-root.clientLeft-r.left,dy=root.scrollTop-root.clientTop-r.top;
      el.style.left=Math.round(dx+(x?e.at-3:e.start))+'px';
      el.style.top=Math.round(dy+(x?e.start:e.at-3))+'px';
      el.style.width=(x?6:e.span)+'px';
      el.style.height=(x?e.span:6)+'px';
    });
  }
  return ()=>controls.forEach(refresh=>refresh());
}
module.exports={installSoundDividers};
