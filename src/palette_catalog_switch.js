'use strict';

// Self-contained: installWorkshopSwitch is serialized via toString() and re-evaluated
// in the browser. Body references only its arguments and page globals.
function installWorkshopSwitch(content, onActive) {
  let host = null, sel = '', shown = false, savedScroll = 0, queued = false;
  let originalScroll = 0, savedListScroll = null;
  content.classList.add('ikm-catalog-content');

  function route() { return String(document.body.dataset.paletteRoute || 'editing').toLowerCase(); }
  function isMgmt() { return document.body.dataset.paletteGroup==='management'; }
  function label() {
    let r = route();
    return r === 'layout' ? 'Layout' : r === 'images' ? 'Images' : (r === 'cs' || isMgmt()) ? 'Palettes' : 'Preview';
  }
  function selector() {
    let r = route();
    if (r === 'layout' || r === 'images' || isMgmt()) return '#sections>.workflow-panel';
    if (r === 'cs') return '#sections>.palette-desk>details[data-section="embedded"]>[data-body="embedded"]';
    return '#sections .live-layout>.live-preview';
  }

  // One switch instance: native <button>s give keyboard (Tab/Enter/Space) for free,
  // aria-pressed carries state, no focus trap. Nav lives inside the workshop column (host).
  let nav = document.createElement('nav');
  nav.className = 'ikm-catalog-switch';
  nav.setAttribute('aria-label', 'Workshop content switch');
  let btnOrig = document.createElement('button'), btnCat = document.createElement('button');
  btnOrig.type = btnCat.type = 'button';
  const originalLabel = document.createElement('span'), catalogLabel = document.createElement('span');
  catalogLabel.textContent = 'Palette Browser';
  btnOrig.append(originalLabel); btnCat.append(catalogLabel);
  btnCat.setAttribute('aria-label', catalogLabel.textContent);
  btnCat.title = catalogLabel.textContent;
  nav.appendChild(btnOrig); nav.appendChild(btnCat);

  function paint() {
    content.hidden=!shown;
    originalLabel.textContent = label();
    btnOrig.setAttribute('aria-label', originalLabel.textContent);
    btnOrig.title = originalLabel.textContent;
    btnOrig.setAttribute('aria-pressed', String(!shown));
    btnCat.setAttribute('aria-pressed', String(shown));
  }
  function apply(next) {
    if (!host || next === shown) return;
    if (next) originalScroll=host.scrollTop;else savedScroll=host.scrollTop;      // layout read only on toggle, not per event
    if (!next) { const list = content.querySelector('.catalog-list'); savedListScroll=list ? list.scrollTop : null; } // nested list: capture before attribute change/paint hides it
    shown = next;
    host.toggleAttribute('data-catalog-shown', shown); // external CSS hides other direct children while set
    host.scrollTop=shown?savedScroll:originalScroll;      // restore catalog scroll on return
    paint();
    if (onActive) onActive(shown);
    if (shown && savedListScroll!==null) { const list = content.querySelector('.catalog-list'); if (list) list.scrollTop=savedListScroll; savedListScroll=null; } // restore after onActive (query fresh; list may re-render), consume once; no list / first show are no-ops
  }
  function sync() {
    let s = selector(), h = document.querySelector(s);
    const key=route()+':'+s;
    if (host===h && sel===key && content.parentNode===h && nav.parentNode===h) return;
    if(host && host!==h)host.removeAttribute('data-catalog-shown');
    if(!h){if(host){nav.remove();content.remove();host=null;}return;}
    const routeChanged=key!==sel;
    if(routeChanged){shown=false;savedScroll=originalScroll=0;savedListScroll=null;}
    sel=key;host=h;
    h.prepend(nav,content);
    h.toggleAttribute('data-catalog-shown', shown);
    paint();
    if(routeChanged && onActive)onActive(shown);
  }
  function queue() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () { queued = false; sync(); }); // coalesced; our own inserts no-op in sync
  }
  window.addEventListener('message',e=>{
    if(e.data?.type==='paletteCompanionFocusTool')apply(false);
  },true);
  content.addEventListener('catalogReturn',()=>{sync();apply(true);});
  btnOrig.addEventListener('click', function () { apply(false); });
  btnCat.addEventListener('click', function () { apply(true); });
  let bodyMo = new MutationObserver(queue); // route/group flips + lazy render before #sections exists
  bodyMo.observe(document.body, {
    childList: true, subtree: true,
    attributeFilter: ['data-palette-route', 'data-palette-group']
  });
  sync();

  return {
    restore: function () {
      bodyMo.disconnect();
      if (host) host.removeAttribute('data-catalog-shown');
      nav.remove(); content.remove();
      host = null; shown = false;
      if (onActive) onActive(false);
    }
  };
}

module.exports = installWorkshopSwitch;

module.exports.styles=()=>`
.ikm-catalog-switch{display:flex;flex-wrap:wrap;gap:3px;grid-column:1/-1;align-items:center;min-width:0;margin-bottom:3px}
.ikm-catalog-switch button{flex:0 1 auto;min-width:0;white-space:normal;padding:2px 5px;font:inherit}
.ikm-catalog-switch button[aria-pressed=true]{background:var(--vscode-list-activeSelectionBackground,Highlight);color:var(--vscode-list-activeSelectionForeground,HighlightText)}
body[data-palette-route=images] #sections .ikm-catalog-switch{gap:0;width:100%!important;border-bottom:1px solid var(--vscode-panel-border,GrayText)!important}
body[data-palette-route=images] #sections .ikm-catalog-switch>button{display:inline-flex;align-items:center;gap:5px;padding:3px 8px;margin:0;border:0;border-right:1px solid var(--vscode-panel-border,GrayText);border-radius:0;background:transparent;color:inherit;min-height:25px;font-size:12px}
body[data-palette-route=images] #sections .ikm-catalog-switch>button[aria-pressed=true]{background:var(--vscode-tab-activeBackground,var(--vscode-editor-background,Canvas));box-shadow:inset 0 -2px var(--vscode-focusBorder,Highlight)}
body[data-palette-route=images] #sections .ikm-catalog-switch>button:hover{background:var(--vscode-list-hoverBackground,ButtonFace)}
body[data-palette-route=images] #sections .ikm-catalog-switch>button:focus-visible{outline:2px solid var(--vscode-focusBorder,Highlight);outline-offset:-2px}
body[data-palette-route=images] #sections .ikm-catalog-switch>button::before{content:"";display:block;box-sizing:border-box;width:18px;height:16px;flex:none;border:1px solid #bdc0c1}
body[data-palette-route=images] #sections .ikm-catalog-switch>button:first-child::before{background:radial-gradient(circle at 25% 28%,#ffdb68 0 1.5px,transparent 2px),linear-gradient(138deg,transparent 52%,#58972d 53% 68%,#274a4a 69%),linear-gradient(40deg,#6e9b38 0 38%,transparent 39%),linear-gradient(#3f84cd,#b3d8ef)}
body[data-palette-route=images] #sections .ikm-catalog-switch>button:last-child::before{background:linear-gradient(90deg,transparent 30%,#222 30% 36%,transparent 36% 64%,#222 64% 70%,transparent 70%),linear-gradient(transparent 29%,#222 29% 36%,transparent 36% 64%,#222 64% 71%,transparent 71%),linear-gradient(90deg,#cd685e 33%,#e6c962 33% 66%,#85b550 66%) top/100% 33% no-repeat,linear-gradient(90deg,#447cb0 33%,#f2f0e9 33% 66%,#cc86be 66%) center/100% 34% no-repeat,linear-gradient(90deg,#5e55a5 33%,#48ac95 33% 66%,#e3a55f 66%) bottom/100% 33% no-repeat}
html[data-ikm-action-labels="icons"] body[data-palette-route=images] #sections .ikm-catalog-switch>button>span{display:none!important}
.ikm-catalog-content[hidden],#sections [data-catalog-shown]>:not(.ikm-catalog-switch,.ikm-catalog-content){display:none!important}
#sections [data-catalog-shown]{display:block!important;overflow:auto;min-width:0}
#sections [data-catalog-shown]>.ikm-catalog-content{width:100%;max-width:none;min-width:0;text-align:left;box-sizing:border-box}
#sections [data-catalog-shown]{justify-items:stretch;align-items:stretch}
#sections .ikm-catalog-switch{width:100%;box-sizing:border-box}
#sections .ikm-catalog-content[hidden]{display:none!important}
`;
