'use strict';

const path=require('node:path');
const {identity}=require('./viewer_character_owner_choice');

function sameBinding(viewer,browser) {
  if (!viewer?.filename || !browser?.filename || viewer.transferPinned || browser.transferPinned ||
      viewer.disposed || browser.disposed || viewer.unavailable || browser.unavailable ||
      viewer.unresolvedOwner || !viewer.sourceFingerprint || viewer.sourceFingerprint!==browser.sourceFingerprint) return false;
  const key=value=>process.platform==='win32'?path.resolve(value).toLowerCase():path.resolve(value);
  if(key(viewer.filename)!==key(browser.filename))return false;
  const viewerDef=viewer.activeOwner?.defPath, browserDef=browser.thumbnailStripOwner?.defPath;
  if(viewerDef||browserDef)return Boolean(viewerDef&&browserDef&&identity(viewerDef)===identity(browserDef));
  return !viewer.ownerDefs?.length&&!browser.ownerDefs?.length&&!browser.exactOwnerDef;
}

function html() {
  return `<section id="sffSpriteStrip" aria-label="Current group thumbnails">
    <div class="sff-strip-header"><strong>Sprites</strong><span id="sffStripGroup" class="muted"></span>
      <span class="spacer"></span><button id="sffStripPrevious" type="button" class="size-tool" aria-label="Previous thumbnail page" hidden>‹</button>
      <button id="sffStripNext" type="button" class="size-tool" aria-label="Next thumbnail page" hidden>›</button>
      <button id="sffStripToggle" type="button" class="size-tool" aria-controls="sffStripList" aria-expanded="true" aria-label="Collapse thumbnail strip">▾</button>
    </div>
    <div id="sffStripList" role="group" aria-label="Sprites in the current group. Use arrows to browse and Enter to select."></div>
    <p id="sffStripStatus" class="sff-strip-status error" role="status" hidden></p>
  </section>`;
}

function styles() {
  return `
#sffSpriteStrip{min-width:0;flex:none;border:1px solid var(--vscode-panel-border);border-top:0;background:var(--vscode-sideBar-background)}
#sffSpriteStrip [hidden]{display:none!important}
.sff-strip-header{display:flex;gap:5px;align-items:center;min-height:24px;padding:2px 5px;font-size:12px}
.sff-strip-header button{min-width:22px}
#sffStripList{position:relative;display:flex;gap:4px;overflow-x:auto;overflow-y:hidden;padding:3px 5px;scrollbar-width:thin}
#sffStripList button{display:grid;flex:0 0 52px;gap:1px;justify-items:center;min-width:0;background:var(--vscode-editor-background);color:var(--vscode-foreground);border:1px solid var(--vscode-panel-border);padding:2px;font-size:11px;cursor:pointer}
#sffStripList button[aria-current=true]{border-color:var(--vscode-focusBorder);background:var(--vscode-list-activeSelectionBackground,var(--vscode-editor-background));color:var(--vscode-list-activeSelectionForeground,var(--vscode-foreground))}
#sffStripList button:focus-visible{outline:1px solid var(--vscode-focusBorder);outline-offset:-2px}
#sffStripList img{width:44px;height:34px;object-fit:contain;image-rendering:pixelated}
#sffStripList img:not([src]){visibility:hidden}
#sffStripList span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.sff-strip-status{margin:0;padding:2px 5px;font-size:12px}
@media(min-width:621px) and (max-width:1600px){#workspace:not(.transfer-workspace)>.preview:has(#sffSpriteStrip)>.stage{min-height:140px}}
`;
}

function install({ rowsFor, selectedSprite, shown, select, loadThumbnail, setShown }) {
  const root=document.getElementById('sffSpriteStrip');
  if (!root) return null;
  const get=name=>document.getElementById('sffStrip'+name), list=get('List'), group=get('Group'), toggle=get('Toggle');
  const previous=get('Previous'), next=get('Next'), status=get('Status'), pageSize=24;
  let items=[], selected=null, active=0, start=0, observer, generation=0;

  function render(focus=false) {
    const priorScroll=list.scrollLeft, priorTop=list.scrollTop;
    const fork=++generation;
    observer?.disconnect();
    list.hidden=!shown;
    list.replaceChildren();
    toggle.setAttribute('aria-expanded',String(shown));
    toggle.setAttribute('aria-label',shown?'Collapse thumbnail strip':'Expand thumbnail strip');
    toggle.textContent=shown?'▾':'▴';
    const end=Math.min(start+pageSize,items.length), paging=shown&&items.length>pageSize;
    previous.hidden=next.hidden=!paging;
    previous.disabled=start===0;next.disabled=end===items.length;
    group.textContent=selected?'Group '+selected.group+' · '+(paging?(start+1)+'–'+end+' of ':'')+items.length:'No sprites';
    if (!shown||!items.length) return;
    const pending=new Map();
    observer=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
      if (fork!==generation) return;
      for(const entry of entries) {
        if (!entry.isIntersecting) continue;
        observer.unobserve(entry.target);
        const sprite=pending.get(entry.target);
        if (sprite) loadThumbnail(entry.target,sprite);
        pending.delete(entry.target);
      }
    },{root:list,rootMargin:'48px'}):null;
    let target;
    for(let index=start;index<end;index++){
      const sprite=items[index], button=document.createElement('button'), img=document.createElement('img'), label=document.createElement('span');
      button.type='button';button.dataset.stripIndex=String(index);button.dataset.physical=String(sprite.index);
      const identity=sprite.group+','+sprite.number;
      button.setAttribute('aria-label','Sprite '+identity+' · physical row '+sprite.index);
      button.setAttribute('aria-haspopup','menu');
      button.setAttribute('aria-keyshortcuts','Shift+F10 ContextMenu');
      if (sprite===selected) button.setAttribute('aria-current','true');
      button.tabIndex=index===active?0:-1;
      if (index===active) target=button;
      label.textContent=String(sprite.number);
      button.title=button.getAttribute('aria-label'); img.alt='';
      button.append(img,label);
      button.onclick=()=>{
        if (items[index]!==sprite || !shown) return;
        if (sprite===selected) return;
        const issue=select(sprite);
        status.textContent=issue||'';
        status.hidden=!issue;
      };
      button.onkeydown=event=>{
        const step={ArrowLeft:index-1,ArrowRight:index+1,Home:0,End:items.length-1,PageUp:index-pageSize,PageDown:index+pageSize}[event.key];
        if(step===undefined||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return;
        event.preventDefault();event.stopPropagation();move(step,true);
      };
      button.onfocus=()=>{
        if (active===index) return;
        const old=list.querySelector('[tabindex="0"]'); if(old)old.tabIndex=-1;
        active=index;
        button.tabIndex=0;
      };
      list.append(button);
      if (observer) {pending.set(img,sprite);observer.observe(img);} else loadThumbnail(img,sprite);
    }
    list.scrollLeft=priorScroll;list.scrollTop=priorTop;
    if (focus&&target) target.focus({preventScroll:true});
    if (target&&(focus||selected===items[active])) {
      if(target.offsetTop<list.scrollTop)list.scrollTop=target.offsetTop;
      const endY=target.offsetTop+target.offsetHeight;
      if(endY>list.scrollTop+list.clientHeight)list.scrollTop=endY-list.clientHeight;
      if(target.offsetLeft<list.scrollLeft)list.scrollLeft=target.offsetLeft;
      const endX=target.offsetLeft+target.offsetWidth;
      if(endX>list.scrollLeft+list.clientWidth)list.scrollLeft=endX-list.clientWidth;
    }
  }
  function move(index,focus) {
    active=Math.max(0,Math.min(items.length-1,index));
    start=Math.floor(active/pageSize)*pageSize;
    list.scrollLeft=0;list.scrollTop=0;
    render(focus);
  }
  function refresh() {
    const sprite=selectedSprite(), rows=rowsFor(sprite);
    const focus=list.contains(document.activeElement);
    if (sprite!==selected || rows!==items) {
      if (selected&&sprite?.group!==selected.group) list.scrollLeft=0;
      items=rows; selected=sprite;
      active=Math.max(0,items.indexOf(selected));
      start=Math.floor(active/pageSize)*pageSize;
      status.hidden=true;
    }
    render(focus);
  }
  function apply(value) {
    if (shown===value) return;
    shown=value;
    if(!shown&&list.contains(document.activeElement))toggle.focus();
    status.hidden=true;
    refresh();
  }
  previous.onclick=()=>{move(start-pageSize,false);if(previous.disabled)next.focus();};
  next.onclick=()=>{move(start+pageSize,false);if(next.disabled)previous.focus();};
  toggle.onclick=()=>{apply(!shown);setShown(shown);};
  refresh();
  return {refresh,apply};
}

function browserHtml() {
  return `<details id="sffBrowserStripOptions"><summary>Browser options</summary>
    <label><input id="sffBrowserShowStrip" type="checkbox" disabled> Viewer thumbnail strip</label>
    <span id="sffBrowserStripStatus" class="muted" role="status"></span>
  </details>`;
}

function installBrowser(model,vscode) {
  const toggle=document.getElementById('sffBrowserShowStrip'), status=document.getElementById('sffBrowserStripStatus');
  if (!toggle) return;
  function apply(value) {
    toggle.disabled=value?.available!==true;
    toggle.checked=value?.available===true&&value.shown!==false;
    status.textContent=toggle.disabled?(value?.reason||'Open the matching SFF Viewer to change its strip.'):'';
  }
  toggle.onchange=()=>vscode.postMessage({type:'setViewerThumbnailStrip',shown:toggle.checked,
    bindingGeneration:model.bindingGeneration,sourceFingerprint:model.sourceFingerprint});
  addEventListener('message',({data})=>{
    if(data?.type==='sffThumbnailStripState'&&data.bindingGeneration===model.bindingGeneration&&data.sourceFingerprint===model.sourceFingerprint)apply(data.state);
  });
  apply(model.thumbnailStripState);
}

const clientScript=()=>`const installSffSpriteStrip=${install.toString()};`;
const browserScript=()=>`(${installBrowser.toString()})(model,vscode);`;
module.exports={sameBinding,html,styles,clientScript,browserHtml,browserScript};
