'use strict';
const {randomUUID}=require('node:crypto'),path=require('node:path');
const drawers=new WeakMap(), pendingFocus=new WeakMap();

function sendClose(parent,id,canReturnFocus){
  const send=()=>{
    const returnToBottomVoice=canReturnFocus?.()===true;
    void Promise.resolve(parent.webview.postMessage({type:'voiceDrawerClose',id,returnToBottomVoice})).catch(()=>{});
  };
  if(!canReturnFocus?.())return send;

  const stop=()=>{
    receiver.dispose();
    closed.dispose();
    stateChanged.dispose();
    if(pendingFocus.get(parent)===stop)pendingFocus.delete(parent);
  };
  const receiver=parent.webview.onDidReceiveMessage(message=>{
    if(message.type==='voiceDrawerFocusHandled' && message.id===id){stop();return;}
    if(message.type!=='voiceDrawerReady')return;
    if(canReturnFocus())send();
    else stop();
  });
  const closed=parent.onDidDispose(stop);
  const stateChanged=parent.onDidChangeViewState(()=>{if(!canReturnFocus())stop();});
  pendingFocus.set(parent,stop);
  return send;
}

function isCovered(roots,uri){
  return roots.some(root=>{
    if(root.scheme!==uri.scheme || root.authority!==uri.authority)return false;
    const relative=path.relative(root.fsPath,uri.fsPath);
    return relative!=='..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative);
  });
}

function createDrawer(parent,vscode,sourcePath,{returnToBottomVoice=false,isCurrent=()=>false}={}){
 drawers.get(parent)?.dispose();pendingFocus.get(parent)?.();
 const previousOptions=parent.webview.options;const id=randomUUID(),messages=new Set(),closed=new Set();
 let disposed=false,html='',lastModel,closeRequested=false,extraRoots=[];
 const send=payload=>!disposed&&parent.webview.postMessage(payload);
 const sendOpen=()=>send({type:'voiceDrawerOpen',id,html});
 const panel={webview:{cspSource:parent.webview.cspSource,asWebviewUri:uri=>parent.webview.asWebviewUri(uri),postMessage:async payload=>{if(payload.type==='voiceSplitModel')lastModel=payload;else if(payload.type==='voiceDragTicket'&&lastModel?.revision===payload.revision)lastModel={...lastModel,voiceDragTicket:payload.ticket};return send({type:'voiceDrawerMessage',id,payload});},onDidReceiveMessage:fn=>{messages.add(fn);return{dispose:()=>messages.delete(fn)};}},onDidDispose:fn=>{closed.add(fn);return{dispose:()=>closed.delete(fn)};},dispose(){
   if(disposed)return;
   disposed=true;receiver.dispose();parentClosed.dispose();
   const ownsDrawer=drawers.get(parent)===panel;
   if(ownsDrawer)drawers.delete(parent);
   const canReturnFocus=ownsDrawer && closeRequested && returnToBottomVoice ? isCurrent : undefined;
   const deliverClose=sendClose(parent,id,canReturnFocus);
   if(ownsDrawer && extraRoots.length)parent.webview.options=previousOptions;
   deliverClose();
   for(const fn of closed)fn();
 }};
 Object.defineProperty(panel.webview,'html',{set:value=>{html=value;void sendOpen();},get:()=>html});
 const receiver=parent.webview.onDidReceiveMessage(message=>{if(disposed)return;if(message.type==='voiceDrawerReady'){if(html)void sendOpen();return;}if(message.type==='voiceDrawerMessage'&&message.id===id){if(message.payload?.type==='cancel')closeRequested=true;if(message.payload?.type==='ready'&&lastModel){void send({type:'voiceDrawerMessage',id,payload:lastModel});return;}for(const fn of messages)void fn(message.payload);}}),parentClosed=parent.onDidDispose(()=>panel.dispose());
 const roots=previousOptions?.localResourceRoots||vscode.workspace?.workspaceFolders?.map(folder=>folder.uri)||[];
 let voiceOptions={localResourceRoots:[vscode.Uri.file(path.dirname(sourcePath))]};
 Object.defineProperty(panel.webview,'options',{
   get:()=>voiceOptions,
   set:options=>{
     if(disposed)return;
     voiceOptions=options;
     const additional=(options.localResourceRoots||[]).filter(uri=>!isCovered(roots,uri));
     if(additional.length===extraRoots.length && additional.every((uri,i)=>isCovered([extraRoots[i]],uri) &&
       isCovered([uri],extraRoots[i])))return;
     extraRoots=additional;
     parent.webview.options=extraRoots.length ? {...previousOptions,localResourceRoots:[...roots,...extraRoots]} : previousOptions;
   }
 });
 panel.webview.options=voiceOptions;
 drawers.set(parent,panel);return panel;
}
module.exports={createDrawer,hasDrawer:parent=>drawers.has(parent)};
