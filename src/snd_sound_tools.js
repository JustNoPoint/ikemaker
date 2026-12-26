'use strict';

const waveforms = require('./snd_dock_waveforms');

const STYLE = `
.snd-source-bar>.snd-browser-placement { display:flex;flex-wrap:wrap;gap:4px;max-width:100% }
.workspace[data-snd-tool-board]>#toolsPane[hidden],.snd-tools-header [hidden],[data-snd-tool-section][hidden],[data-snd-tool-footer][hidden],#sndFloatingTools[hidden],body.voiceDrawerOpen #sndFloatingTools { display:none!important }
.workspace[data-snd-tool-board] { grid-template-columns:min(30vw,var(--viewer-left-width,285px)) minmax(0,1fr) min(31vw,var(--viewer-right-width,340px))!important }
.workspace[data-snd-tool-board][data-snd-tools-closed] { grid-template-columns:min(30vw,var(--viewer-left-width,285px)) minmax(0,1fr)!important }
.workspace[data-snd-tool-board]>#toolsPane { position:relative;max-height:min(70vh,680px)!important;overflow:auto!important;padding:0;min-width:0;scroll-padding-block-start:94px }
.workspace[data-snd-tool-board]>#toolsPane:not([data-snd-header-locked]) { scroll-padding-block-start:8px }
.snd-tools-header { padding:5px 8px;border-bottom:1px solid var(--vscode-panel-border);background:var(--vscode-editorGroupHeader-tabsBackground,var(--vscode-editor-background)) }
[data-snd-header-locked]>.snd-tools-header { position:sticky;top:0;z-index:2 }
.snd-tools-row,.snd-tools-favorites { display:flex;flex-wrap:wrap;align-items:center;gap:4px }
.snd-tools-row strong { flex:1 1 auto }
.snd-tools-header select { display:block;width:100%;margin-top:4px }
.snd-tools-header :is(button,summary,select),[data-snd-tool-footer] button { font:inherit;font-size:11px;min-height:23px;padding:2px 5px }
.snd-tools-header summary { cursor:pointer }
.snd-tools-header [aria-pressed=true] { outline:1px solid var(--vscode-focusBorder,currentColor);outline-offset:-1px }
.snd-tools-header button:focus-visible,#sndFloatingTools [tabindex]:focus-visible { outline:2px solid var(--vscode-focusBorder);outline-offset:-1px }
.snd-tools-favorites { margin-top:4px }
.snd-tools-header details[open]>button { margin:3px 4px 0 0 }
/* The shared launcher uses 10010. Open menus need their ancestor above the inspector. */
#sndFloatingTools { box-sizing:border-box;position:fixed;z-index:10011;width:min(310px,calc(100vw - 16px));max-height:min(420px,calc(100vh - 16px));overflow:auto;overscroll-behavior:contain;scroll-padding-block-start:8px;padding:0;color:var(--vscode-foreground);background:var(--vscode-sideBar-background,var(--vscode-editor-background));border:1px solid var(--vscode-panel-border);box-shadow:0 4px 16px var(--vscode-widget-shadow,#0007) }
#sndLaunchHeader:has([data-snd-menu-bar] details[open],.ikemaker-toolbar-context-menu,.ikm-toolbar-more:not([hidden])) { z-index:10012 }
#sndFloatingTools[data-snd-header-locked] { scroll-padding-block-start:110px }
#sndFloatingTools[data-snd-float-collapsed] { scroll-padding-block-start:8px }
[data-snd-float-move] { cursor:move;touch-action:none;user-select:none;padding:2px }
[data-snd-tool-section] { padding:8px;overflow-wrap:anywhere }
[data-snd-tool-section]>h3 { font-size:13px;margin:2px 0 6px }
[data-snd-tool-section]>.panel { margin:4px 0;padding:4px 0 }
[data-snd-tool-section] .action { margin:4px 0;padding:4px 6px;white-space:normal }
[data-snd-tool-section] .details { grid-template-columns:max-content minmax(0,1fr);gap:4px 8px }
[data-snd-tool-section] .snd-manifest-move { align-items:flex-start }
[data-snd-tool-section] .snd-manifest-move label { display:flex;align-items:center;gap:4px }
[data-snd-tool-footer] { position:sticky;bottom:0;display:flex;gap:4px;flex-wrap:wrap;padding:5px 8px;background:var(--vscode-editor-background);border-top:1px solid var(--vscode-panel-border) }
` + waveforms.STYLE;

const SECTIONS = [
  ['waveforms','Waveforms',[]],
  ['profile','Profile',['sndProfileHeading','profile','openProfile','assignArchive','generateFx','generateAllFx','copyDefLine','auditContract']],
  ['build','Build',['createBuild','openManifest','openRawMakerText','sortManifest','.snd-manifest-move','rebuild','chooseEditor']],
  ['bridge','PlaySnd',['sndBridgeHeading','@soundBridgeKind','@soundBridgeChannel','@soundBridgeFreq','@soundBridgeVolume','@soundBridgePan','copySoundBridge','[data-ikm-help="Sound controller help"]']],
  ['checks','Checks',['details','[aria-label="Archive diagnostics"]','scanReferences']]
];

function mount(doc, bridge, sections, mountWaveforms) {
  const sidebar = doc.getElementById('toolsPane'), source = doc.querySelector('.snd-source-bar');
  if (!sidebar || !source) return;
  const workspace = sidebar.parentElement;
  const saved = bridge.getState()?.sndSoundTools || {};
  const labels = new Map(sections.map(([id,label])=>[id,label]));
  let section = labels.has(saved.section) ? saved.section : 'waveforms';
  let floatingSection = '', floatCollapsed = false, floatLocked = saved.floatLocked !== false;
  let floatOrigin, floatPosition, drag;
  let explicitVisibility = typeof saved.visible==='boolean';
  let layoutProjected = false;
  let visible = saved.visible !== false, collapsed = saved.collapsed === true, locked = saved.locked !== false;
  const favorites = new Set(Array.isArray(saved.favorites) ? saved.favorites.filter(id=>labels.has(id)) : labels.keys());
  const panels = new Map();
  const persist = () => bridge.setState({ ...bridge.getState(), sndSoundTools:{section,...(explicitVisibility?{visible}:{}),collapsed,locked,floatLocked,favorites:[...favorites]} });
  const button = (label, activate) => {
    const item = doc.createElement('button');
    item.type = 'button';
    item.textContent = label;
    item.addEventListener('click', activate);
    return item;
  };

  workspace.dataset.sndToolBoard = '';
  sidebar.setAttribute('aria-label','Sound tools');
  const floating = doc.createElement('aside');
  floating.id = 'sndFloatingTools';
  floating.className = 'right';
  floating.setAttribute('aria-label','Floating sound tools');
  floating.hidden = true;
  doc.body.append(floating);

  for (const [id,label,controls] of sections) {
    const panel = doc.createElement('section');
    panel.dataset.sndToolSection=id;
    panel.setAttribute('aria-label',label);
    for (const control of controls) {
      const node = control.startsWith('@') ? doc.getElementById(control.slice(1))?.closest('label') :
        control.startsWith('.') || control.startsWith('[') ? doc.querySelector(control) : doc.getElementById(control);
      if (node) panel.append(node);
    }
    panels.set(id,panel);
    sidebar.append(panel);
  }

  const showWaveforms = mountWaveforms(panels.get('waveforms'));
  const dock = makePane(sidebar, false);
  const float = makePane(floating, true);
  const toggle = button('Right sidebar',()=>{
    if(visible && sidebar.hasAttribute('data-pane-closed')){
      workspace.querySelector('[data-pane-reopen=tools]')?.click();
      return;
    }
    explicitVisibility=true;
    visible=!visible;
    if (visible) collapsed=false;
    update();
    if (visible) dock.selector.focus();
  });
  toggle.setAttribute('aria-controls','toolsPane');
  new MutationObserver(()=>{
    toggle.setAttribute('aria-expanded',String(visible&&!sidebar.hasAttribute('data-pane-closed')));
  }).observe(sidebar,{attributes:true,attributeFilter:['data-pane-closed']});
  const floatBrowser = button('Float Browser',()=>{
    const route=globalThis.ikemakerSndDestination?.option('floating');
    if (route && !route.reason) route.run();
  });
  const syncFloatBrowser = () => {
    const route=globalThis.ikemakerSndDestination?.option('floating');
    const reason=route?.reason || (!route ? 'Open an available Sound Viewer before floating its Browser.' : '');
    floatBrowser.disabled=Boolean(reason);
    floatBrowser.title=reason || 'Open or focus the Browser for this exact sound archive in a separate window';
    if (reason) floatBrowser.setAttribute('aria-description',reason);
    else floatBrowser.removeAttribute('aria-description');
  };
  doc.addEventListener('ikemaker-snd-destination-change',syncFloatBrowser);
  syncFloatBrowser();
  const placement = doc.createElement('div');
  placement.className='snd-browser-placement';
  placement.setAttribute('role','group');
  placement.setAttribute('aria-label','Sound Browser placement');
  placement.append(toggle,floatBrowser);
  source.append(placement);

  function returnToWaveform() {
    const pane = workspace.querySelector('#previewPane');
    const wave = doc.getElementById('wave');
    if (!pane || !wave || !pane.contains(wave)) return;

    if (pane.hasAttribute('data-pane-closed')) {
      workspace.querySelector(':scope > button[data-pane-reopen="preview"]')?.click();
      if (pane.hasAttribute('data-pane-closed')) return; // reopen unavailable/failed
    }

    if (!wave.getClientRects().length) return; // not visible in current pane

    wave.focus({ preventScroll: true });
    wave.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function makePane(pane, isFloat) {
    const header = doc.createElement('header');
    header.className = 'snd-tools-header';
    header.id = isFloat ? 'sndFloatingToolsHeader' : 'sndSoundToolsHeader';
    header.innerHTML = '<div class="snd-tools-row"><strong></strong></div>' +
      '<select aria-label="Sound section"></select><nav class="snd-tools-favorites" aria-label="Favorite sound sections"></nav>' +
      '<details><summary>Section options</summary><button type="button">Pin section</button><button type="button">' + (isFloat ? 'Dock section' : 'Float section') + '</button></details>';
    const row = header.firstElementChild, selector = header.querySelector('select');
    const title = row.querySelector('strong');
    title.textContent = isFloat ? 'Floating sound tools' : 'Sound tools';
    if (isFloat) {
      title.tabIndex = 0;
      title.dataset.sndFloatMove = '';
      title.setAttribute('aria-description','Drag or use the arrow keys to move the floating inspector.');
      title.title = 'Drag or use the arrow keys to move';
      title.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0) return;
        title.focus({preventScroll:true});
        title.setPointerCapture(event.pointerId);
        const bounds = floating.getBoundingClientRect();
        drag = {pointer:event.pointerId, dx:event.clientX-bounds.left, dy:event.clientY-bounds.top};
      });
      title.addEventListener('pointermove', event => {
        if (drag?.pointer===event.pointerId) moveFloat(event.clientX-drag.dx,event.clientY-drag.dy);
      });
      title.addEventListener('lostpointercapture', () => { drag = null; });
      const arrows = {ArrowLeft:[-16,0],ArrowRight:[16,0],ArrowUp:[0,-16],ArrowDown:[0,16]};
      title.addEventListener('keydown', event => {
        const step = arrows[event.key];
        if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
        event.preventDefault();
        event.stopPropagation();
        const bounds = floating.getBoundingClientRect();
        moveFloat(bounds.left+step[0],bounds.top+step[1]);
      });
    }
    const pinned = header.querySelector('nav'), options = header.querySelector('details');
    const summary = options.querySelector('summary');
    const [pinSection, placeSection] = options.querySelectorAll('button');
    const current = () => isFloat ? floatingSection : section;
    const pinnedButtons = new Map();
    let pinTarget;
    const setOptions = id => {
      pinTarget = id;
      pinSection.textContent = (favorites.has(id) ? 'Unpin ' : 'Pin ') + labels.get(id);
      placeSection.textContent = (isFloat ? 'Dock ' : 'Float ') + labels.get(id);
    };
    summary.addEventListener('click',()=>setOptions(current()));
    options.addEventListener('keydown',event=>{
      if (event.key==='Escape' && options.open) {
        event.preventDefault();
        options.open=false;
        summary.focus();
      }
    });
    pinSection.onclick = () => {
      if (favorites.has(pinTarget)) favorites.delete(pinTarget); else favorites.add(pinTarget);
      options.open = false;
      update();
      summary.focus();
    };
    placeSection.onclick = () => {
      options.open = false;
      if (isFloat) closeFloat(true,pinTarget);
      else openFloat(pinTarget,summary);
    };
    for (const [id,label] of sections) {
      const option = doc.createElement('option');
      option.value=id;
      option.textContent=label;
      selector.append(option);
      const favorite = button(label,()=>selectSection(id,isFloat));
      const openOptions = event => {
        event.preventDefault();
        setOptions(id);
        options.open = true;
        pinSection.focus();
      };
      favorite.addEventListener('contextmenu',openOptions);
      favorite.addEventListener('keydown',event=>{
        if (event.shiftKey && event.key==='F10') openOptions(event);
      });
      pinnedButtons.set(id,favorite);
      pinned.append(favorite);
    }
    selector.addEventListener('change',()=>selectSection(selector.value,isFloat));
    const lockButton = button(isFloat?'Lock floating header':'Lock header',()=>{
      if (isFloat) floatLocked=!floatLocked;
      else locked=!locked;
      update();
    });
    const collapseButton = button('Collapse tools',()=>{
      if (isFloat) floatCollapsed=!floatCollapsed;
      else collapsed=!collapsed;
      pane.scrollTop=0;
      update();
      if (!isFloat) selector.scrollIntoView({block:'nearest'});
    });
    const closeButton = button(isFloat?'Close floating inspector':'Close tools',()=>{
      if (isFloat) closeFloat(false);
      else {
        explicitVisibility=true;
        visible=false;
        update();
        toggle.focus();
      }
    });
    row.append(lockButton);
    if (!isFloat) {
      const floatButton = button('Float current section',()=>openFloat(section,floatButton));
      floatButton.setAttribute('aria-controls',floating.id);
      row.append(floatButton);
    }
    collapseButton.dataset.sndCollapse='';
    row.append(collapseButton,closeButton);
    pane.prepend(header);

    const footer = doc.createElement('div');
    footer.dataset.sndToolFooter='';
    const back = button('Back to header',()=>{ pane.scrollTop=0; selector.focus(); });
    footer.append(back,button('Return to waveform',returnToWaveform));
    if (isFloat) footer.append(button('Dock section',()=>closeFloat(true)));
    pane.append(footer);
    const syncBack = () => { back.hidden=(isFloat?floatLocked:locked) || pane.scrollTop<20; };
    pane.addEventListener('scroll',syncBack);
    return {pane,selector,pinned,pinnedButtons,footer,options,lockButton,collapseButton,syncBack};
  }

  function positionFloat(requested = floatPosition) {
    if (floating.hidden) return;
    const win = doc.defaultView;
    const width = floating.offsetWidth;
    const dockEdge = visible ? sidebar.getBoundingClientRect().left : 0;
    const right = dockEdge>=width+24 ? dockEdge : win.innerWidth;
    const clamp = (value,space) => Math.max(8,Math.min(value,space-8));
    const x = clamp(requested?.x ?? right-width-16,win.innerWidth-width);
    const y = clamp(requested?.y ?? 134,win.innerHeight-floating.offsetHeight);
    floating.style.left=x+'px';
    floating.style.top=y+'px';
    return {x,y};
  }

  function moveFloat(x,y) {
    floatPosition = positionFloat({x,y});
  }

  function openFloat(id,trigger) {
    if (!labels.has(id)) return;
    if (!floatingSection) floatOrigin=trigger;
    if (id===section) section=floatingSection || sections.find(([key])=>key!==id)[0];
    floatingSection=id;
    collapsed=false;
    floatCollapsed=false;
    float.options.open=false;
    floating.scrollTop=0;
    update();
    float.selector.focus({preventScroll:true});
  }

  function closeFloat(redock, dockTarget = floatingSection) {
    if (!floatingSection) return;
    if (redock) {
      section=dockTarget;
      explicitVisibility=true;
      visible=true;
      collapsed=false;
      sidebar.scrollTop=0;
    }
    floatingSection='';
    float.options.open=false;
    update();
    if (redock) dock.selector.focus();
    else if (visible && floatOrigin?.isConnected && floatOrigin.getClientRects().length) floatOrigin.focus();
    else if (visible) dock.selector.focus();
    else toggle.focus();
    floatOrigin=null;
  }

  function selectSection(id, isFloat = false) {
    if (!labels.has(id)) return;
    const pane = isFloat ? float : dock;
    if (isFloat) {
      if (id===section) section=floatingSection;
      floatingSection=id;
      floatCollapsed=false;
    } else {
      if (id===floatingSection) floatingSection=section;
      section=id;
      collapsed=false;
    }
    pane.options.open=false;
    pane.pane.scrollTop=0;
    update();
  }

  function update(remember = true) {
    if (!visible && sidebar.contains(doc.activeElement)) toggle.focus();
    sidebar.hidden=!visible;
    floating.hidden=!floatingSection;
    workspace.toggleAttribute('data-snd-tools-closed',!visible);
    toggle.setAttribute('aria-expanded',String(visible&&!sidebar.hasAttribute('data-pane-closed')));
    doc.dispatchEvent(new CustomEvent('ikemakerSndDockVisibility',{detail:visible}));
    for (const [id,panel] of panels) {
      const isFloating = floatingSection===id;
      const home = isFloating ? float : dock;
      if (panel.parentElement!==home.pane) home.footer.before(panel);
      panel.hidden=isFloating ? floatCollapsed : collapsed || section!==id;
    }
    updatePane(dock,section,locked,collapsed,'tools');
    updatePane(float,floatingSection,floatLocked,floatCollapsed,'floating inspector');
    floating.toggleAttribute('data-snd-float-collapsed',floatCollapsed);
    positionFloat();
    showWaveforms(floatingSection==='waveforms' ? !floatCollapsed :
      (layoutProjected || explicitVisibility) && visible && !collapsed && section==='waveforms');
    if (remember) persist();
  }

  function updatePane(chrome,id,keepHeader,rolled,subject) {
    const {pane,selector,pinned,pinnedButtons,footer,lockButton,collapseButton,syncBack} = chrome;
    pane.toggleAttribute('data-snd-header-locked',keepHeader);
    collapseButton.setAttribute('aria-expanded',String(!rolled));
    collapseButton.textContent=(rolled?'Expand ':'Collapse ')+subject;
    lockButton.setAttribute('aria-pressed',String(keepHeader));
    lockButton.title=keepHeader?'Unlock header to scroll':'Lock header at top';
    selector.value=id;
    pinned.hidden=!favorites.size;
    for (const [key,item] of pinnedButtons) {
      item.hidden=!favorites.has(key);
      item.setAttribute('aria-pressed',String(id===key));
    }
    footer.hidden=rolled;
    syncBack();
  }

  floating.addEventListener('keydown',event=>{
    if (event.key==='Escape' && !event.defaultPrevented) {
      event.preventDefault();
      closeFloat(false);
    }
  });
  doc.defaultView.addEventListener('resize',()=>positionFloat());
  new ResizeObserver(()=>positionFloat()).observe(floating);
  doc.getElementById('sndManifestMoveFocus')?.addEventListener('click',()=>{
    explicitVisibility=true;
    visible=true;
    selectSection('build');
  },true);
  workspace.querySelector('[data-compact-section="toolsPane"]')?.addEventListener('click',()=>{
    explicitVisibility=true;
    visible=true;
    collapsed=false;
    update();
    dock.selector.focus();
  });
  doc.addEventListener('ikemakerSndLayoutChanged',({detail})=>{
    layoutProjected=true;
    if (detail.committed || !explicitVisibility) {
      visible=detail.visible;
      if (detail.committed) explicitVisibility=true;
    }
    update(detail.committed);
  });
  update(false);
}

// The numbered switcher drives the dock's own controls: Right sidebar, Expand tools and the Sound section selector.
function bindSectionSwitcher(doc, mountSwitcher) {
  const rail = doc.getElementById('toolsPane'), header = doc.getElementById('sndSoundToolsHeader');
  const toggle = doc.querySelector('.snd-browser-placement>[aria-controls="toolsPane"]');
  if (!rail || !header || !toggle) return;
  const select = header.querySelector('select'), floating = () => doc.querySelector('#sndFloatingTools>[data-snd-tool-section]')?.dataset.sndToolSection;
  const expand = () => header.querySelector('[data-snd-collapse][aria-expanded="false"]');
  // Only after the person used the switcher: bring the chosen section on screen if it is not there (narrow panes).
  // Waits out the switcher restoring focus to its button and the header then scrolling that button into view.
  const later = run => doc.defaultView.setTimeout(() => doc.defaultView.requestAnimationFrame(() => doc.defaultView.requestAnimationFrame(run)), 0);
  const show = () => later(() => {
    const panel = rail.querySelector(':scope>[data-snd-tool-section]:not([hidden])');
    if (rail.hidden || !panel) return;
    const box = panel.getBoundingClientRect(), y = box.top + Math.min(box.height, 40) / 2;
    const hit = y > 0 && y < doc.defaultView.innerHeight && doc.elementFromPoint(box.left + box.width / 2, y);
    if (!hit || !(rail.contains(hit) || hit.closest('#sndFloatingTools'))) rail.scrollIntoView({ block: 'start', inline: 'nearest' });
  });
  // Choosing the section that is already current does not reach activate().
  doc.addEventListener('click', event => { if (event.target.closest?.('[data-ikm-section-menu]>button')) show(); }, true);
  const refused = node => node.disabled || Boolean(node.closest('[inert]'));
  mountSwitcher(doc, {
    // A floated section belongs to the floating inspector; choosing it in the dock would take it back.
    sections: () => [...select.options].filter(option => !option.disabled && !option.hidden && option.value !== floating())
      .map(option => ({ id: option.value, name: option.textContent.trim() })),
    current: () => select.value,
    activate: id => {
      if (refused(select) || id === floating()) return;
      select.value = id;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      show();
    },
    isOpen: () => !rail.hidden && !expand() && rail.getClientRects().length > 0,
    open: () => {
      if (rail.hidden||rail.hasAttribute('data-pane-closed')) { if (refused(toggle)) return; toggle.click(); }
      else if (expand()) expand().click();
      show();
    },
    watch(refresh) {
      // The dock announces each update before it writes the selector.
      const later = () => queueMicrotask(refresh);
      doc.addEventListener('ikemakerSndDockVisibility', later);
      select.addEventListener('change', later);
      new MutationObserver(later).observe(rail,{attributes:true,attributeFilter:['data-pane-closed']});
    }
  }, toggle);
}

function clientScript() {
  return '(' + mount.toString() + ')(document,vscode,' + JSON.stringify(SECTIONS) + ',panel=>(' +
    waveforms.mount.toString() + ')(panel,{model,bridge:vscode,resultMemory:'+waveforms.resultMemory.toString()+',query:(()=>{'+require('./snd_search').clientScript()+';return {matches,audioFilter,sort}})(),installResultFilters:'+waveforms.installResultFilters.toString()+',installResultLayout:'+waveforms.installResultLayout.toString()+',post:message=>vscode.postMessage(message),' +
    'getActive:()=>selected?.archiveIndex,activate:activateOrganizerSound,' +
    'browser:()=>globalThis.ikemakerSndDestination?.option("soundBrowser").run()}));' +
    '(' + bindSectionSwitcher.toString() + ')(document,(' + require('./right_section_switcher').client.toString() + '));' +
    '(' + require('./snd_panel_states').mount.toString() + ')(document);';
}

module.exports = { STYLE: STYLE + require('./right_section_switcher').style(), clientScript };
