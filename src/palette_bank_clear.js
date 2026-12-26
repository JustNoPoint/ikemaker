'use strict';

function reviewBankClear({doc, opener, plan, prove, apply}) {
  let draft;
  try { draft=plan(); } catch(error) { return error.message; }

  const dialog=doc.createElement('dialog');
  dialog.className='bank-clear-review';
  dialog.setAttribute('aria-labelledby','bankClearTitle');
  dialog.innerHTML='<h2 id="bankClearTitle">Clear palette in Bank B</h2>'+
    '<p id="bankClearScope"></p><p id="bankClearSummary"></p>'+
    '<div class="bank-clear-preview" hidden><span>Before</span><div></div><span>After</span><div></div></div>'+
    '<details><summary>See exact changed slots</summary><ol class="bank-clear-slots"></ol></details>'+
    '<p id="bankClearStatus" role="status" tabindex="-1" hidden></p>'+
    '<div class="live-tools"><button id="cancelBankClear" type="button">Cancel</button>'+
    '<button id="applyBankClear" type="button"></button></div>';
  const find=id=>dialog.querySelector('#'+id), scope=find('bankClearScope'), summary=find('bankClearSummary'),
    status=find('bankClearStatus'), cancel=find('cancelBankClear'), confirm=find('applyBankClear');
  scope.textContent=draft.scope;
  summary.textContent=draft.changed.length+' of '+draft.count+' slots change to black. Alpha, index 0, locked slots, and index order stay the same. This edits the Bank B working palette only.';
  const chipFor=color=>{
    const chip=doc.createElement('span');
    chip.setAttribute('aria-hidden','true');
    chip.style.setProperty('--bank-clear-color','rgba('+color.slice(0,3).join(',')+','+(color[3]/255)+')');
    return chip;
  };
  const preview=dialog.querySelector('.bank-clear-preview');
  const [beforeStrip,afterStrip]=preview.querySelectorAll('div');
  preview.hidden=!draft.changed.length;
  for(const index of draft.changed.slice(0,8)){
    beforeStrip.append(chipFor(draft.before[index]));
    afterStrip.append(chipFor(draft.colors[index]));
  }
  const list=dialog.querySelector('ol');
  for(const index of draft.changed){
    const row=doc.createElement('li'), before=draft.before[index], after=draft.colors[index];
    row.append(chipFor(before),chipFor(after));
    const text=doc.createElement('span');
    text.textContent='Index '+index+': RGBA '+before.join(', ')+' → '+after.join(', ');
    row.append(text);
    list.append(row);
  }
  dialog.querySelector('details').hidden=!draft.changed.length;
  confirm.textContent=draft.clone?'Clone and clear Bank B':'Clear reviewed slots';
  const canApply=draft.mutates;
  confirm.disabled=true;
  if(!canApply)summary.textContent=draft.clone?'Bank A already matches empty Bank B. No slots would change.':'The editable RGB slots in this Bank B palette are already black.';
  cancel.onclick=()=>dialog.close();
  const currentPlan=()=>{
    const current=plan();
    if(current.seal!==draft.seal)throw Error('The palette, locks, or Bank B changed. Close this review and open Clear palette again.');
    return current;
  };
  const refuse=error=>{
    if(!dialog.open)return;
    status.textContent=error.message;
    status.hidden=false;
    confirm.disabled=true;
    status.focus();
  };
  let token;
  confirm.onclick=async()=>{
    confirm.disabled=true;
    try{
      currentPlan();
      await prove(token);
      if(!dialog.open)return;
      apply(currentPlan());
      dialog.close();
    }catch(error){refuse(error);}
  };
  dialog.addEventListener('close',()=>{
    dialog.remove();
    if(opener?.isConnected)opener.focus();
    if(doc.activeElement!==opener)doc.querySelector('[data-toolbar-menu="Table tools"] summary')?.focus();
  },{once:true});
  doc.body.append(dialog);
  dialog.showModal();
  cancel.focus();
  if(canApply)prove().then(proof=>{
    if(!dialog.open)return;
    token=proof;
    currentPlan();
    confirm.disabled=false;
  }).catch(refuse);
  return '';
}

function styles(){
  return '.bank-clear-review{box-sizing:border-box;width:min(560px,calc(100vw - 20px));max-height:calc(100vh - 20px);overflow:auto;background:var(--vscode-editorWidget-background,var(--vscode-editor-background));color:var(--vscode-foreground);border:1px solid var(--vscode-focusBorder);padding:12px}.bank-clear-review h2{margin:0;font-size:16px}.bank-clear-review::backdrop{background:#0008}.bank-clear-review summary{cursor:pointer}.bank-clear-review .bank-clear-slots{list-style:none;padding:0;margin:6px 0;overflow:auto;max-height:28vh}.bank-clear-slots li{display:flex;align-items:center;gap:5px;margin:3px;overflow-wrap:anywhere}.bank-clear-preview:not([hidden]){display:grid;grid-template-columns:auto 1fr;gap:3px 8px;align-items:center;margin:8px 0}.bank-clear-preview div{display:flex;gap:3px}.bank-clear-preview div span,.bank-clear-slots li span[aria-hidden]{width:14px;height:14px;flex:none;border:1px solid var(--vscode-panel-border);background-color:var(--bank-clear-color)}.bank-clear-review .live-tools{justify-content:flex-end;margin-top:8px}';
}

module.exports={reviewBankClear,styles};

