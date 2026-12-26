
'use strict';
const {randomUUID}=require('crypto');
// entity_file_order uses canonical paths internally. The client can address
// only the lifetime token of a still registered panel, never a path.
const O=require('./entity_file_order');
exports.createTabs=function(vscode,context){
 const reg=new Map();let epoch=0,state={},files=[];
 const counts=require('./viewer_code_tab_diagnostics').create(vscode,context,reg,updates=>{
  const message={type:'viewerCodeTabDiagnostics',epoch,updates};
  for(const e of reg.values())if(e.ready)Promise.resolve(e.panel.webview.postMessage(message)).catch(()=>{});
 });
 // Dirty changes never change tab identity or invalidate pending navigation.
 function refreshDirty(doc) {
  if (!doc || doc.uri?.scheme !== 'file' || doc.uri.authority || doc.uri.query || doc.uri.fragment || doc.isClosed) return;
  const entry = reg.get(O.key(doc.fileName));
  if (!entry || entry.dirty === doc.isDirty) return;
  entry.dirty = doc.isDirty;
  const update = {type:'viewerCodeTabDirty',epoch,token:entry.token,dirty:entry.dirty};
  for (const e of reg.values()) if (e.ready) Promise.resolve(e.panel.webview.postMessage(update)).catch(()=>{});
 }
 if (context) context.subscriptions.push(
  vscode.workspace.onDidChangeTextDocument(event=>refreshDirty(event.document)),
  vscode.workspace.onDidSaveTextDocument(refreshDirty)
 );
 const sync=()=>{const r=O.reconcile(files,state);files=r.items;state=r.state;};
 const byToken=t=>files.find(f=>entryOf(f).token===t);
 const entryOf=f=>reg.get(O.key(f.filename));
 const store=require('./viewer_code_tab_store').createStore(context?.workspaceState,()=>{
  void vscode.window.showWarningMessage('Could not remember the Text Editor tab layout. Your open documents are unchanged.');
 });
 const preferences=()=>files.map(f=>({filename:f.filename,defPath:entryOf(f).binding.defPath,pinned:f.pinned,hidden:f.hidden}));
 const visible=()=>files.filter(f=>!f.hidden);
 const check=(...es)=>new Set(es).forEach(e=>{
  if(!e||reg.get(O.key(e.binding.filename))!==e)throw Error('The editor was closed.');
  if(require('./authoring_context_registry').isClosingOwner(e.binding.defPath))throw Error('The character is closing.');
  e.binding.assertCurrent();
 });

 function send(e){if(!e.ready)return;return e.panel.webview.postMessage({type:'viewerCodeTabs',epoch,active:e.token,
  items:files.map(f=>({token:entryOf(f).token,file:f.filename,owner:entryOf(f).binding.defPath,native:!!entryOf(f).native,dirty:entryOf(f).dirty,...entryOf(f).diagnostics,pinned:!!f.pinned,hidden:!!f.hidden}))});}
 const broadcast=()=>{
  for(const e of reg.values())Promise.resolve(send(e)).catch(()=>{}); // refreshed on activation
 };
 const bump=(save=true)=>{epoch++;sync();if(save)void store.save(preferences());broadcast();};
 function reconcileNative(force=false,explicitKey=null){
  const panels=[...reg.values()].filter(e=>!e.native);
  const projected=require('./viewer_code_native_tabs').project(vscode,panels);
  let changed=force;
  for(const [k,e] of reg){
   if(!e.native)continue;
   const current=projected.get(k);
   if(current && current.binding.defPath===e.binding.defPath && !force){
    Object.assign(e,current);
    projected.delete(k);
   }else{
    reg.delete(k);
    changed=true;
   }
  }
  files=files.filter(f=>reg.has(O.key(f.filename)));
  for(const [k,e] of projected){
   if(reg.size>=O.MAX_FILES)break;
   e.token=randomUUID();
   e.dirty=!!vscode.workspace.textDocuments.find(doc=>!doc.isClosed && doc.uri?.scheme==='file' &&
     doc.fileName && O.key(doc.fileName)===k && doc.isDirty);
   e.diagnostics=counts(e.binding.filename);
   reg.set(k,e);
   files.push({filename:e.binding.filename,id:k});
   changed=true;
  }
  if(changed){
   state=store.restore(preferences());
   // Only an explicit Viewer open reveals its restored tab. Passive native tabs keep their layout.
   const reveal=explicitKey!==null && state.hidden.includes(explicitKey);
   if(reveal)state=O.setHidden(files,state,explicitKey,false);
   bump(reveal);
  }
 }
 const groups=vscode.window.tabGroups;
 if(context && groups?.onDidChangeTabs){
  context.subscriptions.push(groups.onDidChangeTabs(()=>reconcileNative()));
  if(groups.onDidChangeTabGroups)context.subscriptions.push(groups.onDidChangeTabGroups(()=>reconcileNative()));
 }
 function show(me,e){
  if(!e.native)return e.panel.reveal(e.panel.viewColumn,false);
  const version=epoch;
  return e.reveal(()=>{
   if(epoch!==version||!me.panel.active)throw Error('The open tabs changed. Select the file again.');
   check(me,e);
  });
 }
 function manage(me,te,action){
  const groups=vscode.window.tabGroups;
  const entries=files.filter(f=>!entryOf(f).native).map(f=>({...entryOf(f),hidden:f.hidden}));
  const target=entries.find(e=>e.token===te.token);
  const plan=require('./viewer_code_tab_plan').planTabs(vscode,entries,target,action);
  if(!plan)throw Error('Cannot identify the exact open viewer tab. Check its group and try again.');
  if(action==='keep-open'){
   if(plan.tab.isPreview===false)return vscode.window.showInformationMessage('This file is already kept open.');
   if(me!==te || groups.activeTabGroup!==plan.group || plan.group.activeTab!==plan.tab)
    throw Error('Select that viewer before keeping a preview open.');
   return vscode.commands.executeCommand('workbench.action.keepEditor');
  }
  for(const {entry} of plan.closing){
   const current=reg.get(O.key(entry.binding.filename));
   check(current);
   if(current.token!==entry.token || !entry.canClose?.(entry.token===me.token))
    throw Error('Finish syncing or resolve staged edits before closing '+entry.binding.filename+'.');
  }
  if(!plan.closing.length)return;
  if(typeof groups.close!=='function')throw Error('Use the native tab menu to close this viewer.');
  return groups.close(plan.closing.map(({tab})=>tab),action!=='close');
 }
 function handle(me,m){
  if(!m||m.type!=='viewerCodeTab')return;
  const before=m.action==='before';
  if((before && (!Object.hasOwn(m,'before') || typeof m.before!=='string')) ||
     Object.keys(m).length!==(before?5:4)||typeof m.epoch!=='number'||typeof m.action!=='string'||typeof m.token!=='string')throw new Error('Malformed tab message.');
  if(m.epoch!==epoch)throw new Error('Stale tab state; please refresh.');
  if(reg.get(O.key(me.binding.filename))!==me||!me.panel.active)throw new Error('Only the active viewer can change tabs.');
  const t=byToken(m.token),te=t&&entryOf(t);
  if(!t||!te)throw new Error('Unknown tab.');
  check(me,te);
  if(te.native && !['select','before','pin','unpin','left','right','hide','unhide','copy-path','copy-relative-path','copy-breadcrumbs-path'].includes(m.action))
   throw Error('Use the native tab menu for this action.');
  if(['previous','next','unhideAll'].includes(m.action)&&te!==me)throw Error('The active file changed.');
  const vis=visible(),i=vis.findIndex(f=>entryOf(f)===me);
  switch(m.action){
   case 'split-right':case 'split-move-left':case 'split-move-right':
   case 'copy-new-window':case 'move-new-window':
    return require('./viewer_code_tab_windows').openWindowAction(vscode,te.binding,m.action,requesting=>{
     if(t.hidden || epoch!==m.epoch || (requesting && !me.panel.active))
      throw Error('The selected file changed. Choose it again from the tab strip.');
     check(me,te);
     if(!te.canClose?.(te===me))
      throw Error('Finish syncing or resolve staged edits before switching to native text.');
    });
   case 'copy-path':case 'copy-relative-path':case 'copy-breadcrumbs-path':
    if(t.hidden)throw Error('Unhide the file before copying its path.');
    return require('./viewer_code_tab_paths').copyPath(vscode,te.binding,m.action);
   case 'keep-open':case 'close':case 'close-others':case 'close-right':case 'close-saved':case 'close-all':
    return manage(me,te,m.action);
   case 'select':
    if(t.hidden)throw new Error('Cannot select a hidden tab.');
    return show(me,te);
   case 'previous':case 'next':{
    if(!vis.length)throw new Error('Unhide a tab first.');
    // A hidden tab activated via VS Code itself sits outside the visible cycle.
    const next=m.action==='next';
    const index=i<0 ? (next ? 0 : vis.length-1) : (i+(next?1:-1)+vis.length)%vis.length;
    const d=vis[index];
    const de=entryOf(d);check(me,de);return show(me,de);}
   case 'pin':case 'unpin':
    state=O.setPinned(files,state,t.id,m.action==='pin');bump();return;
   case 'hide':{
    const rest=vis.filter(f=>f.id!==t.id);
    const nxt=m.token===me.token?(rest[i]||rest[0]):null;
    const ne=nxt&&entryOf(nxt);
    if(ne)check(me,ne);
    state=O.setHidden(files,state,t.id,true);bump();
    return ne && show(me,ne);}
   case 'unhide':
    state=O.setHidden(files,state,t.id,false);bump();return show(me,te);
   case 'unhideAll':
    state=O.unhideAll(files,state);bump();return;
   case 'before':{
    const peer=byToken(m.before);
    if(!peer || t===peer || peer.hidden || t.hidden || t.pinned!==peer.pinned)
      throw Error('Move a visible tab before another tab in the same pinned section.');
    check(entryOf(peer));
    state=O.reorder(files,state,t.id,peer.id);
    bump();
    return;
   }
   case 'left':case 'right':{
    if(t.hidden)throw new Error('Hidden tabs cannot be moved.');
    const grp=vis.filter(f=>!!f.pinned===!!t.pinned);
    const j=grp.findIndex(f=>f.id===t.id),k=j+(m.action==='left'?-1:1);
    if(j<0||k<0||k>=grp.length)throw new Error('Tab cannot move further '+m.action+'.');
    const before=m.action==='left'?grp[k].id:(grp[k+1]?grp[k+1].id:null);
    state=O.reorder(files,state,t.id,before);bump();return;}
   default:throw new Error('Unknown tab action: '+m.action);
  }
 }
 return {attach(panel,binding,canClose){
  if(!binding||typeof binding.filename!=='string'||typeof binding.assertCurrent!=='function')throw new Error('Invalid viewer binding.');
  const k=O.key(binding.filename);
  if(reg.size>=O.MAX_FILES && !reg.get(k)?.native)throw Error("Too many connected editors.");
  if(reg.has(k)&&!reg.get(k).native)throw new Error('File already open in a viewer: '+binding.filename);
  binding.assertCurrent();
  const token=randomUUID(),entry={panel,binding,token,canClose};
  entry.dirty = !!vscode.workspace?.textDocuments?.some(doc=>!doc.isClosed && doc.uri?.scheme==='file' &&
    doc.fileName && O.key(doc.fileName)===k && doc.isDirty);
  files=files.filter(f=>O.key(f.filename)!==k);
  entry.diagnostics=counts(binding.filename);
  reg.set(k,entry);
  files.push({filename:binding.filename,id:k});
  panel.onDidDispose(()=>{
   if(reg.get(k)!==entry)return;
   reg.delete(k);files=files.filter(f=>f.id!==k);reconcileNative(true);
  });
  reconcileNative(true,k);
  function explicitReveal(){
   check(entry);
   if(byToken(token)?.hidden){state=O.setHidden(files,state,k,false);bump();}
  }
  function revealConnected(filename){
   const target=reg.get(O.key(filename));
   if(!target||target.native)return false;
   if(O.key(target.binding.defPath)!==O.key(binding.defPath))
    throw Error('This file is open under another Character DEF. Return to that viewer first.');
   const token=target.token;
   handle(entry,{type:'viewerCodeTab',epoch,token,action:byToken(token).hidden?'unhide':'select'});
   return true;
  }
  return {revealConnected,explicitReveal,publish(){entry.ready=true;return send(entry);},receive(m){return handle(entry,m);}};
 }};
};
