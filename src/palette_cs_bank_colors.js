'use strict';
const I=Number.isInteger;
const all=(a,f)=>{for(let i=0;i<a.length;i++)if(!f(a[i],i))return false;return true;};
const ok3=a=>Array.isArray(a)&&a.length===3&&all(a,v=>I(v)&&v>=0&&v<=255);
const ok4=a=>Array.isArray(a)&&a.length===4&&all(a,v=>I(v)&&v>=0&&v<=255);
const pairsOk=p=>Array.isArray(p)&&all(p,t=>Array.isArray(t)&&t.length===2&&I(t[0])&&I(t[1])&&t[0]>0&&t[1]>0&&t[0]<256&&t[1]<256);
const bad=m=>{throw new Error(m);};

function coloredPlan(plan,draft){
  if(!plan||!draft||typeof plan!=='object'||typeof draft!=='object')bad('plan/draft required');
  const sel=plan.selected,ds=draft.selected;
  if(!Array.isArray(sel)||!all(sel,v=>I(v)&&v>=0))bad('plan.selected');
  if(!Array.isArray(ds)||ds.length!==sel.length||!all(ds,(e,i)=>e&&I(e.physicalIndex)&&I(e.group)&&I(e.number)))bad('selected identity mismatch');
  // The planner sorts physical rows. Thumbnail selection order can differ.
  const sorted = ds.map(row => row.physicalIndex).sort((a,b)=>a-b);
  if (!all(sel,(v,i)=>v===sorted[i])) bad('Selected sprite identities changed.');
  const pa=plan.paletteAuthority,dp=draft.palettes;
  if(!Array.isArray(pa)||!Array.isArray(dp)||pa.length!==dp.length||!all(pa,(e,i)=>e&&dp[i]&&e.physicalIndex===dp[i].physicalIndex&&e.group===dp[i].group&&e.number===dp[i].number))bad('palette identity mismatch');
  const pp=plan.pairs,dpairs=draft.pairs,legacy=dpairs===undefined;
  if(!legacy&&(!pairsOk(pp)||!pairsOk(dpairs)||pp.length!==dpairs.length||!all(pp,(t,i)=>t[0]===dpairs[i][0]&&t[1]===dpairs[i][1])))bad('pairs mismatch');
  if(!Array.isArray(plan.palettes)||!all(plan.palettes,p=>p&&Array.isArray(p.colors)&&all(p.colors,ok4)))bad('plan.palettes');
  const ov=draft.overrides;
  if(ov!==undefined){
    if(!Array.isArray(ov))bad('overrides malformed');
    if(legacy&&ov.length)bad('legacy draft cannot carry overrides');
    const dest=new Set((pp||[]).map(t=>t[1])),seen=new Set();
    for(let i=0;i<ov.length;i++){
      const o=ov[i];
      if(!o||!I(o.paletteIndex)||o.paletteIndex<0||o.paletteIndex>=plan.palettes.length)bad('override ordinal');
      if(!I(o.slot)||o.slot<=0||!dest.has(o.slot)||o.slot>=plan.palettes[o.paletteIndex].colors.length)bad('override slot');
      if(!ok3(o.rgb))bad('override rgb');
      const k=o.paletteIndex+':'+o.slot;
      if(seen.has(k))bad('duplicate override');
      seen.add(k);
    }
  }
  const palettes=plan.palettes.map(p=>Object.assign({},p,{colors:p.colors.map(c=>c.slice())}));
  if(ov)for(const o of ov){const c=palettes[o.paletteIndex].colors[o.slot];c[0]=o.rgb[0];c[1]=o.rgb[1];c[2]=o.rgb[2];}
  return Object.assign({},plan,{palettes});
}

function filterSprites(plan,bindings,paletteIndex,slot,by){
  if(!plan||!Array.isArray(plan.palettes)||!I(paletteIndex)||paletteIndex<0||paletteIndex>=plan.palettes.length)bad('paletteIndex out of bounds');
  const colors=plan.palettes[paletteIndex]&&plan.palettes[paletteIndex].colors;
  if(!Array.isArray(colors)||!all(colors,ok4)||!I(slot)||slot<=0||slot>=colors.length)bad('slot out of bounds or zero');
  if(by!=='index'&&by!=='color')bad('by');
  if(!Array.isArray(bindings))bad('bindings');
  const matches = new Uint8Array(256);
  const target = colors[slot];
  if (by === 'index') matches[slot] = 1;
  else for (let i=1; i<colors.length; i++) {
    if (colors[i].every((value,k)=>value===target[k])) matches[i]=1;
  }
  const out=[], seen=new Set();
  for (const row of bindings) {
    if (!row || !I(row.physicalIndex) || row.physicalIndex<0 || seen.has(row.physicalIndex) ||
        !Buffer.isBuffer(row.indices)) bad('Invalid or duplicate sprite binding.');
    seen.add(row.physicalIndex);
    let found=false;
    for (const index of row.indices) {
      if (index>=colors.length) bad('Sprite uses a slot outside this palette.');
      if (matches[index]) found=true;
    }
    if (found) out.push(row.physicalIndex);
  }
  return out;
}

module.exports={coloredPlan,filterSprites};