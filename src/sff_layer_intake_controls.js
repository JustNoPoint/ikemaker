'use strict';
function groupLayerSources(sources){
  const groups=new Map();
  for(const source of sources){const name=String(source.layerMetadata?.name||source.layerName||'').trim();const key=name?name.toLocaleLowerCase():`source:${source.id}`;if(!groups.has(key))groups.set(key,{key,name:name||source.name||'Image',sources:[]});groups.get(key).sources.push(source);}
  const result=[];
  for(const group of groups.values()){
    const documents=new Set(),ambiguous=group.sources.some(source=>{const key=source.sourceKey||source.id;if(documents.has(key))return true;documents.add(key);return false;});
    if(ambiguous){for(const source of group.sources)result.push({key:`${group.key}:${source.id}`,name:`${group.name} · ${source.name||source.id} · page ${source.layerMetadata?.index??'?'}`,sources:[source],ambiguous:true});}
    else result.push({...group,ambiguous:false});
  }
  return result;
}
function layerPlanProblem(plan,targetVersion='2.1',sources=[]){
  if(!plan.length||!plan.some(row=>row.slot!=='skip'&&row.slot!=='background'))return 'Assign at least one image layer to Base or a layer slot.';
  const used=new Set(),palettes=new Map(),byId=new Map(sources.map(source=>[source.id,source]));let bakes=0;
  for(const row of plan){if(row.slot==='skip')continue;
    if(row.slot!=='background'&&palettes.has(row.slot)&&palettes.get(row.slot)!==row.palette)return 'Rows sharing a sprite slot need the same palette choice.';
    palettes.set(row.slot,row.palette);
    for(const id of row.sourceIds?.length?row.sourceIds:['unknown']){const source=byId.get(id),frame=Number.isSafeInteger(source?.sequenceOrdinal)?`frame:${source.sequenceOrdinal}`:source?.sourceKey||(!sources.length?'unknown':id),key=row.slot+':'+frame;if(used.has(key))return 'Two layers share the same slot in one frame. Choose a different slot or Skip for that frame.';used.add(key);}
    if(row.palette==='true-color'&&targetVersion!=='2.1')return 'True Color layers require SFF 2.1.';if(row.bake){bakes++;if(!Number.isInteger(row.slot)||row.slot<1||row.slot>4)return 'Choose Bake only for an equipment layer in slots 1–4.';}}
  if(bakes>1)return 'Choose one equipment layer for the optional silhouette review.';
  return '';
}
function advancedLayerBase(settings, assignments) {
  const current = assignments.find(row => row.slot === 0)?.palette || assignments.find(row => typeof row.slot === 'number')?.palette || 'own';
  return {
    numbering: { group: Number(settings.group ?? 0), startIndex: Number(settings.startIndex ?? 0), step: settings.numberingMode === 'stepped' ? 10 : 1, collisionPolicy: ['stop','next-free','skip'].includes(settings.collisionPolicy) ? settings.collisionPolicy : 'stop' },
    registration: { anchor: settings.anchor || 'bottom-center', offsetX: Number(settings.offsetX || 0), offsetY: Number(settings.offsetY || 0), cropMode: settings.cropMode || 'none' },
    palette: { mode: current.startsWith('master:') ? 'master' : current === 'true-color' ? 'true-color' : 'own', masterId: current.startsWith('master:') ? current.slice(7) : null,
      order: 'first-occurrence', group: null, index: null, name: '' },
    transparency: { mode: 'alpha', corner: 'top-left', sourceId: null, color: null, scope: 'global', tolerance: 0 },
    preview: { enabled: false }, air: { enabled: false, target: null, operation: 'create', action: null, name: '', duration: 1, x: 0, y: 0, loopAt: null }, bake: { enabled: false }
  };
}
function compactSourceHtml(prefix) {
  return `<div id="${prefix}LayerPlanSource" class="compact-layer-source" hidden>
    <label><input id="${prefix}LayerPlanEnable" type="checkbox"> Assign named layers to Base and equipment slots</label>
    <p id="${prefix}LayerPlanStatus" class="muted" role="status" aria-live="polite"></p>
    <button id="${prefix}LayerPlanConfigure" class="tool" type="button" aria-haspopup="dialog">Layer assignments…</button>
  </div>`;
}
function html(prefix, { compact = false } = {}) {
  if (!compact) return `<section id="${prefix}LayerPlanSection" class="sff-add-section"><h3>Named layer assignments</h3><label><input id="${prefix}LayerPlanEnable" type="checkbox"> Assign named layers to Base and equipment slots</label><p class="muted">Matching layer names across documents share one assignment. Frame indexes follow their document. Repeated names within a document stay separate for explicit choices. The optional one-color background supplies transparent index-0 RGB for new independent palettes; same-colored opaque artwork stays visible. Skip leaves a layer out.</p><div id="${prefix}LayerPlanRows" role="group" aria-label="Named layer sprite assignments" hidden></div><p id="${prefix}LayerPlanStatus" role="status" aria-live="polite"></p>${require('./sff_layered_intake_controls').html(prefix)}</section>`;
  return `<section id="${prefix}LayerPlanSection" hidden>
    <dialog id="${prefix}LayerPlanEditor" class="compact-layer-dialog" aria-labelledby="${prefix}LayerPlanTitle">
      <h2 id="${prefix}LayerPlanTitle">PSD named layer assignments</h2>
      <div class="compact-layer-body">
        <p id="${prefix}LayerPlanAppearance"></p>
        <p class="muted">Matching names across documents share one assignment. A one-color background supplies transparent index-0 RGB for new independent palettes. Skip leaves a layer out.</p>
        <div id="${prefix}LayerPlanRows" role="group" aria-label="Named layer sprite assignments"></div>
        <fieldset>
          <legend>Optional silhouette</legend>
          <label>Review Bake after import <select id="${prefix}LayerPlanBake"></select></label>
          <p class="muted">Bake opens a separate silhouette review with its own Save action.</p>
        </fieldset>
        <p id="${prefix}LayerPlanEditStatus" role="status"></p>
      </div>
      <div class="compact-layer-actions">
        <button id="${prefix}LayerPlanCancel" class="tool" type="button">Cancel</button>
        <button id="${prefix}LayerPlanKeep" class="tool" type="button">Keep assignments</button>
      </div>
    </dialog>
    ${require('./sff_layered_intake_controls').html(prefix,{compact:true})}
  </section>`;
}
const slotOptions=[[0,'Base'],[1,'Layer 1'],[2,'Layer 2'],[3,'Layer 3'],[4,'Layer 4'],['background','One-color background'],['skip','Skip']];
function compactNamedEditor(prefix, state, sources, palettes, targetVersion, active, changed) {
  const element = suffix => document.getElementById(prefix+'LayerPlan'+suffix);
  const editor=element('Editor'), opener=element('Configure'), rows=element('Rows');
  const bake=element('Bake'), keep=element('Keep'), status=element('EditStatus');
  const equipment = entry => typeof entry.slot==='number' && entry.slot>0;
  const paletteOptions=[['own','Own exact palette'],...(targetVersion==='2.1'?[['true-color','True Color']]:[]),
    ...palettes.map(palette=>['master:'+palette.id,'Exact master '+palette.id])];
  const plan = () => state.edit.map(entry=>({
    slot:entry.slot, palette:entry.palette, bake:entry.bake, sourceIds:entry.group.sources.map(source=>source.id)
  }));
  function fillSelect(select, pairs) {
    select.replaceChildren(...pairs.map(([id,label]) => new Option(label,String(id))));
  }
  function sync() {
    const equipmentRows=state.edit.filter(equipment);
    fillSelect(bake,[['','None'],...equipmentRows.map(entry=>[entry.group.key,entry.group.name])]);
    bake.value=equipmentRows.find(entry=>entry.bake)?.group.key || '';
    const problem=layerPlanProblem(plan(),targetVersion,sources);
    status.textContent=problem;
    status.hidden=!problem;
    keep.disabled=Boolean(problem);
  }
  function addSelect(name, label, options, current) {
    const field=document.createElement('label'), select=document.createElement('select');
    select.setAttribute('aria-label',name+' '+label.toLowerCase());
    field.append(document.createTextNode(label),select);
    fillSelect(select,options);
    select.value=String(current);
    return { field, select };
  }
  function close() {
    state.edit=null;
    if (!editor.open) return;
    editor.close();
    if (!opener.hidden) opener.focus();
  }
  function renderRows() {
    rows.replaceChildren();
    for (const entry of state.edit) {
      const row=document.createElement('div'), name=document.createElement('strong');
      row.className='compact-layer-row';
      name.textContent=entry.group.name+(entry.group.sources.length>1?' · '+entry.group.sources.length+' frames':'');
      if (entry.group.ambiguous) name.title='Repeated name in a document. This page has its own assignment.';
      const slot=addSelect(entry.group.name,'Slot',slotOptions,entry.slot);
      const palette=addSelect(entry.group.name,'Palette',paletteOptions,entry.palette);
      const syncRow=()=>{
        palette.field.hidden=typeof entry.slot!=='number';
        palette.select.disabled=palette.field.hidden;
        palette.select.value=entry.palette;
      };
      slot.select.onchange=()=>{
        const next=slot.select.value;
        entry.slot=/^[0-4]$/.test(next)?Number(next):next;
        if (!equipment(entry)) entry.bake=false;
        if (typeof entry.slot!=='number') entry.palette='own';
        syncRow();
        sync();
      };
      palette.select.onchange=()=>{entry.palette=palette.select.value;sync();};
      row.append(name,slot.field,palette.field);
      rows.append(row);
      syncRow();
    }
    sync();
  }
  opener.hidden=!active();
  opener.onclick=()=>{
    if (!active() || editor.open) return;
    state.edit=state.entries.map(entry=>({ ...entry }));
    const raw=sources.some(source=>source.layerPolicy==='raw-ignore-visibility-opacity-blend');
    element('Appearance').textContent=raw
      ? 'Isolated raw layers use stored pixels. Visibility, layer opacity and blend are ignored.'
      : 'Separate layers use the approved pages that passed the PSD visibility, opacity and blend checks.';
    renderRows();
    editor.showModal();
    rows.querySelector('select')?.focus();
  };
  bake.onchange=()=>{
    if (!state.edit) return;
    for (const entry of state.edit) entry.bake=equipment(entry) && entry.group.key===bake.value;
    sync();
  };
  keep.onclick=()=>{
    if (!state.edit || layerPlanProblem(plan(),targetVersion,sources)) return;
    state.entries=state.edit;
    close();
    changed?.();
  };
  element('Cancel').onclick=close;
  editor.oncancel=event=>{event.preventDefault();event.stopPropagation();close();};
  return { close };
}
function installLayerIntakePlan(prefix,sources,palettes,changed,options={}){
  const document=globalThis.document,root=document.getElementById(prefix+'LayerPlanSection');
  if(!root)return {active:()=>false,plan:()=>[],problem:()=>'',advanced:null,reset(){}};
  const enable=document.getElementById(prefix+'LayerPlanEnable'),rows=document.getElementById(prefix+'LayerPlanRows'),status=document.getElementById(prefix+'LayerPlanStatus');
  const eligible=sources.length>0&&sources.every(source=>source.layerMetadata&&source.layerRole);
  const source=document.getElementById(prefix+'LayerPlanSource');
  root.hidden=!eligible;
  if (source) source.hidden=!eligible;
  const store=globalThis.ikemenLayerIntakePlans||(globalThis.ikemenLayerIntakePlans=new Map());let state=store.get(prefix);
  if(!state){state={signature:null,entries:[]};store.set(prefix,state);}
  const signature=JSON.stringify([sources.map(source=>[source.id,source.layerMetadata?.name,source.layerName,source.sourceKey,source.suggestedSlot]),palettes.map(palette=>palette.id),options.targetVersion]);
  const active=()=>eligible&&enable.checked;
  const plan=()=>state.entries.map(entry=>({key:entry.group.key,name:entry.group.name,sourceIds:entry.group.sources.map(source=>source.id),slot:entry.slot,palette:entry.palette,bake:entry.bake}));
  const problem=()=>{
    if (!active()) return '';
    if (source && options.targetVersion!=='2.1') return 'Named layer writes require an existing SFF 2.1. Turn assignments off to use batch settings.';
    return layerPlanProblem(plan(),options.targetVersion,sources);
  };
  function sync(){rows.hidden=!active();for(const entry of state.entries){const noPalette=entry.slot==='background'||entry.slot==='skip';if(entry.paletteSelect){entry.paletteSelect.parentElement.hidden=noPalette;entry.paletteSelect.disabled=noPalette;}if(entry.bakeLabel)entry.bakeLabel.hidden=typeof entry.slot!=='number'||entry.slot===0;}const issue=problem();status.textContent=active()?(issue||(source ? state.entries.length+' named layer assignments. Review checks the palette and sprite ID for each layer.' : 'Per-layer palettes and slots will be validated when Write SFF runs. Optional Bake opens a separate silhouette review after the import; it never saves the bake automatically.')):'Layer assignments are off. Existing batch palette and numbering controls apply.';}
  function change(){sync();changed?.();}
  enable.onchange=()=>{state.userChoice=enable.checked;change();};
  if(state.signature!==signature){
    if(!eligible){enable.checked=false;state.userChoice=undefined;}
    else if(state.userChoice===undefined)enable.checked=true;
    if (source && document.getElementById(prefix+'LayerPlanEditor').open) document.getElementById(prefix+'LayerPlanEditor').close();
    state.edit=null;
    state.signature=signature;rows.replaceChildren();let nextSlot=1;const groups=groupLayerSources(sources),body=groups.find(group=>group.sources.every(source=>source.layerRole==='body'))||groups[0];
    state.entries=groups.map(group=>{const suggestion=group.sources[0]?.suggestedSlot,slot=group.sources.every(source=>source.suggestedSlot===suggestion)&&[0,1,2,3,4,'background','skip'].includes(suggestion)?suggestion:group===body?0:nextSlot<=4?nextSlot++:'skip';return {group,slot,palette:typeof slot==='number'&&palettes.some(palette=>palette.id==='1,0')?'master:1,0':'own',bake:false};});
    if (!source) for(const entry of state.entries){
      const card=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent=entry.group.name+' · '+entry.group.sources.length+' frame(s)';card.append(legend);
      if(entry.group.ambiguous){const note=document.createElement('p');note.textContent='Repeated name within a document: this page has its own assignment.';card.append(note);}
      const choice=(label,items,value,update)=>{const field=document.createElement('label'),select=document.createElement('select');field.style.cssText='display:inline-grid;gap:3px;margin:4px 12px 4px 0';field.append(document.createTextNode(label));for(const [key,text]of items){const item=document.createElement('option');item.value=String(key);item.textContent=text;select.append(item);}select.value=String(value);select.onchange=()=>{update(select.value);change();};field.append(select);card.append(field);return select;};
      choice('Sprite slot',slotOptions,entry.slot,value=>{entry.slot=/^[0-4]$/.test(value)?Number(value):value;if(typeof entry.slot!=='number'||entry.slot===0){entry.bake=false;entry.checkbox.checked=false;}if(entry.slot==='background'||entry.slot==='skip')entry.palette='own';});
      entry.paletteSelect=choice('Palette',[['own','Own exact palette'],...(options.targetVersion==='2.1'?[['true-color','True Color']]:[]),...palettes.map(palette=>['master:'+palette.id,'Exact master '+palette.id])],entry.palette,value=>entry.palette=value);
      const bake=document.createElement('label'),checkbox=document.createElement('input');entry.bakeLabel=bake;checkbox.type='checkbox';checkbox.setAttribute('aria-label','Review silhouette bake for '+entry.group.name);entry.checkbox=checkbox;checkbox.onchange=()=>{if(checkbox.checked){for(const other of state.entries){other.bake=false;if(other.checkbox)other.checkbox.checked=false;}entry.bake=true;checkbox.checked=true;}else entry.bake=false;change();};bake.append(checkbox,document.createTextNode(' Review silhouette bake after import'));card.append(bake);rows.append(card);
    }
  }
  sync();
  const compactEditor=source ? compactNamedEditor(prefix,state,sources,palettes,options.targetVersion,active,changed) : null;
  const advanced = typeof installAdvancedLayeredControls === 'function' && options.layered ? installAdvancedLayeredControls(prefix, { entries: state.entries, eligible: active(),
    palettes, airTargets: options.layered.airTargets || [], writerMode: options.layered.writerMode, targetVersion:options.targetVersion,
    base: advancedLayerBase(options.layered.settings,plan()), changed, send: options.layered.send }) : null;
  return {active,plan,problem,advanced,reset(){compactEditor?.close();advanced?.reset();enable.checked=false;state.userChoice=undefined;state.signature=null;state.entries=[];rows.replaceChildren();sync();}};
}
function clientScript(){return `${require('./sff_layered_intake_controls').clientScript()}\nconst groupLayerSources=${groupLayerSources.toString()},layerPlanProblem=${layerPlanProblem.toString()},advancedLayerBase=${advancedLayerBase.toString()},slotOptions=${JSON.stringify(slotOptions)},compactNamedEditor=${compactNamedEditor.toString()},installLayerIntakePlan=${installLayerIntakePlan.toString()};`;}
function styles() {
  return require('./sff_layered_intake_controls').styles()+`
.compact-layer-source{margin-top:8px;border-top:1px solid var(--vscode-panel-border);padding-top:6px}
.compact-layer-dialog{box-sizing:border-box;width:min(620px,calc(100vw - 30px));max-height:calc(100dvh - 38px);padding:0;background:var(--vscode-editor-background);color:var(--vscode-foreground);border:1px solid var(--vscode-focusBorder)}
.compact-layer-dialog[open]{display:flex;flex-direction:column}
.compact-layer-dialog::backdrop{background:rgba(0,0,0,.5)}
.compact-layer-dialog h2{font-size:15px;margin:0;padding:10px 13px 4px}
.compact-layer-body{min-height:0;overflow:auto;padding:0 13px 7px}
.compact-layer-row{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr) minmax(0,1fr);align-items:end;gap:6px;padding:5px 0}
.compact-layer-row strong,.compact-layer-row label{font-size:12px;overflow-wrap:anywhere;min-width:0}
.compact-layer-row strong{align-self:center}
.compact-layer-row label{display:grid;gap:2px}
.compact-layer-dialog select{max-width:100%;min-width:0;min-height:25px;background:var(--vscode-dropdown-background,var(--vscode-input-background));color:var(--vscode-dropdown-foreground,var(--vscode-input-foreground));border:1px solid var(--vscode-dropdown-border,var(--vscode-input-border))}
.compact-layer-actions{display:flex;justify-content:flex-end;gap:6px;border-top:1px solid var(--vscode-panel-border);padding:7px 13px}
@media(max-width:480px){.compact-layer-row{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.compact-layer-row strong{grid-column:1/-1}}
`;
}
module.exports={groupLayerSources,layerPlanProblem,advancedLayerBase,compactSourceHtml,html,clientScript,styles};
