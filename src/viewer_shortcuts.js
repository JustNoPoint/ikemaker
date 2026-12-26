'use strict';

// Product shortcut descriptions are shared by Help, menus, and the native bridge.
const SHORTCUTS = Object.freeze([
  {surface:'all',keys:'Alt+ArrowLeft / Alt+ArrowRight / Delete',label:'Reorder / remove favorite action',scope:'Focused favorite action in the favorites bar'},
  {surface:'all',keys:'Arrow keys / Home / End',label:'Navigate menus, toolbar groups, tabs and lists',scope:'Focused navigation region'},
  {surface:'all',keys:'Enter / Space',label:'Activate focused action or select list item',scope:'Focused action or list item, where no more specific shortcut applies'},
  {surface:'all',keys:'Tab / Shift+Tab / Escape',label:'Move focus / close the current menu or dialog',scope:'Focused viewer controls'},
  {surface:'all',keys:'ContextMenu / Shift+F10',label:'Open available action options',scope:'Focused control with context options'},
  {surface:'hitdef',keys:'Ctrl+Enter / Meta+Enter',label:'Apply current HitDef draft',scope:'Changed, current, conflict-free HitDef draft'},
  {surface:'code',keys:'Ctrl+S / Meta+S',label:'Save current bound source',scope:'Focused document-backed source editor'},
  {surface:'code',keys:'Tab',label:'Insert tab character',scope:'Focused document-backed source editor'},
  {surface:'sff',keys:'Arrow keys / Shift+Arrow keys / Home',label:'Move floating panel / move by 10 pixels / reset',scope:'Focused Move sprite or layer panel heading'},
  {surface:'all',keys:'Alt+A',label:'Action Search',scope:'IKEMaker viewer or connected native editor',command:'ikemen.viewer.actionsSearch'},
  {surface:'all',keys:'Alt+Shift+B',label:'Toggle Viewer Browser',scope:'IKEMaker viewer or connected native editor',command:'ikemen.viewer.toggleBrowser'},
  {surface:'all',keys:'Alt+Shift+V',label:'Focus Viewer',scope:'IKEMaker browser or connected native editor',command:'ikemen.viewer.focus'},
  {surface:'all',keys:'Ctrl+Alt+F5',label:'Launch game',scope:'When game launching is available'},
  {surface:'all',keys:'Ctrl+Alt+F6',label:'Launch mirror match',scope:'When game launching is available'},
  {surface:'all',keys:'Ctrl+Alt+F7',label:'Launch training',scope:'When game launching is available'},
  {surface:'all',keys:'Ctrl+Alt+PageUp',label:'Previous entity',scope:'When entity switching is ready'},
  {surface:'air',keys:'Escape',label:'Return to AIR Actions Browser',scope:'AIR-linked native source; keep source open'},
  {surface:'air',keys:'1 / 2',label:'Convert selected collision boxes',scope:'Focused AIR viewer'},
  {surface:'air',keys:'Ctrl+C / Ctrl+X / Ctrl+V',label:'Copy, cut, paste collision boxes',scope:'Focused AIR viewer'},
  {surface:'snd',keys:'ArrowUp / ArrowDown / Home / End',label:'Highlight previous / next / first / last shown sound',scope:'Sound Viewer Organizer row. Highlighting leaves the current waveform in place.'},
  {surface:'snd',keys:'M / Space',label:'Toggle the mark on the focused sound',scope:'Sound Viewer Organizer row, including duplicate IDs. Other marks stay selected.'},
  {surface:'snd',keys:'Enter',label:'Open the focused sound and focus its waveform',scope:'Sound Viewer Organizer row'},
  {surface:'snd',keys:'Delete',label:'Request sound deletion',scope:'Sound Viewer. The scope picker and confirmation determine what can be deleted.'},
  {surface:'snd',keys:'Arrow keys / Enter',label:'Highlight an adjacent sound / open the highlighted sound',scope:'Focused ordinary Sound Browser row'},
  {surface:'snd',keys:'Space / Shift+Arrow keys',label:'Mark sound / extend marked range',scope:'Focused Sound Browser row in Transfer'},
  {surface:'snd',keys:'Space / K',label:'Play or pause the current sound',scope:'Sound Viewer waveform or another noninteractive Viewer surface. Sound rows and Voice Cuts have separate shortcuts.'},
  {surface:'snd',keys:'J / L',label:'Seek backward / forward one second',scope:'Sound Viewer waveform or another noninteractive Viewer surface'},
  {surface:'snd',keys:'A / B',label:'Set A–B selection start / end at the playhead',scope:'Sound Viewer waveform or another noninteractive Viewer surface'},
  {surface:'snd',keys:'ArrowLeft / ArrowRight / Shift+ArrowLeft / Shift+ArrowRight',label:'Move the playhead by 0.05 s / 0.5 s with Shift',scope:'Focused waveform in Select or Zoom mode. In Pan mode, move the view by a quarter or a full visible span.'},
  {surface:'snd',keys:'Home / End / + / −',label:'Seek to start / end or zoom in / out',scope:'Focused Sound Viewer waveform'},
  {surface:'snd',keys:'Escape',label:'Cancel a waveform drag',scope:'Focused waveform during a drag'},
  {surface:'snd',keys:'ArrowUp / ArrowDown',label:'Move focus between voice cuts and pages',scope:'Focused Voice Cuts row'},
  {surface:'snd',keys:'Space / Enter',label:'Toggle the focused cut’s selection / audition it',scope:'Focused Voice Cuts row'},
  {surface:'snd',keys:'K / R',label:'Keep / reject all selected voice cuts across pages',scope:'Focused Voice Cuts row with a selection'},
  {surface:'snd',keys:'T / Alt+A / Escape',label:'Open / close Action Search',scope:'Ordinary Sound Viewer. T works outside text fields, open menus, dialogs and the Voice Cuts drawer.'},
  {surface:'sff',keys:'Delete',label:'Request selected sprite deletion',scope:'Focused sprite viewer outside text fields; existing deletion review applies'},
  {surface:'sff',keys:'[ / ]',label:'Previous / next move target',scope:'Focused sprite viewer'},
  {surface:'sff',keys:'X',label:'Hold to drag a move target',scope:'Focused sprite viewer'},
  {surface:'sff',keys:'Space / Arrow keys',label:'Pan preview / nudge selected target axes',scope:'Sprite move mode outside form controls'},
  {surface:'stage',keys:'H / L',label:'Hide or show / lock or unlock selected backgrounds',scope:'Focused Stage viewer outside form controls'}
]);
function formatShortcut(value){return String(value||'').split('+').map(key=>({ctrl:'Ctrl',alt:'Alt',shift:'Shift',meta:'Meta',pageup:'PageUp',pagedown:'PageDown',left:'Left',right:'Right',escape:'Escape',space:'Space'}[key.toLowerCase()]||key.toUpperCase())).join('+');}
function forSurface(surface){return SHORTCUTS.filter(row=>row.surface==='all'||row.surface===surface);}
function helpHtml(){const esc=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));return '<section aria-label="Keyboard shortcuts"><h2>Keyboard shortcuts</h2><p>Viewer shortcuts return to the last live IKEMaker panel. Single-letter keys apply only inside their viewer. Alt+Left keeps VS Code editor history navigation.</p><dl>'+SHORTCUTS.map(row=>'<dt><kbd>'+esc(row.keys)+'</kbd> — '+esc(row.label)+'</dt><dd>'+esc(row.scope)+'</dd>').join('')+'</dl></section>';}
function nativeClientScript(bridge='vscode'){return `(function(){if(globalThis.ikemenNativeShortcutBound)return;globalThis.ikemenNativeShortcutBound=true;globalThis.addEventListener?.('message',event=>{const message=event.data;if(message?.type!=='ikemenNativeShortcut')return;if(message.action==='actions-search'){(document.querySelector('[data-toolbar-search]')||document.querySelector('[data-control-search-launch]'))?.click();return;}if(message.action==='focus-viewer'){const target=document.getElementById?.('returnOwner')||[...document.querySelectorAll('button')].find(button=>/^Focus (?:.* ?Viewer|Workshop)$/i.test((button.textContent||'').trim()));if(target&&!target.disabled)target.click();else ${bridge}.postMessage({type:'ikemenFocusViewer'});return;}if(message.action==='viewer-browser')${bridge}.postMessage({type:'ikemenBrowserShortcut'});});})();`;}
function installSndActionSearchKey(doc) {
  doc.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.isComposing || event.repeat || event.altKey || event.ctrlKey ||
        event.metaKey || event.shiftKey || event.key.toLowerCase() !== 't') return;
    const target=event.target;
    if (target?.isContentEditable || target?.closest?.('input,textarea,select,[role="textbox"],[role="combobox"],[role="menu"],#sndVoiceDrawer')) return;
    if (doc.querySelector('dialog[open],.viewer-dropdown[open],.ikemaker-toolbar-context-menu,.ikm-toolbar-more:not([hidden]),.air-entity-file-actions[open],#sndVoiceDrawer')) return;
    const search=doc.querySelector('[data-snd-menu-bar] [data-toolbar-search]');
    if (!search || search.disabled || search.getAttribute('aria-disabled')==='true') return;
    event.preventDefault();
    search.click();
  });
}
const sndActionSearchClientScript = () => '('+installSndActionSearchKey.toString()+')(document);';
function ariaShortcut(value){return formatShortcut(value).replace(/\bCtrl\b/g,'Control');}
module.exports={ariaShortcut,nativeClientScript,sndActionSearchClientScript,SHORTCUTS,forSurface,formatShortcut,helpHtml};
