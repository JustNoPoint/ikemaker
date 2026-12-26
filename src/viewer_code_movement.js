'use strict';

const path = require('node:path');

const COMMANDS = {
  dock: 'workbench.action.moveEditorToRightGroup',
  float: 'workbench.action.moveEditorToNewWindow',
  createRight: 'workbench.action.newGroupRight',
  place: 'moveActiveEditor',
  focusFirst: 'workbench.action.focusFirstEditorGroup',
  focusLast: 'workbench.action.focusLastEditorGroup'
};
const labels = {
  dock: 'Dock right of native source',
  float: 'Float Text Editor Viewer',
  return: 'Return to right group'
};
const MARKUP = '<span id="viewerCodePlacement" hidden>'+Object.entries(labels).map(([action,label])=>
  '<button type="button" data-code-placement="'+action+'" hidden>'+label+'</button>').join(' ')+'</span>';
const fileKey = filename => process.platform==='win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename);

function createMovement({vscode,panel,binding,post}) {
  const {window,commands} = vscode;
  const tabs = window.tabGroups;
  const supported = vscode.env?.uiKind===vscode.UIKind?.Desktop && vscode.UIKind?.Desktop!==undefined &&
    tabs && typeof vscode.TabInputText==='function' && typeof vscode.TabInputWebview==='function' &&
    typeof commands.getCommands==='function';
  let phase='dock', sourceGroup, rightGroup, floatingGroup, originalSource;
  let disposed=false;
  panel.onDidDispose(()=>{disposed=true;});

  const publish = () => post({type:'viewerCodePlacement',action:supported?phase:null});
  const sourceMatches = uri => uri?.scheme==='file'&&!uri.authority&&!uri.query&&!uri.fragment&&
    uri.fsPath&&fileKey(uri.fsPath)===fileKey(binding.filename);
  // The live Viewer is a custom editor tab of its own file; the staged-only Viewer is a plain webview tab.
  const viewerMatches = tab => tab.input instanceof vscode.TabInputWebview &&
    String(tab.input.viewType).replace(/^mainThreadWebview-/,'')==='ikemenViewerCode' && tab.label===panel.title ||
    typeof vscode.TabInputCustom==='function' && tab.input instanceof vscode.TabInputCustom &&
    tab.input.viewType==='ikemen.viewerCode.editor' && sourceMatches(tab.input.uri);
  function exactTab(matches) {
    const found=tabs.all.flatMap(group=>group.tabs.filter(matches).map(tab=>({group,tab})));
    return found.length===1 ? found[0] : undefined;
  }
  const viewer = () => {
    const own=exactTab(viewerMatches);
    return own&&own.group.viewColumn===panel.viewColumn ? own : undefined;
  };
  const source = () => exactTab(tab=>tab.input instanceof vscode.TabInputText&&sourceMatches(tab.input.uri));
  const active = location => Boolean(location&&tabs.activeTabGroup===location.group&&location.group.activeTab===location.tab);
  function assertSource() {
    binding.assertOutlineCurrent();
    const location=source();
    if (!location || (sourceGroup&&(location.group!==sourceGroup||location.tab!==originalSource))) {
      throw Error('The original native source tab changed. Restore the exact native source tab before moving.');
    }
    return location;
  }
  function waitFor(read,reason,ms=1200) {
    return new Promise((resolve,reject)=>{
      const listeners=[
        tabs.onDidChangeTabGroups?.(()=>inspect()),
        tabs.onDidChangeTabs?.(()=>inspect()),
        panel.onDidChangeViewState?.(()=>inspect())
      ];
      // Recheck at the deadline because these notifications can be coalesced.
      const timer=setTimeout(()=>inspect(true),ms);
      function finish(error,result) {
        clearTimeout(timer);
        for(const listener of listeners) listener?.dispose();
        if(error) reject(error);
        else resolve(result);
      }
      function inspect(expired=false) {
        try {
          const ready=read();
          if(ready) finish(null,ready);
          else if(expired) finish(reason?Error(reason):null);
        } catch(error) { finish(error); }
      }
      inspect();
    });
  }
  function sameLocation(current,expected) {
    return current?.group===expected.group&&current?.tab===expected.tab;
  }
  function assertReturnLayout(own,allowRight) {
    assertSource();
    if (!sameLocation(viewer(),own)||own.group!==floatingGroup||own.group.tabs.length!==1||
        tabs.all.some(group=>group!==own.group&&group!==sourceGroup&&(!allowRight||group!==rightGroup))||
        (tabs.all.includes(rightGroup)&&rightGroup.tabs.length)) {
      throw Error('The original layout changed. Keep the floating Viewer alone and its original right group empty.');
    }
  }
  async function focusSource(location,assertCurrent,focusFirst) {
    const focused=()=>{
      assertCurrent(false);
      const verified=assertSource();
      if (!sameLocation(verified,location)) throw Error('The native source tab changed while its group was being focused.');
      return active(verified)&&!panel.active;
    };
    const documents=vscode.workspace.textDocuments.filter(doc=>!doc.isClosed&&sourceMatches(doc.uri));
    if (documents.length!==1) throw Error('Open the exact source in VS Code before moving the Viewer.');
    await window.showTextDocument(documents[0],{viewColumn:location.group.viewColumn,preserveFocus:false});
    const reason='VS Code did not activate the verified native source group. The Viewer was not moved.';
    if (!focusFirst) return waitFor(focused,reason);
    if (await waitFor(focused,null,350)) return;
    focusFirst();
    await commands.executeCommand(COMMANDS.focusFirst);
    await waitFor(focused,reason);
  }
  async function refocus(own,assertCurrent,focusLast) {
    // Use reveal within the panel's current group only. On the verified desktop
    // build the regular active editor open resets the group's tab selection.
    assertCurrent(false);
    const focused=()=>{
      assertCurrent(false);
      const current=viewer();
      if (!sameLocation(current,own)) throw Error('The exact Text Editor Viewer changed tabs or groups during movement.');
      return active(current)&&panel.active;
    };
    focused();
    panel.reveal(own.group.viewColumn,false);
    const reason='VS Code did not reactivate the exact Text Editor Viewer group. The Viewer was not moved.';
    if (focusLast) {
      if (!await waitFor(focused,null,350)) {
        focusLast();
        await commands.executeCommand(COMMANDS.focusLast);
        await waitFor(focused,reason);
      }
    } else await waitFor(focused,reason);
    assertCurrent();
  }
  async function focusReturned(retiringGroup,returned,available) {
    const verify=()=>{
      assertSource();
      const current=viewer();
      if (disposed||!sameLocation(current,returned)||current.group!==rightGroup||rightGroup.tabs.length!==1||
          rightGroup.viewColumn!==sourceGroup.viewColumn+1||
          tabs.all.some(group=>group!==sourceGroup&&group!==rightGroup&&group!==retiringGroup)) {
        throw Error('The right group or its exact Viewer tab changed after Return.');
      }
      return current;
    };
    await waitFor(()=>{
      verify();
      return !tabs.all.includes(retiringGroup);
    },'The Viewer returned to the right group, but its auxiliary group has not closed.');
    // A transient activation while the auxiliary is closing can be replaced
    // by the main window's remembered native tab. Reveal after it has closed.
    panel.reveal(verify().group.viewColumn,false);
    const focused=()=>{
      return active(verify())&&panel.active;
    };
    if (available.includes(COMMANDS.focusLast)) {
      if (await waitFor(focused,null,350)) return;
      if (verify().group.viewColumn!==tabs.all.length||rightGroup.activeTab!==returned.tab) {
        throw Error('The returned Viewer is no longer the selected tab in the last editor group.');
      }
      await commands.executeCommand(COMMANDS.focusLast);
    }
    await waitFor(focused,'The Viewer returned to the right group. Focus its tab to continue editing.');
  }
  async function focusFloating(placed,available) {
    const verify=()=>{
      assertSource();
      const current=viewer();
      if (disposed||!sameLocation(current,placed)||placed.group.tabs.length!==1||
          tabs.all.some(group=>group!==sourceGroup&&group!==rightGroup&&group!==placed.group)||
          (tabs.all.includes(rightGroup)&&rightGroup.tabs.length)) {
        throw Error('The exact floating Viewer or its editor groups changed after Float.');
      }
      return current;
    };
    panel.reveal(verify().group.viewColumn,false);
    const focused=()=>active(verify())&&panel.active&&panel.visible!==false;
    if (available.includes(COMMANDS.focusLast)) {
      if (await waitFor(focused,null,350)) return;
      if (verify().group.viewColumn!==tabs.all.length||placed.group.activeTab!==placed.tab) {
        throw Error('The floating Viewer is no longer the selected tab in the last editor group.');
      }
      await commands.executeCommand(COMMANDS.focusLast);
    }
    await waitFor(focused,'The Viewer floated. Focus its exact auxiliary tab to continue editing.');
  }
  async function move(action,assertCurrent) {
    if (!supported) throw Error('This host does not support moving the exact Text Editor Viewer.');
    if (action!==phase) throw Error('This window action is no longer available for the current Viewer placement.');
    try {
      const available=await commands.getCommands(true);
      assertCurrent();
      const needed=action==='return'?[COMMANDS.createRight,COMMANDS.place]:[COMMANDS[action]];
      if (needed.some(command=>!available.includes(command))) throw Error('This VS Code host does not offer the required editor-group action.');
      const own=viewer(), native=assertSource();
      if (!active(own)) throw Error('Focus the exact Text Editor Viewer before moving it.');
      if (action==='dock') {
        if (tabs.all.length!==1||native.group!==own.group) {
          throw Error('Start with one editor group containing this Viewer and its exact native source tab.');
        }
        // Force a real activation back from the source tab before a command
        // that otherwise acts on the workbench's potentially multi-tab selection.
        await focusSource(native,assertCurrent);
        await refocus(own,assertCurrent);
        assertSource();
        if (tabs.all.length!==1) throw Error('The editor layout changed before Dock.');
        await commands.executeCommand(COMMANDS.dock);
        const placed=await waitFor(()=> {
          const next=viewer(), text=source();
          return next&&text?.tab===native.tab&&text.group===native.group&&next.group.tabs.length===1&&
            tabs.all.length===2&&next.group.viewColumn===native.group.viewColumn+1 ? next : undefined;
        },'VS Code did not verify the Viewer alone in the group beside its native source.');
        sourceGroup=native.group;
        originalSource=native.tab;
        rightGroup=placed.group;
        phase='float';
      } else if (action==='float') {
        if (own.group!==rightGroup||own.group.tabs.length!==1||tabs.all.length!==2) {
          throw Error('Keep the docked Viewer alone in its verified right group before floating it.');
        }
        await commands.executeCommand(COMMANDS.float);
        const placed=await waitFor(()=> {
          const next=viewer();
          return next&&next.group!==rightGroup&&next.group!==sourceGroup&&next.group.tabs.length===1&&
            source()?.tab===originalSource ? next : undefined;
        },'VS Code did not verify the Viewer alone in its new window.');
        floatingGroup=placed.group;
        phase='return';
        await focusFloating(placed,available);
      } else {
        assertReturnLayout(own,true);
        if (!tabs.all.includes(rightGroup)) {
          await focusSource(native,assertCurrent,available.includes(COMMANDS.focusFirst)?()=>{
            assertReturnLayout(own,false);
            if (sourceGroup.viewColumn!==1||sourceGroup.activeTab!==originalSource) {
              throw Error('The exact native source tab is not selected in the first editor group.');
            }
          }:null);
          assertCurrent(false);
          assertReturnLayout(own,false);
          if (!active(native)||panel.active) {
            throw Error('The native source group lost focus before its right group could be created.');
          }
          await commands.executeCommand(COMMANDS.createRight);
          rightGroup=await waitFor(()=> {
            const group=tabs.activeTabGroup;
            return group&&group!==own.group&&group!==sourceGroup&&!group.tabs.length&&
              group.viewColumn===sourceGroup.viewColumn+1 ? group : undefined;
          },'VS Code did not verify a new empty group beside the native source.');
          await refocus(own,assertCurrent,available.includes(COMMANDS.focusLast)?()=>{
            assertReturnLayout(own,true);
            if (own.group.viewColumn!==tabs.all.length||own.group.activeTab!==own.tab) {
              throw Error('The exact floating Viewer tab is not selected in the last editor group.');
            }
          }:null);
        }
        assertSource();
        assertCurrent();
        if (!active(viewer())||viewer().group!==floatingGroup||floatingGroup.tabs.length!==1||
            !tabs.all.includes(rightGroup)||rightGroup.tabs.length||rightGroup.viewColumn!==sourceGroup.viewColumn+1||
            tabs.all.some(group=>group!==floatingGroup&&group!==sourceGroup&&group!==rightGroup)) {
          throw Error('The original right group or floating Viewer changed before Return.');
        }
        await commands.executeCommand(COMMANDS.place,{to:'position',by:'group',value:rightGroup.viewColumn});
        const returned=await waitFor(()=>{
          const location=viewer();
          return location?.group===rightGroup&&rightGroup.tabs.length===1&&source()?.tab===originalSource ? location : undefined;
        },'VS Code did not verify the Viewer in the original right group.');
        const retiringGroup=floatingGroup;
        floatingGroup=undefined;
        phase='float';
        await focusReturned(retiringGroup,returned,available);
      }
    } finally { await publish(); }
  }
  return {move,publish};
}

function mountPlacement() {
  const holder=document.getElementById('viewerCodePlacement');
  const status=document.getElementById('moveLabStatus');
  let requesting=0;
  // Keep the current focus and selection while preventing edits that could
  // arrive after the host has frozen the active draft for movement.
  for(const type of ['keydown','pointerdown','click','beforeinput','drop']) {
    addEventListener(type,event=>{
      if(!requesting)return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },true);
  }
  for(const button of holder.querySelectorAll('button')) {
    button.addEventListener('mousedown',event=>{if(event.button===0)event.preventDefault()});
    button.onclick=()=>{
      requesting=window.ikemenCaptureCodeView();
      status.textContent='Moving Text Editor Viewer…';
      vscode.postMessage({type:'viewerCodeMove',action:button.dataset.codePlacement,requestId:requesting});
    };
  }
  addEventListener('message',({data})=>{
    if(data?.type==='viewerCodePlacement'){
      const hadFocus=holder.contains(document.activeElement);
      holder.hidden=!data.action;
      for(const button of holder.querySelectorAll('button')) {
        button.hidden=button.dataset.codePlacement!==data.action;
        if(hadFocus&&!button.hidden)button.focus({preventScroll:true});
      }
    }
    if(data?.type==='viewerCodeMoveResult'&&data.requestId===requesting){
      requesting=0;
      status.textContent=data.reason||'';
    }
    if(data?.type==='viewerCodeActivate'&&!data.moving&&requesting){
      requesting=0;
      status.textContent='';
    }
  });
}

module.exports={MARKUP,createMovement,clientScript:()=>';('+mountPlacement.toString()+')();'};
