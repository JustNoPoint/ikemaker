'use strict';
exports.tab = '<button type="button" role="tab" data-ref="recipes" id="codeRefTab-recipes" aria-controls="codeRecipesView" aria-selected="false" tabindex="-1">Recipes</button>' +
  '<button type="button" role="tab" data-ref="personal" id="codeRefTab-personal" aria-controls="codeRecipesView" aria-selected="false" tabindex="-1">My Recipes</button>';
exports.view = '<div id="codeRecipesView" class="code-pane-body" role="tabpanel" aria-labelledby="codeRefTab-recipes" hidden>' +
  '<input type="search" id="recipeQuery" aria-label="Search recipes" placeholder="Search recipes and sections">' +
  '<div id="recipeNotice" role="status"></div><div id="recipeRows"></div></div>';
exports.style = `
#codeRecipesView {display:flex; flex-direction:column; gap:4px; overflow:hidden; min-height:0}
#recipeRows {overflow:auto; flex:1; overflow-wrap:anywhere}
#recipeRows summary {cursor:pointer; padding:3px 2px}
#recipeRows summary:hover {background:var(--vscode-list-hoverBackground)}
#recipeRows summary:focus-visible {outline:1px solid var(--vscode-focusBorder);outline-offset:-1px}
#recipeRows details details {margin-inline-start:8px}
#recipeRows pre {white-space:pre-wrap;user-select:text;font-family:var(--vscode-editor-font-family);background:var(--vscode-textCodeBlock-background);padding:3px}
#recipeRows p,#recipeRows pre {margin:3px 0}
#recipeQuery {min-width:0;width:100%;font:inherit;color:var(--vscode-input-foreground);background:var(--vscode-input-background)}
`;
exports.mount = function mount(vscode) {
  const get = id => document.getElementById(id);
  const view=get('codeRecipesView'),query=get('recipeQuery'),list=get('recipeRows'),notice=get('recipeNotice');
  let locate=null,related=null;
  const reset=document.createElement('button');
  reset.type='button';reset.textContent='Show all recipes';reset.hidden=true;
  reset.onclick=()=>{related=null;render();query.focus();};
  query.after(reset);
  document.addEventListener('viewerRelatedRecipes',({detail})=>{
    related=detail;query.value='';render();query.focus();
  });
  let personal=false;
  const searches=['',''];
  const opened=new Set();
  let rows=[],engine='',reason='';
  function add(parent,tag,text){
    const el=document.createElement(tag);
    if(text) el.textContent=text;
    parent.append(el);
    return el;
  }
  function branch(parent,item,expand,searching){
    const box=add(parent,'details');
    box.dataset.recipeId=item.id;
    add(box,'summary',item.label);
    box.open=expand||opened.has(item.id);
    box.ontoggle=()=>{
      if (!searching && box.isConnected) box.open ? opened.add(item.id) : opened.delete(item.id);
    };
    if(item.detail)add(box,'p',item.detail);
    return box;
  }
  function render(){
    reset.hidden=!related;
    list.replaceChildren();
    const q=query.value.trim().toLowerCase();
    const matches=item=>[item.label,item.detail,item.source].join(' ').toLowerCase().includes(q);
    for (const recipe of rows) {
      const available=related?recipe.sections.filter(s=>s.available&&related.ids.includes(s.id)):recipe.sections;
      if(related&&!available.length)continue;
      const sections=matches(recipe)?available:available.filter(matches);
      if (!sections.length && !matches(recipe)) continue;
      const group=branch(list,recipe,!!q||!!related,!!q||!!related);
      add(group,'small',recipe.source);
      for (const s of sections) {
        const box=branch(group,s,false,!!q);
        if (s.available) {
          add(box,'pre',s.text);
          const stage=add(box,'button','Stage section…');
          stage.type='button';
          stage.title='Preview in a staged draft at the caret. Review and Apply separately.';
          stage.onclick=()=>document.dispatchEvent(new CustomEvent('viewerStageRecipe',{detail:s.offer}));
        }
        else add(box,'p',s.reason);
      }
    }
    notice.textContent=reason || ((related?'Using '+related.name+' · ':'')+engine+' · '+list.childElementCount+' recipes');
  }
  function load(){
    locate=null;related=null;
    searches[Number(personal)]=query.value;
    personal=view.getAttribute('aria-labelledby')==='codeRefTab-personal';
    query.value=searches[Number(personal)];
    rows=[];reason='Loading recipes…';render();
    vscode.postMessage({type:personal?'viewerPersonalRequest':'viewerRecipesRequest'});
  }
  function locateRecipe(){
    if(!locate||personal||!rows.length)return;
    const item=locate;locate=null;
    const recipe=rows.find(r=>r.id===(item.parentId||item.id));
    if(!recipe){notice.textContent='Recipe unavailable for this engine.';return;}
    query.value=recipe.label;opened.add(recipe.id);
    if(item.parentId)opened.add(item.id);
    render();
    const box=list.querySelector('[data-recipe-id="'+CSS.escape(item.id)+'"]');
    box?.querySelector('summary')?.focus();
  }
  document.addEventListener('viewerRecipeLocate',event=>{locate=event.detail;locateRecipe();});
  query.oninput=()=>{locate=null;render();};
  document.addEventListener('viewerRecipesShow',load);
  window.addEventListener('message',({data})=>{
    if(data?.type==='viewerAuthoringInvalidated'){
      rows=[];reason='Refresh recipes';render();
      if(view.getClientRects().length)load();
    }
    if(data?.type==='viewerRecipesList' && !!data.personal===personal){
      rows=data.rows||[];reason=data.reason || (personal && !rows.length?'No saved examples for this character. Pin a source block in Personal Examples.':'');engine=data.engine;render();locateRecipe();
    }
  });
};