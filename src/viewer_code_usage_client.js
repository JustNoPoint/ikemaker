'use strict';
exports.tab='<button type="button" role="tab" data-ref="usage" id="codeRefTab-usage" aria-controls="codeUsageView" aria-selected="false" tabindex="-1">Usage</button>';
exports.view=`<div id="codeUsageView" class="code-pane-body" role="tabpanel" aria-labelledby="codeRefTab-usage" hidden>
<strong>Project Symbols &amp; Contracts</strong>
<input type="search" id="usageSearch" maxlength="256" placeholder="Search assigned sources" aria-label="Search assigned sources">
<select id="usageGroup" aria-label="Symbol category"><option value="">All categories</option></select>
<select hidden id="usageFlow" aria-label="String flow role"></select>
<div><button id="usageRefresh">Refresh</button><button id="usagePrev">Previous</button><button id="usageNext">Next</button></div>
<div id="usageStatus" role="status"></div><div id="usageRows"></div></div>`;
exports.style=`
#codeUsageView{display:flex;flex-direction:column;gap:4px;min-height:0;overflow:auto}
#codeUsageView input,#codeUsageView select{width:100%;min-width:0;background:var(--vscode-input-background);color:var(--vscode-input-foreground)}
#usageRows{overflow:auto;min-height:70px}
#usageRows h3,#usageRows h4{font:inherit;font-weight:600;overflow-wrap:anywhere;margin:5px 3px}
#usageRows h4{font-size:.95em;color:var(--vscode-descriptionForeground)}
#usageRows details{overflow-wrap:anywhere;padding:2px 4px;color:var(--vscode-descriptionForeground)}
#usageRows summary{cursor:pointer}
#usageRows button{display:block;width:100%;text-align:left;white-space:normal;overflow-wrap:anywhere;background:transparent;color:inherit;border:0;border-bottom:1px solid var(--vscode-panel-border);padding:4px}
#usageRows button:hover{background:var(--vscode-list-hoverBackground)}
#usageRows button:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}`;
exports.mount=function(vscode){
  function renderInspector(rows, data, jump) {
    const el = (tag, text) => {
      const n = document.createElement(tag);
      if (text != null) n.textContent = text;
      return n;
    };
    const btn = (label, key) => {
      const b = el('button', label);
      b.type = 'button';
      b.addEventListener('click', () => jump(key));
      return b;
    };
    const where = (r) => r.file + ':' + (r.line + 1);
    let i = 0;
    while (i < data.length) {
      const r = data[i];
      if (r.role === 'Call') {
        const h = el('h3');
        h.append(btn(r.name + ' — ' + where(r), r.key));
        rows.append(h);
        for (const l of r.links || []) rows.append(btn(l.label + ' — ' + where(l), l.key));
        i++;
        continue;
      }
      rows.append(el('h3', r.name));
      while (i < data.length && data[i].name === r.name && data[i].role !== 'Call') {
        const role = data[i].role;
        rows.append(el('h4', role));
        while (i < data.length && data[i].name === r.name && data[i].role === role) {
          const d = data[i++];
          rows.append(btn(d.detail + ' — ' + where(d), d.key));
        }
      }
    }
  }
  const get=id=>document.getElementById('usage'+id);
  const rows=get('Rows'),group=get('Group'),query=get('Search'),note=get('Status');
  const flow=get('Flow');
  let sequence=0,offset=0,next=0,timer;
  function clear(){
    clearTimeout(timer);sequence++;rows.replaceChildren();
    get('Prev').disabled=get('Next').disabled=true;
  }
  function load(start=0,refresh=false){
    clear();note.textContent='Finding symbols…';
    vscode.postMessage({type:'viewerUsage',query:query.value,category:group.value,flow:flow.value,offset:start,refresh,sequence});
  }
  query.oninput=()=>{clear();timer=setTimeout(()=>load(),180);};
  group.onchange=()=>{flow.value='';load();};
  flow.onchange=()=>load();
  get('Refresh').onclick=()=>load(0,true);
  get('Prev').onclick=()=>load(Math.max(0,offset-60));
  get('Next').onclick=()=>load(next);
  document.addEventListener('viewerUsageShow',()=>load(0,true));
  window.addEventListener('message',({data:m})=>{
    if(m?.type==='viewerUsageChanged'||m?.type==='viewerAuthoringInvalidated'){
      flow.hidden=true;flow.replaceChildren();clear();note.textContent='Sources or settings changed. Refresh Usage.';return;
    }
    if(m?.type!=='viewerUsagePage'||m.sequence!==sequence)return;
    if(m.reason){clear();note.textContent=m.reason;return;}
    if(group.options.length===1)for(const g of m.groups)group.add(new Option(g.label,g.id));
    const selected=flow.value;
    flow.hidden=!m.strings;
    flow.replaceChildren();
    if(m.strings){
      flow.add(new Option('All symbols',''));
      flow.add(new Option('Any string flow','*'));
      for(const tag of new Set([...m.roles,selected]))if(tag && tag!=='*')flow.add(new Option(tag,tag));
      flow.value=selected;
    }
    offset=m.offset;next=offset+m.rows.length;
    get('Prev').disabled=!offset;get('Next').disabled=next>=m.total;
    note.textContent=(m.rows.length?(offset+1)+'–'+next+' of '+m.total:'No matches')+(m.skipped?' · Partial results, '+m.skipped+' sources skipped':'');
    if(group.value==='mapInspector'){
      renderInspector(rows,m.rows,key=>vscode.postMessage({type:'viewerUsageJump',key,sequence:m.sequence}));
      return;
    }
    for(const r of m.rows){
      const b=document.createElement('button');
      b.type='button';b.textContent=[r.name,r.role,r.detail,r.file+':'+(r.line+1)].filter(Boolean).join(' · ');
      b.title='Open exact source in VS Code';
      b.onclick=()=>vscode.postMessage({type:'viewerUsageJump',key:r.key,sequence:m.sequence});
      rows.append(b);
      if(r.contract?.length){
        const box=document.createElement('details'),title=document.createElement('summary');
        title.textContent=r.name+' · Contract';
        box.append(title);
        for(const line of r.contract){
          const detail=document.createElement('div');
          detail.textContent=line;box.append(detail);
        }
        rows.append(box);
      }
    }
  });
};
