'use strict';
const path = require('path');

const MESSAGE_TYPE = 'ikemaker.viewer-browser-state';
const legacySlot = Symbol('legacy browser');
function state(value = {}) {
  const open = value.open === true, visible = open && value.visible !== false, floating = open && value.floating === true;
  return Object.freeze({type:MESSAGE_TYPE,open,visible,floating,state:!open?'closed':!visible?'hidden':floating?'floating':'docked'});
}
function post(panel, message) { return panel?.webview?.postMessage?.(message); }
function publish(panel, value) { return post(panel, state(value)); }
function style() {
  const button = '.ikemaker-universal-toolbar [data-universal-slot="viewer-browser"]';
  return `${button}{position:relative}
${button}[data-browser-state]::after{position:absolute;right:0;bottom:0;min-width:9px;font:700 8px/9px var(--vscode-font-family);background:var(--vscode-editor-background);color:var(--vscode-foreground)}
${button}[data-browser-state="docked"]::after{content:"D"}
${button}[data-browser-state="floating"]::after{content:"F"}
${button}[data-browser-state="both"]::after{content:"D+F"}
${button}[data-browser-state="hidden"]::after{content:"H"}
${button}:is([data-browser-state="docked"],[data-browser-state="floating"],[data-browser-state="both"]){box-shadow:inset 0 -3px var(--vscode-focusBorder)}
${button}[data-browser-state="hidden"]{box-shadow:inset 0 -3px var(--vscode-descriptionForeground)}`;
}
function clientScript() { return `(function(){
  const button=document.querySelector('[data-universal-slot="viewer-browser"]');
  if(!button?.dataset||typeof button.setAttribute!=='function')return;
  const rightButton=document.querySelector('[data-toolbar-icon-action="command.air.toggleRightBrowser"]');
  const labels={closed:'closed — open browser',hidden:'hidden — show browser',docked:'open in main window — close browser',floating:'open in floating window — close browser',both:'open in main and floating windows'};
  function update({state,dockedCount,floatingCount,visibleCount,rightOpen,companionAction}) {
    if(!Object.hasOwn(labels,state))return;
    button.dataset.browserState=state;
    button.setAttribute('aria-pressed',state==='closed'?'false':'true');
    let label='Viewer Browser · '+labels[state];
    if([dockedCount,floatingCount,visibleCount].every(count=>Number.isSafeInteger(count)&&count>=0)) {
      const total=dockedCount+floatingCount;
      if(total>1&&visibleCount<=total){
        const parts=[];
        if(dockedCount)parts.push(dockedCount+' docked');
        if(floatingCount)parts.push(floatingCount+' floating');
        if(visibleCount<total)parts.push((total-visibleCount)+' hidden');
        label='Viewer Browsers · '+parts.join(', ');
      }
    }
    if(rightOpen===true&&['open','show','close'].includes(companionAction)){
      if(!dockedCount&&!floatingCount)label='Right Browser · '+(state==='hidden'?'hidden':state==='floating'?'floating':'docked');
      label+=' · Alt+Shift+B will '+companionAction+' the companion Browser';
    }else label+=' · Alt+Shift+B';
    rightButton?.setAttribute('aria-pressed',rightOpen===true?'true':'false');
    button.title=label;
    button.setAttribute('aria-label',button.title);
  }
  update({state:'closed'});
  addEventListener('message',event=>{if(event.data?.type===${JSON.stringify(MESSAGE_TYPE)})update(event.data)});
})();`; }
const owners=new Map(),browsers=new Map(),bindings=new WeakMap(),browserBindings=new WeakMap();
function identity(surface,file){return surface+'\0'+path.resolve(file).toLowerCase();}
// A Right Browser belongs to the Viewer panel that opened it, even after it shows another file.
function hostPanel(record) {
  const panel = record.browserRole === 'right' ? record.rightViewerPanel : null;
  return panel && record.rightViewerAir && bindings.get(panel)?.key === identity('air', record.rightViewerAir) ? panel : null;
}
function hostedBy(panel) {
  return [...browsers.values()].flatMap(records => [...records.values()]).filter(({record}) => hostPanel(record) === panel);
}
function notify(key, extra = []) {
  const targets = new Set([...(owners.get(key) || []), ...extra]);
  for (const {record} of browsers.get(key)?.values() || []) { const host = hostPanel(record); if (host) targets.add(host); }
  for (const panel of targets) if (bindings.has(panel)) notifyPanel(panel, bindings.get(panel).key);
}
function notifyPanel(panel, key) {
  let dockedCount = 0, floatingCount = 0, visibleCount = 0, rightOpen = false, companionAction = 'open';
  const entries = [...(browsers.get(key)?.values() || [])].filter(({record}) => !hostPanel(record));
  for (const {record,slot} of [...entries, ...hostedBy(panel)]) {
    if (record.disposed || record.unavailable) continue;
    if (record.floating === true) floatingCount += 1;
    else dockedCount += 1;
    if (record.panel.visible !== false) visibleCount += 1;
    if (slot !== legacySlot && record.browserRole === 'right') rightOpen = true;
    else companionAction = record.panel.visible === false ? 'show' : 'close';
  }
  const count = dockedCount + floatingCount;
  const base = state({open:count > 0, visible:visibleCount > 0, floating:floatingCount > 0});
  const aggregate = count < 2 ? base : {
    ...base, state:visibleCount && dockedCount && floatingCount ? 'both' : base.state,
    dockedCount, floatingCount, visibleCount
  };
  const message = Object.freeze(rightOpen ? { ...aggregate, rightOpen, companionAction } : aggregate);
  post(panel, message);
}
function registerOwner(panel,surface,file){
 if(!['air','sff','snd','palette'].includes(surface)||!file||!panel||surface==='palette'&&!/[.]sff$/i.test(file))return;
 const key=identity(surface,file),old=bindings.get(panel);
 if(old?.key===key){notify(key);return;}
 if(old){owners.get(old.key)?.delete(panel);for(const subscription of old.subscriptions)subscription?.dispose?.();}
 if(!owners.has(key))owners.set(key,new Set());owners.get(key).add(panel);
 const subscriptions=[panel.onDidChangeViewState?.(()=>notify(key)),panel.webview?.onDidReceiveMessage?.(()=>notify(key)),panel.onDidDispose?.(()=>{owners.get(key)?.delete(panel);bindings.delete(panel);for(const subscription of subscriptions)subscription?.dispose?.();})];
 bindings.set(panel,{key,subscriptions});notify(key);
}
function browserSlot(surface,record) {
  const {browserId,browserRole} = record;
  return surface === 'air' && ['right','companion'].includes(browserRole) &&
    typeof browserId === 'string' && browserId.length > 0 && browserId.length <= 128 &&
    browserId.trim() === browserId ? browserId : legacySlot;
}
function removeBrowser(panel,binding) {
  const records = browsers.get(binding.key);
  if (records?.get(binding.slot) === binding) {
    records.delete(binding.slot);
    if (!records.size) browsers.delete(binding.key);
  }
  browserBindings.delete(panel);
  for (const subscription of binding.subscriptions) subscription?.dispose?.();
  const host = hostPanel(binding.record);
  if (host) notify(binding.key, [host]);
}
function registerBrowser(surface,record) {
  if (!record?.panel || record.transferPinned) return;
  const file = record.filename || record.data?.airPath;
  if (!file) return;
  const {panel} = record, key = identity(surface,file), slot = browserSlot(surface,record), old = browserBindings.get(panel);
  if (old?.key === key && old.slot === slot) {
    if (browsers.get(key)?.get(slot) === old) old.record = record;
    notify(key);
    return;
  }
  // Check the destination before detaching the panel from its current AIR.
  if (slot !== legacySlot && browsers.get(key)?.has(slot)) return;
  if (old) {
    removeBrowser(panel,old);
    if (old.key !== key) notify(old.key);
  }
  if (!browsers.has(key)) browsers.set(key,new Map());
  const records = browsers.get(key);
  const binding = {key,slot,record,subscriptions:[]};
  records.set(slot,binding);
  browserBindings.set(panel,binding);
  binding.subscriptions = [
    panel.onDidChangeViewState?.(() => { if (browserBindings.get(panel) === binding) notify(key); }),
    panel.onDidDispose?.(() => {
      if (browserBindings.get(panel) !== binding) return;
      removeBrowser(panel,binding);
      notify(key);
    })
  ];
  notify(key);
}
function refreshBrowser(surface,record){registerBrowser(surface,record);}
module.exports={MESSAGE_TYPE,state,publish,style,clientScript,registerOwner,registerBrowser,refreshBrowser};
