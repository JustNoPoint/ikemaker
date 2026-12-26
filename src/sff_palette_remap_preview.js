'use strict';

// A temporary remap addresses logical palette IDs, never writes palette data or
// changes the sprite's physical palette assignment. Resolve both IDs exactly.
function resolvePaletteRemap(archive, sprite, source, destination) {
  const { resolvedPalette, spriteIndexPlane, paletteRgba } = require('./sff_reader');
  const profile=require('./sff_version_profile').classifySffVersion(archive);
  if(profile.ambiguous||!['2.0','2.1'].includes(profile.version))throw Error('Remap preview requires an unambiguous SFF 2.0 or 2.1 archive.');
  if (!sprite || ![5, 8].includes(Number(sprite.colorDepth))) throw Error('The selected sprite is not indexed.');
  const exact = (id, label) => {
    if (!Array.isArray(id) || id.length !== 2 || id.some(n => !Number.isInteger(n) || n < 0 || n > 65535)) throw Error('Enter whole palette group and index values from 0 to 65535.');
    const matches = archive.palettes.filter(palette => palette.group === id[0] && palette.number === id[1]);
    if (matches.length !== 1) throw Error(`${label} palette ${id.join(',')} is ${matches.length ? 'ambiguous' : 'missing'}.`);
    return matches[0];
  };
  const from = exact(source, 'Source'), to = exact(destination, 'Destination');
  if (sprite.paletteIndex !== from.index) throw Error('The sprite no longer has the requested source palette.');
  const { indices } = spriteIndexPlane(archive, sprite);
  for(const [palette,label] of [[from,'Source'],[to,'Destination']]){
    const stored=resolvedPalette(archive,palette.index);
    const count=stored?.dataSize?Math.min(256,stored.colors,Math.floor(stored.dataSize/4)):0;
    if(count<1)throw Error(`${label} palette has no usable stored colors.`);
    for(const index of indices)if(index>=count)throw Error(`${label} has ${count} colors; this sprite uses index ${index}.`);
  }
  // SFF2.0's reserved byte is not alpha even when its primary header says 2.1.
  return {index:to.index,override:profile.version==='2.0'?paletteRgba(archive,to.index).map(([r,g,b],index)=>[r,g,b,index===0?0:255]):to.index};
}

function mountPaletteRemap({ model, button, stage, currentSprite, conflict, request, redraw }) {
  const enabled = ['2.0', '2.1'].includes(model.remapVersion) && model.palettes.length > 0;
  const rows = [];
  let activeRow = -1, sequence = 0, pending = null, preview = null, closedFocus = null, openedOnce = false;
  const make = (tag, className, words) => {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (words) item.textContent = words;
    return item;
  };
  const control = (words, action) => { const item=make('button','tool',words);item.type='button';item.onclick=action;return item; };
  const panel = make('section','sff-palette-remap');panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-label','Remap palette preview');
  panel.style.cssText='position:fixed;z-index:1200;left:8px;width:min(390px,calc(100vw - 16px));overflow:auto;padding:9px;border:1px solid var(--vscode-contrastBorder,var(--vscode-panel-border));background:var(--vscode-editor-background);color:var(--vscode-foreground);box-shadow:0 4px 16px #0008';
  const heading = make('div','', 'Remap palette preview');heading.style.cssText='font-weight:bold;margin:0 0 6px;display:flex;justify-content:space-between;align-items:center;gap:6px';
  const close=control('Close',hide);heading.append(close);
  const hint=make('p','muted','Live, one-hop mapping by exact palette group and index. Stored colors, sprite assignments and exports stay unchanged. Closing keeps preview rows; Clear removes them.');hint.style.margin='4px 0 8px';
  const toolbar=make('div','palette-toolbar'),add=control('Add',addRow),remove=control('Delete',deleteRow),clear=control('Clear',clearRows);toolbar.append(add,remove,clear);
  const table=make('table','');table.style.cssText='width:100%;table-layout:fixed;font-size:12px;margin-top:5px';
  const thead=make('thead',''),head=make('tr','');for(const label of ['','Src Grp','Src Num','Dst Grp','Dst Num']){const cell=make('th','',label);cell.scope='col';if(!label)cell.style.width='20px';head.append(cell)}thead.append(head);const body=make('tbody','');table.append(thead,body);
  const notes=make('p','muted');notes.style.cssText='margin:5px 0;overflow-wrap:anywhere';notes.setAttribute('role','status');
  panel.append(heading,hint,toolbar,table,notes);document.body.append(panel);
  const indicator=make('div','sff-remap-indicator');indicator.hidden=true;indicator.style.cssText='min-width:0;flex:0 0 auto;align-items:center;gap:5px;background:var(--vscode-editor-background);border:1px solid var(--vscode-charts-blue);padding:2px 4px;overflow:hidden;font-size:11px';
  // Inline display is set only on active rows; hidden must not consume hit tests.
  const summary=make('span','');summary.style.cssText='min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';
  indicator.append(summary,control('Remap…',show),control('Clear',clearRows));stage.append(indicator);indicator.style.display='none';
  const numeric = value => /^\d+$/.test(value) && Number(value)<=65535 ? Number(value) : null;
  const parse = row => row.values.map(numeric);
  const same = (a,b) => a.every((value,i)=>value===b[i]);
  const exact = id => model.palettes.filter(p=>p.group===id[0]&&p.number===id[1]);
  function evaluate(row) {
    const value=parse(row);
    if(value.includes(null))return {reason:'Enter whole numbers 0–65535.'};
    const source=value.slice(0,2),destination=value.slice(2),src=exact(source),dst=exact(destination);
    if(src.length!==1)return {source,reason:`Source ${source.join(',')} is ${src.length?'ambiguous':'missing'}.`};
    if(dst.length!==1)return {source,reason:`Destination ${destination.join(',')} is ${dst.length?'ambiguous':'missing'}.`};
    if(rows.filter(candidate=>same(parse(candidate).slice(0,2),source)).length>1)return {source,reason:`Source ${source.join(',')} appears in multiple remap rows.`};
    return {source,destination,from:src[0],to:dst[0]};
  }
  function setStatus(words) { summary.textContent=words;summary.title=words;notes.textContent=words;indicator.hidden=!rows.length;indicator.style.display=rows.length?'flex':'none'; }
  function updateRows() {
    rows.forEach((row,index)=>{const entry=evaluate(row);row.element.title=entry.reason||`${entry.source.join(',')} → ${entry.destination.join(',')} (preview only)`;row.element.style.outline=entry.reason?'1px solid var(--vscode-editorError-foreground)':'';row.radio.checked=index===activeRow;});
    remove.disabled=activeRow<0;clear.disabled=!rows.length;add.disabled=rows.length>=256;
  }
  function refresh() {
    const hadPreview=Boolean(preview);
    ++sequence;pending=null;preview=null;updateRows();
    const sprite=currentSprite(),palette=model.palettes[sprite?.paletteIndex];
    const entries=rows.map(evaluate),invalid=entries.filter(entry=>entry.reason);
    const suffix=invalid.length?' '+invalid.map(entry=>entry.reason).join(' '):'';
    const reason=conflict();
    if(!rows.length){setStatus('No temporary mapping.');if(hadPreview)redraw();return;}
    else if(reason)setStatus('Remap paused: '+reason+suffix);
    else if(!sprite||![5,8].includes(Number(sprite.colorDepth))||!palette)setStatus('Remap: no applicable indexed sprite.'+suffix);
    else {
      const entry=entries.find(item=>!item.reason&&item.from.index===palette.index);
      if(!entry||entry.from.index===entry.to.index)setStatus('Remap: current sprite uses its own palette.'+suffix);
      else {pending={sequence,sprite,source:entry.source,destination:entry.destination,suffix};setStatus(`Remap ${entry.source.join(',')} → ${entry.destination.join(',')} (loading preview).`+suffix);request(pending);}
    }
    redraw();
  }
  function renderRows() {
    body.replaceChildren();
    rows.forEach((row,index)=>{
      const tr=make('tr',''), radio=make('input','');radio.type='radio';radio.name='sff-palette-remap-row';radio.setAttribute('aria-label',`Select remap row ${index+1}`);radio.onchange=()=>{activeRow=index;updateRows()};const first=make('td','');first.append(radio);tr.append(first);row.element=tr;row.radio=radio;
      ['Source group','Source index','Destination group','Destination index'].forEach((label,column)=>{const td=make('td',''),input=make('input','');input.type='number';input.min='0';input.max='65535';input.step='1';input.value=row.values[column];input.style.cssText='width:100%;min-width:0';input.setAttribute('aria-label',`${label}, row ${index+1}`);input.oninput=()=>{row.values[column]=input.value;activeRow=index;refresh()};td.append(input);tr.append(td)});body.append(tr);
    });
    refresh();
  }
  function addRow() {
    const p=model.palettes[currentSprite()?.paletteIndex],id=p?[p.group,p.number]:[1,1];rows.push({values:[...id,...id].map(String)});activeRow=rows.length-1;renderRows();rows[activeRow].element.querySelector('input[type=number]')?.focus();
  }
  function deleteRow(){if(activeRow<0)return;rows.splice(activeRow,1);activeRow=Math.min(activeRow,rows.length-1);renderRows();(rows[activeRow]?.radio||add).focus()}
  function clearRows(){rows.length=0;activeRow=-1;renderRows();if(!panel.hidden)add.focus();else if(button.getClientRects().length)button.focus();else stage.querySelector('canvas')?.focus()}
  function positionPanel(){const headerBottom=document.querySelector('header')?.getBoundingClientRect().bottom||0;const top=Math.max(4,Math.min(innerHeight-120,Math.max(headerBottom+4,Math.min(155,innerHeight*.19))));panel.style.top=top+'px';panel.style.maxHeight=Math.max(90,innerHeight-top-8)+'px'}
  addEventListener('resize',()=>{if(!panel.hidden)positionPanel()});
  function show(){if(!enabled)return;closedFocus=document.activeElement;positionPanel();panel.hidden=false;if(!openedOnce){openedOnce=true;addRow()}else{updateRows();close.focus()}}
  function hide(){panel.hidden=true;if(closedFocus?.getClientRects().length)closedFocus.focus();else if(button.getClientRects().length)button.focus();else stage.querySelector('canvas')?.focus()}
  panel.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();hide()}});
  button.disabled=!enabled;button.title=enabled?'Remap palette preview by exact group and index.':'Remap requires an unambiguous SFF 2.0 or 2.1 archive with stored palettes.';button.setAttribute('aria-label',button.title);button.onclick=show;
  addEventListener('message',event=>{
    const m=event.data,entry=pending;
    if(m?.type!=='paletteRemapPreviewResult'||!entry||entry.sequence!==m.sequence||m.bindingGeneration!==model.bindingGeneration||entry.sprite!==currentSprite())return;
    if(m.error){pending=null;preview=null;setStatus('Remap refused: '+m.error+entry.suffix);redraw();return;}
    const image=new Image();image.onload=()=>{if(pending!==entry||entry.sequence!==sequence||entry.sprite!==currentSprite()||conflict())return;preview=image;globalThis.ikemenRecordSffLayerImage?.(image,m.paletteEvidence);setStatus(`Remap ${entry.source.join(',')} → ${entry.destination.join(',')} (preview only).`+entry.suffix);redraw()};image.onerror=()=>{if(pending!==entry)return;preview=null;setStatus('Remap preview could not decode.');redraw()};image.src=m.dataUri;
  });
  return { refresh, image:()=>preview };
}
module.exports = { resolvePaletteRemap, mountPaletteRemap };
