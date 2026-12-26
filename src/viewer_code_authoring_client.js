'use strict';
// All insertion requests use the linked editor. Only the host can resolve catalog handles.
function mount(vscode,paintFavorite) {
  var view = document.getElementById('codeAuthoringView');
  var input = document.getElementById('authoringQuery');
  var status = document.getElementById('authoringStatus');
  var list = document.getElementById('authoringRows');
  if (!view || !input || !status || !list) return;
function quickLibrary(vscode,input,list,status,render) {
  let data,mode='',saved='',busy=false,focused='',feedback='';
  const toolbar=document.createElement('div');
  toolbar.hidden=true;
  input.before(toolbar);
  function button(parent,label,action){
    const el=document.createElement('button');
    el.type='button';el.textContent=label;el.onclick=action;parent.append(el);
    return el;
  }
  const back=button(toolbar,'‹ Authoring',()=>{
    mode='';toolbar.hidden=true;input.value=saved;feedback='';
    input.placeholder='Search all categories';render();input.focus();
  });
  const select=document.createElement('select');
  select.setAttribute('aria-label','Library view');
  select.style.maxWidth='100%';
  for(const [key,label] of Object.entries({favorites:'Favorites',recents:'Recent',examples:'Example Templates',all:'All library entries'}))
    select.add(new Option(label,key));
  toolbar.append(select);
  select.onchange=()=>show(select.value);
  function show(key){
    if(!mode)saved=input.value;
    mode=key;select.value=key;toolbar.hidden=false;
    input.placeholder='Search library';input.value='';feedback='';render();input.focus();
  }
  function visit(item) {
    if(!item)return;
    if(item.kind==='examplePack'){
      show('examples');input.value=item.label;render();return;
    }
    if(item.kind==='structure'){
      if(!item.insertKey){status.textContent='Structure unavailable for this target.';return;}
      document.dispatchEvent(new CustomEvent('viewerInsertStructure',{detail:item.insertKey}));return;
    }
    document.getElementById('codeRefTab-recipes').click();
    document.dispatchEvent(new CustomEvent('viewerRecipeLocate',{detail:item}));
  }
  function draw(){
    if(!mode)return false;
    list.replaceChildren();
    if(!data){status.textContent='Refreshing library…';return true;}
    const q=input.value.trim().toLowerCase();
    const items=data[mode].filter(item=>[item.label,item.parentLabel,item.detail,item.source].join(' ').toLowerCase().includes(q));
    status.textContent=feedback || (mode==='examples'?'Offline references only. Verify compatibility before use.':items.length+' entries');
    for(const item of items){
      const box=document.createElement('div');
      const title=[item.parentLabel,item.label].filter(Boolean).join(' › ');
      const toggle=button(box,'',()=>{
        if(busy)return;
        busy=true;focused=item.id;feedback='';
        vscode.postMessage({type:'viewerLibraryFavorite',key:item.key});
      });
      toggle.title=(item.favorite?'Remove from favorites: ':'Add to favorites: ')+title;
      toggle.setAttribute('aria-label',toggle.title);
      paintFavorite(toggle,item.favorite);
      if(item.kind==='examplePack')box.append(document.createTextNode(title));
      else button(box,title,()=>visit(item)).title=item.kind==='structure'?'Insert structure':'Open recipe';
      const note=document.createElement('p');
      note.textContent=[item.detail,item.source,item.compatibility,item.status].filter(t=>typeof t==='string').join(' · ');
      box.append(note);list.append(box);
      if(item.id===focused && !busy && toolbar.getClientRects().length){toggle.focus();focused='';}
    }
    if(focused && !busy && toolbar.getClientRects().length){back.focus();focused='';}
    return true;
  }
  return {draw,show,set:value=>{data=value;},visit:id=>visit(data?.all.find(i=>i.id===id)),
    updated:reason=>{busy=false;feedback=reason||'Favorites updated.';}};
}
  const quick=quickLibrary(vscode,input,list,status,render);
  const sample = document.getElementById('authoringExample');
  let exampleKey = '';
  function clearExample() { exampleKey = ''; sample.hidden = true; }
  sample.querySelector('button').onclick = () => {
    if (exampleKey && !sample.hidden) vscode.postMessage({type:'viewerCopyExample',key:exampleKey});
  };
  var loaded = false, collapsed = {};
  var rows = [], roots = [], byKey = {}, kids = {}, open = {}, target = '', note = '';
  function visible() { return !view.hidden && view.getClientRects().length > 0; }
  function request() { vscode.postMessage({ type: 'viewerAuthoringRequest' }); }
  function rebuild() {
    byKey = {}; kids = {}; roots = [];
    rows.forEach(function (r) { byKey[r.key] = r; });
    rows.forEach(function (r) {
      if (r.parent != null && byKey[r.parent]) (kids[r.parent] = kids[r.parent] || []).push(r);
      else roots.push(r);
    });
  }
  function render(focusKey) {
    if(quick.draw())return;
    var q = input.value.trim().toLowerCase(), keep = null, seen = {}, buttons = {};
    if (q) {
      keep = {};
      rows.forEach(function (r) {
        var hay = (r.label + ' ' + (r.description || '') + ' ' + (r.kind || '')).toLowerCase();
        if (hay.indexOf(q) < 0) return;
        for (var c = r; c && !keep[c.key]; c = c.parent != null ? byKey[c.parent] : null) keep[c.key] = true;
      });
    }
    clearExample();
    list.textContent = '';
    function emit(r, d) {
      if (seen[r.key] || (keep && !keep[r.key])) return;
      seen[r.key] = true;
      var b = document.createElement('button');
      b.type = 'button'; b.dataset.key = r.key; b.dataset.kind = r.kind;
      if (r.kind === 'controller' || r.kind === 'structure') b.setAttribute('aria-label', 'Insert ' + r.label);
      b.style.cssText = 'display:block;width:100%;text-align:left;border:0;font:inherit;cursor:pointer;padding:2px 6px 2px ' + (6 + Math.min(d, 3) * 14) + 'px;';
      var expanded = keep ? !collapsed[r.key] : !!open[r.key];
      if (r.branch) {
        b.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        b.textContent = (expanded ? '\u25BE ' : '\u25B8 ') + r.label;
      } else { b.textContent = '\u00B7 ' + r.label; b.title = r.description || ''; }
      if (r.kind === 'controller') {
        b.setAttribute('aria-keyshortcuts','Shift+F10');
        b.title += ' · Right-click or Shift+F10 for insertion style';
      }
      b.addEventListener('click', function () {
        clearExample();
        if (r.kind === 'luaApi' || r.kind === 'visualDefReference') {
          exampleKey = r.key;
          vscode.postMessage({type:'viewerExample',key:r.key});
        }
        else if (r.branch) { if (keep) collapsed[r.key] = expanded; else open[r.key] = !expanded; render(r.key); }
        else if(r.entryId)quick.visit(r.entryId);
        else if(r.shortcut==='examples'||r.shortcut==='favorites')quick.show(r.shortcut);
        else if (r.shortcut==='recipes'||r.shortcut==='usage') {
          const tab = document.getElementById('codeRefTab-'+r.shortcut);
          tab.click(); tab.focus();
        }
        else if (r.kind === 'stageAttachedReference' || r.kind === 'stageAuthoringEntry') {
          vscode.postMessage({type:'viewerStageReference',key:r.key});
        }
        else if (r.kind === 'structure') {
          document.dispatchEvent(new CustomEvent('viewerInsertStructure',{detail:r.key}));
        }
        else if (r.kind === 'controller') {
          document.dispatchEvent(new CustomEvent('viewerInsertAuthoring', {detail:r.key}));
        }
        else status.textContent = r.label + (r.description ? ' — ' + r.description : '');
      });
      buttons[r.key] = b;
      if (r.review) {
        var line = document.createElement('div'), marker = document.createElement('button');
        line.style.display = 'flex';
        b.style.minWidth = '0';
        marker.type = 'button';
        marker.dataset.review = r.review;
        marker.style.cssText = 'width:auto;flex:none;color:var(--vscode-textLink-foreground)';
        marker.textContent = r.review === 'clear' ? 'Clear…' : 'Review…';
        marker.title = (r.review === 'clear' ? 'Clear change markers for ' : 'Review changes to ') + r.label;
        marker.setAttribute('aria-label', marker.title);
        marker.addEventListener('click', function () {
          vscode.postMessage({type:'viewerReviewMarker', key:r.key});
        });
        line.append(b,marker); list.appendChild(line);
      } else list.appendChild(b);
      if (r.branch && expanded) (kids[r.key] || []).forEach(function (c) { emit(c, d + 1); });
    }
    roots.forEach(function (r) { emit(r, 0); });
    if (focusKey && buttons[focusKey]) buttons[focusKey].focus();
    status.textContent = note || (target ? target + ' · ' + (q ? Object.keys(keep).length + ' matches and groups' : rows.length + ' entries') : 'Loading…');
  }
  input.addEventListener('input', function () { collapsed = {}; render(); });
  document.addEventListener('viewerAuthoringShow', function () { if (!loaded) request(); });
  window.addEventListener('message', function (e) {
    var m = e.data;
    if (!m || typeof m !== 'object') return;
    if (m.type === 'viewerExampleReady' && m.key === exampleKey) {
      sample.querySelector('strong').textContent = m.example.title;
      sample.querySelector('pre').textContent = m.example.text;
      sample.querySelector('p').textContent = m.example.detail;
      sample.hidden = false;
      sample.scrollTop = 0;
      status.textContent = 'Reference only. Open a matching native file to insert.';
    } else if (m.type === 'viewerExampleNotice' && m.key === exampleKey) {
      status.textContent = m.text;
    } else if(m.type==='viewerReviewResult'){
      if (m.reason) status.textContent = m.reason;
      else if (m.changed) status.textContent = 'Change markers updated.';
      else if (m.changed === false) status.textContent = 'No markers changed.';
    } else if(m.type==='viewerLibraryUpdated'){
      quick.updated(m.reason);
      if(visible())request();else loaded=false;
    } else if (m.type === 'viewerAuthoringSnapshot') {
      quick.set(m.quick);
      open = {}; collapsed = {}; loaded = !m.reason;
      rows = Array.isArray(m.rows) ? m.rows : []; target = m.target || ''; note = m.reason || '';
      rebuild(); render();
    } else if (m.type === 'viewerAuthoringInvalidated') {
      quick.set(null);loaded = false; rows = []; target = ''; note = ''; rebuild(); render();
      if (visible()) request();
    }
  });
  render();
}
module.exports = { mount };
