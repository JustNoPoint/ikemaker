'use strict';

const STYLE = `
[data-snd-tool-section="waveforms"] input,[data-snd-tool-section="waveforms"] select { display:block;width:100%;min-width:0;padding:3px 5px }
[data-snd-tool-section="waveforms"] :is(details,nav,.snd-clip-list) { margin-block:5px }
[data-snd-tool-section="waveforms"] label { display:block;font-size:11px;margin-block:4px }
.snd-clip-list { display:grid;gap:4px;grid-template-columns:minmax(0,1fr) }
.snd-clip-list[data-layout=thumbnails]{grid-template-columns:repeat(auto-fit,minmax(min(102px,100%),1fr))}
.snd-clip-list button span{overflow-wrap:anywhere}
.snd-clip-list[data-layout=list] button{padding-block:2px}
.snd-clip-list button { display:grid;gap:2px;padding:4px;text-align:left;white-space:normal;min-width:0 }
.snd-clip-list [aria-selected="true"] { outline:1px solid var(--vscode-focusBorder);outline-offset:-1px }
.snd-clip-list [aria-current="true"] { border-inline-start:3px solid var(--vscode-charts-green,var(--vscode-focusBorder)) }
.snd-clip-list canvas { width:100%;height:28px;background:var(--vscode-editor-background) }
.snd-clip-actions { display:flex;flex-wrap:wrap;align-items:center;gap:4px }
.snd-clip-actions button { font:inherit;font-size:11px;padding:3px 5px }
`;

function installResultLayout(panel, bridge, paint) {
  const MODES = ['list', 'thumbnails', 'combined'];
  const NAMES = { list: 'List', thumbnails: 'Thumbnails', combined: 'Combined' };
  const list = panel.querySelector('.snd-clip-list');
  const actions = panel.querySelector('.snd-clip-actions');

  const readMode = () => {
    const s = (bridge.getState && bridge.getState()) || {};
    return MODES.includes(s.sndResultLayout) ? s.sndResultLayout : 'combined';
  };

  let select = panel.querySelector('select.snd-result-layout');
  if (!select) {
    select = panel.ownerDocument.createElement('select');
    select.className = 'snd-result-layout';
    select.setAttribute('aria-label', 'Result layout');
    for (const m of MODES) {
      const o = panel.ownerDocument.createElement('option');
      o.value = m;
      o.textContent = NAMES[m];
      select.appendChild(o);
    }
    select.addEventListener('change', () => {
      const mode = MODES.includes(select.value) ? select.value : 'combined';
      select.value = mode;
      bridge.setState(Object.assign({}, bridge.getState(), { sndResultLayout: mode }));
      sync();
      paint(); // repaint only; no sound is activated
    });
    if (actions && actions.parentNode) actions.parentNode.insertBefore(select, actions);
    else panel.appendChild(select);
  }

  const sync = () => {
    const mode = readMode();
    select.value = mode; // preserve chosen option across repaints
    if (list) {
      list.dataset.layout = mode;
      list.setAttribute('aria-label', 'Sound results, ' + NAMES[mode] + ' layout');
    }
    return mode;
  };
  sync();

  return {
    hasWaves: () => list.dataset.layout !== 'list',
    append(card, label, waveform, record) {
      const mode = list.dataset.layout;
      const full = label.textContent; // already the full label; never truncate here
      card.title = full; // full accessible title even when CSS clips visually
      const dup = !!(record && record.duplicateMember);
      card.setAttribute('aria-label', dup ? full + ', duplicate' : full);
      if (mode==='thumbnails') label.textContent=record.identity+(dup?' · row '+(record.archiveIndex+1):'');
      card.append(label);
      if(mode!=='list')card.append(waveform);
    }
  };
}

function installResultFilters(panel, records, query, refresh) {
  const details = panel && panel.querySelector('details');
  if (!details) return rows => rows || [];

  const document=panel.ownerDocument;
  const names = new Set();
  (records || []).forEach(r => [].concat(r.namedBuckets || []).forEach(b => names.add(String(b))));
  const buckets = [...names].sort();

  const add = (key, text, options, value) => {
    const label = document.createElement('label');
    label.appendChild(document.createTextNode(text));
    const sel = document.createElement('select');
    sel.dataset.clipFilter = key;
    options.forEach(([v, t]) => {
      const o = document.createElement('option');
      o.value = v;
      o.textContent = t;
      sel.appendChild(o);
    });
    sel.value = value;
    sel.addEventListener('change', () => refresh());
    label.appendChild(sel);
    details.appendChild(label);
    return sel;
  };

  const bucket = add('bucket', 'Role or name', [['', 'All buckets'], ...buckets.map(b => [b, b])], '');
  const audio = add('audio', 'Audio', [
    ['all', 'All'], ['mono', 'Mono'], ['stereo', 'Stereo'], 
    ['duplicate', 'Duplicate'], ['unreadable', 'Unreadable WAV'],
    ['clipping', 'Clipping'], ['silence', 'Silence at ends'], ['dc', 'DC offset'], ['pcm', 'PCM'], ['float', 'Floating-point WAV']
  ], 'all');
  const sort = add('sort', 'Sort', [
    ['source', 'Archive order'], ['number', 'Group and index'], ['groupName', 'Group name'],
    ['name', 'Name'], ['indexName', 'Index name'], ['duration', 'Duration'], ['rate', 'Sample rate'],
    ['channels', 'Channels'], ['bits', 'Bit depth'], ['size', 'Stored size']
  ], 'number');
  const direction = add('direction', 'Direction', [['asc', 'Ascending'], ['desc', 'Descending']], 'asc');

  return rows => {
    const b = bucket.value, a = audio.value;
    const filtered = (rows || []).filter(row => {
      if (b) {
        const nb = row.namedBuckets;
        const hit = Array.isArray(nb) ? nb.includes(b) : String(nb == null ? '' : nb).includes(b);
        if (!hit) return false;
      }
      return a === 'all' || query.audioFilter(row, a);
    });
    return query.sort(filtered, sort.value, direction.value);
  };
}

function resultMemory(panel, bridge, model) {
  const KEY = 'sndResults';
  const okInt = v => Number.isSafeInteger(v) && v >= 0;
  const okHi = v => v === null || okInt(v);
  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const sig = () => {
    if (!model || model.transfer || typeof model.filename !== 'string' || !model.filename ||
        typeof model.sourceFingerprint !== 'string' || !model.sourceFingerprint ||
        !Array.isArray(model.sessionOwnerDefs) ||
        !model.sessionOwnerDefs.every(s => typeof s === 'string')) return null;
    return JSON.stringify([model.filename, model.sourceFingerprint, model.sessionOwnerDefs]);
  };
  const list = sel => Array.from(panel.querySelectorAll(sel));
  const searches = () => list('input[type="search"]');
  const details = () => list('details');
  const selects = () => list('select[data-clip-filter]');

  function save(page, highlighted) {
    const s = sig();
    if (!s || !okInt(page) || !okHi(highlighted)) return;
    const filters = {};
    for (const el of selects()) {
      const k = el.dataset.clipFilter;
      if (!k || has(filters, k)) return;
      filters[k] = el.value;
    }
    try {
      bridge.setState({ ...bridge.getState(), [KEY]: {
        sig: s, page, highlighted,
        q: searches().map(i => i.value),
        open: details().map(d => d.open),
        filters
      }});
    } catch {}
  }

  function restore() {
    const s = sig();
    if (!s) return null;
    let m;
    try { m = bridge.getState()?.[KEY]; } catch { return null; }
    if (!m || typeof m !== 'object' || m.sig !== s || !okInt(m.page) || !okHi(m.highlighted)) return null;
    const qs = searches(), ds = details(), ss = selects();
    if (!Array.isArray(m.q) || m.q.length !== qs.length || !m.q.every(v => typeof v === 'string')) return null;
    if (!Array.isArray(m.open) || m.open.length !== ds.length || !m.open.every(v => typeof v === 'boolean')) return null;
    const f = m.filters;
    if (!f || typeof f !== 'object' || Array.isArray(f) || Object.keys(f).length !== ss.length) return null;
    const seen = new Set(), plan = [];
    for (const el of ss) {
      const k = el.dataset.clipFilter;
      if (!k || seen.has(k) || !has(f, k)) return null;
      seen.add(k);
      const v = f[k];
      if (typeof v !== 'string' || !Array.from(el.options).some(o => o.value === v)) return null;
      plan.push([el, v]);
    }
    qs.forEach((el, i) => { el.value = m.q[i]; });
    ds.forEach((el, i) => { el.open = m.open[i]; });
    for (const [el, v] of plan) el.value = v;
    return { page: m.page, highlighted: m.highlighted };
  }

  return { restore, save };
}

function mount(panel, { resultMemory, query, installResultFilters, installResultLayout, bridge, model, post, getActive, activate, browser }) {
  const doc = panel.ownerDocument, win = doc.defaultView, pageSize = 8, cacheLimit = 64;
  const physical=new Map(model.entries.map(row=>[row.archiveIndex,row]));
  const records=query.sort(model.entries.map(row=>{
    const role=row.browserInfo?.role||'';
    return {...row,...row.browserInfo,namedBuckets:[role?'Role · '+role:'',row.name?'Name · '+row.name:''].filter(Boolean)};
  }),'number','asc');
  const peaks = new Map();
  let page=0, highlighted=null, shown=false, matching=[], currentPage=[], pending=null, timer=null, sequence=0;
  let binding = model.headerDestinations?.binding, revision = model.headerDestinations?.revision || 0;
  panel.innerHTML = '<label>Search current archive<input type="search" placeholder="Group, index or name"></label>' +
    '<details><summary>Filters</summary><label>Group<select data-clip-filter="group"><option value="">All groups</option></select></label>' +
    '<label>Category<select data-clip-filter="category"><option value="">All categories</option></select></label>' +
    '<label>Names<select data-clip-filter="name"><option value="">All names</option><option value="named">Named</option><option value="unnamed">Unnamed</option></select></label></details>' +
    '<div class="snd-clip-actions"><button type="button" data-clip-open>Open highlighted clip</button>' +
    '<button type="button" data-clip-browser>Full Sound Browser…</button></div>' +
    '<nav class="snd-clip-actions" aria-label="Waveform pages"><button type="button" data-clip-prev>Previous page</button>' +
    '<button type="button" data-clip-next>Next page</button><span class="muted" role="status"></span></nav>' +
    '<div class="snd-clip-list" role="listbox" aria-label="Sound waveforms"></div>';
  const search = panel.querySelector('input'), list = panel.querySelector('[role=listbox]');
  const group = panel.querySelector('[data-clip-filter=group]'), category = panel.querySelector('[data-clip-filter=category]');
  const names = panel.querySelector('[data-clip-filter=name]'), status = panel.querySelector('[role=status]');
  const open = panel.querySelector('[data-clip-open]'), prev = panel.querySelector('[data-clip-prev]'), next = panel.querySelector('[data-clip-next]');
  for (const value of [...new Set(records.map(record=>record.group))]) group.add(new Option(String(value),String(value)));
  for (const value of [...new Set(records.map(record=>record.category).filter(Boolean))].sort()) category.add(new Option(value,value));

  const renderSelection = () => {
    const active = getActive();
    for (const card of list.children) {
      const index = Number(card.dataset.sndClipIndex);
      card.setAttribute('aria-selected',String(index===highlighted));
      card.setAttribute('aria-current',String(index===active));
      card.tabIndex=index===highlighted || highlighted===null && card===list.firstElementChild ? 0 : -1;
    }
    open.disabled=!currentPage.some(record=>record.archiveIndex===highlighted);
  };
  const highlight = record => {
    highlighted=record.archiveIndex;
    remember();
    renderSelection();
  };
  const openRecord = record => {
    if (!shown || !currentPage.includes(record)) return;
    highlight(record);
    activate(physical.get(record.archiveIndex));
    renderSelection();
  };
  open.onclick=()=>openRecord(currentPage.find(record=>record.archiveIndex===highlighted));
  panel.querySelector('[data-clip-browser]').onclick=browser;
  const draw = (canvas, values) => {
    const ctx=canvas.getContext('2d'), middle=canvas.height/2;
    const color=win.getComputedStyle(canvas).getPropertyValue('--vscode-charts-blue').trim();
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.strokeStyle=color || '#559de3';
    ctx.beginPath();
    for (const [index,value] of values.entries()) {
      const x=(index+.5)*canvas.width/values.length, y=Math.max(0,Math.min(1,Number(value)||0))*middle;
      ctx.moveTo(x,middle-y);
      ctx.lineTo(x,middle+y);
    }
    ctx.stroke();
  };
  const cancelPeaks = () => {
    clearTimeout(timer);
    timer=null;
    pending=null;
  };
  const memory=resultMemory(panel,bridge,model);
  const remember=()=>memory.save(page,highlighted);
  const layout=installResultLayout(panel,bridge,()=>paint());
  const paint = () => {
    cancelPeaks();
    if (!shown) return;
    const focusedIndex = list.contains(doc.activeElement) ? doc.activeElement.dataset.sndClipIndex : undefined;
    currentPage=matching.slice(page*pageSize,(page+1)*pageSize);
    if (!currentPage.some(record=>record.archiveIndex===highlighted)) {
      const active = getActive();
      highlighted=currentPage.some(record=>record.archiveIndex===active) ? active : null;
    }
    remember();
    list.replaceChildren();
    for (const [position,record] of currentPage.entries()) {
      const card=doc.createElement('button'), label=doc.createElement('span'), waveform=doc.createElement('canvas');
      card.type='button';
      card.dataset.sndClipIndex=String(record.archiveIndex);
      card.setAttribute('role','option');
      label.textContent=record.identity + (record.name?' · '+record.name:'') +
        (record.duplicateMember?' · archive row '+(record.archiveIndex+1):'') +
        (Number.isFinite(record.durationSeconds)?' · '+record.durationSeconds.toFixed(2)+' s':' · no waveform');
      waveform.width=144;waveform.height=28;
      waveform.setAttribute('aria-hidden','true');
      layout.append(card,label,waveform,record);
      card.onclick=()=>highlight(record);
      card.ondblclick=()=>openRecord(record);
      card.onkeydown=event=>{
        if (event.key==='Enter') { event.preventDefault(); openRecord(record); return; }
        const direction={ArrowUp:-1,ArrowDown:1}[event.key];
        if (!direction && event.key!=='Home' && event.key!=='End') return;
        event.preventDefault();
        const target=event.key==='Home'?0:event.key==='End'?currentPage.length-1:
          Math.max(0,Math.min(currentPage.length-1,position+direction));
        highlight(currentPage[target]);
        list.children[target].focus();
      };
      list.append(card);
      if (layout.hasWaves() && peaks.has(record.archiveIndex)) draw(waveform,peaks.get(record.archiveIndex));
    }
    const missing=currentPage.filter(record=>record.valid && !peaks.has(record.archiveIndex)).map(record=>record.archiveIndex);
    if (layout.hasWaves() && binding && missing.length) timer=setTimeout(()=>{
      pending={requestId:++sequence,indices:missing};
      post({type:'sndDockWaveformPeaks',binding,generation:model.generation,sourceFingerprint:model.sourceFingerprint,...pending});
    },90);
    prev.disabled=page===0;
    next.disabled=(page+1)*pageSize>=matching.length;
    status.textContent=currentPage.length ? (page*pageSize+1)+'–'+(page*pageSize+currentPage.length)+' of '+matching.length : 'No matching sounds';
    renderSelection();
    if (focusedIndex!==undefined) list.querySelector('[data-snd-clip-index="'+focusedIndex+'"]')?.focus({preventScroll:true});
  };
  const refine=installResultFilters(panel,records,query,()=>filter());
  search.title='Group,index or quoted phrases, -exclude, OR, group:7 rate:>=22050 role:voice is:duplicate';
  const filter = (restoredPage=0) => {
    const term=search.value.trim().toLowerCase().replace(/\s*,\s*/g,',');
    const pair=/^\d+,\d+$/.test(term) ? term.split(',').map(Number) : null;
    matching=refine(records.filter(record=>(!group.value || String(record.group)===group.value) &&
      (!category.value || record.category===category.value) && (!names.value || Boolean(record.name)===(names.value==='named')) &&
      (pair ? record.group===pair[0] && record.index===pair[1] :
        query.matches(record,search.value))));
    page=Math.min(restoredPage,Math.max(0,Math.ceil(matching.length/pageSize)-1));
    paint();
  };
  search.oninput=()=>filter();
  for (const control of [group,category,names]) control.onchange=()=>filter();
  prev.onclick=()=>{ if(page>0){page--;paint();list.firstElementChild?.focus();} };
  next.onclick=()=>{ if((page+1)*pageSize<matching.length){page++;paint();list.firstElementChild?.focus();} };
  doc.addEventListener('ikemakerSndSelectionChanged',()=>{ if(shown) renderSelection(); });
  win.addEventListener('message',({data})=>{
    if (data?.generation!==model.generation || data.sourceFingerprint!==model.sourceFingerprint) return;
    if (data.type==='sndHeaderDestinationState' && data.projection?.revision>revision) {
      revision=data.projection.revision;
      binding=data.projection.binding;
      cancelPeaks();
      peaks.clear();
      if (shown) paint();
      return;
    }
    if (data.type!=='sndDockWaveformPeaksResult' || !shown || !pending || !Array.isArray(data.items) ||
        data.requestId!==pending.requestId || data.binding!==binding) return;
    for (const item of data.items) {
      if (!pending.indices.includes(item.archiveIndex) || !Array.isArray(item.values) || item.values.length>72) continue;
      peaks.set(item.archiveIndex,item.values);
      if (peaks.size>cacheLimit) peaks.delete(peaks.keys().next().value);
      const canvas=list.querySelector('[data-snd-clip-index="'+item.archiveIndex+'"] canvas');
      if (canvas) draw(canvas,item.values);
    }
    pending=null;
  });
  const restored=memory.restore();
  if(restored){
    highlighted=restored.highlighted;
    filter(restored.page);
  }else matching=records;
  panel.querySelector('details').addEventListener('toggle',remember);
  return visible=>{
    if (shown===visible) return;
    shown=visible;
    if (visible) paint(); else cancelPeaks();
  };
}

module.exports = { STYLE, mount, installResultLayout, installResultFilters, resultMemory };
